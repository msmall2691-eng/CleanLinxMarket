import { activeStatuses } from '../src/lib/adminFollowUps.ts';
import { randomUUID } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type {
  CleanerBackgroundCheckStatus,
  CleanerInsuranceStatus,
  CleanerPrivateVerification,
  CleanerProfile,
  Job,
  UserAccount,
} from '../src/types/linx.ts';
import {
  InstantBookingError,
  type VerifiedAuthIdentity,
} from './instantBookingService.ts';
import { fromAdminSnapshot, mergePrivateCleanerFields } from './adminAdapters.ts';
import { getAdminAuth } from './firebaseAdmin.ts';
import { getStripeReadiness } from './stripeService.ts';
import {
  dispatchLiveLifecycleNotification,
  getNotificationReadiness,
} from './notificationDeliveryService.ts';
import { getStorageReadiness } from './storageService.ts';

const INITIAL_OWNER_ADMIN_EMAIL = 'msmall2691@gmail.com';

export function getAllowedAdminEmails(): Set<string> {
  const raw = (process.env.ADMIN_EMAILS || '').trim();
  const list = raw
    ? raw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    : [INITIAL_OWNER_ADMIN_EMAIL];
  return new Set(list);
}

/**
 * Enforces verified platform admin access via either Firebase Auth custom claim (`admin: true`)
 * or verified allowlisted admin email.
 */
export function isAuthorizedAdmin(identity: VerifiedAuthIdentity): boolean {
  if (!identity.emailVerified) return false;
  if (identity.isAdmin === true) return true;
  const email = (identity.email || '').trim().toLowerCase();
  if (!email) return false;
  return getAllowedAdminEmails().has(email);
}

export function assertAuthorizedAdmin(identity: VerifiedAuthIdentity): void {
  if (!isAuthorizedAdmin(identity)) {
    throw new InstantBookingError(
      403,
      'ADMIN_ACCESS_REQUIRED',
      'Platform administrator privileges are required for this action.'
    );
  }
}

export interface AdminVerificationQueueEntry {
  cleanerId: string;
  displayName: string;
  homeTown: string;
  marketplaceActive: boolean;
  idVerified: boolean;
  backgroundCheckStatus: CleanerBackgroundCheckStatus;
  insuranceStatus: CleanerInsuranceStatus;
  insuranceCarrier: string;
  insurancePolicyNumber: string;
  insuranceCoverageLimit: string;
  insuranceBonded: boolean;
  insuranceBondAmount: string;
  insuranceExpiresAt: string;
  insuranceCertificateUrl: string;
  insuranceSubmittedAt: string;
  backgroundCheckRequestedAt: string;
  idDocumentSubmittedAt: string;
  completedJobsCount: number;
}

export interface AdminAuditEntry {
  logId: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  targetId: string;
  note: string;
  createdAt?: string;
}

