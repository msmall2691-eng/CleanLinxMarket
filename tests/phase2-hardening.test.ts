/**
 * Automated Phase 2 Hardening Verification Test Suite (Part 1, Sections A–G)
 *
 * Run with:
 *   npx tsx --test tests/phase2-hardening.test.ts
 *
 * Covers:
 *  A. Backend security & reliability (HTTP-level via createLinxApp + unit tests):
 *     - Auth runs BEFORE semantic payload validation (invalid token + bad body -> 401)
 *     - Malformed JSON returns structured 400 application/json
 *     - Per-IP and per-user rate limiting returns 429 with Retry-After header
 *     - Express trust proxy & baseline security headers (X-Content-Type-Options, Referrer-Policy, no X-Powered-By)
 *     - Server-side propertyId ownership validation (404 / 403)
 *     - Malformed timeWindow rejected with 400 INVALID_TIME_WINDOW (never silent default)
 *     - Failed Firestore REST queries fail closed with 503 AVAILABILITY_SERVICE_UNAVAILABLE
 *  B. 30-minute slot reservations & separate cleaner travel buffers (0, 30, 60 min):
 *     - Deterministic 30-minute IDs (__s00..__s47), half-open intervals
 *     - Back-to-back half-hour appointments with 0-min buffer succeed cleanly
 *     - Partial-hour overlaps rejected 409
 *     - Travel buffers of 30 & 60 minutes enforced symmetrically in both booking orders & races
 *     - Failed reservation leaves 0 orphaned slots and never compromises existing appointment
 *  C. Property IANA timezone & DST handling:
 *     - Same-day near-midnight bookings in America/Los_Angeles vs America/New_York
 *     - Spring & fall DST transitions (2026-03-08, 2026-11-01)
 *     - Month-end & leap-year recurring boundaries
 *     - Timezone-aware acceptance expiration deadlines & Firestore Timestamp checks
 *  D. Confirmed booking rescheduling:
 *     - Atomic swap of old -> new 30-min (+ buffer) slots, audit trail, message, notification
 *     - Same-day partial shift (overlapping own old slots) succeeds without self-conflict
 *     - Failed reschedule preserves original appointment & ALL original slots intact
 *     - Simultaneous reschedule race allows strictly 1 winner & preserves loser's original booking
 *     - Direct frontend schedule bypass on hired jobs blocked in firestore.rules
 *  E. Recurring service plan hardening:
 *     - Deterministic occurrence IDs (job_{planId}_occ_000N) + atomic occurrence & plan advance
 *     - Duplicate prevention under simultaneous requests / retries (strictly 1 created)
 *     - Per-occurrence cleaner availability check: instant -> hired, manual -> pending_acceptance,
 *       unavailable -> fallback to open job + notification OR 409 when requirePreferredCleaner=true
 *  F. Automated expiration sweep:
 *     - Constant-time cron secret validation (401 on missing/wrong secret, 200 on valid)
 *     - Expires overdue pending_acceptance direct requests + releases defensive slots + notifies both
 *     - Expires overdue open-job offers while keeping job status='open' + marks bid 'expired'
 *     - Leaves unexpired requests untouched & is idempotent on repeat runs (0 duplicate notifications)
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { handleVerifiedStripeEvent, processVerifiedStripeWebhook } from '../server/stripeService.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createLinxApp } from '../server.ts';
import {
  asFirestoreTimestamp,
  executeInstantBooking,
  FirestoreRestBookingAdapter,
  InstantBookingError,
  rescheduleConfirmedBooking,
  scheduleRecurringOccurrence,
  validateInstantBookingAvailability,
  type AtomicInstantBookingCommitPayload,
  type AtomicRecurringOccurrenceCommitPayload,
  type AtomicRescheduleCommitPayload,
  type InstantBookingAdapter,
  type InstantBookingRequestPayload,
  type VerifiedAuthIdentity,
} from '../server/instantBookingService.ts';
import {
  runExpirationSweep,
  verifyCronSecret,
  type ExpirationNotificationWrite,
  type ExpirationSweepAdapter,
} from '../server/expirationService.ts';
import { SlidingWindowRateLimiter } from '../server/rateLimiter.ts';
import {
  buildRecurringOccurrenceJobId,
  buildSlotReservationPayloads,
  computeAcceptanceExpirationDate,
  computeNextOccurrenceDate,
  isTimestampExpired,
  parseTimeWindowStrict,
} from '../src/lib/slotReservation.ts';
import {
  getTodayIsoDateInTimezone,
  isValidCalendarIsoDate,
  zonedWallClockToUtcDate,
} from '../src/lib/timezone.ts';
import type {
  CleanerProfile,
  CleanerSlotReservation,
  Job,
  JobBid,
  MarketplaceNotification,
  Property,
  RecurringServicePlan,
  UserAccount,
} from '../src/types/linx.ts';

const ROOT = process.cwd();
const RULES = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const BLUEPRINT = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8'));

const TEST_NOW = new Date('2026-07-10T10:00:00.000Z'); // Friday, July 10 2026

function makeAccount(uid: string, role: UserAccount['role'], displayName = 'Alex Customer'): UserAccount {
  return {
    uid,
    displayName,
    email: `${uid}@linx.test`,
    role,
    activeView: role === 'cleaner' ? 'cleaner' : 'host',
    hostType: 'str_host',
    weeklyReminderDay: 'Sunday',
  };
}

function makeCleaner(overrides: Partial<CleanerProfile> = {}): CleanerProfile {
  return {
    uid: 'cleaner_hana',
    displayName: 'Hana Solberg',
    photoUrl: '',
    homeTown: 'Portland, ME',
    serviceTowns: ['Portland, ME', 'South Portland, ME', 'Cape Elizabeth, ME'],
    yearsExperience: 6,
    languages: ['English'],
    bringsSupplies: true,
    supplyNotes: 'Eco supplies',
    bio: 'Reliable independent cleaner.',
    references: [],
    idVerified: true,
    backgroundCheckStatus: 'verified',
    availability: {
      mon: '8:00 AM - 6:00 PM',
      tue: '8:00 AM - 6:00 PM',
      wed: '8:00 AM - 6:00 PM',
      thu: '8:00 AM - 6:00 PM',
      fri: '8:00 AM - 6:00 PM',
      sat: '9:00 AM - 4:00 PM',
      sun: 'Off',
    },
    availabilityUpdatedAt: '2026-07-01',
    completedJobsCount: 40,
    onTimeRate: 99,
    hourlyGuide: 52,
    isSoloVerified: true,
    marketplaceActive: true,
    bookingMode: 'both',
    servicesOffered: ['airbnb_turnover', 'residential', 'deep_clean', 'move_in_out'],
    minBookingHours: 2,
    travelBufferMinutes: 0,
    instantBookLeadHours: 0,
    blockedDates: [],
    ...overrides,
  };
}

function makeProperty(overrides: Partial<Property> = {}): Property {
  return {
    id: 'prop_harbor',
    hostId: 'cust_1',
    name: 'Harbor Loft',
    town: 'Portland, ME',
    streetAddress: '42 Commercial St, Portland, ME',
    gateCode: '4821#',
    accessNotes: 'Keybox on porch',
    beds: 2,
    baths: 1,
    sqft: 1100,
    propertyType: 'airbnb_str',
    icalUrl: '',
    icalConnected: false,
    lastSyncedAt: '',
    defaultCleanerId: '',
    defaultCleanerName: '',
    defaultPrice: 180,
    ianaTimezone: 'America/New_York',
    ...overrides,
  };
}

function makeInstantRequest(
  overrides: Partial<InstantBookingRequestPayload> = {}
): InstantBookingRequestPayload {
  return {
    cleanerId: 'cleaner_hana',
    propertyId: 'prop_harbor',
    propertyName: 'Harbor Loft',
    town: 'Portland, ME',
    streetAddress: '42 Commercial St, Portland, ME',
    gateCode: '4821#',
    accessNotes: 'Keybox on porch',
    beds: 2,
    baths: 1,
    sqft: 1100,
    cleanType: 'turnover',
    scheduledDate: '2026-07-13', // Monday
    timeWindow: '10:00 AM - 12:00 PM',
    urgency: 'standard',
    postedPrice: 185,
    ...overrides,
  };
}

/**
 * Full-featured in-memory atomic adapter mirroring Firestore preconditions (exists: false),
 * property ownership checks, rescheduling, recurring plans, notifications, and fault injection.
 */
class FullInMemoryBookingAdapter implements InstantBookingAdapter {
  tokens = new Map<string, VerifiedAuthIdentity>();
  accounts = new Map<string, UserAccount>();
  cleaners = new Map<string, CleanerProfile>();
  properties = new Map<string, Property>();
  jobs = new Map<string, Job>();
  slots = new Map<string, CleanerSlotReservation>();
  recurringPlans = new Map<string, RecurringServicePlan>();
  messages = new Map<string, Record<string, unknown>[]>();
  notifications = new Map<string, MarketplaceNotification>();

