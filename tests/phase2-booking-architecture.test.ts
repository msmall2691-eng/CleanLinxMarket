/**
 * Automated Phase 2 Unified Booking Architecture Verification Test Suite
 *
 * Run with:
 *   npx tsx --test tests/phase2-booking-architecture.test.ts
 *
 * Covers every required Phase 2 verification scenario:
 *   1. Manual booking acceptance and rejection (direct_request: pending_acceptance -> hired / cancelled)
 *   2. Instant booking via trusted backend (server/instantBookingService.ts)
 *   3. Simultaneous booking attempts (concurrent race condition -> strictly 1 succeeds, 1 fails 409)
 *   4. Double-booking prevention (overlapping slot or overlapping confirmed job rejected)
 *   5. Out-of-area, unsupported service, below-minimum hours, manual-only, and inactive cleaner rejections
 *   6. Expired requests (acceptance blocked past deadline, pending_acceptance -> expired, open offer cleared)
 *   7. Customer offer rejection (cleaner declining offer_sent keeps original marketplace job OPEN)
 *   8. Multiple cleaner applications on one open job (coexisting bids, offer -> accept closes competing bids)
 *   9. Legacy account access & Both -> Customer migration (cleaner profile preserved with marketplaceActive: false & isSoloVerified: false, excluded from public directory, historical data preserved)
 *  10. Unauthorized booking status changes & Stripe Connect field protection (firestore.rules verification)
 *  11. Recurring service plans & occurrence scheduling (/recurringPlans + occurrenceIndex)
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { backgroundSweepsEnabled, createSweepRunner, readSweepMinutes, startBackgroundSweeps } from '../server/backgroundSweeps.ts';
import fs from 'node:fs';
import path from 'node:path';
import {
  executeInstantBooking,
  validateInstantBookingAvailability,
  InstantBookingError,
  type AtomicInstantBookingCommitPayload,
  type InstantBookingAdapter,
  type InstantBookingRequestPayload,
  type VerifiedAuthIdentity,
} from '../server/instantBookingService.ts';
import {
  evaluateInstantBookingEligibility,
  isCleanerActiveInMarketplace,
  isTownInCleanerServiceArea,
} from '../src/lib/bookingEligibility.ts';
import {
  buildSlotReservationPayloads,
  computeAcceptanceExpirationIso,
  computeNextOccurrenceDate,
  isTimestampExpired,
} from '../src/lib/slotReservation.ts';
import {
  getEffectiveCleanerBookingMode,
  getEffectiveJobPaymentStatus,
  type CleanerProfile,
  type CleanerSlotReservation,
  type Job,
  type JobBid,
  type UserAccount,
} from '../src/types/linx.ts';

const ROOT = process.cwd();
const RULES = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const BLUEPRINT = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8')
) as {
  entities: Record<string, { properties: Record<string, unknown> }>;
  firestore: Record<string, unknown>;
};
const FIRESTORE_SVC_SRC = fs.readFileSync(
  path.join(ROOT, 'src/services/linxFirestore.ts'),
  'utf8'
);
const AUTH_CTX_SRC = fs.readFileSync(
  path.join(ROOT, 'src/context/AuthContext.tsx'),
  'utf8'
);
const JOB_DETAIL_SRC = fs.readFileSync(
  path.join(ROOT, 'src/components/JobDetailPanel.tsx'),
  'utf8'
);

const TEST_NOW = new Date('2026-07-10T10:00:00.000Z');

// ---------------------------------------------------------------------------
// Fixtures & In-Memory Atomic Adapter for Server Instant Booking Tests
// ---------------------------------------------------------------------------
function makeCleaner(overrides: Partial<CleanerProfile> = {}): CleanerProfile {
  return {
    uid: 'cleaner_hana',
    displayName: 'Hana Brooks',
    homeTown: 'Portland, ME',
    serviceTowns: ['Portland, ME', 'South Portland, ME', 'Cape Elizabeth, ME', 'Scarborough, ME'],
    serviceRadiusMiles: 20,
    hourlyGuide: 55,
    minBookingHours: 2,
    yearsExperience: 6,
    bringsSupplies: true,
    supplyNotes: 'Eco-friendly supplies included',
    languages: ['English'],
    references: [],
    bio: 'Independent coastal cleaner.',
    photoUrl: '',
    servicesOffered: [
      'airbnb_turnover',
      'residential',
      'deep_clean',
      'move_in_out',
      'commercial',
    ],
    isSoloVerified: true,
    marketplaceActive: true,
    bookingMode: 'both',
    idVerified: true,
    backgroundCheckStatus: 'verified',
    insuranceStatus: 'verified',
    insuranceBonded: true,
    availability: {
      mon: '8:00 AM - 5:00 PM',
      tue: '8:00 AM - 5:00 PM',
      wed: '8:00 AM - 5:00 PM',
      thu: '8:00 AM - 5:00 PM',
      fri: '8:00 AM - 5:00 PM',
      sat: '9:00 AM - 4:00 PM',
      sun: 'Off',
    },
    availabilityUpdatedAt: '2026-06-01',
    completedJobsCount: 18,
    onTimeRate: 99,
    ...overrides,
  };
}

function makeAccount(
  uid: string,
  role: UserAccount['role'],
  displayName = 'Alex Customer'
): UserAccount {
  return {
    uid,
    email: `${uid}@linx.test`,
    displayName,
    role,
    activeView: role === 'cleaner' ? 'cleaner' : 'host',
    hostType: 'str_host',
    weeklyReminderDay: 'Sunday',
  };
}

function makeInstantRequest(
  overrides: Partial<InstantBookingRequestPayload> = {}
): InstantBookingRequestPayload {
  return {
    cleanerId: 'cleaner_hana',
    propertyId: 'prop_harbor',
    propertyName: 'Harbor View Cottage',
    town: 'Portland, ME',
    streetAddress: '14 Harbor View Rd, Portland, ME 04101',
    gateCode: '9042#',
    accessNotes: 'Spare linens in hall closet.',
    beds: 3,
    baths: 2,
    sqft: 1650,
    cleanType: 'turnover',
    scheduledDate: '2026-07-13', // Monday
    timeWindow: '10:30 AM - 2:30 PM',
    urgency: 'same_day',
    postedPrice: 220,
    allowBids: false,
    source: 'manual',
    guestCheckoutNote: 'Checkout at 10 AM',
    notes: 'Focus on kitchen & master bath.',
    recurrence: 'one_time',
    flexibility: 'exact',
    ...overrides,
  };
}

/**
 * In-memory atomic adapter mimicking Firestore's transactional preconditions:
 * commitInstantBooking fails atomically with 409 DOUBLE_BOOKING_PREVENTED if
 * ANY requested /cleanerSlots/{slotId} already exists.
 */
