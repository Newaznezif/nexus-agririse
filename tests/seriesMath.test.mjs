import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completeSum, isForecastDay } from '../lib/data/seriesMath.ts';

test('rainfall totals withhold missing or incomplete values', () => {
  assert.equal(completeSum([]), null);
  assert.equal(completeSum([2, null]), null);
  assert.equal(completeSum([2], 2), null);
  assert.equal(completeSum([NaN]), null);
  assert.equal(completeSum([0, 2]), 2);
});

test('the current local day is forecast for full-day totals', () => {
  assert.equal(isForecastDay('2026-12-19', '2026-12-20'), false);
  assert.equal(isForecastDay('2026-12-20', '2026-12-20'), true);
  assert.equal(isForecastDay('2026-12-21', '2026-12-20'), true);
});
