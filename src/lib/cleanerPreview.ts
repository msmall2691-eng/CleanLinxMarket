// A cleaner can search for a town before Google redirects. Never cache a street,
// coordinates, or account details. Treat the handoff as an editable suggestion.
const key = 'linx-cleaner-town';
const lifetime = 15 * 60_000;

function townOnly(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 60 &&
    /^[\p{L}][\p{L} .’'\-]*, [A-Z]{2}$/u.test(value);
}

export function rememberCleanerTown(town: string | null) {
  try {
    if (townOnly(town)) {
      sessionStorage.setItem(key, JSON.stringify({ town, until: Date.now() + lifetime }));
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Storage is optional. A private browsing session can still use setup.
  }
}

export function cleanerPreviewTown(): string {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    const remaining = saved?.until - Date.now();
    if (remaining > 0 && remaining <= lifetime && townOnly(saved?.town)) return saved.town;
    sessionStorage.removeItem(key);
  } catch {
    // Ignore invalid data or blocked storage.
  }
  return '';
}
