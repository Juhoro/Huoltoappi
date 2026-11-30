-- Paketit ja lisäosat: ominaisuudet kytketään yrityskohtaisesti samalla periaatteella kuin moduulit.
-- Perus = oletukset, Pro = brändi + oma posti + verkkohyväksyntä + kanavat, Brändi = kaikki.
-- Paketin sisältö on ylläpidon muokattavissa (ei koodissa). Ominaisuuden puuttuminen ei poista tietoja.

create table public.plans (
  key text primary key check (key ~ '^[a-z0-9_-]{2,30}$'),
  name text not null,
  description text not null default '',
  -- {"branding": true, "channel_limit": 3}; puuttuva = ei käytössä, null-raja = rajaton
  features jsonb not null default '{}'::jsonb,
  sort int not null default 0
);

insert into public.plans (key, name, description, features, sort) values
  ('perus', 'Perus', 'Sisäänrakennettu tarjouspohja, PDF-lataus ja lähetys omasta sähköpostiohjelmasta, oma lomake + 1 verkkosivukanava.',
   '{"channel_limit": 1}', 1),
  ('pro', 'Pro', 'Logo, väri ja ikoni, lähetys yrityksen omasta sähköpostista, asiakkaan tarjoussivu ja verkkohyväksyntä, Netlify- ja sähköpostikanavat (3).',
   '{"branding": true, "own_mail": true, "online_acceptance": true, "channels_netlify": true, "channels_email": true, "channel_limit": 3}', 2),
  ('brandi', 'Brändi', 'Kaikki Pro-ominaisuudet sekä oma Word-tarjouspohja, oma osoite ja kirjautumissivu yrityksen ilmeellä, rajattomat kanavat.',
   '{"branding": true, "own_mail": true, "online_acceptance": true, "channels_netlify": true, "channels_email": true, "word_template": true, "own_domain": true, "channel_limit": null}', 3);

alter table public.organizations add column plan_key text not null default 'perus' references public.plans(key);

-- Lisäosat ja poikkeukset (esim. Word-pohja Pro-pakettiin), voimassaoloaika kuten moduuleilla.
create table public.feature_overrides (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  feature text not null check (feature in ('branding', 'own_domain', 'own_mail', 'online_acceptance', 'word_template', 'channels_netlify', 'channels_email', 'channel_limit')),
  value jsonb not null, -- true/false tai luku (channel_limit), null-luku = rajaton
  valid_from date not null default current_date,
  valid_until date,
  note text,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (organization_id, feature),
  check (valid_until is null or valid_until >= valid_from)
);

create table public.upgrade_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  feature text not null,
  message text check (message is null or length(message) <= 1000),
  status text not null default 'open' check (status in ('open', 'done', 'declined')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Tehollinen ominaisuus = voimassa oleva lisäosa, muuten paketti
-- ---------------------------------------------------------------------------

create function public._feature_value(p_org uuid, p_feature text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.value from feature_overrides o
      where o.organization_id = p_org and o.feature = p_feature
        and o.valid_from <= current_date and (o.valid_until is null or o.valid_until >= current_date)),
    (select p.features -> p_feature from organizations g join plans p on p.key = g.plan_key where g.id = p_org)
  );
$$;

-- Vastaa vain oman yrityksen jäsenelle, ylläpidolle tai palvelimelle (auth.uid() null = service role / trigger).
create function public.has_feature(p_org uuid, p_feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or is_member(p_org) or is_platform_admin())
     and coalesce(_feature_value(p_org, p_feature) = 'true'::jsonb, false);
$$;

