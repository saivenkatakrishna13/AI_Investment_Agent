/**
 * Company name / ticker resolution.
 *
 * Resolution order (deterministic):
 *   1. Known alias table for common company names (no provider call).
 *   2. Input that already looks like a ticker (1-5 letters, optional .CLASS).
 *   3. Finnhub symbol search, best candidate only when it clearly matches.
 *
 * If the search returns nothing that matches the input, the input is reported
 * as unresolved. The caller must not substitute an unrelated company.
 */
const finnhubService = require('./finnhubService');

const TICKER_RE = /^[A-Z]{1,5}(\.[A-Z]{1,3})?$/;

// "Apple", "Amazon", "Meta", "Alphabet" and "Tesla" are also ordinary words or
// historical people. News relevance asks for stronger context for them.
const ALIASES = {
  APPLE: 'AAPL',
  'APPLE INC': 'AAPL',
  MICROSOFT: 'MSFT',
  'MICROSOFT CORP': 'MSFT',
  'MICROSOFT CORPORATION': 'MSFT',
  GOOGLE: 'GOOGL',
  'GOOGLE INC': 'GOOGL',
  ALPHABET: 'GOOGL',
  'ALPHABET INC': 'GOOGL',
  AMAZON: 'AMZN',
  'AMAZON COM': 'AMZN',
  'AMAZON COM INC': 'AMZN',
  TESLA: 'TSLA',
  'TESLA INC': 'TSLA',
  NVIDIA: 'NVDA',
  'NVIDIA CORP': 'NVDA',
  'NVIDIA CORPORATION': 'NVDA',
  META: 'META',
  'META PLATFORMS': 'META',
  FACEBOOK: 'META',
  NETFLIX: 'NFLX',
  TCS: 'TCS.NS',
  'BERKSHIRE HATHAWAY': 'BRK.B',
  'BERKSHIRE HATHAWAY INC': 'BRK.B',
  BRK: 'BRK.B'
};

const cleanInput = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();

// Uppercase words only: "Apple Inc." and "APPLE, INC" become "APPLE INC".
const normalizeKey = (value) =>
  cleanInput(value)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const aliasTable = new Map(Object.entries(ALIASES).map(([name, ticker]) => [normalizeKey(name), ticker]));

const DESCRIPTION_NOISE = new Set(['inc', 'corp', 'corporation', 'company', 'co', 'ltd', 'limited', 'plc', 'llc', 'holdings', 'group', 'the', 'sa', 'ag', 'nv']);

const significantWords = (value) =>
  normalizeKey(value).split(' ').filter((word) => word && !DESCRIPTION_NOISE.has(word.toLowerCase()));

const scoreCandidate = (query, candidate) => {
  const symbol = String(candidate?.symbol || '').trim().toUpperCase();
  if (!symbol) return 0;
  const queryUpper = cleanInput(query).toUpperCase();
  const symbolBase = symbol.split('.')[0];
  if (symbol === queryUpper || symbolBase === queryUpper) return 100;

  const description = normalizeKey(candidate.description || '');
  const queryKey = normalizeKey(query);
  if (!description || !queryKey) return 0;
  if (description === queryKey) return 90;
  if (description.startsWith(`${queryKey} `) || description.endsWith(` ${queryKey}`)) return 70;

  const queryWords = significantWords(query);
  const descriptionWords = new Set(significantWords(description));
  const overlap = queryWords.filter((word) => descriptionWords.has(word)).length;
  // A single shared industry term cannot establish a multiword company match.
  if (overlap && (overlap === queryWords.length || overlap === descriptionWords.size)) {
    return 30 + Math.min(overlap, 3) * 10;
  }
  return 0;
};

const pickBestCandidate = (query, results) => {
  if (!Array.isArray(results) || results.length === 0) return null;
  let best = null;
  let bestScore = 0;
  for (const candidate of results) {
    const score = scoreCandidate(query, candidate);
    // Strict ">" keeps the provider's order for equal scores.
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : null;
};

/**
 * @returns {Promise<{
 *   input: string, ticker: string, displayName: string|null,
 *   resolved: boolean, method: 'alias'|'ticker'|'search'|'unresolved',
 *   searchFailed: boolean, candidates: string[]
 * }>}
 */
const resolveCompanyInput = async (input) => {
  const raw = cleanInput(input);
  const upper = raw.toUpperCase();
  const normalized = normalizeKey(raw);

  const aliasTicker = aliasTable.get(normalized);
  if (aliasTicker) {
    return { input: raw, ticker: aliasTicker, displayName: null, resolved: true, method: 'alias', searchFailed: false, candidates: [] };
  }

  if (TICKER_RE.test(upper)) {
    return { input: raw, ticker: upper, displayName: null, resolved: true, method: 'ticker', searchFailed: false, candidates: [] };
  }

  let results = [];
  let searchFailed = false;
  try {
    results = await finnhubService.searchSymbols(raw);
  } catch (err) {
    searchFailed = true;
  }

  const best = pickBestCandidate(raw, results);
  if (!best) {
    return {
      input: raw,
      ticker: upper,
      displayName: null,
      resolved: false,
      method: 'unresolved',
      searchFailed,
      candidates: results.map((r) => r.symbol)
    };
  }

  return {
    input: raw,
    ticker: String(best.symbol).toUpperCase(),
    displayName: best.description || null,
    resolved: true,
    method: 'search',
    searchFailed: false,
    candidates: results.map((r) => r.symbol)
  };
};

module.exports = {
  resolveCompanyInput,
  pickBestCandidate,
  normalizeKey,
  cleanInput,
  TICKER_RE,
  ALIASES
};
