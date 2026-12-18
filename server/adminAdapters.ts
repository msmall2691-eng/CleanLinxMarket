import {
  FieldValue,
  Timestamp,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase-admin/firestore';
import {
  type CleanerProfile,
  type CleanerSlotReservation,
  type Job,
  type JobBackupPass,
  type JobBid,
  type Property,
  type RecurringServicePlan,
  type UserAccount,
} from '../src/types/linx.ts';
import {
  InstantBookingError,
  type AtomicInstantBookingCommitPayload,
  type AtomicRecurringOccurrenceCommitPayload,
  type AtomicRescheduleCommitPayload,
  type InstantBookingAdapter,
  type VerifiedAuthIdentity,
} from './instantBookingService.ts';
import {
  verifyAdminFirebaseIdToken,
  FirebaseAuthVerificationError,
} from './firebaseAdmin.ts';
import { queueCleanerWorkAlert } from './cleanerAlerts.ts';
import type {
  ExpirationNotificationWrite,
  ExpirationSweepAdapter,
} from './expirationService.ts';
import {
  AdminBackupChainLookup,
  commitBackupReofferWithAdmin,
  type BackupChainLookup,
  type BackupReofferCommit,
} from './backupCleanerService.ts';

export function buildLegacyHourSlotId(
  cleanerId: string,
  scheduledDate: string,
  hourBucket: number
): string {
  const safeCleaner = cleanerId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const safeDate = scheduledDate.replace(/[^0-9-]/g, '').slice(0, 10);
  const safeHour = Math.max(0, Math.min(23, Math.floor(hourBucket)));
  return `${safeCleaner}__${safeDate}__h${String(safeHour).padStart(2, '0')}`;
}

function convertFirestoreValueToJs(value: unknown, preserveTimestamps: boolean): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Timestamp) {
    return preserveTimestamps ? value : value.toDate().toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => convertFirestoreValueToJs(item, false));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const keepTs = k === 'acceptanceExpiresAtTimestamp' || k === 'offerExpiresAtTimestamp';
      out[k] = convertFirestoreValueToJs(v, keepTs);
    }
    return out;
  }
  return value;
}

export function fromAdminSnapshot<T>(snap: DocumentSnapshot): T | null {
  if (!snap.exists) return null;
  const raw = snap.data() || {};
  const normalized = convertFirestoreValueToJs(raw, false) as Record<string, unknown>;
  return {
    id: snap.id,
    ...normalized,
  } as T;
}

