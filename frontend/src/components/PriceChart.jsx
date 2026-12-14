import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { LineChart as LineChartIcon } from 'lucide-react';
import { formatDate, formatDayLabel } from '../lib/format';

const CANDIDATES = [
  { key: '1M', label: '1M', days: 21 },
  { key: '3M', label: '3M', days: 63 },
  { key: '6M', label: '6M', days: 126 },
];

function buildRanges(count) {
  const ranges = CANDIDATES.filter((range) => range.days <= count).map(({ key, label, days }) => ({
    key,
    label,
    days,
  }));
  if (ranges.length === 0 || ranges[ranges.length - 1].days < count) {
    ranges.push({ key: 'ALL', label: 'All', days: count });
  }
  return ranges;
}

function niceStep(span, count = 4) {
  const raw = span / count;
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const normalized = raw / magnitude;
  const step = normalized >= 5 ? 10 : normalized >= 2 ? 5 : normalized >= 1 ? 2 : 1;
  return step * magnitude;
}

function PriceTooltip({ active, payload, label, currencySymbol }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="surface px-3 py-2 text-xs">
      <p className="text-[var(--muted)]">{formatDate(point.date ?? label)}</p>
      <p className="num mt-0.5 text-sm font-semibold text-[var(--ink)]">
        {currencySymbol}
        {Number(point.price).toFixed(2)}
      </p>
    </div>
  );
}

export default function PriceChart({ historicalData, historicalStatus, currencySymbol = '$' }) {
  const points = useMemo(
    () =>
      (Array.isArray(historicalData) ? historicalData : [])
        .filter((point) => point && Number.isFinite(point.price) && point.price > 0 && point.date)
        .slice()
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
    [historicalData]
  );

  const ranges = useMemo(() => buildRanges(points.length), [points.length]);
  const [rangeKey, setRangeKey] = useState(null);

  useEffect(() => {
    setRangeKey(null);
  }, [points.length]);

  const hasData = points.length > 1;
  const rateLimited = historicalStatus === 'rate_limited';

  if (!hasData) {
    return (
      <section className="surface p-4 sm:p-5" aria-labelledby="history-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LineChartIcon aria-hidden="true" className="h-4 w-4 text-[var(--muted)]" />
            <h2 id="history-heading" className="text-sm font-semibold text-[var(--ink)]">
              Price history
            </h2>
          </div>
          <span className="chip">{rateLimited ? 'Provider limit' : 'No data'}</span>
        </div>
        <p className="mt-3 text-sm font-medium text-[var(--ink-2)]">
          Price history is temporarily unavailable.
        </p>
        <p className="mt-1 text-xs text-[var(--muted)]">
          The latest quote and fundamentals above are unaffected. Try again later.
        </p>
      </section>
    );
  }

  const activeRange = ranges.find((range) => range.key === rangeKey) || ranges[ranges.length - 1];
  const visible = points.slice(-activeRange.days);
  const prices = visible.map((point) => point.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const step = niceStep(max - min);
  const lower = Math.floor(min / step) * step;
  const upper = Math.ceil(max / step) * step;
  const ticks = [];
  for (let value = lower; value <= upper + step / 2; value += step) {
    ticks.push(Number(value.toFixed(2)));
  }

  const firstDate = formatDate(visible[0].date);
  const lastDate = formatDate(visible[visible.length - 1].date);
  const latest = visible[visible.length - 1].price;

  return (
    <section className="surface p-4 sm:p-5" aria-labelledby="history-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <LineChartIcon aria-hidden="true" className="h-4 w-4 text-[var(--muted)]" />
            <h2 id="history-heading" className="text-sm font-semibold text-[var(--ink)]">
              Price history
            </h2>
          </div>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            Daily closes · {visible.length} points · {firstDate} – {lastDate}
          </p>
        </div>

        {ranges.length > 1 ? (
          <div
            className="flex items-center gap-0.5 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-0.5"
            role="group"
            aria-label="Price history range"
          >
            {ranges.map((range) => {
              const selected = range.key === activeRange.key;
              return (
                <button
                  key={range.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setRangeKey(range.key)}
                  className={`rounded-[6px] px-2 py-1 text-[11px] font-semibold transition-colors ${
                    selected
                      ? 'bg-[var(--surface)] text-[var(--brand-ink)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {range.label}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <div
        className="mt-3 h-[300px] w-full rounded-lg"
        role="img"
        tabIndex={0}
        aria-label={`Price history, ${activeRange.label}, ${visible.length} daily closes from ${firstDate} to ${lastDate}. Latest close ${currencySymbol}${latest.toFixed(2)}.`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={visible} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} accessibilityLayer>
            <defs>
              <linearGradient id="investiq-price-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                <stop offset="78%" stopColor="var(--brand)" stopOpacity={0.02} />
                <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
              </linearGradient>
            </defs>

            <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 5" />
            <XAxis
              dataKey="date"
              tickFormatter={formatDayLabel}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--line)' }}
              minTickGap={44}
              tickMargin={8}
            />
            <YAxis
              domain={[lower, upper]}
              ticks={ticks}
              tickFormatter={(value) => `${currencySymbol}${Math.round(value)}`}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={52}
            />
            <Tooltip
              content={<PriceTooltip currencySymbol={currencySymbol} />}
              cursor={{ stroke: 'var(--line-strong)', strokeDasharray: '4 4' }}
            />
            <Area
              type="monotone"
              dataKey="price"
              stroke="var(--brand)"
              strokeWidth={2}
              fill="url(#investiq-price-fill)"
              isAnimationActive={false}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, fill: 'var(--canvas)' }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
