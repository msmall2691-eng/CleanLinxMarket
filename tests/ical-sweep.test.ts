import test from 'node:test';
import assert from 'node:assert/strict';
import type { Firestore } from 'firebase-admin/firestore';
import {
  buildIcalImportMarkerId,
  buildIcalTurnoverJobPayload,
  runScheduledIcalSyncSweep,
  selectNewIcalCheckouts,
} from '../server/icalSyncService.ts';
import type { MarketplaceAdapter } from '../server/marketplaceService.ts';
import { todayIsoDate } from '../src/lib/ical.ts';
import type { ParsedTurnoverEvent, Property, UserAccount } from '../src/types/linx.ts';

function makeEvent(uid: string, checkoutDate: string, sameDayFlip = false): ParsedTurnoverEvent {
  return {
    uid,
    summary: 'Reserved',
    checkoutDate,
    sameDayFlip,
    timeWindow: sameDayFlip ? '10:30 AM – 3:30 PM' : '11:00 AM – 4:00 PM',
    note: 'Guest checks out 10:00 AM',
  };
}

const property: Property = {
  id: 'prop_1',
  hostId: 'host_1',
  name: 'Lakeside Cabin',
  town: 'Camden, ME',
  streetAddress: '12 Harbor Rd',
  gateCode: '4321',
  accessNotes: 'Key under mat',
  beds: 3,
  baths: 2,
  sqft: 1500,
  propertyType: 'airbnb_str',
  icalUrl: 'https://www.airbnb.com/calendar/ical/123.ics?s=abc',
  icalConnected: true,
  lastSyncedAt: '',
  defaultCleanerId: '',
  defaultCleanerName: '',
  defaultPrice: 185,
};

test('selectNewIcalCheckouts skips past, far-future, duplicated and already-imported checkouts', () => {
  const today = todayIsoDate(0);
  const events = [
    makeEvent('past', todayIsoDate(-1)),
    makeEvent('soon', todayIsoDate(3)),
    makeEvent('soon', todayIsoDate(3)),
    makeEvent('known-uid', todayIsoDate(5)),
    makeEvent('manual-date', todayIsoDate(7)),
    makeEvent('beyond', todayIsoDate(61)),
  ];
  const existing = [
    { externalBookingUid: 'known-uid', scheduledDate: todayIsoDate(5), cleanType: 'turnover' as const },
    { externalBookingUid: undefined, scheduledDate: todayIsoDate(7), cleanType: 'turnover' as const },
  ];
  const fresh = selectNewIcalCheckouts(events, existing, today);
  assert.deepEqual(fresh.map((e) => e.uid), ['soon']);
});

test('buildIcalTurnoverJobPayload mirrors the manual import shape and the property defaults', () => {
  const payload = buildIcalTurnoverJobPayload(property, makeEvent('u1', '2030-05-10', true));
  assert.equal(payload.propertyId, 'prop_1');
  assert.equal(payload.cleanType, 'turnover');
  assert.equal(payload.source, 'airbnb_ical');
  assert.equal(payload.feedChannel, 'airbnb');
  assert.equal(payload.postedPrice, 185);
  assert.equal(payload.urgency, 'same_day');
  assert.equal(payload.timeWindow, '10:30 AM – 3:30 PM');
  assert.equal(payload.externalBookingUid, 'u1');
  assert.equal(payload.gateCode, '4321');
  assert.equal(payload.streetAddress, '12 Harbor Rd');

  const vrbo = buildIcalTurnoverJobPayload(
    { ...property, icalUrl: 'https://www.vrbo.com/icalendar/abc.ics', defaultPrice: 0 },
    makeEvent('u2', '2030-05-12')
  );
  assert.equal(vrbo.feedChannel, 'vrbo');
  assert.equal(vrbo.postedPrice, 200, 'falls back to a sane turnover rate when none is set');
  assert.equal(vrbo.urgency, 'standard');
});

test('buildIcalImportMarkerId is deterministic and Firestore-id safe', () => {
  const id = buildIcalImportMarkerId('prop_1', 'abc@airbnb.com/evt 9');
  assert.equal(id, buildIcalImportMarkerId('prop_1', 'abc@airbnb.com/evt 9'));
  assert.match(id, /^[A-Za-z0-9_-]+$/);
  assert.ok(id.length <= 128);
});

