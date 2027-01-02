const test = require('node:test');
const assert = require('node:assert/strict');
const cache = require('../services/cache');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test.beforeEach(() => {
  cache.clear();
  cache.resetStats();
  delete process.env.CACHE_DISABLED;
  delete process.env.CACHE_MAX_ENTRIES;
  delete process.env.CACHE_TTL_QUOTE_SEC;
});

test.afterEach(() => {
  delete process.env.CACHE_DISABLED;
  delete process.env.CACHE_MAX_ENTRIES;
  delete process.env.CACHE_TTL_QUOTE_SEC;
});

test('default TTLs match the documented values and can be overridden', () => {
  assert.equal(cache.ttl('quote'), 30_000);
  assert.equal(cache.ttl('search'), 300_000);
  assert.equal(cache.ttl('profile'), 12 * 3600_000);
  assert.equal(cache.ttl('metric'), 3 * 3600_000);
  assert.equal(cache.ttl('history'), 30 * 60_000);
  assert.equal(cache.ttl('news'), 10 * 60_000);
  assert.equal(cache.ttl('ai'), 5 * 60_000);
  assert.equal(cache.ttl('unknown'), 0);

  process.env.CACHE_TTL_QUOTE_SEC = '2';
  assert.equal(cache.ttl('quote'), 2000);
  process.env.CACHE_TTL_QUOTE_SEC = '0';
  assert.equal(cache.ttl('quote'), 0);
  process.env.CACHE_TTL_QUOTE_SEC = 'not-a-number';
  assert.equal(cache.ttl('quote'), 30_000);
});

test('resolved values are reused until the entry expires', async () => {
  let loads = 0;
  const load = async () => {
    loads += 1;
    return { price: loads };
  };

  const first = await cache.getOrLoad('quote:AAPL', load, { ttlMs: 40 });
  const second = await cache.getOrLoad('quote:AAPL', load, { ttlMs: 40 });
  assert.deepEqual(first, { price: 1 });
  assert.equal(second, first);
  assert.equal(loads, 1);
  assert.equal(cache.stats().hits, 1);

  await sleep(60);
  const third = await cache.getOrLoad('quote:AAPL', load, { ttlMs: 40 });
  assert.deepEqual(third, { price: 2 });
  assert.equal(loads, 2);
});

test('concurrent identical requests share one in-flight load', async () => {
  let loads = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const load = async () => {
    loads += 1;
    await gate;
    return { value: 42 };
  };

  const pending = [
    cache.getOrLoad('profile:AAPL', load, { ttlMs: 1000 }),
    cache.getOrLoad('profile:AAPL', load, { ttlMs: 1000 }),
    cache.getOrLoad('profile:AAPL', load, { ttlMs: 1000 })
  ];
  release();
  const results = await Promise.all(pending);
  assert.equal(loads, 1);
  assert.deepEqual(results.map((r) => r.value), [42, 42, 42]);
  assert.equal(cache.stats().shared, 2);
  assert.equal(cache.stats().misses, 1);
});

test('failed loads are removed and never cached', async () => {
  let loads = 0;
  const load = async () => {
    loads += 1;
    if (loads === 1) throw new Error('provider down');
    return 'ok';
  };

  await assert.rejects(cache.getOrLoad('news:AAPL', load, { ttlMs: 1000 }), /provider down/);
  assert.equal(cache.size(), 0);
  const value = await cache.getOrLoad('news:AAPL', load, { ttlMs: 1000 });
  assert.equal(value, 'ok');
  assert.equal(loads, 2);
  assert.equal(cache.stats().failures, 1);
});

test('the entry limit evicts the oldest entry', async () => {
  process.env.CACHE_MAX_ENTRIES = '2';
  let loads = 0;
  const load = async (label) => {
    loads += 1;
    return label;
  };

  await cache.getOrLoad('a', () => load('a'), { ttlMs: 1000 });
  await cache.getOrLoad('b', () => load('b'), { ttlMs: 1000 });
  await cache.getOrLoad('c', () => load('c'), { ttlMs: 1000 });
  assert.equal(cache.size(), 2);
  assert.equal(cache.stats().evictions, 1);

  // "a" was evicted, so it loads again; "c" is still cached.
  await cache.getOrLoad('a', () => load('a'), { ttlMs: 1000 });
  await cache.getOrLoad('c', () => load('c'), { ttlMs: 1000 });
  assert.equal(loads, 4);
});

test('CACHE_DISABLED and a zero TTL bypass the cache', async () => {
  let loads = 0;
  const load = async () => {
    loads += 1;
    return loads;
  };

  process.env.CACHE_DISABLED = 'true';
  await cache.getOrLoad('k', load, { ttlMs: 1000 });
  await cache.getOrLoad('k', load, { ttlMs: 1000 });
  assert.equal(loads, 2);
  delete process.env.CACHE_DISABLED;

  await cache.getOrLoad('zero', load, { ttlMs: 0 });
  await cache.getOrLoad('zero', load, { ttlMs: 0 });
  assert.equal(loads, 4);
});

test('expired entries are purged when another key is requested', async () => {
  await cache.getOrLoad('short', async () => 'value', { ttlMs: 10 });
  assert.equal(cache.size(), 1);
  await sleep(30);
  await cache.getOrLoad('other', async () => 'other', { ttlMs: 1000 });
  assert.equal(cache.size(), 1);
});
