import { readMetrics, formatMoney, formatPercent } from './metrics';

const FUNDAMENTAL_LABELS = {
  marketCap: 'Market cap',
  peRatio: 'P/E',
  eps: 'EPS',
  revenue: 'Revenue',
  profitMargin: 'Profit margin',
  dayRange: 'Day range',
};

export const aiAvailable = (payload) => {
  const provider = payload?.aiAnalysis?.provider ?? payload?.provider;
  return provider !== 'unavailable';
};

const isValidDecision = (decision) =>
  typeof decision === 'string' && ['INVEST', 'PASS', 'WATCHLIST'].includes(decision.toUpperCase());

/**
 * Compare the current snapshot with the previous usable one.
 * The result separates snapshot-to-snapshot movement from the provider's
 * daily change, and explains every comparison that cannot be made.
 */
export function describeChanges(current, previous) {
  const result = {
    hasPrevious: Boolean(previous),
    price: null,
    decision: null,
    fundamentals: [],
    headlines: [],
    items: 0,
    noMaterialChanges: false,
    previousRetrievedAt: previous?.retrievedAt || null,
    currentRetrievedAt: current?.retrievedAt || null,
  };

  if (!previous || !current) return result;

  const now = readMetrics(current.payload);
  const before = readMetrics(previous.payload);

  // Snapshot-to-snapshot price movement.
  const priceChange = { available: false, reason: null, amount: null, percent: null };
  if (before.price === null || now.price === null) {
    priceChange.reason = 'A price is missing from one of the snapshots.';
  } else if (!before.currencyKnown || !now.currencyKnown) {
    priceChange.reason = 'The quote currency is unknown, so the change cannot be stated.';
  } else if (before.currency && now.currency && before.currency !== now.currency) {
    priceChange.reason = `The snapshots use different currencies (${before.currency} and ${now.currency}).`;
  } else if (before.price === 0) {
    priceChange.reason = 'The earlier snapshot has a zero price, so a percentage cannot be calculated.';
  } else {
    priceChange.available = true;
    priceChange.percent = ((now.price - before.price) / before.price) * 100;
    priceChange.amount = now.price - before.price;
    priceChange.currency = now.currency;
    priceChange.beforePrice = before.price;
    priceChange.afterPrice = now.price;
  }
  result.price = priceChange;
  if (priceChange.available && Math.abs(priceChange.percent) > 0.005) result.items += 1;

  // AI decision: availability is a change; an outage is never a downgrade.
  const nowAi = aiAvailable(current.payload);
  const beforeAi = aiAvailable(previous.payload);
  const nowDecision = nowAi && isValidDecision(current.payload?.decision) ? current.payload.decision : null;
  const beforeDecision = beforeAi && isValidDecision(previous.payload?.decision) ? previous.payload.decision : null;

  if (!nowAi && beforeAi && beforeDecision) {
    result.decision = {
      kind: 'unavailable',
      from: beforeDecision,
      to: null,
      text: `AI assessment is unavailable now. The earlier verdict was ${beforeDecision}, not a new decision.`,
    };
    result.items += 1;
  } else if (nowAi && !beforeAi) {
    result.decision = {
      kind: 'restored',
      from: null,
      to: nowDecision,
      text: nowDecision
        ? `AI assessment is available again: ${nowDecision}.`
        : 'AI assessment is available again.',
    };
    result.items += 1;
  } else if (nowAi && beforeAi && nowDecision && beforeDecision && nowDecision !== beforeDecision) {
    result.decision = {
      kind: 'changed',
      from: beforeDecision,
      to: nowDecision,
      text: `AI decision changed from ${beforeDecision} to ${nowDecision}.`,
    };
    result.items += 1;
  }

  // Fundamentals that appeared or disappeared.
  const appeared = [];
  const disappeared = [];
  for (const [key, label] of Object.entries(FUNDAMENTAL_LABELS)) {
    const was = before.availability[key];
    const is = now.availability[key];
    if (!was && is) appeared.push(label);
    if (was && !is) disappeared.push(label);
  }
  if (appeared.length) {
    result.fundamentals.push({
      kind: 'appeared',
      text: `${appeared.join(', ')} ${appeared.length === 1 ? 'is' : 'are'} now available.`,
    });
  }
  if (disappeared.length) {
    result.fundamentals.push({
      kind: 'disappeared',
      text: `${disappeared.join(', ')} ${disappeared.length === 1 ? 'is' : 'are'} no longer available.`,
    });
  }
  result.items += result.fundamentals.length;

  // New company headlines only, matched by normalized title.
  const normalize = (title) =>
    String(title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const beforeTitles = new Set((previous.payload?.newsData || []).map((article) => normalize(article?.title)));
  const newArticles = (current.payload?.newsData || []).filter(
    (article) => article?.title && !beforeTitles.has(normalize(article.title))
  );
  result.headlines = newArticles.slice(0, 4);
  if (newArticles.length) result.items += 1;

  result.noMaterialChanges = result.items === 0;
  return result;
}

export function priceChangeText(price) {
  if (!price) return 'Unavailable';
  if (!price.available) return 'Unavailable';
  const amount = formatMoney(price.amount, price.currency);
  const percent = formatPercent(price.percent);
  const sign = price.amount > 0 ? '+' : price.amount < 0 ? '−' : '';
  return `${sign}${percent} (${sign}${amount.replace(/^[-−]/, '')}) since the earlier snapshot`;
}

export function snapshotLabel(value) {
  if (!value) return 'Unknown time';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown time';
  // Seconds keep two snapshots from the same minute distinguishable.
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
