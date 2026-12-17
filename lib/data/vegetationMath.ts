export type VegetationQuality =
  | 'good'
  | 'screened-marginal'
  | 'marginal'
  | 'snow'
  | 'cloud'
  | 'not-processed'
  | 'invalid'
  | 'unknown';

export interface VegetationObservation {
  date: string;
  ndviRaw: number | null;
  ndviScaled: number | null;
  ndvi: number | null;
  pixelReliability: number | null;
  viQuality: number | null;
  quality: VegetationQuality;
  qualityAccepted: boolean;
  qualityReason: string;
}

export interface MonthlyVegetationAggregate {
  month: string;
  meanNdvi: number | null;
  acceptedObservations: number;
  rejectedObservations: number;
}

export interface SeasonalVegetationIndicators {
  anomaly: number | null;
  vci: number | null;
  baselineSamples: number;
  anomalyStatus: 'available' | 'insufficient-baseline' | 'invalid-current';
  vciStatus: 'available' | 'insufficient-baseline' | 'constant-baseline' | 'invalid-current';
}

const NDVI_FILL = -3000;
const NDVI_MIN = -2000;
const NDVI_MAX = 10000;
const NDVI_SCALE_FACTOR = 0.0001;
const MIN_ANOMALY_SAMPLES = 15;
const MIN_VCI_SAMPLES = 15;
const MAX_USEFULNESS_RANK = 2;

export interface SeasonalBaselineDate {
  year: number;
  modisDate: string;
  date: string;
  offsetDays: number;
}

function dayOfYear(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return Math.floor((date.getTime() - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
}

export function selectSeasonalBaselineDates(
  dates: { modis_date: string; calendar_date: string }[],
  targetDate: string,
  startYear = 2001,
  endYear = 2020,
  maxOffsetDays = 8,
): SeasonalBaselineDate[] {
  const targetDay = dayOfYear(targetDate);
  if (targetDay === null || startYear > endYear || maxOffsetDays < 0) return [];

  const selected = new Map<number, SeasonalBaselineDate>();
  for (const candidate of dates) {
    const year = Number(candidate.calendar_date.slice(0, 4));
    const candidateDay = dayOfYear(candidate.calendar_date);
    if (
      candidateDay === null ||
      !/^A\d{7}$/.test(candidate.modis_date) ||
      year < startYear ||
      year > endYear
    ) continue;
    const absoluteOffset = Math.abs(candidateDay - targetDay);
    const offsetDays = Math.min(absoluteOffset, 366 - absoluteOffset);
    if (offsetDays > maxOffsetDays) continue;

    const current = selected.get(year);
    if (!current || offsetDays < current.offsetDays || (offsetDays === current.offsetDays && candidate.calendar_date < current.date)) {
      selected.set(year, { year, modisDate: candidate.modis_date, date: candidate.calendar_date, offsetDays });
    }
  }
  return [...selected.values()].sort((a, b) => a.year - b.year);
}

export function scaleModisNdvi(raw: number | null): number | null {
  if (raw === null || !Number.isInteger(raw) || raw === NDVI_FILL || raw < NDVI_MIN || raw > NDVI_MAX) return null;
  return raw * NDVI_SCALE_FACTOR;
}

export function ndviFromReflectance(red: number | null, nir: number | null): number | null {
  if (
    red === null || nir === null ||
    !Number.isInteger(red) || !Number.isInteger(nir) ||
    red < 0 || nir < 0 || red > 10000 || nir > 10000
  ) return null;
  const scaledRed = red * NDVI_SCALE_FACTOR;
  const scaledNir = nir * NDVI_SCALE_FACTOR;
  const denominator = scaledNir + scaledRed;
  if (denominator <= 0) return null;
  const value = (scaledNir - scaledRed) / denominator;
  return Number.isFinite(value) && value >= -1 && value <= 1 ? value : null;
}

export function decodeModisObservation(input: {
  date: string;
  ndviRaw: number | null;
  pixelReliability: number | null;
  viQuality: number | null;
}): VegetationObservation {
  const ndviScaled = scaleModisNdvi(input.ndviRaw);
  let quality: VegetationQuality = 'unknown';
  let qualityReason = 'The product quality rank is unavailable.';

  if (ndviScaled === null) {
    quality = 'invalid';
    qualityReason = 'The NDVI value is fill, missing, or outside the product valid range.';
  } else if (input.pixelReliability === -1) {
    quality = 'not-processed';
    qualityReason = 'The product marks this pixel as fill or not processed.';
  } else if (input.pixelReliability === 0 || input.pixelReliability === 1) {
    if (input.viQuality === null || !Number.isInteger(input.viQuality) || input.viQuality < 0 || input.viQuality > 65534) {
      quality = 'invalid';
      qualityReason = 'The detailed VI quality field is missing or outside its valid range.';
    } else {
      const modlandQuality = input.viQuality & 0b11;
      const usefulness = (input.viQuality >> 2) & 0b1111;
      const aerosol = (input.viQuality >> 6) & 0b11;
      const adjacentCloud = (input.viQuality >> 8) & 1;
      const mixedCloud = (input.viQuality >> 10) & 1;
      const landWater = (input.viQuality >> 11) & 0b111;
      const possibleSnow = (input.viQuality >> 14) & 1;
      const possibleShadow = (input.viQuality >> 15) & 1;
      const checks = [
        modlandQuality === input.pixelReliability ? null : 'summary QA does not match the pixel reliability rank',
        usefulness <= MAX_USEFULNESS_RANK ? null : `VI usefulness ${usefulness} exceeds the accepted maximum ${MAX_USEFULNESS_RANK}`,
        aerosol < 3 ? null : 'high aerosol quantity',
        adjacentCloud === 0 ? null : 'adjacent cloud detected',
        mixedCloud === 0 ? null : 'mixed cloud detected',
        landWater === 1 ? null : 'pixel is not classified as land',
        possibleSnow === 0 ? null : 'possible snow or ice',
        possibleShadow === 0 ? null : 'possible shadow',
      ];
      const failedCheck = checks.find((check): check is string => check !== null);
      if (failedCheck) {
        quality = input.pixelReliability === 1 ? 'marginal' : 'invalid';
        qualityReason = `Detailed VI quality screen failed: ${failedCheck}.`;
      } else if (input.pixelReliability === 0) {
        quality = 'good';
        qualityReason = 'Product reliability rank 0 with passing detailed VI quality checks.';
      } else {
        quality = 'screened-marginal';
        qualityReason = 'Product reliability rank 1 retained after detailed VI quality checks; flagged as marginal.';
      }
    }
  } else if (input.pixelReliability === 2) {
    quality = 'snow';
    qualityReason = 'Product reliability rank 2 is snow or ice; excluded from derived indicators.';
  } else if (input.pixelReliability === 3) {
    quality = 'cloud';
    qualityReason = 'Product reliability rank 3 is cloudy; excluded from derived indicators.';
  } else {
    quality = 'invalid';
    qualityReason = 'The product reliability rank is outside its documented range.';
  }

  const qualityAccepted = quality === 'good' || quality === 'screened-marginal';
  return {
    date: input.date,
    ndviRaw: input.ndviRaw,
    ndviScaled,
    ndvi: qualityAccepted ? ndviScaled : null,
    pixelReliability: input.pixelReliability,
    viQuality: input.viQuality,
    quality,
    qualityAccepted,
    qualityReason,
  };
}

/** Monthly means group the product's actual composite dates; empty months are never imputed. */
export function aggregateMonthlyVegetation(observations: VegetationObservation[]): MonthlyVegetationAggregate[] {
  const groups = new Map<string, VegetationObservation[]>();
  for (const observation of observations) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(observation.date)) continue;
    const month = observation.date.slice(0, 7);
    const group = groups.get(month) ?? [];
    group.push(observation);
    groups.set(month, group);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, rows]) => {
      const accepted = rows.flatMap((row) => row.ndvi === null ? [] : [row.ndvi]);
      return {
        month,
        meanNdvi: accepted.length === 0 ? null : accepted.reduce((sum, value) => sum + value, 0) / accepted.length,
        acceptedObservations: accepted.length,
        rejectedObservations: rows.length - accepted.length,
      };
    });
}

