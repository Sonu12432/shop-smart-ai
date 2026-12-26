-- =====================================================================
-- ShopSmart AI : PostgreSQL schema for Supabase (with pgvector)
--
-- How to run: Supabase dashboard > SQL Editor > New query > paste > Run.
-- Safe to run more than once (everything is "if not exists").
-- =====================================================================

-- Supabase convention: extensions live in their own schema, not in "public".
create schema if not exists extensions;
create extension if not exists vector with schema extensions;

-- The vector type and its operator classes may live in "extensions" (fresh install)
-- or "public" (if the extension was already enabled from the dashboard). Putting both
-- on the search path makes the rest of this script work either way.
set search_path to public, extensions;

-- ---------------------------------------------------------------------
-- Shared trigger: keep updated_at fresh (the Postgres version of
-- Mongoose's `timestamps: true`)
-- ---------------------------------------------------------------------
create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------
-- products
-- specs  : jsonb  -> a laptop has ramGB/cpu, a shoe has weightG; no empty columns
-- tags   : text[] -> filtered with the array-overlap operator (&&) via a GIN index
-- ---------------------------------------------------------------------
create table if not exists products (
  product_id   text primary key,                       -- public id, e.g. 'LAP101'
  name         text not null,
  category     text not null,
  sub_category text not null,
  brand        text not null,
  description  text not null default '',
  price        numeric(10,2) not null check (price >= 0),
  rating       numeric(2,1)  not null default 0 check (rating between 0 and 5),
  reviews      integer       not null default 0 check (reviews >= 0),
  stock        integer       not null default 0 check (stock >= 0),  -- DB refuses negative stock
  emoji        text,
  tags         text[]  not null default '{}',
  specs        jsonb   not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Case-insensitive lookups: index the lower() expression, so a query on
-- lower(brand) = 'dell' CAN use the index (the Mongo /^Dell$/i regex could not).
create index if not exists products_category_idx on products (lower(category));
create index if not exists products_subcat_idx   on products (lower(sub_category));
create index if not exists products_brand_idx    on products (lower(brand));
create index if not exists products_price_idx    on products (price);
create index if not exists products_rating_idx   on products (rating desc, reviews desc);
create index if not exists products_tags_gin     on products using gin (tags);
create index if not exists products_specs_gin    on products using gin (specs jsonb_path_ops);
-- Range filters on specs ("16GB RAM or more") need b-tree expression indexes:
create index if not exists products_ram_idx     on products (((specs->>'ramGB')::numeric));
create index if not exists products_storage_idx on products (((specs->>'storageGB')::numeric));

drop trigger if exists products_updated_at on products;
create trigger products_updated_at before update on products
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------
-- users
-- ---------------------------------------------------------------------
create table if not exists users (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  email           text not null,
  password_hash   text not null,
  tier            text not null default 'Basic' check (tier in ('Basic', 'Prime', 'Premium')),
  pref_budget     numeric(10,2),
  pref_brands     text[] not null default '{}',
  pref_categories text[] not null default '{}',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
-- Emails are unique regardless of case (A@x.com == a@x.com)
create unique index if not exists users_email_uq on users (lower(email));

drop trigger if exists users_updated_at on users;
create trigger users_updated_at before update on users
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------
-- wishlist & cart: join tables (were arrays embedded in the Mongo user)
-- The composite primary key makes duplicates impossible; the foreign keys
-- make dangling product ids impossible.
-- ---------------------------------------------------------------------
create table if not exists wishlist_items (
  user_id    uuid not null references users(id)           on delete cascade,
  product_id text not null references products(product_id) on delete cascade,
  added_at   timestamptz not null default now(),
  primary key (user_id, product_id)
);

create table if not exists cart_items (
  user_id    uuid not null references users(id)           on delete cascade,
  product_id text not null references products(product_id) on delete cascade,
  qty        integer not null check (qty between 1 and 10),
  added_at   timestamptz not null default now(),
  primary key (user_id, product_id)
);

-- ---------------------------------------------------------------------
-- orders: header + line items + delivery events
-- order_items keeps a SNAPSHOT of name and price at purchase time, so a later
-- price change or product deletion never rewrites history.
-- ---------------------------------------------------------------------
create table if not exists orders (
  order_id   text primary key,                          -- e.g. 'SS-4F9K2X'
  user_id    uuid not null references users(id) on delete cascade,
  total      numeric(12,2) not null check (total >= 0),
  status     text not null default 'PLACED',
  eta        text,
  created_at timestamptz not null default now()
);
create index if not exists orders_user_idx on orders (user_id, created_at desc);

create table if not exists order_items (
  id         bigserial primary key,
  order_id   text not null references orders(order_id) on delete cascade,
  product_id text references products(product_id) on delete set null,
  name       text not null,
  price      numeric(10,2) not null,
  qty        integer not null check (qty > 0)
);
create index if not exists order_items_order_idx on order_items (order_id);

create table if not exists order_events (
  id       bigserial primary key,
  order_id text not null references orders(order_id) on delete cascade,
  status   text not null,
  at       timestamptz not null
);
create index if not exists order_events_order_idx on order_events (order_id, at);

-- ---------------------------------------------------------------------
-- knowledge_chunks: the RAG knowledge base (one row per policy section)
--
-- embedding : 768-dim vector from Gemini (gemini-embedding-001 at 768 dims)
--             NULL until the embedding script fills it in.
-- fts       : generated tsvector for keyword search, so hybrid search
--             (keyword + vector) lives in ONE database.
-- embedded_model: which model made the vector, so we know what to re-embed
--             if the model changes (vectors from different models are not comparable).
-- ---------------------------------------------------------------------
create table if not exists knowledge_chunks (
  id             bigserial primary key,
  document       text not null,
  section        text not null,
  version        text not null,
  effective_date date,
  category       text,
  region         text not null default 'Global',
  content        text not null,
  embedding      vector(768),
  embedded_model text,
  fts            tsvector generated always as (
                   to_tsvector('english',
                     coalesce(document, '') || ' ' || coalesce(section, '') || ' ' ||
                     coalesce(category, '') || ' ' || content)
                 ) stored,
  created_at     timestamptz not null default now(),
  unique (document, section, version)
);
create index if not exists knowledge_fts_gin on knowledge_chunks using gin (fts);
-- HNSW = approximate nearest-neighbour index; cosine distance matches how we query (<=>).
-- (With only ~11 rows Postgres will just scan the table; the index matters at scale.)
create index if not exists knowledge_embedding_hnsw
  on knowledge_chunks using hnsw (embedding vector_cosine_ops);

-- ---------------------------------------------------------------------
-- SECURITY: Supabase exposes every table in "public" through its auto-generated
-- REST API, usable with the public anon key. Without Row Level Security, anyone
-- who has your project URL + anon key could read the users table (password
-- hashes included). We enable RLS and add NO policies, which denies all of that
-- access. Our Express server is unaffected: it connects with the database
-- owner role (the "postgres" user), which bypasses RLS.
-- ---------------------------------------------------------------------
alter table products          enable row level security;
alter table users             enable row level security;
alter table wishlist_items    enable row level security;
alter table cart_items        enable row level security;
alter table orders            enable row level security;
alter table order_items       enable row level security;
alter table order_events      enable row level security;
alter table knowledge_chunks  enable row level security;