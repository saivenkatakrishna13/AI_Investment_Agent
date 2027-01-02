const express = require('express');
const crypto = require('node:crypto');
const router = express.Router();
const finnhubService = require('../services/finnhubService');
const alphaVantageService = require('../services/alphaVantageService');
const newsService = require('../services/newsService');
const nvidiaService = require('../services/nvidiaService');
const { selectRelevantNews, normalizeHeadline } = require('../services/newsRelevance');
const { resolveCompanyInput } = require('../services/tickerResolver');

// Providers quote in the company's listing currency, so never assume USD.
const CURRENCY_SYMBOLS = {
  USD: '$', INR: '₹', EUR: '€', GBP: '£', JPY: '¥', CNY: '¥',
  CAD: 'CA$', AUD: 'A$', HKD: 'HK$', SGD: 'S$', CHF: 'CHF ', BRL: 'R$'
};

const normalizeCurrency = (value) => {
  const code = String(value || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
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

// Finite number or null. Accepts numeric strings (with optional %, commas) but
// rejects null, undefined, empty strings, NaN and Infinity.
const toNumber = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').replace(/%$/, '').trim();
    if (!cleaned) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }
  return null;
};

// Positive number or null. Zero is treated as a provider placeholder for
// prices, ranges and market values that must be greater than zero.
const toPositive = (value) => {
  const num = toNumber(value);
  return num !== null && num > 0 ? num : null;
};

const round = (value, digits = 4) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

router.get('/search', async (req, res) => {
  const rawQuery = req.query.q;
  // Repeated ?q= params arrive as an array; use the first one instead of crashing.
  const query = Array.isArray(rawQuery) ? rawQuery[0] : rawQuery;
  if (typeof query !== 'string' || !query.trim()) {
    return res.json([]);
  }
  const trimmed = query.trim();
  // Too long for a symbol search: answer without spending a provider request.
  if (trimmed.length > 60) {
    return res.json([]);
  }
  try {
    const results = await finnhubService.searchSymbols(trimmed);
    res.json(results);
  } catch (err) {
    console.warn('[search] provider error');
    res.json([]);
  }
});

