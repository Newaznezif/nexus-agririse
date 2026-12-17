import { getSyncClient } from '@/lib/supabaseAdmin';

import type { HttpRequestMetric } from './http';
import { getEthiopiaAdm1Boundaries } from './vegetationBoundaries';
import { ETHIOPIA_ADM1_BOUNDARIES } from './vegetationAreas';
import { getModisAreaCompositeDates, getModisAreaVegetation, type ModisAreaVegetationRequest } from './modisNdvi';
import { SOURCES } from './sources';
import {
  getLatestPersistedModisAreaDate,
  getLatestPersistedModisBaselineDate,
  persistModisAreaAnalysis,
} from './vegetationPersistence';
import { getVegetationAreaSubsetPlan, prepareVegetationArea } from './vegetationSpatialMath';

const MAX_COMPOSITES_PER_RUN = 10;

interface SyncAreaCandidate {
  request: ModisAreaVegetationRequest;
  lastStoredDate: string | null;
  availableDates: { date: string; modisDate: string }[];
}

interface BaselineCandidate {
  request: ModisAreaVegetationRequest;
  lastBaselineDate: string | null;
  failedYears: number[];
  availableDates: { date: string; modisDate: string }[];
}

interface ModisSyncMetrics {
  areaName?: string;
  observationsRetrieved?: number;
  validObservationCount?: number;
  validAreaCoveragePercent?: number | null;
  providerResponseMs?: Record<string, number[]>;
  unsupportedAreas?: string[];
}

type FailedCandidate = { request: ModisAreaVegetationRequest; error: { code: string; message: string } };

function failed(task: string, message: string, code: string, metrics?: ModisSyncMetrics) {
  return {
    task,
    sourceIds: [SOURCES.nasaModisNdvi.id],
    status: 'failed' as const,
    rowsWritten: 0,
    rowsRejected: 0,
    observedAt: null,
    error: { code, message },
    ...(metrics ? { metrics } : {}),
  };
}

async function getSupportedRequests(): Promise<
  | { ok: true; requests: ModisAreaVegetationRequest[]; unsupportedAreas: string[]; totalCount: number }
  | { ok: false; error: { code: string; message: string } }
> {
  const boundaries = await getEthiopiaAdm1Boundaries();
  if (!boundaries.ok) return { ok: false, error: boundaries.error };

  const requests: ModisAreaVegetationRequest[] = [];
  const unsupportedAreas: string[] = [];
  for (const boundary of boundaries.value) {
    const prepared = prepareVegetationArea(boundary.geometry);
    if (!prepared.ok || !getVegetationAreaSubsetPlan(prepared.area).ok) {
      unsupportedAreas.push(boundary.name);
      continue;
    }
    requests.push({
      label: boundary.name,
      scope: 'admin1',
      boundaryId: boundary.shapeId,
      geometry: boundary.geometry,
      boundarySource: `${ETHIOPIA_ADM1_BOUNDARIES.source}; geoBoundaries ${ETHIOPIA_ADM1_BOUNDARIES.boundaryId}`,
      boundaryRevision: ETHIOPIA_ADM1_BOUNDARIES.revision,
      boundaryLicense: ETHIOPIA_ADM1_BOUNDARIES.license,
    });
  }
  return { ok: true, requests, unsupportedAreas, totalCount: boundaries.value.length };
}

function coverageWarning(unsupportedAreas: string[], totalCount: number) {
  return unsupportedAreas.length > 0
    ? { code: 'coverage_limited', message: `${unsupportedAreas.length} of ${totalCount} pinned ADM1 units exceed the current one-subset limit; they were not treated as analyzed.` }
    : null;
}

function createProviderResponseMetrics() {
  return {
    modis_area_dates: [] as number[],
    modis_area_subset: [] as number[],
    modis_area_baseline_subset: [] as number[],
  };
}

function collectProviderMetric(
  metrics: ReturnType<typeof createProviderResponseMetrics>,
  metric: HttpRequestMetric,
): void {
  if (
    metric.operation === 'modis_area_dates'
    || metric.operation === 'modis_area_subset'
    || metric.operation === 'modis_area_baseline_subset'
  ) {
    metrics[metric.operation].push(metric.durationMs);
  }
}

