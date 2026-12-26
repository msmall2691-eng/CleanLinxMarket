import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { AdminMarketplaceAdapter } from '../server/marketplaceService.ts';
import { FIELD_LIMITS } from '../src/types/linx.ts';

test('the owner cannot exhaust a cleaner’s proof allowance, including concurrent uploads', async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Use the local Firestore emulator');
  const app = initializeApp({projectId:'demo-linx-photos'},'photo-quota');
  const db = getFirestore(app);
  const jobId = randomUUID();
  const ref = db.collection('jobs').doc(jobId);
  const max = FIELD_LIMITS.jobPhotosMax;
  const store = new AdminMarketplaceAdapter(db);
  const add = (role: string, count: number) => store.commitJobPhotos({jobId, photoDocs:
    Array.from({length:count}, () => ({photoId:randomUUID(),data:{photoRole:role}}))});
  try {
    await ref.set({photoCount:0});
    await add('focus_area', max);
    await assert.rejects(add('focus_area',1),/Maximum/);
    await add('completion_proof',max-1);
    const attempts = await Promise.allSettled([add('completion_proof',1),add('completion_proof',1)]);
    assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1);
    assert.equal((await ref.get()).get('photoCount'),max*2);
    assert.equal((await ref.collection('photos').get()).size,max*2);
  } finally {
    await db.recursiveDelete(ref);
    await deleteApp(app);
  }
});
