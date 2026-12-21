# Production database security verification

## Result

**Blocked by missing access. Do not merge PR #9 or #10 on the strength of
this review.** Authorized read-only database access was not restored.
No production configuration, data, grants, policies, migrations or accounts
were changed. The verification branch and its previous commit remain local.
This document is the only new change in this task.

## Identity and access evidence

- Verified in production: Vercel reports the production alias READY at main
  commit 4cb0524a72385cb80d7ef95a617eb7d376e96da6.
- Verified in production: the public login bundle targets the same project
  reference as the connected Supabase project named Nexusagririse. This
  identifies the browser target, not the server's runtime credentials.
- Blocked by missing access: the authorized Supabase connector lists that
  project as INACTIVE. Migration listing timed out. Table listing, a read-only
  pg_class RLS query and a storage.buckets metadata query returned database
  not accessible. The connector did not establish a specific SQL permission
  failure. No database identity query or policy inspection succeeded.
- Verified locally: branch review/final-security-verification contains
  b58d64c83399c863ca91eafa697dc2e3e5828544. A read-only remote ref lookup
  returned no matching branch. PR #9 remains open against main at b401d6d;
  PR #10 remains open against the PR #9 branch at 7316598.

## Schema and policy evidence

Actual tables, ownership, grants, constraints, indexes, RLS flags and policy
expressions are **Blocked by missing access**. No SELECT, INSERT, UPDATE or
DELETE policy can be confirmed for any production table. The following
are repository expectations only, classified Verified locally.

| Resource | Repository expectation | Production RLS and grants |
| --- | --- | --- |
| auth.users | Supabase Auth manages identities | Blocked by missing access |
| public.datasets | Browser inserts and reads; deletes filter user_id. API checks dataset ID and verified caller ID. | Blocked by missing access |
| public.insights | Browser reads by user_id; analysis inserts with caller token. | Blocked by missing access |
| storage.objects, storage.buckets | Browser uploads to datasets bucket under user ID prefix. | Blocked by missing access |
| public.harvester_status, public.environmental_data | Dashboard status and server sync paths respectively. | Blocked by missing access |
| data.modis_composite_catalog | Migration enables and forces RLS, revokes anon/authenticated, grants service_role select/insert/update. | Blocked by missing access |
| data.modis_area_observations | Same intended RLS and grants. | Blocked by missing access |
| data.modis_area_baselines | Same intended RLS and grants. | Blocked by missing access |
| data.sync_runs, data.sync_leases | Private sync bookkeeping in repository migrations. | Blocked by missing access |
| data.location, data.market_price_observations, data.market_monthly_summary | Private institutional market data. | Blocked by missing access |
| data.daily_climate, data.exchange_rate_observations, data.economic_indicator_observations | Private published data and derived observations. | Blocked by missing access |
| data.satellite_layers, data.satellite_observations | Satellite data. | Blocked by missing access |
| data.geo_vector_layers, data.geo_vector_features, data.geo_raster_scenes | Geospatial reference data. | Blocked by missing access |

No organization, profile, project membership or dedicated audit table
definition was identified in these repository migrations. Actual production
existence is unknown. Report endpoints build evidence bundles and verify
caller tokens; their existence does not establish tenant isolation.

The application supplies user IDs to browser database operations. Such
filters and storage paths do not enforce authorization. Check all applicable
policies, including permissive policy combinations, USING and WITH CHECK,
role grants and ownership constraints. Confirm service_role bypass is
limited to trusted server-side operations. Account-table RLS policies are not
defined in the repository migration files.

## Migration status

All migration application statuses are **Not tested** because the history
query timed out. Repository files are listed below.

- 20261026000100_data_schema_preparation.sql
- 20261026000200_data_market_observations.sql
- 20261026000300_data_weather_and_agroclimate.sql
- 20261026000400_data_exchange_and_indicators.sql
- 20261026000500_data_satellite_observations.sql
- 20261026000600_data_sync_bookkeeping.sql
- 20261027000100_market_intel_view_lockdown.sql
- 20261030000100_data_geospatial_reference.sql
- 20261217000200_modis_vegetation_persistence.sql

