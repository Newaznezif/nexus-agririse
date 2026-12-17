import polygonClipping, { type MultiPolygon, type Polygon, type Ring } from 'polygon-clipping';

import { decodeModisObservation, type VegetationQuality } from './vegetationMath';

export type GeoPosition = [number, number];

export type VegetationAreaGeometry =
  | { type: 'Polygon'; coordinates: GeoPosition[][] }
  | { type: 'MultiPolygon'; coordinates: GeoPosition[][][] };

export interface PreparedVegetationArea {
  geometry: MultiPolygon;
  areaM2: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface ModisGridLayout {
  xllcorner: number;
  yllcorner: number;
  rows: number;
  columns: number;
  cellSizeMeters: number;
}

export interface ModisRasterGrid extends ModisGridLayout {
  date: string;
  ndviRaw: number[];
  pixelReliability: number[];
  viQuality: number[];
}

export interface SpatialPixel {
  index: number;
  intersectionAreaM2: number;
  center: GeoPosition;
  intersections: GeoPosition[][][];
}

export interface VegetationAreaMask {
  pixels: SpatialPixel[];
  boundaryAreaM2: number;
  rasterCoveredAreaM2: number;
  gridCoveragePercent: number;
  layout: ModisGridLayout;
}

export type AreaAggregateStatus =
  | 'available'
  | 'incomplete-grid-coverage'
  | 'insufficient-valid-pixels'
  | 'insufficient-valid-coverage'
  | 'grid-mismatch';

export interface VegetationAreaAggregate {
  date: string;
  status: AreaAggregateStatus;
  meanNdvi: number | null;
  medianNdvi: number | null;
  intersectingPixelCount: number;
  validPixelCount: number;
  validAreaM2: number;
  boundaryAreaM2: number;
  gridCoveragePercent: number;
  validCoveragePercent: number;
  qualityCounts: Record<VegetationQuality, number>;
}

export interface DisplayVegetationPixel {
  intersections: GeoPosition[][][];
  ndvi: number | null;
  quality: VegetationQuality;
  intersectionAreaFraction: number;
}

export interface MonthlyAreaVegetationAggregate {
  month: string;
  meanNdvi: number | null;
  acceptedComposites: number;
  rejectedComposites: number;
}

const SINUSOIDAL_RADIUS_METERS = 6_371_007.181;
const MAX_SOURCE_VERTICES = 4_000;
const MAX_DENSIFIED_VERTICES = 40_000;
export const MAX_AREA_GRID_PIXELS = 30_000;
export const MIN_VALID_AREA_COVERAGE_PERCENT = 70;
export const MIN_VALID_PIXEL_COUNT = 9;
export const MIN_GRID_AREA_COVERAGE_PERCENT = 98;
export const MAX_DISPLAY_PIXELS = 2_000;
const ESTIMATED_MODIS_CELL_SIZE_METERS = 230;

const QUALITY_VALUES: VegetationQuality[] = [
  'good',
  'screened-marginal',
  'marginal',
  'snow',
  'cloud',
  'not-processed',
  'invalid',
  'unknown',
];

function isPosition(value: unknown): value is GeoPosition {
  return Array.isArray(value)
    && value.length >= 2
    && typeof value[0] === 'number'
    && Number.isFinite(value[0])
    && typeof value[1] === 'number'
    && Number.isFinite(value[1]);
}

function normalizeRing(value: unknown): GeoPosition[] | null {
  if (!Array.isArray(value) || value.length < 4) return null;
  const ring: GeoPosition[] = [];
  for (const rawPosition of value) {
    if (!isPosition(rawPosition)) return null;
    ring.push([rawPosition[0], rawPosition[1]]);
  }
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) return null;
  return ring;
}

function signedRingArea(ring: Ring): number {
  let twiceArea = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const [x0, y0] = ring[index];
    const [x1, y1] = ring[index + 1];
    twiceArea += x0 * y1 - x1 * y0;
  }
  return twiceArea / 2;
}

function cross(a: GeoPosition, b: GeoPosition, c: GeoPosition): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function onSegment(a: GeoPosition, b: GeoPosition, point: GeoPosition): boolean {
  return Math.abs(cross(a, b, point)) <= 1e-12
    && point[0] >= Math.min(a[0], b[0]) - 1e-12
    && point[0] <= Math.max(a[0], b[0]) + 1e-12
    && point[1] >= Math.min(a[1], b[1]) - 1e-12
    && point[1] <= Math.max(a[1], b[1]) + 1e-12;
}

