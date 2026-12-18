import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const modulePath = fileURLToPath(new URL('../lib/data/vegetationSpatialMath.ts', import.meta.url));
require.extensions['.ts'] = (loaded, filename) => {
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  loaded._compile(compiled.outputText, filename);
};
const loaded = require(modulePath);
const {
  aggregateVegetationAreaGrid,
  aggregateMonthlyAreaObservations,
  buildVegetationAreaMask,
  getVegetationAreaSubsetPlan,
  isVegetationAreaContainedBy,
  mergePreparedVegetationAreas,
  prepareVegetationArea,
  sampleVegetationAreaPixels,
  validateVegetationAreaGeometry,
} = loaded;

const RADIUS = 6_371_007.181;
const BASE_LATITUDE = 9 * Math.PI / 180;
const BASE = {
  x: RADIUS * (38 * Math.PI / 180) * Math.cos(BASE_LATITUDE),
  y: RADIUS * BASE_LATITUDE,
};
const assertClose = (actual, expected, tolerance = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} was not within ${tolerance} of ${expected}`);

function geographic(x, y) {
  const latitudeRadians = y / RADIUS;
  return [
    (x / (RADIUS * Math.cos(latitudeRadians)) * 180) / Math.PI,
    (latitudeRadians * 180) / Math.PI,
  ];
}

function rectangle(x0, y0, x1, y1) {
  return [
    geographic(BASE.x + x0, BASE.y + y0),
    geographic(BASE.x + x1, BASE.y + y0),
    geographic(BASE.x + x1, BASE.y + y1),
    geographic(BASE.x + x0, BASE.y + y1),
    geographic(BASE.x + x0, BASE.y + y0),
  ];
}

function makeArea(coordinates, type = 'Polygon') {
  const validated = validateVegetationAreaGeometry({ type, coordinates });
  assert.equal(validated.ok, true, validated.message);
  const prepared = prepareVegetationArea(validated.geometry);
  assert.equal(prepared.ok, true, prepared.message);
  return prepared.area;
}

function raster({ rows, columns, xllcorner = 1_000, yllcorner = 1_000, cellSizeMeters = 1_000, date = '2026-06-10', values, reliability, quality }) {
  const count = rows * columns;
  return {
    rows,
    columns,
    xllcorner: BASE.x + xllcorner,
    yllcorner: BASE.y + yllcorner,
    cellSizeMeters,
    date,
    ndviRaw: values ?? Array(count).fill(5_000),
    pixelReliability: reliability ?? Array(count).fill(0),
    viQuality: quality ?? Array(count).fill(2_052),
  };
}

function maskFor(area, grid) {
  const result = buildVegetationAreaMask(area, grid);
  assert.equal(result.ok, true, result.message);
  return result.mask;
}

test('validates closed Ethiopia Polygon and Feature geometry and rejects broad or malformed shapes', () => {
  const polygon = { type: 'Polygon', coordinates: [rectangle(1_000, 1_000, 3_000, 3_000)] };
  assert.equal(validateVegetationAreaGeometry(polygon).ok, true);
  assert.equal(validateVegetationAreaGeometry({ type: 'Feature', geometry: polygon }).ok, true);
  assert.match(validateVegetationAreaGeometry({
    type: 'Polygon',
    coordinates: [[[36, 8], [37, 8], [37, 9], [36, 9]]],
  }).message, /closed/);
  const tooBroad = validateVegetationAreaGeometry({
    type: 'Polygon',
    coordinates: [[[35, 5], [40, 5], [40, 6], [35, 6], [35, 5]]],
  });
  assert.equal(tooBroad.ok, true);
  const prepared = prepareVegetationArea(tooBroad.geometry);
  assert.equal(prepared.ok, true);
  assert.match(getVegetationAreaSubsetPlan(prepared.area).message, /100 km/);
  assert.equal(validateVegetationAreaGeometry({
    type: 'Polygon',
    coordinates: [[[36, 8], [37, 8], [37, 9], [36, 9], [36, 8]]],
  }).ok, true);
  assert.match(validateVegetationAreaGeometry({
    type: 'Polygon',
    coordinates: [[[36, 8], [38, 10], [36, 10], [37.5, 8], [36, 8]]],
  }).message, /self-intersect/);
  assert.match(validateVegetationAreaGeometry({
    type: 'Polygon',
    coordinates: [[[30, 8], [31, 8], [31, 9], [30, 9], [30, 8]]],
  }).message, /within/);
  const repeatedRing = Array.from({ length: 1_001 }, () => [[38, 8], [39, 8], [39, 9], [38, 8]]).flat();
  assert.match(validateVegetationAreaGeometry({
    type: 'Polygon',
    coordinates: [repeatedRing],
  }).message, /vertex processing limit/);
});

test('intersects actual pixel footprints and withholds statistics for too few pixels', () => {
  const area = makeArea([rectangle(1_000, 1_000, 3_000, 3_000)]);
  const grid = raster({ rows: 2, columns: 2, values: [2_000, 4_000, 6_000, 8_000] });
  const mask = maskFor(area, grid);
  const result = aggregateVegetationAreaGrid(mask, grid);

  assert.equal(mask.pixels.length, 4);
  assertClose(mask.gridCoveragePercent, 100, 0.01);
  assert.equal(result.status, 'insufficient-valid-pixels');
  assert.equal(result.meanNdvi, null);
});

test('calculates area-weighted mean and median for valid observations', () => {
  const area = makeArea([rectangle(1_000, 1_000, 5_000, 5_000)]);
  const grid = raster({
    rows: 4,
    columns: 4,
    values: [2_000, 3_000, 4_000, 5_000, 3_000, 4_000, 5_000, 6_000, 4_000, 5_000, 6_000, 7_000, 5_000, 6_000, 7_000, 8_000],
  });
  const result = aggregateVegetationAreaGrid(maskFor(area, grid), grid);
  assert.equal(result.status, 'available');
  assert.equal(result.validPixelCount, 16);
  assertClose(result.meanNdvi, 0.5, 0.0001);
  assertClose(result.medianNdvi, 0.5, 0.0001);

  const partialArea = makeArea([rectangle(1_000, 1_000, 4_500, 4_500)]);
  const weightedGrid = raster({
    rows: 4,
    columns: 4,
    values: Array.from({ length: 16 }, (_, index) => index === 5 || index === 15 ? 8_000 : 2_000),
  });
  const weighted = aggregateVegetationAreaGrid(maskFor(partialArea, weightedGrid), weightedGrid);
  assert.equal(weighted.status, 'available');
  assertClose(weighted.meanNdvi, (0.8 * 1.5 + 0.2 * 10.75) / 12.25, 0.0002);
  assertClose(weighted.medianNdvi, 0.2, 0.0002);
});

test('checks project polygons against the unioned administrative boundary', () => {
  const container = makeArea([rectangle(1_000, 1_000, 5_000, 5_000)]);
  const inside = makeArea([rectangle(2_000, 2_000, 4_000, 4_000)]);
  const outside = makeArea([rectangle(0, 1_000, 2_000, 2_000)]);
  const merged = mergePreparedVegetationAreas([container]);
  assert.equal(merged.ok, true);
  assert.equal(isVegetationAreaContainedBy(inside, merged.area).contained, true);
  assert.equal(isVegetationAreaContainedBy(outside, merged.area).contained, false);
});

test('monthly area summaries weight valid composites and leave rejected months null', () => {
  const rows = aggregateMonthlyAreaObservations([
    { date: '2026-06-10', aggregate: { status: 'available', meanNdvi: 0.25, validAreaM2: 3_000_000 } },
    { date: '2026-06-26', aggregate: { status: 'available', meanNdvi: 0.75, validAreaM2: 1_000_000 } },
    { date: '2026-07-12', aggregate: { status: 'insufficient-valid-coverage', meanNdvi: null, validAreaM2: 0 } },
    { date: '2026-08-01', aggregate: null },
  ]);
  assert.deepEqual(rows, [
    { month: '2026-06', meanNdvi: 0.375, acceptedComposites: 2, rejectedComposites: 0 },
    { month: '2026-07', meanNdvi: null, acceptedComposites: 0, rejectedComposites: 1 },
    { month: '2026-08', meanNdvi: null, acceptedComposites: 0, rejectedComposites: 1 },
  ]);
});

test('area statistics are withheld when valid pixel count or area coverage is insufficient', () => {
  const area = makeArea([rectangle(1_000, 1_000, 5_000, 5_000)]);
  const mostlyCloudy = raster({
    rows: 4,
    columns: 4,
    reliability: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 3, 3, 3, 3, 3, 3],
  });
  const insufficient = aggregateVegetationAreaGrid(maskFor(area, mostlyCloudy), mostlyCloudy);
  assert.equal(insufficient.status, 'insufficient-valid-coverage');
  assert.equal(insufficient.validPixelCount, 9);
  assertClose(insufficient.validCoveragePercent, 56.25, 0.1);
  assert.equal(insufficient.meanNdvi, null);
  assert.equal(insufficient.medianNdvi, null);
});

test('holes and missing-quality pixels reduce covered area without being replaced by zero', () => {
  const outer = rectangle(1_000, 1_000, 4_000, 4_000);
  const hole = rectangle(2_000, 2_000, 3_000, 3_000);
  const area = makeArea([outer, hole]);
  const grid = raster({ rows: 3, columns: 3, xllcorner: 1_000, yllcorner: 1_000 });
  const mask = maskFor(area, grid);
  assert.equal(mask.pixels.length, 9);
  assert.ok(mask.pixels.find((pixel) => pixel.index === 4).intersectionAreaM2 < 10);
  assertClose(mask.rasterCoveredAreaM2, 8_000_000, 2_000);

  const missing = raster({
    rows: 3,
    columns: 3,
    xllcorner: 1_000,
    yllcorner: 1_000,
    values: [5_000, -3_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000],
  });
  const result = aggregateVegetationAreaGrid(mask, missing);
  assert.equal(result.validPixelCount, 8);
  assertClose(result.validCoveragePercent, 87.5, 0.01);
  assert.equal(result.meanNdvi, null);
});

test('reports incomplete raster coverage and mismatched grid layouts explicitly', () => {
  const area = makeArea([rectangle(1_000, 1_000, 5_000, 5_000)]);
  const shortGrid = raster({ rows: 3, columns: 3 });
  const shortMask = maskFor(area, shortGrid);
  assert.ok(shortMask.gridCoveragePercent < 98);
  const incomplete = aggregateVegetationAreaGrid(shortMask, shortGrid);
  assert.equal(incomplete.status, 'incomplete-grid-coverage');
  assert.equal(incomplete.meanNdvi, null);

  const fullGrid = raster({ rows: 4, columns: 4 });
  const mismatched = aggregateVegetationAreaGrid(maskFor(area, fullGrid), { ...fullGrid, xllcorner: 999 });
  assert.equal(mismatched.status, 'grid-mismatch');
  assert.equal(mismatched.meanNdvi, null);
});

test('bounds map output and retains source pixel quality in displayed cells', () => {
  const area = makeArea([rectangle(1_000, 1_000, 5_000, 5_000)]);
  const grid = raster({
    rows: 4,
    columns: 4,
    reliability: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3],
  });
  const sampled = sampleVegetationAreaPixels(maskFor(area, grid), grid);
  assert.equal(sampled.cells.length, 16);
  assert.equal(sampled.sampled, false);
  assert.equal(sampled.cells[15].quality, 'cloud');
  assert.equal(sampled.cells[15].ndvi, null);
});
