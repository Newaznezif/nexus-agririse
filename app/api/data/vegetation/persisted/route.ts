import { NextResponse, type NextRequest } from 'next/server';

import { getSyncClient, isSyncConfigured } from '@/lib/supabaseAdmin';
import { getEthiopiaAdm1Boundaries } from '@/lib/data/vegetationBoundaries';
import { ETHIOPIA_ADM1_BOUNDARIES, ETHIOPIA_ADM1_NAMES } from '@/lib/data/vegetationAreas';
import {
  getVegetationFreshness,
  parsePersistedAreaBaseline,
  parsePersistedAreaObservation,
  summarizeVegetationSyncRuns,
} from '@/lib/data/vegetationMonitoring';

export const dynamic = 'force-dynamic';

function json(data: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(
    { ok: status < 400, data, provenance: null },
    { status, headers: { 'cache-control': 'no-store' } },
  );
}

function unavailable(state: 'unavailable' | 'invalid', reason: string, checkedAt: string): NextResponse {
  return json({ state, reason, fallback: 'Live MODIS analysis remains available.', checkedAt });
}

/** GET /api/data/vegetation/persisted?region=Addis%20Ababa */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const region = request.nextUrl.searchParams.get('region')?.trim();
  if (!region || !ETHIOPIA_ADM1_NAMES.includes(region as (typeof ETHIOPIA_ADM1_NAMES)[number])) {
    return json({ state: 'invalid', reason: 'Choose a pinned Ethiopia ADM1 boundary.', checkedAt: new Date().toISOString() }, 400);
  }

  const checkedAt = new Date().toISOString();
  if (!isSyncConfigured().ok) {
    return unavailable('unavailable', 'The server-side persistence connection is not configured.', checkedAt);
  }

  const boundaries = await getEthiopiaAdm1Boundaries();
  if (!boundaries.ok) return unavailable('unavailable', 'The pinned administrative boundary could not be verified.', checkedAt);
  const boundary = boundaries.value.find((item) => item.name === region);
  if (!boundary) return unavailable('unavailable', 'The selected pinned boundary is absent from the source file.', checkedAt);

  try {
    const client = getSyncClient();
    const filters = (table: string, columns: string) => client.schema('data').from(table)
      .select(columns)
      .eq('product_id', 'MOD13Q1')
      .eq('collection_version', '061')
      .eq('boundary_scope', 'admin1')
      .eq('boundary_id', boundary.shapeId)
      .eq('boundary_revision', ETHIOPIA_ADM1_BOUNDARIES.revision)
      .eq('processing_version', 'area-aggregation-v1');

    const [observationResult, baselineResult, catalogResult, runsResult] = await Promise.all([
      filters('modis_area_observations', 'observed_on,aggregate_status,value_kind,mean_ndvi,median_ndvi,intersecting_pixel_count,valid_pixel_count,grid_coverage_percent,valid_coverage_percent,effective_resolution_m,source_name,source_url,source_license,source_methodology,retrieved_at')
        .order('observed_on', { ascending: false }).limit(1).maybeSingle(),
      filters('modis_area_baselines', 'target_date,baseline_status,value_kind,baseline_start_year,baseline_end_year,anomaly_ndvi,vci,sample_count,candidate_count,annual_observations,missing_years,failed_years,method,source_name,source_url,source_license,calculated_at')
        .eq('baseline_start_year', 2001).eq('baseline_end_year', 2020)
        .order('target_date', { ascending: false }).limit(1).maybeSingle(),
      client.schema('data').from('modis_composite_catalog')
        .select('observed_on')
        .eq('product_id', 'MOD13Q1').eq('collection_version', '061')
        .order('observed_on', { ascending: false }).limit(1).maybeSingle(),
      client.schema('data').from('sync_runs')
        .select('started_at,finished_at,error_message,detail')
        .eq('source_key', 'nexus-data-sync')
        .order('started_at', { ascending: false }).limit(100),
    ]);

    if (observationResult.error || baselineResult.error || catalogResult.error) {
      return unavailable('unavailable', 'Vegetation tables are not readable through the configured database API; live analysis is being used.', checkedAt);
    }

    const observation = observationResult.data ? parsePersistedAreaObservation(observationResult.data) : null;
    const baseline = baselineResult.data ? parsePersistedAreaBaseline(baselineResult.data) : null;
    if ((observationResult.data && !observation) || (baselineResult.data && !baseline)) {
      return unavailable('invalid', 'A stored row failed validation and was withheld from display; live analysis is being used.', checkedAt);
    }

    const freshness = observation ? getVegetationFreshness(observation.observedOn) : null;
    const status = !observation ? 'no_data' : freshness?.stale ? 'stale' : 'available';
    const latestAvailableCompositeDate = typeof catalogResult.data?.observed_on === 'string'
      ? catalogResult.data.observed_on
      : null;

    return json({
      state: status,
      checkedAt,
      area: {
        name: boundary.name,
        boundaryId: boundary.shapeId,
        boundaryRevision: ETHIOPIA_ADM1_BOUNDARIES.revision,
        boundarySource: ETHIOPIA_ADM1_BOUNDARIES.source,
        boundaryLicense: ETHIOPIA_ADM1_BOUNDARIES.license,
      },
      product: 'MOD13Q1.061',
      temporalResolutionDays: 16,
      latestAvailableCompositeDate,
      observation,
      baseline,
      freshness,
      operations: summarizeVegetationSyncRuns(runsResult.error ? [] : runsResult.data),
      operationsAvailable: !runsResult.error,
      fallback: 'The live MODIS analysis remains separate and is not replaced by this stored snapshot.',
    });
  } catch {
    return unavailable('unavailable', 'The persisted summary could not be read; live analysis is being used.', checkedAt);
  }
}