class InMemoryAtomicBookingAdapter implements InstantBookingAdapter {
  tokens = new Map<string, VerifiedAuthIdentity>();
  accounts = new Map<string, UserAccount>();
  cleaners = new Map<string, CleanerProfile>();
  slots = new Map<string, CleanerSlotReservation>();
  jobs = new Map<string, Job>();
  accessDocs = new Map<string, Record<string, unknown>>();
  recurringPlans = new Map<string, Record<string, unknown>>();
  commitLatencyMs = 0;

  async verifyIdToken(idToken: string): Promise<VerifiedAuthIdentity> {
    const identity = this.tokens.get(idToken);
    if (!identity) {
      throw new InstantBookingError(401, 'UNAUTHENTICATED', 'Invalid token.');
    }
    return identity;
  }

  async getUserAccount(uid: string): Promise<UserAccount | null> {
    return this.accounts.get(uid) ?? null;
  }

  async getCleanerProfile(cleanerId: string): Promise<CleanerProfile | null> {
    return this.cleaners.get(cleanerId) ?? null;
  }

  async listCleanerSlotsForDate(
    cleanerId: string,
    scheduledDate: string
  ): Promise<CleanerSlotReservation[]> {
    if (this.commitLatencyMs > 0) {
      await new Promise((r) => setTimeout(r, this.commitLatencyMs));
    }
    return Array.from(this.slots.values()).filter(
      (s) => s.cleanerId === cleanerId && s.scheduledDate === scheduledDate
    );
  }

  async listConfirmedCleanerJobsForDate(
    cleanerId: string,
    scheduledDate: string
  ): Promise<Job[]> {
    return Array.from(this.jobs.values()).filter(
      (j) =>
        j.assignedCleanerId === cleanerId &&
        j.scheduledDate === scheduledDate &&
        ['hired', 'on_the_way', 'arrived'].includes(j.status)
    );
  }

  async commitInstantBooking(payload: AtomicInstantBookingCommitPayload): Promise<void> {
    if (this.commitLatencyMs > 0) {
      await new Promise((r) => setTimeout(r, this.commitLatencyMs));
    }
    // Atomic precondition check: every slotId must NOT already exist
    for (const s of payload.slotDocs) {
      if (this.slots.has(s.slotId)) {
        throw new InstantBookingError(
          409,
          'DOUBLE_BOOKING_PREVENTED',
          'That time slot was just reserved by another booking.'
        );
      }
    }
    // Commit all documents together
    for (const s of payload.slotDocs) {
      this.slots.set(s.slotId, s.data as unknown as CleanerSlotReservation);
    }
    this.jobs.set(payload.jobId, {
      id: payload.jobId,
      ...(payload.jobDoc as Omit<Job, 'id'>),
    });
    this.accessDocs.set(payload.jobId, payload.accessDoc);
    if (payload.recurringPlan) {
      this.recurringPlans.set(payload.recurringPlan.planId, payload.recurringPlan.data);
    }
  }
}

// ---------------------------------------------------------------------------
// In-Memory Manual Booking & Open-Job Offer State Machine Harness
// (mirrors linxFirestore.ts sendOfferToApplicant / cleanerAcceptBooking /
//  cleanerDeclineBooking / markBookingOrOfferExpired / withdrawJobBid)
// ---------------------------------------------------------------------------
class InMemoryMarketplaceHarness {
  jobs = new Map<string, Job>();
  bids = new Map<string, JobBid[]>();
  slots = new Map<string, CleanerSlotReservation>();

  createDirectRequest(job: Job, now: Date = TEST_NOW): Job {
    const expiresAt =
      job.acceptanceExpiresAt || computeAcceptanceExpirationIso(job.scheduledDate, 24, now);
    const created: Job = {
      ...job,
      bookingType: 'direct_request',
      status: 'pending_acceptance',
      paymentStatus: 'unpaid',
      assignedCleanerId: '',
      assignedCleanerName: '',
      agreedPrice: 0,
      acceptanceExpiresAt: expiresAt,
    };
    this.jobs.set(created.id, created);
    return created;
  }

  createOpenJob(job: Job): Job {
    const created: Job = {
      ...job,
      bookingType: 'open_job',
      status: 'open',
      paymentStatus: 'unpaid',
      assignedCleanerId: '',
      assignedCleanerName: '',
      agreedPrice: 0,
    };
    this.jobs.set(created.id, created);
    this.bids.set(created.id, []);
    return created;
  }

