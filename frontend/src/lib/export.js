import {
  readMetrics,
  formatMoney,
  formatNumber,
  formatPercent,
  formatDateTime,
} from './metrics';
import { describeChanges, aiAvailable, snapshotLabel } from './changes';

const line = (value) => (value === null || value === undefined || value === '' ? 'Unavailable' : value);

const SOURCE_LABELS = {
  finnhub: 'Finnhub',
  alphavantage: 'Alpha Vantage',
  newsapi: 'NewsAPI',
  'nvidia-nim': 'NVIDIA NIM',
};
const sourceLabel = (source) => SOURCE_LABELS[source] || source || 'unknown';

const metricLine = (label, value) => `- **${label}:** ${line(value)}`;

function metricRows(metrics) {
  const currency = metrics.currencyKnown ? metrics.currency : null;
  const rows = [
    metricLine('Price', metrics.price !== null ? formatMoney(metrics.price, currency) : 'Unavailable'),
    metricLine(
      'Daily change',
      metrics.changePercent !== null ? formatPercent(metrics.changePercent) : 'Unavailable'
    ),
    metricLine('Previous close', metrics.previousClose !== null ? formatMoney(metrics.previousClose, currency) : 'Unavailable'),
    metricLine(
      'Day range',
      metrics.low !== null && metrics.high !== null
        ? `${formatMoney(metrics.low, currency)} – ${formatMoney(metrics.high, currency)}`
        : 'Unavailable'
    ),
    metricLine('Market cap', metrics.marketCap !== null ? formatMoney(metrics.marketCap, currency, { compact: true }) : 'Unavailable'),
    metricLine('P/E (TTM)', metrics.peRatio !== null ? formatNumber(metrics.peRatio) : 'Unavailable'),
    metricLine('EPS (TTM)', metrics.eps !== null ? formatMoney(metrics.eps, currency) : 'Unavailable'),
    metricLine('Revenue (TTM)', metrics.revenue !== null ? formatMoney(metrics.revenue, currency, { compact: true }) : 'Unavailable'),
    metricLine(
      'Profit margin',
      metrics.profitMarginPercent !== null ? `${metrics.profitMarginPercent.toFixed(2)}%` : 'Unavailable'
    ),
  ];
  return rows.join('\n');
}

function changesText(current, previous) {
  if (!previous) return '_First snapshot saved. There is no earlier research to compare._';
  const changes = describeChanges(current, previous);
  if (changes.noMaterialChanges) return '_No material changes._';

  const lines = [];
  if (changes.price?.available) {
    const direction = changes.price.amount > 0 ? '+' : changes.price.amount < 0 ? '−' : '';
    lines.push(
      `- Price moved ${direction}${formatPercent(changes.price.percent).replace(/^[+−]/, '')} since the earlier snapshot (${formatMoney(changes.price.beforePrice, changes.price.currency)} → ${formatMoney(changes.price.afterPrice, changes.price.currency)}).`
    );
  } else if (changes.price?.reason) {
    lines.push(`- Price change unavailable: ${changes.price.reason}`);
  }
  if (changes.decision) lines.push(`- ${changes.decision.text}`);
  for (const fundamental of changes.fundamentals) lines.push(`- ${fundamental.text}`);
  if (changes.headlines.length) {
    lines.push(`- New company coverage: ${changes.headlines.map((article) => `"${article.title}"`).join('; ')}`);
  }
  return lines.join('\n');
}

function coverageText(articles) {
  const list = (Array.isArray(articles) ? articles : []).filter((article) => article?.title);
  if (list.length === 0) return '_No company-specific coverage found._';
  return list
    .map((article, index) => {
      const source = article.source?.name || article.source || 'Unknown source';
      const date = article.publishedAt ? formatDateTime(article.publishedAt) : 'date unknown';
      const link = article.url ? `[${article.title}](${article.url})` : article.title;
      return `${index + 1}. ${link} — ${source}, ${date}`;
    })
    .join('\n');
}

