import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (loaded, filename) => {
  loaded._compile(ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};
const { evaluatePersistedVegetation } = require('../lib/data/persistedVegetation.ts');
const { isSyncConfigured } = require('../lib/supabaseAdmin.ts');
const empty = { data: null, error: null };
const now = Date.parse('2026-12-17T00:00:00Z');
const observation = {
  observed_on: '2026-12-01', aggregate_status: 'available', value_kind: 'estimated',
  mean_ndvi: 0.42, median_ndvi: 0.4, intersecting_pixel_count: 100, valid_pixel_count: 80,
  grid_coverage_percent: 100, valid_coverage_percent: 80, effective_resolution_m: 231.656,
  source_name: 'Synthetic test source', source_url: 'https://example.org/test',
  source_license: 'Test fixture', source_methodology: 'Test fixture',
  retrieved_at: '2026-12-02T00:00:00Z',
};
const result = data => ({ data, error: null });

test('missing configuration fails closed', () => {
  const names = ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
  const saved = names.map(name => process.env[name]);
  try {
    for (const name of names) delete process.env[name];
    assert.equal(isSyncConfigured().ok, false);
  } finally {
    names.forEach((name, i) => {
      if (saved[i] === undefined) delete process.env[name];
      else process.env[name] = saved[i];
    });
  }
});
test('database errors and invalid records are withheld', () => {
  assert.equal(evaluatePersistedVegetation({ data: null, error: 'unavailable' }, empty, empty, now).state, 'unavailable');
  assert.equal(evaluatePersistedVegetation(result({ ...observation, mean_ndvi: 2 }), empty, empty, now).state, 'invalid');
  assert.equal(evaluatePersistedVegetation(empty, empty, result({ observed_on: '2026-02-30' }), now).state, 'invalid');
});
test('empty, valid and stale snapshots retain their actual coverage', () => {
  assert.equal(evaluatePersistedVegetation(empty, empty, empty, now).state, 'no_data');
  const valid = evaluatePersistedVegetation(result(observation), empty, result({ observed_on: '2026-12-01' }), now);
  assert.equal(valid.state, 'available');
  assert.equal(valid.observation.validCoveragePercent, 80);
  assert.equal(valid.latestAvailableCompositeDate, '2026-12-01');
  const stale = evaluatePersistedVegetation(result({ ...observation, observed_on: '2026-10-01' }), empty, empty, now);
  assert.equal(stale.state, 'stale');
  assert.equal(stale.observation.observedOn, '2026-10-01');
});

test('future and incomplete observations cannot be reported as fresh', () => {
  const future = evaluatePersistedVegetation(result({ ...observation, observed_on: '2099-01-01' }), empty, empty, now);
  assert.equal(future.state, 'invalid');
  const incomplete = evaluatePersistedVegetation(result({
    ...observation, aggregate_status: 'incomplete-grid-coverage', mean_ndvi: null, median_ndvi: null,
  }), empty, empty, now);
  assert.equal(incomplete.state, 'unavailable');
  assert.equal(incomplete.freshness, null);
  assert.equal(incomplete.observation.status, 'incomplete-grid-coverage');
  assert.equal(evaluatePersistedVegetation(empty, empty, result({ observed_on: '2099-01-01' }), now).state, 'invalid');
});

test('public sync summaries never expose stored error text', () => {
  const { summarizeVegetationSyncRuns } = require('../lib/data/vegetationMonitoring.ts');
  const secret = 'SYNTHETIC_INTERNAL_DATABASE_DETAIL';
  const summary = summarizeVegetationSyncRuns([{
    error_message: secret,
    detail: { tasks: [{ task: 'modis-vegetation', status: 'failed', errorMessage: secret }] },
  }]);
  assert.equal(JSON.stringify(summary).includes(secret), false);
  assert.equal(summary.lastError, 'The latest vegetation sync did not complete successfully.');
});