function segmentsIntersect(a: GeoPosition, b: GeoPosition, c: GeoPosition, d: GeoPosition): boolean {
  if (
    Math.max(a[0], b[0]) < Math.min(c[0], d[0]) - 1e-12
    || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) - 1e-12
    || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) - 1e-12
    || Math.max(c[1], d[1]) < Math.min(a[1], b[1]) - 1e-12
  ) return false;
  const abC = cross(a, b, c);
  const abD = cross(a, b, d);
  const cdA = cross(c, d, a);
  const cdB = cross(c, d, b);
  if (((abC > 1e-12 && abD < -1e-12) || (abC < -1e-12 && abD > 1e-12))
    && ((cdA > 1e-12 && cdB < -1e-12) || (cdA < -1e-12 && cdB > 1e-12))) return true;
  return (Math.abs(abC) <= 1e-12 && onSegment(a, b, c))
    || (Math.abs(abD) <= 1e-12 && onSegment(a, b, d))
    || (Math.abs(cdA) <= 1e-12 && onSegment(c, d, a))
    || (Math.abs(cdB) <= 1e-12 && onSegment(c, d, b));
}

function ringSelfIntersects(ring: GeoPosition[]): boolean {
  const lastEdge = ring.length - 2;
  for (let first = 0; first <= lastEdge; first += 1) {
    for (let second = first + 2; second <= lastEdge; second += 1) {
      if (first === 0 && second === lastEdge) continue;
      if (segmentsIntersect(ring[first], ring[first + 1], ring[second], ring[second + 1])) return true;
    }
  }
  return false;
}

function ringsIntersect(left: GeoPosition[], right: GeoPosition[]): boolean {
  for (let leftIndex = 0; leftIndex < left.length - 1; leftIndex += 1) {
    for (let rightIndex = 0; rightIndex < right.length - 1; rightIndex += 1) {
      if (segmentsIntersect(left[leftIndex], left[leftIndex + 1], right[rightIndex], right[rightIndex + 1])) return true;
    }
  }
  return false;
}

function pointInRing(point: GeoPosition, ring: Ring): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[previous];
    const crosses = (y1 > point[1]) !== (y2 > point[1])
      && point[0] < ((x2 - x1) * (point[1] - y1)) / (y2 - y1) + x1;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Accept only closed Polygon/MultiPolygon GeoJSON wholly inside Ethiopia. */