-- null = rajaton. Puuttuva arvo = 0.
create function public.feature_limit(p_org uuid, p_feature text) returns int
language sql stable security definer set search_path = public as $$
  select case
    when v is null then 0
    when jsonb_typeof(v) = 'null' then null
    when jsonb_typeof(v) = 'number' then (v #>> '{}')::int
    else 0
  end
  from (select _feature_value(p_org, p_feature) as v) x
  where auth.uid() is null or is_member(p_org) or is_platform_admin();
$$;

-- Selaimelle: kaikki teholliset ominaisuudet kerralla (valikot ja lukitukset).
create function public.my_features(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb := '{}'::jsonb; f text;
begin
  if not (is_member(p_org) or is_platform_admin()) then
    raise exception 'Ei oikeutta' using errcode = '42501';
  end if;
  foreach f in array array['branding', 'own_domain', 'own_mail', 'online_acceptance', 'word_template', 'channels_netlify', 'channels_email'] loop
    v := v || jsonb_build_object(f, has_feature(p_org, f));
  end loop;
  return v || jsonb_build_object('channel_limit', feature_limit(p_org, 'channel_limit'),
                                 'plan', (select plan_key from organizations where id = p_org));
end $$;

-- ---------------------------------------------------------------------------
-- Brändi ja oma osoite vain paketin salliessa (suojaa myös suoran päivityksen)
-- ---------------------------------------------------------------------------

create function public._guard_org_features() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Palvelinavain ja ylläpito ohittavat (esim. paketin lasku tai asennus).
  if auth.uid() is null or is_platform_admin() then return new; end if;
  if (new.brand_color is distinct from old.brand_color or new.logo_path is distinct from old.logo_path
      or new.icon_path is distinct from old.icon_path) and not has_feature(new.id, 'branding') then
    raise exception 'Brändäys kuuluu Pro-pakettiin' using errcode = '42501';
  end if;
  if new.custom_domain is distinct from old.custom_domain and new.custom_domain is not null and not has_feature(new.id, 'own_domain') then
    raise exception 'Oma osoite kuuluu Brändi-pakettiin' using errcode = '42501';
  end if;
  if new.plan_key is distinct from old.plan_key then
    raise exception 'Pakettia voi muuttaa vain ohjelman ylläpito' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger organizations_feature_guard before update on public.organizations
for each row execute function public._guard_org_features();

-- ---------------------------------------------------------------------------
-- RLS ja ylläpidon RPC:t
-- ---------------------------------------------------------------------------

alter table public.plans enable row level security;
alter table public.feature_overrides enable row level security;
alter table public.upgrade_requests enable row level security;

-- Pakettiluettelo vain ylläpidolle; yritys näkee omat ominaisuutensa my_features-kutsulla.
create policy plans_read on public.plans for select using (is_platform_admin());
create policy overrides_read on public.feature_overrides for select using (is_member(organization_id) or is_platform_admin());
create policy upgrade_read on public.upgrade_requests for select using (is_admin(organization_id) or is_platform_admin());
revoke insert, update, delete on public.plans, public.feature_overrides, public.upgrade_requests from anon, authenticated;

create function public.request_upgrade(p_org uuid, p_feature text, p_message text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not is_admin(p_org) then raise exception 'Vain pääkäyttäjä voi pyytää päivitystä' using errcode = '42501'; end if;
  select id into v_id from upgrade_requests where organization_id = p_org and feature = p_feature and status = 'open';
  if found then return v_id; end if;
  insert into upgrade_requests (organization_id, feature, message, created_by) values (p_org, p_feature, left(p_message, 1000), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.set_plan(p_org uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_platform();
  update organizations set plan_key = p_plan where id = p_org;
  perform _audit(p_org, 'set_plan', 'organization', p_org, jsonb_build_object('plan', p_plan));
end $$;

create function public.set_feature_override(p_org uuid, p_feature text, p_value jsonb, p_valid_until date default null, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_platform();
  if p_value is null then
    delete from feature_overrides where organization_id = p_org and feature = p_feature;
  else
    insert into feature_overrides (organization_id, feature, value, valid_until, note, updated_by)
    values (p_org, p_feature, p_value, p_valid_until, p_note, auth.uid())
    on conflict (organization_id, feature) do update
      set value = excluded.value, valid_until = excluded.valid_until, note = excluded.note,
          updated_by = auth.uid(), updated_at = now();
  end if;
  update upgrade_requests set status = 'done', handled_at = now()
  where organization_id = p_org and feature = p_feature and status = 'open' and p_value is not null;
  perform _audit(p_org, 'set_feature', 'organization', p_org, jsonb_build_object('feature', p_feature, 'value', p_value));
end $$;

create function public.save_plan(p_key text, p_name text, p_description text, p_features jsonb, p_sort int default 0) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_platform();
  insert into plans (key, name, description, features, sort) values (p_key, p_name, coalesce(p_description, ''), coalesce(p_features, '{}'), p_sort)
  on conflict (key) do update set name = excluded.name, description = excluded.description, features = excluded.features, sort = excluded.sort;
end $$;

create function public.close_upgrade_request(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_platform();
  update upgrade_requests set status = p_status, handled_at = now() where id = p_id;
end $$;

-- Kirjautumissivun ilme omalla osoitteella: vain, jos oma osoite ja brändäys kuuluvat pakettiin.
create or replace function public._branding_by_host(p_host text) returns table (name text, logo_path text, icon_path text, brand_color text)
language sql stable security definer set search_path = public as $$
  select o.name, o.logo_path, o.icon_path, o.brand_color
  from organizations o
  where (o.custom_domain = lower(p_host) or o.slug = split_part(lower(p_host), '.', 1))
    and has_feature(o.id, 'own_domain') and has_feature(o.id, 'branding')
  order by (o.custom_domain = lower(p_host)) desc nulls last
  limit 1;
$$;
revoke execute on function public._branding_by_host(text) from public, anon, authenticated;
grant execute on function public._branding_by_host(text) to service_role;

revoke execute on function public._feature_value(uuid, text) from public, anon, authenticated;
revoke execute on function public._guard_org_features() from public, anon, authenticated;
revoke execute on function public.set_plan(uuid, text), public.set_feature_override(uuid, text, jsonb, date, text),
  public.save_plan(text, text, text, jsonb, int), public.close_upgrade_request(uuid, text), public.request_upgrade(uuid, text, text),
  public.my_features(uuid), public.has_feature(uuid, text), public.feature_limit(uuid, text) from public, anon;
grant execute on function public.set_plan(uuid, text), public.set_feature_override(uuid, text, jsonb, date, text),
  public.save_plan(text, text, text, jsonb, int), public.close_upgrade_request(uuid, text), public.request_upgrade(uuid, text, text),
  public.my_features(uuid), public.has_feature(uuid, text), public.feature_limit(uuid, text) to authenticated;
