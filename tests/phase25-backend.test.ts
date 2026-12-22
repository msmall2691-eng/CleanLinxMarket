/**
 * Automated Phase 2.5 Trusted Backend, CORS, Privacy Split, OIDC, & Migration Test Suite
 *
 * Run with:
 *   npx tsx --test tests/phase25-backend.test.ts
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createLinxApp } from '../server.ts';
import { buildAllowedCorsOrigins } from '../server/cors.ts';
import { buildCleanerAlertMessage } from '../server/cleanerAlerts.ts';
import {
  InstantBookingError,
  type VerifiedAuthIdentity,
} from '../server/instantBookingService.ts';
import {
  addJobPhotosOnBackend,
  buildDefaultCleanerProfile,
  cleanerAcceptBookingOnBackend,
  claimFixedPriceJobOnBackend,
  createMarketplaceJobOnBackend,
  getCleanerPublicAvailability,
  migrateUserAccountRole,
  releaseJobPaymentOnBackend,
  sendCustomerOfferOnBackend,
  submitCleanerReviewOnBackend,
  submitCleanerIdDocumentOnBackend,
  submitJobBidOnBackend,
  updateCleanerExecutionStatusOnBackend,
  updateCleanerProfileOnBackend,
  type MarketplaceAdapter,
} from '../server/marketplaceService.ts';
import { evaluateInstantBookingEligibility } from '../src/lib/bookingEligibility.ts';
import { getExecutionWindowOpensAt, isExecutionWindowOpen } from '../src/lib/executionWindow.ts';
import { runPhase25Migration } from '../server/legacyMigration.ts';
import { type ExpirationSweepAdapter } from '../server/expirationService.ts';
import type {
  AccountRole,
  CleanerPrivateVerification,
  CleanerProfile,
  CleanerReview,
  CleanerSlotReservation,
  Job,
  JobBid,
  JobPhoto,
  JobStatus,
  LedgerEntry,
  MarketplaceNotification,
  Property,
  RecurringServicePlan,
  UserAccount,
} from '../src/types/linx.ts';

const TEST_NOW = new Date('2026-07-10T10:00:00.000Z');

function makeUser(uid: string, role: UserAccount['role'], displayName = uid): UserAccount {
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

function makeCleaner(uid: string, overrides: Partial<CleanerProfile> = {}): CleanerProfile {
  return {
    ...buildDefaultCleanerProfile(uid, 'Hana Solberg'),
    serviceTowns: ['Portland, ME', 'South Portland, ME'],
    bookingMode: 'both',
    idVerified: true,
    backgroundCheckStatus: 'verified',
    insuranceStatus: 'verified',
    ...overrides,
  };
}

class InMemoryMarketplaceAdapter implements MarketplaceAdapter {
  tokens = new Map<string, VerifiedAuthIdentity>();
  accounts = new Map<string, UserAccount>();
  properties = new Map<string, Property>();
  cleaners = new Map<string, CleanerProfile>();
  privateVerifs = new Map<string, CleanerPrivateVerification>();
  slots = new Map<string, CleanerSlotReservation>();
  jobs = new Map<string, Job>();
  accessDocs = new Map<string, Record<string, unknown>>();
  bids = new Map<string, Map<string, JobBid>>();
  photos = new Map<string, Map<string, JobPhoto>>();
  recurringPlans = new Map<string, RecurringServicePlan>();
  reviews = new Map<string, CleanerReview>();
  ledgerEntries = new Map<string, LedgerEntry>();
  notifications = new Map<string, MarketplaceNotification>();

  async verifyIdToken(idToken: string): Promise<VerifiedAuthIdentity> {
    const id = this.tokens.get(idToken);
    if (!id) {
      throw new InstantBookingError(401, 'INVALID_AUTH_TOKEN', 'Invalid token.');
    }
    return id;
  }

  async getUserAccount(uid: string): Promise<UserAccount | null> {
    return this.accounts.get(uid) || null;
  }

  async getProperty(propertyId: string): Promise<Property | null> {
    return this.properties.get(propertyId) || null;
  }

  async getCleanerProfile(cleanerId: string): Promise<CleanerProfile | null> {
    const pub = this.cleaners.get(cleanerId);
    if (!pub) return null;
    const priv = this.privateVerifs.get(cleanerId);
    if (!priv) return pub;
    return {
      ...pub,
      blockedDates: priv.blockedDates ?? pub.blockedDates,
      insuranceCarrier: priv.insuranceCarrier || pub.insuranceCarrier,
      insurancePolicyNumber: priv.insurancePolicyNumber || pub.insurancePolicyNumber,
      insuranceCertificateUrl: priv.insuranceCertificateUrl || pub.insuranceCertificateUrl,
    };
  }

  async getCleanerPrivateVerification(
    cleanerId: string
  ): Promise<CleanerPrivateVerification | null> {
    return this.privateVerifs.get(cleanerId) || null;
  }

  async listCleanerSlotsForDate(
    cleanerId: string,
    scheduledDate: string
  ): Promise<CleanerSlotReservation[]> {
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

  async getJob(jobId: string): Promise<Job | null> {
    return this.jobs.get(jobId) || null;
  }

  async getJobBid(jobId: string, bidId: string): Promise<JobBid | null> {
    return this.bids.get(jobId)?.get(bidId) || null;
  }

  async listJobBids(jobId: string): Promise<JobBid[]> {
    return Array.from(this.bids.get(jobId)?.values() || []);
  }

  async getRecurringPlan(planId: string): Promise<RecurringServicePlan | null> {
    return this.recurringPlans.get(planId) || null;
  }

  async commitAccountMigration(params: {
    uid: string;
    targetRole: AccountRole;
    archiveExistingProfile: boolean;
    reactivateExistingProfile: boolean;
    createDefaultProfile?: Omit<CleanerProfile, 'createdAt' | 'updatedAt'>;
  }): Promise<UserAccount> {
    const existing = this.accounts.get(params.uid);
    if (!existing) throw new InstantBookingError(404, 'ACCOUNT_NOT_FOUND', 'Not found.');
    const updated: UserAccount = {
      ...existing,
      role: params.targetRole,
      activeView: params.targetRole === 'cleaner' ? 'cleaner' : 'host',
    };
    this.accounts.set(params.uid, updated);

    const cleaner = this.cleaners.get(params.uid);
    if (params.archiveExistingProfile && cleaner) {
      this.cleaners.set(params.uid, {
        ...cleaner,
        marketplaceActive: false,
        isSoloVerified: false,
      });
    }
    if (params.targetRole === 'cleaner') {
      if (cleaner && params.reactivateExistingProfile) {
        this.cleaners.set(params.uid, { ...cleaner, marketplaceActive: true });
      } else if (!cleaner && params.createDefaultProfile) {
        this.cleaners.set(params.uid, params.createDefaultProfile as CleanerProfile);
      }
    }
    return updated;
  }

  async commitInitializeCleanerProfile(
    profile: Omit<CleanerProfile, 'createdAt' | 'updatedAt'>
  ): Promise<CleanerProfile> {
    const existing = this.cleaners.get(profile.uid);
    if (existing) return existing;
    const created = profile as CleanerProfile;
    this.cleaners.set(profile.uid, created);
    return created;
  }

  async commitUpdateCleanerProfile(params: {
    cleanerId: string;
    publicPatch: Record<string, unknown>;
    privatePatch?: Record<string, unknown>;
  }): Promise<{
    publicProfile: CleanerProfile;
    privateVerification: CleanerPrivateVerification | null;
  }> {
    const pub = this.cleaners.get(params.cleanerId);
    if (!pub) throw new InstantBookingError(404, 'CLEANER_PROFILE_NOT_FOUND', 'Not found.');
    const nextPub = { ...pub, ...params.publicPatch } as CleanerProfile;
    this.cleaners.set(params.cleanerId, nextPub);

    let nextPriv = this.privateVerifs.get(params.cleanerId) || null;
    if (params.privatePatch) {
      nextPriv = {
        ...(nextPriv || { uid: params.cleanerId }),
        ...params.privatePatch,
      } as CleanerPrivateVerification;
      this.privateVerifs.set(params.cleanerId, nextPriv);
    }
    return { publicProfile: nextPub, privateVerification: nextPriv };
  }

  async commitCreateMarketplaceJob(params: {
    jobId: string;
    jobDoc: Record<string, unknown>;
    accessDoc: Record<string, unknown>;
    photoDocs: { photoId: string; data: Record<string, unknown> }[];
    recurringPlan?: { planId: string; data: Record<string, unknown> };
    notification?: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void> {
    this.jobs.set(params.jobId, { id: params.jobId, ...(params.jobDoc as Omit<Job, 'id'>) });
    this.accessDocs.set(params.jobId, params.accessDoc);
    const photoMap = new Map<string, JobPhoto>();
    for (const p of params.photoDocs) {
      photoMap.set(p.photoId, { id: p.photoId, ...(p.data as Omit<JobPhoto, 'id'>) });
    }
    this.photos.set(params.jobId, photoMap);
    if (params.recurringPlan) {
      this.recurringPlans.set(params.recurringPlan.planId, {
        id: params.recurringPlan.planId,
        ...(params.recurringPlan.data as Omit<RecurringServicePlan, 'id'>),
      });
    }
    if (params.notification) {
      this.notifications.set(params.notification.notificationId, {
        id: params.notification.notificationId,
        ...params.notification.data,
      });
    }
  }

  async commitUpdateOpenJob(params: {
    jobId: string;
    patch: Record<string, unknown>;
    expectedStatuses: JobStatus[];
  }): Promise<Job> {
    const existing = this.jobs.get(params.jobId)!;
    const updated = { ...existing, ...params.patch } as Job;
    this.jobs.set(params.jobId, updated);
    return updated;
  }

  async commitCancelJob(params: {
    jobId: string;
    expectedStatuses: JobStatus[];
    slotIdsHint: string[];
    notification?: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void> {
    const job = this.jobs.get(params.jobId)!;
    this.jobs.set(params.jobId, {
      ...job,
      status: 'cancelled',
      invitedCleanerId: '',
      selectedBidId: '',
      acceptanceExpiresAt: '',
    });
    for (const sId of params.slotIdsHint) {
      this.slots.delete(sId);
    }
    for (const [k, s] of this.slots.entries()) {
      if (s.jobId === params.jobId) this.slots.delete(k);
    }
    if (params.notification) {
      this.notifications.set(params.notification.notificationId, {
        id: params.notification.notificationId,
        ...params.notification.data,
      });
    }
  }

  async commitSubmitBid(params: {
    jobId: string;
    bidId: string;
    bidDoc: Record<string, unknown>;
  }): Promise<void> {
    const map = this.bids.get(params.jobId) || new Map<string, JobBid>();
    const prev = map.get(params.bidId);
    if (prev && (prev.status === 'pending' || prev.status === 'offer_sent')) {
      throw new InstantBookingError(409, 'DUPLICATE_BID', 'Duplicate active bid.');
    }
    map.set(params.bidId, { id: params.bidId, ...(params.bidDoc as Omit<JobBid, 'id'>) });
    this.bids.set(params.jobId, map);
  }

  async commitWithdrawBid(params: {
    jobId: string;
    bidId: string;
    cleanerId: string;
  }): Promise<void> {
    const bid = this.bids.get(params.jobId)?.get(params.bidId);
    if (!bid) throw new InstantBookingError(404, 'BID_NOT_FOUND', 'Not found.');
    bid.status = 'withdrawn';
  }

  async commitSendOffer(params: {
    jobId: string;
    bidId: string;
    cleanerId: string;
    acceptanceExpiresAt: string;
    acceptanceExpiresAtTimestamp: unknown;
    notification: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void> {
    const job = this.jobs.get(params.jobId)!;
    this.jobs.set(params.jobId, {
      ...job,
      invitedCleanerId: params.cleanerId,
      selectedBidId: params.bidId,
      acceptanceExpiresAt: params.acceptanceExpiresAt,
      acceptanceExpiresAtTimestamp: params.acceptanceExpiresAtTimestamp,
    });
    const bid = this.bids.get(params.jobId)!.get(params.bidId)!;
    bid.status = 'offer_sent';
    bid.offerExpiresAt = params.acceptanceExpiresAt;
    this.notifications.set(params.notification.notificationId, {
      id: params.notification.notificationId,
      ...params.notification.data,
    });
  }

  async commitCleanerAcceptBooking(params: {
    jobId: string;
    cleanerId: string;
    cleanerName: string;
    claim?: boolean;
    selectedBidId?: string;
    agreedPrice: number;
    confirmedAt: string;
    slotDocs: { slotId: string; data: Record<string, unknown> }[];
    notification: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<{ slotReservationIds: string[]; agreedPrice: number }> {
    if (params.claim) {
      const current = this.jobs.get(params.jobId);
      if (!current || current.status !== 'open' || current.allowBids !== false || current.assignedCleanerId) {
        throw new InstantBookingError(409, 'JOB_ALREADY_TAKEN', 'Someone else just booked this clean.');
      }
    }
    for (const s of params.slotDocs) {
      if (this.slots.has(s.slotId)) {
        throw new InstantBookingError(409, 'SCHEDULE_CONFLICT', 'Slot already taken.');
      }
    }
    for (const s of params.slotDocs) {
      this.slots.set(s.slotId, s.data as unknown as CleanerSlotReservation);
    }
    const job = this.jobs.get(params.jobId)!;
    const slotReservationIds = params.slotDocs.map((s) => s.slotId);
    this.jobs.set(params.jobId, {
      ...job,
      status: 'hired',
      assignedCleanerId: params.cleanerId,
      assignedCleanerName: params.cleanerName,
      agreedPrice: params.agreedPrice,
      confirmedAt: params.confirmedAt,
      slotReservationIds,
    });
    const map = this.bids.get(params.jobId);
    if (map) {
      for (const [id, bid] of map.entries()) {
        if (id === params.selectedBidId) bid.status = 'accepted';
        else if (bid.status === 'pending' || bid.status === 'offer_sent') bid.status = 'declined';
      }
    }
    this.notifications.set(params.notification.notificationId, {
      id: params.notification.notificationId,
      ...params.notification.data,
    });
    return { slotReservationIds, agreedPrice: params.agreedPrice };
  }

  async commitCleanerDeclineBooking(params: {
    jobId: string;
    cleanerId: string;
    bidId?: string;
    declinedAt: string;
    notification: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void> {
    const job = this.jobs.get(params.jobId)!;
    if (job.status === 'pending_acceptance') {
      this.jobs.set(params.jobId, { ...job, status: 'cancelled', declinedAt: params.declinedAt });
    } else {
      this.jobs.set(params.jobId, {
        ...job,
        invitedCleanerId: '',
        selectedBidId: '',
        acceptanceExpiresAt: '',
      });
    }
    this.notifications.set(params.notification.notificationId, {
      id: params.notification.notificationId,
      ...params.notification.data,
    });
  }

  async commitExecutionStatus(params: {
    jobId: string;
    cleanerId: string;
    expectedCurrentStatus: JobStatus;
    nextStatus: 'on_the_way' | 'arrived' | 'completed';
    timestampField: 'onTheWayAt' | 'arrivedAt' | 'completedAt';
    timestampIso: string;
    incrementCompletedJobs: boolean;
    notification: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void> {
    const job = this.jobs.get(params.jobId)!;
    this.jobs.set(params.jobId, {
      ...job,
      status: params.nextStatus,
      [params.timestampField]: params.timestampIso,
    });
    if (params.incrementCompletedJobs) {
      const c = this.cleaners.get(params.cleanerId);
      if (c) c.completedJobsCount += 1;
    }
    this.notifications.set(params.notification.notificationId, {
      id: params.notification.notificationId,
      ...params.notification.data,
    });
  }

  async commitJobPhotos(params: {
    jobId: string;
    photoDocs: { photoId: string; data: Record<string, unknown> }[];
  }): Promise<JobPhoto[]> {
    const map = this.photos.get(params.jobId) || new Map<string, JobPhoto>();
    const created: JobPhoto[] = [];
    for (const p of params.photoDocs) {
      const docObj = { id: p.photoId, ...(p.data as Omit<JobPhoto, 'id'>) };
      map.set(p.photoId, docObj);
      created.push(docObj);
    }
    this.photos.set(params.jobId, map);
    const job = this.jobs.get(params.jobId)!;
    this.jobs.set(params.jobId, { ...job, photoCount: map.size });
    return created;
  }

  async commitUpdateJobPhotoMeta(params: {
    jobId: string;
    photoId: string;
    patch: { roomLabel: string; focusArea: string; sortOrder: number };
  }): Promise<void> {
    const photo = this.photos.get(params.jobId)?.get(params.photoId);
    if (!photo) throw new InstantBookingError(404, 'PHOTO_NOT_FOUND', 'Not found.');
    Object.assign(photo, params.patch);
  }

  async commitDeleteJobPhoto(params: { jobId: string; photoId: string }): Promise<void> {
    const map = this.photos.get(params.jobId);
    if (!map || !map.has(params.photoId)) {
      throw new InstantBookingError(404, 'PHOTO_NOT_FOUND', 'Not found.');
    }
    map.delete(params.photoId);
    const job = this.jobs.get(params.jobId)!;
    this.jobs.set(params.jobId, { ...job, photoCount: map.size });
  }

  async commitReleasePayment(params: {
    jobId: string;
    hostId: string;
    paidAt: string;
    ledgerEntry: Omit<LedgerEntry, 'id' | 'createdAt'>;
    notification: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void> {
    if (this.ledgerEntries.has(params.ledgerEntry.entryId)) {
      throw new InstantBookingError(409, 'DUPLICATE_PAYMENT_LEDGER', 'Already paid.');
    }
    const job = this.jobs.get(params.jobId)!;
    this.jobs.set(params.jobId, {
      ...job,
      status: 'paid',
      paymentStatus: 'recorded_manual',
      paidAt: params.paidAt,
    });
    this.ledgerEntries.set(params.ledgerEntry.entryId, {
      id: params.ledgerEntry.entryId,
      ...params.ledgerEntry,
    });
    this.notifications.set(params.notification.notificationId, {
      id: params.notification.notificationId,
      ...params.notification.data,
    });
  }

  async commitCleanerReview(params: {
    reviewId: string;
    reviewDoc: Omit<CleanerReview, 'id' | 'createdAt'>;
  }): Promise<void> {
    if (this.reviews.has(params.reviewId)) {
      throw new InstantBookingError(409, 'REVIEW_ALREADY_EXISTS', 'Review already exists.');
    }
    this.reviews.set(params.reviewId, { id: params.reviewId, ...params.reviewDoc });
  }

  async commitUpdateRecurringPlan(params: {
    planId: string;
    hostId: string;
    patch: Record<string, unknown>;
  }): Promise<RecurringServicePlan> {
    const plan = this.recurringPlans.get(params.planId);
    if (!plan) throw new InstantBookingError(404, 'PLAN_NOT_FOUND', 'Not found.');
    if (plan.hostId !== params.hostId) throw new InstantBookingError(403, 'FORBIDDEN', 'Forbidden.');
    const updated = { ...plan, ...params.patch } as RecurringServicePlan;
    this.recurringPlans.set(params.planId, updated);
    return updated;
  }
}

function seedMarketplaceAdapter(): InMemoryMarketplaceAdapter {
  const adapter = new InMemoryMarketplaceAdapter();
  adapter.tokens.set('tok_cust', {
    uid: 'cust_1',
    email: 'cust_1@linx.test',
    displayName: 'Alex Customer',
    emailVerified: true,
  });
  adapter.tokens.set('tok_cleaner', {
    uid: 'cleaner_hana',
    email: 'hana@linx.test',
    displayName: 'Hana Solberg',
    emailVerified: true,
  });
  adapter.tokens.set('tok_both', {
    uid: 'legacy_both',
    email: 'both@linx.test',
    displayName: 'Legacy Both',
    emailVerified: true,
  });
  adapter.tokens.set('tok_unverified', {
    uid: 'unverified_1',
    email: 'unverified@linx.test',
    displayName: 'Unverified',
    emailVerified: false,
  });

  adapter.accounts.set('cust_1', makeUser('cust_1', 'customer', 'Alex Customer'));
  adapter.accounts.set('cleaner_hana', makeUser('cleaner_hana', 'cleaner', 'Hana Solberg'));
  adapter.accounts.set('legacy_both', makeUser('legacy_both', 'both', 'Legacy Both'));
  adapter.accounts.set('unverified_1', makeUser('unverified_1', 'customer', 'Unverified'));

  adapter.properties.set('prop_harbor', {
    id: 'prop_harbor',
    hostId: 'cust_1',
    name: 'Harbor Loft',
    town: 'Portland, ME',
    streetAddress: '14 Harbor Rd, Portland, ME',
    gateCode: '9042#',
    accessNotes: 'Side porch box',
    beds: 2,
    baths: 1,
    sqft: 1100,
    propertyType: 'airbnb_str',
    icalUrl: '',
    icalConnected: false,
    lastSyncedAt: '',
    defaultCleanerId: '',
    defaultCleanerName: '',
    defaultPrice: 185,
    ianaTimezone: 'America/New_York',
  });

  adapter.cleaners.set('cleaner_hana', makeCleaner('cleaner_hana'));
  adapter.cleaners.set('legacy_both', makeCleaner('legacy_both', { displayName: 'Legacy Both Cleaner' }));
  adapter.privateVerifs.set('cleaner_hana', {
    uid: 'cleaner_hana',
    insurancePolicyNumber: 'SECRET-POL-1234',
    insuranceCertificateUrl: 'data:application/pdf;base64,SECRET',
    blockedDates: ['2026-07-29'],
  });
  return adapter;
}

describe('Phase 2.5 Restricted CORS & OIDC Expiration Endpoint', () => {
  test('CORS allows configured AI Studio origins and blocks untrusted origins with 403', async () => {
    const origins = buildAllowedCorsOrigins({ nodeEnv: 'production' });
    assert.equal(
      origins.has('https://ais-dev-bwybhqmxn5zwjqoyl3zf2p-582242294249.us-west1.run.app'),
      true
    );
    assert.equal(
      origins.has('https://ais-pre-bwybhqmxn5zwjqoyl3zf2p-582242294249.us-west1.run.app'),
      true
    );

    const adapter = seedMarketplaceAdapter();
    const expAdapter: ExpirationSweepAdapter = {
      listPendingAcceptanceJobs: async () => [],
      listOpenJobsWithActiveOffer: async () => [],
      expireDirectRequest: async () => 'already_processed',
      expireOpenJobOffer: async () => 'already_processed',
    };

    let oidcCalls = 0;
    const app = createLinxApp({
      marketplaceAdapter: adapter,
      createExpirationAdapter: () => expAdapter,
      schedulerOidcAudience: 'https://linx-api-us-east1.run.app',
      schedulerServiceAccountEmail: 'linx-scheduler@linx-marketplace.iam.gserviceaccount.com',
      verifySchedulerOidc: async ({ bearerToken, expectedAudience, expectedServiceAccountEmail }) => {
        oidcCalls += 1;
        if (
          bearerToken === 'valid_oidc_jwt' &&
          expectedAudience === 'https://linx-api-us-east1.run.app' &&
          expectedServiceAccountEmail === 'linx-scheduler@linx-marketplace.iam.gserviceaccount.com'
        ) {
          return {
            email: 'linx-scheduler@linx-marketplace.iam.gserviceaccount.com',
            subject: 'sub_scheduler',
            audience: expectedAudience,
          };
        }
        return null;
      },
    });

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;

      const allowedOrigin = 'https://ais-pre-bwybhqmxn5zwjqoyl3zf2p-582242294249.us-west1.run.app';
      const okCors = await fetch(`${base}/api/health`, {
        headers: { Origin: allowedOrigin },
      });
      assert.equal(okCors.status, 200);
      assert.equal(okCors.headers.get('access-control-allow-origin'), allowedOrigin);

      const evilCors = await fetch(`${base}/api/health`, {
        headers: { Origin: 'https://evil-attacker.example' },
      });
      assert.equal(evilCors.status, 403);
      assert.equal(evilCors.headers.get('access-control-allow-origin'), null);

      // Cloud Scheduler OIDC Bearer token succeeds without Origin
      const oidcOk = await fetch(`${base}/api/internal/expire-bookings`, {
        method: 'POST',
        headers: { Authorization: 'Bearer valid_oidc_jwt' },
      });
      assert.equal(oidcOk.status, 200);
      assert.equal(oidcCalls, 1);

      // Invalid OIDC Bearer falls back to Firebase check and fails 401
      const oidcBad = await fetch(`${base}/api/internal/expire-bookings`, {
        method: 'POST',
        headers: { Authorization: 'Bearer forged_oidc_jwt' },
      });
      assert.equal(oidcBad.status, 401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Phase 2.5 Account Role Migration & Verification Privacy Split', () => {
  test('Legacy Both -> Customer archives cleaner profile preserving history; role escalation blocked 403', async () => {
    const adapter = seedMarketplaceAdapter();

    const migrated = await migrateUserAccountRole('customer', 'tok_both', adapter);
    assert.equal(migrated.role, 'customer');
    assert.equal(migrated.activeView, 'host');
    const archivedCleaner = adapter.cleaners.get('legacy_both')!;
    assert.equal(archivedCleaner.marketplaceActive, false);
    assert.equal(archivedCleaner.isSoloVerified, false);

    // Established customer cannot switch to cleaner
    await assert.rejects(
      () => migrateUserAccountRole('cleaner', 'tok_cust', adapter),
      (err: unknown) => err instanceof InstantBookingError && err.statusCode === 403 && err.code === 'ROLE_ESCALATION_FORBIDDEN'
    );
  });

  test('PATCH /api/cleaner-profiles/me blocks self-verification and isolates private insurance/blockedDates', async () => {
    const adapter = seedMarketplaceAdapter();

    // Attempt to tamper with protected fields -> 403
    for (const forbiddenBody of [
      { idVerified: true },
      { completedJobsCount: 99 },
      { isSoloVerified: true },
      { backgroundCheckStatus: 'verified' },
      { insuranceStatus: 'verified' },
    ]) {
      await assert.rejects(
        () => updateCleanerProfileOnBackend(forbiddenBody, 'tok_cleaner', adapter),
        (err: unknown) => err instanceof InstantBookingError && err.statusCode === 403
      );
    }

    // Legitimate update separates sensitive fields into private subcollection and resets insuranceStatus to pending
    const res = await updateCleanerProfileOnBackend(
      {
        bio: 'Updated bio text',
        insuranceCarrier: 'Hiscox',
        insurancePolicyNumber: 'POL-PRIVATE-888',
        insuranceCertificateUrl: 'data:application/pdf;base64,NEWCERT',
        blockedDates: ['2026-08-01'],
      },
      'tok_cleaner',
      adapter
    );

    assert.equal(res.publicProfile.bio, 'Updated bio text');
    assert.equal(res.publicProfile.insuranceStatus, 'pending');
    assert.equal(res.publicProfile.insuranceVerifiedAt, '');
    assert.equal(
      (adapter.cleaners.get('cleaner_hana') as unknown as Record<string, unknown>).insurancePolicyNumber,
      undefined
    );
    assert.equal(res.privateVerification?.insurancePolicyNumber, 'POL-PRIVATE-888');
    assert.deepEqual(res.privateVerification?.blockedDates, ['2026-08-01']);
  });

  test('GET /api/cleaners/:cleanerId/availability returns non-PII busy intervals without exposing host/job/address', async () => {
    const adapter = seedMarketplaceAdapter();
    adapter.slots.set('cleaner_hana__2026-07-13__s20', {
      slotId: 'cleaner_hana__2026-07-13__s20',
      cleanerId: 'cleaner_hana',
      hostId: 'cust_secret',
      jobId: 'job_secret_99',
      scheduledDate: '2026-07-13',
      hourBucket: 10,
      slotBucket: 20,
      slotType: 'appointment',
      timeWindow: '10:00 AM - 12:00 PM',
    });

    const avail = await getCleanerPublicAvailability('cleaner_hana', '2026-07-13', 'tok_cust', adapter);
    const json = JSON.stringify(avail);
    assert.equal(json.includes('cust_secret'), false);
    assert.equal(json.includes('job_secret_99'), false);
    assert.equal(json.includes('SECRET-POL'), false);
    assert.deepEqual(avail.busyIntervals, [
      { startMinute: 600, endMinute: 630, slotType: 'appointment' },
    ]);

    const blockedAvail = await getCleanerPublicAvailability('cleaner_hana', '2026-07-29', 'tok_cust', adapter);
    assert.equal(blockedAvail.blocked, true);
    assert.equal(blockedAvail.dayAvailable, false);
  });
});

describe('Phase 2.5 End-to-End Trusted Marketplace Lifecycle', () => {
  test('Open job -> deterministic cleaner bid -> customer offer -> cleaner accept -> completion proof -> payout & tip -> review', async () => {
    const adapter = seedMarketplaceAdapter();
    const app = createLinxApp({ marketplaceAdapter: adapter });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;

      // 1. Customer creates open job via HTTP
      const createRes = await fetch(`${base}/api/jobs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_cust',
        },
        body: JSON.stringify({
          propertyId: 'prop_harbor',
          propertyName: 'Harbor Loft',
          town: 'Portland, ME',
          streetAddress: '14 Harbor Rd, Portland, ME',
          gateCode: '9042#',
          beds: 2,
          baths: 1,
          sqft: 1100,
          cleanType: 'turnover',
          scheduledDate: '2026-07-20',
          timeWindow: '10:00 AM - 12:00 PM',
          postedPrice: 200,
          allowBids: true,
        }),
      });
      assert.equal(createRes.status, 201);
      const { jobId } = (await createRes.json()) as { jobId: string };

      // 2. Cleaner submits bid -> server derives verification flags & rejects duplicate
      const bidOut = await submitJobBidOnBackend(
        jobId,
        { bidAmount: 215, bidType: 'custom_bid', message: 'Includes eco supplies' },
        'tok_cleaner',
        adapter
      );
      assert.equal(bidOut.bidId, `${jobId}__cleaner_hana`);
      const storedBid = adapter.bids.get(jobId)!.get(bidOut.bidId)!;
      assert.equal(storedBid.idVerified, true);
      assert.equal(storedBid.backgroundChecked, true);

      await assert.rejects(
        () => submitJobBidOnBackend(jobId, { bidAmount: 215, bidType: 'custom_bid' }, 'tok_cleaner', adapter),
        (err: unknown) => err instanceof InstantBookingError && err.code === 'DUPLICATE_BID'
      );

      // 3a. With card payments on, a cleaner who can't be paid can't be hired or accept.
      const priorStripeKey = process.env.STRIPE_SECRET_KEY;
      const withStripeOn = async (fn: () => Promise<void>) => {
        process.env.STRIPE_SECRET_KEY = 'sk_test_dummy_for_payout_gate';
        try {
          await fn();
        } finally {
          if (priorStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
          else process.env.STRIPE_SECRET_KEY = priorStripeKey;
        }
      };
      const isPayoutsNotReady = (err: unknown) =>
        err instanceof InstantBookingError && err.statusCode === 409 && err.code === 'CLEANER_PAYOUTS_NOT_READY';
      await withStripeOn(async () => {
        await assert.rejects(
          () => sendCustomerOfferOnBackend(jobId, bidOut.bidId, 'tok_cust', adapter, TEST_NOW),
          isPayoutsNotReady
        );
      });

      // 3. Customer sends offer; Cleaner accepts with authoritative agreedPrice = 215
      await sendCustomerOfferOnBackend(jobId, bidOut.bidId, 'tok_cust', adapter, TEST_NOW);
      await withStripeOn(async () => {
        await assert.rejects(
          () =>
            cleanerAcceptBookingOnBackend(
              jobId,
              bidOut.bidId,
              'tok_cleaner',
              adapter,
              new Date('2026-07-10T12:00:00.000Z')
            ),
          isPayoutsNotReady
        );
      });
      // Once payouts are set up, the same accept goes through with card payments on.
      adapter.accounts.set('cleaner_hana', {
        ...adapter.accounts.get('cleaner_hana')!,
        stripeConnectAccountId: 'acct_test_hana',
        stripeConnectChargesEnabled: true,
        stripeConnectPayoutsEnabled: true,
      });
      let acceptOut!: Awaited<ReturnType<typeof cleanerAcceptBookingOnBackend>>;
      await withStripeOn(async () => {
        acceptOut = await cleanerAcceptBookingOnBackend(
        jobId,
        bidOut.bidId,
        'tok_cleaner',
        adapter,
        new Date('2026-07-10T12:00:00.000Z')
      );
      });
      assert.equal(acceptOut.status, 'hired');
      assert.equal(acceptOut.agreedPrice, 215);
      assert.equal(acceptOut.slotReservationIds.length, 4);

      // 4. Cleaner progresses on_the_way -> arrived -> uploads completion_proof -> completed
      const statusHeaders = {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_cleaner',
      };
      // Proof before arrived must fail 409
      await assert.rejects(
        () =>
          addJobPhotosOnBackend(
            jobId,
            [{ roomLabel: 'Kitchen', focusArea: 'Done', imageDataUrl: 'data:image/png;base64,AAAA' }],
            'completion_proof',
            'tok_cleaner',
            adapter
          ),
        (err: unknown) => err instanceof InstantBookingError && err.code === 'PROOF_NOT_ALLOWED_YET'
      );

      assert.equal(
        (await fetch(`${base}/api/jobs/${jobId}/status`, {
          method: 'POST',
          headers: statusHeaders,
          body: JSON.stringify({ status: 'on_the_way' }),
        })).status,
        200
      );
      assert.equal(
        (await fetch(`${base}/api/jobs/${jobId}/status`, {
          method: 'POST',
          headers: statusHeaders,
          body: JSON.stringify({ status: 'arrived' }),
        })).status,
        200
      );
      const proof = await addJobPhotosOnBackend(
        jobId,
        [{ roomLabel: 'Kitchen', focusArea: 'Done', imageDataUrl: 'data:image/png;base64,BBBBBBBB' }],
        'completion_proof',
        'tok_cleaner',
        adapter
      );
      assert.equal(proof[0].photoRole, 'completion_proof');

      assert.equal(
        (await fetch(`${base}/api/jobs/${jobId}/status`, {
          method: 'POST',
          headers: statusHeaders,
          body: JSON.stringify({ status: 'completed' }),
        })).status,
        200
      );

      // 5a. With card payments switched on, a host cannot mark the job paid without paying.
      const priorStripeKeyForRelease = process.env.STRIPE_SECRET_KEY;
      process.env.STRIPE_SECRET_KEY = 'sk_test_dummy_for_manual_release_guard';
      try {
        await assert.rejects(
          () => releaseJobPaymentOnBackend(jobId, 'tok_cust', adapter, TEST_NOW),
          (err: unknown) =>
            err instanceof InstantBookingError &&
            err.statusCode === 409 &&
            err.code === 'CARD_PAYMENT_REQUIRED'
        );
      } finally {
        if (priorStripeKeyForRelease === undefined) delete process.env.STRIPE_SECRET_KEY;
        else process.env.STRIPE_SECRET_KEY = priorStripeKeyForRelease;
      }

      // 5. Customer releases payment (server calculates 10% platform fee = 2150c, net = 19350c)
      const payOut = await releaseJobPaymentOnBackend(jobId, 'tok_cust', adapter, TEST_NOW);
      assert.equal(payOut.cleanerNetCents, 19350);
      assert.equal(adapter.ledgerEntries.get(payOut.ledgerEntryId)?.platformFeeCents, 2150);

      // Duplicate payout rejected 409
      await assert.rejects(
        () => releaseJobPaymentOnBackend(jobId, 'tok_cust', adapter, TEST_NOW),
        (err: unknown) => err instanceof InstantBookingError && err.statusCode === 409
      );

      // 6. Customer submits review; duplicate rejected 409
      const rev = await submitCleanerReviewOnBackend(
        jobId,
        {
          rating: 5,
          thoroughnessRating: 5,
          punctualityRating: 5,
          communicationRating: 5,
          wouldRebook: true,
          comment: 'Spotless turnaround!',
        },
        'tok_cust',
        adapter
      );
      assert.equal(rev.reviewId, `rev_${jobId}`);
      await assert.rejects(
        () =>
          submitCleanerReviewOnBackend(
            jobId,
            {
              rating: 5,
              thoroughnessRating: 5,
              punctualityRating: 5,
              communicationRating: 5,
              wouldRebook: true,
            },
            'tok_cust',
            adapter
          ),
        (err: unknown) => err instanceof InstantBookingError && err.code === 'REVIEW_ALREADY_EXISTS'
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Phase 2.5 One-Time Data Migration Script (runPhase25Migration)', () => {
  test('Dry-run reports accurate counts without mutating; Apply splits private fields, archives customer cleaners, backfills timestamps & slots', async () => {
    const store = new Map<string, Record<string, unknown>>();
    store.set('users/legacy_cust', { role: 'customer' });
    store.set('users/active_clean', { role: 'cleaner' });
    store.set('cleanerProfiles/legacy_cust', {
      uid: 'legacy_cust',
      isSoloVerified: true,
      insurancePolicyNumber: 'POL-ARCHIVE',
    });
    store.set('cleanerProfiles/active_clean', {
      uid: 'active_clean',
      isSoloVerified: true,
      insurancePolicyNumber: 'POL-SECRET',
      insuranceCertificateUrl: 'https://example.com/coi.pdf',
      blockedDates: ['2026-08-10'],
    });
    store.set('jobs/job_req', {
      status: 'pending_acceptance',
      acceptanceExpiresAt: '2026-07-15T12:00:00.000Z',
    });
    store.set('jobs/job_req/photos/p1', {
      roomLabel: 'Kitchen',
    });
    store.set('jobs/job_active', {
      status: 'hired',
      hostId: 'legacy_cust',
      assignedCleanerId: 'active_clean',
      scheduledDate: '2026-07-20',
      timeWindow: '10:00 AM - 11:00 AM',
    });
    store.set('jobs/job_open', {
      status: 'open',
      invitedCleanerId: 'active_clean',
      acceptanceExpiresAt: '2026-07-16T12:00:00.000Z',
    });
    store.set('jobs/job_open/bids/b1', {
      status: 'offer_sent',
      offerExpiresAt: '2026-07-16T12:00:00.000Z',
    });
    store.set('cleanerSlots/active_clean__2026-07-20__h10', {
      cleanerId: 'active_clean',
      hostId: 'legacy_cust',
      jobId: 'job_active',
      scheduledDate: '2026-07-20',
      hourBucket: 10,
    });
    store.set('cleanerSlots/orphan__slot', {
      cleanerId: 'active_clean',
      hostId: 'legacy_cust',
      jobId: 'job_missing',
      scheduledDate: '2026-07-20',
      slotBucket: 20,
    });

    function applyWrite(docPath: string, data: Record<string, unknown>, merge = false) {
      const current = merge ? { ...(store.get(docPath) || {}) } : {};
      for (const [k, v] of Object.entries(data)) {
        const ctorName = v && typeof v === 'object' ? v.constructor?.name : '';
        if (ctorName === 'DeleteTransform') {
          delete current[k];
        } else if (ctorName === 'ServerTimestampTransform') {
          current[k] = new Date().toISOString();
        } else {
          current[k] = v;
        }
      }
      store.set(docPath, current);
    }

    function makeDocRef(docPath: string): Record<string, unknown> {
      return {
        id: docPath.split('/').pop(),
        path: docPath,
        collection: (sub: string) => makeCollectionRef(`${docPath}/${sub}`),
        get: async () => ({
          id: docPath.split('/').pop(),
          exists: store.has(docPath),
          data: () => store.get(docPath),
          ref: makeDocRef(docPath),
        }),
        set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) =>
          applyWrite(docPath, data, opts?.merge),
        update: async (data: Record<string, unknown>) => applyWrite(docPath, data, true),
        delete: async () => {
          store.delete(docPath);
        },
      };
    }

    function makeCollectionRef(colPath: string): Record<string, unknown> {
      const prefix = `${colPath}/`;
      const depth = prefix.split('/').length;
      const listDocs = (filterField?: string, filterVal?: unknown) =>
        Array.from(store.entries())
          .filter(([k, v]) => {
            if (!k.startsWith(prefix) || k.split('/').length !== depth) return false;
            if (filterField !== undefined) return v[filterField] === filterVal;
            return true;
          })
          .map(([k, v]) => ({
            id: k.split('/').pop(),
            exists: true,
            data: () => v,
            ref: makeDocRef(k),
          }));

      return {
        doc: (id: string) => makeDocRef(`${colPath}/${id}`),
        get: async () => ({ docs: listDocs() }),
        where: (field: string, _op: string, val: unknown) => ({
          get: async () => ({ docs: listDocs(field, val) }),
        }),
      };
    }

    const fakeDb = {
      collection: (name: string) => makeCollectionRef(name),
      runTransaction: async (fn: (tx: Record<string, unknown>) => Promise<unknown>) => {
        const tx = {
          get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
          set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) =>
            applyWrite(ref.path, data, opts?.merge),
          update: (ref: { path: string }, data: Record<string, unknown>) =>
            applyWrite(ref.path, data, true),
          delete: (ref: { path: string }) => {
            store.delete(ref.path);
          },
        };
        return fn(tx);
      },
    } as unknown as Parameters<typeof runPhase25Migration>[0];

    const drySummary = await runPhase25Migration(fakeDb, { dryRun: true });
    assert.equal(drySummary.dryRun, true);
    assert.equal(drySummary.legacyBothCleanersArchived, 1);
    assert.equal(drySummary.cleanersMarketplaceActiveBackfilled, 1);
    assert.equal(drySummary.cleanerPrivateRecordsMigrated, 2);
    assert.equal(drySummary.jobExpirationTimestampsBackfilled, 2);
    assert.equal(drySummary.bidOfferTimestampsBackfilled, 1);
    assert.equal(drySummary.legacyHourlySlotsExpanded, 1);
    assert.equal(drySummary.legacyOrphanSlotsRemoved, 1);
    assert.equal(store.has('cleanerProfiles/active_clean/private/verification'), false);

    const applySummary = await runPhase25Migration(fakeDb, { dryRun: false });
    assert.equal(applySummary.errors.length, 0);
    assert.equal(store.get('cleanerProfiles/legacy_cust')?.marketplaceActive, false);
    assert.equal(store.get('cleanerProfiles/legacy_cust')?.isSoloVerified, false);
    assert.equal(store.get('cleanerProfiles/active_clean')?.marketplaceActive, true);
    assert.equal(store.get('cleanerProfiles/active_clean')?.insurancePolicyNumber, undefined);
    assert.equal(
      store.get('cleanerProfiles/active_clean/private/verification')?.insurancePolicyNumber,
      'POL-SECRET'
    );
    assert.equal(store.get('jobs/job_req/photos/p1')?.photoRole, 'focus_area');
    assert.ok(store.get('jobs/job_req')?.acceptanceExpiresAtTimestamp);
    assert.ok(store.get('jobs/job_open/bids/b1')?.offerExpiresAtTimestamp);
    assert.equal(store.has('cleanerSlots/orphan__slot'), false);
    assert.equal(store.has('cleanerSlots/active_clean__2026-07-20__h10'), false);
    assert.equal(store.has('cleanerSlots/active_clean__2026-07-20__s20'), true);
    assert.equal(store.has('cleanerSlots/active_clean__2026-07-20__s21'), true);
  });
});

describe('Government ID is required before a cleaner can work; background check stays optional', () => {
  async function openJob(adapter: InMemoryMarketplaceAdapter): Promise<{ jobId: string; close: () => Promise<void> }> {
    const app = createLinxApp({ marketplaceAdapter: adapter });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_cust' },
      body: JSON.stringify({
        propertyId: 'prop_harbor', propertyName: 'Harbor Loft', town: 'Portland, ME',
        streetAddress: '14 Harbor Rd, Portland, ME', gateCode: '9042#', beds: 2, baths: 1, sqft: 1100,
        cleanType: 'turnover', scheduledDate: '2026-07-20', timeWindow: '10:00 AM - 12:00 PM',
        postedPrice: 200, allowBids: true,
      }),
    });
    assert.equal(res.status, 201);
    const { jobId } = (await res.json()) as { jobId: string };
    return { jobId, close: () => new Promise<void>((r) => server.close(() => r())) };
  }

  test('an unapproved ID cannot bid; an approved ID with no background check can', async () => {
    const adapter = seedMarketplaceAdapter();
    const { jobId, close } = await openJob(adapter);
    try {
      adapter.cleaners.set('cleaner_hana', makeCleaner('cleaner_hana', { idVerified: false }));
      await assert.rejects(
        () => submitJobBidOnBackend(jobId, { bidAmount: 200, bidType: 'take_posted' }, 'tok_cleaner', adapter),
        (err: unknown) => err instanceof InstantBookingError && err.statusCode === 403 && err.code === 'CLEANER_ID_NOT_VERIFIED'
      );

      adapter.cleaners.set(
        'cleaner_hana',
        makeCleaner('cleaner_hana', { idVerified: true, backgroundCheckStatus: 'none' })
      );
      const bid = await submitJobBidOnBackend(jobId, { bidAmount: 200, bidType: 'take_posted' }, 'tok_cleaner', adapter);
      const stored = adapter.bids.get(jobId)!.get(bid.bidId)!;
      assert.equal(stored.idVerified, true);
      assert.equal(stored.backgroundChecked, false);

      // ID revoked after applying: the customer can no longer send them an offer
      adapter.cleaners.set('cleaner_hana', makeCleaner('cleaner_hana', { idVerified: false }));
      await assert.rejects(
        () => sendCustomerOfferOnBackend(jobId, bid.bidId, 'tok_cust', adapter),
        (err: unknown) => err instanceof InstantBookingError && err.code === 'CLEANER_ID_NOT_VERIFIED'
      );
    } finally {
      await close();
    }
  });

  test('a cleaner marked Off on the job day is refused at apply time, in second person', async () => {
    const adapter = seedMarketplaceAdapter();
    const { jobId, close } = await openJob(adapter); // 2026-07-20 is a Monday
    try {
      const base = makeCleaner('cleaner_hana');
      adapter.cleaners.set(
        'cleaner_hana',
        makeCleaner('cleaner_hana', { availability: { ...base.availability, mon: 'Off' } })
      );
      await assert.rejects(
        () => submitJobBidOnBackend(jobId, { bidAmount: 200, bidType: 'take_posted' }, 'tok_cleaner', adapter),
        (err: unknown) =>
          err instanceof InstantBookingError &&
          err.statusCode === 422 &&
          err.code === 'CLEANER_UNAVAILABLE_ON_DAY' &&
          /You're marked Off on Mondays/.test(err.message)
      );
      assert.equal(adapter.bids.get(jobId)?.size ?? 0, 0);

      // A date blocked on the cleaner's (private) calendar is refused the same way.
      adapter.cleaners.set('cleaner_hana', makeCleaner('cleaner_hana'));
      const priv = adapter.privateVerifs.get('cleaner_hana')!;
      adapter.privateVerifs.set('cleaner_hana', { ...priv, blockedDates: ['2026-07-20'] });
      await assert.rejects(
        () => submitJobBidOnBackend(jobId, { bidAmount: 200, bidType: 'take_posted' }, 'tok_cleaner', adapter),
        (err: unknown) => err instanceof InstantBookingError && err.code === 'CLEANER_UNAVAILABLE_ON_DAY'
      );

      // Open that day again and the same application goes through.
      adapter.privateVerifs.set('cleaner_hana', priv);
      const bid = await submitJobBidOnBackend(jobId, { bidAmount: 200, bidType: 'take_posted' }, 'tok_cleaner', adapter);
      assert.ok(adapter.bids.get(jobId)!.get(bid.bidId));
    } finally {
      await close();
    }
  });

  test('check-in opens at midnight property time the day before the clean, not earlier', async () => {
    const adapter = seedMarketplaceAdapter();
    const { jobId, close } = await openJob(adapter); // Portland, ME · 2026-07-20 (EDT, UTC-4)
    try {
      const job = adapter.jobs.get(jobId)!;
      adapter.jobs.set(jobId, {
        ...job,
        status: 'hired',
        assignedCleanerId: 'cleaner_hana',
        assignedCleanerName: 'Hana Solberg',
      });

      // Two days before: 2026-07-18 23:59 EDT = 03:59Z on Jul 19
      await assert.rejects(
        () =>
          updateCleanerExecutionStatusOnBackend(
            jobId, 'on_the_way', 'tok_cleaner', adapter, new Date('2026-07-19T03:59:00.000Z')
          ),
        (err: unknown) =>
          err instanceof InstantBookingError &&
          err.statusCode === 409 &&
          err.code === 'CHECK_IN_NOT_OPEN_YET' &&
          err.reasons[0] === '2026-07-20' &&
          /scheduled for Mon, Jul 20/.test(err.message) &&
          /opens Sun, Jul 19/.test(err.message)
      );
      assert.equal(adapter.jobs.get(jobId)!.status, 'hired');

      // The day before at 00:00 EDT (04:00Z): open
      await updateCleanerExecutionStatusOnBackend(
        jobId, 'on_the_way', 'tok_cleaner', adapter, new Date('2026-07-19T04:00:00.000Z')
      );
      assert.equal(adapter.jobs.get(jobId)!.status, 'on_the_way');

      // Check-out still needs a check-in first (transition table), whatever the clock says.
      await assert.rejects(
        () =>
          updateCleanerExecutionStatusOnBackend(
            jobId, 'completed', 'tok_cleaner', adapter, new Date('2026-07-20T15:00:00.000Z')
          ),
        (err: unknown) => err instanceof InstantBookingError && err.code === 'INVALID_STATUS_TRANSITION'
      );
      await updateCleanerExecutionStatusOnBackend(
        jobId, 'arrived', 'tok_cleaner', adapter, new Date('2026-07-20T13:00:00.000Z')
      );
      await updateCleanerExecutionStatusOnBackend(
        jobId, 'completed', 'tok_cleaner', adapter, new Date('2026-07-20T15:00:00.000Z')
      );
      assert.equal(adapter.jobs.get(jobId)!.status, 'completed');
    } finally {
      await close();
    }
  });

  test('execution window helper handles DST and calendar boundaries', () => {
    // Jan 1 clean: opens Dec 31 00:00 EST = 05:00Z
    assert.equal(
      getExecutionWindowOpensAt('2027-01-01', 'America/New_York')?.toISOString(),
      '2026-12-31T05:00:00.000Z'
    );
    // Day after the spring-forward (Mar 8 2026): opens Mar 8 00:00 EST (still -5 at midnight)
    assert.equal(
      getExecutionWindowOpensAt('2026-03-09', 'America/New_York')?.toISOString(),
      '2026-03-08T05:00:00.000Z'
    );
    assert.equal(getExecutionWindowOpensAt('not-a-date', 'America/New_York'), null);
    assert.equal(isExecutionWindowOpen('2026-07-20', 'America/New_York', new Date('2026-07-19T03:59:00Z')), false);
    assert.equal(isExecutionWindowOpen('2026-07-20', 'America/New_York', new Date('2026-07-19T04:00:00Z')), true);
  });

  test('instant booking eligibility refuses a cleaner whose ID is not approved', () => {
    const input = {
      town: 'Portland, ME', scheduledDate: '2026-07-20', timeWindow: '10:00 AM - 12:00 PM',
      cleanType: 'turnover' as const, beds: 2, baths: 1, sqft: 1100,
      now: new Date('2026-07-01T12:00:00Z'),
    };
    const unverified = evaluateInstantBookingEligibility({
      ...input, cleaner: makeCleaner('cleaner_hana', { idVerified: false }),
    } as Parameters<typeof evaluateInstantBookingEligibility>[0]);
    assert.ok(unverified.errorCodes.includes('CLEANER_ID_NOT_VERIFIED'));

    const verified = evaluateInstantBookingEligibility({
      ...input, cleaner: makeCleaner('cleaner_hana', { idVerified: true, backgroundCheckStatus: 'none' }),
    } as Parameters<typeof evaluateInstantBookingEligibility>[0]);
    assert.ok(!verified.errorCodes.includes('CLEANER_ID_NOT_VERIFIED'));
  });

  test('a cleaner can only submit an ID photo from their own upload folder, and it goes to review', async () => {
    const adapter = seedMarketplaceAdapter();
    adapter.cleaners.set('cleaner_hana', makeCleaner('cleaner_hana', { idVerified: false }));
    const uploaded = new Set(['linx-media/id_document/cleaner_hana/cleaner_hana/abc.jpg']);
    const checks = {
      prefixFor: (uid: string) => `linx-media/id_document/${uid}/`,
      exists: async (p: string) => uploaded.has(p),
    };

    for (const bad of [
      'linx-media/id_document/someone_else/x/abc.jpg',
      'linx-media/job_photo/cleaner_hana/x/abc.jpg',
      'linx-media/id_document/cleaner_hana/../someone_else/abc.jpg',
    ]) {
      await assert.rejects(
        () => submitCleanerIdDocumentOnBackend(bad, 'tok_cleaner', adapter, checks),
        (err: unknown) => err instanceof InstantBookingError && err.code === 'INVALID_ID_DOCUMENT'
      );
    }
    await assert.rejects(
      () => submitCleanerIdDocumentOnBackend('linx-media/id_document/cleaner_hana/cleaner_hana/never.jpg', 'tok_cleaner', adapter, checks),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'ID_DOCUMENT_MISSING'
    );

    await submitCleanerIdDocumentOnBackend('linx-media/id_document/cleaner_hana/cleaner_hana/abc.jpg', 'tok_cleaner', adapter, checks);
    assert.equal(adapter.cleaners.get('cleaner_hana')!.idReviewPending, true);
    assert.equal(adapter.cleaners.get('cleaner_hana')!.idVerified, false);
    assert.equal(
      adapter.privateVerifs.get('cleaner_hana')!.idDocumentPath,
      'linx-media/id_document/cleaner_hana/cleaner_hana/abc.jpg'
    );
    // still cannot bid while under review
    assert.equal(adapter.cleaners.get('cleaner_hana')!.idVerified === true, false);
  });
});

describe('Cleaner text and email alerts', () => {
  const job = {
    propertyName: 'Keystone Cottage',
    town: 'Kennebunk',
    scheduledDate: '2026-12-20',
    timeWindow: '11:00 AM - 3:00 PM',
    hostName: 'Meg',
    agreedPrice: 0,
    postedPrice: 140,
  };

  test('a direct request names the host, place, time, pay and reply deadline', () => {
    const msg = buildCleanerAlertMessage('direct_request', job, '2026-12-19T17:00:00.000Z');
    assert.match(msg.subject, /New cleaning request: Keystone Cottage/);
    assert.match(msg.body, /Meg asked you to clean Keystone Cottage in Kennebunk/);
    assert.match(msg.body, /2026-12-20, 11:00 AM - 3:00 PM · \$140/);
    assert.match(msg.body, /accept or pass by Dec 19, 12:00 PM ET/);
  });

  test('an offer uses the bid amount, not the posted price', () => {
    const msg = buildCleanerAlertMessage('offer', job, undefined, 125);
    assert.match(msg.body, /\$125/);
    assert.doesNotMatch(msg.body, /\$140/);
    assert.doesNotMatch(msg.body, /accept or pass by/);
  });

  test('instant bookings and backup turns read clearly', () => {
    assert.match(
      buildCleanerAlertMessage('instant_booking', job).body,
      /booked you to clean .* It's on your schedule now/
    );
    assert.match(
      buildCleanerAlertMessage('backup_request', job, '2026-12-19T17:00:00.000Z').body,
      /You're a backup cleaner for Keystone Cottage in Kennebunk .* it's your turn/
    );
  });

  test('alerts never include door codes or notes', () => {
    const msg = buildCleanerAlertMessage('direct_request', {
      ...job,
      // extra fields on the job doc must not leak into the text
      ...({ accessCode: '4321', notes: 'lockbox 4321' } as Record<string, string>),
    });
    assert.doesNotMatch(msg.body, /4321/);
    assert.doesNotMatch(msg.smsBody, /4321/);
  });

  test('the text message keeps time, pay and deadline even with long names', () => {
    const long = {
      ...job,
      hostName: 'H'.repeat(80),
      propertyName: 'P'.repeat(100),
      town: 'T'.repeat(60),
      timeWindow: '11:00 AM - 3:00 PM',
    };
    for (const kind of ['instant_booking', 'direct_request', 'offer', 'backup_request'] as const) {
      const sms = buildCleanerAlertMessage(kind, long, '2026-12-19T17:00:00.000Z').smsBody;
      assert.ok(sms.length <= 280, `${kind} text is ${sms.length} characters`);
      assert.match(sms, /2026-12-20, 11:00 AM - 3:00 PM · \$140/);
      if (kind !== 'instant_booking') assert.match(sms, /by Dec 19, 12:00 PM ET/);
    }
  });
});

describe('Fixed-price jobs book in one tap', () => {
  const fixedJob = (overrides: Record<string, unknown> = {}) => ({
    propertyId: 'prop_harbor',
    propertyName: 'Harbor Loft',
    town: 'Portland, ME',
    streetAddress: '14 Harbor Rd, Portland, ME',
    beds: 2,
    baths: 1,
    sqft: 1100,
    cleanType: 'turnover',
    scheduledDate: '2026-07-20',
    timeWindow: '10:00 AM - 12:00 PM',
    postedPrice: 180,
    allowBids: false,
    ...overrides,
  });

  test('a ready cleaner books a fixed-price job at the posted price', async () => {
    const adapter = seedMarketplaceAdapter();
    const { jobId } = await createMarketplaceJobOnBackend(fixedJob() as never, 'tok_cust', adapter, TEST_NOW);
    const out = await claimFixedPriceJobOnBackend(jobId, 'tok_cleaner', adapter, TEST_NOW);
    assert.equal(out.status, 'hired');
    assert.equal(out.agreedPrice, 180);
    const job = adapter.jobs.get(jobId)!;
    assert.equal(job.status, 'hired');
    assert.equal(job.assignedCleanerId, 'cleaner_hana');
    assert.ok(adapter.notifications.has(`notif_confirmed_${jobId}_host`));
  });

  test('the second tap on the same job is told someone else booked it', async () => {
    const adapter = seedMarketplaceAdapter();
    adapter.tokens.set('tok_cleaner2', {
      uid: 'cleaner_two',
      email: 'two@linx.test',
      displayName: 'Two Cleaner',
      emailVerified: true,
    });
    adapter.accounts.set('cleaner_two', makeUser('cleaner_two', 'cleaner', 'Two Cleaner'));
    adapter.cleaners.set('cleaner_two', makeCleaner('cleaner_two'));
    const { jobId } = await createMarketplaceJobOnBackend(fixedJob() as never, 'tok_cust', adapter, TEST_NOW);
    await claimFixedPriceJobOnBackend(jobId, 'tok_cleaner', adapter, TEST_NOW);
    await assert.rejects(
      () => claimFixedPriceJobOnBackend(jobId, 'tok_cleaner2', adapter, TEST_NOW),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'JOB_ALREADY_TAKEN'
    );
  });

  test('a job open to quotes cannot be booked in one tap', async () => {
    const adapter = seedMarketplaceAdapter();
    const { jobId } = await createMarketplaceJobOnBackend(
      fixedJob({ allowBids: true }) as never,
      'tok_cust',
      adapter,
      TEST_NOW
    );
    await assert.rejects(
      () => claimFixedPriceJobOnBackend(jobId, 'tok_cleaner', adapter, TEST_NOW),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'CLAIM_NOT_ALLOWED'
    );
  });

  test('hosts cannot book their own clean, and an unapproved ID cannot book', async () => {
    const adapter = seedMarketplaceAdapter();
    const { jobId } = await createMarketplaceJobOnBackend(fixedJob() as never, 'tok_cust', adapter, TEST_NOW);
    await assert.rejects(
      () => claimFixedPriceJobOnBackend(jobId, 'tok_cust', adapter, TEST_NOW),
      (err: unknown) => err instanceof InstantBookingError && err.statusCode === 403
    );
    adapter.cleaners.set('cleaner_hana', makeCleaner('cleaner_hana', { idVerified: false }));
    await assert.rejects(
      () => claimFixedPriceJobOnBackend(jobId, 'tok_cleaner', adapter, TEST_NOW),
      (err: unknown) => err instanceof InstantBookingError
    );
    assert.equal(adapter.jobs.get(jobId)!.status, 'open');
  });

  test('a job the host already offered to another cleaner cannot be claimed', async () => {
    const adapter = seedMarketplaceAdapter();
    const { jobId } = await createMarketplaceJobOnBackend(fixedJob() as never, 'tok_cust', adapter, TEST_NOW);
    const job = adapter.jobs.get(jobId)!;
    adapter.jobs.set(jobId, { ...job, invitedCleanerId: 'cleaner_other', selectedBidId: 'bid_other' });
    await assert.rejects(
      () => claimFixedPriceJobOnBackend(jobId, 'tok_cleaner', adapter, TEST_NOW),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'JOB_OFFER_PENDING'
    );
    assert.equal(adapter.jobs.get(jobId)!.status, 'open');
    assert.equal(adapter.jobs.get(jobId)!.assignedCleanerId || '', '');
  });
});
