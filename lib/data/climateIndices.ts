import { getHydroclimateHistory } from './openMeteo';
import type { ConnectorResult, DailyWeatherPoint, LocationRef, Provenance } from './types';

const REFERENCE_START_YEAR = 1991;
const REFERENCE_END_YEAR = 2020;
const MONTH_COVERAGE_THRESHOLD = 0.9;
const SCALES = [1, 3, 6, 12] as const;
const ADDIS_ABABA_OFFSET_MS = 3 * 60 * 60 * 1000;

export type SpiScale = (typeof SCALES)[number];
export type SpiStatus =
  | 'available'
  | 'current-period-incomplete'
  | 'baseline-incomplete'
  | 'distribution-unavailable';

export interface SpiResult {
  scaleMonths: SpiScale;
  value: number | null;
  status: SpiStatus;
  baselineSamples: number;
  zeroFrequency: number | null;
  coverageDays: number;
  expectedDays: number;
}

export interface SpeiResult {
  scaleMonths: SpiScale;
  value: number | null;
  status: SpiStatus;
  baselineSamples: number;
  coverageDays: number;
  expectedDays: number;
}

export interface ClimateIndices {
  observedThrough: string;
  baselinePeriod: string;
  observationStart: string;
  observationEnd: string;
  archiveCoverage: { requestedStart: string; requestedEnd: string; observationStart: string | null; observationEnd: string | null; validDays: number }[];
  scales: SpiResult[];
  spei: SpeiResult[];
}

interface MonthlyTotal {
  precipitationMm: number;
  precipitationValidDays: number;
  waterBalanceMm: number;
  waterBalanceValidDays: number;
  expectedDays: number;
}

type AccumulationKind = 'precipitation' | 'water-balance';

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Last fully elapsed calendar month in the fixed UTC+3 Ethiopia time zone. */
export function lastCompleteMonthEnd(now: Date): string {
  const ethiopianLocal = new Date(now.getTime() + ADDIS_ABABA_OFFSET_MS);
  return isoDate(new Date(Date.UTC(ethiopianLocal.getUTCFullYear(), ethiopianLocal.getUTCMonth(), 0)));
}

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function shiftMonth(key: string, offset: number): string {
  const [year, month] = key.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1 + offset, 1));
  return monthKey(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1);
}

function daysInMonth(key: string): number {
  const [year, month] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function aggregateMonthlyHydroclimate(daily: DailyWeatherPoint[]): Map<string, MonthlyTotal> {
  const totals = new Map<string, MonthlyTotal>();
  for (const point of usableClimateDays(daily)) {
    const key = point.date.slice(0, 7);
    const total = totals.get(key) ?? {
      precipitationMm: 0,
      precipitationValidDays: 0,
      waterBalanceMm: 0,
      waterBalanceValidDays: 0,
      expectedDays: daysInMonth(key),
    };
    const precipitation = point.precipitationSumMm;
    const et0 = point.et0Mm;
    if (typeof precipitation === 'number' && Number.isFinite(precipitation) && precipitation >= 0) {
      total.precipitationMm += precipitation;
      total.precipitationValidDays += 1;
      if (typeof et0 === 'number' && Number.isFinite(et0) && et0 >= 0) {
        total.waterBalanceMm += precipitation - et0;
        total.waterBalanceValidDays += 1;
      }
    }
    totals.set(key, total);
  }
  return totals;
}

/** Keep only unambiguous historical days with usable precipitation. */
function usableClimateDays(daily: DailyWeatherPoint[]): DailyWeatherPoint[] {
  const counts = new Map<string, number>();
  for (const point of daily) counts.set(point.date, (counts.get(point.date) ?? 0) + 1);
  return daily.filter((point) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(point.date)) return false;
    const parsed = Date.parse(`${point.date}T00:00:00Z`);
    return !point.isForecast && counts.get(point.date) === 1 && Number.isFinite(parsed)
      && isoDate(new Date(parsed)) === point.date
      && typeof point.precipitationSumMm === 'number'
      && Number.isFinite(point.precipitationSumMm) && point.precipitationSumMm >= 0;
  });
}