## Storage

Bucket visibility, existing object sensitivity, object policies and signed
URL expiry are **Blocked by missing access**. No private objects were read.
The code uses getPublicUrl for the datasets bucket, which does not prove
the bucket is public. No signed URL is generated by that upload path.
A public bucket would expose uploaded files. A private bucket requires
authenticated downloads or authorized signed URLs. Review metadata and
policies before accepting sensitive uploads.

## Vegetation

Verified in production: the persisted endpoint returned HTTP 200 with
state unavailable and reason 'The server-side persistence connection is not
configured.' The server checks NEXT_PUBLIC_SUPABASE_URL and
SUPABASE_SERVICE_ROLE_KEY for presence before making database queries.
This response does not identify which is missing or establish connectivity,
migration status, grants or data presence. No production setting was changed.

The expected migration is 20261217000200_modis_vegetation_persistence.sql.
The endpoint reads the three MODIS tables and data.sync_runs through the
server client. The data schema must be available to the database API and the
server role must have the required schema and table privileges. The sync
write path also requires SYNC_SECRET for authorized sync requests. No sync
was invoked.

Required columns include product_id, collection_version and observed_on
for the catalog, boundary_scope, boundary_id, boundary_revision,
processing_version, observed_on, aggregate_status, value_kind, mean_ndvi,
median_ndvi, coverage and pixel counts for observations, and target_date,
baseline_start_year, baseline_end_year, baseline_status, anomaly_ndvi, vci,
sample_count, annual_observations and failed_years for baselines. See the
migration for the complete columns, constraints and composite primary keys.
The migration defines modis_area_observations_boundary_date_idx and
modis_area_baselines_boundary_date_idx in addition to primary-key indexes.
Actual existence and policy enforcement are blocked.

## Operator action

1. Have the authorized project owner check the project's INACTIVE status
   and database health in the Supabase dashboard. Restore access through
   the approved project administration process if required and separately
   authorized. Reconnect the connector with access to this specific project.
   The observed failure is a connection timeout, not proof of a missing
   password or a particular grant.
2. Prefer an approved read-only database connection with access to catalog
   metadata, storage bucket metadata and migration history. Obtain the
   connection through the project's Connect panel and approved secret
   manager. Have the database administrator provision a least-privileged
   verification role separately if needed. Never share credentials in chat
   or use the application service-role key for routine inspection.
3. Run the read-only catalog queries in POST_MERGE_PRODUCTION_AUDIT.md.
   Include pg_class ownership, pg_policies, effective role privileges,
   information_schema.columns, pg_constraint and pg_indexes. Compare
   migration history and all expected columns and indexes with Git.
   Inspect storage.buckets visibility and storage.objects policy expressions.
   Review project and organization tables if present. Do not query private
   record contents. Verify runtime variable presence through authorized
   deployment administration without exposing values.
4. Request separate authorization for any production account or data tests.
   Have an account administrator provide two dedicated test identities,
   distinct organizations or projects where applicable, and disposable
   records and files. Use approved secure sign-in, never passwords in chat.
   Until authorized, do not create accounts or write test records.

## Cross-user test readiness

**Not tested.** With separately authorized test identities and disposable
objects, verify each identity can read its own records and files. In both
directions attempt reads, updates and deletes of the other identity's
records using direct API and application paths. Test spoofed user, project
and record IDs, anonymous and expired tokens, and signed URL scope and
expiry. Verify organization membership boundaries if implemented. Record
HTTP status and database effects without logging tokens or private content.
Clean up only explicitly authorized test objects.

## Security assessment

Production database security remains **Blocked by missing access**.
The public client target, endpoint availability state and project inventory
were checked. No production policy, grant, migration, bucket privacy or
cross-user isolation claim is supported. Keep the merge blocked until an
authorized operator obtains actual metadata and completes approved isolation
tests. No application code changes were necessary.

## Post-restoration verification

Investigation date 20 December 2026. This section supersedes the blocked
catalog inspection above.

### Decision

**Not ready to merge.** The database is reachable, but the live schema
does not match the repository's data migrations. The legacy market view
has an access path that bypasses the intended base-table RLS. PR #9 and
PR #10 do not repair these production policies or establish account
isolation. No production changes were made during this review.

