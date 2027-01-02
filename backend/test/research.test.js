/**
 * Research endpoint tests with deterministic provider fixtures.
 * No network calls: a mock axios adapter answers every provider URL.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');

process.env.NVIDIA_API_KEY = 'test-key';
process.env.FINNHUB_API_KEY = 'test-key';
process.env.ALPHA_VANTAGE_API_KEY = 'test-key';
process.env.NEWS_API_KEY = 'test-key';
process.env.NVIDIA_MODEL = 'test-model';
// Keep provider calls visible to the fixtures in this file (no cache reuse).
process.env.CACHE_DISABLED = 'true';
process.env.AV_MIN_INTERVAL_MS = '0';

const AI_REPLY = {
  decision: 'INVEST',
  confidence: 0.82,
  summary: 'Services growth and cash returns support the multiple.',
  keyReasons: ['Services revenue is durable'],
  risks: ['Hardware cycle is soft'],
  newsSummary: 'Coverage is positive on services.',
  finalVerdict: 'Position sizing matters more than conviction.'
};

const NEWS = {
  status: 'ok',
  articles: [
    {
      title: 'Apple services revenue tops expectations as installed base hits a record',
      description: 'Subscription growth across iCloud, Music and the App Store.',
      url: 'https://news.example.com/apple-services?utm_source=rss&utm_medium=feed',
      publishedAt: '2026-12-11T09:00:00Z',
      source: { name: 'Reuters' }
    },
    {
      // Same headline, different URL: must be deduplicated.
      title: 'Apple services revenue tops expectations as installed base hits a record',
      description: 'Aggregated copy of the same story.',
      url: 'https://aggregator.example.com/story/9981',
      publishedAt: '2026-12-11T10:30:00Z',
      source: { name: 'Aggregator' }
    },
    {
      // Unrelated product story: must stay out of company coverage.
      title: 'Best Android phones of 2026 for every budget',
      description: 'Our picks for Samsung, Pixel and OnePlus handsets.',
      url: 'https://news.example.com/android-phones',
      publishedAt: '2026-12-10T08:00:00Z',
      source: { name: 'Gadget Weekly' }
    },
    {
      // Unrelated art event.
      title: 'Winter art fair opens downtown with 40 galleries',
      description: 'A weekend of painting, sculpture and talks.',
      url: 'https://news.example.com/art-fair',
      publishedAt: '2026-12-09T12:00:00Z',
      source: { name: 'City Paper' }
    },
    {
      title: 'Apple supplier plans new plant in Vietnam',
      description: 'The assembler will add capacity for wearable components.',
      url: 'https://news.example.com/apple-supplier-vietnam',
      publishedAt: '2026-12-08T07:15:00Z',
      source: { name: 'Bloomberg' }
    }
  ]
};

let scenario = 'usd';
const calls = [];
const aiPayloads = [];

const ok = (data) => ({ data, status: 200, statusText: 'OK', headers: {}, config: {} });

const profileFor = () => {
  if (scenario === 'inr') {
    return {
      name: 'Tata Consultancy Services Limited',
      exchange: 'NSE',
      currency: 'INR',
      marketCapitalization: 12000000
    };
  }
  return {
    name: 'Apple Inc.',
    exchange: 'NASDAQ NMS - GLOBAL MARKET',
    currency: 'USD',
    marketCapitalization: 3000000
  };
};

axios.defaults.adapter = async (config) => {
  const url = config.url || '';
  calls.push(url);

  if (url.includes('newsapi.org')) return ok(NEWS);
  if (url.includes('integrate.api.nvidia.com')) {
    if (scenario === 'ai-outage') {
      const err = new Error('Request failed with status code 503');
      err.response = { status: 503, data: { error: 'service unavailable' } };
      throw err;
    }
    if (typeof config.data === 'string') aiPayloads.push(JSON.parse(config.data));
    return ok({ choices: [{ message: { content: JSON.stringify(AI_REPLY) } }] });
  }

  if (url.includes('/stock/profile2')) return ok(profileFor());

  if (url.includes('/quote')) {
    if (scenario === 'inr') {
      return ok({ c: 3500, d: 10, dp: 0.29, pc: 3490, h: 3520, l: 3475, o: 3480, t: 1765500000 });
    }
    return ok({ c: 100, d: -2, dp: -1.96, pc: 102, h: 103, l: 99, o: 101, t: 1765500000 });
  }

  if (url.includes('/stock/metric')) {
    return ok({ metric: { peTTM: 30.5, epsTTM: 3.28, marketCapitalization: 3000000 } });
  }

  if (url.includes('/company-news')) return ok([]);

  if (url.includes('function=OVERVIEW')) return ok({});
  if (url.includes('function=GLOBAL_QUOTE')) return ok({});

  if (url.includes('function=TIME_SERIES_DAILY')) {
    if (scenario === 'no-history') return ok({ Note: 'Thank you for using Alpha Vantage!' });
    return ok({
      'Time Series (Daily)': {
        '2026-12-09': { '4. close': '97.50' },
        '2026-12-10': { '4. close': '99.00' },
        '2026-12-11': { '4. close': '100.00' }
      }
    });
  }

  throw new Error(`Unexpected provider URL in test: ${url}`);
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

const research = async (company) => {
  const response = await fetch(`${base}/api/research`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company })
  });
  return { status: response.status, body: await response.json() };
};

test('AAPL keeps display strings and adds structured USD metrics and provenance', async () => {
  scenario = 'usd';
  calls.length = 0;
  aiPayloads.length = 0;

  const { status, body } = await research('AAPL');
  assert.equal(status, 200);

  // Backward-compatible fields are unchanged.
  assert.equal(body.financialMetrics.currentPrice, '$100.00');
  assert.equal(body.financialMetrics.dailyChange, '-$2.00 (-1.96%)');
  assert.equal(body.financialMetrics.marketCap, '$3.00T');
  assert.equal(body.financialMetrics.peRatio, '30.50');
  assert.equal(body.financialMetrics.eps, '$3.28');
  assert.equal(body.financialMetrics.currency, 'USD');

  // Structured numbers carry raw values plus units.
  assert.equal(body.structuredMetrics.currency, 'USD');
  assert.equal(body.structuredMetrics.currencyKnown, true);
  assert.equal(body.structuredMetrics.quote.price, 100);
  assert.equal(body.structuredMetrics.quote.change, -2);
  assert.equal(body.structuredMetrics.quote.changePercent, -1.96);
  assert.equal(body.structuredMetrics.marketCap.value, 3e12);
  assert.equal(body.structuredMetrics.marketCap.currency, 'USD');
  assert.equal(body.structuredMetrics.peRatio, 30.5);
  assert.equal(body.structuredMetrics.eps.value, 3.28);
  assert.equal(body.structuredMetrics.availability.marketCap, true);

  // Provenance distinguishes the provider timestamp from retrieval time.
  assert.equal(body.provenance.quote.source, 'finnhub');
  assert.equal(body.provenance.quote.asOf, new Date(1765500000 * 1000).toISOString());
  assert.ok(Date.parse(body.provenance.retrievedAt) > 0);
  assert.equal(body.provenance.ai.provider, 'nvidia-nim');
  assert.equal(body.provenance.history.status, 'available');
  assert.equal(body.provenance.history.asOf, '2026-12-11');

  // Company coverage first; unrelated articles stay in market coverage.
  assert.equal(body.newsData.length, 2);
  assert.deepEqual(
    body.newsData.map((article) => article.title).sort(),
    [
      'Apple services revenue tops expectations as installed base hits a record',
      'Apple supplier plans new plant in Vietnam'
    ].sort()
  );
  assert.equal(body.newsMeta.duplicatesDropped, 1);
  // Android and art-fair stories have no finance context: they are dropped
  // and no longer appear as market coverage.
  assert.equal(body.marketNews.length, 0);
  assert.ok(body.marketNews.every((article) => article.relevance === 'market'));

  // The AI prompt uses the same company evidence as the feed.
  const prompt = aiPayloads.at(-1).messages.find((message) => message.role === 'user').content;
  const context = JSON.parse(prompt.slice(prompt.indexOf('Context Data:') + 'Context Data:'.length));
  assert.equal(context.news.length, 2);
  assert.ok(context.news.every((article) => !/Android|art fair/i.test(article.title)));

  assert.equal(body.aiAnalysis.decision, 'INVEST');
  assert.equal(body.aiAnalysis.confidence, 82);
});

test('an INR instrument reports its own currency and units', async () => {
  scenario = 'inr';
  const { status, body } = await research('TCS.NS');
  assert.equal(status, 200);
  assert.equal(body.structuredMetrics.currency, 'INR');
  assert.equal(body.structuredMetrics.currencyKnown, true);
  assert.equal(body.structuredMetrics.quote.price, 3500);
  assert.equal(body.financialMetrics.currentPrice, '₹3500.00');
  assert.equal(body.structuredMetrics.marketCap.currency, 'INR');
});

test('missing history keeps the comparison table usable and flags the status', async () => {
  scenario = 'no-history';
  const { status, body } = await research('AAPL');
  assert.equal(status, 200);
  assert.equal(body.historicalStatus, 'rate_limited');
  assert.deepEqual(body.historicalData, []);
  assert.equal(body.structuredMetrics.quote.price, 100);
  assert.equal(body.provenance.history.status, 'rate_limited');
});

test('an AI outage keeps market data and marks AI availability as unavailable', async () => {
  scenario = 'ai-outage';
  const { status, body } = await research('AAPL');
  assert.equal(status, 200);
  assert.equal(body.provider, 'unavailable');
  assert.equal(body.provenance.ai.provider, 'unavailable');
  assert.equal(body.structuredMetrics.quote.price, 100);
  assert.equal(body.aiAnalysis.decision, 'WATCHLIST');
});
