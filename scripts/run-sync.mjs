#!/usr/bin/env node
/**
 * Trigger a data sync run against a deployed (or local) server.
 *
 *   cd ~/NexusAgririse
 *   SYNC_URL=https://your-app.example.com SYNC_SECRET='the-server-secret' npm run sync:data
 *   SYNC_URL=http://localhost:3000        SYNC_SECRET='…' node scripts/run-sync.mjs --tasks market-prices,climate
 *
 * Why it calls the HTTP endpoint instead of importing the sync code: the sync needs the
 * database service-role key, which lives on the server and must never be copied to a laptop.
 * This script holds only the shared trigger secret, reads both from the environment, and
 * prints neither.
 *
 * Exits 0 on a run that wrote something, 1 on a blocked/failed run, 2 on a transport error.
 */

const args = process.argv.slice(2);
const flagValue = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args[i + 1] ?? null;
};

const rawBase = process.env.SYNC_URL ?? '';
const secret = process.env.SYNC_SECRET ?? '';

if (!rawBase && process.env.GITHUB_ACTIONS === 'true') {
  console.error('SYNC_URL is not configured for this scheduled workflow.');
  process.exit(2);
}

const base = rawBase || 'http://localhost:3000';
if (!secret) {
  console.error('SYNC_SECRET is not set. Export it first (it is the value configured on the server).');
  console.error('  SYNC_SECRET=… npm run sync:data');
  process.exit(2);
}

let endpoint;
try {
  const parsed = new URL(base);
  const localHttp = parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (
    (parsed.protocol !== 'https:' && !localHttp)
    || parsed.username
    || parsed.password
    || parsed.search
    || parsed.hash
    || (process.env.GITHUB_ACTIONS === 'true' && parsed.protocol !== 'https:')
  ) {
    throw new Error('unsafe target');
  }
  endpoint = `${parsed.toString().replace(/\/+$/, '')}/api/data/sync`;
} catch {
  console.error('SYNC_URL must be an HTTPS application URL without credentials, query parameters, or fragments; local HTTP is allowed outside GitHub Actions.');
  process.exit(2);
}

const tasks = flagValue('--tasks');
const failOnPartial = args.includes('--fail-on-partial');
const body = tasks
  ? { tasks: tasks.split(',').map((t) => t.trim()).filter(Boolean) }
  : {};

let res;
try {
  res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
} catch (err) {
  console.error(`Could not reach the configured sync endpoint: ${err instanceof Error ? err.name : 'unknown error'}`);
  console.error('The sync runs on the server, so the server must be reachable and configured.');
  process.exit(2);
}

const report = await res.json().catch(() => null);
if (!report) {
  console.error(`The endpoint answered ${res.status} without a JSON body.`);
  process.exit(2);
}

if (res.status === 401) {
  console.error('Rejected: the bearer token did not match the server’s SYNC_SECRET.');
  process.exit(1);
}

const pad = (text, width) => String(text).padEnd(width);
console.log(`Sync ${report.ranAt ?? ''} → ${report.finishedAt ?? ''}  (run #${report.runId ?? 'none'})`);
const skippedOverlap = typeof report.blocked === 'string' && report.blocked.startsWith('skipped_overlap');
if (report.blocked) console.log(`${skippedOverlap ? 'SKIPPED' : 'BLOCKED'}: ${report.blocked}`);

const tasksReport = report.tasks ?? [];
// A task held back because its tables do not exist yet is a documented prerequisite, not a
// run failure, so it is printed separately and does not affect the exit code.
const deferred = report.deferred ?? [];
if (tasksReport.length === 0) console.log('No task reported.');
for (const task of tasksReport) {
  console.log(
    `  ${pad(task.task, 15)} ${pad(task.status, 16)} wrote ${pad(task.rowsWritten, 7)} rejected ${pad(task.rowsRejected, 6)} newest ${task.observedAt ?? '—'}` +
      (task.error ? `  ${task.error.code}: ${task.error.message}` : ''),
  );
  const providerSamples = Object.values(task.metrics?.providerResponseMs ?? {})
    .flat()
    .filter((duration) => Number.isFinite(duration) && duration >= 0);
  if (providerSamples.length > 0) {
    const mean = Math.round(providerSamples.reduce((sum, duration) => sum + duration, 0) / providerSamples.length);
    console.log(`    provider attempts ${providerSamples.length}; mean ${mean} ms; max ${Math.max(...providerSamples)} ms`);
  }
  if (Number.isInteger(task.metrics?.observationsRetrieved)) {
    console.log(
      `    composites ${task.metrics.observationsRetrieved}; valid ${task.metrics.validObservationCount ?? '—'}; valid area ${task.metrics.validAreaCoveragePercent ?? '—'}%`,
    );
  }
  if (task.metrics?.unsupportedAreas?.length > 0) {
    console.log(`    unsupported areas: ${task.metrics.unsupportedAreas.join(', ')}`);
  }
}

for (const task of deferred) {
  console.log(`  ${pad(task.task, 15)} not run — ${task.reason}`);
}

const failed = (report.blocked && !skippedOverlap)
  || tasksReport.some((t) => t.status === 'failed')
  || (failOnPartial && tasksReport.some((t) => t.status === 'partial'));
if (failOnPartial && tasksReport.some((t) => t.status === 'partial')) {
  console.error('At least one selected task was partial; --fail-on-partial treats incomplete coverage as a failed run.');
}
process.exit(failed ? 1 : 0);
