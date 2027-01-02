const axios = require('axios');
const { setTimeout: sleep } = require('node:timers/promises');
const cache = require('./cache');

const TIMEOUT_MS = 10000;

const axiosConfig = {
  timeout: TIMEOUT_MS,
  maxRedirects: 0,
  headers: { 'User-Agent': 'InvestIQ/2.0' }
};

// Alpha Vantage answers quota problems in three ways: HTTP 429, or an HTTP 200
// body with an "Information" / "Note" field. The free tier also allows only
// about one request per second. Requests are therefore spaced out, and a
// per-second throttle note gets one bounded retry after a short pause. A daily
// quota note is never retried; further calls are skipped for a cooldown.
const cooldownMs = () => {
  const raw = Number(process.env.AV_QUOTA_COOLDOWN_SEC);
  return Number.isFinite(raw) && raw > 0 ? raw * 1000 : 5 * 60 * 1000;
};

const burstCooldownMs = () => {
  const raw = Number(process.env.AV_BURST_COOLDOWN_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 1500;
};

const minIntervalMs = () => {
  const raw = Number(process.env.AV_MIN_INTERVAL_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : 1100;
};

// 'burst' = too many requests too fast (short pause, one retry allowed)
// 'quota' = daily allowance used up (long cooldown, no retry)
const limitKind = (reason) => {
  const text = String(reason || '').toLowerCase();
  // A plan notice on OVERVIEW must not block GLOBAL_QUOTE or TIME_SERIES_DAILY.
  if (/\b(?:is|accessing) (?:an? )?premium (?:endpoint|api function)\b|requires? (?:a )?premium (?:plan|subscription)/.test(text)) return 'plan';
  if (/invalid api key|api key (?:is )?invalid/.test(text)) return 'credentials';
  // Throttle notices may also advertise higher daily limits and premium endpoints.
  if (/per second|spread(?:ing)? out/.test(text) && !/exceeded.*daily|daily.*exhausted/.test(text)) return 'burst';
  if (/per day|daily|25 requests|requests per day/.test(text)) return 'quota';
  if (/per second|spread|burst|too many requests|slow down/.test(text)) return 'burst';
  return /rate limit|quota|call frequency/.test(text) ? 'quota' : 'unknown';
};

let quota = { until: 0, reason: null, kind: null };

// Serialize provider calls so they are at least minIntervalMs apart.
let queue = Promise.resolve();
let lastRequestStart = 0;
const planBlocks = new Map();
const planError = () => providerError('plan_restricted', 'This Alpha Vantage endpoint requires a different plan.');
const schedule = (fn, task) => {
  const queuedAt = Date.now();
  const run = queue.then(async () => {
    if (planBlocks.get(fn) > Date.now()) throw planError();
    if (quotaActive()) throw providerError('rate_limited', quota.reason, { rateLimited: true });
    if (Date.now() - queuedAt >= TIMEOUT_MS) throw providerError('timeout', 'Alpha Vantage queue timed out.');
    const wait = Math.max(0, lastRequestStart + minIntervalMs() - Date.now());
    if (wait > 0) await sleep(wait);
    lastRequestStart = Date.now();
    return task();
  });
  queue = run.catch(() => {});
  return run;
};

const quotaActive = () => {
  if (!quota.until) return false;
  if (Date.now() < quota.until) return true;
  quota = { until: 0, reason: null, kind: null };
  return false;
};

const markRateLimited = (reason, kind = 'quota') => {
  const ttl = kind === 'burst' ? burstCooldownMs() : cooldownMs();
  quota = { until: Date.now() + ttl, reason: truncateReason(reason), kind };
};

const truncateReason = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 200);

const providerError = (providerStatus, message, extra = {}) => {
  const err = new Error(message);
  err.providerStatus = providerStatus;
  Object.assign(err, extra);
  return err;
};

const requireKey = () => {
  const apiKey = process.env.ALPHA_VANTAGE_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw providerError('unconfigured', 'Alpha Vantage API key is missing', { missingKey: true });
  }
  return apiKey.trim();
};

