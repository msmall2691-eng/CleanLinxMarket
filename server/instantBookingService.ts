import { randomUUID } from 'node:crypto';
import {
  FIELD_LIMITS,
  getEffectiveCleanerBookingMode,
  getStateFromLocation,
  isCustomerAccountRole,
  type CleanerProfile,
  type CleanerSlotReservation,
  type CleanType,
  type Job,
  type JobAccessDetails,
  type JobPhotoDraft,
  type JobRecurrence,
  type JobSource,
  type JobUrgency,
  type MarketplaceNotification,
  type Property,
  type RecurringServicePlan,
  type SchedulingFlexibility,
  type UserAccount,
} from '../src/types/linx.ts';
import {
  evaluateInstantBookingEligibility,
  type InstantBookingEligibilityResult,
} from '../src/lib/bookingEligibility.ts';
import {
  buildRecurringOccurrenceJobId,
  buildSlotReservationPayloads,
  computeAcceptanceExpirationDate,
  computeNextOccurrenceDate,
  normalizeTravelBufferMinutes,
  parseTimeWindowStrict,
} from '../src/lib/slotReservation.ts';
import {
  isValidCalendarIsoDate,
  resolvePropertyTimezone,
} from '../src/lib/timezone.ts';

export interface InstantBookingRequestPayload {
  cleanerId: string;
  propertyId: string;
  propertyName: string;
  town: string;
  ianaTimezone?: string;
  streetAddress: string;
  gateCode: string;
  accessNotes: string;
  beds: number;
  baths: number;
  sqft: number;
  cleanType: CleanType;
  scheduledDate: string;
  timeWindow: string;
  urgency: JobUrgency;
  postedPrice: number;
  allowBids?: boolean;
  source?: JobSource;
  guestCheckoutNote?: string;
  notes?: string;
  recurrence?: JobRecurrence;
  flexibility?: SchedulingFlexibility;
  photos?: JobPhotoDraft[];
  externalBookingUid?: string;
  feedChannel?: 'manual' | 'airbnb' | 'vrbo' | 'google_calendar';
}

export interface InstantBookingSuccessResult {
  jobId: string;
  status: 'hired';
  bookingType: 'instant_book';
  paymentStatus: 'unpaid';
  assignedCleanerId: string;
  assignedCleanerName: string;
  agreedPrice: number;
  confirmedAt: string;
  ianaTimezone: string;
  slotReservationIds: string[];
  recurringSeriesId?: string;
  occurrenceIndex?: number;
}

export interface RescheduleConfirmedRequestPayload {
  jobId: string;
  scheduledDate: string;
  timeWindow: string;
  guestCheckoutNote?: string;
  notes?: string;
  postedPrice?: number;
}

export interface RescheduleConfirmedResult {
  jobId: string;
  status: 'hired';
  previousScheduledDate: string;
  previousTimeWindow: string;
  scheduledDate: string;
  timeWindow: string;
  ianaTimezone: string;
  rescheduledAt: string;
  rescheduleCount: number;
  releasedSlotIds: string[];
  slotReservationIds: string[];
}

export interface ScheduleRecurringOccurrenceRequestPayload {
  expectedDate?: string;
  planId: string;
  streetAddress?: string;
  gateCode?: string;
  accessNotes?: string;
  /** If true, returns 409 when preferred cleaner is unavailable instead of falling back to open job */
  requirePreferredCleaner?: boolean;
}

export interface ScheduleRecurringOccurrenceResult {
  planId: string;
  jobId: string;
  occurrenceIndex: number;
  scheduledDate: string;
  nextOccurrenceDate: string;
  status: 'hired' | 'pending_acceptance' | 'open';
  bookingType: 'instant_book' | 'direct_request' | 'open_job';
  ianaTimezone: string;
  slotReservationIds: string[];
  cleanerUnavailableReason?: string;
}

export class InstantBookingError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly reasons: string[];

  constructor(
    statusCode: number,
    code: string,
    message: string,
    reasons: string[] = []
  ) {
    super(message);
    this.name = 'InstantBookingError';
    this.statusCode = statusCode;
    this.code = code;
    this.reasons = reasons;
  }
}

export interface VerifiedAuthIdentity {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  isAdmin?: boolean;
}

/**
 * Marks a field to be serialized as a native Firestore Timestamp (`timestampValue`)
 * instead of a string so Firestore security rules can compare it with `request.time`.
 */
export interface FirestoreTimestampValue {
  __firestoreTimestamp: string;
}

export function asFirestoreTimestamp(date: Date): FirestoreTimestampValue {
  return { __firestoreTimestamp: date.toISOString() };
}

export interface AtomicInstantBookingCommitPayload {
  jobId: string;
  jobDoc: Record<string, unknown>;
  accessDoc: Record<string, unknown>;
  photoDocs: { photoId: string; data: Record<string, unknown> }[];
  slotDocs: { slotId: string; data: Record<string, unknown> }[];
  recurringPlan?: { planId: string; data: Record<string, unknown> };
}

