-- Työllä on käyntien määrä (oletus 1). Suunnittelemattomissa työ on yksi kortti, jossa näkyvät
-- kalenteriin vielä raahaamattomat käynnit. Raahaus kuluttaa yhden käynnin, peruminen palauttaa sen.

alter table public.jobs add column planned_visits int not null default 1 check (planned_visits between 1 and 50);

update public.jobs j set planned_visits = greatest(1, least(50,
  (select count(*) from public.job_visits v where v.job_id = j.id and v.status <> 'cancelled')));

-- Työn sivulta lisätty käynti kasvattaa määrää, jos paikkoja ei ole jäljellä.
create function public._grow_planned_visits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update jobs set planned_visits = n.c
  from (select least(50, count(*))::int as c from job_visits where job_id = new.job_id and status <> 'cancelled') n
  where jobs.id = new.job_id and jobs.planned_visits < n.c;
  return new;
end $$;
create trigger job_visits_grow after insert on public.job_visits
for each row execute function public._grow_planned_visits();

create or replace function public.plan_job(p_job_id uuid, p_user_id uuid, p_date date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_job jobs; v_visit uuid; v_n int; v_open int;
begin
  select * into v_job from jobs where id = p_job_id for update; -- rinnakkaiset raahaukset jonoon
  if not found then raise exception 'Työtä ei löydy'; end if;
  perform _require_dispatch(v_job.organization_id);
  select count(*), count(*) filter (where status in ('planned', 'in_progress')) into v_n, v_open
  from job_visits where job_id = p_job_id and status <> 'cancelled';
  -- Uusi käynti vain, jos niitä on jäljellä. Odottava työ, jonka käynnit on tehty, saa jatkokäynnin.
  -- Muuten siirretään olemassa olevaa käyntiä, jotta työ ei monistu kalenteriin.
  if v_n >= v_job.planned_visits and v_open > 0 then
    select id into v_visit from job_visits where job_id = p_job_id and status = 'planned' order by visit_date, created_at limit 1;
    if v_visit is null then raise exception 'Kaikki työn käynnit on jo suunniteltu'; end if;
  end if;
  return assign_visit(p_job_id, p_user_id, p_date, v_visit);
end $$;

create function public.set_planned_visits(p_job_id uuid, p_count int) returns void
language plpgsql security definer set search_path = public as $$
declare v_job jobs; v_n int;
begin
  select * into v_job from jobs where id = p_job_id for update;
  if not found then raise exception 'Työtä ei löydy'; end if;
  perform _require_dispatch(v_job.organization_id);
  select count(*) into v_n from job_visits where job_id = p_job_id and status <> 'cancelled';
  if p_count is null or p_count < greatest(1, v_n) or p_count > 50 then
    raise exception 'Käyntejä pitää olla vähintään % ja enintään 50', greatest(1, v_n);
  end if;
  update jobs set planned_visits = p_count where id = p_job_id;
end $$;

revoke execute on function public._grow_planned_visits() from public, anon, authenticated;
revoke execute on function public.set_planned_visits(uuid, int) from public, anon;
grant execute on function public.set_planned_visits(uuid, int) to authenticated;
