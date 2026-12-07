-- Versioned copy of the bundled public research. Family overrides remain in ny27_records.
create schema ny27_reference;
revoke all on schema ny27_reference from public,anon,authenticated;
create table ny27_reference.categories (
  name text primary key check (char_length(name) between 1 and 90)
);
create table ny27_reference.stores (
  name text primary key check (char_length(name) between 1 and 90)
);
create table ny27_reference.products (
  sku text primary key,
  name text not null,
  category text not null references ny27_reference.categories(name),
  unit text not null check (unit in ('кг','л','шт.','уп.')),
  stage text not null check (stage in ('early','market','late'))
);
create table ny27_reference.dishes (
  slug text primary key,
  name text not null,
  category text not null,
  servings smallint not null check (servings > 0),
  ready_sku text references ny27_reference.products(sku)
);
create table ny27_reference.dish_ingredients (
  dish text not null references ny27_reference.dishes(slug) on delete cascade,
  sku text not null references ny27_reference.products(sku),
  quantity numeric(12,4) not null check (quantity > 0),
  primary key (dish,sku)
);
create index ny27_dish_ingredients_by_product on ny27_reference.dish_ingredients(sku);
create table ny27_reference.offers (
  sku text not null references ny27_reference.products(sku),
  offer_key text not null,
  checked_at date not null,
  store text not null references ny27_reference.stores(name),
  title text not null,
  price numeric(12,2) check (price >= 0),
  regular_price numeric(12,2) check (regular_price >= 0),
  package_size numeric(12,4) check (package_size > 0),
  url text,
  details jsonb not null check (jsonb_typeof(details)='object'),
  primary key (sku,offer_key,checked_at)
);
create index ny27_reference_store_price on ny27_reference.offers(store,checked_at desc);
alter table ny27_reference.categories enable row level security;
alter table ny27_reference.stores enable row level security;
alter table ny27_reference.products enable row level security;
alter table ny27_reference.dishes enable row level security;
alter table ny27_reference.dish_ingredients enable row level security;
alter table ny27_reference.offers enable row level security;
revoke all on all tables in schema ny27_reference from public,anon,authenticated;
