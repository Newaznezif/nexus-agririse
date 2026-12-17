import { cachedFetch, type FetchOutcome } from './cache';
import { httpJson, type HttpOptions, type HttpRequestMetric } from './http';
import { provenanceFor, SOURCES } from './sources';
import type { ConnectorResult, SourceError } from './types';
import {
  aggregateMonthlyVegetation,
  decodeModisObservation,
  calculateSeasonalIndicators,
  type MonthlyVegetationAggregate,
  selectSeasonalBaselineDates,
  type SeasonalBaselineDate,
  type VegetationObservation,
} from './vegetationMath';
import {
  aggregateMonthlyAreaObservations,
  aggregateVegetationAreaGrid,
  buildVegetationAreaMask,
  getVegetationAreaSubsetPlan,
  MAX_AREA_GRID_PIXELS,
  MIN_GRID_AREA_COVERAGE_PERCENT,
  MIN_VALID_AREA_COVERAGE_PERCENT,
  MIN_VALID_PIXEL_COUNT,
  prepareVegetationArea,
  sampleVegetationAreaPixels,
  type AreaAggregateStatus,
  type DisplayVegetationPixel,
  type ModisGridLayout,
  type ModisRasterGrid,
  type MonthlyAreaVegetationAggregate,
  type VegetationAreaAggregate,
  type VegetationAreaGeometry,
  type VegetationAreaMask,
} from './vegetationSpatialMath';

const PRODUCT = 'MOD13Q1';
const PRODUCT_VERSION = '061';
const PRODUCT_ID = `${PRODUCT}.${PRODUCT_VERSION}` as const;
const BASE_URL = `https://modis.ornl.gov/rst/api/v1/${PRODUCT}`;
const CACHE_SECONDS = 12 * 60 * 60;
const DATE_CACHE_SECONDS = 24 * 60 * 60;
const BASELINE_CACHE_SECONDS = 30 * 24 * 60 * 60;
const AREA_HISTORY_CACHE_SECONDS = 12 * 60 * 60;
const MAX_OBSERVATIONS = 10;
const BASELINE_START_YEAR = 2001;
const BASELINE_END_YEAR = 2020;
const BASELINE_MINIMUM_SAMPLES = 15;
const REQUEST_CONCURRENCY = 10;

const BAND = {
  ndvi: '250m_16_days_NDVI',
  reliability: '250m_16_days_pixel_reliability',
  quality: '250m_16_days_VI_Quality',
} as const;

interface ModisDate {
  modis_date: string;
  calendar_date: string;
}

interface ModisDatesPayload {
  dates: ModisDate[];
}

interface ModisSubsetItem {
  band: string;
  calendar_date: string;
  data: number[];
}

interface ModisSubsetPayload {
  subset: ModisSubsetItem[];
  cellsize: number;
}

interface ModisSpatialSubsetPayload {
  layout: ModisGridLayout;
  grid: ModisRasterGrid;
}

type VegetationBaselineStatus =
  | 'not-requested'
  | 'available'
  | 'available-with-gaps'
  | 'insufficient-samples'
  | 'constant-baseline'
  | 'no-current-quality';

export interface ModisVegetationHistory {
  product: typeof PRODUCT_ID;
  temporalResolutionDays: 16;
  nominalResolutionMeters: 250;
  pixelSizeMeters: number | null;
  location: { latitude: number; longitude: number };
  historyStartDate: string | null;
  latestAvailableDate: string | null;
  availableObservationCount: number;
  observations: VegetationObservation[];
  monthlyAggregates: MonthlyVegetationAggregate[];
  historyFailures: { date: string; code: SourceError['code']; message: string }[];
  qualitySummary: {
    accepted: number;
    screenedMarginal: number;
    marginal: number;
    cloud: number;
    snow: number;
    invalidOrMissing: number;
  };
  baseline: {
    period: '2001-2020';
    minimumSamples: 15;
    status: VegetationBaselineStatus;
    currentDate: string | null;
    anomaly: number | null;
    vci: number | null;
    sampleCount: number;
    candidateCount: number;
    missingYears: number[];
    failedYears: number[];
    referenceDates: SeasonalBaselineDate[];
    observations: VegetationObservation[];
    reason: string;
  };
  freshness: {
    daysSinceObservation: number | null;
    staleAfterDays: 32;
    stale: boolean;
  };
}

export interface ModisAreaVegetationRequest {
  label: string;
  scope: 'admin1' | 'project';
  boundaryId: string | null;
  geometry: VegetationAreaGeometry;
  boundarySource: string;
  boundaryRevision: string | null;
  boundaryLicense: string;
}

export interface ModisAreaCompositeDate {
  date: string;
  modisDate: string;
}

export interface ModisAreaVegetationOptions {
  /** Maximum number of new composites to process; defaults to the latest ten. */
  historyLimit?: number;
  /** Restrict processing to composites strictly newer than this ISO date. */
  afterDate?: string;
  /** Collect redacted provider request timings for operational sync reports. */
  onProviderMetric?: (metric: HttpRequestMetric) => void;
}

interface ModisAreaDateResult {
  date: string;
  grid: ModisRasterGrid | null;
  aggregate: VegetationAreaAggregate | null;
  error: SourceError | null;
  storedAt: number | null;
  servedFromCache: boolean;
}

export interface ModisAreaVegetationHistoryItem {
  date: string;
  status: AreaAggregateStatus | 'unavailable';
  aggregate: VegetationAreaAggregate | null;
  error: { code: SourceError['code']; message: string } | null;
}