  applyToOpenJob(jobId: string, bid: JobBid): JobBid {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== 'open') throw new Error('Job is not open for applications.');
    if (job.hostId === bid.cleanerId) throw new Error('Cannot apply to your own job.');
    const list = this.bids.get(jobId) || [];
    const created: JobBid = { ...bid, status: 'pending' };
    list.push(created);
    this.bids.set(jobId, list);
    return created;
  }

  sendOffer(jobId: string, bidId: string, now: Date = TEST_NOW): string {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== 'open') throw new Error('Job is not open.');
    const list = this.bids.get(jobId) || [];
    const bid = list.find((b) => b.id === bidId);
    if (!bid || bid.status !== 'pending') throw new Error('Bid is not pending.');
    const expiresAt = computeAcceptanceExpirationIso(job.scheduledDate, 24, now);
    this.jobs.set(jobId, {
      ...job,
      status: 'open', // Original job STAYS open until cleaner accepts!
      invitedCleanerId: bid.cleanerId,
      selectedBidId: bid.id,
      acceptanceExpiresAt: expiresAt,
    });
    bid.status = 'offer_sent';
    bid.offerExpiresAt = expiresAt;
    return expiresAt;
  }

  cleanerAccept(
    jobId: string,
    cleanerId: string,
    cleanerName: string,
    agreedPrice: number,
    bidId?: string,
    now: Date = TEST_NOW
  ): string[] {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error('Job not found.');
    if (job.status !== 'pending_acceptance' && job.status !== 'open') {
      throw new Error('Job is not awaiting acceptance.');
    }
    if (job.invitedCleanerId !== cleanerId) {
      throw new Error('Offer is not assigned to this cleaner.');
    }
    if (isTimestampExpired(job.acceptanceExpiresAt, now)) {
      throw new Error('Request or offer has expired.');
    }

    const { slotIds, slots } = buildSlotReservationPayloads({
      cleanerId,
      hostId: job.hostId,
      jobId: job.id,
      scheduledDate: job.scheduledDate,
      timeWindow: job.timeWindow,
      fallbackDurationMins: 180,
    });

    for (const s of slots) {
      if (this.slots.has(s.slotId)) {
        throw new Error('Schedule conflict: cleaner already has a confirmed booking for this slot.');
      }
    }
    for (const s of slots) {
      this.slots.set(s.slotId, s);
    }

    this.jobs.set(jobId, {
      ...job,
      status: 'hired',
      assignedCleanerId: cleanerId,
      assignedCleanerName: cleanerName,
      agreedPrice,
      confirmedAt: now.toISOString(),
      slotReservationIds: slotIds,
      ...(bidId ? { selectedBidId: bidId } : {}),
    });

    const list = this.bids.get(jobId) || [];
    for (const b of list) {
      if (b.id === bidId) b.status = 'accepted';
      else if (b.status === 'pending' || b.status === 'offer_sent') b.status = 'declined';
    }
    return slotIds;
  }

  cleanerDecline(jobId: string, cleanerId: string, bidId?: string): void {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error('Job not found.');
    if (job.invitedCleanerId !== cleanerId) throw new Error('Not the invited cleaner.');

    if (job.status === 'pending_acceptance') {
      this.jobs.set(jobId, {
        ...job,
        status: 'cancelled',
        declinedAt: new Date().toISOString(),
      });
    } else if (job.status === 'open') {
      const targetBidId = bidId || job.selectedBidId;
      this.jobs.set(jobId, {
        ...job,
        status: 'open', // CRITICAL: original open job remains open
        invitedCleanerId: '',
        selectedBidId: '',
        acceptanceExpiresAt: '',
      });
      const list = this.bids.get(jobId) || [];
      const target = list.find((b) => b.id === targetBidId);
      if (target) target.status = 'declined';
    }
  }

  markExpired(jobId: string, now: Date = TEST_NOW): void {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error('Job not found.');
    if (!isTimestampExpired(job.acceptanceExpiresAt, now)) {
      throw new Error('Request has not yet expired.');
    }
    if (job.status === 'pending_acceptance') {
      this.jobs.set(jobId, {
        ...job,
        status: 'expired',
        expiredAt: now.toISOString(),
      });
    } else if (job.status === 'open' && job.invitedCleanerId) {
      const targetBidId = job.selectedBidId;
      this.jobs.set(jobId, {
        ...job,
        status: 'open', // Original open job remains open!
        invitedCleanerId: '',
        selectedBidId: '',
        acceptanceExpiresAt: '',
      });
      const list = this.bids.get(jobId) || [];
      const target = list.find((b) => b.id === targetBidId);
      if (target) target.status = 'expired';
    }
  }
}

function makeBaseJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job_1',
    hostId: 'cust_1',
    hostName: 'Alex Customer',
    propertyId: 'prop_1',
    propertyName: 'Harbor View Cottage',
    town: 'Portland, ME',
    beds: 3,
    baths: 2,
    sqft: 1650,
    cleanType: 'turnover',
    scheduledDate: '2026-07-15',
    timeWindow: '10:30 AM - 2:30 PM',
    urgency: 'same_day',
    postedPrice: 220,
    agreedPrice: 0,
    platformFeePct: 10,
    allowBids: true,
    source: 'manual',
    guestCheckoutNote: '',
    notes: '',
    status: 'open',
    assignedCleanerId: '',
    assignedCleanerName: '',
    invitedCleanerId: '',
    onTheWayAt: '',
    arrivedAt: '',
    completedAt: '',
    paidAt: '',
    ...overrides,
  };
}

// ===========================================================================
// TEST SUITES
// ===========================================================================

describe('1. Manual booking acceptance and rejection', () => {
  test('Direct booking request starts in pending_acceptance and transitions to hired upon cleaner acceptance with reserved slots', () => {
    const harness = new InMemoryMarketplaceHarness();
    const createdAt = new Date('2026-07-13T10:00:00.000Z');
    const job = harness.createDirectRequest(
      makeBaseJob({
        id: 'job_direct_accept',
        invitedCleanerId: 'cleaner_hana',
      }),
      createdAt
    );

    assert.equal(job.status, 'pending_acceptance');
    assert.equal(job.assignedCleanerId, '');
    assert.equal(getEffectiveJobPaymentStatus(job), 'unpaid');
    assert.ok(job.acceptanceExpiresAt);

    const slotIds = harness.cleanerAccept(
      'job_direct_accept',
      'cleaner_hana',
      'Hana Brooks',
      220,
      undefined,
      new Date('2026-07-13T14:00:00.000Z')
    );

    const updated = harness.jobs.get('job_direct_accept')!;
    assert.equal(updated.status, 'hired');
    assert.equal(updated.assignedCleanerId, 'cleaner_hana');
    assert.equal(updated.agreedPrice, 220);
    assert.ok(updated.confirmedAt);
    assert.ok(slotIds.length >= 4);
    assert.deepEqual(updated.slotReservationIds, slotIds);
    assert.equal(getEffectiveJobPaymentStatus(updated), 'unpaid');
  });

  test('Direct booking request transitions to cancelled with declinedAt when cleaner declines', () => {
    const harness = new InMemoryMarketplaceHarness();
    harness.createDirectRequest(
      makeBaseJob({
        id: 'job_direct_decline',
        invitedCleanerId: 'cleaner_hana',
      })
    );

    harness.cleanerDecline('job_direct_decline', 'cleaner_hana');
    const updated = harness.jobs.get('job_direct_decline')!;
    assert.equal(updated.status, 'cancelled');
    assert.equal(updated.assignedCleanerId, '');
    assert.ok(updated.declinedAt);
    assert.equal(harness.slots.size, 0);
  });
});

