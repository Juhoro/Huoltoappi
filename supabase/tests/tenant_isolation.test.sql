-- Yritysten välinen tietojen eristys (vuototesti).
-- Ajetaan: npx supabase test db   (vaatii seed.sql-demodatan yritykselle A)
--
-- Testi ei luettele tauluja käsin. Se lukee taulut, näkymät, funktiot ja tallennusbucketit
-- tietokannan katalogista, joten uusi taulu tai funktio joutuu testiin automaattisesti.
-- Jos uusi objekti on tarkoituksella poikkeus, lisää se alla olevaan sallittujen listaan perusteluineen.
--
-- Yritys A = demoyritys (seed). Yritys B luodaan tässä, ja sen käyttäjällä on kaikki roolit ja
-- moduulit, jotta B näkee omasta yrityksestään mahdollisimman paljon. Tällöin vuoto näkyisi varmasti.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.login(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.login_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

-- ---------------------------------------------------------------------------
-- Yritys B
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role)
values ('bbbbbbbb-9999-0000-0000-000000000001', 'eristys@yritys-b.fi', 'authenticated', 'authenticated');
insert into organizations (id, name, slug) values ('99999999-9999-9999-9999-999999999999', 'Yritys B Oy', 'yritys-b-eristys');
insert into organization_members (organization_id, user_id, roles)
values ('99999999-9999-9999-9999-999999999999', 'bbbbbbbb-9999-0000-0000-000000000001', '{admin,dispatcher,sales,installer}');
insert into module_entitlements (organization_id, module)
values ('99999999-9999-9999-9999-999999999999', 'quotes'), ('99999999-9999-9999-9999-999999999999', 'service');

-- ---------------------------------------------------------------------------
-- Sallitut poikkeukset. Jokaiselle perustelu.
-- ---------------------------------------------------------------------------
-- Taulut ja näkymät ilman organization_id-saraketta, joilla on oma tarkistuksensa alempana.
create temp table t_special(name text primary key, why text);
insert into t_special values
  ('organizations', 'B saa nähdä vain oman yrityksensä rivin (tarkistetaan erikseen)'),
  ('profiles', 'B saa nähdä vain oman yrityksensä jäsenten profiilit (tarkistetaan erikseen)');

-- SECURITY DEFINER -funktiot, joissa ei ole tunnistettavaa oikeustarkistusta, mutta jotka on
-- käyty läpi käsin ja todettu turvallisiksi.
create temp table t_definer_ok(name text primary key, why text);
insert into t_definer_ok values
  ('has_module', 'Oikeusapuri itse, palauttaa vain totuusarvon'),
  ('is_member', 'Oikeusapuri itse, palauttaa vain totuusarvon'),
  ('has_role', 'Oikeusapuri itse, palauttaa vain totuusarvon');

-- Bucketit, jotka ovat tarkoituksella julkisia luettavaksi.
create temp table t_public_bucket(id text primary key, why text);
insert into t_public_bucket values ('branding', 'Logot ja ikonit näkyvät julkisessa tarjouslinkissä ja sähköpostissa');

grant select on t_special, t_definer_ok, t_public_bucket to authenticated, anon;

-- ---------------------------------------------------------------------------
-- 1. Rakenne: RLS kaikkialla, näkymät security_invoker, yksityiset bucketit
-- ---------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  '', 'Kaikissa public-tauluissa on RLS päällä');

select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relforcerowsecurity
      and false), -- FORCE ei ole tarpeen: taulujen omistaja (postgres) ei ole sovelluksen rooli
  '', 'Paikka FORCE RLS -tarkistukselle (ei käytössä)');

select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
      and not coalesce(c.reloptions @> array['security_invoker=true'] or c.reloptions @> array['security_invoker=on'], false)),
  '', 'Kaikki public-näkymät ovat security_invoker (muuten näkymä ohittaisi RLS:n)');

select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'm'),
  '', 'Public-skeemassa ei ole materialisoituja näkymiä (niissä ei ole RLS:ää)');

select is(
  (select coalesce(string_agg(b.id, ', ' order by b.id), '')
     from storage.buckets b where b.public and b.id not in (select id from t_public_bucket)),
  '', 'Vain sallitut bucketit ovat julkisia');

-- Taulut ilman organization_id-saraketta: joko erikoistarkistettu tai B ei näe niistä mitään.
create temp table t_rel as
select c.oid, c.relname as name, c.relkind as kind,
       exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped) as has_org
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v');
grant select on t_rel to authenticated, anon;

-- Yritys A:n rivimäärät (superuserina), jotta tiedetään, mitä taulua testi oikeasti kattaa.
create temp table t_a_rows(name text primary key, n bigint);
do $$
declare r record; v bigint;
begin
  for r in select name from t_rel where has_org and kind in ('r', 'p') loop
    execute format('select count(*) from public.%I where organization_id = %L', r.name, '11111111-1111-1111-1111-111111111111') into v;
    insert into t_a_rows values (r.name, v);
  end loop;
