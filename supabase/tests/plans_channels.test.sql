-- Paketit ja lisäosat (sekä myöhemmin pyyntökanavat ja pohjat).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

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

-- Tarjous Oy = Perus, Demo = Brändi (seed)
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000006');
select is((my_features('33333333-3333-3333-3333-333333333333')->>'branding')::boolean, false, 'Perus: ei brändäystä');
select is((my_features('33333333-3333-3333-3333-333333333333')->>'channel_limit')::int, 1, 'Perus: yksi kanava');
select throws_ok($$ update organizations set brand_color = '#ff0000' where id = '33333333-3333-3333-3333-333333333333' $$,
  '42501', null, 'Perus-paketilla väriä ei voi muuttaa suoralla päivityksellä');
select throws_ok($$ update organizations set custom_domain = 'tarjous.example.fi' where id = '33333333-3333-3333-3333-333333333333' $$,
  '42501', null, 'Perus-paketilla omaa osoitetta ei voi asettaa');
select throws_ok($$ update organizations set plan_key = 'brandi' where id = '33333333-3333-3333-3333-333333333333' $$,
  '42501', null, 'Yritys ei voi vaihtaa omaa pakettiaan');
select lives_ok($$ update organizations set quote_terms = 'Uudet ehdot' where id = '33333333-3333-3333-3333-333333333333' $$,
  'Paketista riippumattomat asetukset toimivat');
select ok(request_upgrade('33333333-3333-3333-3333-333333333333', 'branding') is not null, 'Pääkäyttäjä voi pyytää päivitystä');
select is((select count(*) from plans)::int, 0, 'Pakettiluettelo ei näy yritykselle');
select is(has_feature('11111111-1111-1111-1111-111111111111', 'branding'), false, 'Toisen yrityksen ominaisuuksia ei voi kysellä');
select throws_ok($$ select set_plan('33333333-3333-3333-3333-333333333333', 'brandi') $$, '42501', null, 'Vain ylläpito voi vaihtaa paketin');
select pg_temp.logout();

-- Asentaja ei voi pyytää päivitystä
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select throws_ok($$ select request_upgrade('11111111-1111-1111-1111-111111111111', 'word_template') $$, '42501', null, 'Vain pääkäyttäjä pyytää päivitystä');
select pg_temp.logout();

-- Ylläpito: lisäosa avaa yksittäisen ominaisuuden, vanhentunut ei
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000008');
select lives_ok($$ select set_feature_override('33333333-3333-3333-3333-333333333333', 'branding', 'true'::jsonb) $$, 'Ylläpito lisää lisäosan');
select is((select status from upgrade_requests where organization_id = '33333333-3333-3333-3333-333333333333' and feature = 'branding'), 'done',
  'Lisäosa kuittaa päivityspyynnön');
select pg_temp.logout();
select is(has_feature('33333333-3333-3333-3333-333333333333', 'branding'), true, 'Lisäosa avaa brändäyksen');
select is(has_feature('33333333-3333-3333-3333-333333333333', 'own_mail'), false, 'Muut Pro-ominaisuudet pysyvät kiinni');
update feature_overrides set valid_from = current_date - 10, valid_until = current_date - 1
where organization_id = '33333333-3333-3333-3333-333333333333' and feature = 'branding';
select is(has_feature('33333333-3333-3333-3333-333333333333', 'branding'), false, 'Vanhentunut lisäosa ei ole voimassa');

-- Paketin lasku ei poista tietoja
update organizations set logo_path = 'x/1/logo.png', brand_color = '#123456' where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000008');
select set_plan('11111111-1111-1111-1111-111111111111', 'perus');
select pg_temp.logout();
select is((select logo_path || ' ' || brand_color from organizations where id = '11111111-1111-1111-1111-111111111111'), 'x/1/logo.png #123456',
  'Pakettia laskettaessa logo ja väri jäävät talteen');
select is(has_feature('11111111-1111-1111-1111-111111111111', 'branding'), false, 'Laskun jälkeen brändäys pois päältä');

-- ---- Pyyntökanavat: paketin kanavaraja ja tyyppi, tuplien esto ----
insert into request_channels (id, organization_id, kind, name, token_hash, created_at) values
  ('c0000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'webhook', 'Sivu 1', repeat('a', 64), now() - interval '2 days'),
  ('c0000000-0000-0000-0000-000000000002', '33333333-3333-3333-3333-333333333333', 'webhook', 'Sivu 2', repeat('b', 64), now() - interval '1 day'),
  ('c0000000-0000-0000-0000-000000000003', '33333333-3333-3333-3333-333333333333', 'netlify', 'Netlify', repeat('c', 64), now());
select is(_channel_active('c0000000-0000-0000-0000-000000000001'), true, 'Perus: ensimmäinen verkkosivukanava toimii');
select is(_channel_active('c0000000-0000-0000-0000-000000000002'), false, 'Perus: rajan ylittävä kanava pysähtyy (ei poistu)');
select is(_channel_active('c0000000-0000-0000-0000-000000000003'), false, 'Perus: Netlify-kanava vaatii Pro-paketin');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000008');
select set_feature_override('33333333-3333-3333-3333-333333333333', 'channel_limit', 'null'::jsonb);
select pg_temp.logout();
select is(_channel_active('c0000000-0000-0000-0000-000000000002'), true, 'Rajaton lisäosa käynnistää pysähtyneen kanavan');
insert into quote_requests (organization_id, channel_id, external_id, contact_name, description)
values ('33333333-3333-3333-3333-333333333333', 'c0000000-0000-0000-0000-000000000001', 'ext-1', 'A', 'Testi');
select throws_ok($$ insert into quote_requests (organization_id, channel_id, external_id, contact_name, description)
  values ('33333333-3333-3333-3333-333333333333', 'c0000000-0000-0000-0000-000000000001', 'ext-1', 'A', 'Testi') $$,
  '23505', null, 'Sama lähetys samasta kanavasta ei tule kahdesti');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000005');
select is((select count(*) from request_channels)::int, 0, 'Myyjä ei näe kanavien asetuksia (vain pääkäyttäjä)');
select throws_ok($$ select _channel_secret_get('c0000000-0000-0000-0000-000000000003') $$, '42501', null, 'Kanavan salaisuus ei ole selaimen luettavissa');
select pg_temp.logout();
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000006');
select is((select count(*) from request_channels)::int, 3, 'Pääkäyttäjä näkee oman yrityksensä kanavat');
select pg_temp.logout();

select * from finish();
rollback;
