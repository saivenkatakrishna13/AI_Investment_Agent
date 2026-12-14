import { Database } from 'lucide-react';
import { formatDateTime } from '../lib/metrics';

const SOURCE_LABELS = {
  finnhub: 'Finnhub',
  alphavantage: 'Alpha Vantage',
  newsapi: 'NewsAPI',
  'nvidia-nim': 'NVIDIA NIM',
};

const label = (source) => SOURCE_LABELS[source] || source;

/** Provider timestamps are always separate from the retrieval time. */
export default function EvidenceNotes({ payload }) {
  const provenance = payload?.provenance;
  if (!provenance) return null;

  const rows = [];
  if (provenance.quote?.source) {
    rows.push({
      key: 'quote',
      label: 'Quote',
      value: `${label(provenance.quote.source)}${provenance.quote.asOf ? ` · ${formatDateTime(provenance.quote.asOf)}` : ' · timestamp not given'}`,
    });
  }
  rows.push({
    key: 'retrieved',
    label: 'InvestIQ retrieved',
    value: formatDateTime(provenance.retrievedAt) || 'Unknown',
  });
  if (provenance.history) {
    rows.push({
      key: 'history',
      label: 'Price history',
      value: provenance.history.source
        ? `${label(provenance.history.source)} · ${provenance.history.status}${provenance.history.asOf ? ` · to ${provenance.history.asOf}` : ''}`
        : `Unavailable · ${provenance.history.status}`,
    });
  }
  if (provenance.news?.source) {
    rows.push({
      key: 'news',
      label: 'News',
      value: `${label(provenance.news.source)} · ${provenance.news.companyCount} company, ${provenance.news.marketCount} market`,
    });
  }
  if (provenance.ai) {
    rows.push({
      key: 'ai',
      label: 'Assessment',
      value:
        provenance.ai.provider === 'unavailable'
          ? 'Unavailable'
          : `${label(provenance.ai.provider)}${provenance.ai.model ? ` · ${provenance.ai.model}` : ''}`,
    });
  }

  return (
    <section aria-label="Data provenance" className="rounded-lg border border-[var(--line)] p-3">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
        <Database aria-hidden="true" className="h-3 w-3" />
        Data notes
      </p>
      <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--muted)]">
        {rows.map((row) => (
          <li key={row.key}>
            <span className="text-[var(--ink-2)]">{row.label}:</span> {row.value}
          </li>
        ))}
      </ul>
      {Array.isArray(provenance.providerErrors) && provenance.providerErrors.length > 0 ? (
        <p className="mt-1 text-[11px] text-[var(--warn)]">
          Providers that did not answer: {provenance.providerErrors.join(', ')}.
        </p>
      ) : null}
    </section>
  );
}
