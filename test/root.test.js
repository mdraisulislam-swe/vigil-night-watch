// GET / status page (presentation only) and the official endpoints beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/server.js';

test('GET / serves the status page; /health and /decide are unchanged', async () => {
  const srv = app.listen(0);
  try {
    const U = `http://127.0.0.1:${srv.address().port}`;
    const r = await fetch(U + '/');
    const html = await r.text();
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    for (const s of ['VIGIL', 'online', 'GET /health', 'POST /decide', 'fraud']) assert.ok(html.includes(s), s);
    assert.ok(!/LLM_API_KEY|process\.env|sk-/i.test(html));
    const h = await fetch(U + '/health');
    assert.deepEqual([h.status, await h.json()], [200, { status: 'ok' }]);
    const d = await fetch(U + '/decide', { method: 'POST', body: '{' });
    assert.deepEqual([d.status, await d.json()], [400, { error: 'MALFORMED_JSON' }]);
  } finally { srv.close(); }
});