  failNextCommitWith: Error | null = null;
  failNextAvailabilityQuery = false;

  async verifyIdToken(idToken: string): Promise<VerifiedAuthIdentity> {
    const id = this.tokens.get(idToken);
    if (!id) {
      throw new InstantBookingError(401, 'INVALID_AUTH_TOKEN', 'Invalid Firebase ID token.');
    }
    return id;
  }

  async getUserAccount(uid: string): Promise<UserAccount | null> {
    return this.accounts.get(uid) || null;
  }

  async getCleanerProfile(cleanerId: string): Promise<CleanerProfile | null> {
    return this.cleaners.get(cleanerId) || null;
  }

  async getProperty(propertyId: string): Promise<Property | null> {
    return this.properties.get(propertyId) || null;
  }

  async getJob(jobId: string): Promise<Job | null> {
    return this.jobs.get(jobId) || null;
  }

  async getRecurringPlan(planId: string): Promise<RecurringServicePlan | null> {
    return this.recurringPlans.get(planId) || null;
  }

  async listCleanerSlotsForDate(
    cleanerId: string,
    scheduledDate: string
  ): Promise<CleanerSlotReservation[]> {
    if (this.failNextAvailabilityQuery) {
      this.failNextAvailabilityQuery = false;
      throw new InstantBookingError(
        503,
        'AVAILABILITY_SERVICE_UNAVAILABLE',
        'Schedule availability service temporarily unavailable.'
      );
    }
    return Array.from(this.slots.values()).filter(
      (s) => s.cleanerId === cleanerId && s.scheduledDate === scheduledDate
    );
  }

  async listConfirmedCleanerJobsForDate(cleanerId: string, scheduledDate: string): Promise<Job[]> {
    return Array.from(this.jobs.values()).filter(
      (j) =>
        j.assignedCleanerId === cleanerId &&
        j.scheduledDate === scheduledDate &&
        ['hired', 'on_the_way', 'arrived'].includes(j.status)
    );
  }

  async commitInstantBooking(payload: AtomicInstantBookingCommitPayload): Promise<void> {
    if (this.failNextCommitWith) {
      const err = this.failNextCommitWith;
      this.failNextCommitWith = null;
      throw err;
    }
    // Atomic precondition check: all slots + job must not exist
    if (this.jobs.has(payload.jobId)) {
      throw new InstantBookingError(409, 'JOB_ALREADY_EXISTS', 'Job already exists.');
    }
    for (const s of payload.slotDocs) {
      if (this.slots.has(s.slotId)) {
        throw new InstantBookingError(
          409,
          'SLOT_CONFLICT',
          'That time slot was just reserved by another booking.'
        );
      }
    }
    // Apply atomically
    this.jobs.set(payload.jobId, { id: payload.jobId, ...(payload.jobDoc as Omit<Job, 'id'>) });
    for (const s of payload.slotDocs) {
      this.slots.set(s.slotId, { ...(s.data as unknown as CleanerSlotReservation) });
    }
    if (payload.recurringPlan) {
      this.recurringPlans.set(payload.recurringPlan.planId, {
        id: payload.recurringPlan.planId,
        ...(payload.recurringPlan.data as unknown as Omit<RecurringServicePlan, 'id'>),
      });
    }
  }

  async commitConfirmedReschedule(payload: AtomicRescheduleCommitPayload): Promise<void> {
    if (this.failNextCommitWith) {
      const err = this.failNextCommitWith;
      this.failNextCommitWith = null;
      throw err;
    }
    const existingJob = this.jobs.get(payload.jobId);
    if (!existingJob) {
      throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
    }
    // Precondition check: every new slot to create must NOT already exist
    for (const s of payload.slotsToCreate) {
      if (this.slots.has(s.slotId)) {
        throw new InstantBookingError(
          409,
          'SLOT_CONFLICT',
          'Target reschedule slot was reserved concurrently.'
        );
      }
    }
    // Apply all mutations atomically (all-or-nothing)
    for (const oldId of payload.slotIdsToDelete) {
      this.slots.delete(oldId);
    }
    for (const s of payload.slotsToCreate) {
      this.slots.set(s.slotId, { ...(s.data as unknown as CleanerSlotReservation) });
    }
    this.jobs.set(payload.jobId, { ...existingJob, ...(payload.jobPatch as Partial<Job>) });
    const list = this.messages.get(payload.jobId) || [];
    list.push({ id: payload.rescheduleMessage.messageId, ...payload.rescheduleMessage.data });
    this.messages.set(payload.jobId, list);
    for (const n of payload.notifications) {
      this.notifications.set(n.notificationId, { id: n.notificationId, ...n.data });
    }
  }

  async commitRecurringOccurrence(payload: AtomicRecurringOccurrenceCommitPayload): Promise<void> {
    if (this.failNextCommitWith) {
      const err = this.failNextCommitWith;
      this.failNextCommitWith = null;
      throw err;
    }
    if (this.jobs.has(payload.jobId)) {
      throw new InstantBookingError(
        409,
        'DUPLICATE_OCCURRENCE',
        'This recurring occurrence has already been generated.'
      );
    }
    for (const s of payload.slotDocs) {
      if (this.slots.has(s.slotId)) {
        throw new InstantBookingError(
          409,
          'SLOT_CONFLICT',
          'Slot conflict during recurring occurrence creation.'
        );
      }
    }
    const plan = this.recurringPlans.get(payload.planId);
    if (!plan) {
      throw new InstantBookingError(404, 'PLAN_NOT_FOUND', 'Recurring plan not found.');
    }
    this.jobs.set(payload.jobId, { id: payload.jobId, ...(payload.jobDoc as Omit<Job, 'id'>) });
    for (const s of payload.slotDocs) {
      this.slots.set(s.slotId, { ...(s.data as unknown as CleanerSlotReservation) });
    }
    this.recurringPlans.set(payload.planId, {
      ...plan,
      ...(payload.planPatch as Partial<RecurringServicePlan>),
    });
    for (const n of payload.notifications) {
      this.notifications.set(n.notificationId, { id: n.notificationId, ...n.data });
    }
  }
}

class InMemoryExpirationAdapter implements ExpirationSweepAdapter {
  jobs = new Map<string, Job>();
  bids = new Map<string, JobBid>();
  slots = new Map<string, CleanerSlotReservation>();
  notifications = new Map<string, MarketplaceNotification>();

  async listPendingAcceptanceJobs(scopeUid?: string): Promise<Job[]> {
    return Array.from(this.jobs.values()).filter(
      (j) =>
        j.status === 'pending_acceptance' &&
        (!scopeUid || j.hostId === scopeUid || j.invitedCleanerId === scopeUid)
    );
  }

  async listOpenJobsWithActiveOffer(scopeUid?: string): Promise<Job[]> {
    return Array.from(this.jobs.values()).filter(
      (j) =>
        j.status === 'open' &&
        Boolean(j.invitedCleanerId) &&
        (!scopeUid || j.hostId === scopeUid || j.invitedCleanerId === scopeUid)
    );
  }

  async expireDirectRequest(params: {
    job: Job;
    expiredAt: string;
    slotIdsToRelease: string[];
    notifications: ExpirationNotificationWrite[];
  }): Promise<'expired' | 'already_processed'> {
    const latest = this.jobs.get(params.job.id);
    if (!latest || latest.status !== 'pending_acceptance') {
      return 'already_processed';
    }
    this.jobs.set(params.job.id, {
      ...latest,
      status: 'expired',
      expiredAt: params.expiredAt,
    });
    for (const slotId of params.slotIdsToRelease) {
      this.slots.delete(slotId);
    }
    for (const n of params.notifications) {
      this.notifications.set(n.notificationId, { id: n.notificationId, ...n.data });
    }
    return 'expired';
  }

  async expireOpenJobOffer(params: {
    job: Job;
    bidId: string;
    notifications: ExpirationNotificationWrite[];
  }): Promise<'expired' | 'already_processed'> {
    const latest = this.jobs.get(params.job.id);
    if (!latest || latest.status !== 'open' || !latest.invitedCleanerId) {
      return 'already_processed';
    }
    this.jobs.set(params.job.id, {
      ...latest,
      invitedCleanerId: '',
      selectedBidId: '',
      acceptanceExpiresAt: '',
      acceptanceExpiresAtTimestamp: undefined,
    });
    if (params.bidId && this.bids.has(params.bidId)) {
      const b = this.bids.get(params.bidId)!;
      this.bids.set(params.bidId, { ...b, status: 'expired' });
    }
    for (const n of params.notifications) {
      this.notifications.set(n.notificationId, { id: n.notificationId, ...n.data });
    }
    return 'expired';
  }
}

