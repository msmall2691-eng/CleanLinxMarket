import {
  getEffectiveCleanerBookingMode,
  type CleanerBookingMode,
  type CleanerProfile,
  type CleanerSlotReservation,
  type CleanerServiceKey,
  type CleanType,
  type DayKey,
  type Job,
} from '../types/linx.ts';
import { estimateCleanMinutes } from './turnoverPricing.ts';
import {
  buildSlotDocId,
  computeBucketsWithTravelBuffer,
  getReservationSlotBuckets,
  normalizeTravelBufferMinutes,
  parseClockTokenToMinutes,
  parseTimeWindowStrict,
  parseTimeWindowToMinutes,
} from './slotReservation.ts';
import {
  getLocalDatePartsInTimezone,
  isValidCalendarIsoDate,
  resolvePropertyTimezone,
  zonedWallClockToUtcDate,
} from './timezone.ts';

export const NEW_ENGLAND_TOWN_COORDS: Record<string, { lat: number; lng: number }> = {
  // Maine
  'Portland, ME': { lat: 43.6591, lng: -70.2568 },
  'Bar Harbor, ME': { lat: 44.3876, lng: -68.2039 },
  'Camden, ME': { lat: 44.2098, lng: -69.0648 },
  'Kennebunkport, ME': { lat: 43.3617, lng: -70.4767 },
  'Bangor, ME': { lat: 44.8016, lng: -68.7712 },
  'Cape Elizabeth, ME': { lat: 43.5637, lng: -70.2001 },
  'Ogunquit, ME': { lat: 43.2489, lng: -70.5995 },
  'York, ME': { lat: 43.1617, lng: -70.6483 },
  'Biddeford, ME': { lat: 43.4926, lng: -70.4534 },
  'Saco, ME': { lat: 43.5009, lng: -70.4428 },
  'Old Orchard Beach, ME': { lat: 43.517, lng: -70.3776 },
  'Scarborough, ME': { lat: 43.5781, lng: -70.3217 },
  'South Portland, ME': { lat: 43.6415, lng: -70.2409 },
  'Westbrook, ME': { lat: 43.677, lng: -70.3712 },
  'Gorham, ME': { lat: 43.6795, lng: -70.4442 },
  'Windham, ME': { lat: 43.8001, lng: -70.4062 },
  'Falmouth, ME': { lat: 43.7295, lng: -70.242 },
  'Yarmouth, ME': { lat: 43.8006, lng: -70.1867 },
  'Freeport, ME': { lat: 43.857, lng: -70.1031 },
  'Brunswick, ME': { lat: 43.9145, lng: -69.9653 },
  'Bath, ME': { lat: 43.9109, lng: -69.8206 },
  'Boothbay Harbor, ME': { lat: 43.8523, lng: -69.6281 },
  'Rockland, ME': { lat: 44.1037, lng: -69.1089 },
  'Kennebunk, ME': { lat: 43.384, lng: -70.5445 },
  'Wells, ME': { lat: 43.3223, lng: -70.5806 },
  'Sanford, ME': { lat: 43.4392, lng: -70.7742 },
  'Kittery, ME': { lat: 43.0882, lng: -70.7362 },
  // New Hampshire
  'Portsmouth, NH': { lat: 43.0718, lng: -70.7626 },
  'North Conway, NH': { lat: 44.0537, lng: -71.1284 },
  'Manchester, NH': { lat: 42.9956, lng: -71.4548 },
  'Meredith, NH': { lat: 43.6576, lng: -71.5003 },
  // Vermont
  'Burlington, VT': { lat: 44.4759, lng: -73.2121 },
  'Stowe, VT': { lat: 44.4654, lng: -72.6874 },
  'Woodstock, VT': { lat: 43.6242, lng: -72.5184 },
  // Massachusetts
  'Boston, MA': { lat: 42.3601, lng: -71.0589 },
  'Cambridge, MA': { lat: 42.3736, lng: -71.1097 },
  'Salem, MA': { lat: 42.5195, lng: -70.8967 },
  'Chatham, MA': { lat: 41.6821, lng: -69.9598 },
  // Rhode Island
  'Providence, RI': { lat: 41.824, lng: -71.4128 },
  'Newport, RI': { lat: 41.4901, lng: -71.3128 },
  'Narragansett, RI': { lat: 41.4501, lng: -71.4495 },
  // Connecticut
  'Mystic, CT': { lat: 41.3543, lng: -71.9665 },
  'New Haven, CT': { lat: 41.3083, lng: -72.9279 },
  'Westport, CT': { lat: 41.1415, lng: -73.3579 },
};

