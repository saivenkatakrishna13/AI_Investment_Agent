/**
 * Route-level cache checks with deterministic provider fixtures and the cache
 * enabled. Verifies that repeated and concurrent identical requests share
 * provider work and that another ticker never reuses a cached result.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const cache = require('../services/cache');
const av = require('../services/alphaVantageService');

process.env.NVIDIA_API_KEY = 'test-key';
process.env.FINNHUB_API_KEY = 'test-key';
process.env.ALPHA_VANTAGE_API_KEY = 'test-key';
process.env.NEWS_API_KEY = 'test-key';
process.env.NVIDIA_MODEL = 'test-model';
process.env.ENABLE_TWELVE_DATA = 'false';
process.env.ENABLE_FMP = 'false';
delete process.env.CACHE_DISABLED;
process.env.AV_MIN_INTERVAL_MS = '0';

const AI_REPLY = {
  decision: 'INVEST',
  confidence: 70,
  summary: 'Grounded summary.',
  keyReasons: ['Reason'],
  risks: ['Risk'],
  newsSummary: 'Summary.',
  finalVerdict: 'Verdict.'
};

const PROFILES = {
  AAPL: { ticker: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ', currency: 'USD', marketCapitalization: 3000000 },
  MSFT: { ticker: 'MSFT', name: 'Microsoft Corporation', exchange: 'NASDAQ', currency: 'USD', marketCapitalization: 3100000 },
  NVDA: { ticker: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ', currency: 'USD', marketCapitalization: 4200000 }
};

const QUOTES = {
  AAPL: { c: 110, d: 10, dp: 10, pc: 100, h: 112, l: 108, o: 109, t: 1765500000 },
  MSFT: { c: 420, d: 3.5, dp: 0.84, pc: 416.5, h: 423, l: 415, o: 417, t: 1765500000 },
  NVDA: { c: 180, d: -1.2, dp: -0.66, pc: 181.2, h: 183, l: 178, o: 181, t: 1765500000 }
};

const NEWS = {
  AAPL: [{ title: 'Apple services revenue tops expectations', description: 'Subscriptions grow.', url: 'https://news.example.com/apple', publishedAt: '2026-12-11T09:00:00Z', source: { name: 'Reuters' } }],
  MSFT: [{ title: 'Microsoft Azure revenue accelerates', description: 'Cloud demand.', url: 'https://news.example.com/msft', publishedAt: '2026-12-11T09:00:00Z', source: { name: 'Reuters' } }],
  NVDA: [{ title: 'NVIDIA ships new accelerator', description: 'Data centre demand.', url: 'https://news.example.com/nvda', publishedAt: '2026-12-11T09:00:00Z', source: { name: 'Reuters' } }]
};

const counts = new Map();
const bump = (provider, symbol) => {
  const key = `${provider}:${symbol}`;
  counts.set(key, (counts.get(key) || 0) + 1);
};
const countOf = (provider, symbol) => counts.get(`${provider}:${symbol}`) || 0;

const ok = (data) => ({ data, status: 200, statusText: 'OK', headers: {}, config: {} });

const symbolFrom = (url) => {
  const match = url.match(/symbol=([A-Za-z.]+)/);
  if (match) return match[1].toUpperCase();
  const q = url.match(/[?&]q=([^&]+)/);
  if (q) return decodeURIComponent(q[1]).toUpperCase();
  return 'AAPL';
};

axios.defaults.adapter = async (config) => {
  const url = config.url || '';
  if (url.includes('newsapi.org')) {
    const q = decodeURIComponent((url.match(/[?&]q=([^&]+)/) || [])[1] || 'AAPL').toUpperCase();
    bump('newsapi', q);
    return ok({ status: 'ok', articles: NEWS[q] || NEWS.AAPL });
  }
  if (url.includes('integrate.api.nvidia.com')) {
    const body = JSON.parse(config.data || '{}');
    const prompt = body.messages.map((m) => m.content).join('\n');
    const context = JSON.parse(prompt.slice(prompt.indexOf('Context Data:') + 'Context Data:'.length));
    bump('nvidia', context.company);
    return ok({ choices: [{ message: { content: JSON.stringify(AI_REPLY) } }] });
  }
  if (url.includes('stlouisfed.org')) throw new Error('FRED must stay offline');
  const symbol = symbolFrom(url);
  if (url.includes('/search')) {
    bump('search', symbol);
    return ok({ result: [{ symbol, description: PROFILES[symbol]?.name || symbol, type: 'Common Stock' }] });
  }
  if (url.includes('stock/profile2')) {
    bump('profile', symbol);
    return ok(PROFILES[symbol] || {});
  }
  if (url.includes('/quote?')) {
    bump('quote', symbol);
    return ok(QUOTES[symbol] || {});
  }
  if (url.includes('/stock/metric')) {
    bump('metric', symbol);
    return ok({ metric: { peTTM: 30.5, epsTTM: 3.28 } });
  }
  if (url.includes('/company-news')) {
    bump('finnNews', symbol);
    return ok([]);
  }
  if (url.includes('function=OVERVIEW')) {
    bump('avOverview', symbol);
    return ok({});
  }
  if (url.includes('function=GLOBAL_QUOTE')) {
    bump('avQuote', symbol);
    return ok({});
  }
  if (url.includes('function=TIME_SERIES_DAILY')) {
    bump('avHistory', symbol);
    return ok({
      'Time Series (Daily)': {
        '2026-12-10': { '4. close': '99.00' },
        '2026-12-11': { '4. close': '100.00' }
      }
    });
  }
  throw new Error(`Unexpected provider URL in caching test: ${url}`);
};

const app = require('../server');
let server;
let base;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => new Promise((resolve) => server.close(resolve)));

test.beforeEach(() => {
  cache.clear();
  cache.resetStats();
  av.__resetForTests();
  counts.clear();
});

const research = async (company) => {
  const response = await fetch(`${base}/api/research`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company })
  });
  return { status: response.status, body: await response.json() };
};

test('a repeated identical research request reuses provider and AI results', async () => {
  const first = await research('AAPL');
  const second = await research('AAPL');
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);

  for (const provider of ['profile', 'quote', 'metric', 'finnNews', 'avOverview', 'avQuote', 'avHistory', 'newsapi', 'nvidia']) {
    assert.equal(countOf(provider, 'AAPL'), 1, `${provider} should be requested once`);
  }
  assert.deepEqual(second.body.financialMetrics, first.body.financialMetrics);
  assert.equal(second.body.decision, first.body.decision);
  assert.notEqual(second.body.provenance.requestId, first.body.provenance.requestId);
  assert.ok(cache.stats().hits >= 8);
});

test('concurrent identical requests share one in-flight provider fetch', async () => {
  const responses = await Promise.all([research('MSFT'), research('MSFT'), research('MSFT')]);
  for (const response of responses) assert.equal(response.status, 200);
  for (const provider of ['profile', 'quote', 'metric', 'finnNews', 'avOverview', 'avQuote', 'avHistory', 'newsapi', 'nvidia']) {
    assert.equal(countOf(provider, 'MSFT'), 1, `${provider} should be fetched once`);
  }
  assert.ok(responses.every((r) => r.body.structuredMetrics.quote.price === 420));
});

test('a different ticker never reuses another company\'s cached data', async () => {
  const apple = await research('AAPL');
  const nvidia = await research('NVDA');
  assert.equal(apple.body.structuredMetrics.quote.price, 110);
  assert.equal(nvidia.body.structuredMetrics.quote.price, 180);
  assert.equal(nvidia.body.company.name, 'NVIDIA Corporation');
  assert.equal(countOf('profile', 'AAPL'), 1);
  assert.equal(countOf('profile', 'NVDA'), 1);
  assert.equal(countOf('quote', 'NVDA'), 1);
  assert.equal(countOf('nvidia', 'NVDA'), 1);
});

test('provider failure is not cached: a retry can succeed', async () => {
  // First run fails at the AI stage; the market data must still be returned.
  const original = axios.defaults.adapter;
  let failAi = true;
  axios.defaults.adapter = async (config) => {
    if (failAi && String(config.url || '').includes('integrate.api.nvidia.com')) {
      const err = new Error('Request failed with status code 503');
      err.response = { status: 503, data: { error: 'unavailable' } };
      throw err;
    }
    return original(config);
  };
  try {
    const failed = await research('AAPL');
    assert.equal(failed.status, 200);
    assert.equal(failed.body.provider, 'unavailable');
    assert.equal(failed.body.structuredMetrics.quote.price, 110);

    failAi = false;
    const retried = await research('AAPL');
    assert.equal(retried.status, 200);
    assert.equal(retried.body.provider, 'NVIDIA NIM (test-model)');
    assert.equal(retried.body.decision, 'INVEST');
    // Market data came from cache; only the failed AI request was retried.
    assert.equal(countOf('profile', 'AAPL'), 1);
    assert.equal(countOf('newsapi', 'AAPL'), 1);
    assert.equal(countOf('nvidia', 'AAPL'), 1); // failed call is never stored
  } finally {
    axios.defaults.adapter = original;
  }
});
