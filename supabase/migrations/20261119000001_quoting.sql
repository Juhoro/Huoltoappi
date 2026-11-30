-- Tarjouslaskenta-moduuli: kohteet, hinnastot versioineen, hinnoittelusäännöt, kate,
-- työpaketit, tarjousversiot, taustatehtävät sekä toimittajan lisenssiylläpito.
-- Oikeusapurit (can_quote, can_dispatch, is_office, has_module ...) ovat perusmigraatiossa.

-- ---------------------------------------------------------------------------
-- Hinnoitteluasetukset ja tuotteen ostohinta
-- ---------------------------------------------------------------------------

alter table public.organizations
  add column labor_cost_rate numeric(10,2) not null default 40 check (labor_cost_rate >= 0),
  add column markup_pct jsonb not null default '{"sähkö": 35, "lvi": 30, "muu": 25}'::jsonb;

-- products.price = oma myyntihinta (valinnainen), products.cost = käsin syötetty ostohinta.
alter table public.products
  add column cost numeric(12,4) check (cost is null or cost >= 0);

-- ---------------------------------------------------------------------------
-- Kohteet: sama asiakas ja kohde tallennetaan kerran, tarjous ja työ viittaavat niihin.
-- ---------------------------------------------------------------------------

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid not null,
  name text,
  address text not null,
  city text,
  lat double precision,
  lng double precision,
  notes text,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, customer_id) references public.customers(organization_id, id) on delete cascade
);
create unique index sites_unique_address on public.sites (customer_id, lower(address), lower(coalesce(city, '')));

alter table public.quotes add column site_id uuid,
  add foreign key (organization_id, site_id) references public.sites(organization_id, id);
alter table public.jobs add column site_id uuid,
  add foreign key (organization_id, site_id) references public.sites(organization_id, id);
alter table public.quote_requests add column site_id uuid,
  add foreign key (organization_id, site_id) references public.sites(organization_id, id);

-- Kohde haetaan tai luodaan automaattisesti asiakkaan ja osoitteen perusteella, jolloin
-- kaikki nykyiset luontipolut (RPC:t, lomakkeet) linkittyvät kohteeseen ilman erillistä logiikkaa.
create function public._ensure_site(p_org uuid, p_customer uuid, p_address text, p_city text,
                                    p_lat double precision default null, p_lng double precision default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_customer is null or coalesce(trim(p_address), '') = '' then
    return null;
  end if;
  select id into v_id from sites
  where customer_id = p_customer and lower(address) = lower(trim(p_address))
    and lower(coalesce(city, '')) = lower(coalesce(trim(p_city), ''));
  if found then
    if p_lat is not null then
      update sites set lat = coalesce(lat, p_lat), lng = coalesce(lng, p_lng) where id = v_id;
    end if;
    return v_id;
  end if;
  insert into sites (organization_id, customer_id, address, city, lat, lng)
  values (p_org, p_customer, trim(p_address), nullif(trim(coalesce(p_city, '')), ''), p_lat, p_lng)
  returning id into v_id;
  return v_id;
end $$;

create function public._link_site() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Osoitetta tai asiakasta muutettiin ilman uutta kohdevalintaa -> kohde haetaan uudelleen.
  if tg_op = 'UPDATE' and new.site_id is not distinct from old.site_id
     and (new.address is distinct from old.address or new.city is distinct from old.city
          or new.customer_id is distinct from old.customer_id) then
    new.site_id := null;
  end if;
  if new.site_id is not null then
    -- Kohde valittu: osoite seuraa kohdetta.
    select address, city into new.address, new.city from sites where id = new.site_id;
  elsif new.customer_id is not null and coalesce(trim(new.address), '') <> '' then
    new.site_id := _ensure_site(new.organization_id, new.customer_id, new.address, new.city);
  end if;
  return new;
end $$;

create trigger quotes_site before insert or update of customer_id, address, city, site_id on public.quotes
for each row execute function public._link_site();
create trigger jobs_site before insert or update of customer_id, address, city, site_id on public.jobs
for each row execute function public._link_site();
create trigger quote_requests_site before insert or update of customer_id, address, city, site_id on public.quote_requests
for each row execute function public._link_site();

-- Koordinaatit kohteelle, kun työ geokoodataan.
create function public._site_coords() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.site_id is not null and new.lat is not null then
    update sites set lat = new.lat, lng = new.lng where id = new.site_id and lat is null;
  end if;
  return new;
end $$;
create trigger jobs_site_coords after insert or update of lat, lng on public.jobs
for each row execute function public._site_coords();

-- Olemassa oleva data kohteiksi (uudessa kannassa ei mitään; seed ajetaan tämän jälkeen).
insert into public.sites (organization_id, customer_id, address, city, lat, lng)
select distinct on (c.id) c.organization_id, c.id, c.address, c.city, c.lat, c.lng
from public.customers c where coalesce(trim(c.address), '') <> ''
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Hinnastot: versioitu, käyttöön vasta onnistuneen tarkistuksen jälkeen.
-- ---------------------------------------------------------------------------

create table public.price_lists (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  supplier text,
  kind text not null default 'purchase' check (kind in ('purchase', 'sales')),
  customer_id uuid, -- asiakaskohtainen myyntihinnasto
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, customer_id) references public.customers(organization_id, id) on delete cascade,
  check (kind = 'sales' or customer_id is null)
);

