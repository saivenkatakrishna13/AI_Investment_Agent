/**
 * Company news relevance.
 *
 * The providers return whatever their search matches: unrelated phones, art
 * events, or a headline that only shares a three-letter ticker. This module
 * scores every article against the resolved instrument identity, drops
 * duplicates, invalid links and stale/future-dated items, and splits the result
 * into company coverage and broader market coverage. The same list is used for
 * the dashboard, the AI prompt, and the export, so the verdict and the feed
 * always agree.
 */

// Legal suffixes and generic business words that say nothing about identity.
const GENERIC_WORDS = new Set([
  'inc', 'incorporated', 'corp', 'corporation', 'company', 'co', 'ltd', 'limited',
  'plc', 'llc', 'holdings', 'holding', 'group', 'the', 'sa', 'ag', 'nv', 'spa',
  'class', 'ordinary', 'adr', 'ads',
  'market', 'markets', 'stock', 'stocks', 'share', 'shares', 'news', 'financial',
  'finances', 'global', 'international', 'technology', 'technologies', 'systems',
  'solutions', 'services', 'industries', 'brands', 'business', 'daily', 'report',
  'reports', 'price', 'prices', 'trading', 'investors', 'investment'
]);

// Company names that are also ordinary words or historical names. An article
// that mentions only the ambiguous word needs company context; otherwise a
// fruit, rainforest, school or inventor story can qualify as company coverage.
const AMBIGUOUS_TERMS = {
  apple: ['fruit', 'orchard', 'harvest', 'cider', 'pie', 'pies', 'recipe', 'recipes', 'growers', 'crop', 'crops', 'variety', 'nutrition', 'bake', 'baking', 'dessert', 'bushel', 'vinegar', 'picking', 'juice'],
  amazon: ['rainforest', 'deforestation', 'jungle', 'wildlife', 'tribe', 'tribes', 'species', 'basin', 'amazonas', 'indigenous', 'ecology', 'wildfire', 'wildfires', 'lungs of the earth'],
  meta: ['meta analysis', 'meta analytic', 'metastudy', 'cognitive', 'joke', 'jokes', 'humor', 'philosophy', 'linguistic', 'self referential'],
  alphabet: ['educational', 'kids', 'children', 'song', 'songs', 'worksheet', 'worksheets', 'phonics', 'preschool', 'kindergarten', 'letter', 'letters', 'abc', 'tracing', 'literacy', 'learning'],
  tesla: ['nikola', 'inventor', 'coil', 'museum', 'statue', '1856', '1943', 'serbian', 'warsaw']
};

// Broader coverage is only kept when the article actually talks about markets,
// companies or the economy. A provider search can return sport, culture or
// gadget stories that have nothing to do with investing; those are dropped
// instead of filling the market news section.
const MARKET_TERMS = new Set([
  'market', 'markets', 'stock', 'stocks', 'share', 'shares', 'equity', 'equities',
  'earnings', 'revenue', 'profit', 'profits', 'sales', 'quarter', 'quarterly', 'guidance',
  'economy', 'economic', 'economics', 'inflation', 'deflation', 'cpi', 'gdp',
  'fed', 'federal', 'treasury', 'yield', 'yields', 'bond', 'bonds',
  'ipo', 'merger', 'acquisition', 'buyout', 'investor', 'investors', 'investing', 'investment',
  'trading', 'trader', 'traders', 'rally', 'selloff', 'index', 'indices', 'dow', 'nasdaq',
  'dividend', 'buyback', 'valuation', 'analyst', 'analysts', 'upgrade', 'downgrade', 'forecast',
  'outlook', 'tariff', 'tariffs', 'currency', 'crypto', 'bitcoin', 'etf',
  'unemployment', 'jobs'
]);

const MARKET_PHRASES = ['wall street', 'price target', 'interest rate', 'interest rates', 'federal reserve', 'central bank'];

const TRACKING_PARAMS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'utm_id', 'gclid', 'fbclid', 'mc_cid', 'mc_eid', 'ref', 'ref_src', 'sref',
  'cmpid', 'smid', 'partner', 'guccounter'
];

