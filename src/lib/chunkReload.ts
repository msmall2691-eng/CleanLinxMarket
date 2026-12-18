// When Linx is redeployed, the old JavaScript files are removed. A page that was
// opened before the update then fails to load the next screen. Reloading once
// picks up the new files, so we do that instead of showing an error.

const RELOAD_KEY = 'linx_chunk_reload_at';
const RELOAD_WINDOW_MS = 60_000;

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError|Loading chunk [\w-]+ failed/i.test(
    message
  );
}

/** Reloads the page once per minute at most. Returns true when a reload was started. */
export function reloadOnceForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < RELOAD_WINDOW_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // sessionStorage is blocked, so we can't remember that we already reloaded.
    // Don't reload; the error screen offers a manual "Reload Linx" button instead.
    return false;
  }
  window.location.reload();
  return true;
}