async function writeAdminAuditLog(
  db: Firestore,
  identity: VerifiedAuthIdentity,
  action: string,
  targetId: string,
  note: string
): Promise<void> {
  const logId = `adm_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
  await db.collection('adminAuditLogs').doc(logId).set({
    logId,
    adminUid: identity.uid,
    adminEmail: identity.email || '',
    action,
    targetId,
    note: note.trim().slice(0, 400),
    createdAt: FieldValue.serverTimestamp(),
  });
}

export async function getPlatformReadinessStatus(identity: VerifiedAuthIdentity) {
  return {
    isAdmin: isAuthorizedAdmin(identity),
    stripe: getStripeReadiness(),
    notifications: getNotificationReadiness(),
    storage: getStorageReadiness(),
  };
}

export async function getAdminJobCounts(db: Firestore) {
  const [activeJobsSnap, openJobsSnap, pendingJobsSnap] = await Promise.all([
      db
        .collection('jobs')
        .where('status', 'in', [...activeStatuses])
        .count().get(),
      db.collection('jobs').where('status', '==', 'open').count().get(),
      db.collection('jobs').where('status', '==', 'pending_acceptance').count().get(),
  ]);
  return {
      activeJobs: activeJobsSnap.data().count,
      openJobs: openJobsSnap.data().count,
      pendingJobs: pendingJobsSnap.data().count,
  };
}

export async function getAdminDashboardOverview(db: Firestore) {
  const [usersSnap, cleanersSnap, propertiesSnap, jobCounts, completedJobsSnap, disputedSnap, auditSnap] =
    await Promise.all([
      db.collection('users').limit(300).get(),
      db.collection('cleanerProfiles').limit(300).get(),
      db.collection('properties').limit(300).get(),
      getAdminJobCounts(db),
      db
        .collection('jobs')
        .where('status', 'in', ['completed', 'paid'])
        .limit(300)
        .get(),
      db
        .collection('jobs')
        .where('paymentStatus', 'in', ['disputed', 'failed'])
        .limit(100)
        .get(),
      db.collection('adminAuditLogs').orderBy('createdAt', 'desc').limit(25).get(),
    ]);

  let totalHosts = 0;
  let totalCleanerAccounts = 0;
  let activeSubscriptions = 0;
  let payoutReadyCleaners = 0;
  let suspendedUsers = 0;

  for (const d of usersSnap.docs) {
    const u = fromAdminSnapshot<UserAccount & { accountSuspended?: boolean }>(d);
    if (!u) continue;
    if (u.role === 'cleaner') {
      totalCleanerAccounts += 1;
      if (u.stripeConnectPayoutsEnabled && u.stripeConnectChargesEnabled) {
        payoutReadyCleaners += 1;
      }
    } else {
      totalHosts += 1;
      if (u.strSubscriptionStatus === 'active' || u.strSubscriptionStatus === 'trialing') {
        activeSubscriptions += 1;
      }
    }
    if (u.accountSuspended) {
      suspendedUsers += 1;
    }
  }

  let pendingVerifications = 0;
  let verifiedCleaners = 0;
  for (const d of cleanersSnap.docs) {
    const c = fromAdminSnapshot<CleanerProfile>(d);
    if (!c) continue;
    if (
      c.backgroundCheckStatus === 'pending' ||
      c.insuranceStatus === 'pending' ||
      !c.idVerified
    ) {
      pendingVerifications += 1;
    }
    if (
      c.idVerified &&
      c.backgroundCheckStatus === 'verified' &&
      c.insuranceStatus === 'verified'
    ) {
      verifiedCleaners += 1;
    }
  }

  let grossVolumeCents = 0;
  for (const d of completedJobsSnap.docs) {
    const j = fromAdminSnapshot<Job>(d);
    if (!j) continue;
    const priceUsd = j.agreedPrice > 0 ? j.agreedPrice : j.postedPrice;
    if (Number.isFinite(priceUsd) && priceUsd > 0) {
      grossVolumeCents += Math.round(priceUsd * 100);
    }
  }

  return {
    counts: {
      totalUsers: usersSnap.size,
      totalHosts,
      totalCleanerAccounts,
      totalCleaners: cleanersSnap.size,
      verifiedCleaners,
      payoutReadyCleaners,
      activeSubscriptions,
      suspendedUsers,
      totalProperties: propertiesSnap.size,
      pendingVerifications,
      ...jobCounts,
      completedJobs: completedJobsSnap.size,
      grossVolumeCents,
      disputedOrFailedPayments: disputedSnap.size,
    },
    readiness: {
      stripe: getStripeReadiness(),
      notifications: getNotificationReadiness(),
      storage: getStorageReadiness(),
    },
    recentAuditLogs: auditSnap.docs
      .map((d) => fromAdminSnapshot<AdminAuditEntry>(d))
      .filter((x): x is AdminAuditEntry => Boolean(x)),
  };
}

export async function listAdminVerificationQueue(
  db: Firestore
): Promise<AdminVerificationQueueEntry[]> {
  const snap = await db.collection('cleanerProfiles').limit(150).get();
  const entries: AdminVerificationQueueEntry[] = [];

  for (const docSnap of snap.docs) {
    const pub = fromAdminSnapshot<CleanerProfile>(docSnap);
    if (!pub) continue;

    const privSnap = await docSnap.ref.collection('private').doc('verification').get();
    const priv = privSnap.exists
      ? (fromAdminSnapshot<CleanerPrivateVerification>(privSnap) ?? undefined)
      : undefined;
    const merged = mergePrivateCleanerFields(
      pub,
      priv as unknown as Record<string, unknown> | undefined
    );

    const isPendingOrIncomplete =
      merged.backgroundCheckStatus === 'pending' ||
      merged.insuranceStatus === 'pending' ||
      !merged.idVerified ||
      Boolean(priv?.insuranceSubmittedAt);

    if (!isPendingOrIncomplete) continue;

    entries.push({
      cleanerId: docSnap.id,
      displayName: merged.displayName,
      homeTown: merged.homeTown,
      marketplaceActive: merged.marketplaceActive !== false,
      idVerified: Boolean(merged.idVerified),
      backgroundCheckStatus: merged.backgroundCheckStatus || 'none',
      insuranceStatus: merged.insuranceStatus || 'none',
      insuranceCarrier: merged.insuranceCarrier || '',
      insurancePolicyNumber: merged.insurancePolicyNumber || '',
      insuranceCoverageLimit: merged.insuranceCoverageLimit || '',
      insuranceBonded: Boolean(merged.insuranceBonded),
      insuranceBondAmount: merged.insuranceBondAmount || '',
      insuranceExpiresAt: merged.insuranceExpiresAt || '',
      insuranceCertificateUrl: merged.insuranceCertificateUrl || '',
      insuranceSubmittedAt: priv?.insuranceSubmittedAt || '',
      backgroundCheckRequestedAt: priv?.backgroundCheckRequestedAt || '',
      idDocumentSubmittedAt: priv?.idDocumentPath ? priv?.idDocumentSubmittedAt || '' : '',
      completedJobsCount: merged.completedJobsCount || 0,
    });
  }

  return entries.sort((a, b) => {
    const aPending =
      (a.idDocumentSubmittedAt && !a.idVerified ? 4 : 0) +
      (a.insuranceStatus === 'pending' ? 2 : 0) +
      (a.backgroundCheckStatus === 'pending' ? 2 : 0) +
      (!a.idVerified ? 1 : 0);
    const bPending =
      (b.idDocumentSubmittedAt && !b.idVerified ? 4 : 0) +
      (b.insuranceStatus === 'pending' ? 2 : 0) +
      (b.backgroundCheckStatus === 'pending' ? 2 : 0) +
      (!b.idVerified ? 1 : 0);
    return bPending - aPending;
  });
}

export async function submitAdminVerificationDecision(params: {
  db: Firestore;
  admin: VerifiedAuthIdentity;
  cleanerId: string;
  decision: {
    idVerified?: boolean;
    backgroundCheckStatus?: CleanerBackgroundCheckStatus;
    insuranceStatus?: CleanerInsuranceStatus;
    note?: string;
  };
}): Promise<{ cleanerId: string; updatedFields: string[] }> {
  const cleanerRef = params.db.collection('cleanerProfiles').doc(params.cleanerId);
  const cleanerSnap = await cleanerRef.get();
  const profile = fromAdminSnapshot<CleanerProfile>(cleanerSnap);
  if (!profile) {
    throw new InstantBookingError(404, 'CLEANER_NOT_FOUND', 'Cleaner profile not found.');
  }

  const patch: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
  };
  const updatedFields: string[] = [];

  if (typeof params.decision.idVerified === 'boolean') {
    patch.idVerified = params.decision.idVerified;
    patch.idReviewPending = false;
    patch.idRejectionNote = params.decision.idVerified
      ? ''
      : String(params.decision.note || '').trim().slice(0, 240) ||
        'Your ID photo could not be approved. Please upload a clear photo of a current government ID.';
    updatedFields.push(`idVerified=${params.decision.idVerified}`);
  }
  if (
    params.decision.backgroundCheckStatus &&
    ['none', 'pending', 'verified'].includes(params.decision.backgroundCheckStatus)
  ) {
    patch.backgroundCheckStatus = params.decision.backgroundCheckStatus;
    updatedFields.push(`backgroundCheck=${params.decision.backgroundCheckStatus}`);
  }
  if (
    params.decision.insuranceStatus &&
    ['none', 'pending', 'verified'].includes(params.decision.insuranceStatus)
  ) {
    patch.insuranceStatus = params.decision.insuranceStatus;
    if (params.decision.insuranceStatus === 'verified') {
      patch.insuranceVerifiedAt = new Date().toISOString();
    }
    updatedFields.push(`insurance=${params.decision.insuranceStatus}`);
  }

  if (updatedFields.length === 0) {
    throw new InstantBookingError(
      400,
      'EMPTY_DECISION',
      'Specify at least one verification status field to update.'
    );
  }

  await cleanerRef.update(patch);

  const note = String(params.decision.note || '').trim().slice(0, 400);
  await writeAdminAuditLog(
    params.db,
    params.admin,
    'cleaner_verification_decision',
    params.cleanerId,
    `${updatedFields.join(', ')}${note ? ` — ${note}` : ''}`
  );

  const notifId = `notif_verif_${params.cleanerId.slice(0, 24)}_${Date.now().toString(36)}`;
  const summaryText = `Your LINX verification status was updated (${updatedFields.join(', ')}).${note ? ` Reviewer note: ${note}` : ''}`;
  await params.db.collection('notifications').doc(notifId).set({
    notificationId: notifId,
    recipientUid: params.cleanerId,
    actorUid: params.admin.uid,
    type: 'verification_updated',
    jobId: 'verification',
    title: 'Verification status updated',
    body: summaryText.slice(0, 600),
    read: false,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  await dispatchLiveLifecycleNotification({
    db: params.db,
    recipientUid: params.cleanerId,
    event: 'verification_updated',
    subject: 'LINX Cleaner Verification Update',
    smsBody: summaryText.slice(0, 260),
    emailBody: `Hi ${profile.displayName},\n\n${summaryText}\n\nLog in to LINX to view your updated verification badges and Instant Book eligibility.`,
  });

  return { cleanerId: params.cleanerId, updatedFields };
}

export async function listAdminPaymentDisputes(db: Firestore): Promise<Job[]> {
  const snap = await db
    .collection('jobs')
    .where('paymentStatus', 'in', ['disputed', 'failed', 'captured', 'partially_refunded'])
    .limit(100)
    .get();

  return snap.docs
    .map((d) => fromAdminSnapshot<Job>(d))
    .filter((j): j is Job => Boolean(j))
    .sort((a, b) => {
      const aPri = a.paymentStatus === 'disputed' ? 3 : a.paymentStatus === 'failed' ? 2 : 1;
      const bPri = b.paymentStatus === 'disputed' ? 3 : b.paymentStatus === 'failed' ? 2 : 1;
      if (aPri !== bPri) return bPri - aPri;
      return b.scheduledDate.localeCompare(a.scheduledDate);
    });
}

export async function setAdminUserSuspension(params: {
  db: Firestore;
  admin: VerifiedAuthIdentity;
  targetUid: string;
  suspended: boolean;
  reason?: string;
}): Promise<{ uid: string; suspended: boolean }> {
  if (params.targetUid === params.admin.uid) {
    throw new InstantBookingError(400, 'SELF_SUSPEND_BLOCKED', 'Admins cannot suspend their own account.');
  }
  const userRef = params.db.collection('users').doc(params.targetUid);
  const userSnap = await userRef.get();
  const user = fromAdminSnapshot<UserAccount>(userSnap);
  if (!user) {
    throw new InstantBookingError(404, 'USER_NOT_FOUND', 'User account not found.');
  }

  try {
    await getAdminAuth().updateUser(params.targetUid, { disabled: params.suspended });
  } catch {
    // Allow Firestore suspension state update even if Auth user record is absent in test/emulator
  }

  await userRef.set(
    {
      accountSuspended: params.suspended,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  // Hide cleaner profile from marketplace directory while suspended
  const cleanerRef = params.db.collection('cleanerProfiles').doc(params.targetUid);
  const cleanerSnap = await cleanerRef.get();
  if (cleanerSnap.exists) {
    await cleanerRef.update({
      marketplaceActive: !params.suspended,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  await writeAdminAuditLog(
    params.db,
    params.admin,
    params.suspended ? 'user_suspended' : 'user_reinstated',
    params.targetUid,
    String(params.reason || (params.suspended ? 'Suspended by admin' : 'Reinstated by admin'))
  );

  return { uid: params.targetUid, suspended: params.suspended };
}

/** Storage path of a cleaner's submitted ID photo, for an admin to open through a short-lived link. */
export async function getCleanerIdDocumentPath(db: Firestore, cleanerId: string): Promise<string> {
  const privSnap = await db
    .collection('cleanerProfiles')
    .doc(cleanerId)
    .collection('private')
    .doc('verification')
    .get();
  const path = privSnap.exists ? String(privSnap.get('idDocumentPath') || '') : '';
  if (!path) {
    throw new InstantBookingError(404, 'NO_ID_DOCUMENT', 'This cleaner has not uploaded an ID photo.');
  }
  return path;
}

export type AdminUserHealthStatus = 'healthy' | 'needs_attention' | 'suspended';

export interface AdminUserHealthEntry {
  uid: string;
  email: string;
  displayName: string;
  role: 'host' | 'cleaner';
  rawRole: string;
  hostType?: string;
  homeTown: string;
  createdAt?: string;
  suspended: boolean;
  setupComplete: boolean;
  healthStatus: AdminUserHealthStatus;
  healthIssues: string[];
  // Host-specific
  propertyCount: number;
  icalSyncedCount: number;
  strSubscriptionStatus: string;
  strSubscriptionPlan: string;
  hasStripeCustomer: boolean;
  // Cleaner-specific
  serviceTownsCount: number;
  marketplaceActive: boolean;
  stripeConnectConnected: boolean;
  stripeConnectPayoutsEnabled: boolean;
  stripeConnectChargesEnabled: boolean;
  idVerified: boolean;
  backgroundCheckStatus: CleanerBackgroundCheckStatus;
  insuranceStatus: CleanerInsuranceStatus;
  // Activity
  activeJobsCount: number;
  completedJobsCount: number;
}

export interface AdminUsersDirectoryResponse {
  summary: {
    totalUsers: number;
    totalHosts: number;
    totalCleaners: number;
    healthyAccounts: number;
    needsAttentionAccounts: number;
    suspendedAccounts: number;
    activeSubscriptions: number;
    payoutReadyCleaners: number;
  };
  users: AdminUserHealthEntry[];
}

export async function listAdminUsers(db: Firestore): Promise<AdminUsersDirectoryResponse> {
  const [usersSnap, cleanersSnap, propertiesSnap, jobsSnap] = await Promise.all([
    db.collection('users').limit(300).get(),
    db.collection('cleanerProfiles').limit(300).get(),
    db.collection('properties').limit(500).get(),
    db.collection('jobs').limit(500).get(),
  ]);

  const cleanerByUid = new Map<string, CleanerProfile>();
  for (const d of cleanersSnap.docs) {
    const c = fromAdminSnapshot<CleanerProfile>(d);
    if (c) cleanerByUid.set(d.id, c);
  }

  const propStatsByHost = new Map<string, { count: number; icalCount: number }>();
  for (const d of propertiesSnap.docs) {
    const data = d.data() as { hostId?: string; icalUrl?: string };
    const hostId = String(data.hostId || '');
    if (!hostId) continue;
    const prev = propStatsByHost.get(hostId) || { count: 0, icalCount: 0 };
    prev.count += 1;
    if (data.icalUrl && String(data.icalUrl).trim()) prev.icalCount += 1;
    propStatsByHost.set(hostId, prev);
  }

  const jobStatsByUid = new Map<string, { active: number; completed: number }>();
  const bumpJob = (uid: string | undefined | null, isCompleted: boolean) => {
    if (!uid) return;
    const prev = jobStatsByUid.get(uid) || { active: 0, completed: 0 };
    if (isCompleted) prev.completed += 1;
    else prev.active += 1;
    jobStatsByUid.set(uid, prev);
  };
  for (const d of jobsSnap.docs) {
    const j = fromAdminSnapshot<Job>(d);
    if (!j || j.status === 'cancelled') continue;
    const isCompleted = j.status === 'completed' || j.status === 'paid';
    bumpJob(j.hostId, isCompleted);
    bumpJob(j.assignedCleanerId, isCompleted);
  }

  const users: AdminUserHealthEntry[] = [];
  let totalHosts = 0;
  let totalCleaners = 0;
  let healthyAccounts = 0;
  let needsAttentionAccounts = 0;
  let suspendedAccounts = 0;
  let activeSubscriptions = 0;
  let payoutReadyCleaners = 0;

  for (const d of usersSnap.docs) {
    const u = fromAdminSnapshot<
      UserAccount & { accountSuspended?: boolean; createdAt?: string }
    >(d);
    if (!u) continue;

    const uid = d.id;
    const isCleaner = u.role === 'cleaner';
    const suspended = Boolean(u.accountSuspended);
    const cleaner = isCleaner ? cleanerByUid.get(uid) : undefined;
    const propStats = propStatsByHost.get(uid) || { count: 0, icalCount: 0 };
    const jobStats = jobStatsByUid.get(uid) || { active: 0, completed: 0 };
    const healthIssues: string[] = [];

    let setupComplete = false;
    if (isCleaner) {
      totalCleaners += 1;
      const townsCount = cleaner?.serviceTowns?.length || 0;
      const payoutsReady = Boolean(u.stripeConnectPayoutsEnabled && u.stripeConnectChargesEnabled);
      if (payoutsReady) payoutReadyCleaners += 1;

      setupComplete = Boolean(cleaner && (townsCount > 0 || cleaner.marketplaceActive));
      if (!cleaner) {
        healthIssues.push('Missing cleaner profile');
      } else {
        if (townsCount === 0) healthIssues.push('No service towns configured');
        if (!cleaner.marketplaceActive) healthIssues.push('Profile hidden from directory');
        if (!cleaner.idVerified) healthIssues.push('ID not verified');
        if (cleaner.backgroundCheckStatus === 'pending') healthIssues.push('Background check pending');
        if (cleaner.insuranceStatus === 'pending') healthIssues.push('Insurance review pending');
      }
      if (!payoutsReady) {
        healthIssues.push(
          u.stripeConnectAccountId
            ? 'Stripe payouts incomplete'
            : 'Stripe payouts not connected'
        );
      }
    } else {
      totalHosts += 1;
      if (u.strSubscriptionStatus === 'active' || u.strSubscriptionStatus === 'trialing') {
        activeSubscriptions += 1;
      }
      setupComplete = propStats.count > 0;
      if (propStats.count === 0) {
        healthIssues.push('No property added yet');
      }
      if (u.strSubscriptionStatus === 'past_due' || u.strSubscriptionStatus === 'unpaid') {
        healthIssues.push(`Subscription ${u.strSubscriptionStatus}`);
      }
    }

    if (u.role === 'both' || u.role === 'host') {
      healthIssues.push(`Legacy role (${u.role}) pending migration`);
    }

    const healthStatus: AdminUserHealthStatus = suspended
      ? 'suspended'
      : healthIssues.length > 0
        ? 'needs_attention'
        : 'healthy';

    if (healthStatus === 'suspended') suspendedAccounts += 1;
    else if (healthStatus === 'needs_attention') needsAttentionAccounts += 1;
    else healthyAccounts += 1;

    users.push({
      uid,
      email: u.email || '',
      displayName: u.displayName || cleaner?.displayName || 'Unnamed user',
      role: isCleaner ? 'cleaner' : 'host',
      rawRole: u.role || 'customer',
      hostType: u.hostType,
      homeTown: cleaner?.homeTown || '',
      createdAt: typeof u.createdAt === 'string' ? u.createdAt : undefined,
      suspended,
      setupComplete,
      healthStatus,
      healthIssues,
      propertyCount: propStats.count,
      icalSyncedCount: propStats.icalCount,
      strSubscriptionStatus: u.strSubscriptionStatus || 'none',
      strSubscriptionPlan: u.strSubscriptionPlan || 'none',
      hasStripeCustomer: Boolean(u.stripeCustomerId),
      serviceTownsCount: cleaner?.serviceTowns?.length || 0,
      marketplaceActive: Boolean(cleaner?.marketplaceActive),
      stripeConnectConnected: Boolean(u.stripeConnectAccountId),
      stripeConnectPayoutsEnabled: Boolean(u.stripeConnectPayoutsEnabled),
      stripeConnectChargesEnabled: Boolean(u.stripeConnectChargesEnabled),
      idVerified: Boolean(cleaner?.idVerified),
      backgroundCheckStatus: cleaner?.backgroundCheckStatus || 'none',
      insuranceStatus: cleaner?.insuranceStatus || 'none',
      activeJobsCount: jobStats.active,
      completedJobsCount: Math.max(jobStats.completed, cleaner?.completedJobsCount || 0),
    });
  }

  users.sort((a, b) => {
    const rank = (s: AdminUserHealthStatus) => (s === 'suspended' ? 2 : s === 'needs_attention' ? 1 : 0);
    if (rank(a.healthStatus) !== rank(b.healthStatus)) {
      return rank(b.healthStatus) - rank(a.healthStatus);
    }
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  return {
    summary: {
      totalUsers: users.length,
      totalHosts,
      totalCleaners,
      healthyAccounts,
      needsAttentionAccounts,
      suspendedAccounts,
      activeSubscriptions,
      payoutReadyCleaners,
    },
    users,
  };
}
