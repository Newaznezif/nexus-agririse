const AREA_STATUSES = [
  'available',
  'incomplete-grid-coverage',
  'insufficient-valid-pixels',
  'insufficient-valid-coverage',
  'grid-mismatch',
] as const;

const BASELINE_STATUSES = [
  'available',
  'available-with-gaps',
  'insufficient-samples',
  'constant-baseline',
  'no-current-area',
] as const;

const STALE_AFTER_DAYS = 32;

export interface PersistedAreaObservation {
  observedOn: string;
  status: (typeof AREA_STATUSES)[number];
  valueKind: 'estimated';
  meanNdvi: number | null;
  medianNdvi: number | null;
  intersectingPixelCount: number;
  validPixelCount: number;
  gridCoveragePercent: number;
  validCoveragePercent: number;
  effectiveResolutionMeters: number;
  sourceName: string;
  sourceUrl: string;
  sourceLicense: string;
  methodology: string;
  retrievedAt: string;
}

export interface PersistedAreaBaseline {
  targetDate: string;
  status: (typeof BASELINE_STATUSES)[number];
  valueKind: 'estimated';
  startYear: number;
  endYear: number;
  anomaly: number | null;
  vci: number | null;
  sampleCount: number;
  candidateCount: number;
  annualObservations: unknown[];
  missingYears: number[];
  failedYears: number[];
  method: string;
  sourceName: string;
  sourceUrl: string;
  sourceLicense: string;
  calculatedAt: string;
}

