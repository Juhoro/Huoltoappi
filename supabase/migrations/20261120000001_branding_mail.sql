-- Brändäys, muuttumattomat dokumentit, lähetys yrityksen omasta sähköpostista ja
-- asiakkaan hyväksyntä julkisella linkillä.
--
-- Periaatteet:
--  * Salaisuudet (SMTP-salasana, OAuth-tokenit) ovat Vaultissa. Selaimen rooli ei näe niitä koskaan.
--  * Lähetetyt PDF:t ovat muuttumattomia ja niiden SHA-256 tallennetaan.
--  * Julkisesta linkistä tallennetaan vain tokenin tiiviste.
--  * Asiakkaan vastaus on atominen ja sidottu tarjouksen nykyiseen versioon.

-- ---------------------------------------------------------------------------
-- Yrityksen tiedot ja ilme
-- ---------------------------------------------------------------------------

alter table public.organizations
  add column business_id text check (business_id is null or business_id ~ '^[0-9]{7}-[0-9]$'),
  add column street text,
  add column postal_code text,
  add column postal_city text,
  add column phone text,
  add column email text,
  add column website text,
  add column iban text,
  add column bic text,
  add column logo_path text,
  add column icon_path text,
  add column brand_color text not null default '#0e7490' check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  add column brand_version int not null default 1,
  add column quote_terms text not null default 'Hinnat ovat voimassa tarjouksen voimassaoloajan. Maksuehto 14 päivää netto. Viivästyskorko korkolain mukaan.',
  add column quote_validity_days int not null default 30 check (quote_validity_days between 1 and 365),
  add column quote_signer_name text,
  add column quote_signer_title text,
  add column report_footer text,
  add column mail_from_name text,
  add column mail_reply_to text,
  add column mail_default_delivery text not null default 'both' check (mail_default_delivery in ('pdf', 'link', 'both')),
  add column custom_domain text unique check (custom_domain is null or custom_domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$');

-- ---------------------------------------------------------------------------
-- Sähköpostiyhteys: kuuluu organisaatiolle, ei käyttäjälle
-- ---------------------------------------------------------------------------

create table public.mail_connections (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('microsoft', 'google', 'smtp')),
  sender_email text not null,
  smtp_host text,
  smtp_port int check (smtp_port is null or smtp_port between 1 and 65535),
  smtp_secure boolean not null default true,
  smtp_username text,
  bcc_self boolean not null default false,
  secret_id uuid, -- vault.secrets.id; itse salaisuus ei ole tässä taulussa
  connected_by uuid references public.profiles(id) on delete set null,
  connected_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'needs_reauth', 'error', 'disconnected')),
  last_success_at timestamptz,
  last_test_at timestamptz,
  last_error_code text,
  last_error text,
  dns_check jsonb,
  check (provider <> 'smtp' or (smtp_host is not null and smtp_port is not null))
);

-- ---------------------------------------------------------------------------
-- Muuttumattomat dokumentit (tarjous-PDF:t ja huoltoraportit)
-- ---------------------------------------------------------------------------

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  entity text not null check (entity in ('quote', 'report')),
  entity_id uuid not null,
  revision int not null,
  storage_path text not null unique,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes int not null check (size_bytes > 0),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (entity, entity_id, revision),
  unique (organization_id, id)
);

create function public._immutable() returns trigger
language plpgsql as $$
begin
  raise exception '% on muuttumaton', tg_table_name using errcode = 'check_violation';
end $$;
create trigger documents_immutable before update or delete on public.documents
for each row execute function public._immutable();

alter table public.quote_revisions add column document_id uuid references public.documents(id);

-- Julkiset linkit: yksi per lähetys. Vain tokenin SHA-256 tallennetaan.
create table public.quote_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quote_id uuid not null,
  revision int not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  foreign key (organization_id, quote_id) references public.quotes(organization_id, id) on delete cascade
);
create index on public.quote_links (quote_id);

