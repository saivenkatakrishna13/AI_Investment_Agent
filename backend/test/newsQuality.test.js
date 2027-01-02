const test = require('node:test');
const assert = require('node:assert/strict');
const { selectRelevantNews, scoreArticle, buildProfile, isUsableLink } = require('../services/newsRelevance');

const NOW = new Date('2027-01-02T00:00:00Z');
const article = (title, url, extra = {}) => ({
  title,
  description: extra.description || '',
  url,
  publishedAt: extra.publishedAt === undefined ? '2026-12-20T09:00:00Z' : extra.publishedAt,
  source: { name: extra.source || 'Example' }
});

const classify = (identity, articles) =>
  selectRelevantNews({ ...identity, articles, now: NOW });

test('ambiguous technology names reject ordinary-word uses of the same name', () => {
  const cases = [
    [{ name: 'Apple Inc.', symbol: 'AAPL' }, 'Apple harvest falls short as orchard yields drop', 'market'],
    [{ name: 'Apple Inc.', symbol: 'AAPL' }, 'Apple cider recipe for cold evenings', 'market'],
    [{ name: 'Apple Inc.', symbol: 'AAPL' }, 'Apple beats earnings estimates as services grow', 'company'],
    [{ name: 'Amazon.com Inc.', symbol: 'AMZN' }, 'Amazon rainforest deforestation accelerates in Brazil', 'market'],
    [{ name: 'Amazon.com Inc.', symbol: 'AMZN' }, 'Amazon opens a new fulfilment centre in Ohio', 'company'],
    [{ name: 'Meta Platforms Inc.', symbol: 'META' }, 'Meta analysis of sleep studies finds mixed results', 'market'],
    [{ name: 'Meta Platforms Inc.', symbol: 'META' }, 'Meta Platforms launches a new AI model', 'company'],
    [{ name: 'Alphabet Inc.', symbol: 'GOOGL' }, 'Learning the alphabet: worksheets for preschoolers', 'market'],
    [{ name: 'Alphabet Inc.', symbol: 'GOOGL' }, 'Alphabet reports cloud revenue growth', 'company'],
    [{ name: 'Tesla Inc.', symbol: 'TSLA' }, 'Nikola Tesla: the inventor who electrified the world', 'market'],
    [{ name: 'Tesla Inc.', symbol: 'TSLA' }, 'Tesla quarterly deliveries beat estimates', 'company']
  ];

  for (const [identity, title, expected] of cases) {
    const result = classify(identity, [article(title, 'https://news.example.com/story')]);
    const bucket = result.company.length ? 'company' : 'market';
    assert.equal(bucket, expected, `"${title}" should be ${expected}`);
  }
});

test('a disqualifier does not block an article with a second, unambiguous company signal', () => {
  const profile = buildProfile({
    name: 'Apple Hospitality REIT',
    symbol: 'APLE',
    aliases: ['Apple Hospitality']
  });
  const { score } = scoreArticle(
    article('Apple Hospitality REIT buys hotel near apple orchard', 'https://news.example.com/a'),
    profile
  );
  assert.ok(score >= 2);
});

test('ticker-only evidence never qualifies and language is not a filter', () => {
  const japanese = classify({ name: 'Apple Inc.', symbol: 'AAPL' }, [
    article('Apple 新製品を発表', 'https://news.example.com/jp', { description: 'アップルが新製品を発表しました' })
  ]);
  assert.equal(japanese.company.length, 1);
  assert.equal(japanese.company[0].title, 'Apple 新製品を発表');

  const otherScript = classify({ name: 'Apple Inc.', symbol: 'AAPL' }, [
    article('アマゾンが新サービスを開始', 'https://news.example.com/jp2')
  ]);
  assert.equal(otherScript.company.length, 0);
});

test('invalid links and provider placeholders are dropped', () => {
  assert.equal(isUsableLink('javascript:alert(1)'), false);
  assert.equal(isUsableLink('not a url'), false);
  assert.equal(isUsableLink('https://removed.com/story'), false);
  assert.equal(isUsableLink('https://news.example.com/story'), true);
  assert.equal(isUsableLink(''), true);

  const result = classify({ name: 'Apple Inc.', symbol: 'AAPL' }, [
    article('Apple news one', 'javascript:alert(1)'),
    article('Apple news two', 'https://removed.com/2'),
    article('Apple news three', 'https://news.example.com/3')
  ]);
  assert.equal(result.company.length, 1);
  assert.equal(result.invalidLinksDropped, 2);
  assert.equal(result.inputCount, 3);
});

test('future-dated and very old articles are dropped, undated ones stay', () => {
  const result = classify({ name: 'Apple Inc.', symbol: 'AAPL' }, [
    article('Apple future story', 'https://news.example.com/future', { publishedAt: '2027-06-01T00:00:00Z' }),
    article('Apple old story', 'https://news.example.com/old', { publishedAt: '2024-01-01T00:00:00Z' }),
    article('Apple undated story', 'https://news.example.com/undated', { publishedAt: null }),
    article('Apple dated story', 'https://news.example.com/dated')
  ]);
  const titles = result.company.map((item) => item.title);
  assert.deepEqual(titles.sort(), ['Apple dated story', 'Apple undated story']);
  assert.equal(result.staleDropped, 2);
});

test('zero relevant articles is a valid result', () => {
  const result = classify({ name: 'Apple Inc.', symbol: 'AAPL' }, [
    article('Apple orchard harvest report', 'https://news.example.com/1'),
    article('Best Android phones of 2026', 'https://news.example.com/2')
  ]);
  assert.equal(result.company.length, 0);
  assert.equal(result.market.length, 0);
  assert.equal(result.offTopicDropped, 2);
});

test('broader coverage needs a market signal and otherwise drops the story', () => {
  const result = classify({ name: 'Apple Inc.', symbol: 'AAPL' }, [
    article('Global markets rally as inflation cools', 'https://news.example.com/markets'),
    article('Wall Street ends higher ahead of earnings season', 'https://news.example.com/wallst'),
    article('RuPaul\'s Drag Race Preview: Celebrate 2027 with Season 19', 'https://news.example.com/tv'),
    article('The Apothecary Diaries Anime Film Stays at Third Place', 'https://news.example.com/anime')
  ]);
  assert.equal(result.company.length, 0);
  assert.deepEqual(result.market.map((item) => item.title).sort(), [
    'Global markets rally as inflation cools',
    'Wall Street ends higher ahead of earnings season'
  ]);
  assert.equal(result.offTopicDropped, 2);
});

test('duplicate URLs with tracking parameters and duplicate headlines collapse to one', () => {
  const result = classify({ name: 'Apple Inc.', symbol: 'AAPL' }, [
    article('Apple launches new chip', 'https://www.news.example.com/chip/?utm_source=x'),
    article('Apple launches new chip', 'https://news.example.com/chip'),
    article('Different headline, same story', 'https://news.example.com/chip?utm_medium=y')
  ]);
  assert.equal(result.company.length, 1);
  assert.equal(result.duplicatesDropped, 2);
});

test('articles without a title or with wrong shape are ignored', () => {
  const result = classify({ name: 'Apple Inc.', symbol: 'AAPL' }, [
    null,
    'string',
    { title: '   ', url: 'https://news.example.com/x' },
    article('Apple reports results', 'https://news.example.com/ok')
  ]);
  assert.equal(result.company.length, 1);
  assert.equal(result.invalidEntriesDropped, 3);
});
