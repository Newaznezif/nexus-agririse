import { cachedFetch, type FetchOutcome } from './cache';
import { httpJson } from './http';
import { ETHIOPIA_ADM1_BOUNDARIES, ETHIOPIA_ADM1_NAMES } from './vegetationAreas';
import {
  mergePreparedVegetationAreas,
  prepareVegetationArea,
  validateVegetationAreaGeometry,
  type PreparedVegetationArea,
  type VegetationAreaGeometry,
} from './vegetationSpatialMath';

const CACHE_SECONDS = 30 * 24 * 60 * 60;
let preparedCountryArea: PreparedVegetationArea | null = null;
let preparingCountryArea: Promise<FetchOutcome<PreparedVegetationArea>> | null = null;

export interface EthiopiaAdm1Boundary {
  name: string;
  shapeId: string;
  geometry: VegetationAreaGeometry;
}

function parseBoundaries(value: unknown): EthiopiaAdm1Boundary[] | null {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { features?: unknown }).features)) return null;
  const features = (value as { features: unknown[] }).features;
  if (features.length !== ETHIOPIA_ADM1_NAMES.length) return null;

  const boundaries: EthiopiaAdm1Boundary[] = [];
  for (const rawFeature of features) {
    if (!rawFeature || typeof rawFeature !== 'object') return null;
    const feature = rawFeature as {
      properties?: { shapeName?: unknown; shapeID?: unknown };
      geometry?: unknown;
    };
    const name = feature.properties?.shapeName;
    const shapeId = feature.properties?.shapeID;
    if (typeof name !== 'string' || typeof shapeId !== 'string') return null;
    const validated = validateVegetationAreaGeometry(feature.geometry);
    if (!validated.ok) return null;
    boundaries.push({ name, shapeId, geometry: validated.geometry });
  }

  const expected = new Set<string>(ETHIOPIA_ADM1_NAMES);
  if (
    new Set(boundaries.map((boundary) => boundary.name)).size !== expected.size
    || boundaries.some((boundary) => !expected.has(boundary.name))
    || new Set(boundaries.map((boundary) => boundary.shapeId)).size !== boundaries.length
  ) return null;
  return boundaries;
}

export async function getEthiopiaAdm1Boundaries(): Promise<FetchOutcome<EthiopiaAdm1Boundary[]>> {
  const result = await cachedFetch(`vegetation:geoboundaries:ETH:ADM1:${ETHIOPIA_ADM1_BOUNDARIES.revision}`, CACHE_SECONDS, async () => {
    const response = await httpJson(ETHIOPIA_ADM1_BOUNDARIES.url, {
      timeoutMs: 20_000,
      retries: 1,
      maxBytes: 2 * 1024 * 1024,
    });
    if (!response.ok) return response;
    const boundaries = parseBoundaries(response.json);
    return boundaries
      ? { ok: true, value: boundaries }
      : { ok: false, error: { code: 'parse_failed', message: 'Pinned geoBoundaries ADM1 file did not match the expected 11-region geometry set.' } };
  });
  return result.value;
}

export async function getEthiopiaAdm1CountryArea(): Promise<FetchOutcome<PreparedVegetationArea>> {
  if (preparedCountryArea) return { ok: true, value: preparedCountryArea };
  if (preparingCountryArea) return preparingCountryArea;
  preparingCountryArea = (async () => {
    const boundaries = await getEthiopiaAdm1Boundaries();
    if (!boundaries.ok) return boundaries;
    const prepared = boundaries.value.map((boundary) => prepareVegetationArea(boundary.geometry));
    const invalid = prepared.find((result) => !result.ok);
    if (invalid && !invalid.ok) {
      return { ok: false, error: { code: 'parse_failed', message: 'A pinned ADM1 boundary could not be projected for the Ethiopia containment check.' } };
    }
    const merged = mergePreparedVegetationAreas(prepared.flatMap((result) => result.ok ? [result.area] : []));
    if (!merged.ok) return { ok: false, error: { code: 'parse_failed', message: merged.message } };
    preparedCountryArea = merged.area;
    return { ok: true, value: merged.area };
  })();
  try {
    return await preparingCountryArea;
  } finally {
    preparingCountryArea = null;
  }
}
