import type { SupabaseClient } from '@supabase/supabase-js';

export const MAX_ANALYSIS_BODY_BYTES = 256 * 1024;
export const MAX_ANALYSIS_ROWS = 5_000;
export const MAX_ANALYSIS_PROMPT_DATA_BYTES = 32 * 1024;

export async function readBoundedText(request: Request, maxBytes: number): Promise<
  { ok: true; text: string } | { ok: false; status: 400 | 413 }
> {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) {
    return { ok: false, status: /^\d+$/.test(length) ? 413 : 400 };
  }
  if (!request.body) return { ok: true, text: '' };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413 };
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: false, status: 400 };
  } finally {
    reader.releaseLock();
  }
}

export function validAnalysisDataset(value: unknown): value is Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ANALYSIS_ROWS) return false;
  for (const row of value) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    const entries = Object.entries(row);
    if (entries.length === 0 || entries.length > 100 || entries.some(([key, cell]) =>
      key.length > 200 || !(cell === null || typeof cell === 'string' || typeof cell === 'boolean'
        || (typeof cell === 'number' && Number.isFinite(cell))))) return false;
  }
  return new TextEncoder().encode(JSON.stringify(value.slice(0, 50))).byteLength <= MAX_ANALYSIS_PROMPT_DATA_BYTES;
}

/** Fail closed when the shared database quota cannot be checked. */
export async function consumeAnalysisQuota(client: Pick<SupabaseClient, 'rpc'>): Promise<200 | 429 | 503> {
  try {
    const { data, error } = await client.rpc('consume_analysis_request_quota');
    if (error || typeof data !== 'boolean') return 503;
    return data ? 200 : 429;
  } catch {
    return 503;
  }
}
