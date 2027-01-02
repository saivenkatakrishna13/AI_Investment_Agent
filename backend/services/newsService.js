const axios = require('axios');
const cache = require('./cache');

const TIMEOUT_MS = 10000;

// NewsAPI errors are rethrown with a short, sanitized message. The request URL
// contains the API key and is never included.
const mapNewsError = (error) => {
  const status = error?.response?.status;
  if (status === 429) return new Error('NewsAPI rate limit reached (HTTP 429).');
  if (status === 401 || status === 403) return new Error('NewsAPI rejected the API credentials.');
  if (typeof status === 'number' && status >= 500) return new Error(`NewsAPI service error (HTTP ${status}).`);
  if (typeof status === 'number') return new Error(`NewsAPI request failed (HTTP ${status}).`);
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT' || /timeout/i.test(error?.message || '')) {
    return new Error('NewsAPI request timed out.');
  }
  return new Error('Could not reach NewsAPI.');
};

const getLatestNews = async (query) => {
  const apiKey = process.env.NEWS_API_KEY;
  if (!apiKey || !apiKey.trim()) throw new Error('NewsAPI key is missing');

  const cleaned = String(query == null ? '' : query).replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const cacheKey = `newsapi:${cleaned.toLowerCase().slice(0, 80)}`;
  return cache.getOrLoad(
    cacheKey,
    async () => {
      const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(cleaned)}&sortBy=publishedAt&pageSize=5&apiKey=${encodeURIComponent(apiKey.trim())}`;
      let response;
      try {
        response = await axios.get(url, {
          timeout: TIMEOUT_MS,
          headers: { 'User-Agent': 'InvestIQ/2.0' }
        });
      } catch (error) {
        throw mapNewsError(error);
      }
      if (response.data?.status === 'error') {
        throw new Error('NewsAPI rejected the request.');
      }
      return Array.isArray(response.data?.articles) ? response.data.articles : [];
    },
    { ttlMs: cache.ttl('news') }
  );
};

module.exports = { getLatestNews };
