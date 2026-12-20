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
const { computeSpi, computeSpei, climateArchiveRanges } = require(fileURLToPath(new URL('../lib/data/climateIndices.ts', import.meta.url)));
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