const queryUrl = (fn, symbol, apiKey) =>
  `https://www.alphavantage.co/query?function=${fn}&symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(apiKey)}`;

// HTTP status -> normalized provider status. Messages never contain the URL,
// query string or API key.
const mapHttpError = (error, providerName) => {
  const status = error?.response?.status;
  if (status === 429) {
    markRateLimited('Alpha Vantage rate limit reached (HTTP 429).');
    return providerError('rate_limited', 'Alpha Vantage rate limit reached (HTTP 429).', { rateLimited: true });
  }
  if (status === 401 || status === 403) {
    return providerError('unauthorized', 'Alpha Vantage rejected the API credentials.');
  }
  if (typeof status === 'number' && status >= 500) {
    return providerError('provider_error', `Alpha Vantage service error (HTTP ${status}).`);
  }
  if (typeof status === 'number') {
    return providerError('provider_error', `Alpha Vantage request failed (HTTP ${status}).`);
  }
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT' || /timeout/i.test(error?.message || '')) {
    return providerError('timeout', 'Alpha Vantage request timed out.');
  }
  return providerError('network_error', `Could not reach Alpha Vantage (${providerName}).`);
};

// Inspect a 200 body for provider-level limit or error messages.
const inspectPayload = (data) => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw providerError('invalid_response', 'Alpha Vantage returned an unexpected response.');
  }
  const limit = data.Information || data.Note;
  if (typeof limit === 'string' && limit.trim()) {
    return { limit: String(limit) };
  }
  if (typeof data['Error Message'] === 'string' && data['Error Message'].trim()) {
    // Do not forward provider text; it can describe internal request details.
    throw providerError('provider_error', 'Alpha Vantage rejected the request.');
  }
  return { limit: null };
};

const request = async (fn, symbol) => {
  const apiKey = requireKey();
  if (quotaActive()) {
    throw providerError('rate_limited', quota.reason || 'Alpha Vantage rate limit reached.', { rateLimited: true });
  }

  return schedule(fn, async () => {
    // Quota state may have changed while this call waited in the queue.
    if (quotaActive()) {
      throw providerError('rate_limited', quota.reason || 'Alpha Vantage rate limit reached.', { rateLimited: true });
    }

    for (let attempt = 0; attempt < 2; attempt += 1) {
      let response;
      try {
        response = await axios.get(queryUrl(fn, symbol, apiKey), axiosConfig);
      } catch (error) {
        throw mapHttpError(error, fn);
      }
      const { limit } = inspectPayload(response.data);
      if (!limit) {
        const returnedSymbol = response.data.Symbol || response.data['Global Quote']?.['01. symbol'] ||
          response.data['Meta Data']?.['2. Symbol'];
        if (returnedSymbol && String(returnedSymbol).trim().toUpperCase() !== symbol.toUpperCase()) {
          throw providerError('invalid_response', 'Alpha Vantage returned a different symbol.');
        }
        // A retry that succeeds clears the short burst pause.
        if (attempt > 0) quota = { until: 0, reason: null, kind: null };
        return response.data;
      }

      const kind = limitKind(limit);
      if (kind === 'plan') {
        planBlocks.set(fn, Date.now() + cooldownMs());
        throw planError();
      }
      if (kind === 'credentials') throw providerError('unauthorized', 'Alpha Vantage rejected the API credentials.');
      if (kind === 'unknown' && !response.data.Note) {
        throw providerError('provider_error', 'Alpha Vantage did not return data.');
      }
      markRateLimited('Alpha Vantage rate limit reached.', kind);
      if (kind === 'burst' && attempt === 0) {
        // One short pause and one retry for a per-second throttle only.
        await sleep(Math.max(burstCooldownMs(), minIntervalMs()));
        lastRequestStart = Date.now();
        if (quotaActive()) {
          throw providerError('rate_limited', quota.reason || 'Alpha Vantage rate limit reached.', { rateLimited: true });
        }
        continue;
      }
      throw providerError('rate_limited', 'Alpha Vantage rate limit reached.', { rateLimited: true });
    }
    throw providerError('rate_limited', quota.reason || 'Alpha Vantage rate limit reached.', { rateLimited: true });
  });
};

