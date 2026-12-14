import { timingSafeEqual } from 'node:crypto';
import type { Job, MarketplaceNotification } from '../src/types/linx.ts';
import { isTimestampExpired } from '../src/lib/slotReservation.ts';
import {
  FirestoreRestBookingAdapter,
  InstantBookingError,
  toFirestoreFields,
} from './instantBookingService.ts';

export interface ExpirationSweepSummary {
  ok: true;
  processedAt: string;
  scannedPendingRequests: number;
  scannedOpenOffers: number;
  expiredDirectRequests: number;
  expiredOffers: number;
  releasedSlotReservations: number;
  notificationsCreated: number;
  skippedNotYetExpired: number;
  skippedAlreadyProcessed: number;
  errors: string[];
}

export interface ExpirationNotificationWrite {
  notificationId: string;
  data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
}

export interface ExpirationSweepAdapter {
  listPendingAcceptanceJobs(scopeUid?: string): Promise<Job[]>;
  listOpenJobsWithActiveOffer(scopeUid?: string): Promise<Job[]>;
  expireDirectRequest(params: {
    job: Job;
    expiredAt: string;
    slotIdsToRelease: string[];
    notifications: ExpirationNotificationWrite[];
  }): Promise<'expired' | 'already_processed'>;
  expireOpenJobOffer(params: {
    job: Job;
    bidId: string;
    notifications: ExpirationNotificationWrite[];
  }): Promise<'expired' | 'already_processed'>;
}

/**
 * Constant-time comparison for Cloud Scheduler / cron shared secret.
 */
export function verifyCronSecret(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided.trim(), 'utf8');
  const b = Buffer.from(expected.trim(), 'utf8');
  if (a.length !== b.length || a.length < 16) return false;
  return timingSafeEqual(a, b);
}

/**
 * Resolves the authoritative expiration deadline on a job, preferring the
 * Firestore Timestamp field (`acceptanceExpiresAtTimestamp`) over the legacy ISO string.
 */
function getAuthoritativeExpirationValue(job: Job): string | Date | { toMillis?: () => number; seconds?: number } | null {
  if (job.acceptanceExpiresAtTimestamp) {
    return job.acceptanceExpiresAtTimestamp as string | Date | { toMillis?: () => number; seconds?: number };
  }
  return job.acceptanceExpiresAt || null;
}

/**
 * Idempotent, trusted-server-time expiration sweep.
 *
 * - Expires overdue `pending_acceptance` direct booking requests (`status -> 'expired'`),
 *   releases any defensive slot reservations, and creates deterministic notifications for
 *   both customer and invited cleaner.
 * - Expires overdue customer offers on `open` jobs by clearing `invitedCleanerId` /
 *   `selectedBidId` / `acceptanceExpiresAt` while KEEPING the original marketplace job OPEN,
 *   marking the bid `status -> 'expired'`, and notifying both customer and cleaner.
 * - Safe to invoke repeatedly from Cloud Scheduler: deterministic notification IDs and
 *   idempotent state transitions guarantee zero duplicate notifications or double-processing.
 */
