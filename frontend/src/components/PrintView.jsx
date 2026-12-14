import { Printer, X } from 'lucide-react';
import { readMetrics, formatMoney, formatNumber, formatPercent, formatDateTime } from '../lib/metrics';
import { describeChanges, aiAvailable, snapshotLabel } from '../lib/changes';

const SOURCE_LABELS = {
  finnhub: 'Finnhub',
  alphavantage: 'Alpha Vantage',
  newsapi: 'NewsAPI',
  'nvidia-nim': 'NVIDIA NIM',
};
const sourceLabel = (source) => SOURCE_LABELS[source] || source || 'unknown';

function Coverage({ articles }) {
  const list = (Array.isArray(articles) ? articles : []).filter((article) => article?.title);
  if (list.length === 0) return <p className="print-muted">No company-specific coverage found.</p>;
  return (
    <ol className="print-list">
      {list.map((article, index) => (
        <li key={article.url || `${article.title}-${index}`}>
          {article.url ? <a href={article.url}>{article.title}</a> : article.title}
          <span className="print-muted">
            {' '}
            — {article.source?.name || article.source || 'Unknown source'}
            {article.publishedAt ? `, ${formatDateTime(article.publishedAt)}` : ''}
          </span>
        </li>
      ))}
    </ol>
  );
}