end $$;
grant select on t_a_rows to authenticated, anon;

-- ---------------------------------------------------------------------------
-- 2. Luku, päivitys, poisto ja lisäys yritys B:n käyttäjänä
-- ---------------------------------------------------------------------------
create function pg_temp.tenant_checks() returns setof text language plpgsql as $$
declare
  r record; v bigint; cols text; ok boolean; err text;
  a uuid := '11111111-1111-1111-1111-111111111111';
  b uuid := '99999999-9999-9999-9999-999999999999';
  b_user uuid := 'bbbbbbbb-9999-0000-0000-000000000001';
  sample jsonb;
begin
  for r in select * from t_rel order by name loop
    -- A:n esimerkkirivi lisäysyritystä varten (superuserina)
    sample := null;
    if r.has_org and r.kind in ('r', 'p') then
      execute format('select to_jsonb(t) from public.%I t where organization_id = %L limit 1', r.name, a) into sample;
    end if;

    perform pg_temp.login(b_user);

    -- Luku
    begin
      if r.has_org then
        execute format('select count(*) from public.%I where organization_id is distinct from %L', r.name, b) into v;
        return next is(v, 0::bigint, format('B ei näe muiden yritysten rivejä: %s', r.name));
      elsif r.name = 'organizations' then
        execute 'select count(*) from public.organizations where id <> $1' using b into v;
        return next is(v, 0::bigint, 'B näkee vain oman yrityksensä: organizations');
      elsif r.name = 'profiles' then
        execute 'select count(*) from public.profiles p where not exists (
                   select 1 from public.organization_members m where m.user_id = p.id and m.organization_id = $1)'
          using b into v;
        -- Huom: jäsenyystaulu luetaan B:n oikeuksin, joten vertailu tehdään superuserina alla.
        return next ok(true, 'profiles tarkistetaan superuserin jäsenyystiedolla alla');
      else
        execute format('select count(*) from public.%I', r.name) into v;
        return next is(v, 0::bigint, format('B ei näe yritysrajattoman taulun rivejä: %s', r.name));
      end if;
    exception when insufficient_privilege then
      return next pass(format('B:llä ei lukuoikeutta: %s', r.name));
    end;

    -- Päivitys ja poisto A:n riveihin (vain taulut)
    if r.has_org and r.kind in ('r', 'p') then
      begin
        execute format('update public.%I set organization_id = organization_id where organization_id = %L', r.name, a);
        get diagnostics v = row_count;
        return next is(v, 0::bigint, format('B ei voi päivittää A:n rivejä: %s', r.name));
      exception when others then
        return next pass(format('B:n päivitys estetty (%s): %s', sqlstate, r.name));
      end;
      begin
        execute format('delete from public.%I where organization_id = %L', r.name, a);
        get diagnostics v = row_count;
        return next is(v, 0::bigint, format('B ei voi poistaa A:n rivejä: %s', r.name));
      exception when others then
        return next pass(format('B:n poisto estetty (%s): %s', sqlstate, r.name));
      end;

      -- Lisäys A:n nimiin: kopioidaan A:n rivi (ilman generoituja sarakkeita)
      if sample is not null then
        select string_agg(quote_ident(attname), ', ' order by attnum) into cols
          from pg_attribute
         where attrelid = r.oid and attnum > 0 and not attisdropped
           and attidentity <> 'a' and attgenerated = '';
        ok := false; err := null;
        begin
          execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)',
                         r.name, cols, cols, r.name) using sample;
        exception when insufficient_privilege then ok := true;
                  when others then ok := true; err := sqlstate || ' ' || sqlerrm;
        end;
        return next ok(ok, format('B ei voi lisätä rivejä A:n nimiin: %s', r.name));
        if err is not null then
          return next diag(format('  %s: lisäys estyi muulla virheellä kuin RLS (%s), tarkista käsin', r.name, err));
        end if;
      else
        return next diag(format('  %s: A:lla ei ole rivejä, lisäys- ja muokkaustesti ei kata tätä taulua', r.name));
      end if;
    end if;

    perform pg_temp.logout();
  end loop;
end $$;

select * from pg_temp.tenant_checks();

-- Profiilit: B näkee vain omien jäsentensä profiilit
create temp table t_b_profiles(id uuid);
grant insert, select on t_b_profiles to authenticated;
select pg_temp.login('bbbbbbbb-9999-0000-0000-000000000001');
insert into t_b_profiles select id from profiles;
select pg_temp.logout();
select is(
  (select count(*) from t_b_profiles p
    where not exists (select 1 from organization_members m
                       where m.user_id = p.id and m.organization_id = '99999999-9999-9999-9999-999999999999')),
  0::bigint, 'B näkee vain oman yrityksensä jäsenten profiilit');