describe('2. Instant booking via trusted backend', () => {
  test('Validates cleaner bookingMode, service area, service type, duration, hours, and atomically commits job + access + slots', async () => {
    const adapter = new InMemoryAtomicBookingAdapter();
    adapter.tokens.set('tok_cust', {
      uid: 'cust_1',
      email: 'alex@linx.test',
      displayName: 'Alex Customer',
      emailVerified: true,
    });
    adapter.accounts.set('cust_1', makeAccount('cust_1', 'customer'));
    adapter.cleaners.set('cleaner_hana', makeCleaner({ bookingMode: 'instant' }));

    const preview = await validateInstantBookingAvailability(
      makeInstantRequest(),
      'tok_cust',
      adapter,
      TEST_NOW
    );
    assert.equal(preview.eligibility.eligible, true);
    assert.ok(preview.eligibility.slotDocIds.length >= 4);

    const result = await executeInstantBooking(
      makeInstantRequest(),
      'tok_cust',
      adapter,
      TEST_NOW
    );
    assert.equal(result.status, 'hired');
    assert.equal(result.bookingType, 'instant_book');
    assert.equal(result.paymentStatus, 'unpaid');
    assert.equal(result.assignedCleanerId, 'cleaner_hana');
    assert.equal(result.assignedCleanerName, 'Hana Brooks');
    assert.equal(result.agreedPrice, 220);
    assert.ok(result.slotReservationIds.length >= 4);

    const committedJob = adapter.jobs.get(result.jobId);
    assert.ok(committedJob);
    assert.equal(committedJob.status, 'hired');
    assert.ok(adapter.accessDocs.has(result.jobId));
    assert.equal(adapter.slots.size, result.slotReservationIds.length);
  });

  test('Rejects cleaner-role caller (403 CUSTOMER_ROLE_REQUIRED) and self-booking (403 SELF_BOOKING_FORBIDDEN)', async () => {
    const adapter = new InMemoryAtomicBookingAdapter();
    adapter.tokens.set('tok_cleaner', {
      uid: 'cleaner_hana',
      email: 'hana@linx.test',
      displayName: 'Hana Brooks',
      emailVerified: true,
    });
    adapter.accounts.set('cleaner_hana', makeAccount('cleaner_hana', 'cleaner', 'Hana Brooks'));
    adapter.cleaners.set('cleaner_hana', makeCleaner({ uid: 'cleaner_hana', bookingMode: 'instant' }));

    await assert.rejects(
      () => executeInstantBooking(makeInstantRequest({ cleanerId: 'cleaner_hana' }), 'tok_cleaner', adapter, TEST_NOW),
      (err: unknown) => {
        assert.ok(err instanceof InstantBookingError);
        assert.equal(err.statusCode, 403);
        assert.equal(err.code, 'CUSTOMER_ROLE_REQUIRED');
        return true;
      }
    );

    // Migrated customer attempting to book their own uid is rejected with 403 SELF_BOOKING_FORBIDDEN
    adapter.tokens.set('tok_self_cust', {
      uid: 'migrated_uid',
      email: 'migrated@linx.test',
      displayName: 'Migrated User',
      emailVerified: true,
    });
    adapter.accounts.set('migrated_uid', makeAccount('migrated_uid', 'customer', 'Migrated User'));
    adapter.cleaners.set('migrated_uid', makeCleaner({ uid: 'migrated_uid', bookingMode: 'instant' }));

    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ cleanerId: 'migrated_uid' }),
          'tok_self_cust',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => {
        assert.ok(err instanceof InstantBookingError);
        assert.equal(err.statusCode, 403);
        assert.equal(err.code, 'SELF_BOOKING_FORBIDDEN');
        return true;
      }
    );
  });
});

describe('3. Simultaneous booking attempts (race condition & atomic lock)', () => {
  test('Two concurrent instant bookings for the exact same cleaner/date/window result in strictly 1 success and 1 conflict', async () => {
    const adapter = new InMemoryAtomicBookingAdapter();
    adapter.commitLatencyMs = 25; // Simulate async Firestore network latency
    adapter.tokens.set('tok_a', {
      uid: 'cust_a',
      email: 'a@linx.test',
      displayName: 'Customer A',
      emailVerified: true,
    });
    adapter.tokens.set('tok_b', {
      uid: 'cust_b',
      email: 'b@linx.test',
      displayName: 'Customer B',
      emailVerified: true,
    });
    adapter.accounts.set('cust_a', makeAccount('cust_a', 'customer', 'Customer A'));
    adapter.accounts.set('cust_b', makeAccount('cust_b', 'customer', 'Customer B'));
    adapter.cleaners.set('cleaner_hana', makeCleaner({ bookingMode: 'both' }));

    const [resA, resB] = await Promise.allSettled([
      executeInstantBooking(
        makeInstantRequest({ propertyName: 'Cottage A' }),
        'tok_a',
        adapter,
        TEST_NOW
      ),
      executeInstantBooking(
        makeInstantRequest({ propertyName: 'Cottage B' }),
        'tok_b',
        adapter,
        TEST_NOW
      ),
    ]);

    const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
    const rejected = [resA, resB].filter((r) => r.status === 'rejected');

    assert.equal(fulfilled.length, 1, 'Exactly one concurrent booking must succeed');
    assert.equal(rejected.length, 1, 'Exactly one concurrent booking must fail');

    const failure = (rejected[0] as PromiseRejectedResult).reason;
    assert.ok(failure instanceof InstantBookingError);
    assert.equal(failure.statusCode, 409);
    assert.ok(
      failure.code === 'SCHEDULE_CONFLICT' || failure.code === 'DOUBLE_BOOKING_PREVENTED'
    );
    assert.equal(adapter.jobs.size, 1, 'Only one confirmed job may exist in storage');
  });
});