export interface ModisAreaVegetationData {
  product: typeof PRODUCT_ID;
  area: {
    label: string;
    scope: 'admin1' | 'project';
    boundaryId: string | null;
    areaKm2: number;
    boundarySource: string;
    boundaryRevision: string | null;
    boundaryLicense: string;
  };
  spatialResolution: {
    nominalMeters: 250;
    effectiveMeters: number;
  };
  temporalResolutionDays: 16;
  latestAvailableDate: string;
  observedDate: string;
  current: VegetationAreaAggregate | null;
  currentStatus: AreaAggregateStatus | 'no-valid-observation';
  history: ModisAreaVegetationHistoryItem[];
  monthlyAggregates: MonthlyAreaVegetationAggregate[];
  baseline: {
    period: '2001-2020';
    minimumSamples: 15;
    status: 'not-requested' | 'available' | 'available-with-gaps' | 'insufficient-samples' | 'constant-baseline' | 'no-current-area';
    targetDate: string | null;
    anomaly: number | null;
    vci: number | null;
    sampleCount: number;
    candidateCount: number;
    missingYears: number[];
    failedYears: number[];
    observations: {
      year: number;
      date: string;
      status: AreaAggregateStatus | 'unavailable';
      meanNdvi: number | null;
      validPixelCount: number;
      validCoveragePercent: number;
    }[];
    reason: string;
  };
  coverage: {
    intersectingPixelCount: number;
    validPixelCount: number;
    gridAreaPercent: number;
    validAreaPercent: number;
    minimumGridAreaPercent: number;
    minimumValidAreaPercent: number;
    minimumValidPixelCount: number;
  };
  map: {
    date: string;
    cells: DisplayVegetationPixel[];
    sampled: boolean;
    valueScope: 'pixel-observation';
  };
  freshness: {
    retrievedAt: string;
    daysSinceObservation: number;
    staleAfterDays: 32;
    stale: boolean;
  };
  limitations: string[];
}

interface CachedResult<T> {
  outcome: FetchOutcome<T>;
  servedFromCache: boolean;
  storedAt: number;
}

function coordinateKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
}

function parseDates(value: unknown): ModisDatesPayload | null {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { dates?: unknown }).dates)) return null;
  const dates = (value as { dates: unknown[] }).dates;
  const valid = dates.filter((item): item is ModisDate => {
    if (!item || typeof item !== 'object') return false;
    const row = item as Partial<ModisDate>;
    return typeof row.modis_date === 'string' && /^A\d{7}$/.test(row.modis_date)
      && typeof row.calendar_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.calendar_date);
  });
  return valid.length === dates.length ? { dates: valid } : null;
}

