-- Review and reconcile the legacy schema before applying. See the remediation plan.
-- This migration changes privileges and constraints. It does not change row values.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $$
declare t text;
begin
  if current_setting('server_version_num')::integer < 150000 then
    raise exception 'PostgreSQL 15 or newer is required';
  end if;
  if exists (select 1 from pg_roles where rolname in ('anon','authenticated') and (rolsuper or rolbypassrls)) then
    raise exception 'Untrusted roles must not bypass row security';
  end if;
  foreach t in array array['datasets','insights','market_intelligence','exchange_rates','environmental_data','unified_market_intel'] loop
    if to_regclass('public.' || t) is null then
      raise exception 'Missing required legacy relation public.%', t;
    end if;
  end loop;
  if not exists (select 1 from pg_class where oid = 'public.unified_market_intel'::regclass and relkind = 'v') then
    raise exception 'unified_market_intel must be a view';
  end if;
  foreach t in array array['unified_market_intel','market_intelligence','exchange_rates','environmental_data'] loop
    if not has_table_privilege('service_role', 'public.' || t, 'SELECT') then
      raise exception 'service_role lacks SELECT on public.%', t;
    end if;
  end loop;
  foreach t in array array['market_intelligence','exchange_rates','environmental_data'] loop
    if not has_table_privilege('service_role', 'public.' || t, 'INSERT')
       or not has_table_privilege('service_role', 'public.' || t, 'UPDATE') then
      raise exception 'Review service_role write privileges on public.% before lockdown', t;
    end if;
  end loop;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name in ('datasets','insights')
      and column_name in ('organization_id','org_id','project_id','tenant_id')
  ) then
    raise exception 'Review organization ownership before applying individual ownership constraints';
  end if;
  -- Hold off writes until the ownership constraints are installed.
  lock table public.datasets, public.insights in share row exclusive mode;
  if exists (
    select 1 from public.insights i left join public.datasets d on d.id = i.dataset_id
    where i.dataset_id is not null and
      (d.id is null or i.user_id is null or d.user_id is null or d.user_id is distinct from i.user_id)
  ) then
    raise exception 'Existing insight ownership mismatches require separate review';
  end if;
end $$;

-- The legacy harvester uses service_role. No public application consumer uses
-- this view. The invoker must also have access to all three underlying tables.
alter view public.unified_market_intel set (security_invoker = true);
revoke all on public.unified_market_intel from public, anon, authenticated;
-- Preserve the explicitly intended server reader even if it inherited access.
grant select on public.unified_market_intel to service_role;

-- Legacy publisher tables are server-managed. RLS remains enabled.
revoke all on public.market_intelligence, public.exchange_rates, public.environmental_data
  from public, anon, authenticated;
revoke all on public.datasets, public.insights from public, anon, authenticated;
grant select, insert, update, delete on public.datasets, public.insights to authenticated;

-- Direct revocation cannot remove privileges inherited through other roles.
-- Abort the transaction if the intended effective boundaries were not achieved.
do $$
declare r text; t text; candidate text;
begin
  foreach r in array array['anon','authenticated'] loop
    -- Include roles reachable through membership, even when NOINHERIT is set.
    for candidate in select rolname from pg_roles
      where rolname = r or pg_has_role(r, oid, 'MEMBER')
    loop
    if exists (select 1 from pg_roles where rolname = candidate and (rolsuper or rolbypassrls)) then
      raise exception 'Privileged role reachable from %', r;
    end if;
    if current_setting('server_version_num')::integer >= 170000 then
      foreach t in array array['unified_market_intel','market_intelligence','exchange_rates','environmental_data','datasets','insights'] loop
        if has_table_privilege(candidate, 'public.' || t, 'MAINTAIN') then
          raise exception 'Unexpected MAINTAIN privilege for % on public.%', r, t;
        end if;
      end loop;
    end if;
    foreach t in array array['unified_market_intel','market_intelligence','exchange_rates','environmental_data'] loop
      if has_table_privilege(candidate, 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         or has_any_column_privilege(candidate, 'public.' || t, 'SELECT,INSERT,UPDATE,REFERENCES') then
        raise exception 'Inherited privilege remains for % on public.%', r, t;
      end if;
    end loop;
    foreach t in array array['datasets','insights'] loop
      if has_table_privilege(candidate, 'public.' || t, 'TRUNCATE,REFERENCES,TRIGGER')
         or has_any_column_privilege(candidate, 'public.' || t, 'REFERENCES')
         or (r = 'anon' and (has_table_privilege(candidate, 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE')
           or has_any_column_privilege(candidate, 'public.' || t, 'SELECT,INSERT,UPDATE'))) then
        raise exception 'Unexpected effective privilege for % on public.%', r, t;
      end if;
    end loop;
    end loop;
  end loop;
end $$;

-- The existing single-column FK does not enforce matching owners.
-- The unique index can briefly block writes. Timeouts bound lock waits.
create unique index datasets_id_user_id_security_idx on public.datasets (id, user_id);
alter table public.datasets add constraint datasets_id_user_id_security_key
  unique using index datasets_id_user_id_security_idx;
alter table public.insights add constraint insights_dataset_owner_fkey
  foreign key (dataset_id, user_id) references public.datasets (id, user_id)
  on delete cascade not valid;
alter table public.insights add constraint insights_linked_owner_required
  check (dataset_id is null or user_id is not null) not valid;

create function public.prevent_security_owner_reassignment()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'Ownership cannot be reassigned' using errcode = '23514';
  end if;
  if tg_table_name = 'insights' then
    if new.dataset_id is distinct from old.dataset_id then
      raise exception 'Insight dataset cannot be reassigned' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.prevent_security_owner_reassignment() from public, anon, authenticated;
create trigger datasets_immutable_owner before update of user_id on public.datasets
  for each row execute function public.prevent_security_owner_reassignment();
create trigger insights_immutable_owner before update of user_id, dataset_id on public.insights
  for each row execute function public.prevent_security_owner_reassignment();

-- Restrictive policies also constrain any existing permissive policies.
alter table public.datasets enable row level security;
alter table public.insights enable row level security;
create policy datasets_owner_boundary on public.datasets as restrictive
  for all to authenticated using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy insights_owner_boundary on public.insights as restrictive
  for all to authenticated using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id and
    (dataset_id is null or exists (
      select 1 from public.datasets d where d.id = dataset_id and d.user_id = auth.uid()
    ))
  );
-- Ensure access remains possible if legacy permissive policies were absent.
create policy datasets_authenticated_access on public.datasets for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy insights_authenticated_access on public.insights for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
commit;