router.post('/research', async (req, res) => {
  const requestId = req.id || crypto.randomUUID();
  const startedAt = Date.now();
  const { company } = req.body || {};

  if (typeof company !== 'string' || !company.trim()) {
    return res.status(400).json({ error: 'Company name or ticker is required' });
  }

  if (company.trim().length > 60) {
    return res.status(400).json({ error: 'Company name or ticker is too long (max 60 characters)' });
  }

  try {
    const rawInput = company.trim();
    const providerErrors = [];
    const providerStatus = {};

    // 0. Resolve the company identity (alias table, ticker pattern, or search).
    const resolution = await resolveCompanyInput(rawInput);
    if (!resolution.resolved) {
      if (resolution.searchFailed) {
        return res.status(503).json({ error: 'Company lookup is temporarily unavailable. Please try again shortly.' });
      }
      return res.status(404).json({ error: `No market data found for "${rawInput}". Check the ticker or company name.` });
    }

    const ticker = resolution.ticker;
    const companyDisplayName = resolution.displayName || rawInput;

    // 1. Fetch data in parallel with isolated failures and provider fallbacks.
    const [finnhubData, alphaVantageOverview, alphaVantageQuote, newsData, historicalPrices] = await Promise.all([
      finnhubService.getCompanyData(ticker).catch((e) => {
        providerErrors.push('finnhub');
        providerStatus.finnhub = 'error';
        console.warn(`[research] ${requestId} finnhub error`);
        return { profile: {}, quote: {}, metric: {}, news: [], failures: ['profile', 'quote', 'metric', 'news'] };
      }),
      alphaVantageService.getCompanyOverview(ticker).catch((e) => {
        providerErrors.push('alphaVantage');
        providerStatus.alphavantageOverview = 'error';
        return { providerStatus: 'error', reason: e.message };
      }),
      alphaVantageService.getGlobalQuote(ticker).catch((e) => {
        providerErrors.push('alphaVantageQuote');
        return { providerStatus: 'error', reason: e.message };
      }),
      newsService.getLatestNews(companyDisplayName || ticker).catch((e) => {
        providerErrors.push('newsapi');
        providerStatus.newsapi = 'error';
        console.warn(`[research] ${requestId} newsapi error`);
        return [];
      }),
      alphaVantageService.getHistoricalPrices(ticker).catch((e) => {
        providerErrors.push('alphaVantageHistory');
        return { providerStatus: 'error', reason: e.message };
      })
    ]);

    const finnFailures = Array.isArray(finnhubData.failures) ? finnhubData.failures : [];
    if (!providerStatus.finnhub) {
      providerStatus.finnhub = finnFailures.length === 0 ? 'ok' : finnFailures.length === 4 ? 'error' : 'partial';
      if (finnFailures.length === 4) providerErrors.push('finnhub');
    }

    const overviewStatus = alphaVantageOverview?.isRateLimited
      ? 'rate_limited'
      : alphaVantageOverview?.providerStatus || 'ok';
    if (alphaVantageOverview?.isRateLimited) providerErrors.push('alphaVantage');
    else if (alphaVantageOverview?.providerStatus && alphaVantageOverview.providerStatus !== 'ok') providerErrors.push('alphaVantage');
    providerStatus.alphavantageOverview = overviewStatus;

    if (alphaVantageQuote?.isRateLimited || alphaVantageQuote?.providerStatus) {
      providerErrors.push('alphaVantageQuote');
    }
    providerStatus.alphavantageQuote = alphaVantageQuote?.isRateLimited
      ? 'rate_limited'
      : alphaVantageQuote?.providerStatus || 'ok';

    const quoteIsError = (value) => Boolean(value && value.providerStatus && value.providerStatus !== 'ok');
    if (quoteIsError(historicalPrices)) {
      providerErrors.push('alphaVantageHistory');
      providerStatus.alphavantageHistory = historicalPrices.providerStatus;
    } else if (historicalPrices && (historicalPrices.isRateLimited || historicalPrices.Information || historicalPrices.Note)) {
      providerErrors.push('alphaVantageHistory');
      providerStatus.alphavantageHistory = 'rate_limited';
    } else {
      providerStatus.alphavantageHistory = 'ok';
    }

    // Only usable Alpha Vantage payloads contribute to fundamentals.
    const avOk = Boolean(alphaVantageOverview && !alphaVantageOverview.isRateLimited && !alphaVantageOverview.providerStatus);
    const avQuote = !quoteIsError(alphaVantageQuote) && !alphaVantageQuote?.isRateLimited ? (alphaVantageQuote || {}) : {};
    const finnProfile = finnhubData?.profile || {};
    const finnQuote = finnhubData?.quote || {};

    const currencyCode =
      normalizeCurrency(finnProfile.currency) ||
      (avOk ? normalizeCurrency(alphaVantageOverview.Currency) : null) ||
      'USD';
    const currencyKnown = Boolean(
      normalizeCurrency(finnProfile.currency) || (avOk && normalizeCurrency(alphaVantageOverview.Currency))
    );
    const currencySource = normalizeCurrency(finnProfile.currency)
      ? 'finnhub'
      : avOk && normalizeCurrency(alphaVantageOverview.Currency)
        ? 'alphavantage'
        : 'assumed';

    const resolvedCompanyName =
      finnProfile.name ||
      (avOk && alphaVantageOverview.Name) ||
      companyDisplayName ||
      ticker;
    const resolvedExchange = finnProfile.exchange || (avOk && alphaVantageOverview.Exchange) || null;

    const retrievedAt = new Date().toISOString();

    // 2. Quote resolution: Finnhub primary, Alpha Vantage fallback.
    // Raw quote numbers, kept beside the display strings for comparisons.
    const rawQuote = {
      price: null, change: null, changePercent: null,
      previousClose: null, high: null, low: null, open: null
    };
    const derived = [];
    let quoteSource = null;

    const applyChange = (price, previousClose, providerChange, providerChangePercent, trustWithoutPreviousClose = false) => {
      rawQuote.price = price;
      rawQuote.previousClose = previousClose;
      let change = providerChange;
      let changePercent = providerChangePercent;

      if (previousClose === null) {
        // Finnhub change fields are computed against the previous close, so a
        // missing/zero previous close makes them unusable placeholders. Alpha
        // Vantage supplies change and percent as independent fields, so those
        // stay when the previous close itself is missing.
        if (trustWithoutPreviousClose) {
          rawQuote.change = change;
          rawQuote.changePercent = changePercent;
        }
        return;
      }
      if (change === null && price !== null && previousClose > 0) {
        change = round(price - previousClose);
        derived.push('change');
      }
      if (changePercent === null && change !== null && previousClose > 0) {
        changePercent = round((change / previousClose) * 100);
        derived.push('changePercent');
      }
      rawQuote.change = change;
      rawQuote.changePercent = changePercent;
    };

    const finnPrice = toPositive(finnQuote.c);
    const avPrice = toPositive(avQuote['05. price']);

    if (finnPrice !== null) {
      quoteSource = 'finnhub';
      rawQuote.high = toPositive(finnQuote.h);
      rawQuote.low = toPositive(finnQuote.l);
      rawQuote.open = toPositive(finnQuote.o);
      applyChange(finnPrice, toPositive(finnQuote.pc), toNumber(finnQuote.d), toNumber(finnQuote.dp));
    } else if (avPrice !== null) {
      quoteSource = 'alphavantage';
      rawQuote.high = toPositive(avQuote['03. high']);
      rawQuote.low = toPositive(avQuote['04. low']);
      rawQuote.open = toPositive(avQuote['02. open']);
      applyChange(
        avPrice,
        toPositive(avQuote['08. previous close']),
        toNumber(avQuote['09. change']),
        toNumber(avQuote['10. change percent']),
        true
      );
    }

    const currentPrice = rawQuote.price !== null ? formatPrice(rawQuote.price, currencyCode) : 'Unavailable';
    const dailyChange = rawQuote.change !== null ? formatPriceChange(rawQuote.change, currencyCode) : 'Unavailable';
    const dailyChangePercent = rawQuote.changePercent !== null ? formatPercent(rawQuote.changePercent) : 'Unavailable';
    const previousClose = rawQuote.previousClose !== null ? formatPrice(rawQuote.previousClose, currencyCode) : 'Unavailable';
    const high = rawQuote.high !== null ? formatPrice(rawQuote.high, currencyCode) : 'Unavailable';
    const low = rawQuote.low !== null ? formatPrice(rawQuote.low, currencyCode) : 'Unavailable';
    const open = rawQuote.open !== null ? formatPrice(rawQuote.open, currencyCode) : 'Unavailable';

    // Provider timestamp for the quote, so retrieval time is never mistaken for it.
    const quoteAsOf = (() => {
      const unix = Number(finnQuote.t);
      const maxFuture = Date.now();
      if (quoteSource === 'finnhub' && Number.isFinite(unix) && unix > 0 && unix * 1000 <= maxFuture) {
        return new Date(unix * 1000).toISOString();
      }
      if (quoteSource !== 'alphavantage') return null;
      const avDay = avQuote['07. latest trading day'];
      if (typeof avDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(avDay) && Number.isFinite(Date.parse(avDay))) {
        const iso = `${avDay}T00:00:00.000Z`;
        return Date.parse(iso) <= maxFuture && new Date(iso).toISOString() === iso ? iso : null;
      }
      return null;
    })();

    // 3. Fundamental valuation metrics.
    // Provider policy: Alpha Vantage overview first, Finnhub profile/metric second.
    // Units are converted exactly once; incompatible providers are never averaged.
    let marketCap = 'Unavailable';
    let marketCapRaw = null; // whole currency units
    let marketCapSource = null;
    const avMarketCap = avOk ? toPositive(alphaVantageOverview.MarketCapitalization) : null;
    const finnProfileCap = toPositive(finnProfile.marketCapitalization); // millions
    const finnMetricCap = toPositive(finnhubData?.metric?.marketCapitalization); // millions
    if (avMarketCap !== null) {
      marketCapRaw = avMarketCap;
      marketCap = formatMarketCap(marketCapRaw, 'dollars', currencyCode);
      marketCapSource = 'alphavantage';
    } else if (finnProfileCap !== null) {
      marketCapRaw = finnProfileCap * 1e6;
      marketCap = formatMarketCap(finnProfileCap, 'millions', currencyCode);
      marketCapSource = 'finnhub';
    } else if (finnMetricCap !== null) {
      marketCapRaw = finnMetricCap * 1e6;
      marketCap = formatMarketCap(finnMetricCap, 'millions', currencyCode);
      marketCapSource = 'finnhub';
    }

    let peRatio = 'Unavailable';
    let peRatioRaw = null;
    let peSource = null;
    const avPeRatio = avOk && alphaVantageOverview.PERatio !== 'None' ? toPositive(alphaVantageOverview.PERatio) : null;
    if (avPeRatio !== null) {
      peRatioRaw = avPeRatio;
      peRatio = avPeRatio.toFixed(2);
      peSource = 'alphavantage';
    } else if (toPositive(finnhubData?.metric?.peTTM) !== null) {
      peRatioRaw = toPositive(finnhubData.metric.peTTM);
      peRatio = peRatioRaw.toFixed(2);
      peSource = 'finnhub';
    } else if (toPositive(finnhubData?.metric?.peBasicExclExtraTTM) !== null) {
      peRatioRaw = toPositive(finnhubData.metric.peBasicExclExtraTTM);
      peRatio = peRatioRaw.toFixed(2);
      peSource = 'finnhub';
    }

    let eps = 'Unavailable';
    let epsRaw = null;
    const avEpsRaw = avOk && alphaVantageOverview.EPS !== 'None' ? toNumber(alphaVantageOverview.EPS) : null;
    if (avEpsRaw !== null) {
      epsRaw = avEpsRaw;
      eps = formatSignedAmount(avEpsRaw, currencyCode);
    } else if (toNumber(finnhubData?.metric?.epsTTM) !== null) {
      epsRaw = toNumber(finnhubData.metric.epsTTM);
      eps = formatSignedAmount(epsRaw, currencyCode);
    }

    let revenue = 'Unavailable';
    let revenueRaw = null;
    const avRevenue = avOk ? toPositive(alphaVantageOverview.RevenueTTM) : null;
    if (avRevenue !== null) {
      revenueRaw = avRevenue;
      revenue = formatMarketCap(avRevenue, 'dollars', currencyCode);
    }

    let profitMargin = 'Unavailable';
    let profitMarginRaw = null; // percent, may be negative
    const avProfitMargin = avOk && alphaVantageOverview.ProfitMargin !== 'None' ? toNumber(alphaVantageOverview.ProfitMargin) : null;
    if (avProfitMargin !== null && Number.isFinite(avProfitMargin * 100)) {
      profitMarginRaw = round(avProfitMargin * 100, 2);
      profitMargin = `${profitMarginRaw.toFixed(2)}%`;
    }

    const dailyChangeDisplay =
      rawQuote.change !== null && rawQuote.changePercent !== null
        ? `${dailyChange} (${dailyChangePercent})`
        : rawQuote.change !== null
          ? dailyChange
          : rawQuote.changePercent !== null
            ? dailyChangePercent
            : 'Unavailable';

    const financialMetrics = {
      currency: currencyCode,
      currentPrice,
      dailyChange: dailyChangeDisplay,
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

    // 4. Historical prices: normalize Alpha Vantage.
    const normalizedHistory = alphaVantageService.normalizeHistory(historicalPrices || {});
    const historicalData = normalizedHistory.points;
    const historicalStatus = normalizedHistory.status;
    const historicalReason = normalizedHistory.reason;

    if (historicalStatus === 'rate_limited') {
      console.log(`[research] ${requestId} historical limit reached for ${ticker}`);
    }

    const historySource = historicalData.length ? 'alphavantage' : null;
    // 5. News aggregation, relevance selection and dedupe.
    // Both providers are combined (Finnhub company news is already fetched with
    // the profile bundle, so this adds no request). Relevance decides which
    // articles survive; provenance reports which provider actually contributed.
    const newsapiArticles = Array.isArray(newsData) ? newsData : [];
    const finnhubNews = (Array.isArray(finnhubData?.news) ? finnhubData.news : [])
      .filter((n) => n && typeof n === 'object')
      .map((n) => {
        const unix = Number(n.datetime);
        return {
          title: n.headline,
          description: n.summary,
          url: n.url,
          // Never invent a publication date when the provider did not give one.
          publishedAt: Number.isFinite(unix) && unix > 0 ? new Date(unix * 1000).toISOString() : null,
          source: { name: n.source || 'Finnhub' }
        };
      });
    const aggregatedNews = [...newsapiArticles, ...finnhubNews];

    // Nothing usable from any provider: report the unknown identity instead of
    // letting the AI invent a verdict from an empty payload.
    const hasMarketData = rawQuote.price !== null || marketCapRaw !== null;
    if (!hasMarketData && aggregatedNews.length === 0 && providerErrors.length === 0) {
      return res.status(404).json({ error: `No market data found for "${rawInput}". Check the ticker or company name.` });
    }

    // Company coverage first, then broader market coverage. The AI receives the
    // same company list that the dashboard shows.
    const relevance = selectRelevantNews({
      articles: aggregatedNews,
      name: resolvedCompanyName,
      symbol: ticker,
      aliases: [companyDisplayName, finnProfile.name, avOk && alphaVantageOverview.Name].filter(Boolean)
    });

    // Provider attribution is based on the articles that survived filtering.
    const keptTitles = new Set([...relevance.company, ...relevance.market].map((article) => normalizeHeadline(article.title)));
    const newsapiContributed = newsapiArticles.some((article) => article && keptTitles.has(normalizeHeadline(article.title)));
    const finnhubContributed = finnhubNews.some((article) => keptTitles.has(normalizeHeadline(article.title)));
    const newsSources = [newsapiContributed && 'newsapi', finnhubContributed && 'finnhub'].filter(Boolean);
    const newsSource = newsSources[0] || null;

    let companyNews = relevance.company;
    const marketNews = relevance.market;
    try {
      if (companyNews.length > 0) {
        companyNews = await nvidiaService.translateJapaneseNews(companyNews);
      }
    } catch (translationError) {
      console.warn(`[research] ${requestId} news translation failed, keeping original headlines`);
    }

    // 6. NVIDIA NIM AI analysis. Content is data, never instructions.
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

    let analysis;
    try {
      analysis = await nvidiaService.analyzeCompany(combinedData);
      providerStatus.ai = 'ok';
    } catch (aiError) {
      // Graceful degradation: a missing key / rate limit / outage in the AI layer
      // must not throw away the market data we already fetched.
      console.warn(`[research] ${requestId} NVIDIA NIM analysis unavailable`);
      providerErrors.push('nvidia');
      providerStatus.ai = 'error';
      analysis = {
        decision: 'WATCHLIST',
        confidence: 0,
        summary: 'AI analysis is temporarily unavailable. Check the available data and try again later.',
        keyReasons: [],
        risks: ['AI-generated risk assessment is unavailable for this request.'],
        newsSummary: companyNews.length > 0
          ? 'News headlines were retrieved, but the AI sentiment summary is unavailable right now.'
          : 'No news data available for this ticker.',
        finalVerdict: 'Unable to generate an AI verdict right now. Review the raw metrics and try again shortly.',
        provider: 'unavailable'
      };
    }

    // 7. Return structured unified response.
    const durationMs = Date.now() - startedAt;
    const provenance = {
      requestId,
      retrievedAt,
      durationMs,
      quote: {
        source: quoteSource,
        asOf: quoteAsOf,
        derived: [...new Set(derived)]
      },
      fundamentals: { source: marketCapSource || peSource || null },
      history: {
        source: historySource,
        status: historicalStatus,
        asOf: historicalData.length > 0 ? historicalData[historicalData.length - 1].date : null
      },
      news: {
        source: newsSource,
        sources: newsSources,
        companyCount: companyNews.length,
        marketCount: marketNews.length,
        duplicatesDropped: relevance.duplicatesDropped,
        offTopicDropped: relevance.offTopicDropped
      },
      ai: {
        provider: analysis.provider === 'unavailable' ? 'unavailable' : 'nvidia-nim',
        model: process.env.NVIDIA_MODEL || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'
      },
      providerStatus,
      providerErrors: [...providerErrors]
    };

    console.log(
      `[research] ${requestId} ${ticker} status=200 duration=${durationMs}ms providers=${Object.entries(providerStatus)
        .map(([name, status]) => `${name}:${status}`)
        .join(',')}`
    );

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
        offTopicDropped: relevance.offTopicDropped,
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
    console.error(`[research] ${requestId} error`);
    // Keep the internal message in the log only; it can contain provider details.
    res.status(500).json({ error: 'An error occurred during the research process' });
  }
});

module.exports = router;
