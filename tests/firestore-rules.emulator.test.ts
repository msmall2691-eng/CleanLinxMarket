/**
 * LINX Phase 2.5 Live Firestore Security Rules Suite (@firebase/rules-unit-testing)
 *
 * Designed to execute against the real Firestore Emulator:
 *   firebase emulators:exec --only firestore --project linx-marketplace \
 *     "npx tsx --test tests/firestore-rules.emulator.test.ts"
 */
import test, { after, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  setLogLevel,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';

const PROJECT_ID = process.env.FIRESTORE_PROJECT_ID || 'linx-marketplace';
const RULES_PATH = path.join(process.cwd(), 'firestore.rules');

let testEnv: RulesTestEnvironment;

function parseHostPort(hostEnv?: string): { host?: string; port?: number } {
  if (!hostEnv) return { host: '127.0.0.1', port: 8080 };
  const [host, portStr] = hostEnv.split(':');
  const port = Number(portStr);
  return { host: host || '127.0.0.1', port: Number.isFinite(port) ? port : 8080 };
}

before(async () => {
  setLogLevel('error');
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  const { host, port } = parseHostPort(process.env.FIRESTORE_EMULATOR_HOST);
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host,
      port,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.fromMillis(Date.parse('2026-07-10T10:00:00.000Z'));

    await setDoc(doc(db, 'users', 'cust_1'), {
      uid: 'cust_1',
      displayName: 'Alex Customer',
      email: 'cust_1@linx.test',
      role: 'customer',
      activeView: 'host',
      hostType: 'str_host',
      weeklyReminderDay: 'Sunday',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'users', 'cust_2'), {
      uid: 'cust_2',
      displayName: 'Jamie Customer',
      email: 'cust_2@linx.test',
      role: 'customer',
      activeView: 'host',
      hostType: 'residential',
      weeklyReminderDay: 'Monday',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'users', 'cleaner_1'), {
      uid: 'cleaner_1',
      displayName: 'Hana Cleaner',
      email: 'cleaner_1@linx.test',
      role: 'cleaner',
      activeView: 'cleaner',
      hostType: 'str_host',
      weeklyReminderDay: 'Sunday',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'users', 'cleaner_2'), {
      uid: 'cleaner_2',
      displayName: 'Maren Cleaner',
      email: 'cleaner_2@linx.test',
      role: 'cleaner',
      activeView: 'cleaner',
      hostType: 'str_host',
      weeklyReminderDay: 'Sunday',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'users', 'legacy_both'), {
      uid: 'legacy_both',
      displayName: 'Legacy Both',
      email: 'both@linx.test',
      role: 'both',
      activeView: 'host',
      hostType: 'str_host',
      weeklyReminderDay: 'Sunday',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'cleanerProfiles', 'cleaner_1'), {
      uid: 'cleaner_1',
      displayName: 'Hana Cleaner',
      marketplaceActive: true,
      isSoloVerified: true,
      idVerified: true,
      backgroundCheckStatus: 'verified',
      insuranceStatus: 'verified',
    });
    await setDoc(doc(db, 'cleanerProfiles', 'cleaner_archived'), {
      uid: 'cleaner_archived',
      displayName: 'Archived Cleaner',
      marketplaceActive: false,
      isSoloVerified: false,
    });
    await setDoc(doc(db, 'cleanerProfiles', 'cleaner_1', 'private', 'verification'), {
      uid: 'cleaner_1',
      insurancePolicyNumber: 'POL-SECRET-999',
      insuranceCertificateUrl: 'data:application/pdf;base64,AAAA',
      blockedDates: ['2026-07-25'],
    });

    await setDoc(doc(db, 'cleanerSlots', 'cleaner_1__2026-07-15__s20'), {
      slotId: 'cleaner_1__2026-07-15__s20',
      cleanerId: 'cleaner_1',
      hostId: 'cust_1',
      jobId: 'job_hired',
      scheduledDate: '2026-07-15',
      slotBucket: 20,
      hourBucket: 10,
      timeWindow: '10:00 AM - 12:00 PM',
    });

    await setDoc(doc(db, 'properties', 'prop_1'), {
      hostId: 'cust_1',
      name: 'Harbor Loft',
      town: 'Portland, ME',
      streetAddress: '14 Harbor Rd',
      gateCode: '9042#',
      accessNotes: 'Porch keybox',
      beds: 2,
      baths: 1,
      sqft: 1100,
      propertyType: 'airbnb_str',
      icalUrl: '',
      icalConnected: false,
      lastSyncedAt: '',
      defaultCleanerId: '',
      defaultCleanerName: '',
      defaultPrice: 185,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'jobs', 'job_open'), {
      hostId: 'cust_1',
      status: 'open',
      assignedCleanerId: '',
      invitedCleanerId: 'cleaner_2',
      postedPrice: 185,
      agreedPrice: 0,
    });
    await setDoc(doc(db, 'jobs', 'job_open', 'access', 'details'), {
      hostId: 'cust_1',
      streetAddress: '14 Harbor Rd',
      gateCode: '9042#',
      accessNotes: 'Porch keybox',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'jobs', 'job_open', 'photos', 'photo_focus'), {
      jobId: 'job_open',
      hostId: 'cust_1',
      photoRole: 'focus_area',
      roomLabel: 'Kitchen',
    });
    await setDoc(doc(db, 'jobs', 'job_open', 'photos', 'photo_proof'), {
      jobId: 'job_open',
      hostId: 'cust_1',
      photoRole: 'completion_proof',
      roomLabel: 'Kitchen Proof',
    });

    await setDoc(doc(db, 'jobs', 'job_hired'), {
      hostId: 'cust_1',
      status: 'hired',
      assignedCleanerId: 'cleaner_1',
      invitedCleanerId: '',
      postedPrice: 185,
      agreedPrice: 185,
    });
    await setDoc(doc(db, 'jobs', 'job_hired', 'access', 'details'), {
      hostId: 'cust_1',
      streetAddress: '14 Harbor Rd',
      gateCode: '9042#',
      accessNotes: 'Porch keybox',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'jobs', 'job_hired', 'bids', 'job_hired__cleaner_1'), {
      jobId: 'job_hired',
      cleanerId: 'cleaner_1',
      hostId: 'cust_1',
      status: 'accepted',
    });
    await setDoc(doc(db, 'jobs', 'job_hired', 'bids', 'job_hired__cleaner_2'), {
      jobId: 'job_hired',
      cleanerId: 'cleaner_2',
      hostId: 'cust_1',
      status: 'declined',
    });
    await setDoc(doc(db, 'jobs', 'job_hired', 'photos', 'photo_proof'), {
      jobId: 'job_hired',
      hostId: 'cust_1',
      photoRole: 'completion_proof',
      roomLabel: 'Living Room Proof',
    });

    await setDoc(doc(db, 'jobs', 'job_cancelled'), {
      hostId: 'cust_1',
      status: 'cancelled',
      assignedCleanerId: 'cleaner_1',
      invitedCleanerId: '',
    });

    await setDoc(doc(db, 'recurringPlans', 'plan_1'), {
      hostId: 'cust_1',
      active: true,
    });
    await setDoc(doc(db, 'reviews', 'rev_1'), {
      jobId: 'job_hired',
      hostId: 'cust_1',
      cleanerId: 'cleaner_1',
      isPublished: true,
      rating: 5,
    });
    await setDoc(doc(db, 'ledgerEntries', 'led_1'), {
      entryId: 'led_1',
      jobId: 'job_hired',
      hostId: 'cust_1',
      cleanerId: 'cleaner_1',
      cleanerNetCents: 16650,
    });
    await setDoc(doc(db, 'notifications', 'notif_1'), {
      notificationId: 'notif_1',
      recipientUid: 'cleaner_1',
      actorUid: 'cust_1',
      type: 'booking_confirmed',
      jobId: 'job_hired',
      title: 'Booking confirmed',
      body: 'Booked for July 15.',
      read: false,
      createdAt: now,
      updatedAt: now,
    });
  });
});

