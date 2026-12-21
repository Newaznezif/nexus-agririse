-- Remove the synthetic grant after the migration has rejected it.
do $$ begin
  if current_database() <> 'nexus_security_test' then raise exception 'Local test database required'; end if;
end $$;
revoke security_test_column_reader from anon;
revoke select (id) on public.market_intelligence from security_test_column_reader;
drop role security_test_column_reader;