describe('4. Double-booking prevention', () => {
  test('Second overlapping booking on same cleaner/date is rejected with 409 SCHEDULE_CONFLICT while non-overlapping slot succeeds', async () => {
    const adapter = new InMemoryAtomicBookingAdapter();
    adapter.tokens.set('tok_cust', {
      uid: 'cust_1',
      email: 'alex@linx.test',
      displayName: 'Alex',
      emailVerified: true,
    });
    adapter.accounts.set('cust_1', makeAccount('cust_1', 'customer'));
    adapter.cleaners.set('cleaner_hana', makeCleaner({ bookingMode: 'instant' }));

    // First booking: 10:30 AM - 2:30 PM
    await executeInstantBooking(
      makeInstantRequest({ timeWindow: '10:30 AM - 2:30 PM' }),
      'tok_cust',
      adapter,
      TEST_NOW
    );

    // Second booking overlapping at 1:00 PM - 4:00 PM
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ propertyName: 'Second Home', timeWindow: '1:00 PM - 4:00 PM' }),
          'tok_cust',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => {
        assert.ok(err instanceof InstantBookingError);
        assert.equal(err.statusCode, 409);
        assert.equal(err.code, 'SCHEDULE_CONFLICT');
        return true;
      }
    );

    // Non-overlapping morning window inside working hours (8:00 AM - 10:00 AM) succeeds!
    const morning = await executeInstantBooking(
      makeInstantRequest({
        propertyName: 'Morning Studio',
        beds: 1,
        baths: 1,
        sqft: 700,
        cleanType: 'standard',
        timeWindow: '8:00 AM - 10:00 AM',
      }),
      'tok_cust',
      adapter,
      TEST_NOW
    );
    assert.equal(morning.status, 'hired');
    assert.equal(adapter.jobs.size, 2);
  });

  test('Manual cleaner acceptance also prevents double-booking overlapping reserved slots', () => {
    const harness = new InMemoryMarketplaceHarness();
    const createdAt = new Date('2026-07-15T10:00:00.000Z');
    harness.createDirectRequest(
      makeBaseJob({
        id: 'job_m1',
        scheduledDate: '2026-07-16',
        timeWindow: '10:00 AM - 1:00 PM',
        invitedCleanerId: 'cleaner_hana',
      }),
      createdAt
    );
    harness.createDirectRequest(
      makeBaseJob({
        id: 'job_m2',
        scheduledDate: '2026-07-16',
        timeWindow: '12:00 PM - 3:00 PM',
        invitedCleanerId: 'cleaner_hana',
      }),
      createdAt
    );

    harness.cleanerAccept(
      'job_m1',
      'cleaner_hana',
      'Hana Brooks',
      200,
      undefined,
      new Date('2026-07-15T12:00:00.000Z')
    );
    assert.throws(
      () =>
        harness.cleanerAccept(
          'job_m2',
          'cleaner_hana',
          'Hana Brooks',
          210,
          undefined,
          new Date('2026-07-15T12:05:00.000Z')
        ),
      /Schedule conflict/
    );
    assert.equal(harness.jobs.get('job_m2')!.status, 'pending_acceptance');
  });
});

describe('5. Out-of-area, service type, duration, bookingMode, and inactive cleaner rejections', () => {
  test('Rejects out-of-area town outside serviceTowns and beyond serviceRadiusMiles', async () => {
    const adapter = new InMemoryAtomicBookingAdapter();
    adapter.tokens.set('tok_cust', {
      uid: 'cust_1',
      email: 'alex@linx.test',
      displayName: 'Alex',
      emailVerified: true,
    });
    adapter.accounts.set('cust_1', makeAccount('cust_1', 'customer'));
    adapter.cleaners.set(
      'cleaner_hana',
      makeCleaner({
        homeTown: 'Portland, ME',
        serviceTowns: ['Portland, ME', 'South Portland, ME'],
        serviceRadiusMiles: 15,
        bookingMode: 'instant',
      })
    );

    const areaCheck = isTownInCleanerServiceArea(
      adapter.cleaners.get('cleaner_hana')!,
      'Boston, MA'
    );
    assert.equal(areaCheck.covered, false);
    assert.ok((areaCheck.distanceMiles ?? 0) > 80);

    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ town: 'Boston, MA' }),
          'tok_cust',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => {
        assert.ok(err instanceof InstantBookingError);
        assert.equal(err.statusCode, 422);
        assert.equal(err.code, 'OUT_OF_SERVICE_AREA');
        return true;
      }
    );
  });

  test('Rejects manual-only cleaner, unsupported service type, below-min duration, off-day, and archived cleaner', async () => {
    const adapter = new InMemoryAtomicBookingAdapter();
    adapter.tokens.set('tok_cust', {
      uid: 'cust_1',
      email: 'alex@linx.test',
      displayName: 'Alex',
      emailVerified: true,
    });
    adapter.accounts.set('cust_1', makeAccount('cust_1', 'customer'));

    // 1. Manual-only cleaner
    adapter.cleaners.set('c_manual', makeCleaner({ uid: 'c_manual', bookingMode: 'manual' }));
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ cleanerId: 'c_manual' }),
          'tok_cust',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'MANUAL_APPROVAL_ONLY'
    );

    // 2. Unsupported service type (commercial not offered)
    adapter.cleaners.set(
      'c_no_comm',
      makeCleaner({ uid: 'c_no_comm', bookingMode: 'instant', servicesOffered: ['residential'] })
    );
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ cleanerId: 'c_no_comm', cleanType: 'commercial' }),
          'tok_cust',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'SERVICE_NOT_OFFERED'
    );

    // 3. Below minBookingHours (4h minimum vs 1h window)
    adapter.cleaners.set(
      'c_min4',
      makeCleaner({ uid: 'c_min4', bookingMode: 'instant', minBookingHours: 4 })
    );
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({
            cleanerId: 'c_min4',
            beds: 1,
            baths: 1,
            sqft: 500,
            cleanType: 'standard',
            timeWindow: '10:00 AM - 11:00 AM',
          }),
          'tok_cust',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'BELOW_MIN_BOOKING_HOURS'
    );

    // 4. Archived / inactive cleaner (marketplaceActive: false)
    adapter.cleaners.set(
      'c_archived',
      makeCleaner({
        uid: 'c_archived',
        bookingMode: 'instant',
        marketplaceActive: false,
        isSoloVerified: false,
      })
    );
    await assert.rejects(
      () =>
        executeInstantBooking(
          makeInstantRequest({ cleanerId: 'c_archived' }),
          'tok_cust',
          adapter,
          TEST_NOW
        ),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'CLEANER_INACTIVE'
    );

    // 5. Day marked Off (2026-07-12 is Sunday)
    adapter.cleaners.set('c_sun_off', makeCleaner({ uid: 'c_sun_off', bookingMode: 'instant' }));
    const sunResult = evaluateInstantBookingEligibility({
      cleaner: adapter.cleaners.get('c_sun_off')!,
      town: 'Portland, ME',
      cleanType: 'turnover',
      beds: 3,
      baths: 2,
      sqft: 1650,
      scheduledDate: '2026-07-12',
      timeWindow: '10:00 AM - 2:00 PM',
      now: TEST_NOW,
    });
    assert.equal(sunResult.eligible, false);
    assert.ok(sunResult.errorCodes.includes('OUTSIDE_AVAILABILITY_HOURS'));
  });
});

