# Climate coverage and integration review

## 2026-12-20

The starting point was remote main at 0428274af7140a42f99dd71cb97af3c26cf5c6da.
The Vercel production deployment for that commit reported READY. The public
homepage and data status endpoint returned HTTP 200. The persisted vegetation
endpoint reported that its server-side connection was not configured.

## Priorities

1. **Blocked:** Nexusagririse was listed INACTIVE by Supabase. The Vercel
   environment listing did not include SUPABASE_SERVICE_ROLE_KEY or SYNC_SECRET.
   No database writes, migrations, or production sync were performed. Restore
   the project, inspect the live schema and migration history, review pending
   migrations and PostgREST exposure, and configure secrets securely before
   controlled idempotency tests. Keep schedules unactivated until those pass.
2. **Repaired locally:** Duplicate daily records previously inflated monthly
   precipitation, water balance and coverage. SPI and SPEI now withhold all
   records for duplicate dates and exclude invalid dates and forecast records.
   The existing 90% monthly threshold remains unchanged.
3. **Limited:** ADM1 vegetation uses pinned 2016 geometry and the existing
   subset budget. Addis Ababa and Hareri are the validated paths. Wider
   coverage requires additional spatial validation. The baseline and
   observation workflows require protected configuration and live write tests.
4. **Production issue and local repair:** The Addis Ababa climate-indices request
   returned HTTP 504 during this check. The archive is now requested in
   non-overlapping ten-year ranges, each independently cached. Any failed
   range fails the request. A local live Open-Meteo check returned available
   SPI and SPEI for all four scales through 2026-11-30. Production latency
   remains unverified until a reviewed release is deployed.
   Live area requests for Addis Ababa and Hareri returned HTTP 200 with
   successful response envelopes and observation date 2026-11-17.
5. **Review next:** Check the dependency audit findings from npm ci before
   release. It reported 38 vulnerabilities across the installed tree.
   Assess production reachability and upgrade compatibility before changing
   dependencies. Institutional authorization and project management remain
   future work.

## Verification

The vegetation suite passed 25 tests. Three new climate regression tests passed.
TypeScript, focused ESLint and the local production build passed.
These are local checks and do not establish production persistence or a
successful release of the climate fix. Provider requests and database writes
require separate live verification.

## Combined archive provenance

The climate response reports usable precipitation date bounds and per-range
valid-day counts. Bounds can contain gaps. The baseline remains 1991–2020
and is reported separately. Archive endpoints are listed in the provenance
alongside the common archive endpoint. The oldest retrieval timestamp is
used when all ranges have timestamps.

Each uncached location currently makes four parallel archive requests.
The prior live preview returned successfully without a reported rate limit
in the tested location. This does not establish capacity under concurrent
traffic. Keep the current behavior for this correction and monitor upstream
429 responses and latency before introducing concurrency controls.
