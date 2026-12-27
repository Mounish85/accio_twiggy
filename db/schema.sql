create table if not exists restaurants (id text primary key, name text not null, city text not null, cuisine text not null,
  description text, lat double precision not null, lng double precision not null, rating real, opens text not null, closes text not null,
  is_open boolean not null, price_band int);
create table if not exists dishes (id text primary key, restaurant_id text not null references restaurants, name text not null,
  veg_type text not null check (veg_type in ('veg','egg','nonveg')), jain_friendly boolean not null, spice_level int not null,
  allergens text[] not null, price int not null, prep_minutes int not null, rating real);
create table if not exists users (id uuid primary key default gen_random_uuid(), email text unique, password_hash text,
  diet text not null check (diet in ('veg','jain','eggetarian','nonveg')), allergens text[] not null default '{}',
  city text not null, address text, budget int not null default 500);
create table if not exists api_tokens (token_hash text primary key, user_id uuid not null references users on delete cascade);
create table if not exists cart_items (user_id uuid references users on delete cascade, dish_id text references dishes,
  quantity int not null check (quantity between 1 and 20), primary key (user_id, dish_id));
create table if not exists confirmations (id uuid primary key default gen_random_uuid(), user_id uuid not null references users,
  snapshot text not null, high_value_seen boolean not null default false, expires_at timestamptz not null);
create table if not exists orders (id uuid primary key default gen_random_uuid(), user_id uuid not null references users,
  lines jsonb not null, total int not null, placed_at timestamptz not null default now(), cancelled_at timestamptz);
create table if not exists chat_sessions (user_id uuid primary key references users on delete cascade,
  history jsonb not null, pending text);
alter table users add column if not exists lat double precision,
  add column if not exists lng double precision, add column if not exists approve_in_browser boolean;
