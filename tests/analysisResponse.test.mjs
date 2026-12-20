import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAnalysisResponse } from '../lib/analysisResponse.ts';

test('analysis responses require valid text fields and a supported risk level', () => {
  const valid = { marketSummary: 'Summary', riskLevel: 'Low', priceTrend: 'Trend', crossBorderOpportunity: 'Insufficient evidence' };
  assert.deepEqual(parseAnalysisResponse(JSON.stringify(valid)), valid);
  assert.throws(() => parseAnalysisResponse(JSON.stringify({ ...valid, riskLevel: 9 })));
  assert.throws(() => parseAnalysisResponse(JSON.stringify({ ...valid, marketSummary: '' })));
  assert.throws(() => parseAnalysisResponse('not JSON'));
});