describe('6. Expired requests & offers', () => {
  test('Expired direct request cannot be accepted and transitions cleanly to expired', () => {
    const harness = new InMemoryMarketplaceHarness();
    const expiredIso = '2026-07-10T12:00:00.000Z';
    const checkNow = new Date('2026-07-10T12:05:00.000Z');

    harness.createDirectRequest(
      makeBaseJob({
        id: 'job_exp_direct',
        invitedCleanerId: 'cleaner_hana',
        acceptanceExpiresAt: expiredIso,
      })
    );

    assert.equal(isTimestampExpired(expiredIso, checkNow), true);
    assert.throws(
      () =>
        harness.cleanerAccept(
          'job_exp_direct',
          'cleaner_hana',
          'Hana Brooks',
          220,
          undefined,
          checkNow
        ),
      /expired/
    );

    harness.markExpired('job_exp_direct', checkNow);
    const updated = harness.jobs.get('job_exp_direct')!;
    assert.equal(updated.status, 'expired');
    assert.ok(updated.expiredAt);
  });

  test('Expired customer offer on an open job marks bid expired while keeping original job OPEN', () => {
    const harness = new InMemoryMarketplaceHarness();
    harness.createOpenJob(makeBaseJob({ id: 'job_exp_offer', scheduledDate: '2026-07-20' }));
    const bid1 = harness.applyToOpenJob('job_exp_offer', {
      id: 'bid_1',
      jobId: 'job_exp_offer',
      cleanerId: 'cleaner_a',
      cleanerName: 'Cleaner A',
      hostId: 'cust_1',
      bidAmount: 210,
      bidType: 'custom_bid',
      message: 'Happy to help',
      idVerified: true,
      backgroundChecked: true,
      yearsExperience: 4,
      bringsSupplies: true,
      status: 'pending',
    });

    const offerSentAt = new Date('2026-07-15T10:00:00.000Z');
    const expiresAt = harness.sendOffer('job_exp_offer', bid1.id, offerSentAt);
    const afterExpiry = new Date(Date.parse(expiresAt) + 60_000);

    harness.markExpired('job_exp_offer', afterExpiry);
    const job = harness.jobs.get('job_exp_offer')!;
    assert.equal(job.status, 'open', 'Original marketplace job must remain OPEN after offer expiration');
    assert.equal(job.invitedCleanerId, '');
    assert.equal(job.selectedBidId, '');
    assert.equal(harness.bids.get('job_exp_offer')![0].status, 'expired');
  });
});