function provenanceText(payload) {
  const provenance = payload?.provenance;
  if (!provenance) return '_Provenance was not returned by the server._';
  const quoteSource = provenance.quote?.source;
  const lines = [
    `- Retrieved by InvestIQ: ${formatDateTime(provenance.retrievedAt) || 'Unknown'}`,
    quoteSource
      ? `- Quote: ${sourceLabel(quoteSource)}${provenance.quote.asOf ? `, provider timestamp ${formatDateTime(provenance.quote.asOf)}` : ''}`
      : '- Quote: no provider identified',
    provenance.history?.source
      ? `- Price history: ${sourceLabel(provenance.history.source)} (${provenance.history.status}${provenance.history.asOf ? `, to ${provenance.history.asOf}` : ''})`
      : `- Price history: unavailable (${provenance.history?.status || 'unknown'})`,
    provenance.news?.source
      ? `- News: ${sourceLabel(provenance.news.source)}, ${provenance.news.companyCount} company article(s), ${provenance.news.marketCount} market article(s)`
      : '- News: no provider identified',
    `- AI: ${provenance.ai?.provider === 'unavailable' ? 'unavailable' : sourceLabel(provenance.ai?.provider)}${provenance.ai?.model ? ` (${provenance.ai.model})` : ''}`,
  ];
  if (Array.isArray(provenance.providerErrors) && provenance.providerErrors.length) {
    lines.push(`- Providers that did not answer: ${provenance.providerErrors.join(', ')}`);
  }
  return lines.join('\n');
}

/** Markdown brief generated only from the snapshot being viewed. */
export function buildBriefMarkdown({ report, previous }) {
  const payload = report.payload || {};
  const metrics = readMetrics(payload);
  const currency = metrics.currencyKnown ? metrics.currency : null;
  const ai = payload.aiAnalysis || {};
  const available = aiAvailable(payload);

  const aiLines = available
    ? [
        `- **Decision:** ${line(ai.decision || payload.decision)}`,
        `- **Confidence:** ${line(ai.confidence ?? payload.confidence)}%`,
        `- **Summary:** ${line(ai.summary || payload.summary)}`,
        '',
        '**Key observations**',
        ...(Array.isArray(ai.keyReasons) && ai.keyReasons.length
          ? ai.keyReasons.map((item) => `- ${item}`)
          : ['- None returned']),
        '',
        '**Risks**',
        ...(Array.isArray(ai.risks) && ai.risks.length ? ai.risks.map((item) => `- ${item}`) : ['- None returned']),
        '',
        `_Final verdict:_ ${line(ai.finalVerdict || payload.finalVerdict)}`,
      ].join('\n')
    : '_AI assessment unavailable for this snapshot. The market data above was still retrieved. No verdict is implied._';

  return [
    `# ${report.name} (${report.symbol})`,
    '',
    report.exchange ? `${report.exchange} · ${currency || 'currency unknown'}` : currency || 'currency unknown',
    '',
    `- Snapshot retrieved: ${snapshotLabel(report.retrievedAt)}`,
    `- Saved in InvestIQ: ${snapshotLabel(report.storedAt)}`,
    `- Export generated: ${formatDateTime(new Date().toISOString())}`,
    '',
    '## Quote and fundamentals',
    '',
    metricRows(metrics),
    '',
    '## AI assessment',
    '',
    aiLines,
    '',
    '## What changed since the earlier snapshot',
    '',
    previous ? `Earlier snapshot: ${snapshotLabel(previous.retrievedAt)}` : 'No earlier snapshot.',
    '',
    changesText(report, previous),
    '',
    '## Company coverage',
    '',
    coverageText(payload.newsData),
    '',
    '## Provenance',
    '',
    provenanceText(payload),
    '',
    '---',
    '',
    '_Generated by InvestIQ from a saved research snapshot. This is not investment advice._',
    '',
  ].join('\n');
}

export function briefFileName(report) {
  const date = String(report?.retrievedAt || new Date().toISOString()).slice(0, 10);
  const symbol = String(report?.symbol || 'company').toLowerCase().replace(/[^a-z0-9.-]+/g, '-');
  return `investiq-${symbol}-${date}.md`;
}

export function downloadBrief({ report, previous }) {
  const markdown = buildBriefMarkdown({ report, previous });
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = briefFileName(report);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return markdown;
}