function seedAdapter(): FullInMemoryBookingAdapter {
  const adapter = new FullInMemoryBookingAdapter();
  adapter.tokens.set('tok_cust_1', {
    uid: 'cust_1',
    email: 'cust_1@linx.test',
    displayName: 'Alex Customer',
    emailVerified: true,
  });
  adapter.tokens.set('tok_cust_2', {
    uid: 'cust_2',
    email: 'cust_2@linx.test',
    displayName: 'Jamie Customer',
    emailVerified: true,
  });
  adapter.tokens.set('tok_cleaner', {
    uid: 'cleaner_hana',
    email: 'hana@linx.test',
    displayName: 'Hana Solberg',
    emailVerified: true,
  });
  adapter.accounts.set('cust_1', makeAccount('cust_1', 'customer', 'Alex Customer'));
  adapter.accounts.set('cust_2', makeAccount('cust_2', 'customer', 'Jamie Customer'));
  adapter.accounts.set('cleaner_hana', makeAccount('cleaner_hana', 'cleaner', 'Hana Solberg'));
  adapter.cleaners.set('cleaner_hana', makeCleaner());
  adapter.properties.set('prop_harbor', makeProperty({ id: 'prop_harbor', hostId: 'cust_1' }));
  adapter.properties.set(
    'prop_other',
    makeProperty({ id: 'prop_other', hostId: 'cust_2', name: 'Other Villa' })
  );
  return adapter;
}

