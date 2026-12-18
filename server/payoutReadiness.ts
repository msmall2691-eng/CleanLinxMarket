/**
 * Cleaners are paid through Stripe Connect. A host can only pay by card once the
 * cleaner's Connect account can take charges and send payouts, so LINX checks this
 * before anyone books, offers or accepts a job.
 *
 * The check is switched on whenever Stripe is configured (STRIPE_SECRET_KEY set).
 * Set LINX_REQUIRE_CLEANER_PAYOUTS=false to turn it off without removing Stripe.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import type { UserAccount } from '../src/types/linx.ts';
import { InstantBookingError } from './instantBookingService.ts';

export function isPayoutGateEnabled(): boolean {
  if (!(process.env.STRIPE_SECRET_KEY || '').trim()) return false;
  return (process.env.LINX_REQUIRE_CLEANER_PAYOUTS || '').trim().toLowerCase() !== 'false';
}

export function isCleanerPayoutReady(account: UserAccount | null | undefined): boolean {
  return Boolean(
    account?.stripeConnectAccountId &&
      account.stripeConnectChargesEnabled &&
      account.stripeConnectPayoutsEnabled
  );
}

export const CLEANER_PAYOUTS_NOT_READY_FOR_HOST =
  "This cleaner hasn't finished setting up payouts yet, so they can't be booked right now. Please pick another cleaner or try again later.";

export const CLEANER_PAYOUTS_NOT_READY_FOR_CLEANER =
  'Set up payouts first so you can get paid. Open Earnings and tap "Set up payouts", then accept this job.';

/**
 * Throws 409 CLEANER_PAYOUTS_NOT_READY when the gate is on and the cleaner can't be paid.
 * `perspective` picks the wording: the host trying to book, or the cleaner accepting.
 */
export async function assertCleanerPayoutReady(
  getAccount: (uid: string) => Promise<UserAccount | null>,
  cleanerId: string,
  perspective: 'host' | 'cleaner'
): Promise<void> {
  if (!isPayoutGateEnabled()) return;
  const account = await getAccount(cleanerId);
  if (isCleanerPayoutReady(account)) return;
  throw new InstantBookingError(
    409,
    'CLEANER_PAYOUTS_NOT_READY',
    perspective === 'host' ? CLEANER_PAYOUTS_NOT_READY_FOR_HOST : CLEANER_PAYOUTS_NOT_READY_FOR_CLEANER
  );
}

/**
 * Copies the cleaner's payout readiness onto their public directory profile, so host
 * search can show who is bookable without reading private account data.
 * Does nothing if the cleaner has no directory profile.
 */
export async function mirrorPayoutReadyToProfile(
  db: Firestore,
  uid: string,
  ready: boolean
): Promise<void> {
  const ref = db.collection('cleanerProfiles').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) return;
  // With the check switched off, nobody is marked unbookable for payouts.
  ready = ready || !isPayoutGateEnabled();
  if (snap.get('payoutsReady') === ready) return;
  await ref.set({ payoutsReady: ready, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

/**
 * One pass over every cleaner profile, filling in payoutsReady from the account.
 * Runs once at server start so profiles made before this flag existed get it.
 * With the check switched off, every profile is marked ready, so turning the check
 * off (LINX_REQUIRE_CLEANER_PAYOUTS=false) lets those cleaners be booked again.
 */
export async function backfillPayoutReadyFlags(db: Firestore): Promise<number> {
  const profiles = await db.collection('cleanerProfiles').select('payoutsReady').get();
  let updated = 0;
  for (const doc of profiles.docs) {
    const accountSnap = await db.collection('users').doc(doc.id).get();
    const ready =
      !isPayoutGateEnabled() ||
      isCleanerPayoutReady(accountSnap.exists ? (accountSnap.data() as UserAccount) : null);
    if (doc.get('payoutsReady') !== ready) {
      await doc.ref.set({ payoutsReady: ready }, { merge: true });
      updated += 1;
    }
  }
  return updated;
}
