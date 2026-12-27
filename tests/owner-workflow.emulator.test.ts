import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { updateWorkflow, profileRef } from '../server/ownerWorkflow.ts';
import { sendCleanerWorkAlert } from '../server/cleanerAlerts.ts';

test('private owner draft, published job and saved schedule settings', async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
  const app = initializeApp({ projectId: 'demo-linx-workflow' }, 'owner-test');
  const db = getFirestore(app);
  try {
    const profile = profileRef(db,'owner');
    const draft = { propertyId:'house', propertyName:'Harbor', scheduledDate:'' };
    const job = db.doc('jobs/published');
    await job.delete();
    await profile.delete();
    assert.equal(await updateWorkflow(db,'owner',{action:'draft',data:draft}),true);
    assert.deepEqual(JSON.parse((await profile.get()).get('draft')),draft);
    assert.equal((await profile.get()).get('state'),'Draft');
    for (const hostType of ['residential','str_host']) {
      await updateWorkflow(db,'owner',{action:'draft',hostType,data:{hostType}});
    }
    await updateWorkflow(db,'owner',{action:'discard',hostType:'residential'});
    const scoped = (await profile.get()).get('drafts');
    assert.equal(scoped.residential, null);
    assert.deepEqual(JSON.parse(scoped.str_host),{hostType:'str_host'});
    assert.equal((await job.get()).exists,false);
    assert.equal((await profileRef(db,'other').get()).exists,false);
    await db.doc('properties/house').set({hostId:'owner',propertyType:'airbnb_str'});
    const sync = {action:'sync',icalUrl:'https://example.com/test.ics',icalConnected:true,turnoverRate:170,
      preferredCleanerId:'', preferredCleanerName:'',propertyId:'house',sameDayBonus:45,allowBids:false,defaultTimeWindow:'10:00 AM – 2:00 PM'};
    assert.equal(await updateWorkflow(db,'other',sync),false);
    assert.equal(await updateWorkflow(db,'owner',sync),true);
    assert.equal((await db.doc('properties/house').get()).get('defaultPrice'),170);
    await job.set({hostId:'owner',propertyId:'house',recurrence:'biweekly'});
    const publish = {action:'published',jobId:'published',fromDraft:true};
    assert.equal(await updateWorkflow(db,'other',publish),false);
    assert.equal(await updateWorkflow(db,'owner',publish),true);
    const state = (await profile.get()).data()!;
    assert.equal(state.state,'Published');
    assert.equal(state.draft,null);
    assert.equal(state.cadences.p_house,'biweekly');
    assert.equal(state.sync.p_house.sameDayBonus,45);
  } finally { await deleteApp(app); }
});

test('assignment emails skip Twilio even when the cleaner opted in to texts', async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
  const app = initializeApp({ projectId: 'demo-linx-delivery' }, 'delivery-test');
  const db = getFirestore(app);
  const original = globalThis.fetch;
  const settings = {RESEND_API_KEY:'test',TWILIO_ACCOUNT_SID:'test',TWILIO_AUTH_TOKEN:'test',TWILIO_FROM_NUMBER:'+12075550101'};
  const before = {...process.env};
  try {
    await db.doc('users/pro').set({email:'pro@example.com'});
    await db.doc('users/pro/private/notificationPrefs').set({emailEnabled:true,notifyBookingConfirmed:true,smsOptIn:true,phoneE164:'+12075550102'});
    await db.doc('jobs/request').set({invitedCleanerId:'pro',propertyName:'Harbor',scheduledDate:'2030-08-01',gateCode:'secret-code'});
    const calls: string[] = [];
    Object.assign(process.env, settings);
    globalThis.fetch = async (url, init) => {
      calls.push(String(url));
      assert.ok(!String(init?.body).includes('secret-code'));
      return new Response('{"id":"mock"}',{status:200});
    };
    for (const kind of ['direct_request','instant_booking','offer','backup_request'] as const) {
      await sendCleanerWorkAlert({db,jobId:'request',kind});
    }
    assert.deepEqual(calls,Array(4).fill('https://api.resend.com/emails'));
  } finally {
    globalThis.fetch = original;
    for (const k of Object.keys(settings)) {
      if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k];
    }
    await deleteApp(app);
  }
});