export interface VegetationSyncOperations {
  lastAttempt: { status: string; startedAt: string | null; finishedAt: string | null } | null;
  lastSuccessfulAt: string | null;
  lastFailedAt: string | null;
  lastError: string | null;
  lastErrorCode: 'vegetation_sync_failed' | null;
  observationsRetrieved: number | null;
  validObservationCount: number | null;
  validAreaCoveragePercent: number | null;
  providerResponse: { attempts: number; meanMs: number; maxMs: number } | null;
  failedAreas: string[];
  unsupportedAreas: string[];
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function finite(value: unknown): number | null {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function integer(value: unknown): number | null {
  const parsed = finite(value);
  return parsed !== null && Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

function isoDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value ? value : null;
}

function isoTimestamp(value: unknown): string | null {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function httpsUrl(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function nullableFinite(value: unknown): number | null | undefined {
  return value === null ? null : finite(value) ?? undefined;
}

export function parsePersistedAreaObservation(value: unknown): PersistedAreaObservation | null {
  const row = record(value);
  if (!row) return null;
  const observedOn = isoDate(row.observed_on);
  const status = text(row.aggregate_status);
  const valueKind = row.value_kind;
  const meanNdvi = nullableFinite(row.mean_ndvi);
  const medianNdvi = nullableFinite(row.median_ndvi);
  const intersectingPixelCount = integer(row.intersecting_pixel_count);
  const validPixelCount = integer(row.valid_pixel_count);
  const gridCoveragePercent = finite(row.grid_coverage_percent);
  const validCoveragePercent = finite(row.valid_coverage_percent);
  const effectiveResolutionMeters = finite(row.effective_resolution_m);
  const sourceName = text(row.source_name);
  const sourceUrl = httpsUrl(row.source_url);
  const sourceLicense = text(row.source_license);
  const methodology = text(row.source_methodology);
  const retrievedAt = isoTimestamp(row.retrieved_at);
  if (
    !observedOn
    || !AREA_STATUSES.includes(status as (typeof AREA_STATUSES)[number])
    || valueKind !== 'estimated'
    || meanNdvi === undefined || medianNdvi === undefined
    || intersectingPixelCount === null || validPixelCount === null || validPixelCount > intersectingPixelCount
    || gridCoveragePercent === null || gridCoveragePercent < 0 || gridCoveragePercent > 100
    || validCoveragePercent === null || validCoveragePercent < 0 || validCoveragePercent > 100
    || effectiveResolutionMeters === null || effectiveResolutionMeters <= 0
    || !sourceName || !sourceUrl || !sourceLicense || !methodology || !retrievedAt
    || (meanNdvi !== null && (meanNdvi < -1 || meanNdvi > 1))
    || (medianNdvi !== null && (medianNdvi < -1 || medianNdvi > 1))
    || (status === 'available' && (meanNdvi === null || medianNdvi === null))
    || (status !== 'available' && (meanNdvi !== null || medianNdvi !== null))
  ) return null;

  return {
    observedOn,
    status: status as PersistedAreaObservation['status'],
    valueKind,
    meanNdvi,
    medianNdvi,
    intersectingPixelCount,
    validPixelCount,
    gridCoveragePercent,
    validCoveragePercent,
    effectiveResolutionMeters,
    sourceName,
    sourceUrl,
    sourceLicense,
    methodology,
    retrievedAt,
  };
}

export function parsePersistedAreaBaseline(value: unknown): PersistedAreaBaseline | null {
  const row = record(value);
  if (!row) return null;
  const targetDate = isoDate(row.target_date);
  const status = text(row.baseline_status);
  const startYear = integer(row.baseline_start_year);
  const endYear = integer(row.baseline_end_year);
  const anomaly = nullableFinite(row.anomaly_ndvi);
  const vci = nullableFinite(row.vci);
  const sampleCount = integer(row.sample_count);
  const candidateCount = integer(row.candidate_count);
  const annualObservations = Array.isArray(row.annual_observations)
    ? row.annual_observations
    : null;
  const missingYears = Array.isArray(row.missing_years)
    ? row.missing_years.flatMap((year) => {
      const parsed = finite(year);
      return parsed !== null && Number.isInteger(parsed) ? [parsed] : [];
    })
    : null;
  const failedYears = Array.isArray(row.failed_years)
    ? row.failed_years.flatMap((year) => {
      const parsed = finite(year);
      return parsed !== null && Number.isInteger(parsed) ? [parsed] : [];
    })
    : null;
  const method = text(row.method);
  const sourceName = text(row.source_name);
  const sourceUrl = httpsUrl(row.source_url);
  const sourceLicense = text(row.source_license);
  const calculatedAt = isoTimestamp(row.calculated_at);
  if (
    !targetDate
    || !BASELINE_STATUSES.includes(status as (typeof BASELINE_STATUSES)[number])
    || row.value_kind !== 'estimated'
    || startYear === null || endYear === null || startYear > endYear
    || anomaly === undefined || vci === undefined
    || sampleCount === null || candidateCount === null || sampleCount > candidateCount
    || annualObservations === null || missingYears === null || failedYears === null
    || !method || !sourceName || !sourceUrl || !sourceLicense || !calculatedAt
    || (status === 'available' || status === 'available-with-gaps') && (anomaly === null || sampleCount < 15)
  ) return null;

  return {
    targetDate,
    status: status as PersistedAreaBaseline['status'],
    valueKind: 'estimated',
    startYear,
    endYear,
    anomaly,
    vci,
    sampleCount,
    candidateCount,
    annualObservations,
    missingYears,
    failedYears,
    method,
    sourceName,
    sourceUrl,
    sourceLicense,
    calculatedAt,
  };
}

export function getVegetationFreshness(observedOn: string, now = Date.now()) {
  const observationTime = Date.parse(`${observedOn}T00:00:00Z`);
  if (!isoDate(observedOn) || !Number.isFinite(now) || observationTime > now) return null;
  const daysSinceObservation = Math.floor((now - observationTime) / 86_400_000);
  return {
    daysSinceObservation,
    staleAfterDays: STALE_AFTER_DAYS,
    stale: daysSinceObservation > STALE_AFTER_DAYS,
  };
}

function parseTaskEntry(value: unknown): Record<string, unknown> | null {
  const task = record(value);
  return task?.task === 'modis-vegetation' ? task : null;
}

function parseDurationSamples(value: unknown): number[] {
  const values = record(value);
  if (!values) return [];
  return Object.values(values).flatMap((raw) => Array.isArray(raw)
    ? raw.flatMap((item) => {
      const duration = finite(item);
      return duration !== null && duration >= 0 ? [duration] : [];
    })
    : []);
}

export function summarizeVegetationSyncRuns(value: unknown): VegetationSyncOperations {
  const rows = Array.isArray(value) ? value : [];
  const attempts = rows.flatMap((raw) => {
    const row = record(raw);
    const detail = record(row?.detail);
    const tasks = Array.isArray(detail?.tasks) ? detail.tasks : [];
    const task = tasks.map(parseTaskEntry).find(Boolean);
    return row && task ? [{ row, task }] : [];
  });
  const latest = attempts[0] ?? null;
  const latestSuccessful = attempts.find(({ task }) => task.status === 'succeeded') ?? null;
  const latestFailed = attempts.find(({ task }) => task.status === 'failed' || task.status === 'partial') ?? null;
  const latestMetrics = record(latest?.task.metrics);
  const failureMetrics = record(latestFailed?.task.metrics);
  const samples = parseDurationSamples(latestMetrics?.providerResponseMs);
  const latestErrorCode = text(latestFailed?.task.error);
  const failedArea = latestFailed && (
    latestFailed.task.status === 'failed'
    || latestErrorCode === 'incomplete_observations'
    || latestErrorCode === 'persistence_write_failed'
  ) ? text(failureMetrics?.areaName) : null;
  const unsupportedAreas = Array.isArray(latestMetrics?.unsupportedAreas)
    ? latestMetrics.unsupportedAreas.filter((area): area is string => typeof area === 'string')
    : [];
  const mean = samples.length ? samples.reduce((sum, duration) => sum + duration, 0) / samples.length : null;

  return {
    lastAttempt: latest ? {
      status: String(latest.task.status ?? 'unknown'),
      startedAt: isoTimestamp(latest.row.started_at),
      finishedAt: isoTimestamp(latest.row.finished_at),
    } : null,
    lastSuccessfulAt: isoTimestamp(latestSuccessful?.row.finished_at),
    lastFailedAt: isoTimestamp(latestFailed?.row.finished_at),
    // Detailed errors stay in the restricted sync log.
    lastError: latestFailed ? 'The latest vegetation sync did not complete successfully.' : null,
    lastErrorCode: latestFailed ? 'vegetation_sync_failed' : null,
    observationsRetrieved: integer(latestMetrics?.observationsRetrieved),
    validObservationCount: integer(latestMetrics?.validObservationCount),
    validAreaCoveragePercent: finite(latestMetrics?.validAreaCoveragePercent),
    providerResponse: mean === null ? null : {
      attempts: samples.length,
      meanMs: Math.round(mean),
      maxMs: Math.max(...samples),
    },
    failedAreas: failedArea ? [failedArea] : [],
    unsupportedAreas,
  };
}