export async function runExpirationSweep(
  adapter: ExpirationSweepAdapter,
  options: { scopeUid?: string } = {},
  now: Date = new Date()
): Promise<ExpirationSweepSummary> {
  const processedAt = now.toISOString();
  const [pendingJobs, openJobsWithOffers] = await Promise.all([
    adapter.listPendingAcceptanceJobs(options.scopeUid),
    adapter.listOpenJobsWithActiveOffer(options.scopeUid),
  ]);

  let expiredDirectRequests = 0;
  let expiredOffers = 0;
  let releasedSlotReservations = 0;
  let notificationsCreated = 0;
  let skippedNotYetExpired = 0;
  let skippedAlreadyProcessed = 0;
  const errors: string[] = [];

  // 1. Expire overdue pending_acceptance direct requests
  for (const job of pendingJobs) {
    if (job.status !== 'pending_acceptance') {
      skippedAlreadyProcessed += 1;
      continue;
    }
    const deadline = getAuthoritativeExpirationValue(job);
    if (!deadline || !isTimestampExpired(deadline, now)) {
      skippedNotYetExpired += 1;
      continue;
    }

    const slotIdsToRelease = Array.isArray(job.slotReservationIds)
      ? job.slotReservationIds.filter(Boolean)
      : [];

    const actorUid = options.scopeUid || job.hostId;
    const hostNotifId = `notif_exp_req_${job.id}_host`;
    const notifications: ExpirationNotificationWrite[] = [
      {
        notificationId: hostNotifId,
        data: {
          notificationId: hostNotifId,
          recipientUid: job.hostId,
          actorUid,
          type: 'booking_expired',
          jobId: job.id,
          title: `Booking request expired: ${job.propertyName}`,
          body: `Your direct booking request for ${job.propertyName} on ${job.scheduledDate} (${job.timeWindow}) expired without cleaner confirmation. You can post it to the open marketplace or request another cleaner.`,
          read: false,
        },
      },
    ];

    if (job.invitedCleanerId) {
      const cleanerNotifId = `notif_exp_req_${job.id}_cleaner`;
      notifications.push({
        notificationId: cleanerNotifId,
        data: {
          notificationId: cleanerNotifId,
          recipientUid: job.invitedCleanerId,
          actorUid,
          type: 'booking_expired',
          jobId: job.id,
          title: `Direct booking request expired: ${job.propertyName}`,
          body: `The direct request for ${job.propertyName} on ${job.scheduledDate} (${job.timeWindow}) expired before acceptance.`,
          read: false,
        },
      });
    }

    try {
      const outcome = await adapter.expireDirectRequest({
        job,
        expiredAt: processedAt,
        slotIdsToRelease,
        notifications,
      });
      if (outcome === 'expired') {
        expiredDirectRequests += 1;
        releasedSlotReservations += slotIdsToRelease.length;
        notificationsCreated += notifications.length;
      } else {
        skippedAlreadyProcessed += 1;
      }
    } catch (err) {
      errors.push(
        `Direct request ${job.id}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // 2. Expire overdue customer offers on open marketplace jobs (preserving status === 'open')
  for (const job of openJobsWithOffers) {
    if (job.status !== 'open' || !job.invitedCleanerId) {
      skippedAlreadyProcessed += 1;
      continue;
    }
    const deadline = getAuthoritativeExpirationValue(job);
    if (!deadline || !isTimestampExpired(deadline, now)) {
      skippedNotYetExpired += 1;
      continue;
    }

    const bidId = job.selectedBidId || '';
    const suffix = bidId || job.invitedCleanerId;
    const hostNotifId = `notif_exp_offer_${job.id}_${suffix}_host`.slice(0, 120);
    const cleanerNotifId = `notif_exp_offer_${job.id}_${suffix}_cleaner`.slice(0, 120);

    const actorUid = options.scopeUid || job.hostId;
    const notifications: ExpirationNotificationWrite[] = [
      {
        notificationId: hostNotifId,
        data: {
          notificationId: hostNotifId,
          recipientUid: job.hostId,
          actorUid,
          type: 'offer_expired',
          jobId: job.id,
          title: `Cleaner offer expired: ${job.propertyName}`,
          body: `Your offer on ${job.propertyName} (${job.scheduledDate}) expired. Your job remains OPEN in the marketplace so you can select another applicant.`,
          read: false,
        },
      },
      {
        notificationId: cleanerNotifId,
        data: {
          notificationId: cleanerNotifId,
          recipientUid: job.invitedCleanerId,
          actorUid,
          type: 'offer_expired',
          jobId: job.id,
          title: `Job offer expired: ${job.propertyName}`,
          body: `The customer offer for ${job.propertyName} on ${job.scheduledDate} (${job.timeWindow}) expired before acceptance.`,
          read: false,
        },
      },
    ];

    try {
      const outcome = await adapter.expireOpenJobOffer({
        job,
        bidId,
        notifications,
      });
      if (outcome === 'expired') {
        expiredOffers += 1;
        notificationsCreated += notifications.length;
      } else {
        skippedAlreadyProcessed += 1;
      }
    } catch (err) {
      errors.push(`Open job offer ${job.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    ok: true,
    processedAt,
    scannedPendingRequests: pendingJobs.length,
    scannedOpenOffers: openJobsWithOffers.length,
    expiredDirectRequests,
    expiredOffers,
    releasedSlotReservations,
    notificationsCreated,
    skippedNotYetExpired,
    skippedAlreadyProcessed,
    errors,
  };
}

/**
 * Production Firestore REST adapter for the expiration sweep.
 * Supports either a Cloud Run / Google Cloud OAuth access token (for Cloud Scheduler)
 * or a verified participant Firebase ID token (for scoped user sweeps).
 */
export class FirestoreRestExpirationAdapter implements ExpirationSweepAdapter {
  private readonly bookingAdapter: FirestoreRestBookingAdapter;
  private readonly authToken: string;

  constructor(bookingAdapter: FirestoreRestBookingAdapter, authToken: string) {
    this.bookingAdapter = bookingAdapter;
    this.authToken = authToken;
  }

  async listPendingAcceptanceJobs(scopeUid?: string): Promise<Job[]> {
    const filters = [{ field: 'status', value: 'pending_acceptance' }];
    if (scopeUid) {
      const [asHost, asInvited] = await Promise.all([
        this.bookingAdapter.runCollectionQuery<Job>(
          'jobs',
          [...filters, { field: 'hostId', value: scopeUid }],
          this.authToken,
          100
        ),
        this.bookingAdapter.runCollectionQuery<Job>(
          'jobs',
          [...filters, { field: 'invitedCleanerId', value: scopeUid }],
          this.authToken,
          100
        ),
      ]);
      const byId = new Map<string, Job>();
      for (const j of [...asHost, ...asInvited]) byId.set(j.id, j);
      return Array.from(byId.values());
    }
    return this.bookingAdapter.runCollectionQuery<Job>('jobs', filters, this.authToken, 200);
  }

  async listOpenJobsWithActiveOffer(scopeUid?: string): Promise<Job[]> {
    const filters = [{ field: 'status', value: 'open' }];
    if (scopeUid) {
      const [asHost, asInvited] = await Promise.all([
        this.bookingAdapter.runCollectionQuery<Job>(
          'jobs',
          [...filters, { field: 'hostId', value: scopeUid }],
          this.authToken,
          100
        ),
        this.bookingAdapter.runCollectionQuery<Job>(
          'jobs',
          [...filters, { field: 'invitedCleanerId', value: scopeUid }],
          this.authToken,
          100
        ),
      ]);
      const byId = new Map<string, Job>();
      for (const j of [...asHost, ...asInvited]) {
        if (j.invitedCleanerId) byId.set(j.id, j);
      }
      return Array.from(byId.values());
    }
    const openJobs = await this.bookingAdapter.runCollectionQuery<Job>(
      'jobs',
      filters,
      this.authToken,
      200
    );
    return openJobs.filter((j) => Boolean(j.invitedCleanerId));
  }

  async expireDirectRequest(params: {
    job: Job;
    expiredAt: string;
    slotIdsToRelease: string[];
    notifications: ExpirationNotificationWrite[];
  }): Promise<'expired' | 'already_processed'> {
    const latest = await this.bookingAdapter.getJob(params.job.id, this.authToken);
    if (!latest || latest.status !== 'pending_acceptance') {
      return 'already_processed';
    }

    const root = this.bookingAdapter.docRootPath;
    const writes: Record<string, unknown>[] = [
      {
        update: {
          name: `${root}/jobs/${params.job.id}`,
          fields: toFirestoreFields({
            status: 'expired',
            expiredAt: params.expiredAt,
          }),
        },
        updateMask: { fieldPaths: ['status', 'expiredAt'] },
        currentDocument: { exists: true },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
    ];

    for (const slotId of params.slotIdsToRelease) {
      writes.push({ delete: `${root}/cleanerSlots/${slotId}` });
    }

    for (const notif of params.notifications) {
      writes.push({
        update: {
          name: `${root}/notifications/${notif.notificationId}`,
          fields: toFirestoreFields(notif.data as unknown as Record<string, unknown>),
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      });
    }

    try {
      await this.bookingAdapter.commitWrites(writes, this.authToken);
      return 'expired';
    } catch (err) {
      if (err instanceof InstantBookingError && err.statusCode === 409) {
        return 'already_processed';
      }
      throw err;
    }
  }

  async expireOpenJobOffer(params: {
    job: Job;
    bidId: string;
    notifications: ExpirationNotificationWrite[];
  }): Promise<'expired' | 'already_processed'> {
    const latest = await this.bookingAdapter.getJob(params.job.id, this.authToken);
    if (!latest || latest.status !== 'open' || !latest.invitedCleanerId) {
      return 'already_processed';
    }

    const root = this.bookingAdapter.docRootPath;
    const writes: Record<string, unknown>[] = [
      {
        update: {
          name: `${root}/jobs/${params.job.id}`,
          fields: toFirestoreFields({
            invitedCleanerId: '',
            selectedBidId: '',
            acceptanceExpiresAt: '',
          }),
        },
        updateMask: {
          fieldPaths: [
            'invitedCleanerId',
            'selectedBidId',
            'acceptanceExpiresAt',
            'acceptanceExpiresAtTimestamp',
          ],
        },
        currentDocument: { exists: true },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
    ];

    if (params.bidId) {
      writes.push({
        update: {
          name: `${root}/jobs/${params.job.id}/bids/${params.bidId}`,
          fields: toFirestoreFields({ status: 'expired' }),
        },
        updateMask: { fieldPaths: ['status'] },
        currentDocument: { exists: true },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    }

    for (const notif of params.notifications) {
      writes.push({
        update: {
          name: `${root}/notifications/${notif.notificationId}`,
          fields: toFirestoreFields(notif.data as unknown as Record<string, unknown>),
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      });
    }

    try {
      await this.bookingAdapter.commitWrites(writes, this.authToken);
      return 'expired';
    } catch (err) {
      if (err instanceof InstantBookingError && err.statusCode === 409) {
        return 'already_processed';
      }
      throw err;
    }
  }
}