export type InstantBookingErrorCode =
  | 'CLEANER_INACTIVE'
  | 'CLEANER_ID_NOT_VERIFIED'
  | 'CLEANER_PAYOUTS_NOT_READY'
  | 'MANUAL_APPROVAL_ONLY'
  | 'INVALID_OR_PAST_DATE'
  | 'INVALID_TIME_WINDOW'
  | 'OUT_OF_SERVICE_AREA'
  | 'SERVICE_NOT_OFFERED'
  | 'BELOW_MIN_BOOKING_HOURS'
  | 'OUTSIDE_AVAILABILITY_HOURS'
  | 'BLOCKED_DATE'
  | 'BELOW_LEAD_TIME'
  | 'SCHEDULE_CONFLICT';

export interface InstantBookingEligibilityInput {
  cleaner: Pick<
    CleanerProfile,
    | 'uid'
    | 'displayName'
    | 'homeTown'
    | 'serviceTowns'
    | 'serviceRadiusMiles'
    | 'servicesOffered'
    | 'minBookingHours'
    | 'availability'
    | 'bookingMode'
    | 'marketplaceActive'
    | 'isSoloVerified'
    | 'travelBufferMinutes'
    | 'blockedDates'
    | 'instantBookLeadHours'
    | 'idVerified'
    | 'payoutsReady'
  >;
  town: string;
  scheduledDate: string; // YYYY-MM-DD
  timeWindow: string;
  cleanType: CleanType;
  beds: number;
  baths: number;
  sqft: number;
  /** Property's actual IANA timezone (e.g., America/New_York, America/Los_Angeles) */
  ianaTimezone?: string;
  /** When rescheduling or re-validating an existing appointment, ignore its own slots/job record */
  excludeJobId?: string;
  /** When validating an already-confirmed reschedule or manual cleaner acceptance, bypass manual-only gate */
  skipBookingModeCheck?: boolean;
  existingSlotReservations?: Pick<
    CleanerSlotReservation,
    'slotId' | 'cleanerId' | 'scheduledDate' | 'slotBucket' | 'hourBucket' | 'slotType' | 'jobId'
  >[];
  existingConfirmedJobs?: Pick<
    Job,
    'id' | 'assignedCleanerId' | 'scheduledDate' | 'timeWindow' | 'status' | 'beds' | 'baths' | 'sqft' | 'cleanType'
  >[];
  now?: Date;
}

export interface InstantBookingEligibilityResult {
  eligible: boolean;
  bookingMode: CleanerBookingMode;
  ianaTimezone: string;
  travelBufferMinutes: 0 | 30 | 60;
  errorCodes: InstantBookingErrorCode[];
  reasons: string[];
  estimatedMinutes: number;
  windowStartMinutes: number;
  windowEndMinutes: number;
  appointmentBuckets: number[];
  bufferBuckets: number[];
  slotBuckets: number[];
  hourBuckets: number[];
  slotDocIds: string[];
}

export function normalizeTownName(town: string): string {
  return town.trim().toLowerCase().replace(/\s+/g, ' ');
}

export type TownCoords = { lat: number; lng: number };
export type TownCoordsResolver = (town: string) => TownCoords | null;