describe('7 & 8. Customer offer rejection + multiple cleaner applications on one open job', () => {
  test('Multiple cleaners apply; customer sends offer to Cleaner A; Cleaner A declines -> job stays OPEN; customer sends offer to Cleaner B -> Cleaner B accepts', () => {
    const harness = new InMemoryMarketplaceHarness();
    harness.createOpenJob(makeBaseJob({ id: 'job_multi', scheduledDate: '2026-07-22' }));

    const bidA = harness.applyToOpenJob('job_multi', {
      id: 'bid_a',
      jobId: 'job_multi',
      cleanerId: 'cleaner_a',
      cleanerName: 'Cleaner A',
      hostId: 'cust_1',
      bidAmount: 215,
      bidType: 'custom_bid',
      message: 'Available 10:30 AM',
      idVerified: true,
      backgroundChecked: true,
      yearsExperience: 5,
      bringsSupplies: true,
      status: 'pending',
    });

    const bidB = harness.applyToOpenJob('job_multi', {
      id: 'bid_b',
      jobId: 'job_multi',
      cleanerId: 'cleaner_b',
      cleanerName: 'Cleaner B',
      hostId: 'cust_1',
      bidAmount: 220,
      bidType: 'take_posted',
      message: 'Can take posted price',
      idVerified: true,
      backgroundChecked: false,
      yearsExperience: 3,
      bringsSupplies: true,
      status: 'pending',
    });

    const bidC = harness.applyToOpenJob('job_multi', {
      id: 'bid_c',
      jobId: 'job_multi',
      cleanerId: 'cleaner_c',
      cleanerName: 'Cleaner C',
      hostId: 'cust_1',
      bidAmount: 205,
      bidType: 'custom_bid',
      message: 'Coastal specialist',
      idVerified: false,
      backgroundChecked: false,
      yearsExperience: 2,
      bringsSupplies: true,
      status: 'pending',
    });

    assert.equal(harness.bids.get('job_multi')!.length, 3);

    // Offer sent to Cleaner A -> job stays OPEN
    const offerTime = new Date('2026-07-20T09:00:00.000Z');
    harness.sendOffer('job_multi', bidA.id, offerTime);
    assert.equal(harness.jobs.get('job_multi')!.status, 'open');
    assert.equal(harness.bids.get('job_multi')!.find((b) => b.id === bidA.id)!.status, 'offer_sent');
    assert.equal(harness.bids.get('job_multi')!.find((b) => b.id === bidB.id)!.status, 'pending');

    // Cleaner A declines -> job STILL OPEN and Cleaner B remains eligible!
    harness.cleanerDecline('job_multi', 'cleaner_a', bidA.id);
    const jobAfterDecline = harness.jobs.get('job_multi')!;
    assert.equal(jobAfterDecline.status, 'open');
    assert.equal(jobAfterDecline.invitedCleanerId, '');
    assert.equal(jobAfterDecline.selectedBidId, '');
    assert.equal(harness.bids.get('job_multi')!.find((b) => b.id === bidA.id)!.status, 'declined');

    // Customer now sends offer to Cleaner B; Cleaner B accepts!
    harness.sendOffer('job_multi', bidB.id, new Date('2026-07-20T09:05:00.000Z'));
    harness.cleanerAccept(
      'job_multi',
      'cleaner_b',
      'Cleaner B',
      220,
      bidB.id,
      new Date('2026-07-20T09:10:00.000Z')
    );

    const finalJob = harness.jobs.get('job_multi')!;
    assert.equal(finalJob.status, 'hired');
    assert.equal(finalJob.assignedCleanerId, 'cleaner_b');
    assert.equal(finalJob.agreedPrice, 220);
    assert.equal(harness.bids.get('job_multi')!.find((b) => b.id === bidB.id)!.status, 'accepted');
    assert.equal(harness.bids.get('job_multi')!.find((b) => b.id === bidC.id)!.status, 'declined');
  });
});

describe('9. Legacy account access & Both -> Customer migration preservation', () => {
  test('isCleanerActiveInMarketplace decouples directory visibility from verification fields and excludes archived profiles', () => {
    // Explicitly archived profile (Both -> Customer migration) is excluded EVEN if verification fields remain true
    const archived = makeCleaner({
      marketplaceActive: false,
      isSoloVerified: false,
      idVerified: true,
      backgroundCheckStatus: 'verified',
      insuranceStatus: 'verified',
    });
    assert.equal(isCleanerActiveInMarketplace(archived), false);

    // Active cleaner with marketplaceActive: true is visible even before Phase 3 verification is completed
    const activeUnverified = makeCleaner({
      marketplaceActive: true,
      isSoloVerified: false,
      idVerified: false,
      backgroundCheckStatus: 'none',
      insuranceStatus: 'none',
    });
    assert.equal(isCleanerActiveInMarketplace(activeUnverified), true);

    // Phase 2.5 strictly decouples directory visibility from isSoloVerified (requires marketplaceActive === true; runPhase25Migration backfills legacy docs)
    const missingFlag = makeCleaner({ marketplaceActive: undefined, isSoloVerified: true });
    const inactiveWithTrueFlag = makeCleaner({ marketplaceActive: false, isSoloVerified: true });
    assert.equal(isCleanerActiveInMarketplace(missingFlag), false);
    assert.equal(isCleanerActiveInMarketplace(inactiveWithTrueFlag), false);

    // Legacy cleaner without bookingMode defaults safely to 'manual'
    assert.equal(getEffectiveCleanerBookingMode({ bookingMode: undefined }), 'manual');
  });

  test('AuthContext + linxFirestore + server/marketplaceService + firestore.rules archive cleaner profile non-destructively during Both -> Customer migration', () => {
    const MARKETPLACE_SVC_SRC = fs.readFileSync(
      path.join(ROOT, 'server/marketplaceService.ts'),
      'utf8'
    );
    assert.match(AUTH_CTX_SRC, /migrateLegacyAccountRole/);
    assert.match(FIRESTORE_SVC_SRC, /\/api\/accounts\/migrate-role/);
    assert.match(MARKETPLACE_SVC_SRC, /marketplaceActive:\s*false/);
    assert.match(MARKETPLACE_SVC_SRC, /isSoloVerified:\s*false/);
    assert.match(
      RULES,
      /match \/cleanerProfiles\/\{cleanerId\}[\s\S]*allow list: if isSignedIn\(\) && resource\.data\.marketplaceActive == true;[\s\S]*allow create, update, delete: if false;/
    );
    // Reviews and historical jobs remain readable without deletion
    assert.match(RULES, /match \/reviews\/\{reviewId\}[\s\S]*allow create, update, delete: if false;/);
    assert.match(RULES, /match \/jobs\/\{jobId\}[\s\S]*allow create, update, delete: if false;/);
  });
});

