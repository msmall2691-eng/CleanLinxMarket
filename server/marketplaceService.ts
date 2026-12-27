import {fitsWindow,leadFit} from '../src/lib/leadFit.ts';
import {zonedWallClockToUtcDate} from '../src/lib/timezone.ts';
import { randomUUID } from 'node:crypto';
import { assertCleanerPayoutReady } from './payoutReadiness.ts';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  FIELD_LIMITS,
  getEffectiveCleanerBookingMode,
  getStateFromLocation,
  isCleanerAccountRole,
  isCustomerAccountRole,
  type AccountRole,
  type CleanerBookingMode,
  type CleanerPrivateVerification,
  type CleanerProfile,
  type CleanerReview,
  type CleanerSlotReservation,
  type CleanType,
  type HostType,
  type Job,
  type JobBackupPass,
  type JobBid,
  type JobPhoto,
  type JobPhotoDraft,
  type JobRecurrence,
  type JobSource,
  type JobStatus,
  type JobUrgency,
  type LedgerEntry,
  type MarketplaceNotification,
  type Property,
  type RecurringServicePlan,
  type SchedulingFlexibility,
  type UserAccount,
  type WeeklyAvailability,
} from '../src/types/linx.ts';
import {
  evaluateInstantBookingEligibility,
  getDayKeyFromIsoDate,
  parseAvailabilityWindow,
} from '../src/lib/bookingEligibility.ts';
import {
  buildRecurringOccurrenceJobId,
  buildSlotReservationPayloads,
  computeAcceptanceExpirationDate,
  computeNextOccurrenceDate,
  getReservationSlotBuckets,
  isTimestampExpired,
  normalizeTravelBufferMinutes,
  parseTimeWindowStrict,
  SLOT_BUCKET_MINUTES,
} from '../src/lib/slotReservation.ts';
import {
  isValidCalendarIsoDate,
  resolvePropertyTimezone,
} from '../src/lib/timezone.ts';
import {
  asFirestoreTimestamp,
  InstantBookingError,
  type VerifiedAuthIdentity,
} from './instantBookingService.ts';
import {
  buildLegacyHourSlotId,
  fromAdminSnapshot,
  mergePrivateCleanerFields,
  toAdminPayload,
} from './adminAdapters.ts';
import {
  verifyAdminFirebaseIdToken,
  FirebaseAuthVerificationError,
} from './firebaseAdmin.ts';
import { queueCleanerWorkAlert } from './cleanerAlerts.ts';
import {
  commitBackupReofferWithAdmin,
  describeExhaustedChain,
  MAX_BACKUP_CLEANERS,
  planBackupReoffer,
  readPropertyBackupCleanersWithAdmin,
  writePropertyBackupCleanersWithAdmin,
  type BackupReofferCommit,
  type PropertyBackupCleaners,
} from './backupCleanerService.ts';

export interface CleanerAvailabilityInterval {
  startMinute: number;
  endMinute: number;
  slotType: 'appointment' | 'buffer';
}

export interface CleanerPublicAvailabilityResponse {
  cleanerId: string;
  date: string;
  dayAvailable: boolean;
  weeklyHours: string;
  blocked: boolean;
  travelBufferMinutes: 0 | 30 | 60;
  busyIntervals: CleanerAvailabilityInterval[];
}

export interface CreateMarketplaceJobPayload {
  propertyId?: string;
  propertyName: string;
  town: string;
  ianaTimezone?: string;
  streetAddress: string;
  gateCode?: string;
  accessNotes?: string;
  beds: number;
  baths: number;
  sqft: number;
  cleanType: CleanType;
  scheduledDate: string;
  timeWindow: string;
  urgency?: JobUrgency;
  postedPrice: number;
  allowBids?: boolean;
  source?: JobSource;
  guestCheckoutNote?: string;
  notes?: string;
  invitedCleanerId?: string;
  recurrence?: JobRecurrence;
  flexibility?: SchedulingFlexibility;
  photos?: JobPhotoDraft[];
  externalBookingUid?: string;
  feedChannel?: 'manual' | 'airbnb' | 'vrbo' | 'google_calendar';
}

export interface UpdateOpenJobPayload {
  scheduledDate?: string;
  timeWindow?: string;
  guestCheckoutNote?: string;
  notes?: string;
  postedPrice?: number;
}

export interface SubmitBidPayload {
  bidAmount: number;
  bidType: 'take_posted' | 'custom_bid';
  message?: string;
}

export interface SubmitReviewPayload {
  rating: number;
  thoroughnessRating: number;
  punctualityRating: number;
  communicationRating: number;
  wouldRebook: boolean;
  comment?: string;
}

export interface MarketplaceAdapter {
  verifyIdToken(idToken: string): Promise<VerifiedAuthIdentity>;
  getUserAccount(uid: string): Promise<UserAccount | null>;
  getProperty(propertyId: string): Promise<Property | null>;
  getCleanerProfile(cleanerId: string): Promise<CleanerProfile | null>;
  getCleanerPrivateVerification(cleanerId: string): Promise<CleanerPrivateVerification | null>;
  listCleanerSlotsForDate(
    cleanerId: string,
    scheduledDate: string
  ): Promise<CleanerSlotReservation[]>;
  listConfirmedCleanerJobsForDate(cleanerId: string, scheduledDate: string): Promise<Job[]>;
  getJob(jobId: string): Promise<Job | null>;
  getJobBid(jobId: string, bidId: string): Promise<JobBid | null>;
  listJobBids(jobId: string): Promise<JobBid[]>;
  getRecurringPlan(planId: string): Promise<RecurringServicePlan | null>;

  commitAccountMigration(params: {
    uid: string;
    targetRole: AccountRole;
    archiveExistingProfile: boolean;
    reactivateExistingProfile: boolean;
    createDefaultProfile?: Omit<CleanerProfile, 'createdAt' | 'updatedAt'>;
  }): Promise<UserAccount>;

  commitInitializeCleanerProfile(
    profile: Omit<CleanerProfile, 'createdAt' | 'updatedAt'>
  ): Promise<CleanerProfile>;

  commitUpdateCleanerProfile(params: {
    cleanerId: string;
    publicPatch: Record<string, unknown>;
    privatePatch?: Record<string, unknown>;
  }): Promise<{ publicProfile: CleanerProfile; privateVerification: CleanerPrivateVerification | null }>;

