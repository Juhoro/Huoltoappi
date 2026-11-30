-- Yritysten välisen eristyksen kovennukset (löydetty tenant_isolation.test.sql -testillä).

-- 1. visit_duration oli SECURITY DEFINER ja luki jobs-taulua kutsujan antamasta rivistä.
--    Toisen yrityksen käyttäjä pystyi rakentamaan job_visits-rivin vieraalla job_id:llä ja
--    lukemaan sen työn tuntiarvion. Kutsujan oikeuksin RLS rajaa jobs-luvun normaalisti.
--    _next_free_time on SECURITY DEFINER, joten sen sisällä kutsu näkee edelleen kaiken tarvittavan.
alter function public.visit_duration(public.job_visits) security invoker;

-- 2. Postgres antaa uusille funktioille oletuksena EXECUTE-oikeuden PUBLIC-roolille, joten
--    aiempi "revoke ... from anon" ei riittänyt: kirjautumaton pystyi kutsumaan esim.
--    set_entitlement- ja approve_billing-funktioita. Ne pysähtyivät sisäiseen tarkistukseen,
--    mutta suojaus ei saa olla yhden kerroksen varassa.
--    Poikkeus: RLS-sääntöjen käyttämät apurit (is_member, has_role ...) on pidettävä
--    kutsuttavina, koska säännöt suoritetaan kyselijän oikeuksin. Kirjautumattomalle ne
--    palauttavat aina false.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef
      and p.prorettype <> 'trigger'::regtype
      and not exists (
        select 1 from pg_policies pol
        where pol.qual ~ ('\m' || p.proname || '\s*\(') or pol.with_check ~ ('\m' || p.proname || '\s*\(')
      )
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
  end loop;
end $$;

-- Tulevat funktiot: ei automaattista oikeutta PUBLIC- eikä anon-roolille.
-- Kirjautuneelle (authenticated) ja service_rolelle Supabase antaa oikeuden edelleen.
alter default privileges for role postgres in schema public revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
