const express = require('express');
const router = express.Router();
const finnhubService = require('../services/finnhubService');
const alphaVantageService = require('../services/alphaVantageService');
const newsService = require('../services/newsService');
const nvidiaService = require('../services/nvidiaService');
const { selectRelevantNews } = require('../services/newsRelevance');

// Providers quote in the company's listing currency, so never assume USD.
const CURRENCY_SYMBOLS = {
  USD: '$', INR: '₹', EUR: '€', GBP: '£', JPY: '¥', CNY: '¥',
  CAD: 'CA$', AUD: 'A$', HKD: 'HK$', SGD: 'S$', CHF: 'CHF ', BRL: 'R$'
};

const currencySymbol = (code) => {
  const key = String(code || 'USD').toUpperCase();
  return CURRENCY_SYMBOLS[key] || `${key} `;
};

const formatPrice = (num, code) => `${currencySymbol(code)}${num.toFixed(2)}`;

// Signed day change keeps the minus sign: -$2.78 / +₹10.00.
const formatPriceChange = (num, code) =>
  `${num >= 0 ? '+' : '-'}${currencySymbol(code)}${Math.abs(num).toFixed(2)}`;

// Amounts that only need a minus when negative, e.g. EPS.
const formatSignedAmount = (num, code) =>
  `${num < 0 ? '-' : ''}${currencySymbol(code)}${Math.abs(num).toFixed(2)}`;

const formatPercent = (num) => `${num >= 0 ? '+' : '-'}${Math.abs(num).toFixed(2)}%`;

// Helper to format market capitalization from either raw dollars or millions
const formatMarketCap = (val, unit = 'dollars', currency = 'USD') => {
  if (val === undefined || val === null || val === 'None' || val === '') return 'Unavailable';
  let num = parseFloat(val);
  if (!Number.isFinite(num) || num <= 0) return 'Unavailable';

  // If unit is 'millions' (from Finnhub profile.marketCapitalization)
  if (unit === 'millions') {
    num = num * 1e6;
  }

  const sym = currencySymbol(currency);
  if (num >= 1e12) {
    return `${sym}${(num / 1e12).toFixed(2)}T`;
  } else if (num >= 1e9) {
    return `${sym}${(num / 1e9).toFixed(2)}B`;
  } else if (num >= 1e6) {
    return `${sym}${(num / 1e6).toFixed(2)}M`;
  }
  return `${sym}${num.toLocaleString()}`;
};

// Autocomplete search endpoint
router.get('/search', async (req, res) => {
  const rawQuery = req.query.q;
  // Repeated ?q= params arrive as an array; use the first one instead of crashing.
  const query = Array.isArray(rawQuery) ? rawQuery[0] : rawQuery;
  if (typeof query !== 'string' || !query.trim()) {
    return res.json([]);
  }
  try {
    const results = await finnhubService.searchSymbols(query);
    res.json(results);
  } catch (err) {
    console.error('Search route error:', err.message);
    res.json([]);
  }
});

