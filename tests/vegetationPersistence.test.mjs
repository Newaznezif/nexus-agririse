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
const { persistModisAreaAnalysis } = require(fileURLToPath(new URL('../lib/data/vegetationPersistence.ts', import.meta.url)));
const { parsePersistedAreaBaseline } = require(fileURLToPath(new URL('../lib/data/vegetationMonitoring.ts', import.meta.url)));

test('MODIS persistence uses stable upsert keys and keeps source metadata separate from aggregates', async () => {
  const calls = [];
  const client = {
    schema: (schema) => ({
      from: (table) => ({
        upsert: async (rows, options) => {
          calls.push({ schema, table, rows, conflict: options.onConflict });
          return { error: null };
        },
      }),
    }),
  };
  const request = {
    label: 'Addis Ababa',
    scope: 'admin1',
    boundaryId: 'shape-id',
    geometry: {},
    boundarySource: 'geoBoundaries',
    boundaryRevision: 'boundary-revision',
    boundaryLicense: 'CC BY 4.0',
  };
  const aggregate = {
    date: '2026-06-10',
    status: 'available',
    meanNdvi: 0.4,
    medianNdvi: 0.38,
    intersectingPixelCount: 20,
    validPixelCount: 18,
    validAreaM2: 900_000,
    boundaryAreaM2: 1_000_000,
    gridCoveragePercent: 99,
    validCoveragePercent: 90,
    qualityCounts: { good: 18, cloud: 2 },
  };
  const result = {
    history: [
      { date: '2026-06-10', status: 'available', aggregate, error: null },
      { date: '2026-06-26', status: 'unavailable', aggregate: null, error: { code: 'timeout', message: 'timeout' } },
    ],
    spatialResolution: { nominalMeters: 250, effectiveMeters: 231.656 },
    baseline: {
      status: 'available',
      targetDate: '2026-06-10',
      anomaly: 0.03,
      vci: 120,
      sampleCount: 18,
      candidateCount: 20,
      observations: [{ year: 2001, date: '2001-06-10', meanNdvi: 0.37 }],
      missingYears: [],
      failedYears: [2004],
      reason: 'Same-season baseline.',
    },
  };
  const dates = [
    { date: '2026-06-10', modisDate: 'A2026161' },
    { date: '2026-06-26', modisDate: 'A2026177' },
  ];

  const first = await persistModisAreaAnalysis(client, request, result, dates, 'Quality-screened area-weighted MODIS NDVI.', '2026-06-27T00:00:00.000Z');
  const firstCalls = calls.map((call) => ({ ...call, rows: structuredClone(call.rows) }));
  const second = await persistModisAreaAnalysis(client, request, result, dates, 'Quality-screened area-weighted MODIS NDVI.', '2026-06-27T00:00:00.000Z');

  assert.deepEqual(first, { written: 4, rejected: 0, error: null });
  assert.deepEqual(second, first);
  assert.deepEqual(calls.map(({ schema, table, conflict }) => ({ schema, table, conflict })), [
    { schema: 'data', table: 'modis_composite_catalog', conflict: 'product_id,collection_version,observed_on' },
    { schema: 'data', table: 'modis_area_observations', conflict: 'product_id,collection_version,boundary_scope,boundary_id,boundary_revision,observed_on,processing_version' },
    { schema: 'data', table: 'modis_area_baselines', conflict: 'product_id,collection_version,boundary_scope,boundary_id,boundary_revision,target_date,baseline_start_year,baseline_end_year,processing_version' },
    { schema: 'data', table: 'modis_composite_catalog', conflict: 'product_id,collection_version,observed_on' },
    { schema: 'data', table: 'modis_area_observations', conflict: 'product_id,collection_version,boundary_scope,boundary_id,boundary_revision,observed_on,processing_version' },
    { schema: 'data', table: 'modis_area_baselines', conflict: 'product_id,collection_version,boundary_scope,boundary_id,boundary_revision,target_date,baseline_start_year,baseline_end_year,processing_version' },
  ]);
  assert.deepEqual(firstCalls[0].rows.map((row) => row.observed_on), ['2026-06-10', '2026-06-26']);
  assert.equal(firstCalls[1].rows.length, 1);
  assert.equal(firstCalls[1].rows[0].value_kind, 'estimated');
  assert.equal(firstCalls[1].rows[0].mean_ndvi, 0.4);
  assert.equal('raw_pixel_values' in firstCalls[1].rows[0], false);
  assert.equal(firstCalls[2].rows[0].vci, 120);
});

test('persisted baseline parsing preserves annual observations and gap lists', () => {
  const baseline = parsePersistedAreaBaseline({
    target_date: '2026-06-10',
    baseline_status: 'available-with-gaps',
    value_kind: 'estimated',
    baseline_start_year: 2001,
    baseline_end_year: 2020,
    anomaly_ndvi: 0.02,
    vci: 55,
    sample_count: 15,
    candidate_count: 20,
    annual_observations: [{ year: 2001, date: '2001-06-10', status: 'available', meanNdvi: 0.35 }],
    missing_years: [2002],
    failed_years: [2003],
    method: 'Same-season baseline.',
    source_name: 'NASA MODIS MOD13Q1.061 via ORNL DAAC',
    source_url: 'https://modis.ornl.gov/',
    source_license: 'Cite the source.',
    calculated_at: '2026-06-11T00:00:00.000Z',
  });

  assert.equal(baseline?.status, 'available-with-gaps');
  assert.deepEqual(baseline?.missingYears, [2002]);
  assert.deepEqual(baseline?.failedYears, [2003]);
  assert.equal(baseline?.annualObservations.length, 1);
});