function accumulation(
  monthly: Map<string, MonthlyTotal>,
  endingMonth: string,
  scaleMonths: number,
  kind: AccumulationKind,
): { value: number | null; coverageDays: number; expectedDays: number } {
  let value = 0;
  let coverageDays = 0;
  let expectedDays = 0;
  let complete = true;
  for (let offset = scaleMonths - 1; offset >= 0; offset -= 1) {
    const key = shiftMonth(endingMonth, -offset);
    const total = monthly.get(key);
    const expected = daysInMonth(key);
    const validDays =
      kind === 'precipitation' ? total?.precipitationValidDays ?? 0 : total?.waterBalanceValidDays ?? 0;
    expectedDays += expected;
    coverageDays += validDays;
    if (!total || validDays / expected < MONTH_COVERAGE_THRESHOLD) {
      complete = false;
    } else {
      value += kind === 'precipitation' ? total.precipitationMm : total.waterBalanceMm;
    }
  }
  return { value: complete ? value : null, coverageDays, expectedDays };
}

function gammaParameters(values: number[]): { shape: number; scale: number } | null {
  const positive = values.filter((value) => value > 0 && Number.isFinite(value));
  if (positive.length < 20) return null;
  const mean = positive.reduce((sum, value) => sum + value, 0) / positive.length;
  const meanLog = positive.reduce((sum, value) => sum + Math.log(value), 0) / positive.length;
  const a = Math.log(mean) - meanLog;
  if (!(a > 1e-12)) return null;
  const shape = (1 + Math.sqrt(1 + (4 * a) / 3)) / (4 * a);
  const scale = mean / shape;
  return Number.isFinite(shape) && Number.isFinite(scale) && shape > 0 && scale > 0
    ? { shape, scale }
    : null;
}

