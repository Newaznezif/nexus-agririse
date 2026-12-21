-- Synthetic local fixture, installed before the remediation migration.
do $$ begin
  if current_database() <> 'nexus_security_test' then raise exception 'Local test database required'; end if;
end $$;
create role security_test_column_reader;
revoke select on public.market_intelligence from anon;
grant select (id) on public.market_intelligence to security_test_column_reader;
grant security_test_column_reader to anon;
do $$ begin
  if has_table_privilege('anon','public.market_intelligence','SELECT')
     or not has_any_column_privilege('anon','public.market_intelligence','SELECT') then
    raise exception 'Expected inherited column-only grant';
  end if;
end $$;
