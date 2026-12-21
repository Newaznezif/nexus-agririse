import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const ts = require('typescript');
require.extensions['.ts'] = (loaded, filename) => loaded._compile(ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);

const protection = require('../lib/aiRequestProtection.ts');
const originalLoad = Module._load;
function loadWithMocks(path, mocks) {
  Module._load = function (name, ...args) {
    return Object.hasOwn(mocks, name) ? mocks[name] : originalLoad.call(this, name, ...args);
  };
  try { return require(path); } finally { Module._load = originalLoad; }
}

test('bounded body enforces byte limits with and without Content-Length', async () => {
  const request = (body, headers = {}) => new Request('http://localhost', { method: 'POST', body, headers });
  assert.equal((await protection.readBoundedText(request('éé'), 3)).status, 413);
  assert.equal((await protection.readBoundedText(request('x', { 'content-length': '999' }), 8)).status, 413);
  assert.equal((await protection.readBoundedText(request('x', { 'content-length': 'bad' }), 8)).status, 400);
  assert.equal((await protection.readBoundedText(request('é'), 2)).text, 'é');
  assert.equal(protection.validAnalysisDataset([{ price: 2 }]), true);
  assert.equal(protection.validAnalysisDataset([{ price: { nested: true } }]), false);
  assert.equal(protection.validAnalysisDataset([{ text: 'x'.repeat(40_000) }]), false);
  assert.equal(protection.validAnalysisDataset(Array(5001).fill({ price: 2 })), false);
});

test('analysis denies unauthorized, oversized, cross-account, limited and unavailable requests', async () => {
  let quota = true;
  let calls = 0;
  let rpcCalls = 0;
  const route = loadWithMocks('../app/api/analyze/route.ts', {
    '@/lib/privateJson': require('../lib/privateJson.ts'),
    '@/lib/aiRequestProtection': protection,
    '@/lib/serverSupabase': { verifyCaller: async req => req.headers.get('authorization') === 'Bearer test'
      ? { ok: true, userId: 'A', dataClient: { rpc: async () => { rpcCalls++; return quota === null ? { error: 'unavailable' } : { data: quota }; } } }
      : { ok: false, status: 401, code: 'unauthenticated', message: 'Authentication required' } },
    '@/services/database': { verifyDatasetOwnership: async id => ({ owned: id === 'own' }), saveInsight: async () => ({ error: null }) },
    '@/services/ai': { generateAgribusinessInsight: async () => { calls++; return {}; } },
  });
  const send = (body, auth = true) => route.POST(new Request('http://localhost/api/analyze', {
    method: 'POST', headers: auth ? { authorization: 'Bearer test' } : {}, body: JSON.stringify(body),
  }));
  assert.equal((await send({ dataset: [{ price: 1 }] }, false)).status, 401);
  assert.equal((await send({ dataset: [{ text: 'x'.repeat(300_000) }] })).status, 413);
  assert.equal((await send({ dataset: [null] })).status, 400);
  assert.equal((await send({ dataset: [{ price: 1 }], datasetId: 'other' })).status, 403);
  assert.equal(rpcCalls, 0);
  quota = false;
  assert.equal((await send({ dataset: [{ price: 1 }] })).status, 429);
  quota = null;
  assert.equal((await send({ dataset: [{ price: 1 }] })).status, 503);
  assert.equal(calls, 0);
  quota = true;
  assert.equal((await send({ dataset: [{ price: 1 }], datasetId: 'own' })).status, 200);
  assert.equal(calls, 1);
});

test('sync diagnostics require the operator secret and never query for normal users', async () => {
  let queries = 0;
  const previous = process.env.SYNC_SECRET;
  process.env.SYNC_SECRET = 'synthetic-operator-secret';
  const route = loadWithMocks('../app/api/data/sync/route.ts', {
    '@/lib/syncAuthorization': require('../lib/syncAuthorization.ts'),
    '@/lib/data/api': { errorResponse: () => { throw new Error('unexpected'); } },
    '@/lib/data/sync': { SYNC_TASK_KEYS: [], GATED_SYNC_TASKS: [], runSync: () => { throw new Error('sync must never run'); } },
    '@/lib/supabaseAdmin': { isSyncConfigured: () => ({ ok: true }), getSyncClient: () => ({
      schema: () => ({ from: () => ({ select: () => ({ limit: async n => { assert.equal(n, 1); queries++; return { error: null }; } }) }) }),
    }) },
  });
  try {
    const get = token => route.GET(new Request('http://localhost/api/data/sync', {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }));
    assert.equal((await get()).status, 401);
    assert.equal((await get('ordinary-user-token')).status, 401);
    assert.equal(queries, 0);
    assert.equal((await get('synthetic-operator-secret')).status, 200);
    assert.equal(queries, 4);
    assert.equal((await route.POST(new Request('http://localhost', { method: 'POST' }))).status, 401);
  } finally {
    if (previous === undefined) delete process.env.SYNC_SECRET;
    else process.env.SYNC_SECRET = previous;
  }
});

