import { isUnavailable } from '../lib/format';

function Value({ value }) {
  if (isUnavailable(value)) {
    return (
      <span className="text-[15px] font-medium text-[var(--muted)]">
        <span aria-hidden="true">— </span>Unavailable
      </span>
    );
  }
  return (
    <span className="num text-[15px] font-semibold leading-tight text-[var(--ink)] [overflow-wrap:anywhere]">
      {value}
    </span>
  );
}

function Metric({ label, hint, children }) {
  return (
    <div className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5">
      <p className="label">{label}</p>
      <div className="mt-1.5">{children}</div>
      {hint ? <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">{hint}</p> : null}
    </div>
  );
}

export default function MetricsStrip({ metrics }) {
  if (!metrics) return null;

  const low = metrics.low;
  const high = metrics.high;

  return (
    <section aria-labelledby="fundamentals-heading">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="fundamentals-heading" className="text-sm font-semibold text-[var(--ink)]">
          What explains the valuation
        </h2>
        <span className="text-[11px] text-[var(--muted)]">
          {metrics.currency ? `Reported in ${metrics.currency}` : 'Trailing twelve months'}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <Metric label="Market cap" hint="Total equity value">
          <Value value={metrics.marketCap} />
        </Metric>

        <Metric label="P/E (TTM)" hint="Price to earnings">
          <Value value={metrics.peRatio} />
        </Metric>

        <Metric label="EPS (TTM)" hint="Diluted, per share">
          <Value value={metrics.eps} />
        </Metric>

        <Metric label="Day range" hint="Session low and high">
          {isUnavailable(low) && isUnavailable(high) ? (
            <Value value={undefined} />
          ) : (
            <div className="space-y-0.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wide text-[var(--muted)]">Low</span>
                <span className="num text-[14px] font-semibold text-[var(--ink)]">
                  {isUnavailable(low) ? 'Unavailable' : low}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wide text-[var(--muted)]">High</span>
                <span className="num text-[14px] font-semibold text-[var(--ink)]">
                  {isUnavailable(high) ? 'Unavailable' : high}
                </span>
              </div>
            </div>
          )}
        </Metric>

        <Metric label="Revenue (TTM)" hint="Trailing twelve months">
          <Value value={metrics.revenue} />
        </Metric>

        <Metric label="Profit margin" hint="Net margin">
          <Value value={metrics.profitMargin} />
        </Metric>
      </div>
    </section>
  );
}
