import { ChevronDown, Info, ShieldAlert, Sparkles } from 'lucide-react';

const DECISIONS = {
  INVEST: {
    label: 'Invest',
    color: 'var(--brand-ink)',
    border: 'var(--brand-line)',
    background: 'var(--brand-soft)',
  },
  PASS: {
    label: 'Pass',
    color: 'var(--neg)',
    border: 'color-mix(in oklab, var(--neg) 40%, transparent)',
    background: 'color-mix(in oklab, var(--neg) 12%, transparent)',
  },
  WATCHLIST: {
    label: 'Watchlist',
    color: 'var(--warn)',
    border: 'color-mix(in oklab, var(--warn) 40%, transparent)',
    background: 'color-mix(in oklab, var(--warn) 12%, transparent)',
  },
};

function providerName(provider) {
  if (!provider) return null;
  return String(provider).split(' (')[0];
}

function Disclosure({ title, items, tone }) {
  if (!items.length) return null;
  return (
    <details className="group border-t border-[var(--line)] pt-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-[var(--ink-2)] [&::-webkit-details-marker]:hidden">
        <span>
          {title} <span className="font-normal text-[var(--muted)]">({items.length})</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[var(--muted)] transition-transform duration-200 group-open:rotate-180"
        />
      </summary>
      <ul className="mt-2.5 space-y-2">
        {items.map((item, index) => (
          <li key={`${title}-${index}`} className="flex gap-2 text-xs leading-relaxed text-[var(--ink-2)]">
            <span
              aria-hidden="true"
              className="mt-[7px] h-[5px] w-[5px] shrink-0 rounded-full"
              style={{ background: tone === 'risk' ? 'var(--neg)' : 'var(--brand)' }}
            />
            <span className="[overflow-wrap:anywhere]">{item}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function AIAnalysis({ analysis }) {
  if (!analysis || typeof analysis !== 'object') return null;

  const provider = providerName(analysis.provider);
  const unavailable = analysis.provider === 'unavailable' || !analysis.decision;
  const confidence = typeof analysis.confidence === 'number' ? analysis.confidence : null;
  const reasons = Array.isArray(analysis.keyReasons) ? analysis.keyReasons.filter(Boolean) : [];
  const risks = Array.isArray(analysis.risks) ? analysis.risks.filter(Boolean) : [];
  const decision = DECISIONS[String(analysis.decision || '').toUpperCase()] || null;

  if (unavailable) {
    return (
      <section className="surface p-4 sm:p-5" aria-labelledby="ai-heading">
        <div className="flex items-center justify-between gap-2">
          <p className="label">AI assessment</p>
          <span className="chip">Unavailable</span>
        </div>
        <h2 id="ai-heading" className="mt-2 text-base font-semibold text-[var(--ink)]">
          Analysis unavailable
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[var(--ink-2)]">
          The model could not generate an assessment. You can still review the available company data.
        </p>
        <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-[var(--muted)]">
          <Info aria-hidden="true" className="mt-[1px] h-3 w-3 shrink-0" />
          Try the search again in a moment to request a new assessment.
        </p>
      </section>
    );
  }

  return (
    <section className="surface assessment p-4 sm:p-5" aria-labelledby="ai-heading">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="ai-heading" className="flex items-center gap-2 text-base font-semibold text-[var(--ink)]">
            <Sparkles className="text-[var(--brand)]" size={17} aria-hidden="true" />
            AI assessment
          </h2>
          {provider && <p className="mt-1 text-xs text-[var(--muted)]">{provider}</p>}
        </div>
        {decision ? (
          <span
            className="rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em]"
            style={{ color: decision.color, borderColor: decision.border, background: decision.background }}
          >
            {decision.label}
          </span>
        ) : null}
      </div>

      <div className="mt-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--muted)]">Model confidence</span>
          <span className="num text-sm font-semibold text-[var(--ink)]">
            {confidence === null ? 'Not reported' : `${Math.round(confidence)}%`}
          </span>
        </div>
        {confidence !== null ? (
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-2)]">
            <div
              className="confidence-bar h-full rounded-full"
              style={{
                width: `${Math.min(100, Math.max(0, confidence))}%`,
                background: 'var(--brand)',
              }}
            />
          </div>
        ) : null}
      </div>

      {analysis.summary ? (
        <p className="mt-4 text-sm leading-relaxed text-[var(--ink-2)]">{analysis.summary}</p>
      ) : null}

      <div className="mt-4 space-y-3">
        <Disclosure title="Key observations" items={reasons} tone="key" />
        <Disclosure title="Risks" items={risks} tone="risk" />
      </div>

      {analysis.newsSummary ? (
        <div className="mt-4 border-t border-[var(--line)] pt-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
            News read
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--ink-2)]">{analysis.newsSummary}</p>
        </div>
      ) : null}

      {analysis.finalVerdict ? (
        <p className="mt-4 flex gap-2 text-xs leading-relaxed text-[var(--ink)]">
          <ShieldAlert aria-hidden="true" className="mt-[1px] h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
          <span className="[overflow-wrap:anywhere]">{analysis.finalVerdict}</span>
        </p>
      ) : null}
    </section>
  );
}