function parseSubset(value: unknown): ModisSubsetPayload | null {
  if (!value || typeof value !== 'object') return null;
  const payload = value as { subset?: unknown; cellsize?: unknown };
  const cellsize = finiteNumber(payload.cellsize);
  if (!Array.isArray(payload.subset) || cellsize === null || cellsize <= 0) return null;
  const subset = payload.subset.filter((item): item is ModisSubsetItem => {
    if (!item || typeof item !== 'object') return false;
    const row = item as Partial<ModisSubsetItem>;
    return typeof row.band === 'string' && typeof row.calendar_date === 'string' && Array.isArray(row.data)
      && row.data.every((entry) => typeof entry === 'number' && Number.isFinite(entry));
  });
  return subset.length === payload.subset.length ? { subset, cellsize } : null;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseSpatialSubset(value: unknown): ModisSpatialSubsetPayload | null {
  if (!value || typeof value !== 'object') return null;
  const payload = value as {
    xllcorner?: unknown;
    yllcorner?: unknown;
    nrows?: unknown;
    ncols?: unknown;
    cellsize?: unknown;
    subset?: unknown;
  };
  const xllcorner = finiteNumber(payload.xllcorner);
  const yllcorner = finiteNumber(payload.yllcorner);
  const rows = finiteNumber(payload.nrows);
  const columns = finiteNumber(payload.ncols);
  const cellSizeMeters = finiteNumber(payload.cellsize);
  if (
    xllcorner === null || yllcorner === null || rows === null || columns === null
    || cellSizeMeters === null || !Number.isInteger(rows) || !Number.isInteger(columns)
    || rows < 1 || columns < 1 || rows * columns > MAX_AREA_GRID_PIXELS
    || cellSizeMeters <= 0 || !Array.isArray(payload.subset)
  ) return null;

  const bands = new Map<string, number[]>();
  let calendarDate: string | null = null;
  for (const rawItem of payload.subset) {
    if (!rawItem || typeof rawItem !== 'object') return null;
    const item = rawItem as Partial<ModisSubsetItem>;
    if (
      typeof item.band !== 'string' || typeof item.calendar_date !== 'string'
      || !/^\d{4}-\d{2}-\d{2}$/.test(item.calendar_date)
      || !Array.isArray(item.data)
      || !item.data.every((entry) => typeof entry === 'number' && Number.isFinite(entry))
    ) return null;
    if (calendarDate !== null && calendarDate !== item.calendar_date) return null;
    calendarDate = item.calendar_date;
    if (bands.has(item.band)) return null;
    bands.set(item.band, item.data);
  }

  const ndviRaw = bands.get(BAND.ndvi);
  const pixelReliability = bands.get(BAND.reliability);
  const viQuality = bands.get(BAND.quality);
  const expectedLength = rows * columns;
  if (
    !ndviRaw || !pixelReliability || !viQuality
    || ndviRaw.length !== expectedLength
    || pixelReliability.length !== expectedLength
    || viQuality.length !== expectedLength
    || calendarDate === null
  ) return null;

  const layout: ModisGridLayout = { xllcorner, yllcorner, rows, columns, cellSizeMeters };
  return {
    layout,
    grid: { ...layout, date: calendarDate, ndviRaw, pixelReliability, viQuality },
  };
}

async function fetchJsonCached<T>(
  key: string,
  url: string,
  ttlSeconds: number,
  parse: (value: unknown) => T | null,
  description: string,
  requestOptions: Pick<HttpOptions, 'timeoutMs' | 'retries' | 'maxBytes' | 'metricOperation' | 'onMetric'> = {},
): Promise<CachedResult<T>> {
  const result = await cachedFetch<T>(key, ttlSeconds, async () => {
    const response = await httpJson(url, {
      timeoutMs: requestOptions.timeoutMs ?? 15_000,
      retries: requestOptions.retries ?? 1,
      maxBytes: requestOptions.maxBytes ?? 4 * 1024 * 1024,
      metricOperation: requestOptions.metricOperation,
      onMetric: requestOptions.onMetric,
    });
    if (!response.ok) return response;
    const value = parse(response.json);
    return value === null
      ? { ok: false, error: { code: 'parse_failed', message: `MODIS ${description} response has an invalid shape` } }
      : { ok: true, value };
  });
  if (requestOptions.metricOperation) {
    console.info(JSON.stringify({
      event: 'external_data_cache',
      operation: requestOptions.metricOperation,
      cache: result.servedFromCache ? 'hit' : 'miss-or-coalesced',
    }));
  }
  return { outcome: result.value, servedFromCache: result.servedFromCache, storedAt: result.storedAt };
}

function emptyBaseline(): ModisVegetationHistory['baseline'] {
  return {
    period: '2001-2020',
    minimumSamples: BASELINE_MINIMUM_SAMPLES,
    status: 'not-requested',
    currentDate: null,
    anomaly: null,
    vci: null,
    sampleCount: 0,
    candidateCount: 0,
    missingYears: [],
    failedYears: [],
    referenceDates: [],
    observations: [],
    reason: 'Seasonal baseline retrieval was not requested. Request baseline=1 to fetch matched 2001–2020 observations.',
  };
}

interface BaselineSampleResult {
  reference: SeasonalBaselineDate;
  observation: VegetationObservation | null;
  error: SourceError | null;
  storedAt: number | null;
  servedFromCache: boolean;
}

async function fetchBaselineSample(
  latitude: number,
  longitude: number,
  locationKey: string,
  reference: SeasonalBaselineDate,
): Promise<BaselineSampleResult> {
  const result = await fetchPointObservation(
    latitude,
    longitude,
    locationKey,
    reference,
    BASELINE_CACHE_SECONDS,
    'baseline',
  );
  return {
    reference,
    observation: result.observation,
    error: result.error,
    storedAt: result.storedAt,
    servedFromCache: result.servedFromCache,
  };
}

async function fetchPointObservation(
  latitude: number,
  longitude: number,
  locationKey: string,
  reference: { date: string; modisDate: string },
  ttlSeconds: number,
  cacheLabel: 'history' | 'baseline',
): Promise<{
  observation: VegetationObservation | null;
  error: SourceError | null;
  pixelSizeMeters: number | null;
  storedAt: number | null;
  servedFromCache: boolean;
}> {
  const key = `modis:${PRODUCT}:${locationKey}:${cacheLabel}:${reference.modisDate}`;
  const url = `${BASE_URL}/subset?latitude=${latitude}&longitude=${longitude}&startDate=${reference.modisDate}&endDate=${reference.modisDate}&kmAboveBelow=0&kmLeftRight=0`;
  const result = await fetchJsonCached(
    key,
    url,
    ttlSeconds,
    parseSubset,
    `${cacheLabel} point subset`,
    {
      timeoutMs: 12_000,
      retries: 0,
      metricOperation: cacheLabel === 'history' ? 'modis_point_subset' : 'modis_point_baseline_subset',
    },
  );
  if (!result.outcome.ok) {
    return {
      observation: null,
      error: result.outcome.error,
      pixelSizeMeters: null,
      storedAt: result.storedAt,
      servedFromCache: result.servedFromCache,
    };
  }

  const values = new Map<string, number>();
  for (const item of result.outcome.value.subset) {
    if (item.data.length !== 1) {
      return {
        observation: null,
        error: { code: 'parse_failed', message: `MODIS ${cacheLabel} subset did not return one value per band.` },
        pixelSizeMeters: null,
        storedAt: result.storedAt,
        servedFromCache: result.servedFromCache,
      };
    }
    values.set(item.band, item.data[0]);
  }
  if (!Object.values(BAND).every((band) => values.has(band))) {
    return {
      observation: null,
      error: { code: 'no_data', message: `MODIS ${cacheLabel} subset did not include all required NDVI and quality bands.` },
      pixelSizeMeters: null,
      storedAt: result.storedAt,
      servedFromCache: result.servedFromCache,
    };
  }

  return {
    observation: decodeModisObservation({
      date: reference.date,
      ndviRaw: values.get(BAND.ndvi) ?? null,
      pixelReliability: values.get(BAND.reliability) ?? null,
      viQuality: values.get(BAND.quality) ?? null,
    }),
    error: null,
    pixelSizeMeters: result.outcome.value.cellsize,
    storedAt: result.storedAt,
    servedFromCache: result.servedFromCache,
  };
}

async function mapWithConcurrency<T, R>(items: T[], concurrency: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

async function loadSeasonalBaseline(
  latitude: number,
  longitude: number,
  locationKey: string,
  availableDates: ModisDate[],
  current: VegetationObservation | undefined,
): Promise<{ baseline: ModisVegetationHistory['baseline']; retrievedAt: number | null; servedFromCache: boolean }> {
  const referenceDates = current
    ? selectSeasonalBaselineDates(availableDates, current.date, BASELINE_START_YEAR, BASELINE_END_YEAR, 8)
    : [];
  const allYears = Array.from({ length: BASELINE_END_YEAR - BASELINE_START_YEAR + 1 }, (_, index) => BASELINE_START_YEAR + index);
  const selectedYears = new Set(referenceDates.map((reference) => reference.year));
  const missingYears = allYears.filter((year) => !selectedYears.has(year));
  const results = await mapWithConcurrency(referenceDates, REQUEST_CONCURRENCY, (reference) =>
    fetchBaselineSample(latitude, longitude, locationKey, reference),
  );
  const observations = results.flatMap((result) => result.observation ? [result.observation] : []);
  const failedYears = results.filter((result) => result.error !== null).map((result) => result.reference.year);
  const acceptedValues = observations.flatMap((observation) => observation.ndvi === null ? [] : [observation.ndvi]);
  const sampleCount = acceptedValues.length;
  const retrievedAtValues = results.flatMap((result) => result.storedAt === null ? [] : [result.storedAt]);
  const retrievedAt = retrievedAtValues.length > 0 ? Math.min(...retrievedAtValues) : null;
  const servedFromCache = results.length > 0 && results.every((result) => result.servedFromCache);

  if (!current || current.ndvi === null) {
    return {
      baseline: {
        ...emptyBaseline(),
        status: 'no-current-quality',
        currentDate: current?.date ?? null,
        candidateCount: referenceDates.length,
        missingYears,
        failedYears,
        referenceDates,
        observations,
        reason: 'No current observation passes the MOD13Q1 quality screen, so no seasonal anomaly or VCI is calculated.',
      },
      retrievedAt,
      servedFromCache,
    };
  }

  const indicators = calculateSeasonalIndicators(current.ndvi, acceptedValues);
  if (sampleCount < BASELINE_MINIMUM_SAMPLES) {
    const failures = failedYears.length > 0 ? ` ${failedYears.length} historical requests failed.` : '';
    const missing = missingYears.length > 0 ? ` No matching composite was listed for ${missingYears.length} baseline years.` : '';
    return {
      baseline: {
        period: '2001-2020',
        minimumSamples: BASELINE_MINIMUM_SAMPLES,
        status: 'insufficient-samples',
        currentDate: current.date,
        anomaly: indicators.anomaly,
        vci: null,
        sampleCount,
        candidateCount: referenceDates.length,
        missingYears,
        failedYears,
        referenceDates,
        observations,
        reason: `Only ${sampleCount} of the ${BASELINE_END_YEAR - BASELINE_START_YEAR + 1} same-season baseline years passed quality screening; at least ${BASELINE_MINIMUM_SAMPLES} are required.${failures}${missing}`,
      },
      retrievedAt,
      servedFromCache,
    };
  }

  const hasGaps = failedYears.length > 0 || missingYears.length > 0;
  const isConstant = indicators.vciStatus === 'constant-baseline';
  return {
    baseline: {
      period: '2001-2020',
      minimumSamples: BASELINE_MINIMUM_SAMPLES,
      status: isConstant ? 'constant-baseline' : hasGaps ? 'available-with-gaps' : 'available',
      currentDate: current.date,
      anomaly: indicators.anomaly,
      vci: indicators.vci,
      sampleCount,
      candidateCount: referenceDates.length,
      missingYears,
      failedYears,
      referenceDates,
      observations,
      reason: isConstant
        ? `The ${sampleCount}-sample seasonal baseline has no NDVI range, so VCI is undefined.`
        : `Seasonal anomaly is current NDVI minus the mean of ${sampleCount} quality-screened same-season observations; VCI is 100 × (current − baseline minimum) / (baseline maximum − baseline minimum).${hasGaps ? ' Some reference years were unavailable; the sample dates and gaps are included.' : ''}`,
    },
    retrievedAt,
    servedFromCache,
  };
}

function failure<T>(error: SourceError, observedAt: string | null = null): ConnectorResult<T> {
  return {
    ok: false,
    error,
    provenance: provenanceFor(SOURCES.nasaModisNdvi, {
      endpoint: `${BASE_URL}/subset`,
      observedAt,
      valueKind: 'observed',
      units: 'NDVI ratio',
      methodology: `NASA ${PRODUCT_ID} 16-day vegetation-index composite; the product NDVI is scaled by 0.0001.`,
      coverage: 'One MODIS pixel at the requested coordinate; no administrative average.',
      quality: 'low',
    }),
  };
}

export async function getModisVegetationHistory(
  latitude: number,
  longitude: number,
  includeBaseline = false,
): Promise<ConnectorResult<ModisVegetationHistory>> {
  const locationKey = coordinateKey(latitude, longitude);
  const datesResult = await fetchJsonCached(
    `modis:${PRODUCT}:${locationKey}:dates`,
    `${BASE_URL}/dates?latitude=${latitude}&longitude=${longitude}`,
    DATE_CACHE_SECONDS,
    parseDates,
    'dates',
    { metricOperation: 'modis_point_dates' },
  );
  if (!datesResult.outcome.ok) return failure(datesResult.outcome.error);

  const allDates = [...datesResult.outcome.value.dates].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date));
  const selectedDates = allDates.slice(-MAX_OBSERVATIONS);
  if (selectedDates.length === 0) {
    return failure({ code: 'no_data', message: 'NASA MODIS has no available dates for this coordinate.' });
  }

  const historyResults = await mapWithConcurrency(selectedDates, REQUEST_CONCURRENCY, (date) =>
    fetchPointObservation(
      latitude,
      longitude,
      locationKey,
      { date: date.calendar_date, modisDate: date.modis_date },
      CACHE_SECONDS,
      'history',
    ),
  );
  const successfulHistory = historyResults.filter((result) => result.observation !== null);
  if (successfulHistory.length === 0) {
    const firstError = historyResults.find((result) => result.error !== null)?.error;
    return failure(
      firstError ?? { code: 'no_data', message: 'NASA MODIS returned no usable point observations.' },
      selectedDates[selectedDates.length - 1].calendar_date,
    );
  }

  const historyFailures = historyResults.flatMap((result, index) => result.error === null
    ? []
    : [{
        date: selectedDates[index].calendar_date,
        code: result.error.code,
        message: result.error.message,
      }]);
  const observations = selectedDates.map((date, index) => historyResults[index].observation
    ?? decodeModisObservation({ date: date.calendar_date, ndviRaw: null, pixelReliability: null, viQuality: null }));
  const pixelSizeMeters = successfulHistory.find((result) => result.pixelSizeMeters !== null)?.pixelSizeMeters ?? null;
  let oldestRetrievedAt = datesResult.storedAt;
  let allFromCache = datesResult.servedFromCache;
  for (const result of historyResults) {
    if (result.storedAt !== null) oldestRetrievedAt = Math.min(oldestRetrievedAt, result.storedAt);
    allFromCache = allFromCache && result.servedFromCache;
  }
  const qualitySummary = {
    accepted: observations.filter((row) => row.qualityAccepted).length,
    screenedMarginal: observations.filter((row) => row.quality === 'screened-marginal').length,
    marginal: observations.filter((row) => row.quality === 'marginal').length,
    cloud: observations.filter((row) => row.quality === 'cloud').length,
    snow: observations.filter((row) => row.quality === 'snow').length,
    invalidOrMissing: observations.filter((row) => ['invalid', 'unknown', 'not-processed'].includes(row.quality)).length,
  };
  const latestAvailableDate = selectedDates[selectedDates.length - 1].calendar_date;
  const daysSinceObservation = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(`${latestAvailableDate}T00:00:00Z`)) / 86_400_000),
  );
  const latestQualityScreened = [...observations].reverse().find((observation) => observation.qualityAccepted);
  const baselineResult = includeBaseline
    ? await loadSeasonalBaseline(latitude, longitude, locationKey, allDates, latestQualityScreened)
    : { baseline: emptyBaseline(), retrievedAt: null, servedFromCache: false };
  if (baselineResult.retrievedAt !== null) oldestRetrievedAt = Math.min(oldestRetrievedAt, baselineResult.retrievedAt);
  allFromCache = allFromCache && baselineResult.servedFromCache;
  const provenance = provenanceFor(SOURCES.nasaModisNdvi, {
    endpoint: `${BASE_URL}/subset`,
    observedAt: latestAvailableDate,
    retrievedAt: new Date(oldestRetrievedAt).toISOString(),
    servedFromCache: allFromCache,
    valueKind: 'observed',
    units: 'NDVI ratio',
    methodology:
      `NASA ${PRODUCT_ID} supplies a 16-day NDVI composite (NDVI = (NIR − red) / (NIR + red), precomputed by the product); raw integer NDVI is scaled by 0.0001. Rank 0 is accepted when the detailed VI quality fields are consistent and pass the conservative screen. Rank 1 is retained only when MODLAND QA agrees, usefulness is at most 2, aerosol is not high, the pixel is land, and adjacent/mixed-cloud, snow, and shadow flags are clear. Other ranks and fill/out-of-range values are preserved but excluded.`,
    coverage: `One ${pixelSizeMeters === null ? 'nominal 250 m' : `${pixelSizeMeters.toFixed(1)} m`} MODIS pixel at ${latitude.toFixed(5)}, ${longitude.toFixed(5)}; not an administrative or field average.`,
    quality: qualitySummary.accepted === observations.length ? 'high' : qualitySummary.accepted > 0 ? 'medium' : 'low',
  });

  return {
    ok: true,
    provenance,
    data: {
      product: PRODUCT_ID,
      temporalResolutionDays: 16,
      nominalResolutionMeters: 250,
      pixelSizeMeters,
      location: { latitude, longitude },
      historyStartDate: allDates[0]?.calendar_date ?? null,
      latestAvailableDate,
      availableObservationCount: allDates.length,
      observations,
      monthlyAggregates: aggregateMonthlyVegetation(observations),
      historyFailures,
      qualitySummary,
      baseline: baselineResult.baseline,
      freshness: {
        daysSinceObservation,
        staleAfterDays: 32,
        stale: daysSinceObservation > 32,
      },
    },
  };
}

