import { useState } from 'react';
import { ArrowUpRight, RefreshCw, Trash2 } from 'lucide-react';
import { readMetrics, formatMoney, formatPercent, formatDateTime } from '../lib/metrics';

export default function WatchlistView({
  entries,
  onOpen,
  onRefresh,
  onRemove,
  onCompare,
  refreshingKey,
  storageOk,
}) {
  const [selected, setSelected] = useState([]);

  const toggle = (key) => {
    setSelected((current) => {
      if (current.includes(key)) return current.filter((item) => item !== key);
      if (current.length >= 3) return current;
      return [...current, key];
    });
  };

  const selectedEntries = selected
    .map((key) => entries.find((entry) => entry.key === key))
    .filter(Boolean);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="label">Saved locally</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-[var(--ink)]">Watchlist</h1>
          <p className="mt-1 text-sm text-[var(--ink-2)]">
            Saved companies open from this device without a new research request.
          </p>
        </div>
        <p className="text-[11px] text-[var(--muted)]">
          {entries.length} {entries.length === 1 ? 'company' : 'companies'}
        </p>
      </div>

      {!storageOk ? (
        <p className="rounded-lg border border-[color-mix(in_oklab,var(--warn)_45%,transparent)] p-3 text-xs text-[var(--warn)]">
          This browser blocks local storage. The watchlist works for this session only and is lost on reload.
        </p>
      ) : null}

      {entries.length === 0 ? (
        <div className="surface p-6 text-center">
          <p className="text-sm font-medium text-[var(--ink)]">No saved companies yet.</p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Search a company and choose “Save company” to keep it here.
          </p>
        </div>
      ) : (
        <>
          <ul className="space-y-2.5">
            {entries.map((entry) => {
              const metrics = readMetrics(entry.latest.payload);
              const price = metrics.price !== null ? formatMoney(metrics.price, metrics.currency) : 'Unavailable';
              const change =
                metrics.changePercent !== null ? formatPercent(metrics.changePercent) : null;
              const isSelected = selected.includes(entry.key);
              const busy = refreshingKey === entry.key;

              return (
                <li key={entry.key} className="surface p-4">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpen(entry)}
                        className="group text-left"
                      >
                        <span className="num chip chip-brand text-[10px] font-bold tracking-[0.08em]">
                          {entry.latest.symbol}
                        </span>
                        <span className="mt-1 block text-base font-semibold text-[var(--ink)] group-hover:text-[var(--brand-ink)]">
                          {entry.latest.name}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-[var(--muted)]">
                          {entry.latest.exchange || 'Exchange not given'} · {entry.count}{' '}
                          {entry.count === 1 ? 'snapshot' : 'snapshots'}
                        </span>
                      </button>
                    </div>

                    <div className="text-right">
                      <p className="num text-xl font-semibold leading-none text-[var(--ink)]">{price}</p>
                      {change ? (
                        <p className="num mt-1 text-xs text-[var(--muted)]">{change} today</p>
                      ) : null}
                      <p className="mt-1 text-[11px] text-[var(--muted)]">
                        Research from {formatDateTime(entry.latest.retrievedAt) || 'unknown time'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button type="button" className="btn" onClick={() => onOpen(entry)}>
                      Open research
                      <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onRefresh(entry)}
                      disabled={busy}
                      aria-busy={busy}
                    >
                      <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                      {busy ? 'Refreshing…' : 'Refresh'}
                    </button>
                    <button
                      type="button"
                      className="btn ml-auto text-[var(--neg)] hover:text-[var(--neg)]"
                      onClick={() => onRemove(entry)}
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                      Remove
                    </button>
                    <label className="flex items-center gap-2 rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-xs text-[var(--ink-2)]">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 accent-[var(--brand)]"
                        checked={isSelected}
                        onChange={() => toggle(entry.key)}
                        disabled={!isSelected && selected.length >= 3}
                      />
                      Compare
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="sticky bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--line-strong)] bg-[color-mix(in_oklab,var(--surface)_92%,transparent)] p-3 backdrop-blur">
            <p className="text-xs text-[var(--ink-2)]">
              {selected.length === 0
                ? 'Select two or three companies to compare saved research.'
                : `${selected.length} selected${selected.length === 1 ? ' — choose one more' : ''}.`}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              disabled={selected.length < 2}
              onClick={() => onCompare(selectedEntries)}
            >
              Compare {selected.length >= 2 ? selected.length : ''}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
