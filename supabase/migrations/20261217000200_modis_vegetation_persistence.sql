-- MOD13Q1 source-catalog metadata and boundary-level analytical products.
-- Source pixel grids are deliberately not archived in Postgres: each subset can be
-- megabytes, and raw-storage / redistribution terms have not been independently confirmed.

do $$
begin
  if to_regnamespace('data') is null then
    raise exception 'Apply the data-schema preparation migration before this MODIS persistence migration.';
  end if;
  if to_regrole('anon') is null or to_regrole('authenticated') is null or to_regrole('service_role') is null then
    raise exception 'This migration requires the Supabase anon, authenticated, and service_role roles.';
  end if;
end $$;

create table if not exists data.modis_composite_catalog (
  product_id text not null,
  collection_version text not null,
  observed_on date not null,
  modis_date text not null check (modis_date ~ '^A[0-9]{7}$'),
  source_id text not null,
  source_name text not null,
  source_url text not null,
  service_url text not null,
  product_doi text not null,
  service_doi text not null,
  temporal_resolution_days smallint not null check (temporal_resolution_days > 0),
  nominal_resolution_m numeric(8, 2) not null check (nominal_resolution_m > 0),
  retrieved_at timestamptz not null,
  primary key (product_id, collection_version, observed_on)
);

create table if not exists data.modis_area_observations (
  product_id text not null,
  collection_version text not null,
  boundary_scope text not null check (boundary_scope in ('admin1', 'project')),
  boundary_id text not null,
  boundary_revision text not null,
  boundary_name text not null,
  observed_on date not null,
  value_kind text not null default 'estimated' check (value_kind = 'estimated'),
  mean_ndvi numeric(8, 6),
  median_ndvi numeric(8, 6),
  aggregate_status text not null check (
    aggregate_status in (
      'available',
      'incomplete-grid-coverage',
      'insufficient-valid-pixels',
      'insufficient-valid-coverage',
      'grid-mismatch'
    )
  ),
  intersecting_pixel_count integer not null check (intersecting_pixel_count >= 0),
  valid_pixel_count integer not null check (valid_pixel_count >= 0),
  valid_area_m2 numeric(18, 3) not null check (valid_area_m2 >= 0),
  boundary_area_m2 numeric(18, 3) not null check (boundary_area_m2 > 0),
  grid_coverage_percent numeric(6, 3) not null check (grid_coverage_percent between 0 and 100),
  valid_coverage_percent numeric(6, 3) not null check (valid_coverage_percent between 0 and 100),
  effective_resolution_m numeric(8, 2) not null check (effective_resolution_m > 0),
  quality_counts jsonb not null,
  processing_version text not null,
  source_id text not null,
  source_name text not null,
  source_url text not null,
  source_methodology text not null,
  source_license text not null,
  retrieved_at timestamptz not null,
  primary key (product_id, collection_version, boundary_scope, boundary_id, boundary_revision, observed_on, processing_version),
  check ((aggregate_status = 'available') = (mean_ndvi is not null and median_ndvi is not null))
);

create index if not exists modis_area_observations_boundary_date_idx
  on data.modis_area_observations (boundary_scope, boundary_id, boundary_revision, observed_on desc);

create table if not exists data.modis_area_baselines (
  product_id text not null,
  collection_version text not null,
  boundary_scope text not null check (boundary_scope in ('admin1', 'project')),
  boundary_id text not null,
  boundary_revision text not null,
  boundary_name text not null,
  target_date date not null,
  value_kind text not null default 'estimated' check (value_kind = 'estimated'),
  baseline_start_year smallint not null,
  baseline_end_year smallint not null,
  baseline_status text not null check (
    baseline_status in (
      'available',
      'available-with-gaps',
      'insufficient-samples',
      'constant-baseline',
      'no-current-area'
    )
  ),
  anomaly_ndvi numeric(8, 6),
  vci numeric(8, 4),
  sample_count smallint not null check (sample_count >= 0),
  candidate_count smallint not null check (candidate_count >= 0),
  annual_observations jsonb not null,
  missing_years smallint[] not null default '{}',
  failed_years smallint[] not null default '{}',
  method text not null,
  processing_version text not null,
  source_id text not null,
  source_name text not null,
  source_url text not null,
  source_methodology text not null,
  source_license text not null,
  calculated_at timestamptz not null,
  primary key (
    product_id,
    collection_version,
    boundary_scope,
    boundary_id,
    boundary_revision,
    target_date,
    baseline_start_year,
    baseline_end_year,
    processing_version
  ),
  check (baseline_start_year <= baseline_end_year),
  check (
    (baseline_status in ('available', 'available-with-gaps') and anomaly_ndvi is not null)
    or baseline_status not in ('available', 'available-with-gaps')
  )
);

create index if not exists modis_area_baselines_boundary_date_idx
  on data.modis_area_baselines (boundary_scope, boundary_id, boundary_revision, target_date desc);

alter table data.modis_composite_catalog enable row level security;
alter table data.modis_area_observations enable row level security;
alter table data.modis_area_baselines enable row level security;
alter table data.modis_composite_catalog force row level security;
alter table data.modis_area_observations force row level security;
alter table data.modis_area_baselines force row level security;

revoke all on data.modis_composite_catalog from public, anon, authenticated;
revoke all on data.modis_area_observations from public, anon, authenticated;
revoke all on data.modis_area_baselines from public, anon, authenticated;
grant select, insert, update on data.modis_composite_catalog to service_role;
grant select, insert, update on data.modis_area_observations to service_role;
grant select, insert, update on data.modis_area_baselines to service_role;

comment on table data.modis_composite_catalog is
  'Private MOD13Q1 date-catalog provenance only; source raster pixel grids are not stored here.';
comment on table data.modis_area_observations is
  'Private MOD13Q1 area aggregates with counts, coverage, QC and processing provenance; no raw pixel values.';
comment on table data.modis_area_baselines is
  'Private same-season baseline, anomaly and VCI products; values are withheld unless minimum sample rules pass.';
