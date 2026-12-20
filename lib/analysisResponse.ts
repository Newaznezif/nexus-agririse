import type { AIInsightResponse } from '../types/ai';

/** Accept only the documented response shape before persisting model output. */
export function parseAnalysisResponse(text: string): AIInsightResponse {
  const match = text.match(/\{[\s\S]*\}/);
  const value: unknown = JSON.parse(match ? match[0] : text);
  if (!value || typeof value !== 'object') throw new Error('Invalid analysis response');
  const item = value as Record<string, unknown>;
  const nonempty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
  if (!nonempty(item.marketSummary) || !nonempty(item.priceTrend) ||
      !nonempty(item.crossBorderOpportunity) ||
      (item.riskLevel !== 'Low' && item.riskLevel !== 'Medium' && item.riskLevel !== 'High')) {
    throw new Error('Invalid analysis response');
  }
  return {
    marketSummary: item.marketSummary,
    riskLevel: item.riskLevel,
    priceTrend: item.priceTrend,
    crossBorderOpportunity: item.crossBorderOpportunity,
  };
}
