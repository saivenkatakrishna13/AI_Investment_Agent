import { SearchError } from '../lib/errors';

/**
 * Deterministic responses for local design QA only.
 * Loaded through a dynamic import behind import.meta.env.DEV.
 *
 * Triggers: __full, __apple, __rate, __ai, __slow, __fail
 */
const NEWS = [
  {
    title: 'Apple’s services revenue tops expectations as installed base hits a record',
    description:
      'Subscription growth across iCloud, Music and the App Store offset softer hardware sales in the quarter.',
    url: 'https://example.com/apple-services',
    publishedAt: '2026-12-11T14:10:00Z',
    source: { name: 'Reuters' },
  },
  {
    title: 'アップル、macOS 27向けにメニューバーユーティリティを再構築すると発表',
    description:
      '新しい半導体と合わせて、開発者向けツールの刷新も明らかにした。詳細は続報を待つ。',
    url: 'https://example.com/apple-jp',
    publishedAt: '2026-12-11T09:02:00Z',
    source: { name: 'Nikkei' },
  },
  {
    title: 'Analysts split on Apple’s AI roadmap after a quiet product cycle',
    description: '',
    url: 'https://example.com/apple-analysts',
    publishedAt: '2026-12-10T18:45:00Z',
    source: { name: 'Bloomberg' },
  },
  {
    title: 'What a stronger dollar means for mega-cap hardware margins',
    description: 'Currency headwinds are back on the agenda for the December quarter.',
    url: 'https://example.com/currency',
    publishedAt: '2026-12-09T11:30:00Z',
    source: { name: 'Financial Times' },
  },
  {
    title: 'Apple supplier orders point to a steadier first half',
    description: 'Component bookings suggest inventory normalisation is close to complete.',
    url: 'https://example.com/suppliers',
    publishedAt: '',
    source: null,
  },
];

const LONG_SUMMARY =
  'Apple remains a high-quality compounder with an unusually durable cash engine, but the current multiple already prices in steady services growth and a smooth hardware refresh cycle. Free cash flow covers buybacks and the dividend with room to spare, while net cash and a loyal installed base blunt downside in a soft consumer environment. The risk is not solvency but expectations: any delay in the AI feature cycle or a weaker upgrade cycle would compress the multiple faster than earnings estimates fall. Position sizing, not conviction, is the open question.';

const LONG_VERDICT =
  'The business quality is not in doubt. The price already assumes execution. Treat any further multiple expansion as borrowed from future returns, keep the position at a normal weight, and revisit if the services growth rate decelerates below the mid-teens for two consecutive quarters.';

function analysis(overrides = {}) {
  return {
    decision: 'INVEST',
    confidence: 82,
    summary: LONG_SUMMARY,
    keyReasons: [
      'Services mix keeps gross margin above 46% while hardware volumes normalise.',
      'Buybacks retired roughly 3% of shares over the trailing year without stretching the balance sheet.',
      'Installed base and switching costs make revenue less cyclical than peers.',
      'Net cash position gives room to keep returning capital through a downturn.',
    ],
    risks: [
      'A 30x earnings multiple leaves little room for a slower upgrade cycle.',
      'Regulatory pressure on App Store fees could trim services margin.',
      'China demand remains sensitive to currency and local competition.',
    ],
    newsSummary:
      'Coverage is mixed: services strength is offset by caution on the AI roadmap and currency headwinds.',
    finalVerdict: LONG_VERDICT,
    provider: 'NVIDIA NIM (nemotron-3-nano-omni-30b-a3b-reasoning)',
    ...overrides,
  };
}

function history(count, { newest = '2026-12-11', start = 191.2, step = 1.18 } = {}) {
  const out = [];
  const end = new Date(`${newest}T00:00:00Z`);
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date(end.getTime() - i * 86400000);
    const drift = Math.sin(i / 7) * 4.2 + Math.cos(i / 3.1) * 1.6;
    out.push({
      date: date.toISOString().slice(0, 10),
      price: Number((start + (count - i) * step + drift).toFixed(2)),
    });
  }
  return out;
}

