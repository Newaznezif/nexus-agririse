# Data sync: how the scheduled pipeline is turned on

The live dashboards work without persistence: publisher-backed analysis runs through typed
connectors and shows the observation date. On `/map`, a separate persisted MODIS snapshot is
also displayed when available and valid; it is never substituted for live pixel analysis. The
sync adds **history** (price series, climate seasons, exchange-rate time series) and survival
of publisher outages without inventing a live value.

The deployment instructions below have not been executed from this environment. Supabase
credentials are not configured here, so migration application, PostgREST exposure, and
database writes cannot be verified. Treat those deployment states as unknown unless an
operator confirms them.

## 1. What runs

`lib/data/sync.ts` → `POST /api/data/sync`. Five established tasks run today, and three
migration-gated tasks are held back until their tables are available:

| Task | Publishers | Writes | Roughly |
| --- | --- | --- | --- |
| `locations` | our own catalogue (geoBoundaries-verified names) | `data.location` | 12 rows |
| `market-prices` | HDX / WFP Ethiopian Food Prices Survey | `data.market_price_observations` | 24 months of national survey rows |
| `climate` | Open-Meteo, NASA POWER | `data.daily_climate`, plus the owned columns of `public.environmental_data` | 12 places × (45 days history + 7 days forecast) × 2 publishers |
| `exchange` | NBE, World Bank (unofficial ETB + annual indicators) | `data.exchange_rate_observations`, `data.economic_indicator_observations` | daily official + monthly unofficial + annual benchmarks, kept separate |
| `satellite` | NASA GIBS | `data.satellite_layers`, `data.satellite_observations` | 8 sampled points per layer, latest composite |
| `geo-vectors` | EthioAdmin, GRID3 and CDE ArcGIS services (counts only) | `data.geo_vector_layers` — **gated** | 12 registry rows, one cheap `returnCountOnly` per layer |
| `modis-vegetation` | NASA MOD13Q1.061 through ORNL DAAC | `data.modis_composite_catalog`, `data.modis_area_observations` — **gated** | Up to ten new 16-day composites for one eligible ADM1 boundary per run |
| `modis-vegetation-baseline` | NASA MOD13Q1.061 through ORNL DAAC | `data.modis_composite_catalog`, `data.modis_area_observations`, `data.modis_area_baselines` — **gated** | One eligible ADM1 boundary per run; baseline is not calculated below 15 passing same-season samples |

### The gated task: `geo-vectors`

Its table comes from `supabase/migrations/20261030000100_data_geospatial_reference.sql`. The
task is in `GATED_SYNC_TASKS` rather than in the running list: before each run,
`probeTable('geo_vector_layers')` asks PostgREST for it, and a
`PGRST205` (relation not in the exposed schema) leaves the task out of the run entirely. The
report says so in a `deferred` array — `{ task, reason }`, printed by `scripts/run-sync.mjs` as
"not run — …" and stored in the run row's `detail` — and `GET /api/data/sync` lists the gated
tasks with the table each one waits on.

Two things this deliberately avoids. It does not record a skipped run as a success, and it does
not fail the run either: the other five tasks genuinely succeeded, and a permanent `failed` flag
would train the operator to ignore the schedule. A deferred task is neither, and the reason
string is the database's own words rather than a guess. Applying the migration starts the task
with no code change.

The MODIS tasks are similarly gated by the additive
`supabase/migrations/20261217000200_modis_vegetation_persistence.sql` migration. It creates a
date-catalog table, area-level observed summaries, and derived baseline rows. It does not store
source pixel grids or user project geometry. RLS is enabled and forced with no policies;
`anon`/`authenticated` are revoked and the service role gets only the privileges used by the
sync. Stable product/date/boundary revision/processing keys make each upsert idempotent.
Failed subset dates are not written as measurements, and sync-run records retain
incomplete/failed status rather than substituting zero.

`modis-vegetation` checks the latest persisted area date before requesting numerical subsets,
so a run with no new composite only checks the date catalogs and does not re-ingest old dates.
It handles one eligible ADM1 boundary per run and at most ten new dates. The weekly baseline
task also handles one boundary per run and stores sample counts, gaps, and status; anomaly and
VCI are withheld unless at least 15 same-season samples pass. Only Addis Ababa and Hareri
currently fit the verified one-subset path. The other nine pinned ADM1 boundaries are reported
as unsupported coverage, not silently treated as analyzed. ADM2/ADM3/ADM4 and kebele data
remain disabled because of completeness, geometry, hierarchy, resolution, and licensing
uncertainties.

