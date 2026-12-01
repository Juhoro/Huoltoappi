-- Fontti ja tekstin koko yrityksen ilmeeseen, sekä yksinkertaistettu käyntimalli: työllä on yksi
-- aikataulutettu käynti kerrallaan. Jatkokäynti = työ delegoidaan uudelleen tai tehdään uutena työnä.

-- ---------------------------------------------------------------------------
-- Fontti
-- ---------------------------------------------------------------------------
alter table public.organizations
  add column font text not null default 'system'
    check (font in ('system', 'inter', 'roboto', 'open-sans', 'lato', 'montserrat', 'poppins', 'nunito', 'merriweather')),
  add column font_scale numeric(3,2) not null default 1 check (font_scale in (0.94, 1, 1.1, 1.2));

create or replace function public._guard_org_features() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Palvelinavain ja ylläpito ohittavat (esim. paketin lasku tai asennus).
  if auth.uid() is null or is_platform_admin() then return new; end if;
  if (new.brand_color is distinct from old.brand_color or new.logo_path is distinct from old.logo_path
      or new.icon_path is distinct from old.icon_path or new.font is distinct from old.font
      or new.font_scale is distinct from old.font_scale) and not has_feature(new.id, 'branding') then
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

drop function public._branding_by_host(text);
create function public._branding_by_host(p_host text) returns table (name text, logo_path text, icon_path text, brand_color text, font text)
language sql stable security definer set search_path = public as $$
  select o.name, o.logo_path, o.icon_path, o.brand_color, o.font
  from organizations o
  where (o.custom_domain = lower(p_host) or o.slug = split_part(lower(p_host), '.', 1))
    and has_feature(o.id, 'own_domain') and has_feature(o.id, 'branding')
  order by (o.custom_domain = lower(p_host)) desc nulls last
  limit 1;
$$;
revoke execute on function public._branding_by_host(text) from public, anon, authenticated;
grant execute on function public._branding_by_host(text) to service_role;

-- ---------------------------------------------------------------------------
-- Käynnit: yksi aikataulu kerrallaan
-- ---------------------------------------------------------------------------
drop trigger job_visits_grow on public.job_visits;
drop function public._grow_planned_visits();
drop function public.set_planned_visits(uuid, int);
alter table public.jobs drop column planned_visits;

create or replace function public.plan_job(p_job_id uuid, p_user_id uuid, p_date date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_job jobs; v_visit uuid;
begin
  select * into v_job from jobs where id = p_job_id for update; -- rinnakkaiset raahaukset jonoon
  if not found then raise exception 'Työtä ei löydy'; end if;
  perform _require_dispatch(v_job.organization_id);
  if v_job.status in ('done', 'billable', 'invoiced') then raise exception 'Työ on jo valmis'; end if;
  -- Suunniteltu aika siirtyy; tehty käynti säilyy historiassa ja uusi delegointi lisätään sen perään.
  select id into v_visit from job_visits where job_id = p_job_id and status = 'planned' order by visit_date, created_at limit 1;
  return assign_visit(p_job_id, p_user_id, p_date, v_visit);
end $$;

-- Kesken jäänyt työ: oma aikataulu päättyy, ja työ palaa suunnitteluun odottamaan uutta delegointia.
create or replace function public.set_job_waiting(p_job_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_job jobs;
begin
  v_job := _require_job(p_job_id);
  update time_entries set ended_at = now() where job_id = p_job_id and user_id = auth.uid() and ended_at is null;
  update job_visits set status = 'done' where job_id = p_job_id and assigned_to = auth.uid() and status = 'in_progress';
  perform _set_job_status(v_job, 'waiting', p_reason);
end $$;

-- Valmistunut työ ei jätä aikatauluun käyntejä, joita ei tehdä.
create or replace function public.complete_job(p_job_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_job jobs;
begin
  v_job := _require_job(p_job_id);
  if v_job.status in ('done', 'billable', 'invoiced') then return; end if;
  update time_entries set ended_at = now() where job_id = p_job_id and ended_at is null;
  update job_visits set status = 'done' where job_id = p_job_id and status = 'in_progress';
  -- Ilman ajanottoa valmistunut: oma (tai työnjohdon kuittaamana ensimmäinen) suunniteltu käynti on tehty.
  if not exists (select 1 from job_visits where job_id = p_job_id and status = 'done' and visit_date >= current_date) then
    update job_visits set status = 'done' where id = (
      select id from job_visits where job_id = p_job_id and status = 'planned'
        and (assigned_to = auth.uid() or can_dispatch(organization_id))
      order by (assigned_to = auth.uid()) desc, visit_date limit 1
    );
  end if;
  update job_visits set status = 'cancelled' where job_id = p_job_id and status = 'planned';
  if v_job.status in ('draft', 'scheduled') then
    if v_job.status = 'draft' then
      perform _set_job_status(v_job, 'scheduled', null);
      select * into v_job from jobs where id = p_job_id;
    end if;
    perform _set_job_status(v_job, 'in_progress', null);
    select * into v_job from jobs where id = p_job_id;
  end if;
  perform _set_job_status(v_job, 'done', null);
end $$;

-- ---------------------------------------------------------------------------
-- Jatko uutena työnä: aika lasketaan yhteen alkuperäisen työn kanssa
-- ---------------------------------------------------------------------------
alter table public.jobs add column parent_job_id uuid;
alter table public.jobs add constraint jobs_parent_fk foreign key (organization_id, parent_job_id)
  references public.jobs(organization_id, id) on delete set null (parent_job_id);
create index jobs_parent_idx on public.jobs (parent_job_id) where parent_job_id is not null;

create function public.link_follow_up(p_job_id uuid, p_parent_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_job jobs; v_parent jobs;
begin
  select * into v_parent from jobs where id = p_parent_id for update;
  select * into v_job from jobs where id = p_job_id for update;
  if v_job.id is null or v_parent.id is null or v_job.id = v_parent.id or v_job.organization_id <> v_parent.organization_id then
    raise exception 'Työtä ei löydy';
  end if;
  perform _require_dispatch(v_job.organization_id);
  -- Ketju pidetään tasaisena: kaikki jatkot viittaavat alkuperäiseen työhön.
  update jobs set parent_job_id = coalesce(v_parent.parent_job_id, v_parent.id) where id = p_job_id;
  -- Odottava työ päättyy, koska se jatkuu uutena työnä.
  if v_parent.status = 'waiting' then
    update job_visits set status = 'cancelled' where job_id = v_parent.id and status = 'planned';
    perform _set_job_status(v_parent, 'done', 'Jatkuu uutena työnä');
  end if;
end $$;
revoke execute on function public.link_follow_up(uuid, uuid) from public, anon;
grant execute on function public.link_follow_up(uuid, uuid) to authenticated;
