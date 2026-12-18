import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { createRequire, Module } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const modulePath = fileURLToPath(new URL('../lib/data/vegetationMath.ts', import.meta.url));
const source = await readFile(modulePath, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const loaded = new Module(modulePath);
loaded.filename = modulePath;
loaded.paths = Module._nodeModulePaths(path.dirname(modulePath));
loaded._compile(compiled.outputText, modulePath);
const {
  aggregateMonthlyVegetation,
  calculateSeasonalIndicators,
  decodeModisObservation,
  ndviFromReflectance,
  selectSeasonalBaselineDates,
  scaleModisNdvi,
} = loaded.exports;
const assertClose = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12);

test('applies the MOD13Q1 NDVI scale and rejects fill or out-of-range values', () => {
  assertClose(scaleModisNdvi(2264), 0.2264);
  assert.equal(scaleModisNdvi(-3000), null);
  assert.equal(scaleModisNdvi(-2001), null);
  assert.equal(scaleModisNdvi(10001), null);
  assert.equal(scaleModisNdvi(2.5), null);
});

test('calculates NDVI from scaled red and NIR reflectance only with a valid denominator', () => {
  assertClose(ndviFromReflectance(500, 2500), 2 / 3);
  assert.equal(ndviFromReflectance(0, 0), null);
  assert.equal(ndviFromReflectance(null, 1200), null);
  assert.equal(ndviFromReflectance(-1000, 1200), null);
  assert.equal(ndviFromReflectance(10001, 1200), null);
});

test('screens marginal product pixels with detailed QA and preserves rejected scaled observations', () => {
  const qa = ({ modland = 0, usefulness = 1, aerosol = 0, adjacentCloud = 0, mixedCloud = 0, landWater = 1, snow = 0, shadow = 0 } = {}) =>
    modland | (usefulness << 2) | (aerosol << 6) | (adjacentCloud << 8) | (mixedCloud << 10) | (landWater << 11) | (snow << 14) | (shadow << 15);
  const good = decodeModisObservation({ date: '2026-06-10', ndviRaw: 2598, pixelReliability: 0, viQuality: qa() });
  const marginal = decodeModisObservation({ date: '2026-06-26', ndviRaw: 2941, pixelReliability: 1, viQuality: qa({ modland: 1, usefulness: 2, aerosol: 2 }) });
  const rejectedMarginal = decodeModisObservation({ date: '2026-08-29', ndviRaw: 3106, pixelReliability: 1, viQuality: qa({ modland: 1, usefulness: 3, shadow: 1 }) });
  const cloud = decodeModisObservation({ date: '2026-07-12', ndviRaw: 1845, pixelReliability: 3, viQuality: qa({ modland: 2 }) });
  const snow = decodeModisObservation({ date: '2026-08-13', ndviRaw: 3000, pixelReliability: 2, viQuality: qa({ modland: 2, snow: 1 }) });
  const fill = decodeModisObservation({ date: '2026-09-14', ndviRaw: -3000, pixelReliability: 0, viQuality: qa() });

  assertClose(good.ndvi, 0.2598);
  assert.equal(good.qualityAccepted, true);
  assertClose(marginal.ndvi, 0.2941);
  assertClose(marginal.ndviScaled, 0.2941);
  assert.equal(marginal.quality, 'screened-marginal');
  assert.equal(rejectedMarginal.ndvi, null);
  assert.equal(rejectedMarginal.quality, 'marginal');
  assert.match(rejectedMarginal.qualityReason, /usefulness/);
  assert.equal(cloud.quality, 'cloud');
  assert.equal(snow.quality, 'snow');
  assert.equal(fill.quality, 'invalid');
  assert.equal(fill.ndvi, null);

  const excludedQaCases = [
    { viQuality: qa({ modland: 1, aerosol: 3 }), reason: /high aerosol/ },
    { viQuality: qa({ modland: 1, adjacentCloud: 1 }), reason: /adjacent cloud/ },
    { viQuality: qa({ modland: 1, mixedCloud: 1 }), reason: /mixed cloud/ },
    { viQuality: qa({ modland: 1, landWater: 2 }), reason: /not classified as land/ },
    { viQuality: qa({ modland: 1, snow: 1 }), reason: /snow or ice/ },
    { viQuality: qa({ modland: 1, shadow: 1 }), reason: /shadow/ },
  ];
  for (const { viQuality, reason } of excludedQaCases) {
    const observation = decodeModisObservation({ date: '2026-09-30', ndviRaw: 2804, pixelReliability: 1, viQuality });
    assert.equal(observation.qualityAccepted, false);
    assert.match(observation.qualityReason, reason);
  }
});

test('monthly aggregation excludes rejected pixels and leaves empty-quality months null', () => {
  const observations = [
    decodeModisObservation({ date: '2026-06-10', ndviRaw: 2000, pixelReliability: 0, viQuality: 2116 }),
    decodeModisObservation({ date: '2026-06-26', ndviRaw: 4000, pixelReliability: 1, viQuality: 2441 }),
    decodeModisObservation({ date: '2026-07-12', ndviRaw: 3000, pixelReliability: 3, viQuality: 2062 }),
  ];
  assert.deepEqual(aggregateMonthlyVegetation(observations), [
    { month: '2026-06', meanNdvi: 0.2, acceptedObservations: 1, rejectedObservations: 1 },
    { month: '2026-07', meanNdvi: null, acceptedObservations: 0, rejectedObservations: 1 },
  ]);
});

test('seasonal anomaly and VCI require their documented valid baseline counts', () => {
  const shortBaseline = calculateSeasonalIndicators(0.5, [0.2, 0.3, 0.4]);
  assert.equal(shortBaseline.anomaly, null);
  assert.equal(shortBaseline.vci, null);
  assert.equal(shortBaseline.anomalyStatus, 'insufficient-baseline');
  assert.equal(shortBaseline.vciStatus, 'insufficient-baseline');

  const baseline = Array.from({ length: 15 }, (_, index) => 0.2 + index * 0.02);
  const indicators = calculateSeasonalIndicators(0.4, baseline);
  assert.equal(indicators.baselineSamples, 15);
  assertClose(indicators.vci, ((0.4 - 0.2) / (0.48 - 0.2)) * 100);
  assertClose(indicators.anomaly, 0.4 - baseline.reduce((sum, value) => sum + value, 0) / baseline.length);
  assert.equal(indicators.vciStatus, 'available');

  const constant = calculateSeasonalIndicators(0.3, Array(15).fill(0.3));
  assert.equal(constant.vci, null);
  assert.equal(constant.vciStatus, 'constant-baseline');
});

test('selects one nearest same-season MODIS composite per baseline year', () => {
  const selected = selectSeasonalBaselineDates([
    { modis_date: 'A2001002', calendar_date: '2001-01-02' },
    { modis_date: 'A2001010', calendar_date: '2001-01-10' },
    { modis_date: 'A2002003', calendar_date: '2002-01-03' },
    { modis_date: 'A2002200', calendar_date: '2002-07-19' },
    { modis_date: 'A2020005', calendar_date: '2020-01-05' },
    { modis_date: 'A2021002', calendar_date: '2021-01-02' },
  ], '2026-01-04', 2001, 2020, 8);

  assert.deepEqual(selected, [
    { year: 2001, modisDate: 'A2001002', date: '2001-01-02', offsetDays: 2 },
    { year: 2002, modisDate: 'A2002003', date: '2002-01-03', offsetDays: 1 },
    { year: 2020, modisDate: 'A2020005', date: '2020-01-05', offsetDays: 1 },
  ]);
});