export function validateVegetationAreaGeometry(value: unknown):
  | { ok: true; geometry: VegetationAreaGeometry; sourceVertexCount: number }
  | { ok: false; message: string } {
  if (!value || typeof value !== 'object') return { ok: false, message: 'Provide a GeoJSON Polygon, MultiPolygon, or polygon Feature.' };
  const raw = value as { type?: unknown; coordinates?: unknown; geometry?: unknown };
  const candidate = raw.type === 'Feature' ? raw.geometry : value;
  if (!candidate || typeof candidate !== 'object') return { ok: false, message: 'The GeoJSON Feature has no geometry.' };
  const geometry = candidate as { type?: unknown; coordinates?: unknown };
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') {
    return { ok: false, message: 'Only Polygon and MultiPolygon geometries are supported.' };
  }

  const sourcePolygons: unknown[] = geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
  if (sourcePolygons.length === 0 || sourcePolygons.length > 100) {
    return { ok: false, message: 'The geometry must contain between 1 and 100 polygon parts.' };
  }

  let sourceVertexCount = 0;
  let minLongitude = 180;
  let maxLongitude = -180;
  let minLatitude = 90;
  let maxLatitude = -90;
  const polygons: GeoPosition[][][] = [];

  for (const sourcePolygon of sourcePolygons) {
    if (!Array.isArray(sourcePolygon) || sourcePolygon.length === 0 || sourcePolygon.length > 100) {
      return { ok: false, message: 'Each polygon needs an exterior ring and may contain at most 99 interior rings.' };
    }
    const polygon: GeoPosition[][] = [];
    for (const sourceRing of sourcePolygon) {
      const ring = normalizeRing(sourceRing);
      if (!ring) return { ok: false, message: 'Every ring must contain at least four finite coordinates and be closed.' };
      sourceVertexCount += ring.length;
      if (sourceVertexCount > MAX_SOURCE_VERTICES) {
        return { ok: false, message: `The geometry exceeds the ${MAX_SOURCE_VERTICES.toLocaleString()}-vertex processing limit.` };
      }
      if (ringSelfIntersects(ring)) return { ok: false, message: 'Polygon rings must not self-intersect.' };
      for (const [longitude, latitude] of ring) {
        if (longitude < 32.9 || longitude > 48.1 || latitude < 3.3 || latitude > 15.1) {
          return { ok: false, message: 'All geometry coordinates must be within the published Ethiopia extent.' };
        }
        minLongitude = Math.min(minLongitude, longitude);
        maxLongitude = Math.max(maxLongitude, longitude);
        minLatitude = Math.min(minLatitude, latitude);
        maxLatitude = Math.max(maxLatitude, latitude);
      }
      if (Math.abs(signedRingArea(ring)) < 1e-12) {
        return { ok: false, message: 'Polygon rings must enclose a non-zero area.' };
      }
      polygon.push(ring);
    }
    for (let holeIndex = 1; holeIndex < polygon.length; holeIndex += 1) {
      if (!pointInRing(polygon[holeIndex][0], polygon[0])) {
        return { ok: false, message: 'Each interior ring must be inside its polygon exterior.' };
      }
      if (ringsIntersect(polygon[0], polygon[holeIndex])) {
        return { ok: false, message: 'Interior rings must not intersect their polygon exterior.' };
      }
      for (let previousHole = 1; previousHole < holeIndex; previousHole += 1) {
        if (
          ringsIntersect(polygon[previousHole], polygon[holeIndex])
          || pointInRing(polygon[holeIndex][0], polygon[previousHole])
          || pointInRing(polygon[previousHole][0], polygon[holeIndex])
        ) return { ok: false, message: 'Interior rings must not overlap or nest.' };
      }
    }
    polygons.push(polygon);
  }

  if (maxLongitude - minLongitude > 15 || maxLatitude - minLatitude > 12) {
    return { ok: false, message: 'The geometry extent is too broad for a bounded MODIS subset request.' };
  }

  return {
    ok: true,
    geometry: geometry.type === 'Polygon'
      ? { type: 'Polygon', coordinates: polygons[0] }
      : { type: 'MultiPolygon', coordinates: polygons },
    sourceVertexCount,
  };
}

function sinusoidal(longitude: number, latitude: number): GeoPosition {
  const latitudeRadians = (latitude * Math.PI) / 180;
  return [
    SINUSOIDAL_RADIUS_METERS * (longitude * Math.PI / 180) * Math.cos(latitudeRadians),
    SINUSOIDAL_RADIUS_METERS * latitudeRadians,
  ];
}

function geographic(x: number, y: number): GeoPosition {
  const latitudeRadians = y / SINUSOIDAL_RADIUS_METERS;
  const latitude = (latitudeRadians * 180) / Math.PI;
  const cosine = Math.cos(latitudeRadians);
  const longitude = cosine === 0 ? 0 : (x / (SINUSOIDAL_RADIUS_METERS * cosine) * 180) / Math.PI;
  return [longitude, latitude];
}

function densifyRing(ring: GeoPosition[], totalCounter: { count: number }): Ring {
  const projected: Ring = [];
  for (let index = 0; index < ring.length - 1; index += 1) {
    const [lon0, lat0] = ring[index];
    const [lon1, lat1] = ring[index + 1];
    const midLatitude = ((lat0 + lat1) / 2 * Math.PI) / 180;
    const eastMeters = (lon1 - lon0) * 111_320 * Math.cos(midLatitude);
    const northMeters = (lat1 - lat0) * 111_320;
    const steps = Math.max(1, Math.ceil(Math.hypot(eastMeters, northMeters) / 1_000));
    for (let step = 0; step < steps; step += 1) {
      const fraction = step / steps;
      projected.push(sinusoidal(lon0 + (lon1 - lon0) * fraction, lat0 + (lat1 - lat0) * fraction));
      totalCounter.count += 1;
      if (totalCounter.count > MAX_DENSIFIED_VERTICES) {
        throw new Error(`The projected boundary exceeds the ${MAX_DENSIFIED_VERTICES.toLocaleString()}-vertex processing limit.`);
      }
    }
  }
  projected.push(projected[0]);
  return projected;
}

function multiPolygonArea(polygons: MultiPolygon): number {
  let area = 0;
  for (const polygon of polygons) {
    if (polygon.length === 0) continue;
    area += Math.abs(signedRingArea(polygon[0]));
    for (let index = 1; index < polygon.length; index += 1) {
      area -= Math.abs(signedRingArea(polygon[index]));
    }
  }
  return Math.max(0, area);
}

