# Production security remediation plan

## Scope and status

This is a proposal. No production migrations, grants, policies, records, storage settings, secrets or synchronization settings were changed. The original production observations and catalog queries remain in [the verification report](PRODUCTION_DATABASE_SECURITY_VERIFICATION.md). The two new migrations have been exercised on a synthetic local PostgreSQL database. A production-equivalent restore and end-to-end ingestion have not been verified.

## Findings and corrections

| Finding | Cause and proposed correction |
| --- | --- |
| Anonymous market view access | The production catalog showed a postgres-owned view without security_invoker and SELECT grants to anon and authenticated. Its underlying tables use RLS. The first migration switches the view to invoker rights, removes untrusted access and retains the service-role reader. The legacy publisher tables remain server-managed. Repository consumers use the trusted server path; the view's derived prices remain subject to the existing data-quality limitations. |
| Cross-owner insight references | The existing foreign key checks the dataset ID alone. The proposed composite foreign key checks both dataset ID and user ID. Restrictive policies constrain authenticated access to the caller's own rows and triggers prevent owner or insight dataset reassignment. The current schema models individual ownership, with no organization or project ownership column on these tables. If that changes, stop and design explicit membership authorization. |
| Excess grants | The first migration removes public, anon and authenticated privileges on the affected objects, then grants authenticated CRUD on datasets and insights only. RLS restricts these operations. This also removes TRUNCATE, REFERENCES and TRIGGER from those roles. Review custom roles, inherited privileges, ownership and schema CREATE rights before application. Trusted server and migration roles remain privileged. |
| Missing vegetation persistence | The production endpoint reported an unconfigured server persistence connection. The active database lacked the data schema and MODIS tables. The existing MODIS migration defines the catalog, observations and baselines; its prerequisites and schema exposure must be reconciled first. The endpoint now shares a tested validation routine that withholds invalid data and retains freshness and coverage. No ingestion was activated. |

The ownership foreign key allows a null dataset reference, matching the existing schema. It enforces matching owners on new or updated references even for RLS-bypassing roles. The first migration refuses existing mismatches and detected organization/project/tenant columns. The second validates the constraint against existing rows. Neither migration rewrites or deletes rows. Existing application-specific policies can further restrict access.

## Backup and recovery prerequisites