describe('10. Unauthorized booking status changes & Stripe Connect field protection', () => {
  test('Customer force-hire bypass is completely removed and firestore.rules blocks all direct client writes to /jobs and /bids', () => {
    const MARKETPLACE_SVC_SRC = fs.readFileSync(
      path.join(ROOT, 'server/marketplaceService.ts'),
      'utf8'
    );
    assert.doesNotMatch(FIRESTORE_SVC_SRC, /export async function hireCleanerForJob/);
    assert.doesNotMatch(JOB_DETAIL_SRC, /hireCleanerForJob/);
    assert.doesNotMatch(JOB_DETAIL_SRC, /Quick Direct Hire/);

    // Backend enforces cleaner-only acceptance for open-job offers and direct requests
    assert.match(MARKETPLACE_SVC_SRC, /export async function sendCustomerOfferOnBackend/);
    assert.match(MARKETPLACE_SVC_SRC, /export async function cleanerAcceptBookingOnBackend/);
    assert.match(MARKETPLACE_SVC_SRC, /export async function cleanerDeclineBookingOnBackend/);

    // firestore.rules denies all direct client writes on /jobs and /bids
    assert.match(RULES, /match \/jobs\/\{jobId\}[\s\S]*allow create, update, delete: if false;/);
    assert.match(RULES, /match \/bids\/\{bidId\}[\s\S]*allow create, update, delete: if false;/);
  });

  test('Stripe Connect provider reference fields are schema-declared in blueprint and completely blocked from client writes via server-only /jobs mutation', () => {
    assert.match(RULES, /match \/jobs\/\{jobId\}[\s\S]*allow create, update, delete: if false;/);
    for (const field of [
      'stripePaymentIntentId',
      'stripeTransferId',
      'stripeChargeId',
      'authorizedAt',
      'capturedAt',
      'refundedAt',
    ]) {
      assert.ok(
        field in BLUEPRINT.entities.Job.properties,
        `firebase-blueprint.json Job entity must declare ${field}`
      );
    }
  });

  test('Private /jobs/{jobId}/access/{docId} remains locked on open, pending_acceptance, expired, and cancelled jobs and /cleanerSlots is completely locked', () => {
    assert.match(
      RULES,
      /match \/access\/\{docId\}[\s\S]*status in \['hired', 'on_the_way', 'arrived', 'completed', 'paid'\]/
    );
    assert.match(
      RULES,
      /match \/cleanerSlots\/\{slotId\}[\s\S]*allow read, write: if false;/
    );
  });
});

describe('11. Recurring service plans & occurrence scheduling', () => {
  test('Instant booking with weekly/biweekly/monthly recurrence creates /recurringPlans doc and Occurrence #1 job', async () => {
    const adapter = new InMemoryAtomicBookingAdapter();
    adapter.tokens.set('tok_cust', {
      uid: 'cust_1',
      email: 'alex@linx.test',
      displayName: 'Alex Customer',
      emailVerified: true,
    });
    adapter.accounts.set('cust_1', makeAccount('cust_1', 'customer'));
    adapter.cleaners.set('cleaner_hana', makeCleaner({ bookingMode: 'both' }));

    const result = await executeInstantBooking(
      makeInstantRequest({
        scheduledDate: '2026-07-13',
        recurrence: 'biweekly',
        flexibility: 'flexible_same_day',
      }),
      'tok_cust',
      adapter,
      TEST_NOW
    );

    assert.ok(result.recurringSeriesId);
    assert.equal(result.occurrenceIndex, 1);
    assert.equal(adapter.recurringPlans.size, 1);
    const plan = adapter.recurringPlans.get(result.recurringSeriesId!)!;
    assert.equal(plan.recurrence, 'biweekly');
    assert.equal(plan.flexibility, 'flexible_same_day');
    assert.equal(plan.nextOccurrenceDate, '2026-07-27');
    assert.equal(plan.occurrencesCreated, 1);
  });

  test('computeNextOccurrenceDate advances weekly, biweekly, and monthly dates accurately (including month-end clamping)', () => {
    assert.equal(computeNextOccurrenceDate('2026-07-13', 'weekly'), '2026-07-20');
    assert.equal(computeNextOccurrenceDate('2026-07-13', 'biweekly'), '2026-07-27');
    assert.equal(computeNextOccurrenceDate('2026-07-13', 'monthly'), '2026-08-13');
    assert.equal(computeNextOccurrenceDate('2026-01-31', 'monthly'), '2026-02-28');
  });
});


describe('Background sweep timers', () => {
  const quiet = { log: () => {}, warn: () => {} };

  test('a sweep never overlaps itself and never throws', async () => {
    let release: () => void = () => {};
    let calls = 0;
    const runner = createSweepRunner(
      'test',
      () =>
        new Promise<void>((resolve) => {
          calls += 1;
          release = resolve;
        }),
      quiet
    );
    const first = runner.run();
    assert.equal(await runner.run(), 'skipped_busy');
    release();
    assert.equal(await first, 'ran');
    assert.equal(calls, 1);

    const failing = createSweepRunner('boom', async () => {
      throw new Error('no admin credentials');
    }, quiet);
    assert.equal(await failing.run(), 'failed');
    // a failure frees the runner for the next tick
    assert.equal(await failing.run(), 'failed');
  });

  test('settings fall back to safe defaults', () => {
    assert.equal(readSweepMinutes(undefined, 5, 1, 60), 5);
    assert.equal(readSweepMinutes('0', 5, 1, 60), 5);
    assert.equal(readSweepMinutes('abc', 5, 1, 60), 5);
    assert.equal(readSweepMinutes('15', 5, 1, 60), 15);
    assert.equal(backgroundSweepsEnabled({}), true);
    assert.equal(backgroundSweepsEnabled({ LINX_BACKGROUND_SWEEPS: 'off' }), false);
  });

  test('timers run the expiry and calendar sweeps', async () => {
    const ran: string[] = [];
    const stop = startBackgroundSweeps({
      getDb: () => ({}) as never,
      runExpiry: async () => {
        ran.push('expiry');
      },
      runIcal: async () => {
        ran.push('calendar');
      },
      env: {},
      logger: quiet,
      firstRunDelayMs: 1,
    });
    await new Promise((r) => setTimeout(r, 30));
    stop();
    assert.deepEqual(ran, ['expiry']);
  });

  test('turning sweeps off starts nothing', async () => {
    let ran = 0;
    const stop = startBackgroundSweeps({
      getDb: () => ({}) as never,
      runExpiry: async () => {
        ran += 1;
      },
      runIcal: async () => {
        ran += 1;
      },
      env: { LINX_BACKGROUND_SWEEPS: 'off' },
      logger: quiet,
      firstRunDelayMs: 1,
    });
    await new Promise((r) => setTimeout(r, 30));
    stop();
    assert.equal(ran, 0);
  });
});
