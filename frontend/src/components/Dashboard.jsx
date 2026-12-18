import {
  Bookmark,
  BookmarkCheck,
  Download,
  GitCompareArrows,
  Printer,
  RefreshCw,
} from 'lucide-react';
import AIAnalysis from './AIAnalysis';
import ChangesPanel from './ChangesPanel';
import CompanyRow from './CompanyRow';
import EvidenceNotes from './EvidenceNotes';
import MetricsStrip from './MetricsStrip';
import NewsFeed from './NewsFeed';
import PriceChart from './PriceChart';
import { formatDateTime } from '../lib/metrics';

function currencySymbolFrom(price) {
  if (typeof price !== 'string') return '$';
  const match = price.match(/^[^\d+\-\u2212]+/);
  return match ? match[0] : '$';
}

export default function Dashboard({
  report,
  previous,
  saved,
  onToggleSave,
  onRefresh,
  refreshing,
  refreshError,
  onExport,
  onPrint,
  onCompare,
  onOpenEarlier,
}) {
  const result = report.payload || {};
  const metrics = result.financialMetrics || {};
  const currencySymbol = currencySymbolFrom(metrics.currentPrice);
  const isSavedView = report.origin === 'saved';

  const actions = (
    <>
      <button type="button" className="btn btn-primary" aria-pressed={saved} onClick={onToggleSave}>
        {saved ? (
          <BookmarkCheck aria-hidden="true" className="h-3.5 w-3.5" />
        ) : (
          <Bookmark aria-hidden="true" className="h-3.5 w-3.5" />
        )}
        {saved ? 'Saved' : 'Save company'}
      </button>
      <button type="button" className="btn" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing}>
        <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        {refreshing ? 'Refreshing…' : 'Refresh'}
      </button>
      <button type="button" className="btn" onClick={onCompare}>
        <GitCompareArrows aria-hidden="true" className="h-3.5 w-3.5" />
        Compare
      </button>
      <button type="button" className="btn" onClick={onExport}>
        <Download aria-hidden="true" className="h-3.5 w-3.5" />
        Export brief
      </button>
      <button type="button" className="btn" onClick={onPrint}>
        <Printer aria-hidden="true" className="h-3.5 w-3.5" />
        Print view
      </button>
    </>
  );

  return (
    <div className="space-y-5 sm:space-y-6">
      <CompanyRow company={result.company} metrics={metrics} actions={actions} savedView={isSavedView} />

      {isSavedView ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--ink-2)]">
          <span>
            Viewing saved research from {formatDateTime(report.retrievedAt) || 'an unknown time'}. These
            numbers, articles and timestamps are kept as they were.
          </span>
          <button type="button" className="btn" onClick={onRefresh} disabled={refreshing}>
            Refresh to compare
          </button>
        </div>
      ) : null}

      {refreshError ? (
        <p className="rounded-lg border border-[color-mix(in_oklab,var(--neg)_40%,transparent)] px-3 py-2 text-xs text-[var(--neg)]">
          Refresh failed: {refreshError} The earlier snapshot is still available.
        </p>
      ) : null}

      <MetricsStrip metrics={metrics} />

      <ChangesPanel
        current={report}
        previous={previous}
        onOpenLatest={previous ? onOpenEarlier : null}
      />

      {/* Chart and coverage share the wide column so tall AI copy never pushes
          coverage down. On small screens they flatten into one column. */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="contents lg:flex lg:min-w-0 lg:flex-[2_1_0%] lg:flex-col lg:gap-4">
          <div className="order-1 min-w-0">
            <PriceChart
              historicalData={result.historicalData}
              historicalStatus={result.historicalStatus}
              currencySymbol={currencySymbol}
            />
          </div>
          <div className="order-3 min-w-0 space-y-3">
            <NewsFeed
              newsData={result.newsData}
              marketNews={result.marketNews}
              newsMeta={result.newsMeta}
            />
            <EvidenceNotes payload={result} />
          </div>
        </div>

        <div className="order-2 min-w-0 lg:order-none lg:flex-[1_1_0%]">
          <AIAnalysis analysis={result.aiAnalysis || result} />
        </div>
      </div>
    </div>
  );
}
