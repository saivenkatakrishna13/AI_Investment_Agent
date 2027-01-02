// Manual local diagnostic. Keep payloads, URLs and credentials out of logs.
const dotenv = require('dotenv');
const finnhub = require('./services/finnhubService');
const alpha = require('./services/alphaVantageService');
const news = require('./services/newsService');

async function debug(symbol) {
  for (const [name, check] of [
    ['Finnhub', async () => (await finnhub.getCompanyData(symbol)).failures.length === 0],
    ['Alpha Vantage overview', async () => Boolean((await alpha.getCompanyOverview(symbol)).Symbol)],
    ['NewsAPI', async () => Array.isArray(await news.getLatestNews(symbol))]
  ]) {
    try {
      console.log(name, await check() ? 'ok' : 'incomplete');
    } catch {
      console.warn(name, 'unavailable');
    }
  }
}

if (require.main === module) {
  dotenv.config({ quiet: true });
  if (process.env.NODE_ENV === 'production' || process.argv[2] !== '--live') {
    console.warn('For local diagnostics only. Use --live to allow provider requests.');
    process.exitCode = 1;
  } else {
    debug('TCS.BSE');
  }
}
