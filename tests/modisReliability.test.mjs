import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (loaded, filename) => {
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  loaded._compile(compiled.outputText, filename);
};

test('HTTP retries transient responses and emits URL-free request metrics', async () => {
  const originalFetch = globalThis.fetch;
  const originalInfo = console.info;
  const metrics = [];
  const callbacks = [];
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) return new Response('busy', { status: 503, headers: { 'retry-after': '0' } });
    return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  console.info = (message) => metrics.push(JSON.parse(message));

  try {
    const { httpJson } = require(fileURLToPath(new URL('../lib/data/http.ts', import.meta.url)));
    const result = await httpJson('https://example.test/private?token=must-not-log', {
      timeoutMs: 1_000,
      retries: 1,
      metricOperation: 'modis_test',
      onMetric: (metric) => callbacks.push(metric),
    });

    assert.equal(result.ok, true);
    assert.equal(calls, 2);
    assert.deepEqual(metrics.map((metric) => metric.status), [503, 200]);
    assert.deepEqual(callbacks.map((metric) => metric.status), [503, 200]);
    assert.equal(metrics.every((metric) => metric.operation === 'modis_test'), true);
    assert.equal(JSON.stringify(metrics).includes('must-not-log'), false);
    assert.equal(JSON.stringify(metrics).includes('example.test'), false);
  } finally {
    globalThis.fetch = originalFetch;
    console.info = originalInfo;
  }
});

test('area sync selection skips subset retrieval when no newer composite exists', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return new Response(JSON.stringify({
      dates: [{ modis_date: 'A2026161', calendar_date: '2026-06-10' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  try {
    const { getModisAreaVegetation } = require(fileURLToPath(new URL('../lib/data/modisNdvi.ts', import.meta.url)));
    const result = await getModisAreaVegetation({
      label: 'Test area',
      scope: 'admin1',
      boundaryId: 'test-boundary',
      geometry: {
        type: 'Polygon',
        coordinates: [[[38.6, 8.9], [38.7, 8.9], [38.7, 9.0], [38.6, 9.0], [38.6, 8.9]]],
      },
      boundarySource: 'synthetic test boundary',
      boundaryRevision: 'test-revision',
      boundaryLicense: 'synthetic',
    }, false, { historyLimit: 2, afterDate: '2026-06-10' });

    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'no_data');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].includes('/dates?'), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('area date catalog reuses the process cache for repeated boundary checks', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({
      dates: [{ modis_date: 'A2026161', calendar_date: '2026-06-10' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  try {
    const { getModisAreaCompositeDates } = require(fileURLToPath(new URL('../lib/data/modisNdvi.ts', import.meta.url)));
    const request = {
      label: 'Cache test area',
      scope: 'admin1',
      boundaryId: 'cache-test-boundary',
      geometry: {
        type: 'Polygon',
        coordinates: [[[38.61, 8.91], [38.71, 8.91], [38.71, 9.01], [38.61, 9.01], [38.61, 8.91]]],
      },
      boundarySource: 'synthetic test boundary',
      boundaryRevision: 'cache-test-revision',
      boundaryLicense: 'synthetic',
    };

    const first = await getModisAreaCompositeDates(request);
    const second = await getModisAreaCompositeDates(request);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(first.provenance.servedFromCache, false);
    assert.equal(second.provenance.servedFromCache, true);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sync runner treats a 202 overlap stand-down as a successful skip', async () => {
  const server = createServer((_request, response) => {
    response.writeHead(202, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ blocked: 'skipped_overlap: another run holds the lease', tasks: [], deferred: [] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  try {
    const script = fileURLToPath(new URL('../scripts/run-sync.mjs', import.meta.url));
    const output = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [script], {
        env: {
          ...process.env,
          GITHUB_ACTIONS: 'false',
          SYNC_URL: `http://127.0.0.1:${address.port}`,
          SYNC_SECRET: 'test-secret-not-a-production-credential',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let text = '';
      child.stdout.setEncoding('utf8').on('data', (chunk) => { text += chunk; });
      child.stderr.setEncoding('utf8').on('data', (chunk) => { text += chunk; });
      child.once('error', reject);
      child.once('close', (code) => resolve({ code, text }));
    });

    assert.equal(output.code, 0);
    assert.match(output.text, /SKIPPED: skipped_overlap/);
  } finally {
    server.close();
  }
});
