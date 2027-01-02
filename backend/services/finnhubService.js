const axios = require('axios');
const cache = require('./cache');

const BASE = 'https://finnhub.io/api/v1';
const TIMEOUT_MS = 10000;
const USER_AGENT = 'InvestIQ/2.0';

// The API key travels in the X-Finnhub-Token header, not in the URL, so it
// cannot leak through URL logs or error messages.
const keyOrThrow = () => {
  const apiKey = process.env.FINNHUB_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    const err = new Error('Finnhub API key is missing');
    err.missingKey = true;
    throw err;
  }
  return apiKey.trim();
};

const getJson = async (pathWithQuery, apiKey) => {
  const response = await axios.get(`${BASE}${pathWithQuery}`, {
    timeout: TIMEOUT_MS,
    headers: { 'X-Finnhub-Token': apiKey, 'User-Agent': USER_AGENT }
  });
  return response.data;
};

const requestProfile = async (symbol, apiKey) => {
  const data = await getJson(`/stock/profile2?symbol=${encodeURIComponent(symbol)}`, apiKey);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  // Guard against a provider or cache mix-up: never attach another company's profile.
  if (data.ticker && String(data.ticker).toUpperCase() !== symbol) {
    console.warn(`[finnhub] profile symbol mismatch for ${symbol}; ignored`);
    return {};
  }
  return data;
};

const requestQuote = async (symbol, apiKey) => {
  const data = await getJson(`/quote?symbol=${encodeURIComponent(symbol)}`, apiKey);
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
};

const requestMetric = async (symbol, apiKey) => {
  const data = await getJson(`/stock/metric?symbol=${encodeURIComponent(symbol)}&metric=all`, apiKey);
  return data && data.metric && typeof data.metric === 'object' && !Array.isArray(data.metric) ? data.metric : {};
};

const requestNews = async (symbol, apiKey) => {
  const today = new Date();
  const fromDate = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const toDate = today.toISOString().split('T')[0];
  const data = await getJson(
    `/company-news?symbol=${encodeURIComponent(symbol)}&from=${fromDate}&to=${toDate}`,
    apiKey
  );
  return Array.isArray(data) ? data.filter((item) => item && typeof item === 'object').slice(0, 5) : [];
};

const getCompanyData = async (symbol) => {
  const apiKey = keyOrThrow();
  const sym = String(symbol || '').toUpperCase();
  const failures = [];

  const guarded = async (name, key, loader) => {
    try {
      return await cache.getOrLoad(key, loader, { ttlMs: cache.ttl(name === 'profile' ? 'profile' : name === 'metric' ? 'metric' : name) });
    } catch (err) {
      failures.push(name);
      console.warn(`[finnhub] ${name} error for ${sym}: ${err.response?.status ? `HTTP ${err.response.status}` : err.code || 'request failed'}`);
      return name === 'news' ? [] : name === 'metric' ? {} : {};
    }
  };

  const [profile, quote, metric, news] = await Promise.all([
    guarded('profile', `finnhub:profile:${sym}`, () => requestProfile(sym, apiKey)),
    guarded('quote', `finnhub:quote:${sym}`, () => requestQuote(sym, apiKey)),
    guarded('metric', `finnhub:metric:${sym}`, () => requestMetric(sym, apiKey)),
    guarded('news', `finnhub:news:${sym}`, () => requestNews(sym, apiKey))
  ]);

  return { profile, quote, metric, news, failures };
};

const executeSearch = async (searchTerm, apiKey) => {
  try {
    const data = await getJson(`/search?q=${encodeURIComponent(searchTerm)}`, apiKey);
    return Array.isArray(data?.result) ? data.result : [];
  } catch (err) {
    if (err.response?.status === 422) return null; // Query format rejected: try the cleaned term.
    throw new Error(`Finnhub symbol search failed${err.response?.status ? ` (HTTP ${err.response.status})` : ''}`);
  }
};

const searchSymbols = async (query) => {
  const apiKey = process.env.FINNHUB_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    // Report the missing configuration so callers can tell "no match" from "no service".
    const err = new Error('Finnhub API key is missing');
    err.missingKey = true;
    throw err;
  }
  const rawQuery = String(query == null ? '' : query).replace(/\s+/g, ' ').trim();
  if (!rawQuery || rawQuery.length > 60) return [];
  // No letters or digits: nothing a provider could match.
  if (!/[\p{L}\p{N}]/u.test(rawQuery)) return [];

  return cache.getOrLoad(
      `finnhub:search:${rawQuery.toLowerCase()}`,
      async () => {
        let results = await executeSearch(rawQuery, apiKey.trim());

        // If search failed with 422 or yielded no results, strip corporate suffixes and retry once.
        if (results === null || results.length === 0) {
          const cleaned = rawQuery
            .replace(/[,.]/g, ' ')
            .replace(/\b(Corporation|Corp\.?|Incorporated|Inc\.?|Company|Co\.?|Limited|Ltd\.?|LLC|PLC|Services)\b/gi, '')
            .replace(/\s+/g, ' ')
            .trim();

          if (cleaned && cleaned.toLowerCase() !== rawQuery.toLowerCase()) {
            const retryResults = await executeSearch(cleaned, apiKey.trim());
            if (Array.isArray(retryResults) && retryResults.length > 0) results = retryResults;
          }
        }

        if (!Array.isArray(results) || results.length === 0) return [];

        const seen = new Set();
        const mapped = [];
        for (const item of results) {
          if (!item || typeof item.symbol !== 'string' || !item.symbol.trim()) continue;
          const symbol = item.symbol.trim();
          if (seen.has(symbol)) continue;
          seen.add(symbol);
          mapped.push({
            symbol,
            displaySymbol: item.displaySymbol || symbol,
            description: item.description || symbol,
            type: item.type || 'Common Stock'
          });
          if (mapped.length >= 6) break;
        }

        // Exact ticker matches come first; equal matches keep provider order.
        const upper = rawQuery.toUpperCase();
        return mapped
          .map((item, index) => ({ item, index }))
          .sort((a, b) => {
            const aExact = a.item.symbol.toUpperCase() === upper ? 1 : 0;
            const bExact = b.item.symbol.toUpperCase() === upper ? 1 : 0;
            return bExact - aExact || a.index - b.index;
          })
          .map(({ item }) => item);
      },
      { ttlMs: cache.ttl('search') }
  );
};

module.exports = { getCompanyData, searchSymbols };