// Provider placeholders for removed or unusable links.
const PLACEHOLDER_HOSTS = new Set(['removed.com', 'www.removed.com']);

const normalizeText = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeUrl = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    TRACKING_PARAMS.forEach((name) => parsed.searchParams.delete(name));
    parsed.hash = '';
    parsed.hostname = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (parsed.pathname.length > 1) parsed.pathname = parsed.pathname.replace(/\/+$/, '');
    const out = parsed.toString();
    return out.replace(/\/+$/, '').toLowerCase();
  } catch (error) {
    return raw.toLowerCase();
  }
};

const normalizeHeadline = (value) => normalizeText(value);

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True when a present link is http(s). Missing links stay allowed (text only). */
const isUsableLink = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    if (PLACEHOLDER_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return true;
  } catch (error) {
    return false;
  }
};

/**
 * Build the match profile from the resolved identity.
 * - phrases: full name / alias without legal suffixes (strong evidence)
 * - tokens: distinctive single words from the name (strong evidence)
 * - symbolBase: the ticker without its exchange suffix (weak evidence alone)
 * - ambiguousTerms: tokens that are also ordinary words and need context
 */
const buildProfile = ({ name, symbol, aliases = [] }) => {
  const phrases = new Set();
  const tokens = new Set();

  const sources = [name, ...aliases].filter((value) => typeof value === 'string' && value.trim());

  for (const source of sources) {
    const words = normalizeText(source)
      .split(' ')
      .filter((word) => word && !GENERIC_WORDS.has(word));
    if (words.length === 0) continue;

    const phrase = words.join(' ');
    if (phrase) phrases.add(phrase);
    if (words.length > 2) phrases.add(words.slice(0, 2).join(' '));
    if (words.length > 1) phrases.add(words[0]);
    for (const word of words) {
      if (word.length >= 3) tokens.add(word);
    }
  }

  const ambiguousTerms = [...tokens].filter((token) => Object.prototype.hasOwnProperty.call(AMBIGUOUS_TERMS, token));

  const upperSymbol = String(symbol || '').toUpperCase();
  return {
    phrases: [...phrases].filter(Boolean),
    tokens: [...tokens].filter(Boolean),
    ambiguousTerms,
    symbol: upperSymbol,
    symbolBase: upperSymbol.split('.')[0]
  };
};

const hasDisqualifier = (paddedBody, ambiguousTerms) => {
  for (const term of ambiguousTerms) {
    const disqualifiers = AMBIGUOUS_TERMS[term] || [];
    for (const word of disqualifiers) {
      if (paddedBody.includes(` ${word} `)) return term;
    }
  }
  return null;
};

const scoreArticle = (article, profile) => {
  const title = normalizeText(article.title);
  const body = normalizeText(`${article.title || ''} ${article.description || ''}`);
  const paddedTitle = ` ${title} `;
  const paddedBody = ` ${body} `;

  let score = 0;
  const matchedTerms = [];

  for (const phrase of profile.phrases) {
    if (!phrase) continue;
    if (paddedTitle.includes(` ${phrase} `) || paddedBody.includes(` ${phrase} `)) {
      score += 4;
      matchedTerms.push(phrase);
    }
  }

  for (const token of profile.tokens) {
    if (paddedBody.includes(` ${token} `)) {
      score += 2;
      matchedTerms.push(token);
    }
  }

  const uniqueTerms = [...new Set(matchedTerms)];
  const ambiguous = profile.ambiguousTerms || [];
  const nonAmbiguous = uniqueTerms.filter((term) => !ambiguous.includes(term));

  // Only an ambiguous word matched (for example "Apple" or "Nikola Tesla"):
  // reject the article when it carries clear non-company context.
  if (uniqueTerms.length > 0 && nonAmbiguous.length === 0 && ambiguous.length > 0) {
    const disqualifiedBy = hasDisqualifier(paddedBody, ambiguous);
    if (disqualifiedBy) {
      return { score: 0, matchedTerms: [], rejectedBy: disqualifiedBy };
    }
  }

  // A bare ticker is weak evidence: "TCS" or "IT" appear in unrelated copy.
  // It only adds a point and never reaches the company threshold on its own.
  const rawText = `${article.title || ''} ${article.description || ''}`;
  if (profile.symbolBase && new RegExp(`\\b${escapeRegExp(profile.symbolBase)}\\b`).test(rawText)) {
    score += 1;
  }

  return { score, matchedTerms: uniqueTerms, rejectedBy: null };
};

