import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import type {
  CleanerProfile,
  CleanerSlotReservation,
  Job,
  JobBackupPass,
  MarketplaceNotification,
  Property,
} from '../src/types/linx.ts';
import { computeAcceptanceExpirationDate } from '../src/lib/slotReservation.ts';
import { evaluateInstantBookingEligibility } from '../src/lib/bookingEligibility.ts';
import { resolvePropertyTimezone, zonedWallClockToUtcDate } from '../src/lib/timezone.ts';

/**
 * Backup cleaners, automatically.
 *
 * A host can line up to two backup cleaners behind a property's preferred cleaner
 * (Property.defaultCleanerId). When a direct request to the current pick is declined
 * or runs out of time, the server re-offers the same job (same price, date and time
 * window, fresh acceptance window) to the next cleaner in that chain.
 *
 * The backup list lives in a server-only collection, never on the property document,
 * because property documents are validated with keys().hasOnly([...]) by Firestore
 * rules that ship separately from the app. Only firebase-admin reads or writes it.
 */
export const BACKUP_CLEANERS_COLLECTION = 'propertyBackupCleaners';
export const MAX_BACKUP_CLEANERS = 2;

export interface PropertyBackupCleaners {
  propertyId: string;
  hostId: string;
  cleanerIds: string[];
  cleanerNames: string[];
  updatedAt?: string;
}

export interface BackupChainLookup {
  getProperty(propertyId: string): Promise<Property | null>;
  getPropertyBackupCleaners(propertyId: string): Promise<PropertyBackupCleaners | null>;
  getCleanerProfile(cleanerId: string): Promise<CleanerProfile | null>;
  /** When given, backups who couldn't accept (blocked date, hours, area, clash) are skipped. */
  listCleanerSlotsForDate?(cleanerId: string, scheduledDate: string): Promise<CleanerSlotReservation[]>;
  listConfirmedCleanerJobsForDate?(cleanerId: string, scheduledDate: string): Promise<Job[]>;
}

export interface BackupNotificationWrite {
  notificationId: string;
  data: Omit<MarketplaceNotification, 'id' | 'createdAt' | 'updatedAt'>;
}

export interface BackupReofferCommit {
  jobId: string;
  /** The cleaner who currently holds the request and has just passed on it. */
  expectedCurrentCleanerId: string;
  /** Number of passes already recorded on the job when this plan was made. */
  expectedPassCount: number;
  pass: JobBackupPass;
  nextCleanerId: string;
  nextCleanerName: string;
  /** 0 = preferred cleaner, 1 = first backup, 2 = second backup. */
  nextStep: number;
  acceptanceExpiresAt: string;
  acceptanceExpiresAtDate: Date;
  notifications: BackupNotificationWrite[];
}

export type BackupReofferPlan =
  | { kind: 'reoffer'; commit: BackupReofferCommit }
  | {
      kind: 'none';
      /** True when the property has at least one backup cleaner saved. */
      chainConfigured: boolean;
      /** True when a chain was configured but nobody is left to offer it to. */
      exhausted: boolean;
      /** The pass to record on the job when the chain is exhausted. */
      pass?: JobBackupPass;
    };

