-- Run after the quota migration on the isolated synthetic database.
begin;
do $$ begin
  if current_database() <> 'nexus_security_test' then raise exception 'Local test database required'; end if;
end $$;
insert into auth.users values
  ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
set local role anon;
do $$ begin
  begin
    perform public.consume_analysis_request_quota();
    raise exception 'Anonymous quota access accepted';
  exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  begin
    perform public.consume_analysis_request_quota();
    raise exception 'Missing identity accepted';
  exception when invalid_authorization_specification then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$ begin
  for i in 1..10 loop
    if not public.consume_analysis_request_quota() then raise exception 'Quota rejected early'; end if;
  end loop;
  if public.consume_analysis_request_quota() then raise exception 'Quota exceeded'; end if;
  begin
    perform 1 from public.analysis_request_quota;
    raise exception 'Direct quota table access accepted';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
  if not public.consume_analysis_request_quota() then raise exception 'Accounts share quota'; end if;
end $$;
-- A delayed transaction must not reset a newer window backwards.
reset role;
update public.analysis_request_quota set window_start = window_start + interval '1 hour'
where user_id = '00000000-0000-0000-0000-000000000002';
set local role authenticated;
do $$ begin
  if public.consume_analysis_request_quota() then raise exception 'Older window reset quota'; end if;
end $$;
rollback;
