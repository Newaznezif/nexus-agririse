import { privateJson } from '@/lib/privateJson';
import { generateAgribusinessInsight } from '@/services/ai';
import { saveInsight, verifyDatasetOwnership } from '@/services/database';
import { verifyCaller } from '@/lib/serverSupabase';
import { consumeAnalysisQuota, MAX_ANALYSIS_BODY_BYTES, readBoundedText, validAnalysisDataset } from '@/lib/aiRequestProtection';

const MAX_DATASET_ID_LENGTH = 64;

export async function POST(req: Request) {
  // Identity comes from the access token only. Any `userId` in the body is ignored.
  const caller = await verifyCaller(req);
  if (!caller.ok) {
    return privateJson({ error: caller.message, code: caller.code }, { status: caller.status });
  }
  const userId = caller.userId;

  const input = await readBoundedText(req, MAX_ANALYSIS_BODY_BYTES);
  if (!input.ok) {
    return privateJson({ error: 'Invalid or oversized request body', code: input.status === 413 ? 'payload_too_large' : 'invalid_payload' }, { status: input.status });
  }
  let body: unknown;
  try {
    body = JSON.parse(input.text);
  } catch {
    return privateJson(
      { error: 'Invalid request payload', code: 'invalid_payload' },
      { status: 400 }
    );
  }

  const { dataset, datasetId } = (body ?? {}) as { dataset?: unknown; datasetId?: unknown };

  if (!validAnalysisDataset(dataset)) {
    return privateJson(
      { error: 'Dataset is missing, invalid or exceeds the analysis limits', code: 'invalid_dataset' },
      { status: 400 }
    );
  }

  const hasDatasetId = datasetId !== undefined && datasetId !== null;

  if (hasDatasetId && (typeof datasetId !== 'string' || datasetId.length === 0 || datasetId.length > MAX_DATASET_ID_LENGTH)) {
    return privateJson(
      { error: 'Invalid dataset reference', code: 'invalid_payload' },
      { status: 400 }
    );
  }

  // Authorize before the paid provider call, so a reference to another account's
  // dataset cannot spend quota or write into that account's records.
  if (hasDatasetId) {
    const { owned, error } = await verifyDatasetOwnership(datasetId as string, userId, caller.dataClient);
    if (error) {
      console.error('Dataset ownership check failed');
      return privateJson(
        { error: 'Unable to verify dataset access', code: 'db_check_failed' },
        { status: 503 }
      );
    }
    if (!owned) {
      return privateJson(
        { error: 'Dataset not found for this account', code: 'dataset_forbidden' },
        { status: 403 }
      );
    }
  }

  const quota = await consumeAnalysisQuota(caller.dataClient);
  if (quota !== 200) {
    return privateJson(
      { error: quota === 429 ? 'Analysis request limit reached' : 'Analysis quota service unavailable', code: quota === 429 ? 'rate_limited' : 'quota_unavailable' },
      { status: quota, headers: quota === 429 ? { 'retry-after': '3600' } : undefined },
    );
  }

  try {
    const aiInsight = await generateAgribusinessInsight(dataset);

    if (hasDatasetId) {
      const { error: dbError } = await saveInsight({
        userId,
        datasetId: datasetId as string,
        summary: aiInsight.marketSummary,
        riskLevel: aiInsight.riskLevel,
        trend: aiInsight.priceTrend
      }, caller.dataClient);

      // A persisted-record failure is reported, not hidden: the insight would
      // otherwise disappear from the dashboard while the UI claims success.
      if (dbError) {
        console.error('Insight persistence failed');
        return privateJson(
          { error: 'Analysis could not be saved to your account', code: 'db_save_failed' },
          { status: 500 }
        );
      }
    }

    return privateJson(aiInsight, { status: 200 });

  } catch {
    console.error('Analysis request failed');
    return privateJson(
      { error: 'AI analysis failed', code: 'analysis_failed' },
      { status: 500 }
    );
  }
}