What the task will write when it starts, and what it will not: the registry row per layer
(publisher's live count, our verification count, `count_changed`, stated vintage, licence,
tolerance, `needs_bbox`) and nothing else. `data.geo_vector_features` stays empty until the
`f=geojson` response form is verified against all three services — see section 9 of
`supabase/migrations/README.md`.

The knobs that bound upstream load are constants at the top of `lib/data/sync.ts`
(`PRICE_HISTORY_MONTHS`, `CLIMATE_DAYS_PER_RUN`, `CLIMATE_FORECAST_DAYS`, `CLIMATE_PLACES`,
`SATELLITE_POINTS`, `BATCH_SIZE = 400`, `LEASE_TTL_MINUTES = 20`). They are constants on
purpose: a run that quietly widened its own scope is how a free service gets rate-limited.

`data.market_monthly_summary` is defined by the pack but has **no writer yet**: the
month-on-month figures the markets board shows are computed per request in
`lib/data/wfpMarketPrices.ts` from the live WFP rows, so nothing currently populates that
table and its row count is always 0. The table exists so the derived figures have a
provenance-correct home (`value_kind = 'estimated'`, both observation dates stored) when a
task is written for it.

Each attempt writes a `data.sync_runs` row first and closes it `succeeded` / `partial` /
`failed`, with a sanitized reason (200 chars, no URL query). Before contacting anyone it claims
`data.sync_leases` for `nexus-data-sync`; a second concurrent worker records `skipped_overlap`
and writes nothing. That lease table exists because serverless workers have no session in which
to hold an advisory lock.

## 2. Credentials it needs

The service-role key and sync trigger secret are server/scheduler secrets. The Supabase URL
and anon key are intentionally public (`NEXT_PUBLIC_*`) and remain subject to RLS. None is a
third-party publisher API key; the integrated publishers are keyless.

| Variable | Where | Needed for |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | server + client | client reads (anon) and the admin client's base URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client | RLS-scoped reads from the browser |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only** | `lib/supabaseAdmin.ts`, and therefore the sync. Never in client code, logs, or responses. |
| `SYNC_SECRET` | server + scheduler | bearer token that authorizes `POST /api/data/sync`. Minimum 16 characters. |

`lib/supabaseAdmin.ts` fails closed: browser-side it refuses outright, and server-side it names
the missing variable (never its value). `POST /api/data/sync` refuses when `SYNC_SECRET` is
absent or short, so an unconfigured deployment is a closed endpoint rather than an open one.

Also required, and the step most easily missed: the `data` schema must be **exposed to
PostgREST** (the runner calls `client.schema('data')`). Options A/B/C and their costs are in
`supabase/migrations/README.md` §6. Until then the sync reports `blocked` and the dashboard
keeps serving live publisher data.

### The current state, stated plainly

The local environment has no `NEXT_PUBLIC_SUPABASE_URL`, service-role key, or sync secret.
Repository migration documentation says schema exposure and migrations require operator
review and pre-flight. This checkout cannot confirm whether a remote production database has
applied them or exposed `data` through PostgREST.

The consequence has to be said out loud rather than inferred from a green build:

- Database persistence is **not verified** on any environment from this checkout. A Preview
  deployment proves the app compiles and the live routes answer; it proves nothing about
  `data.*`.
- `GET /api/data/status?persisted=1` will report no stored runs (`data.sync` empty, or the
  request fails on the missing schema), and `SourceStatusPanel` will say so. That is the
  correct output for this state, not a bug to fix by faking a row.
- `POST /api/data/sync` on a Preview either refuses (no `SYNC_SECRET`/service-role key set) or
  runs and records `blocked`/`failed`. Do not schedule it against a Preview.
- A build passing, a Preview existing, and the migration files being committed are different
  from the migrations being applied. None of them authorizes the next step; README §3's
  pre-flight and your review do.

Stage 2D's read-only `GET /api/data/sync` now reports credential configuration separately from
whether the required MODIS tables and `data.sync_runs` can be read through PostgREST. A
successful table probe establishes reachability, **not** that the exact migration ran or that
RLS/ACLs match the reviewed SQL; verify those with the migration README's read-only V1–V9
queries. `GET /api/data/vegetation/persisted?region=...` returns a validated summary when
available, labels snapshots older than 32 days stale, and reports unavailable/no-data states
without substituting them for live analysis.