### Connection and inspection scope

Verified in production: the Supabase project reports ACTIVE_HEALTHY in
eu-west-1. Its reference matches the public production login bundle and
the repository's documented reference. Vercel production remains on main
4cb0524a72385cb80d7ef95a617eb7d376e96da6. The public client match does
not establish server credential presence.

The authorized Supabase connector executed read-only SELECT statements
against the production catalog. The connection reported database
postgres, current_user postgres, transaction_read_only off and
pg_is_in_recovery false. This is a privileged connection, not a
least-privileged read-only session. Only SELECT statements were issued.
No private account or object contents were queried. No writes, policy
changes, migrations, syncs, deployments or merges were performed.

### Migration and schema status

Verified in production: the migration-list API returned an empty list.
to_regclass('supabase_migrations.schema_migrations') returned null,
and no supabase_migrations schema was found. The data schema itself
is absent. The MODIS catalog, observations, baselines and sync_runs
relations all returned null. The public schema contains datasets,
insights, environmental_data, exchange_rates, market_intelligence and
the unified_market_intel view. harvester_status was not present.

The dashboard's No migrations indicator is consistent with the absent
tracking table. SQL Editor or other manual changes can exist without
migration tracking. The observed legacy objects do exist, but their
creation history cannot be established from this database. The data
migration pack is not fully applied in this project because its schema
and tables are absent. The market view lockdown is also not in effect.
The repository README describes manual SQL Editor application as a
possible process. Do not infer that every historical statement was
never run.

All repository migration files remain unconfirmed as tracked
migrations. In particular 20261026000100 through 20261026000600,
20261027000100, 20261030000100 and
20261217000200_modis_vegetation_persistence.sql require a separately
approved reconciliation plan. No migration was applied.

### RLS and grants

The following are actual catalog results. ALL policies apply to all
four row operations. A null WITH CHECK on an ALL policy uses its
USING expression as the check for inserted or updated rows.

| Resource | RLS | Policies and effect | Assessment |
| --- | --- | --- | --- |
| public.datasets | enabled, not forced | ALL, public, USING (auth.uid() = user_id), implicit matching check | Verified in production: ownership predicate for SELECT/INSERT/UPDATE/DELETE. Runtime cross-user tests not performed. |
| public.insights | enabled, not forced | ALL, public, USING (auth.uid() = user_id), implicit matching check. Separate ALL policy checks auth.role() = service_role in USING and WITH CHECK. | Verified in production: row ownership predicate. Failed: dataset_id ownership is not enforced by the foreign key. |
| public.environmental_data | enabled, not forced | ALL, public, USING and WITH CHECK (auth.role() = 'service_role'::text) | Verified in production: ordinary row access restricted to service role. |
| public.market_intelligence | enabled, not forced | ALL, public, USING and WITH CHECK (auth.role() = 'service_role'::text) | Verified in production: ordinary row access restricted to service role. |
| public.exchange_rates | enabled, not forced | No policies | Verified in production: default deny for ordinary row access. |
| public.unified_market_intel | view, no security_invoker option | Owner postgres, SELECT granted to anon and authenticated | Failed: owner bypasses base RLS; the view can expose underlying data despite the base policies. No private rows were fetched. |
| storage.objects | enabled | SELECT USING and INSERT WITH CHECK require bucket_id = 'datasets' and first folder segment equal to auth.uid()::text | Verified in production: scoped policy definitions. No UPDATE or DELETE policy exists, so those operations are denied for ordinary clients. |
| storage.buckets | enabled | No policies | Verified in production: ordinary row access defaults to deny. |
| auth.users | enabled | No pg_policies entry returned | Supabase-managed authentication table. Direct grants and end-to-end Auth behavior were not verified. |
| data.* | absent | No policies or grants to inspect | Failed: repository's intended institutional and MODIS tables do not exist. |

