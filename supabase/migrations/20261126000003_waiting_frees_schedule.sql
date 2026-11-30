-- Kesken jäänyt työ vapautuu aina suunnitteluun: myös muiden kuin merkitsijän suunnitellut ajat
-- perutaan, koska työ delegoidaan uudelleen (tehdyt käynnit ja työaika säilyvät).
create or replace function public.set_job_waiting(p_job_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_job jobs;
begin
  v_job := _require_job(p_job_id);
  update time_entries set ended_at = now() where job_id = p_job_id and user_id = auth.uid() and ended_at is null;
  update job_visits set status = 'done' where job_id = p_job_id and assigned_to = auth.uid() and status = 'in_progress';
  update job_visits set status = 'cancelled' where job_id = p_job_id and status = 'planned';
  perform _set_job_status(v_job, 'waiting', p_reason);
end $$;
