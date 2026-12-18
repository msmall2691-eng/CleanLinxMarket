/**
 * Backup cleaners, automatically: chain ordering, decline/expiry re-offers and the
 * host-managed backup list endpoints.
 *
 * Run with:
 *   npx tsx --test tests/backup-cleaners.test.ts
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBackupChain,
  candidateChainIndexes,
  planBackupReoffer,
  type BackupChainLookup,
  type BackupReofferCommit,
  type PropertyBackupCleaners,
} from '../server/backupCleanerService.ts';
import {
  runExpirationSweep,
  type ExpirationNotificationWrite,
  type ExpirationSweepAdapter,
} from '../server/expirationService.ts';
import {
  cleanerDeclineBookingOnBackend,
  savePropertyBackupCleanersOnBackend,
  type MarketplaceAdapter,
} from '../server/marketplaceService.ts';
import { InstantBookingError } from '../server/instantBookingService.ts';
import type {
  CleanerProfile,
  CleanerSlotReservation,
  Job,
  JobBackupPass,
  Property,
  UserAccount,
} from '../src/types/linx.ts';

const NOW = new Date('2026-07-10T10:00:00.000Z');
const HOST = 'host_1';
const SARAH = 'cleaner_sarah';
const JESS = 'cleaner_jess';
const SAM = 'cleaner_sam';

function makeProperty(overrides: Partial<Property> = {}): Property {
  return {
    id: 'prop_1',
    hostId: HOST,
    name: 'Keystone Cottage',
    town: 'Portland, ME',
    streetAddress: '1 Keystone Rd',
    gateCode: '',
    accessNotes: '',
    beds: 2,
    baths: 1,
    sqft: 1100,
    propertyType: 'airbnb_str',
    icalUrl: '',
    icalConnected: false,
    lastSyncedAt: '',
    defaultCleanerId: SARAH,
    defaultCleanerName: 'Sarah Lee',
    defaultPrice: 140,
    ianaTimezone: 'America/New_York',
    ...overrides,
  };
}

function makeCleaner(uid: string, displayName: string, active = true): CleanerProfile {
  const allDay = '7:00 AM - 7:00 PM';
  return {
    uid,
    displayName,
    marketplaceActive: active,
    idVerified: true,
    homeTown: 'Portland, ME',
    serviceTowns: [],
    availability: { sun: allDay, mon: allDay, tue: allDay, wed: allDay, thu: allDay, fri: allDay, sat: allDay },
  } as unknown as CleanerProfile;
}

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job_1',
    hostId: HOST,
    hostName: 'Meg',
    propertyId: 'prop_1',
    propertyName: 'Keystone Cottage',
    town: 'Portland, ME',
    ianaTimezone: 'America/New_York',
    beds: 2,
    baths: 1,
    sqft: 1100,
    cleanType: 'turnover',
    scheduledDate: '2026-07-12',
    timeWindow: '11:00 AM - 3:00 PM',
    urgency: 'standard',
    postedPrice: 140,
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
    invitedCleanerId: SARAH,
    acceptanceExpiresAt: '2026-07-10T09:00:00.000Z',
    onTheWayAt: '',
    arrivedAt: '',
    completedAt: '',
    paidAt: '',
    ...overrides,
  };
}

class FakeWorld implements BackupChainLookup {
  properties = new Map<string, Property>([['prop_1', makeProperty()]]);
  backups = new Map<string, PropertyBackupCleaners>([
    [
      'prop_1',
      {
        propertyId: 'prop_1',
        hostId: HOST,
        cleanerIds: [JESS, SAM],
        cleanerNames: ['Jess Park', 'Sam Ortiz'],
      },
    ],
  ]);
  cleaners = new Map<string, CleanerProfile>([
    [SARAH, makeCleaner(SARAH, 'Sarah Lee')],
    [JESS, makeCleaner(JESS, 'Jess Park')],
    [SAM, makeCleaner(SAM, 'Sam Ortiz')],
  ]);
  jobs = new Map<string, Job>();
  notifications = new Map<string, unknown>();

  async getProperty(id: string) {
    return this.properties.get(id) || null;
  }
  async getPropertyBackupCleaners(id: string) {
    return this.backups.get(id) || null;
  }
  async getCleanerProfile(id: string) {
    return this.cleaners.get(id) || null;
  }
  /** Confirmed jobs per cleaner, keyed by cleaner id, to test busy backups. */
  busyJobs = new Map<string, Job[]>();
  async listCleanerSlotsForDate(_id: string, _date: string): Promise<CleanerSlotReservation[]> {
    return [];
  }
  async listConfirmedCleanerJobsForDate(id: string, date: string): Promise<Job[]> {
    return (this.busyJobs.get(id) || []).filter((j) => j.scheduledDate === date);
  }

  /** Mirrors commitBackupReofferWithAdmin's guard and writes. */
  async commitBackupReoffer(commit: BackupReofferCommit): Promise<'reoffered' | 'already_processed'> {
    const job = this.jobs.get(commit.jobId);
    const passes = job?.backupPasses || [];
    if (
      !job ||
      job.status !== 'pending_acceptance' ||
      job.invitedCleanerId !== commit.expectedCurrentCleanerId ||
      passes.length !== commit.expectedPassCount
    ) {
      return 'already_processed';
    }
    this.jobs.set(job.id, {
      ...job,
      invitedCleanerId: commit.nextCleanerId,
      acceptanceExpiresAt: commit.acceptanceExpiresAt,
      backupPasses: [...passes, commit.pass],
      backupCurrentCleanerName: commit.nextCleanerName,
      backupStep: commit.nextStep,
    });
    for (const n of commit.notifications) this.notifications.set(n.notificationId, n.data);
    return 'reoffered';
  }
}

