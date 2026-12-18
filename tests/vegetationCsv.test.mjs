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
const { createVegetationAreaCsv } = require(fileURLToPath(new URL('../lib/data/vegetationCsv.ts', import.meta.url)));
const Papa = require('papaparse');

test('CSV summary and history preserve the API values and escape spreadsheet formulas', () => {
  const apiResult = {
    product: 'MOD13Q1.061',
    area: {
      label: 'Addis Ababa',
      scope: 'admin1',
      areaKm2: 541.84,
      boundarySource: 'geoBoundaries',
      boundaryRevision: 'revision-1',
      boundaryLicense: 'CC BY 4.0',
    },
    spatialResolution: { nominalMeters: 250, effectiveMeters: 231.656 },
    temporalResolutionDays: 16,
    latestAvailableDate: '2026-06-10',
    observedDate: '2026-06-10',
    current: { meanNdvi: 0.42, medianNdvi: 0.4 },
    currentStatus: 'available',
    history: [{
      date: '2026-06-10',
      status: 'available',
      aggregate: {
        meanNdvi: 0.42,
        medianNdvi: 0.4,
        validPixelCount: 18,
        validCoveragePercent: 90,
        gridCoveragePercent: 99,
      },
      error: null,
    }],
    baseline: {
      period: '2001-2020',
      minimumSamples: 15,
      status: 'available',
      anomaly: 0.03,
      vci: 120,
      sampleCount: 18,
      missingYears: [],
      failedYears: [],
      reason: 'Same-season baseline.',
      observations: [],
    },
    coverage: { validPixelCount: 18, intersectingPixelCount: 20, validAreaPercent: 90, gridAreaPercent: 99 },
    freshness: { retrievedAt: '2026-06-11T00:00:00.000Z' },
    limitations: ['=HYPERLINK("https://example.test")'],
  };

  const csv = createVegetationAreaCsv(apiResult, { source: 'NASA MODIS', sourceUrl: 'https://modis.ornl.gov/data/modis_webservice.html' });
  const rows = Papa.parse(csv, { skipEmptyLines: true }).data;
  const field = (name) => rows.find((row) => row[0] === name)?.[1];

  assert.equal(field('Area mean NDVI'), '0.42');
  assert.equal(field('Area median NDVI'), '0.4');
  assert.equal(field('NDVI anomaly'), '0.03');
  assert.equal(field('VCI'), '120');
  assert.deepEqual(rows.find((row) => row[0] === '2026-06-10'), [
    '2026-06-10', 'available', '0.42', '0.4', '18', '90', '99', '',
  ]);
  assert.equal(field('Method limitation'), '\'=HYPERLINK("https://example.test")');
});
