const test = require('node:test');
const assert = require('node:assert/strict');
const finnhubService = require('../services/finnhubService');
const { resolveCompanyInput, pickBestCandidate, normalizeKey } = require('../services/tickerResolver');

// Stub the provider search so tests never touch the network.
const withSearch = (t, implementation) => t.mock.method(finnhubService, 'searchSymbols', implementation);

test('common company names and tickers resolve without a provider search', async (t) => {
  const search = withSearch(t, async () => {
    throw new Error('search must not be called');
  });

  const cases = [
    ['Apple', 'AAPL', 'alias'],
    ['AAPL', 'AAPL', 'ticker'],
    ['apple', 'AAPL', 'alias'],
    ['aapl', 'AAPL', 'ticker'],
    ['Apple Inc.', 'AAPL', 'alias'],
    ['Microsoft', 'MSFT', 'alias'],
    ['MSFT', 'MSFT', 'ticker'],
    ['NVIDIA', 'NVDA', 'alias'],
    ['NVDA', 'NVDA', 'ticker'],
    ['Tesla', 'TSLA', 'alias'],
    ['TSLA', 'TSLA', 'ticker'],
    ['Amazon', 'AMZN', 'alias'],
    ['AMZN', 'AMZN', 'ticker'],
    ['Alphabet', 'GOOGL', 'alias'],
    ['GOOGL', 'GOOGL', 'ticker'],
    ['  Apple Inc.  ', 'AAPL', 'alias'],
    ['Berkshire Hathaway', 'BRK.B', 'alias'],
    ['BRK.B', 'BRK.B', 'ticker'],
    ['TCS', 'TCS.NS', 'alias']
  ];

  for (const [input, ticker, method] of cases) {
    const result = await resolveCompanyInput(input);
    assert.equal(result.ticker, ticker, `input: ${input}`);
    assert.equal(result.method, method, `input: ${input}`);
    assert.equal(result.resolved, true, `input: ${input}`);
  }
  assert.equal(search.mock.callCount(), 0);
});

test('a company name is resolved through search and keeps the provider description', async (t) => {
  const search = withSearch(t, async (query) => {
    assert.equal(query, 'john deere');
    return [
      { symbol: 'DE', displaySymbol: 'DE', description: 'Deere & Company', type: 'Common Stock' },
      { symbol: 'DE.DE', displaySymbol: 'DE', description: 'Deere & Co', type: 'Common Stock' }
    ];
  });

  const result = await resolveCompanyInput('  john   deere ');
  assert.equal(result.resolved, true);
  assert.equal(result.method, 'search');
  assert.equal(result.ticker, 'DE');
  assert.equal(result.displayName, 'Deere & Company');
});

test('an exact symbol match wins over provider order', async (t) => {
  withSearch(t, async () => [
    { symbol: 'MSFTA', description: 'Msfta Holdings', type: 'Common Stock' },
    { symbol: 'MSFT', description: 'Microsoft Corporation', type: 'Common Stock' }
  ]);

  const result = await resolveCompanyInput('msft');
  assert.equal(result.ticker, 'MSFT');
  assert.equal(result.method, 'ticker'); // ticker pattern does not need search
});

test('a search result that does not match the input is not substituted', async (t) => {
  withSearch(t, async () => [
    { symbol: 'XYZ', description: 'Unrelated Widgets', type: 'Common Stock' },
    { symbol: 'QQQ', description: 'Invesco QQQ Trust', type: 'ETF' }
  ]);

  const result = await resolveCompanyInput('Acme Robotics');
  assert.equal(result.resolved, false);
  assert.equal(result.method, 'unresolved');
  assert.deepEqual(result.candidates, ['XYZ', 'QQQ']);
});

test('a failed search is reported as unresolved with searchFailed', async (t) => {
  withSearch(t, async () => {
    throw new Error('Finnhub symbol search failed (HTTP 503)');
  });

  const result = await resolveCompanyInput('Totally Unknown Company');
  assert.equal(result.resolved, false);
  assert.equal(result.searchFailed, true);
});

test('empty and unsupported input does not resolve', async (t) => {
  withSearch(t, async () => []);
  for (const input of ['', '   ', '---', '123 456']) {
    const result = await resolveCompanyInput(input);
    assert.equal(result.resolved, false, `input: ${input}`);
  }
});

test('duplicate search results and whitespace-only symbols are rejected by the scorer', () => {
  const results = [
    { symbol: 'ACME', description: 'Acme Corp' },
    { symbol: 'ACME', description: 'Acme Corp' },
    { symbol: 'ACME.B', description: 'Acme Corp Class B' }
  ];
  const best = pickBestCandidate('acme corp', results);
  assert.equal(best.symbol, 'ACME');
  assert.equal(pickBestCandidate('acme corp', [{ symbol: '', description: 'Acme' }]), null);
});

test('normalizeKey removes punctuation and legal suffix noise consistently', () => {
  assert.equal(normalizeKey('Apple Inc.'), 'APPLE INC');
  assert.equal(normalizeKey('TESLA, INC.'), 'TESLA INC');
  assert.equal(normalizeKey('  nvidia   corporation '), 'NVIDIA CORPORATION');
});

test('shared industry words and partial substrings do not identify a company', () => {
  assert.equal(pickBestCandidate('Maple Energy', [{symbol:'XYZ', description:'Sunrise Energy Ltd'}]), null);
  assert.equal(pickBestCandidate('Rocket', [{symbol:'ZZZ', description:'PocketRocket Inc'}]), null);
  assert.equal(pickBestCandidate('Maple Energy', [{symbol:'   ', description:'Maple Energy'}]), null);
});