export async function syncModisVegetationAreas() {
  const task = 'modis-vegetation';
  const supported = await getSupportedRequests();
  if (!supported.ok) return failed(task, supported.error.message, supported.error.code);
  if (supported.requests.length === 0) {
    return failed(task, 'No pinned ADM1 boundary currently fits the validated one-subset MODIS processing budget.', 'no_supported_boundaries');
  }

  const providerResponseMs = createProviderResponseMetrics();
  const client = getSyncClient();
  const candidates = await Promise.all(supported.requests.map(async (request) => {
    const [stored, catalog] = await Promise.all([
      getLatestPersistedModisAreaDate(client, request),
      getModisAreaCompositeDates(request, (metric) => collectProviderMetric(providerResponseMs, metric)),
    ]);
    if (!stored.ok) return { request, error: stored.error } satisfies FailedCandidate;
    if (!catalog.ok) return { request, error: catalog.error } satisfies FailedCandidate;
    return { request, lastStoredDate: stored.date, availableDates: catalog.data } satisfies SyncAreaCandidate;
  }));
  const readFailure = candidates.find((candidate): candidate is FailedCandidate => 'error' in candidate);
  if (readFailure) return failed(task, readFailure.error.message, readFailure.error.code);

  const ready = candidates.filter((candidate): candidate is SyncAreaCandidate => !('error' in candidate))
    .filter((candidate) => candidate.availableDates.some((date) => !candidate.lastStoredDate || date.date > candidate.lastStoredDate))
    .sort((left, right) => (left.lastStoredDate ?? '').localeCompare(right.lastStoredDate ?? '') || left.request.label.localeCompare(right.request.label));

  if (ready.length === 0) {
    const latestStored = candidates.flatMap((candidate) => !('error' in candidate) && candidate.lastStoredDate ? [candidate.lastStoredDate] : []).sort().at(-1) ?? null;
    const warning = coverageWarning(supported.unsupportedAreas, supported.totalCount);
    return {
      task,
      sourceIds: [SOURCES.nasaModisNdvi.id],
      status: warning ? 'partial' as const : 'succeeded' as const,
      rowsWritten: 0,
      rowsRejected: 0,
      observedAt: latestStored,
      error: warning,
      metrics: { providerResponseMs, unsupportedAreas: supported.unsupportedAreas },
    };
  }

  const selected = ready[0];
  const unseenDates = selected.availableDates.filter((date) => !selected.lastStoredDate || date.date > selected.lastStoredDate);
  const historyLimit = selected.lastStoredDate ? Math.min(MAX_COMPOSITES_PER_RUN, unseenDates.length) : MAX_COMPOSITES_PER_RUN;
  const analysis = await getModisAreaVegetation(selected.request, false, {
    historyLimit,
    afterDate: selected.lastStoredDate ?? undefined,
    onProviderMetric: (metric) => collectProviderMetric(providerResponseMs, metric),
  });
  if (!analysis.ok) return failed(task, analysis.error.message, analysis.error.code, {
    areaName: selected.request.label,
    observationsRetrieved: 0,
    validObservationCount: 0,
    providerResponseMs,
    unsupportedAreas: supported.unsupportedAreas,
  });

  const persistedAt = new Date().toISOString();
  const write = await persistModisAreaAnalysis(
    client,
    selected.request,
    analysis.data,
    selected.availableDates,
    analysis.provenance.methodology,
    persistedAt,
  );
  const failedDates = analysis.data.history.filter((item) => item.status === 'unavailable').length;
  const errors = [
    write.error,
    failedDates > 0 ? { code: 'incomplete_observations', message: `${failedDates} composite subset(s) failed and will be retried on a later sync.` } : null,
    unseenDates.length > analysis.data.history.length
      ? { code: 'backfill_incomplete', message: 'More than ten newly available composites remain; the next sync continues after the latest stored observation.' }
      : null,
    coverageWarning(supported.unsupportedAreas, supported.totalCount),
  ].filter((error): error is { code: string; message: string } => error !== null);
  const rowsWritten = write.written;
  const status = errors.length === 0 ? 'succeeded' as const : rowsWritten === 0 ? 'failed' as const : 'partial' as const;

  return {
    task,
    sourceIds: [SOURCES.nasaModisNdvi.id],
    status,
    rowsWritten,
    rowsRejected: write.rejected + failedDates,
    observedAt: analysis.data.observedDate,
    error: errors[0] ?? null,
    metrics: {
      areaName: selected.request.label,
      observationsRetrieved: analysis.data.history.length,
      validObservationCount: analysis.data.history.filter((item) => item.aggregate?.status === 'available').length,
      validAreaCoveragePercent: analysis.data.current?.validCoveragePercent ?? null,
      providerResponseMs,
      unsupportedAreas: supported.unsupportedAreas,
    },
  };
}

