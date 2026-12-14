export const UNAVAILABLE = 'Unavailable';

export const isUnavailable = (value) =>
  value === undefined ||
  value === null ||
  value === '' ||
  value === UNAVAILABLE ||
  value === 'N/A' ||
  value === 'None' ||
  (typeof value === 'number' && !Number.isFinite(value));

/** The API sends "-$2.78 (-0.81%)" once both parts are known, or the parts alone. */
export function splitChange(dailyChange, dailyChangePercent) {
  let amount = null;
  let percent = isUnavailable(dailyChangePercent) ? null : String(dailyChangePercent).trim();

  if (!isUnavailable(dailyChange)) {
    const text = String(dailyChange).trim();
    const match = text.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    if (match) {
      amount = match[1].trim();
      if (!percent) percent = match[2].trim();
    } else {
      amount = text;
    }
  }

  return { amount, percent };
}

/** pos | neg | flat, derived from the data string itself, never from layout. */
export function signOf(value) {
  if (isUnavailable(value)) return 'none';
  const text = String(value).trim();
  if (text.startsWith('-') || text.startsWith('\u2212')) return 'neg';
  if (text.startsWith('+')) return 'pos';
  return 'flat';
}

export function formatDate(value, { withYear = true } = {}) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(withYear ? { year: 'numeric' } : {}),
  });
}

export function formatDayLabel(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function titleCase(value) {
  if (!value) return '';
  return String(value)
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