const BUILT_IN_TOWN_COORDS_BY_NAME = new Map<string, TownCoords>(
  Object.entries(NEW_ENGLAND_TOWN_COORDS).map(([k, v]) => [normalizeTownName(k), v])
);

let townCoordsResolver: TownCoordsResolver | null = null;

/**
 * Plug in a lookup for towns outside the built-in New England table. The server
 * registers its US town directory at start-up so booking checks work for any US
 * town; the browser keeps only the built-in table (unknown towns get no distance).
 */
export function setTownCoordsResolver(resolver: TownCoordsResolver | null): void {
  townCoordsResolver = resolver;
}

export function getTownCoords(town: string): TownCoords | null {
  const norm = normalizeTownName(town);
  if (!norm) return null;
  const builtIn = BUILT_IN_TOWN_COORDS_BY_NAME.get(norm);
  if (builtIn) return builtIn;
  if (!townCoordsResolver) return null;
  try {
    const resolved = townCoordsResolver(town);
    return resolved && Number.isFinite(resolved.lat) && Number.isFinite(resolved.lng)
      ? resolved
      : null;
  } catch {
    return null;
  }
}

export function distanceMilesBetweenTowns(townA: string, townB: string): number | null {
  const normA = normalizeTownName(townA);
  const normB = normalizeTownName(townB);
  if (normA === normB) return 0;

  const entryA = getTownCoords(townA);
  const entryB = getTownCoords(townB);
  if (!entryA || !entryB) return null;

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 3958.8; // Earth radius in miles
  const dLat = toRad(entryB.lat - entryA.lat);
  const dLng = toRad(entryB.lng - entryA.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(entryA.lat)) *
      Math.cos(toRad(entryB.lat)) *
      Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export function mapCleanTypeToServiceKey(cleanType: CleanType): CleanerServiceKey {
  switch (cleanType) {
    case 'turnover':
      return 'airbnb_turnover';
    case 'deep':
      return 'deep_clean';
    case 'move_out':
      return 'move_in_out';
    case 'commercial':
      return 'commercial';
    case 'standard':
    default:
      return 'residential';
  }
}

export function getDayKeyFromIsoDate(isoDate: string): DayKey | null {
  if (!isValidCalendarIsoDate(isoDate)) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const dt = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0)
  );
  if (Number.isNaN(dt.getTime())) return null;
  const keys: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return keys[dt.getUTCDay()] ?? null;
}

export function parseAvailabilityWindow(
  dayStr: string | undefined
): { available: boolean; startMinutes: number; endMinutes: number } {
  const trimmed = (dayStr || '').trim();
  if (!trimmed || /^off$/i.test(trimmed) || /^unavailable$/i.test(trimmed)) {
    return { available: false, startMinutes: 0, endMinutes: 0 };
  }
  const parts = trimmed
    .split(/\s*(?:–|—|-|to)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) {
    return { available: false, startMinutes: 0, endMinutes: 0 };
  }
  const startMinutes = parseClockTokenToMinutes(parts[0]);
  const endMinutes = parseClockTokenToMinutes(parts[1]);
  if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
    return { available: false, startMinutes: 0, endMinutes: 0 };
  }
  return { available: true, startMinutes, endMinutes };
}

/**
 * Why a cleaner can't take a job on `scheduledDate` from their own weekly hours or
 * blocked dates, worded to the cleaner. Null when the day is open. Shared by the
 * apply form, the job card and the server so all three agree before an offer is
 * ever sent.
 */