/** Project and densify WGS84 GeoJSON into MODIS sinusoidal metres. */
export function prepareVegetationArea(geometry: VegetationAreaGeometry):
  | { ok: true; area: PreparedVegetationArea }
  | { ok: false; message: string } {
  try {
    const sourcePolygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    const counter = { count: 0 };
    const projected: MultiPolygon = sourcePolygons.map((polygon) =>
      polygon.map((ring, ringIndex) => {
        const projectedRing = densifyRing(ring, counter);
        const area = signedRingArea(projectedRing);
        const shouldBeCounterClockwise = ringIndex === 0;
        return (shouldBeCounterClockwise ? area < 0 : area > 0) ? [...projectedRing].reverse() : projectedRing;
      }),
    );
    const merged = polygonClipping.union(projected);
    const areaM2 = multiPolygonArea(merged);
    if (areaM2 <= 0 || merged.length === 0) return { ok: false, message: 'The geometry has no measurable area after projection.' };

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const polygon of merged) {
      for (const ring of polygon) {
        for (const [x, y] of ring) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
      }
    }
    return { ok: true, area: { geometry: merged, areaM2, bbox: { minX, minY, maxX, maxY } } };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'The geometry could not be normalized.',
    };
  }
}

export function mergePreparedVegetationAreas(
  areas: PreparedVegetationArea[],
): { ok: true; area: PreparedVegetationArea } | { ok: false; message: string } {
  if (areas.length === 0) return { ok: false, message: 'At least one valid boundary is required.' };
  try {
    const merged = polygonClipping.union(areas[0].geometry, ...areas.slice(1).map((area) => area.geometry));
    const areaM2 = multiPolygonArea(merged);
    if (merged.length === 0 || areaM2 <= 0) return { ok: false, message: 'The boundary collection has no measurable area.' };
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const polygon of merged) {
      for (const ring of polygon) {
        for (const [x, y] of ring) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
      }
    }
    return { ok: true, area: { geometry: merged, areaM2, bbox: { minX, minY, maxX, maxY } } };
  } catch {
    return { ok: false, message: 'The boundary collection could not be combined.' };
  }
}

export function isVegetationAreaContainedBy(
  area: PreparedVegetationArea,
  container: PreparedVegetationArea,
): { ok: true; contained: boolean; outsideAreaM2: number } | { ok: false; message: string } {
  try {
    const outsideAreaM2 = multiPolygonArea(polygonClipping.difference(area.geometry, container.geometry));
    return {
      ok: true,
      contained: outsideAreaM2 <= Math.max(1, area.areaM2 * 0.0001),
      outsideAreaM2,
    };
  } catch {
    return { ok: false, message: 'The project geometry could not be checked against the Ethiopia boundary.' };
  }
}

export function getVegetationAreaSubsetPlan(area: PreparedVegetationArea):
  | { ok: true; center: GeoPosition; aboveBelowKm: number; leftRightKm: number; estimatedPixels: number }
  | { ok: false; message: string } {
  const aboveBelowKm = Math.max(1, Math.ceil((area.bbox.maxY - area.bbox.minY) / 2_000 + 1));
  const leftRightKm = Math.max(1, Math.ceil((area.bbox.maxX - area.bbox.minX) / 2_000 + 1));
  if (aboveBelowKm > 100 || leftRightKm > 100) {
    return { ok: false, message: 'The area exceeds ORNL DAAC’s 100 km subset-radius limit; it would need tiled processing.' };
  }

  const estimatedRows = Math.ceil((2 * aboveBelowKm * 1_000) / ESTIMATED_MODIS_CELL_SIZE_METERS) + 2;
  const estimatedColumns = Math.ceil((2 * leftRightKm * 1_000) / ESTIMATED_MODIS_CELL_SIZE_METERS) + 2;
  const estimatedPixels = estimatedRows * estimatedColumns;
  if (estimatedPixels > MAX_AREA_GRID_PIXELS) {
    return {
      ok: false,
      message: `This boundary needs about ${estimatedPixels.toLocaleString()} MODIS pixels in one subset, above the ${MAX_AREA_GRID_PIXELS.toLocaleString()}-pixel request budget. Tiled aggregation is not enabled.`,
    };
  }

  const centerX = (area.bbox.minX + area.bbox.maxX) / 2;
  const centerY = (area.bbox.minY + area.bbox.maxY) / 2;
  const center = geographic(centerX, centerY);
  return { ok: true, center, aboveBelowKm, leftRightKm, estimatedPixels };
}

