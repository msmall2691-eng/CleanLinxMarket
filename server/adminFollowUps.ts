import { randomUUID } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  activeStatuses,
  activeLimit,
  type ActiveSchedule,
  type ActiveScheduleJob,
  followUpKey,
  followUpLimit,
  queueNames,
  type FollowUp,
  type ScheduleChange,
} from '../src/lib/adminFollowUps.ts';
import { getTodayIsoDateInTimezone, isValidCalendarIsoDate } from '../src/lib/timezone.ts';
import { assertAuthorizedAdmin } from './adminOpsService.ts';
import { InstantBookingError, type VerifiedAuthIdentity } from './instantBookingService.ts';

import { CLEAN_TYPE_LABELS } from '../src/types/linx.ts';

const sources = {
  active: 'jobs',
  users: 'users',
  verifications: 'cleanerProfiles',
  disputes: 'jobs',
};
const collection = 'adminFollowUps';
const listLimit = 750;

export function validateScheduleChange(
  value: unknown,
  today = getTodayIsoDateInTimezone(),
): ScheduleChange {
  const invalid = (message: string): never => {
    throw new InstantBookingError(400, 'INVALID_FOLLOW_UP', message);
  };
  if (!value || typeof value !== 'object') return invalid('Choose an admin queue.');
  const { queue, due, targets } = value as ScheduleChange;
  if (typeof queue !== 'string' || !Object.hasOwn(sources, queue))
    return invalid('Choose an admin queue.');
  if (
    due !== null &&
    (typeof due !== 'string' || due.length !== 10 || !isValidCalendarIsoDate(due) || due < today)
  ) {
    return invalid('Choose today or a later date in Eastern time.');
  }
  if (!Array.isArray(targets) || targets.length < 1 || targets.length > followUpLimit) {
    return invalid('Select up to ' + followUpLimit + ' records.');
  }
  const seen = new Set<string>();
  for (const row of targets) {
    if (
      !row ||
      typeof row.id !== 'string' ||
      !/^[A-Za-z0-9_-]{1,200}$/.test(row.id) ||
      seen.has(row.id) ||
      (row.version !== null &&
        (typeof row.version !== 'string' || !/^[a-f0-9-]{36}$/.test(row.version))) ||
      (due === null && row.version === null)
    ) {
      return invalid('Select valid records with current follow-up details.');
    }
    seen.add(row.id);
  }
  return { queue, due, targets };
}

// This is a deliberately narrow projection. Property names, calendar text, access
// details, people and payment fields must never be loaded into the schedule.
export async function listActiveSchedule(
  db: Firestore,
  admin: VerifiedAuthIdentity,
): Promise<ActiveSchedule> {
  assertAuthorizedAdmin(admin);
  const result = await db
    .collection('jobs')
    .where('status', 'in', [...activeStatuses])
    .select('status', 'cleanType', 'scheduledDate')
    .limit(activeLimit + 1)
    .get();
  const items = result.docs.slice(0, activeLimit).map((doc) => {
    const { status, cleanType, scheduledDate } = doc.data() as ActiveScheduleJob;
    return {
      id: doc.id,
      status,
      cleanType:
        typeof cleanType === 'string' && Object.hasOwn(CLEAN_TYPE_LABELS, cleanType)
          ? cleanType
          : null,
      scheduledDate:
        typeof scheduledDate === 'string' &&
        scheduledDate.length === 10 &&
        isValidCalendarIsoDate(scheduledDate)
          ? scheduledDate
          : null,
    };
  });
  items.sort((a, b) => (a.scheduledDate || '').localeCompare(b.scheduledDate || ''));
  return { items, truncated: result.size > activeLimit };
}

export async function listAdminFollowUps(db: Firestore, admin: VerifiedAuthIdentity) {
  assertAuthorizedAdmin(admin);
  const result = await db
    .collection(collection)
    .orderBy('due')
    .limit(listLimit + 1)
    .get();
  return {
    truncated: result.size > listLimit,
    items: result.docs.slice(0, listLimit).map((doc) => {
      const { queue, id, due, version } = doc.data() as FollowUp;
      return { queue, id, due, version };
    }),
  };
}

// A staff reminder is independent of the actual booking, payout and calendar.
// A stale row rejects the entire selection, including its audit log writes.
export async function updateAdminFollowUps(
  db: Firestore,
  admin: VerifiedAuthIdentity,
  body: unknown,
) {
  assertAuthorizedAdmin(admin);
  const { queue, due, targets } = validateScheduleChange(body);
  const refs = targets.map(({ id }) => db.collection(collection).doc(followUpKey(queue, id)));
  return db.runTransaction(async (tx) => {
    const existing = await tx.getAll(...refs);
    if (due !== null) {
      const source = await tx.getAll(
        ...targets.map(({ id }) => db.collection(sources[queue]).doc(id)),
      );
      if (queue === 'active' && source.some((d) => !activeStatuses.includes(d.get('status')))) {
        throw new InstantBookingError(
          409,
          'JOB_NOT_ACTIVE',
          'A cleaning left the active schedule. Refresh before scheduling.',
        );
      }
      if (source.some((d) => !d.exists)) {
        throw new InstantBookingError(
          409,
          'FOLLOW_UP_TARGET_GONE',
          'A record is no longer available. Refresh before scheduling.',
        );
      }
    }
    return targets.map(({ id, version }, index) => {
      const previous = existing[index].data();
      if ((previous?.version ?? null) !== version) {
        throw new InstantBookingError(
          409,
          'FOLLOW_UP_CHANGED',
          'Another admin updated a reminder. Refresh and review your selection.',
        );
      }
      const ref = refs[index];
      const next = { id, queue, due, version: randomUUID() };
      if (due === null) tx.delete(ref);
      else tx.set(ref, next);
      const audit = db.collection('adminAuditLogs').doc();
      tx.create(audit, {
        logId: audit.id,
        adminUid: admin.uid,
        adminEmail: admin.email || '',
        action: due ? 'follow_up_scheduled' : 'follow_up_completed',
        targetId: id,
        targetCollection: sources[queue],
        note:
          queueNames[queue] + ' · ' + (previous?.due || 'Unscheduled') + ' → ' + (due || 'Done'),
        createdAt: FieldValue.serverTimestamp(),
      });
      return next;
    });
  });
}