function areaFailure<T>(error: SourceError, observedAt: string | null = null): ConnectorResult<T> {
  return {
    ok: false,
    error,
    provenance: provenanceFor(SOURCES.nasaModisNdvi, {
      endpoint: `${BASE_URL}/subset`,
      observedAt,
      valueKind: 'observed',
      units: 'NDVI ratio',
      methodology: `NASA ${PRODUCT_ID} area summary from quality-screened MODIS pixels intersecting the submitted boundary.`,
      coverage: 'No usable boundary-based MODIS raster was returned.',
      quality: 'low',
    }),
  };
}

async function fetchAreaComposite(
  latitude: number,
  longitude: number,
  aboveBelowKm: number,
  leftRightKm: number,
  locationKey: string,
  reference: { date: string; modisDate: string },
  ttlSeconds: number,
  cacheLabel: 'history' | 'baseline',
  mask?: VegetationAreaMask,
  onProviderMetric?: (metric: HttpRequestMetric) => void,
): Promise<ModisAreaDateResult> {
  const key = `modis:${PRODUCT}:${locationKey}:area:${aboveBelowKm}x${leftRightKm}:${cacheLabel}:${reference.modisDate}`;
  const url = `${BASE_URL}/subset?latitude=${latitude}&longitude=${longitude}&startDate=${reference.modisDate}&endDate=${reference.modisDate}&kmAboveBelow=${aboveBelowKm}&kmLeftRight=${leftRightKm}`;
  const result = await fetchJsonCached(
    key,
    url,
    ttlSeconds,
    parseSpatialSubset,
    'area subset',
    {
      timeoutMs: cacheLabel === 'history' ? 20_000 : 15_000,
      retries: cacheLabel === 'history' ? 1 : 0,
      maxBytes: 8 * 1024 * 1024,
      metricOperation: cacheLabel === 'history' ? 'modis_area_subset' : 'modis_area_baseline_subset',
      onMetric: onProviderMetric,
    },
  );
  if (!result.outcome.ok) {
    return {
      date: reference.date,
      grid: null,
      aggregate: null,
      error: result.outcome.error,
      storedAt: result.storedAt,
      servedFromCache: result.servedFromCache,
    };
  }

  const { grid } = result.outcome.value;
  console.info(JSON.stringify({
    event: 'modis_area_grid',
    date: grid.date,
    rows: grid.rows,
    columns: grid.columns,
    gridCells: grid.rows * grid.columns,
    cache: result.servedFromCache ? 'hit' : 'miss-or-coalesced',
  }));
  if (grid.date !== reference.date) {
    return {
      date: reference.date,
      grid: null,
      aggregate: null,
      error: { code: 'parse_failed', message: 'MODIS spatial subset returned a different composite date.' },
      storedAt: result.storedAt,
      servedFromCache: result.servedFromCache,
    };
  }
  return {
    date: reference.date,
    grid,
    aggregate: mask ? aggregateVegetationAreaGrid(mask, grid) : null,
    error: null,
    storedAt: result.storedAt,
    servedFromCache: result.servedFromCache,
  };
}

