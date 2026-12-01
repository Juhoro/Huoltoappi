-- Pyyntökanavat: yrityksen tarjous- ja huoltopyynnöt suoraan sovellukseen verkkosivulta,
-- Netlify Forms -lomakkeelta tai sähköpostista. Kanava kuuluu yritykselle ja toimii riippumatta
-- siitä, onko yrityksellä Tarjouslaskenta, Huoltoputki vai molemmat (Pyynnöt-lista on yhteinen).

create table public.request_channels (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('webhook', 'netlify', 'email')),
  name text not null check (length(trim(name)) between 1 and 120),
  enabled boolean not null default true,
  -- webhook/netlify: osoitteen avaimen SHA-256 (avain näytetään vain luontihetkellä)
  token_hash text unique check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
  -- email: vastaanotto-osoitteen tunniste pyynnot+<email_tag>@<domain>
  email_tag text unique check (email_tag is null or email_tag ~ '^[a-z0-9]{10,24}$'),
  secret_id uuid, -- Netlifyn JWS-salaisuus Vaultissa
  field_map jsonb not null default '{}'::jsonb,
  parse_with_ai boolean not null default true,
  last_received_at timestamptz,
  last_error text,
  last_fields text[] not null default '{}',
  received_count int not null default 0,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check ((kind = 'email') = (email_tag is not null))
);
create index on public.request_channels (organization_id);

alter table public.quote_requests
  add column channel_id uuid references public.request_channels(id) on delete set null,
  add column external_id text,
  add column extra jsonb not null default '{}'::jsonb,
  add constraint quote_requests_channel_external unique (channel_id, external_id);

create table public.quote_request_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  request_id uuid not null,
  path text not null unique,
  filename text not null,
  content_type text,
  size_bytes int,
  created_at timestamptz not null default now(),
  foreign key (organization_id, request_id) references public.quote_requests(organization_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- RLS: kanavat vain pääkäyttäjälle ja ylläpidolle; kirjoitus Edge Functionin kautta
-- ---------------------------------------------------------------------------
alter table public.request_channels enable row level security;
alter table public.quote_request_attachments enable row level security;

create policy channels_read on public.request_channels for select using (is_admin(organization_id) or is_platform_admin());
create policy request_files_read on public.quote_request_attachments for select
  using (can_quote(organization_id) or can_dispatch(organization_id));
revoke insert, update, delete on public.request_channels, public.quote_request_attachments from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
values ('request-files', 'request-files', false, 10485760)
on conflict (id) do nothing;
-- Polku: <organization_id>/<request_id>/<tiedosto>; luku toimiston käyttäjille, kirjoitus vain palvelimelta.
create policy request_files_storage_read on storage.objects for select to authenticated using (
  bucket_id = 'request-files'
  and (public.can_quote(((storage.foldername(name))[1])::uuid) or public.can_dispatch(((storage.foldername(name))[1])::uuid))
);

-- ---------------------------------------------------------------------------
-- Kanavaraja: paketin rajan ylittävät (vanhimmat ensin) pysähtyvät, eivät poistu.
-- ---------------------------------------------------------------------------
create function public._channel_active(p_channel uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with c as (select * from request_channels where id = p_channel and enabled),
  ranked as (
    select r.id, row_number() over (order by r.created_at, r.id) as n
    from request_channels r join c on r.organization_id = c.organization_id
    where r.enabled
  )
  select exists (select 1 from c)
    and (select case c.kind when 'netlify' then has_feature(c.organization_id, 'channels_netlify')
                            when 'email' then has_feature(c.organization_id, 'channels_email')
                            else true end from c)
    and coalesce((select n from ranked where id = p_channel) <= feature_limit((select organization_id from c), 'channel_limit'), true);
$$;

create function public._channel_secret_set(p_channel uuid, p_secret text) returns void
language plpgsql security definer set search_path = public, vault as $$
declare v_id uuid;
begin
  select secret_id into v_id from request_channels where id = p_channel;
  if v_id is not null and exists (select 1 from vault.secrets where id = v_id) then
    perform vault.update_secret(v_id, p_secret);
  else
    v_id := vault.create_secret(p_secret, 'channel-' || p_channel::text || '-' || gen_random_uuid()::text, 'Pyyntökanavan salaisuus');
    update request_channels set secret_id = v_id where id = p_channel;
  end if;
end $$;

create function public._channel_secret_get(p_channel uuid) returns text
language sql stable security definer set search_path = public, vault as $$
  select s.decrypted_secret from request_channels c join vault.decrypted_secrets s on s.id = c.secret_id where c.id = p_channel;
$$;

revoke execute on function public._channel_active(uuid), public._channel_secret_set(uuid, text), public._channel_secret_get(uuid)
  from public, anon, authenticated;
grant execute on function public._channel_active(uuid), public._channel_secret_set(uuid, text), public._channel_secret_get(uuid) to service_role;

do $$
begin
  alter publication supabase_realtime add table public.request_channels;
exception when undefined_object then
  raise notice 'supabase_realtime-julkaisua ei ole';
end $$;