function expirationAdapterFor(world: FakeWorld): ExpirationSweepAdapter & {
  expiredCalls: { backupPass?: JobBackupPass; notifications: ExpirationNotificationWrite[] }[];
} {
  const expiredCalls: { backupPass?: JobBackupPass; notifications: ExpirationNotificationWrite[] }[] = [];
  return {
    expiredCalls,
    backupChainLookup: world,
    commitBackupReoffer: (c) => world.commitBackupReoffer(c),
    async listPendingAcceptanceJobs() {
      return [...world.jobs.values()].filter((j) => j.status === 'pending_acceptance');
    },
    async listOpenJobsWithActiveOffer() {
      return [];
    },
    async expireDirectRequest(params) {
      const job = world.jobs.get(params.job.id)!;
      world.jobs.set(job.id, {
        ...job,
        status: 'expired',
        expiredAt: params.expiredAt,
        ...(params.backupPass
          ? { backupPasses: [...(job.backupPasses || []), params.backupPass], backupChainExhausted: true }
          : {}),
      });
      expiredCalls.push({ backupPass: params.backupPass, notifications: params.notifications });
      return 'expired';
    },
    async expireOpenJobOffer() {
      return 'already_processed';
    },
  };
}

describe('Backup chain ordering', () => {
  test('preferred cleaner first, backups after, duplicates and blanks dropped', () => {
    const chain = buildBackupChain(SARAH, {
      cleanerIds: [JESS, SARAH, '', SAM, 'extra'],
      cleanerNames: ['Jess', 'Sarah', '', 'Sam', 'Extra'],
    });
    // Only the first two saved backups count; Sarah is not repeated.
    assert.deepEqual(chain.ids, [SARAH, JESS]);
  });

  test('next pick follows the current one and skips anyone who already passed', () => {
    const chainIds = [SARAH, JESS, SAM];
    assert.deepEqual(
      candidateChainIndexes({ chainIds, currentCleanerId: SARAH, passedCleanerIds: [], hostId: HOST }),
      [1, 2]
    );
    assert.deepEqual(
      candidateChainIndexes({ chainIds, currentCleanerId: JESS, passedCleanerIds: [SARAH], hostId: HOST }),
      [2]
    );
    assert.deepEqual(
      candidateChainIndexes({ chainIds, currentCleanerId: SAM, passedCleanerIds: [SARAH, JESS], hostId: HOST }),
      []
    );
    // Someone outside the chain hands the job to the top of the chain.
    assert.deepEqual(
      candidateChainIndexes({ chainIds, currentCleanerId: 'outsider', passedCleanerIds: [], hostId: HOST }),
      [0, 1, 2]
    );
  });
});