create table public.price_list_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  price_list_id uuid not null,
  version int not null,
  status text not null default 'validating'
    check (status in ('validating', 'ready', 'failed', 'active', 'archived')),
  file_path text,
  file_name text,
  row_count int not null default 0,
  matched_count int not null default 0,
  errors jsonb not null default '[]'::jsonb,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  activated_by uuid references public.profiles(id),
  unique (organization_id, id),
  unique (price_list_id, version),
  foreign key (organization_id, price_list_id) references public.price_lists(organization_id, id) on delete cascade
);
-- Yksi aktiivinen versio per hinnasto.
create unique index price_list_one_active on public.price_list_versions (price_list_id) where status = 'active';

create table public.price_list_items (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  version_id uuid not null,
  sku text not null,
  name text not null,
  unit text not null default 'kpl',
  price numeric(12,4) not null check (price >= 0),
  discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  product_id uuid,
  foreign key (organization_id, version_id) references public.price_list_versions(organization_id, id) on delete cascade,
  foreign key (organization_id, product_id) references public.products(organization_id, id) on delete set null (product_id)
);
create index on public.price_list_items (version_id);
create index on public.price_list_items (product_id);

-- ---------------------------------------------------------------------------
-- Taustatehtävät (hinnastotuonti, myöhemmin automaattihaku ja tekoäly).
-- Nimi ei ole "jobs", koska jobs = työmääräimet.
-- ---------------------------------------------------------------------------

create table public.background_tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('price_list_import')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  error text,
  attempts int not null default 0,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index on public.background_tasks (status, created_at);

-- ---------------------------------------------------------------------------
-- Työpaketit
-- ---------------------------------------------------------------------------

create table public.work_packages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);

create table public.work_package_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  package_id uuid not null,
  kind text not null default 'product' check (kind in ('product', 'labor', 'other')),
  product_id uuid,
  description text not null,
  qty numeric(12,3) not null check (qty > 0),
  unit text not null default 'kpl',
  unit_price numeric(12,2), -- vain 'other'-riveille
  sort int not null default 0,
  foreign key (organization_id, package_id) references public.work_packages(organization_id, id) on delete cascade,
  foreign key (organization_id, product_id) references public.products(organization_id, id) on delete cascade,
  check (kind <> 'product' or product_id is not null)
);
create index on public.work_package_items (package_id);

-- ---------------------------------------------------------------------------
-- Tarjousrivit: kustannus, alennus ja hinnan lähde; tarjousversiot
-- ---------------------------------------------------------------------------

alter table public.quote_lines
  add column unit_cost numeric(12,4) check (unit_cost is null or unit_cost >= 0),
  add column discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  add column price_source text check (price_source in ('customer_list', 'sales_list', 'product', 'markup', 'labor', 'manual', 'missing')),
  add column price_list_version_id uuid,
  add column package_id uuid,
  add column needs_review boolean not null default false,
  add foreign key (organization_id, price_list_version_id) references public.price_list_versions(organization_id, id) on delete set null (price_list_version_id),
  add foreign key (organization_id, package_id) references public.work_packages(organization_id, id) on delete set null (package_id);

