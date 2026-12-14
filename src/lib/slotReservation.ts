import type {
  CleanerSlotReservation,
  CleanerTravelBufferMinutes,
  JobRecurrence,
} from '../types/linx.ts';
import {
  DEFAULT_MARKETPLACE_TIMEZONE,
  isValidCalendarIsoDate,
  zonedWallClockToUtcDate,
} from './timezone.ts';

export const SLOT_BUCKET_MINUTES = 30;
export const MAX_SLOT_BUCKETS_PER_DAY = 48; // 0..47 (30-min intervals)
export const MAX_SLOTS_PER_RESERVATION = 30; // up to 14h appointment + 60m buffer

export interface ParsedTimeWindow {
  startMinutes: number;
  endMinutes: number;
  durationMinutes: number;
  /** Half-open 30-minute appointment buckets covering [startMinutes, endMinutes) */
  slotBuckets: number[];
  /** Legacy hour buckets (derived from slotBuckets) retained for backward compatibility */
  hourBuckets: number[];
}

export function normalizeTravelBufferMinutes(value: unknown): CleanerTravelBufferMinutes {
  const num = Number(value);
  if (num === 30) return 30;
  if (num === 60) return 60;
  return 0;
}

/**
 * Parses a single 12-hour or 24-hour clock token like "10:30 AM", "3:30 PM", "08:30", or "16:00".
 * Returns minutes since midnight, or null if unrecognized.
 */
export function parseClockTokenToMinutes(token: string): number | null {
  const cleaned = token.trim().toUpperCase();
  if (!cleaned) return null;

  const amPmMatch = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/.exec(cleaned);
  if (amPmMatch) {
    let hours = Number(amPmMatch[1]);
    const mins = amPmMatch[2] ? Number(amPmMatch[2]) : 0;
    const period = amPmMatch[3];
    if (Number.isNaN(hours) || Number.isNaN(mins) || hours < 1 || hours > 12 || mins < 0 || mins > 59) {
      return null;
    }
    if (period === 'AM' && hours === 12) hours = 0;
    if (period === 'PM' && hours !== 12) hours += 12;
    return hours * 60 + mins;
  }

  const militaryMatch = /^(\d{1,2}):(\d{2})$/.exec(cleaned);
  if (militaryMatch) {
    const hours = Number(militaryMatch[1]);
    const mins = Number(militaryMatch[2]);
    if (Number.isNaN(hours) || Number.isNaN(mins) || hours < 0 || hours > 23 || mins < 0 || mins > 59) {
      return null;
    }
    return hours * 60 + mins;
  }

  return null;
}

/**
 * Computes half-open 30-minute bucket indices for [startMinutes, endMinutes).
 * Example:
 *  - 10:00 AM - 11:30 AM (600..690) => [20, 21, 22]
 *  - 11:30 AM - 1:30 PM (690..810) => [23, 24, 25, 26] (zero collision!)
 *  - 10:30 AM - 12:30 PM (630..750) vs 12:15 PM - 2:15 PM (735..855) => both include 24 (overlap caught!)
 */
export function computeHalfHourBuckets(startMinutes: number, endMinutes: number): number[] {
  const startBucket = Math.max(
    0,
    Math.min(MAX_SLOT_BUCKETS_PER_DAY - 1, Math.floor(startMinutes / SLOT_BUCKET_MINUTES))
  );
  const endBucketExclusive = Math.max(
    startBucket + 1,
    Math.min(MAX_SLOT_BUCKETS_PER_DAY, Math.ceil(endMinutes / SLOT_BUCKET_MINUTES))
  );
  const buckets: number[] = [];
  for (let b = startBucket; b < endBucketExclusive && buckets.length < MAX_SLOTS_PER_RESERVATION; b += 1) {
    buckets.push(b);
  }
  return buckets;
}

function deriveHourBucketsFromSlots(slotBuckets: number[]): number[] {
  const set = new Set<number>();
  for (const b of slotBuckets) {
    set.add(Math.floor(b / 2));
  }
  return Array.from(set).sort((a, b) => a - b);
}

/**
 * Strictly parses a job time window string such as "10:30 AM - 2:30 PM" or "09:00 – 13:30".
 * Returns null if the input does not specify a valid start and end clock token with
 * endMinutes > startMinutes and a duration between 30 minutes and 12 hours.
 * Never silently substitutes default times.
 */
