import type { Firestore } from 'firebase-admin/firestore';

/**
 * Public numbers for the home page. Only real counts from Firestore are used,
 * and a figure is left out (null) until it is big enough to be worth showing,
 * so the page never shows a tiny or made-up number.
 */
export const PUBLIC_STATS_MINIMUMS = {
  turnoversDone: 50,
  cleaners: 10,
} as const;

export interface PublicStats {
  turnoversDone: number | null;
  cleaners: number | null;
}

/** Keeps each count only once it reaches its minimum. */
export function publicStatsFromCounts(counts: {
  turnoversDone: number;
  cleaners: number;
}): PublicStats {
  const keep = (value: number, min: number) =>
    Number.isFinite(value) && value >= min ? Math.floor(value) : null;
  return {
    turnoversDone: keep(counts.turnoversDone, PUBLIC_STATS_MINIMUMS.turnoversDone),
    cleaners: keep(counts.cleaners, PUBLIC_STATS_MINIMUMS.cleaners),
  };
}

const CACHE_MS = 10 * 60 * 1000;
let cached: { at: number; value: PublicStats } | null = null;

/** Counts finished cleans and ID-approved cleaners, cached for ten minutes. */
export async function getPublicStats(db: Firestore, now = Date.now()): Promise<PublicStats> {
  if (cached && now - cached.at < CACHE_MS) return cached.value;
  const [doneSnap, cleanersSnap] = await Promise.all([
    db.collection('jobs').where('status', 'in', ['completed', 'paid']).count().get(),
    db.collection('cleanerProfiles').where('idVerified', '==', true).count().get(),
  ]);
  const value = publicStatsFromCounts({
    turnoversDone: doneSnap.data().count,
    cleaners: cleanersSnap.data().count,
  });
  cached = { at: now, value };
  return value;
}
