import { isValidCalendarIsoDate, zonedWallClockToUtcDate } from './timezone';

/**
 * Day-of check-in (On My Way, Check In, Check Out) opens at midnight local time
 * on the day before the scheduled date, so a cleaner can start an early-morning
 * clean or an evening-before prep without being blocked, but cannot check in and
 * out days ahead and leave the host paying for a clean that has not happened.
 *
 * Shared by the server (which enforces it) and the cleaner's Day-Of controls
 * (which show "Opens on <date>" instead of a dead button).
 */
export const EXECUTION_WINDOW_OPENS_DAYS_BEFORE = 1;

/** Calendar date (YYYY-MM-DD) shifted by whole days, no timezone involved. */
export function shiftIsoDate(isoDate: string, days: number): string | null {
  if (!isValidCalendarIsoDate(isoDate)) return null;
  const [y, m, d] = isoDate.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

/** The instant the check-in window opens, or null when the job has no valid date. */
export function getExecutionWindowOpensAt(scheduledDate: string, timeZone: string): Date | null {
  const opensDate = shiftIsoDate(scheduledDate, -EXECUTION_WINDOW_OPENS_DAYS_BEFORE);
  if (!opensDate) return null;
  return zonedWallClockToUtcDate(opensDate, 0, 0, timeZone);
}

export function isExecutionWindowOpen(scheduledDate: string, timeZone: string, now: Date): boolean {
  const opensAt = getExecutionWindowOpensAt(scheduledDate, timeZone);
  // A job with no usable date is not held back: older paths validate the date.
  if (!opensAt) return true;
  return now.getTime() >= opensAt.getTime();
}
