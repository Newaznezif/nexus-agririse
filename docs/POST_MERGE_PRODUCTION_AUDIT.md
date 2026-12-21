# Post-merge production audit

## Deployment evidence

On 20 December 2026, `origin/main` contained
`4cb0524a72385cb80d7ef95a617eb7d376e96da6`. Vercel resolved
[the production alias](https://nexus-agririse.vercel.app/) to deployment
`dpl_DckSwjKeNs9zDCKQTY8v94GmHnzW`, target production, state READY, with
Git ref `main` and that exact SHA. Its [deployment URL](https://nexus-agririse-ksaymobxd-newaznezifs-projects.vercel.app/)
was returned by Vercel. Build events recorded the matching clone, a completed
23-second build and deployment completion. npm warned about the unknown
`cache-dir` environment configuration and install-script allowlisting for
core-js, msw, sharp and unrs-resolver. No build errors were returned.

This audit's corrections are on a separate branch and have not been deployed.
Production observations below describe the merged SHA only.

## Production browser and API evidence

Chromium via Python Playwright visited the eight public routes and twelve
workspace routes at 1440x900, 1920x1080, 1024x768, 768x1024, 375x812 and
430x932. All 120 route/viewport measurements had no document-level horizontal
overflow. No broken images or console errors were recorded during that pass.
Navigation caused 72 aborted requests. These measurements do not establish
visual perfection or authenticated functionality.

Anonymous access to overview, analytics, comparison, insights and upload
redirected to login. Climate, map, market, sources and planned modules rendered
without an account. Demo entry and navigation to all twelve workspace routes
passed. A separate production interaction run passed 13 checks covering contact
and login validation, password visibility, demo entry, market filters, map zoom
and reset, source filters and the local cache control. No account was created,
file uploaded or message sent.

The public routes were `/`, `/about`, `/services`, `/pricing`, `/contact`,
`/testimonial`, `/login` and `/signup`. Workspace routes were `/dashboard`
and its `climate`, `map`, `forecasts`, `analytics`, `comparison`,
`insights`, `upload`, `sources`, `audit`, `security` and `settings`
subroutes. At the deployed SHA, the `forecasts` route displayed markets.

Read-only production probes returned the following results. Times are one
request each and are not service-level guarantees.

| Endpoint | Result | Time |
| --- | --- | --- |
| Weather, Addis Ababa | 200, forecast provenance | 699 ms |
| Climate indices, Addis Ababa | 200, estimated, stale | 21,820 ms |
| Agroclimate, Addis Ababa | 200, NASA POWER modeled | 1,203 ms |
| Teff market history | 200, WFP observed, 1,440 rows | 573 ms |
| Exchange | 200, separate categories | 5,513 ms |
| Administrative boundaries | 200, geoBoundaries | 413 ms |
| Persisted vegetation | 200 envelope, state unavailable | 442 ms |
| Light source status | 200 | 2,496 ms |
| Report data without credentials | 401 | 449 ms |
| Invalid climate coordinates | 400 | 388 ms |
| Analyze and report generation without credentials | 401 each | 484 ms / 1,082 ms |

The climate response reported observation bounds 1990-01-01 through
2026-11-30, baseline 1991-2020, and `stale: true`. The archive segments
reported 3,652, 3,653, 3,652 and 2,526 valid days respectively. Its provenance
explicitly allowed gaps. SPI and SPEI each returned available 1, 3, 6 and
12-month results with 30 baseline samples. The second request took 21,484 ms.
These are gridded reanalysis-derived indicators. They are not station readings.
The market provenance named WFP rEMS and an observation date of 2026-11-15.

## Feature assessment

| Feature | Classification | Evidence and limits |
| --- | --- | --- |
| Public navigation and contact validation | Verified working | Browser checks passed. Contact opens an email draft; delivery was not tested. |
| Overview and workspace navigation | Demo-only | Demo navigation and local controls passed. Real account KPIs require a session. |
| Climate and SPI/SPEI | Verified working | Live endpoints answered for Addis Ababa; indices were stale and slow. Other locations and sustained reliability remain unverified. |
| Weather forecasts | Implemented but not production-verified | Follow-up branch adds a separate forecast view using the existing weather endpoint. |
| Geospatial workspace | Partially implemented | Boundaries and map controls answered. Full spatial coverage and persisted vegetation remain unverified. |
| Market intelligence | Verified working | Live WFP history and browser filters answered during the sample. Coverage depends on the publisher. |
| Analytics and comparison | Demo-only | Demo pages rendered. Account-backed results require credentials. |
| Insights and evidence reports | Partially implemented | Unauthenticated requests were denied. Authenticated generation and PDF export remain unverified. |
| Upload and persistence | Implemented but not production-verified | Demo mode disallows uploads. Storage, RLS, AI and persistence need a test account. |
| Source status | Verified working | Light status endpoint and filter responded. Full source health was not exhaustively verified. |
| Audit and security | Unavailable or broken | Both are explicitly planned modules. No ledger or alert monitoring is implemented. |
| Settings | Partially implemented | Local cache action works. Profile editing, notifications and 2FA management are unavailable. |
| Authentication | Partially implemented | Form validation and anonymous denial passed. Successful sign-in, registration and session renewal need test credentials. |

## Problems and corrections on the review branch

- The old Forecasts route rendered market prices. Market Intelligence now has
  its own route and navigation entry. Weather forecasts show dated model
  values, probability and limitations from the existing weather API.
- The climate UI converted missing rainfall values to zero and treated the
  current local day as historical. Totals now require complete values and the
  current day is classified as forecast.
- The analysis endpoint verified the caller but performed ownership and insert
  operations with a separate anonymous database client. It now passes a
  request-scoped client carrying the verified caller's token. A local HTTP mock
  test checks two callers remain isolated. Database policies were unchanged.
- Session-check failures could leave login or signup loading indefinitely.
  Signup now distinguishes email confirmation from an active session. Sign-out
  failures are displayed, and upload session failures are handled.
- Removed fabricated public example figures and unsupported pricing, security
  and performance claims. Public pages now link to actual views and explain
  account and enquiry paths. Removed an unused hardcoded analysis placeholder.
- The cache control reports when no saved cache exists. Upload guidance now
  discloses configured storage and the Gemini transfer of up to 50 rows.
- Overview counts now use stored account records and surface retrieval
  failures. The account analytics shortcut opens the actual analytics view.
- Uploads now accept an optional country or area. Comparisons use countries
  actually present in stored datasets and omit unspecified locations. Risk classifications no longer imply trade potential or generate seeded trade recommendations.
- Analysis responses are validated before persistence, including the fallback
  response. Provider error messages are no longer logged by that service.

## Security and data integrity

API token verification fails closed and the production anonymous report and
analysis probes returned 401. The browser's demo identity is local and does not
authorize server requests. Public data routes are intentionally readable.
The sync endpoint requires a bearer secret in source code. No sync was run.
Database RLS, bucket visibility and production account isolation could not be
verified without an authorized test account and access to the configured
policies. The existing upload path constructs a public storage URL. Operators
must confirm the bucket is private and access policies are correct before
using sensitive data. Changing those policies requires separate authorization.
The code references public Supabase URL and anon-key configuration for
authentication, server-side service-role and sync-secret configuration for
sync, and a server-side Gemini key for analysis. No environment values were
read or changed for this audit.
Stored AI summaries do not carry publisher evidence and should be treated as
model output. Report evidence has its own source register.

## Validation

TypeScript and the production build passed. ESLint passed with 20 warnings
and no errors. The warnings comprise 11 explicit-any, 4 unused-variable and
5 image optimization warnings in existing code. All 40 Node tests passed.
The local production build passed 126 route/viewport measurements across
21 routes and 36 interaction checks with no document-level overflow. The
browser console recorded 22 HTTP 502 and 10 DNS errors for external requests.
The market success-path fixture is browser-only and does not verify a live
provider. The production checks above used real responses without fixtures.

## Remaining priorities

1. Provide a restricted test account and confirm sign-in, email confirmation,
   upload, ownership enforcement, storage privacy, AI generation and PDF export.
2. Investigate the roughly 22-second climate requests and stale archive
   freshness with production observability. Verify additional locations before
   making reliability commitments.
3. Confirm the persisted vegetation connection and source freshness with the
   service owner. No configuration or migrations were changed.
4. Implement audit and security modules only when real event sources and
   access policies are defined. Review remaining lint warnings and npm build
   warnings during routine maintenance.

## PR #9 security and readiness follow-up

### Recommendation — Ready after specified fixes

PR #9 head b401d6d409cfc1196c8d4c15ea24cc90f54fb9e9 targets main at
4cb0524a72385cb80d7ef95a617eb7d376e96da6. The production alias resolved
to that main commit, READY, deployment dpl_DckSwjKeNs9zDCKQTY8v94GmHnzW.
PR #9 is open and unmerged. Its changes are not production-verified.

### Findings and required actions

- High — Account isolation remains unproven. The API verifies tokens using
  Auth getUser and derives user ID from the returned user. Ownership queries
  filter both dataset ID and user ID. PR #9 passes the caller token to the
  database client. Browser clients also access datasets and insights directly.
  The repository migrations do not establish account-table RLS policies.
  An operator must inspect production policies, grants, bucket privacy and
  migration history and test two restricted accounts for cross-user reads,
  inserts, updates and deletes. Do not enable sensitive uploads until verified.
  No production database access or authenticated test accounts were available.
- Medium — Analysis errors included database messages in server logs. This
  follow-up removes those messages and marks successful analysis responses
  private, no-store. The service-role client is used by server data routes.
- Medium — Climate uses four parallel Open-Meteo archive requests, each with
  a 20-second timeout and bounded retries. The process-local 24-hour cache
  and CDN can avoid cold fetches but cannot guarantee cross-instance hits.
  Failed ranges prevent calculation. No persistent stale fallback is provided.
  Archive freshness is independent of cache age.
- Medium — Persisted vegetation returned an explicit unconfigured state.
  The server requires the Supabase URL and service-role key. This response
  does not prove migration application or table contents. An operator must
  verify configuration presence, applied MODIS migration, data schema access
  and actual observations. No sync or database changes were performed.

### Production observations

Read-only GET / returned 200. Addis Ababa climate returned 200 twice with
Vercel HIT in 304 and 308 ms, observedAt 2026-11-30, retrievedAt
2026-12-20T12:30:33.034Z, stale true. These are CDN hits, not cold timings.
The previous audit measured 21,820 and 21,484 ms. Persisted vegetation
returned 200 in 1,168 ms with state unavailable and reason indicating the
server-side persistence connection is not configured. Anonymous report
access returned 401 in 1,233 ms. No production writes were made.

### Verification scope

Forecast and market routes have distinct purposes on PR #9. Missing rainfall
values are withheld, and risk classifications no longer imply trade potential.
Local tests and browser fixtures do not establish production account isolation.
Authenticated upload, AI generation and export remain unverified. Audit and
security modules remain planned. Verify real provider freshness and cold
latency before claiming production reliability.

## Final security and configuration verification

### Decision

C. Do not merge until production isolation is demonstrated. PR #9 targets main
at 4cb0524 and PR #10 targets the PR #9 branch at b401d6d. Both were open and
unmerged at inspection. PR #10 head was 731659827fa67fd5e80590cc614032ff5450d1ba.
Production remained READY on the main commit, not either review branch.

### Database and storage evidence

The public login assets contained the project reference for the connected
Nexusagririse project. The Supabase project inventory reported INACTIVE.
Read-only migration listing timed out and table and catalog queries returned
database not accessible. The project reference match establishes the public
client target, not the runtime service-role configuration.

| Resource | Repository evidence | Production classification |
| --- | --- | --- |
| public.datasets | Client reads, inserts and deletes by user_id. API ownership check filters id and verified user ID. No account-table RLS migration found. | Blocked by missing database access |
| public.insights | Client reads by user_id and server inserts with caller token. No account-table RLS migration found. | Blocked by missing database access |
| storage.objects / datasets bucket | Browser uploads under user ID and constructs a public URL. A path prefix alone does not enforce ownership. | Bucket visibility and object policies not verified |
| auth.users | Supabase Auth verifies bearer tokens through getUser. No direct user-table access required by the application. | Partially verified |
| data.modis_composite_catalog, data.modis_area_observations, data.modis_area_baselines | MODIS migration enables and forces RLS, revokes anon/authenticated access and grants service_role select/insert/update. | Migration application and effective grants not verified |
| data.sync_runs and other institutional data tables | Source migrations define private data schema access and server-side sync operations. | Effective production policies and grants not verified |

SELECT, INSERT, UPDATE and DELETE protection for account tables and storage
cannot be established from source filters. Direct browser access makes RLS
and storage policies essential. The service-role client reads a non-public
environment variable in server data paths and must remain server-side.
No dedicated test accounts or authorized test objects were available.
All cross-user read, modify and delete tests, object-path tests and signed
URL expiry tests are blocked. No records were created or modified.

### Operator verification checklist

An authorized database operator must confirm the project is active and
connected to the production application. Inspect migration history and
compare it with the repository, including
20261217000200_modis_vegetation_persistence.sql. Run read-only catalog queries:

```sql
select version from supabase_migrations.schema_migrations order by version;
select n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r' and n.nspname in ('public','data','storage')
order by 1,2;
select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies where schemaname in ('public','data','storage')
order by 1,2,3;
select n.nspname, c.relname, r.rolname, p.privilege,
       has_table_privilege(r.oid,c.oid,p.privilege) as allowed
from pg_class c join pg_namespace n on n.oid=c.relnamespace
cross join pg_roles r
cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE')) p(privilege)
where c.relkind='r' and n.nspname in ('public','data','storage')
and r.rolname in ('anon','authenticated','service_role')
order by 1,2,3,4;
select id, public from storage.buckets order by id;
select schemaname, tablename, indexname from pg_indexes
where schemaname='data' and tablename in
('modis_composite_catalog','modis_area_observations','modis_area_baselines');
```

Inspect policy expressions for both USING and WITH CHECK, including
storage.objects bucket and owner/path checks. Verify effective grants and
that no permissive policy grants cross-account access. With separately
authorized test accounts and disposable objects, test both directions for
read/update/delete, spoofed identifiers, anonymous and expired tokens,
and signed URL expiration. Clean up only authorized test objects. A 401
alone does not prove isolation.

### Vegetation and climate

Production returned HTTP 200 with state unavailable and reason that the
server-side persistence connection is not configured. The route checks
NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before querying.
This establishes a missing runtime prerequisite, not which variable is
missing. Check presence without displaying values. An authorized operator
must verify the migration above, data schema exposure, service-role grants,
the boundary revision, indexes and actual MODIS observations. Configure
only through an independently approved production change. SYNC_SECRET
is required for authorized sync, which was not triggered here.

A read-only Addis Ababa request with a distinct query returned 200, CDN MISS,
in 29,198 ms. The repeat returned 200, HIT, in 292 ms. Both reported
observedAt 2026-11-30, retrievedAt 2026-12-20T14:32:04.205Z and stale true.
An earlier request timed out after the client limit of 40 seconds.
A CDN miss does not prove every upstream cache was cold. Four archive
ranges run concurrently with per-request timeouts and retries. No provider
traces were available to attribute the full delay to a specific stage.

### Analysis protection and validation

PR #10 removed database error details from analysis logs and marked successful
responses private, no-store. The follow-up also applies that header to all
analysis errors while preserving JSON fields and status codes. Other logging
paths require separate review. Production anonymous analysis and report
requests returned 401. These results do not verify authenticated authorization.

TypeScript, ESLint and production build passed locally. ESLint reported
19 warnings and no errors. All 41 Node tests passed, including local response
header and mock token isolation tests. Production policy, migration, storage
and cross-user tests remain blocked. No production settings, data or schemas
were changed.