function emptyAreaBaseline(): ModisAreaVegetationData['baseline'] {
  return {
    period: '2001-2020',
    minimumSamples: BASELINE_MINIMUM_SAMPLES,
    status: 'not-requested',
    targetDate: null,
    anomaly: null,
    vci: null,
    sampleCount: 0,
    candidateCount: 0,
    missingYears: [],
    failedYears: [],
    observations: [],
    reason: 'Seasonal area baseline was not requested.',
  };
}

function summarizeAreaBaseline(
  current: VegetationAreaAggregate | null,
  baselineResults: ModisAreaDateResult[],
  missingYears: number[],
  referenceDates: SeasonalBaselineDate[],
): ModisAreaVegetationData['baseline'] {
  if (!current || current.status !== 'available' || current.meanNdvi === null) {
    return {
      ...emptyAreaBaseline(),
      status: 'no-current-area',
      candidateCount: referenceDates.length,
      missingYears,
      failedYears: baselineResults.filter((item) => item.error !== null).map((item) => Number(item.date.slice(0, 4))),
      reason: 'No current boundary aggregate passed the spatial-coverage, valid-pixel, and quality thresholds; no anomaly or VCI is calculated.',
    };
  }

  const accepted = baselineResults.filter((item) =>
    item.aggregate?.status === 'available' && item.aggregate.meanNdvi !== null,
  );
  const values = accepted.flatMap((item) => item.aggregate?.meanNdvi === null || !item.aggregate ? [] : [item.aggregate.meanNdvi]);
  const indicators = calculateSeasonalIndicators(current.meanNdvi, values);
  const failedYears = baselineResults.filter((item) => item.error !== null).map((item) => Number(item.date.slice(0, 4)));
  const observations = baselineResults.map((item) => {
    const year = Number(item.date.slice(0, 4));
    const aggregate = item.aggregate;
    const status: AreaAggregateStatus | 'unavailable' = aggregate ? aggregate.status : 'unavailable';
    return {
      year,
      date: item.date,
      status,
      meanNdvi: aggregate?.status === 'available' ? aggregate.meanNdvi : null,
      validPixelCount: aggregate?.validPixelCount ?? 0,
      validCoveragePercent: aggregate?.validCoveragePercent ?? 0,
    };
  });

  if (values.length < BASELINE_MINIMUM_SAMPLES) {
    return {
      period: '2001-2020',
      minimumSamples: BASELINE_MINIMUM_SAMPLES,
      status: 'insufficient-samples',
      targetDate: current.date,
      anomaly: null,
      vci: null,
      sampleCount: values.length,
      candidateCount: referenceDates.length,
      missingYears,
      failedYears,
      observations,
      reason: `Only ${values.length} of the ${BASELINE_END_YEAR - BASELINE_START_YEAR + 1} same-season area aggregates passed all spatial and quality screens; at least ${BASELINE_MINIMUM_SAMPLES} are required.`,
    };
  }

  const hasGaps = failedYears.length > 0 || missingYears.length > 0
    || baselineResults.some((item) => item.aggregate?.status !== 'available');
  const constant = indicators.vciStatus === 'constant-baseline';
  return {
    period: '2001-2020',
    minimumSamples: BASELINE_MINIMUM_SAMPLES,
    status: constant ? 'constant-baseline' : hasGaps ? 'available-with-gaps' : 'available',
    targetDate: current.date,
    anomaly: indicators.anomaly,
    vci: indicators.vci,
    sampleCount: values.length,
    candidateCount: referenceDates.length,
    missingYears,
    failedYears,
    observations,
    reason: constant
      ? 'The accepted same-season area baseline has no NDVI range, so VCI is undefined.'
      : `Area anomaly is current valid-area-weighted mean NDVI minus the mean of ${values.length} same-season annual area aggregates. VCI is 100 × (current − baseline minimum) / (baseline maximum − baseline minimum).${hasGaps ? ' Missing and quality-rejected years are listed and are not imputed.' : ''}`,
  };
}

