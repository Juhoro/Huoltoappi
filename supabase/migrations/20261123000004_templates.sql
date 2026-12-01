-- Yrityskohtaiset Word-pohjat (valinnainen; oletus = sisäänrakennettu pohja).
-- Pohja täytetään palvelimella paikkamerkeillä ja muunnetaan PDF:ksi (Gotenberg). Lähetetyn
-- tarjouksen PDF on muuttumaton kuten ennenkin; documents.template_id kertoo käytetyn pohjan.

create table public.document_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null default 'quote' check (kind in ('quote', 'report')),
  name text not null check (length(trim(name)) between 1 and 120),
  version int not null default 1,
  storage_path text not null unique,
  file_name text,
  size_bytes int,
  tags text[] not null default '{}',
  warnings jsonb not null default '[]'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  unique (organization_id, id)
);
create unique index document_templates_one_active on public.document_templates (organization_id, kind) where status = 'active';

alter table public.documents add column template_id uuid references public.document_templates(id) on delete set null;

alter table public.document_templates enable row level security;
-- Tarjouspohjat näkevät tarjouksia tekevät (tieto siitä, millä pohjalla PDF syntyy); muutokset palvelimen kautta.
create policy templates_read on public.document_templates for select
  using (is_admin(organization_id) or can_quote(organization_id) or is_platform_admin());
revoke insert, update, delete on public.document_templates from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
values ('templates', 'templates', false, 5242880)
on conflict (id) do nothing;

-- Dokumentti pysyy muuttumattomana. Ainoa sallittu muutos: käytetyn pohjan merkintä kerran (null -> pohja).
create function public._documents_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.template_id is null and new.template_id is not null
     and (to_jsonb(new) - 'template_id') = (to_jsonb(old) - 'template_id') then
    return new;
  end if;
  raise exception 'documents on muuttumaton' using errcode = 'check_violation';
end $$;
drop trigger documents_immutable on public.documents;
create trigger documents_immutable before update or delete on public.documents
for each row execute function public._documents_guard();

create function public._set_document_template(p_document uuid, p_template uuid) returns void
language sql security definer set search_path = public as $$
  update documents set template_id = p_template where id = p_document and template_id is null;
$$;
revoke execute on function public._set_document_template(uuid, uuid), public._documents_guard() from public, anon, authenticated;
grant execute on function public._set_document_template(uuid, uuid) to service_role;