export default function PrintView({ report, previous, onClose }) {
  if (!report) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p className="text-sm text-[var(--ink-2)]">That saved report is not in this browser.</p>
        <button type="button" className="btn mt-3" onClick={onClose}>
          Back
        </button>
      </div>
    );
  }

  const payload = report.payload || {};
  const metrics = readMetrics(payload);
  const currency = metrics.currencyKnown ? metrics.currency : null;
  const ai = payload.aiAnalysis || {};
  const available = aiAvailable(payload);
  const changes = describeChanges(report, previous);

  const metricsList = [
    ['Price', metrics.price !== null ? formatMoney(metrics.price, currency) : 'Unavailable'],
    ['Daily change', metrics.changePercent !== null ? formatPercent(metrics.changePercent) : 'Unavailable'],
    ['Previous close', metrics.previousClose !== null ? formatMoney(metrics.previousClose, currency) : 'Unavailable'],
    [
      'Day range',
      metrics.low !== null && metrics.high !== null
        ? `${formatMoney(metrics.low, currency)} – ${formatMoney(metrics.high, currency)}`
        : 'Unavailable',
    ],
    ['Market cap', metrics.marketCap !== null ? formatMoney(metrics.marketCap, currency, { compact: true }) : 'Unavailable'],
    ['P/E (TTM)', metrics.peRatio !== null ? formatNumber(metrics.peRatio) : 'Unavailable'],
    ['EPS (TTM)', metrics.eps !== null ? formatMoney(metrics.eps, currency) : 'Unavailable'],
    ['Revenue (TTM)', metrics.revenue !== null ? formatMoney(metrics.revenue, currency, { compact: true }) : 'Unavailable'],
    [
      'Profit margin',
      metrics.profitMarginPercent !== null ? `${metrics.profitMarginPercent.toFixed(2)}%` : 'Unavailable',
    ],
  ];

  return (
    <div className="min-h-screen bg-white text-[#111]">
      <div className="no-print sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[#ddd] bg-white px-4 py-2 text-[#111]">
        <p className="text-xs">Print preview. Use your browser’s print dialog to save as PDF.</p>
        <div className="flex gap-2">
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            <Printer aria-hidden="true" className="h-3.5 w-3.5" />
            Print / Save as PDF
          </button>
          <button type="button" className="btn" onClick={onClose}>
            <X aria-hidden="true" className="h-3.5 w-3.5" />
            Close
          </button>
        </div>
      </div>

      <article className="print-sheet mx-auto max-w-[760px] px-6 py-8">
        <p className="print-kicker">InvestIQ research brief</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-[-0.02em]">
          {report.name} <span className="print-muted">({report.symbol})</span>
        </h1>
        <p className="print-muted mt-1 text-sm">
          {[report.exchange, currency].filter(Boolean).join(' · ') || 'Exchange and currency not given'}
        </p>
        <p className="mt-3 text-xs">
          Snapshot retrieved {snapshotLabel(report.retrievedAt)} · saved {snapshotLabel(report.storedAt)}
        </p>

        <h2 className="print-h2">Quote and fundamentals</h2>
        <table className="print-table">
          <tbody>
            {metricsList.map(([label, value]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td className={value === 'Unavailable' ? 'print-muted' : ''}>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2 className="print-h2">AI assessment</h2>
        {available ? (
          <>
            <p className="text-sm">
              <strong>{ai.decision || payload.decision}</strong>
              {ai.confidence !== undefined ? ` · ${ai.confidence}% confidence` : ''}
              <span className="print-muted">
                {' '}
                · {payload.provenance?.ai?.provider === 'unavailable' ? 'unavailable' : 'NVIDIA NIM'}
              </span>
            </p>
            <p className="mt-2 text-sm">{ai.summary || payload.summary}</p>
            {Array.isArray(ai.keyReasons) && ai.keyReasons.length > 0 ? (
              <>
                <h3 className="print-h3">Key observations</h3>
                <ul className="print-list">
                  {ai.keyReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </>
            ) : null}
            {Array.isArray(ai.risks) && ai.risks.length > 0 ? (
              <>
                <h3 className="print-h3">Risks</h3>
                <ul className="print-list">
                  {ai.risks.map((risk) => (
                    <li key={risk}>{risk}</li>
                  ))}
                </ul>
              </>
            ) : null}
            {ai.finalVerdict || payload.finalVerdict ? (
              <p className="mt-2 text-sm">
                <strong>Final verdict:</strong> {ai.finalVerdict || payload.finalVerdict}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-sm print-muted">
            AI assessment unavailable for this snapshot. The market data above was still retrieved. No
            verdict is implied.
          </p>
        )}

        <h2 className="print-h2">What changed since the earlier snapshot</h2>
        <p className="text-xs print-muted">
          {previous ? `Earlier snapshot: ${snapshotLabel(previous.retrievedAt)}` : 'No earlier snapshot.'}
        </p>
        {!previous ? (
          <p className="text-sm">First snapshot saved.</p>
        ) : changes.noMaterialChanges ? (
          <p className="text-sm">No material changes.</p>
        ) : (
          <ul className="print-list text-sm">
            {changes.price?.available ? (
              <li>
                Price moved {formatPercent(changes.price.percent)} since the earlier snapshot (
                {formatMoney(changes.price.beforePrice, changes.price.currency)} →{' '}
                {formatMoney(changes.price.afterPrice, changes.price.currency)}).
              </li>
            ) : changes.price?.reason ? (
              <li>Price change unavailable: {changes.price.reason}</li>
            ) : null}
            {changes.decision ? <li>{changes.decision.text}</li> : null}
            {changes.fundamentals.map((item) => (
              <li key={item.text}>{item.text}</li>
            ))}
            {changes.headlines.map((article) => (
              <li key={article.url || article.title}>New coverage: {article.title}</li>
            ))}
          </ul>
        )}

        <h2 className="print-h2">Company coverage</h2>
        <Coverage articles={payload.newsData} />

        <h2 className="print-h2">Provenance</h2>
        <ul className="print-list text-xs">
          <li>InvestIQ retrieved: {formatDateTime(payload.provenance?.retrievedAt) || snapshotLabel(report.retrievedAt)}</li>
          {payload.provenance?.quote?.source ? (
            <li>
              Quote: {sourceLabel(payload.provenance.quote.source)}
              {payload.provenance.quote.asOf
                ? `, provider timestamp ${formatDateTime(payload.provenance.quote.asOf)}`
                : ''}
            </li>
          ) : null}
          <li>
            Price history:{' '}
            {payload.provenance?.history?.source
              ? `${sourceLabel(payload.provenance.history.source)} (${payload.provenance.history.status})`
              : `unavailable (${payload.provenance?.history?.status || 'unknown'})`}
          </li>
          <li>
            News: {sourceLabel(payload.provenance?.news?.source) || 'not identified'} ·{' '}
            {payload.provenance?.news?.companyCount ?? 0} company article(s)
          </li>
          <li>
            AI:{' '}
            {payload.provenance?.ai?.provider === 'unavailable'
              ? 'unavailable'
              : sourceLabel(payload.provenance?.ai?.provider)}
          </li>
          {Array.isArray(payload.provenance?.providerErrors) && payload.provenance.providerErrors.length > 0 ? (
            <li>Providers that did not answer: {payload.provenance.providerErrors.join(', ')}</li>
          ) : null}
        </ul>

        <p className="print-foot">Generated by InvestIQ from a saved snapshot. Not investment advice.</p>
      </article>
    </div>
  );
}