export async function getModisAreaCompositeDates(
  request: ModisAreaVegetationRequest,
  onProviderMetric?: (metric: HttpRequestMetric) => void,
): Promise<ConnectorResult<ModisAreaCompositeDate[]>> {
  const prepared = prepareVegetationArea(request.geometry);
  if (!prepared.ok) return areaFailure({ code: 'bad_input', message: prepared.message });
  const plan = getVegetationAreaSubsetPlan(prepared.area);
  if (!plan.ok) return areaFailure({ code: 'bad_input', message: plan.message });

  const [longitude, latitude] = plan.center;
  const result = await fetchJsonCached(
    `modis:${PRODUCT}:${coordinateKey(latitude, longitude)}:dates`,
    `${BASE_URL}/dates?latitude=${latitude}&longitude=${longitude}`,
    DATE_CACHE_SECONDS,
    parseDates,
    'area dates',
    { metricOperation: 'modis_area_dates', onMetric: onProviderMetric },
  );
  if (!result.outcome.ok) return areaFailure(result.outcome.error);

  const dates = [...result.outcome.value.dates]
    .sort((a, b) => a.calendar_date.localeCompare(b.calendar_date))
    .map((date) => ({ date: date.calendar_date, modisDate: date.modis_date }));
  return {
    ok: true,
    data: dates,
    provenance: provenanceFor(SOURCES.nasaModisNdvi, {
      endpoint: `${BASE_URL}/dates`,
      observedAt: dates[dates.length - 1]?.date ?? null,
      retrievedAt: new Date(result.storedAt).toISOString(),
      servedFromCache: result.servedFromCache,
      valueKind: 'observed',
      units: '16-day composite dates',
      methodology: `ORNL DAAC date catalog for NASA ${PRODUCT_ID}; this is availability metadata, not an area measurement.`,
      coverage: 'MODIS date catalog at the prepared boundary centroid.',
      quality: 'high',
    }),
  };
}

