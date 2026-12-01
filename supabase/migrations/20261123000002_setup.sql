-- Ensiasennus: tyhjään tietokantaan luodaan ensimmäinen yritys ja pääkäyttäjä asennusavaimella.
-- Rivi id = 1 voidaan lisätä vain kerran, joten asennus ei voi tapahtua kahdesti (myöskään samanaikaisesti).
create table public.app_setup (
  id int primary key check (id = 1),
  done_at timestamptz not null default now(),
  organization_id uuid references public.organizations(id) on delete set null,
  mode text not null check (mode in ('shared', 'single'))
);
alter table public.app_setup enable row level security; -- ei selainpolicyjä: vain palvelinavain
revoke all on public.app_setup from anon, authenticated;
