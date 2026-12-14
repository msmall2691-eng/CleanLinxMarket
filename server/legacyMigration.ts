import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  buildSlotDocId,
  buildSlotReservationPayloads,
  parseExpirationMillis,
} from '../src/lib/slotReservation.ts';
import type { CleanerTravelBufferMinutes } from '../src/types/linx.ts';

export interface Phase25MigrationSummary {
  dryRun: boolean;
  cleanersScanned: number;
  cleanersMarketplaceActiveBackfilled: number;
  cleanerPrivateRecordsMigrated: number;
  legacyBothCleanersArchived: number;
  jobsScanned: number;
  jobExpirationTimestampsBackfilled: number;
  bidOfferTimestampsBackfilled: number;
  slotsScanned: number;
  legacyHourlySlotsExpanded: number;
  legacyOrphanSlotsRemoved: number;
  errors: string[];
}

export async function runPhase25Migration(
  db: Firestore,
  options: { dryRun?: boolean } = {}
): Promise<Phase25MigrationSummary> {
  const dryRun = options.dryRun !== false;
  const summary: Phase25MigrationSummary = {
    dryRun,
    cleanersScanned: 0,
    cleanersMarketplaceActiveBackfilled: 0,
    cleanerPrivateRecordsMigrated: 0,
    legacyBothCleanersArchived: 0,
    jobsScanned: 0,
    jobExpirationTimestampsBackfilled: 0,
    bidOfferTimestampsBackfilled: 0,
    slotsScanned: 0,
    legacyHourlySlotsExpanded: 0,
    legacyOrphanSlotsRemoved: 0,
    errors: [],
  };

  // 1. Cleaner profiles: backfill marketplaceActive, enforce archived customer profiles,
  //    and isolate sensitive private insurance/operational fields into /private/verification.
  const cleanersSnap = await db.collection('cleanerProfiles').get();
  const userAccountRoleCache = new Map<string, string>();

  for (const cleanerDoc of cleanersSnap.docs) {
    summary.cleanersScanned += 1;
    const cleanerId = cleanerDoc.id;
    const data = cleanerDoc.data() || {};

    try {
      let userRole = userAccountRoleCache.get(cleanerId);
      if (userRole === undefined) {
        const userSnap = await db.collection('users').doc(cleanerId).get();
        userRole = String(userSnap.data()?.role || '');
        userAccountRoleCache.set(cleanerId, userRole);
      }

      const publicPatch: Record<string, unknown> = {};
      const privatePatch: Record<string, unknown> = {};

      if (userRole === 'customer' || userRole === 'host') {
        if (data.marketplaceActive !== false || data.isSoloVerified !== false) {
          publicPatch.marketplaceActive = false;
          publicPatch.isSoloVerified = false;
          summary.legacyBothCleanersArchived += 1;
        }
      } else if (typeof data.marketplaceActive !== 'boolean') {
        publicPatch.marketplaceActive = data.isSoloVerified !== false;
        summary.cleanersMarketplaceActiveBackfilled += 1;
      }

      const sensitiveKeys = [
        'insurancePolicyNumber',
        'insuranceCertificateUrl',
        'blockedDates',
      ] as const;

      for (const key of sensitiveKeys) {
        if (data[key] !== undefined && data[key] !== '') {
          privatePatch[key] = data[key];
          publicPatch[key] = FieldValue.delete();
        }
      }

      if (Object.keys(privatePatch).length > 0) {
        summary.cleanerPrivateRecordsMigrated += 1;
        if (!dryRun) {
          await cleanerDoc.ref
            .collection('private')
            .doc('verification')
            .set(
              {
                uid: cleanerId,
                ...privatePatch,
                migratedAt: new Date().toISOString(),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
        }
      }

      if (Object.keys(publicPatch).length > 0 && !dryRun) {
        await cleanerDoc.ref.update({
          ...publicPatch,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    } catch (err) {
      summary.errors.push(
        `cleanerProfiles/${cleanerId}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // 2. Jobs & bids: backfill Firestore Timestamp expiration fields for active requests/offers
  const jobsSnap = await db.collection('jobs').get();
  const jobsById = new Map<string, Record<string, unknown>>();

  for (const jobDoc of jobsSnap.docs) {
    summary.jobsScanned += 1;
    const jobId = jobDoc.id;
    const job = jobDoc.data() || {};
    jobsById.set(jobId, job);

    try {
      const status = String(job.status || '');
      if (
        (status === 'pending_acceptance' ||
          (status === 'open' && typeof job.invitedCleanerId === 'string' && job.invitedCleanerId)) &&
        typeof job.acceptanceExpiresAt === 'string' &&
        job.acceptanceExpiresAt &&
        !job.acceptanceExpiresAtTimestamp
      ) {
        const ms = parseExpirationMillis(job.acceptanceExpiresAt);
        if (ms !== null) {
          summary.jobExpirationTimestampsBackfilled += 1;
          if (!dryRun) {
            await jobDoc.ref.update({
              acceptanceExpiresAtTimestamp: Timestamp.fromMillis(ms),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }
      }

      if (status === 'open') {
        const bidsSnap = await jobDoc.ref
          .collection('bids')
          .where('status', '==', 'offer_sent')
          .get();
        for (const bidDoc of bidsSnap.docs) {
          const bid = bidDoc.data() || {};
          if (
            typeof bid.offerExpiresAt === 'string' &&
            bid.offerExpiresAt &&
            !bid.offerExpiresAtTimestamp
          ) {
            const ms = parseExpirationMillis(bid.offerExpiresAt);
            if (ms !== null) {
              summary.bidOfferTimestampsBackfilled += 1;
              if (!dryRun) {
                await bidDoc.ref.update({
                  offerExpiresAtTimestamp: Timestamp.fromMillis(ms),
                  updatedAt: FieldValue.serverTimestamp(),
                });
              }
            }
          }
        }
      }

      const photosSnap = await jobDoc.ref.collection('photos').get();
      for (const photoDoc of photosSnap.docs) {
        const pData = photoDoc.data() || {};
        if (!pData.photoRole) {
          if (!dryRun) {
            await photoDoc.ref.update({ photoRole: 'focus_area' });
          }
        }
      }
    } catch (err) {
      summary.errors.push(
        `jobs/${jobId}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // 3. Reconcile legacy 1-hour __h{HH} slots and remove orphaned slots for inactive jobs
  const slotsSnap = await db.collection('cleanerSlots').get();
  const activeStatuses = new Set(['hired', 'on_the_way', 'arrived']);

  for (const slotDoc of slotsSnap.docs) {
    summary.slotsScanned += 1;
    const slotId = slotDoc.id;
    const slot = slotDoc.data() || {};
    const jobId = String(slot.jobId || '');
    const job = jobsById.get(jobId);

    try {
      // Remove orphaned slot reservations tied to terminal/missing jobs
      if (!job || !activeStatuses.has(String(job.status || ''))) {
        summary.legacyOrphanSlotsRemoved += 1;
        if (!dryRun) {
          await slotDoc.ref.delete();
        }
        continue;
      }

      // Expand legacy 1-hour slot docs (lacking slotBucket) into deterministic 30-min docs
      if (typeof slot.slotBucket !== 'number') {
        const scheduledDate = String(job.scheduledDate || slot.scheduledDate || '');
        const timeWindow = String(job.timeWindow || slot.timeWindow || '');
        const cleanerId = String(slot.cleanerId || job.assignedCleanerId || '');
        const hostId = String(slot.hostId || job.hostId || '');

        if (cleanerId && scheduledDate && timeWindow) {
          const built = buildSlotReservationPayloads({
            cleanerId,
            hostId,
            jobId,
            scheduledDate,
            timeWindow,
            travelBufferMinutes: (Number(slot.bufferMinutes) || 0) as CleanerTravelBufferMinutes,
            strict: false,
          });
          summary.legacyHourlySlotsExpanded += 1;
          if (!dryRun) {
            await db.runTransaction(async (tx) => {
              for (const s of built.slots) {
                const targetRef = db.collection('cleanerSlots').doc(s.slotId);
                const snap = await tx.get(targetRef);
                if (!snap.exists) {
                  tx.set(targetRef, {
                    ...s,
                    createdAt: FieldValue.serverTimestamp(),
                  });
                }
              }
              tx.delete(slotDoc.ref);
            });
          }
        } else if (typeof slot.hourBucket === 'number') {
          summary.legacyHourlySlotsExpanded += 1;
          if (!dryRun) {
            const b0 = Math.max(0, Math.min(46, Math.floor(slot.hourBucket) * 2));
            const b1 = Math.min(47, b0 + 1);
            await db.runTransaction(async (tx) => {
              for (const b of [b0, b1]) {
                const nextId = buildSlotDocId(cleanerId, scheduledDate, b);
                const ref = db.collection('cleanerSlots').doc(nextId);
                const snap = await tx.get(ref);
                if (!snap.exists) {
                  tx.set(ref, {
                    slotId: nextId,
                    cleanerId,
                    hostId,
                    jobId,
                    scheduledDate,
                    slotBucket: b,
                    hourBucket: Math.floor(b / 2),
                    slotType: slot.slotType === 'buffer' ? 'buffer' : 'appointment',
                    bufferMinutes: Number(slot.bufferMinutes) || 0,
                    timeWindow,
                    createdAt: FieldValue.serverTimestamp(),
                  });
                }
              }
              tx.delete(slotDoc.ref);
            });
          }
        }
      }
    } catch (err) {
      summary.errors.push(
        `cleanerSlots/${slotId}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return summary;
}
