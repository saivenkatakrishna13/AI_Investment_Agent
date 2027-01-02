/**
 * Bounded in-memory cache with request deduplication.
 *
 * - TTLs come from the table below and can be overridden per process with
 *   CACHE_TTL_<NAME>_SEC (0 disables that entry type).
 * - Set CACHE_DISABLED=true to bypass the cache completely (tests, debugging).
 * - CACHE_MAX_ENTRIES caps the number of stored entries (default 500).
 * - Only resolved values are cached. A rejected loader removes its entry, so
 *   provider failures are never stored for a long time.
 * - Keys must never contain API keys or user secrets. Callers hash sensitive
 *   input (for example FRED keys in marketExtras.js).
 * - In-memory state is lost on restart and is not shared between instances.
 */
const TTL_TABLE = {
  search: ['CACHE_TTL_SEARCH_SEC', 300], // 5 minutes
  profile: ['CACHE_TTL_PROFILE_SEC', 12 * 3600], // 12 hours
  metric: ['CACHE_TTL_METRIC_SEC', 3 * 3600], // 3 hours
  history: ['CACHE_TTL_HISTORY_SEC', 30 * 60], // 30 minutes
  news: ['CACHE_TTL_NEWS_SEC', 10 * 60], // 10 minutes
  quote: ['CACHE_TTL_QUOTE_SEC', 30], // 30 seconds
  ai: ['CACHE_TTL_AI_SEC', 5 * 60] // 5 minutes
};

const store = new Map();
const stats = { hits: 0, misses: 0, shared: 0, evictions: 0, failures: 0 };
let cleanupTimer = null;

const ttl = (name) => {
  const entry = TTL_TABLE[name];
  if (!entry) return 0;
  const [envName, fallbackSec] = entry;
  const raw = process.env[envName];
  if (raw === undefined || raw === '') return fallbackSec * 1000;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : fallbackSec * 1000;
};

const maxEntries = () => {
  const raw = Number(process.env.CACHE_MAX_ENTRIES);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 500;
};

const disabled = () => process.env.CACHE_DISABLED === 'true';

const purgeExpired = (now = Date.now()) => {
  for (const [key, entry] of store) {
    if (entry.expiresAt <= now) store.delete(key);
  }
};

const ensureCleanup = () => {
  if (cleanupTimer) return;
  cleanupTimer = setInterval(() => purgeExpired(), 60_000);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();
};

const getOrLoad = (key, loader, { ttlMs = 0 } = {}) => {
  if (disabled() || !(ttlMs > 0)) {
    return Promise.resolve().then(loader);
  }

  const now = Date.now();
  purgeExpired(now);
  const existing = store.get(key);
  if (existing && existing.expiresAt > now) {
    if (existing.settled) {
      stats.hits += 1;
      return Promise.resolve(existing.value);
    }
    // Another request is already working on the same key: share its promise.
    stats.shared += 1;
    return existing.promise;
  }
  if (existing) store.delete(key);

  stats.misses += 1;
  const limit = maxEntries();
  while (store.size >= limit) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
    stats.evictions += 1;
  }

  const entry = { expiresAt: now + ttlMs, settled: false, value: undefined, promise: null };
  entry.promise = Promise.resolve()
    .then(loader)
    .then(
      (value) => {
        entry.settled = true;
        entry.value = value;
        return value;
      },
      (err) => {
        // Never keep a failed request in the cache.
        if (store.get(key) === entry) store.delete(key);
        stats.failures += 1;
        throw err;
      }
    );
  store.set(key, entry);
  ensureCleanup();
  return entry.promise;
};

const clear = () => {
  store.clear();
};

const size = () => store.size;

const statsSnapshot = () => ({ ...stats, size: store.size });

const resetStats = () => {
  Object.assign(stats, { hits: 0, misses: 0, shared: 0, evictions: 0, failures: 0 });
};

module.exports = { ttl, maxEntries, getOrLoad, clear, size, stats: statsSnapshot, resetStats };
