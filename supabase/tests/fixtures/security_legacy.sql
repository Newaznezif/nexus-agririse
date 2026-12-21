-- Synthetic local PostgreSQL fixture. Never run on a hosted project.
do $$ begin
  if current_database() <> 'nexus_security_test' then
    raise exception 'Local security test database required';
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
end $$;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claim.role', true), '')
$$;
create table auth.users (id uuid primary key);
create table public.datasets (
  id uuid primary key, user_id uuid not null references auth.users(id),
  name text not null, country text, type text, file_url text not null
);
create table public.insights (
  id uuid primary key, user_id uuid not null references auth.users(id),
  dataset_id uuid references public.datasets(id) on delete cascade,
  summary text not null, risk_level text not null, trend text not null
);
create table public.market_intelligence (id integer primary key);
create table public.exchange_rates (id integer primary key);
create table public.environmental_data (id integer primary key);
create view public.unified_market_intel as
  select m.id from public.market_intelligence m
  left join public.exchange_rates e on e.id = m.id
  left join public.environmental_data d on d.id = m.id;
grant all on all tables in schema public to anon, authenticated, service_role;
alter table public.datasets enable row level security;
alter table public.insights enable row level security;
alter table public.market_intelligence enable row level security;
alter table public.exchange_rates enable row level security;
alter table public.environmental_data enable row level security;
create policy legacy_datasets on public.datasets for all using (auth.uid() = user_id);
create policy legacy_insights on public.insights for all using (auth.uid() = user_id);
create policy legacy_market on public.market_intelligence for all
  using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy legacy_environment on public.environmental_data for all
  using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