describe('planBackupReoffer', () => {
  test('re-offers to the 2nd pick with the same price, date and window and a fresh deadline', async () => {
    const world = new FakeWorld();
    const plan = await planBackupReoffer({
      job: makeJob(),
      passingCleanerId: SARAH,
      passingCleanerName: 'Sarah Lee',
      reason: 'declined',
      now: NOW,
      lookup: world,
    });
    assert.equal(plan.kind, 'reoffer');
    if (plan.kind !== 'reoffer') return;
    assert.equal(plan.commit.nextCleanerId, JESS);
    assert.equal(plan.commit.nextStep, 1);
    assert.equal(plan.commit.pass.reason, 'declined');
    assert.ok(new Date(plan.commit.acceptanceExpiresAt).getTime() > NOW.getTime());
    const cleanerNote = plan.commit.notifications.find((n) => n.data.recipientUid === JESS);
    assert.ok(cleanerNote);
    assert.equal(cleanerNote!.data.type, 'offer_received');
    assert.match(cleanerNote!.data.body, /\$140/);
    const hostNote = plan.commit.notifications.find((n) => n.data.recipientUid === HOST);
    assert.match(hostNote!.data.title, /Sarah passed, offered to Jess/);
    for (const n of plan.commit.notifications) {
      assert.match(n.notificationId, /^[a-zA-Z0-9_-]{1,128}$/);
      assert.ok(n.data.title.length <= 160 && n.data.body.length <= 600);
    }
  });

  test('skips a backup who is no longer active', async () => {
    const world = new FakeWorld();
    world.cleaners.set(JESS, makeCleaner(JESS, 'Jess Park', false));
    const plan = await planBackupReoffer({
      job: makeJob(),
      passingCleanerId: SARAH,
      reason: 'expired',
      now: NOW,
      lookup: world,
    });
    assert.equal(plan.kind, 'reoffer');
    if (plan.kind === 'reoffer') assert.equal(plan.commit.nextCleanerId, SAM);
  });

  test('skips a backup who already has a clean at that time', async () => {
    const world = new FakeWorld();
    world.busyJobs.set(JESS, [
      makeJob({
        id: 'other_job',
        status: 'hired',
        assignedCleanerId: JESS,
        timeWindow: '12:00 PM - 2:00 PM',
      } as Partial<Job>),
    ]);
    const plan = await planBackupReoffer({
      job: makeJob(),
      passingCleanerId: SARAH,
      reason: 'expired',
      now: NOW,
      lookup: world,
    });
    assert.equal(plan.kind, 'reoffer');
    if (plan.kind === 'reoffer') assert.equal(plan.commit.nextCleanerId, SAM);
  });

  test('a profile lookup error is thrown, not treated as a missing backup', async () => {
    const world = new FakeWorld();
    world.getCleanerProfile = async () => {
      throw new Error('firestore unavailable');
    };
    await assert.rejects(
      planBackupReoffer({
        job: makeJob(),
        passingCleanerId: SARAH,
        reason: 'expired',
        now: NOW,
        lookup: world,
      }),
      /firestore unavailable/
    );
  });

  test('no saved backups keeps today\'s behaviour', async () => {
    const world = new FakeWorld();
    world.backups.clear();
    const plan = await planBackupReoffer({
      job: makeJob(),
      passingCleanerId: SARAH,
      reason: 'declined',
      now: NOW,
      lookup: world,
    });
    assert.deepEqual(plan, { kind: 'none', chainConfigured: false, exhausted: false });
  });

  test('backups saved by someone other than the job host are ignored', async () => {
    const world = new FakeWorld();
    world.backups.set('prop_1', { ...world.backups.get('prop_1')!, hostId: 'intruder' });
    const plan = await planBackupReoffer({
      job: makeJob(),
      passingCleanerId: SARAH,
      reason: 'declined',
      now: NOW,
      lookup: world,
    });
    assert.equal(plan.kind, 'none');
  });

  test('a clean whose day has ended is not re-offered', async () => {
    const world = new FakeWorld();
    const plan = await planBackupReoffer({
      job: makeJob({ scheduledDate: '2026-07-09' }),
      passingCleanerId: SARAH,
      reason: 'expired',
      now: NOW,
      lookup: world,
    });
    assert.equal(plan.kind, 'none');
    if (plan.kind === 'none') assert.equal(plan.exhausted, false);
  });

  test('open marketplace jobs never use the chain', async () => {
    const world = new FakeWorld();
    const plan = await planBackupReoffer({
      job: makeJob({ status: 'open', bookingType: 'open_job' }),
      passingCleanerId: SARAH,
      reason: 'declined',
      now: NOW,
      lookup: world,
    });
    assert.equal(plan.kind, 'none');
  });
});

