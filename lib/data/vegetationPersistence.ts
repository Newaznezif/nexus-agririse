import type { SupabaseClient } from '@supabase/supabase-js';

import { SOURCES } from './sources';
import type {
  ModisAreaCompositeDate,
  ModisAreaVegetationData,
  ModisAreaVegetationRequest,
} from './modisNdvi';

const PRODUCT_ID = 'MOD13Q1';
const COLLECTION_VERSION = '061';
const PROCESSING_VERSION = 'area-aggregation-v1';
const SERVICE_URL = 'https://modis.ornl.gov/rst/api/v1/MOD13Q1';
const PRODUCT_DOI = '10.5067/MODIS/MOD13Q1.061';
const SERVICE_DOI = '10.3334/ORNLDAAC/1600';

export interface VegetationPersistenceResult {
  written: number;
  rejected: number;
  error: { code: string; message: string } | null;
}

export function buildModisCompositeRows(
  dates: ModisAreaCompositeDate[],
  retrievedAt: string,
): Record<string, unknown>[] {
  const source = SOURCES.nasaModisNdvi;
  return dates.map((item) => ({
    product_id: PRODUCT_ID,
    collection_version: COLLECTION_VERSION,
    observed_on: item.date,
    modis_date: item.modisDate,
    source_id: source.id,
    source_name: source.name,
    source_url: source.homeUrl,
    service_url: SERVICE_URL,
    product_doi: PRODUCT_DOI,
    service_doi: SERVICE_DOI,
    temporal_resolution_days: 16,
    nominal_resolution_m: 250,
    retrieved_at: retrievedAt,
  }));
}

export function buildModisAreaObservationRows(
  request: ModisAreaVegetationRequest,
  result: ModisAreaVegetationData,
  methodology: string,
  retrievedAt: string,
): Record<string, unknown>[] {
  if (request.scope !== 'admin1' || !request.boundaryId || !request.boundaryRevision) return [];
  const source = SOURCES.nasaModisNdvi;

  return result.history.flatMap((item) => {
    if (!item.aggregate) return [];
    return [{
      product_id: PRODUCT_ID,
      collection_version: COLLECTION_VERSION,
      boundary_scope: request.scope,
      boundary_id: request.boundaryId,
      boundary_revision: request.boundaryRevision,
      boundary_name: request.label,
      observed_on: item.date,
      value_kind: 'estimated',
      mean_ndvi: item.aggregate.meanNdvi,
      median_ndvi: item.aggregate.medianNdvi,
      aggregate_status: item.aggregate.status,
      intersecting_pixel_count: item.aggregate.intersectingPixelCount,
      valid_pixel_count: item.aggregate.validPixelCount,
      valid_area_m2: item.aggregate.validAreaM2,
      boundary_area_m2: item.aggregate.boundaryAreaM2,
      grid_coverage_percent: item.aggregate.gridCoveragePercent,
      valid_coverage_percent: item.aggregate.validCoveragePercent,
      effective_resolution_m: result.spatialResolution.effectiveMeters,
      quality_counts: item.aggregate.qualityCounts,
      processing_version: PROCESSING_VERSION,
      source_id: source.id,
      source_name: source.name,
      source_url: source.homeUrl,
      source_methodology: methodology,
      source_license: source.license,
      retrieved_at: retrievedAt,
    }];
  });
}

export function buildModisAreaBaselineRow(
  request: ModisAreaVegetationRequest,
  result: ModisAreaVegetationData,
  calculatedAt: string,
): Record<string, unknown> | null {
  const baseline = result.baseline;
  if (
    request.scope !== 'admin1'
    || !request.boundaryId
    || !request.boundaryRevision
    || baseline.status === 'not-requested'
    || !baseline.targetDate
  ) return null;

  const source = SOURCES.nasaModisNdvi;
  return {
    product_id: PRODUCT_ID,
    collection_version: COLLECTION_VERSION,
    boundary_scope: request.scope,
    boundary_id: request.boundaryId,
    boundary_revision: request.boundaryRevision,
    boundary_name: request.label,
    target_date: baseline.targetDate,
    value_kind: 'estimated',
    baseline_start_year: 2001,
    baseline_end_year: 2020,
    baseline_status: baseline.status,
    anomaly_ndvi: baseline.anomaly,
    vci: baseline.vci,
    sample_count: baseline.sampleCount,
    candidate_count: baseline.candidateCount,
    annual_observations: baseline.observations,
    missing_years: baseline.missingYears,
    failed_years: baseline.failedYears,
    method: baseline.reason,
    processing_version: PROCESSING_VERSION,
    source_id: source.id,
    source_name: source.name,
    source_url: source.homeUrl,
    source_methodology: baseline.reason,
    source_license: source.license,
    calculated_at: calculatedAt,
  };
}

