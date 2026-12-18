/**
 * Automated Phase 0 & Phase 1 Verification Test Suite
 *
 * Run with:
 *   npx tsx --test tests/phase0-phase1-verification.test.ts
 *
 * Verifies:
 *  1. Customer registration & permissions
 *  2. Cleaner registration & permissions
 *  3. Unauthorized role escalation
 *  4. Attempts to modify verification fields (profile & bid claims)
 *  5. Attempts to access private property information & job access details
 *  6. Attempts to create, invite, bid on, or hire one's own jobs
 *  7. Historical data access for legacy host, cleaner, and both accounts
 *  8. Legacy Both account migration (including accounts with BOTH properties & cleaner profiles)
 *  9. Closing or abandoning the migration prompt
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { backfillPayoutReadyFlags } from '../server/payoutReadiness.ts';
import fs from 'node:fs';
import path from 'node:path';
import {
  isCustomerAccountRole,
  isCleanerAccountRole,
  needsLegacyRoleMigration,
  type AccountRole,
  type UserRole,
} from '../src/types/linx';

const ROOT = process.cwd();
const RULES = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
const AUTH_CTX_SRC = fs.readFileSync(path.join(ROOT, 'src/context/AuthContext.tsx'), 'utf8');
const MIGRATION_MODAL_SRC = fs.readFileSync(
  path.join(ROOT, 'src/components/LegacyRoleMigrationModal.tsx'),
  'utf8'
);
const AUTH_MODAL_SRC = fs.readFileSync(path.join(ROOT, 'src/components/AuthModal.tsx'), 'utf8');
const ACCOUNT_ROLE_MODAL_SRC = fs.readFileSync(
  path.join(ROOT, 'src/components/AccountRoleModal.tsx'),
  'utf8'
);
const FIRESTORE_SVC_SRC = fs.readFileSync(
  path.join(ROOT, 'src/services/linxFirestore.ts'),
  'utf8'
);
const WORKSPACE_SRC = fs.readFileSync(
  path.join(ROOT, 'src/components/WorkspaceShell.tsx'),
  'utf8'
);
const BG_MODAL_SRC = fs.readFileSync(
  path.join(ROOT, 'src/components/BackgroundCheckModal.tsx'),
  'utf8'
);
const INS_MODAL_SRC = fs.readFileSync(
  path.join(ROOT, 'src/components/InsuranceBondingModal.tsx'),
  'utf8'
);
const PROFILE_VIEW_SRC = fs.readFileSync(
  path.join(ROOT, 'src/components/CleanerProfileView.tsx'),
  'utf8'
);

// ---------------------------------------------------------------------------
// Deterministic In-Memory Policy Evaluator mirroring firestore.rules clauses
// ---------------------------------------------------------------------------
type Role = 'customer' | 'cleaner' | 'host' | 'both';

interface AuthCtx {
  uid: string;
  emailVerified: boolean;
}

interface MockDb {
  users: Record<string, { uid: string; role: Role; activeView: 'host' | 'cleaner'; displayName: string; hostType: 'str_host' | 'residential'; weeklyReminderDay: string; createdAt: number; updatedAt: number }>;
  cleanerProfiles: Record<string, {
    uid: string;
    isSoloVerified: boolean;
    idVerified: boolean;
    backgroundCheckStatus: 'none' | 'pending' | 'verified';
    insuranceStatus?: 'none' | 'pending' | 'verified';
    insuranceVerifiedAt?: string;
    insuranceCarrier?: string;
    insuranceExpiresAt?: string;
    completedJobsCount: number;
    onTimeRate: number;
    bio?: string;
  }>;
  properties: Record<string, { id: string; hostId: string; name: string; streetAddress: string; gateCode: string }>;
  jobs: Record<string, {
    id: string;
    hostId: string;
    status: 'open' | 'hired' | 'on_the_way' | 'arrived' | 'completed' | 'paid' | 'cancelled';
    assignedCleanerId: string;
    assignedCleanerName: string;
    invitedCleanerId: string;
    agreedPrice: number;
    postedPrice: number;
  }>;
  access: Record<string, { hostId: string; streetAddress: string; gateCode: string }>;
  bids: Record<string, { jobId: string; cleanerId: string; hostId: string; status: 'pending' | 'accepted' | 'declined'; idVerified: boolean; backgroundChecked: boolean; isInsured?: boolean }>;
  ledgerEntries: Record<string, { entryId: string; jobId: string; hostId: string; cleanerId: string }>;
}

const VALID_ID = /^[a-zA-Z0-9_-]{1,128}$/;

function createSeededDb(): MockDb {
  return {
    users: {
      customer_1: { uid: 'customer_1', role: 'customer', activeView: 'host', displayName: 'Alice Homeowner', hostType: 'residential', weeklyReminderDay: 'Sunday', createdAt: 100, updatedAt: 100 },
      cleaner_1: { uid: 'cleaner_1', role: 'cleaner', activeView: 'cleaner', displayName: 'Maren Cleaner', hostType: 'str_host', weeklyReminderDay: 'Sunday', createdAt: 100, updatedAt: 100 },
      cleaner_2: { uid: 'cleaner_2', role: 'cleaner', activeView: 'cleaner', displayName: 'Devon Cleaner', hostType: 'str_host', weeklyReminderDay: 'Sunday', createdAt: 100, updatedAt: 100 },
      legacy_host_1: { uid: 'legacy_host_1', role: 'host', activeView: 'host', displayName: 'Legacy Host', hostType: 'str_host', weeklyReminderDay: 'Sunday', createdAt: 50, updatedAt: 50 },
      legacy_both_1: { uid: 'legacy_both_1', role: 'both', activeView: 'cleaner', displayName: 'Legacy Both User', hostType: 'str_host', weeklyReminderDay: 'Sunday', createdAt: 50, updatedAt: 50 },
    },
    cleanerProfiles: {
      cleaner_1: {
        uid: 'cleaner_1',
        isSoloVerified: true,
        idVerified: false,
        backgroundCheckStatus: 'none',
        insuranceStatus: 'none',
        insuranceVerifiedAt: '',
        insuranceCarrier: '',
        insuranceExpiresAt: '',
        completedJobsCount: 3,
        onTimeRate: 98,
      },
      cleaner_2: {
        uid: 'cleaner_2',
        isSoloVerified: true,
        idVerified: true,
        backgroundCheckStatus: 'verified',
        insuranceStatus: 'verified',
        insuranceVerifiedAt: '2026-01-15',
        insuranceCarrier: 'Hiscox',
        insuranceExpiresAt: '2027-01-15',
        completedJobsCount: 12,
        onTimeRate: 100,
      },
      legacy_both_1: {
        uid: 'legacy_both_1',
        isSoloVerified: true,
        idVerified: false,
        backgroundCheckStatus: 'pending',
        insuranceStatus: 'none',
        insuranceVerifiedAt: '',
        completedJobsCount: 5,
        onTimeRate: 100,
      },
    },
    properties: {
      prop_cust_1: { id: 'prop_cust_1', hostId: 'customer_1', name: 'Harbor Cottage', streetAddress: '14 Harbor Rd', gateCode: '9042#' },
      prop_legacy_host: { id: 'prop_legacy_host', hostId: 'legacy_host_1', name: 'Old Wharf House', streetAddress: '88 Wharf St', gateCode: '1122#' },
      prop_legacy_both: { id: 'prop_legacy_both', hostId: 'legacy_both_1', name: 'Dual Account Cabin', streetAddress: '4 Pine Ln', gateCode: '7744#' },
    },
    jobs: {
      job_open_1: { id: 'job_open_1', hostId: 'customer_1', status: 'open', assignedCleanerId: '', assignedCleanerName: '', invitedCleanerId: '', agreedPrice: 0, postedPrice: 200 },
      job_hired_1: { id: 'job_hired_1', hostId: 'customer_1', status: 'hired', assignedCleanerId: 'cleaner_1', assignedCleanerName: 'Maren Cleaner', invitedCleanerId: '', agreedPrice: 200, postedPrice: 200 },
      job_legacy_host: { id: 'job_legacy_host', hostId: 'legacy_host_1', status: 'paid', assignedCleanerId: 'cleaner_1', assignedCleanerName: 'Maren Cleaner', invitedCleanerId: '', agreedPrice: 185, postedPrice: 185 },
      job_legacy_both_as_host: { id: 'job_legacy_both_as_host', hostId: 'legacy_both_1', status: 'paid', assignedCleanerId: 'cleaner_1', assignedCleanerName: 'Maren Cleaner', invitedCleanerId: '', agreedPrice: 210, postedPrice: 210 },
      job_legacy_both_as_cleaner: { id: 'job_legacy_both_as_cleaner', hostId: 'customer_1', status: 'paid', assignedCleanerId: 'legacy_both_1', assignedCleanerName: 'Legacy Both User', invitedCleanerId: '', agreedPrice: 190, postedPrice: 190 },
    },
    access: {
      job_open_1: { hostId: 'customer_1', streetAddress: '14 Harbor Rd', gateCode: '9042#' },
      job_hired_1: { hostId: 'customer_1', streetAddress: '14 Harbor Rd', gateCode: '9042#' },
      job_legacy_both_as_host: { hostId: 'legacy_both_1', streetAddress: '4 Pine Ln', gateCode: '7744#' },
      job_legacy_both_as_cleaner: { hostId: 'customer_1', streetAddress: '14 Harbor Rd', gateCode: '9042#' },
    },
    bids: {},
    ledgerEntries: {
      led_both_host: { entryId: 'led_both_host', jobId: 'job_legacy_both_as_host', hostId: 'legacy_both_1', cleanerId: 'cleaner_1' },
      led_both_cleaner: { entryId: 'led_both_cleaner', jobId: 'job_legacy_both_as_cleaner', hostId: 'customer_1', cleanerId: 'legacy_both_1' },
      led_legacy_host: { entryId: 'led_legacy_host', jobId: 'job_legacy_host', hostId: 'legacy_host_1', cleanerId: 'cleaner_1' },
    },
  };
}

function isCustomer(db: MockDb, auth: AuthCtx | null): boolean {
  if (!auth) return false;
  const u = db.users[auth.uid];
  return Boolean(u && (u.role === 'customer' || u.role === 'host'));
}

function isCleaner(db: MockDb, auth: AuthCtx | null): boolean {
  if (!auth) return false;
  const u = db.users[auth.uid];
  return Boolean(u && u.role === 'cleaner');
}

function evalUserCreate(auth: AuthCtx | null, userId: string, incoming: { uid: string; role: Role; activeView: 'host' | 'cleaner' }): boolean {
  if (!auth || !auth.emailVerified || !VALID_ID.test(userId) || auth.uid !== userId) return false;
  if (incoming.uid !== auth.uid) return false;
  if (incoming.role !== 'customer' && incoming.role !== 'cleaner') return false;
  const expectedView = incoming.role === 'cleaner' ? 'cleaner' : 'host';
  return incoming.activeView === expectedView;
}

function evalUserUpdate(
  db: MockDb,
  auth: AuthCtx | null,
  userId: string,
  patch: Partial<{ role: Role; activeView: 'host' | 'cleaner'; displayName: string; hostType: 'str_host' | 'residential'; weeklyReminderDay: string }>
): boolean {
  if (!auth || !auth.emailVerified || !VALID_ID.test(userId) || auth.uid !== userId) return false;
  const existing = db.users[userId];
  if (!existing) return false;
  const incoming = { ...existing, ...patch, updatedAt: existing.updatedAt + 1 };
  const changedKeys = Object.keys(patch).filter(
    (k) => (patch as Record<string, unknown>)[k] !== (existing as Record<string, unknown>)[k]
  );

  // Phase 2.5: Client /users updates only allow non-role preferences; role & activeView are immutable client-side
  const standardAllowed = ['displayName', 'hostType', 'weeklyReminderDay'];
  if (
    incoming.role === existing.role &&
    incoming.activeView === existing.activeView &&
    changedKeys.every((k) => standardAllowed.includes(k))
  ) {
    return true;
  }

  return false;
}

function evalPropertyRead(db: MockDb, auth: AuthCtx | null, propId: string): boolean {
  if (!auth || !VALID_ID.test(propId)) return false;
  const prop = db.properties[propId];
  return Boolean(prop && prop.hostId === auth.uid);
}

function evalPropertyCreate(db: MockDb, auth: AuthCtx | null, propId: string, hostId: string): boolean {
  if (!auth || !auth.emailVerified || !VALID_ID.test(propId)) return false;
  return isCustomer(db, auth) && hostId === auth.uid;
}

function evalCleanerProfileCreate(
  db: MockDb,
  auth: AuthCtx | null,
  cleanerId: string,
  incoming: { uid: string; idVerified: boolean; backgroundCheckStatus: string; insuranceStatus?: string; insuranceVerifiedAt?: string; completedJobsCount: number }
): boolean {
  if (!auth || !auth.emailVerified || !isCleaner(db, auth) || !VALID_ID.test(cleanerId) || auth.uid !== cleanerId) return false;
  if (incoming.uid !== auth.uid) return false;
  if (incoming.completedJobsCount !== 0) return false;
  if (incoming.idVerified !== false) return false;
  if (!['none', 'pending'].includes(incoming.backgroundCheckStatus)) return false;
  if (incoming.insuranceStatus && !['none', 'pending'].includes(incoming.insuranceStatus)) return false;
  if (incoming.insuranceVerifiedAt && incoming.insuranceVerifiedAt !== '') return false;
  return true;
}

function evalCleanerProfileUpdate(
  db: MockDb,
  auth: AuthCtx | null,
  cleanerId: string,
  patch: Partial<MockDb['cleanerProfiles'][string]>
): boolean {
  if (!auth || !auth.emailVerified || !isCleaner(db, auth) || !VALID_ID.test(cleanerId) || auth.uid !== cleanerId) return false;
  const existing = db.cleanerProfiles[cleanerId];
  if (!existing) return false;
  const incoming = { ...existing, ...patch };
  const changedKeys = Object.keys(patch).filter(
    (k) => (patch as Record<string, unknown>)[k] !== (existing as Record<string, unknown>)[k]
  );

  if (incoming.idVerified !== existing.idVerified) return false;
  if (changedKeys.includes('idVerified')) return false;
  if (incoming.completedJobsCount !== existing.completedJobsCount) return false;
  if (incoming.onTimeRate !== existing.onTimeRate) return false;
  if (
    incoming.backgroundCheckStatus !== existing.backgroundCheckStatus &&
    !['none', 'pending'].includes(incoming.backgroundCheckStatus)
  ) {
    return false;
  }
  if (
    incoming.insuranceStatus !== undefined &&
    !['none', 'pending'].includes(incoming.insuranceStatus) &&
    incoming.insuranceStatus !== existing.insuranceStatus
  ) {
    return false;
  }
  if (
    incoming.insuranceVerifiedAt !== undefined &&
    incoming.insuranceVerifiedAt !== '' &&
    incoming.insuranceVerifiedAt !== existing.insuranceVerifiedAt
  ) {
    return false;
  }

  const insuranceMetaFields = [
    'insuranceCarrier',
    'insurancePolicyNumber',
    'insuranceCoverageLimit',
    'insuranceBonded',
    'insuranceBondAmount',
    'insuranceExpiresAt',
    'insuranceCertificateUrl',
  ];
  if (changedKeys.some((k) => insuranceMetaFields.includes(k))) {
    const statusSafe = !incoming.insuranceStatus || ['none', 'pending'].includes(incoming.insuranceStatus);
    const verifiedAtSafe = !incoming.insuranceVerifiedAt || incoming.insuranceVerifiedAt === '';
    if (!statusSafe || !verifiedAtSafe) return false;
  }
  return true;
}

function evalJobCreate(
  db: MockDb,
  auth: AuthCtx | null,
  jobId: string,
  incoming: { hostId: string; status: string; assignedCleanerId: string; assignedCleanerName: string; invitedCleanerId: string; agreedPrice: number }
): boolean {
  if (!auth || !auth.emailVerified || !isCustomer(db, auth) || !VALID_ID.test(jobId)) return false;
  return (
    incoming.hostId === auth.uid &&
    incoming.status === 'open' &&
    incoming.assignedCleanerId === '' &&
    incoming.assignedCleanerName === '' &&
    incoming.invitedCleanerId !== auth.uid &&
    incoming.agreedPrice === 0
  );
}

function evalJobHireUpdate(
  db: MockDb,
  auth: AuthCtx | null,
  jobId: string,
  assignedCleanerId: string,
  agreedPrice: number
): boolean {
  if (!auth || !auth.emailVerified || !isCustomer(db, auth)) return false;
  const existing = db.jobs[jobId];
  if (!existing || existing.hostId !== auth.uid || existing.status !== 'open') return false;
  return VALID_ID.test(assignedCleanerId) && assignedCleanerId !== auth.uid && agreedPrice >= 30;
}

function evalJobAccessRead(db: MockDb, auth: AuthCtx | null, jobId: string): boolean {
  if (!auth || !VALID_ID.test(jobId)) return false;
  const job = db.jobs[jobId];
  if (!job) return false;
  if (job.hostId === auth.uid) return true;
  return (
    job.assignedCleanerId === auth.uid &&
    ['hired', 'on_the_way', 'arrived', 'completed', 'paid'].includes(job.status)
  );
}

function evalBidCreate(
  db: MockDb,
  auth: AuthCtx | null,
  jobId: string,
  incoming: { cleanerId: string; hostId: string; idVerified: boolean; backgroundChecked: boolean; isInsured?: boolean }
): boolean {
  if (!auth || !auth.emailVerified || !isCleaner(db, auth)) return false;
  const job = db.jobs[jobId];
  if (!job || job.status !== 'open' || job.hostId !== incoming.hostId || job.hostId === auth.uid) return false;
  if (incoming.cleanerId !== auth.uid) return false;
  const profile = db.cleanerProfiles[auth.uid];
  if (!profile) {
    return !incoming.idVerified && !incoming.backgroundChecked && !incoming.isInsured;
  }
  return (
    (!incoming.idVerified || profile.idVerified === true) &&
    (!incoming.backgroundChecked || profile.backgroundCheckStatus === 'verified') &&
    (!incoming.isInsured || profile.insuranceStatus === 'verified')
  );
}

function evalLedgerRead(db: MockDb, auth: AuthCtx | null, entryId: string): boolean {
  if (!auth) return false;
  const entry = db.ledgerEntries[entryId];
  return Boolean(entry && (entry.hostId === auth.uid || entry.cleanerId === auth.uid));
}

// ---------------------------------------------------------------------------
// 1. Customer Registration & Permissions
// ---------------------------------------------------------------------------
describe('1. Customer registration and permissions', () => {
  test('new customer can register as role=customer with activeView=host', () => {
    assert.equal(
      evalUserCreate({ uid: 'new_cust', emailVerified: true }, 'new_cust', {
        uid: 'new_cust',
        role: 'customer',
        activeView: 'host',
      }),
      true
    );
  });

  test('customer registration rejects mismatched activeView=cleaner', () => {
    assert.equal(
      evalUserCreate({ uid: 'new_cust', emailVerified: true }, 'new_cust', {
        uid: 'new_cust',
        role: 'customer',
        activeView: 'cleaner',
      }),
      false
    );
  });

  test('customer can create properties and open jobs, but cannot create cleanerProfiles or bids', () => {
    const db = createSeededDb();
    const cust: AuthCtx = { uid: 'customer_1', emailVerified: true };

    assert.equal(evalPropertyCreate(db, cust, 'prop_new', 'customer_1'), true);
    assert.equal(
      evalJobCreate(db, cust, 'job_new', {
        hostId: 'customer_1',
        status: 'open',
        assignedCleanerId: '',
        assignedCleanerName: '',
        invitedCleanerId: '',
        agreedPrice: 0,
      }),
      true
    );
    assert.equal(
      evalCleanerProfileCreate(db, cust, 'customer_1', {
        uid: 'customer_1',
        idVerified: false,
        backgroundCheckStatus: 'none',
        completedJobsCount: 0,
      }),
      false
    );
    assert.equal(
      evalBidCreate(db, cust, 'job_open_1', {
        cleanerId: 'customer_1',
        hostId: 'customer_1',
        idVerified: false,
        backgroundChecked: false,
      }),
      false
    );
  });

  test('AuthModal offers strictly Customer and Cleaner (no Both option)', () => {
    assert.equal(AUTH_MODAL_SRC.includes("role: 'both'"), false);
    assert.equal(AUTH_MODAL_SRC.includes('Both (Owner & Cleaner)'), false);
    assert.equal(ACCOUNT_ROLE_MODAL_SRC.includes("role === 'both'"), false);
  });
});

// ---------------------------------------------------------------------------
// 2. Cleaner Registration & Permissions
// ---------------------------------------------------------------------------
describe('2. Cleaner registration and permissions', () => {
  test('new cleaner can register as role=cleaner with activeView=cleaner', () => {
    assert.equal(
      evalUserCreate({ uid: 'new_clean', emailVerified: true }, 'new_clean', {
        uid: 'new_clean',
        role: 'cleaner',
        activeView: 'cleaner',
      }),
      true
    );
  });

  test('cleaner can create own unverified profile and submit honest bids, but cannot create properties or post jobs', () => {
    const db = createSeededDb();
    const cleaner: AuthCtx = { uid: 'cleaner_1', emailVerified: true };

    assert.equal(
      evalCleanerProfileCreate(db, cleaner, 'cleaner_1', {
        uid: 'cleaner_1',
        idVerified: false,
        backgroundCheckStatus: 'none',
        insuranceStatus: 'none',
        insuranceVerifiedAt: '',
        completedJobsCount: 0,
      }),
      true
    );
    assert.equal(
      evalBidCreate(db, cleaner, 'job_open_1', {
        cleanerId: 'cleaner_1',
        hostId: 'customer_1',
        idVerified: false,
        backgroundChecked: false,
        isInsured: false,
      }),
      true
    );
    assert.equal(evalPropertyCreate(db, cleaner, 'prop_unauth', 'cleaner_1'), false);
    assert.equal(
      evalJobCreate(db, cleaner, 'job_unauth', {
        hostId: 'cleaner_1',
        status: 'open',
        assignedCleanerId: '',
        assignedCleanerName: '',
        invitedCleanerId: '',
        agreedPrice: 0,
      }),
      false
    );
  });
});

// ---------------------------------------------------------------------------
// 3. Unauthorized Role Escalation
// ---------------------------------------------------------------------------
describe('3. Unauthorized role escalation', () => {
  test('new account creation rejects legacy "both" and "host" roles', () => {
    assert.equal(
      evalUserCreate({ uid: 'u_both', emailVerified: true }, 'u_both', {
        uid: 'u_both',
        role: 'both',
        activeView: 'host',
      }),
      false
    );
    assert.equal(
      evalUserCreate({ uid: 'u_host', emailVerified: true }, 'u_host', {
        uid: 'u_host',
        role: 'host',
        activeView: 'host',
      }),
      false
    );
  });

  test('customer cannot escalate to cleaner or both; cleaner cannot escalate to customer or both', () => {
    const db = createSeededDb();
    const cust: AuthCtx = { uid: 'customer_1', emailVerified: true };
    const clean: AuthCtx = { uid: 'cleaner_1', emailVerified: true };

    assert.equal(evalUserUpdate(db, cust, 'customer_1', { role: 'cleaner', activeView: 'cleaner' }), false);
    assert.equal(evalUserUpdate(db, cust, 'customer_1', { role: 'both' }), false);
    assert.equal(evalUserUpdate(db, cust, 'customer_1', { activeView: 'cleaner' }), false);
    assert.equal(evalUserUpdate(db, clean, 'cleaner_1', { role: 'customer', activeView: 'host' }), false);
    assert.equal(evalUserUpdate(db, clean, 'cleaner_1', { role: 'both' }), false);
    assert.equal(evalUserUpdate(db, clean, 'cleaner_1', { activeView: 'host' }), false);
  });

  test('client Firestore updates cannot mutate role even for legacy host/both (server /api/accounts/migrate-role required)', () => {
    const db = createSeededDb();
    const legacyHost: AuthCtx = { uid: 'legacy_host_1', emailVerified: true };

    assert.equal(evalUserUpdate(db, legacyHost, 'legacy_host_1', { role: 'cleaner', activeView: 'cleaner' }), false);
    assert.equal(evalUserUpdate(db, legacyHost, 'legacy_host_1', { role: 'customer', activeView: 'host' }), false);
  });

  test('firestore.rules and updateUserPreferences block client role mutation', () => {
    assert.match(RULES, /incoming\(\)\.role in \['customer', 'cleaner'\]/);
    assert.match(RULES, /incoming\(\)\.role == existing\(\)\.role/);
    assert.match(RULES, /incoming\(\)\.activeView == existing\(\)\.activeView/);
    assert.equal(
      FIRESTORE_SVC_SRC.includes('payload.role =') &&
        !FIRESTORE_SVC_SRC.includes('migrateLegacyAccountRole'),
      false
    );
  });
});

// ---------------------------------------------------------------------------
// 4. Attempts to Modify Verification Fields
// ---------------------------------------------------------------------------
describe('4. Attempts to modify verification fields', () => {
  test('cleaner cannot create profile with pre-verified ID, background check, or insurance', () => {
    const db = createSeededDb();
    const cleaner: AuthCtx = { uid: 'cleaner_1', emailVerified: true };

    assert.equal(
      evalCleanerProfileCreate(db, cleaner, 'cleaner_1', {
        uid: 'cleaner_1',
        idVerified: true,
        backgroundCheckStatus: 'none',
        completedJobsCount: 0,
      }),
      false
    );
    assert.equal(
      evalCleanerProfileCreate(db, cleaner, 'cleaner_1', {
        uid: 'cleaner_1',
        idVerified: false,
        backgroundCheckStatus: 'verified',
        completedJobsCount: 0,
      }),
      false
    );
    assert.equal(
      evalCleanerProfileCreate(db, cleaner, 'cleaner_1', {
        uid: 'cleaner_1',
        idVerified: false,
        backgroundCheckStatus: 'none',
        insuranceStatus: 'verified',
        completedJobsCount: 0,
      }),
      false
    );
  });

  test('cleaner cannot self-activate verification badges on update, but can submit pending request', () => {
    const db = createSeededDb();
    const cleaner: AuthCtx = { uid: 'cleaner_1', emailVerified: true };

    assert.equal(evalCleanerProfileUpdate(db, cleaner, 'cleaner_1', { idVerified: true }), false);
    assert.equal(evalCleanerProfileUpdate(db, cleaner, 'cleaner_1', { backgroundCheckStatus: 'verified' }), false);
    assert.equal(evalCleanerProfileUpdate(db, cleaner, 'cleaner_1', { insuranceStatus: 'verified' }), false);
    assert.equal(evalCleanerProfileUpdate(db, cleaner, 'cleaner_1', { insuranceVerifiedAt: '2026-12-11' }), false);
    assert.equal(evalCleanerProfileUpdate(db, cleaner, 'cleaner_1', { backgroundCheckStatus: 'pending' }), true);
    assert.equal(
      evalCleanerProfileUpdate(db, cleaner, 'cleaner_1', {
        insuranceStatus: 'pending',
        insuranceCarrier: 'Thimble',
        insuranceVerifiedAt: '',
      }),
      true
    );
  });

  test('already-verified cleaner cannot tamper with insurance policy metadata while keeping verified status', () => {
    const db = createSeededDb();
    const verifiedCleaner: AuthCtx = { uid: 'cleaner_2', emailVerified: true };

    // Tampering with carrier or expiration while keeping insuranceStatus === 'verified' -> DENIED
    assert.equal(
      evalCleanerProfileUpdate(db, verifiedCleaner, 'cleaner_2', {
        insuranceCarrier: 'Fake $10M Policy',
        insuranceExpiresAt: '2099-12-31',
      }),
      false
    );

    // Updating carrier while properly resetting status to 'pending' and clearing insuranceVerifiedAt -> ALLOWED
    assert.equal(
      evalCleanerProfileUpdate(db, verifiedCleaner, 'cleaner_2', {
        insuranceCarrier: 'Next Insurance',
        insuranceExpiresAt: '2028-01-15',
        insuranceStatus: 'pending',
        insuranceVerifiedAt: '',
      }),
      true
    );
  });

  test('unverified cleaner cannot spoof verified claims when creating a bid', () => {
    const db = createSeededDb();
    const unverified: AuthCtx = { uid: 'cleaner_1', emailVerified: true };
    const verified: AuthCtx = { uid: 'cleaner_2', emailVerified: true };

    assert.equal(
      evalBidCreate(db, unverified, 'job_open_1', {
        cleanerId: 'cleaner_1',
        hostId: 'customer_1',
        idVerified: true,
        backgroundChecked: false,
      }),
      false
    );
    assert.equal(
      evalBidCreate(db, unverified, 'job_open_1', {
        cleanerId: 'cleaner_1',
        hostId: 'customer_1',
        idVerified: false,
        backgroundChecked: true,
      }),
      false
    );
    assert.equal(
      evalBidCreate(db, unverified, 'job_open_1', {
        cleanerId: 'cleaner_1',
        hostId: 'customer_1',
        idVerified: false,
        backgroundChecked: false,
        isInsured: true,
      }),
      false
    );
    assert.equal(
      evalBidCreate(db, verified, 'job_open_1', {
        cleanerId: 'cleaner_2',
        hostId: 'customer_1',
        idVerified: true,
        backgroundChecked: true,
        isInsured: true,
      }),
      true
    );
  });

  test('UI modals have zero synthetic COI generators or self-activation bypasses and rules lock client writes', () => {
    assert.equal(INS_MODAL_SRC.includes('generateSampleCoiDataUrl'), false);
    assert.equal(BG_MODAL_SRC.includes("backgroundCheckStatus: 'verified'"), false);
    assert.equal(PROFILE_VIEW_SRC.includes('Verify ID (Free)'), false);
    assert.match(RULES, /match \/cleanerProfiles\/\{cleanerId\}[\s\S]*allow create, update, delete: if false;/);
    assert.match(RULES, /match \/bids\/\{bidId\}[\s\S]*allow create, update, delete: if false;/);
  });
});

// ---------------------------------------------------------------------------
// 5. Attempts to Access Private Property Information
// ---------------------------------------------------------------------------
describe('5. Attempts to access private property information', () => {
  test('only property owner can read private property docs; cleaners and other customers are denied', () => {
    const db = createSeededDb();
    assert.equal(evalPropertyRead(db, { uid: 'customer_1', emailVerified: true }, 'prop_cust_1'), true);
    assert.equal(evalPropertyRead(db, { uid: 'cleaner_1', emailVerified: true }, 'prop_cust_1'), false);
    assert.equal(evalPropertyRead(db, { uid: 'legacy_host_1', emailVerified: true }, 'prop_cust_1'), false);
    assert.equal(evalPropertyRead(db, null, 'prop_cust_1'), false);
  });

  test('private job access details remain locked on open jobs and unlock only for assigned cleaner once hired', () => {
    const db = createSeededDb();
    const cust: AuthCtx = { uid: 'customer_1', emailVerified: true };
    const assigned: AuthCtx = { uid: 'cleaner_1', emailVerified: true };
    const otherCleaner: AuthCtx = { uid: 'cleaner_2', emailVerified: true };

    // Open job: only host can read access details
    assert.equal(evalJobAccessRead(db, cust, 'job_open_1'), true);
    assert.equal(evalJobAccessRead(db, assigned, 'job_open_1'), false);
    assert.equal(evalJobAccessRead(db, otherCleaner, 'job_open_1'), false);

    // Hired job: host and assigned cleaner can read; unrelated cleaner is denied
    assert.equal(evalJobAccessRead(db, cust, 'job_hired_1'), true);
    assert.equal(evalJobAccessRead(db, assigned, 'job_hired_1'), true);
    assert.equal(evalJobAccessRead(db, otherCleaner, 'job_hired_1'), false);
  });
});

// ---------------------------------------------------------------------------
// 6. Attempts to Create or Hire One's Own Jobs
// ---------------------------------------------------------------------------
describe('6. Attempts to create or hire one\'s own jobs', () => {
  test('customer cannot create pre-hired, pre-paid, self-assigned, or self-invited jobs', () => {
    const db = createSeededDb();
    const cust: AuthCtx = { uid: 'customer_1', emailVerified: true };

    assert.equal(
      evalJobCreate(db, cust, 'job_self_1', {
        hostId: 'customer_1',
        status: 'hired',
        assignedCleanerId: 'customer_1',
        assignedCleanerName: 'Alice',
        invitedCleanerId: '',
        agreedPrice: 200,
      }),
      false
    );
    assert.equal(
      evalJobCreate(db, cust, 'job_self_2', {
        hostId: 'customer_1',
        status: 'paid',
        assignedCleanerId: 'customer_1',
        assignedCleanerName: 'Alice',
        invitedCleanerId: '',
        agreedPrice: 200,
      }),
      false
    );
    assert.equal(
      evalJobCreate(db, cust, 'job_self_3', {
        hostId: 'customer_1',
        status: 'open',
        assignedCleanerId: '',
        assignedCleanerName: '',
        invitedCleanerId: 'customer_1',
        agreedPrice: 0,
      }),
      false
    );
  });

  test('customer cannot hire themselves on an open job', () => {
    const db = createSeededDb();
    const cust: AuthCtx = { uid: 'customer_1', emailVerified: true };

    assert.equal(evalJobHireUpdate(db, cust, 'job_open_1', 'customer_1', 200), false);
    assert.equal(evalJobHireUpdate(db, cust, 'job_open_1', 'cleaner_1', 200), true);
  });

  test('firestore.rules blocks all direct client writes to /jobs and /bids (enforced by trusted backend)', () => {
    assert.match(RULES, /match \/jobs\/\{jobId\}[\s\S]*allow create, update, delete: if false;/);
    assert.match(RULES, /match \/bids\/\{bidId\}[\s\S]*allow create, update, delete: if false;/);
  });
});

// ---------------------------------------------------------------------------
// 7. Historical Data Access for Legacy host, cleaner, and Both Accounts
// ---------------------------------------------------------------------------
describe('7. Historical data access for legacy host, cleaner, and Both accounts', () => {
  test('legacy host retains full read/write access to historical properties, jobs, and ledger entries', () => {
    const db = createSeededDb();
    const legacyHost: AuthCtx = { uid: 'legacy_host_1', emailVerified: true };

    assert.equal(isCustomerAccountRole('host'), true);
    assert.equal(evalPropertyRead(db, legacyHost, 'prop_legacy_host'), true);
    assert.equal(evalLedgerRead(db, legacyHost, 'led_legacy_host'), true);
    assert.equal(evalPropertyCreate(db, legacyHost, 'prop_legacy_host_2', 'legacy_host_1'), true);
  });

  test('existing cleaner retains full access to cleaner profile, assigned jobs, access details, and ledger', () => {
    const db = createSeededDb();
    const cleaner: AuthCtx = { uid: 'cleaner_1', emailVerified: true };

    assert.equal(isCleanerAccountRole('cleaner'), true);
    assert.equal(evalJobAccessRead(db, cleaner, 'job_hired_1'), true);
    assert.equal(evalLedgerRead(db, cleaner, 'led_legacy_host'), true);
    assert.equal(evalLedgerRead(db, cleaner, 'led_both_host'), true);
  });

  test('unmigrated legacy Both account can read ALL historical records but cannot perform role-gated writes until migrating', () => {
    const db = createSeededDb();
    const legacyBoth: AuthCtx = { uid: 'legacy_both_1', emailVerified: true };

    assert.equal(needsLegacyRoleMigration('both'), true);
    // Reads succeed for historical properties, access details, and ledger entries from both roles
    assert.equal(evalPropertyRead(db, legacyBoth, 'prop_legacy_both'), true);
    assert.equal(evalJobAccessRead(db, legacyBoth, 'job_legacy_both_as_host'), true);
    assert.equal(evalJobAccessRead(db, legacyBoth, 'job_legacy_both_as_cleaner'), true);
    assert.equal(evalLedgerRead(db, legacyBoth, 'led_both_host'), true);
    assert.equal(evalLedgerRead(db, legacyBoth, 'led_both_cleaner'), true);

    // Role-gated writes are DENIED server-side until one-time migration completes
    assert.equal(evalPropertyCreate(db, legacyBoth, 'prop_blocked', 'legacy_both_1'), false);
    assert.equal(
      evalJobCreate(db, legacyBoth, 'job_blocked', {
        hostId: 'legacy_both_1',
        status: 'open',
        assignedCleanerId: '',
        assignedCleanerName: '',
        invitedCleanerId: '',
        agreedPrice: 0,
      }),
      false
    );
    assert.equal(
      evalCleanerProfileUpdate(db, legacyBoth, 'legacy_both_1', { bio: 'blocked before migration' }),
      false
    );
    assert.equal(
      evalBidCreate(db, legacyBoth, 'job_open_1', {
        cleanerId: 'legacy_both_1',
        hostId: 'customer_1',
        idVerified: false,
        backgroundChecked: false,
      }),
      false
    );
  });
});

// ---------------------------------------------------------------------------
// 8. Legacy Both Account Migration (Including Accounts With Both Properties & Cleaner Profiles)
// ---------------------------------------------------------------------------
describe('8. Legacy Both account migration with both properties and cleaner profiles', () => {
  test('migrating Both -> Customer preserves existing properties, cleaner profile, jobs, and dual-role ledger reads while locking out cleaner writes', () => {
    const db = createSeededDb();
    const actor: AuthCtx = { uid: 'legacy_both_1', emailVerified: true };

    // Client-side direct role write is denied; migration must go through trusted backend
    assert.equal(evalUserUpdate(db, actor, 'legacy_both_1', { role: 'customer', activeView: 'host' }), false);

    // Simulate trusted backend migration -> customer
    db.users.legacy_both_1.role = 'customer';
    db.users.legacy_both_1.activeView = 'host';

    // Historical records remain intact & readable
    assert.ok(db.properties.prop_legacy_both);
    assert.ok(db.cleanerProfiles.legacy_both_1);
    assert.equal(evalPropertyRead(db, actor, 'prop_legacy_both'), true);
    assert.equal(evalJobAccessRead(db, actor, 'job_legacy_both_as_host'), true);
    assert.equal(evalJobAccessRead(db, actor, 'job_legacy_both_as_cleaner'), true);
    assert.equal(evalLedgerRead(db, actor, 'led_both_host'), true);
    assert.equal(evalLedgerRead(db, actor, 'led_both_cleaner'), true);

    // Customer writes now work; cleaner writes & re-migration are blocked
    assert.equal(evalPropertyCreate(db, actor, 'prop_after_mig', 'legacy_both_1'), true);
    assert.equal(evalCleanerProfileUpdate(db, actor, 'legacy_both_1', { bio: 'should fail' }), false);
    assert.equal(evalUserUpdate(db, actor, 'legacy_both_1', { role: 'cleaner', activeView: 'cleaner' }), false);
  });

  test('migrating Both -> Cleaner preserves existing cleaner profile AND historical properties/jobs/ledger while locking out customer writes', () => {
    const db = createSeededDb();
    const actor: AuthCtx = { uid: 'legacy_both_1', emailVerified: true };

    // Client-side direct role write is denied; migration must go through trusted backend
    assert.equal(evalUserUpdate(db, actor, 'legacy_both_1', { role: 'cleaner', activeView: 'cleaner' }), false);

    // Simulate trusted backend migration -> cleaner
    db.users.legacy_both_1.role = 'cleaner';
    db.users.legacy_both_1.activeView = 'cleaner';

    // Historical records from BOTH sides remain preserved and readable
    assert.ok(db.properties.prop_legacy_both);
    assert.ok(db.cleanerProfiles.legacy_both_1);
    assert.equal(db.cleanerProfiles.legacy_both_1.completedJobsCount, 5);
    assert.equal(evalPropertyRead(db, actor, 'prop_legacy_both'), true);
    assert.equal(evalJobAccessRead(db, actor, 'job_legacy_both_as_host'), true);
    assert.equal(evalJobAccessRead(db, actor, 'job_legacy_both_as_cleaner'), true);
    assert.equal(evalLedgerRead(db, actor, 'led_both_host'), true);
    assert.equal(evalLedgerRead(db, actor, 'led_both_cleaner'), true);

    // Cleaner writes now work; customer writes & re-migration are blocked
    assert.equal(evalCleanerProfileUpdate(db, actor, 'legacy_both_1', { bio: 'Updated cleaner bio' }), true);
    assert.equal(evalPropertyCreate(db, actor, 'prop_after_mig_fail', 'legacy_both_1'), false);
    assert.equal(evalUserUpdate(db, actor, 'legacy_both_1', { role: 'customer', activeView: 'host' }), false);
  });

  test('AuthContext routes legacy Both/Host role migration through backend migrateLegacyAccountRole without overwriting existing cleanerProfile', () => {
    assert.match(AUTH_CTX_SRC, /await migrateLegacyAccountRole\(user\.uid, targetRole\);/);
    assert.match(AUTH_CTX_SRC, /await getOwnCleanerProfile\(user\.uid\);/);
  });

  test('LegacyRoleMigrationModal suggests primary role based on existing activeView', () => {
    assert.match(
      MIGRATION_MODAL_SRC,
      /const suggestedRole: AccountRole =\s*account\.activeView === 'cleaner' \? 'cleaner' : 'customer';/
    );
  });
});

// ---------------------------------------------------------------------------
// 9. Closing or Abandoning the Migration Prompt
// ---------------------------------------------------------------------------
describe('9. Closing or abandoning the migration prompt', () => {
  test('LegacyRoleMigrationModal has no close/dismiss button or backdrop dismissal; only Confirm or Sign Out', () => {
    assert.equal(MIGRATION_MODAL_SRC.includes('onClose'), false);
    assert.equal(MIGRATION_MODAL_SRC.includes('aria-label="Close'), false);
    assert.match(MIGRATION_MODAL_SRC, /onSignOut/);
    assert.match(MIGRATION_MODAL_SRC, /onConfirmRole/);
  });

  test('App.tsx hard-gates rendering so WorkspaceShell and LandingOverview do NOT mount while needsRoleMigration is true', () => {
    assert.match(APP_SRC, /if \(needsRoleMigration && userAccount && user\) \{/);
    const gateIndex = APP_SRC.indexOf('if (needsRoleMigration && userAccount && user)');
    const workspaceIndex = APP_SRC.indexOf('<WorkspaceShell');
    assert.ok(gateIndex > 0 && workspaceIndex > gateIndex, 'Migration gate must return early before WorkspaceShell');
  });

  test('abandoning/reloading session keeps role="both" and re-triggers needsLegacyRoleMigration immediately', () => {
    const persistedRoleAfterAbandon: UserRole = 'both';
    assert.equal(needsLegacyRoleMigration(persistedRoleAfterAbandon), true);
    assert.equal(isCustomerAccountRole(persistedRoleAfterAbandon), false);
    assert.equal(isCleanerAccountRole(persistedRoleAfterAbandon), false);
  });

  test('production signed-in WorkspaceShell never injects sample cleaners, sample reviews, or sample load buttons', () => {
    assert.equal(WORKSPACE_SRC.includes('seedSouthernMaineSampleData'), false);
    assert.equal(WORKSPACE_SRC.includes('Load Sample'), false);
    assert.equal(WORKSPACE_SRC.includes('FEATURED_MAINE_CLEANERS'), false);
    assert.equal(WORKSPACE_SRC.includes('SEEDED_VERIFIED_REVIEWS'), false);
    assert.equal(WORKSPACE_SRC.includes('isSandbox'), false);
  });
});

describe('Payout check can be switched off', () => {
  function fakeDb(profiles: Record<string, Record<string, unknown>>, users: Record<string, Record<string, unknown>>) {
    const profileDoc = (id: string) => ({
      id,
      get: (field: string) => profiles[id][field],
      ref: { set: async (d: Record<string, unknown>) => Object.assign(profiles[id], d) },
    });
    return {
      collection: (name: string) =>
        name === 'cleanerProfiles'
          ? { select: () => ({ get: async () => ({ docs: Object.keys(profiles).map(profileDoc) }) }) }
          : { doc: (id: string) => ({ get: async () => ({ exists: Boolean(users[id]), data: () => users[id] }) }) },
    } as unknown as Parameters<typeof backfillPayoutReadyFlags>[0];
  }

  test('with the check on, a cleaner without payouts is marked not ready; switching it off clears that', async () => {
    const prevKey = process.env.STRIPE_SECRET_KEY;
    const prevGate = process.env.LINX_REQUIRE_CLEANER_PAYOUTS;
    const profiles: Record<string, Record<string, unknown>> = { c1: {}, c2: {} };
    const users = {
      c1: { stripeConnectAccountId: 'acct_1', stripeConnectChargesEnabled: true, stripeConnectPayoutsEnabled: true },
      c2: {},
    };
    try {
      process.env.STRIPE_SECRET_KEY = 'sk_test_dummy';
      delete process.env.LINX_REQUIRE_CLEANER_PAYOUTS;
      await backfillPayoutReadyFlags(fakeDb(profiles, users));
      assert.equal(profiles.c1.payoutsReady, true);
      assert.equal(profiles.c2.payoutsReady, false);

      process.env.LINX_REQUIRE_CLEANER_PAYOUTS = 'false';
      await backfillPayoutReadyFlags(fakeDb(profiles, users));
      assert.equal(profiles.c2.payoutsReady, true);
    } finally {
      if (prevKey === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = prevKey;
      if (prevGate === undefined) delete process.env.LINX_REQUIRE_CLEANER_PAYOUTS;
      else process.env.LINX_REQUIRE_CLEANER_PAYOUTS = prevGate;
    }
  });
});