describe('Expiry sweep walks the chain', () => {
  test('1st expires -> 2nd, 2nd expires -> 3rd, 3rd expires -> request expires and host is told', async () => {
    const world = new FakeWorld();
    world.jobs.set('job_1', makeJob());
    const adapter = expirationAdapterFor(world);

    const first = await runExpirationSweep(adapter, {}, NOW);
    assert.equal(first.reofferedToBackups, 1);
    assert.equal(first.expiredDirectRequests, 0);
    let job = world.jobs.get('job_1')!;
    assert.equal(job.status, 'pending_acceptance');
    assert.equal(job.invitedCleanerId, JESS);
    assert.equal(job.backupCurrentCleanerName, 'Jess Park');
    assert.deepEqual(job.backupPasses?.map((p) => [p.cleanerId, p.reason]), [[SARAH, 'expired']]);
    assert.ok(world.notifications.has('notif_backup_job_1_1_passed'));

    // Running again before the fresh deadline changes nothing.
    const idle = await runExpirationSweep(adapter, {}, NOW);
    assert.equal(idle.reofferedToBackups, 0);
    assert.equal(idle.skippedNotYetExpired, 1);

    const later = new Date(new Date(job.acceptanceExpiresAt!).getTime() + 60_000);
    const second = await runExpirationSweep(adapter, {}, later);
    assert.equal(second.reofferedToBackups, 1);
    job = world.jobs.get('job_1')!;
    assert.equal(job.invitedCleanerId, SAM);
    assert.equal(job.backupStep, 2);

    const evenLater = new Date(new Date(job.acceptanceExpiresAt!).getTime() + 60_000);
    const third = await runExpirationSweep(adapter, {}, evenLater);
    assert.equal(third.reofferedToBackups, 0);
    assert.equal(third.expiredDirectRequests, 1);
    job = world.jobs.get('job_1')!;
    assert.equal(job.status, 'expired');
    assert.equal(job.backupChainExhausted, true);
    assert.deepEqual(job.backupPasses?.map((p) => p.cleanerId), [SARAH, JESS, SAM]);
    const hostNote = adapter.expiredCalls[0].notifications.find((n) => n.data.recipientUid === HOST);
    assert.match(hostNote!.data.body, /None of your backup cleaners/);
  });

  test('properties without backups expire exactly as before', async () => {
    const world = new FakeWorld();
    world.backups.clear();
    world.jobs.set('job_1', makeJob());
    const adapter = expirationAdapterFor(world);
    const summary = await runExpirationSweep(adapter, {}, NOW);
    assert.equal(summary.expiredDirectRequests, 1);
    assert.equal(summary.reofferedToBackups, 0);
    assert.equal(adapter.expiredCalls[0].backupPass, undefined);
    assert.doesNotMatch(
      adapter.expiredCalls[0].notifications[0].data.body,
      /backup/i
    );
  });

  test('a lookup failure leaves the request pending for the next sweep', async () => {
    const world = new FakeWorld();
    world.jobs.set('job_1', makeJob());
    world.getPropertyBackupCleaners = async () => {
      throw new Error('firestore unavailable');
    };
    const adapter = expirationAdapterFor(world);
    const summary = await runExpirationSweep(adapter, {}, NOW);
    assert.equal(summary.expiredDirectRequests, 0);
    assert.equal(summary.errors.length, 1);
    assert.equal(world.jobs.get('job_1')!.status, 'pending_acceptance');
  });
});

