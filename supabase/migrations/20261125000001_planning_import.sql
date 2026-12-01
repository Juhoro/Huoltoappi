-- Suunnittelun siirrot, laskutus Tarjouslaskennan puolelle, tukun tuonti molemmista moduuleista
-- ja tukkuhaun valokuvatunnistus.

-- ---------------------------------------------------------------------------
-- Suunnittelu: työ on kalenterissa kerran per raahaus, ja sen voi palauttaa delegoimattomiin
-- ---------------------------------------------------------------------------

-- Raahaus listasta: jos työllä on jo suunniteltu käynti, se siirretään. Uutta ei luoda.
-- (Useampi käynti samalle työlle lisätään tarkoituksella työn omalta sivulta.)
create function public.plan_job(p_job_id uuid, p_user_id uuid, p_date date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_job jobs; v_visit uuid;
begin
  select * into v_job from jobs where id = p_job_id for update; -- rinnakkaiset raahaukset jonoon
  if not found then raise exception 'Työtä ei löydy'; end if;
  perform _require_dispatch(v_job.organization_id);
  select id into v_visit from job_visits where job_id = p_job_id and status = 'planned' order by visit_date, created_at limit 1;
  return assign_visit(p_job_id, p_user_id, p_date, v_visit);
end $$;

-- Käynnin peruminen palauttaa työn delegoimattomaksi, jos muita käyntejä ei jää.
create or replace function public.cancel_visit(p_visit_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_v job_visits; v_job jobs;
begin
  select j.* into v_job from jobs j join job_visits v on v.job_id = j.id where v.id = p_visit_id for update of j;
  if not found then raise exception 'Käyntiä ei löydy'; end if;
  perform _require_dispatch(v_job.organization_id);
  select * into v_v from job_visits where id = p_visit_id for update;
  if v_v.status = 'cancelled' then return; end if;
  if v_v.status <> 'planned' then raise exception 'Aloitettua tai tehtyä käyntiä ei voi perua'; end if;
  update job_visits set status = 'cancelled' where id = p_visit_id;
  if v_job.status = 'scheduled' and not exists (
    select 1 from job_visits where job_id = v_job.id and status in ('planned', 'in_progress', 'done')
  ) then
    perform _set_job_status(v_job, 'draft', 'Palautettu delegoimattomiin');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Laskutus: Tarjouslaskennan käyttäjä näkee ja käsittelee valmistuneet työt
-- ---------------------------------------------------------------------------

create function public.can_bill(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select can_dispatch(p_org) or (has_module(p_org, 'service') and can_quote(p_org));
$$;

create function public.can_bill_job(p_job uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from jobs where id = p_job and status in ('done', 'billable', 'invoiced') and can_bill(organization_id));
$$;

create policy jobs_billing on public.jobs for select
  using (status in ('done', 'billable', 'invoiced') and can_bill(organization_id));
create policy usage_billing on public.material_usage for select using (can_bill_job(job_id));
create policy extra_work_billing on public.job_extra_work for select using (can_bill_job(job_id));
create policy reports_billing on public.job_reports for select using (can_bill_job(job_id));
create policy time_billing on public.time_entries for select using (can_bill_job(job_id));

create function public._require_billing(p_org uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not can_bill(p_org) then
    raise exception 'Ei oikeutta laskutukseen' using errcode = '42501';
  end if;
end $$;

create or replace function public._set_job_status(p_job public.jobs, p_to text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_ok boolean;
  v_admin boolean := can_dispatch(p_job.organization_id);
  v_bill boolean := can_bill(p_job.organization_id);
begin
  if p_job.status = p_to then
    return;
  end if;
  v_ok := case
    when p_job.status = 'draft' and p_to in ('scheduled') then true
    when p_job.status = 'scheduled' and p_to in ('in_progress', 'waiting', 'draft') then true
    when p_job.status = 'in_progress' and p_to in ('waiting', 'done', 'scheduled') then true
    when p_job.status = 'waiting' and p_to in ('scheduled', 'in_progress', 'done') then true
    when p_job.status = 'done' and p_to = 'billable' and v_bill then true
    when p_job.status = 'done' and p_to = 'in_progress' and v_admin then true
    when p_job.status = 'billable' and p_to = 'invoiced' and v_bill then true
    when p_job.status = 'billable' and p_to = 'done' and v_admin then true
    else false
  end;
  if not v_ok then
    raise exception 'Tilasiirtymä % -> % ei ole sallittu', p_job.status, p_to using errcode = 'check_violation';
  end if;
  update jobs set
    status = p_to,
    waiting_reason = case when p_to = 'waiting' then p_note else null end,
    completed_at = case when p_to = 'done' then now() when p_to in ('in_progress', 'scheduled') then null else completed_at end,
    billable_at = case when p_to = 'billable' then now() when p_to = 'done' then null else billable_at end,
    invoiced_at = case when p_to = 'invoiced' then now() else invoiced_at end
  where id = p_job.id;
  insert into job_status_events (organization_id, job_id, from_status, to_status, note, actor)
  values (p_job.organization_id, p_job.id, p_job.status, p_to, p_note, auth.uid());
end $$;

create or replace function public.approve_billing(p_job_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_job jobs;
begin
  select * into v_job from jobs where id = p_job_id for update;
  if not found then raise exception 'Työtä ei löydy'; end if;
  perform _require_billing(v_job.organization_id);
  if exists (select 1 from job_extra_work where job_id = p_job_id and status = 'pending') then
    raise exception 'Työssä on käsittelemättömiä lisätöitä';
  end if;
  perform _set_job_status(v_job, 'billable', null);
end $$;

create or replace function public.mark_invoiced(p_job_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare v_job jobs; v_n int := 0;
begin
  for v_job in select * from jobs where id = any(p_job_ids) and status = 'billable' for update loop
    perform _require_billing(v_job.organization_id);
    perform _set_job_status(v_job, 'invoiced', null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Tukun hinnasto ja tuotelistaus: tuonti kummastakin moduulista.
-- Työnjohto käsittelee ostohinnastoja; myyntihinnastot ovat vain Tarjouslaskennan.
-- ---------------------------------------------------------------------------

create function public.can_price_list(p_list uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from price_lists l where l.id = p_list
      and (can_quote(l.organization_id) or (l.kind = 'purchase' and can_dispatch(l.organization_id)))
  );
$$;

create policy price_lists_dispatch on public.price_lists for all
  using (kind = 'purchase' and can_dispatch(organization_id))
  with check (kind = 'purchase' and can_dispatch(organization_id));
create policy price_list_versions_dispatch on public.price_list_versions for select using (can_price_list(price_list_id));
create policy price_list_items_dispatch on public.price_list_items for select using (
  exists (select 1 from public.price_list_versions v where v.id = version_id and can_price_list(v.price_list_id))
);
create policy price_lists_dispatch_read on storage.objects for select to authenticated using (
  bucket_id = 'price-lists' and public.can_dispatch(((storage.foldername(name))[1])::uuid)
  and public.can_price_list(((storage.foldername(name))[2])::uuid)
);
create policy price_lists_dispatch_write on storage.objects for insert to authenticated with check (
  bucket_id = 'price-lists' and public.can_dispatch(((storage.foldername(name))[1])::uuid)
  and public.can_price_list(((storage.foldername(name))[2])::uuid)
);

create function public._require_price_list(p_list uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not can_price_list(p_list) then
    raise exception 'Ei oikeutta hinnastoon' using errcode = '42501';
  end if;
end $$;

-- Pelkässä tuotelistauksessa ei ole hintaa; viivakoodi auttaa tukkuhaun tunnistuksessa.
alter table public.price_list_items alter column price drop not null;
alter table public.price_list_items add column ean text;

create or replace function public.start_price_list_import(p_price_list_id uuid, p_file_path text, p_file_name text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_l price_lists;
  v_ver uuid;
  v_task uuid;
begin
  select * into v_l from price_lists where id = p_price_list_id;
  if not found then raise exception 'Hinnastoa ei löydy'; end if;
  perform _require_price_list(p_price_list_id);
  if split_part(p_file_path, '/', 1) <> v_l.organization_id::text or split_part(p_file_path, '/', 2) <> p_price_list_id::text then
    raise exception 'Virheellinen tiedostopolku' using errcode = '42501';
  end if;
  insert into price_list_versions (organization_id, price_list_id, version, status, file_path, file_name, created_by)
  values (v_l.organization_id, p_price_list_id,
          coalesce((select max(version) + 1 from price_list_versions where price_list_id = p_price_list_id), 1),
          'validating', p_file_path, p_file_name, auth.uid())
  returning id into v_ver;
  insert into background_tasks (organization_id, kind, payload, created_by)
  values (v_l.organization_id, 'price_list_import', jsonb_build_object('version_id', v_ver), auth.uid())
  returning id into v_task;
  return jsonb_build_object('version_id', v_ver, 'task_id', v_task);
end $$;

-- Rivien linkitys tuotteisiin tietokannassa (toimii isoillakin tuoterekistereillä).
create function public._link_price_items(p_version uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int; v_org uuid;
begin
  select organization_id into v_org from price_list_versions where id = p_version;
  update price_list_items i set product_id = p.id
  from products p
  where i.version_id = p_version and i.product_id is null and p.organization_id = v_org and p.sku = i.sku;
  select count(*) into v_n from price_list_items where version_id = p_version and product_id is not null;
  update price_list_versions set matched_count = v_n where id = p_version;
  return v_n;
end $$;

-- Viivakoodit tuotteille vasta käyttöönotossa. Olemassa olevaa kytkentää ei muuteta.
create function public._link_price_barcodes(p_version uuid) returns void
language sql security definer set search_path = public as $$
  insert into product_barcodes (organization_id, product_id, code, normalized_code)
  select i.organization_id, i.product_id, i.ean, normalize_barcode(i.ean)
  from price_list_items i
  where i.version_id = p_version and i.product_id is not null and coalesce(i.ean, '') <> ''
  on conflict (organization_id, normalized_code) do nothing;
$$;

create or replace function public.activate_price_list_version(p_version_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_v price_list_versions;
begin
  select * into v_v from price_list_versions where id = p_version_id for update;
  if not found then raise exception 'Versiota ei löydy'; end if;
  perform _require_price_list(v_v.price_list_id);
  if v_v.status = 'active' then return; end if;
  if v_v.status <> 'ready' then
    raise exception 'Vain hyväksytysti tarkistetun version voi ottaa käyttöön';
  end if;
  perform _link_price_items(p_version_id);
  perform _link_price_barcodes(p_version_id);
  update price_list_versions set status = 'archived'
  where price_list_id = v_v.price_list_id and status = 'active';
  update price_list_versions set status = 'active', activated_at = now(), activated_by = auth.uid() where id = p_version_id;
  perform _audit(v_v.organization_id, 'activate_price_list', 'price_list_version', p_version_id,
                 jsonb_build_object('price_list_id', v_v.price_list_id, 'version', v_v.version));
end $$;

create or replace function public.create_products_from_price_list(p_version_id uuid, p_category text default 'sähkö')
returns int
language plpgsql security definer set search_path = public as $$
declare v_v price_list_versions; v_n int;
begin
  select * into v_v from price_list_versions where id = p_version_id;
  if not found then raise exception 'Versiota ei löydy'; end if;
  perform _require_price_list(v_v.price_list_id);
  if v_v.status not in ('ready', 'active') then raise exception 'Tarkista tiedosto ensin'; end if;
  if p_category not in ('sähkö', 'lvi', 'muu') then raise exception 'Tuntematon kategoria'; end if;
  with ins as (
    insert into products (organization_id, name, sku_type, sku, unit, price, category)
    select distinct on (i.sku) v_v.organization_id, i.name,
           case p_category when 'sähkö' then 'sahkonumero' when 'lvi' then 'lvinumero' else 'other' end,
           i.sku, i.unit, 0, p_category
    from price_list_items i
    where i.version_id = p_version_id and i.product_id is null
      and not exists (select 1 from products p where p.organization_id = v_v.organization_id and p.sku = i.sku)
    returning id
  )
  select count(*) into v_n from ins;
  perform _link_price_items(p_version_id);
  if v_v.status = 'active' then perform _link_price_barcodes(p_version_id); end if;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Tukkuhaku: valokuvasta tunnistettu tai tuotelistasta valittu tuote
-- ---------------------------------------------------------------------------

alter table public.material_picks drop constraint material_picks_source_check;
alter table public.material_picks add constraint material_picks_source_check check (source in ('scan', 'manual', 'return', 'photo'));

-- Työlle haettu tuote, jota ei ollut tarvelistalla: lisätään tarve ja kirjataan haku samalla.
create function public.record_extra_pick(p_event_id uuid, p_job_id uuid, p_product_id uuid, p_qty numeric, p_source text default 'manual')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_job jobs; v_p products; v_jm uuid;
begin
  if exists (select 1 from material_picks where event_id = p_event_id) then
    return jsonb_build_object('status', 'duplicate');
  end if;
  v_job := _require_job(p_job_id);
  if v_job.status in ('done', 'billable', 'invoiced') then raise exception 'Työ on jo valmis'; end if;
  if coalesce(p_qty, 0) <= 0 then raise exception 'Määrä puuttuu'; end if;
  if p_source not in ('manual', 'photo', 'scan') then raise exception 'Tuntematon lähde'; end if;
  select * into v_p from products where id = p_product_id and organization_id = v_job.organization_id;
  if not found then raise exception 'Tuotetta ei löydy'; end if;
  select id into v_jm from job_materials where job_id = p_job_id and product_id = p_product_id limit 1;
  if v_jm is null then
    insert into job_materials (organization_id, job_id, product_id, description, unit, qty_needed)
    values (v_job.organization_id, p_job_id, p_product_id, v_p.name, v_p.unit, p_qty) returning id into v_jm;
  end if;
  insert into material_picks (organization_id, job_material_id, qty, source, event_id, picked_by)
  values (v_job.organization_id, v_jm, p_qty, p_source, p_event_id, auth.uid());
  return jsonb_build_object('status', 'ok');
end $$;

revoke execute on function public._require_billing(uuid), public._require_price_list(uuid), public._link_price_items(uuid),
  public._link_price_barcodes(uuid) from public, anon, authenticated;
grant execute on function public._link_price_items(uuid) to service_role;
revoke execute on function public.plan_job(uuid, uuid, date), public.record_extra_pick(uuid, uuid, uuid, numeric, text) from public, anon;
grant execute on function public.plan_job(uuid, uuid, date), public.record_extra_pick(uuid, uuid, uuid, numeric, text) to authenticated;
-- RLS-sääntöjen apurit (palauttavat kirjautumattomalle aina false).
grant execute on function public.can_bill(uuid), public.can_bill_job(uuid), public.can_price_list(uuid) to anon, authenticated, service_role;
