/**
 * Company news relevance.
 *
 * The providers return whatever their search matches: unrelated phones, art
 * events, or a headline that only shares a three-letter ticker. This module
 * scores every article against the resolved instrument identity, drops
 * duplicates, and splits the result into company coverage and broader market
 * coverage. The same list is used for the dashboard, the AI prompt, and the
 * export, so the verdict and the feed always agree.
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

const TRACKING_PARAMS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'utm_id', 'gclid', 'fbclid', 'mc_cid', 'mc_eid', 'ref', 'ref_src', 'sref',
  'cmpid', 'smid', 'partner', 'guccounter'
];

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

/**
 * Build the match profile from the resolved identity.
 * - phrases: full name / alias without legal suffixes (strong evidence)
 * - tokens: distinctive single words from the name (strong evidence)
 * - symbolBase: the ticker without its exchange suffix (weak evidence alone)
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

  const upperSymbol = String(symbol || '').toUpperCase();
  return {
    phrases: [...phrases].filter(Boolean),
    tokens: [...tokens].filter(Boolean),
    symbol: upperSymbol,
    symbolBase: upperSymbol.split('.')[0]
  };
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

  // A bare ticker is weak evidence: "TCS" or "IT" appear in unrelated copy.
  // It only adds a point and never reaches the company threshold on its own.
  const rawText = `${article.title || ''} ${article.description || ''}`;
  if (profile.symbolBase && new RegExp(`\\b${escapeRegExp(profile.symbolBase)}\\b`).test(rawText)) {
    score += 1;
  }

  return { score, matchedTerms: [...new Set(matchedTerms)] };
};

const dedupeArticles = (articles) => {
  const seenUrls = new Set();
  const seenTitles = new Set();
  const kept = [];
  let duplicates = 0;

  for (const article of articles) {
    if (!article || typeof article !== 'object') continue;
    const url = normalizeUrl(article.url);
    const title = normalizeHeadline(article.title);

    // Drop entries with no usable text at all.
    if (!title) continue;

    if ((url && seenUrls.has(url)) || seenTitles.has(title)) {
      duplicates += 1;
      continue;
    }

    if (url) seenUrls.add(url);
    seenTitles.add(title);
    kept.push(article);
  }

  return { kept, duplicates };
};

/**
 * @returns {{
 *   company: object[], market: object[], duplicatesDropped: number,
 *   inputCount: number, companyCount: number, marketCount: number
 * }}
 */
const selectRelevantNews = ({
  articles,
  name,
  symbol,
  aliases = [],
  companyLimit = 8,
  marketLimit = 4
} = {}) => {
  const input = Array.isArray(articles) ? articles : [];
  const { kept, duplicates } = dedupeArticles(input);
  const profile = buildProfile({ name, symbol, aliases });

  const company = [];
  const market = [];

  for (const article of kept) {
    const { score } = scoreArticle(article, profile);
    // Name/alias token match (2+) is required. Bare ticker (1) is not enough.
    if (score >= 2) {
      company.push({ ...article, relevance: 'company' });
    } else {
      market.push({ ...article, relevance: 'market' });
    }
  }

  return {
    company: company.slice(0, companyLimit),
    market: market.slice(0, marketLimit),
    duplicatesDropped: duplicates,
    inputCount: input.length,
    companyCount: company.length,
    marketCount: market.length
  };
};

module.exports = {
  selectRelevantNews,
  normalizeUrl,
  normalizeHeadline,
  buildProfile,
  dedupeArticles,
  scoreArticle
};