function logGamma(z: number): number {
  const coefficients = [
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
  let x = 0.99999999999980993;
  const shifted = z - 1;
  for (let index = 0; index < coefficients.length; index += 1) {
    x += coefficients[index] / (shifted + index + 1);
  }
  const t = shifted + coefficients.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Regularized lower incomplete gamma function. */
function gammaCdf(shape: number, x: number): number {
  if (x <= 0) return 0;
  const logFactor = -x + shape * Math.log(x) - logGamma(shape);
  if (x < shape + 1) {
    let term = 1 / shape;
    let sum = term;
    let denominator = shape;
    for (let index = 1; index <= 1000; index += 1) {
      denominator += 1;
      term *= x / denominator;
      sum += term;
      if (Math.abs(term) <= Math.abs(sum) * 1e-14) break;
    }
    return Math.max(0, Math.min(1, sum * Math.exp(logFactor)));
  }

  const tiny = 1e-300;
  let b = x + 1 - shape;
  let c = 1 / tiny;
  let d = 1 / b;
  let fraction = d;
  for (let index = 1; index <= 1000; index += 1) {
    const coefficient = -index * (index - shape);
    b += 2;
    d = coefficient * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + coefficient / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    fraction *= delta;
    if (Math.abs(delta - 1) < 1e-14) break;
  }
  return Math.max(0, Math.min(1, 1 - Math.exp(logFactor) * fraction));
}

/** Acklam's rational approximation to the inverse standard-normal CDF. */
function inverseNormalCdf(probability: number): number {
  const p = Math.max(1e-10, Math.min(1 - 1e-10, probability));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const low = 0.02425;
  const high = 1 - low;

  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > high) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

function calculateScale(
  monthly: Map<string, MonthlyTotal>,
  targetMonth: string,
  scaleMonths: SpiScale,
): SpiResult {
  const current = accumulation(monthly, targetMonth, scaleMonths, 'precipitation');
  const targetCalendarMonth = Number(targetMonth.slice(5, 7));
  const baselineValues: number[] = [];
  for (let year = REFERENCE_START_YEAR; year <= REFERENCE_END_YEAR; year += 1) {
    const endingMonth = monthKey(year, targetCalendarMonth);
    const historical = accumulation(monthly, endingMonth, scaleMonths, 'precipitation');
    if (historical.value !== null) baselineValues.push(historical.value);
  }

  const base = {
    scaleMonths,
    value: null,
    baselineSamples: baselineValues.length,
    zeroFrequency: baselineValues.length
      ? baselineValues.filter((value) => value === 0).length / baselineValues.length
      : null,
    coverageDays: current.coverageDays,
    expectedDays: current.expectedDays,
  };
  if (current.value === null) return { ...base, status: 'current-period-incomplete' };
  if (baselineValues.length !== REFERENCE_END_YEAR - REFERENCE_START_YEAR + 1) {
    return { ...base, status: 'baseline-incomplete' };
  }

  const parameters = gammaParameters(baselineValues);
  if (!parameters) return { ...base, status: 'distribution-unavailable' };
  const zeros = baselineValues.filter((value) => value === 0).length;
  const probabilityZero = zeros / baselineValues.length;
  const gammaProbability = gammaCdf(parameters.shape, current.value / parameters.scale);
  const probability = probabilityZero + (1 - probabilityZero) * gammaProbability;
  const value = inverseNormalCdf(probability);
  if (!Number.isFinite(value)) return { ...base, status: 'distribution-unavailable' };
  return { ...base, value: Math.round(value * 100) / 100, status: 'available' };
}

interface GloParameters {
  location: number;
  scale: number;
  shape: number;
}

/** Unbiased PWM estimation and the GLO parameterization used by the SPEI method. */
function logLogisticParameters(values: number[]): GloParameters | null {
  if (values.length < 3 || values.some((value) => !Number.isFinite(value))) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const count = sorted.length;
  let beta0 = 0;
  let beta1 = 0;
  let beta2 = 0;
  for (let index = 0; index < count; index += 1) {
    const value = sorted[index];
    beta0 += value / count;
    if (count > 1) beta1 += (index / (count - 1)) * value / count;
    if (count > 2) {
      beta2 += (index * (index - 1)) / ((count - 1) * (count - 2)) * value / count;
    }
  }

  const lambda2 = 2 * beta1 - beta0;
  if (!(lambda2 > 0) || !Number.isFinite(lambda2)) return null;
  const lambda3 = 6 * beta2 - 6 * beta1 + beta0;
  const shape = -lambda3 / lambda2;
  if (!Number.isFinite(shape) || Math.abs(shape) >= 1) return null;
  if (Math.abs(shape) <= 1e-6) {
    return { location: beta0, scale: lambda2, shape: 0 };
  }

  const ratio = (shape * Math.PI) / Math.sin(shape * Math.PI);
  const scale = lambda2 / ratio;
  const location = beta0 - (scale * (1 - ratio)) / shape;
  return Number.isFinite(location) && Number.isFinite(scale) && scale > 0
    ? { location, scale, shape }
    : null;
}

function logisticCdf(value: number): number {
  if (value >= 0) return 1 / (1 + Math.exp(-value));
  const expValue = Math.exp(value);
  return expValue / (1 + expValue);
}

function logLogisticCdf(value: number, parameters: GloParameters): number {
  const standardized = (value - parameters.location) / parameters.scale;
  if (parameters.shape === 0) return logisticCdf(standardized);

  const support = 1 - parameters.shape * standardized;
  if (support <= 0) return parameters.shape < 0 ? 0 : 1;
  return logisticCdf(-Math.log(support) / parameters.shape);
}

function calculateSpeiScale(
  monthly: Map<string, MonthlyTotal>,
  targetMonth: string,
  scaleMonths: SpiScale,
): SpeiResult {
  const current = accumulation(monthly, targetMonth, scaleMonths, 'water-balance');
  const targetCalendarMonth = Number(targetMonth.slice(5, 7));
  const baselineValues: number[] = [];
  for (let year = REFERENCE_START_YEAR; year <= REFERENCE_END_YEAR; year += 1) {
    const endingMonth = monthKey(year, targetCalendarMonth);
    const historical = accumulation(monthly, endingMonth, scaleMonths, 'water-balance');
    if (historical.value !== null) baselineValues.push(historical.value);
  }

  const base = {
    scaleMonths,
    value: null,
    baselineSamples: baselineValues.length,
    coverageDays: current.coverageDays,
    expectedDays: current.expectedDays,
  };
  if (current.value === null) return { ...base, status: 'current-period-incomplete' };
  if (baselineValues.length !== REFERENCE_END_YEAR - REFERENCE_START_YEAR + 1) {
    return { ...base, status: 'baseline-incomplete' };
  }

  const parameters = logLogisticParameters(baselineValues);
  if (!parameters) return { ...base, status: 'distribution-unavailable' };
  const probability = logLogisticCdf(current.value, parameters);
  const value = inverseNormalCdf(probability);
  if (!Number.isFinite(value)) return { ...base, status: 'distribution-unavailable' };
  return { ...base, value: Math.round(value * 100) / 100, status: 'available' };
}

export function computeSpi(
  daily: DailyWeatherPoint[],
  targetMonth: string,
): SpiResult[] {
  const monthly = aggregateMonthlyHydroclimate(daily);
  return SCALES.map((scaleMonths) => calculateScale(monthly, targetMonth, scaleMonths));
}

export function computeSpei(
  daily: DailyWeatherPoint[],
  targetMonth: string,
): SpeiResult[] {
  const monthly = aggregateMonthlyHydroclimate(daily);
  return SCALES.map((scaleMonths) => calculateSpeiScale(monthly, targetMonth, scaleMonths));
}

/** Split the archive request into non-overlapping calendar-year ranges. */
export function climateArchiveRanges(end: string): { start: string; end: string }[] {
  const finalYear = Number(end.slice(0, 4));
  const ranges: { start: string; end: string }[] = [];
  for (let year = 1990; year <= finalYear; year += 10) {
    const lastYear = Math.min(year + 9, finalYear);
    ranges.push({
      start: `${year}-01-01`,
      end: lastYear === finalYear ? end : `${lastYear}-12-31`,
    });
  }
  return ranges;
}

export async function getClimateIndices(
  location: LocationRef,
  now = new Date(),
  fetchHistory: typeof getHydroclimateHistory = getHydroclimateHistory,
): Promise<ConnectorResult<ClimateIndices>> {
  const observedThrough = lastCompleteMonthEnd(now);
  // Each range is independently cached by the provider connector.
  // A failed range must not be treated as a complete historical baseline.
  const ranges = climateArchiveRanges(observedThrough);
  const histories = await Promise.all(ranges.map((range) =>
    fetchHistory({ location, ...range }),
  ));
  const failure = histories.find((history) => !history.ok);
  if (failure && !failure.ok) return failure;
  const successful = histories.filter((history) => history.ok);
  if (successful.length === 0) throw new Error('No climate archive ranges requested');
  const daily = successful.flatMap((history, index) => history.data.daily.filter(
    (day) => day.date >= ranges[index].start && day.date <= ranges[index].end,
  ));
  const usable = usableClimateDays(daily);
  const dates = usable.map((day) => day.date).sort();
  const observationStart = dates[0];
  const observationEnd = dates.at(-1);
  if (!observationStart || !observationEnd) {
    return {
      ok: false,
      error: { code: 'no_data', message: 'No usable historical precipitation days were returned.' },
      provenance: { ...successful[0].provenance, observedAt: null, stale: true },
    };
  }
  const archiveCoverage = ranges.map((range) => {
    const days = dates.filter((date) => date >= range.start && date <= range.end);
    return {
      requestedStart: range.start, requestedEnd: range.end,
      observationStart: days[0] ?? null, observationEnd: days.at(-1) ?? null, validDays: days.length,
    };
  });
  if (archiveCoverage.some((range) => range.validDays === 0)) {
    return {
      ok: false,
      error: { code: 'no_data', message: 'A required historical archive range contains no usable precipitation days.' },
      provenance: { ...successful[0].provenance, observedAt: null, stale: true },
    };
  }

  const targetMonth = observedThrough.slice(0, 7);
  const scales = computeSpi(daily, targetMonth);
  const spei = computeSpei(daily, targetMonth);
  const retrieved = successful.map((history) => history.provenance.retrievedAt);
  const provenance: Provenance & { archiveEndpoints: string[] } = {
    ...successful[successful.length - 1].provenance,
    endpoint: 'https://archive-api.open-meteo.com/v1/archive',
    archiveEndpoints: successful.map((history) => history.provenance.endpoint),
    retrievedAt: retrieved.every((stamp): stamp is string => stamp !== null) ? [...retrieved].sort()[0] : null,
    servedFromCache: successful.every((history) => history.provenance.servedFromCache),
    // Historical chunks are expected to contain old observations. Flag a
    // missing latest day conservatively even if the last chunk was fresh.
    stale: successful[successful.length - 1].provenance.stale || observationEnd < observedThrough,
    observedAt: observationEnd,
    coverage: `${location.name}, ${location.admin1 ?? 'Ethiopia'}; usable daily dates ${observationStart} to ${observationEnd} (${dates.length} days, gaps possible)`,
    valueKind: 'estimated',
    units: 'standard deviations',
    methodology:
      'SPI uses monthly precipitation accumulations and a Thom gamma fit with zero-probability adjustment. SPEI uses monthly precipitation minus FAO-56 reference ET0, accumulated over each scale and fitted with an unbiased-PWM three-parameter generalized logistic (GLO/log-logistic) distribution. Both are fit by ending calendar month against 1991–2020; each included month requires at least 90% daily coverage (paired precipitation and ET0 for SPEI). Inputs are Open-Meteo ERA5-Land gridded reanalysis, not station observations; ET0 is reference evapotranspiration, not actual crop water use.',
    quality: 'medium',
  };

  return {
    ok: true,
    data: {
      observedThrough,
      observationStart,
      observationEnd,
      archiveCoverage,
      baselinePeriod: `${REFERENCE_START_YEAR}-01 to ${REFERENCE_END_YEAR}-12`,
      scales,
      spei,
    },
    provenance,
  };
}