All five public base tables above are owned by postgres. Effective
SELECT, INSERT, UPDATE and DELETE grants are true for anon,
authenticated and service_role on these tables. RLS still governs
ordinary row operations for anon and authenticated. The service_role
and postgres roles have BYPASSRLS; anon and authenticated do not.
Public table ACLs also grant TRUNCATE, REFERENCES and TRIGGER to anon
and authenticated. RLS does not protect TRUNCATE. These privileges
exceed the application need. No direct SQL login is enabled for
anon or authenticated, and no arbitrary SQL endpoint was established.
Review the effective exposure before narrowing grants through a
separately authorized change.

The insights foreign key references datasets(id) with ON DELETE
CASCADE. Its user_id separately references auth.users(id). There is
no constraint tying the insight's user_id to the dataset owner.
A caller can potentially reference another user's dataset ID while
creating an insight owned by the caller. FK checks do not establish
ownership. Confirm this risk with separately authorized isolation
tests and design a consistent database ownership constraint.

The public view joins market_intelligence, exchange_rates and
environmental_data. Its reloptions are null and its owner is
postgres with BYPASSRLS. Effective anon and authenticated SELECT
are true. The repository's 20261027000100 lockdown would revoke
those SELECT grants and set security_invoker, but neither effect is
present. The view is not automatically updatable. No data was read
through it to demonstrate disclosure.

The security-definer function inventory in public, data and storage
returned three Supabase-managed storage lifecycle functions. None
has EXECUTE for anon or authenticated. No public/data
SECURITY DEFINER functions were returned. Managed auth internals
were outside the application-function review.

### Storage

Verified in production: the sole bucket is datasets with public
false. No object bytes or private object records were downloaded.
The object policies are named Give users access to own folder
tlpdrv_0 (SELECT) and tlpdrv_1 (INSERT), both permissive for public.
Their exact predicates are recorded below. No other storage policies
were returned. The application constructs a public URL after upload;
that URL does not confer access to a private bucket. Authorized
downloads or short-lived signed URLs need a reviewed access path.
No signed URL or cross-user storage request was tested.

### Vegetation

Failed: data.modis_composite_catalog, data.modis_area_observations,
data.modis_area_baselines and data.sync_runs are absent. Their
expected indexes, constraints and RLS policies therefore cannot
exist. The MODIS migration specifies composite primary keys,
boundary/date indexes, forced RLS, revoked anon/authenticated
access and service_role SELECT/INSERT/UPDATE grants.

The production GET for Addis Ababa returned HTTP 200 with
state unavailable and reason 'The server-side persistence connection
is not configured.' The deployed route checks presence of
NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before any
database request. At least one runtime prerequisite is missing;
the response cannot identify which. Resuming the project did not
resolve this independent configuration check. The missing data schema
would also block persistence after configuration is supplied.
Server settings and ingestion were left unchanged.

### Cross-user testing

Not tested. No two dedicated authorized test accounts or permission
to create production records were provided. The catalog predicates
are evidence of intended enforcement, not proof of actual end-to-end
isolation. An authorized operator should provision two restricted
test identities and disposable records through an approved process,
then separately authorize tests of own and other-user reads, updates,
deletes, spoofed dataset IDs and storage paths, anonymous and expired
sessions. Verify organization boundaries if such a model is added.
Do not use real customer records.

### Backup prerequisite

The user reports no dashboard backups. Backup inventory was not
independently inspected. Before any future production change, obtain
an approved encrypted off-site database export and separate Storage
object backup, with access controls and retention. Verify coverage
of Auth, roles, schema, data and configuration using the supported
Supabase procedures. Test restoration in an isolated environment
under separate authorization, record the recovery point and recovery
time, and confirm the rollback plan. Database backups contain Storage
metadata, not object bytes. Free plans do not include automatic daily
backups. No export, restore or plan change was performed here.

### Catalog query evidence

The following SELECT queries were run against the authorized project.
Results were limited to catalog metadata and bucket configuration.
The connector used a privileged role. The queries can be repeated by
an authorized operator with appropriate read-only catalog access.

