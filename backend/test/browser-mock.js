/*
 * Deterministic provider fixtures for the browser workflow check.
 * Usage (from backend/): NODE_OPTIONS="--require ./test/browser-mock.js" PORT=5002 node server.js
 * Every provider call is appended to /tmp/provider-calls.log for call counting.
 */
const axios = require('axios');
const fs = require('fs');

const LOG = '/tmp/provider-calls.log';
fs.writeFileSync(LOG, '');

const counts = new Map();
const bump = (symbol, provider) => {
  const key = `${symbol}|${provider}`;
  const next = (counts.get(key) || 0) + 1;
  counts.set(key, next);
  return next;
};

const log = (symbol, provider) => {
  fs.appendFileSync(LOG, `${symbol}|${provider}\n`);
};

const ok = (data) => ({ data, status: 200, statusText: 'OK', headers: {}, config: {} });

const D = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
const series = (dates, closes) => {
  const out = {};
  dates.forEach((date, i) => {
    out[date] = { '4. close': String(closes[i]) };
  });
  return { 'Time Series (Daily)': out };
};

const NEWS = {
  AAPL: [
    ['Apple services revenue tops expectations as installed base hits a record', 'https://news.example.com/apple-services?utm_source=rss&utm_medium=feed', 'Reuters', '2026-12-11T09:00:00Z'],
    ['Winter art fair opens downtown with 40 galleries', 'https://news.example.com/art-fair', 'City Paper', '2026-12-09T12:00:00Z'],
    ['Best Android phones of 2026 for every budget', 'https://news.example.com/android-phones', 'Gadget Weekly', '2026-12-10T08:00:00Z'],
  ],
  AAPL_V2_EXTRA: [
    ['Apple services revenue tops expectations as installed base hits a record', 'https://aggregator.example.com/story/9981', 'Aggregator', '2026-12-11T10:30:00Z'],
    ['Apple supplier plans new plant in Vietnam', 'https://news.example.com/apple-supplier-vietnam', 'Bloomberg', '2026-12-12T07:15:00Z'],
  ],
  MSFT: [
    ['Microsoft Azure revenue accelerates on AI demand', 'https://news.example.com/azure-revenue', 'Reuters', '2026-12-11T11:00:00Z'],
    ['Winter art fair opens downtown with 40 galleries', 'https://news.example.com/art-fair', 'City Paper', '2026-12-09T12:00:00Z'],
  ],
  'TCS.NS': [
    ['Tata Consultancy Services wins multi-year banking deal', 'https://news.example.com/tcs-deal', 'Mint', '2026-12-10T06:00:00Z'],
    ['Global markets rally as inflation cools', 'https://news.example.com/markets-rally', 'Wire', '2026-12-10T07:00:00Z'],
  ],
  NVDA: [
    ['NVIDIA ships new accelerator for data centers', 'https://news.example.com/nvda-accelerator', 'Reuters', '2026-12-11T13:00:00Z'],
  ],
};

const newsFor = (symbol, version) => {
  const base = NEWS[symbol] || [];
  const extra = symbol === 'AAPL' && version >= 2 ? NEWS.AAPL_V2_EXTRA : [];
  return [...base, ...extra].map(([title, url, source, publishedAt]) => ({
    title,
    description: title,
    url,
    publishedAt,
    source: { name: source },
  }));
};

const profile = (symbol) => {
  if (symbol === 'AAPL') {
    return { name: 'Apple Inc.', exchange: 'NASDAQ NMS - GLOBAL MARKET', currency: 'USD', marketCapitalization: 3000000 };
  }
  if (symbol === 'MSFT') {
    return { name: 'Microsoft Corporation', exchange: 'NASDAQ NMS - GLOBAL MARKET', currency: 'USD', marketCapitalization: 3100000 };
  }
  if (symbol === 'TCS.NS') {
    return { name: 'Tata Consultancy Services Limited', exchange: 'NSE', currency: 'INR', marketCapitalization: 12000000 };
  }
  if (symbol === 'NVDA') {
    return { name: 'NVIDIA Corporation', exchange: 'NASDAQ NMS - GLOBAL MARKET', currency: 'USD', marketCapitalization: 4200000 };
  }
  return {};
};

const quote = (symbol, version) => {
  if (symbol === 'AAPL') {
    return version >= 2
      ? { c: 105, d: 1, dp: 0.96, pc: 104, h: 106, l: 103, o: 104, t: 1765600000 }
      : { c: 100, d: -2, dp: -1.96, pc: 102, h: 103, l: 99, o: 101, t: 1765500000 };
  }
  if (symbol === 'MSFT') return { c: 420, d: 3.5, dp: 0.84, pc: 416.5, h: 423, l: 415, o: 417, t: 1765500000 };
  if (symbol === 'TCS.NS') return { c: 3500, d: 10, dp: 0.29, pc: 3490, h: 3520, l: 3475, o: 3480, t: 1765500000 };
  if (symbol === 'NVDA') return { c: 180, d: -1.2, dp: -0.66, pc: 181.2, h: 183, l: 178, o: 181, t: 1765500000 };
  return {};
};

const metric = (symbol) => {
  if (symbol === 'AAPL') return { peTTM: 30.5, epsTTM: 3.28 };
  if (symbol === 'MSFT') return { peTTM: 35.1, epsTTM: 11.8 };
  if (symbol === 'TCS.NS') return { peTTM: 28.4, epsTTM: 121.5 };
  if (symbol === 'NVDA') return { peTTM: 60.2, epsTTM: 2.9 };
  return {};
};