  commitCreateMarketplaceJob(params: {
    jobId: string;
    jobDoc: Record<string, unknown>;
    accessDoc: Record<string, unknown>;
    photoDocs: { photoId: string; data: Record<string, unknown> }[];
    recurringPlan?: { planId: string; data: Record<string, unknown> };
    notification?: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void>;

  commitUpdateOpenJob(params: {
    jobId: string;
    patch: Record<string, unknown>;
    expectedStatuses: JobStatus[];
  }): Promise<Job>;

  commitCancelJob(params: {
    jobId: string;
    expectedStatuses: JobStatus[];
    slotIdsHint: string[];
    notification?: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void>;

  commitSubmitBid(params: {
    jobId: string;
    bidId: string;
    bidDoc: Record<string, unknown>;
    notification?: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void>;

  commitWithdrawBid(params: {
    jobId: string;
    bidId: string;
    cleanerId: string;
  }): Promise<void>;

  commitSendOffer(params: {
    jobId: string;
    bidId: string;
    cleanerId: string;
    acceptanceExpiresAt: string;
    acceptanceExpiresAtTimestamp: unknown;
    notification: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void>;

  commitCleanerAcceptBooking(params: {
    jobId: string;
    cleanerId: string;
    cleanerName: string;
    /** One-tap booking of a fixed-price open job: no invite needed, the job must still be open. */
    claim?: boolean;
    selectedBidId?: string;
    agreedPrice: number;
    confirmedAt: string;
    slotDocs: { slotId: string; data: Record<string, unknown> }[];
    notification: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<{ slotReservationIds: string[]; agreedPrice: number }>;

  commitCleanerDeclineBooking(params: {
    jobId: string;
    cleanerId: string;
    bidId?: string;
    declinedAt: string;
    /** Set when the property's backup chain ran out: recorded on the job for the host. */
    backupPass?: JobBackupPass;
    notification: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void>;

  /** Server-only backup-cleaner list for a property (optional: adapters without it skip the chain). */
  getPropertyBackupCleaners?(propertyId: string): Promise<PropertyBackupCleaners | null>;
  commitPropertyBackupCleaners?(
    doc: Omit<PropertyBackupCleaners, 'updatedAt'>
  ): Promise<PropertyBackupCleaners>;
  commitBackupReoffer?(commit: BackupReofferCommit): Promise<'reoffered' | 'already_processed'>;

  commitExecutionStatus(params: {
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
  }): Promise<void>;

  commitJobPhotos(params: {
    jobId: string;
    photoDocs: { photoId: string; data: Record<string, unknown> }[];
  }): Promise<JobPhoto[]>;

  commitUpdateJobPhotoMeta(params: {
    jobId: string;
    photoId: string;
    patch: { roomLabel: string; focusArea: string; sortOrder: number };
  }): Promise<void>;

  commitDeleteJobPhoto(params: {
    jobId: string;
    photoId: string;
  }): Promise<void>;

  commitReleasePayment(params: {
    jobId: string;
    hostId: string;
    paidAt: string;
    ledgerEntry: Omit<LedgerEntry, 'id' | 'createdAt'>;
    notification: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void>;

  commitCleanerReview(params: {
    reviewId: string;
    reviewDoc: Omit<CleanerReview, 'id' | 'createdAt'>;
  }): Promise<void>;

  commitUpdateRecurringPlan(params: {
    planId: string;
    hostId: string;
    patch: Record<string, unknown>;
  }): Promise<RecurringServicePlan>;
}

/**
 * Privileged Firebase Admin implementation of all core LINX marketplace mutations
 * using ACID Firestore transactions (`runTransaction`).
 */
export class AdminMarketplaceAdapter implements MarketplaceAdapter {
  private readonly db: Firestore;

  constructor(db: Firestore) {
    this.db = db;
  }

  async verifyIdToken(idToken: string): Promise<VerifiedAuthIdentity> {
    try {
      return await verifyAdminFirebaseIdToken(idToken);
    } catch (err) {
      if (err instanceof FirebaseAuthVerificationError) {
        throw new InstantBookingError(
          err.statusCode,
          err.code,
          err.message,
          err.reason ? [err.reason] : []
        );
      }
      throw new InstantBookingError(
        401,
        'INVALID_AUTH_TOKEN',
        'Authentication token could not be verified.'
      );
    }
  }

  async getUserAccount(uid: string): Promise<UserAccount | null> {
    const snap = await this.db.collection('users').doc(uid).get();
    return fromAdminSnapshot<UserAccount>(snap);
  }

  async getProperty(propertyId: string): Promise<Property | null> {
    const snap = await this.db.collection('properties').doc(propertyId).get();
    return fromAdminSnapshot<Property>(snap);
  }

  async getCleanerProfile(cleanerId: string): Promise<CleanerProfile | null> {
    const [pubSnap, privSnap] = await Promise.all([
      this.db.collection('cleanerProfiles').doc(cleanerId).get(),
      this.db
        .collection('cleanerProfiles')
        .doc(cleanerId)
        .collection('private')
        .doc('verification')
        .get(),
    ]);
    const pub = fromAdminSnapshot<CleanerProfile>(pubSnap);
    if (!pub) return null;
    return mergePrivateCleanerFields(
      pub,
      privSnap.exists ? (privSnap.data() as Record<string, unknown>) : undefined
    );
  }

  async getCleanerPrivateVerification(
    cleanerId: string
  ): Promise<CleanerPrivateVerification | null> {
    const snap = await this.db
      .collection('cleanerProfiles')
      .doc(cleanerId)
      .collection('private')
      .doc('verification')
      .get();
    return fromAdminSnapshot<CleanerPrivateVerification>(snap);
  }

  async listCleanerSlotsForDate(
    cleanerId: string,
    scheduledDate: string
  ): Promise<CleanerSlotReservation[]> {
    try {
      const snap = await this.db
        .collection('cleanerSlots')
        .where('cleanerId', '==', cleanerId)
        .where('scheduledDate', '==', scheduledDate)
        .limit(120)
        .get();
      return snap.docs
        .map((d) => fromAdminSnapshot<CleanerSlotReservation>(d))
        .filter((x): x is CleanerSlotReservation => Boolean(x));
    } catch {
      throw new InstantBookingError(
        503,
        'AVAILABILITY_SERVICE_UNAVAILABLE',
        'Unable to verify cleaner schedule availability right now.'
      );
    }
  }

  async listConfirmedCleanerJobsForDate(
    cleanerId: string,
    scheduledDate: string
  ): Promise<Job[]> {
    try {
      const snap = await this.db
        .collection('jobs')
        .where('assignedCleanerId', '==', cleanerId)
        .where('scheduledDate', '==', scheduledDate)
        .limit(80)
        .get();
      return snap.docs
        .map((d) => fromAdminSnapshot<Job>(d))
        .filter(
          (j): j is Job =>
            Boolean(j) &&
            (j!.status === 'hired' || j!.status === 'on_the_way' || j!.status === 'arrived')
        );
    } catch {
      throw new InstantBookingError(
        503,
        'AVAILABILITY_SERVICE_UNAVAILABLE',
        'Unable to verify confirmed jobs right now.'
      );
    }
  }

  async getJob(jobId: string): Promise<Job | null> {
    const snap = await this.db.collection('jobs').doc(jobId).get();
    return fromAdminSnapshot<Job>(snap);
  }

  async getJobBid(jobId: string, bidId: string): Promise<JobBid | null> {
    const snap = await this.db
      .collection('jobs')
      .doc(jobId)
      .collection('bids')
      .doc(bidId)
      .get();
    return fromAdminSnapshot<JobBid>(snap);
  }

  async listJobBids(jobId: string): Promise<JobBid[]> {
    const snap = await this.db
      .collection('jobs')
      .doc(jobId)
      .collection('bids')
      .limit(100)
      .get();
    return snap.docs
      .map((d) => fromAdminSnapshot<JobBid>(d))
      .filter((b): b is JobBid => Boolean(b));
  }

  async getRecurringPlan(planId: string): Promise<RecurringServicePlan | null> {
    const snap = await this.db.collection('recurringPlans').doc(planId).get();
    return fromAdminSnapshot<RecurringServicePlan>(snap);
  }

  async commitAccountMigration(params: {
    uid: string;
    targetRole: AccountRole;
    archiveExistingProfile: boolean;
    reactivateExistingProfile: boolean;
    createDefaultProfile?: Omit<CleanerProfile, 'createdAt' | 'updatedAt'>;
  }): Promise<UserAccount> {
    const expectedView = params.targetRole === 'cleaner' ? 'cleaner' : 'host';

    return this.db.runTransaction(async (tx) => {
      const userRef = this.db.collection('users').doc(params.uid);
      const cleanerRef = this.db.collection('cleanerProfiles').doc(params.uid);

      const [userSnap, cleanerSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(cleanerRef),
      ]);
      if (!userSnap.exists) {
        throw new InstantBookingError(404, 'ACCOUNT_NOT_FOUND', 'User account not found.');
      }

      const existingUser = fromAdminSnapshot<UserAccount>(userSnap)!;
      const canMigrate =
        existingUser.role === 'both' ||
        (existingUser.role === 'host' && params.targetRole === 'customer');

      if (!canMigrate) {
        throw new InstantBookingError(
          403,
          'ROLE_ESCALATION_FORBIDDEN',
          'Account role cannot be changed once established.'
        );
      }

      tx.update(userRef, {
        role: params.targetRole,
        activeView: expectedView,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (params.archiveExistingProfile && cleanerSnap.exists) {
        tx.update(cleanerRef, {
          marketplaceActive: false,
          isSoloVerified: false,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (params.targetRole === 'cleaner') {
        if (cleanerSnap.exists && params.reactivateExistingProfile) {
          tx.update(cleanerRef, {
            marketplaceActive: true,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else if (!cleanerSnap.exists && params.createDefaultProfile) {
          tx.set(cleanerRef, {
            ...toAdminPayload(params.createDefaultProfile as unknown as Record<string, unknown>),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      return {
        ...existingUser,
        role: params.targetRole,
        activeView: expectedView,
      };
    });
  }

  async commitInitializeCleanerProfile(
    profile: Omit<CleanerProfile, 'createdAt' | 'updatedAt'>
  ): Promise<CleanerProfile> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('cleanerProfiles').doc(profile.uid);
      const snap = await tx.get(ref);
      if (snap.exists) {
        return fromAdminSnapshot<CleanerProfile>(snap)!;
      }
      tx.set(ref, {
        ...toAdminPayload(profile as unknown as Record<string, unknown>),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return profile as CleanerProfile;
    });
  }

  async commitUpdateCleanerProfile(params: {
    cleanerId: string;
    publicPatch: Record<string, unknown>;
    privatePatch?: Record<string, unknown>;
  }): Promise<{
    publicProfile: CleanerProfile;
    privateVerification: CleanerPrivateVerification | null;
  }> {
    return this.db.runTransaction(async (tx) => {
      const pubRef = this.db.collection('cleanerProfiles').doc(params.cleanerId);
      const privRef = pubRef.collection('private').doc('verification');

      const [pubSnap, privSnap] = await Promise.all([tx.get(pubRef), tx.get(privRef)]);
      if (!pubSnap.exists) {
        throw new InstantBookingError(
          404,
          'CLEANER_PROFILE_NOT_FOUND',
          'Cleaner profile not found.'
        );
      }

      if (Object.keys(params.publicPatch).length > 0) {
        tx.update(pubRef, {
          ...toAdminPayload(params.publicPatch),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (params.privatePatch && Object.keys(params.privatePatch).length > 0) {
        const payload = {
          uid: params.cleanerId,
          ...toAdminPayload(params.privatePatch),
          updatedAt: FieldValue.serverTimestamp(),
        };
        if (privSnap.exists) {
          tx.update(privRef, payload);
        } else {
          tx.set(privRef, {
            ...payload,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      }

      const currentPub = fromAdminSnapshot<CleanerProfile>(pubSnap)!;
      const mergedPub = { ...currentPub, ...params.publicPatch } as CleanerProfile;
      const currentPriv = privSnap.exists
        ? (fromAdminSnapshot<CleanerPrivateVerification>(privSnap) as CleanerPrivateVerification)
        : null;
      const mergedPriv = params.privatePatch
        ? ({
            ...(currentPriv || { uid: params.cleanerId }),
            ...params.privatePatch,
          } as CleanerPrivateVerification)
        : currentPriv;

      return { publicProfile: mergedPub, privateVerification: mergedPriv };
    });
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
    await this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const snap = await tx.get(jobRef);
      if (snap.exists) {
        throw new InstantBookingError(409, 'JOB_ALREADY_EXISTS', 'Job ID collision; retry.');
      }

      tx.set(jobRef, {
        ...toAdminPayload(params.jobDoc),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(jobRef.collection('access').doc('details'), {
        ...toAdminPayload(params.accessDoc),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      for (const p of params.photoDocs) {
        tx.set(jobRef.collection('photos').doc(p.photoId), {
          ...toAdminPayload(p.data),
          photoRole: 'focus_area',
          createdAt: FieldValue.serverTimestamp(),
        });
      }
      if (params.recurringPlan) {
        tx.set(this.db.collection('recurringPlans').doc(params.recurringPlan.planId), {
          ...toAdminPayload(params.recurringPlan.data),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      if (params.notification) {
        tx.set(this.db.collection('notifications').doc(params.notification.notificationId), {
          ...toAdminPayload(params.notification.data as unknown as Record<string, unknown>),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });
  }

  async commitUpdateOpenJob(params: {
    jobId: string;
    patch: Record<string, unknown>;
    expectedStatuses: JobStatus[];
  }): Promise<Job> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('jobs').doc(params.jobId);
      const snap = await tx.get(ref);
      const job = fromAdminSnapshot<Job>(snap);
      if (!job) {
        throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
      }
      if (!params.expectedStatuses.includes(job.status)) {
        throw new InstantBookingError(
          409,
          'JOB_NOT_EDITABLE',
          `Cannot edit job schedule while status is "${job.status}".`
        );
      }
      tx.update(ref, {
        ...toAdminPayload(params.patch),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { ...job, ...params.patch } as Job;
    });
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
    const slotQuery = await this.db
      .collection('cleanerSlots')
      .where('jobId', '==', params.jobId)
      .limit(50)
      .get();
    const allSlotIds = new Set<string>(params.slotIdsHint);
    for (const d of slotQuery.docs) allSlotIds.add(d.id);

    await this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const snap = await tx.get(jobRef);
      const job = fromAdminSnapshot<Job>(snap);
      if (!job) {
        throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job was not found.');
      }
      if (!params.expectedStatuses.includes(job.status)) {
        throw new InstantBookingError(
          409,
          'JOB_NOT_CANCELLABLE',
          `Cannot cancel job in "${job.status}" status.`
        );
      }

      for (const sId of job.slotReservationIds || []) allSlotIds.add(sId);

      tx.update(jobRef, {
        status: 'cancelled',
        invitedCleanerId: '',
        selectedBidId: '',
        acceptanceExpiresAt: '',
        acceptanceExpiresAtTimestamp: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      for (const slotId of allSlotIds) {
        tx.delete(this.db.collection('cleanerSlots').doc(slotId));
      }

      if (params.notification) {
        tx.set(this.db.collection('notifications').doc(params.notification.notificationId), {
          ...toAdminPayload(params.notification.data as unknown as Record<string, unknown>),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });
  }

  async commitSubmitBid(params: {
    jobId: string;
    bidId: string;
    bidDoc: Record<string, unknown>;
    notification?: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const bidRef = jobRef.collection('bids').doc(params.bidId);
      const [jobSnap, bidSnap] = await Promise.all([tx.get(jobRef), tx.get(bidRef)]);

      if (!jobSnap.exists) {
        throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
      }
      const jobData = jobSnap.data() || {};
      if (jobData.status !== 'open') {
        throw new InstantBookingError(
          409,
          'JOB_NOT_OPEN',
          'This job is no longer open for new applications.'
        );
      }
      if (bidSnap.exists) {
        const existingStatus = String(bidSnap.data()?.status || '');
        if (existingStatus === 'pending' || existingStatus === 'offer_sent') {
          throw new InstantBookingError(
            409,
            'DUPLICATE_BID',
            'You already have an active application on this job.'
          );
        }
      }

      // The host's board shows "N applied", so keep a running count of live applications.
      tx.update(jobRef, {
        applicantCount: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(bidRef, {
        ...toAdminPayload(params.bidDoc),
        createdAt: bidSnap.exists
          ? bidSnap.data()?.createdAt || FieldValue.serverTimestamp()
          : FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (params.notification) {
        tx.set(this.db.collection('notifications').doc(params.notification.notificationId), {
          ...toAdminPayload(params.notification.data as unknown as Record<string, unknown>),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });
  }

  async commitWithdrawBid(params: {
    jobId: string;
    bidId: string;
    cleanerId: string;
  }): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const bidRef = jobRef.collection('bids').doc(params.bidId);
      const [jobSnap, bidSnap] = await Promise.all([tx.get(jobRef), tx.get(bidRef)]);
      if (!jobSnap.exists || !bidSnap.exists) {
        throw new InstantBookingError(404, 'BID_NOT_FOUND', 'Bid was not found.');
      }
      const bid = bidSnap.data() || {};
      if (bid.cleanerId !== params.cleanerId) {
        throw new InstantBookingError(403, 'FORBIDDEN', 'You can only withdraw your own application.');
      }
      if (bid.status !== 'pending' && bid.status !== 'offer_sent') {
        throw new InstantBookingError(409, 'BID_NOT_WITHDRAWABLE', 'This application can no longer be withdrawn.');
      }

      tx.update(bidRef, {
        status: 'withdrawn',
        updatedAt: FieldValue.serverTimestamp(),
      });

      const jobData = jobSnap.data() || {};
      if (Number(jobData.applicantCount || 0) > 0) {
        tx.update(jobRef, { applicantCount: FieldValue.increment(-1) });
      }
      if (
        jobData.status === 'open' &&
        (jobData.selectedBidId === params.bidId || jobData.invitedCleanerId === params.cleanerId)
      ) {
        tx.update(jobRef, {
          invitedCleanerId: '',
          selectedBidId: '',
          acceptanceExpiresAt: '',
          acceptanceExpiresAtTimestamp: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });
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
    await this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const bidRef = jobRef.collection('bids').doc(params.bidId);
      const [jobSnap, bidSnap] = await Promise.all([tx.get(jobRef), tx.get(bidRef)]);

      if (!jobSnap.exists || !bidSnap.exists) {
        throw new InstantBookingError(404, 'NOT_FOUND', 'Job or applicant bid not found.');
      }
      const job = jobSnap.data() || {};
      const bid = bidSnap.data() || {};
      if (job.status !== 'open') {
        throw new InstantBookingError(409, 'JOB_NOT_OPEN', 'Offers can only be sent on open jobs.');
      }
      if (bid.status !== 'pending') {
        throw new InstantBookingError(409, 'BID_NOT_PENDING', 'This application is no longer pending.');
      }

      tx.update(jobRef, {
        invitedCleanerId: params.cleanerId,
        selectedBidId: params.bidId,
        acceptanceExpiresAt: params.acceptanceExpiresAt,
        acceptanceExpiresAtTimestamp: toAdminPayload({
          ts: params.acceptanceExpiresAtTimestamp,
        }).ts,
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.update(bidRef, {
        status: 'offer_sent',
        offerExpiresAt: params.acceptanceExpiresAt,
        offerExpiresAtTimestamp: toAdminPayload({
          ts: params.acceptanceExpiresAtTimestamp,
        }).ts,
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(this.db.collection('notifications').doc(params.notification.notificationId), {
        ...toAdminPayload(params.notification.data as unknown as Record<string, unknown>),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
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
    const bidsQuerySnap = await this.db
      .collection('jobs')
      .doc(params.jobId)
      .collection('bids')
      .limit(100)
      .get();

    return this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const jobSnap = await tx.get(jobRef);
      const job = fromAdminSnapshot<Job>(jobSnap);
      if (!job) {
        throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Booking request not found.');
      }
      if (params.claim) {
        if (job.status !== 'open' || job.allowBids !== false || job.assignedCleanerId) {
          throw new InstantBookingError(
            409,
            'JOB_ALREADY_TAKEN',
            'Someone else just booked this clean.'
          );
        }
        // An outstanding offer belongs to the invited cleaner; a claim must not take it
        // (the accept path would otherwise mark that cleaner's bid as the accepted one).
        if (job.invitedCleanerId || job.selectedBidId) {
          throw new InstantBookingError(
            409,
            'JOB_OFFER_PENDING',
            'The host has offered this clean to another cleaner.'
          );
        }
      } else {
        if (job.status !== 'pending_acceptance' && job.status !== 'open') {
          throw new InstantBookingError(
            409,
            'BOOKING_NO_LONGER_AVAILABLE',
            'This booking request is no longer awaiting acceptance.'
          );
        }
        if (job.invitedCleanerId !== params.cleanerId) {
          throw new InstantBookingError(
            403,
            'OFFER_NOT_ASSIGNED',
            'This booking offer is not assigned to your cleaner account.'
          );
        }
      }

      // Check 30-min + legacy 1-hour slot locks inside transaction
      const slotRefs = params.slotDocs.map((s) =>
        this.db.collection('cleanerSlots').doc(s.slotId)
      );
      const legacyHourIds = new Set<string>();
      for (const s of params.slotDocs) {
        const hourBucket = Number(s.data.hourBucket);
        const scheduledDate = String(s.data.scheduledDate || '');
        if (scheduledDate && Number.isInteger(hourBucket)) {
          legacyHourIds.add(buildLegacyHourSlotId(params.cleanerId, scheduledDate, hourBucket));
        }
      }
      const legacyRefs = Array.from(legacyHourIds).map((id) =>
        this.db.collection('cleanerSlots').doc(id)
      );

      const bidRefs = bidsQuerySnap.docs.map((d) => d.ref);

      const [slotSnaps, legacySnaps, bidSnaps] = await Promise.all([
        slotRefs.length > 0 ? tx.getAll(...slotRefs) : Promise.resolve([]),
        legacyRefs.length > 0 ? tx.getAll(...legacyRefs) : Promise.resolve([]),
        bidRefs.length > 0 ? tx.getAll(...bidRefs) : Promise.resolve([]),
      ]);

      for (const s of slotSnaps) {
        if (s.exists) {
          throw new InstantBookingError(
            409,
            'SCHEDULE_CONFLICT',
            'You already have a confirmed appointment overlapping this time window.'
          );
        }
      }
      for (const ls of legacySnaps) {
        if (ls.exists) {
          throw new InstantBookingError(
            409,
            'SCHEDULE_CONFLICT',
            'You already have a confirmed appointment overlapping this hour.'
          );
        }
      }

      const slotReservationIds = params.slotDocs.map((s) => s.slotId);
      for (const s of params.slotDocs) {
        tx.set(this.db.collection('cleanerSlots').doc(s.slotId), {
          ...toAdminPayload(s.data),
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      const targetBidId = params.selectedBidId || job.selectedBidId || '';
      tx.update(jobRef, {
        status: 'hired',
        assignedCleanerId: params.cleanerId,
        assignedCleanerName: params.cleanerName,
        agreedPrice: params.agreedPrice,
        confirmedAt: params.confirmedAt,
        slotReservationIds,
        ...(targetBidId ? { selectedBidId: targetBidId } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });

      for (const bSnap of bidSnaps) {
        if (!bSnap.exists) continue;
        const bData = bSnap.data() || {};
        if (bSnap.id === targetBidId) {
          tx.update(bSnap.ref, {
            status: 'accepted',
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else if (bData.status === 'pending' || bData.status === 'offer_sent') {
          tx.update(bSnap.ref, {
            status: 'declined',
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      tx.set(this.db.collection('notifications').doc(params.notification.notificationId), {
        ...toAdminPayload(params.notification.data as unknown as Record<string, unknown>),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return { slotReservationIds, agreedPrice: params.agreedPrice };
    });
  }

  async getPropertyBackupCleaners(propertyId: string): Promise<PropertyBackupCleaners | null> {
    return readPropertyBackupCleanersWithAdmin(this.db, propertyId);
  }

  async commitPropertyBackupCleaners(
    doc: Omit<PropertyBackupCleaners, 'updatedAt'>
  ): Promise<PropertyBackupCleaners> {
    return writePropertyBackupCleanersWithAdmin(this.db, doc);
  }

  async commitBackupReoffer(commit: BackupReofferCommit): Promise<'reoffered' | 'already_processed'> {
    const outcome = await commitBackupReofferWithAdmin(this.db, commit);
    if (outcome === 'reoffered') {
      queueCleanerWorkAlert(() => this.db, {
        cleanerId: commit.nextCleanerId,
        jobId: commit.jobId,
        kind: 'backup_request',
        acceptanceExpiresAt: commit.acceptanceExpiresAt,
      });
    }
    return outcome;
  }

  async commitCleanerDeclineBooking(params: {
    jobId: string;
    cleanerId: string;
    bidId?: string;
    declinedAt: string;
    backupPass?: JobBackupPass;
    notification: {
      notificationId: string;
      data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
    };
  }): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const jobSnap = await tx.get(jobRef);
      const job = fromAdminSnapshot<Job>(jobSnap);
      if (!job) {
        throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Booking request not found.');
      }
      if (job.invitedCleanerId !== params.cleanerId) {
        throw new InstantBookingError(403, 'FORBIDDEN', 'This offer is not assigned to you.');
      }
      // Firestore transactions need every read before the first write.
      const declineBidId = job.status === 'open' ? params.bidId || job.selectedBidId || '' : '';
      const declineBidRef = declineBidId ? jobRef.collection('bids').doc(declineBidId) : null;
      const declineBidSnap = declineBidRef ? await tx.get(declineBidRef) : null;

      if (job.status === 'pending_acceptance') {
        tx.update(jobRef, {
          status: 'cancelled',
          declinedAt: params.declinedAt,
          ...(params.backupPass
            ? {
                backupPasses: FieldValue.arrayUnion(params.backupPass),
                backupChainExhausted: true,
              }
            : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else if (job.status === 'open') {
        const declinedLiveBid =
          Boolean(declineBidSnap?.exists) &&
          ['pending', 'offer_sent'].includes(String(declineBidSnap?.data()?.status || ''));
        tx.update(jobRef, {
          invitedCleanerId: '',
          selectedBidId: '',
          acceptanceExpiresAt: '',
          acceptanceExpiresAtTimestamp: FieldValue.delete(),
          // A declined offer is no longer a live application on the host's board.
          ...(declinedLiveBid && Number(job.applicantCount || 0) > 0
            ? { applicantCount: FieldValue.increment(-1) }
            : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });
        if (declineBidRef && declineBidSnap?.exists) {
          tx.update(declineBidRef, {
            status: 'declined',
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      } else {
        throw new InstantBookingError(
          409,
          'INVALID_JOB_STATE',
          'Booking request can no longer be declined.'
        );
      }

      tx.set(this.db.collection('notifications').doc(params.notification.notificationId), {
        ...toAdminPayload(params.notification.data as unknown as Record<string, unknown>),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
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
    await this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const cleanerRef = this.db.collection('cleanerProfiles').doc(params.cleanerId);
      const [jobSnap, cleanerSnap] = await Promise.all([
        tx.get(jobRef),
        params.incrementCompletedJobs ? tx.get(cleanerRef) : Promise.resolve(null),
      ]);
      const job = fromAdminSnapshot<Job>(jobSnap);
      if (!job) {
        throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Appointment not found.');
      }
      if (job.assignedCleanerId !== params.cleanerId) {
        throw new InstantBookingError(403, 'FORBIDDEN', 'Only the assigned cleaner can update job status.');
      }
      if (job.status !== params.expectedCurrentStatus) {
        throw new InstantBookingError(
          409,
          'INVALID_STATUS_TRANSITION',
          `Cannot mark job "${params.nextStatus}" when current status is "${job.status}".`
        );
      }

      tx.update(jobRef, {
        status: params.nextStatus,
        [params.timestampField]: params.timestampIso,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (params.incrementCompletedJobs && cleanerSnap?.exists) {
        tx.update(cleanerRef, {
          completedJobsCount: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      tx.set(this.db.collection('notifications').doc(params.notification.notificationId), {
        ...toAdminPayload(params.notification.data as unknown as Record<string, unknown>),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  }

  async commitJobPhotos(params: {
    jobId: string;
    photoDocs: { photoId: string; data: Record<string, unknown> }[];
  }): Promise<JobPhoto[]> {
    return this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const [jobSnap, photosSnap] = await Promise.all([
        tx.get(jobRef),
        tx.get(jobRef.collection('photos')),
      ]);
      if (!jobSnap.exists) {
        throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
      }
      const existingCount = photosSnap.size;
      // Room instructions and the assigned cleaner's evidence have independent quotas.
      // Count both groups inside the transaction, including legacy photos without a role.
      const roles = [
        ...photosSnap.docs.map(photo => photo.get('photoRole')),
        ...params.photoDocs.map(photo => photo.data.photoRole),
      ];
      const proofs = roles.filter(role => role === 'completion_proof').length;
      if (Math.max(proofs, roles.length - proofs) > FIELD_LIMITS.jobPhotosMax) {
        throw new InstantBookingError(
          400,
          'PHOTO_LIMIT_EXCEEDED',
          `Maximum ${FIELD_LIMITS.jobPhotosMax} photos allowed for each of room instructions and completion proof.`
        );
      }
      const created: JobPhoto[] = [];
      for (const p of params.photoDocs) {
        tx.set(jobRef.collection('photos').doc(p.photoId), {
          ...toAdminPayload(p.data),
          createdAt: FieldValue.serverTimestamp(),
        });
        created.push({ id: p.photoId, ...(p.data as Omit<JobPhoto, 'id'>) });
      }
      tx.update(jobRef, {
        photoCount: existingCount + params.photoDocs.length,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return created;
    });
  }

  async commitUpdateJobPhotoMeta(params: {
    jobId: string;
    photoId: string;
    patch: { roomLabel: string; focusArea: string; sortOrder: number };
  }): Promise<void> {
    const ref = this.db
      .collection('jobs')
      .doc(params.jobId)
      .collection('photos')
      .doc(params.photoId);
    const snap = await ref.get();
    if (!snap.exists) {
      throw new InstantBookingError(404, 'PHOTO_NOT_FOUND', 'Photo not found.');
    }
    await ref.update(params.patch);
  }

  async commitDeleteJobPhoto(params: { jobId: string; photoId: string }): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const photoRef = jobRef.collection('photos').doc(params.photoId);
      const [jobSnap, photosSnap, targetSnap] = await Promise.all([
        tx.get(jobRef),
        tx.get(jobRef.collection('photos')),
        tx.get(photoRef),
      ]);
      if (!jobSnap.exists || !targetSnap.exists) {
        throw new InstantBookingError(404, 'PHOTO_NOT_FOUND', 'Photo not found.');
      }
      tx.delete(photoRef);
      tx.update(jobRef, {
        photoCount: Math.max(0, photosSnap.size - 1),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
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
    await this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.jobId);
      const ledRef = this.db.collection('ledgerEntries').doc(params.ledgerEntry.entryId);
      const [jobSnap, ledSnap] = await Promise.all([tx.get(jobRef), tx.get(ledRef)]);
      const job = fromAdminSnapshot<Job>(jobSnap);
      if (!job) {
        throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
      }
      if (job.hostId !== params.hostId) {
        throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner can release payment.');
      }
      if (job.status !== 'completed') {
        throw new InstantBookingError(
          409,
          'PAYMENT_NOT_READY',
          'Payment can only be recorded once cleaning is marked completed.'
        );
      }
      if (ledSnap.exists) {
        throw new InstantBookingError(
          409,
          'DUPLICATE_PAYMENT_LEDGER',
          'Payment ledger entry has already been recorded for this job.'
        );
      }

      tx.update(jobRef, {
        status: 'paid',
        paymentStatus: 'recorded_manual',
        paidAt: params.paidAt,
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(ledRef, {
        ...toAdminPayload(params.ledgerEntry as unknown as Record<string, unknown>),
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.set(this.db.collection('notifications').doc(params.notification.notificationId), {
        ...toAdminPayload(params.notification.data as unknown as Record<string, unknown>),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  }

  async commitCleanerReview(params: {
    reviewId: string;
    reviewDoc: Omit<CleanerReview, 'id' | 'createdAt'>;
  }): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('reviews').doc(params.reviewId);
      const snap = await tx.get(ref);
      if (snap.exists) {
        throw new InstantBookingError(
          409,
          'REVIEW_ALREADY_EXISTS',
          'A review has already been submitted for this job.'
        );
      }
      tx.set(ref, {
        ...toAdminPayload(params.reviewDoc as unknown as Record<string, unknown>),
        createdAt: FieldValue.serverTimestamp(),
      });
    });
  }

  async commitUpdateRecurringPlan(params: {
    planId: string;
    hostId: string;
    patch: Record<string, unknown>;
  }): Promise<RecurringServicePlan> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('recurringPlans').doc(params.planId);
      const snap = await tx.get(ref);
      const plan = fromAdminSnapshot<RecurringServicePlan>(snap);
      if (!plan) {
        throw new InstantBookingError(404, 'PLAN_NOT_FOUND', 'Recurring plan not found.');
      }
      if (plan.hostId !== params.hostId) {
        throw new InstantBookingError(403, 'FORBIDDEN', 'Only the plan owner can update it.');
      }
      tx.update(ref, {
        ...toAdminPayload(params.patch),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { ...plan, ...params.patch } as RecurringServicePlan;
    });
  }
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

async function authenticateCaller(
  idToken: string,
  adapter: MarketplaceAdapter,
  options: { requireEmailVerified?: boolean; requireRole?: 'customer' | 'cleaner' } = {}
): Promise<{ identity: VerifiedAuthIdentity; account: UserAccount | null }> {
  const identity = await adapter.verifyIdToken(idToken);
  if (options.requireEmailVerified !== false && !identity.emailVerified) {
    throw new InstantBookingError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Please verify your email address before continuing.'
    );
  }
  const account = await adapter.getUserAccount(identity.uid);
  if (account?.accountSuspended) {
    throw new InstantBookingError(403, 'ACCOUNT_SUSPENDED', 'Account access is suspended.');
  }
  if (options.requireRole === 'customer' && (!account || !isCustomerAccountRole(account.role))) {
    throw new InstantBookingError(
      403,
      'CUSTOMER_ROLE_REQUIRED',
      'Only customer accounts can perform this booking action.'
    );
  }
  if (options.requireRole === 'cleaner' && (!account || !isCleanerAccountRole(account.role))) {
    throw new InstantBookingError(
      403,
      'CLEANER_ROLE_REQUIRED',
      'Only solo cleaner accounts can perform this action.'
    );
  }
  return { identity, account };
}

/**
 * Returns non-PII schedule busy intervals for a cleaner on a single date.
 * Never exposes hostId, jobId, property names, or client addresses.
 */
export async function getCleanerPublicAvailability(
  cleanerId: string,
  date: string,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<CleanerPublicAvailabilityResponse> {
  await authenticateCaller(idToken, adapter, { requireEmailVerified: false });

  const safeCleanerId = clampString(cleanerId, 128);
  const safeDate = String(date || '').trim();
  if (!safeCleanerId || !isValidCalendarIsoDate(safeDate)) {
    throw new InstantBookingError(
      400,
      'INVALID_AVAILABILITY_QUERY',
      'Valid cleanerId and YYYY-MM-DD date are required.'
    );
  }

  const cleaner = await adapter.getCleanerProfile(safeCleanerId);
  if (!cleaner) {
    throw new InstantBookingError(404, 'CLEANER_NOT_FOUND', 'Cleaner profile not found.');
  }

  const [slots, confirmedJobs] = await Promise.all([
    adapter.listCleanerSlotsForDate(safeCleanerId, safeDate),
    adapter.listConfirmedCleanerJobsForDate(safeCleanerId, safeDate),
  ]);

  const bucketTypeMap = new Map<number, 'appointment' | 'buffer'>();
  for (const s of slots) {
    const slotType = s.slotType === 'buffer' ? 'buffer' : 'appointment';
    for (const b of getReservationSlotBuckets(s)) {
      if (bucketTypeMap.get(b) !== 'appointment') {
        bucketTypeMap.set(b, slotType);
      }
    }
  }

  for (const j of confirmedJobs) {
    const parsed = parseTimeWindowStrict(j.timeWindow);
    if (!parsed) continue;
    for (const b of parsed.slotBuckets) {
      bucketTypeMap.set(b, 'appointment');
    }
  }

  // Merge adjacent buckets of the same type into clean minute intervals
  const sortedBuckets = Array.from(bucketTypeMap.entries()).sort((a, b) => a[0] - b[0]);
  const busyIntervals: CleanerAvailabilityInterval[] = [];
  for (const [bucket, slotType] of sortedBuckets) {
    const startMinute = bucket * SLOT_BUCKET_MINUTES;
    const endMinute = startMinute + SLOT_BUCKET_MINUTES;
    const prev = busyIntervals[busyIntervals.length - 1];
    if (prev && prev.endMinute === startMinute && prev.slotType === slotType) {
      prev.endMinute = endMinute;
    } else {
      busyIntervals.push({ startMinute, endMinute, slotType });
    }
  }

  const dayKey = getDayKeyFromIsoDate(safeDate);
  const weeklyHours = dayKey ? cleaner.availability?.[dayKey] || 'Off' : 'Off';
  const dayAvail = parseAvailabilityWindow(weeklyHours).available;
  const blocked = Array.isArray(cleaner.blockedDates) && cleaner.blockedDates.includes(safeDate);

  return {
    cleanerId: safeCleanerId,
    date: safeDate,
    dayAvailable: dayAvail && !blocked,
    weeklyHours,
    blocked,
    travelBufferMinutes: normalizeTravelBufferMinutes(cleaner.travelBufferMinutes ?? 0),
    busyIntervals,
  };
}

export async function migrateUserAccountRole(
  targetRole: AccountRole,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<UserAccount> {
  const { identity, account } = await authenticateCaller(idToken, adapter);
  if (!account) {
    throw new InstantBookingError(404, 'ACCOUNT_NOT_FOUND', 'User account not found.');
  }
  if (targetRole !== 'customer' && targetRole !== 'cleaner') {
    throw new InstantBookingError(400, 'INVALID_TARGET_ROLE', 'Target role must be customer or cleaner.');
  }
  if (account.role !== 'both' && !(account.role === 'host' && targetRole === 'customer')) {
    throw new InstantBookingError(
      403,
      'ROLE_ESCALATION_FORBIDDEN',
      'Account role cannot be switched once established.'
    );
  }

  const existingCleaner = await adapter.getCleanerProfile(identity.uid);
  const archiveExistingProfile = targetRole === 'customer' && Boolean(existingCleaner);
  const reactivateExistingProfile = targetRole === 'cleaner' && Boolean(existingCleaner);

  let createDefaultProfile: Omit<CleanerProfile, 'createdAt' | 'updatedAt'> | undefined;
  if (targetRole === 'cleaner' && !existingCleaner) {
    createDefaultProfile = buildDefaultCleanerProfile(
      identity.uid,
      account.displayName || identity.displayName || 'Solo Cleaner'
    );
  }

  return adapter.commitAccountMigration({
    uid: identity.uid,
    targetRole,
    archiveExistingProfile,
    reactivateExistingProfile,
    createDefaultProfile,
  });
}

export function buildDefaultCleanerProfile(
  uid: string,
  displayName: string
): Omit<CleanerProfile, 'createdAt' | 'updatedAt'> {
  return {
    uid,
    displayName: clampString(displayName, FIELD_LIMITS.displayName) || 'Solo Cleaner',
    photoUrl: '',
    homeTown: 'Portland, ME',
    serviceTowns: ['Portland, ME'],
    stateCode: 'ME',
    postalCode: '04101',
    serviceRadiusMiles: 20,
    servicesOffered: ['airbnb_turnover', 'residential', 'deep_clean', 'move_in_out'],
    minBookingHours: 2,
    yearsExperience: 1,
    languages: ['English'],
    bringsSupplies: true,
    supplyNotes: 'Eco-friendly supplies included',
    bio: 'Independent local solo cleaner taking bookings via Linx.',
    references: [],
    idVerified: false,
    backgroundCheckStatus: 'none',
    insuranceStatus: 'none',
    insuranceVerifiedAt: '',
    availability: {
      mon: '8:00 AM - 4:00 PM',
      tue: '8:00 AM - 4:00 PM',
      wed: '8:00 AM - 4:00 PM',
      thu: '8:00 AM - 4:00 PM',
      fri: '8:00 AM - 4:00 PM',
      sat: '9:00 AM - 2:00 PM',
      sun: 'Off',
    },
    availabilityUpdatedAt: new Date().toISOString().slice(0, 10),
    completedJobsCount: 0,
    onTimeRate: 100,
    hourlyGuide: 45,
    isSoloVerified: true,
    marketplaceActive: true,
    bookingMode: 'manual',
    travelBufferMinutes: 0,
    instantBookLeadHours: 0,
    ecoCertified: false,
    deepCertified: false,
    oshaCertified: false,
  };
}

export async function initializeCleanerProfileOnBackend(
  displayNameInput: string | undefined,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<CleanerProfile> {
  const { identity, account } = await authenticateCaller(idToken, adapter, {
    requireRole: 'cleaner',
  });
  const profile = buildDefaultCleanerProfile(
    identity.uid,
    displayNameInput || account?.displayName || identity.displayName || 'Solo Cleaner'
  );
  return adapter.commitInitializeCleanerProfile(profile);
}

const ID_REQUIRED_MESSAGE =
  'Upload a photo of your government ID on your profile. Once LINX approves it, you can apply to and accept jobs.';

/** The one rule for "may this cleaner be put in someone's home": an ID a LINX admin approved. */
function assertCleanerIdApproved(cleaner: { idVerified?: boolean } | null | undefined): void {
  if (!cleaner || cleaner.idVerified !== true) {
    throw new InstantBookingError(403, 'CLEANER_ID_NOT_VERIFIED', ID_REQUIRED_MESSAGE);
  }
}

export async function submitCleanerIdDocumentOnBackend(
  objectPath: string,
  idToken: string,
  adapter: MarketplaceAdapter,
  checks: { prefixFor: (uid: string) => string; exists: (path: string) => Promise<boolean> }
): Promise<{ idReviewPending: true }> {
  const { identity } = await authenticateCaller(idToken, adapter, {
    requireRole: 'cleaner',
    requireEmailVerified: true,
  });
  const path = String(objectPath || '').trim();
  if (!path.startsWith(checks.prefixFor(identity.uid)) || path.includes('..')) {
    throw new InstantBookingError(400, 'INVALID_ID_DOCUMENT', 'That upload does not belong to your account.');
  }
  if (!(await checks.exists(path))) {
    throw new InstantBookingError(400, 'ID_DOCUMENT_MISSING', 'The ID photo did not finish uploading. Please try again.');
  }
  const cleaner = await adapter.getCleanerProfile(identity.uid);
  if (!cleaner) {
    throw new InstantBookingError(403, 'CLEANER_PROFILE_REQUIRED', 'Create your cleaner profile first.');
  }
  if (cleaner.idVerified === true) {
    throw new InstantBookingError(409, 'ID_ALREADY_VERIFIED', 'Your ID is already verified.');
  }
  const nowIso = new Date().toISOString();
  await adapter.commitUpdateCleanerProfile({
    cleanerId: identity.uid,
    publicPatch: { idReviewPending: true, idRejectionNote: '' },
    privatePatch: { idDocumentPath: path, idDocumentSubmittedAt: nowIso },
  });
  return { idReviewPending: true };
}

export async function getOwnCleanerPrivateVerification(
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<CleanerPrivateVerification | null> {
  const { identity } = await authenticateCaller(idToken, adapter, {
    requireEmailVerified: true,
  });
  return adapter.getCleanerPrivateVerification(identity.uid);
}

export async function updateCleanerProfileOnBackend(
  raw: Record<string, unknown>,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<{
  publicProfile: CleanerProfile;
  privateVerification: CleanerPrivateVerification | null;
}> {
  const { identity } = await authenticateCaller(idToken, adapter, {
    requireRole: 'cleaner',
  });

  if (!raw || typeof raw !== 'object') {
    throw new InstantBookingError(400, 'INVALID_PAYLOAD', 'Request body must be a JSON object.');
  }

  // Strictly block any client attempt to forge verification badges or performance metrics
  const forbiddenKeys = [
    'idVerified',
    'completedJobsCount',
    'onTimeRate',
    'insuranceVerifiedAt',
    'isSoloVerified',
  ];
  for (const key of forbiddenKeys) {
    if (key in raw) {
      throw new InstantBookingError(
        403,
        'VERIFICATION_FIELD_PROTECTED',
        `Field "${key}" can only be set by server verification workflows.`
      );
    }
  }
  if (raw.backgroundCheckStatus === 'verified' || raw.insuranceStatus === 'verified') {
    throw new InstantBookingError(
      403,
      'VERIFICATION_STATUS_FORBIDDEN',
      'Verification badges cannot be self-activated.'
    );
  }

  const publicPatch: Record<string, unknown> = {};
  const privatePatch: Record<string, unknown> = {};

  if (raw.displayName !== undefined) {
    const val = clampString(raw.displayName, FIELD_LIMITS.displayName);
    if (!val) throw new InstantBookingError(400, 'INVALID_DISPLAY_NAME', 'Display name cannot be empty.');
    publicPatch.displayName = val;
  }
  if (raw.homeTown !== undefined) {
    const val = clampString(raw.homeTown, FIELD_LIMITS.homeTown);
    if (!val) throw new InstantBookingError(400, 'INVALID_HOMETOWN', 'Home town is required.');
    publicPatch.homeTown = val;
    publicPatch.stateCode = getStateFromLocation(val);
  }
  if (raw.postalCode !== undefined) publicPatch.postalCode = clampString(raw.postalCode, 16);
  if (raw.photoUrl !== undefined) publicPatch.photoUrl = clampString(raw.photoUrl, 500);
  if (raw.supplyNotes !== undefined) publicPatch.supplyNotes = clampString(raw.supplyNotes, FIELD_LIMITS.supplyNotes);
  if (raw.bio !== undefined) publicPatch.bio = clampString(raw.bio, FIELD_LIMITS.bio);
  if (raw.bringsSupplies !== undefined) publicPatch.bringsSupplies = Boolean(raw.bringsSupplies);
  if (raw.ecoCertified !== undefined) publicPatch.ecoCertified = Boolean(raw.ecoCertified);
  if (raw.deepCertified !== undefined) publicPatch.deepCertified = Boolean(raw.deepCertified);
  if (raw.oshaCertified !== undefined) publicPatch.oshaCertified = Boolean(raw.oshaCertified);

  if (raw.yearsExperience !== undefined) {
    publicPatch.yearsExperience = Math.max(0, Math.min(50, Math.round(Number(raw.yearsExperience) || 0)));
  }
  if (raw.hourlyGuide !== undefined) {
    publicPatch.hourlyGuide = Math.max(15, Math.min(250, Math.round(Number(raw.hourlyGuide) || 45)));
  }
  if (raw.serviceRadiusMiles !== undefined) {
    publicPatch.serviceRadiusMiles = Math.max(5, Math.min(100, Math.round(Number(raw.serviceRadiusMiles) || 20)));
  }
  if (raw.minBookingHours !== undefined) {
    publicPatch.minBookingHours = Math.max(1, Math.min(8, Math.round(Number(raw.minBookingHours) || 2)));
  }
  if (raw.travelBufferMinutes !== undefined) {
    publicPatch.travelBufferMinutes = normalizeTravelBufferMinutes(raw.travelBufferMinutes);
  }
  if (raw.instantBookLeadHours !== undefined) {
    publicPatch.instantBookLeadHours = Math.max(0, Math.min(168, Math.round(Number(raw.instantBookLeadHours) || 0)));
  }
  if (raw.bookingMode !== undefined) {
    const mode = String(raw.bookingMode) as CleanerBookingMode;
    if (!['manual', 'instant', 'both'].includes(mode)) {
      throw new InstantBookingError(400, 'INVALID_BOOKING_MODE', 'Unsupported bookingMode value.');
    }
    publicPatch.bookingMode = mode;
  }
  if (raw.marketplaceActive !== undefined) {
    publicPatch.marketplaceActive = Boolean(raw.marketplaceActive);
  }
  if (Array.isArray(raw.serviceTowns)) {
    publicPatch.serviceTowns = raw.serviceTowns
      .map((s) => clampString(s, 80))
      .filter(Boolean)
      .slice(0, FIELD_LIMITS.serviceTownsMax);
  }
  if (Array.isArray(raw.languages)) {
    publicPatch.languages = raw.languages
      .map((s) => clampString(s, 40))
      .filter(Boolean)
      .slice(0, FIELD_LIMITS.languagesMax);
  }
  if (Array.isArray(raw.references)) {
    publicPatch.references = raw.references
      .map((s) => clampString(s, 140))
      .filter(Boolean)
      .slice(0, FIELD_LIMITS.referencesMax);
  }
  if (Array.isArray(raw.servicesOffered)) {
    publicPatch.servicesOffered = raw.servicesOffered
      .map((s) => clampString(s, 40))
      .filter(Boolean)
      .slice(0, FIELD_LIMITS.servicesOfferedMax);
  }
  if (raw.availability && typeof raw.availability === 'object') {
    const av = raw.availability as Partial<WeeklyAvailability>;
    publicPatch.availability = {
      mon: clampString(av.mon ?? 'Off', 40) || 'Off',
      tue: clampString(av.tue ?? 'Off', 40) || 'Off',
      wed: clampString(av.wed ?? 'Off', 40) || 'Off',
      thu: clampString(av.thu ?? 'Off', 40) || 'Off',
      fri: clampString(av.fri ?? 'Off', 40) || 'Off',
      sat: clampString(av.sat ?? 'Off', 40) || 'Off',
      sun: clampString(av.sun ?? 'Off', 40) || 'Off',
    };
    publicPatch.availabilityUpdatedAt = new Date().toISOString().slice(0, 10);
  }

  // Private blocked dates live in /private/verification
  if (Array.isArray(raw.blockedDates)) {
    privatePatch.blockedDates = raw.blockedDates
      .map((d) => String(d || '').trim())
      .filter((d) => isValidCalendarIsoDate(d))
      .slice(0, 90);
  }

  // Pending background check request
  if (raw.backgroundCheckStatus === 'pending' || raw.backgroundCheckStatus === 'none') {
    publicPatch.backgroundCheckStatus = raw.backgroundCheckStatus;
    if (raw.backgroundCheckStatus === 'pending') {
      privatePatch.backgroundCheckRequestedAt = new Date().toISOString();
    }
  }

  // Insurance details: sensitive policyNumber & COI go ONLY into /private/verification;
  // public summary keeps only status ('none'|'pending'), carrier, coverageLimit, bonded, expiresAt,
  // and any change resets insuranceVerifiedAt and forces status out of 'verified'.
  let insuranceTouched = false;
  if (raw.insuranceCarrier !== undefined) {
    const val = clampString(raw.insuranceCarrier, 80);
    publicPatch.insuranceCarrier = val;
    privatePatch.insuranceCarrier = val;
    insuranceTouched = true;
  }
  if (raw.insuranceCoverageLimit !== undefined) {
    const val = clampString(raw.insuranceCoverageLimit, 80);
    publicPatch.insuranceCoverageLimit = val;
    privatePatch.insuranceCoverageLimit = val;
    insuranceTouched = true;
  }
  if (raw.insuranceBonded !== undefined) {
    const val = Boolean(raw.insuranceBonded);
    publicPatch.insuranceBonded = val;
    privatePatch.insuranceBonded = val;
    insuranceTouched = true;
  }
  if (raw.insuranceBondAmount !== undefined) {
    const val = clampString(raw.insuranceBondAmount, 60);
    publicPatch.insuranceBondAmount = val;
    privatePatch.insuranceBondAmount = val;
    insuranceTouched = true;
  }
  if (raw.insuranceExpiresAt !== undefined) {
    const val = clampString(raw.insuranceExpiresAt, 40);
    publicPatch.insuranceExpiresAt = val;
    privatePatch.insuranceExpiresAt = val;
    insuranceTouched = true;
  }
  if (raw.insurancePolicyNumber !== undefined) {
    privatePatch.insurancePolicyNumber = clampString(raw.insurancePolicyNumber, 80);
    insuranceTouched = true;
  }
  if (raw.insuranceCertificateUrl !== undefined) {
    privatePatch.insuranceCertificateUrl = clampString(raw.insuranceCertificateUrl, FIELD_LIMITS.photoUrlMax);
    insuranceTouched = true;
  }
  if (raw.insuranceStatus !== undefined || insuranceTouched) {
    const requested = raw.insuranceStatus === 'none' ? 'none' : 'pending';
    publicPatch.insuranceStatus = requested;
    publicPatch.insuranceVerifiedAt = '';
    privatePatch.insuranceSubmittedAt = new Date().toISOString();
  }

  return adapter.commitUpdateCleanerProfile({
    cleanerId: identity.uid,
    publicPatch,
    privatePatch: Object.keys(privatePatch).length > 0 ? privatePatch : undefined,
  });
}

export interface CreateMarketplaceJobResult {
  jobId: string;
  status: 'open' | 'pending_acceptance';
  bookingType: 'open_job' | 'direct_request';
  recurringSeriesId?: string;
}

export async function createMarketplaceJobOnBackend(
  raw: CreateMarketplaceJobPayload,
  idToken: string,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<CreateMarketplaceJobResult> {
  const caller = await authenticateCaller(idToken, adapter, {
    requireRole: 'customer',
  });
  return createMarketplaceJobForHost(raw, caller, adapter, now);
}

/**
 * Trusted entry point for server-initiated job creation (scheduled calendar sync).
 * The caller must already have resolved and authorized the host; every validation
 * and write below is identical to the authenticated API path.
 */
export async function createMarketplaceJobForHost(
  raw: CreateMarketplaceJobPayload,
  caller: { identity: VerifiedAuthIdentity; account: UserAccount | null },
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<CreateMarketplaceJobResult> {
  const { identity, account } = caller;
  if (!account || !isCustomerAccountRole(account.role)) {
    throw new InstantBookingError(
      403,
      'CUSTOMER_ROLE_REQUIRED',
      'Only customer accounts can perform this booking action.'
    );
  }

  if (!raw || typeof raw !== 'object') {
    throw new InstantBookingError(400, 'INVALID_PAYLOAD', 'Request body must be a JSON object.');
  }
  const propertyName = clampString(raw.propertyName, FIELD_LIMITS.propertyName);
  const town = clampString(raw.town, FIELD_LIMITS.homeTown);
  const streetAddress = clampString(raw.streetAddress, FIELD_LIMITS.streetAddress);
  const scheduledDate = String(raw.scheduledDate || '').trim();
  const timeWindow = clampString(raw.timeWindow, 60);

  if (!propertyName) throw new InstantBookingError(400, 'MISSING_PROPERTY_NAME', 'Property name is required.');
  if (!town) throw new InstantBookingError(400, 'MISSING_TOWN', 'Town / city is required.');
  if (!streetAddress) throw new InstantBookingError(400, 'MISSING_ADDRESS', 'Private street address is required.');
  if (!isValidCalendarIsoDate(scheduledDate)) {
    throw new InstantBookingError(400, 'INVALID_DATE', 'Scheduled date must be YYYY-MM-DD.');
  }
  if (!parseTimeWindowStrict(timeWindow)) {
    throw new InstantBookingError(
      400,
      'INVALID_TIME_WINDOW',
      'Time window must specify a valid start and end time.'
    );
  }
  const postedPrice = Number(raw.postedPrice);
  if (!Number.isFinite(postedPrice) || postedPrice < 30 || postedPrice > 5000) {
    throw new InstantBookingError(400, 'INVALID_PRICE', 'Posted price must be between $30 and $5,000.');
  }

  const validCleanTypes: CleanType[] = ['turnover', 'standard', 'deep', 'move_out', 'commercial'];
  if (!validCleanTypes.includes(raw.cleanType)) {
    throw new InstantBookingError(400, 'INVALID_CLEAN_TYPE', 'Unsupported cleaning service type.');
  }

  let ianaTimezone = resolvePropertyTimezone(raw.ianaTimezone, town);
  const propertyId = clampString(raw.propertyId || '', 128);
  if (propertyId) {
    const property = await adapter.getProperty(propertyId);
    if (!property) {
      throw new InstantBookingError(404, 'PROPERTY_NOT_FOUND', 'Referenced property was not found.');
    }
    if (property.hostId !== identity.uid) {
      throw new InstantBookingError(
        403,
        'PROPERTY_ACCESS_DENIED',
        'You do not have permission to post a cleaning for this property.'
      );
    }
    ianaTimezone = resolvePropertyTimezone(property.ianaTimezone || raw.ianaTimezone, property.town || town);
  }

  const invitedCleanerId = clampString(raw.invitedCleanerId || '', 128);
  if (invitedCleanerId) {
    if (invitedCleanerId === identity.uid) {
      throw new InstantBookingError(
        403,
        'SELF_INVITE_FORBIDDEN',
        'You cannot send a direct cleaning request to your own account.'
      );
    }
    const invitedCleaner = await adapter.getCleanerProfile(invitedCleanerId);
    if (!invitedCleaner || invitedCleaner.marketplaceActive !== true) {
      throw new InstantBookingError(
        404,
        'CLEANER_NOT_AVAILABLE',
        'Invited cleaner profile is not active in the marketplace.'
      );
    }
    await assertCleanerPayoutReady((uid) => adapter.getUserAccount(uid), invitedCleanerId, 'host');
  }

  const isDirectRequest = Boolean(invitedCleanerId);
  const status: 'open' | 'pending_acceptance' = isDirectRequest ? 'pending_acceptance' : 'open';
  const bookingType: 'open_job' | 'direct_request' = isDirectRequest
    ? 'direct_request'
    : 'open_job';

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

  let recurringSeriesId: string | undefined;
  let occurrenceIndex: number | undefined;
  let jobId: string;
  let recurringPlan: { planId: string; data: Record<string, unknown> } | undefined;

  if (recurrence !== 'one_time') {
    const planId = `plan_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
    recurringSeriesId = planId;
    occurrenceIndex = 1;
    jobId = buildRecurringOccurrenceJobId(planId, 1);
    let preferredCleanerName = '';
    if (invitedCleanerId) {
      const c = await adapter.getCleanerProfile(invitedCleanerId);
      preferredCleanerName = c?.displayName || '';
    }
    recurringPlan = {
      planId,
      data: {
        hostId: identity.uid,
        propertyId,
        propertyName,
        town,
        ianaTimezone,
        beds: Math.max(0, Math.min(20, Number(raw.beds) || 0)),
        baths: Math.max(0, Math.min(20, Number(raw.baths) || 0)),
        sqft: Math.max(150, Math.min(30000, Math.round(Number(raw.sqft) || 1200))),
        cleanType: raw.cleanType,
        recurrence,
        flexibility,
        timeWindow,
        pricePerVisit: Math.round(postedPrice),
        preferredCleanerId: invitedCleanerId,
        preferredCleanerName: clampString(preferredCleanerName, FIELD_LIMITS.displayName),
        active: true,
        nextOccurrenceDate: computeNextOccurrenceDate(scheduledDate, recurrence),
        occurrencesCreated: 1,
        lastGeneratedJobId: jobId,
        notes: clampString(raw.notes || '', FIELD_LIMITS.notes),
      },
    };
  } else {
    jobId = `job_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
  }

  let acceptanceExpiresAt = '';
  let acceptanceExpiresAtTimestamp: unknown;
  if (isDirectRequest) {
    const expDate = computeAcceptanceExpirationDate(scheduledDate, 24, now, ianaTimezone);
    acceptanceExpiresAt = expDate.toISOString();
    acceptanceExpiresAtTimestamp = asFirestoreTimestamp(expDate);
  }

  const sanitizedPhotos = (raw.photos || [])
    .filter((p) => p.imageDataUrl && p.imageDataUrl.length >= 10)
    .slice(0, FIELD_LIMITS.jobPhotosMax);

  const hostName = clampString(
    account?.displayName || identity.displayName || 'Customer',
    FIELD_LIMITS.displayName
  );

  const jobDoc: Record<string, unknown> = {
    hostId: identity.uid,
    hostName,
    propertyId,
    propertyName,
    town,
    ianaTimezone,
    stateCode: getStateFromLocation(town),
    beds: Math.max(0, Math.min(20, Number(raw.beds) || 0)),
    baths: Math.max(0, Math.min(20, Number(raw.baths) || 0)),
    sqft: Math.max(150, Math.min(30000, Math.round(Number(raw.sqft) || 1200))),
    cleanType: raw.cleanType,
    scheduledDate,
    timeWindow,
    urgency: raw.urgency === 'rush' || raw.urgency === 'same_day' ? raw.urgency : 'standard',
    postedPrice: Math.round(postedPrice),
    agreedPrice: 0,
    platformFeePct: FIELD_LIMITS.flatCleanerFeePct,
    allowBids: isDirectRequest ? false : raw.allowBids !== false,
    source: raw.source === 'airbnb_ical' ? 'airbnb_ical' : 'manual',
    guestCheckoutNote: clampString(raw.guestCheckoutNote || '', FIELD_LIMITS.guestCheckoutNote),
    notes: clampString(raw.notes || '', FIELD_LIMITS.notes),
    status,
    bookingType,
    paymentStatus: 'unpaid',
    recurrence,
    flexibility,
    assignedCleanerId: '',
    assignedCleanerName: '',
    invitedCleanerId,
    onTheWayAt: '',
    arrivedAt: '',
    completedAt: '',
    paidAt: '',
    photoCount: sanitizedPhotos.length,
    ...(acceptanceExpiresAt ? { acceptanceExpiresAt } : {}),
    ...(acceptanceExpiresAtTimestamp ? { acceptanceExpiresAtTimestamp } : {}),
    ...(recurringSeriesId ? { recurringSeriesId, occurrenceIndex } : {}),
    ...(raw.externalBookingUid
      ? { externalBookingUid: clampString(raw.externalBookingUid, 180) }
      : {}),
    ...(raw.feedChannel ? { feedChannel: raw.feedChannel } : {}),
  };

  const accessDoc: Record<string, unknown> = {
    hostId: identity.uid,
    streetAddress,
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
      photoRole: 'focus_area',
    },
  }));

  const notification = isDirectRequest
    ? {
        notificationId: `notif_req_${jobId}_cleaner`,
        data: {
          notificationId: `notif_req_${jobId}_cleaner`,
          recipientUid: invitedCleanerId,
          actorUid: identity.uid,
          type: 'offer_received' as const,
          jobId,
          title: `New booking request: ${propertyName}`,
          body: `${hostName} requested a ${scheduledDate} (${timeWindow}) clean in ${town} for $${Math.round(postedPrice)}.`,
          read: false,
        },
      }
    : undefined;

  await adapter.commitCreateMarketplaceJob({
    jobId,
    jobDoc,
    accessDoc,
    photoDocs,
    recurringPlan,
    notification,
  });

  return {
    jobId,
    status,
    bookingType,
    ...(recurringSeriesId ? { recurringSeriesId } : {}),
  };
}

export async function updateOpenOrPendingJobOnBackend(
  jobId: string,
  raw: UpdateOpenJobPayload,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<Job> {
  const { identity } = await authenticateCaller(idToken, adapter, {
    requireRole: 'customer',
  });
  const safeJobId = clampString(jobId, 128);
  const existing = await adapter.getJob(safeJobId);
  if (!existing) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
  if (existing.hostId !== identity.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner can edit this job.');
  }
  if (existing.status !== 'open' && existing.status !== 'pending_acceptance') {
    throw new InstantBookingError(
      409,
      'JOB_NOT_EDITABLE',
      'Confirmed or completed jobs must use the reschedule workflow.'
    );
  }

  const patch: Record<string, unknown> = {};
  if (raw.scheduledDate !== undefined) {
    const d = String(raw.scheduledDate).trim();
    if (!isValidCalendarIsoDate(d)) {
      throw new InstantBookingError(400, 'INVALID_DATE', 'scheduledDate must be YYYY-MM-DD.');
    }
    patch.scheduledDate = d;
  }
  if (raw.timeWindow !== undefined) {
    const tw = clampString(raw.timeWindow, 60);
    if (!parseTimeWindowStrict(tw)) {
      throw new InstantBookingError(400, 'INVALID_TIME_WINDOW', 'timeWindow must be valid.');
    }
    patch.timeWindow = tw;
  }
  if (raw.guestCheckoutNote !== undefined) {
    patch.guestCheckoutNote = clampString(raw.guestCheckoutNote, FIELD_LIMITS.guestCheckoutNote);
  }
  if (raw.notes !== undefined) {
    patch.notes = clampString(raw.notes, FIELD_LIMITS.notes);
  }
  if (raw.postedPrice !== undefined) {
    const p = Number(raw.postedPrice);
    if (!Number.isFinite(p) || p < 30 || p > 5000) {
      throw new InstantBookingError(400, 'INVALID_PRICE', 'Posted price must be between $30 and $5,000.');
    }
    patch.postedPrice = Math.round(p);
  }

  return adapter.commitUpdateOpenJob({
    jobId: safeJobId,
    patch,
    expectedStatuses: ['open', 'pending_acceptance'],
  });
}

export async function cancelCustomerJobOnBackend(
  jobId: string,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<void> {
  const { identity } = await authenticateCaller(idToken, adapter, {
    requireRole: 'customer',
  });
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
  if (job.hostId !== identity.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner can cancel this job.');
  }
  if (job.status !== 'open' && job.status !== 'pending_acceptance' && job.status !== 'hired') {
    throw new InstantBookingError(
      409,
      'JOB_NOT_CANCELLABLE',
      `Jobs in "${job.status}" status cannot be cancelled.`
    );
  }

  const targetCleaner = job.assignedCleanerId || job.invitedCleanerId;
  const notification = targetCleaner
    ? {
        notificationId: `notif_cancel_${safeJobId}_${randomUUID().replace(/-/g, '').slice(0, 6)}`,
        data: {
          notificationId: `notif_cancel_${safeJobId}`,
          recipientUid: targetCleaner,
          actorUid: identity.uid,
          type: 'booking_expired' as const,
          jobId: safeJobId,
          title: `Booking cancelled: ${job.propertyName}`,
          body: `${job.hostName} cancelled the ${job.scheduledDate} (${job.timeWindow}) cleaning request.`,
          read: false,
        },
      }
    : undefined;
  if (notification) {
    notification.data.notificationId = notification.notificationId;
  }

  await adapter.commitCancelJob({
    jobId: safeJobId,
    expectedStatuses: ['open', 'pending_acceptance', 'hired'],
    slotIdsHint: job.slotReservationIds || [],
    notification,
  });
}

export async function submitJobBidOnBackend(
  jobId: string,
  raw: SubmitBidPayload,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<{ bidId: string; bidAmount: number; cleanerName: string }> {
  const { identity, account } = await authenticateCaller(idToken, adapter, {
    requireRole: 'cleaner',
  });
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
  if (job.status !== 'open') {
    throw new InstantBookingError(409, 'JOB_NOT_OPEN', 'This job is no longer open for applications.');
  }
  if (job.hostId === identity.uid) {
    throw new InstantBookingError(403, 'SELF_BID_FORBIDDEN', 'You cannot apply to your own job.');
  }

  const cleaner = await adapter.getCleanerProfile(identity.uid);
  if (!cleaner || cleaner.marketplaceActive === false) {
    throw new InstantBookingError(
      403,
      'CLEANER_PROFILE_REQUIRED',
      'An active cleaner profile is required to apply to marketplace jobs.'
    );
  }
  assertCleanerIdApproved(cleaner);

  let bidType: 'take_posted' | 'custom_bid' =
    raw.bidType === 'custom_bid' ? 'custom_bid' : 'take_posted';
  let bidAmount = Math.round(Number(raw.bidAmount) || job.postedPrice);

  if (!job.allowBids) {
    bidType = 'take_posted';
    bidAmount = job.postedPrice;
  } else if (bidType === 'take_posted') {
    bidAmount = job.postedPrice;
  }

  if (!Number.isFinite(bidAmount) || bidAmount < 30 || bidAmount > 5000) {
    throw new InstantBookingError(400, 'INVALID_BID_AMOUNT', 'Bid amount must be between $30 and $5,000.');
  }

  // Deterministic per-(job, cleaner) bid ID enforces at most one active application per cleaner
  const bidId = `${safeJobId}__${identity.uid}`;
  const bidDoc: Record<string, unknown> = {
    jobId: safeJobId,
    cleanerId: identity.uid,
    cleanerName: clampString(
      cleaner.displayName || account?.displayName || identity.displayName || 'Solo Cleaner',
      FIELD_LIMITS.displayName
    ),
    hostId: job.hostId,
    bidAmount,
    bidType,
    message: clampString(raw.message || '', FIELD_LIMITS.bidMessage),
    // Server-derived authoritative verification claims — never trusted from client payload
    idVerified: cleaner.idVerified === true,
    backgroundChecked: cleaner.backgroundCheckStatus === 'verified',
    isInsured: cleaner.insuranceStatus === 'verified',
    insuranceBonded: cleaner.insuranceBonded === true,
    insuranceCarrier: clampString(cleaner.insuranceCarrier || '', 80),
    insuranceCoverageLimit: clampString(cleaner.insuranceCoverageLimit || '', 80),
    yearsExperience: Number(cleaner.yearsExperience) || 1,
    bringsSupplies: cleaner.bringsSupplies === true,
    status: 'pending',
  };

  await adapter.commitSubmitBid({
    jobId: safeJobId,
    bidId,
    bidDoc,
  });

  return { bidId, bidAmount, cleanerName: String(bidDoc.cleanerName || '') };
}

export async function withdrawJobBidOnBackend(
  jobId: string,
  bidId: string,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<void> {
  const { identity } = await authenticateCaller(idToken, adapter, {
    requireRole: 'cleaner',
  });
  await adapter.commitWithdrawBid({
    jobId: clampString(jobId, 128),
    bidId: clampString(bidId, 128),
    cleanerId: identity.uid,
  });
}

export async function sendCustomerOfferOnBackend(
  jobId: string,
  bidId: string,
  idToken: string,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<{ acceptanceExpiresAt: string; cleanerId: string; offerAmount: number }> {
  const { identity } = await authenticateCaller(idToken, adapter, {
    requireRole: 'customer',
  });
  const safeJobId = clampString(jobId, 128);
  const safeBidId = clampString(bidId, 128);

  const [job, bid] = await Promise.all([
    adapter.getJob(safeJobId),
    adapter.getJobBid(safeJobId, safeBidId),
  ]);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
  if (job.hostId !== identity.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner can send an offer.');
  }
  if (job.status !== 'open') {
    throw new InstantBookingError(409, 'JOB_NOT_OPEN', 'Offers can only be sent on open jobs.');
  }
  if (!bid || bid.jobId !== safeJobId || bid.status !== 'pending') {
    throw new InstantBookingError(409, 'BID_NOT_PENDING', 'Selected applicant bid is not pending.');
  }
  if (bid.cleanerId === identity.uid) {
    throw new InstantBookingError(403, 'SELF_HIRE_FORBIDDEN', 'You cannot hire your own account.');
  }
  const bidCleaner = await adapter.getCleanerProfile(bid.cleanerId);
  if (!bidCleaner || bidCleaner.idVerified !== true) {
    throw new InstantBookingError(
      409,
      'CLEANER_ID_NOT_VERIFIED',
      "This cleaner's ID isn't verified right now, so they can't be hired."
    );
  }
  await assertCleanerPayoutReady((uid) => adapter.getUserAccount(uid), bid.cleanerId, 'host');

  const ianaTimezone = resolvePropertyTimezone(job.ianaTimezone, job.town);
  const expDate = computeAcceptanceExpirationDate(job.scheduledDate, 24, now, ianaTimezone);
  const acceptanceExpiresAt = expDate.toISOString();
  const acceptanceExpiresAtTimestamp = asFirestoreTimestamp(expDate);

  const notifId = `notif_offer_${safeJobId}_${safeBidId}`;
  await adapter.commitSendOffer({
    jobId: safeJobId,
    bidId: safeBidId,
    cleanerId: bid.cleanerId,
    acceptanceExpiresAt,
    acceptanceExpiresAtTimestamp,
    notification: {
      notificationId: notifId,
      data: {
        notificationId: notifId,
        recipientUid: bid.cleanerId,
        actorUid: identity.uid,
        type: 'offer_received',
        jobId: safeJobId,
        title: `Booking offer received: ${job.propertyName}`,
        body: `${job.hostName} offered you $${bid.bidAmount} for ${job.scheduledDate} (${job.timeWindow}) in ${job.town}.`,
        read: false,
      },
    },
  });

  return { acceptanceExpiresAt, cleanerId: bid.cleanerId, offerAmount: bid.bidAmount };
}

export async function cleanerAcceptBookingOnBackend(
  jobId: string,
  bidIdInput: string | undefined,
  idToken: string,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<{ status: 'hired'; agreedPrice: number; slotReservationIds: string[] }> {
  const { identity, account } = await authenticateCaller(idToken, adapter, {
    requireRole: 'cleaner',
  });
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Booking request not found.');
  if (job.hostId === identity.uid) {
    throw new InstantBookingError(403, 'SELF_ACCEPT_FORBIDDEN', 'Customers cannot accept their own jobs.');
  }
  if (job.status !== 'pending_acceptance' && job.status !== 'open') {
    throw new InstantBookingError(
      409,
      'BOOKING_NO_LONGER_AVAILABLE',
      'This booking request is no longer awaiting acceptance.'
    );
  }
  if (job.invitedCleanerId !== identity.uid) {
    throw new InstantBookingError(
      403,
      'OFFER_NOT_ASSIGNED',
      'Only the invited cleaner can accept this booking.'
    );
  }

  // Enforce expiration against server clock using Timestamp or ISO string
  if (
    isTimestampExpired(
      (job.acceptanceExpiresAtTimestamp as { toMillis?: () => number }) ||
        job.acceptanceExpiresAt,
      now
    )
  ) {
    throw new InstantBookingError(
      410,
      'BOOKING_REQUEST_EXPIRED',
      'This booking request or offer has expired.'
    );
  }

  const cleaner = await adapter.getCleanerProfile(identity.uid);
  if (!cleaner || cleaner.marketplaceActive === false) {
    throw new InstantBookingError(
      403,
      'CLEANER_INACTIVE',
      'Your cleaner profile must be active to accept bookings.'
    );
  }
  assertCleanerIdApproved(cleaner);
  await assertCleanerPayoutReady((uid) => adapter.getUserAccount(uid), identity.uid, 'cleaner');

  // Authoritative price derivation — NEVER trusts client-supplied agreedPrice
  let selectedBidId = clampString(bidIdInput || job.selectedBidId || '', 128);
  let agreedPrice = job.postedPrice;
  if (job.status === 'open') {
    if (!selectedBidId) {
      selectedBidId = `${safeJobId}__${identity.uid}`;
    }
    const bid = await adapter.getJobBid(safeJobId, selectedBidId);
    if (!bid || bid.cleanerId !== identity.uid || bid.status !== 'offer_sent') {
      throw new InstantBookingError(
        409,
        'OFFER_INVALID',
        'No active offer was found for your cleaner account on this open job.'
      );
    }
    agreedPrice = bid.bidAmount;
  }

  const ianaTimezone = resolvePropertyTimezone(job.ianaTimezone, job.town);
  const [existingSlots, existingConfirmedJobs] = await Promise.all([
    adapter.listCleanerSlotsForDate(identity.uid, job.scheduledDate),
    adapter.listConfirmedCleanerJobsForDate(identity.uid, job.scheduledDate),
  ]);

  const eligibility = evaluateInstantBookingEligibility({
    cleaner,
    town: job.town,
    scheduledDate: job.scheduledDate,
    timeWindow: job.timeWindow,
    cleanType: job.cleanType,
    beds: job.beds,
    baths: job.baths,
    sqft: job.sqft,
    ianaTimezone,
    skipBookingModeCheck: true, // Manual acceptance by definition allows manual/both/instant cleaners
    existingSlotReservations: existingSlots,
    existingConfirmedJobs,
    now,
  });

  if (!eligibility.eligible) {
    const isConflict = eligibility.errorCodes.includes('SCHEDULE_CONFLICT');
    throw new InstantBookingError(
      isConflict ? 409 : 422,
      eligibility.errorCodes[0] || 'ACCEPTANCE_INELIGIBLE',
      eligibility.reasons[0] || 'You are not available for this scheduled window.',
      eligibility.reasons
    );
  }

  const travelBufferMinutes = normalizeTravelBufferMinutes(cleaner.travelBufferMinutes ?? 0);
  const { slots } = buildSlotReservationPayloads({
    cleanerId: identity.uid,
    hostId: job.hostId,
    jobId: safeJobId,
    scheduledDate: job.scheduledDate,
    timeWindow: job.timeWindow,
    travelBufferMinutes,
    strict: false,
  });
  const slotDocs = slots.map((s) => ({ slotId: s.slotId, data: s }));
  const cleanerName = clampString(
    cleaner.displayName || account?.displayName || identity.displayName || 'Solo Cleaner',
    FIELD_LIMITS.displayName
  );
  const confirmedAt = now.toISOString();
  const notifId = `notif_confirmed_${safeJobId}_host`;

  const res = await adapter.commitCleanerAcceptBooking({
    jobId: safeJobId,
    cleanerId: identity.uid,
    cleanerName,
    selectedBidId: selectedBidId || undefined,
    agreedPrice,
    confirmedAt,
    slotDocs,
    notification: {
      notificationId: notifId,
      data: {
        notificationId: notifId,
        recipientUid: job.hostId,
        actorUid: identity.uid,
        type: 'booking_confirmed',
        jobId: safeJobId,
        title: `Booking confirmed: ${job.propertyName}`,
        body: `${cleanerName} accepted your ${job.scheduledDate} (${job.timeWindow}) cleaning for $${agreedPrice}.`,
        read: false,
      },
    },
  });

  return {
    status: 'hired',
    agreedPrice: res.agreedPrice,
    slotReservationIds: res.slotReservationIds,
  };
}

/**
 * One-tap booking for a fixed-price open job (allowBids === false). The posted
 * price is the price, so there is nothing for the host to pick: the first ready
 * cleaner who taps Book gets it. Every check is done on the server.
 */
export async function claimFixedPriceJobOnBackend(
  jobId: string,
  idToken: string,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<{ status: 'hired'; agreedPrice: number; slotReservationIds: string[]; hostId: string }> {
  const { identity, account } = await authenticateCaller(idToken, adapter, {
    requireRole: 'cleaner',
  });
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'This clean is no longer listed.');
  if (job.hostId === identity.uid) {
    throw new InstantBookingError(403, 'SELF_ACCEPT_FORBIDDEN', 'You can’t book your own clean.');
  }
  if (job.bookingType === 'direct_request' || job.allowBids !== false) {
    throw new InstantBookingError(
      409,
      'CLAIM_NOT_ALLOWED',
      'This host wants to pick from applicants. Tap Apply instead.'
    );
  }
  if (job.status !== 'open' || job.assignedCleanerId) {
    throw new InstantBookingError(409, 'JOB_ALREADY_TAKEN', 'Someone else just booked this clean.');
  }
  if (job.invitedCleanerId || job.selectedBidId) {
    throw new InstantBookingError(
      409,
      'JOB_OFFER_PENDING',
      'The host has offered this clean to another cleaner.'
    );
  }
  if (!job.scheduledDate) {
    throw new InstantBookingError(422, 'JOB_DATE_MISSING', 'This clean has no date yet.');
  }
  // Past dates and start times are checked below by evaluateInstantBookingEligibility,
  // in the property's own time zone (a UTC date check here would reject evening cleans).

  const cleaner = await adapter.getCleanerProfile(identity.uid);
  if (!cleaner || cleaner.marketplaceActive === false) {
    throw new InstantBookingError(
      403,
      'CLEANER_INACTIVE',
      'Finish your profile first, then you can book jobs.'
    );
  }
  assertCleanerIdApproved(cleaner);
  await assertCleanerPayoutReady((uid) => adapter.getUserAccount(uid), identity.uid, 'cleaner');

  const ianaTimezone = resolvePropertyTimezone(job.ianaTimezone, job.town);
  const [existingSlots, existingConfirmedJobs] = await Promise.all([
    adapter.listCleanerSlotsForDate(identity.uid, job.scheduledDate),
    adapter.listConfirmedCleanerJobsForDate(identity.uid, job.scheduledDate),
  ]);
  const eligibility = evaluateInstantBookingEligibility({
    cleaner,
    town: job.town,
    scheduledDate: job.scheduledDate,
    timeWindow: job.timeWindow,
    cleanType: job.cleanType,
    beds: job.beds,
    baths: job.baths,
    sqft: job.sqft,
    ianaTimezone,
    skipBookingModeCheck: true,
    existingSlotReservations: existingSlots,
    existingConfirmedJobs,
    now,
  });
  if (!eligibility.eligible) {
    const isConflict = eligibility.errorCodes.includes('SCHEDULE_CONFLICT');
    throw new InstantBookingError(
      isConflict ? 409 : 422,
      eligibility.errorCodes[0] || 'CLAIM_INELIGIBLE',
      eligibility.reasons[0] || 'You are not available for this time.',
      eligibility.reasons
    );
  }

  const travelBufferMinutes = normalizeTravelBufferMinutes(cleaner.travelBufferMinutes ?? 0);
  const { slots } = buildSlotReservationPayloads({
    cleanerId: identity.uid,
    hostId: job.hostId,
    jobId: safeJobId,
    scheduledDate: job.scheduledDate,
    timeWindow: job.timeWindow,
    travelBufferMinutes,
    strict: false,
  });
  const cleanerName = clampString(
    cleaner.displayName || account?.displayName || identity.displayName || 'Solo Cleaner',
    FIELD_LIMITS.displayName
  );
  const agreedPrice = job.postedPrice;
  const notifId = `notif_confirmed_${safeJobId}_host`;
  const res = await adapter.commitCleanerAcceptBooking({
    jobId: safeJobId,
    cleanerId: identity.uid,
    cleanerName,
    claim: true,
    selectedBidId: undefined,
    agreedPrice,
    confirmedAt: now.toISOString(),
    slotDocs: slots.map((s) => ({ slotId: s.slotId, data: s })),
    notification: {
      notificationId: notifId,
      data: {
        notificationId: notifId,
        recipientUid: job.hostId,
        actorUid: identity.uid,
        type: 'booking_confirmed',
        jobId: safeJobId,
        title: `Booked: ${job.propertyName}`,
        body: `${cleanerName} booked your ${job.scheduledDate} (${job.timeWindow}) clean for $${agreedPrice}.`,
        read: false,
      },
    },
  });
  return {
    status: 'hired',
    agreedPrice: res.agreedPrice,
    slotReservationIds: res.slotReservationIds,
    hostId: job.hostId,
  };
}

export async function cleanerDeclineBookingOnBackend(
  jobId: string,
  bidIdInput: string | undefined,
  idToken: string,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<void> {
  const { identity, account } = await authenticateCaller(idToken, adapter, {
    requireRole: 'cleaner',
  });
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
  if (job.invitedCleanerId !== identity.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'This offer is not assigned to you.');
  }

  const cleanerName = clampString(
    account?.displayName || identity.displayName || 'Cleaner',
    FIELD_LIMITS.displayName
  );
  const notifId = `notif_decline_${safeJobId}_${randomUUID().replace(/-/g, '').slice(0, 6)}`;

  // Backup cleaners, automatically: a declined direct request moves to the next
  // cleaner in the property's chain instead of closing.
  let exhaustedPass: JobBackupPass | undefined;
  if (
    job.status === 'pending_acceptance' &&
    adapter.getPropertyBackupCleaners &&
    adapter.commitBackupReoffer
  ) {
    const getBackups = adapter.getPropertyBackupCleaners.bind(adapter);
    try {
      const plan = await planBackupReoffer({
        job: { ...job, id: safeJobId },
        passingCleanerId: identity.uid,
        passingCleanerName: cleanerName,
        reason: 'declined',
        now,
        lookup: {
          getProperty: (id) => adapter.getProperty(id),
          getPropertyBackupCleaners: getBackups,
          getCleanerProfile: (id) => adapter.getCleanerProfile(id),
          listCleanerSlotsForDate: (id, date) => adapter.listCleanerSlotsForDate(id, date),
          listConfirmedCleanerJobsForDate: (id, date) =>
            adapter.listConfirmedCleanerJobsForDate(id, date),
        },
      });
      if (plan.kind === 'reoffer') {
        const outcome = await adapter.commitBackupReoffer(plan.commit);
        if (outcome === 'reoffered') return;
        throw new InstantBookingError(
          409,
          'INVALID_JOB_STATE',
          'Booking request can no longer be declined.'
        );
      }
      if (plan.exhausted) exhaustedPass = plan.pass;
    } catch (err) {
      if (err instanceof InstantBookingError) throw err;
      // Chain lookups failed: fall back to a plain decline so the cleaner is never stuck.
      console.error('Backup cleaner re-offer failed; falling back to decline.', err);
    }
  }

  await adapter.commitCleanerDeclineBooking({
    jobId: safeJobId,
    cleanerId: identity.uid,
    bidId: clampString(bidIdInput || job.selectedBidId || '', 128) || undefined,
    declinedAt: now.toISOString(),
    ...(exhaustedPass ? { backupPass: exhaustedPass } : {}),
    notification: {
      notificationId: notifId,
      data: {
        notificationId: notifId,
        recipientUid: job.hostId,
        actorUid: identity.uid,
        type: 'booking_expired',
        jobId: safeJobId,
        title: `Booking declined: ${job.propertyName}`,
        body: exhaustedPass
          ? `${cleanerName} declined the ${job.scheduledDate} (${job.timeWindow}) offer. ${describeExhaustedChain(job)} You can post it to the open marketplace or request another cleaner.`
          : `${cleanerName} declined the ${job.scheduledDate} (${job.timeWindow}) offer.`,
        read: false,
      },
    },
  });
}

// ---------------------------------------------------------------------------
// Backup cleaners per property (server-only collection, host-managed)
// ---------------------------------------------------------------------------

async function loadOwnedProperty(
  propertyId: string,
  uid: string,
  adapter: MarketplaceAdapter
): Promise<Property> {
  const safePropertyId = clampString(propertyId, 128);
  if (!safePropertyId) {
    throw new InstantBookingError(400, 'MISSING_PROPERTY', 'Property is required.');
  }
  const property = await adapter.getProperty(safePropertyId);
  if (!property) {
    throw new InstantBookingError(404, 'PROPERTY_NOT_FOUND', 'Property not found.');
  }
  if (property.hostId !== uid) {
    throw new InstantBookingError(
      403,
      'PROPERTY_ACCESS_DENIED',
      'You can only manage backup cleaners for your own properties.'
    );
  }
  return { ...property, id: safePropertyId };
}

function requireBackupSupport(adapter: MarketplaceAdapter): void {
  if (!adapter.getPropertyBackupCleaners || !adapter.commitPropertyBackupCleaners) {
    throw new InstantBookingError(
      501,
      'BACKUP_CLEANERS_UNAVAILABLE',
      'Backup cleaners are not available right now.'
    );
  }
}

export async function getPropertyBackupCleanersOnBackend(
  propertyId: string,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<PropertyBackupCleaners> {
  requireBackupSupport(adapter);
  const { identity } = await authenticateCaller(idToken, adapter, {
    requireRole: 'customer',
    requireEmailVerified: false,
  });
  const property = await loadOwnedProperty(propertyId, identity.uid, adapter);
  const stored = await adapter.getPropertyBackupCleaners!(property.id);
  if (!stored || stored.hostId !== identity.uid) {
    return { propertyId: property.id, hostId: identity.uid, cleanerIds: [], cleanerNames: [] };
  }
  return stored;
}

export async function savePropertyBackupCleanersOnBackend(
  propertyId: string,
  raw: { cleanerIds?: unknown },
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<PropertyBackupCleaners> {
  requireBackupSupport(adapter);
  const { identity } = await authenticateCaller(idToken, adapter, { requireRole: 'customer' });
  const property = await loadOwnedProperty(propertyId, identity.uid, adapter);

  if (!Array.isArray(raw?.cleanerIds)) {
    throw new InstantBookingError(400, 'INVALID_PAYLOAD', 'cleanerIds must be a list.');
  }
  const requested: string[] = [];
  for (const value of raw.cleanerIds) {
    const id = clampString(value, 128);
    if (!id || requested.includes(id) || id === property.defaultCleanerId) continue;
    requested.push(id);
  }
  if (requested.length > MAX_BACKUP_CLEANERS) {
    throw new InstantBookingError(
      400,
      'TOO_MANY_BACKUPS',
      `You can line up at most ${MAX_BACKUP_CLEANERS} backup cleaners.`
    );
  }

  const cleanerNames: string[] = [];
  for (const id of requested) {
    if (id === identity.uid) {
      throw new InstantBookingError(
        403,
        'SELF_INVITE_FORBIDDEN',
        'You cannot add your own account as a backup cleaner.'
      );
    }
    const profile = await adapter.getCleanerProfile(id);
    if (!profile || profile.marketplaceActive !== true) {
      throw new InstantBookingError(
        404,
        'CLEANER_NOT_AVAILABLE',
        'One of those cleaners is not active in the marketplace right now.'
      );
    }
    cleanerNames.push(clampString(profile.displayName || 'Cleaner', FIELD_LIMITS.displayName));
  }

  return adapter.commitPropertyBackupCleaners!({
    propertyId: property.id,
    hostId: identity.uid,
    cleanerIds: requested,
    cleanerNames,
  });
}

export async function updateCleanerExecutionStatusOnBackend(
  jobId: string,
  nextStatus: 'on_the_way' | 'arrived' | 'completed',
  idToken: string,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<void> {
  const { identity, account } = await authenticateCaller(idToken, adapter, {
    requireRole: 'cleaner',
  });
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Appointment not found.');
  if (job.assignedCleanerId !== identity.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the assigned cleaner can update job progress.');
  }

  const expectedPrev: Record<'on_the_way' | 'arrived' | 'completed', JobStatus> = {
    on_the_way: 'hired',
    arrived: 'on_the_way',
    completed: 'arrived',
  };
  const timestampFieldMap: Record<
    'on_the_way' | 'arrived' | 'completed',
    'onTheWayAt' | 'arrivedAt' | 'completedAt'
  > = {
    on_the_way: 'onTheWayAt',
    arrived: 'arrivedAt',
    completed: 'completedAt',
  };

  const expectedCurrentStatus = expectedPrev[nextStatus];
  if (job.status !== expectedCurrentStatus) {
    throw new InstantBookingError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Job must be "${expectedCurrentStatus}" before marking "${nextStatus}".`
    );
  }

  const labelMap = {
    on_the_way: 'On the way',
    arrived: 'Arrived at property',
    completed: 'Cleaning completed',
  };
  const notifId = `notif_exec_${safeJobId}_${nextStatus}`;
  const cleanerName = clampString(
    job.assignedCleanerName || account?.displayName || identity.displayName || 'Cleaner',
    FIELD_LIMITS.displayName
  );

  await adapter.commitExecutionStatus({
    jobId: safeJobId,
    cleanerId: identity.uid,
    expectedCurrentStatus,
    nextStatus,
    timestampField: timestampFieldMap[nextStatus],
    timestampIso: now.toISOString(),
    incrementCompletedJobs: nextStatus === 'completed',
    notification: {
      notificationId: notifId,
      data: {
        notificationId: notifId,
        recipientUid: job.hostId,
        actorUid: identity.uid,
        type: 'booking_confirmed',
        jobId: safeJobId,
        title: `${labelMap[nextStatus]}: ${job.propertyName}`,
        body: `${cleanerName} updated "${job.propertyName}" status to ${labelMap[nextStatus]}.`,
        read: false,
      },
    },
  });
}

export async function addJobPhotosOnBackend(
  jobId: string,
  drafts: JobPhotoDraft[],
  photoRoleInput: 'focus_area' | 'completion_proof' | undefined,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<JobPhoto[]> {
  const { identity } = await authenticateCaller(idToken, adapter);
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');

  const isHost = job.hostId === identity.uid;
  const isAssignedCleaner = job.assignedCleanerId === identity.uid;

  let photoRole: 'focus_area' | 'completion_proof';
  if (isHost) {
    if (!['open', 'pending_acceptance', 'hired', 'on_the_way', 'arrived'].includes(job.status)) {
      throw new InstantBookingError(409, 'JOB_CLOSED', 'Cannot add room focus photos after job completion.');
    }
    photoRole = photoRoleInput === 'completion_proof' ? 'focus_area' : 'focus_area';
  } else if (isAssignedCleaner) {
    if (!['arrived', 'completed', 'paid'].includes(job.status)) {
      throw new InstantBookingError(
        409,
        'PROOF_NOT_ALLOWED_YET',
        'Completion proof photos can only be uploaded after arriving at the property.'
      );
    }
    photoRole = 'completion_proof';
  } else {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner or assigned cleaner can upload photos.');
  }

  const validDrafts = (drafts || [])
    .filter((d) => d && typeof d.imageDataUrl === 'string' && d.imageDataUrl.length >= 10)
    .slice(0, FIELD_LIMITS.jobPhotosMax);
  if (validDrafts.length === 0) {
    throw new InstantBookingError(400, 'NO_VALID_PHOTOS', 'At least one valid photo is required.');
  }

  const photoDocs = validDrafts.map((d, idx) => ({
    photoId: `photo_${Date.now()}_${idx}_${randomUUID().replace(/-/g, '').slice(0, 8)}`,
    data: {
      jobId: safeJobId,
      hostId: job.hostId,
      roomLabel: clampString(d.roomLabel || 'Room', FIELD_LIMITS.photoRoomLabel),
      focusArea: clampString(d.focusArea || '', FIELD_LIMITS.photoFocusArea),
      imageDataUrl: d.imageDataUrl.slice(0, FIELD_LIMITS.photoUrlMax),
      sortOrder: idx,
      photoRole,
    },
  }));

  return adapter.commitJobPhotos({ jobId: safeJobId, photoDocs });
}

export async function updateJobPhotoMetaOnBackend(
  jobId: string,
  photoId: string,
  patch: { roomLabel: string; focusArea: string; sortOrder: number },
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<void> {
  const { identity } = await authenticateCaller(idToken, adapter);
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
  if (job.hostId !== identity.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner can update photo instructions.');
  }

  await adapter.commitUpdateJobPhotoMeta({
    jobId: safeJobId,
    photoId: clampString(photoId, 128),
    patch: {
      roomLabel: clampString(patch.roomLabel || 'Room', FIELD_LIMITS.photoRoomLabel),
      focusArea: clampString(patch.focusArea || '', FIELD_LIMITS.photoFocusArea),
      sortOrder: Math.max(0, Math.min(20, Number(patch.sortOrder) || 0)),
    },
  });
}

export async function deleteJobPhotoOnBackend(
  jobId: string,
  photoId: string,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<void> {
  const { identity } = await authenticateCaller(idToken, adapter);
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
  if (job.hostId !== identity.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner can remove room focus photos.');
  }

  await adapter.commitDeleteJobPhoto({
    jobId: safeJobId,
    photoId: clampString(photoId, 128),
  });
}

export async function releaseJobPaymentOnBackend(
  jobId: string,
  idToken: string,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<{ ledgerEntryId: string; cleanerNetCents: number }> {
  const { identity, account } = await authenticateCaller(idToken, adapter, {
    requireRole: 'customer',
  });
  // When card payments are switched on, money must move through Stripe Checkout.
  // Recording a "manual" payout would mark the job paid without the cleaner
  // receiving anything, so it is only allowed where Stripe is not configured
  // (local development and tests).
  if ((process.env.STRIPE_SECRET_KEY || '').trim()) {
    throw new InstantBookingError(
      409,
      'CARD_PAYMENT_REQUIRED',
      'Please pay by card so your cleaner receives the money.'
    );
  }
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
  if (job.hostId !== identity.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner can release payment.');
  }
  if (job.status !== 'completed') {
    throw new InstantBookingError(
      409,
      'PAYMENT_NOT_READY',
      'Payment can only be recorded once cleaning is completed.'
    );
  }
  if (!job.assignedCleanerId) {
    throw new InstantBookingError(409, 'MISSING_ASSIGNED_CLEANER', 'Job is missing assigned cleaner.');
  }

  const authoritativePrice = job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice;
  const grossCents = Math.round(authoritativePrice * 100);
  // Server-authoritative platform fee — never accepts feePct from client
  const platformFeeCents = Math.round(grossCents * (FIELD_LIMITS.flatCleanerFeePct / 100));
  const cleanerNetCents = grossCents - platformFeeCents;
  const hostType = await jobOwnerType(adapter, job, account?.hostType);
  const hostBookingFeeCents =
    hostType === 'residential' ? FIELD_LIMITS.residentialPerJobFee * 100 : 0;
  const recordedDate = now.toISOString().slice(0, 10);
  const ledgerEntryId = `led_${safeJobId}_job_payout`;
  const notifId = `notif_paid_${safeJobId}_cleaner`;

  await adapter.commitReleasePayment({
    jobId: safeJobId,
    hostId: identity.uid,
    paidAt: now.toISOString(),
    ledgerEntry: {
      entryId: ledgerEntryId,
      jobId: safeJobId,
      hostId: identity.uid,
      cleanerId: job.assignedCleanerId,
      entryType: 'job_payout',
      hostType,
      stateCode: job.stateCode || getStateFromLocation(job.town),
      grossCents,
      platformFeeCents,
      hostBookingFeeCents,
      tipCents: 0,
      cleanerNetCents,
      taxYear: Number(recordedDate.slice(0, 4)),
      recordedDate,
    },
    notification: {
      notificationId: notifId,
      data: {
        notificationId: notifId,
        recipientUid: job.assignedCleanerId,
        actorUid: identity.uid,
        type: 'booking_confirmed',
        jobId: safeJobId,
        title: `Payment recorded: ${job.propertyName}`,
        body: `${job.hostName} recorded manual payout ($${(cleanerNetCents / 100).toFixed(2)} net) for ${job.scheduledDate}.`,
        read: false,
      },
    },
  });

  return { ledgerEntryId, cleanerNetCents };
}

export async function submitCleanerReviewOnBackend(
  jobId: string,
  raw: SubmitReviewPayload,
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<{ reviewId: string }> {
  const { identity, account } = await authenticateCaller(idToken, adapter, {
    requireRole: 'customer',
  });
  const safeJobId = clampString(jobId, 128);
  const job = await adapter.getJob(safeJobId);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Job not found.');
  if (job.hostId !== identity.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner can review this cleaning.');
  }
  if (job.status !== 'completed' && job.status !== 'paid') {
    throw new InstantBookingError(
      409,
      'REVIEW_NOT_ALLOWED',
      'Reviews can only be submitted after cleaning completion.'
    );
  }
  if (!job.assignedCleanerId) {
    throw new InstantBookingError(409, 'MISSING_ASSIGNED_CLEANER', 'Job is missing assigned cleaner.');
  }

  const clampScore = (v: unknown) => Math.max(1, Math.min(5, Math.round(Number(v) || 5)));
  const reviewId = `rev_${safeJobId}`;
  const reviewDoc: Omit<CleanerReview, 'id' | 'createdAt'> = {
    jobId: safeJobId,
    cleanerId: job.assignedCleanerId,
    cleanerName: clampString(job.assignedCleanerName || 'Solo Cleaner', FIELD_LIMITS.displayName),
    hostId: identity.uid,
    hostName: clampString(account?.displayName || identity.displayName || 'Customer', FIELD_LIMITS.displayName),
    hostType: await jobOwnerType(adapter, job, account?.hostType),
    town: job.town,
    cleanType: job.cleanType,
    completedDate: job.scheduledDate,
    rating: clampScore(raw.rating),
    thoroughnessRating: clampScore(raw.thoroughnessRating),
    punctualityRating: clampScore(raw.punctualityRating),
    communicationRating: clampScore(raw.communicationRating),
    wouldRebook: raw.wouldRebook !== false,
    comment: clampString(raw.comment || '', FIELD_LIMITS.reviewComment),
    isPublished: true,
  };

  await adapter.commitCleanerReview({ reviewId, reviewDoc });
  return { reviewId };
}

export async function updateRecurringPlanOnBackend(
  planId: string,
  raw: {
    active?: boolean;
    timeWindow?: string;
    pricePerVisit?: number;
    notes?: string;
  },
  idToken: string,
  adapter: MarketplaceAdapter
): Promise<RecurringServicePlan> {
  const { identity } = await authenticateCaller(idToken, adapter, {
    requireRole: 'customer',
  });
  const patch: Record<string, unknown> = {};
  if (raw.active !== undefined) patch.active = Boolean(raw.active);
  if (raw.timeWindow !== undefined) {
    const tw = clampString(raw.timeWindow, 60);
    if (!parseTimeWindowStrict(tw)) {
      throw new InstantBookingError(400, 'INVALID_TIME_WINDOW', 'timeWindow must be valid.');
    }
    patch.timeWindow = tw;
  }
  if (raw.pricePerVisit !== undefined) {
    const p = Number(raw.pricePerVisit);
    if (!Number.isFinite(p) || p < 30 || p > 5000) {
      throw new InstantBookingError(400, 'INVALID_PRICE', 'pricePerVisit must be between $30 and $5,000.');
    }
    patch.pricePerVisit = Math.round(p);
  }
  if (raw.notes !== undefined) patch.notes = clampString(raw.notes, FIELD_LIMITS.notes);

  return adapter.commitUpdateRecurringPlan({
    planId: clampString(planId, 128),
    hostId: identity.uid,
    patch,
  });
}



export async function matchOpenJob(
  db: Firestore,
  adapter: MarketplaceAdapter,
  idToken: string,
  jobId: string,
  cleanerId: string,
) {
  const { identity } = await authenticateCaller(idToken, adapter, { requireRole: 'customer' });
  if (
    ![jobId, cleanerId].every((id) => id && id.length <= 128 && !id.includes('/')) ||
    cleanerId === identity.uid
  )
    throw new InstantBookingError(400, 'INVALID_MATCH', 'Invalid match.');
  const job = await adapter.getJob(jobId);
  if (!job || job.hostId !== identity.uid)
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the owner can match this job.');
  const cleaner = await adapter.getCleanerProfile(cleanerId);
  if (!cleaner?.marketplaceActive || !cleaner.idVerified || !leadFit(cleaner, job).local)
    throw new InstantBookingError(409, 'UNAVAILABLE', 'Cleaner unavailable in this area.');
  await assertCleanerPayoutReady((uid) => adapter.getUserAccount(uid), cleanerId, 'host');
  const availability = await getCleanerPublicAvailability(
    cleanerId,
    job.scheduledDate,
    idToken,
    adapter,
  );
  const now = new Date();
  const zone = resolvePropertyTimezone(job.ianaTimezone, job.town);
  const mins = parseTimeWindowStrict(job.timeWindow)?.startMinutes ?? 0;
  const start = zonedWallClockToUtcDate(job.scheduledDate, Math.floor(mins / 60), mins % 60, zone);
  const expires = computeAcceptanceExpirationDate(job.scheduledDate, 24, now, zone);
  const exp = start && start < expires ? start : expires;
  if (
    job.scheduledDate < new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(now) ||
    exp <= now ||
    !fitsWindow(job.timeWindow, availability)
  )
    throw new InstantBookingError(409, 'UNAVAILABLE', 'This window is no longer available.');
  const acceptanceExpiresAt = exp.toISOString();
  const ref = db.collection('jobs').doc(jobId);
  await db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    const bids = await tx.get(ref.collection('bids').where('status', '==', 'pending').limit(1));
    if (
      !current ||
      current.hostId !== identity.uid ||
      current.status !== 'open' ||
      current.invitedCleanerId ||
      current.selectedBidId ||
      current.applicantCount > 0 ||
      !bids.empty ||
      current.postedPrice !== job.postedPrice ||
      current.scheduledDate !== job.scheduledDate ||
      current.timeWindow !== job.timeWindow ||
      current.town !== job.town ||
      current.cleanType !== job.cleanType
    )
      throw new InstantBookingError(
        409,
        'JOB_CHANGED',
        'Review new applications or changes before matching.',
      );
    tx.update(ref, {
      status: 'pending_acceptance',
      bookingType: 'direct_request',
      allowBids: false,
      invitedCleanerId: cleanerId,
      acceptanceExpiresAt,
      acceptanceExpiresAtTimestamp: asFirestoreTimestamp(exp),
      updatedAt: FieldValue.serverTimestamp(),
    });
    const notice = db.collection('notifications').doc();
    tx.set(notice, {
      notificationId: notice.id,
      recipientUid: cleanerId,
      actorUid: identity.uid,
      type: 'offer_received',
      jobId,
      title: 'New cleaning request',
      body: job.town + ' · ' + job.scheduledDate,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { acceptanceExpiresAt };
}

// Switching dashboards must not change the classification of an existing job.
async function jobOwnerType(adapter: MarketplaceAdapter, job: Job, fallback?: HostType): Promise<HostType> {
  const property = job.propertyId ? await adapter.getProperty(job.propertyId) : null;
  if (property && property.hostId === job.hostId) {
    return property.propertyType === 'airbnb_str' ? 'str_host' : 'residential';
  }
  if (job.source === 'airbnb_ical' || job.cleanType === 'turnover') return 'str_host';
  return fallback || 'residential';
}