function sameLayout(left: ModisGridLayout, right: ModisGridLayout): boolean {
  return left.rows === right.rows
    && left.columns === right.columns
    && left.xllcorner === right.xllcorner
    && left.yllcorner === right.yllcorner
    && left.cellSizeMeters === right.cellSizeMeters;
}

export function buildVegetationAreaMask(
  area: PreparedVegetationArea,
  layout: ModisGridLayout,
): { ok: true; mask: VegetationAreaMask } | { ok: false; message: string } {
  if (
    !Number.isInteger(layout.rows) || !Number.isInteger(layout.columns)
    || layout.rows < 1 || layout.columns < 1
    || layout.rows * layout.columns > MAX_AREA_GRID_PIXELS
    || !Number.isFinite(layout.xllcorner) || !Number.isFinite(layout.yllcorner)
    || !Number.isFinite(layout.cellSizeMeters) || layout.cellSizeMeters <= 0
  ) return { ok: false, message: 'The MODIS raster grid has invalid dimensions or exceeds the pixel budget.' };

  const pixels: SpatialPixel[] = [];
  const cellSize = layout.cellSizeMeters;
  let rasterCoveredAreaM2 = 0;

  for (let row = 0; row < layout.rows; row += 1) {
    const y0 = layout.yllcorner + (layout.rows - row - 1) * cellSize;
    const y1 = y0 + cellSize;
    if (y1 < area.bbox.minY || y0 > area.bbox.maxY) continue;
    for (let column = 0; column < layout.columns; column += 1) {
      const x0 = layout.xllcorner + column * cellSize;
      const x1 = x0 + cellSize;
      if (x1 < area.bbox.minX || x0 > area.bbox.maxX) continue;

      const cell: Polygon = [[
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, y0],
      ]];
      let overlap: MultiPolygon;
      try {
        overlap = polygonClipping.intersection(area.geometry, cell);
      } catch {
        return { ok: false, message: 'The boundary could not be intersected with MODIS pixel footprints.' };
      }
      let overlapArea = multiPolygonArea(overlap);
      if (overlapArea <= 1e-4) continue;

      overlapArea = Math.min(overlapArea, cellSize * cellSize);
      rasterCoveredAreaM2 += overlapArea;
      const centerX = (x0 + x1) / 2;
      const centerY = (y0 + y1) / 2;
      pixels.push({
        index: row * layout.columns + column,
        intersectionAreaM2: overlapArea,
        center: geographic(centerX, centerY),
        intersections: overlap.map((polygon) => polygon.map((ring) => ring.map(([x, y]) => geographic(x, y)))),
      });
    }
  }

  const gridCoveragePercent = (rasterCoveredAreaM2 / area.areaM2) * 100;
  if (pixels.length === 0 || !Number.isFinite(gridCoveragePercent)) {
    return { ok: false, message: 'The requested raster window does not intersect the boundary.' };
  }

  return {
    ok: true,
    mask: {
      pixels,
      boundaryAreaM2: area.areaM2,
      rasterCoveredAreaM2,
      gridCoveragePercent: Math.min(100, gridCoveragePercent),
      layout,
    },
  };
}

