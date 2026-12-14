import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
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

export default function CompanyRow({ company, metrics, actions }) {
  const symbol = company?.symbol || '';
  const name = company?.name || symbol || 'Unknown company';
  const exchange = company?.exchange;
  const price = metrics?.currentPrice;
  const { amount, percent } = splitChange(metrics?.dailyChange, metrics?.dailyChangePercent);
  const priceUnavailable = isUnavailable(price);

  return (
    <section aria-labelledby="company-name" className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {symbol ? (
            <span className="num chip chip-brand text-[11px] font-bold tracking-[0.08em]">{symbol}</span>
          ) : null}
          {exchange ? <span className="text-xs text-[var(--muted)]">{exchange}</span> : null}
        </div>

        <h1
          id="company-name"
          className="mt-2 text-[1.75rem] font-semibold leading-tight tracking-[-0.03em] text-[var(--ink)] sm:text-[2.1rem]"
        >
          {name}
        </h1>
        <p className="mt-1 text-xs text-[var(--muted)]">Latest quote</p>

        {actions ? <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>

      <div className="shrink-0 md:text-right">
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
    </section>
  );
}