export async function getLatestPersistedModisAreaDate(
  client: SupabaseClient,
  request: ModisAreaVegetationRequest,
): Promise<{ ok: true; date: string | null } | { ok: false; error: { code: string; message: string } }> {
  if (request.scope !== 'admin1' || !request.boundaryId || !request.boundaryRevision) {
    return { ok: false, error: { code: 'invalid_boundary_key', message: 'A versioned ADM1 boundary identifier is required.' } };
  }
  const result = await client.schema('data')
    .from('modis_area_observations')
    .select('observed_on')
    .eq('product_id', PRODUCT_ID)
    .eq('collection_version', COLLECTION_VERSION)
    .eq('boundary_scope', request.scope)
    .eq('boundary_id', request.boundaryId)
    .eq('boundary_revision', request.boundaryRevision)
    .eq('processing_version', PROCESSING_VERSION)
    .order('observed_on', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (result.error) {
    return { ok: false, error: { code: 'persistence_read_failed', message: 'Could not read the latest stored MODIS area observation.' } };
  }
  return { ok: true, date: result.data?.observed_on ? String(result.data.observed_on) : null };
}

export async function getLatestPersistedModisBaselineDate(
  client: SupabaseClient,
  request: ModisAreaVegetationRequest,
): Promise<
  | { ok: true; date: string | null; failedYears: number[] }
  | { ok: false; error: { code: string; message: string } }
> {
  if (request.scope !== 'admin1' || !request.boundaryId || !request.boundaryRevision) {
    return { ok: false, error: { code: 'invalid_boundary_key', message: 'A versioned ADM1 boundary identifier is required.' } };
  }
  const result = await client.schema('data')
    .from('modis_area_baselines')
    .select('target_date,failed_years')
    .eq('product_id', PRODUCT_ID)
    .eq('collection_version', COLLECTION_VERSION)
    .eq('boundary_scope', request.scope)
    .eq('boundary_id', request.boundaryId)
    .eq('boundary_revision', request.boundaryRevision)
    .eq('baseline_start_year', 2001)
    .eq('baseline_end_year', 2020)
    .eq('processing_version', PROCESSING_VERSION)
    .order('target_date', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (result.error) {
    return { ok: false, error: { code: 'persistence_read_failed', message: 'Could not read the latest stored MODIS area baseline.' } };
  }
  return {
    ok: true,
    date: result.data?.target_date ? String(result.data.target_date) : null,
    failedYears: Array.isArray(result.data?.failed_years)
      ? result.data.failed_years.map((year: number | string) => Number(year)).filter(Number.isInteger)
      : [],
  };
}

export async function persistModisAreaAnalysis(
  client: SupabaseClient,
  request: ModisAreaVegetationRequest,
  result: ModisAreaVegetationData,
  dates: ModisAreaCompositeDate[],
  methodology: string,
  retrievedAt: string,
): Promise<VegetationPersistenceResult> {
  if (request.scope !== 'admin1' || !request.boundaryId || !request.boundaryRevision) {
    return { written: 0, rejected: 0, error: { code: 'invalid_boundary_key', message: 'Only versioned ADM1 boundary results are persisted by this task.' } };
  }

  const compositeRows = buildModisCompositeRows(
    dates.filter((date) => result.history.some((item) => item.date === date.date)),
    retrievedAt,
  );
  const observationRows = buildModisAreaObservationRows(request, result, methodology, retrievedAt);
  const baselineRow = buildModisAreaBaselineRow(request, result, retrievedAt);
  const writes: { table: string; rows: Record<string, unknown>[]; conflict: string }[] = [
    { table: 'modis_composite_catalog', rows: compositeRows, conflict: 'product_id,collection_version,observed_on' },
    {
      table: 'modis_area_observations',
      rows: observationRows,
      conflict: 'product_id,collection_version,boundary_scope,boundary_id,boundary_revision,observed_on,processing_version',
    },
  ];
  if (baselineRow) {
    writes.push({
      table: 'modis_area_baselines',
      rows: [baselineRow],
      conflict: 'product_id,collection_version,boundary_scope,boundary_id,boundary_revision,target_date,baseline_start_year,baseline_end_year,processing_version',
    });
  }

  let written = 0;
  let rejected = 0;
  let lastError: VegetationPersistenceResult['error'] = null;
  for (const write of writes) {
    if (write.rows.length === 0) continue;
    const outcome = await client.schema('data').from(write.table).upsert(write.rows, { onConflict: write.conflict });
    if (outcome.error) {
      rejected += write.rows.length;
      lastError = { code: 'persistence_write_failed', message: `Could not persist MODIS ${write.table} records.` };
    } else {
      written += write.rows.length;
    }
  }
  return { written, rejected, error: lastError };
}