export function parseTimeWindowStrict(timeWindow: string): ParsedTimeWindow | null {
  if (typeof timeWindow !== 'string' || !timeWindow.trim()) return null;
  const parts = timeWindow
    .trim()
    .split(/\s*(?:–|—|-|to)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length !== 2) return null;
  const startMinutes = parseClockTokenToMinutes(parts[0]);
  const endMinutes = parseClockTokenToMinutes(parts[1]);
  if (startMinutes === null || endMinutes === null) return null;
  if (endMinutes <= startMinutes) return null;

  const durationMinutes = endMinutes - startMinutes;
  if (durationMinutes < SLOT_BUCKET_MINUTES || durationMinutes > 720) return null;

  const slotBuckets = computeHalfHourBuckets(startMinutes, endMinutes);
  return {
    startMinutes,
    endMinutes,
    durationMinutes,
    slotBuckets,
    hourBuckets: deriveHourBucketsFromSlots(slotBuckets),
  };
}

/**
 * Parses a job time window into minute bounds and 30-minute reservation buckets.
 * Used for display / legacy read compatibility where older records might have a single start time.
 * For all authoritative booking, validation, and reschedule checks, use parseTimeWindowStrict().
 */
export function parseTimeWindowToMinutes(
  timeWindow: string,
  fallbackDurationMins = 180
): ParsedTimeWindow {
  const strict = parseTimeWindowStrict(timeWindow);
  if (strict) return strict;

  const safeDuration = Math.max(60, Math.min(720, Math.round(fallbackDurationMins)));
  const parts = String(timeWindow || '')
    .split(/\s*(?:–|—|-|to)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);

  let startMinutes = 10 * 60;
  let endMinutes = startMinutes + safeDuration;

  if (parts.length >= 1) {
    const parsedStart = parseClockTokenToMinutes(parts[0]);
    if (parsedStart !== null) {
      startMinutes = parsedStart;
      endMinutes = Math.min(24 * 60, parsedStart + safeDuration);
    }
  }

  const durationMinutes = Math.max(SLOT_BUCKET_MINUTES, endMinutes - startMinutes);
  const slotBuckets = computeHalfHourBuckets(startMinutes, endMinutes);
  return {
    startMinutes,
    endMinutes,
    durationMinutes,
    slotBuckets,
    hourBuckets: deriveHourBucketsFromSlots(slotBuckets),
  };
}

/**
 * Computes separate appointment and trailing travel-buffer 30-minute buckets.
 *
 * Half-open interval math guarantees mutual exclusion for ANY ordering or concurrent race:
 * Appointment A reserves [startA, endA) as 'appointment' and [endA, endA + buffer) as 'buffer'.
 * Appointment B reserves [startB, endB) as 'appointment' and [endB, endB + buffer) as 'buffer'.
 * Their union intervals are disjoint iff gap between A and B >= bufferMinutes.
 */
export function computeBucketsWithTravelBuffer(
  parsedWindow: ParsedTimeWindow,
  travelBufferMinutes: CleanerTravelBufferMinutes = 0
): {
  appointmentBuckets: number[];
  bufferBuckets: number[];
  allBuckets: { slotBucket: number; slotType: 'appointment' | 'buffer' }[];
} {
  const appointmentBuckets = parsedWindow.slotBuckets;
  const normalizedBuffer = normalizeTravelBufferMinutes(travelBufferMinutes);
  const bufferBucketCount = Math.floor(normalizedBuffer / SLOT_BUCKET_MINUTES);

  const appointmentSet = new Set(appointmentBuckets);
  const bufferBuckets: number[] = [];

  if (bufferBucketCount > 0 && appointmentBuckets.length > 0) {
    const lastAppointmentEndBucket = Math.ceil(parsedWindow.endMinutes / SLOT_BUCKET_MINUTES);
    for (let i = 0; i < bufferBucketCount; i += 1) {
      const candidate = lastAppointmentEndBucket + i;
      if (
        candidate < MAX_SLOT_BUCKETS_PER_DAY &&
        !appointmentSet.has(candidate) &&
        appointmentBuckets.length + bufferBuckets.length < MAX_SLOTS_PER_RESERVATION
      ) {
        bufferBuckets.push(candidate);
      }
    }
  }

  const allBuckets: { slotBucket: number; slotType: 'appointment' | 'buffer' }[] = [
    ...appointmentBuckets.map((slotBucket) => ({ slotBucket, slotType: 'appointment' as const })),
    ...bufferBuckets.map((slotBucket) => ({ slotBucket, slotType: 'buffer' as const })),
  ];

  return { appointmentBuckets, bufferBuckets, allBuckets };
}

