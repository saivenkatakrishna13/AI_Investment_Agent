import { isUnavailable } from './format';

const CURRENCY_SYMBOLS = {
  USD: '$', INR: '₹', EUR: '€', GBP: '£', JPY: '¥', CNY: '¥',
  CAD: 'CA$', AUD: 'A$', HKD: 'HK$', SGD: 'S$', CHF: 'CHF ', BRL: 'R$'
};

export function currencySymbol(code) {
  if (!code) return '';
  return CURRENCY_SYMBOLS[String(code).toUpperCase()] || `${String(code).toUpperCase()} `;
}

export function toNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || isUnavailable(text)) return null;
  const negative = /^[-−]/.test(text);
  const cleaned = text.replace(/[^0-9.]/g, '');
  if (!cleaned) return null;
  const num = parseFloat(cleaned);
  if (!Number.isFinite(num)) return null;
  return negative ? -num : num;
}

/** Percent may arrive as "+2.10%" or "-1.96". */
export function toPercent(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;
  return toNumber(value.replace('%', ''));
}

const known = (payload, key) => {
  const structured = payload?.structuredMetrics?.availability;
  const value = payload?.structuredMetrics;
  if (!value) return undefined;
  return structured && key in structured ? structured[key] : undefined;
};

/**
 * Normalise a research payload into numbers with units.
 * Uses the structured fields when present and falls back to the display
 * strings, so an older backend response still renders.
 */
export function readMetrics(payload) {
  const structured = payload?.structuredMetrics || null;
  const display = payload?.financialMetrics || {};
  const currency = structured?.currency || display.currency || null;
  const currencyKnown = structured ? structured.currencyKnown !== false : Boolean(display.currency);

  const price = toNumber(structured?.quote?.price) ?? toNumber(display.currentPrice);
  const change = toNumber(structured?.quote?.change) ?? toNumber(display.dailyChange);
  const changePercent =
    toNumber(structured?.quote?.changePercent) ??
    toPercent(display.dailyChangePercent) ??
    toPercent(display.dailyChange?.match(/\(([^)]+)\)\s*$/)?.[1]);

  const marketCap = toNumber(structured?.marketCap?.value) ?? toNumber(display.marketCap);
  const peRatio = toNumber(structured?.peRatio) ?? toNumber(display.peRatio);
  const eps = toNumber(structured?.eps?.value) ?? toNumber(display.eps);
  const revenue = toNumber(structured?.revenue?.value) ?? toNumber(display.revenue);
  const profitMarginPercent =
    toNumber(structured?.profitMarginPercent) ?? toPercent(display.profitMargin);

  const availability = {
    price: known(payload, 'price') ?? price !== null,
    dailyChange: known(payload, 'dailyChange') ?? (change !== null && changePercent !== null),
    previousClose: known(payload, 'previousClose') ?? !isUnavailable(display.previousClose),
    dayRange:
      known(payload, 'dayRange') ??
      (!isUnavailable(display.low) && !isUnavailable(display.high)),
    marketCap: known(payload, 'marketCap') ?? marketCap !== null,
    peRatio: known(payload, 'peRatio') ?? peRatio !== null,
    eps: known(payload, 'eps') ?? eps !== null,
    revenue: known(payload, 'revenue') ?? revenue !== null,
    profitMargin: known(payload, 'profitMargin') ?? profitMarginPercent !== null,
  };

  return {
    currency,
    currencyKnown,
    price,
    change,
    changePercent,
    previousClose: toNumber(structured?.quote?.previousClose) ?? toNumber(display.previousClose),
    high: toNumber(structured?.quote?.high) ?? toNumber(display.high),
    low: toNumber(structured?.quote?.low) ?? toNumber(display.low),
    marketCap,
    peRatio,
    eps,
    revenue,
    profitMarginPercent,
    availability,
    display,
  };
}

export function formatMoney(value, currency, { compact = false } = {}) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Unavailable';
  if (!currency) return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 2 : 2,
      minimumFractionDigits: compact ? 0 : 2,
    }).format(value);
  } catch {
    return `${currencySymbol(currency)}${value.toFixed(2)}`;
  }
}

export function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Unavailable';
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

export function formatPercent(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Unavailable';
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toFixed(digits)}%`;
}

export function formatDateTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateTimeSeconds(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function availabilityCount(metrics) {
  return Object.values(metrics.availability).filter(Boolean).length;
}

export const MODEL_LABELS = {
  'finnhub': 'Finnhub',
  'alphavantage': 'Alpha Vantage',
  'newsapi': 'NewsAPI',
  'nvidia-nim': 'NVIDIA NIM',
};