-- Asiakkaan vastaus: oikeudellinen jäljitettävyys, yksi per versio, muuttumaton.
create table public.quote_responses (
  id uuid primary key default gen_random_uuid(), -- tapahtumatunniste, näytetään asiakkaalle
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quote_id uuid not null,
  revision int not null,
  decision text not null check (decision in ('accepted', 'rejected')),
  responder_name text not null check (length(trim(responder_name)) between 2 and 120),
  note text check (note is null or length(note) <= 2000),
  responded_at timestamptz not null default now(),
  document_id uuid not null references public.documents(id),
  document_sha256 text not null,
  link_id uuid references public.quote_links(id),
  ip_hash text,
  user_agent text,
  unique (quote_id, revision),
  foreign key (organization_id, quote_id) references public.quotes(organization_id, id) on delete cascade
);
create trigger quote_responses_immutable before update or delete on public.quote_responses
for each row execute function public._immutable();

create table public.quote_page_views (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quote_id uuid not null,
  revision int not null,
  link_id uuid references public.quote_links(id) on delete set null,
  ip_hash text,
  viewed_at timestamptz not null default now(),
  foreign key (organization_id, quote_id) references public.quotes(organization_id, id) on delete cascade
);
create index on public.quote_page_views (quote_id, viewed_at);

-- ---------------------------------------------------------------------------
-- Lähetysloki (tarjoukset ja raportit). sent = palveluntarjoaja hyväksyi, ei vastaanottoa.
-- ---------------------------------------------------------------------------

create table public.outbound_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  idempotency_key uuid not null unique,
  entity text not null check (entity in ('quote', 'report')),
  entity_id uuid not null,
  revision int not null,
  document_id uuid references public.documents(id),
  link_id uuid references public.quote_links(id),
  provider text not null check (provider in ('microsoft', 'google', 'smtp', 'client', 'download')),
  sender_email text,
  to_emails text[] not null default '{}',
  cc_emails text[] not null default '{}',
  subject text,
  delivery text not null check (delivery in ('pdf', 'link', 'both')),
  status text not null default 'created' check (status in ('created', 'sending', 'sent', 'failed', 'unknown', 'opened_client', 'downloaded')),
  attempts int not null default 0,
  provider_message_id text,
  error_code text,
  error text,
  sent_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index on public.outbound_messages (entity, entity_id, created_at);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.mail_connections enable row level security;
alter table public.documents enable row level security;
alter table public.quote_links enable row level security;
alter table public.quote_responses enable row level security;
alter table public.quote_page_views enable row level security;
alter table public.outbound_messages enable row level security;

-- Pääkäyttäjä näkee yhteyden tiedot (ei salaisuutta). Kirjoitus vain Edge Functionin kautta.
create policy mail_connections_admin on public.mail_connections for select using (is_admin(organization_id));

