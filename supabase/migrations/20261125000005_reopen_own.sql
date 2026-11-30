-- Asentaja voi palauttaa itse hoitamansa työn työn alle saman päivän aikana (Suomen aikaa),
-- kunhan sitä ei ole vielä hyväksytty laskutettavaksi.
create function public.reopen_own_job(p_job_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_job jobs;
begin
  select * into v_job from jobs where id = p_job_id for update;
  if not found or not is_field(v_job.organization_id) or not exists (
    select 1 from job_visits where job_id = p_job_id and assigned_to = auth.uid() and status <> 'cancelled'
  ) then
    raise exception 'Työtä ei löydy tai ei oikeutta' using errcode = '42501';
  end if;
  if v_job.status = 'in_progress' then return; end if; -- toistettu painallus
  if v_job.status <> 'done' then
    raise exception 'Työ on jo käsitelty laskutuksessa. Ota yhteys työnjohtoon.';
  end if;
  if (v_job.completed_at at time zone 'Europe/Helsinki')::date is distinct from (now() at time zone 'Europe/Helsinki')::date then
    raise exception 'Työn voi palauttaa vain valmistumispäivänä. Ota yhteys työnjohtoon.';
  end if;
  update jobs set status = 'in_progress', completed_at = null where id = p_job_id;
  -- Oma viimeisin käynti takaisin käyntiin; muiden käynnit jäävät ennalleen.
  update job_visits set status = 'in_progress' where id = (
    select id from job_visits where job_id = p_job_id and assigned_to = auth.uid() and status = 'done'
    order by (visit_date <= current_date) desc, visit_date desc limit 1
  );
  insert into job_status_events (organization_id, job_id, from_status, to_status, note, actor)
  values (v_job.organization_id, p_job_id, 'done', 'in_progress', 'Asentaja palautti työn alle', auth.uid());
end $$;
revoke execute on function public.reopen_own_job(uuid) from public, anon;
grant execute on function public.reopen_own_job(uuid) to authenticated;