const errorResult = (err) => {
  if (err.missingKey) throw err;
  if (err.rateLimited || err.providerStatus === 'rate_limited') {
    return { isRateLimited: true, providerStatus: 'rate_limited', reason: quota.reason || truncateReason(err.message) };
  }
  return { providerStatus: err.providerStatus || 'provider_error', reason: truncateReason(err.message) };
};

const getCompanyOverview = async (symbol) => {
  try {
    return await cache.getOrLoad(
      `av:overview:${symbol}`,
      () => request('OVERVIEW', symbol),
      { ttlMs: cache.ttl('profile') }
    );
  } catch (err) {
    return errorResult(err);
  }
};

const getGlobalQuote = async (symbol) => {
  try {
    const data = await cache.getOrLoad(
      `av:quote:${symbol}`,
      () => request('GLOBAL_QUOTE', symbol),
      { ttlMs: cache.ttl('quote') }
    );
    const quote = data['Global Quote'];
    return quote && typeof quote === 'object' && !Array.isArray(quote) ? quote : {};
  } catch (err) {
    return errorResult(err);
  }
};

const getHistoricalPrices = async (symbol) => {
  try {
    return await cache.getOrLoad(
      `av:history:${symbol}`,
      () => request('TIME_SERIES_DAILY', symbol),
      { ttlMs: cache.ttl('history') }
    );
  } catch (err) {
    return errorResult(err);
  }
};

const VALID_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalize a TIME_SERIES_DAILY payload (or an error result) into sorted,
 * validated closing prices. Future dates, malformed dates and unusable closes
 * are dropped; duplicate dates keep the last usable close.
 */
const normalizeHistory = (data, { today = new Date().toISOString().slice(0, 10), limit = 126 } = {}) => {
  const unavailable = (reason) => ({ status: 'unavailable', reason, points: [] });

  if (!data || typeof data !== 'object') {
    return unavailable('Historical price data unavailable for this ticker.');
  }
  if (data.isRateLimited || data.providerStatus === 'rate_limited') {
    return {
      status: 'rate_limited',
      reason: truncateReason(data.reason || data.Information || data.Note) || 'Alpha Vantage standard free-tier limit reached.',
      points: []
    };
  }
  if (data.providerStatus === 'plan_restricted') return unavailable('Daily history is unavailable on this Alpha Vantage plan.');
  if (data.providerStatus && data.providerStatus !== 'ok') {
    return unavailable('Historical price data unavailable for this ticker.');
  }
  if (data['Error Message'] || data.Information || data.Note) {
    return unavailable('Historical price data unavailable for this ticker.');
  }

  const series = data['Time Series (Daily)'];
  if (!series || typeof series !== 'object' || Array.isArray(series)) {
    return unavailable('Historical price data unavailable for this ticker.');
  }

  const byDate = new Map();
  for (const [rawDate, row] of Object.entries(series)) {
    const date = String(rawDate).trim();
    if (!VALID_DATE.test(date) || Number.isNaN(Date.parse(date))) continue;
    if (date > today || new Date(date).toISOString().slice(0, 10) !== date) continue;
    const raw = row?.['4. close'];
    if (typeof raw !== 'number' && !(typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw.trim()))) continue;
    const close = Number(raw);
    if (!Number.isFinite(close) || close <= 0) continue;
    byDate.set(date, close);
  }

  const points = Array.from(byDate, ([date, price]) => ({ date, price }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .slice(-limit);

  if (points.length === 0) return unavailable('Historical price data unavailable for this ticker.');
  return { status: 'available', reason: null, points };
};

// Test helper: drop the quota cooldown state.
const __resetForTests = () => {
  quota = { until: 0, reason: null, kind: null };
  lastRequestStart = 0;
  planBlocks.clear();
};

module.exports = {
  getCompanyOverview,
  getGlobalQuote,
  getHistoricalPrices,
  normalizeHistory,
  quotaActive,
  __resetForTests
};