export function toAdminPayload(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (v instanceof Date) {
      out[k] = Timestamp.fromDate(v);
    } else if (
      typeof v === 'object' &&
      v !== null &&
      '__firestoreTimestamp' in v &&
      typeof (v as { __firestoreTimestamp?: unknown }).__firestoreTimestamp === 'string'
    ) {
      const iso = (v as { __firestoreTimestamp: string }).__firestoreTimestamp;
      out[k] = Timestamp.fromDate(new Date(iso));
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        typeof item === 'object' && item !== null && !(item instanceof Date)
          ? toAdminPayload(item as Record<string, unknown>)
          : item
      );
    } else if (typeof v === 'object' && v !== null) {
      out[k] = toAdminPayload(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function mergePrivateCleanerFields(
  publicProfile: CleanerProfile,
  privateData: Record<string, unknown> | undefined
): CleanerProfile {
  if (!privateData) return publicProfile;
  return {
    ...publicProfile,
    blockedDates: Array.isArray(privateData.blockedDates)
      ? (privateData.blockedDates as string[])
      : publicProfile.blockedDates,
    insuranceCarrier:
      typeof privateData.insuranceCarrier === 'string' && privateData.insuranceCarrier
        ? privateData.insuranceCarrier
        : publicProfile.insuranceCarrier,
    insuranceCoverageLimit:
      typeof privateData.insuranceCoverageLimit === 'string' && privateData.insuranceCoverageLimit
        ? privateData.insuranceCoverageLimit
        : publicProfile.insuranceCoverageLimit,
    insuranceBonded:
      typeof privateData.insuranceBonded === 'boolean'
        ? privateData.insuranceBonded
        : publicProfile.insuranceBonded,
    insuranceBondAmount:
      typeof privateData.insuranceBondAmount === 'string' && privateData.insuranceBondAmount
        ? privateData.insuranceBondAmount
        : publicProfile.insuranceBondAmount,
    insuranceExpiresAt:
      typeof privateData.insuranceExpiresAt === 'string' && privateData.insuranceExpiresAt
        ? privateData.insuranceExpiresAt
        : publicProfile.insuranceExpiresAt,
    insurancePolicyNumber:
      typeof privateData.insurancePolicyNumber === 'string'
        ? privateData.insurancePolicyNumber
        : publicProfile.insurancePolicyNumber,
    insuranceCertificateUrl:
      typeof privateData.insuranceCertificateUrl === 'string'
        ? privateData.insuranceCertificateUrl
        : publicProfile.insuranceCertificateUrl,
  };
}

/**
 * Privileged Firebase Admin SDK adapter for instant booking, rescheduling,
 * and recurring appointment orchestration using true Firestore transactions.
 */
export class AdminBookingAdapter implements InstantBookingAdapter {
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
    try {
      const snap = await this.db.collection('users').doc(uid).get();
      return fromAdminSnapshot<UserAccount>(snap);
    } catch {
      throw new InstantBookingError(
        503,
        'FIRESTORE_UNAVAILABLE',
        'Unable to read account record right now.'
      );
    }
  }

  async getCleanerProfile(cleanerId: string): Promise<CleanerProfile | null> {
    try {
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
    } catch {
      throw new InstantBookingError(
        503,
        'FIRESTORE_UNAVAILABLE',
        'Unable to read cleaner profile right now.'
      );
    }
  }

  async getProperty(propertyId: string): Promise<Property | null> {
    try {
      const snap = await this.db.collection('properties').doc(propertyId).get();
      return fromAdminSnapshot<Property>(snap);
    } catch {
      throw new InstantBookingError(
        503,
        'FIRESTORE_UNAVAILABLE',
        'Unable to read property record right now.'
      );
    }
  }

  async getJob(jobId: string): Promise<Job | null> {
    try {
      const snap = await this.db.collection('jobs').doc(jobId).get();
      return fromAdminSnapshot<Job>(snap);
    } catch {
      throw new InstantBookingError(
        503,
        'FIRESTORE_UNAVAILABLE',
        'Unable to read appointment record right now.'
      );
    }
  }

  async getRecurringPlan(planId: string): Promise<RecurringServicePlan | null> {
    try {
      const snap = await this.db.collection('recurringPlans').doc(planId).get();
      return fromAdminSnapshot<RecurringServicePlan>(snap);
    } catch {
      throw new InstantBookingError(
        503,
        'FIRESTORE_UNAVAILABLE',
        'Unable to read recurring plan right now.'
      );
    }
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
        'Unable to verify cleaner schedule availability right now. Please try again shortly.'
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
        'Unable to verify cleaner confirmed jobs right now. Please try again shortly.'
      );
    }
  }

  private async verifyTargetSlotsFreeInTx(
    tx: FirebaseFirestore.Transaction,
    slotDocs: { slotId: string; data: Record<string, unknown> }[],
    excludeJobId?: string
  ): Promise<void> {
    const slotRefs = slotDocs.map((s) => this.db.collection('cleanerSlots').doc(s.slotId));
    const legacyHourIds = new Set<string>();
    for (const s of slotDocs) {
      const cleanerId = String(s.data.cleanerId || '');
      const scheduledDate = String(s.data.scheduledDate || '');
      const hourBucket = Number(s.data.hourBucket);
      if (cleanerId && scheduledDate && Number.isInteger(hourBucket)) {
        legacyHourIds.add(buildLegacyHourSlotId(cleanerId, scheduledDate, hourBucket));
      }
    }
    const legacyRefs = Array.from(legacyHourIds).map((id) =>
      this.db.collection('cleanerSlots').doc(id)
    );

    const [slotSnaps, legacySnaps] = await Promise.all([
      slotRefs.length > 0 ? tx.getAll(...slotRefs) : Promise.resolve([]),
      legacyRefs.length > 0 ? tx.getAll(...legacyRefs) : Promise.resolve([]),
    ]);

    for (const snap of slotSnaps) {
      if (snap.exists) {
        const existingJobId = String(snap.data()?.jobId || '');
        if (!excludeJobId || existingJobId !== excludeJobId) {
          throw new InstantBookingError(
            409,
            'DOUBLE_BOOKING_PREVENTED',
            'That time slot was just reserved by another booking. Please choose a different time or request manual approval.'
          );
        }
      }
    }

    for (const snap of legacySnaps) {
      if (snap.exists) {
        const existingJobId = String(snap.data()?.jobId || '');
        if (!excludeJobId || existingJobId !== excludeJobId) {
          throw new InstantBookingError(
            409,
            'DOUBLE_BOOKING_PREVENTED',
            'That hour is already covered by an existing confirmed appointment.'
          );
        }
      }
    }
  }

  async commitInstantBooking(payload: AtomicInstantBookingCommitPayload): Promise<void> {
    try {
      await this.db.runTransaction(async (tx) => {
        const jobRef = this.db.collection('jobs').doc(payload.jobId);
        const existingJobSnap = await tx.get(jobRef);
        if (existingJobSnap.exists) {
          throw new InstantBookingError(
            409,
            'JOB_ALREADY_EXISTS',
            'Booking identifier already exists.'
          );
        }

        await this.verifyTargetSlotsFreeInTx(tx, payload.slotDocs);

        if (payload.recurringPlan) {
          const planRef = this.db
            .collection('recurringPlans')
            .doc(payload.recurringPlan.planId);
          const planSnap = await tx.get(planRef);
          if (planSnap.exists) {
            throw new InstantBookingError(
              409,
              'PLAN_ALREADY_EXISTS',
              'Recurring plan identifier already exists.'
            );
          }
          tx.set(planRef, {
            ...toAdminPayload(payload.recurringPlan.data),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        for (const s of payload.slotDocs) {
          const slotRef = this.db.collection('cleanerSlots').doc(s.slotId);
          tx.set(slotRef, {
            ...toAdminPayload(s.data),
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        tx.set(jobRef, {
          ...toAdminPayload(payload.jobDoc),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.set(jobRef.collection('access').doc('details'), {
          ...toAdminPayload(payload.accessDoc),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        for (const photo of payload.photoDocs) {
          tx.set(jobRef.collection('photos').doc(photo.photoId), {
            ...toAdminPayload(photo.data),
            photoRole: 'focus_area',
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      });
    } catch (err) {
      if (err instanceof InstantBookingError) throw err;
      throw new InstantBookingError(
        503,
        'BOOKING_COMMIT_FAILED',
        'Unable to complete atomic instant booking transaction.'
      );
    }
  }

  async commitConfirmedReschedule(payload: AtomicRescheduleCommitPayload): Promise<void> {
    try {
      await this.db.runTransaction(async (tx) => {
        const jobRef = this.db.collection('jobs').doc(payload.jobId);
        const jobSnap = await tx.get(jobRef);
        if (!jobSnap.exists) {
          throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Appointment was not found.');
        }
        const currentStatus = String(jobSnap.data()?.status || '');
        if (currentStatus !== 'hired') {
          throw new InstantBookingError(
            409,
            'JOB_STATE_CHANGED',
            'Appointment status changed before reschedule could complete.'
          );
        }

        await this.verifyTargetSlotsFreeInTx(tx, payload.slotsToCreate, payload.jobId);

        for (const oldId of payload.slotIdsToDelete) {
          tx.delete(this.db.collection('cleanerSlots').doc(oldId));
        }

        for (const s of payload.slotsToCreate) {
          tx.set(this.db.collection('cleanerSlots').doc(s.slotId), {
            ...toAdminPayload(s.data),
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        tx.update(jobRef, {
          ...toAdminPayload(payload.jobPatch),
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.set(jobRef.collection('messages').doc(payload.rescheduleMessage.messageId), {
          ...toAdminPayload(payload.rescheduleMessage.data),
          createdAt: FieldValue.serverTimestamp(),
        });

        for (const n of payload.notifications) {
          tx.set(this.db.collection('notifications').doc(n.notificationId), {
            ...toAdminPayload(n.data as unknown as Record<string, unknown>),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });
    } catch (err) {
      if (err instanceof InstantBookingError) throw err;
      throw new InstantBookingError(
        503,
        'BOOKING_COMMIT_FAILED',
        'Unable to complete atomic reschedule transaction.'
      );
    }
  }

  async commitRecurringOccurrence(payload: AtomicRecurringOccurrenceCommitPayload): Promise<void> {
    try {
      await this.db.runTransaction(async (tx) => {
        const jobRef = this.db.collection('jobs').doc(payload.jobId);
        const planRef = this.db.collection('recurringPlans').doc(payload.planId);

        const [jobSnap, planSnap] = await Promise.all([tx.get(jobRef), tx.get(planRef)]);
        if (jobSnap.exists) {
          throw new InstantBookingError(
            409,
            'DUPLICATE_OCCURRENCE',
            'This recurring appointment occurrence has already been generated.'
          );
        }
        if (!planSnap.exists) {
          throw new InstantBookingError(
            404,
            'PLAN_NOT_FOUND',
            'Recurring service plan was not found.'
          );
        }

        await this.verifyTargetSlotsFreeInTx(tx, payload.slotDocs);

        for (const s of payload.slotDocs) {
          tx.set(this.db.collection('cleanerSlots').doc(s.slotId), {
            ...toAdminPayload(s.data),
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        tx.set(jobRef, {
          ...toAdminPayload(payload.jobDoc),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.set(jobRef.collection('access').doc('details'), {
          ...toAdminPayload(payload.accessDoc),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.update(planRef, {
          ...toAdminPayload(payload.planPatch),
          updatedAt: FieldValue.serverTimestamp(),
        });

        for (const n of payload.notifications) {
          tx.set(this.db.collection('notifications').doc(n.notificationId), {
            ...toAdminPayload(n.data as unknown as Record<string, unknown>),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });
    } catch (err) {
      if (err instanceof InstantBookingError) throw err;
      throw new InstantBookingError(
        503,
        'BOOKING_COMMIT_FAILED',
        'Unable to complete recurring occurrence transaction.'
      );
    }
  }
}

/**
 * Privileged Firebase Admin SDK adapter for scheduled & user-scoped expiration sweeps.
 */
export class AdminExpirationAdapter implements ExpirationSweepAdapter {
  private readonly db: Firestore;
  readonly backupChainLookup: BackupChainLookup;

  constructor(db: Firestore) {
    this.db = db;
    this.backupChainLookup = new AdminBackupChainLookup(db);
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

  async listPendingAcceptanceJobs(scopeUid?: string): Promise<Job[]> {
    const snap = await this.db
      .collection('jobs')
      .where('status', '==', 'pending_acceptance')
      .limit(200)
      .get();
    return snap.docs
      .map((d) => fromAdminSnapshot<Job>(d))
      .filter(
        (j): j is Job =>
          Boolean(j) &&
          (!scopeUid || j!.hostId === scopeUid || j!.invitedCleanerId === scopeUid)
      );
  }

  async listOpenJobsWithActiveOffer(scopeUid?: string): Promise<Job[]> {
    const snap = await this.db
      .collection('jobs')
      .where('status', '==', 'open')
      .limit(200)
      .get();
    return snap.docs
      .map((d) => fromAdminSnapshot<Job>(d))
      .filter(
        (j): j is Job =>
          Boolean(j) &&
          Boolean(j!.invitedCleanerId) &&
          (!scopeUid || j!.hostId === scopeUid || j!.invitedCleanerId === scopeUid)
      );
  }

  async expireDirectRequest(params: {
    job: Job;
    expiredAt: string;
    slotIdsToRelease: string[];
    notifications: ExpirationNotificationWrite[];
    backupPass?: JobBackupPass;
  }): Promise<'expired' | 'already_processed'> {
    const extraSlotsSnap = await this.db
      .collection('cleanerSlots')
      .where('jobId', '==', params.job.id)
      .limit(40)
      .get();
    const slotIds = new Set<string>(params.slotIdsToRelease);
    for (const d of extraSlotsSnap.docs) slotIds.add(d.id);

    return this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.job.id);
      const notifRefs = params.notifications.map((n) =>
        this.db.collection('notifications').doc(n.notificationId)
      );
      // Firestore transactions need every read before the first write.
      const [jobSnap, ...notifSnaps] = await tx.getAll(jobRef, ...notifRefs);
      if (!jobSnap.exists || jobSnap.data()?.status !== 'pending_acceptance') {
        return 'already_processed';
      }

      tx.update(jobRef, {
        status: 'expired',
        expiredAt: params.expiredAt,
        ...(params.backupPass
          ? {
              backupPasses: FieldValue.arrayUnion(params.backupPass),
              backupChainExhausted: true,
            }
          : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });

      for (const slotId of slotIds) {
        tx.delete(this.db.collection('cleanerSlots').doc(slotId));
      }

      params.notifications.forEach((n, idx) => {
        if (notifSnaps[idx]?.exists) return;
        tx.set(notifRefs[idx], {
          ...toAdminPayload(n.data as unknown as Record<string, unknown>),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return 'expired';
    });
  }

  async expireOpenJobOffer(params: {
    job: Job;
    bidId: string;
    notifications: ExpirationNotificationWrite[];
  }): Promise<'expired' | 'already_processed'> {
    return this.db.runTransaction(async (tx) => {
      const jobRef = this.db.collection('jobs').doc(params.job.id);
      const bidRef = params.bidId ? jobRef.collection('bids').doc(params.bidId) : null;
      const notifRefs = params.notifications.map((n) =>
        this.db.collection('notifications').doc(n.notificationId)
      );
      // Firestore transactions need every read before the first write.
      const [jobSnap, ...rest] = await tx.getAll(
        jobRef,
        ...(bidRef ? [bidRef] : []),
        ...notifRefs
      );
      const bidSnap = bidRef ? rest[0] : null;
      const notifSnaps = bidRef ? rest.slice(1) : rest;
      if (!jobSnap.exists) return 'already_processed';
      const data = jobSnap.data() || {};
      if (data.status !== 'open' || !data.invitedCleanerId) {
        return 'already_processed';
      }

      tx.update(jobRef, {
        invitedCleanerId: '',
        selectedBidId: '',
        acceptanceExpiresAt: '',
        acceptanceExpiresAtTimestamp: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (bidRef && bidSnap?.exists) {
        tx.update(bidRef, {
          status: 'expired',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      params.notifications.forEach((n, idx) => {
        if (notifSnaps[idx]?.exists) return;
        tx.set(notifRefs[idx], {
          ...toAdminPayload(n.data as unknown as Record<string, unknown>),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return 'expired';
    });
  }
}
