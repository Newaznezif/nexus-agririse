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