export interface AtomicRescheduleCommitPayload {
  jobId: string;
  jobPatch: Record<string, unknown>;
  slotsToCreate: { slotId: string; data: Record<string, unknown> }[];
  slotIdsToDelete: string[];
  rescheduleMessage: { messageId: string; data: Record<string, unknown> };
  notifications: { notificationId: string; data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'> }[];
}

export interface AtomicRecurringOccurrenceCommitPayload {
  planId: string;
  jobId: string;
  jobDoc: Record<string, unknown>;
  accessDoc: Record<string, unknown>;
  slotDocs: { slotId: string; data: Record<string, unknown> }[];
  planPatch: Record<string, unknown>;
  notifications: { notificationId: string; data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'> }[];
}

export interface InstantBookingAdapter {
  verifyIdToken(idToken: string): Promise<VerifiedAuthIdentity>;
  getUserAccount(uid: string, idToken: string): Promise<UserAccount | null>;
  getCleanerProfile(cleanerId: string, idToken: string): Promise<CleanerProfile | null>;
  getProperty?(propertyId: string, idToken: string): Promise<Property | null>;
  getJob?(jobId: string, idToken: string): Promise<Job | null>;
  getRecurringPlan?(planId: string, idToken: string): Promise<RecurringServicePlan | null>;
  listCleanerSlotsForDate(
    cleanerId: string,
    scheduledDate: string,
    idToken: string
  ): Promise<CleanerSlotReservation[]>;
  listConfirmedCleanerJobsForDate(
    cleanerId: string,
    scheduledDate: string,
    idToken: string
  ): Promise<Job[]>;
  commitInstantBooking(
    payload: AtomicInstantBookingCommitPayload,
    idToken: string
  ): Promise<void>;
  commitConfirmedReschedule?(
    payload: AtomicRescheduleCommitPayload,
    idToken: string
  ): Promise<void>;
  commitRecurringOccurrence?(
    payload: AtomicRecurringOccurrenceCommitPayload,
    idToken: string
  ): Promise<void>;
}

/**
 * In-process keyed async mutexes (sorted multi-key acquisition prevents deadlocks)
 * serialize concurrent attempts on a single node before Firestore's distributed
 * atomic `currentDocument.exists == false` preconditions enforce cross-instance mutual exclusion.
 */
const resourceLocks = new Map<string, Promise<void>>();

async function withSortedLocks<T>(keys: string[], fn: () => Promise<T>): Promise<T> {
  const uniqueSorted = Array.from(new Set(keys)).sort();
  if (uniqueSorted.length === 0) return fn();

  const [head, ...tail] = uniqueSorted;
  const prev = resourceLocks.get(head) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  resourceLocks.set(head, chained);

  await prev;
  try {
    return await withSortedLocks(tail, fn);
  } finally {
    release();
    if (resourceLocks.get(head) === chained) {
      resourceLocks.delete(head);
    }
  }
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function validateInstantPayload(raw: InstantBookingRequestPayload): void {
  if (!raw || typeof raw !== 'object') {
    throw new InstantBookingError(400, 'INVALID_PAYLOAD', 'Request body must be a JSON object.');
  }
  if (!clampString(raw.cleanerId, 128)) {
    throw new InstantBookingError(400, 'MISSING_CLEANER_ID', 'Target cleanerId is required.');
  }
  if (!clampString(raw.propertyName, FIELD_LIMITS.propertyName)) {
    throw new InstantBookingError(400, 'MISSING_PROPERTY_NAME', 'Property name is required.');
  }
  if (!clampString(raw.town, FIELD_LIMITS.homeTown)) {
    throw new InstantBookingError(400, 'MISSING_TOWN', 'Town / city is required.');
  }
  if (!clampString(raw.streetAddress, FIELD_LIMITS.streetAddress)) {
    throw new InstantBookingError(400, 'MISSING_ADDRESS', 'Private street address is required.');
  }
  const dateStr = String(raw.scheduledDate || '').trim();
  if (!isValidCalendarIsoDate(dateStr)) {
    throw new InstantBookingError(
      400,
      'INVALID_DATE',
      'Scheduled date must be a valid calendar date formatted as YYYY-MM-DD.'
    );
  }
  const timeWindow = clampString(raw.timeWindow, 60);
  if (!timeWindow || !parseTimeWindowStrict(timeWindow)) {
    throw new InstantBookingError(
      400,
      'INVALID_TIME_WINDOW',
      'Time window must specify a valid start and end time (e.g. "10:00 AM - 2:00 PM").'
    );
  }
  const price = Number(raw.postedPrice);
  if (!Number.isFinite(price) || price < 30 || price > 5000) {
    throw new InstantBookingError(
      400,
      'INVALID_PRICE',
      'Booking price must be between $30 and $5,000.'
    );
  }
  const validCleanTypes: CleanType[] = ['turnover', 'standard', 'deep', 'move_out', 'commercial'];
  if (!validCleanTypes.includes(raw.cleanType)) {
    throw new InstantBookingError(400, 'INVALID_CLEAN_TYPE', 'Unsupported cleaning service type.');
  }
}

async function authenticateCustomerCaller(
  idToken: string,
  adapter: InstantBookingAdapter
): Promise<{ identity: VerifiedAuthIdentity; account: UserAccount }> {
  const identity = await adapter.verifyIdToken(idToken);
  if (!identity.emailVerified) {
    throw new InstantBookingError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Please verify your email address before managing bookings.'
    );
  }
  const account = await adapter.getUserAccount(identity.uid, idToken);
  if (account?.accountSuspended) {
    throw new InstantBookingError(403, 'ACCOUNT_SUSPENDED', 'Account access is suspended.');
  }
  if (!account || !isCustomerAccountRole(account.role)) {
    throw new InstantBookingError(
      403,
      'CUSTOMER_ROLE_REQUIRED',
      'Only verified customer accounts can create or modify bookings.'
    );
  }
  return { identity, account };
}

/**
 * Validates that a submitted propertyId belongs to the authenticated customer
 * and resolves the authoritative property IANA timezone.
 */
async function resolveOwnedPropertyAndTimezone(
  propertyId: string,
  callerUid: string,
  fallbackTown: string,
  requestedTimezone: string | undefined,
  idToken: string,
  adapter: InstantBookingAdapter
): Promise<{ property: Property | null; ianaTimezone: string }> {
  const trimmedPropId = clampString(propertyId, 128);
  if (trimmedPropId && adapter.getProperty) {
    const property = await adapter.getProperty(trimmedPropId, idToken);
    if (!property) {
      throw new InstantBookingError(
        404,
        'PROPERTY_NOT_FOUND',
        'Referenced property record was not found.'
      );
    }
    if (property.hostId !== callerUid) {
      throw new InstantBookingError(
        403,
        'PROPERTY_ACCESS_DENIED',
        'You do not have permission to book cleaning for this property.'
      );
    }
    return {
      property,
      ianaTimezone: resolvePropertyTimezone(
        property.ianaTimezone || requestedTimezone,
        property.town || fallbackTown
      ),
    };
  }
  return {
    property: null,
    ianaTimezone: resolvePropertyTimezone(requestedTimezone, fallbackTown),
  };
}

export async function validateInstantBookingAvailability(
  raw: InstantBookingRequestPayload,
  idToken: string,
  adapter: InstantBookingAdapter,
  now: Date = new Date()
): Promise<{
  eligibility: InstantBookingEligibilityResult;
  cleanerName: string;
}> {
  // 1. Authenticate FIRST before semantic payload validation
  const { identity } = await authenticateCustomerCaller(idToken, adapter);

  // 2. Validate payload strictly
  validateInstantPayload(raw);

  if (raw.cleanerId === identity.uid) {
    throw new InstantBookingError(
      403,
      'SELF_BOOKING_FORBIDDEN',
      'You cannot book your own account.'
    );
  }

  // 3. Validate property ownership & resolve property IANA timezone
  const { ianaTimezone } = await resolveOwnedPropertyAndTimezone(
    raw.propertyId,
    identity.uid,
    raw.town,
    raw.ianaTimezone,
    idToken,
    adapter
  );

  const cleaner = await adapter.getCleanerProfile(raw.cleanerId, idToken);
  if (!cleaner) {
    throw new InstantBookingError(404, 'CLEANER_NOT_FOUND', 'Selected cleaner profile was not found.');
  }

  const [existingSlots, existingConfirmedJobs] = await Promise.all([
    adapter.listCleanerSlotsForDate(raw.cleanerId, raw.scheduledDate.trim(), idToken),
    adapter.listConfirmedCleanerJobsForDate(raw.cleanerId, raw.scheduledDate.trim(), idToken),
  ]);

  const eligibility = evaluateInstantBookingEligibility({
    cleaner,
    town: raw.town,
    scheduledDate: raw.scheduledDate.trim(),
    timeWindow: raw.timeWindow.trim(),
    cleanType: raw.cleanType,
    beds: Number(raw.beds) || 0,
    baths: Number(raw.baths) || 0,
    sqft: Math.max(150, Number(raw.sqft) || 1200),
    ianaTimezone,
    existingSlotReservations: existingSlots,
    existingConfirmedJobs,
    now,
  });

  return {
    eligibility,
    cleanerName: cleaner.displayName,
  };
}

/**
 * Authoritative server-side instant booking transaction.
 * Authenticates caller FIRST, validates property ownership, cleaner eligibility,
 * property IANA timezone, 30-min buckets + cleaner travel buffer, and atomically
 * commits /cleanerSlots + /jobs + /access + /photos + optional /recurringPlans.
 */
export async function executeInstantBooking(
  raw: InstantBookingRequestPayload,
  idToken: string,
  adapter: InstantBookingAdapter,
  now: Date = new Date()
): Promise<InstantBookingSuccessResult> {
  // 1. Authenticate caller FIRST before semantic payload validation
  const { identity, account } = await authenticateCustomerCaller(idToken, adapter);

  // 2. Strict payload validation (rejects malformed timeWindow & invalid dates)
  validateInstantPayload(raw);

  const cleanerId = clampString(raw.cleanerId, 128);
  if (cleanerId === identity.uid) {
    throw new InstantBookingError(
      403,
      'SELF_BOOKING_FORBIDDEN',
      'Customers cannot book themselves as a cleaner.'
    );
  }

  // 3. Validate property ownership whenever propertyId is supplied
  const { ianaTimezone } = await resolveOwnedPropertyAndTimezone(
    raw.propertyId,
    identity.uid,
    raw.town,
    raw.ianaTimezone,
    idToken,
    adapter
  );

  const scheduledDate = raw.scheduledDate.trim();

  return withSortedLocks([`cleaner:${cleanerId}:${scheduledDate}`], async () => {
    const cleaner = await adapter.getCleanerProfile(cleanerId, idToken);
    if (!cleaner) {
      throw new InstantBookingError(
        404,
        'CLEANER_NOT_FOUND',
        'Selected cleaner profile could not be found.'
      );
    }

    const [existingSlots, existingConfirmedJobs] = await Promise.all([
      adapter.listCleanerSlotsForDate(cleanerId, scheduledDate, idToken),
      adapter.listConfirmedCleanerJobsForDate(cleanerId, scheduledDate, idToken),
    ]);

    const eligibility = evaluateInstantBookingEligibility({
      cleaner,
      town: raw.town,
      scheduledDate,
      timeWindow: raw.timeWindow.trim(),
      cleanType: raw.cleanType,
      beds: Number(raw.beds) || 0,
      baths: Number(raw.baths) || 0,
      sqft: Math.max(150, Number(raw.sqft) || 1200),
      ianaTimezone,
      existingSlotReservations: existingSlots,
      existingConfirmedJobs,
      now,
    });

    if (!eligibility.eligible) {
      const isConflict = eligibility.errorCodes.includes('SCHEDULE_CONFLICT');
      const isBadInput =
        eligibility.errorCodes.includes('INVALID_TIME_WINDOW') ||
        eligibility.errorCodes.includes('INVALID_OR_PAST_DATE');
      throw new InstantBookingError(
        isConflict ? 409 : isBadInput ? 400 : 422,
        eligibility.errorCodes[0] || 'INSTANT_BOOKING_INELIGIBLE',
        eligibility.reasons[0] || 'This appointment is not eligible for instant booking.',
        eligibility.reasons
      );
    }

    const recurrence: JobRecurrence =
      raw.recurrence === 'weekly' ||
      raw.recurrence === 'biweekly' ||
      raw.recurrence === 'monthly'
        ? raw.recurrence
        : 'one_time';
    const flexibility: SchedulingFlexibility =
      raw.flexibility === 'flexible_same_day' || raw.flexibility === 'flexible_week'
        ? raw.flexibility
        : 'exact';

    let recurringPlan: { planId: string; data: Record<string, unknown> } | undefined;
    let recurringSeriesId: string | undefined;
    let occurrenceIndex: number | undefined;
    let jobId: string;

    if (recurrence !== 'one_time') {
      const planId = `plan_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
      recurringSeriesId = planId;
      occurrenceIndex = 1;
      jobId = buildRecurringOccurrenceJobId(planId, 1);
    } else {
      jobId = `job_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
    }

    const confirmedAt = now.toISOString();
    const hostName = clampString(
      account.displayName || identity.displayName || 'Customer',
      FIELD_LIMITS.displayName
    );
    const town = clampString(raw.town, FIELD_LIMITS.homeTown);
    const timeWindow = clampString(raw.timeWindow, 60);
    const postedPrice = Math.min(5000, Math.max(30, Math.round(Number(raw.postedPrice))));
    const beds = Math.max(0, Math.min(20, Number(raw.beds) || 0));
    const baths = Math.max(0, Math.min(20, Number(raw.baths) || 0));
    const sqft = Math.max(150, Math.min(30000, Math.round(Number(raw.sqft) || 1200)));
    const travelBufferMinutes = normalizeTravelBufferMinutes(cleaner.travelBufferMinutes ?? 0);

    const { slotIds, slots } = buildSlotReservationPayloads({
      cleanerId,
      hostId: identity.uid,
      jobId,
      scheduledDate,
      timeWindow,
      travelBufferMinutes,
      strict: true,
    });

    const sanitizedPhotos = (raw.photos || [])
      .filter((p) => p.imageDataUrl && p.imageDataUrl.length >= 10)
      .slice(0, FIELD_LIMITS.jobPhotosMax);

    if (recurrence !== 'one_time' && recurringSeriesId) {
      recurringPlan = {
        planId: recurringSeriesId,
        data: {
          hostId: identity.uid,
          propertyId: clampString(raw.propertyId, 128),
          propertyName: clampString(raw.propertyName, FIELD_LIMITS.propertyName),
          town,
          ianaTimezone,
          beds,
          baths,
          sqft,
          cleanType: raw.cleanType,
          recurrence,
          flexibility,
          timeWindow,
          pricePerVisit: postedPrice,
          preferredCleanerId: cleanerId,
          preferredCleanerName: clampString(cleaner.displayName, FIELD_LIMITS.displayName),
          active: true,
          nextOccurrenceDate: computeNextOccurrenceDate(scheduledDate, recurrence),
          occurrencesCreated: 1,
          lastGeneratedJobId: jobId,
          notes: clampString(raw.notes || '', FIELD_LIMITS.notes),
        },
      };
    }

    const jobDoc: Record<string, unknown> = {
      hostId: identity.uid,
      hostName,
      propertyId: clampString(raw.propertyId, 128),
      propertyName: clampString(raw.propertyName, FIELD_LIMITS.propertyName),
      town,
      ianaTimezone,
      stateCode: getStateFromLocation(town),
      beds,
      baths,
      sqft,
      cleanType: raw.cleanType,
      scheduledDate,
      timeWindow,
      urgency: raw.urgency === 'rush' || raw.urgency === 'same_day' ? raw.urgency : 'standard',
      postedPrice,
      agreedPrice: postedPrice,
      platformFeePct: FIELD_LIMITS.flatCleanerFeePct,
      allowBids: false,
      source: raw.source === 'airbnb_ical' ? 'airbnb_ical' : 'manual',
      guestCheckoutNote: clampString(raw.guestCheckoutNote || '', FIELD_LIMITS.guestCheckoutNote),
      notes: clampString(raw.notes || '', FIELD_LIMITS.notes),
      status: 'hired',
      bookingType: 'instant_book',
      paymentStatus: 'unpaid',
      confirmedAt,
      recurrence,
      flexibility,
      slotReservationIds: slotIds,
      assignedCleanerId: cleanerId,
      assignedCleanerName: clampString(cleaner.displayName, FIELD_LIMITS.displayName),
      invitedCleanerId: cleanerId,
      onTheWayAt: '',
      arrivedAt: '',
      completedAt: '',
      paidAt: '',
      photoCount: sanitizedPhotos.length,
      ...(recurringSeriesId ? { recurringSeriesId, occurrenceIndex } : {}),
      ...(raw.externalBookingUid
        ? { externalBookingUid: clampString(raw.externalBookingUid, 180) }
        : {}),
      ...(raw.feedChannel ? { feedChannel: raw.feedChannel } : {}),
    };

    const accessDoc: Record<string, unknown> = {
      hostId: identity.uid,
      streetAddress: clampString(raw.streetAddress, FIELD_LIMITS.streetAddress),
      gateCode: clampString(raw.gateCode || '', FIELD_LIMITS.gateCode),
      accessNotes: clampString(raw.accessNotes || '', FIELD_LIMITS.accessNotes),
    };

    const photoDocs = sanitizedPhotos.map((photo, idx) => ({
      photoId: `photo_${idx}_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      data: {
        jobId,
        hostId: identity.uid,
        roomLabel: clampString(photo.roomLabel || 'Room', FIELD_LIMITS.photoRoomLabel),
        focusArea: clampString(photo.focusArea || '', FIELD_LIMITS.photoFocusArea),
        imageDataUrl: photo.imageDataUrl.slice(0, FIELD_LIMITS.photoUrlMax),
        sortOrder: idx,
      },
    }));

    const slotDocs = slots.map((slot) => ({
      slotId: slot.slotId,
      data: slot,
    }));

    await adapter.commitInstantBooking(
      {
        jobId,
        jobDoc,
        accessDoc,
        photoDocs,
        slotDocs,
        recurringPlan,
      },
      idToken
    );

    return {
      jobId,
      status: 'hired',
      bookingType: 'instant_book',
      paymentStatus: 'unpaid',
      assignedCleanerId: cleanerId,
      assignedCleanerName: cleaner.displayName,
      agreedPrice: postedPrice,
      confirmedAt,
      ianaTimezone,
      slotReservationIds: slotIds,
      ...(recurringSeriesId ? { recurringSeriesId, occurrenceIndex } : {}),
    };
  });
}

/**
 * Authoritative confirmed-appointment rescheduling workflow.
 *
 * Revalidates cleaner availability, service area, property timezone, and travel buffer,
 * then atomically creates new 30-min reservations, deletes obsolete reservations, updates
 * the job record, logs a synchronized reschedule event message, and notifies the cleaner.
 * If the new reservation fails for any reason, the original appointment & its slots stay intact.
 */
export async function rescheduleConfirmedBooking(
  raw: RescheduleConfirmedRequestPayload,
  idToken: string,
  adapter: InstantBookingAdapter,
  now: Date = new Date()
): Promise<RescheduleConfirmedResult> {
  // 1. Authenticate FIRST
  const { identity, account } = await authenticateCustomerCaller(idToken, adapter);

  // 2. Validate payload strictly
  if (!raw || typeof raw !== 'object') {
    throw new InstantBookingError(400, 'INVALID_PAYLOAD', 'Request body must be a JSON object.');
  }
  const jobId = clampString(raw.jobId, 128);
  if (!jobId) {
    throw new InstantBookingError(400, 'MISSING_JOB_ID', 'jobId is required to reschedule.');
  }
  const nextDate = String(raw.scheduledDate || '').trim();
  if (!isValidCalendarIsoDate(nextDate)) {
    throw new InstantBookingError(
      400,
      'INVALID_DATE',
      'New scheduledDate must be a valid calendar date formatted as YYYY-MM-DD.'
    );
  }
  const nextTimeWindow = clampString(raw.timeWindow, 60);
  if (!nextTimeWindow || !parseTimeWindowStrict(nextTimeWindow)) {
    throw new InstantBookingError(
      400,
      'INVALID_TIME_WINDOW',
      'New timeWindow must specify a valid start and end time (e.g. "10:00 AM - 2:00 PM").'
    );
  }
  if (!adapter.getJob || !adapter.commitConfirmedReschedule) {
    throw new InstantBookingError(
      501,
      'RESCHEDULE_NOT_CONFIGURED',
      'Rescheduling adapter is not configured.'
    );
  }

  const existingJob = await adapter.getJob(jobId, idToken);
  if (!existingJob) {
    throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Appointment was not found.');
  }
  if (existingJob.hostId !== identity.uid) {
    throw new InstantBookingError(
      403,
      'JOB_ACCESS_DENIED',
      'Only the customer who owns this appointment can reschedule it.'
    );
  }
  if (existingJob.status !== 'hired') {
    throw new InstantBookingError(
      409,
      'JOB_NOT_RESCHEDULABLE',
      `Only confirmed appointments can use the confirmed reschedule workflow (current status: ${existingJob.status}).`
    );
  }
  const cleanerId = existingJob.assignedCleanerId;
  if (!cleanerId) {
    throw new InstantBookingError(
      409,
      'MISSING_ASSIGNED_CLEANER',
      'Confirmed appointment is missing an assigned cleaner.'
    );
  }

  // Resolve authoritative property timezone
  const { ianaTimezone } = await resolveOwnedPropertyAndTimezone(
    existingJob.propertyId,
    identity.uid,
    existingJob.town,
    existingJob.ianaTimezone,
    idToken,
    adapter
  );

  // Lock both old and new (cleaner, date) keys in deterministic sorted order to prevent deadlocks
  const lockKeys = [
    `cleaner:${cleanerId}:${existingJob.scheduledDate}`,
    `cleaner:${cleanerId}:${nextDate}`,
    `job:${jobId}`,
  ];

  return withSortedLocks(lockKeys, async () => {
    const freshJob = await adapter.getJob!(jobId, idToken);
    if (!freshJob || freshJob.status !== 'hired') {
      throw new InstantBookingError(
        409,
        'JOB_STATE_CHANGED',
        'Appointment status changed before reschedule could complete.'
      );
    }

    const cleaner = await adapter.getCleanerProfile(cleanerId, idToken);
    if (!cleaner) {
      throw new InstantBookingError(404, 'CLEANER_NOT_FOUND', 'Assigned cleaner profile not found.');
    }

    const [existingSlots, existingConfirmedJobs] = await Promise.all([
      adapter.listCleanerSlotsForDate(cleanerId, nextDate, idToken),
      adapter.listConfirmedCleanerJobsForDate(cleanerId, nextDate, idToken),
    ]);

    const eligibility = evaluateInstantBookingEligibility({
      cleaner,
      town: freshJob.town,
      scheduledDate: nextDate,
      timeWindow: nextTimeWindow,
      cleanType: freshJob.cleanType,
      beds: freshJob.beds,
      baths: freshJob.baths,
      sqft: freshJob.sqft,
      ianaTimezone,
      excludeJobId: jobId,
      skipBookingModeCheck: true, // Already confirmed with this cleaner
      existingSlotReservations: existingSlots,
      existingConfirmedJobs,
      now,
    });

    if (!eligibility.eligible) {
      const isConflict = eligibility.errorCodes.includes('SCHEDULE_CONFLICT');
      const isBadInput =
        eligibility.errorCodes.includes('INVALID_TIME_WINDOW') ||
        eligibility.errorCodes.includes('INVALID_OR_PAST_DATE');
      throw new InstantBookingError(
        isConflict ? 409 : isBadInput ? 400 : 422,
        eligibility.errorCodes[0] || 'RESCHEDULE_INELIGIBLE',
        eligibility.reasons[0] || 'Cleaner is not available for the requested rescheduled window.',
        eligibility.reasons
      );
    }

    const travelBufferMinutes = normalizeTravelBufferMinutes(cleaner.travelBufferMinutes ?? 0);
    const { slotIds: nextSlotIds, slots: nextSlots } = buildSlotReservationPayloads({
      cleanerId,
      hostId: identity.uid,
      jobId,
      scheduledDate: nextDate,
      timeWindow: nextTimeWindow,
      travelBufferMinutes,
      strict: true,
    });

    const oldSlotIds = Array.isArray(freshJob.slotReservationIds)
      ? freshJob.slotReservationIds.filter(Boolean)
      : [];
    const oldSet = new Set(oldSlotIds);
    const nextSet = new Set(nextSlotIds);

    const slotsToCreate = nextSlots
      .filter((s) => !oldSet.has(s.slotId))
      .map((s) => ({ slotId: s.slotId, data: s }));
    const slotIdsToDelete = oldSlotIds.filter((id) => !nextSet.has(id));

    const rescheduledAt = now.toISOString();
    const rescheduleCount = (Number(freshJob.rescheduleCount) || 0) + 1;
    const summary = `Rescheduled from ${freshJob.scheduledDate} (${freshJob.timeWindow}) to ${nextDate} (${nextTimeWindow})`;

    const nextPostedPrice =
      raw.postedPrice !== undefined && Number.isFinite(Number(raw.postedPrice))
        ? Math.min(5000, Math.max(30, Math.round(Number(raw.postedPrice))))
        : freshJob.postedPrice;

    const jobPatch: Record<string, unknown> = {
      scheduledDate: nextDate,
      timeWindow: nextTimeWindow,
      ianaTimezone,
      guestCheckoutNote:
        raw.guestCheckoutNote !== undefined
          ? clampString(raw.guestCheckoutNote, FIELD_LIMITS.guestCheckoutNote)
          : freshJob.guestCheckoutNote,
      notes:
        raw.notes !== undefined
          ? clampString(raw.notes, FIELD_LIMITS.notes)
          : freshJob.notes,
      postedPrice: nextPostedPrice,
      slotReservationIds: nextSlotIds,
      rescheduledAt,
      rescheduleCount,
      lastRescheduleSummary: summary.slice(0, 200),
    };

    const messageId = `msg_resched_${rescheduleCount}_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const senderName = clampString(
      account.displayName || identity.displayName || 'Customer',
      FIELD_LIMITS.displayName
    );
    const rescheduleMessage = {
      messageId,
      data: {
        jobId,
        senderId: identity.uid,
        senderName,
        senderRole: 'host',
        text: `${summary}. Calendar reservations have been updated automatically.`,
      },
    };

    const notifCleanerId = `notif_resched_${jobId}_r${rescheduleCount}_cleaner`;
    const notifications = [
      {
        notificationId: notifCleanerId,
        data: {
          notificationId: notifCleanerId,
          recipientUid: cleanerId,
          actorUid: identity.uid,
          type: 'booking_rescheduled' as const,
          jobId,
          title: `Appointment rescheduled: ${freshJob.propertyName}`,
          body: `${senderName} rescheduled ${freshJob.propertyName} from ${freshJob.scheduledDate} (${freshJob.timeWindow}) to ${nextDate} (${nextTimeWindow}).`,
          read: false,
        },
      },
    ];

    await adapter.commitConfirmedReschedule!(
      {
        jobId,
        jobPatch,
        slotsToCreate,
        slotIdsToDelete,
        rescheduleMessage,
        notifications,
      },
      idToken
    );

    return {
      jobId,
      status: 'hired',
      previousScheduledDate: freshJob.scheduledDate,
      previousTimeWindow: freshJob.timeWindow,
      scheduledDate: nextDate,
      timeWindow: nextTimeWindow,
      ianaTimezone,
      rescheduledAt,
      rescheduleCount,
      releasedSlotIds: slotIdsToDelete,
      slotReservationIds: nextSlotIds,
    };
  });
}

/**
 * Authoritative recurring appointment occurrence generator.
 *
 * - Uses deterministic occurrence job ID (`job_{planId}_occ_{NNNN}`) with `exists: false`
 *   to prevent duplicate occurrences under retries or simultaneous clicks.
 * - Atomically creates the occurrence + access + optional slots and advances the parent
 *   `/recurringPlans/{planId}` agreement in a single commit.
 * - Validates preferred cleaner availability per occurrence in the property's IANA timezone,
 *   handling unavailable cleaners cleanly (fallback to open job or explicit 409 rejection).
 */
export async function scheduleRecurringOccurrence(
  raw: ScheduleRecurringOccurrenceRequestPayload,
  idToken: string,
  adapter: InstantBookingAdapter,
  now: Date = new Date()
): Promise<ScheduleRecurringOccurrenceResult> {
  // 1. Authenticate FIRST
  const { identity, account } = await authenticateCustomerCaller(idToken, adapter);

  if (!raw || typeof raw !== 'object') {
    throw new InstantBookingError(400, 'INVALID_PAYLOAD', 'Request body must be a JSON object.');
  }
  const planId = clampString(raw.planId, 128);
  if (!planId) {
    throw new InstantBookingError(400, 'MISSING_PLAN_ID', 'Recurring planId is required.');
  }
  if (!adapter.getRecurringPlan || !adapter.commitRecurringOccurrence) {
    throw new InstantBookingError(
      501,
      'RECURRING_NOT_CONFIGURED',
      'Recurring plan adapter is not configured.'
    );
  }

  return withSortedLocks([`plan:${planId}`], async () => {
    const plan = await adapter.getRecurringPlan!(planId, idToken);
    if (!plan) {
      throw new InstantBookingError(404, 'PLAN_NOT_FOUND', 'Recurring service plan was not found.');
    }
    if (plan.hostId !== identity.uid) {
      throw new InstantBookingError(
        403,
        'PLAN_ACCESS_DENIED',
        'You do not have permission to manage this recurring plan.'
      );
    }
    if (!plan.active) {
      throw new InstantBookingError(
        409,
        'PLAN_PAUSED',
        'This recurring service plan is paused. Resume it before scheduling the next occurrence.'
      );
    }

    const scheduledDate = plan.nextOccurrenceDate;
    if (raw.expectedDate && raw.expectedDate !== scheduledDate) {
      throw new InstantBookingError(409, 'PLAN_CHANGED', 'The plan changed. Refresh your schedule before posting again.');
    }
    if (!isValidCalendarIsoDate(scheduledDate)) {
      throw new InstantBookingError(400, 'INVALID_DATE', 'Recurring plan nextOccurrenceDate is invalid.');
    }
    if (!parseTimeWindowStrict(plan.timeWindow)) {
      throw new InstantBookingError(
        400,
        'INVALID_TIME_WINDOW',
        'Recurring plan timeWindow must specify a valid start and end time.'
      );
    }

    const { property, ianaTimezone } = await resolveOwnedPropertyAndTimezone(
      plan.propertyId,
      identity.uid,
      plan.town,
      plan.ianaTimezone,
      idToken,
      adapter
    );

    const nextOccurrenceIndex = (Number(plan.occurrencesCreated) || 1) + 1;
    const jobId = buildRecurringOccurrenceJobId(planId, nextOccurrenceIndex);
    const nextDateAfter = computeNextOccurrenceDate(scheduledDate, plan.recurrence);

    const hostName = clampString(
      account.displayName || identity.displayName || 'Customer',
      FIELD_LIMITS.displayName
    );
    const streetAddress = clampString(
      raw.streetAddress || property?.streetAddress || 'Address shared on confirmation',
      FIELD_LIMITS.streetAddress
    );
    const gateCode = clampString(
      raw.gateCode ?? property?.gateCode ?? '',
      FIELD_LIMITS.gateCode
    );
    const accessNotes = clampString(
      raw.accessNotes ?? property?.accessNotes ?? '',
      FIELD_LIMITS.accessNotes
    );

    const preferredCleanerId = clampString(plan.preferredCleanerId || '', 128);
    const lockKeys = preferredCleanerId
      ? [`cleaner:${preferredCleanerId}:${scheduledDate}`]
      : [];

    return withSortedLocks(lockKeys, async () => {
      let status: 'hired' | 'pending_acceptance' | 'open' = 'open';
      let bookingType: 'instant_book' | 'direct_request' | 'open_job' = 'open_job';
      let assignedCleanerId = '';
      let assignedCleanerName = '';
      let invitedCleanerId = '';
      let agreedPrice = 0;
      let confirmedAt = '';
      let acceptanceExpiresAt = '';
      let acceptanceExpiresAtTimestamp: FirestoreTimestampValue | undefined;
      let slotDocs: { slotId: string; data: Record<string, unknown> }[] = [];
      let slotIds: string[] = [];
      let cleanerUnavailableReason: string | undefined;
      const notifications: AtomicRecurringOccurrenceCommitPayload['notifications'] = [];

      if (preferredCleanerId && preferredCleanerId !== identity.uid) {
        const cleaner = await adapter.getCleanerProfile(preferredCleanerId, idToken);
        if (!cleaner) {
          cleanerUnavailableReason = 'Preferred cleaner profile is no longer available.';
        } else {
          const [existingSlots, existingConfirmedJobs] = await Promise.all([
            adapter.listCleanerSlotsForDate(preferredCleanerId, scheduledDate, idToken),
            adapter.listConfirmedCleanerJobsForDate(preferredCleanerId, scheduledDate, idToken),
          ]);

          const mode = getEffectiveCleanerBookingMode(cleaner);
          const eligibility = evaluateInstantBookingEligibility({
            cleaner,
            town: plan.town,
            scheduledDate,
            timeWindow: plan.timeWindow,
            cleanType: plan.cleanType,
            beds: plan.beds,
            baths: plan.baths,
            sqft: plan.sqft,
            ianaTimezone,
            skipBookingModeCheck: true,
            existingSlotReservations: existingSlots,
            existingConfirmedJobs,
            now,
          });

          if (eligibility.eligible && (mode === 'instant' || mode === 'both')) {
            // Instant-confirm the occurrence atomically with 30-min + travel buffer slots
            status = 'hired';
            bookingType = 'instant_book';
            assignedCleanerId = preferredCleanerId;
            assignedCleanerName = clampString(cleaner.displayName, FIELD_LIMITS.displayName);
            invitedCleanerId = preferredCleanerId;
            agreedPrice = plan.pricePerVisit;
            confirmedAt = now.toISOString();

            const built = buildSlotReservationPayloads({
              cleanerId: preferredCleanerId,
              hostId: identity.uid,
              jobId,
              scheduledDate,
              timeWindow: plan.timeWindow,
              travelBufferMinutes: normalizeTravelBufferMinutes(cleaner.travelBufferMinutes ?? 0),
              strict: true,
            });
            slotIds = built.slotIds;
            slotDocs = built.slots.map((s) => ({ slotId: s.slotId, data: s }));
          } else if (eligibility.eligible && mode === 'manual') {
            // Cleaner is free on this date, but requires manual acceptance
            status = 'pending_acceptance';
            bookingType = 'direct_request';
            invitedCleanerId = preferredCleanerId;
            const expiryDate = computeAcceptanceExpirationDate(scheduledDate, 24, now, ianaTimezone);
            acceptanceExpiresAt = expiryDate.toISOString();
            acceptanceExpiresAtTimestamp = asFirestoreTimestamp(expiryDate);
          } else {
            cleanerUnavailableReason =
              eligibility.reasons[0] ||
              `${cleaner.displayName} is unavailable for ${scheduledDate} (${plan.timeWindow}).`;
          }
        }

        if (cleanerUnavailableReason && raw.requirePreferredCleaner) {
          throw new InstantBookingError(
            409,
            'CLEANER_UNAVAILABLE',
            cleanerUnavailableReason,
            [cleanerUnavailableReason]
          );
        }

        if (cleanerUnavailableReason) {
          const notifId = `notif_rec_unavail_${jobId}_host`;
          notifications.push({
            notificationId: notifId,
            data: {
              notificationId: notifId,
              recipientUid: identity.uid,
              actorUid: identity.uid,
              type: 'recurring_cleaner_unavailable',
              jobId,
              title: `Preferred cleaner unavailable for ${scheduledDate}`,
              body: `${cleanerUnavailableReason} Occurrence #${nextOccurrenceIndex} for ${plan.propertyName} was posted as an open job so local cleaners can apply.`,
              read: false,
            },
          });
        }
      }

      const jobDoc: Record<string, unknown> = {
        hostId: identity.uid,
        hostName,
        propertyId: plan.propertyId,
        propertyName: plan.propertyName,
        town: plan.town,
        ianaTimezone,
        stateCode: getStateFromLocation(plan.town),
        beds: plan.beds,
        baths: plan.baths,
        sqft: plan.sqft,
        cleanType: plan.cleanType,
        scheduledDate,
        timeWindow: plan.timeWindow,
        urgency: 'standard',
        postedPrice: plan.pricePerVisit,
        agreedPrice,
        platformFeePct: FIELD_LIMITS.flatCleanerFeePct,
        allowBids: status === 'open',
        source: 'manual',
        guestCheckoutNote: '',
        notes: plan.notes || '',
        status,
        bookingType,
        paymentStatus: 'unpaid',
        recurrence: plan.recurrence,
        flexibility: plan.flexibility,
        recurringSeriesId: planId,
        occurrenceIndex: nextOccurrenceIndex,
        assignedCleanerId,
        assignedCleanerName,
        invitedCleanerId,
        onTheWayAt: '',
        arrivedAt: '',
        completedAt: '',
        paidAt: '',
        photoCount: 0,
        ...(confirmedAt ? { confirmedAt } : {}),
        ...(slotIds.length > 0 ? { slotReservationIds: slotIds } : {}),
        ...(acceptanceExpiresAt ? { acceptanceExpiresAt } : {}),
        ...(acceptanceExpiresAtTimestamp ? { acceptanceExpiresAtTimestamp } : {}),
      };

      const accessDoc: Record<string, unknown> = {
        hostId: identity.uid,
        streetAddress,
        gateCode,
        accessNotes,
      };

      const planPatch: Record<string, unknown> = {
        nextOccurrenceDate: nextDateAfter,
        occurrencesCreated: nextOccurrenceIndex,
        lastGeneratedJobId: jobId,
      };

      await adapter.commitRecurringOccurrence!(
        {
          planId,
          jobId,
          jobDoc,
          accessDoc,
          slotDocs,
          planPatch,
          notifications,
        },
        idToken
      );

      return {
        planId,
        jobId,
        occurrenceIndex: nextOccurrenceIndex,
        scheduledDate,
        nextOccurrenceDate: nextDateAfter,
        status,
        bookingType,
        ianaTimezone,
        slotReservationIds: slotIds,
        ...(cleanerUnavailableReason ? { cleanerUnavailableReason } : {}),
      };
    });
  });
}

// ---------------------------------------------------------------------------
// Production Firestore REST + Identity Toolkit Adapter
// Works on BOTH Starter Tier and User-Owned Firebase Projects while strictly
// enforcing firestore.rules and atomic currentDocument preconditions.
// ---------------------------------------------------------------------------

export interface FirestoreRestValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

export function toFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (
    typeof val === 'object' &&
    '__firestoreTimestamp' in (val as Record<string, unknown>) &&
    typeof (val as FirestoreTimestampValue).__firestoreTimestamp === 'string'
  ) {
    return { timestampValue: (val as FirestoreTimestampValue).__firestoreTimestamp };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function fromFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((v) => fromFirestoreValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue?.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

export function fromFirestoreDoc<T>(doc: {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}): T {
  const out: Record<string, unknown> = {};
  if (doc.name) {
    const segs = doc.name.split('/');
    out.id = segs[segs.length - 1];
  }
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out as T;
}

export function toFirestoreFields(data: Record<string, unknown>): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

export class FirestoreRestBookingAdapter implements InstantBookingAdapter {
  private readonly projectId: string;
  private readonly databaseId: string;
  private readonly apiKey: string;

  constructor(config: { projectId: string; databaseId: string; apiKey: string }) {
    this.projectId = config.projectId;
    this.databaseId = config.databaseId || '(default)';
    this.apiKey = config.apiKey;
  }

  get docRootPath(): string {
    return `projects/${this.projectId}/databases/${this.databaseId}/documents`;
  }

  get restBaseUrl(): string {
    return `https://firestore.googleapis.com/v1/${this.docRootPath}`;
  }

  async verifyIdToken(idToken: string): Promise<VerifiedAuthIdentity> {
    if (!idToken || idToken.length < 20) {
      throw new InstantBookingError(401, 'MISSING_AUTH_TOKEN', 'Valid Firebase ID token is required.');
    }
    let resp: Response;
    try {
      resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(this.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
    } catch {
      throw new InstantBookingError(
        503,
        'AUTH_SERVICE_UNAVAILABLE',
        'Unable to verify authentication token right now. Please try again.'
      );
    }
    if (!resp.ok) {
      throw new InstantBookingError(
        401,
        'INVALID_AUTH_TOKEN',
        'Authentication token could not be verified. Please sign in again.'
      );
    }
    const json = (await resp.json()) as {
      users?: {
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
      }[];
    };
    const user = json.users?.[0];
    if (!user?.localId) {
      throw new InstantBookingError(401, 'INVALID_AUTH_TOKEN', 'Unable to resolve authenticated user.');
    }
    return {
      uid: user.localId,
      email: user.email || '',
      displayName: user.displayName || '',
      emailVerified: Boolean(user.emailVerified),
    };
  }

  async getDoc<T>(relativePath: string, idToken: string): Promise<T | null> {
    let resp: Response;
    try {
      resp = await fetch(`${this.restBaseUrl}/${relativePath}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
    } catch {
      throw new InstantBookingError(
        503,
        'FIRESTORE_UNAVAILABLE',
        'Database service is temporarily unavailable. Please try again shortly.'
      );
    }
    if (resp.status === 404) return null;
    if (!resp.ok) {
      throw new InstantBookingError(
        resp.status === 403 ? 403 : 503,
        resp.status === 403 ? 'FIRESTORE_PERMISSION_DENIED' : 'FIRESTORE_READ_FAILED',
        `Unable to read required booking data (${resp.status}).`
      );
    }
    const doc = (await resp.json()) as { name?: string; fields?: Record<string, FirestoreRestValue> };
    return fromFirestoreDoc<T>(doc);
  }

  async getUserAccount(uid: string, idToken: string): Promise<UserAccount | null> {
    return this.getDoc<UserAccount>(`users/${encodeURIComponent(uid)}`, idToken);
  }

  async getCleanerProfile(cleanerId: string, idToken: string): Promise<CleanerProfile | null> {
    return this.getDoc<CleanerProfile>(`cleanerProfiles/${encodeURIComponent(cleanerId)}`, idToken);
  }

  async getProperty(propertyId: string, idToken: string): Promise<Property | null> {
    return this.getDoc<Property>(`properties/${encodeURIComponent(propertyId)}`, idToken);
  }

  async getJob(jobId: string, idToken: string): Promise<Job | null> {
    return this.getDoc<Job>(`jobs/${encodeURIComponent(jobId)}`, idToken);
  }

  async getRecurringPlan(planId: string, idToken: string): Promise<RecurringServicePlan | null> {
    return this.getDoc<RecurringServicePlan>(`recurringPlans/${encodeURIComponent(planId)}`, idToken);
  }

  /**
   * Executes a Firestore structured query and FAILS CLOSED (503) on any HTTP or
   * network error so a failed availability query is NEVER treated as an empty schedule.
   */
  async runCollectionQuery<T>(
    collectionId: string,
    filters: { field: string; value: string }[],
    idToken: string,
    maxRows = 100
  ): Promise<T[]> {
    const structuredQuery = {
      from: [{ collectionId }],
      where:
        filters.length === 1
          ? {
              fieldFilter: {
                field: { fieldPath: filters[0].field },
                op: 'EQUAL',
                value: { stringValue: filters[0].value },
              },
            }
          : {
              compositeFilter: {
                op: 'AND',
                filters: filters.map((f) => ({
                  fieldFilter: {
                    field: { fieldPath: f.field },
                    op: 'EQUAL',
                    value: { stringValue: f.value },
                  },
                })),
              },
            },
      limit: maxRows,
    };

    let resp: Response;
    try {
      resp = await fetch(`${this.restBaseUrl}:runQuery`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ structuredQuery }),
      });
    } catch {
      throw new InstantBookingError(
        503,
        'AVAILABILITY_SERVICE_UNAVAILABLE',
        'Unable to verify cleaner schedule availability right now. Please try again shortly.'
      );
    }

    if (!resp.ok) {
      throw new InstantBookingError(
        503,
        'AVAILABILITY_SERVICE_UNAVAILABLE',
        `Unable to verify cleaner schedule availability (query status ${resp.status}). Please try again shortly.`
      );
    }

    const rows = (await resp.json()) as {
      document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
    }[];
    return rows
      .filter((row) => Boolean(row.document))
      .map((row) => fromFirestoreDoc<T>(row.document!));
  }

  async listCleanerSlotsForDate(
    cleanerId: string,
    scheduledDate: string,
    idToken: string
  ): Promise<CleanerSlotReservation[]> {
    return this.runCollectionQuery<CleanerSlotReservation>(
      'cleanerSlots',
      [
        { field: 'cleanerId', value: cleanerId },
        { field: 'scheduledDate', value: scheduledDate },
      ],
      idToken
    );
  }

  async listConfirmedCleanerJobsForDate(
    cleanerId: string,
    scheduledDate: string,
    idToken: string
  ): Promise<Job[]> {
    const jobs = await this.runCollectionQuery<Job>(
      'jobs',
      [
        { field: 'assignedCleanerId', value: cleanerId },
        { field: 'scheduledDate', value: scheduledDate },
      ],
      idToken
    );
    return jobs.filter(
      (j) => j.status === 'hired' || j.status === 'on_the_way' || j.status === 'arrived'
    );
  }

  async commitWrites(
    writes: Record<string, unknown>[],
    idToken: string,
    conflictCode = 'DOUBLE_BOOKING_PREVENTED',
    conflictMessage = 'That time slot was just reserved by another booking. Please choose a different time or request manual approval.'
  ): Promise<void> {
    let resp: Response;
    try {
      resp = await fetch(`${this.restBaseUrl}:commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes }),
      });
    } catch {
      throw new InstantBookingError(
        503,
        'BOOKING_SERVICE_UNAVAILABLE',
        'Booking database is temporarily unavailable. Your existing schedule was not modified.'
      );
    }

    if (!resp.ok) {
      const errText = await resp.text();
      const upper = errText.toUpperCase();
      if (
        resp.status === 409 ||
        upper.includes('ALREADY_EXISTS') ||
        upper.includes('FAILED_PRECONDITION')
      ) {
        throw new InstantBookingError(409, conflictCode, conflictMessage);
      }
      if (resp.status === 403 || upper.includes('PERMISSION_DENIED')) {
        throw new InstantBookingError(
          403,
          'BOOKING_PERMISSION_DENIED',
          'Booking action was rejected by marketplace security rules. Verify your account role and eligibility.'
        );
      }
      throw new InstantBookingError(
        503,
        'BOOKING_COMMIT_FAILED',
        `Unable to complete atomic booking commit (${resp.status}).`
      );
    }
  }

  async commitInstantBooking(
    payload: AtomicInstantBookingCommitPayload,
    idToken: string
  ): Promise<void> {
    const writes: Record<string, unknown>[] = [];

    for (const slot of payload.slotDocs) {
      writes.push({
        update: {
          name: `${this.docRootPath}/cleanerSlots/${slot.slotId}`,
          fields: toFirestoreFields(slot.data),
        },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      });
    }

    writes.push({
      update: {
        name: `${this.docRootPath}/jobs/${payload.jobId}`,
        fields: toFirestoreFields(payload.jobDoc),
      },
      currentDocument: { exists: false },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
    });

    writes.push({
      update: {
        name: `${this.docRootPath}/jobs/${payload.jobId}/access/details`,
        fields: toFirestoreFields(payload.accessDoc),
      },
      currentDocument: { exists: false },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
    });

    for (const photo of payload.photoDocs) {
      writes.push({
        update: {
          name: `${this.docRootPath}/jobs/${payload.jobId}/photos/${photo.photoId}`,
          fields: toFirestoreFields(photo.data),
        },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      });
    }

    if (payload.recurringPlan) {
      writes.push({
        update: {
          name: `${this.docRootPath}/recurringPlans/${payload.recurringPlan.planId}`,
          fields: toFirestoreFields(payload.recurringPlan.data),
        },
        currentDocument: { exists: false },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      });
    }

    await this.commitWrites(writes, idToken);
  }

  async commitConfirmedReschedule(
    payload: AtomicRescheduleCommitPayload,
    idToken: string
  ): Promise<void> {
    const writes: Record<string, unknown>[] = [];

    // 1. Reserve all newly needed 30-min slots atomically (exists: false)
    for (const slot of payload.slotsToCreate) {
      writes.push({
        update: {
          name: `${this.docRootPath}/cleanerSlots/${slot.slotId}`,
          fields: toFirestoreFields(slot.data),
        },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      });
    }

    // 2. Release obsolete old slots atomically in the same transaction
    for (const oldSlotId of payload.slotIdsToDelete) {
      writes.push({
        delete: `${this.docRootPath}/cleanerSlots/${oldSlotId}`,
      });
    }

    // 3. Patch confirmed job with new schedule & slotReservationIds
    const patchKeys = Object.keys(payload.jobPatch);
    writes.push({
      update: {
        name: `${this.docRootPath}/jobs/${payload.jobId}`,
        fields: toFirestoreFields(payload.jobPatch),
      },
      updateMask: { fieldPaths: patchKeys },
      currentDocument: { exists: true },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    });

    // 4. Record synchronized reschedule event message on the job thread
    writes.push({
      update: {
        name: `${this.docRootPath}/jobs/${payload.jobId}/messages/${payload.rescheduleMessage.messageId}`,
        fields: toFirestoreFields(payload.rescheduleMessage.data),
      },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    });

    // 5. Write notification for assigned cleaner
    for (const notif of payload.notifications) {
      writes.push({
        update: {
          name: `${this.docRootPath}/notifications/${notif.notificationId}`,
          fields: toFirestoreFields(notif.data as unknown as Record<string, unknown>),
        },
        currentDocument: { exists: false },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      });
    }

    await this.commitWrites(
      writes,
      idToken,
      'RESCHEDULE_CONFLICT',
      'One or more slots in the rescheduled time window were just reserved. Your original appointment was preserved.'
    );
  }

  async commitRecurringOccurrence(
    payload: AtomicRecurringOccurrenceCommitPayload,
    idToken: string
  ): Promise<void> {
    const writes: Record<string, unknown>[] = [];

    for (const slot of payload.slotDocs) {
      writes.push({
        update: {
          name: `${this.docRootPath}/cleanerSlots/${slot.slotId}`,
          fields: toFirestoreFields(slot.data),
        },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      });
    }

    writes.push({
      update: {
        name: `${this.docRootPath}/jobs/${payload.jobId}`,
        fields: toFirestoreFields(payload.jobDoc),
      },
      currentDocument: { exists: false },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
    });

    writes.push({
      update: {
        name: `${this.docRootPath}/jobs/${payload.jobId}/access/details`,
        fields: toFirestoreFields(payload.accessDoc),
      },
      currentDocument: { exists: false },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
    });

    const planPatchKeys = Object.keys(payload.planPatch);
    writes.push({
      update: {
        name: `${this.docRootPath}/recurringPlans/${payload.planId}`,
        fields: toFirestoreFields(payload.planPatch),
      },
      updateMask: { fieldPaths: planPatchKeys },
      currentDocument: { exists: true },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    });

    for (const notif of payload.notifications) {
      writes.push({
        update: {
          name: `${this.docRootPath}/notifications/${notif.notificationId}`,
          fields: toFirestoreFields(notif.data as unknown as Record<string, unknown>),
        },
        currentDocument: { exists: false },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      });
    }

    await this.commitWrites(
      writes,
      idToken,
      'DUPLICATE_OCCURRENCE',
      'This recurring appointment occurrence has already been generated or conflicts with an existing booking.'
    );
  }
}
