import { readJSON, writeJSON, storageAvailable } from './storage';

/**
 * Watchlist + bounded snapshot history, stored locally.
 *
 * - One snapshot per research response (never a new provider call).
 * - The newest usable snapshot is the watchlist row.
 * - A failed refresh writes nothing, so the last usable snapshot remains.
 */
const STORAGE_KEY = 'investiq.research.v2';
const MAX_SNAPSHOTS_PER_INSTRUMENT = 6;

const emptyState = () => ({ version: 2, instruments: {}, watchlist: [] });

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const normalizeSnapshot = (snapshot) => {
  if (!isPlainObject(snapshot)) return null;
  if (!snapshot.id || !snapshot.key || !snapshot.payload) return null;
  if (typeof snapshot.payload !== 'object') return null;
  return {
    id: String(snapshot.id),
    key: String(snapshot.key),
    symbol: String(snapshot.symbol || ''),
    name: String(snapshot.name || snapshot.symbol || ''),
    exchange: snapshot.exchange || null,
    retrievedAt: snapshot.retrievedAt || null,
    storedAt: snapshot.storedAt || null,
    payload: snapshot.payload,
  };
};

const normalize = (raw) => {
  if (!isPlainObject(raw)) return emptyState();
  const state = emptyState();
  if (isPlainObject(raw.instruments)) {
    for (const [key, value] of Object.entries(raw.instruments)) {
      if (!isPlainObject(value) || !Array.isArray(value.snapshots)) continue;
      const snapshots = value.snapshots
        .map(normalizeSnapshot)
        .filter(Boolean)
        .slice(0, MAX_SNAPSHOTS_PER_INSTRUMENT);
      if (snapshots.length === 0) continue;
      state.instruments[key] = { key, snapshots };
    }
  }
  if (Array.isArray(raw.watchlist)) {
    state.watchlist = raw.watchlist
      .filter((entry) => isPlainObject(entry) && entry.key && state.instruments[entry.key])
      .map((entry) => ({ key: entry.key, addedAt: entry.addedAt || null }));
  }
  return state;
};

let state = normalize(readJSON(STORAGE_KEY, null));
let persisted = true;
const listeners = new Set();

const emit = () => {
  for (const listener of listeners) listener(state);
};

const persist = () => {
  persisted = writeJSON(STORAGE_KEY, state);
  if (!persisted) storageFailed = true;
};

let storageFailed = !storageAvailable();

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getState() {
  return state;
}

export function storageIsPersistent() {
  return persisted && !storageFailed;
}

export function instrumentKey(payload) {
  const symbol = String(payload?.company?.symbol || payload?.ticker || '').toUpperCase();
  const exchange = String(payload?.company?.exchange || '').toUpperCase();
  return `${symbol}|${exchange}`;
}

export function snapshotFromPayload(payload) {
  const key = instrumentKey(payload);
  const symbol = String(payload?.company?.symbol || payload?.ticker || '').toUpperCase();
  const name = payload?.company?.name || payload?.companyName || symbol;
  const exchange = payload?.company?.exchange || null;
  const retrievedAt = payload?.provenance?.retrievedAt || new Date().toISOString();
  return {
    id: `${key}|${retrievedAt}`,
    key,
    symbol,
    name,
    exchange,
    retrievedAt,
    storedAt: new Date().toISOString(),
    payload,
  };
}

export function recordSnapshot(payload, { save = false } = {}) {
  const snapshot = snapshotFromPayload(payload);
  if (!snapshot.key || snapshot.key === '|') return { snapshot: null, previous: null };

  const existing = state.instruments[snapshot.key]?.snapshots || [];
  const duplicate = existing.find((item) => item.retrievedAt === snapshot.retrievedAt);
  if (duplicate) {
    if (save) saveCompanyBySnapshot(duplicate);
    return { snapshot: duplicate, previous: existing[1] || null };
  }

  const snapshots = [snapshot, ...existing].slice(0, MAX_SNAPSHOTS_PER_INSTRUMENT);
  const previous = existing[0] || null;

  state = {
    ...state,
    instruments: {
      ...state.instruments,
      [snapshot.key]: { key: snapshot.key, snapshots },
    },
  };

  if (save) {
    state = {
      ...state,
      watchlist: [
        { key: snapshot.key, addedAt: new Date().toISOString() },
        ...state.watchlist.filter((entry) => entry.key !== snapshot.key),
      ],
    };
  }

  persist();
  emit();
  return { snapshot, previous };
}

function saveCompanyBySnapshot(snapshot) {
  if (state.watchlist.some((entry) => entry.key === snapshot.key)) return;
  state = {
    ...state,
    watchlist: [
      { key: snapshot.key, addedAt: new Date().toISOString() },
      ...state.watchlist,
    ],
  };
  persist();
  emit();
}

export function saveCompany(payload) {
  const key = instrumentKey(payload);
  if (state.watchlist.some((entry) => entry.key === key)) {
    return { saved: true, duplicate: true, key };
  }
  const { snapshot } = recordSnapshot(payload);
  if (!snapshot) return { saved: false, error: 'This response has no instrument identity.' };
  saveCompanyBySnapshot(snapshot);
  return { saved: true, duplicate: false, key };
}

export function removeCompany(key) {
  state = {
    ...state,
    watchlist: state.watchlist.filter((entry) => entry.key !== key),
  };
  persist();
  emit();
}

export function isSaved(key) {
  return state.watchlist.some((entry) => entry.key === key);
}

export function getSnapshots(key) {
  return state.instruments[key]?.snapshots || [];
}

export function getLatestSnapshot(key) {
  return getSnapshots(key)[0] || null;
}

export function getSnapshotById(id) {
  for (const instrument of Object.values(state.instruments)) {
    const match = instrument.snapshots.find((snapshot) => snapshot.id === id);
    if (match) return match;
  }
  return null;
}

export function getPreviousSnapshot(key, snapshotId) {
  const snapshots = getSnapshots(key);
  const index = snapshots.findIndex((snapshot) => snapshot.id === snapshotId);
  if (index === -1) return null;
  return snapshots[index + 1] || null;
}

export function findLatestBySymbol(symbol) {
  const wanted = String(symbol || '').toUpperCase();
  if (!wanted) return null;
  for (const instrument of Object.values(state.instruments)) {
    const match = instrument.snapshots.find((snapshot) => snapshot.symbol === wanted);
    if (match) return match;
  }
  return null;
}

/** Saved rows, newest saved first, each with its latest snapshot. */
export function watchlistEntries() {
  return state.watchlist
    .map((entry) => {
      const latest = getLatestSnapshot(entry.key);
      if (!latest) return null;
      return {
        key: entry.key,
        addedAt: entry.addedAt,
        latest,
        count: getSnapshots(entry.key).length,
      };
    })
    .filter(Boolean);
}

export function resetForTests() {
  state = emptyState();
  storageFailed = true;
  emit();
}
