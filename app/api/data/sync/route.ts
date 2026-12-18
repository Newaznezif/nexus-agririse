import { NextResponse } from 'next/server';

import { errorResponse } from '@/lib/data/api';
import { runSync, GATED_SYNC_TASKS, SYNC_TASK_KEYS, type SyncTaskKey } from '@/lib/data/sync';
import { getSyncClient, isSyncConfigured } from '@/lib/supabaseAdmin';

export const maxDuration = 300;

/**
 * POST /api/data/sync
 *
 * Runs the publisher → database sync. This is the only data route that WRITES, which is why
 * it is the only one that is guarded: the open-data GET routes need no session because they
 * expose nothing but published figures, whereas this one needs the database service-role key
 * and would, if unauthenticated, let any visitor drive the pipeline and its upstream quota.
 *
 * Authorization is a single shared secret presented in the `authorization` header, compared
 * in constant time. A cron scheduler (GitHub Actions, Vercel Cron, systemd timer, or a human
 * with curl) holds it; nothing else does. The secret is never echoed, logged, or stored.
 *
 * Overlap is handled inside `runSync`: a second concurrent call gets `skipped_overlap` and
 * writes nothing, so a slow run and a scheduled tick cannot double-hammer a publisher.
 */

/**
 * 401 here, not the 502 that `errorResponse` maps `auth_required` to: that code exists for
 * an UPSTREAM publisher needing credentials we do not have. This is the caller's own
 * credential missing, which a scheduler must not retry as if the network were at fault.
 */
function unauthorized(message: string): NextResponse {
  return NextResponse.json({ ok: false, error: { code: 'auth_required', message }, provenance: null }, {
    status: 401,
    headers: { 'cache-control': 'no-store', 'www-authenticate': 'Bearer' },
  });
}

/** Constant-time comparison of equal-length secrets; unequal length fails immediately. */
const MAX_SYNC_BODY_BYTES = 64 * 1024;

type SyncBodyResult =
  | { ok: true; value: { tasks?: unknown } }
  | { ok: false; message: string; tooLarge?: boolean };

async function readSyncBody(request: Request): Promise<SyncBodyResult> {
  const declaredLength = request.headers.get('content-length');
  if (declaredLength !== null) {
    if (!/^\\d+$/.test(declaredLength)) {
      return { ok: false, message: 'Content-Length must be a non-negative integer.' };
    }
    if (Number(declaredLength) > MAX_SYNC_BODY_BYTES) {
      return { ok: false, message: 'Sync request bodies must be no larger than 64 KB.', tooLarge: true };
    }
  }

  if (!request.body) return { ok: true, value: {} };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_SYNC_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, message: 'Sync request bodies must be no larger than 64 KB.', tooLarge: true };
      }
      chunks.push(part.value);
    }
  } catch {
    return { ok: false, message: 'The sync request body could not be read.' };
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parsed: unknown = decoded.trim() ? JSON.parse(decoded) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, message: 'The sync request body must be a JSON object.' };
    }
    return { ok: true, value: parsed as { tasks?: unknown } };
  } catch {
    return { ok: false, message: 'Body must be valid UTF-8 JSON, e.g. {"tasks":["market-prices"]}.' };
  }
}

function matchesSecret(candidate: string, expected: string): boolean {
  if (candidate.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= candidate.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export async function POST(request: Request): Promise<NextResponse> {
  const expected = process.env.SYNC_SECRET;
  if (!expected || expected.length < 16) {
    // Refusing to run because the operator has not set a secret is safer than defaulting to
    // "no secret means allow".
    return unauthorized('SYNC_SECRET is not configured on this server, so the sync endpoint is disabled.');
  }

  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !matchesSecret(token, expected)) {
    // Same shape and same status as any other rejection: no hint about which half matched.
    return unauthorized('A valid bearer token is required to run the data sync.');
  }

  const parsedBody = await readSyncBody(request);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { ok: false, error: { code: parsedBody.tooLarge ? 'payload_too_large' : 'bad_input', message: parsedBody.message }, provenance: null },
      { status: parsedBody.tooLarge ? 413 : 400, headers: { 'cache-control': 'no-store' } },
    );
  }

  let selected: SyncTaskKey[] | undefined;
  const body = parsedBody.value;
  if (Array.isArray(body.tasks) && body.tasks.length > 0) {
    const keys = body.tasks.filter((t): t is SyncTaskKey => typeof t === 'string' && (SYNC_TASK_KEYS as readonly string[]).includes(t));
    if (keys.length !== body.tasks.length) {
      return errorResponse({ code: 'bad_input', message: `Unknown task. Available: ${SYNC_TASK_KEYS.join(', ')}` });
    }
    selected = keys;
  }

  const report = await runSync(selected);

  // 200 when work happened, 202 when a lease told us to stand down, 502 when the database
  // could not be reached at all. A scheduler that retries on 5xx will not retry a skipped run.
  const status = report.blocked?.startsWith('skipped_overlap') ? 202 : report.blocked ? 502 : 200;

  return NextResponse.json({ ok: status === 200 || status === 202, ...report }, {
    status,
    // Never cacheable, and never a body an edge could replay.
    headers: { 'cache-control': 'no-store' },
  });
}

/** A health-style read for the scheduler's own logs: what ran, without touching anything. */
export async function GET(): Promise<NextResponse> {
  const credentialsConfigured = isSyncConfigured().ok && Boolean(process.env.SYNC_SECRET && process.env.SYNC_SECRET.length >= 16);
  let databaseStatus: 'not_configured' | 'tables_accessible' | 'tables_unavailable' = 'not_configured';
  if (isSyncConfigured().ok) {
    try {
      const client = getSyncClient();
      const tables = await Promise.all([
        'modis_composite_catalog',
        'modis_area_observations',
        'modis_area_baselines',
        'sync_runs',
      ].map((table) => client.schema('data').from(table).select('*', { head: true, count: 'exact' })));
      databaseStatus = tables.every((table) => !table.error) ? 'tables_accessible' : 'tables_unavailable';
    } catch {
      databaseStatus = 'tables_unavailable';
    }
  }

  return NextResponse.json(
    {
      ok: true,
      data: {
        method: 'POST',
        tasks: [...SYNC_TASK_KEYS],
        // Tasks that exist in code but are held back until a proposed migration is applied.
        // Naming them here means an operator can tell "not scheduled" apart from "waiting on
        // a table", without running a write to find out.
        gated: GATED_SYNC_TASKS.map((t) => ({ task: t.key, requiresTable: `data.${t.table}` })),
        lease_key: 'nexus-data-sync',
        configured: credentialsConfigured,
        databaseStatus,
      },
      provenance: null,
    },
    { status: 200, headers: { 'cache-control': 'no-store' } },
  );
}