The prior dashboard reported no backups. Backup availability and retention depend on the current plan and project settings. Check the dashboard and current [Supabase backup documentation](https://supabase.com/docs/guides/platform/backups) with the project owner. Do not enable billing or initiate backups without separate authorization.

1. Obtain approval for an encrypted, access-controlled database backup and a separate storage-object export. Include schema, data, roles/grants, Auth and Storage dependencies using supported Supabase procedures. Database backups do not contain storage object bytes. Inventory buckets, object counts and integrity checks without exposing private data.
2. Restore into an isolated authorized environment. Verify schema, migration history, constraints, policies, representative row counts, role isolation and storage object checksums and accessibility. Record backup age, recovery objectives, owner and restore instructions.
3. Capture the exact pre-change ACLs, policies, view options and definitions and constraints. Confirm recovery access and a maintenance window. Do not proceed until independent restore verification succeeds.

Rollback has not been tested against a production-equivalent restore. Prefer a reviewed forward correction. If necessary, use the captured definitions to reverse only the approved DDL in a controlled window. Restoring old view grants or removing ownership constraints can reopen the vulnerability, so keep access restricted while investigating. Transaction failure rolls back the first migration. The validation step is separate and can be retried after investigation. Database restore can lose writes after the backup and requires a separately approved recovery plan.

## Migration reconciliation

The production catalog contained legacy public tables and the view, but no data schema or Supabase migration tracking table. This does not establish how the legacy SQL was originally applied. The repository includes a six-file data pack, a view lockdown, geospatial reference and MODIS persistence migrations. Do not run a blind db push or mark all versions applied.

1. In a separate authorized environment, capture a schema-only snapshot and catalog evidence of columns, defaults, constraints, indexes, functions, policies, grants and view definitions. Compare each repository migration with actual objects and the legacy harvester SQL. Record each as represented, absent or divergent and record evidence for every decision.
2. Reconstruct the observed legacy state in an isolated database and test the proposed security migrations there. The included synthetic PostgreSQL fixture exercises these two migrations only. Separately test the full reconciled migration sequence against a production-equivalent clone, including extension and geospatial prerequisites.
3. Use the current [Supabase CLI migration guidance](https://supabase.com/docs/reference/cli) for migration repair only after proving equivalence. Mark only verified versions as applied. Review absent and divergent changes individually. Migration repair changes history, not schema. Obtain explicit authorization before changing production history.
4. Review the full pending set and execution order. The MODIS migration requires the data schema and service-role grants. The new security migrations require the legacy public objects and PostgreSQL 15 or later. Review interactions with the earlier view-lockdown migration before approving any sequence.

## Deployment checklist for a separately authorized operator

1. Verify independent database and storage restoration, approved change window, exact target project, and the complete pending migration list.
2. Check actual role memberships, view dependencies and service-role read/write access. Check for mismatched insight ownership and organization/project ownership. Investigate discrepancies without altering records automatically.
3. Estimate table sizes and lock duration. The first migration builds a unique index and adds a constraint, which can block writes. It uses a three-second lock timeout and a 60-second statement timeout. The validation migration scans existing insights. For large tables, plan a separately reviewed concurrent-index approach outside a transaction.
4. Rehearse the exact sequence on the isolated restore, including authorized and unauthorized requests, service-role operations and rollback. Capture pre-change ACLs. Stop on unexpected state or failed checks.
5. Only after explicit production approval, apply the reviewed migration sequence and verify catalog state and two-account isolation. No production execution is authorized by this document.
6. For persistence, verify server-only SUPABASE_SERVICE_ROLE_KEY and NEXT_PUBLIC_SUPABASE_URL point to the intended project without printing values. Confirm data schema exposure to the API and the service-role grants. SYNC_SECRET and the scheduled workflow's SYNC_URL are required for synchronization. Configure and enable ingestion only under separate approval. Verify actual stored source dates, coverage, freshness and idempotent reruns before calling persistence operational.

## Production verification after approval

Read catalog policies, grants, view options and constraint validation status. Confirm anonymous view access is denied, authenticated accounts cannot read or modify each other's rows, and legitimate trusted operations still work. Use authorized test accounts and an approved isolated test-data procedure. Verify the persisted endpoint distinguishes unavailable, empty, invalid, stale and valid records. Check actual source provenance and coverage against ingested records. Never infer production success from local tests.

## Review dependencies

PR #9 targets main. PR #10 targets the PR #9 branch. This branch starts from the later verification work on top of that chain and targets the PR #9 branch for review. Review #9 and #10 first, then reconcile this PR's base after those merges. Review the full diff for inherited audit commits before merging any part of the stack. No PR has been merged by this task.

## Local rehearsal and historical corrections

A separate PostgreSQL 18.1 database was initialized from the repository's legacy harvester SQL with synthetic Auth functions and Supabase role grants. Rehearsing the six-file pack, view lockdown and MODIS migration exposed invalid column aliases in the first migration and incorrect PostgreSQL catalog identifiers in the lockdown. Those SQL references and the corresponding read-only catalog examples have been corrected. The sequence passed after correction. This was a repository-legacy fixture, not a production clone. The PostGIS-dependent geospatial migration was not applied in this rehearsal. Verify its extension and search path in an isolated production-equivalent environment.

The security migration and validation were separately applied to the synthetic ownership fixture. The role tests passed for both owners, reciprocal cross-owner references, unauthorized reads, updates and deletes, reassignment, anonymous access, trusted view access and the foreign key under the service role. A separate mismatched-data rehearsal confirmed the first migration aborts without changing the view's options or anonymous grant. These tests do not establish that production data has no mismatches.

Historical migration edits change the repository's SQL for future runs. If another environment has already tracked these versions, compare its actual definitions and history before any repair or replay. Do not use the corrected files to infer that the old versions were applied. The historical data-pack permissions migration also contains data-schema grant and default-privilege changes, which require review of the full pending sequence.

The Vercel Git configuration disables automatic deployments for the remediation and follow-up branches. Review these branch-specific rules before a later merge. No deployment was requested or initiated.

## Security follow-up and recovery

The analysis and insight-report endpoints share a per-account quota of ten requests per fixed UTC hour. The database function atomically consumes a slot before calling the provider, including attempts that later fail. Requests can span two adjacent windows. The function uses the authenticated JWT identity, has a fixed search path and grants execution only to authenticated callers. Its owner must be a trusted migration role. Direct access to the quota table is denied to application roles. If the function is unavailable, analysis fails closed with HTTP 503. Oversized bodies receive 413 and exhausted quotas receive 429. Apply and verify the quota migration before releasing the application changes. Review quota capacity, database load and ownership on a production-equivalent rehearsal.

Synchronization diagnostics and execution require the operator secret. The GET path uses bounded existence checks. Private dataset uploads store an object path in the existing file_url field. Authenticated downloads use the current session and Storage policies. Existing URL values are unchanged. Verify actual bucket policies and two-account access before release. Public errors expose stable messages without stored diagnostic text.

The first security migration holds write-conflicting locks on datasets and insights through preflight and constraint installation. It commits its ACL, view, trigger and policy changes together. The NOT VALID constraints enforce subsequent writes immediately. The second migration validates existing rows in a separate transaction. A validation failure leaves the first migration committed. A preflight alone without the locks would leave a race.

If validation fails, stop deployment and keep the first migration's protections in place. Inspect pg_constraint for convalidated and definitions, inspect the migration ledger, and query for orphaned, null-owner and mismatched linked insights under authorized read access. Confirm actual ACLs, RLS, triggers and view options. Investigate discrepancies with the data owner. Any repair requires a separately approved, backed-up procedure. Revalidate the constraints after resolving the cause and reconcile migration history only after confirming actual state. A failed validation does not restore the previous database. The synthetic recovery test simulates legacy bad data and validates after a synthetic repair. It does not establish production recovery capability.

Before applying edited historical migrations, compare actual migration history and definitions in each target. Do not replay or rewrite tracked versions blindly. A production-equivalent restore, PostGIS rehearsal, verified backups and an approved change window remain prerequisites. No production database, Storage or secrets were changed by this follow-up.
