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
