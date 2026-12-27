import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAdminDashboardOverview } from '../server/adminOpsService.ts';

test('dashboard separates marketplace demand from active, cancelled and paid work', async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Run with the Firestore emulator');
  const app = initializeApp({ projectId: 'demo-linx-admin' }, 'dashboard-test');
  const db = getFirestore(app);
  try {
    const batch = db.batch();
    const statuses = ['open', 'open', 'pending_acceptance', 'hired', 'paid', 'cancelled'];
    statuses.forEach((status, i) => batch.set(db.doc('jobs/job' + i), { status, postedPrice: 125 }));
    await batch.commit();
    const { counts } = await getAdminDashboardOverview(db);
    assert.equal(counts.activeJobs, 4);
    assert.equal(counts.openJobs, 2);
    assert.equal(counts.pendingJobs, 1);
    assert.equal(counts.completedJobs, 1);
    assert.equal(counts.grossVolumeCents, 12500);
  } finally {
    await deleteApp(app);
  }
});

test('admin totals include accounts, properties, and completed jobs beyond former limits', async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
  const app = initializeApp({ projectId: 'demo-linx-counts' }, 'counts-test');
  const db = getFirestore(app);
  try {
    await Promise.all(['users','properties','jobs'].map(async collection => {
      const batch = db.batch();
      for (let i=0; i<305; i++) {
        const data = collection === 'users' ? {role:'customer'} :
          collection === 'properties' ? {hostId:'owner'} :
          {status:'completed', paymentStatus:'failed', postedPrice:100, agreedPrice:110};
        batch.set(db.doc(collection + '/row' + i), data);
      }
      await batch.commit();
    }));
    const {counts} = await getAdminDashboardOverview(db);
    assert.equal(counts.totalHosts,305);
    assert.equal(counts.totalProperties,305);
    assert.equal(counts.completedJobs,305);
    assert.equal(counts.disputedOrFailedPayments,305);
    assert.equal(counts.grossVolumeCents,305 * 11000);
  } finally { await deleteApp(app); }
});
