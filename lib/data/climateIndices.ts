import { getPrecipitationHistory } from './openMeteo';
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

export interface ClimateIndices {
  observedThrough: string;
  baselinePeriod: string;
  scales: SpiResult[];
}

interface MonthlyTotal {
  precipitationMm: number;
  validDays: number;
  expectedDays: number;
}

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

function aggregateMonthlyPrecipitation(daily: DailyWeatherPoint[]): Map<string, MonthlyTotal> {
  const totals = new Map<string, MonthlyTotal>();
  for (const point of daily) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(point.date)) continue;
    const key = point.date.slice(0, 7);
    const total = totals.get(key) ?? {
      precipitationMm: 0,
      validDays: 0,
      expectedDays: daysInMonth(key),
    };
    if (
      typeof point.precipitationSumMm === 'number' &&
      Number.isFinite(point.precipitationSumMm) &&
      point.precipitationSumMm >= 0
    ) {
      total.precipitationMm += point.precipitationSumMm;
      total.validDays += 1;
    }
    totals.set(key, total);
  }
  return totals;
}

function accumulation(
  monthly: Map<string, MonthlyTotal>,
  endingMonth: string,
  scaleMonths: number,
): { value: number | null; coverageDays: number; expectedDays: number } {
  let value = 0;
  let coverageDays = 0;
  let expectedDays = 0;
  let complete = true;
  for (let offset = scaleMonths - 1; offset >= 0; offset -= 1) {
    const key = shiftMonth(endingMonth, -offset);
    const total = monthly.get(key);
    const expected = daysInMonth(key);
    expectedDays += expected;
    coverageDays += total?.validDays ?? 0;
    if (!total || total.validDays / expected < MONTH_COVERAGE_THRESHOLD) {
      complete = false;
    } else {
      value += total.precipitationMm;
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
  const current = accumulation(monthly, targetMonth, scaleMonths);
  const targetCalendarMonth = Number(targetMonth.slice(5, 7));
  const baselineValues: number[] = [];
  for (let year = REFERENCE_START_YEAR; year <= REFERENCE_END_YEAR; year += 1) {
    const endingMonth = monthKey(year, targetCalendarMonth);
    const historical = accumulation(monthly, endingMonth, scaleMonths);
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

export function computeSpi(
  daily: DailyWeatherPoint[],
  targetMonth: string,
): SpiResult[] {
  const monthly = aggregateMonthlyPrecipitation(daily);
  return SCALES.map((scaleMonths) => calculateScale(monthly, targetMonth, scaleMonths));
}

export async function getClimateIndices(
  location: LocationRef,
  now = new Date(),
): Promise<ConnectorResult<ClimateIndices>> {
  const observedThrough = lastCompleteMonthEnd(now);
  const history = await getPrecipitationHistory({
    location,
    start: '1990-01-01',
    end: observedThrough,
  });
  if (!history.ok) return history;

  const targetMonth = observedThrough.slice(0, 7);
  const scales = computeSpi(history.data.daily, targetMonth);
  const provenance: Provenance = {
    ...history.provenance,
    observedAt: observedThrough,
    valueKind: 'estimated',
    units: 'standard deviations',
    methodology:
      'SPI uses monthly precipitation accumulations, Thom gamma-parameter approximation with zero-probability adjustment by ending calendar month, and the 1991–2020 reference period. The source is Open-Meteo ERA5-Land gridded reanalysis, not a station observation. Every included month requires at least 90% daily coverage.',
    quality: 'medium',
  };

  return {
    ok: true,
    data: {
      observedThrough,
      baselinePeriod: `${REFERENCE_START_YEAR}-01 to ${REFERENCE_END_YEAR}-12`,
      scales,
    },
    provenance,
  };
}
