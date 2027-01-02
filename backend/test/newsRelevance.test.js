const test = require('node:test');
const assert = require('node:assert/strict');
const {
  selectRelevantNews,
  normalizeUrl,
  dedupeArticles
} = require('../services/newsRelevance');

const article = (title, url, extra = {}) => ({
  title,
  description: extra.description || '',
  url,
  publishedAt: extra.publishedAt || '2026-12-11T09:00:00Z',
  source: { name: extra.source || 'Example' }
});

test('keeps company coverage and separates unrelated market stories', () => {
  const result = selectRelevantNews({
    name: 'Apple Inc.',
    symbol: 'AAPL',
    aliases: ['Apple Inc.'],
    articles: [
      article('Apple services revenue tops expectations', 'https://a.example.com/1'),
      article('Best Android phones of 2026', 'https://a.example.com/2'),
      article('Winter art fair opens downtown', 'https://a.example.com/3'),
      article('AAPL shares rise after upgrade', 'https://a.example.com/4')
    ]
  });

  assert.equal(result.company.length, 1);
  assert.equal(result.company[0].title, 'Apple services revenue tops expectations');
  assert.equal(result.company[0].relevance, 'company');
  // Broader coverage now requires a finance/market signal; gadget and art
  // stories are dropped instead of filling the market news section.
  assert.equal(result.market.length, 1);
  assert.equal(result.market[0].title, 'AAPL shares rise after upgrade');
  assert.equal(result.offTopicDropped, 2);
});

test('a bare ticker is weak evidence and does not qualify on its own', () => {
  const result = selectRelevantNews({
    name: 'Tata Consultancy Services Limited',
    symbol: 'TCS.NS',
    articles: [article('TCS launches a new phone', 'https://a.example.com/tcs')]
  });
  assert.equal(result.company.length, 0);
  // No finance signal either, so the story is dropped rather than shown as market news.
  assert.equal(result.market.length, 0);
  assert.equal(result.offTopicDropped, 1);
});

test('deduplicates by normalized URL and by headline', () => {
  const result = selectRelevantNews({
    name: 'Apple Inc.',
    symbol: 'AAPL',
    articles: [
      article('Apple beats estimates', 'https://www.a.example.com/story/?utm_source=rss'),
      article('Apple beats estimates', 'https://b.example.com/story'),
      article('Apple beats estimates', 'https://www.a.example.com/story'),
      article('Apple announces buyback', 'https://a.example.com/buyback')
    ]
  });
  assert.equal(result.company.length, 2);
  assert.equal(result.duplicatesDropped, 2);
});

test('normalizeUrl drops tracking parameters and trailing slashes', () => {
  assert.equal(
    normalizeUrl('https://WWW.Example.com/story/?utm_medium=x&id=3'),
    'https://example.com/story?id=3'
  );
});

test('dedupeArticles skips entries without a usable title', () => {
  const { kept, duplicates } = dedupeArticles([
    { title: '', url: 'https://a.example.com/empty' },
    article('Apple news', 'https://a.example.com/apple')
  ]);
  assert.equal(kept.length, 1);
  assert.equal(duplicates, 0);
});
