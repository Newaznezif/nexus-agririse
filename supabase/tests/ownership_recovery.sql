-- Exercise the committed-first-migration recovery path on synthetic data only.
begin;
do $$ begin
  if current_database() <> 'nexus_security_test' then raise exception 'Local test database required'; end if;
end $$;
insert into auth.users values
  ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
insert into public.datasets values
  ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','A',null,null,'test');
-- Simulate a mismatch that predates a NOT VALID constraint.
alter table public.insights drop constraint insights_dataset_owner_fkey;
insert into public.insights values
  ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
   '10000000-0000-0000-0000-000000000001','mismatch','Low','test');
alter table public.insights add constraint insights_dataset_owner_fkey
  foreign key (dataset_id, user_id) references public.datasets(id, user_id) on delete cascade not valid;
do $$ begin
  begin
    alter table public.insights validate constraint insights_dataset_owner_fkey;
    raise exception 'Expected validation failure';
  exception when foreign_key_violation then null; end;
  if (select convalidated from pg_constraint where conname = 'insights_dataset_owner_fkey'
      and conrelid = 'public.insights'::regclass) then raise exception 'Unexpected validation'; end if;
  begin
    insert into public.insights values
      ('20000000-0000-0000-0000-000000000002',null,'10000000-0000-0000-0000-000000000001','null','Low','test');
    raise exception 'Null linked owner accepted';
  exception when check_violation or not_null_violation then null; end;
  begin
    insert into public.insights values
      ('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002',
       '10000000-0000-0000-0000-000000000001','new mismatch','Low','test');
    raise exception 'New mismatch accepted';
  exception when foreign_key_violation then null; end;
end $$;
-- A separately reviewed repair is simulated only on the synthetic row.
delete from public.insights where id = '20000000-0000-0000-0000-000000000001';
alter table public.insights validate constraint insights_dataset_owner_fkey;
rollback;
