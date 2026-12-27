import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  listActiveSchedule,
  listAdminFollowUps,
  updateAdminFollowUps,
} from '../server/adminFollowUps.ts';

test('staff changes are gated, atomic, audited and independent from the job calendar', async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Run with the Firestore emulator');
  const app = initializeApp({ projectId: 'demo-linx-reminders' }, 'staff-test');
  const db = getFirestore(app);
  const admin = {
    uid: 'admin',
    displayName: 'Staff',
    email: 'msmall2691@gmail.com',
    emailVerified: true,
    isAdmin: true,
  };
  const ids = [randomUUID(), randomUUID()];
  const target = { scheduledDate: '2031-04-01', paymentStatus: 'captured', status: 'hired' };
  const change = {
    queue: 'disputes',
    due: '2099-01-01',
    targets: ids.map((id) => ({ id, version: null })),
  };
  try {
    await assert.rejects(
      listAdminFollowUps(db, { ...admin, isAdmin: false, emailVerified: false }),
      /administrator/,
    );
    await assert.rejects(
      updateAdminFollowUps(db, { ...admin, emailVerified: false }, change),
      /administrator/,
    );
    await db.doc('jobs/' + ids[0]).set(target);
    await assert.rejects(updateAdminFollowUps(db, admin, change), /no longer available/);
    await db.doc('jobs/' + ids[1]).set(target);
    const records = await updateAdminFollowUps(db, admin, change);
    assert.equal(records.length, 2);
    const targets = records.map(({ id, version }) => ({ id, version }));
    const due = '2099-01-03';
    const [revised] = await updateAdminFollowUps(db, admin, {
      ...change,
      due,
      targets: [targets[1]],
    });
    await assert.rejects(
      updateAdminFollowUps(db, admin, { ...change, due: null, targets }),
      /Another admin/,
    );
    const schedule = await listAdminFollowUps(db, admin);
    assert.equal(schedule.items.find((r) => r.id === ids[0])?.due, change.due);
    assert.equal(schedule.items.find((r) => r.id === ids[1])?.due, due);
    await updateAdminFollowUps(db, admin, {
      ...change,
      due: null,
      targets: [targets[0], { id: ids[1], version: revised.version }],
    });
    assert.equal(
      (await db.collection('adminAuditLogs').where('targetId', 'in', ids).get()).size,
      5,
    );
    assert.deepEqual((await db.doc('jobs/' + ids[0]).get()).data(), target);
  } finally {
    await deleteApp(app);
  }
});

test('active schedule contains safe fields only and only accepts reminders on active jobs', async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Run with the Firestore emulator');
  const app = initializeApp({ projectId: 'demo-linx-active' }, 'active-schedule-test');
  const db = getFirestore(app);
  const admin = {
    uid: 'admin',
    displayName: 'Staff',
    email: 'msmall2691@gmail.com',
    emailVerified: true,
    isAdmin: true,
  };
  const id = randomUUID();
  const other = randomUUID();
  const targets = [
    { id, version: null },
    { id: other, version: null },
  ];
  const change = { queue: 'active', due: '2099-04-01', targets };
  const first = db.doc('jobs/' + id);
  const second = db.doc('jobs/' + other);
  const sample = { scheduledDate: '2031-04-01', cleanType: 'turnover', status: 'open' };
  try {
    await assert.rejects(
      listActiveSchedule(db, { ...admin, isAdmin: false, emailVerified: false }),
      /administrator/,
    );
    await first.set({
      ...sample,
      propertyName: 'Private',
      timeWindow: 'Door code',
      notes: 'Private',
      hostId: 'Host',
      paymentStatus: 'captured',
    });
    await second.set({ ...sample, status: 'completed' });
    const result = await listActiveSchedule(db, admin);
    assert.deepEqual(
      result.items.find((item) => item.id === id),
      { id, ...sample },
    );
    assert.ok(!result.items.some((item) => item.id === other));
    await assert.rejects(updateAdminFollowUps(db, admin, change), /active schedule/);
    await second.update({ status: 'hired', scheduledDate: 'free text', cleanType: 'Private' });
    const updated = await listActiveSchedule(db, admin);
    assert.deepEqual(
      updated.items.find((item) => item.id === other),
      { id: other, status: 'hired', scheduledDate: null, cleanType: null },
    );
    const saved = await updateAdminFollowUps(db, admin, change);
    assert.equal(saved.length, 2);
    assert.equal((await first.get()).data()?.scheduledDate, sample.scheduledDate);
    await second.update({ status: 'cancelled' });
    await updateAdminFollowUps(db, admin, {
      ...change,
      due: null,
      targets: saved.map(({ id, version }) => ({ id, version })),
    });
  } finally {
    await Promise.all([first.delete(), second.delete()]);
    await deleteApp(app);
  }
});