const decision = (symbol, version) => {
  if (symbol === 'AAPL') {
    return version >= 2
      ? { decision: 'PASS', confidence: 74, summary: 'Services growth is priced in and hardware demand is softer. The multiple leaves little room for error.', keyReasons: ['Services growth is decelerating'], risks: ['Hardware cycle is soft'], newsSummary: 'New supplier capacity supports volumes.', finalVerdict: 'Wait for a better entry point.' }
      : { decision: 'INVEST', confidence: 80, summary: 'Services growth and free cash flow support the valuation. Buybacks continue to shrink the share count.', keyReasons: ['Services revenue is durable'], risks: ['Consumer demand may weaken'], newsSummary: 'Coverage is positive on services.', finalVerdict: 'Position sizing matters more than conviction.' };
  }
  if (symbol === 'MSFT') {
    return { decision: 'WATCHLIST', confidence: 68, summary: 'Azure growth is strong but the multiple already assumes years of double-digit expansion.', keyReasons: ['Azure demand is strong'], risks: ['Valuation is demanding'], newsSummary: 'Coverage focuses on Azure.', finalVerdict: 'Track the next earnings print.' };
  }
  if (symbol === 'TCS.NS') {
    return { decision: 'INVEST', confidence: 71, summary: 'Large deal wins and a stable margin profile support the current multiple.', keyReasons: ['Deal wins are healthy'], risks: ['Currency moves affect margins'], newsSummary: 'Coverage is neutral to positive.', finalVerdict: 'A core holding at this price.' };
  }
  return { decision: 'INVEST', confidence: 66, summary: 'Accelerator demand is strong and supply is improving.', keyReasons: ['Data center demand'], risks: ['Export controls'], newsSummary: 'Coverage is positive.', finalVerdict: 'Hold through volatility.' };
};

const parseSymbol = (url) => {
  const direct = url.match(/symbol=([A-Za-z.]+)/);
  if (direct) return direct[1].toUpperCase();
  const query = url.match(/[?&]q=([^&]+)/);
  if (query) return decodeURIComponent(query[1]).toUpperCase();
  return 'AAPL';
};

axios.defaults.adapter = async (config) => {
  const url = config.url || '';

  if (url.includes('newsapi.org')) {
    const q = decodeURIComponent((url.match(/[?&]q=([^&]+)/) || [])[1] || 'AAPL');
    const symbol = q.toUpperCase();
    const version = (counts.get(`${symbol}|quote`) || 1);
    log(symbol, 'newsapi');
    return ok({ status: 'ok', articles: newsFor(symbol, version) });
  }

  if (url.includes('integrate.api.nvidia.com')) {
    const body = JSON.parse(config.data || '{}');
    const prompt = (body.messages || []).map((m) => m.content).join('\n');
    let symbol = 'UNKNOWN';
    const index = prompt.indexOf('Context Data:');
    if (index >= 0) {
      try {
        symbol = JSON.parse(prompt.slice(index + 'Context Data:'.length)).company || 'UNKNOWN';
      } catch {
        symbol = 'UNKNOWN';
      }
    }
    const call = bump(symbol, 'nvidia');
    log(symbol, 'nvidia');
    if (symbol === 'NVDA' && call >= 2) {
      const err = new Error('Request failed with status code 503');
      err.response = { status: 503, data: { error: 'service unavailable' } };
      throw err;
    }
    const version = counts.get(`${symbol}|quote`) || 1;
    return ok({ choices: [{ message: { content: JSON.stringify(decision(symbol, version)) } }] });
  }

  const symbol = parseSymbol(url);
  const isQuote = url.includes('/quote?');
  const version = isQuote ? bump(symbol, 'quote') : counts.get(`${symbol}|quote`) || 1;

  if (url.includes('/search')) {
    log(symbol, 'finnhub-search');
    return ok({ result: [{ symbol, description: profile(symbol).name || symbol, type: 'Common Stock' }] });
  }
  if (url.includes('stock/profile2')) {
    bump(symbol, 'profile');
    log(symbol, 'finnhub-profile');
    return ok(profile(symbol));
  }
  if (isQuote) {
    log(symbol, 'finnhub-quote');
    return ok(quote(symbol, version));
  }
  if (url.includes('/stock/metric')) {
    bump(symbol, 'metric');
    log(symbol, 'finnhub-metric');
    return ok({ metric: metric(symbol) });
  }
  if (url.includes('/company-news')) {
    log(symbol, 'finnhub-news');
    return ok([]);
  }
  if (url.includes('function=OVERVIEW')) {
    log(symbol, 'av-overview');
    if (symbol === 'AAPL' && version >= 2) {
      return ok({
        Name: 'Apple Inc.',
        Exchange: 'NASDAQ',
        Currency: 'USD',
        MarketCapitalization: '3500000000000',
        PERatio: '33.10',
        EPS: '3.42',
        RevenueTTM: '410000000000',
        ProfitMargin: '0.27',
      });
    }
    return ok({});
  }
  if (url.includes('function=GLOBAL_QUOTE')) {
    log(symbol, 'av-quote');
    return ok({});
  }
  if (url.includes('function=TIME_SERIES_DAILY')) {
    log(symbol, 'av-history');
    if (symbol === 'NVDA') return ok({ Note: 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.' });
    if (symbol === 'MSFT') return ok(series(['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-08', '2026-12-09'], [405, 410, 412, 416, 420]));
    if (symbol === 'TCS.NS') return ok(series(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], [3400, 3440, 3460, 3500]));
    if (version >= 2) return ok(series(D, [100, 101, 102, 104, 105]));
    return ok(series(D, [96, 97, 98, 99, 100]));
  }

  throw new Error(`Unexpected provider URL in mock: ${url}`);
};