/**
 * Deterministic Firestore document ID for a cleaner's 30-minute schedule lock.
 * Two simultaneous bookings for the same cleaner, date, and overlapping 30-min bucket
 * resolve to the exact same slot document ID so Firestore enforces mutual exclusion.
 */
export function buildSlotDocId(
  cleanerId: string,
  scheduledDate: string,
  slotBucket: number
): string {
  const safeCleaner = cleanerId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const safeDate = scheduledDate.replace(/[^0-9-]/g, '').slice(0, 10);
  const safeBucket = Math.max(0, Math.min(MAX_SLOT_BUCKETS_PER_DAY - 1, Math.floor(slotBucket)));
  return `${safeCleaner}__${safeDate}__s${String(safeBucket).padStart(2, '0')}`;
}

/**
 * Deterministic Firestore job ID for recurring appointment occurrences so retries
 * and simultaneous generation attempts can never produce duplicate occurrences.
 */
export function buildRecurringOccurrenceJobId(
  planId: string,
  occurrenceIndex: number
): string {
  const safePlan = planId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const safeIdx = Math.max(1, Math.min(9999, Math.floor(occurrenceIndex)));
  return `job_${safePlan}_occ_${String(safeIdx).padStart(4, '0')}`;
}

export function buildSlotReservationPayloads(params: {
  cleanerId: string;
  hostId: string;
  jobId: string;
  scheduledDate: string;
  timeWindow: string;
  fallbackDurationMins?: number;
  travelBufferMinutes?: CleanerTravelBufferMinutes;
  strict?: boolean;
}): {
  parsedWindow: ParsedTimeWindow;
  appointmentSlotIds: string[];
  bufferSlotIds: string[];
  slotIds: string[];
  slots: Omit<CleanerSlotReservation, 'createdAt'>[];
} {
  const parsedWindow = params.strict
    ? parseTimeWindowStrict(params.timeWindow)
    : parseTimeWindowToMinutes(params.timeWindow, params.fallbackDurationMins ?? 180);

  if (!parsedWindow) {
    throw new Error(
      `Invalid time window "${params.timeWindow}". Specify both start and end times (e.g. "10:00 AM - 2:00 PM").`
    );
  }

  const bufferMinutes = normalizeTravelBufferMinutes(params.travelBufferMinutes ?? 0);
  const { allBuckets } = computeBucketsWithTravelBuffer(parsedWindow, bufferMinutes);

  const slots: Omit<CleanerSlotReservation, 'createdAt'>[] = allBuckets.map(
    ({ slotBucket, slotType }) => {
      const slotId = buildSlotDocId(params.cleanerId, params.scheduledDate, slotBucket);
      return {
        slotId,
        cleanerId: params.cleanerId,
        hostId: params.hostId,
        jobId: params.jobId,
        scheduledDate: params.scheduledDate,
        slotBucket,
        hourBucket: Math.floor(slotBucket / 2),
        slotType,
        bufferMinutes,
        timeWindow: params.timeWindow,
      };
    }
  );

  const appointmentSlotIds = slots
    .filter((s) => s.slotType === 'appointment')
    .map((s) => s.slotId);
  const bufferSlotIds = slots
    .filter((s) => s.slotType === 'buffer')
    .map((s) => s.slotId);

  return {
    parsedWindow,
    appointmentSlotIds,
    bufferSlotIds,
    slotIds: slots.map((s) => s.slotId),
    slots,
  };
}

/**
 * Extracts normalized 30-minute bucket indices from a stored CleanerSlotReservation,
 * remaining backward-compatible with legacy 1-hour slot docs (which only had hourBucket).
 */
export function getReservationSlotBuckets(
  slot: Pick<CleanerSlotReservation, 'slotBucket' | 'hourBucket'>
): number[] {
  if (
    typeof slot.slotBucket === 'number' &&
    Number.isInteger(slot.slotBucket) &&
    slot.slotBucket >= 0 &&
    slot.slotBucket < MAX_SLOT_BUCKETS_PER_DAY
  ) {
    return [slot.slotBucket];
  }
  if (
    typeof slot.hourBucket === 'number' &&
    Number.isInteger(slot.hourBucket) &&
    slot.hourBucket >= 0 &&
    slot.hourBucket <= 23
  ) {
    // Legacy hourly reservation covers both half-hours of that hour
    return [slot.hourBucket * 2, slot.hourBucket * 2 + 1];
  }
  return [];
}

