/**
 * Property IANA Timezone & DST-Safe Calendar Utilities
 *
 * Uses standard Intl.DateTimeFormat so every date comparison, expiration deadline,
 * and recurring schedule respects the property's actual IANA timezone (e.g.
 * America/New_York, America/Chicago, America/Los_Angeles) across DST transitions.
 */

export const DEFAULT_MARKETPLACE_TIMEZONE = 'America/New_York';

const STATE_TIMEZONE_MAP: Record<string, string> = {
  // Eastern Time
  ME: 'America/New_York',
  NH: 'America/New_York',
  VT: 'America/New_York',
  MA: 'America/New_York',
  RI: 'America/New_York',
  CT: 'America/New_York',
  NY: 'America/New_York',
  NJ: 'America/New_York',
  PA: 'America/New_York',
  DE: 'America/New_York',
  MD: 'America/New_York',
  DC: 'America/New_York',
  VA: 'America/New_York',
  WV: 'America/New_York',
  NC: 'America/New_York',
  SC: 'America/New_York',
  GA: 'America/New_York',
  FL: 'America/New_York',
  OH: 'America/New_York',
  MI: 'America/New_York',
  IN: 'America/New_York',
  KY: 'America/New_York',
  // Central Time
  AL: 'America/Chicago',
  AR: 'America/Chicago',
  IA: 'America/Chicago',
  IL: 'America/Chicago',
  KS: 'America/Chicago',
  LA: 'America/Chicago',
  MN: 'America/Chicago',
  MO: 'America/Chicago',
  MS: 'America/Chicago',
  ND: 'America/Chicago',
  NE: 'America/Chicago',
  OK: 'America/Chicago',
  SD: 'America/Chicago',
  TN: 'America/Chicago',
  TX: 'America/Chicago',
  WI: 'America/Chicago',
  // Mountain Time
  AZ: 'America/Phoenix',
  CO: 'America/Denver',
  ID: 'America/Denver',
  MT: 'America/Denver',
  NM: 'America/Denver',
  UT: 'America/Denver',
  WY: 'America/Denver',
  // Pacific / Alaska / Hawaii
  CA: 'America/Los_Angeles',
  NV: 'America/Los_Angeles',
  OR: 'America/Los_Angeles',
  WA: 'America/Los_Angeles',
  AK: 'America/Anchorage',
  HI: 'Pacific/Honolulu',
  // Territories
  PR: 'America/Puerto_Rico',
  VI: 'America/St_Thomas',
  GU: 'Pacific/Guam',
  MP: 'Pacific/Saipan',
  AS: 'Pacific/Pago_Pago',
};

export function isValidIanaTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function resolvePropertyTimezone(
  ianaTimezone?: string | null,
  townOrState?: string | null
): string {
  if (isValidIanaTimezone(ianaTimezone)) {
    return ianaTimezone.trim();
  }
  if (townOrState && typeof townOrState === 'string') {
    const trimmed = townOrState.trim();
    const parts = trimmed.split(',');
    const candidateState = (parts.length >= 2 ? parts[parts.length - 1] : trimmed)
      .trim()
      .toUpperCase();
    if (candidateState in STATE_TIMEZONE_MAP) {
      return STATE_TIMEZONE_MAP[candidateState];
    }
  }
  return DEFAULT_MARKETPLACE_TIMEZONE;
}

export interface LocalZonedDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
  isoDate: string; // YYYY-MM-DD
  minutesSinceMidnight: number;
}

/**
 * Extracts exact local wall-clock calendar and time parts for a UTC Date in the
 * specified IANA timezone. Handles DST offsets accurately.
 */
export function getLocalDatePartsInTimezone(
  date: Date,
  timeZone: string = DEFAULT_MARKETPLACE_TIMEZONE
): LocalZonedDateParts {
  const safeTz = isValidIanaTimezone(timeZone) ? timeZone : DEFAULT_MARKETPLACE_TIMEZONE;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const lookup: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      lookup[part.type] = Number(part.value);
    }
  }
  const year = lookup.year || date.getUTCFullYear();
  const month = lookup.month || date.getUTCMonth() + 1;
  const day = lookup.day || date.getUTCDate();
  const rawHour = lookup.hour ?? 0;
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = lookup.minute ?? 0;
  const second = lookup.second ?? 0;
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    isoDate,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

/**
 * Returns today's YYYY-MM-DD date string in the property's IANA timezone.
 */
export function getTodayIsoDateInTimezone(
  now: Date = new Date(),
  timeZone: string = DEFAULT_MARKETPLACE_TIMEZONE
): string {
  return getLocalDatePartsInTimezone(now, timeZone).isoDate;
}

/**
 * Converts a local wall-clock date (YYYY-MM-DD) + hour/minute in the given IANA
 * timezone to an exact UTC Date, iteratively resolving standard/DST offsets.
 */
export function zonedWallClockToUtcDate(
  isoDate: string,
  hour: number,
  minute: number,
  timeZone: string = DEFAULT_MARKETPLACE_TIMEZONE
): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  // Validate calendar day didn't roll over (e.g., reject 2026-02-31)
  const calendarCheck = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() + 1 !== month ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const safeTz = isValidIanaTimezone(timeZone) ? timeZone : DEFAULT_MARKETPLACE_TIMEZONE;
  const targetAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  // Two-pass fixed-point iteration resolves exact offset including DST transitions
  let guessMs = targetAsUtcMs;
  for (let i = 0; i < 3; i += 1) {
    const actual = getLocalDatePartsInTimezone(new Date(guessMs), safeTz);
    const actualAsUtcMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
      0
    );
    const diffMs = targetAsUtcMs - actualAsUtcMs;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }

  return new Date(guessMs);
}

/**
 * Validates that a YYYY-MM-DD string is a real calendar date (rejects e.g. 2026-02-30).
 */
export function isValidCalendarIsoDate(isoDate: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
}