function marketplaceAdapterFor(
  world: FakeWorld,
  caller: { uid: string; role: UserAccount['role']; name: string }
): MarketplaceAdapter & { declines: { backupPass?: JobBackupPass; body: string }[]; saved: PropertyBackupCleaners[] } {
  const declines: { backupPass?: JobBackupPass; body: string }[] = [];
  const saved: PropertyBackupCleaners[] = [];
  const adapter = {
    declines,
    saved,
    async verifyIdToken() {
      return { uid: caller.uid, email: `${caller.uid}@linx.test`, displayName: caller.name, emailVerified: true };
    },
    async getUserAccount() {
      return { uid: caller.uid, displayName: caller.name, role: caller.role } as UserAccount;
    },
    getProperty: (id: string) => world.getProperty(id),
    getCleanerProfile: (id: string) => world.getCleanerProfile(id),
    listCleanerSlotsForDate: (id: string, date: string) => world.listCleanerSlotsForDate(id, date),
    listConfirmedCleanerJobsForDate: (id: string, date: string) =>
      world.listConfirmedCleanerJobsForDate(id, date),
    getPropertyBackupCleaners: (id: string) => world.getPropertyBackupCleaners(id),
    commitBackupReoffer: (c: BackupReofferCommit) => world.commitBackupReoffer(c),
    async commitPropertyBackupCleaners(doc: Omit<PropertyBackupCleaners, 'updatedAt'>) {
      saved.push(doc);
      world.backups.set(doc.propertyId, doc);
      return doc;
    },
    async getJob(id: string) {
      return world.jobs.get(id) || null;
    },
    async commitCleanerDeclineBooking(params: {
      jobId: string;
      backupPass?: JobBackupPass;
      notification: { data: { body: string } };
    }) {
      const job = world.jobs.get(params.jobId)!;
      world.jobs.set(job.id, { ...job, status: 'cancelled' });
      declines.push({ backupPass: params.backupPass, body: params.notification.data.body });
    },
  };
  return adapter as unknown as MarketplaceAdapter & typeof adapter;
}

