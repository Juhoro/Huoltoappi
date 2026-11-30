-- Brändäys, sähköpostiyhteydet, muuttumattomat dokumentit ja asiakkaan hyväksyntä.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

create function pg_temp.login(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  execute 'set local role service_role';
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Yhteys ja salaisuus demoyritykselle
insert into mail_connections (organization_id, provider, sender_email, smtp_host, smtp_port, smtp_username)
values ('11111111-1111-1111-1111-111111111111', 'smtp', 'tarjoukset@demosahko.example', 'smtp.example', 465, 'tarjoukset');
update mail_connections set secret_id = _mail_secret_set('11111111-1111-1111-1111-111111111111', 'salainen-salasana')
where organization_id = '11111111-1111-1111-1111-111111111111';

-- ---- Salaisuudet eivät näy selaimen roolille, eivät edes pääkäyttäjälle ----
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is((select count(*) from mail_connections)::int, 1, 'Pääkäyttäjä näkee yhteyden tiedot');
select throws_ok($$ select decrypted_secret from vault.decrypted_secrets $$, '42501', null, 'Pääkäyttäjä ei näe Vaultia');
select throws_ok($$ select _mail_secret_get('11111111-1111-1111-1111-111111111111') $$, '42501', null, 'Pääkäyttäjä ei voi lukea salaisuutta RPC:llä');
select throws_ok($$ update mail_connections set sender_email = 'x@y.fi' $$, '42501', null, 'Yhteyttä ei voi muuttaa selaimesta');
select throws_ok($$ insert into documents (organization_id, entity, entity_id, revision, storage_path, sha256, size_bytes)
  values ('11111111-1111-1111-1111-111111111111', 'quote', gen_random_uuid(), 1, 'x', repeat('a', 64), 1) $$,
  '42501', null, 'Dokumenttia ei voi lisätä selaimesta');
select throws_ok($$ select * from customer_respond_quote('x', 'accepted', 'Testi', null, null, null) $$, '42501', null,
  'Hyväksyntä-RPC ei ole selaimen kutsuttavissa');
select pg_temp.logout();

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000002');
select is((select count(*) from mail_connections)::int, 0, 'Asentaja ei näe sähköpostiyhteyttä');
select throws_ok($$ select * from mail_status('11111111-1111-1111-1111-111111111111') $$, '42501', null, 'Asentaja ei näe lähetystilaa');
select pg_temp.logout();

select pg_temp.service();
select is(_mail_secret_get('11111111-1111-1111-1111-111111111111'), 'salainen-salasana', 'Service role lukee salaisuuden');
select pg_temp.logout();

-- ---- Brändin voi muuttaa vain pääkäyttäjä ----
update organizations set brand_color = '#0e7490' where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000005');
update organizations set brand_color = '#ff0000' where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.logout();
select is((select brand_color from organizations where id = '11111111-1111-1111-1111-111111111111'), '#0e7490', 'Myyjä ei voi muuttaa brändiä');
select throws_ok($$ update organizations set brand_color = 'red' where id = '11111111-1111-1111-1111-111111111111' $$,
  '23514', null, 'Väri tarkistetaan');

-- ---- Dokumentti ja linkki (lähetetty tarjous ffff1, versio 1) ----
select pg_temp.service();
create temp table t_doc as select (_register_document('11111111-1111-1111-1111-111111111111', 'quote',
  'ffffffff-0000-0000-0000-000000000001', 1, '11111111-1111-1111-1111-111111111111/quote/x/1.pdf', repeat('b', 64), 1000, null)).id as id;
select is((_register_document('11111111-1111-1111-1111-111111111111', 'quote',
  'ffffffff-0000-0000-0000-000000000001', 1, 'toinen-polku.pdf', repeat('c', 64), 5, null)).id, (select id from t_doc),
  'Sama versio palauttaa saman dokumentin (ei korvausta)');
create temp table t_tok as select _issue_quote_link('ffffffff-0000-0000-0000-000000000001', 1, null) as tok;
select ok((select length(tok) = 43 and tok ~ '^[A-Za-z0-9_-]+$' from t_tok), 'Token on 43 merkkiä base64url (32 tavua)');
select is((select count(*) from quote_links where token_hash = (select tok from t_tok))::int, 0, 'Tokenia ei tallenneta selväkielisenä');
select pg_temp.logout();

select throws_ok($$ update documents set sha256 = repeat('d', 64) $$, '23514', null, 'Dokumentti on muuttumaton');
select throws_ok($$ delete from documents $$, '23514', null, 'Dokumenttia ei voi poistaa');

-- ---- Hyväksyntä: atominen, kerran per versio ----
select pg_temp.service();
select is(customer_respond_quote((select tok from t_tok), 'accepted', 'Isännöitsijä Helmi', 'Sopii', 'h', 'ua')->>'status', 'ok', 'Asiakas hyväksyy');
select is(customer_respond_quote((select tok from t_tok), 'rejected', 'Joku muu', null, 'h', 'ua')->>'status', 'already',
  'Toinen vastaus samaan versioon palauttaa ensimmäisen');
select pg_temp.logout();
select is((select status from quotes where id = 'ffffffff-0000-0000-0000-000000000001'), 'accepted', 'Tarjous on hyväksytty');
select is((select document_sha256 from quote_responses where quote_id = 'ffffffff-0000-0000-0000-000000000001'), repeat('b', 64),
  'Hyväksyntään tallentuu hyväksytyn dokumentin tarkiste');
select throws_ok($$ update quote_responses set decision = 'rejected' $$, '23514', null, 'Vastaus on muuttumaton');

-- ---- Vanha versio ja vanhentunut tarjous ----
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000005');
select send_quote('ffffffff-0000-0000-0000-000000000002');
select pg_temp.service();
select _register_document('11111111-1111-1111-1111-111111111111', 'quote', 'ffffffff-0000-0000-0000-000000000002', 1, 'q2v1.pdf', repeat('e', 64), 10, null);
create temp table t_old as select _issue_quote_link('ffffffff-0000-0000-0000-000000000002', 1, null) as tok;
select pg_temp.logout();
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000005');
select revise_quote('ffffffff-0000-0000-0000-000000000002');
select send_quote('ffffffff-0000-0000-0000-000000000002');
select pg_temp.service();
select _register_document('11111111-1111-1111-1111-111111111111', 'quote', 'ffffffff-0000-0000-0000-000000000002', 2, 'q2v2.pdf', repeat('f', 64), 10, null);
create temp table t_new as select _issue_quote_link('ffffffff-0000-0000-0000-000000000002', 2, null) as tok;
select throws_ok($$ select customer_respond_quote((select tok from t_old), 'accepted', 'Matti', null, null, null) $$,
  'P0001', 'outdated', 'Vanhan version hyväksyntä estetään tietokannassa');
select pg_temp.logout();
update quotes set valid_until = current_date - 1 where id = 'ffffffff-0000-0000-0000-000000000002';
select pg_temp.service();
select throws_ok($$ select customer_respond_quote((select tok from t_new), 'accepted', 'Matti', null, null, null) $$,
  'P0001', 'expired', 'Vanhentunutta tarjousta ei voi hyväksyä');
select pg_temp.logout();

-- ---- Toinen yritys ei näe mitään ----
insert into auth.users (id, email, aud, role) values ('bbbbbbbb-0000-0000-0000-000000000009', 'b@muu.fi', 'authenticated', 'authenticated');
insert into organizations (id, name, slug) values ('22222222-2222-2222-2222-222222222229', 'Muu Oy', 'muu-oy-2');
insert into organization_members (organization_id, user_id, roles) values ('22222222-2222-2222-2222-222222222229', 'bbbbbbbb-0000-0000-0000-000000000009', '{admin}');
insert into module_entitlements (organization_id, module) values ('22222222-2222-2222-2222-222222222229', 'quotes'), ('22222222-2222-2222-2222-222222222229', 'service');
select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000009');
select is((select count(*) from mail_connections)::int + (select count(*) from documents)::int + (select count(*) from quote_responses)::int
          + (select count(*) from outbound_messages)::int, 0, 'Toinen yritys ei näe yhteyksiä, dokumentteja eikä vastauksia');

select * from finish();
rollback;