function payload({ points = 126, status = 'available', ai = analysis(), news = NEWS } = {}) {
  return {
    company: { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ NMS - GLOBAL MARKET' },
    companyName: 'Apple Inc.',
    ticker: 'AAPL',
    financialMetrics: {
      currency: 'USD',
      currentPrice: '$338.65',
      dailyChange: '-$2.78 (-0.81%)',
      dailyChangePercent: '-0.81%',
      previousClose: '$341.43',
      high: '$342.35',
      low: '$338.15',
      open: '$341.42',
      marketCap: '$4.92T',
      peRatio: '37.23',
      eps: '$8.97',
      revenue: '$416.16B',
      profitMargin: '26.31%',
    },
    historicalData: points ? history(points) : [],
    historicalStatus: status,
    historicalReason:
      status === 'rate_limited'
        ? 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.'
        : null,
    newsData: news,
    aiAnalysis: ai,
    ...ai,
  };
}

const FIXTURES = {
  __full: () => payload(),
  __apple: () => payload({ points: 0, status: 'rate_limited' }),
  __rate: () => payload({ points: 0, status: 'rate_limited' }),
  __ai: () =>
    payload({
      ai: analysis({
        decision: 'WATCHLIST',
        confidence: 0,
        provider: 'unavailable',
        summary:
          'AI analysis is temporarily unavailable (NVIDIA NIM Service Error (503): upstream unavailable).',
        keyReasons: [],
        risks: ['AI-generated risk assessment is unavailable for this request.'],
        finalVerdict: 'Unable to generate an AI verdict right now.',
      }),
    }),
  __slow: () => ({
    ...payload(),
    company: { symbol: 'SLOW', name: 'Slow Co.', exchange: 'NYSE' },
    ticker: 'SLOW',
    companyName: 'Slow Co.',
  }),
  __retry: () => {
    retryCalls += 1;
    if (retryCalls < 3) {
      return new SearchError('The analysis server is starting up. Try again in a moment.', {
        status: 503,
        retryable: true,
      });
    }
    return payload();
  },
  __fail: () =>
    new SearchError('The analysis server is starting up. Try again in a moment.', {
      status: 503,
      retryable: false,
    }),
};

const SUGGESTIONS = [
  { symbol: 'AAPL', displaySymbol: 'AAPL', description: 'APPLE INC', type: 'Common Stock' },
  { symbol: 'NVDA', displaySymbol: 'NVDA', description: 'NVIDIA CORP', type: 'Common Stock' },
  { symbol: 'MSFT', displaySymbol: 'MSFT', description: 'MICROSOFT CORP', type: 'Common Stock' },
  { symbol: 'AMZN', displaySymbol: 'AMZN', description: 'AMAZON.COM INC', type: 'Common Stock' },
  { symbol: 'TSLA', displaySymbol: 'TSLA', description: 'TESLA INC', type: 'Common Stock' },
  { symbol: 'TCS.NS', displaySymbol: 'TCS', description: 'TATA CONSULTANCY SERV LT', type: 'Common Stock' },
];

export function getSuggestions(query) {
  const term = String(query || '').trim().toUpperCase();
  if (!term || term.startsWith('__')) return [];
  return SUGGESTIONS.filter(
    (item) => item.symbol.includes(term) || item.description.includes(term)
  ).slice(0, 6);
}

let retryCalls = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ALIASES = { aapl: '__full', apple: '__full', nvda: '__full', msft: '__full', amzn: '__full', tsla: '__full' };

export async function getFixture(query) {
  const key = String(query || '').trim().toLowerCase();
  const resolved = FIXTURES[key] ? key : ALIASES[key];
  const make = resolved ? FIXTURES[resolved] : null;
  if (!make) return null;

  await sleep(key === '__slow' ? 4500 : 500);

  const value = make();
  if (value instanceof Error) throw value;

  return JSON.parse(JSON.stringify(value));
}
