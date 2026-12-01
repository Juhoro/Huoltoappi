-- Ajetaan: npx supabase test db   (vaatii seed.sql-demodatan)
begin;
create extension if not exists pgtap with schema extensions;
select plan(78);

-- Apurit: kirjaudu käyttäjäksi / palaa superuseriksi
create function pg_temp.login(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Toinen yritys ristikkäistestejä varten
insert into auth.users (id, email, aud, role) values ('bbbbbbbb-0000-0000-0000-000000000001', 'toinen@muu.fi', 'authenticated', 'authenticated');
insert into organizations (id, name, slug) values ('22222222-2222-2222-2222-222222222222', 'Muu Oy', 'muu-oy');
insert into organization_members (organization_id, user_id, roles) values ('22222222-2222-2222-2222-222222222222', 'bbbbbbbb-0000-0000-0000-000000000001', '{admin}');
insert into module_entitlements (organization_id, module) values ('22222222-2222-2222-2222-222222222222', 'quotes'), ('22222222-2222-2222-2222-222222222222', 'service');

-- Odotusarvot lasketaan datasta, jotta testi kestää sovelluksessa tehdyt muutokset.
create temp table t_exp as select
  (select count(distinct job_id) from job_visits where assigned_to = 'aaaaaaaa-0000-0000-0000-000000000002')::int as jobs,
  (select count(distinct j.customer_id) from jobs j join job_visits v on v.job_id = j.id
    where v.assigned_to = 'aaaaaaaa-0000-0000-0000-000000000002')::int as customers;
grant select on t_exp to authenticated;

-- ---- Asentaja Mikko -------------------------------------------------------
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');

select is((select count(*) from jobs)::int, (select jobs from t_exp), 'Asentaja näkee täsmälleen omat työnsä');
select is((select count(*) from jobs where id = 'dddddddd-0000-0000-0000-000000000003')::int, 0, 'Asentaja ei näe toisen asentajan työtä');
select is((select count(*) from quote_requests)::int, 0, 'Asentaja ei näe tarjouspyyntöjä');
select is((select count(*) from customers)::int, (select customers from t_exp), 'Asentaja näkee vain omien töidensä asiakkaat');
select is((select count(*) from job_material_status where job_id = 'dddddddd-0000-0000-0000-000000000003')::int, 0, 'Asentaja ei näe toisen työn tarvikkeita');

update organization_members set roles = '{admin}' where user_id = 'aaaaaaaa-0000-0000-0000-000000000002';
select pg_temp.logout();
select is((select roles from organization_members where user_id = 'aaaaaaaa-0000-0000-0000-000000000002'), '{installer}'::text[], 'Asentaja ei voi korottaa omaa rooliaan');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select throws_ok($$ insert into module_entitlements (organization_id, module) values ('11111111-1111-1111-1111-111111111111', 'quotes') $$,
  '42501', null, 'Jäsen ei voi lisätä lisenssejä itse');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');

select throws_ok(
  $$ select create_direct_job('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'X') $$,
  '42501', null, 'Asentaja ei voi luoda töitä');

select throws_ok(
  $$ select record_pick(gen_random_uuid(), (select id from job_materials where job_id = 'dddddddd-0000-0000-0000-000000000003' limit 1), 1, 'manual') $$,
  '42501', null, 'Asentaja ei voi kirjata toisen työn tarvikkeita');

-- Keräilyn idempotenssi ja saldo
select pg_temp.logout();
create temp table t_ev as select gen_random_uuid() as ev,
  (select id from job_materials where job_id = 'dddddddd-0000-0000-0000-000000000002' limit 1) as jm;
grant select on t_ev to authenticated;
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select record_pick((select ev from t_ev), (select jm from t_ev), 1, 'scan', '2000041000318');
select is(record_pick((select ev from t_ev), (select jm from t_ev), 1, 'scan', '2000041000318')->>'status', 'duplicate', 'Sama event_id ei tuplaa keräilyä');
select is((select qty_picked from job_material_status where id = (select jm from t_ev))::numeric, 1::numeric, 'Haettu määrä = 1');
select throws_ok(
  $$ select record_pick(gen_random_uuid(), (select jm from t_ev), -5, 'manual') $$,
  '23514', null, 'Palautus ei voi ylittää haettua määrää');

-- Ajanotto ja valmistuminen
select start_work('dddddddd-0000-0000-0000-000000000002', 'cccccccc-1111-0000-0000-000000000001');
select is((select status from jobs where id = 'dddddddd-0000-0000-0000-000000000002'), 'in_progress', 'Aloitus siirtää työn käyntiin');
select is(start_work('dddddddd-0000-0000-0000-000000000002', 'cccccccc-1111-0000-0000-000000000001'),
          (select id from time_entries where event_id = 'cccccccc-1111-0000-0000-000000000001'), 'Aloituksen toisto on idempotentti');
select stop_work('cccccccc-1111-0000-0000-000000000001', now(), 50, 'Testi');
select save_report('dddddddd-0000-0000-0000-000000000002', 'Vaihdettiin vikavirtasuoja', null, false, true);
select complete_job('dddddddd-0000-0000-0000-000000000002');
select is((select status from jobs where id = 'dddddddd-0000-0000-0000-000000000002'), 'done', 'Valmis-tila, ei automaattista laskutushyväksyntää');
select throws_ok(
  $$ select approve_billing('dddddddd-0000-0000-0000-000000000002') $$,
  '42501', null, 'Asentaja ei voi hyväksyä laskutusta');

-- Sijainti vain vuoron aikana
select pg_temp.logout();
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000004');
select throws_ok(
  $$ insert into location_pings (organization_id, user_id, shift_id, lat, lng)
     values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000004', '99999999-0000-0000-0000-000000000002', 60, 24) $$,
  '42501', null, 'Sijaintia ei voi lähettää ilman omaa avointa vuoroa');
select is((select count(*) from location_pings)::int, 0, 'Asentaja ei näe muiden sijainteja');

-- ---- Johtaja ----------------------------------------------------------------
select pg_temp.logout();
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select accept_quote('ffffffff-0000-0000-0000-000000000001');
select is(create_job_from_quote('ffffffff-0000-0000-0000-000000000001'),
          create_job_from_quote('ffffffff-0000-0000-0000-000000000001'), 'Tarjouksesta syntyy yksi työ toistosta huolimatta');
select is((select count(*) from job_materials jm join jobs j on j.id = jm.job_id where j.quote_id = 'ffffffff-0000-0000-0000-000000000001')::int, 4,
          'Tarjouksen tuoterivit kopioituvat työn tarpeiksi');
-- Kellonajat: tyhjä päivä alkaa klo 8, seuraava käynti edellisen jälkeen (työn arvio 8 h)
create temp table t_v as select
  assign_visit(create_job_from_quote('ffffffff-0000-0000-0000-000000000001'), 'aaaaaaaa-0000-0000-0000-000000000004', current_date + 30) as v1;
select is((select start_time from job_visits where id = (select v1 from t_v limit 1)), time '08:00', 'Tyhjän päivän ensimmäinen käynti klo 8');
insert into t_v select assign_visit(create_job_from_quote('ffffffff-0000-0000-0000-000000000001'), 'aaaaaaaa-0000-0000-0000-000000000004', current_date + 30);
select is((select start_time from job_visits where id = (select v1 from t_v offset 1)), time '16:00', 'Seuraava käynti saa ajan edellisen (8 h) jälkeen');
select set_visit_time((select v1 from t_v limit 1), time '07:15', 90);
select is((select start_time::text || ' ' || duration_minutes from job_visits where id = (select v1 from t_v limit 1)), '07:15:00 90', 'Johtaja voi muuttaa kellonajan ja keston');
grant select on t_v to authenticated;
select pg_temp.logout();
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000004');
select throws_ok($$ select set_visit_time((select v1 from t_v limit 1), time '09:00', null) $$, '42501', null, 'Asentaja ei voi muuttaa aikataulua');
select pg_temp.logout();
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');

select throws_ok(
  $$ select create_job_from_quote('ffffffff-0000-0000-0000-000000000002') $$,
  'P0001', 'Vain hyväksytystä tarjouksesta voi luoda työn', 'Hyväksymätön tarjous ei luo työtä');
-- RLS estää suoran muokkauksen; lisäksi lukitustriggeri estää sen myös palvelinroolilta.
select pg_temp.logout();
select throws_ok(
  $$ update job_reports set raw_text = 'muutettu' where job_id = 'dddddddd-0000-0000-0000-000000000007' $$,
  'P0001', null, 'Vahvistettua raporttia ei voi muuttaa');

-- ---- Toinen yritys ----------------------------------------------------------
select pg_temp.logout();
select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000001');
select is((select count(*) from jobs)::int + (select count(*) from customers)::int + (select count(*) from location_pings)::int, 0,
          'Toisen yrityksen admin ei näe mitään');

-- ---- Moduulit ja roolit (PDF: pilotin ehdot) --------------------------------
select pg_temp.logout();

-- Myyjä (vain sales): näkee tarjoukset, ei huoltoputkea.
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000005');
select is((select count(*) from jobs where status not in ('done', 'billable', 'invoiced'))::int, 0, 'Myyjä ei näe keskeneräisiä työmääräimiä (vain laskutettavat)');
select throws_ok($$ select plan_job('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', current_date) $$, '42501', null, 'Myyjä ei voi suunnitella töitä');
select ok((select count(*) from quotes) > 0, 'Myyjä näkee tarjoukset');
select throws_ok($$ select assign_visit('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', current_date) $$,
  '42501', null, 'Myyjä ei voi delegoida käyntejä');
select throws_ok($$ select set_entitlement('11111111-1111-1111-1111-111111111111', 'quotes', true) $$,
  '42501', null, 'Asiakasyrityksen käyttäjä ei voi muuttaa lisenssejä');

-- Lähetetyn tarjouksen lukitus ja versiot
select is(send_quote('ffffffff-0000-0000-0000-000000000002'), 1, 'Lähetys tallentaa version 1');
select throws_ok($$ update quote_lines set qty = 99 where quote_id = 'ffffffff-0000-0000-0000-000000000002' $$,
  '23514', null, 'Lähetetyn tarjouksen rivejä ei voi muuttaa');
select is(revise_quote('ffffffff-0000-0000-0000-000000000002'), 2, 'Muutos avaa uuden version');
select is((select count(*) from quote_revisions where quote_id = 'ffffffff-0000-0000-0000-000000000002')::int, 1, 'Edellinen versiokuva säilyy');

-- Hinnastopäivitys ei muuta lähetettyä tarjousta
select pg_temp.logout();
create temp table t_q as select
  (select sum(unit_price * qty) from quote_lines where quote_id = 'ffffffff-0000-0000-0000-000000000001') as lines_sum,
  (select snapshot->>'net' from quote_revisions where quote_id = 'ffffffff-0000-0000-0000-000000000001' and revision = 1) as snap_net;
grant select on t_q to authenticated;
insert into price_lists (id, organization_id, name, kind) values ('abababab-0000-0000-0000-000000000009', '11111111-1111-1111-1111-111111111111', 'Uusi myyntihinnasto', 'sales');
insert into price_list_versions (id, organization_id, price_list_id, version, status) values
  ('abababab-9999-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'abababab-0000-0000-0000-000000000009', 1, 'ready'),
  ('abababab-9999-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'abababab-0000-0000-0000-000000000009', 2, 'failed');
insert into price_list_items (organization_id, version_id, sku, name, price, product_id)
select organization_id, 'abababab-9999-0000-0000-000000000001', sku, name, 999, id from products
where organization_id = '11111111-1111-1111-1111-111111111111' and sku = '4100040';
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000005');
select throws_ok($$ select activate_price_list_version('abababab-9999-0000-0000-000000000002') $$,
  'P0001', null, 'Epäonnistunutta hinnastoversiota ei voi ottaa käyttöön');
select lives_ok($$ select activate_price_list_version('abababab-9999-0000-0000-000000000001') $$, 'Tarkistettu versio otetaan käyttöön');
select is((select unit_price from price_for('11111111-1111-1111-1111-111111111111',
          (select id from products where organization_id = '11111111-1111-1111-1111-111111111111' and sku = '4100040'))),
          999::numeric, 'Uudet rivit hinnoitellaan uudella hinnastolla');
select is((select sum(unit_price * qty) from quote_lines where quote_id = 'ffffffff-0000-0000-0000-000000000001'),
          (select lines_sum from t_q), 'Lähetetyn tarjouksen rivihinnat eivät muutu');
select is((select snapshot->>'net' from quote_revisions where quote_id = 'ffffffff-0000-0000-0000-000000000001' and revision = 1),
          (select snap_net from t_q), 'Lähetetyn tarjouksen versiokuva ei muutu');

-- Vanhentunut lisenssi sulkee pääsyn myös suoralla kyselyllä
select pg_temp.logout();
update module_entitlements set valid_from = current_date - 30, valid_until = current_date - 1
where organization_id = '11111111-1111-1111-1111-111111111111' and module = 'quotes';
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000005');
select is((select count(*) from quotes)::int, 0, 'Vanhentunut Tarjouslaskenta: tarjoukset eivät näy');
select throws_ok($$ select send_quote('ffffffff-0000-0000-0000-000000000002') $$, '42501', null, 'Vanhentunut lisenssi estää RPC:n');
select pg_temp.logout();
update module_entitlements set valid_until = null
where organization_id = '11111111-1111-1111-1111-111111111111' and module = 'quotes';

-- Pelkkä Huoltoputki (Huolto Oy): tarjouslaskenta suljettu suoralla API-kutsulla
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000007');
select ok((select count(*) from jobs) > 0, 'Huolto Oy näkee omat työnsä');
select throws_ok($$ insert into quotes (organization_id, customer_id, title) values ('44444444-4444-4444-4444-444444444444', 'cccccccc-4444-0000-0000-000000000001', 'X') $$,
  '42501', null, 'Ilman Tarjouslaskentaa tarjousta ei voi luoda');
select throws_ok($$ select * from price_for('44444444-4444-4444-4444-444444444444', gen_random_uuid()) $$,
  '42501', null, 'Ilman Tarjouslaskentaa hinnoittelu on suljettu');
select is((select count(*) from quotes)::int + (select count(*) from customers where organization_id <> '44444444-4444-4444-4444-444444444444')::int, 0,
  'Huolto Oy ei näe muiden yritysten tietoja');

-- Pelkkä Tarjouslaskenta (Tarjous Oy): huoltoputki suljettu
select pg_temp.logout();
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000006');
select throws_ok($$ select create_direct_job('33333333-3333-3333-3333-333333333333', gen_random_uuid(), 'X') $$,
  '42501', null, 'Ilman Huoltoputkea työtä ei voi luoda');
select throws_ok($$ select start_shift('33333333-3333-3333-3333-333333333333') $$ , '42501', null, 'Ilman Huoltoputkea vuoroa ei voi aloittaa');

-- Toimittajan ylläpito
select pg_temp.logout();
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000008');
select lives_ok($$ select set_entitlement('33333333-3333-3333-3333-333333333333', 'service', true) $$, 'Ylläpito voi lisätä moduulin');
select pg_temp.logout();
select ok(has_module('33333333-3333-3333-3333-333333333333', 'service'), 'Moduuli aktivoitui');

-- Suunnittelu: työ ei monistu, käynnit kuluvat yksitellen ja palaavat delegoimattomiin
insert into jobs (id, organization_id, title) values
  ('dddddddd-9999-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Yhden käynnin työ'),
  ('dddddddd-9999-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Jatkokäynnin työ');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select lives_ok($$ select plan_job('dddddddd-9999-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', current_date - 1) $$, 'Työ raahataan myös menneelle päivälle');
select plan_job('dddddddd-9999-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003', current_date + 1);
select is((select count(*) from job_visits where job_id = 'dddddddd-9999-0000-0000-000000000001' and status <> 'cancelled')::int, 1, 'Toistettu raahaus ei monista työtä');
select is((select assigned_to from job_visits where job_id = 'dddddddd-9999-0000-0000-000000000001' and status = 'planned'), 'aaaaaaaa-0000-0000-0000-000000000003'::uuid, 'Toinen raahaus siirtää käynnin');
select cancel_visit((select id from job_visits where job_id = 'dddddddd-9999-0000-0000-000000000001' and status = 'planned'));
select is((select status from jobs where id = 'dddddddd-9999-0000-0000-000000000001'), 'draft', 'Palautettu työ on delegoimatta');
select plan_job('dddddddd-9999-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000002', current_date);
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select start_work('dddddddd-9999-0000-0000-000000000002', 'eeee2222-0000-0000-0000-000000000001', now() - interval '90 minutes');
select set_job_waiting('dddddddd-9999-0000-0000-000000000002', 'Tarvitaan jatkokäynti');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is((select count(*) from job_visits where job_id = 'dddddddd-9999-0000-0000-000000000002' and status in ('planned', 'in_progress'))::int, 0, 'Kesken jäänyt työ vapautuu suunnitteluun');
select plan_job('dddddddd-9999-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003', current_date + 2);
select plan_job('dddddddd-9999-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000002', current_date);
select is((select count(*) from job_visits where job_id = 'dddddddd-9999-0000-0000-000000000002' and status = 'planned')::int, 1, 'Uudelleen delegoidulla työllä on yksi aikataulu');
select is((select status from jobs where id = 'dddddddd-9999-0000-0000-000000000002'), 'scheduled', 'Uudelleen delegoitu työ on suunniteltu');
select is((select minutes from job_time_totals where job_id = 'dddddddd-9999-0000-0000-000000000002')::int, 90, 'Aiempi työaika säilyy');
select link_follow_up('dddddddd-9999-0000-0000-000000000001', 'dddddddd-9999-0000-0000-000000000002');
select is((select parent_job_id from jobs where id = 'dddddddd-9999-0000-0000-000000000001'), 'dddddddd-9999-0000-0000-000000000002'::uuid, 'Jatko liittyy alkuperäiseen työhön');

-- Tukkuhaku: tuote tarvelistan ulkopuolelta kirjautuu kerran ja vain omalle työlle
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select lives_ok($$ select record_extra_pick('eeee0000-0000-0000-0000-000000000001', 'dddddddd-9999-0000-0000-000000000002',
  (select id from products where organization_id = '11111111-1111-1111-1111-111111111111' and sku = '4100040'), 3, 'photo') $$, 'Asentaja kirjaa kuvasta tunnistetun tuotteen');
select is((select record_extra_pick('eeee0000-0000-0000-0000-000000000001', 'dddddddd-9999-0000-0000-000000000002', null, 3)->>'status'), 'duplicate', 'Sama kirjaus ei tuplaannu');
select is((select qty_picked from job_material_status where job_id = 'dddddddd-9999-0000-0000-000000000002'), 3::numeric, 'Haettu määrä näkyy');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000005');
select throws_ok($$ select record_extra_pick(gen_random_uuid(), 'dddddddd-9999-0000-0000-000000000002', null, 1) $$, '42501', null, 'Myyjä ei kirjaa tukkuhakuja');

-- Kuvan kuvaus: lisääjä ja työnjohto, ei muut
select pg_temp.logout();
insert into job_attachments (id, organization_id, job_id, path, created_by) values
  ('eeee1111-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'dddddddd-9999-0000-0000-000000000002', 'testi/kuva.jpg', 'aaaaaaaa-0000-0000-0000-000000000002');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select lives_ok($$ select set_attachment_caption('eeee1111-0000-0000-0000-000000000001', 'Rasia auki') $$, 'Asentaja kuvaa oman kuvansa');
select is((select caption from job_attachments where id = 'eeee1111-0000-0000-0000-000000000001'), 'Rasia auki', 'Kuvaus tallentuu');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000007');
select throws_ok($$ select set_attachment_caption('eeee1111-0000-0000-0000-000000000001', 'X') $$, '42501', null, 'Toinen yritys ei muuta kuvausta');

-- Asentaja palauttaa oman työnsä vain valmistumispäivänä ja ennen laskutusta
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select complete_job('dddddddd-9999-0000-0000-000000000002');
select lives_ok($$ select reopen_own_job('dddddddd-9999-0000-0000-000000000002') $$, 'Asentaja palauttaa työn samana päivänä');
select is((select status from jobs where id = 'dddddddd-9999-0000-0000-000000000002'), 'in_progress', 'Työ on taas työn alla');
select complete_job('dddddddd-9999-0000-0000-000000000002');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000003');
select throws_ok($$ select reopen_own_job('dddddddd-9999-0000-0000-000000000002') $$, '42501', null, 'Toisen työtä ei voi palauttaa');
select pg_temp.logout();
update jobs set completed_at = now() - interval '2 days' where id = 'dddddddd-9999-0000-0000-000000000002';
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select throws_ok($$ select reopen_own_job('dddddddd-9999-0000-0000-000000000002') $$, 'P0001', null, 'Eilistä työtä ei voi palauttaa');
select pg_temp.logout();
update jobs set status = 'billable', completed_at = now() where id = 'dddddddd-9999-0000-0000-000000000002';
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select throws_ok($$ select reopen_own_job('dddddddd-9999-0000-0000-000000000002') $$, 'P0001', null, 'Laskutettavaa työtä ei voi palauttaa');

-- Profiilikuva: oma tai oman yrityksen pääkäyttäjä; vain sallittu muoto
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select lives_ok($$ select set_avatar('aaaaaaaa-0000-0000-0000-000000000002', 'data:image/jpeg;base64,AAAA') $$, 'Oma kuva');
select throws_ok($$ select set_avatar('aaaaaaaa-0000-0000-0000-000000000003', null) $$, '42501', null, 'Toisen kuvaa ei voi vaihtaa');
select throws_ok($$ select set_avatar('aaaaaaaa-0000-0000-0000-000000000002', 'data:image/svg+xml;base64,AAAA') $$, '23514', null, 'SVG-lataus hylätään');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000007');
select throws_ok($$ select set_avatar('aaaaaaaa-0000-0000-0000-000000000002', null) $$, '42501', null, 'Toisen yrityksen pääkäyttäjä ei voi');

-- Hinnastotuonti Huoltoputken puolelta: ostohinnasto kyllä, myyntihinnasto ei
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000007');
select lives_ok($$ insert into price_lists (organization_id, name, kind) values ('44444444-4444-4444-4444-444444444444', 'Tukku', 'purchase') $$, 'Pelkkä Huoltoputki voi tuoda tukun hinnaston');
select throws_ok($$ insert into price_lists (organization_id, name, kind) values ('44444444-4444-4444-4444-444444444444', 'Myynti', 'sales') $$, '42501', null, 'Myyntihinnasto vaatii Tarjouslaskennan');
select pg_temp.logout();

select * from finish();
rollback;
