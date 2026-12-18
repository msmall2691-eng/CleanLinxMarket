import type { Property } from '../types/linx';

function createdMillis(p: Property): number | null {
  const raw = (p as { createdAt?: unknown }).createdAt;
  if (!raw) return null;
  if (typeof raw === 'object' && raw !== null) {
    const ts = raw as { toMillis?: () => number; seconds?: number };
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  }
  if (typeof raw === 'string') {
    const ms = Date.parse(raw);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

/**
 * Property to preselect when a host posts their first clean from the getting-started
 * steps: their only property, or else the newest one. Undefined when it can't be told.
 */
export function pickPropertyForFirstClean(properties: Property[]): Property | undefined {
  if (properties.length === 0) return undefined;
  if (properties.length === 1) return properties[0];
  let newest: Property | undefined;
  let newestMs = -Infinity;
  for (const p of properties) {
    const ms = createdMillis(p);
    if (ms === null) return undefined;
    if (ms > newestMs) {
      newest = p;
      newestMs = ms;
    }
  }
  return newest;
}