## 3. Turning it on

1. Review and apply the existing migrations and `20261217000200_modis_vegetation_persistence.sql` in order, one file per
   transaction, after running the P0–P7 pre-flight queries in the README. Apply them through
   the Supabase SQL editor or `supabase db push` — your call, executed by you.
2. Set the four variables above in the deployment's secret store (never in a committed file).
3. Expose the `data` schema to PostgREST per README §6, then verify with README §7 (V1–V9).
   README §2a explains why one-file-at-a-time matters for a failed apply, and §8 is the
   rollback — read §8b before dropping anything, since the two domains back columns on
   `public.environmental_data`.
4. Add a scheduler. It needs only the URL and `SYNC_SECRET`; it never needs the service-role
   key, which is why the trigger is an HTTP call and not a local script with database access.

### Stage 2D production activation checklist

The code in a feature branch does not activate a production database or schedule. Before
running either MODIS task, the repository owner must:

1. Review the existing migration pack and pre-flight queries, then apply pending files in
   timestamp order, one reviewed file per transaction, through Supabase SQL Editor or the
   Supabase CLI. `supabase db push` applies every pending migration; do not use it unless the
   owner has reviewed the entire pending set. The vegetation migration depends on the earlier
   `data` schema and service-role grants.
2. Expose the `data` schema to PostgREST using the hosted project's API settings, reload the
   schema cache, and run the README V1–V9 checks. Confirm RLS is enabled/forced, no
   anon/authenticated policies or grants exist, and service-role privileges are as intended.
3. Configure `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a randomly generated
   `SYNC_SECRET` (at least 16 characters) in the Vercel server environment. Keep the service
   role and sync secret out of GitHub repository variables, client bundles, logs, and local
   output. Redeploy after changing environment settings.
4. Configure the GitHub Actions repository variable `SYNC_URL` to the canonical production
   HTTPS application URL and the Actions secret `SYNC_SECRET` to the same trigger secret.
   The workflow runner does not need the database service-role key. These scheduled workflows
   only become active when present on the repository's default branch (`main`). Configure the
   protected `modis-production-sync` GitHub Environment with an approval or branch policy;
   workflow dispatches are restricted to `main` and scheduled runs are environment-gated.
   Dispatching
   them from an unmerged feature branch is not production verification.
5. Check `GET /api/data/sync` for credentials and database-table reachability. This is a
   read-only probe, not proof of RLS; inspect the SQL checks separately. Then trigger one
   manual `modis-vegetation` run and inspect the JSON result and SQL row counts before
   repeating it. Compare primary-key counts before/after the repeat to establish
   duplicate-prevention behavior. Do the baseline task separately. The sync route allows 300
   seconds and the baseline workflow allows 15 minutes; this extended execution window is used
   for persisted precomputation and cached provider subsets, not as an interactive live-request
   fallback.

Run these **read-only** checks in the Supabase SQL Editor for the three new tables. Expect all
three tables to exist with RLS both enabled and forced; `anon`/`authenticated` effective
privileges false; service-role `SELECT`, `INSERT`, and `UPDATE` true; and no policies. The
constraint query should show a primary key on each table and no foreign keys (boundary/source
identifiers intentionally remain versioned provenance, not references to mutable catalogs).

```sql
select c.relname,
       c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced,
       has_table_privilege('anon', c.oid, 'select') as anon_select,
       has_table_privilege('authenticated', c.oid, 'select') as authenticated_select,
       has_table_privilege('service_role', c.oid, 'select') as service_select,
       has_table_privilege('service_role', c.oid, 'insert') as service_insert,
       has_table_privilege('service_role', c.oid, 'update') as service_update
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'data'
  and c.relname in ('modis_composite_catalog', 'modis_area_observations', 'modis_area_baselines')
  and c.relkind = 'r'
order by c.relname;

select schemaname, tablename, policyname
from pg_policies
where schemaname = 'data'
  and tablename in ('modis_composite_catalog', 'modis_area_observations', 'modis_area_baselines');

