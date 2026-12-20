import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (loaded, filename) => {
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  loaded._compile(compiled.outputText, filename);
};
const { computeSpi, computeSpei, climateArchiveRanges, getClimateIndices } = require(fileURLToPath(new URL('../lib/data/climateIndices.ts', import.meta.url)));
const days = Array.from({ length: 28 }, (_, index) => ({
  date: `2025-01-${String(index + 1).padStart(2, '0')}`,
  isForecast: false,
  precipitationSumMm: 2,
  et0Mm: 1,
}));

test('archive ranges cover the full reference period without overlaps', () => {
  assert.deepEqual(climateArchiveRanges('2026-11-30'), [
    { start: '1990-01-01', end: '1999-12-31' },
    { start: '2000-01-01', end: '2009-12-31' },
    { start: '2010-01-01', end: '2019-12-31' },
    { start: '2020-01-01', end: '2026-11-30' },
  ]);
  assert.deepEqual(climateArchiveRanges('1990-12-31'), [
    { start: '1990-01-01', end: '1990-12-31' },
  ]);
});

test('duplicate dates cannot inflate monthly coverage or totals', () => {
  for (const compute of [computeSpi, computeSpei]) {
    assert.equal(compute(days, '2025-01')[0].status, 'baseline-incomplete');
    const result = compute([...days, days[0]], '2025-01')[0];
    assert.equal(result.status, 'current-period-incomplete');
    assert.equal(result.coverageDays, 27);
  }
});

test('forecast and invalid calendar dates do not count as historical coverage', () => {
  for (const compute of [computeSpi, computeSpei]) {
    const result = compute([
      ...days.slice(0, 27),
      { ...days[27], isForecast: true },
      { ...days[0], date: '2025-01-32' },
    ], '2025-01')[0];
    assert.equal(result.status, 'current-period-incomplete');
    assert.equal(result.coverageDays, 27);
  }
});

const location = { name: 'Fixture', admin1: 'Region', admin2: null, latitude: 9, longitude: 38, coordinateSource: 'default' };
const now = new Date('2026-12-20T12:00:00Z');
const day = (date, extra = {}) => ({ date, isForecast: false, precipitationSumMm: 2, et0Mm: 1, ...extra });
const provenance = (start) => ({
  source: 'Open-Meteo', sourceUrl: 'https://open-meteo.com', endpoint: `https://example.test/archive?start=${start}`,
  license: 'CC BY 4.0', retrievedAt: '2026-12-01T00:00:00.000Z', observedAt: null,
  valueKind: 'modeled', units: 'mm', methodology: 'fixture', quality: 'medium',
  coverage: 'chunk', maxAgeSeconds: 86400, stale: false, servedFromCache: true,
});
const fixture = async ({ start }) => ({
  ok: true, provenance: provenance(start),
  data: { location, daily: [day(`${start.slice(0, 4)}-02-01`)] },
});

test('a failed required archive chunk prevents calculation', async () => {
  const result = await getClimateIndices(location, now, async (range) => range.start === '2000-01-01'
    ? { ok: false, error: { code: 'timeout', message: 'fixture timeout' }, provenance: provenance(range.start) }
    : fixture(range));
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'timeout');
  assert.equal(result.data, undefined);
});

test('combined archive retains chronological coverage, attribution and separate baseline', async () => {
  const result = await getClimateIndices(location, now, fixture);
  assert.equal(result.ok, true);
  assert.equal(result.data.observationStart, '1990-02-01');
  assert.equal(result.data.observationEnd, '2020-02-01');
  assert.equal(result.provenance.observedAt, '2020-02-01');
  assert.equal(result.provenance.stale, true);
  assert.equal(result.data.baselinePeriod, '1991-01 to 2020-12');
  assert.deepEqual(result.data.archiveCoverage.map((range) => range.observationStart),
    ['1990-02-01', '2000-02-01', '2010-02-01', '2020-02-01']);
  assert.equal(result.provenance.archiveEndpoints.length, 4);
  assert.match(result.provenance.coverage, /1990-02-01 to 2020-02-01/);
  assert.equal(result.provenance.source, 'Open-Meteo');
  assert.equal(result.provenance.quality, 'medium');
});

test('unusable and out-of-range dates cannot extend observed bounds', async () => {
  const result = await getClimateIndices(location, now, async (range) => {
    const chunk = await fixture(range);
    if (range.start === '2020-01-01') chunk.data.daily.push(
      day('2026-11-30', { precipitationSumMm: null }),
      day('2026-11-29', { isForecast: true }), day('2026-11-28'), day('2026-11-28'),
      day('2026-11-31'), day('2027-01-01'),
    );
    return chunk;
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.observationEnd, '2020-02-01');
  assert.equal(result.provenance.observedAt, '2020-02-01');
  assert.equal(result.data.archiveCoverage.at(-1).validDays, 1);
});

test('an empty required chunk is withheld', async () => {
  const result = await getClimateIndices(location, now, async (range) => range.start === '2000-01-01'
    ? { ok: true, provenance: provenance(range.start), data: { location, daily: [] } }
    : fixture(range));
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'no_data');
});
