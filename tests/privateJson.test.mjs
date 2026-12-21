import assert from 'node:assert/strict';
import { test } from 'node:test';
import { privateJson } from '../lib/privateJson.ts';

test('account responses forbid caching on success and failure', async () => {
  for (const status of [200, 400, 401, 403, 500, 503]) {
    const response = privateJson({ code: 'test' }, {
      status,
      headers: { 'cache-control': 'public', 'x-test': 'preserved' },
    });
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('x-test'), 'preserved');
    assert.deepEqual(await response.json(), { code: 'test' });
  }
});