// ---------------------------------------------------------------------------
// Minimal in-memory Firestore covering only the calls the sweep makes.
// ---------------------------------------------------------------------------
class FakeDoc {
  constructor(
    public readonly id: string,
    private readonly store: Map<string, Record<string, unknown>>
  ) {}
  async get() { return this; }
  get ref() {
    return this;
  }
  get exists() {
    return this.store.has(this.id);
  }
  data() {
    return this.store.get(this.id);
  }
  async create(data: Record<string, unknown>) {
    if (this.store.has(this.id)) {
      const err = new Error('6 ALREADY_EXISTS: Document already exists') as Error & { code: number };
      err.code = 6;
      throw err;
    }
    this.store.set(this.id, { ...data });
  }
  async update(patch: Record<string, unknown>) {
    this.store.set(this.id, { ...(this.store.get(this.id) || {}), ...patch });
  }
  async delete() {
    this.store.delete(this.id);
  }
}

class FakeQuery {
  private readonly filters: { field: string; op: string; value: unknown }[] = [];
  constructor(private readonly store: Map<string, Record<string, unknown>>) {}
  where(field: string, op: string, value: unknown) {
    this.filters.push({ field, op, value });
    return this;
  }
  limit() {
    return this;
  }
  async get() {
    const docs = Array.from(this.store.entries())
      .filter(([, data]) =>
        this.filters.every((f) => {
          const actual = data[f.field];
          if (f.op === '==') return actual === f.value;
          if (f.op === '>=') return String(actual) >= String(f.value);
          throw new Error(`unsupported op ${f.op}`);
        })
      )
      .map(([id]) => new FakeDoc(id, this.store));
    return { docs, size: docs.length };
  }
}

class FakeFirestore {
  readonly collections = new Map<string, Map<string, Record<string, unknown>>>();
  collection(name: string) {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    const store = this.collections.get(name)!;
    return {
      doc: (id: string) => new FakeDoc(id, store),
      where: (field: string, op: string, value: unknown) =>
        new FakeQuery(store).where(field, op, value),
    };
  }
}

function seedDoc(prop: Property): Record<string, unknown> {
  const { id: _id, ...rest } = prop;
  return rest;
}

const hostAccount: UserAccount = {
  uid: 'host_1',
  displayName: 'Host One',
  email: 'host@example.com',
  role: 'customer',
  activeView: 'host',
  hostType: 'str_host',
  weeklyReminderDay: 'Sunday',
} as UserAccount;

function makeAdapter(db: FakeFirestore, propertyDoc: Property): MarketplaceAdapter {
  const jobs = db.collection('jobs');
  return {
    verifyIdToken: async () => {
      throw new Error('sweep must not verify id tokens');
    },
    getUserAccount: async (uid: string) => (uid === 'host_1' ? hostAccount : null),
    getProperty: async (id: string) => (id === propertyDoc.id ? propertyDoc : null),
    getCleanerProfile: async () => null,
    getCleanerPrivateVerification: async () => null,
    listCleanerSlotsForDate: async () => [],
    listConfirmedCleanerJobsForDate: async () => [],
    getJob: async () => null,
    getJobBid: async () => null,
    listJobBids: async () => [],
    getRecurringPlan: async () => null,
    commitCreateMarketplaceJob: async ({ jobId, jobDoc }: { jobId: string; jobDoc: Record<string, unknown> }) => {
      await jobs.doc(jobId).create(jobDoc);
    },
  } as unknown as MarketplaceAdapter;
}