select conrelid::regclass as table_name, conname, contype, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid in (
  'data.modis_composite_catalog'::regclass,
  'data.modis_area_observations'::regclass,
  'data.modis_area_baselines'::regclass
)
order by table_name, conname;
```

After two identical controlled task runs, this duplicate check must return no rows:

```sql
select product_id, collection_version, boundary_scope, boundary_id, boundary_revision,
       observed_on, processing_version, count(*) as copies
from data.modis_area_observations
group by product_id, collection_version, boundary_scope, boundary_id, boundary_revision,
         observed_on, processing_version
having count(*) > 1;
```

At the 2026-12-17 Stage 2D check, production's read-only sync endpoint reported
`configured: false`, did not list the MODIS tasks, and the production vegetation area route
returned 404. The MODIS workflows were not listed among workflows on `main`. Those are
deployment-state observations; no synchronization POST or database write was attempted.

**crontab / systemd** — `SYNC_URL` and `SYNC_SECRET` come from the environment;
`scripts/run-sync.mjs` prints neither:

```
SYNC_URL=https://your-app.example.com SYNC_SECRET='…' npm run sync:data
# one publisher group only:
SYNC_URL=https://your-app.example.com SYNC_SECRET='…' node scripts/run-sync.mjs --tasks market-prices
```

Exit codes: `0` no task failed (partial tasks are reported but remain non-fatal unless
`--fail-on-partial` is supplied), `1` the run was blocked or a task failed, `2` transport error
or missing `SYNC_SECRET`.

**GitHub Actions** — the MODIS schedules call the same script. Configure repository variable
`SYNC_URL` and secret `SYNC_SECRET`:

```yaml
on:
  schedule:
    - cron: '20 3 * * *'   # 06:20 EAT, after the NBE daily rate is published
jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '22' }
      - run: node scripts/run-sync.mjs
        env:
          SYNC_URL: ${{ vars.SYNC_URL }}
          SYNC_SECRET: ${{ secrets.SYNC_SECRET }}
```

`modis-vegetation-sync.yml` runs daily at 06:20 UTC (09:20 EAT). The separate
`modis-vegetation-baseline.yml` runs weekly on Sunday at 07:00 UTC (10:00 EAT). Both also
support manual dispatch and pass `--fail-on-partial`, so unsupported coverage or incomplete
composites do not produce a green scheduled check. The server-side sync route is limited to 60
seconds; baseline work is kept separate from the daily composite sync to avoid combining two
expensive jobs.

**Vercel Cron** — `vercel.json` with a POST is the shortest version, but it sends no bearer
token, so it only works behind a platform-level secret header. Not configured in this repo: the
deployment target is yours to choose, and a stray `vercel.json` would be a presumption. If
Vercel is the platform, prefer a Cron Job hitting an endpoint that reads
`process.env.CRON_SECRET` and forwards it, or run the schedule from GitHub Actions as above.

### Cadence, chosen per publisher rather than one global interval

- `market-prices`: the WFP survey is released monthly. A daily run re-fetches the newest month
  and changes nothing else; the run is idempotent because the conflict target is the full
  natural key (`source_id, market_key, commodity, unit, currency, retail, observed_on`).
- `climate`: daily. History is 45 rolling days, so a missed week repairs itself on the next run.
- `exchange`: daily after the NBE publication, plus the World Bank series, which moves monthly
  or annually and is stored with its own `frequency` — the schema CHECK ties
  `official-indicative` to daily and `unofficial-market-average` to monthly, so a monthly
  figure cannot be written as if it were today's rate.
- `satellite`: daily at most; a composite appears every 8–16 days regardless, and
  `data.satellite_layers.latest_available_date` records what is actually there.
- `modis-vegetation`: daily catalog check; a numerical area subset is fetched only when a new
  16-day composite exists, then upserted for one validated ADM1 boundary.
- `modis-vegetation-baseline`: weekly, one ADM1 boundary per run. It is separate because a
  same-season baseline can require up to 20 additional single-date raster subsets.
- A safe single schedule is one run per day. There is no benefit to hourly, and the publishers
  would notice.

## 4. Reading the result

`GET /api/data/status?sources=all&persisted=1` returns the live probes **and** `data.sync`, the
latest run per source from `data.v_source_freshness`. `components/data/SourceStatusPanel.tsx`
renders it under "Stored pipeline"; when the list is empty it says so plainly, because an empty
sync list is a real state, not an error. `GET /api/data/sync` lists the task names and whether
the endpoint credentials are configured, whether the MODIS persistence tables are reachable
through PostgREST, and the gated tasks; it never reveals the secret. Database reachability does
not validate row-level security or prove migration provenance.

`GET /api/data/vegetation/persisted?region=...` reads only the most recent validated area
aggregate, baseline, catalog date, and bounded sync-run metadata for that pinned ADM1 unit.
The map displays it separately from the interactive live-provider analysis; stale or invalid
database rows are labeled or withheld and never replace the live result. The public route
returns summary/provenance fields only, not service credentials, raw raster pixels, or project
geometry.

### Proving a write actually landed

`rows_written` is the runner's own claim, so check it against the tables. Run this in the SQL
editor after the first sync — it reads nothing but counts and the newest stored observation per
source, and it is the one query that distinguishes "the endpoint returned 200" from "rows are
in the database":

```sql
-- What the last run claimed vs what is stored.
select source_key, status, rows_written, rows_rejected, observed_at, error_code, finished_at
  from data.v_source_freshness
 order by started_at desc;

