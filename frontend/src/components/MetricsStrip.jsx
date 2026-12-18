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
    <span className="num text-xl font-semibold leading-tight tracking-tight text-[var(--ink)] [overflow-wrap:anywhere]">
      {value}
    </span>
  );
}

function Metric({ label, hint, children }) {
  return (
    <div className="metric spotlight">
      <p className="label">{label}</p>
      <div className="mt-2">{children}</div>
      {hint ? <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">{hint}</p> : null}
    </div>
  );
}

// React Bits' SpotlightCard pattern, delegated across the strip so pointer
// movement only repaints the card under the pointer.
function followPointer(event) {
  const tile = event.target.closest('.spotlight');
  if (!tile || event.pointerType !== 'mouse') return;
  const rect = tile.getBoundingClientRect();
  tile.style.setProperty('--spot-x', (event.clientX - rect.left) + 'px');
  tile.style.setProperty('--spot-y', (event.clientY - rect.top) + 'px');
}

export default function MetricsStrip({ metrics }) {
  if (!metrics) return null;

  const low = metrics.low;
  const high = metrics.high;

  return (
    <section aria-labelledby="fundamentals-heading">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="fundamentals-heading" className="text-sm font-semibold text-[var(--ink)]">
          Key metrics
        </h2>
        <span className="text-[11px] text-[var(--muted)]">
          {metrics.currency ? `Reported in ${metrics.currency}` : ''}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6" onPointerMove={followPointer}>
        <Metric label="Market cap" hint="Total equity value">
          <Value value={metrics.marketCap} />
        </Metric>

        <Metric label="P/E (TTM)" hint="Price to earnings">
          <Value value={metrics.peRatio} />
        </Metric>

        <Metric label="EPS (TTM)" hint="Diluted, per share">
          <Value value={metrics.eps} />
        </Metric>

        <Metric label="Day range">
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
