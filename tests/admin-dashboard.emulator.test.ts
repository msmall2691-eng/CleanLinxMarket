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
