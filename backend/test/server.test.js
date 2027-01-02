/**
 * Server-level checks: health, validation, CORS, body limits, error
 * sanitization and missing-credential behaviour. No provider is called.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');

const KEYS = ['NVIDIA_API_KEY', 'FINNHUB_API_KEY', 'ALPHA_VANTAGE_API_KEY', 'NEWS_API_KEY'];
const saved = {};
for (const name of KEYS) saved[name] = process.env[name];
process.env.NVIDIA_API_KEY = 'test-key';
process.env.FINNHUB_API_KEY = 'test-key';
process.env.ALPHA_VANTAGE_API_KEY = 'test-key';
process.env.NEWS_API_KEY = 'test-key';
process.env.CACHE_DISABLED = 'true';

let providerCalls = 0;
axios.defaults.adapter = async (config) => {
  providerCalls += 1;
  throw new Error(`Unexpected provider call in server test: ${String(config.url || '').split('?')[0]}`);
};

const app = require('../server');

let server;
let base;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const name of KEYS) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

test('health is lightweight, returns the expected shape and adds a request id', async () => {
  providerCalls = 0;
  const response = await fetch(`${base}/health`);
  assert.equal(response.status, 200);
  assert.ok(response.headers.get('x-request-id'));
  assert.equal(response.headers.get('x-powered-by'), null);
  const body = await response.json();
  assert.equal(body.status, 'ok');
  assert.equal(typeof body.message, 'string');
  assert.equal(typeof body.uptime, 'number');
  assert.equal(providerCalls, 0);
});

test('unknown API routes return a JSON 404', async () => {
  const response = await fetch(`${base}/api/does-not-exist`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Not found' });
});

test('malformed JSON is rejected without stack traces or internals', async () => {
  const response = await fetch(`${base}/api/research`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"company": '
  });
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.deepEqual(body, { error: 'Invalid request body' });
});

test('oversized request bodies are rejected with the documented limit', async () => {
  const response = await fetch(`${base}/api/research`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company: 'A'.repeat(150 * 1024) })
  });
  assert.equal(response.status, 413);
  const body = await response.json();
  assert.equal(body.error, 'Request body too large (max 100kb)');
  assert.deepEqual(Object.keys(body), ['error']);
});

test('research input is validated before any provider request', async () => {
  providerCalls = 0;
  const send = (payload) => fetch(`${base}/api/research`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const empty = await send({});
  assert.equal(empty.status, 400);
  assert.deepEqual(await empty.json(), { error: 'Company name or ticker is required' });

  const blank = await send({ company: '   ' });
  assert.equal(blank.status, 400);

  const wrongType = await send({ company: 123 });
  assert.equal(wrongType.status, 400);

  const tooLong = await send({ company: 'A'.repeat(61) });
  assert.equal(tooLong.status, 400);
  assert.deepEqual(await tooLong.json(), { error: 'Company name or ticker is too long (max 60 characters)' });

  assert.equal(providerCalls, 0);
});

test('CORS: local dev origins are allowed, unknown origins get no CORS headers', async () => {
  const allowed = await fetch(`${base}/health`, { headers: { Origin: 'http://localhost:3000' } });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:3000');

  const blocked = await fetch(`${base}/health`, { headers: { Origin: 'https://evil.example.org' } });
  assert.equal(blocked.status, 200);
  assert.equal(blocked.headers.get('access-control-allow-origin'), null);

  const preflight = await fetch(`${base}/api/research`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:3000', 'Access-Control-Request-Method': 'POST' }
  });
  assert.ok([200, 204].includes(preflight.status));
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:3000');
});

test('missing credentials degrade gracefully and keep secrets out of the response', async () => {
  providerCalls = 0;
  const backup = {};
  for (const name of ['FINNHUB_API_KEY', 'ALPHA_VANTAGE_API_KEY', 'NEWS_API_KEY', 'NVIDIA_API_KEY']) {
    backup[name] = process.env[name];
    delete process.env[name];
  }
  try {
    const response = await fetch(`${base}/api/research`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company: 'AAPL' })
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.financialMetrics.currentPrice, 'Unavailable');
    assert.equal(body.financialMetrics.marketCap, 'Unavailable');
    assert.equal(body.structuredMetrics.availability.price, false);
    assert.equal(body.provider, 'unavailable');
    assert.equal(body.aiAnalysis.decision, 'WATCHLIST');
    assert.ok(body.provenance.providerErrors.includes('nvidia'));
    assert.ok(body.provenance.providerErrors.includes('newsapi'));
    assert.equal(providerCalls, 0);
    assert.ok(!JSON.stringify(body).includes('test-key'));
  } finally {
    for (const [name, value] of Object.entries(backup)) process.env[name] = value;
  }
});
