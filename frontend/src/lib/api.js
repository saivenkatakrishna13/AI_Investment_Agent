import { SearchError } from './errors';

// Same contract as before: VITE_API_URL, local fallback 5002.
export const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/+$/, '');

const DEV_FIXTURES = import.meta.env.DEV && import.meta.env.VITE_DEV_FIXTURES === 'true';

export async function searchSymbols(query, { signal } = {}) {
  if (DEV_FIXTURES) {
    const { getSuggestions } = await import('../dev/fixtures.js');
    return getSuggestions(query);
  }

  const res = await fetch(`${API_BASE}/api/search?q=${encodeURIComponent(query)}`, {
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    throw new SearchError('Search is unavailable right now.', { status: res.status });
  }

  const data = await res.json().catch(() => []);
  return Array.isArray(data) ? data : [];
}

export async function researchCompany(company, { signal } = {}) {
  // Deterministic test responses, development only. This branch is removed
  // from the production build because import.meta.env.DEV is statically false.
  if (DEV_FIXTURES) {
    const { getFixture } = await import('../dev/fixtures.js');
    const fixture = await getFixture(company);
    if (fixture) return fixture;
  }

  let res;
  try {
    res = await fetch(`${API_BASE}/api/research`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ company }),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new SearchError('Could not reach the analysis server. Check your connection and try again.', {
      retryable: true,
    });
  }

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const retryable = [502, 503, 504].includes(res.status);
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      (retryable
        ? 'The analysis server is starting up. Try again in a moment.'
        : 'The analysis could not be completed.');
    throw new SearchError(message, { status: res.status, retryable });
  }

  if (!data || typeof data !== 'object') {
    throw new SearchError('The server returned an unexpected response.');
  }

  return data;
}