const dedupeArticles = (articles) => {
  const seenUrls = new Set();
  const seenTitles = new Set();
  const kept = [];
  let duplicates = 0;
  let invalidLinks = 0;
  let invalidEntries = 0;

  for (const article of articles) {
    if (!article || typeof article !== 'object') {
      invalidEntries += 1;
      continue;
    }
    const title = normalizeHeadline(article.title);

    // Drop entries with no usable text at all.
    if (!title) {
      invalidEntries += 1;
      continue;
    }

    if (!isUsableLink(article.url)) {
      invalidLinks += 1;
      continue;
    }

    const url = normalizeUrl(article.url);

    if ((url && seenUrls.has(url)) || seenTitles.has(title)) {
      duplicates += 1;
      continue;
    }

    if (url) seenUrls.add(url);
    seenTitles.add(title);
    kept.push(article);
  }

  return { kept, duplicates, invalidLinks, invalidEntries };
};

/** True when the text carries at least one finance/market signal. */
const hasMarketContext = (article) => {
  const text = normalizeText(`${article.title || ''} ${article.description || ''}`);
  if (!text) return false;
  const padded = ` ${text} `;
  if (MARKET_PHRASES.some((phrase) => padded.includes(` ${phrase} `))) return true;
  return text.split(' ').some((word) => MARKET_TERMS.has(word));
};

const articleTimestamp = (article) => {
  const raw = article?.publishedAt;
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
};

/**
 * @returns {{
 *   company: object[], market: object[], duplicatesDropped: number,
 *   inputCount: number, companyCount: number, marketCount: number,
 *   invalidLinksDropped: number, invalidEntriesDropped: number, staleDropped: number
 * }}
 */
const selectRelevantNews = ({
  articles,
  name,
  symbol,
  aliases = [],
  companyLimit = 8,
  marketLimit = 4,
  maxAgeDays = 365,
  now = new Date()
} = {}) => {
  const input = Array.isArray(articles) ? articles : [];
  const { kept, duplicates, invalidLinks, invalidEntries } = dedupeArticles(input);
  const profile = buildProfile({ name, symbol, aliases });

  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const futureLimit = (Number.isFinite(nowMs) ? nowMs : Date.now()) + 60 * 60 * 1000;
  const oldestAllowed = (Number.isFinite(nowMs) ? nowMs : Date.now()) - maxAgeDays * 24 * 60 * 60 * 1000;

  const company = [];
  const market = [];
  let staleDropped = 0;
  let offTopicDropped = 0;

  for (const article of kept) {
    const published = articleTimestamp(article);
    // Undated articles stay (with a null date) but never count as fresh evidence.
    // Future-dated and very old articles are dropped instead of being shown.
    if (published !== null && (published > futureLimit || published < oldestAllowed)) {
      staleDropped += 1;
      continue;
    }

    const { score } = scoreArticle(article, profile);
    // Name/alias token match (2+) is required. Bare ticker (1) is not enough.
    if (score >= 2) {
      company.push({ ...article, relevance: 'company' });
    } else if (hasMarketContext(article)) {
      market.push({ ...article, relevance: 'market' });
    } else {
      offTopicDropped += 1;
    }
  }

  return {
    company: company.slice(0, companyLimit),
    market: market.slice(0, marketLimit),
    duplicatesDropped: duplicates,
    inputCount: input.length,
    companyCount: company.length,
    marketCount: market.length,
    invalidLinksDropped: invalidLinks,
    invalidEntriesDropped: invalidEntries,
    staleDropped,
    offTopicDropped
  };
};

module.exports = {
  selectRelevantNews,
  normalizeUrl,
  normalizeHeadline,
  isUsableLink,
  buildProfile,
  dedupeArticles,
  scoreArticle,
  hasMarketContext,
  AMBIGUOUS_TERMS
};