export function aggregateVegetationAreaGrid(
  mask: VegetationAreaMask,
  grid: ModisRasterGrid,
): VegetationAreaAggregate {
  const layout: ModisGridLayout = {
    xllcorner: grid.xllcorner,
    yllcorner: grid.yllcorner,
    rows: grid.rows,
    columns: grid.columns,
    cellSizeMeters: grid.cellSizeMeters,
  };
  const qualityCounts = Object.fromEntries(QUALITY_VALUES.map((quality) => [quality, 0])) as Record<VegetationQuality, number>;
  if (!sameLayout(mask.layout, layout)) {
    return {
      date: grid.date,
      status: 'grid-mismatch',
      meanNdvi: null,
      medianNdvi: null,
      intersectingPixelCount: mask.pixels.length,
      validPixelCount: 0,
      validAreaM2: 0,
      boundaryAreaM2: mask.boundaryAreaM2,
      gridCoveragePercent: 0,
      validCoveragePercent: 0,
      qualityCounts,
    };
  }

  const accepted: { ndvi: number; areaM2: number }[] = [];
  let validAreaM2 = 0;
  for (const pixel of mask.pixels) {
    const observation = decodeModisObservation({
      date: grid.date,
      ndviRaw: grid.ndviRaw[pixel.index] ?? null,
      pixelReliability: grid.pixelReliability[pixel.index] ?? null,
      viQuality: grid.viQuality[pixel.index] ?? null,
    });
    qualityCounts[observation.quality] += 1;
    if (!observation.qualityAccepted || observation.ndvi === null) continue;
    accepted.push({ ndvi: observation.ndvi, areaM2: pixel.intersectionAreaM2 });
    validAreaM2 += pixel.intersectionAreaM2;
  }

  const validCoveragePercent = (validAreaM2 / mask.boundaryAreaM2) * 100;
  let status: AreaAggregateStatus = 'available';
  if (mask.gridCoveragePercent < MIN_GRID_AREA_COVERAGE_PERCENT) status = 'incomplete-grid-coverage';
  else if (accepted.length < MIN_VALID_PIXEL_COUNT) status = 'insufficient-valid-pixels';
  else if (validCoveragePercent < MIN_VALID_AREA_COVERAGE_PERCENT) status = 'insufficient-valid-coverage';

  let meanNdvi: number | null = null;
  let medianNdvi: number | null = null;
  if (status === 'available' && validAreaM2 > 0) {
    meanNdvi = accepted.reduce((sum, item) => sum + item.ndvi * item.areaM2, 0) / validAreaM2;
    const sorted = [...accepted].sort((a, b) => a.ndvi - b.ndvi);
    let accumulatedArea = 0;
    for (const item of sorted) {
      accumulatedArea += item.areaM2;
      if (accumulatedArea >= validAreaM2 / 2) {
        medianNdvi = item.ndvi;
        break;
      }
    }
  }

  return {
    date: grid.date,
    status,
    meanNdvi,
    medianNdvi,
    intersectingPixelCount: mask.pixels.length,
    validPixelCount: accepted.length,
    validAreaM2,
    boundaryAreaM2: mask.boundaryAreaM2,
    gridCoveragePercent: Math.min(100, mask.gridCoveragePercent),
    validCoveragePercent: Math.min(100, validCoveragePercent),
    qualityCounts,
  };
}

export function sampleVegetationAreaPixels(
  mask: VegetationAreaMask,
  grid: ModisRasterGrid,
): { cells: DisplayVegetationPixel[]; sampled: boolean } {
  if (!sameLayout(mask.layout, grid)) return { cells: [], sampled: false };
  const stride = Math.max(1, Math.ceil(mask.pixels.length / MAX_DISPLAY_PIXELS));
  const cells: DisplayVegetationPixel[] = [];
  for (let index = 0; index < mask.pixels.length; index += stride) {
    const pixel = mask.pixels[index];
    const observation = decodeModisObservation({
      date: grid.date,
      ndviRaw: grid.ndviRaw[pixel.index] ?? null,
      pixelReliability: grid.pixelReliability[pixel.index] ?? null,
      viQuality: grid.viQuality[pixel.index] ?? null,
    });
    cells.push({
      intersections: pixel.intersections,
      ndvi: observation.ndvi,
      quality: observation.quality,
      intersectionAreaFraction: pixel.intersectionAreaM2 / (grid.cellSizeMeters * grid.cellSizeMeters),
    });
  }
  return { cells, sampled: stride > 1 };
}

export function layoutsEqual(left: ModisGridLayout, right: ModisGridLayout): boolean {
  return sameLayout(left, right);
}

/** Group actual composite dates; a rejected month stays null rather than receiving an imputed value. */
export function aggregateMonthlyAreaObservations(
  rows: { date: string; aggregate: VegetationAreaAggregate | null }[],
): MonthlyAreaVegetationAggregate[] {
  const groups = new Map<string, { rows: VegetationAreaAggregate[]; rejected: number }>();
  for (const row of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue;
    const month = row.date.slice(0, 7);
    const group = groups.get(month) ?? { rows: [], rejected: 0 };
    if (row.aggregate?.status === 'available' && row.aggregate.meanNdvi !== null) group.rows.push(row.aggregate);
    else group.rejected += 1;
    groups.set(month, group);
  }
  return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([month, group]) => {
    const validAreaM2 = group.rows.reduce((sum, item) => sum + item.validAreaM2, 0);
    const weightedNdvi = group.rows.reduce((sum, item) => sum + (item.meanNdvi ?? 0) * item.validAreaM2, 0);
    return {
      month,
      meanNdvi: validAreaM2 > 0 ? weightedNdvi / validAreaM2 : null,
      acceptedComposites: group.rows.length,
      rejectedComposites: group.rejected,
    };
  });
}