```sql
select current_database() as database_name, current_user as inspection_role,
       current_setting('transaction_read_only') as transaction_read_only,
       pg_is_in_recovery() as in_recovery;

select n.nspname as schema, c.relname as name, c.relkind as kind,
       pg_get_userbyid(c.relowner) as owner, c.relrowsecurity as rls,
       c.relforcerowsecurity as force_rls, c.reloptions as options
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('public','data','storage','auth')
  and c.relkind in ('r','p','v','m','f') order by 1,2;

select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
from pg_policies where schemaname in ('public','data','storage','auth')
order by 1,2,3;

select n.nspname as schema,c.relname as table_name,r.rolname as role,
       p.privilege,has_table_privilege(r.oid,c.oid,p.privilege) as allowed
from pg_class c join pg_namespace n on n.oid=c.relnamespace
cross join pg_roles r
cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE')) p(privilege)
where n.nspname in ('public','data','storage') and c.relkind in ('r','p','v','m')
  and r.rolname in ('anon','authenticated','service_role') order by 1,2,3,4;

select to_regclass('supabase_migrations.schema_migrations') as migration_table,
       to_regnamespace('data') as data_schema,
       to_regclass('data.modis_composite_catalog') as modis_catalog,
       to_regclass('data.modis_area_observations') as modis_observations,
       to_regclass('data.modis_area_baselines') as modis_baselines,
       to_regclass('data.sync_runs') as sync_runs;

select id,public,file_size_limit,allowed_mime_types
from storage.buckets order by id;

select schemaname,tablename,indexname,indexdef from pg_indexes
where schemaname in ('public','data','storage') order by 1,2,3;

select n.nspname as schema,c.relname as table_name,k.conname,k.contype,
       pg_get_constraintdef(k.oid) as definition
from pg_constraint k join pg_class c on c.oid=k.conrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('public','data','storage') order by 1,2,3;

select n.nspname as schema,p.proname as name,
       pg_get_function_identity_arguments(p.oid) as args,
       pg_get_userbyid(p.proowner) as owner,
       coalesce(array_to_string(p.proconfig,','),'') as settings,
       has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where p.prosecdef and n.nspname in ('public','data','storage') order by 1,2;

select n.nspname as schema,c.relname as name,c.reloptions as options,
       pg_get_userbyid(c.relowner) as owner,pg_get_viewdef(c.oid,true) as definition
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('public','data') and c.relkind in ('v','m') order by 1,2;
```

The catalog also confirmed dataset and insight primary keys and user
foreign keys, the insight-to-dataset cascading foreign key, and no
separate user_id indexes on these two tables. The connector's migration
list returned an empty array. The storage predicates were
((bucket_id = 'datasets'::text) AND
(( SELECT (auth.uid())::text AS uid) = (storage.foldername(name))[1])).
The INSERT policy uses this expression as WITH CHECK.

### Required next work

1. Obtain a verified backup and separately authorize remediation.
2. Review the view lockdown and excess grants, including privileges
   outside RLS. Review the insight-to-dataset ownership constraint.
3. Reconcile the actual legacy schema with the reviewed migration
   pack. Validate the pack in an isolated environment before any
   separately approved production application.
4. Verify server configuration presence without displaying values.
   Check schema exposure, MODIS grants and actual ingestion separately.
5. Run authorized two-account isolation tests and repeat the catalog
   inspection before reconsidering either PR.

Reference documentation includes
[PostgreSQL row security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html),
[view security](https://www.postgresql.org/docs/17/sql-createview.html)
and [Supabase backups](https://supabase.com/docs/guides/platform/backups).

## Proposed remediation — local verification only

The production findings above remain open. No production state was changed. The proposed migrations switch the legacy view to invoker rights and restrict its grants, constrain insight references to matching dataset owners, prevent reassignment, and remove excessive untrusted table privileges. These changes have been tested on a synthetic PostgreSQL fixture, not applied to production. See [the remediation plan](PRODUCTION_SECURITY_REMEDIATION_PLAN.md) for prerequisites, limitations and recovery steps.

The existing MODIS persistence migration remains unapplied in production. The endpoint's unavailable response establishes that the server connection configuration check failed; it does not identify which required variable is absent. The database inspection separately established that the data schema was absent. No credentials were inspected or changed. An isolated full-schema rehearsal, verified backups, authorized configuration and an end-to-end ingestion test remain necessary.