create function public._can_see_entity(p_org uuid, p_entity text, p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case p_entity
    when 'quote' then can_quote(p_org)
    when 'report' then can_see_job(p_id)
    else false
  end;
$$;

create policy documents_select on public.documents for select using (_can_see_entity(organization_id, entity, entity_id));
create policy outbound_select on public.outbound_messages for select using (_can_see_entity(organization_id, entity, entity_id));
create policy responses_select on public.quote_responses for select using (can_quote(organization_id));
create policy views_select on public.quote_page_views for select using (can_quote(organization_id));
-- quote_links: ei selainpolicyä (tiivisteitä ei tarvitse näyttää)

-- ---------------------------------------------------------------------------
-- Oikeudet: kaikki kirjoitukset alla oleviin tauluihin tehdään service rolella Edge Functioneissa.
-- ---------------------------------------------------------------------------

revoke insert, update, delete on public.mail_connections, public.documents, public.quote_links,
  public.quote_responses, public.quote_page_views, public.outbound_messages from anon, authenticated;
revoke all on public.quote_links from anon, authenticated;

-- Toimistokäyttäjälle näytetään lähetysyhteyden tila (ei tunnuksia).
create function public.mail_status(p_org uuid)
returns table (provider text, sender_email text, status text, last_success_at timestamptz, last_error text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_office(p_org) then
    raise exception 'Ei oikeutta' using errcode = '42501';
  end if;
  return query select c.provider, c.sender_email, c.status, c.last_success_at, c.last_error
    from mail_connections c where c.organization_id = p_org and c.status <> 'disconnected';
end $$;

-- ---------------------------------------------------------------------------
-- Vault: vain service role
-- ---------------------------------------------------------------------------

create function public._mail_secret_set(p_org uuid, p_secret text) returns uuid
language plpgsql security definer set search_path = public, vault as $$
declare v_id uuid;
begin
  select secret_id into v_id from mail_connections where organization_id = p_org;
  if v_id is not null and exists (select 1 from vault.secrets where id = v_id) then
    perform vault.update_secret(v_id, p_secret);
    return v_id;
  end if;
  return vault.create_secret(p_secret, 'mail-' || p_org::text || '-' || gen_random_uuid()::text, 'Sähköpostiyhteys');
end $$;

create function public._mail_secret_get(p_org uuid) returns text
language sql stable security definer set search_path = public, vault as $$
  select s.decrypted_secret from mail_connections c
  join vault.decrypted_secrets s on s.id = c.secret_id
  where c.organization_id = p_org;
$$;

create function public._mail_secret_delete(p_org uuid) returns void
language plpgsql security definer set search_path = public, vault as $$
declare v_id uuid;
begin
  select secret_id into v_id from mail_connections where organization_id = p_org;
  if v_id is not null then
    delete from vault.secrets where id = v_id;
  end if;
  update mail_connections set secret_id = null where organization_id = p_org;
end $$;

-- ---------------------------------------------------------------------------
-- Dokumentit ja linkit (service role)
-- ---------------------------------------------------------------------------

-- Idempotentti: sama versio palauttaa jo tallennetun dokumentin.
create function public._register_document(p_org uuid, p_entity text, p_entity_id uuid, p_revision int,
                                          p_path text, p_sha256 text, p_size int, p_user uuid)
returns public.documents
language plpgsql security definer set search_path = public as $$
declare v_doc documents;
begin
  insert into documents (organization_id, entity, entity_id, revision, storage_path, sha256, size_bytes, created_by)
  values (p_org, p_entity, p_entity_id, p_revision, p_path, p_sha256, p_size, p_user)
  on conflict (entity, entity_id, revision) do nothing
  returning * into v_doc;
  if v_doc.id is null then
    select * into v_doc from documents where entity = p_entity and entity_id = p_entity_id and revision = p_revision;
  elsif p_entity = 'quote' then
    update quote_revisions set document_id = v_doc.id where quote_id = p_entity_id and revision = p_revision and document_id is null;
  end if;
  return v_doc;
end $$;

-- Uusi julkinen linkki tarjouksen versioon. Palauttaa raakatokenin vain kutsujalle.
create function public._issue_quote_link(p_quote_id uuid, p_revision int, p_user uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_q quotes;
  v_token text := translate(rtrim(encode(gen_random_bytes(32), 'base64'), '='), '+/', '-_');
begin
  select * into v_q from quotes where id = p_quote_id;
  if not found then raise exception 'Tarjousta ei löydy'; end if;
  if not exists (select 1 from quote_revisions where quote_id = p_quote_id and revision = p_revision) then
    raise exception 'Versiota ei ole lähetetty';
  end if;
  insert into quote_links (organization_id, quote_id, revision, token_hash, created_by)
  values (v_q.organization_id, p_quote_id, p_revision, encode(digest(v_token, 'sha256'), 'hex'), p_user);
  return v_token;
end $$;

-- Julkinen näkymä tokenilla (service role). Ei palauta sisäisiä tunnisteita selaimelle sellaisenaan.
create function public._quote_by_token(p_token text) returns table (
  link_id uuid, organization_id uuid, quote_id uuid, revision int, current_revision int,
  status text, valid_until date, snapshot jsonb, document_id uuid, response jsonb
)
language sql stable security definer set search_path = public, extensions as $$
  select l.id, l.organization_id, l.quote_id, l.revision, q.revision, q.status, q.valid_until, r.snapshot, r.document_id,
         (select to_jsonb(x) - 'organization_id' - 'ip_hash' - 'user_agent' - 'link_id'
            from quote_responses x where x.quote_id = l.quote_id and x.revision = l.revision)
  from quote_links l
  join quotes q on q.id = l.quote_id
  join quote_revisions r on r.quote_id = l.quote_id and r.revision = l.revision
  where l.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;

-- Asiakkaan vastaus: atominen ja versiosidonnainen. Toisto palauttaa saman vastauksen.
create function public.customer_respond_quote(p_token text, p_decision text, p_name text, p_note text,
                                              p_ip_hash text, p_user_agent text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_link quote_links;
  v_q quotes;
  v_rev quote_revisions;
  v_doc documents;
  v_resp quote_responses;
begin
  if p_decision not in ('accepted', 'rejected') then raise exception 'invalid_decision'; end if;
  select * into v_link from quote_links where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;

  -- Rivilukko: samanaikaiset vastaukset käsitellään peräkkäin.
  select * into v_q from quotes where id = v_link.quote_id for update;

  select * into v_resp from quote_responses where quote_id = v_link.quote_id and revision = v_link.revision;
  if found then
    return jsonb_build_object('status', 'already', 'response', to_jsonb(v_resp) - 'organization_id' - 'ip_hash' - 'user_agent' - 'link_id');
  end if;
  if v_link.revision <> v_q.revision then raise exception 'outdated'; end if;
  if v_q.status <> 'sent' then raise exception 'not_open'; end if;
  if v_q.valid_until is not null and v_q.valid_until < current_date then raise exception 'expired'; end if;
  if coalesce(length(trim(p_name)), 0) < 2 then raise exception 'name_required'; end if;

  select * into v_rev from quote_revisions where quote_id = v_q.id and revision = v_q.revision;
  select * into v_doc from documents where id = v_rev.document_id;
  if v_doc.id is null then raise exception 'no_document'; end if;

  insert into quote_responses (organization_id, quote_id, revision, decision, responder_name, note,
                               document_id, document_sha256, link_id, ip_hash, user_agent)
  values (v_q.organization_id, v_q.id, v_q.revision, p_decision, trim(p_name), nullif(trim(coalesce(p_note, '')), ''),
          v_doc.id, v_doc.sha256, v_link.id, p_ip_hash, left(p_user_agent, 300))
  returning * into v_resp;

  if p_decision = 'accepted' then
    update quotes set status = 'accepted', accepted_at = v_resp.responded_at where id = v_q.id;
    if v_q.quote_request_id is not null then
      update quote_requests set status = 'accepted' where id = v_q.quote_request_id;
    end if;
  else
    update quotes set status = 'rejected' where id = v_q.id;
    if v_q.quote_request_id is not null then
      update quote_requests set status = 'rejected' where id = v_q.quote_request_id;
    end if;
  end if;
  insert into audit_events (organization_id, actor, action, entity, entity_id, data)
  values (v_q.organization_id, null, 'customer_' || p_decision, 'quote', v_q.id,
          jsonb_build_object('revision', v_q.revision, 'response_id', v_resp.id, 'name', v_resp.responder_name, 'sha256', v_doc.sha256));
  return jsonb_build_object('status', 'ok', 'response', to_jsonb(v_resp) - 'organization_id' - 'ip_hash' - 'user_agent' - 'link_id');
end $$;

-- Lähetyksen tila: vain yksi pyyntö kerrallaan pääsee lähettämään.
create function public._claim_outbound(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  -- Keskeytynyt lähetys (yli 5 min "sending") -> unknown, ei automaattista uudelleenlähetystä.
  update outbound_messages set status = 'unknown', finished_at = now(), error_code = 'interrupted',
         error = 'Lähetys keskeytyi. Tarkista Lähetetyt-kansio ennen uudelleenlähetystä.'
  where id = p_id and status = 'sending' and started_at < now() - interval '5 minutes';
  update outbound_messages set status = 'sending', started_at = now(), attempts = attempts + 1,
         error_code = null, error = null
  where id = p_id and status in ('created', 'failed');
  return found;
end $$;

-- Ylläpito: myös jumiin jääneet lähetykset merkitään tuntemattomiksi.
create or replace function public.maintenance_cleanup() returns void
language plpgsql security definer set search_path = public as $$
begin
  update shifts set ended_at = started_at + interval '12 hours', auto_closed = true
  where ended_at is null and started_at < now() - interval '12 hours';
  delete from location_pings where recorded_at < now() - interval '30 days';
  delete from public_request_log where created_at < now() - interval '1 day';
  update outbound_messages set status = 'unknown', finished_at = now(), error_code = 'interrupted',
         error = 'Lähetys keskeytyi. Tarkista Lähetetyt-kansio ennen uudelleenlähetystä.'
  where status = 'sending' and started_at < now() - interval '5 minutes';
end $$;

-- Julkinen bränditieto osoitteen perusteella: vain välttämättömät tiedot.
create function public._branding_by_host(p_host text) returns table (name text, logo_path text, icon_path text, brand_color text)
language sql stable security definer set search_path = public as $$
  select o.name, o.logo_path, o.icon_path, o.brand_color
  from organizations o
  where o.custom_domain = lower(p_host) or o.slug = split_part(lower(p_host), '.', 1)
  order by (o.custom_domain = lower(p_host)) desc nulls last
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Storage: dokumentit ja brändikuvat vain service rolella. Lataus allekirjoitetuilla URL:eilla.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 20971520, array['application/pdf'])
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Funktioiden oikeudet
-- ---------------------------------------------------------------------------

revoke execute on function public._immutable() from public, anon, authenticated;
revoke execute on function public._mail_secret_set(uuid, text) from public, anon, authenticated;
revoke execute on function public._mail_secret_get(uuid) from public, anon, authenticated;
revoke execute on function public._mail_secret_delete(uuid) from public, anon, authenticated;
revoke execute on function public._register_document(uuid, text, uuid, int, text, text, int, uuid) from public, anon, authenticated;
revoke execute on function public._issue_quote_link(uuid, int, uuid) from public, anon, authenticated;
revoke execute on function public._quote_by_token(text) from public, anon, authenticated;
revoke execute on function public.customer_respond_quote(text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public._claim_outbound(uuid) from public, anon, authenticated;
revoke execute on function public._branding_by_host(text) from public, anon, authenticated;
revoke execute on function public._can_see_entity(uuid, text, uuid) from public, anon;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
  loop
    execute format('revoke execute on function %s from anon', r.sig);
  end loop;
end $$;

grant execute on function public._mail_secret_set(uuid, text), public._mail_secret_get(uuid), public._mail_secret_delete(uuid),
  public._register_document(uuid, text, uuid, int, text, text, int, uuid), public._issue_quote_link(uuid, int, uuid),
  public._quote_by_token(text), public.customer_respond_quote(text, text, text, text, text, text),
  public._claim_outbound(uuid), public._branding_by_host(text)
  to service_role;

do $$
begin
  alter publication supabase_realtime add table public.outbound_messages, public.quote_responses;
exception when undefined_object then
  raise notice 'supabase_realtime-julkaisua ei ole';
end $$;
