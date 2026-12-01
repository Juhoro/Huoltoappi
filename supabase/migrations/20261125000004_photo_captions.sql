-- Työn kuville kuvaus (kirjoitettu tai saneltu). Kuvan lisääjä tai työnjohto voi muuttaa sen.
alter table public.job_attachments add column caption text check (char_length(caption) <= 1000);

create function public.set_attachment_caption(p_id uuid, p_caption text) returns void
language plpgsql security definer set search_path = public as $$
declare v_a job_attachments; v_org uuid;
begin
  select * into v_a from job_attachments where id = p_id;
  if not found or not can_see_job(v_a.job_id) then raise exception 'Kuvaa ei löydy' using errcode = '42501'; end if;
  v_org := v_a.organization_id;
  if v_a.created_by is distinct from auth.uid() and not can_dispatch(v_org) then
    raise exception 'Vain kuvan lisääjä tai työnjohto voi muuttaa kuvausta' using errcode = '42501';
  end if;
  update job_attachments set caption = nullif(left(trim(p_caption), 1000), '') where id = p_id;
end $$;
revoke execute on function public.set_attachment_caption(uuid, text) from public, anon;
grant execute on function public.set_attachment_caption(uuid, text) to authenticated;
