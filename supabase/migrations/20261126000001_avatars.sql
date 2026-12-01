-- Profiilikuva: pieni neliökuva suoraan profiilissa, joten sama RLS (shares_org) rajaa näkyvyyden.
-- Vain bittikarttakuva data-URL:na tai sovelluksen oma demokuva; muoto tarkistetaan tietokannassa.
alter table public.profiles add column avatar text check (
  char_length(avatar) <= 90000 and (
    avatar ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$' or avatar ~ '^/avatars/[a-z0-9-]+\.svg$'
  )
);

create function public.set_avatar(p_user uuid, p_avatar text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not (
    p_user = auth.uid() or exists (
      select 1 from organization_members m where m.user_id = p_user and is_admin(m.organization_id)
    )
  ) then
    raise exception 'Ei oikeutta vaihtaa kuvaa' using errcode = '42501';
  end if;
  update profiles set avatar = p_avatar where id = p_user;
end $$;
revoke execute on function public.set_avatar(uuid, text) from public, anon;
grant execute on function public.set_avatar(uuid, text) to authenticated;
