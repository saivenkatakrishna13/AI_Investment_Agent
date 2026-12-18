import { ArrowDownRight, ArrowUpRight, Building2, Minus } from 'lucide-react';
import { isUnavailable, signOf, splitChange } from '../lib/format';

function ChangeChip({ value, label }) {
  const kind = signOf(value);
  const Icon = kind === 'pos' ? ArrowUpRight : kind === 'neg' ? ArrowDownRight : Minus;

  const style =
    kind === 'pos'
      ? { color: 'var(--pos)', borderColor: 'var(--brand-line)', background: 'var(--brand-soft)' }
      : kind === 'neg'
        ? {
            color: 'var(--neg)',
            borderColor: 'color-mix(in oklab, var(--neg) 45%, transparent)',
            background: 'color-mix(in oklab, var(--neg) 12%, transparent)',
          }
        : { color: 'var(--muted)', borderColor: 'var(--line)', background: 'var(--surface-2)' };

  return (
    <span
      className="num inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-sm font-semibold"
      style={style}
      aria-label={`${label}: ${value}`}
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2.5} />
      {value}
    </span>
  );
}

export default function CompanyRow({ company, metrics, actions, savedView }) {
  const symbol = company?.symbol || '';
  const name = company?.name || symbol || 'Unknown company';
  const exchange = company?.exchange;
  const price = metrics?.currentPrice;
  const { amount, percent } = splitChange(metrics?.dailyChange, metrics?.dailyChangePercent);
  const priceUnavailable = isUnavailable(price);

  return (
    <section aria-labelledby="company-name" className="company-overview">
      <div className="flex min-w-0 items-center gap-4">
        <div className="company-icon" aria-hidden="true">
          {['AAPL', 'MSFT', 'NVDA'].includes(symbol) ? (
            <span className={'ticker-icon ticker-' + symbol} />
          ) : <Building2 size={26} />}
        </div>
        <div className="min-w-0">
          <h1
            id="company-name"
            className="text-[1.75rem] font-semibold leading-tight tracking-[-0.04em] [overflow-wrap:anywhere] sm:text-[2.1rem]"
          >
            {name}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {symbol && <span className="num chip chip-brand">{symbol}</span>}
            {exchange && <span className="text-xs text-[var(--muted)]">{exchange}</span>}
          </div>
        </div>
      </div>

      <div className="company-quote">
        <p className="label mb-2">{savedView ? 'Saved quote' : 'Latest quote'}</p>
        <p
          className={`num text-[2.5rem] font-semibold leading-none tracking-[-0.035em] sm:text-[3rem] ${
            priceUnavailable ? 'text-[var(--muted)]' : 'text-[var(--ink)]'
          }`}
        >
          {priceUnavailable ? 'Unavailable' : price}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2 md:justify-end">
          {!priceUnavailable && amount ? <ChangeChip value={amount} label="Day change" /> : null}
          {!priceUnavailable && percent ? <ChangeChip value={percent} label="Day change percent" /> : null}
          {priceUnavailable ? (
            <span className="text-xs text-[var(--muted)]">No verified quote for this ticker.</span>
          ) : (
            <span className="text-xs text-[var(--muted)]">vs previous close</span>
          )}
        </div>
      </div>
      <div className="company-actions flex flex-wrap items-center gap-2">{actions}</div>
    </section>
  );
}
