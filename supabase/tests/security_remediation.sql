-- Run only on the synthetic local fixture after both proposed migrations.
begin;
do $$ begin
  if current_database() <> 'nexus_security_test' then raise exception 'Local test database required'; end if;
end $$;
insert into auth.users values
  ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
insert into public.datasets values
  ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','A',null,null,'test');
insert into public.insights values
  ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001','A','Low','test');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
insert into public.datasets values
  ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','B',null,null,'test');
insert into public.insights values
  ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002',
   '10000000-0000-0000-0000-000000000002','B','Low','test');
do $$
declare n integer;
begin
  if (select count(*) from public.insights) <> 1 then raise exception 'Cross-user read'; end if;
  update public.insights set summary = 'changed' where id = '20000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Cross-user update'; end if;
  delete from public.insights where id = '20000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Cross-user delete'; end if;
  begin
    insert into public.insights values
      ('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002',
       '10000000-0000-0000-0000-000000000001','invalid','Low','test');
    raise exception 'Cross-owner insert succeeded';
  exception when insufficient_privilege or foreign_key_violation then null; end;
  begin
    update public.insights set dataset_id = null where id = '20000000-0000-0000-0000-000000000002';
    raise exception 'Dataset reassignment succeeded';
  exception when check_violation then null; end;
  begin
    update public.datasets set user_id = '00000000-0000-0000-0000-000000000001'
      where id = '10000000-0000-0000-0000-000000000002';
    raise exception 'Owner reassignment succeeded';
  exception when check_violation or insufficient_privilege then null; end;
end $$;
-- Check the reciprocal boundary and legitimate owner operations.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
do $$
declare n integer;
begin
  if (select count(*) from public.datasets) <> 1 then raise exception 'Cross-user dataset read'; end if;
  update public.insights set summary = 'updated' where id = '20000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Owner update denied'; end if;
  begin
    insert into public.insights values
      ('20000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',
       '10000000-0000-0000-0000-000000000002','invalid','Low','test');
    raise exception 'Reciprocal cross-owner insert succeeded';
  exception when insufficient_privilege or foreign_key_violation then null; end;
end $$;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claim.role', 'anon', true);
do $$ begin
  begin
    perform 1 from public.unified_market_intel;
    raise exception 'Anonymous view access succeeded';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.datasets;
    raise exception 'Anonymous dataset access succeeded';
  exception when insufficient_privilege then null; end;
  if has_table_privilege(current_user, 'public.datasets', 'TRUNCATE') then
    raise exception 'Anonymous truncate privilege';
  end if;
end $$;
set local role service_role;
do $$ begin
  perform 1 from public.unified_market_intel;
  begin
    insert into public.insights values
      ('20000000-0000-0000-0000-000000000006',null,
       '10000000-0000-0000-0000-000000000001','invalid','Low','test');
    raise exception 'Null linked owner accepted';
  exception when check_violation then null; end;
  begin
    insert into public.insights values
      ('20000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001',
       '10000000-0000-0000-0000-000000000002','invalid','Low','test');
    raise exception 'Service role bypassed ownership constraint';
  exception when foreign_key_violation then null; end;
end $$;
-- Trusted imports may retain an unlinked insight without an owner.
insert into public.insights values
  ('20000000-0000-0000-0000-000000000007',null,null,'unlinked','Low','test');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
do $$
declare n integer;
begin
  delete from public.insights where id = '20000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Owner delete denied'; end if;
end $$;
rollback;
