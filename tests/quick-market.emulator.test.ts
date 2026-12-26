import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { AdminMarketplaceAdapter, matchOpenJob, createMarketplaceJobOnBackend, cleanerAcceptBookingOnBackend } from '../server/marketplaceService.ts';
import { fitsWindow } from '../src/lib/leadFit.ts';
import { zipMarket, typicalBedrooms } from '../server/zipMarket.ts';

test('checking availability respects travel time, off days and exact edges', () => {
  const a = {
    dayAvailable: true,
    weeklyHours: '8 AM – 5 PM',
    travelBufferMinutes: 30,
    busyIntervals: [{ slotType: 'appointment', startMinute: 960, endMinute: 990 }],
  };
  assert.equal(fitsWindow('10:30 AM – 3:30 PM', a), true);
  assert.equal(fitsWindow('10:30 AM – 4:00 PM', a), false);
  assert.equal(fitsWindow('10:30 AM – 3:30 PM', { ...a, dayAvailable: false }), false);
  assert.equal(fitsWindow('invalid', a), false);
});

test('regional estimates handle incomplete census data and protect small samples', async (t) => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
  const app = initializeApp({ projectId: 'demo-linx-rate' }, 'rate');
  try {
    const db = getFirestore(app);
    assert.equal(typicalBedrooms({}), '');
    const town = 'Portland, ME';
    const values = {
      B25041002: 2,
      B25041003: 1,
      B25041004: 4,
      B25041005: 3,
      B25041006: 2,
      B25041007: 0,
    };
    assert.equal(typicalBedrooms(values), '2 bedrooms');
    t.mock.method(globalThis, 'fetch', async (url: string) =>
      Response.json(
        url.includes('census')
          ? { release: { name: 'ACS' }, data: { '86000US04101': { B25041: { estimate: values } } } }
          : { places: [{ 'place name': 'Portland', 'state abbreviation': 'ME' }] },
      ),
    );
    const profile = {
      serviceTowns: [town],
      homeTown: town,
      idVerified: true,
      marketplaceActive: true,
    };
    for (const n of [30, 40, 50])
      await db
        .doc('cleanerProfiles/' + n)
        .set({ ...profile, hourlyGuide: n, idVerified: n !== 50 });
    assert.equal((await zipMarket(db, '04101')).hourly, null);
    await db.doc('cleanerProfiles/50').update({ idVerified: true });
    assert.deepEqual(await zipMarket(db, '04101'), {
      zip: '04101',
      town,
      housing: '2 bedrooms most common · ACS',
      count: 3,
      hourly: 40,
    });
    await assert.rejects(zipMarket(db, '101 Main St'));
  } finally {
    await deleteApp(app);
  }
});

test('only owner can match, pending bids protected, concurrent requests have one winner', async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
  const app = initializeApp({ projectId: 'demo-match-'+Date.now() }, 'match');
  try {
    const db = getFirestore(app),
      adapter = new AdminMarketplaceAdapter(db);
    adapter.verifyIdToken = async (uid) => ({
      uid,
      emailVerified: true,
      email: 'test@example.org',
      displayName: 'Host',
    });
    const town = 'Portland, ME';
    for (const uid of ['owner', 'other'])
      await db.doc('users/' + uid).set({ uid, role: 'customer' });
    await db
      .doc('users/pro')
      .set({
        role: 'cleaner',
        stripeConnectAccountId: 'acct_test',
        stripeConnectChargesEnabled: true,
        stripeConnectPayoutsEnabled: true,
      });
    await db
      .doc('cleanerProfiles/pro')
      .set({
        uid: 'pro',
        idVerified: true,
        marketplaceActive: true,
        homeTown: town,
        availability: { wed: '8 AM – 5 PM' },
      });
    const result=await createMarketplaceJobOnBackend({
      propertyName:'Test place',streetAddress:'Private street',gateCode:'secret',beds:2,baths:1,sqft:1200,
      town,
      cleanType: 'standard',
      postedPrice: 200,
      scheduledDate: '2030-01-02',
      timeWindow: '10:30 AM – 3:30 PM',
    },'owner',adapter);
    assert.equal(result.status,'open');
    const job=db.collection('jobs').doc(result.jobId);
    assert.equal((await job.get()).get('streetAddress'),undefined);
    const match = (uid = 'owner') => matchOpenJob(db, adapter, uid, job.id, 'pro');
    await assert.rejects(match('other'), /owner/);
    const bid = await job.collection('bids').add({ status: 'pending' });
    await assert.rejects(match(), /applications/);
    await bid.delete();
    const results = await Promise.allSettled([match(), match()]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((await job.get()).get('status'), 'pending_acceptance');
    assert.equal((await db.collection('notifications').where('jobId', '==', job.id).get()).size, 1);
    const accepted=await cleanerAcceptBookingOnBackend(job.id,undefined,'pro',adapter);
    assert.equal(accepted.status,'hired');
    assert.equal(accepted.agreedPrice,200);
    assert.equal((await job.get()).get('assignedCleanerId'),'pro');
  } finally {
    await deleteApp(app);
  }
});
