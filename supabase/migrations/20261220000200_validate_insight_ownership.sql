-- Run only after reviewing existing mismatches and the expected validation scan.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';
alter table public.insights validate constraint insights_dataset_owner_fkey;
alter table public.insights validate constraint insights_linked_owner_required;
commit;