router.post('/research', async (req, res) => {
  const { company } = req.body || {};

  if (typeof company !== 'string' || !company.trim()) {
    return res.status(400).json({ error: 'Company name or ticker is required' });
  }

  if (company.trim().length > 60) {
    return res.status(400).json({ error: 'Company name or ticker is too long (max 60 characters)' });
  }

  try {
    const rawInput = company.trim();
    let ticker = rawInput.toUpperCase();
    let companyDisplayName = rawInput;
    const providerErrors = [];

    const directAliases = {
      'APPLE': 'AAPL',
      'APPLE INC': 'AAPL',
      'APPLE INC.': 'AAPL',
      'MICROSOFT': 'MSFT',
      'MICROSOFT CORP': 'MSFT',
      'MICROSOFT CORPORATION': 'MSFT',
      'GOOGLE': 'GOOGL',
      'ALPHABET': 'GOOGL',
      'ALPHABET INC': 'GOOGL',
      'AMAZON': 'AMZN',
      'AMAZON.COM': 'AMZN',
      'AMAZON.COM INC': 'AMZN',
      'TESLA': 'TSLA',
      'TESLA INC': 'TSLA',
      'TESLA, INC.': 'TSLA',
      'NVIDIA': 'NVDA',
      'NVIDIA CORP': 'NVDA',
      'NVIDIA CORPORATION': 'NVDA',
      'META': 'META',
      'FACEBOOK': 'META',
      'NETFLIX': 'NFLX',
      'TCS': 'TCS.NS'
    };

    if (directAliases[ticker]) {
      ticker = directAliases[ticker];
    } else if (!/^[A-Z]{1,5}(\.[A-Z]{1,3})?$/.test(ticker)) {
      try {
        const searchRes = await finnhubService.searchSymbols(rawInput);
        if (searchRes && searchRes.length > 0) {
          ticker = searchRes[0].symbol;
          if (searchRes[0].description) {
            companyDisplayName = searchRes[0].description;
          }
        }
      } catch (lookupErr) {
        console.warn('Could not resolve company name to ticker, using raw query:', rawInput);
      }
    }

    console.log(`Starting research for: ${rawInput} (resolved ticker: ${ticker})`);

    // Fetch data in parallel with resilient multi-provider fallbacks
    const [finnhubData, alphaVantageOverview, alphaVantageQuote, newsData, historicalPrices] = await Promise.all([
      finnhubService.getCompanyData(ticker).catch(e => {
        providerErrors.push('finnhub');
        console.warn('Finnhub getCompanyData error:', e.message);
        return { profile: {}, quote: {}, metric: {}, news: [] };
      }),
      alphaVantageService.getCompanyOverview(ticker).catch(e => {
        providerErrors.push('alphaVantage');
        console.warn('AlphaVantage overview error:', e.message);
        return {};
      }),
      alphaVantageService.getGlobalQuote(ticker).catch(e => {
        providerErrors.push('alphaVantageQuote');
        console.warn('AlphaVantage global quote error:', e.message);
        return {};
      }),
      newsService.getLatestNews(companyDisplayName || ticker).catch(e => {
        providerErrors.push('newsapi');
        console.warn('NewsAPI error:', e.message);
        return [];
      }),
      alphaVantageService.getHistoricalPrices(ticker).catch(e => {
        providerErrors.push('alphaVantageHistory');
        console.warn('AlphaVantage historical error:', e.message);
        return {};
      })
    ]);

    // 1. Resolve Best Quote Data (Finnhub primary, Alpha Vantage fallback)
    const finnQuote = finnhubData?.quote || {};
    const avQuote = alphaVantageQuote || {};
    const currencyCode = finnhubData?.profile?.currency || alphaVantageOverview?.Currency || 'USD';
    const currencyKnown = Boolean(finnhubData?.profile?.currency || alphaVantageOverview?.Currency);
    const currencySource = finnhubData?.profile?.currency
      ? 'finnhub'
      : alphaVantageOverview?.Currency
        ? 'alphavantage'
        : 'assumed';

    const resolvedCompanyName =
      finnhubData?.profile?.name ||
      alphaVantageOverview?.Name ||
      companyDisplayName ||
      ticker;
    const resolvedExchange = finnhubData?.profile?.exchange || alphaVantageOverview?.Exchange || null;

    const retrievedAt = new Date().toISOString();

    const toNumber = (value) => {
      const num = typeof value === 'number' ? value : parseFloat(value);
      return Number.isFinite(num) ? num : null;
    };

    // Raw quote numbers, kept beside the display strings for comparisons.
    const rawQuote = {
      price: null, change: null, changePercent: null,
      previousClose: null, high: null, low: null, open: null
    };

    let currentPrice = 'Unavailable';
    let dailyChange = 'Unavailable';
    let dailyChangePercent = 'Unavailable';
    let previousClose = 'Unavailable';
    let high = 'Unavailable';
    let low = 'Unavailable';
    let open = 'Unavailable';

    if (typeof finnQuote.c === 'number' && finnQuote.c > 0) {
      currentPrice = formatPrice(finnQuote.c, currencyCode);
      const d = Number(finnQuote.d);
      const dp = Number(finnQuote.dp);
      // Missing change stays unavailable instead of being shown as a flat +$0.00.
      if (Number.isFinite(d)) dailyChange = formatPriceChange(d, currencyCode);
      if (Number.isFinite(dp)) dailyChangePercent = formatPercent(dp);
      if (typeof finnQuote.pc === 'number' && finnQuote.pc > 0) previousClose = formatPrice(finnQuote.pc, currencyCode);
      if (typeof finnQuote.h === 'number' && finnQuote.h > 0) high = formatPrice(finnQuote.h, currencyCode);
      if (typeof finnQuote.l === 'number' && finnQuote.l > 0) low = formatPrice(finnQuote.l, currencyCode);
      if (typeof finnQuote.o === 'number' && finnQuote.o > 0) open = formatPrice(finnQuote.o, currencyCode);
      rawQuote.price = toNumber(finnQuote.c);
      rawQuote.change = toNumber(finnQuote.d);
      rawQuote.changePercent = toNumber(finnQuote.dp);
      rawQuote.previousClose = toNumber(finnQuote.pc);
      rawQuote.high = toNumber(finnQuote.h);
      rawQuote.low = toNumber(finnQuote.l);
      rawQuote.open = toNumber(finnQuote.o);
    } else if (avQuote['05. price'] && parseFloat(avQuote['05. price']) > 0) {
      const p = parseFloat(avQuote['05. price']);
      const c = parseFloat(avQuote['09. change']);
      const cp = parseFloat(String(avQuote['10. change percent'] || '').replace('%', ''));
      currentPrice = formatPrice(p, currencyCode);
      if (Number.isFinite(c)) dailyChange = formatPriceChange(c, currencyCode);
      if (Number.isFinite(cp)) dailyChangePercent = formatPercent(cp);
      if (avQuote['08. previous close']) previousClose = formatPrice(parseFloat(avQuote['08. previous close']), currencyCode);
      if (avQuote['03. high']) high = formatPrice(parseFloat(avQuote['03. high']), currencyCode);
      if (avQuote['04. low']) low = formatPrice(parseFloat(avQuote['04. low']), currencyCode);
      if (avQuote['02. open']) open = formatPrice(parseFloat(avQuote['02. open']), currencyCode);
      rawQuote.price = toNumber(avQuote['05. price']);
      rawQuote.change = toNumber(avQuote['09. change']);
      rawQuote.changePercent = toNumber(String(avQuote['10. change percent'] || '').replace('%', ''));
      rawQuote.previousClose = toNumber(avQuote['08. previous close']);
      rawQuote.high = toNumber(avQuote['03. high']);
      rawQuote.low = toNumber(avQuote['04. low']);
      rawQuote.open = toNumber(avQuote['02. open']);
    }

    // Provider timestamp for the quote, so retrieval time is never mistaken for it.
    const quoteAsOf = (() => {
      const unix = Number(finnQuote.t);
      if (Number.isFinite(unix) && unix > 0) return new Date(unix * 1000).toISOString();
      const avDay = avQuote['07. latest trading day'];
      if (typeof avDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(avDay)) return `${avDay}T00:00:00.000Z`;
      return null;
    })();

    // 2. Resolve Best Fundamental Valuation Metrics
    let marketCap = 'Unavailable';
    let marketCapRaw = null; // whole currency units
    let marketCapSource = null;
    if (alphaVantageOverview?.MarketCapitalization && !alphaVantageOverview.isRateLimited) {
      marketCap = formatMarketCap(alphaVantageOverview.MarketCapitalization, 'dollars', currencyCode);
      marketCapRaw = toNumber(alphaVantageOverview.MarketCapitalization);
      marketCapSource = 'alphavantage';
    } else if (finnhubData?.profile?.marketCapitalization) {
      marketCap = formatMarketCap(finnhubData.profile.marketCapitalization, 'millions', currencyCode);
      marketCapRaw = toNumber(finnhubData.profile.marketCapitalization);
      if (marketCapRaw !== null) marketCapRaw *= 1e6; // Finnhub reports millions
      marketCapSource = 'finnhub';
    } else if (finnhubData?.metric?.marketCapitalization) {
      marketCap = formatMarketCap(finnhubData.metric.marketCapitalization, 'millions', currencyCode);
      marketCapRaw = toNumber(finnhubData.metric.marketCapitalization);
      if (marketCapRaw !== null) marketCapRaw *= 1e6;
      marketCapSource = 'finnhub';
    }

    let peRatio = 'Unavailable';
    let peRatioRaw = null;
    let peSource = null;
    const avPeRatio = parseFloat(alphaVantageOverview?.PERatio);
    if (Number.isFinite(avPeRatio) && alphaVantageOverview.PERatio !== 'None' && !alphaVantageOverview.isRateLimited) {
      peRatio = avPeRatio.toFixed(2);
      peRatioRaw = avPeRatio;
      peSource = 'alphavantage';
    } else if (typeof finnhubData?.metric?.peTTM === 'number' && finnhubData.metric.peTTM > 0) {
      peRatio = finnhubData.metric.peTTM.toFixed(2);
      peRatioRaw = finnhubData.metric.peTTM;
      peSource = 'finnhub';
    } else if (typeof finnhubData?.metric?.peBasicExclExtraTTM === 'number' && finnhubData.metric.peBasicExclExtraTTM > 0) {
      peRatio = finnhubData.metric.peBasicExclExtraTTM.toFixed(2);
      peRatioRaw = finnhubData.metric.peBasicExclExtraTTM;
      peSource = 'finnhub';
    }

    let eps = 'Unavailable';
    let epsRaw = null;
    const avEps = parseFloat(alphaVantageOverview?.EPS);
    if (Number.isFinite(avEps) && alphaVantageOverview.EPS !== 'None' && !alphaVantageOverview.isRateLimited) {
      eps = formatSignedAmount(avEps, currencyCode);
      epsRaw = avEps;
    } else if (typeof finnhubData?.metric?.epsTTM === 'number') {
      eps = formatSignedAmount(finnhubData.metric.epsTTM, currencyCode);
      epsRaw = finnhubData.metric.epsTTM;
    }

    let revenue = 'Unavailable';
    let revenueRaw = null;
    if (alphaVantageOverview?.RevenueTTM && alphaVantageOverview.RevenueTTM !== 'None' && !alphaVantageOverview.isRateLimited) {
      revenue = formatMarketCap(alphaVantageOverview.RevenueTTM, 'dollars', currencyCode);
      revenueRaw = toNumber(alphaVantageOverview.RevenueTTM);
    }

    let profitMargin = 'Unavailable';
    let profitMarginRaw = null; // percent, 0-100
    const avProfitMargin = parseFloat(alphaVantageOverview?.ProfitMargin);
    if (Number.isFinite(avProfitMargin) && alphaVantageOverview.ProfitMargin !== 'None' && !alphaVantageOverview.isRateLimited) {
      profitMargin = `${(avProfitMargin * 100).toFixed(2)}%`;
      profitMarginRaw = avProfitMargin * 100;
    }

    const financialMetrics = {
      currency: currencyCode,
      currentPrice,
      dailyChange: dailyChange !== 'Unavailable' && dailyChangePercent !== 'Unavailable' 
        ? `${dailyChange} (${dailyChangePercent})` 
        : dailyChange,
      dailyChangePercent,
      previousClose,
      high,
      low,
      open,
      marketCap,
      peRatio,
      eps,
      revenue,
      profitMargin
    };

    // Structured, unit-aware numbers for comparisons. The display strings above
    // stay exactly as they are so existing callers keep working.
    const availability = {
      price: rawQuote.price !== null,
      dailyChange: rawQuote.change !== null && rawQuote.changePercent !== null,
      previousClose: rawQuote.previousClose !== null,
      dayRange: rawQuote.low !== null && rawQuote.high !== null,
      marketCap: marketCapRaw !== null,
      peRatio: peRatioRaw !== null,
      eps: epsRaw !== null,
      revenue: revenueRaw !== null,
      profitMargin: profitMarginRaw !== null
    };

    const structuredMetrics = {
      currency: currencyCode,
      currencyKnown,
      currencySource,
      quote: { ...rawQuote },
      marketCap: marketCapRaw !== null ? { value: marketCapRaw, currency: currencyCode } : null,
      peRatio: peRatioRaw,
      eps: epsRaw !== null ? { value: epsRaw, currency: currencyCode } : null,
      revenue: revenueRaw !== null ? { value: revenueRaw, currency: currencyCode } : null,
      profitMarginPercent: profitMarginRaw,
      availability
    };

    // 3. Format Historical Data & Status
    let historicalData = [];
    let historicalStatus = 'available';
    let historicalReason = null;

    if (historicalPrices?.isRateLimited || historicalPrices?.['Information'] || historicalPrices?.['Note']) {
      historicalStatus = 'rate_limited';
      historicalReason = historicalPrices.reason || historicalPrices['Information'] || historicalPrices['Note'] || 'Alpha Vantage standard free-tier limit (25 req/day) reached.';
      console.log(`Historical limit reached for ${ticker}:`, historicalReason);
    } else if (historicalPrices && historicalPrices['Time Series (Daily)']) {
      const series = historicalPrices['Time Series (Daily)'];
      // Drop unusable closes, sort oldest -> newest, then keep the last 126 points.
      historicalData = Object.keys(series)
        .map(date => ({ date, price: parseFloat(series[date] && series[date]['4. close']) }))
        .filter(point => Number.isFinite(point.price) && point.price > 0)
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        .slice(-126);
      if (historicalData.length === 0) {
        historicalStatus = 'unavailable';
        historicalReason = 'Historical price data unavailable for this ticker.';
      }
    } else {
      historicalStatus = 'unavailable';
      historicalReason = 'Historical price data unavailable for this ticker.';
    }

    // 4. News aggregation, relevance selection, and dedupe
    let aggregatedNews = [];
    let newsSource = null;
    if (Array.isArray(newsData) && newsData.length > 0) {
      aggregatedNews = newsData;
      newsSource = 'newsapi';
    } else if (Array.isArray(finnhubData?.news) && finnhubData.news.length > 0) {
      aggregatedNews = finnhubData.news.map(n => ({
        title: n.headline,
        description: n.summary,
        url: n.url,
        publishedAt: n.datetime ? new Date(n.datetime * 1000).toISOString() : new Date().toISOString(),
        source: { name: n.source || 'Finnhub' }
      }));
      newsSource = 'finnhub';
    }

    // Nothing usable from any provider: report the unknown identity instead of
    // letting the AI invent a verdict from an empty payload.
    const hasMarketData = currentPrice !== 'Unavailable' || marketCap !== 'Unavailable';
    if (!hasMarketData && aggregatedNews.length === 0 && providerErrors.length === 0) {
      return res.status(404).json({ error: `No market data found for "${rawInput}". Check the ticker or company name.` });
    }

    // Company coverage first, then broader market coverage. The AI receives the
    // same company list that the dashboard shows.
    const relevance = selectRelevantNews({
      articles: aggregatedNews,
      name: resolvedCompanyName,
      symbol: ticker,
      aliases: [companyDisplayName, finnhubData?.profile?.name, alphaVantageOverview?.Name].filter(Boolean)
    });

    let companyNews = relevance.company;
    const marketNews = relevance.market;
    try {
      if (companyNews.length > 0) {
        companyNews = await nvidiaService.translateJapaneseNews(companyNews);
      }
    } catch (translateError) {
      console.warn('News translation failed, keeping original headlines:', translateError.message);
    }

    // 5. NVIDIA NIM AI Analysis
    const combinedData = {
      company: ticker,
      companyName: resolvedCompanyName,
      fundamentals: financialMetrics,
      news: companyNews,
      historicalStatus,
      newsMeta: {
        companyCount: companyNews.length,
        marketCount: marketNews.length,
        duplicatesDropped: relevance.duplicatesDropped
      }
    };

    console.log(`Sending real data for ${ticker} to NVIDIA NIM (${process.env.NVIDIA_MODEL || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'})...`);
    let analysis;
    try {
      analysis = await nvidiaService.analyzeCompany(combinedData);
    } catch (aiError) {
      // Graceful degradation: a missing key / rate limit / outage in the AI layer
      // must not throw away the market data we already fetched.
      console.error('NVIDIA NIM analysis error:', aiError.message);
      analysis = {
        decision: 'WATCHLIST',
        confidence: 0,
        summary: `AI analysis is temporarily unavailable (${aiError.message}). The fundamental and market data above were retrieved successfully.`,
        keyReasons: [],
        risks: ['AI-generated risk assessment is unavailable for this request.'],
        newsSummary: companyNews.length > 0
          ? 'News headlines were retrieved, but the AI sentiment summary is unavailable right now.'
          : 'No news data available for this ticker.',
        finalVerdict: 'Unable to generate an AI verdict right now. Review the raw metrics and try again shortly.',
        provider: 'unavailable'
      };
    }

    // 6. Return Structured Unified Response
    const provenance = {
      retrievedAt,
      quote: {
        source: rawQuote.price === null
          ? null
          : (typeof finnQuote.c === 'number' && finnQuote.c > 0 ? 'finnhub' : 'alphavantage'),
        asOf: quoteAsOf
      },
      fundamentals: { source: marketCapSource || peSource || null },
      history: {
        source: historicalData.length > 0 ? 'alphavantage' : null,
        status: historicalStatus,
        asOf: historicalData.length > 0 ? historicalData[historicalData.length - 1].date : null
      },
      news: {
        source: newsSource,
        companyCount: companyNews.length,
        marketCount: marketNews.length,
        duplicatesDropped: relevance.duplicatesDropped
      },
      ai: {
        provider: analysis.provider === 'unavailable' ? 'unavailable' : 'nvidia-nim',
        model: process.env.NVIDIA_MODEL || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'
      },
      providerErrors: [...providerErrors]
    };

    res.json({
      company: {
        symbol: ticker,
        name: resolvedCompanyName,
        exchange: resolvedExchange
      },
      // Backward compatibility top-level properties
      companyName: resolvedCompanyName,
      ticker,
      financialMetrics,
      structuredMetrics,
      provenance,
      retrievedAt,
      historicalData,
      historicalStatus,
      historicalReason,
      newsData: companyNews,
      marketNews,
      newsMeta: {
        companyCount: companyNews.length,
        marketCount: marketNews.length,
        duplicatesDropped: relevance.duplicatesDropped,
        inputCount: relevance.inputCount
      },
      aiAnalysis: analysis,
      decision: analysis.decision,
      confidence: analysis.confidence,
      summary: analysis.summary,
      keyReasons: analysis.keyReasons,
      risks: analysis.risks,
      newsSummary: analysis.newsSummary,
      finalVerdict: analysis.finalVerdict,
      provider: analysis.provider
    });

  } catch (error) {
    console.error('Error during research process:', error);
    // Keep the internal message in the log only; it can contain provider details.
    res.status(500).json({ error: 'An error occurred during the research process' });
  }
});

module.exports = router;