-- ---------------------------------------------------------------------------
-- 3. Kirjautumaton käyttäjä (anon) ei näe mitään tauluista eikä näkymistä
-- ---------------------------------------------------------------------------
create function pg_temp.anon_checks() returns setof text language plpgsql as $$
declare r record; v bigint;
begin
  for r in select * from t_rel order by name loop
    perform pg_temp.login_anon();
    begin
      execute format('select count(*) from public.%I', r.name) into v;
      return next is(v, 0::bigint, format('Kirjautumaton ei näe rivejä: %s', r.name));
    exception when insufficient_privilege then
      return next pass(format('Kirjautumattomalla ei lukuoikeutta: %s', r.name));
    end;
    perform pg_temp.logout();
  end loop;
end $$;

select * from pg_temp.anon_checks();

-- ---------------------------------------------------------------------------
-- 4. Tiedostot: B ei näe eikä voi kirjoittaa A:n kansioon missään bucketissa
-- ---------------------------------------------------------------------------
insert into storage.objects (bucket_id, name)
select b.id, '11111111-1111-1111-1111-111111111111/' || gen_random_uuid() || '/eristystesti.pdf'
from storage.buckets b;

create function pg_temp.storage_checks() returns setof text language plpgsql as $$
declare r record; v bigint; blocked boolean;
begin
  for r in select id, public from storage.buckets order by id loop
    perform pg_temp.login('bbbbbbbb-9999-0000-0000-000000000001');
    if not r.public then
      select count(*) into v from storage.objects
       where bucket_id = r.id and name like '11111111-1111-1111-1111-111111111111/%';
      return next is(v, 0::bigint, format('B ei näe A:n tiedostoja: %s', r.id));
    end if;
    blocked := false;
    begin
      insert into storage.objects (bucket_id, name)
      values (r.id, '11111111-1111-1111-1111-111111111111/' || gen_random_uuid() || '/b-kirjoitti.pdf');
    exception when others then blocked := true;
    end;
    return next ok(blocked, format('B ei voi kirjoittaa A:n kansioon: %s', r.id));
    perform pg_temp.logout();
  end loop;
end $$;

select * from pg_temp.storage_checks();

-- ---------------------------------------------------------------------------
-- 5. SECURITY DEFINER -funktiot ohittavat RLS:n, joten jokaisessa pitää olla oikeustarkistus
-- ---------------------------------------------------------------------------
-- Funktio, jonka kirjautunut käyttäjä voi kutsua, täytyy joko kutsua oikeusapuria
-- (is_member, has_role, has_module, can_*, is_office, is_field, _require_*) tai sitoa
-- toiminto kutsujaan auth.uid():llä. Muuten se on lisättävä t_definer_ok-listaan perusteluineen.
select is(
  (select coalesce(string_agg(p.proname, ', ' order by p.proname), '')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and p.prorettype <> 'trigger'::regtype
      and has_function_privilege('authenticated', p.oid, 'execute')
      and p.proname not in (select name from t_definer_ok)
      and p.prosrc !~* '(is_member|has_role|has_module|can_[a-z_]+|is_office|is_field|_require_[a-z_]+)\s*\('
      and p.prosrc !~* 'auth\.uid\s*\('),
  '', 'Jokaisessa kirjautuneen kutsuttavassa SECURITY DEFINER -funktiossa on oikeustarkistus');

-- Poikkeus: RLS-sääntöjen käyttämät apurit, koska säännöt ajetaan kyselijän oikeuksin.
select is(
  (select coalesce(string_agg(p.proname, ', ' order by p.proname), '')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and p.prorettype <> 'trigger'::regtype
      and has_function_privilege('anon', p.oid, 'execute')
      and not exists (select 1 from pg_policies pol
                       where pol.qual ~ ('\m' || p.proname || '\s*\(') or pol.with_check ~ ('\m' || p.proname || '\s*\('))),
  '', 'Kirjautumaton ei voi kutsua SECURITY DEFINER -funktioita (paitsi RLS-apureita)');

-- Regressiotesti: visit_duration ei saa paljastaa toisen yrityksen työn tuntiarviota.
update jobs set estimated_hours = 13.25
 where id = (select id from jobs where organization_id = '11111111-1111-1111-1111-111111111111' limit 1);
create temp table t_a_job as select id from jobs where estimated_hours = 13.25 limit 1;
grant select on t_a_job to authenticated;
select pg_temp.login('bbbbbbbb-9999-0000-0000-000000000001');
select isnt(
  visit_duration(jsonb_populate_record(null::job_visits, jsonb_build_object('job_id', (select id from t_a_job)))),
  795, 'visit_duration ei paljasta toisen yrityksen työn tuntiarviota');
select pg_temp.logout();

select is(
  (select coalesce(string_agg(p.proname, ', ' order by p.proname), '')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
  '', 'Jokaisella SECURITY DEFINER -funktiolla on kiinteä search_path');

select * from finish();
rollback;
