/**
 * Local persistence with graceful failure.
 * Private mode, quota errors and blocked storage must never break the app:
 * state stays in memory and the UI can say that saving is unavailable.
 */
const PROBE_KEY = 'investiq-storage-probe';

let available = null;

export function storageAvailable() {
  if (available !== null) return available;
  try {
    const probe = window.localStorage;
    probe.setItem(PROBE_KEY, '1');
    probe.removeItem(PROBE_KEY);
    available = true;
  } catch {
    available = false;
  }
  return available;
}

export function readJSON(key, fallback) {
  if (!storageAvailable()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    // Damaged value: ignore it and start clean rather than crashing.
    return fallback;
  }
}

export function writeJSON(key, value) {
  if (!storageAvailable()) return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