test('private storage uses scoped authenticated downloads and persists paths only', async () => {
  const paths = [];
  const storage = loadWithMocks('../services/storage.ts', {
    '@/lib/supabaseClient': { getSupabase: () => ({ storage: { from: bucket => {
      assert.equal(bucket, 'datasets');
      return {
        upload: async path => ({ data: { path }, error: null }),
        download: async path => { paths.push(path); return { data: 'synthetic-file', error: null }; },
      };
    } } }) },
  });
  const uploaded = await storage.uploadFile('A', { name: 'data.csv' });
  assert.match(uploaded.path, /^A\//);
  assert.equal((await storage.downloadDatasetFile('B', uploaded.path)).error instanceof Error, true);
  assert.equal((await storage.downloadDatasetFile('A', 'A/../other')).error instanceof Error, true);
  for (const path of ['A/%2e%2e', 'A/\\evil', 'A/.']) {
    assert.equal((await storage.downloadDatasetFile('A', path)).error instanceof Error, true);
  }
  assert.equal(paths.length, 0);
  assert.equal((await storage.downloadDatasetFile('A', uploaded.path)).data, 'synthetic-file');
  assert.deepEqual(paths, [uploaded.path]);
});

test('persisted vegetation API never returns raw sync errors', async () => {
  const secret = 'SYNTHETIC_PRIVATE_DIAGNOSTIC';
  const observation = {
    observed_on: '2020-01-01', aggregate_status: 'available', value_kind: 'estimated',
    mean_ndvi: 0.4, median_ndvi: 0.4, intersecting_pixel_count: 10, valid_pixel_count: 9,
    grid_coverage_percent: 100, valid_coverage_percent: 90, effective_resolution_m: 232,
    source_name: 'Fixture', source_url: 'https://example.org', source_license: 'Fixture',
    source_methodology: 'Fixture', retrieved_at: '2020-01-02T00:00:00Z',
  };
  const client = { schema: () => ({ from: table => {
    const builder = {
      select: () => builder, eq: () => builder, order: () => builder,
      limit: n => n === 100 ? Promise.resolve({ data: [{
        error_message: secret, detail: { tasks: [{ task: 'modis-vegetation', status: 'failed', errorMessage: secret }] },
      }], error: null }) : builder,
      maybeSingle: async () => ({ data: table === 'modis_area_observations' ? observation
        : table === 'modis_composite_catalog' ? { observed_on: '2020-01-01' } : null, error: null }),
    };
    return builder;
  } }) };
  const route = loadWithMocks('../app/api/data/vegetation/persisted/route.ts', {
    '@/lib/supabaseAdmin': { isSyncConfigured: () => ({ ok: true }), getSyncClient: () => client },
    '@/lib/data/vegetationBoundaries': { getEthiopiaAdm1Boundaries: async () => ({ ok: true, value: [{ name: 'Test', shapeId: '1' }] }) },
    '@/lib/data/vegetationAreas': { ETHIOPIA_ADM1_NAMES: ['Test'], ETHIOPIA_ADM1_BOUNDARIES: { revision: 'test' } },
    '@/lib/data/persistedVegetation': require('../lib/data/persistedVegetation.ts'),
    '@/lib/data/vegetationMonitoring': require('../lib/data/vegetationMonitoring.ts'),
  });
  const response = await route.GET({ nextUrl: new URL('http://localhost/?region=Test') });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(JSON.stringify(body).includes(secret), false);
  assert.equal(body.data.operations.lastError, 'The latest vegetation sync did not complete successfully.');
  assert.equal(body.data.operations.lastErrorCode, 'vegetation_sync_failed');
  const diagnostics = require('../lib/data/publicDiagnostics.ts');
  assert.equal(diagnostics.publicSyncErrorCode(secret), 'sync_failed');
  assert.equal(diagnostics.publicSyncError(secret).includes(secret), false);
});