function clampText(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function firstName(name: string): string {
  const trimmed = name.trim();
  return trimmed.split(/\s+/)[0] || trimmed || 'Your cleaner';
}

/**
 * Builds the ordered chain: preferred cleaner first, then saved backups, with
 * blanks and duplicates removed.
 */
export function buildBackupChain(
  defaultCleanerId: string | undefined,
  backups: Pick<PropertyBackupCleaners, 'cleanerIds' | 'cleanerNames'> | null | undefined,
  defaultCleanerName = ''
): { ids: string[]; names: string[] } {
  const ids: string[] = [];
  const names: string[] = [];
  const push = (id: string | undefined, name: string | undefined) => {
    const safeId = String(id || '').trim();
    if (!safeId || ids.includes(safeId)) return;
    ids.push(safeId);
    names.push(String(name || '').trim());
  };
  push(defaultCleanerId, defaultCleanerName);
  const backupIds = Array.isArray(backups?.cleanerIds) ? backups!.cleanerIds : [];
  const backupNames = Array.isArray(backups?.cleanerNames) ? backups!.cleanerNames : [];
  backupIds.slice(0, MAX_BACKUP_CLEANERS).forEach((id, idx) => push(id, backupNames[idx]));
  return { ids, names };
}

/**
 * Returns the chain positions worth trying next, in order. A cleaner who is not
 * in the chain (for example someone the host invited by hand) hands the job to
 * the top of the chain; a cleaner in the chain hands it to the people after them.
 * Anyone who already passed on this job, and the host themselves, are skipped.
 */
export function candidateChainIndexes(params: {
  chainIds: string[];
  currentCleanerId: string;
  passedCleanerIds: string[];
  hostId: string;
}): number[] {
  const passed = new Set(params.passedCleanerIds.filter(Boolean));
  passed.add(params.currentCleanerId);
  const currentIdx = params.chainIds.indexOf(params.currentCleanerId);
  const start = currentIdx >= 0 ? currentIdx + 1 : 0;
  const out: number[] = [];
  for (let i = start; i < params.chainIds.length; i += 1) {
    const id = params.chainIds[i];
    if (!id || passed.has(id) || id === params.hostId) continue;
    out.push(i);
  }
  return out;
}

export function isDirectRequestChainEligible(job: Job): boolean {
  return (
    job.status === 'pending_acceptance' &&
    Boolean(job.propertyId) &&
    Boolean(job.invitedCleanerId) &&
    job.bookingType !== 'open_job' &&
    job.bookingType !== 'instant_book'
  );
}

/**
 * Decides what happens when the current pick passes on a direct request. Pure
 * apart from the read-only lookups, so it is shared by decline and expiry.
 */
export async function planBackupReoffer(params: {
  job: Job;
  passingCleanerId: string;
  passingCleanerName?: string;
  reason: JobBackupPass['reason'];
  now: Date;
  lookup: BackupChainLookup;
}): Promise<BackupReofferPlan> {
  const { job, lookup, now } = params;
  const none = { kind: 'none' as const, chainConfigured: false, exhausted: false };
  if (!isDirectRequestChainEligible(job)) return none;
  if (job.invitedCleanerId !== params.passingCleanerId) return none;

  const [property, backups] = await Promise.all([
    lookup.getProperty(job.propertyId),
    lookup.getPropertyBackupCleaners(job.propertyId),
  ]);
  if (!property || property.hostId !== job.hostId) return none;
  if (!backups || backups.hostId !== job.hostId) return none;
  const savedBackupIds = (backups.cleanerIds || []).filter(Boolean);
  if (savedBackupIds.length === 0) return none;

  const chain = buildBackupChain(property.defaultCleanerId, backups, property.defaultCleanerName);
  const priorPasses = Array.isArray(job.backupPasses) ? job.backupPasses : [];

  let passingName = clampText(params.passingCleanerName, 80);
  if (!passingName) {
    const idx = chain.ids.indexOf(params.passingCleanerId);
    passingName = (idx >= 0 ? chain.names[idx] : '') || clampText(job.backupCurrentCleanerName, 80);
  }
  if (!passingName) {
    const profile = await lookup.getCleanerProfile(params.passingCleanerId).catch(() => null);
    passingName = clampText(profile?.displayName, 80);
  }
  const pass: JobBackupPass = {
    cleanerId: params.passingCleanerId,
    cleanerName: passingName || 'Cleaner',
    reason: params.reason,
    at: now.toISOString(),
  };
  const exhausted = { kind: 'none' as const, chainConfigured: true, exhausted: true, pass };

  // Never re-offer a clean whose day has already ended where the property is.
  const tz = resolvePropertyTimezone(job.ianaTimezone || property.ianaTimezone, job.town);
  const endOfDay = zonedWallClockToUtcDate(job.scheduledDate, 23, 59, tz);
  // Nobody new was asked, so the host gets the plain decline/expiry message.
  if (!endOfDay || endOfDay.getTime() <= now.getTime()) {
    return { kind: 'none', chainConfigured: true, exhausted: false };
  }

  const candidates = candidateChainIndexes({
    chainIds: chain.ids,
    currentCleanerId: params.passingCleanerId,
    passedCleanerIds: priorPasses.map((p) => p.cleanerId),
    hostId: job.hostId,
  });

  for (const idx of candidates) {
    const cleanerId = chain.ids[idx];
    // A failed read throws, so a lookup outage is retried later instead of
    // being mistaken for "nobody could take it".
    const profile = await lookup.getCleanerProfile(cleanerId);
    if (!profile || profile.marketplaceActive !== true) continue;
    if (lookup.listCleanerSlotsForDate && lookup.listConfirmedCleanerJobsForDate) {
      const [existingSlotReservations, existingConfirmedJobs] = await Promise.all([
        lookup.listCleanerSlotsForDate(cleanerId, job.scheduledDate),
        lookup.listConfirmedCleanerJobsForDate(cleanerId, job.scheduledDate),
      ]);
      // The same check the backup will face when they tap Accept.
      const eligibility = evaluateInstantBookingEligibility({
        cleaner: profile,
        town: job.town,
        scheduledDate: job.scheduledDate,
        timeWindow: job.timeWindow,
        cleanType: job.cleanType,
        beds: job.beds,
        baths: job.baths,
        sqft: job.sqft,
        ianaTimezone: tz,
        skipBookingModeCheck: true,
        existingSlotReservations,
        existingConfirmedJobs,
        now,
      });
      if (!eligibility.eligible) continue;
    }
    const nextName = clampText(profile.displayName || chain.names[idx] || 'Cleaner', 80);
    const expDate = computeAcceptanceExpirationDate(job.scheduledDate, 24, now, tz);
    const step = priorPasses.length + 1;
    const passedVerb = params.reason === 'declined' ? 'declined' : "didn't answer in time for";
    const price = Math.round(Number(job.postedPrice) || 0);
    const hostNotifId = `notif_backup_${job.id}_${step}_host`.slice(0, 128);
    const cleanerNotifId = `notif_backup_${job.id}_${step}_cleaner`.slice(0, 128);
    const notifications: BackupNotificationWrite[] = [
      {
        notificationId: hostNotifId,
        data: {
          notificationId: hostNotifId,
          recipientUid: job.hostId,
          actorUid: params.passingCleanerId,
          type: 'booking_expired',
          jobId: job.id,
          title: clampText(`${firstName(pass.cleanerName)} passed, offered to ${firstName(nextName)}: ${job.propertyName}`, 160),
          body: clampText(
            `${pass.cleanerName} ${passedVerb} the ${job.scheduledDate} (${job.timeWindow}) clean at ${job.propertyName}. LINX offered it to your backup cleaner ${nextName} at the same price.`,
            600
          ),
          read: false,
        },
      },
      {
        notificationId: cleanerNotifId,
        data: {
          notificationId: cleanerNotifId,
          recipientUid: cleanerId,
          actorUid: job.hostId,
          type: 'offer_received',
          jobId: job.id,
          title: clampText(`New booking request: ${job.propertyName}`, 160),
          body: clampText(
            `${job.hostName || 'A host'} requested a ${job.scheduledDate} (${job.timeWindow}) clean in ${job.town} for $${price}.`,
            600
          ),
          read: false,
        },
      },
    ];
    if (params.reason === 'expired') {
      const passedNotifId = `notif_backup_${job.id}_${step}_passed`.slice(0, 128);
      notifications.push({
        notificationId: passedNotifId,
        data: {
          notificationId: passedNotifId,
          recipientUid: params.passingCleanerId,
          actorUid: job.hostId,
          type: 'booking_expired',
          jobId: job.id,
          title: clampText(`Direct booking request expired: ${job.propertyName}`, 160),
          body: clampText(
            `The direct request for ${job.propertyName} on ${job.scheduledDate} (${job.timeWindow}) expired before acceptance.`,
            600
          ),
          read: false,
        },
      });
    }
    return {
      kind: 'reoffer',
      commit: {
        jobId: job.id,
        expectedCurrentCleanerId: params.passingCleanerId,
        expectedPassCount: priorPasses.length,
        pass,
        nextCleanerId: cleanerId,
        nextCleanerName: nextName,
        nextStep: idx,
        acceptanceExpiresAt: expDate.toISOString(),
        acceptanceExpiresAtDate: expDate,
        notifications,
      },
    };
  }

  return exhausted;
}

/** Host-facing line used when the chain runs out (decline or expiry). */
export function describeExhaustedChain(job: Pick<Job, 'propertyName'>): string {
  return `None of your backup cleaners for ${job.propertyName} could take it.`;
}

// ---------------------------------------------------------------------------
// firebase-admin implementations
// ---------------------------------------------------------------------------

function toPlainBackupDoc(propertyId: string, data: Record<string, unknown> | undefined): PropertyBackupCleaners | null {
  if (!data) return null;
  const updated = data.updatedAt as { toDate?: () => Date } | string | undefined;
  return {
    propertyId,
    hostId: String(data.hostId || ''),
    cleanerIds: Array.isArray(data.cleanerIds) ? data.cleanerIds.map(String) : [],
    cleanerNames: Array.isArray(data.cleanerNames) ? data.cleanerNames.map(String) : [],
    updatedAt:
      typeof updated === 'string'
        ? updated
        : updated && typeof updated.toDate === 'function'
          ? updated.toDate().toISOString()
          : undefined,
  };
}

export async function readPropertyBackupCleanersWithAdmin(
  db: Firestore,
  propertyId: string
): Promise<PropertyBackupCleaners | null> {
  if (!propertyId) return null;
  const snap = await db.collection(BACKUP_CLEANERS_COLLECTION).doc(propertyId).get();
  if (!snap.exists) return null;
  return toPlainBackupDoc(propertyId, snap.data());
}

export async function writePropertyBackupCleanersWithAdmin(
  db: Firestore,
  doc: Omit<PropertyBackupCleaners, 'updatedAt'>
): Promise<PropertyBackupCleaners> {
  await db.collection(BACKUP_CLEANERS_COLLECTION).doc(doc.propertyId).set({
    propertyId: doc.propertyId,
    hostId: doc.hostId,
    cleanerIds: doc.cleanerIds,
    cleanerNames: doc.cleanerNames,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { ...doc, updatedAt: new Date().toISOString() };
}

/**
 * Atomically moves a pending direct request to the next cleaner in the chain.
 * Idempotent: the job must still be pending with the same invited cleaner and the
 * same number of recorded passes, otherwise nothing is written.
 */
export async function commitBackupReofferWithAdmin(
  db: Firestore,
  commit: BackupReofferCommit
): Promise<'reoffered' | 'already_processed'> {
  return db.runTransaction(async (tx) => {
    const jobRef = db.collection('jobs').doc(commit.jobId);
    const notifRefs = commit.notifications.map((n) =>
      db.collection('notifications').doc(n.notificationId)
    );
    const [jobSnap, ...notifSnaps] = await tx.getAll(jobRef, ...notifRefs);
    if (!jobSnap.exists) return 'already_processed';
    const data = jobSnap.data() || {};
    const passes = Array.isArray(data.backupPasses) ? (data.backupPasses as JobBackupPass[]) : [];
    if (
      data.status !== 'pending_acceptance' ||
      data.invitedCleanerId !== commit.expectedCurrentCleanerId ||
      passes.length !== commit.expectedPassCount
    ) {
      return 'already_processed';
    }

    tx.update(jobRef, {
      invitedCleanerId: commit.nextCleanerId,
      acceptanceExpiresAt: commit.acceptanceExpiresAt,
      acceptanceExpiresAtTimestamp: Timestamp.fromDate(commit.acceptanceExpiresAtDate),
      backupPasses: [...passes, commit.pass],
      backupCurrentCleanerName: commit.nextCleanerName,
      backupStep: commit.nextStep,
      backupChainExhausted: false,
      updatedAt: FieldValue.serverTimestamp(),
    });

    commit.notifications.forEach((n, idx) => {
      if (notifSnaps[idx]?.exists) return;
      tx.set(notifRefs[idx], {
        ...n.data,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return 'reoffered';
  });
}

/** Read-only lookups for the chain, backed by firebase-admin. */
export class AdminBackupChainLookup implements BackupChainLookup {
  private readonly db: Firestore;

  constructor(db: Firestore) {
    this.db = db;
  }

  async getProperty(propertyId: string): Promise<Property | null> {
    if (!propertyId) return null;
    const snap = await this.db.collection('properties').doc(propertyId).get();
    if (!snap.exists) return null;
    return { id: snap.id, ...(snap.data() as Omit<Property, 'id'>) };
  }

  getPropertyBackupCleaners(propertyId: string): Promise<PropertyBackupCleaners | null> {
    return readPropertyBackupCleanersWithAdmin(this.db, propertyId);
  }

  async getCleanerProfile(cleanerId: string): Promise<CleanerProfile | null> {
    if (!cleanerId) return null;
    const snap = await this.db.collection('cleanerProfiles').doc(cleanerId).get();
    if (!snap.exists) return null;
    return { uid: snap.id, ...(snap.data() as Omit<CleanerProfile, 'uid'>) } as CleanerProfile;
  }

  async listCleanerSlotsForDate(cleanerId: string, scheduledDate: string): Promise<CleanerSlotReservation[]> {
    const snap = await this.db
      .collection('cleanerSlots')
      .where('cleanerId', '==', cleanerId)
      .where('scheduledDate', '==', scheduledDate)
      .limit(120)
      .get();
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CleanerSlotReservation, 'id'>) }) as CleanerSlotReservation);
  }

  async listConfirmedCleanerJobsForDate(cleanerId: string, scheduledDate: string): Promise<Job[]> {
    const snap = await this.db
      .collection('jobs')
      .where('assignedCleanerId', '==', cleanerId)
      .where('scheduledDate', '==', scheduledDate)
      .limit(80)
      .get();
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) }) as Job)
      .filter((j) => j.status === 'hired' || j.status === 'on_the_way' || j.status === 'arrived');
  }
}
