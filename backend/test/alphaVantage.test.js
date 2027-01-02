const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const av = require('../services/alphaVantageService');

process.env.ALPHA_VANTAGE_API_KEY = 'av-test-key';
process.env.CACHE_DISABLED = 'true';
process.env.AV_MIN_INTERVAL_MS = '0';

const httpError = (status, data = {}) => {
  const err = new Error(`Request failed with status code ${status}`);
  err.response = { status, data };
  return err;
};

test.beforeEach(() => {
  av.__resetForTests();
});

test('a 200 body with Note is a rate limit and stops further calls for the cooldown', async (t) => {
  process.env.AV_QUOTA_COOLDOWN_SEC = '60';
  t.after(() => delete process.env.AV_QUOTA_COOLDOWN_SEC);
  const get = t.mock.method(axios, 'get', async () => ({
    data: { Note: 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.' }
  }));

  const overview = await av.getCompanyOverview('AAPL');
  assert.equal(overview.isRateLimited, true);
  assert.equal(overview.providerStatus, 'rate_limited');
  assert.match(overview.reason, /rate limit/i);
  assert.equal(get.mock.callCount(), 1);

  const quote = await av.getGlobalQuote('AAPL');
  assert.equal(quote.isRateLimited, true);
  const history = await av.getHistoricalPrices('AAPL');
  assert.equal(history.isRateLimited, true);
  // Quota guard: no further provider requests after the limit was seen.
  assert.equal(get.mock.callCount(), 1);
  assert.equal(av.quotaActive(), true);
});

test('HTTP 429, 401, 403 and 5xx map to distinct provider statuses', async (t) => {
  t.mock.method(axios, 'get', async () => {
    throw httpError(429);
  });
  const limited = await av.getCompanyOverview('AAPL');
  assert.equal(limited.isRateLimited, true);
  assert.equal(limited.providerStatus, 'rate_limited');

  av.__resetForTests();
  t.mock.method(axios, 'get', async () => {
    throw httpError(401);
  });
  const unauthorized = await av.getHistoricalPrices('AAPL');
  assert.equal(unauthorized.providerStatus, 'unauthorized');
  assert.equal(unauthorized.isRateLimited, undefined);
  assert.ok(!JSON.stringify(unauthorized).includes('av-test-key'));
  assert.ok(!/https?:\/\//.test(JSON.stringify(unauthorized)));

  av.__resetForTests();
  t.mock.method(axios, 'get', async () => {
    throw httpError(403);
  });
  assert.equal((await av.getCompanyOverview('AAPL')).providerStatus, 'unauthorized');

  av.__resetForTests();
  t.mock.method(axios, 'get', async () => {
    throw httpError(500);
  });
  const server = await av.getCompanyOverview('AAPL');
  assert.equal(server.providerStatus, 'provider_error');
  assert.match(server.reason, /HTTP 500/);
});

test('a network timeout is reported without the provider URL or key', async (t) => {
  t.mock.method(axios, 'get', async () => {
    const err = new Error('timeout of 10000ms exceeded');
    err.code = 'ECONNABORTED';
    throw err;
  });
  const result = await av.getGlobalQuote('AAPL');
  assert.equal(result.providerStatus, 'timeout');
  assert.equal(result.reason, 'Alpha Vantage request timed out.');
});

test('a 200 Error Message is not forwarded to the client', async (t) => {
  t.mock.method(axios, 'get', async () => ({
    data: { 'Error Message': 'Invalid API call. Internal hint: av-test-key' }
  }));
  const result = await av.getCompanyOverview('AAPL');
  assert.equal(result.providerStatus, 'provider_error');
  assert.equal(result.reason, 'Alpha Vantage rejected the request.');
  assert.ok(!JSON.stringify(result).includes('av-test-key'));
});

test('no automatic retry happens on a server error', async (t) => {
  const get = t.mock.method(axios, 'get', async () => {
    throw httpError(502);
  });
  await av.getHistoricalPrices('AAPL');
  assert.equal(get.mock.callCount(), 1);
});

test('a missing API key throws a clear error', async () => {
  const previous = process.env.ALPHA_VANTAGE_API_KEY;
  delete process.env.ALPHA_VANTAGE_API_KEY;
  try {
    await assert.rejects(av.getCompanyOverview('AAPL'), /Alpha Vantage API key is missing/);
  } finally {
    process.env.ALPHA_VANTAGE_API_KEY = previous;
  }
});

test('normalizeHistory validates dates, closes and order', () => {
  const data = {
    'Time Series (Daily)': {
      '2026-12-11': { '4. close': '100.00' },
      '2026-12-09': { '4. close': '97.50' },
      '2026-12-10': { '4. close': '99.00' },
      'bad-date': { '4. close': '50' },
      '2026-13-45': { '4. close': '50' },
      '2026-12-08': { '4. close': '0' },
      '2026-12-07': { '4. close': '-5' },
      '2026-12-06': { '4. close': 'abc' },
      '2026-12-05': {},
      '2027-01-05': { '4. close': '110' }
    }
  };
  const result = av.normalizeHistory(data, { today: '2026-12-31' });
  assert.equal(result.status, 'available');
  assert.deepEqual(result.points, [
    { date: '2026-12-09', price: 97.5 },
    { date: '2026-12-10', price: 99 },
    { date: '2026-12-11', price: 100 }
  ]);
});

test('normalizeHistory reports rate limits, missing series and empty usable data', () => {
  const rateLimited = av.normalizeHistory({
    isRateLimited: true,
    reason: 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.'
  });
  assert.equal(rateLimited.status, 'rate_limited');
  assert.deepEqual(rateLimited.points, []);
  assert.match(rateLimited.reason, /rate limit/i);

  assert.equal(av.normalizeHistory({}).status, 'unavailable');
  assert.equal(av.normalizeHistory({ 'Time Series (Daily)': {} }).status, 'unavailable');
  assert.equal(av.normalizeHistory({ 'Time Series (Daily)': { '2026-12-10': { '4. close': '0' } } }).status, 'unavailable');
  assert.equal(av.normalizeHistory({ 'Error Message': 'Invalid API call' }).status, 'unavailable');
  assert.equal(av.normalizeHistory({ providerStatus: 'unauthorized', reason: 'x' }).status, 'unavailable');
  assert.equal(av.normalizeHistory(null).status, 'unavailable');
});

test('normalizeHistory keeps the most recent 126 points in ascending order', () => {
  const series = {};
  const start = Date.UTC(2026, 0, 1);
  for (let i = 0; i < 200; i += 1) {
    const date = new Date(start + i * 86400000).toISOString().slice(0, 10);
    series[date] = { '4. close': String(100 + i) };
  }
  const result = av.normalizeHistory({ 'Time Series (Daily)': series }, { today: '2026-12-31' });
  assert.equal(result.points.length, 126);
  assert.equal(result.points[0].date, new Date(start + 74 * 86400000).toISOString().slice(0, 10));
  assert.equal(result.points.at(-1).date, new Date(start + 199 * 86400000).toISOString().slice(0, 10));
  assert.ok(result.points[0].price < result.points.at(-1).price);
});

test('concurrent calls are spaced by the provider minimum interval', async (t) => {
  process.env.AV_MIN_INTERVAL_MS = '40';
  t.after(() => { process.env.AV_MIN_INTERVAL_MS = '0'; });
  const stamps = [];
  const get = t.mock.method(axios, 'get', async () => {
    stamps.push(Date.now());
    return { data: {} };
  });
  await Promise.all([av.getCompanyOverview('AAA'), av.getGlobalQuote('BBB'), av.getHistoricalPrices('CCC')]);
  assert.equal(get.mock.callCount(), 3);
  assert.equal(stamps.length, 3);
  assert.ok(stamps[1] - stamps[0] >= 30, 'second call must wait for the interval');
  assert.ok(stamps[2] - stamps[1] >= 30, 'third call must wait for the interval');
});

test('a per-second throttle note gets one retry after a short pause and keeps the result', async (t) => {
  process.env.AV_BURST_COOLDOWN_MS = '10';
  t.after(() => delete process.env.AV_BURST_COOLDOWN_MS);
  let calls = 0;
  t.mock.method(axios, 'get', async () => {
    calls += 1;
    if (calls === 1) {
      return {
        data: {
          Note: 'Thank you for using Alpha Vantage! Please consider spreading out your free API requests more sparingly (1 request per second).'
        }
      };
    }
    return { data: { Name: 'Apple Inc.', Symbol: 'AAPL' } };
  });
  const result = await av.getCompanyOverview('AAPL');
  assert.equal(calls, 2);
  assert.equal(result.Name, 'Apple Inc.');
  // A successful retry clears the burst pause for the next queued call.
  assert.equal(av.quotaActive(), false);
});

test('a daily quota note is never retried', async (t) => {
  let calls = 0;
  t.mock.method(axios, 'get', async () => {
    calls += 1;
    return { data: { Note: 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.' } };
  });
  const limited = await av.getCompanyOverview('AAPL');
  assert.equal(calls, 1);
  assert.equal(limited.isRateLimited, true);
  assert.equal(limited.providerStatus, 'rate_limited');
  const again = await av.getCompanyOverview('MSFT');
  assert.equal(again.isRateLimited, true);
  assert.equal(calls, 1);
});

test('a plan restriction is cached for one endpoint only', async t => {
  const get = t.mock.method(axios, 'get', async () => ({ data: { Information: 'This is a premium endpoint.' } }));
  assert.equal((await av.getCompanyOverview('AAPL')).providerStatus, 'plan_restricted');
  assert.equal((await av.getCompanyOverview('MSFT')).providerStatus, 'plan_restricted');
  assert.equal(get.mock.callCount(), 1);
  assert.equal(av.quotaActive(), false);
});

test('provider notices never echo secrets or incorrectly start a shared cooldown', async t => {
  t.mock.method(axios, 'get', async () => ({ data: { Information: 'Invalid API key av-test-key' } }));
  const result = await av.getGlobalQuote('AAPL');
  assert.equal(result.providerStatus, 'unauthorized');
  assert.doesNotMatch(result.reason, /av-test-key/);
  assert.equal(av.quotaActive(), false);
});

test('reject mismatched Alpha Vantage instruments', async t => {
  t.mock.method(axios, 'get', async () => ({data: { 'Meta Data': { '2. Symbol': 'MSFT' } }}));
  assert.equal((await av.getHistoricalPrices('AAPL')).providerStatus, 'invalid_response');
});

test('impossible calendar dates and malformed prices are dropped', () => {
  const result = av.normalizeHistory({'Time Series (Daily)': {
    '2024-02-31': {'4. close': '99'}, '2024-02-27': {'4. close': '93bad'},
    '2024-02-29': {'4. close': '94.5'}
  }});
  assert.deepEqual(result.points, [{date: '2024-02-29', price: 94.5}]);
});

test('marketing text about premium endpoints does not make a throttle a plan restriction', async t => {
  process.env.AV_BURST_COOLDOWN_MS = '10';
  t.after(() => delete process.env.AV_BURST_COOLDOWN_MS);
  let calls = 0;
  t.mock.method(axios, 'get', async () => ++calls === 1
    ? { data: { Information: 'Please spread out requests (1 request per second). Upgrade to lift the daily limit and unlock all premium endpoints.' } }
    : { data: { 'Global Quote': { '05. price': '123' } } });
  assert.equal((await av.getGlobalQuote('AAPL'))['05. price'], '123');
  assert.equal(calls, 2);
});