/**
 * Computes the next scheduled ISO date (YYYY-MM-DD) for a recurring cleaning agreement.
 * Uses noon UTC arithmetic to remain immune to DST transitions and clamps month-end dates.
 */
export function computeNextOccurrenceDate(
  isoDate: string,
  recurrence: Exclude<JobRecurrence, 'one_time'>
): string {
  if (!isValidCalendarIsoDate(isoDate)) return isoDate;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);

  const dt = new Date(Date.UTC(year, monthIdx, day, 12, 0, 0));
  if (recurrence === 'weekly') {
    dt.setUTCDate(dt.getUTCDate() + 7);
  } else if (recurrence === 'biweekly') {
    dt.setUTCDate(dt.getUTCDate() + 14);
  } else {
    const targetMonth = dt.getUTCMonth() + 1;
    dt.setUTCDate(1);
    dt.setUTCMonth(targetMonth);
    const maxDay = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
    dt.setUTCDate(Math.min(day, maxDay));
  }

  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes an acceptance expiration Date using the property's actual IANA timezone
 * for the scheduled-day end-of-day cap (23:59 local time).
 */
export function computeAcceptanceExpirationDate(
  scheduledDate: string,
  hoursFromNow = 24,
  now: Date = new Date(),
  ianaTimezone: string = DEFAULT_MARKETPLACE_TIMEZONE
): Date {
  const safeHours = Math.max(1, Math.min(72, hoursFromNow));
  const defaultExpiryMs = now.getTime() + safeHours * 60 * 60 * 1000;

  const endOfScheduledDay = zonedWallClockToUtcDate(scheduledDate, 23, 59, ianaTimezone);
  if (endOfScheduledDay) {
    const minExpiryMs = now.getTime() + 2 * 60 * 60 * 1000;
    const bounded = Math.min(
      defaultExpiryMs,
      Math.max(minExpiryMs, endOfScheduledDay.getTime())
    );
    return new Date(bounded);
  }

  return new Date(defaultExpiryMs);
}

/**
 * Computes an acceptance expiration timestamp (ISO-8601 UTC) bounded by the property's
 * local IANA timezone end-of-day.
 */
export function computeAcceptanceExpirationIso(
  scheduledDate: string,
  hoursFromNow = 24,
  now: Date = new Date(),
  ianaTimezone: string = DEFAULT_MARKETPLACE_TIMEZONE
): string {
  return computeAcceptanceExpirationDate(
    scheduledDate,
    hoursFromNow,
    now,
    ianaTimezone
  ).toISOString();
}

/**
 * Resolves either a Firestore Timestamp-like object, Date, or ISO string into epoch ms.
 */
export function parseExpirationMillis(
  value?:
    | string
    | Date
    | { toMillis?: () => number; seconds?: number; __firestoreTimestamp?: string }
    | null
): number | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.getTime();
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof value === 'object') {
    if (typeof value.toMillis === 'function') {
      return value.toMillis();
    }
    if (typeof value.seconds === 'number') {
      return value.seconds * 1000;
    }
    if (typeof value.__firestoreTimestamp === 'string') {
      const parsed = Date.parse(value.__firestoreTimestamp);
      return Number.isNaN(parsed) ? null : parsed;
    }
  }
  return null;
}

export function isTimestampExpired(
  expiration?:
    | string
    | Date
    | { toMillis?: () => number; seconds?: number; __firestoreTimestamp?: string }
    | null,
  now: Date = new Date()
): boolean {
  const parsed = parseExpirationMillis(expiration);
  if (parsed === null) return false;
  return parsed <= now.getTime();
}

export function formatExpirationCountdown(
  expiration?:
    | string
    | Date
    | { toMillis?: () => number; seconds?: number; __firestoreTimestamp?: string }
    | null,
  now: Date = new Date()
): string {
  const parsed = parseExpirationMillis(expiration);
  if (parsed === null) return '';
  const diffMs = parsed - now.getTime();
  if (diffMs <= 0) return 'Expired';
  const totalMinutes = Math.ceil(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `${days}d ${remHours}h left`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m left`;
  }
  return `${minutes}m left`;
}