/** Baseline values must already be filtered to the same seasonal composite window. */
export function calculateSeasonalIndicators(current: number | null, baselineValues: number[]): SeasonalVegetationIndicators {
  const baseline = baselineValues.filter((value) => Number.isFinite(value) && value >= -1 && value <= 1);
  const baselineSamples = baseline.length;
  const validCurrent = current !== null && Number.isFinite(current) && current >= -1 && current <= 1;
  if (!validCurrent) {
    return {
      anomaly: null,
      vci: null,
      baselineSamples,
      anomalyStatus: 'invalid-current',
      vciStatus: 'invalid-current',
    };
  }

  const anomalyStatus = baselineSamples >= MIN_ANOMALY_SAMPLES ? 'available' : 'insufficient-baseline';
  const anomaly = anomalyStatus === 'available'
    ? current - baseline.reduce((sum, value) => sum + value, 0) / baselineSamples
    : null;

  if (baselineSamples < MIN_VCI_SAMPLES) {
    return { anomaly, vci: null, baselineSamples, anomalyStatus, vciStatus: 'insufficient-baseline' };
  }

  const min = baseline.reduce((value, sample) => Math.min(value, sample), Number.POSITIVE_INFINITY);
  const max = baseline.reduce((value, sample) => Math.max(value, sample), Number.NEGATIVE_INFINITY);
  if (max === min) {
    return { anomaly, vci: null, baselineSamples, anomalyStatus, vciStatus: 'constant-baseline' };
  }

  return {
    anomaly,
    vci: ((current - min) / (max - min)) * 100,
    baselineSamples,
    anomalyStatus,
    vciStatus: 'available',
  };
}
