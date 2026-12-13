const express = require('express');
const router = express.Router();
const finnhubService = require('../services/finnhubService');
const alphaVantageService = require('../services/alphaVantageService');
const newsService = require('../services/newsService');
const nvidiaService = require('../services/nvidiaService');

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
    }

    // 2. Resolve Best Fundamental Valuation Metrics
    let marketCap = 'Unavailable';
    if (alphaVantageOverview?.MarketCapitalization && !alphaVantageOverview.isRateLimited) {
      marketCap = formatMarketCap(alphaVantageOverview.MarketCapitalization, 'dollars', currencyCode);
    } else if (finnhubData?.profile?.marketCapitalization) {
      marketCap = formatMarketCap(finnhubData.profile.marketCapitalization, 'millions', currencyCode);
    } else if (finnhubData?.metric?.marketCapitalization) {
      marketCap = formatMarketCap(finnhubData.metric.marketCapitalization, 'millions', currencyCode);
    }

    let peRatio = 'Unavailable';
    const avPeRatio = parseFloat(alphaVantageOverview?.PERatio);
    if (Number.isFinite(avPeRatio) && alphaVantageOverview.PERatio !== 'None' && !alphaVantageOverview.isRateLimited) {
      peRatio = avPeRatio.toFixed(2);
    } else if (typeof finnhubData?.metric?.peTTM === 'number' && finnhubData.metric.peTTM > 0) {
      peRatio = finnhubData.metric.peTTM.toFixed(2);
    } else if (typeof finnhubData?.metric?.peBasicExclExtraTTM === 'number' && finnhubData.metric.peBasicExclExtraTTM > 0) {
      peRatio = finnhubData.metric.peBasicExclExtraTTM.toFixed(2);
    }

    let eps = 'Unavailable';
    const avEps = parseFloat(alphaVantageOverview?.EPS);
    if (Number.isFinite(avEps) && alphaVantageOverview.EPS !== 'None' && !alphaVantageOverview.isRateLimited) {
      eps = formatSignedAmount(avEps, currencyCode);
    } else if (typeof finnhubData?.metric?.epsTTM === 'number') {
      eps = formatSignedAmount(finnhubData.metric.epsTTM, currencyCode);
    }

    let revenue = 'Unavailable';
    if (alphaVantageOverview?.RevenueTTM && alphaVantageOverview.RevenueTTM !== 'None' && !alphaVantageOverview.isRateLimited) {
      revenue = formatMarketCap(alphaVantageOverview.RevenueTTM, 'dollars', currencyCode);
    }

    let profitMargin = 'Unavailable';
    const avProfitMargin = parseFloat(alphaVantageOverview?.ProfitMargin);
    if (Number.isFinite(avProfitMargin) && alphaVantageOverview.ProfitMargin !== 'None' && !alphaVantageOverview.isRateLimited) {
      profitMargin = `${(avProfitMargin * 100).toFixed(2)}%`;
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

    // 4. News Aggregation & Dynamic Japanese Translation
    let finalNews = [];
    if (Array.isArray(newsData) && newsData.length > 0) {
      finalNews = newsData;
    } else if (Array.isArray(finnhubData?.news) && finnhubData.news.length > 0) {
      finalNews = finnhubData.news.map(n => ({
        title: n.headline,
        description: n.summary,
        url: n.url,
        publishedAt: n.datetime ? new Date(n.datetime * 1000).toISOString() : new Date().toISOString(),
        source: { name: n.source || 'Finnhub' }
      }));
    }

    // Nothing usable from any provider: report the unknown identity instead of
    // letting the AI invent a verdict from an empty payload.
    const hasMarketData = currentPrice !== 'Unavailable' || marketCap !== 'Unavailable';
    if (!hasMarketData && finalNews.length === 0 && providerErrors.length === 0) {
      return res.status(404).json({ error: `No market data found for "${rawInput}". Check the ticker or company name.` });
    }

    // Dynamically translate Japanese news articles into English
    finalNews = await nvidiaService.translateJapaneseNews(finalNews);

    const resolvedCompanyName = 
      finnhubData?.profile?.name || 
      alphaVantageOverview?.Name || 
      companyDisplayName || 
      ticker;
    const resolvedExchange = finnhubData?.profile?.exchange || alphaVantageOverview?.Exchange || null;

    // 5. NVIDIA NIM AI Analysis
    const combinedData = {
      company: ticker,
      companyName: resolvedCompanyName,
      fundamentals: financialMetrics,
      news: finalNews,
      historicalStatus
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
        newsSummary: finalNews.length > 0
          ? 'News headlines were retrieved, but the AI sentiment summary is unavailable right now.'
          : 'No news data available for this ticker.',
        finalVerdict: 'Unable to generate an AI verdict right now. Review the raw metrics and try again shortly.',
        provider: 'unavailable'
      };
    }

    // 6. Return Structured Unified Response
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
      historicalData,
      historicalStatus,
      historicalReason,
      newsData: finalNews,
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
