-- Fixed UTC hourly allowance shared by paid analysis endpoints.
-- Only the function owner may access the table directly.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create table public.analysis_request_quota (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  requests integer not null check (requests between 1 and 10)
);
alter table public.analysis_request_quota enable row level security;
revoke all on public.analysis_request_quota from public, anon, authenticated, service_role;

create function public.consume_analysis_request_quota()
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
declare
  caller uuid := auth.uid();
  current_window timestamptz := date_trunc('hour', now() at time zone 'UTC') at time zone 'UTC';
  accepted boolean;
begin
  if caller is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  insert into public.analysis_request_quota as q (user_id, window_start, requests)
  values (caller, current_window, 1)
  on conflict (user_id) do update
    set window_start = excluded.window_start,
        requests = case when q.window_start = excluded.window_start then q.requests + 1 else 1 end
    where q.window_start < excluded.window_start
       or (q.window_start = excluded.window_start and q.requests < 10)
  returning true into accepted;
  return coalesce(accepted, false);
end $$;
revoke all on function public.consume_analysis_request_quota() from public, anon, authenticated, service_role;
grant execute on function public.consume_analysis_request_quota() to authenticated;
commit;