describe('Decline walks the chain', () => {
  test('the preferred cleaner declining hands the job to the 1st backup', async () => {
    const world = new FakeWorld();
    world.jobs.set('job_1', makeJob());
    const adapter = marketplaceAdapterFor(world, { uid: SARAH, role: 'cleaner', name: 'Sarah Lee' });
    await cleanerDeclineBookingOnBackend('job_1', undefined, 'tok', adapter, NOW);
    const job = world.jobs.get('job_1')!;
    assert.equal(job.status, 'pending_acceptance');
    assert.equal(job.invitedCleanerId, JESS);
    assert.equal(job.backupPasses?.[0].reason, 'declined');
    assert.equal(adapter.declines.length, 0);
  });

  test('the last backup declining closes the request as today and tells the host', async () => {
    const world = new FakeWorld();
    world.jobs.set(
      'job_1',
      makeJob({
        invitedCleanerId: SAM,
        backupPasses: [
          { cleanerId: SARAH, cleanerName: 'Sarah Lee', reason: 'declined', at: NOW.toISOString() },
          { cleanerId: JESS, cleanerName: 'Jess Park', reason: 'expired', at: NOW.toISOString() },
        ],
      })
    );
    const adapter = marketplaceAdapterFor(world, { uid: SAM, role: 'cleaner', name: 'Sam Ortiz' });
    await cleanerDeclineBookingOnBackend('job_1', undefined, 'tok', adapter, NOW);
    assert.equal(world.jobs.get('job_1')!.status, 'cancelled');
    assert.equal(adapter.declines.length, 1);
    assert.equal(adapter.declines[0].backupPass?.cleanerId, SAM);
    assert.match(adapter.declines[0].body, /None of your backup cleaners/);
  });

  test('a stale decline (someone already moved the job) is rejected, not double-applied', async () => {
    const world = new FakeWorld();
    world.jobs.set('job_1', makeJob());
    const adapter = marketplaceAdapterFor(world, { uid: SARAH, role: 'cleaner', name: 'Sarah Lee' });
    // Simulate a concurrent change between planning and committing.
    const original = world.commitBackupReoffer.bind(world);
    world.commitBackupReoffer = async (c) => {
      world.jobs.set('job_1', { ...world.jobs.get('job_1')!, backupPasses: [c.pass] });
      return original(c);
    };
    await assert.rejects(
      () => cleanerDeclineBookingOnBackend('job_1', undefined, 'tok', adapter, NOW),
      (err: unknown) => err instanceof InstantBookingError && err.statusCode === 409
    );
  });
});

describe('Backup list endpoint rules', () => {
  test('host saves up to two backups; the preferred cleaner is dropped from the list', async () => {
    const world = new FakeWorld();
    const adapter = marketplaceAdapterFor(world, { uid: HOST, role: 'customer', name: 'Meg' });
    const result = await savePropertyBackupCleanersOnBackend(
      'prop_1',
      { cleanerIds: [SARAH, SAM, JESS] },
      'tok',
      adapter
    );
    assert.deepEqual(result.cleanerIds, [SAM, JESS]);
    assert.deepEqual(result.cleanerNames, ['Sam Ortiz', 'Jess Park']);
  });

  test('more than two backups is refused', async () => {
    const world = new FakeWorld();
    world.cleaners.set('c4', makeCleaner('c4', 'Robin'));
    const adapter = marketplaceAdapterFor(world, { uid: HOST, role: 'customer', name: 'Meg' });
    await assert.rejects(
      () => savePropertyBackupCleanersOnBackend('prop_1', { cleanerIds: [JESS, SAM, 'c4'] }, 'tok', adapter),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'TOO_MANY_BACKUPS'
    );
  });

  test('only the property host can save backups', async () => {
    const world = new FakeWorld();
    const adapter = marketplaceAdapterFor(world, { uid: 'someone_else', role: 'customer', name: 'X' });
    await assert.rejects(
      () => savePropertyBackupCleanersOnBackend('prop_1', { cleanerIds: [JESS] }, 'tok', adapter),
      (err: unknown) => err instanceof InstantBookingError && err.statusCode === 403
    );
    assert.equal(adapter.saved.length, 0);
  });

  test('inactive cleaners cannot be saved as backups', async () => {
    const world = new FakeWorld();
    world.cleaners.set(JESS, makeCleaner(JESS, 'Jess Park', false));
    const adapter = marketplaceAdapterFor(world, { uid: HOST, role: 'customer', name: 'Meg' });
    await assert.rejects(
      () => savePropertyBackupCleanersOnBackend('prop_1', { cleanerIds: [JESS] }, 'tok', adapter),
      (err: unknown) => err instanceof InstantBookingError && err.code === 'CLEANER_NOT_AVAILABLE'
    );
  });
});
