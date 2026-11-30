-- Valmis tarjouspohja, jonka pääkäyttäjä valitsee asetuksista (kaikki paketit). Oma Word-pohja
-- (document_templates) on erikseen ja ohittaa tämän, kun se on käytössä.
alter table public.organizations add column quote_template text not null default 'klassinen'
  check (quote_template in ('klassinen', 'moderni', 'pelkistetty', 'perinteinen', 'sivupalkki'));
