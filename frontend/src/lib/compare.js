import {
  readMetrics,
  formatMoney,
  formatNumber,
  formatPercent,
  formatDateTimeSeconds,
  availabilityCount,
} from './metrics';
import { aiAvailable } from './changes';
import { formatDayLabel } from './format';

const UNAVAILABLE = 'Unavailable';

const safeDecision = (payload) => {
  if (!aiAvailable(payload)) return UNAVAILABLE;
  const decision = payload?.decision;
  if (typeof decision !== 'string' || !decision) return UNAVAILABLE;
  return decision.toUpperCase();
};

/**
 * Build aligned columns for the comparison table from stored snapshots.
 * Every value is derived from its own snapshot; nothing is fetched here.
 */
export function buildComparison(snapshots) {
  const columns = snapshots.map((snapshot) => {
    const metrics = readMetrics(snapshot.payload);
    const decision = safeDecision(snapshot.payload);
    const history = (snapshot.payload?.historicalData || [])
      .map((point) => ({ date: point.date, price: Number(point.price) }))
      .filter((point) => point.date && Number.isFinite(point.price) && point.price > 0);

    return {
      id: snapshot.id,
      key: snapshot.key,
      name: snapshot.name,
      symbol: snapshot.symbol,
      exchange: snapshot.exchange,
      retrievedAt: snapshot.retrievedAt,
      metrics,
      decision,
      aiAvailable: aiAvailable(snapshot.payload),
      confidence: snapshot.payload?.confidence ?? null,
      availability: availabilityCount(metrics),
      history,
    };
  });

  const value = (column, key) => {
    const { metrics } = column;
    switch (key) {
      case 'price':
        return metrics.price !== null ? formatMoney(metrics.price, metrics.currency) : UNAVAILABLE;
      case 'currency':
        return metrics.currencyKnown && metrics.currency ? metrics.currency : 'Unknown';
      case 'change':
        return metrics.changePercent !== null ? formatPercent(metrics.changePercent) : UNAVAILABLE;
      case 'marketCap':
        return metrics.marketCap !== null ? formatMoney(metrics.marketCap, metrics.currency, { compact: true }) : UNAVAILABLE;
      case 'pe':
        return metrics.peRatio !== null ? formatNumber(metrics.peRatio) : UNAVAILABLE;
      case 'eps':
        return metrics.eps !== null ? formatNumber(metrics.eps) : UNAVAILABLE;
      case 'decision':
        return column.decision;
      case 'availability':
        return `${column.availability} of 9`;
      case 'retrieved':
        return formatDateTimeSeconds(column.retrievedAt) || 'Unknown';
      default:
        return UNAVAILABLE;
    }
  };

  const rows = [
    { key: 'price', label: 'Price', numeric: true },
    { key: 'currency', label: 'Currency', numeric: false },
    { key: 'change', label: 'Daily change', numeric: true },
    { key: 'marketCap', label: 'Market cap', numeric: true },
    { key: 'pe', label: 'P/E (TTM)', numeric: true },
    { key: 'eps', label: 'EPS (TTM)', numeric: true },
    { key: 'decision', label: 'AI decision', numeric: false },
    { key: 'availability', label: 'Data available', numeric: true },
    { key: 'retrieved', label: 'Retrieved', numeric: false },
  ].map((row) => ({ ...row, values: columns.map((column) => value(column, row.key)) }));

  const { series, baseDate, endDate, reason } = buildRelativeSeries(columns);

  return {
    columns,
    rows,
    relative: { series, baseDate, endDate, reason },
    deltas: buildDeltas(columns),
  };
}

function buildRelativeSeries(columns) {
  const withHistory = columns.filter((column) => column.history.length >= 2);
  if (withHistory.length < 2) {
    return {
      series: null,
      reason:
        withHistory.length === 0
          ? 'No column has usable price history.'
          : 'At least two instruments need price history to chart relative performance.',
    };
  }

  const maps = new Map(
    withHistory.map((column) => [column.symbol, new Map(column.history.map((point) => [point.date, point.price]))])
  );

  const first = maps.get(withHistory[0].symbol);
  const commonDates = [...first.keys()]
    .filter((date) => withHistory.every((column) => maps.get(column.symbol).has(date)))
    .sort();

  if (commonDates.length < 3) {
    return {
      series: null,
      reason: 'The instruments share fewer than three trading dates, so a relative chart would be misleading.',
    };
  }

  const baseDate = commonDates[0];
  const endDate = commonDates[commonDates.length - 1];
  const series = commonDates.map((date) => {
    const row = { date };
    withHistory.forEach((column) => {
      const base = maps.get(column.symbol).get(baseDate);
      const price = maps.get(column.symbol).get(date);
      row[column.symbol] = Math.round((price / base) * 10000) / 100;
    });
    return row;
  });

  return { series, baseDate, endDate, reason: null, included: withHistory.map((c) => c.symbol) };
}

function buildDeltas(columns) {
  if (columns.length < 2) return { lines: [], reason: 'Add at least two instruments to see differences.' };
  const [base, ...rest] = columns;
  const lines = [];
  let blocked = null;

  const sameCurrency = (a, b) => a.metrics.currencyKnown && b.metrics.currencyKnown && a.metrics.currency === b.metrics.currency;

  for (const column of rest) {
    if (
      base.metrics.marketCap !== null &&
      column.metrics.marketCap !== null
    ) {
      if (!sameCurrency(base, column)) {
        blocked = `Market cap cannot be compared: ${base.symbol} is in ${base.metrics.currency || 'an unknown currency'} and ${column.symbol} is in ${column.metrics.currency || 'an unknown currency'}.`;
        continue;
      }
      const diff = column.metrics.marketCap - base.metrics.marketCap;
      lines.push({
        label: `${column.symbol} vs ${base.symbol} — market cap`,
        value: `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${formatMoney(Math.abs(diff), base.metrics.currency, { compact: true })}`,
        reason: base.metrics.currency,
      });
    }

    if (base.metrics.peRatio !== null && column.metrics.peRatio !== null) {
      const diff = column.metrics.peRatio - base.metrics.peRatio;
      lines.push({
        label: `${column.symbol} vs ${base.symbol} — P/E`,
        value: `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${Math.abs(diff).toFixed(2)}`,
        reason: 'Unitless multiple',
      });
    }

    if (base.metrics.eps !== null && column.metrics.eps !== null && sameCurrency(base, column)) {
      const diff = column.metrics.eps - base.metrics.eps;
      lines.push({
        label: `${column.symbol} vs ${base.symbol} — EPS`,
        value: `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${formatMoney(Math.abs(diff), base.metrics.currency)}`,
        reason: base.metrics.currency,
      });
    }
  }

  return {
    lines,
    reason:
      blocked ||
      (lines.length === 0
        ? 'The selected snapshots do not share a measure with matching units, so no difference is shown.'
        : null),
  };
}

export function relativePeriodLabel(relative) {
  if (!relative?.series?.length) return null;
  return `${formatDayLabel(relative.baseDate)} – ${formatDayLabel(relative.endDate)}`;
}

export { UNAVAILABLE };
