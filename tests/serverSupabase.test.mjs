import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { verifyCaller } from '../lib/serverSupabase.ts';

test('verified callers keep their own bearer token on database requests', async () => {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push({ path: req.url, authorization: req.headers.authorization });
    res.setHeader('content-type', 'application/json');
    if (req.url === '/auth/v1/user') {
      if (req.headers.authorization === 'Bearer invalid') {
        res.writeHead(401).end(JSON.stringify({ message: 'Invalid token' }));
      } else {
        res.end(JSON.stringify({ id: req.headers.authorization === 'Bearer first' ? 'user-1' : 'user-2', email: null }));
      }
    } else {
      res.end('[]');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  const request = token => new Request('http://localhost/api/analyze', {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  try {
    assert.equal((await verifyCaller(request())).status, 401);
    assert.equal((await verifyCaller(request('invalid'))).ok, false);
    const first = await verifyCaller(request('first'));
    const second = await verifyCaller(request('second'));
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    await first.dataClient.from('datasets').select('id');
    await second.dataClient.from('datasets').select('id');
    const databaseRequests = seen.filter(r => r.path.startsWith('/rest/v1/datasets'));
    assert.deepEqual(databaseRequests.map(r => r.authorization), ['Bearer first', 'Bearer second']);
  } finally {
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
    await new Promise(resolve => server.close(resolve));
  }
});
