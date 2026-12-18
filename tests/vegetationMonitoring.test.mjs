import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (loaded, filename) => {
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  loaded._compile(compiled.outputText, filename);
};
const {
  getVegetationFreshness,
  parsePersistedAreaObservation,
  summarizeVegetationSyncRuns,
} = require(fileURLToPath(new URL('../lib/data/vegetationMonitoring.ts', import.meta.url)));

const validObservation = {
  observed_on: '2026-12-01',
  aggregate_status: 'available',
  value_kind: 'estimated',
  mean_ndvi: '0.42',
  median_ndvi: '0.4',
  intersecting_pixel_count: 100,
  valid_pixel_count: 80,
  grid_coverage_percent: 100,
  valid_coverage_percent: 80,
  effective_resolution_m: 231.656,
  source_name: 'NASA MODIS',
  source_url: 'https://modis.ornl.gov/',
  source_license: 'See source terms',
  source_methodology: 'Area-weighted, quality-screened pixel aggregate.',
  retrieved_at: '2026-12-02T00:00:00.000Z',
};

test('persisted observation validation withholds impossible or incomplete aggregates', () => {
  assert.equal(parsePersistedAreaObservation(validObservation).meanNdvi, 0.42);
  assert.equal(parsePersistedAreaObservation({ ...validObservation, mean_ndvi: null }), null);
  assert.equal(parsePersistedAreaObservation({ ...validObservation, mean_ndvi: 1.4 }), null);
  assert.equal(parsePersistedAreaObservation({ ...validObservation, source_url: 'javascript:alert(1)' }), null);
});

test('persisted freshness is based on observation date and flags observations older than 32 days', () => {
  const now = Date.parse('2026-12-17T00:00:00.000Z');
  assert.equal(getVegetationFreshness('2026-11-15', now).stale, false);
  assert.equal(getVegetationFreshness('2026-11-14', now).stale, true);
});

test('sync monitoring reports only recorded MODIS outcomes and safe response-time summaries', () => {
  const result = summarizeVegetationSyncRuns([
    {
      started_at: '2026-12-17T06:00:00Z',
      finished_at: '2026-12-17T06:01:00Z',
      error_message: 'Coverage is incomplete',
      detail: {
        tasks: [{
          task: 'modis-vegetation',
          status: 'partial',
          error: 'coverage_limited',
          metrics: {
            observationsRetrieved: 5,
            validObservationCount: 4,
            validAreaCoveragePercent: 82.5,
            providerResponseMs: { modis_area_dates: [100, 300], modis_area_subset: [900] },
            unsupportedAreas: ['Amhara'],
          },
        }],
      },
    },
    {
      started_at: '2026-12-16T06:00:00Z',
      finished_at: '2026-12-16T06:01:00Z',
      detail: { tasks: [{ task: 'modis-vegetation', status: 'succeeded' }] },
    },
  ]);
  assert.equal(result.lastAttempt.status, 'partial');
  assert.equal(result.lastSuccessfulAt, '2026-12-16T06:01:00.000Z');
  assert.equal(result.lastFailedAt, '2026-12-17T06:01:00.000Z');
  assert.equal(result.observationsRetrieved, 5);
  assert.deepEqual(result.providerResponse, { attempts: 3, meanMs: 433, maxMs: 900 });
  assert.deepEqual(result.failedAreas, []);
  assert.deepEqual(result.unsupportedAreas, ['Amhara']);
});