export function describeCleanerDayOff(
  cleaner: Pick<CleanerProfile, 'availability' | 'blockedDates'> | null | undefined,
  scheduledDate: string
): { reason: 'blocked_date' | 'weekly_off'; dayName: string; message: string } | null {
  if (!cleaner) return null;
  const dayKey = getDayKeyFromIsoDate(scheduledDate);
  if (!dayKey) return null;
  const dayNames: Record<DayKey, string> = {
    sun: 'Sunday',
    mon: 'Monday',
    tue: 'Tuesday',
    wed: 'Wednesday',
    thu: 'Thursday',
    fri: 'Friday',
    sat: 'Saturday',
  };
  const dayName = dayNames[dayKey];
  if (Array.isArray(cleaner.blockedDates) && cleaner.blockedDates.includes(scheduledDate.trim())) {
    return {
      reason: 'blocked_date',
      dayName,
      message: `You blocked ${scheduledDate.trim()} on your calendar. Unblock it in your profile to apply.`,
    };
  }
  if (!cleaner.availability) return null;
  if (!parseAvailabilityWindow(cleaner.availability[dayKey]).available) {
    return {
      reason: 'weekly_off',
      dayName,
      message: `You're marked Off on ${dayName}s. Update your hours in your profile to apply.`,
    };
  }
  return null;
}

export function isCleanerActiveInMarketplace(
  cleaner: Pick<CleanerProfile, 'marketplaceActive'> | null | undefined
): boolean {
  if (!cleaner) return false;
  return cleaner.marketplaceActive === true;
}

export function isTownInCleanerServiceArea(
  cleaner: Pick<CleanerProfile, 'homeTown' | 'serviceTowns' | 'serviceRadiusMiles'>,
  town: string
): { covered: boolean; distanceMiles: number | null } {
  const target = normalizeTownName(town);
  if (!target) return { covered: false, distanceMiles: null };

  const listedTowns = [cleaner.homeTown, ...(cleaner.serviceTowns || [])].map(
    normalizeTownName
  );
  if (listedTowns.includes(target)) {
    return {
      covered: true,
      distanceMiles: distanceMilesBetweenTowns(cleaner.homeTown, town) ?? 0,
    };
  }

  const dist = distanceMilesBetweenTowns(cleaner.homeTown, town);
  const maxRadius = cleaner.serviceRadiusMiles ?? 0;
  if (dist !== null && maxRadius > 0 && dist <= maxRadius) {
    return { covered: true, distanceMiles: dist };
  }

  return { covered: false, distanceMiles: dist };
}

/**
 * Authoritative booking eligibility evaluator shared by both the trusted Express
 * backend (instant booking, confirmed rescheduling, recurring occurrences) and
 * the customer booking UI preview.
 */