describe('Phase 2.5 Live Firestore Security Rules (Emulator)', () => {
  test('Unauthenticated reads and writes are denied everywhere', async () => {
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, 'users', 'cust_1')));
    await assertFails(getDoc(doc(anon, 'cleanerProfiles', 'cleaner_1')));
    await assertFails(getDoc(doc(anon, 'jobs', 'job_open')));
    await assertFails(getDoc(doc(anon, 'reviews', 'rev_1')));
    await assertFails(getDoc(doc(anon, 'cleanerSlots', 'cleaner_1__2026-07-15__s20')));
  });

  test('/users/{uid}: owner read & preference update allowed; role immutable & both creation rejected', async () => {
    const cust1 = testEnv.authenticatedContext('cust_1', { email_verified: true }).firestore();
    const legacyBoth = testEnv.authenticatedContext('legacy_both', { email_verified: true }).firestore();
    const newCust = testEnv.authenticatedContext('new_cust', { email_verified: true }).firestore();
    const newBoth = testEnv.authenticatedContext('new_both', { email_verified: true }).firestore();

    await assertSucceeds(getDoc(doc(cust1, 'users', 'cust_1')));
    await assertFails(getDoc(doc(cust1, 'users', 'cust_2')));
    await assertFails(getDocs(collection(cust1, 'users')));

    // Valid new customer signup
    await assertSucceeds(
      setDoc(doc(newCust, 'users', 'new_cust'), {
        uid: 'new_cust',
        displayName: 'New Customer',
        email: 'new@linx.test',
        role: 'customer',
        activeView: 'host',
        hostType: 'residential',
        weeklyReminderDay: 'Sunday',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Reject 'both' signup
    await assertFails(
      setDoc(doc(newBoth, 'users', 'new_both'), {
        uid: 'new_both',
        displayName: 'Bad Both',
        email: 'both2@linx.test',
        role: 'both',
        activeView: 'host',
        hostType: 'str_host',
        weeklyReminderDay: 'Sunday',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Allowed preference update
    await assertSucceeds(
      updateDoc(doc(cust1, 'users', 'cust_1'), {
        displayName: 'Alex Updated',
        updatedAt: serverTimestamp(),
      })
    );

    // Role mutation blocked even for legacy_both (must use /api/accounts/migrate-role)
    await assertFails(
      updateDoc(doc(cust1, 'users', 'cust_1'), {
        role: 'cleaner',
        activeView: 'cleaner',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(legacyBoth, 'users', 'legacy_both'), {
        role: 'customer',
        activeView: 'host',
        updatedAt: serverTimestamp(),
      })
    );
  });

  test('/cleanerProfiles & /private/verification: public directory filtered, private owner-only, all client writes denied', async () => {
    const cust1 = testEnv.authenticatedContext('cust_1', { email_verified: true }).firestore();
    const cleaner1 = testEnv.authenticatedContext('cleaner_1', { email_verified: true }).firestore();
    const cleaner2 = testEnv.authenticatedContext('cleaner_2', { email_verified: true }).firestore();

    await assertSucceeds(getDoc(doc(cust1, 'cleanerProfiles', 'cleaner_1')));
    await assertSucceeds(
      getDocs(query(collection(cust1, 'cleanerProfiles'), where('marketplaceActive', '==', true)))
    );
    await assertFails(
      getDocs(query(collection(cust1, 'cleanerProfiles'), where('marketplaceActive', '==', false)))
    );

    // Client writes to public cleanerProfiles denied
    await assertFails(
      updateDoc(doc(cleaner1, 'cleanerProfiles', 'cleaner_1'), { bio: 'Direct edit' })
    );
    await assertFails(
      setDoc(doc(cleaner2, 'cleanerProfiles', 'cleaner_2'), { uid: 'cleaner_2', displayName: 'X' })
    );

    // Private subcollection: owner read allowed; other users & all client writes denied
    await assertSucceeds(
      getDoc(doc(cleaner1, 'cleanerProfiles', 'cleaner_1', 'private', 'verification'))
    );
    await assertFails(
      getDoc(doc(cust1, 'cleanerProfiles', 'cleaner_1', 'private', 'verification'))
    );
    await assertFails(
      getDoc(doc(cleaner2, 'cleanerProfiles', 'cleaner_1', 'private', 'verification'))
    );
    await assertFails(
      setDoc(doc(cleaner1, 'cleanerProfiles', 'cleaner_1', 'private', 'verification'), {
        uid: 'cleaner_1',
        insurancePolicyNumber: 'TAMPER',
      })
    );
  });

  test('/cleanerSlots: completely locked against direct client reads and writes', async () => {
    const cust1 = testEnv.authenticatedContext('cust_1', { email_verified: true }).firestore();
    const cleaner1 = testEnv.authenticatedContext('cleaner_1', { email_verified: true }).firestore();

    await assertFails(getDoc(doc(cust1, 'cleanerSlots', 'cleaner_1__2026-07-15__s20')));
    await assertFails(getDoc(doc(cleaner1, 'cleanerSlots', 'cleaner_1__2026-07-15__s20')));
    await assertFails(
      setDoc(doc(cust1, 'cleanerSlots', 'cleaner_1__2026-07-15__s22'), {
        cleanerId: 'cleaner_1',
        hostId: 'cust_1',
      })
    );
    await assertFails(deleteDoc(doc(cleaner1, 'cleanerSlots', 'cleaner_1__2026-07-15__s20')));
  });

  test('/jobs, /access, /bids, /photos, /messages enforce strict Phase 2.5 boundaries', async () => {
    const cust1 = testEnv.authenticatedContext('cust_1', { email_verified: true }).firestore();
    const cust2 = testEnv.authenticatedContext('cust_2', { email_verified: true }).firestore();
    const cleaner1 = testEnv.authenticatedContext('cleaner_1', { email_verified: true }).firestore();
    const cleaner2 = testEnv.authenticatedContext('cleaner_2', { email_verified: true }).firestore();

    // Jobs: client writes blocked; open read allowed; private hired job blocked for third party
    await assertSucceeds(getDoc(doc(cleaner2, 'jobs', 'job_open')));
    await assertFails(getDoc(doc(cust2, 'jobs', 'job_hired')));
    await assertFails(updateDoc(doc(cust1, 'jobs', 'job_hired'), { status: 'paid' }));
    await assertFails(setDoc(doc(cust1, 'jobs', 'job_new'), { hostId: 'cust_1', status: 'open' }));

    // Access: locked on open job for cleaners; unlocked on hired ONLY for assigned cleaner_1 & host cust_1
    await assertSucceeds(getDoc(doc(cust1, 'jobs', 'job_open', 'access', 'details')));
    await assertFails(getDoc(doc(cleaner2, 'jobs', 'job_open', 'access', 'details')));
    await assertSucceeds(getDoc(doc(cleaner1, 'jobs', 'job_hired', 'access', 'details')));
    await assertFails(getDoc(doc(cleaner2, 'jobs', 'job_hired', 'access', 'details')));
    await assertFails(getDoc(doc(cleaner1, 'jobs', 'job_cancelled', 'access', 'details')));

    // Bids: scoped reads & zero direct client writes
    await assertSucceeds(getDoc(doc(cleaner1, 'jobs', 'job_hired', 'bids', 'job_hired__cleaner_1')));
    await assertFails(getDoc(doc(cleaner2, 'jobs', 'job_hired', 'bids', 'job_hired__cleaner_1')));
    await assertSucceeds(getDoc(doc(cust1, 'jobs', 'job_hired', 'bids', 'job_hired__cleaner_2')));
    await assertFails(
      setDoc(doc(cleaner2, 'jobs', 'job_open', 'bids', 'job_open__cleaner_2'), {
        cleanerId: 'cleaner_2',
        hostId: 'cust_1',
      })
    );

    // Photos: focus_area vs completion_proof separation & zero client writes.
    // Cleaner accounts may preview room photos on open jobs; other customers never can.
    await assertSucceeds(
      getDocs(
        query(collection(cleaner1, 'jobs', 'job_open', 'photos'), where('photoRole', '==', 'focus_area'))
      )
    );
    await assertSucceeds(getDoc(doc(cleaner2, 'jobs', 'job_open', 'photos', 'photo_focus')));
    await assertFails(getDoc(doc(cust2, 'jobs', 'job_open', 'photos', 'photo_focus')));
    await assertFails(
      getDocs(
        query(collection(cust2, 'jobs', 'job_open', 'photos'), where('photoRole', '==', 'focus_area'))
      )
    );
    await assertFails(getDoc(doc(cleaner2, 'jobs', 'job_hired', 'photos', 'photo_proof')));
    await assertFails(getDoc(doc(cleaner1, 'jobs', 'job_open', 'photos', 'photo_proof')));
    await assertSucceeds(getDoc(doc(cleaner1, 'jobs', 'job_hired', 'photos', 'photo_proof')));
    await assertFails(
      setDoc(doc(cust1, 'jobs', 'job_open', 'photos', 'photo_hack'), { hostId: 'cust_1' })
    );

    // Messages: participants on active jobs allowed; cancelled/third party denied
    await assertSucceeds(
      setDoc(doc(cleaner1, 'jobs', 'job_hired', 'messages', 'msg_1'), {
        jobId: 'job_hired',
        senderId: 'cleaner_1',
        senderName: 'Hana Cleaner',
        senderRole: 'cleaner',
        text: 'On my way soon!',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(cleaner2, 'jobs', 'job_hired', 'messages', 'msg_2'), {
        jobId: 'job_hired',
        senderId: 'cleaner_2',
        senderName: 'Maren Cleaner',
        senderRole: 'cleaner',
        text: 'Unauthorized',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(cleaner1, 'jobs', 'job_cancelled', 'messages', 'msg_3'), {
        jobId: 'job_cancelled',
        senderId: 'cleaner_1',
        senderName: 'Hana Cleaner',
        senderRole: 'cleaner',
        text: 'Cancelled job message',
        createdAt: serverTimestamp(),
      })
    );
  });

  test('/properties, /recurringPlans, /reviews, /ledgerEntries, /notifications enforce isolation and server-only creation', async () => {
    const cust1 = testEnv.authenticatedContext('cust_1', { email_verified: true }).firestore();
    const cust2 = testEnv.authenticatedContext('cust_2', { email_verified: true }).firestore();
    const cleaner1 = testEnv.authenticatedContext('cleaner_1', { email_verified: true }).firestore();

    await assertSucceeds(getDoc(doc(cust1, 'properties', 'prop_1')));
    await assertFails(getDoc(doc(cust2, 'properties', 'prop_1')));
    await assertFails(getDoc(doc(cleaner1, 'properties', 'prop_1')));

    await assertSucceeds(getDoc(doc(cust1, 'recurringPlans', 'plan_1')));
    await assertFails(getDoc(doc(cust2, 'recurringPlans', 'plan_1')));
    await assertFails(updateDoc(doc(cust1, 'recurringPlans', 'plan_1'), { active: false }));

    await assertSucceeds(getDoc(doc(cust2, 'reviews', 'rev_1')));
    await assertFails(setDoc(doc(cust1, 'reviews', 'rev_fake'), { hostId: 'cust_1', isPublished: true }));

    await assertSucceeds(getDoc(doc(cleaner1, 'ledgerEntries', 'led_1')));
    await assertFails(getDoc(doc(cust2, 'ledgerEntries', 'led_1')));
    await assertFails(updateDoc(doc(cust1, 'ledgerEntries', 'led_1'), { cleanerNetCents: 1 }));

    await assertSucceeds(getDoc(doc(cleaner1, 'notifications', 'notif_1')));
    await assertFails(getDoc(doc(cust1, 'notifications', 'notif_1')));
    await assertSucceeds(
      updateDoc(doc(cleaner1, 'notifications', 'notif_1'), {
        read: true,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(cleaner1, 'notifications', 'notif_1'), {
        title: 'Tampered',
        read: true,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(cust1, 'notifications', 'notif_fake'), {
        notificationId: 'notif_fake',
        recipientUid: 'cleaner_1',
      })
    );
  });
});