// ---------------------------------------------------------------------------
// A. Backend security and reliability
// ---------------------------------------------------------------------------
describe('A. Backend security & reliability (HTTP + fail-closed + ownership)', () => {
  test('Express app sets trust proxy, security headers, auth-before-validation, structured JSON errors, and per-IP/per-user rate limiting', async () => {
    const adapter = seedAdapter();
    const expAdapter = new InMemoryExpirationAdapter();
    const app = createLinxApp({
      bookingAdapter: adapter,
      createExpirationAdapter: () => expAdapter,
      cronSecret: 'super-secret-cron-token-123456',
      rateLimits: {
        validateIpMax: 4,
        validateUserMax: 2,
        mutateIpMax: 3,
        mutateUserMax: 2,
        windowMs: 60_000,
      },
    });

    assert.equal(app.get('trust proxy'), 1);
    assert.equal(app.get('x-powered-by'), false);

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;

      // 1. Baseline security headers on /api/health
      const healthRes = await fetch(`${base}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
      assert.equal(healthRes.headers.get('x-powered-by'), null);
      assert.equal(healthRes.headers.get('x-frame-options'), null); // Preserves iframe compatibility

      // 2. Malformed JSON -> 400 application/json with INVALID_JSON (never unhandled SyntaxError/HTML)
      const badJsonRes = await fetch(`${base}/api/bookings/instant`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_cust_1',
        },
        body: '{bad json',
      });
      assert.equal(badJsonRes.status, 400);
      assert.match(badJsonRes.headers.get('content-type') || '', /application\/json/);
      const badJsonBody = (await badJsonRes.json()) as { code: string; error: string };
      assert.equal(badJsonBody.code, 'INVALID_JSON');

      // 3. Auth runs BEFORE semantic payload validation: invalid token + empty/invalid body -> 401 (NOT 400)
      const invalidAuthRes = await fetch(`${base}/api/bookings/validate-instant`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer bad_token_xyz',
          'X-Forwarded-For': '203.0.113.10',
        },
        body: JSON.stringify({ cleanerId: '', scheduledDate: 'not-a-date', timeWindow: 'garbage' }),
      });
      assert.equal(invalidAuthRes.status, 401);
      const invalidAuthBody = (await invalidAuthRes.json()) as { code: string };
      assert.equal(invalidAuthBody.code, 'INVALID_AUTH_TOKEN');

      // 4. Missing Bearer token -> 401
      const noAuthRes = await fetch(`${base}/api/bookings/instant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.11' },
        body: JSON.stringify({}),
      });
      assert.equal(noAuthRes.status, 401);

      // 5. Per-user rate limit on validate-instant (max 2 per user)
      for (let i = 0; i < 2; i++) {
        const r = await fetch(`${base}/api/bookings/validate-instant`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok_cust_1',
            'X-Forwarded-For': `203.0.113.${20 + i}`,
          },
          body: JSON.stringify({
            cleanerId: 'cleaner_hana',
            town: 'Portland, ME',
            scheduledDate: '2026-07-13',
            timeWindow: '10:00 AM - 12:00 PM',
            cleanType: 'turnover',
            beds: 2,
            baths: 1,
            sqft: 1100,
          }),
        });
        assert.notEqual(r.status, 429);
      }
      const userLimitedRes = await fetch(`${base}/api/bookings/validate-instant`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_cust_1',
          'X-Forwarded-For': '203.0.113.99',
        },
        body: JSON.stringify({ cleanerId: 'cleaner_hana' }),
      });
      assert.equal(userLimitedRes.status, 429);
      assert.ok(Number(userLimitedRes.headers.get('retry-after')) >= 1);
      const limitedBody = (await userLimitedRes.json()) as { code: string };
      assert.equal(limitedBody.code, 'RATE_LIMIT_EXCEEDED');

      // 6. Per-IP rate limit on mutate endpoint (max 3 per IP even with different tokens)
      for (let i = 0; i < 3; i++) {
        const r = await fetch(`${base}/api/bookings/instant`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer bad_tok_${i}`,
            'X-Forwarded-For': '198.51.100.77',
          },
          body: JSON.stringify({}),
        });
        assert.equal(r.status, 401);
      }
      const ipLimitedRes = await fetch(`${base}/api/bookings/instant`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_cust_2',
          'X-Forwarded-For': '198.51.100.77',
        },
        body: JSON.stringify({}),
      });
      assert.equal(ipLimitedRes.status, 429);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('Server-side property ownership validation blocks foreign or non-existent propertyId', async () => {
    const adapter = seedAdapter();

    // Foreign propertyId owned by cust_2 -> 403 PROPERTY_ACCESS_DENIED
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ propertyId: 'prop_other' }),
          'tok_cust_1',
          adapter,
          TEST_NOW
        ),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 403 &&
        err.code === 'PROPERTY_ACCESS_DENIED'
    );

    // Non-existent propertyId -> 404 PROPERTY_NOT_FOUND
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ propertyId: 'prop_does_not_exist' }),
          'tok_cust_1',
          adapter,
          TEST_NOW
        ),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 404 &&
        err.code === 'PROPERTY_NOT_FOUND'
    );

    // Also enforced on validate-instant
    await assert.rejects(
      () =>
        validateInstantBookingAvailability(
          makeInstantRequest({ propertyId: 'prop_other' }),
          'tok_cust_1',
          adapter,
          TEST_NOW
        ),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 403 &&
        err.code === 'PROPERTY_ACCESS_DENIED'
    );
  });

  test('Malformed timeWindow values are rejected with 400 INVALID_TIME_WINDOW (never silent default)', async () => {
    const malformed = ['', 'morning', '10:00 AM', '2:00 PM - 10:00 AM', '25:00 - 26:00', '10:00 AM - 10:00 AM', 'foo - bar'];
    for (const tw of malformed) {
      assert.equal(parseTimeWindowStrict(tw), null, `Expected "${tw}" to be rejected`);
    }

    const adapter = seedAdapter();
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ timeWindow: 'sometime in the morning' }),
          'tok_cust_1',
          adapter,
          TEST_NOW
        ),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 400 &&
        err.code === 'INVALID_TIME_WINDOW'
    );
  });

  test('FirestoreRestBookingAdapter fails closed with 503 AVAILABILITY_SERVICE_UNAVAILABLE on HTTP/network error', async () => {
    const restAdapter = new FirestoreRestBookingAdapter({
      projectId: 'test-proj',
      databaseId: 'test-db',
      apiKey: 'test-key',
    });

    const originalFetch = globalThis.fetch;
    try {
      // Simulate Firestore 500 error
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ error: { message: 'INTERNAL' } }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch;

      await assert.rejects(
        () => restAdapter.listCleanerSlotsForDate('cleaner_hana', '2026-07-13', 'tok'),
        (err: unknown) =>
          err instanceof InstantBookingError &&
          err.statusCode === 503 &&
          err.code === 'AVAILABILITY_SERVICE_UNAVAILABLE'
      );

      // Simulate network failure
      globalThis.fetch = (async () => {
        throw new Error('ECONNRESET');
      }) as typeof fetch;

      await assert.rejects(
        () => restAdapter.listConfirmedCleanerJobsForDate('cleaner_hana', '2026-07-13', 'tok'),
        (err: unknown) =>
          err instanceof InstantBookingError &&
          err.statusCode === 503 &&
          err.code === 'AVAILABILITY_SERVICE_UNAVAILABLE'
      );
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Also verify executeInstantBooking propagates 503 and NEVER proceeds as an empty schedule
    const adapter = seedAdapter();
    adapter.failNextAvailabilityQuery = true;
    await assert.rejects(
      () => executeInstantBooking(makeInstantRequest(), 'tok_cust_1', adapter, TEST_NOW),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 503 &&
        err.code === 'AVAILABILITY_SERVICE_UNAVAILABLE'
    );
    assert.equal(adapter.jobs.size, 0);
    assert.equal(adapter.slots.size, 0);
  });

  test('SlidingWindowRateLimiter resets after window expires', () => {
    const limiter = new SlidingWindowRateLimiter({ maxRequests: 2, windowMs: 1000 });
    assert.equal(limiter.check('ip:1', 1000).allowed, true);
    assert.equal(limiter.check('ip:1', 1100).allowed, true);
    const blocked = limiter.check('ip:1', 1200);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSeconds, 1);
    assert.equal(limiter.check('ip:1', 2100).allowed, true);
  });
});

// ---------------------------------------------------------------------------
// B. 30-minute slot reservations & separate cleaner travel buffers
// ---------------------------------------------------------------------------
describe('B. 30-minute slot reservations & travel buffers (0, 30, 60 min)', () => {
  test('Deterministic 30-minute IDs with half-open intervals allow exact back-to-back half-hour bookings (0-min buffer)', async () => {
    const built1 = buildSlotReservationPayloads({
      cleanerId: 'cleaner_hana',
      hostId: 'cust_1',
      jobId: 'job_1',
      scheduledDate: '2026-07-13',
      timeWindow: '10:00 AM - 11:30 AM',
      travelBufferMinutes: 0,
      strict: true,
    });
    assert.deepEqual(built1.slotIds, [
      'cleaner_hana__2026-07-13__s20',
      'cleaner_hana__2026-07-13__s21',
      'cleaner_hana__2026-07-13__s22',
    ]);
    assert.equal(built1.slots[0].slotType, 'appointment');
    assert.equal(built1.slots[0].slotBucket, 20);
    assert.equal(built1.slots[0].hourBucket, 10);

    const adapter = seedAdapter();
    adapter.cleaners.set('cleaner_hana', makeCleaner({ minBookingHours: 1 }));
    const res1 = await executeInstantBooking(
      makeInstantRequest({ timeWindow: '10:00 AM - 11:30 AM' }),
      'tok_cust_1',
      adapter,
      TEST_NOW
    );
    const res2 = await executeInstantBooking(
      makeInstantRequest({ propertyId: 'prop_other', timeWindow: '11:30 AM - 1:30 PM' }),
      'tok_cust_2',
      adapter,
      TEST_NOW
    );
    assert.equal(res1.status, 'hired');
    assert.equal(res2.status, 'hired');
    assert.equal(res1.slotReservationIds.length, 3);
    assert.equal(res2.slotReservationIds.length, 4);

    // Partial overlap (12:15 PM - 2:15 PM) MUST be rejected with 409
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ timeWindow: '12:15 PM - 2:15 PM' }),
          'tok_cust_1',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.statusCode === 409
    );
  });

  test('30-minute travel buffer enforces separation in BOTH booking orders and under concurrent races', async () => {
    // Order 1: Early then late
    const adapter1 = seedAdapter();
    adapter1.cleaners.set('cleaner_hana', makeCleaner({ travelBufferMinutes: 30, minBookingHours: 1 }));

    const r1 = await executeInstantBooking(
      makeInstantRequest({ timeWindow: '10:00 AM - 11:30 AM' }),
      'tok_cust_1',
      adapter1,
      TEST_NOW
    );
    // 3 appointment slots (s20,s21,s22) + 1 trailing buffer slot (s23 = 11:30-12:00)
    assert.deepEqual(r1.slotReservationIds, [
      'cleaner_hana__2026-07-13__s20',
      'cleaner_hana__2026-07-13__s21',
      'cleaner_hana__2026-07-13__s22',
      'cleaner_hana__2026-07-13__s23',
    ]);
    assert.equal(adapter1.slots.get('cleaner_hana__2026-07-13__s23')?.slotType, 'buffer');

    // Back-to-back 11:30 AM - 1:30 PM violates 30-min travel buffer -> 409
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ propertyId: 'prop_other', timeWindow: '11:30 AM - 1:30 PM' }),
          'tok_cust_2',
          adapter1,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.statusCode === 409
    );

    // Starting at 12:00 PM (exactly 30-min gap) succeeds!
    const r2 = await executeInstantBooking(
      makeInstantRequest({ propertyId: 'prop_other', timeWindow: '12:00 PM - 2:00 PM' }),
      'tok_cust_2',
      adapter1,
      TEST_NOW
    );
    assert.equal(r2.status, 'hired');

    // Order 2: Late booked FIRST (12:00 PM - 2:00 PM), then early (10:30 AM - 12:00 PM) MUST be blocked (its trailing buffer hits s24!)
    const adapter2 = seedAdapter();
    adapter2.cleaners.set('cleaner_hana', makeCleaner({ travelBufferMinutes: 30, minBookingHours: 1 }));

    await executeInstantBooking(
      makeInstantRequest({ timeWindow: '12:00 PM - 2:00 PM' }),
      'tok_cust_1',
      adapter2,
      TEST_NOW
    );
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ propertyId: 'prop_other', timeWindow: '10:30 AM - 12:00 PM' }),
          'tok_cust_2',
          adapter2,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.statusCode === 409
    );
    // Early ending at 11:30 AM (30-min gap before 12:00 PM) succeeds!
    const rEarly = await executeInstantBooking(
      makeInstantRequest({ propertyId: 'prop_other', timeWindow: '9:30 AM - 11:30 AM' }),
      'tok_cust_2',
      adapter2,
      TEST_NOW
    );
    assert.equal(rEarly.status, 'hired');

    // Concurrent race across travel buffer boundary (10:00-11:30 vs 11:30-1:30) -> strictly 1 winner
    const adapterRace = seedAdapter();
    adapterRace.cleaners.set('cleaner_hana', makeCleaner({ travelBufferMinutes: 30, minBookingHours: 1 }));
    const results = await Promise.allSettled([
      executeInstantBooking(
        makeInstantRequest({ timeWindow: '10:00 AM - 11:30 AM' }),
        'tok_cust_1',
        adapterRace,
        TEST_NOW
      ),
      executeInstantBooking(
        makeInstantRequest({ propertyId: 'prop_other', timeWindow: '11:30 AM - 1:30 PM' }),
        'tok_cust_2',
        adapterRace,
        TEST_NOW
      ),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
  });

  test('60-minute travel buffer blocks 30-min gap and allows 60-min gap; failed commit leaves 0 orphans', async () => {
    const adapter = seedAdapter();
    adapter.cleaners.set('cleaner_hana', makeCleaner({ travelBufferMinutes: 60, minBookingHours: 1 }));

    const first = await executeInstantBooking(
      makeInstantRequest({ timeWindow: '10:00 AM - 11:30 AM' }),
      'tok_cust_1',
      adapter,
      TEST_NOW
    );
    // s20, s21, s22 (appt) + s23, s24 (60-min buffer = 2 buckets)
    assert.equal(first.slotReservationIds.length, 5);
    const slotSnapshotBeforeFailure = Array.from(adapter.slots.keys()).sort();

    // 12:00 PM - 2:00 PM (30-min gap) blocked
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ propertyId: 'prop_other', timeWindow: '12:00 PM - 2:00 PM' }),
          'tok_cust_2',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.statusCode === 409
    );

    // Simulated mid-commit failure on valid 12:30 PM - 2:30 PM leaves 0 orphans & preserves first booking
    adapter.failNextCommitWith = new InstantBookingError(500, 'SIMULATED_COMMIT_FAIL', 'Transient error');
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ propertyId: 'prop_other', timeWindow: '12:30 PM - 2:30 PM' }),
          'tok_cust_2',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'SIMULATED_COMMIT_FAIL'
    );
    assert.deepEqual(Array.from(adapter.slots.keys()).sort(), slotSnapshotBeforeFailure);
    assert.equal(adapter.jobs.size, 1);

    // Retry succeeds cleanly at 12:30 PM (60-min gap)
    const second = await executeInstantBooking(
      makeInstantRequest({ propertyId: 'prop_other', timeWindow: '12:30 PM - 2:30 PM' }),
      'tok_cust_2',
      adapter,
      TEST_NOW
    );
    assert.equal(second.status, 'hired');
  });
});

// ---------------------------------------------------------------------------
// C. Time-zone and DST handling
// ---------------------------------------------------------------------------
describe('C. Property IANA timezone & DST handling', () => {
  test('Same-day booking near UTC midnight uses property IANA timezone (America/Los_Angeles vs America/New_York)', async () => {
    // 2026-06-16T01:30:00Z = June 15 9:30 PM EDT (New York) = June 15 6:30 PM PDT (Los Angeles)
    const nearMidnightUtc = new Date('2026-06-16T01:30:00.000Z');
    assert.equal(getTodayIsoDateInTimezone(nearMidnightUtc, 'America/New_York'), '2026-06-15');
    assert.equal(getTodayIsoDateInTimezone(nearMidnightUtc, 'America/Los_Angeles'), '2026-06-15');

    // In LA it is 6:30 PM on June 15 -> a 7:00 PM - 9:00 PM same-day booking on June 15 is STILL in the future!
    const adapter = seedAdapter();
    adapter.properties.set(
      'prop_la',
      makeProperty({
        id: 'prop_la',
        hostId: 'cust_1',
        town: 'Portland, ME',
        ianaTimezone: 'America/Los_Angeles',
      })
    );
    adapter.cleaners.set(
      'cleaner_hana',
      makeCleaner({
        availability: {
          mon: '8:00 AM - 10:00 PM',
          tue: '8:00 AM - 10:00 PM',
          wed: '8:00 AM - 10:00 PM',
          thu: '8:00 AM - 10:00 PM',
          fri: '8:00 AM - 10:00 PM',
          sat: '8:00 AM - 10:00 PM',
          sun: '8:00 AM - 10:00 PM',
        },
      })
    );

    const laRes = await executeInstantBooking(
      makeInstantRequest({
        propertyId: 'prop_la',
        scheduledDate: '2026-06-15',
        timeWindow: '7:00 PM - 9:00 PM',
      }),
      'tok_cust_1',
      adapter,
      nearMidnightUtc
    );
    assert.equal(laRes.status, 'hired');
    assert.equal(laRes.ianaTimezone, 'America/Los_Angeles');

    // In New York it is ALREADY 9:30 PM on June 15 -> same 7:00 PM - 9:00 PM window MUST be rejected as past!
    const nyAdapter = seedAdapter();
    nyAdapter.cleaners.set(
      'cleaner_hana',
      makeCleaner({
        availability: {
          mon: '8:00 AM - 10:00 PM',
          tue: '8:00 AM - 10:00 PM',
          wed: '8:00 AM - 10:00 PM',
          thu: '8:00 AM - 10:00 PM',
          fri: '8:00 AM - 10:00 PM',
          sat: '8:00 AM - 10:00 PM',
          sun: '8:00 AM - 10:00 PM',
        },
      })
    );
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({
            propertyId: 'prop_harbor', // America/New_York
            scheduledDate: '2026-06-15',
            timeWindow: '7:00 PM - 9:00 PM',
          }),
          'tok_cust_1',
          nyAdapter,
          nearMidnightUtc
        ),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 400 &&
        err.code === 'INVALID_OR_PAST_DATE'
    );
  });

  test('DST spring-forward (2026-03-08) and fall-back (2026-11-01) compute exact UTC wall-clock equivalents', () => {
    // Spring forward: 2026-03-08 23:59 EDT (UTC-4) === 2026-03-09T03:59:00.000Z
    const springEnd = zonedWallClockToUtcDate('2026-03-08', 23, 59, 'America/New_York');
    assert.ok(springEnd);
    assert.equal(springEnd.toISOString(), '2026-03-09T03:59:00.000Z');

    // Fall back: 2026-11-01 23:59 EST (UTC-5) === 2026-11-02T04:59:00.000Z
    const fallEnd = zonedWallClockToUtcDate('2026-11-01', 23, 59, 'America/New_York');
    assert.ok(fallEnd);
    assert.equal(fallEnd.toISOString(), '2026-11-02T04:59:00.000Z');

    // Expiration deadline on same day caps at property's local 23:59 (different UTC instants for NY vs LA!)
    const baseNow = new Date('2026-03-08T15:00:00.000Z');
    const nyExp = computeAcceptanceExpirationDate('2026-03-08', 24, baseNow, 'America/New_York');
    const laExp = computeAcceptanceExpirationDate('2026-03-08', 24, baseNow, 'America/Los_Angeles');
    assert.equal(nyExp.toISOString(), '2026-03-09T03:59:00.000Z');
    assert.equal(laExp.toISOString(), '2026-03-09T06:59:00.000Z');
    assert.equal(laExp.getTime() - nyExp.getTime(), 3 * 3600 * 1000);
  });

  test('Calendar date validation and recurring boundaries handle month-end and leap years accurately', () => {
    assert.equal(isValidCalendarIsoDate('2026-02-28'), true);
    assert.equal(isValidCalendarIsoDate('2026-02-29'), false);
    assert.equal(isValidCalendarIsoDate('2028-02-29'), true); // Leap year
    assert.equal(isValidCalendarIsoDate('2026-04-31'), false);

    assert.equal(computeNextOccurrenceDate('2026-01-31', 'monthly'), '2026-02-28');
    assert.equal(computeNextOccurrenceDate('2028-01-31', 'monthly'), '2028-02-29');
    assert.equal(computeNextOccurrenceDate('2026-12-28', 'weekly'), '2027-01-04');
  });
});

// ---------------------------------------------------------------------------
// D. Confirmed booking rescheduling
// ---------------------------------------------------------------------------
describe('D. Confirmed booking rescheduling', () => {
  test('Successful reschedule atomically releases old slots, reserves new slots, updates audit fields, logs message, and notifies cleaner', async () => {
    const adapter = seedAdapter();
    adapter.cleaners.set('cleaner_hana', makeCleaner({ travelBufferMinutes: 30 }));

    const booking = await executeInstantBooking(
      makeInstantRequest({ scheduledDate: '2026-07-13', timeWindow: '10:00 AM - 12:00 PM' }),
      'tok_cust_1',
      adapter,
      TEST_NOW
    );
    const oldSlots = [...booking.slotReservationIds];
    assert.equal(oldSlots.length, 5); // 4 appt + 1 buffer

    const resched = await rescheduleConfirmedBooking(
      {
        jobId: booking.jobId,
        scheduledDate: '2026-07-14', // Tuesday
        timeWindow: '1:00 PM - 3:00 PM',
      },
      'tok_cust_1',
      adapter,
      TEST_NOW
    );

    assert.equal(resched.scheduledDate, '2026-07-14');
    assert.equal(resched.timeWindow, '1:00 PM - 3:00 PM');
    assert.equal(resched.rescheduleCount, 1);
    assert.deepEqual(resched.releasedSlotIds.sort(), oldSlots.sort());

    // Old slots are completely freed; new slots exist
    for (const oldId of oldSlots) {
      assert.equal(adapter.slots.has(oldId), false, `Old slot ${oldId} must be released`);
    }
    for (const newId of resched.slotReservationIds) {
      assert.equal(adapter.slots.has(newId), true, `New slot ${newId} must be reserved`);
    }

    // Job audit trail, message, and cleaner notification recorded
    const updatedJob = adapter.jobs.get(booking.jobId)!;
    assert.equal(updatedJob.rescheduleCount, 1);
    assert.ok(updatedJob.rescheduledAt);
    assert.match(updatedJob.lastRescheduleSummary || '', /2026-07-13.*2026-07-14/);
    assert.equal((adapter.messages.get(booking.jobId) || []).length, 1);
    const notif = Array.from(adapter.notifications.values()).find(
      (n) => n.type === 'booking_rescheduled' && n.recipientUid === 'cleaner_hana'
    );
    assert.ok(notif, 'Cleaner must receive a booking_rescheduled notification');
  });

  test('Same-day partial shift (overlapping own existing slots) succeeds cleanly without self-conflict', async () => {
    const adapter = seedAdapter();
    const booking = await executeInstantBooking(
      makeInstantRequest({ scheduledDate: '2026-07-13', timeWindow: '10:00 AM - 12:00 PM' }),
      'tok_cust_1',
      adapter,
      TEST_NOW
    );
    // Shift by +30 min on same day: 10:00-12:00 (s20..s23) -> 10:30-12:30 (s21..s24)
    const resched = await rescheduleConfirmedBooking(
      {
        jobId: booking.jobId,
        scheduledDate: '2026-07-13',
        timeWindow: '10:30 AM - 12:30 PM',
      },
      'tok_cust_1',
      adapter,
      TEST_NOW
    );

    assert.deepEqual(resched.releasedSlotIds, ['cleaner_hana__2026-07-13__s20']);
    assert.deepEqual(resched.slotReservationIds, [
      'cleaner_hana__2026-07-13__s21',
      'cleaner_hana__2026-07-13__s22',
      'cleaner_hana__2026-07-13__s23',
      'cleaner_hana__2026-07-13__s24',
    ]);
    assert.equal(adapter.slots.has('cleaner_hana__2026-07-13__s20'), false);
    assert.equal(adapter.slots.has('cleaner_hana__2026-07-13__s24'), true);
  });

  test('Failed reschedule (conflict or mid-commit error) preserves original appointment and ALL original slots intact', async () => {
    const adapter = seedAdapter();
    const bookingA = await executeInstantBooking(
      makeInstantRequest({ scheduledDate: '2026-07-13', timeWindow: '10:00 AM - 12:00 PM' }),
      'tok_cust_1',
      adapter,
      TEST_NOW
    );
    await executeInstantBooking(
      makeInstantRequest({
        propertyId: 'prop_other',
        scheduledDate: '2026-07-14',
        timeWindow: '1:00 PM - 3:00 PM',
      }),
      'tok_cust_2',
      adapter,
      TEST_NOW
    );

    const slotsBefore = Array.from(adapter.slots.keys()).sort();

    // Conflict on target date -> 409; bookingA untouched
    await assert.rejects(
      () =>
        rescheduleConfirmedBooking(
          {
            jobId: bookingA.jobId,
            scheduledDate: '2026-07-14',
            timeWindow: '2:00 PM - 4:00 PM',
          },
          'tok_cust_1',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.statusCode === 409
    );

    assert.equal(adapter.jobs.get(bookingA.jobId)?.scheduledDate, '2026-07-13');
    assert.equal(adapter.jobs.get(bookingA.jobId)?.timeWindow, '10:00 AM - 12:00 PM');
    assert.deepEqual(Array.from(adapter.slots.keys()).sort(), slotsBefore);

    // Mid-commit failure on an otherwise open date -> bookingA and all original slots remain intact
    adapter.failNextCommitWith = new InstantBookingError(500, 'COMMIT_ABORTED', 'Simulated DB error');
    await assert.rejects(
      () =>
        rescheduleConfirmedBooking(
          {
            jobId: bookingA.jobId,
            scheduledDate: '2026-07-15',
            timeWindow: '10:00 AM - 12:00 PM',
          },
          'tok_cust_1',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'COMMIT_ABORTED'
    );
    assert.equal(adapter.jobs.get(bookingA.jobId)?.scheduledDate, '2026-07-13');
    assert.deepEqual(Array.from(adapter.slots.keys()).sort(), slotsBefore);
  });

  test('Simultaneous reschedule race vs new instant booking allows strictly 1 winner and preserves loser original booking', async () => {
    const adapter = seedAdapter();
    const bookingA = await executeInstantBooking(
      makeInstantRequest({ scheduledDate: '2026-07-13', timeWindow: '10:00 AM - 12:00 PM' }),
      'tok_cust_1',
      adapter,
      TEST_NOW
    );

    const [reschedOutcome, newBookOutcome] = await Promise.allSettled([
      rescheduleConfirmedBooking(
        {
          jobId: bookingA.jobId,
          scheduledDate: '2026-07-15',
          timeWindow: '1:00 PM - 3:00 PM',
        },
        'tok_cust_1',
        adapter,
        TEST_NOW
      ),
      executeInstantBooking(
        makeInstantRequest({
          propertyId: 'prop_other',
          scheduledDate: '2026-07-15',
          timeWindow: '1:00 PM - 3:00 PM',
        }),
        'tok_cust_2',
        adapter,
        TEST_NOW
      ),
    ]);

    const winners = [reschedOutcome, newBookOutcome].filter((r) => r.status === 'fulfilled');
    const losers = [reschedOutcome, newBookOutcome].filter((r) => r.status === 'rejected');
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);

    // If reschedule lost, bookingA MUST still hold its original Monday 10-12 slots intact
    if (reschedOutcome.status === 'rejected') {
      assert.equal(adapter.jobs.get(bookingA.jobId)?.scheduledDate, '2026-07-13');
      for (const sId of bookingA.slotReservationIds) {
        assert.equal(adapter.slots.has(sId), true);
      }
    }
  });

  test('firestore.rules blocks ALL direct client mutations to /jobs and /cleanerSlots (reschedule requires trusted backend)', () => {
    assert.match(RULES, /match \/jobs\/\{jobId\}[\s\S]*allow create, update, delete: if false;/);
    assert.match(RULES, /match \/cleanerSlots\/\{slotId\}[\s\S]*allow read, write: if false;/);
  });
});

// ---------------------------------------------------------------------------
// E. Recurring service plan hardening
// ---------------------------------------------------------------------------
describe('E. Recurring service plan hardening (deterministic IDs, dedup, availability)', () => {
  test('Deterministic occurrence IDs prevent duplicate occurrences on concurrent calls / retries', async () => {
    const adapter = seedAdapter();
    const first = await executeInstantBooking(
      makeInstantRequest({
        scheduledDate: '2026-07-13',
        recurrence: 'weekly',
      }),
      'tok_cust_1',
      adapter,
      TEST_NOW
    );
    const planId = first.recurringSeriesId!;
    assert.ok(planId);
    assert.equal(first.jobId, buildRecurringOccurrenceJobId(planId, 1));

    // Advance occurrence #2 sequentially, then verify duplicate retry fails with 409 if plan wasn't moved,
    // AND verify two simultaneous clicks produce occurrence #2 and #3 cleanly (or never duplicate #2)
    const occ2 = await scheduleRecurringOccurrence({ planId }, 'tok_cust_1', adapter, TEST_NOW);
    assert.equal(occ2.occurrenceIndex, 2);
    assert.equal(occ2.jobId, buildRecurringOccurrenceJobId(planId, 2));
    assert.equal(occ2.scheduledDate, '2026-07-20');
    assert.equal(occ2.nextOccurrenceDate, '2026-07-27');
    assert.equal(occ2.status, 'hired');
    assert.equal(adapter.recurringPlans.get(planId)?.occurrencesCreated, 2);
    assert.equal(adapter.recurringPlans.get(planId)?.lastGeneratedJobId, occ2.jobId);

    // Simulate stale retry attempting to re-create occurrence #2 (e.g., network timeout after commit)
    const plan = adapter.recurringPlans.get(planId)!;
    adapter.recurringPlans.set(planId, {
      ...plan,
      occurrencesCreated: 1,
      nextOccurrenceDate: '2026-07-20',
    });
    await assert.rejects(
      () => scheduleRecurringOccurrence({ planId }, 'tok_cust_1', adapter, TEST_NOW),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 409 &&
        err.code === 'DUPLICATE_OCCURRENCE'
    );
  });

  test('Per-occurrence cleaner availability: manual cleaner -> pending_acceptance; unavailable cleaner -> open job fallback + notification or 409', async () => {
    const adapter = seedAdapter();
    // Create an active recurring plan manually
    const planId = 'plan_test_avail';
    adapter.recurringPlans.set(planId, {
      id: planId,
      hostId: 'cust_1',
      propertyId: 'prop_harbor',
      propertyName: 'Harbor Loft',
      town: 'Portland, ME',
      ianaTimezone: 'America/New_York',
      beds: 2,
      baths: 1,
      sqft: 1100,
      cleanType: 'turnover',
      recurrence: 'weekly',
      flexibility: 'exact',
      timeWindow: '10:00 AM - 12:00 PM',
      pricePerVisit: 185,
      preferredCleanerId: 'cleaner_hana',
      preferredCleanerName: 'Hana Solberg',
      active: true,
      nextOccurrenceDate: '2026-07-20', // Monday
      occurrencesCreated: 1,
      notes: 'Weekly clean',
    });

    // Case 1: Cleaner switches to manual-only -> occurrence #2 created as pending_acceptance with Timestamp deadline
    adapter.cleaners.set('cleaner_hana', makeCleaner({ bookingMode: 'manual' }));
    const manualOcc = await scheduleRecurringOccurrence({ planId }, 'tok_cust_1', adapter, TEST_NOW);
    assert.equal(manualOcc.status, 'pending_acceptance');
    assert.equal(manualOcc.bookingType, 'direct_request');
    assert.equal(manualOcc.slotReservationIds.length, 0);
    const manualJob = adapter.jobs.get(manualOcc.jobId)!;
    assert.ok(manualJob.acceptanceExpiresAtTimestamp);

    // Case 2: Cleaner blocks 2026-07-27 -> with requirePreferredCleaner=true, rejects 409 CLEANER_UNAVAILABLE
    adapter.cleaners.set(
      'cleaner_hana',
      makeCleaner({ bookingMode: 'both', blockedDates: ['2026-07-27'] })
    );
    await assert.rejects(
      () =>
        scheduleRecurringOccurrence(
          { planId, requirePreferredCleaner: true },
          'tok_cust_1',
          adapter,
          TEST_NOW
        ),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 409 &&
        err.code === 'CLEANER_UNAVAILABLE'
    );

    // Case 3: Default fallback posts occurrence #3 as an OPEN marketplace job + creates customer notification
    const fallbackOcc = await scheduleRecurringOccurrence({ planId }, 'tok_cust_1', adapter, TEST_NOW);
    assert.equal(fallbackOcc.status, 'open');
    assert.equal(fallbackOcc.bookingType, 'open_job');
    assert.ok(fallbackOcc.cleanerUnavailableReason);
    const unavailNotif = Array.from(adapter.notifications.values()).find(
      (n) => n.type === 'recurring_cleaner_unavailable' && n.jobId === fallbackOcc.jobId
    );
    assert.ok(unavailNotif, 'Customer must be notified when preferred cleaner is unavailable');
  });
});

// ---------------------------------------------------------------------------
// F. Automated expiration sweep & Firestore Timestamp enforcement
// ---------------------------------------------------------------------------
describe('F. Automated expiration sweep & Timestamp enforcement', () => {
  test('verifyCronSecret uses constant-time comparison and rejects short/missing/wrong secrets', () => {
    assert.equal(verifyCronSecret(undefined, 'long-secret-1234567890'), false);
    assert.equal(verifyCronSecret('short', 'short'), false);
    assert.equal(verifyCronSecret('wrong-secret-1234567890', 'right-secret-1234567890'), false);
    assert.equal(verifyCronSecret('valid-cron-secret-2026', 'valid-cron-secret-2026'), true);
  });

  test('runExpirationSweep expires overdue requests & open-job offers, releases defensive slots, notifies both parties, leaves unexpired untouched, and is idempotent', async () => {
    const expAdapter = new InMemoryExpirationAdapter();
    const now = new Date('2026-07-15T18:00:00.000Z');

    // 1. Overdue direct request (expired 2 hours ago) with defensive slot reservation
    expAdapter.jobs.set('job_overdue_req', {
      id: 'job_overdue_req',
      hostId: 'cust_1',
      hostName: 'Alex Customer',
      propertyId: 'prop_harbor',
      propertyName: 'Harbor Loft',
      town: 'Portland, ME',
      beds: 2,
      baths: 1,
      sqft: 1100,
      cleanType: 'turnover',
      scheduledDate: '2026-07-17',
      timeWindow: '10:00 AM - 12:00 PM',
      urgency: 'standard',
      postedPrice: 185,
      agreedPrice: 0,
      platformFeePct: 10,
      allowBids: false,
      source: 'manual',
      guestCheckoutNote: '',
      notes: '',
      status: 'pending_acceptance',
      bookingType: 'direct_request',
      assignedCleanerId: '',
      assignedCleanerName: '',
      invitedCleanerId: 'cleaner_hana',
      acceptanceExpiresAt: '2026-07-15T16:00:00.000Z',
      acceptanceExpiresAtTimestamp: asFirestoreTimestamp(new Date('2026-07-15T16:00:00.000Z')),
      slotReservationIds: ['cleaner_hana__2026-07-17__s20'],
      onTheWayAt: '',
      arrivedAt: '',
      completedAt: '',
      paidAt: '',
    });
    expAdapter.slots.set('cleaner_hana__2026-07-17__s20', {
      slotId: 'cleaner_hana__2026-07-17__s20',
      cleanerId: 'cleaner_hana',
      hostId: 'cust_1',
      jobId: 'job_overdue_req',
      scheduledDate: '2026-07-17',
      hourBucket: 10,
      slotBucket: 20,
      timeWindow: '10:00 AM - 12:00 PM',
    });

    // 2. Unexpired direct request (expires in 4 hours) -> must remain untouched
    expAdapter.jobs.set('job_active_req', {
      ...expAdapter.jobs.get('job_overdue_req')!,
      id: 'job_active_req',
      acceptanceExpiresAt: '2026-07-15T22:00:00.000Z',
      acceptanceExpiresAtTimestamp: asFirestoreTimestamp(new Date('2026-07-15T22:00:00.000Z')),
      slotReservationIds: [],
    });

    // 3. Overdue open-job offer -> job MUST stay 'open', offer fields cleared, bid marked 'expired'
    expAdapter.jobs.set('job_overdue_offer', {
      ...expAdapter.jobs.get('job_overdue_req')!,
      id: 'job_overdue_offer',
      status: 'open',
      bookingType: 'open_job',
      selectedBidId: 'bid_1',
      acceptanceExpiresAt: '2026-07-15T17:00:00.000Z',
      acceptanceExpiresAtTimestamp: asFirestoreTimestamp(new Date('2026-07-15T17:00:00.000Z')),
      slotReservationIds: [],
    });
    expAdapter.bids.set('bid_1', {
      id: 'bid_1',
      jobId: 'job_overdue_offer',
      cleanerId: 'cleaner_hana',
      cleanerName: 'Hana Solberg',
      hostId: 'cust_1',
      bidAmount: 185,
      bidType: 'take_posted',
      message: 'Happy to help',
      idVerified: true,
      backgroundChecked: true,
      yearsExperience: 6,
      bringsSupplies: true,
      status: 'offer_sent',
      offerExpiresAt: '2026-07-15T17:00:00.000Z',
    });

    // First sweep
    const run1 = await runExpirationSweep(expAdapter, {}, now);
    assert.equal(run1.expiredDirectRequests, 1);
    assert.equal(run1.expiredOffers, 1);
    assert.equal(run1.releasedSlotReservations, 1);
    assert.equal(run1.skippedNotYetExpired, 1);
    assert.equal(run1.notificationsCreated, 4); // 2 for direct req + 2 for open offer
    assert.equal(run1.errors.length, 0);

    // State verification
    assert.equal(expAdapter.jobs.get('job_overdue_req')?.status, 'expired');
    assert.equal(expAdapter.slots.size, 0);
    assert.equal(expAdapter.jobs.get('job_active_req')?.status, 'pending_acceptance');
    assert.equal(expAdapter.jobs.get('job_overdue_offer')?.status, 'open');
    assert.equal(expAdapter.jobs.get('job_overdue_offer')?.invitedCleanerId, '');
    assert.equal(expAdapter.jobs.get('job_overdue_offer')?.selectedBidId, '');
    assert.equal(expAdapter.bids.get('bid_1')?.status, 'expired');
    assert.equal(expAdapter.notifications.size, 4);

    // Repeat sweep -> strictly idempotent (0 newly expired, 0 duplicate notifications)
    const run2 = await runExpirationSweep(expAdapter, {}, now);
    assert.equal(run2.expiredDirectRequests, 0);
    assert.equal(run2.expiredOffers, 0);
    assert.equal(run2.notificationsCreated, 0);
    assert.equal(expAdapter.notifications.size, 4);
  });

  test('HTTP /api/internal/expire-bookings rejects unauthorized cron calls and executes authorized sweep', async () => {
    const expAdapter = new InMemoryExpirationAdapter();
    const app = createLinxApp({
      bookingAdapter: seedAdapter(),
      createExpirationAdapter: () => expAdapter,
      cronSecret: 'linx-cron-secret-2026-production',
    });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const { port } = server.address() as AddressInfo;
      const url = `http://127.0.0.1:${port}/api/internal/expire-bookings`;

      // Missing auth & wrong secret -> 401
      const badRes = await fetch(url, {
        method: 'POST',
        headers: { 'x-linx-cron-secret': 'wrong-secret-00000000' },
      });
      assert.equal(badRes.status, 401);

      // Valid cron secret + access token header -> 200
      const okRes = await fetch(url, {
        method: 'POST',
        headers: {
          'x-linx-cron-secret': 'linx-cron-secret-2026-production',
          'x-google-access-token': 'fake_service_account_oauth_token',
        },
      });
      assert.equal(okRes.status, 200);
      const body = (await okRes.json()) as { ok: boolean };
      assert.equal(body.ok, true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('isTimestampExpired supports Firestore Timestamp objects, Dates, and ISO strings; firestore.rules enforces request.time against acceptanceExpiresAtTimestamp', () => {
    const now = new Date('2026-07-15T18:00:00.000Z');
    assert.equal(isTimestampExpired({ toMillis: () => now.getTime() - 1000 }, now), true);
    assert.equal(isTimestampExpired({ toMillis: () => now.getTime() + 1000 }, now), false);
    assert.equal(isTimestampExpired({ seconds: Math.floor(now.getTime() / 1000) - 60 }, now), true);
    assert.equal(isTimestampExpired(asFirestoreTimestamp(new Date(now.getTime() - 5000)), now), true);

    // Server marketplaceService & expirationService enforce Timestamp expiration checks; rules restrict /notifications creation & mutation
    const MARKETPLACE_SVC_SRC = fs.readFileSync(
      path.join(ROOT, 'server/marketplaceService.ts'),
      'utf8'
    );
    assert.match(MARKETPLACE_SVC_SRC, /acceptanceExpiresAtTimestamp/);
    assert.match(RULES, /match \/jobs\/\{jobId\}[\s\S]*allow create, update, delete: if false;/);
    assert.match(RULES, /match \/notifications\/\{notificationId\}[\s\S]*allow create: if false;/);
    assert.ok(BLUEPRINT.entities.MarketplaceNotification);
    assert.ok(BLUEPRINT.firestore['/notifications/{notificationId}']);
  });
});


describe('Stripe webhook retries and bank payments', () => {
  type Doc = Record<string, unknown>;
  function makeFakeDb(store: Map<string, Doc>, opts: { failTransactions?: number } = {}) {
    let failuresLeft = opts.failTransactions ?? 0;
    const write = (p: string, data: Doc, merge = false) => {
      const cur: Doc = merge ? { ...(store.get(p) || {}) } : {};
      for (const [k, v] of Object.entries(data)) {
        const ctor = v && typeof v === 'object' ? (v as object).constructor?.name : '';
        cur[k] = ctor === 'ServerTimestampTransform' ? 'ts' : v;
      }
      store.set(p, cur);
    };
    const docRef = (p: string): Record<string, unknown> => ({
      path: p,
      get: async () => ({
        id: p.split('/').pop(),
        exists: store.has(p),
        data: () => store.get(p),
      }),
      set: async (d: Doc, o?: { merge?: boolean }) => write(p, d, o?.merge),
      update: async (d: Doc) => write(p, d, true),
      delete: async () => {
        store.delete(p);
      },
    });
    return {
      collection: (name: string) => ({
        doc: (id: string) => docRef(`${name}/${id}`),
        where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }) }),
      }),
      runTransaction: async (fn: (tx: Record<string, unknown>) => Promise<unknown>) => {
        const tx = {
          get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
          set: (ref: { path: string }, d: Doc, o?: { merge?: boolean }) => write(ref.path, d, o?.merge),
          update: (ref: { path: string }, d: Doc) => write(ref.path, d, true),
        };
        const result = await fn(tx);
        // Fail after the idempotency marker transaction, on the job write.
        if (failuresLeft > 0 && Array.from(store.keys()).some((k) => k.startsWith('stripeWebhookEvents/'))) {
          const touchedJob = store.get('jobs/job_pay')?.paymentStatus === 'captured';
          if (touchedJob) {
            failuresLeft -= 1;
            store.set('jobs/job_pay', { ...store.get('jobs/job_pay'), paymentStatus: 'unpaid' });
            store.delete('ledgerEntries/led_job_pay_job_payout');
            throw new Error('firestore unavailable');
          }
        }
        return result;
      },
    } as unknown as Parameters<typeof processVerifiedStripeWebhook>[0]['db'];
  }

  function seed(): Map<string, Doc> {
    return new Map<string, Doc>([
      [
        'jobs/job_pay',
        {
          id: 'job_pay',
          hostId: 'host_1',
          assignedCleanerId: 'cleaner_1',
          propertyName: 'Keystone',
          scheduledDate: '2026-12-20',
          town: 'Kennebunk',
          status: 'completed',
          paymentStatus: 'unpaid',
          agreedPrice: 140,
          postedPrice: 140,
        },
      ],
      ['users/host_1', { uid: 'host_1', hostType: 'str_host' }],
    ]);
  }

  function sessionEvent(id: string, type: string, session: Doc): Stripe.Event {
    return { id, type, data: { object: { id: 'cs_test_123', object: 'checkout.session', ...session } } } as unknown as Stripe.Event;
  }

  const paidMeta = { linxPaymentKind: 'job_payment', jobId: 'job_pay', hostId: 'host_1' };

  test('a bank payment is not marked paid until it clears', async () => {
    const store = seed();
    const db = makeFakeDb(store);
    await handleVerifiedStripeEvent(
      db,
      sessionEvent('evt_1', 'checkout.session.completed', { payment_status: 'unpaid', metadata: paidMeta, payment_intent: 'pi_1' })
    );
    assert.equal(store.get('jobs/job_pay')?.paymentStatus, 'unpaid');
    await handleVerifiedStripeEvent(
      db,
      sessionEvent('evt_2', 'checkout.session.async_payment_succeeded', { payment_status: 'paid', metadata: paidMeta, payment_intent: 'pi_1' })
    );
    assert.equal(store.get('jobs/job_pay')?.paymentStatus, 'captured');
    assert.equal(store.get('jobs/job_pay')?.status, 'paid');
    assert.ok(store.get('ledgerEntries/led_job_pay_job_payout'));
  });

  test('a failed bank payment or failed tip never undoes a paid job', async () => {
    const store = seed();
    const db = makeFakeDb(store);
    await handleVerifiedStripeEvent(
      db,
      sessionEvent('evt_3', 'checkout.session.async_payment_failed', { payment_status: 'unpaid', metadata: paidMeta })
    );
    assert.equal(store.get('jobs/job_pay')?.paymentStatus, 'failed');

    store.set('jobs/job_pay', { ...store.get('jobs/job_pay'), paymentStatus: 'captured' });
    await handleVerifiedStripeEvent(db, {
      id: 'evt_4',
      type: 'payment_intent.payment_failed',
      data: { object: { id: 'pi_tip', metadata: { linxPaymentKind: 'job_tip', jobId: 'job_pay' } } },
    } as unknown as Stripe.Event);
    await handleVerifiedStripeEvent(db, {
      id: 'evt_5',
      type: 'payment_intent.payment_failed',
      data: { object: { id: 'pi_1', metadata: { linxPaymentKind: 'job_payment', jobId: 'job_pay' } } },
    } as unknown as Stripe.Event);
    assert.equal(store.get('jobs/job_pay')?.paymentStatus, 'captured');
  });

  test('an old paid report never undoes a refund', async () => {
    const store = seed();
    store.set('jobs/job_pay', { ...store.get('jobs/job_pay'), paymentStatus: 'refunded', status: 'paid' });
    const db = makeFakeDb(store);
    await handleVerifiedStripeEvent(
      db,
      sessionEvent('evt_8', 'checkout.session.completed', { payment_status: 'paid', metadata: paidMeta, payment_intent: 'pi_1' })
    );
    assert.equal(store.get('jobs/job_pay')?.paymentStatus, 'refunded');
    assert.equal(store.has('ledgerEntries/led_job_pay_job_payout'), false);
  });

  test('a tip is recorded once even when the webhook and the return page both report it', async () => {
    const store = seed();
    const db = makeFakeDb(store);
    const tip = sessionEvent('evt_6', 'checkout.session.completed', {
      payment_status: 'paid',
      metadata: { linxPaymentKind: 'job_tip', jobId: 'job_pay', hostId: 'host_1', tipCents: '2000', tipNote: 'thanks' },
    });
    await handleVerifiedStripeEvent(db, tip);
    const firstTippedAt = store.get('jobs/job_pay')?.tippedAt;
    await new Promise((r) => setTimeout(r, 5));
    await handleVerifiedStripeEvent(db, { ...tip, id: 'evt_7' } as Stripe.Event);
    assert.equal(store.get('jobs/job_pay')?.tipAmount, 20);
    assert.equal(store.get('jobs/job_pay')?.tippedAt, firstTippedAt);
  });

  test('if handling fails, Stripe\'s retry is processed instead of skipped as a duplicate', async () => {
    const prevKey = process.env.STRIPE_SECRET_KEY;
    const prevSecret = process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_SECRET_KEY = 'sk_test_dummy_for_tests';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_dummy';
    try {
      const store = seed();
      const db = makeFakeDb(store, { failTransactions: 1 });
      const payload = JSON.stringify({
        id: 'evt_retry',
        object: 'event',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_retry',
            object: 'checkout.session',
            payment_status: 'paid',
            payment_intent: 'pi_retry',
            metadata: paidMeta,
          },
        },
      });
      const stripe = new Stripe('sk_test_dummy_for_tests');
      const header = () =>
        stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test_dummy' });

      await assert.rejects(
        processVerifiedStripeWebhook({ db, rawBody: Buffer.from(payload), signatureHeader: header() }),
        /firestore unavailable/
      );
      assert.equal(store.has('stripeWebhookEvents/evt_retry'), false);
      assert.equal(store.get('jobs/job_pay')?.paymentStatus, 'unpaid');

      const retry = await processVerifiedStripeWebhook({ db, rawBody: Buffer.from(payload), signatureHeader: header() });
      assert.equal(retry.duplicate, undefined);
      assert.equal(store.get('jobs/job_pay')?.paymentStatus, 'captured');

      const again = await processVerifiedStripeWebhook({ db, rawBody: Buffer.from(payload), signatureHeader: header() });
      assert.equal(again.duplicate, true);
    } finally {
      if (prevKey === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = prevKey;
      if (prevSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = prevSecret;
    }
  });
});