export function evaluateInstantBookingEligibility(
  input: InstantBookingEligibilityInput
): InstantBookingEligibilityResult {
  const { cleaner, town, scheduledDate, timeWindow, cleanType, beds, baths, sqft } = input;
  const now = input.now ?? new Date();
  const bookingMode = getEffectiveCleanerBookingMode(cleaner);
  const ianaTimezone = resolvePropertyTimezone(input.ianaTimezone, town);
  const travelBufferMinutes = normalizeTravelBufferMinutes(cleaner.travelBufferMinutes ?? 0);
  const estimatedMinutes = estimateCleanMinutes(beds, baths, sqft, cleanType);

  const errorCodes: InstantBookingErrorCode[] = [];
  const reasons: string[] = [];

  // Strict timeWindow parsing — never silently substitute default times
  const parsedWindow = parseTimeWindowStrict(timeWindow);
  if (!parsedWindow) {
    errorCodes.push('INVALID_TIME_WINDOW');
    reasons.push(
      'Time window must include a valid start and end time (for example, "10:00 AM - 2:00 PM").'
    );
  }

  const bucketPlan = parsedWindow
    ? computeBucketsWithTravelBuffer(parsedWindow, travelBufferMinutes)
    : { appointmentBuckets: [], bufferBuckets: [], allBuckets: [] };
  const allSlotBuckets = bucketPlan.allBuckets.map((b) => b.slotBucket);
  const slotDocIds = allSlotBuckets.map((b) => buildSlotDocId(cleaner.uid, scheduledDate, b));

  // 1. Cleaner active directory status
  if (!isCleanerActiveInMarketplace(cleaner)) {
    errorCodes.push('CLEANER_INACTIVE');
    reasons.push(`${cleaner.displayName} is not currently active in the marketplace directory.`);
  }

  // 1b. Government ID approved by LINX before anyone can be booked into a home
  if (cleaner.idVerified !== true) {
    errorCodes.push('CLEANER_ID_NOT_VERIFIED');
    reasons.push(`${cleaner.displayName} hasn't finished LINX ID verification yet.`);
  }

  // 1c. Cleaner can be paid by card (server sets payoutsReady; missing = not checked yet)
  if (cleaner.payoutsReady === false) {
    errorCodes.push('CLEANER_PAYOUTS_NOT_READY');
    reasons.push(`${cleaner.displayName} hasn't finished setting up payouts yet.`);
  }

  // 2. Cleaner booking mode preference
  if (!input.skipBookingModeCheck && bookingMode === 'manual') {
    errorCodes.push('MANUAL_APPROVAL_ONLY');
    reasons.push(
      `${cleaner.displayName} requires manual approval before confirming appointments.`
    );
  }

  // 3. Scheduled date validity & not in the past using the property's actual IANA timezone
  const dayKey = getDayKeyFromIsoDate(scheduledDate);
  const localNow = getLocalDatePartsInTimezone(now, ianaTimezone);
  if (!dayKey || scheduledDate < localNow.isoDate) {
    errorCodes.push('INVALID_OR_PAST_DATE');
    reasons.push(
      `Scheduled date must be today or a future date in the property's timezone (${ianaTimezone}).`
    );
  } else if (
    parsedWindow &&
    scheduledDate === localNow.isoDate &&
    parsedWindow.startMinutes <= localNow.minutesSinceMidnight
  ) {
    errorCodes.push('INVALID_OR_PAST_DATE');
    reasons.push(
      `Requested start time has already passed in the property's local timezone (${ianaTimezone}).`
    );
  }

  // 3b. Cleaner blocked dates (vacations / time off)
  if (
    Array.isArray(cleaner.blockedDates) &&
    cleaner.blockedDates.includes(scheduledDate)
  ) {
    errorCodes.push('BLOCKED_DATE');
    reasons.push(`${cleaner.displayName} has blocked ${scheduledDate} as unavailable.`);
  }

  // 3c. Optional cleaner instant-booking minimum lead time (hours)
  const leadHours = Math.max(0, Number(cleaner.instantBookLeadHours) || 0);
  if (parsedWindow && dayKey && leadHours > 0) {
    const startUtc = zonedWallClockToUtcDate(
      scheduledDate,
      Math.floor(parsedWindow.startMinutes / 60),
      parsedWindow.startMinutes % 60,
      ianaTimezone
    );
    if (startUtc && startUtc.getTime() - now.getTime() < leadHours * 60 * 60 * 1000) {
      errorCodes.push('BELOW_LEAD_TIME');
      reasons.push(
        `${cleaner.displayName} requires at least ${leadHours} hours advance notice for automatic booking.`
      );
    }
  }

  // 4. Service area check (listed towns or Haversine distance within serviceRadiusMiles)
  const areaCheck = isTownInCleanerServiceArea(cleaner, town);
  if (!areaCheck.covered) {
    errorCodes.push('OUT_OF_SERVICE_AREA');
    const distNote =
      areaCheck.distanceMiles !== null && cleaner.serviceRadiusMiles
        ? ` (${areaCheck.distanceMiles} mi away; max radius ${cleaner.serviceRadiusMiles} mi)`
        : '';
    reasons.push(`${town} is outside ${cleaner.displayName}'s published service area${distNote}.`);
  }

  // 5. Service type check
  const requiredService = mapCleanTypeToServiceKey(cleanType);
  if (
    Array.isArray(cleaner.servicesOffered) &&
    cleaner.servicesOffered.length > 0 &&
    !cleaner.servicesOffered.includes(requiredService)
  ) {
    errorCodes.push('SERVICE_NOT_OFFERED');
    reasons.push(
      `${cleaner.displayName} does not list this service category for automatic booking.`
    );
  }

  // 6. Minimum booking hours check
  if (parsedWindow) {
    const minHours = Math.max(1, cleaner.minBookingHours ?? 1);
    const minMinutes = minHours * 60;
    if (parsedWindow.durationMinutes < minMinutes || estimatedMinutes < minMinutes) {
      errorCodes.push('BELOW_MIN_BOOKING_HOURS');
      reasons.push(
        `${cleaner.displayName} requires at least ${minHours} hour${minHours === 1 ? '' : 's'} per booking.`
      );
    }
  }

  // 7. Weekly availability & working hours check (checks appointment window; travel buffer stays separate)
  if (dayKey && parsedWindow) {
    const avail = parseAvailabilityWindow(cleaner.availability?.[dayKey]);
    if (!avail.available) {
      errorCodes.push('OUTSIDE_AVAILABILITY_HOURS');
      reasons.push(
        `${cleaner.displayName} is marked unavailable on ${dayKey.toUpperCase()}.`
      );
    } else if (
      parsedWindow.startMinutes < avail.startMinutes ||
      parsedWindow.endMinutes > avail.endMinutes
    ) {
      errorCodes.push('OUTSIDE_AVAILABILITY_HOURS');
      reasons.push(
        `Requested window (${timeWindow}) falls outside ${cleaner.displayName}'s published hours (${cleaner.availability[dayKey]}).`
      );
    }
  }

  // 8. Schedule & travel-buffer conflicts against reserved 30-min /cleanerSlots & confirmed jobs
  if (parsedWindow) {
    const reservedBucketSet = new Set<number>();
    for (const slot of input.existingSlotReservations || []) {
      if (input.excludeJobId && slot.jobId === input.excludeJobId) continue;
      if (slot.cleanerId === cleaner.uid && slot.scheduledDate === scheduledDate) {
        for (const b of getReservationSlotBuckets(slot)) {
          reservedBucketSet.add(b);
        }
      }
    }

    const slotOverlap = allSlotBuckets.some((b) => reservedBucketSet.has(b));
    let jobOverlap = false;
    for (const job of input.existingConfirmedJobs || []) {
      if (input.excludeJobId && job.id === input.excludeJobId) continue;
      if (
        job.assignedCleanerId === cleaner.uid &&
        job.scheduledDate === scheduledDate &&
        (job.status === 'hired' || job.status === 'on_the_way' || job.status === 'arrived')
      ) {
        const existingWin = parseTimeWindowToMinutes(
          job.timeWindow,
          estimateCleanMinutes(job.beds, job.baths, job.sqft, job.cleanType)
        );
        // Half-open interval overlap check including symmetric travel buffer
        if (
          parsedWindow.startMinutes < existingWin.endMinutes + travelBufferMinutes &&
          existingWin.startMinutes < parsedWindow.endMinutes + travelBufferMinutes
        ) {
          jobOverlap = true;
          break;
        }
      }
    }

    if (slotOverlap || jobOverlap) {
      errorCodes.push('SCHEDULE_CONFLICT');
      const bufferNote =
        travelBufferMinutes > 0
          ? ` (including ${travelBufferMinutes}-minute travel buffer)`
          : '';
      reasons.push(
        `${cleaner.displayName} already has a confirmed booking overlapping ${scheduledDate} (${timeWindow})${bufferNote}.`
      );
    }
  }

  return {
    eligible: errorCodes.length === 0,
    bookingMode,
    ianaTimezone,
    travelBufferMinutes,
    errorCodes,
    reasons,
    estimatedMinutes,
    windowStartMinutes: parsedWindow?.startMinutes ?? 0,
    windowEndMinutes: parsedWindow?.endMinutes ?? 0,
    appointmentBuckets: bucketPlan.appointmentBuckets,
    bufferBuckets: bucketPlan.bufferBuckets,
    slotBuckets: allSlotBuckets,
    hourBuckets: parsedWindow?.hourBuckets ?? [],
    slotDocIds,
  };
}