-- Row counts per table, with the newest publisher date each one holds.
select 'location'                    as table_name, count(*) as rows, max(retrieved_at)::date as newest_write, null::date as newest_observation from data.location
union all select 'market_price_observations',    count(*), max(retrieved_at)::date, max(observed_on) from data.market_price_observations
union all select 'daily_climate',                count(*), max(retrieved_at)::date, max(climate_date) from data.daily_climate
union all select 'exchange_rate_observations',   count(*), max(retrieved_at)::date, max(observed_on) from data.exchange_rate_observations
union all select 'economic_indicator_observations', count(*), max(retrieved_at)::date, null::date from data.economic_indicator_observations  -- newest period is text ('2024', '2026-08'), not a date: select max(period) separately
union all select 'satellite_layers',             count(*), null, max(latest_available_date) from data.satellite_layers
union all select 'satellite_observations',       count(*), max(retrieved_at)::date, max(scene_date) from data.satellite_observations
union all select 'market_monthly_summary',       count(*), null, null from data.market_monthly_summary;  -- 0 by design: no writer yet

-- The mirror wrote its columns and left the legacy ones alone.
select location_name, date, source_id, value_kind, rainfall_mm, temp_max, et0_mm,
       soil_moisture_pct, ndvi_index, climate_risk_score
  from data.v_environmental_mirror
 order by record_replaced_at desc limit 10;
```

Three checks that mean more than a row count:
`rows_written` ≈ the table's count for a first run; `max(observed_on)` / `max(climate_date)` is
the publisher's own newest date rather than today's date (a stored "observation" dated today
when the survey is monthly is a lie somewhere upstream); and `select count(*) from
data.sync_runs where status = 'failed'` grows only when a publisher or the REST configuration
is genuinely broken.

### Turning it back off

Disabling the schedule stops all writes; nothing else needs to change. The lease expires on its
own (20 minutes) if a worker dies mid-run, so recovery is "wait, then run again" — the upserts
are idempotent on the natural key, which is what makes a rerun safe rather than duplicating.
To stop writes without touching the scheduler, remove `SUPABASE_SERVICE_ROLE_KEY` from the
deployment: `lib/supabaseAdmin.ts` then fails closed and `/api/data/sync` reports the missing
variable by name, never by value.


## 5. What this pipeline will not do

- Write `public.market_intelligence` or `public.exchange_rates`, or the
  `unified_market_intel` view. The legacy view divides by 10 or multiplies by 1000 depending on
  a `source` string and then labels the result USD; an Ethiopian ETB retail price pushed through
  it becomes a wrong dollar figure with our name on it. New rows go to `data.*` tables that
  store currency, unit, and observation date as columns instead of as arithmetic.
- Touch `soil_moisture_pct`, `ndvi_index` or `climate_risk_score` on `public.environmental_data`.
  Those legacy columns are model output and a placeholder-derived score (`harvester/environment_enricher.py`
  computes them from a hard-coded 100 mm monthly rainfall), and are commented as such in the
  migration. The mirror writes only the columns the new pipeline genuinely sources.
- Blend publishers. NASA POWER and Open-Meteo rows for the same place and day are stored
  separately with their own `source_id`; nothing is averaged into a single "temperature".
- Present a forecast, model output, or benchmark as an Ethiopian observation. `value_kind` is a
  constrained column, every payload carries it, and the contract checker asserts it.