/**
 * Request real MOD13Q1 raster subsets and aggregate only pixel footprints intersecting
 * the supplied boundary. The original point connector remains unchanged.
 */
export async function getModisAreaVegetation(
  request: ModisAreaVegetationRequest,
  includeBaseline = false,
  options: ModisAreaVegetationOptions = {},
): Promise<ConnectorResult<ModisAreaVegetationData>> {
  const historyLimit = options.historyLimit ?? MAX_OBSERVATIONS;
  if (!Number.isInteger(historyLimit) || historyLimit < 1 || historyLimit > MAX_OBSERVATIONS) {
    return areaFailure({ code: 'bad_input', message: `historyLimit must be an integer from 1 to ${MAX_OBSERVATIONS}.` });
  }
  if (options.afterDate && !/^\d{4}-\d{2}-\d{2}$/.test(options.afterDate)) {
    return areaFailure({ code: 'bad_input', message: 'afterDate must be an ISO calendar date.' });
  }

  const prepared = prepareVegetationArea(request.geometry);
  if (!prepared.ok) return areaFailure({ code: 'bad_input', message: prepared.message });
  const plan = getVegetationAreaSubsetPlan(prepared.area);
  if (!plan.ok) return areaFailure({ code: 'bad_input', message: plan.message });

  const [longitude, latitude] = plan.center;
  const centerKey = coordinateKey(latitude, longitude);
  const locationKey = `${centerKey}:${plan.aboveBelowKm}x${plan.leftRightKm}`;
  const datesResult = await fetchJsonCached(
    `modis:${PRODUCT}:${centerKey}:dates`,
    `${BASE_URL}/dates?latitude=${latitude}&longitude=${longitude}`,
    DATE_CACHE_SECONDS,
    parseDates,
    'area dates',
    { metricOperation: 'modis_area_dates', onMetric: options.onProviderMetric },
  );
  if (!datesResult.outcome.ok) return areaFailure(datesResult.outcome.error);

  const allDates = [...datesResult.outcome.value.dates].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date));
  const candidates = options.afterDate
    ? allDates.filter((date) => date.calendar_date > options.afterDate!)
    : allDates;
  const selectedDates = options.afterDate
    ? candidates.slice(0, historyLimit)
    : candidates.slice(-historyLimit);
  if (selectedDates.length === 0) {
    return areaFailure({
      code: 'no_data',
      message: options.afterDate
        ? 'NASA MODIS has no new composites after the stored observation date.'
        : 'NASA MODIS has no available dates for this boundary.',
    });
  }

  const historyResults = await mapWithConcurrency(selectedDates, REQUEST_CONCURRENCY, (date) =>
    fetchAreaComposite(
      latitude,
      longitude,
      plan.aboveBelowKm,
      plan.leftRightKm,
      locationKey,
      { date: date.calendar_date, modisDate: date.modis_date },
      AREA_HISTORY_CACHE_SECONDS,
      'history',
      undefined,
      options.onProviderMetric,
    ),
  );
  const firstGrid = historyResults.find((result) => result.grid !== null)?.grid;
  if (!firstGrid) {
    const firstError = historyResults.find((result) => result.error !== null)?.error;
    return areaFailure(
      firstError ?? { code: 'no_data', message: 'NASA MODIS returned no usable raster subsets for this boundary.' },
      selectedDates[selectedDates.length - 1].calendar_date,
    );
  }

  const maskStartedAt = Date.now();
  const maskResult = buildVegetationAreaMask(prepared.area, firstGrid);
  if (!maskResult.ok) return areaFailure({ code: 'bad_input', message: maskResult.message });
  const mask = maskResult.mask;
  const maskElapsedMs = Date.now() - maskStartedAt;
  const aggregationStartedAt = Date.now();
  for (const result of historyResults) {
    if (result.grid) result.aggregate = aggregateVegetationAreaGrid(mask, result.grid);
  }
  console.info(JSON.stringify({
    event: 'modis_area_processing',
    maskDurationMs: maskElapsedMs,
    aggregationDurationMs: Date.now() - aggregationStartedAt,
    intersectingPixels: mask.pixels.length,
    compositeCount: historyResults.length,
    gridRows: firstGrid.rows,
    gridColumns: firstGrid.columns,
  }));

  const history: ModisAreaVegetationHistoryItem[] = historyResults.map((result) => ({
    date: result.date,
    status: result.aggregate?.status ?? 'unavailable',
    aggregate: result.aggregate,
    error: result.error ? { code: result.error.code, message: result.error.message } : null,
  }));
  const lastUsable = [...historyResults].reverse().find((result) => result.aggregate?.status === 'available')?.aggregate ?? null;
  const lastAggregate = [...historyResults].reverse().find((result) => result.aggregate !== null)?.aggregate ?? null;
  const current = lastUsable ?? lastAggregate;
  const baselineTarget = lastUsable;

  let baseline = emptyAreaBaseline();
  let baselineResults: ModisAreaDateResult[] = [];
  let missingYears: number[] = [];
  let referenceDates: SeasonalBaselineDate[] = [];
  if (includeBaseline && baselineTarget) {
    referenceDates = selectSeasonalBaselineDates(
      allDates,
      baselineTarget.date,
      BASELINE_START_YEAR,
      BASELINE_END_YEAR,
      8,
    );
    const allYears = Array.from({ length: BASELINE_END_YEAR - BASELINE_START_YEAR + 1 }, (_, index) => BASELINE_START_YEAR + index);
    const selectedYears = new Set(referenceDates.map((reference) => reference.year));
    missingYears = allYears.filter((year) => !selectedYears.has(year));
    baselineResults = await mapWithConcurrency(referenceDates, REQUEST_CONCURRENCY, (reference) =>
      fetchAreaComposite(
        latitude,
        longitude,
        plan.aboveBelowKm,
        plan.leftRightKm,
        locationKey,
        reference,
        BASELINE_CACHE_SECONDS,
        'baseline',
        mask,
        options.onProviderMetric,
      ),
    );
    baseline = summarizeAreaBaseline(baselineTarget, baselineResults, missingYears, referenceDates);
  } else if (includeBaseline) {
    baseline = summarizeAreaBaseline(null, [], [], []);
  }

  const mapResult = [...historyResults].reverse().find((result) => result.grid !== null);
  if (!mapResult?.grid) return areaFailure({ code: 'no_data', message: 'NASA MODIS returned no raster for the requested boundary.' });
  const mapPixels = sampleVegetationAreaPixels(mask, mapResult.grid);
  const latestAggregate = current ?? null;
  const currentDate = latestAggregate?.date ?? mapResult.date;
  const daysSinceObservation = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(`${mapResult.date}T00:00:00Z`)) / 86_400_000),
  );
  const retrievalTimes = [
    datesResult.storedAt,
    ...historyResults.flatMap((item) => item.grid && item.storedAt !== null ? [item.storedAt] : []),
    ...baselineResults.flatMap((item) => item.grid && item.storedAt !== null ? [item.storedAt] : []),
  ];
  const retrievedAt = new Date(Math.min(...retrievalTimes)).toISOString();
  const allFromCache = datesResult.servedFromCache
    && historyResults.every((item) => item.servedFromCache)
    && baselineResults.every((item) => item.servedFromCache);
  const currentCoverage = latestAggregate;
  const provenance = provenanceFor(SOURCES.nasaModisNdvi, {
    endpoint: `${BASE_URL}/subset`,
    observedAt: currentDate,
    retrievedAt,
    servedFromCache: allFromCache,
    valueKind: 'observed',
    units: 'NDVI ratio',
    methodology:
      `NASA ${PRODUCT_ID} MOD13Q1 16-day composite; the product NDVI integer is scaled by 0.0001. Pixel footprints are transformed from MODIS sinusoidal grid metres, intersected with the boundary, and area-weighted. Quality rank 0 and conservative rank 1 observations use the existing detailed VI_Quality screen; cloud, snow, fill, missing, and rejected flags are excluded. Summary requires at least ${MIN_VALID_PIXEL_COUNT} valid intersecting pixels, ${MIN_GRID_AREA_COVERAGE_PERCENT}% raster coverage, and ${MIN_VALID_AREA_COVERAGE_PERCENT}% valid boundary-area coverage.`,
    coverage: currentCoverage
      ? `${request.scope} area ${request.label}: ${currentCoverage.validPixelCount} valid MODIS pixels; ${currentCoverage.validCoveragePercent.toFixed(1)}% valid boundary-area coverage; effective grid cell ${mapResult.grid.cellSizeMeters.toFixed(1)} m.`
      : `${request.scope} area ${request.label}; no valid area aggregate.`,
    quality: currentCoverage?.status === 'available' ? 'high' : 'low',
  });

  return {
    ok: true,
    provenance,
    data: {
      product: PRODUCT_ID,
      area: {
        label: request.label,
        scope: request.scope,
        boundaryId: request.boundaryId,
        areaKm2: prepared.area.areaM2 / 1_000_000,
        boundarySource: request.boundarySource,
        boundaryRevision: request.boundaryRevision,
        boundaryLicense: request.boundaryLicense,
      },
      spatialResolution: {
        nominalMeters: 250,
        effectiveMeters: mapResult.grid.cellSizeMeters,
      },
      temporalResolutionDays: 16,
      latestAvailableDate: allDates[allDates.length - 1].calendar_date,
      observedDate: mapResult.date,
      current: currentCoverage,
      currentStatus: currentCoverage?.status ?? 'no-valid-observation',
      history,
      monthlyAggregates: aggregateMonthlyAreaObservations(history),
      baseline,
      coverage: {
        intersectingPixelCount: currentCoverage?.intersectingPixelCount ?? mask.pixels.length,
        validPixelCount: currentCoverage?.validPixelCount ?? 0,
        gridAreaPercent: currentCoverage?.gridCoveragePercent ?? mask.gridCoveragePercent,
        validAreaPercent: currentCoverage?.validCoveragePercent ?? 0,
        minimumGridAreaPercent: MIN_GRID_AREA_COVERAGE_PERCENT,
        minimumValidAreaPercent: MIN_VALID_AREA_COVERAGE_PERCENT,
        minimumValidPixelCount: MIN_VALID_PIXEL_COUNT,
      },
      map: {
        date: mapResult.date,
        cells: mapPixels.cells,
        sampled: mapPixels.sampled,
        valueScope: 'pixel-observation',
      },
      freshness: {
        retrievedAt,
        daysSinceObservation,
        staleAfterDays: 32,
        stale: daysSinceObservation > 32,
      },
      limitations: [
        `MODIS observes at nominal 250 m and this subset’s effective cell size is ${mapResult.grid.cellSizeMeters.toFixed(1)} m; small boundaries can contain too few pixels for a defensible mean.`,
        'The product observes in 16-day composites. Monthly values group available composites; daily, weekly, and dekadal observations are not fabricated.',
        'Area anomaly and VCI use the 2001–2020 same-season baseline only when at least 15 annual area aggregates pass the same spatial and quality thresholds.',
        'ORNL DAAC documents citation but does not state separate derivative redistribution terms on its API page; confirm applicable reuse terms before production redistribution.',
        'The source does not provide sub-pixel measurements. A boundary’s label does not increase the MODIS observation resolution.',
      ],
    },
  };
}