export async function syncModisVegetationBaselines() {
  const task = 'modis-vegetation-baseline';
  const supported = await getSupportedRequests();
  if (!supported.ok) return failed(task, supported.error.message, supported.error.code);
  if (supported.requests.length === 0) {
    return failed(task, 'No pinned ADM1 boundary currently fits the validated one-subset MODIS processing budget.', 'no_supported_boundaries');
  }

  const providerResponseMs = createProviderResponseMetrics();
  const client = getSyncClient();
  const candidates = await Promise.all(supported.requests.map(async (request) => {
    const [baseline, catalog] = await Promise.all([
      getLatestPersistedModisBaselineDate(client, request),
      getModisAreaCompositeDates(request, (metric) => collectProviderMetric(providerResponseMs, metric)),
    ]);
    if (!baseline.ok) return { request, error: baseline.error } satisfies FailedCandidate;
    if (!catalog.ok) return { request, error: catalog.error } satisfies FailedCandidate;
    return {
      request,
      lastBaselineDate: baseline.date,
      failedYears: baseline.failedYears,
      availableDates: catalog.data,
    } satisfies BaselineCandidate;
  }));
  const readFailure = candidates.find((candidate): candidate is FailedCandidate => 'error' in candidate);
  if (readFailure) return failed(task, readFailure.error.message, readFailure.error.code);

  const ready = candidates.filter((candidate): candidate is BaselineCandidate => !('error' in candidate))
    .filter((candidate) => {
      const latestDate = candidate.availableDates[candidate.availableDates.length - 1]?.date;
      return Boolean(
        latestDate
        && (!candidate.lastBaselineDate
          || latestDate > candidate.lastBaselineDate
          || (latestDate === candidate.lastBaselineDate && candidate.failedYears.length > 0)),
      );
    })
    .sort((left, right) => (left.lastBaselineDate ?? '').localeCompare(right.lastBaselineDate ?? '') || left.request.label.localeCompare(right.request.label));

  if (ready.length === 0) {
    const latestStored = candidates.flatMap((candidate) => !('error' in candidate) && candidate.lastBaselineDate ? [candidate.lastBaselineDate] : []).sort().at(-1) ?? null;
    const warning = coverageWarning(supported.unsupportedAreas, supported.totalCount);
    return {
      task,
      sourceIds: [SOURCES.nasaModisNdvi.id],
      status: warning ? 'partial' as const : 'succeeded' as const,
      rowsWritten: 0,
      rowsRejected: 0,
      observedAt: latestStored,
      error: warning,
      metrics: { providerResponseMs, unsupportedAreas: supported.unsupportedAreas },
    };
  }

  const selected = ready[0];
  const analysis = await getModisAreaVegetation(selected.request, true, {
    historyLimit: 1,
    onProviderMetric: (metric) => collectProviderMetric(providerResponseMs, metric),
  });
  if (!analysis.ok) return failed(task, analysis.error.message, analysis.error.code, {
    areaName: selected.request.label,
    observationsRetrieved: 0,
    validObservationCount: 0,
    providerResponseMs,
    unsupportedAreas: supported.unsupportedAreas,
  });

  const persistedAt = new Date().toISOString();
  const write = await persistModisAreaAnalysis(
    client,
    selected.request,
    analysis.data,
    selected.availableDates,
    analysis.provenance.methodology,
    persistedAt,
  );
  const warning = coverageWarning(supported.unsupportedAreas, supported.totalCount);
  const error = write.error ?? warning;
  return {
    task,
    sourceIds: [SOURCES.nasaModisNdvi.id],
    status: error ? write.written > 0 ? 'partial' as const : 'failed' as const : 'succeeded' as const,
    rowsWritten: write.written,
    rowsRejected: write.rejected,
    observedAt: analysis.data.baseline.targetDate ?? analysis.data.observedDate,
    error,
    metrics: {
      areaName: selected.request.label,
      observationsRetrieved: analysis.data.history.length,
      validObservationCount: analysis.data.history.filter((item) => item.aggregate?.status === 'available').length,
      validAreaCoveragePercent: analysis.data.current?.validCoveragePercent ?? null,
      providerResponseMs,
      unsupportedAreas: supported.unsupportedAreas,
    },
  };
}
