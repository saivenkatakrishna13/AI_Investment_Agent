import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Info, Plus, X } from 'lucide-react';
import { buildComparison, relativePeriodLabel } from '../lib/compare';
import { formatDayLabel } from '../lib/format';

const SERIES_COLORS = ['var(--brand)', '#6f9bff', '#e8a45c'];

function TooltipBox({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-[var(--ink)]">{formatDayLabel(label)}</p>
      {payload.map((item) => (
        <p key={item.dataKey} className="mt-0.5 text-[var(--ink-2)]">
          <span className="num font-semibold" style={{ color: item.color }}>
            {item.dataKey}
          </span>{' '}
          {Number(item.value).toFixed(2)}
        </p>
      ))}
    </div>
  );
}

export default function CompareView({
  snapshots,
  addable = [],
  onAdd,
  onRemoveSymbol,
  onOpenReport,
  onBack,
}) {
  const comparison = buildComparison(snapshots);
  const { columns, rows, relative, deltas } = comparison;

  if (columns.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold text-[var(--ink)]">Compare companies</h1>
        <p className="text-sm text-[var(--ink-2)]">
          Save two or three companies first. Comparison reads saved research and does not start new AI
          analyses.
        </p>
        {addable.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[var(--muted)]">Saved companies:</span>
            {addable.map((entry) => (
              <button
                key={entry.key}
                type="button"
                className="btn"
                onClick={() => onAdd(entry.latest.symbol)}
              >
                <Plus aria-hidden="true" className="h-3 w-3" />
                {entry.latest.symbol}
              </button>
            ))}
          </div>
        ) : null}
        <button type="button" className="btn" onClick={onBack}>
          Back to watchlist
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="label">Saved research</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-[var(--ink)]">
            Compare companies
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-2)]">
            Values come from each saved snapshot. No provider request is made on this page.
          </p>
        </div>
        <button type="button" className="btn" onClick={onBack}>
          Back to watchlist
        </button>
      </div>

      <div className="surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--line)]">
                <th
                  scope="col"
                  className="sticky left-0 z-10 bg-[var(--surface)] px-3 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]"
                >
                  Measure
                </th>
                {columns.map((column, index) => (
                  <th
                    key={column.id}
                    scope="col"
                    className="min-w-[150px] px-3 py-3 text-left align-bottom"
                    style={{ color: SERIES_COLORS[index % SERIES_COLORS.length] }}
                  >
                    <span className="block truncate text-sm font-semibold text-[var(--ink)]">
                      {column.name}
                    </span>
                    <span className="num mt-0.5 block text-[10px] font-semibold tracking-[0.08em] text-[var(--muted)]">
                      {column.symbol}
                    </span>
                    <span className="mt-0.5 block text-[10px] font-normal text-[var(--muted)]">
                      {column.exchange || 'Exchange not given'}
                    </span>
                    <span className="mt-1 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenReport(column)}
                        className="text-[10px] font-medium text-[var(--brand-ink)] underline underline-offset-2"
                      >
                        Open report
                      </button>
                      {columns.length > 2 ? (
                        <button
                          type="button"
                          onClick={() => onRemoveSymbol(column.symbol)}
                          className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--neg)]"
                          aria-label={`Remove ${column.symbol} from the comparison`}
                        >
                          <X aria-hidden="true" className="h-3 w-3" />
                        </button>
                      ) : null}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-b border-[var(--line)] last:border-b-0">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-[var(--surface)] px-3 py-2.5 text-left align-top text-xs font-medium text-[var(--muted)]"
                  >
                    {row.label}
                  </th>
                  {row.values.map((value, index) => {
                    const unavailable = value === 'Unavailable';
                    return (
                      <td
                        key={`${row.key}-${columns[index].id}`}
                        className={`px-3 py-2.5 align-top text-sm ${
                          row.numeric ? 'num' : ''
                        } ${unavailable ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}
                      >
                        {value}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-[var(--muted)]">Add a saved company:</span>
        {addable.length === 0 ? (
          <span className="text-[11px] text-[var(--muted)]">
            Save another company to add it here.
          </span>
        ) : (
          addable.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className="btn"
              onClick={() => onAdd(entry.latest.symbol)}
              disabled={columns.length >= 3}
            >
              <Plus aria-hidden="true" className="h-3 w-3" />
              {entry.latest.symbol}
            </button>
          ))
        )}
      </div>

      <section className="surface p-4" aria-labelledby="relative-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="relative-heading" className="text-sm font-semibold text-[var(--ink)]">
            Relative performance
          </h2>
          {relative.series ? (
            <p className="text-[11px] text-[var(--muted)]">{relativePeriodLabel(relative)}</p>
          ) : null}
        </div>

        {relative.series ? (
          <>
            <p className="mt-1 text-xs text-[var(--ink-2)]">
              Each series is indexed to 100 on {formatDayLabel(relative.baseDate)}, the first trading date
              all selected companies share. Prices are indexed, so currency units do not affect the shape.
            </p>
            <div className="mt-3 h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={relative.series} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid stroke="var(--line)" strokeDasharray="2 6" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={formatDayLabel}
                    tick={{ fill: 'var(--muted)', fontSize: 10 }}
                    tickLine={false}
                    axisLine={{ stroke: 'var(--line)' }}
                    minTickGap={28}
                  />
                  <YAxis
                    domain={['auto', 'auto']}
                    tick={{ fill: 'var(--muted)', fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    width={52}
                    tickCount={4}
                    tickFormatter={(value) => Number(value).toFixed(1)}
                  />
                  <Tooltip content={<TooltipBox />} />
                  {columns
                    .filter((column) => column.history.length >= 2)
                    .map((column) => (
                      <Line
                        key={column.symbol}
                        type="monotone"
                        dataKey={column.symbol}
                        dot={false}
                        strokeWidth={1.8}
                        stroke={SERIES_COLORS[columns.indexOf(column) % SERIES_COLORS.length]}
                        isAnimationActive={false}
                      />
                    ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-2 flex flex-wrap gap-3 text-[11px] text-[var(--ink-2)]">
              {columns
                .filter((column) => column.history.length >= 2)
                .map((column) => (
                  <li key={column.symbol} className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-3 rounded-full"
                      style={{ background: SERIES_COLORS[columns.indexOf(column) % SERIES_COLORS.length] }}
                    />
                    <span className="num font-semibold">{column.symbol}</span>
                  </li>
                ))}
            </ul>
          </>
        ) : (
          <p className="mt-2 flex items-start gap-2 text-sm text-[var(--ink-2)]">
            <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
            {relative.reason} The comparison table above stays valid.
          </p>
        )}
      </section>

      <section className="surface p-4" aria-labelledby="deltas-heading">
        <h2 id="deltas-heading" className="text-sm font-semibold text-[var(--ink)]">
          Differences
        </h2>
        {deltas.lines.length > 0 ? (
          <ul className="mt-2 space-y-1.5 text-sm text-[var(--ink-2)]">
            {deltas.lines.map((item) => (
              <li key={item.label} className="flex flex-wrap justify-between gap-x-3">
                <span>{item.label}</span>
                <span className="num font-semibold text-[var(--ink)]">
                  {item.value} <span className="font-normal text-[var(--muted)]">({item.reason})</span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {deltas.reason ? (
          <p className="mt-2 text-xs text-[var(--muted)]">{deltas.reason}</p>
        ) : null}
        <p className="mt-2 text-[11px] text-[var(--muted)]">
          Differences use the first column as the base. They are shown only when both values share a unit.
        </p>
      </section>

      <button type="button" className="btn" onClick={onBack}>
        <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
        Saved reports
      </button>
    </div>
  );
}