alter table public.quotes add column revision int not null default 1 check (revision > 0);
alter table public.jobs add column quote_revision int;

create table public.quote_revisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quote_id uuid not null,
  revision int not null,
  snapshot jsonb not null,
  sent_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (quote_id, revision),
  foreign key (organization_id, quote_id) references public.quotes(organization_id, id) on delete cascade
);

-- Lähetetyn tai hyväksytyn tarjouksen rivejä ei voi muuttaa: muutos = uusi versio.
create function public._lock_sent_quote_lines() returns trigger
language plpgsql as $$
declare v_status text;
begin
  select status into v_status from public.quotes where id = coalesce(new.quote_id, old.quote_id);
  if v_status in ('sent', 'accepted') then
    raise exception 'Lähetettyä tarjousta ei voi muuttaa. Avaa uusi versio.' using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end $$;
create trigger quote_lines_lock before insert or update or delete on public.quote_lines
for each row execute function public._lock_sent_quote_lines();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.sites enable row level security;
alter table public.price_lists enable row level security;
alter table public.price_list_versions enable row level security;
alter table public.price_list_items enable row level security;
alter table public.background_tasks enable row level security;
alter table public.work_packages enable row level security;
alter table public.work_package_items enable row level security;
alter table public.quote_revisions enable row level security;

create policy sites_select on public.sites for select using (can_see_customer(customer_id));
create policy sites_office on public.sites for all
  using (is_office(organization_id)) with check (is_office(organization_id));

create policy price_lists_sales on public.price_lists for all
  using (can_quote(organization_id)) with check (can_quote(organization_id));
-- Versiot ja rivit kirjoitetaan vain RPC:llä / taustaprosessilla.
create policy price_list_versions_select on public.price_list_versions for select using (can_quote(organization_id));
create policy price_list_items_select on public.price_list_items for select using (can_quote(organization_id));
create policy tasks_select on public.background_tasks for select using (is_office(organization_id));

create policy packages_select on public.work_packages for select using (can_quote(organization_id));
create policy packages_write on public.work_packages for all
  using (can_quote(organization_id)) with check (can_quote(organization_id));
create policy package_items_sales on public.work_package_items for all
  using (can_quote(organization_id)) with check (can_quote(organization_id));

create policy quote_revisions_select on public.quote_revisions for select using (can_quote(organization_id));

-- Toimittajan ylläpito näkee yritykset ja niiden jäsenet.
create policy org_platform on public.organizations for select using (is_platform_admin());
create policy members_platform on public.organization_members for select using (is_platform_admin());

-- ---------------------------------------------------------------------------
-- Hinnoittelu (sama sääntö selaimelle, tekoälyehdotukselle ja työpaketeille)
--   myyntihinta: asiakaskohtainen myyntihinnasto -> yleinen myyntihinnasto
--                -> tuotteen oma hinta -> ostohinta * (1 + kategorian kate-%)
--   ostohinta:   halvin aktiivinen ostohinnasto -> tuotteen käsin syötetty ostohinta
-- Tekoäly ei keksi hintoja: puuttuva hinta palauttaa lähteen 'missing'.
-- ---------------------------------------------------------------------------

