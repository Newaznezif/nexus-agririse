import { GoogleGenerativeAI } from '@google/generative-ai';
import { getAgribusinessPrompt } from './prompts';
import { parseAnalysisResponse } from '../lib/analysisResponse';
import type { AIInsightResponse } from '@/types/ai';
import { MAX_ANALYSIS_PROMPT_DATA_BYTES, validAnalysisDataset } from '../lib/aiRequestProtection';

export const generateAgribusinessInsight = async (dataset: unknown[]): Promise<AIInsightResponse> => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('AI analysis is not configured.');
  if (!validAnalysisDataset(dataset)) throw new Error('Invalid analysis dataset');

  const genAI = new GoogleGenerativeAI(apiKey);
  const prompt = getAgribusinessPrompt(JSON.stringify(dataset.slice(0, 50)));
  if (new TextEncoder().encode(prompt).byteLength > MAX_ANALYSIS_PROMPT_DATA_BYTES + 8192) {
    throw new Error('Analysis prompt exceeds the permitted size');
  }
  try {
    const result = await genAI.getGenerativeModel({ model: 'gemini-1.5-flash-latest' }).generateContent(prompt);
    return parseAnalysisResponse((await result.response).text());
  } catch (error: unknown) {
    // Provider messages may contain request URLs. Never log them.
    const message = error instanceof Error ? error.message : '';
    if (message.includes('404') || message.includes('not found')) {
      try {
        const result = await genAI.getGenerativeModel({ model: 'gemini-pro' }).generateContent(prompt);
        return parseAnalysisResponse((await result.response).text());
      } catch {
        // Report the same safe failure for either provider attempt.
      }
    }
    throw new Error('AI analysis failed');
  }
};