function icsFor(events: { uid: string; checkout: string }[]): string {
  const lines = ['BEGIN:VCALENDAR'];
  for (const ev of events) {
    const [y, m, d] = ev.checkout.split('-');
    const start = `${y}${m}${String(Number(d) - 2).padStart(2, '0')}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${ev.uid}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${y}${m}${d}`,
      'SUMMARY:Reserved',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

test('runScheduledIcalSyncSweep creates one turnover job per new checkout and never duplicates', async () => {
  const db = new FakeFirestore();
  await db.collection('properties').doc('prop_1').create(seedDoc(property));
  const adapter = makeAdapter(db, property);
  const checkoutA = todayIsoDate(4);
  const checkoutB = todayIsoDate(9);
  const created: string[] = [];
  const feed = icsFor([
    { uid: 'evt-a', checkout: checkoutA },
    { uid: 'evt-b', checkout: checkoutB },
  ]);

  const first = await runScheduledIcalSyncSweep(db as unknown as Firestore, {
    adapter,
    fetchIcal: async () => feed,
    onJobCreated: (r) => created.push(r.jobId),
  });
  assert.equal(first.scannedProperties, 1);
  assert.equal(first.syncedProperties, 1);
  assert.equal(first.jobsCreated, 2);
  assert.equal(first.jobsFailed, 0);
  assert.equal(created.length, 2);

  const jobs = db.collections.get('jobs')!;
  assert.equal(jobs.size, 2);
  const jobDocs = Array.from(jobs.values());
  assert.deepEqual(
    jobDocs.map((j) => j.externalBookingUid).sort(),
    ['evt-a', 'evt-b']
  );
  for (const job of jobDocs) {
    assert.equal(job.hostId, 'host_1');
    assert.equal(job.propertyId, 'prop_1');
    assert.equal(job.cleanType, 'turnover');
    assert.equal(job.status, 'open');
    assert.equal(job.source, 'airbnb_ical');
    assert.equal(job.postedPrice, 185);
    assert.equal('gateCode' in job, false, 'access details must stay out of the job document');
  }
  assert.ok(db.collections.get('properties')!.get('prop_1')!.lastSyncedAt);

  // Same feed again (plus a new checkout): only the new one is posted.
  const checkoutC = todayIsoDate(12);
  const second = await runScheduledIcalSyncSweep(db as unknown as Firestore, {
    adapter,
    fetchIcal: async () =>
      icsFor([
        { uid: 'evt-a', checkout: checkoutA },
        { uid: 'evt-b', checkout: checkoutB },
        { uid: 'evt-c', checkout: checkoutC },
      ]),
  });
  assert.equal(second.jobsCreated, 1);
  assert.equal(jobs.size, 3);

  // Even if the job query misses (e.g. host cancelled it), the marker blocks a re-import.
  jobs.clear();
  const third = await runScheduledIcalSyncSweep(db as unknown as Firestore, {
    adapter,
    fetchIcal: async () => feed,
  });
  assert.equal(third.jobsCreated, 0);
  assert.equal(third.jobsSkippedExisting, 2);
  assert.equal(jobs.size, 0);
});

test('runScheduledIcalSyncSweep without an adapter only refreshes sync timestamps', async () => {
  const db = new FakeFirestore();
  await db.collection('properties').doc('prop_1').create(seedDoc(property));
  const summary = await runScheduledIcalSyncSweep(db as unknown as Firestore, {
    fetchIcal: async () => icsFor([{ uid: 'evt-a', checkout: todayIsoDate(2) }]),
  });
  assert.equal(summary.upcomingEventsFound, 1);
  assert.equal(summary.jobsCreated, 0);
  assert.equal(db.collections.has('jobs'), false);
});

test('runScheduledIcalSyncSweep falls back to an open job when the preferred cleaner is unavailable', async () => {
  const db = new FakeFirestore();
  const withCleaner = { ...property, defaultCleanerId: 'cleaner_gone', defaultCleanerName: 'Gone' };
  await db.collection('properties').doc('prop_1').create(seedDoc(withCleaner));
  const summary = await runScheduledIcalSyncSweep(db as unknown as Firestore, {
    adapter: makeAdapter(db, withCleaner),
    fetchIcal: async () => icsFor([{ uid: 'evt-a', checkout: todayIsoDate(2) }]),
  });
  assert.equal(summary.jobsCreated, 1);
  const job = Array.from(db.collections.get('jobs')!.values())[0];
  assert.equal(job.status, 'open');
  assert.equal(job.invitedCleanerId, '');
  const marker = Array.from(db.collections.get('icalImports')!.values())[0];
  assert.equal(marker.invitedCleanerSkipped, true);
});

test('runScheduledIcalSyncSweep never creates turnover jobs for a residential home', async () => {
  const db = new FakeFirestore();
  const home: Property = { ...property, id: 'prop_home', propertyType: 'residential' };
  await db.collection('properties').doc('prop_home').create(seedDoc(home));
  const adapter = makeAdapter(db, home);
  const feed = icsFor([{ uid: 'evt-home', checkout: todayIsoDate(4) }]);

  const summary = await runScheduledIcalSyncSweep(db as unknown as Firestore, {
    adapter,
    fetchIcal: async () => feed,
  });
  assert.equal(summary.scannedProperties, 1);
  assert.equal(summary.syncedProperties, 0);
  assert.equal(summary.jobsCreated, 0);
});

test('saved turnover preferences apply to future checkouts', () => {
  const payload = buildIcalTurnoverJobPayload({...property, defaultPrice:150},makeEvent('future','2030-05-12',true),{
    defaultTimeWindow:'10:00 AM – 2:00 PM',sameDayBonus:40,allowBids:false
  });
  assert.equal(payload.timeWindow,'10:00 AM – 2:00 PM');
  assert.equal(payload.postedPrice,190);
  assert.equal(payload.allowBids,false);
});