create function public._price_for(p_org uuid, p_product uuid, p_customer uuid)
returns table (unit_price numeric, unit_cost numeric, price_source text, price_list_version_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare
  v_p products;
  v_cost numeric;
  v_cost_ver uuid;
  v_price numeric;
  v_src text;
  v_ver uuid;
  v_markup numeric;
begin
  select * into v_p from products where id = p_product and organization_id = p_org;
  if not found then raise exception 'Tuotetta ei löydy'; end if;

  select round(i.price * (1 - i.discount_pct / 100), 4), v.id into v_cost, v_cost_ver
  from price_list_items i
  join price_list_versions v on v.id = i.version_id and v.status = 'active'
  join price_lists l on l.id = v.price_list_id and l.kind = 'purchase'
  where i.organization_id = p_org and i.product_id = p_product
  order by 1 asc limit 1;
  if v_cost is null then
    v_cost := v_p.cost;
    v_cost_ver := null;
  end if;

  select round(i.price * (1 - i.discount_pct / 100), 2), v.id,
         case when l.customer_id is null then 'sales_list' else 'customer_list' end
    into v_price, v_ver, v_src
  from price_list_items i
  join price_list_versions v on v.id = i.version_id and v.status = 'active'
  join price_lists l on l.id = v.price_list_id and l.kind = 'sales'
  where i.organization_id = p_org and i.product_id = p_product
    and (l.customer_id is null or l.customer_id = p_customer)
  order by (l.customer_id is null), 1 asc limit 1;

  if v_price is null and v_p.price > 0 then
    v_price := v_p.price;
    v_src := 'product';
  end if;
  if v_price is null and v_cost is not null then
    select coalesce((markup_pct ->> v_p.category)::numeric, 25) into v_markup from organizations where id = p_org;
    v_price := round(v_cost * (1 + v_markup / 100), 2);
    v_src := 'markup';
  end if;

  return query select v_price, v_cost, coalesce(v_src, 'missing'), coalesce(v_ver, v_cost_ver);
end $$;

create function public.price_for(p_org uuid, p_product uuid, p_customer uuid default null)
returns table (unit_price numeric, unit_cost numeric, price_source text, price_list_version_id uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_quote(p_org);
  return query select * from _price_for(p_org, p_product, p_customer);
end $$;

-- Lisää rivin luonnostarjoukseen. Tuote- ja työrivit hinnoitellaan palvelimella.
create function public.quote_add_line(
  p_quote_id uuid,
  p_kind text,
  p_product_id uuid default null,
  p_description text default null,
  p_qty numeric default 1,
  p_unit text default null,
  p_unit_price numeric default null,
  p_package_id uuid default null,
  p_needs_review boolean default false
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_q quotes;
  v_org organizations;
  v_p products;
  v_pr record;
  v_id uuid;
begin
  select * into v_q from quotes where id = p_quote_id for update;
  if not found then raise exception 'Tarjousta ei löydy'; end if;
  perform _require_quote(v_q.organization_id);
  if v_q.status <> 'draft' then raise exception 'Vain luonnosta voi muokata. Avaa uusi versio.'; end if;
  if coalesce(p_qty, 0) <= 0 then raise exception 'Määrä puuttuu'; end if;
  select * into v_org from organizations where id = v_q.organization_id;

  if p_kind = 'product' then
    select * into v_p from products where id = p_product_id and organization_id = v_q.organization_id;
    if not found then raise exception 'Tuotetta ei löydy'; end if;
    select * into v_pr from _price_for(v_q.organization_id, p_product_id, v_q.customer_id);
    insert into quote_lines (organization_id, quote_id, kind, product_id, description, qty, unit, unit_price, unit_cost,
                             vat_rate, price_source, price_list_version_id, package_id, needs_review, sort)
    values (v_q.organization_id, p_quote_id, 'product', p_product_id, coalesce(nullif(trim(p_description), ''), v_p.name),
            p_qty, coalesce(p_unit, v_p.unit), coalesce(v_pr.unit_price, 0), v_pr.unit_cost, v_org.default_vat_rate,
            v_pr.price_source, v_pr.price_list_version_id, p_package_id,
            p_needs_review or v_pr.price_source = 'missing' or v_pr.unit_cost is null,
            coalesce((select max(sort) + 1 from quote_lines where quote_id = p_quote_id), 0))
    returning id into v_id;
  elsif p_kind = 'labor' then
    insert into quote_lines (organization_id, quote_id, kind, description, qty, unit, unit_price, unit_cost, vat_rate,
                             price_source, package_id, needs_review, sort)
    values (v_q.organization_id, p_quote_id, 'labor', coalesce(nullif(trim(p_description), ''), 'Asennustyö'), p_qty, 'h',
            coalesce(p_unit_price, v_org.hourly_rate), v_org.labor_cost_rate, v_org.default_vat_rate, 'labor',
            p_package_id, p_needs_review, coalesce((select max(sort) + 1 from quote_lines where quote_id = p_quote_id), 0))
    returning id into v_id;
  elsif p_kind = 'other' then
    insert into quote_lines (organization_id, quote_id, kind, description, qty, unit, unit_price, vat_rate,
                             price_source, package_id, needs_review, sort)
    values (v_q.organization_id, p_quote_id, 'other', coalesce(nullif(trim(p_description), ''), 'Muu'), p_qty,
            coalesce(p_unit, 'kpl'), coalesce(p_unit_price, 0), v_org.default_vat_rate, 'manual', p_package_id,
            p_needs_review, coalesce((select max(sort) + 1 from quote_lines where quote_id = p_quote_id), 0))
    returning id into v_id;
  else
    raise exception 'Tuntematon rivityyppi';
  end if;
  return v_id;
end $$;

-- Työpaketti puretaan tarjousriveiksi (kerroin = montako kertaa paketti tehdään).
create function public.quote_add_package(p_quote_id uuid, p_package_id uuid, p_multiplier numeric default 1)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_q quotes;
  v_i work_package_items;
  v_n int := 0;
begin
  select * into v_q from quotes where id = p_quote_id;
  if not found then raise exception 'Tarjousta ei löydy'; end if;
  perform _require_quote(v_q.organization_id);
  if not exists (select 1 from work_packages where id = p_package_id and organization_id = v_q.organization_id) then
    raise exception 'Työpakettia ei löydy';
  end if;
  for v_i in select * from work_package_items where package_id = p_package_id order by sort loop
    perform quote_add_line(p_quote_id, v_i.kind, v_i.product_id, v_i.description,
                           v_i.qty * coalesce(p_multiplier, 1), v_i.unit, v_i.unit_price, p_package_id, false);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Hinnat ja summat lukittuna versiokuvaksi.
create function public._quote_snapshot(p_quote_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'quote', to_jsonb(q) - 'organization_id',
    'customer', (select to_jsonb(c) - 'organization_id' from customers c where c.id = q.customer_id),
    'lines', coalesce((select jsonb_agg(to_jsonb(l) - 'organization_id' order by l.sort) from quote_lines l where l.quote_id = q.id), '[]'::jsonb),
    'net', coalesce((select sum(round(l.qty * l.unit_price * (1 - l.discount_pct / 100), 2)) from quote_lines l where l.quote_id = q.id), 0),
    'vat', coalesce((select sum(round(l.qty * l.unit_price * (1 - l.discount_pct / 100) * l.vat_rate / 100, 2)) from quote_lines l where l.quote_id = q.id), 0)
  )
  from quotes q where q.id = p_quote_id;
$$;

create function public.send_quote(p_quote_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_q quotes;
begin
  select * into v_q from quotes where id = p_quote_id for update;
  if not found then raise exception 'Tarjousta ei löydy'; end if;
  perform _require_quote(v_q.organization_id);
  if v_q.status = 'sent' then return v_q.revision; end if;
  if v_q.status <> 'draft' then raise exception 'Tarjous on jo käsitelty'; end if;
  if not exists (select 1 from quote_lines where quote_id = p_quote_id) then raise exception 'Tarjouksessa ei ole rivejä'; end if;
  insert into quote_revisions (organization_id, quote_id, revision, snapshot, sent_by)
  values (v_q.organization_id, p_quote_id, v_q.revision, _quote_snapshot(p_quote_id), auth.uid())
  on conflict (quote_id, revision) do update set snapshot = excluded.snapshot, sent_by = excluded.sent_by, created_at = now();
  update quotes set status = 'sent', sent_at = now() where id = p_quote_id;
  if v_q.quote_request_id is not null then
    update quote_requests set status = 'quoted' where id = v_q.quote_request_id and status in ('new', 'in_progress');
  end if;
  perform _audit(v_q.organization_id, 'send_quote', 'quote', p_quote_id, jsonb_build_object('revision', v_q.revision));
  return v_q.revision;
end $$;

-- Lähetetyn tarjouksen muutos: uusi luonnosversio, edellinen versiokuva säilyy.
create function public.revise_quote(p_quote_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_q quotes;
begin
  select * into v_q from quotes where id = p_quote_id for update;
  if not found then raise exception 'Tarjousta ei löydy'; end if;
  perform _require_quote(v_q.organization_id);
  if v_q.status = 'draft' then return v_q.revision; end if;
  if v_q.status <> 'sent' then raise exception 'Hyväksyttyä tai hylättyä tarjousta ei voi muuttaa'; end if;
  update quotes set status = 'draft', revision = revision + 1, sent_at = null where id = p_quote_id;
  perform _audit(v_q.organization_id, 'revise_quote', 'quote', p_quote_id, jsonb_build_object('revision', v_q.revision + 1));
  return v_q.revision + 1;
end $$;

create function public.reject_quote(p_quote_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_q quotes;
begin
  select * into v_q from quotes where id = p_quote_id for update;
  if not found then raise exception 'Tarjousta ei löydy'; end if;
  perform _require_quote(v_q.organization_id);
  if v_q.status = 'accepted' then raise exception 'Hyväksyttyä tarjousta ei voi hylätä'; end if;
  update quotes set status = 'rejected' where id = p_quote_id;
  if v_q.quote_request_id is not null then
    update quote_requests set status = 'rejected' where id = v_q.quote_request_id;
  end if;
end $$;

-- Hyväksyntä lukitsee hyväksytyn version versiokuvaksi.
create or replace function public.accept_quote(p_quote_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_q quotes;
begin
  select * into v_q from quotes where id = p_quote_id for update;
  if not found then raise exception 'Tarjousta ei löydy'; end if;
  perform _require_quote(v_q.organization_id);
  if v_q.status = 'accepted' then return; end if;
  if v_q.status = 'rejected' then raise exception 'Hylättyä tarjousta ei voi hyväksyä'; end if;
  insert into quote_revisions (organization_id, quote_id, revision, snapshot, sent_by)
  values (v_q.organization_id, p_quote_id, v_q.revision, _quote_snapshot(p_quote_id), auth.uid())
  on conflict (quote_id, revision) do nothing;
  update quotes set status = 'accepted', accepted_at = now() where id = p_quote_id;
  if v_q.quote_request_id is not null then
    update quote_requests set status = 'accepted' where id = v_q.quote_request_id;
  end if;
  perform _audit(v_q.organization_id, 'accept_quote', 'quote', p_quote_id, jsonb_build_object('revision', v_q.revision));
end $$;

-- Hyväksytystä tarjouksesta työmääräin samalle asiakkaalle ja kohteelle. Idempotentti.
create or replace function public.create_job_from_quote(
  p_quote_id uuid,
  p_assigned_to uuid default null,
  p_visit_date date default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_q quotes;
  v_c customers;
  v_s sites;
  v_job_id uuid;
begin
  select * into v_q from quotes where id = p_quote_id for update;
  if not found then raise exception 'Tarjousta ei löydy'; end if;
  if auth.uid() is null
     or not (has_module(v_q.organization_id, 'quotes') and has_module(v_q.organization_id, 'service'))
     or not (can_quote(v_q.organization_id) or can_dispatch(v_q.organization_id)) then
    raise exception 'Työmääräimen luonti vaatii Tarjouslaskenta- ja Huoltoputki-moduulit' using errcode = '42501';
  end if;
  if v_q.status <> 'accepted' then
    raise exception 'Vain hyväksytystä tarjouksesta voi luoda työn';
  end if;

  select id into v_job_id from jobs where quote_id = p_quote_id;
  if found then
    return v_job_id;
  end if;

  select * into v_c from customers where id = v_q.customer_id;
  select * into v_s from sites where id = v_q.site_id;

  insert into jobs (organization_id, customer_id, site_id, quote_id, quote_revision, title, description, address, city,
                    contact_name, contact_phone, estimated_hours, created_by, lat, lng)
  values (v_q.organization_id, v_q.customer_id, v_q.site_id, v_q.id, v_q.revision, v_q.title, v_q.description,
          coalesce(v_q.address, v_c.address), coalesce(v_q.city, v_c.city),
          v_c.name, v_c.phone,
          coalesce(nullif((select sum(qty) from quote_lines where quote_id = p_quote_id and kind = 'labor'), 0), v_q.estimated_hours),
          auth.uid(), coalesce(v_s.lat, v_c.lat), coalesce(v_s.lng, v_c.lng))
  returning id into v_job_id;

  insert into job_status_events (organization_id, job_id, from_status, to_status, note, actor)
  values (v_q.organization_id, v_job_id, null, 'draft', format('Luotu tarjouksesta (versio %s)', v_q.revision), auth.uid());

  insert into job_materials (organization_id, job_id, product_id, description, unit, qty_needed)
  select organization_id, v_job_id, product_id, description, unit, qty
  from quote_lines
  where quote_id = p_quote_id and kind = 'product'
  order by sort;

  if p_assigned_to is not null then
    perform assign_visit(v_job_id, p_assigned_to, coalesce(p_visit_date, current_date));
  end if;

  perform _audit(v_q.organization_id, 'create_job_from_quote', 'job', v_job_id,
                 jsonb_build_object('quote_id', p_quote_id, 'revision', v_q.revision));
  return v_job_id;
end $$;

-- ---------------------------------------------------------------------------
-- Hinnastotuonti
-- ---------------------------------------------------------------------------

-- Luo uuden version ja taustatehtävän. Tiedosto on jo ladattu price-lists-bucketiin.
create function public.start_price_list_import(p_price_list_id uuid, p_file_path text, p_file_name text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_l price_lists;
  v_ver uuid;
  v_task uuid;
begin
  select * into v_l from price_lists where id = p_price_list_id;
  if not found then raise exception 'Hinnastoa ei löydy'; end if;
  perform _require_quote(v_l.organization_id);
  if split_part(p_file_path, '/', 1) <> v_l.organization_id::text then
    raise exception 'Virheellinen tiedostopolku' using errcode = '42501';
  end if;
  insert into price_list_versions (organization_id, price_list_id, version, status, file_path, file_name, created_by)
  values (v_l.organization_id, p_price_list_id,
          coalesce((select max(version) + 1 from price_list_versions where price_list_id = p_price_list_id), 1),
          'validating', p_file_path, p_file_name, auth.uid())
  returning id into v_ver;
  insert into background_tasks (organization_id, kind, payload, created_by)
  values (v_l.organization_id, 'price_list_import', jsonb_build_object('version_id', v_ver), auth.uid())
  returning id into v_task;
  return jsonb_build_object('version_id', v_ver, 'task_id', v_task);
end $$;

-- Käyttöönotto vain onnistuneesti tarkistetulle versiolle; edellinen arkistoidaan samassa transaktiossa.
-- Jo lähetettyjen tarjousten hinnat eivät muutu (rivit ja versiokuvat ovat snapshotteja).
create function public.activate_price_list_version(p_version_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_v price_list_versions;
begin
  select * into v_v from price_list_versions where id = p_version_id for update;
  if not found then raise exception 'Versiota ei löydy'; end if;
  perform _require_quote(v_v.organization_id);
  if v_v.status = 'active' then return; end if;
  if v_v.status <> 'ready' then
    raise exception 'Vain hyväksytysti tarkistetun version voi ottaa käyttöön';
  end if;
  -- Linkitä rivit tuotteisiin uudelleen (tuotteita on voitu lisätä tuonnin jälkeen).
  update price_list_items i set product_id = p.id
  from products p
  where i.version_id = p_version_id and i.product_id is null
    and p.organization_id = v_v.organization_id and p.sku = i.sku;
  update price_list_versions set status = 'archived'
  where price_list_id = v_v.price_list_id and status = 'active';
  update price_list_versions set status = 'active', activated_at = now(), activated_by = auth.uid(),
         matched_count = (select count(*) from price_list_items where version_id = p_version_id and product_id is not null)
  where id = p_version_id;
  perform _audit(v_v.organization_id, 'activate_price_list', 'price_list_version', p_version_id,
                 jsonb_build_object('price_list_id', v_v.price_list_id, 'version', v_v.version));
end $$;

-- Hinnaston tuntemattomista tuotenumeroista luodaan tuotteet (käyttäjän valinnasta).
create function public.create_products_from_price_list(p_version_id uuid, p_category text default 'sähkö')
returns int
language plpgsql security definer set search_path = public as $$
declare v_v price_list_versions; v_n int;
begin
  select * into v_v from price_list_versions where id = p_version_id;
  if not found then raise exception 'Versiota ei löydy'; end if;
  perform _require_quote(v_v.organization_id);
  if p_category not in ('sähkö', 'lvi', 'muu') then raise exception 'Tuntematon kategoria'; end if;
  with ins as (
    insert into products (organization_id, name, sku_type, sku, unit, price, category)
    select distinct on (i.sku) v_v.organization_id, i.name,
           case p_category when 'sähkö' then 'sahkonumero' when 'lvi' then 'lvinumero' else 'other' end,
           i.sku, i.unit, 0, p_category
    from price_list_items i
    where i.version_id = p_version_id and i.product_id is null
      and not exists (select 1 from products p where p.organization_id = v_v.organization_id and p.sku = i.sku)
    returning id, sku
  )
  select count(*) into v_n from ins;
  update price_list_items i set product_id = p.id
  from products p
  where i.version_id = p_version_id and i.product_id is null
    and p.organization_id = v_v.organization_id and p.sku = i.sku;
  update price_list_versions
  set matched_count = (select count(*) from price_list_items where version_id = p_version_id and product_id is not null)
  where id = p_version_id;
  return v_n;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('price-lists', 'price-lists', false, 20971520, array[
  'text/csv', 'text/plain', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'])
on conflict (id) do nothing;

-- Polku: <organization_id>/<price_list_id>/<tiedosto>
create policy price_lists_read on storage.objects for select to authenticated using (
  bucket_id = 'price-lists' and public.can_quote(((storage.foldername(name))[1])::uuid)
);
create policy price_lists_write on storage.objects for insert to authenticated with check (
  bucket_id = 'price-lists' and public.can_quote(((storage.foldername(name))[1])::uuid)
);

-- ---------------------------------------------------------------------------
-- Toimittajan ylläpito: yritykset ja moduulilisenssit
-- ---------------------------------------------------------------------------

create function public._require_platform() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_platform_admin() then
    raise exception 'Vain ohjelman ylläpidolla on oikeus tähän' using errcode = '42501';
  end if;
end $$;

create function public.create_organization(p_name text, p_slug text, p_modules text[] default '{}')
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_m text;
begin
  perform _require_platform();
  if coalesce(trim(p_name), '') = '' then raise exception 'Nimi puuttuu'; end if;
  insert into organizations (name, slug) values (trim(p_name), lower(trim(p_slug))) returning id into v_id;
  foreach v_m in array coalesce(p_modules, '{}') loop
    insert into module_entitlements (organization_id, module, updated_by) values (v_id, v_m, auth.uid());
  end loop;
  perform _audit(v_id, 'create_organization', 'organization', v_id, jsonb_build_object('modules', p_modules));
  return v_id;
end $$;

-- p_enabled = false poistaa moduulin heti. Myöhemmin laskutusjärjestelmä voi kutsua samaa logiikkaa.
create function public.set_entitlement(p_org uuid, p_module text, p_enabled boolean,
                                       p_valid_until date default null, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_platform();
  if p_module not in ('quotes', 'service') then raise exception 'Tuntematon moduuli'; end if;
  if p_enabled then
    insert into module_entitlements (organization_id, module, valid_until, note, updated_by)
    values (p_org, p_module, p_valid_until, p_note, auth.uid())
    on conflict (organization_id, module) do update
      set valid_until = excluded.valid_until, note = coalesce(excluded.note, module_entitlements.note),
          valid_from = least(module_entitlements.valid_from, current_date),
          updated_by = auth.uid(), updated_at = now();
  else
    delete from module_entitlements where organization_id = p_org and module = p_module;
  end if;
  perform _audit(p_org, case when p_enabled then 'enable_module' else 'disable_module' end, 'organization', p_org,
                 jsonb_build_object('module', p_module, 'valid_until', p_valid_until));
end $$;

-- ---------------------------------------------------------------------------
-- Oikeudet
-- ---------------------------------------------------------------------------

revoke execute on function public._ensure_site(uuid, uuid, text, text, double precision, double precision) from public, anon, authenticated;
revoke execute on function public._price_for(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public._quote_snapshot(uuid) from public, anon, authenticated;
revoke execute on function public._require_platform() from public, anon, authenticated;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
  loop
    execute format('revoke execute on function %s from anon', r.sig);
  end loop;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.background_tasks, public.price_list_versions;
exception when undefined_object then
  raise notice 'supabase_realtime-julkaisua ei ole';
end $$;
