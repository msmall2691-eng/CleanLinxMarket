import Stripe from 'stripe';
import { createHash } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  FIELD_LIMITS,
  getStateFromLocation,
  isCleanerAccountRole,
  isCustomerAccountRole,
  type Job,
  type Property,
  type StripeSubscriptionStatus,
  type UserAccount,
} from '../src/types/linx.ts';
import { InstantBookingError } from './instantBookingService.ts';
import { fromAdminSnapshot } from './adminAdapters.ts';
import { mirrorPayoutReadyToProfile } from './payoutReadiness.ts';

let cachedStripe: Stripe | null = null;
let cachedStripeKey = '';

export interface StripeReadiness {
  configured: boolean;
  webhookConfigured: boolean;
  strPriceConfigured: boolean;
  homePassPriceConfigured: boolean;
}

export function getStripeReadiness(): StripeReadiness {
  return {
    configured: Boolean((process.env.STRIPE_SECRET_KEY || '').trim()),
    webhookConfigured: Boolean((process.env.STRIPE_WEBHOOK_SECRET || '').trim()),
    strPriceConfigured: Boolean((process.env.STRIPE_STR_PRICE_ID || '').trim()),
    homePassPriceConfigured: Boolean((process.env.STRIPE_HOME_PASS_PRICE_ID || '').trim()),
  };
}

export function getStripeClient(): Stripe {
  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!key) {
    throw new InstantBookingError(
      503,
      'STRIPE_NOT_CONFIGURED',
      "Card payments aren't turned on yet. Please try again later."
    );
  }
  if (!cachedStripe || cachedStripeKey !== key) {
    cachedStripe = new Stripe(key);
    cachedStripeKey = key;
  }
  return cachedStripe;
}

/**
 * Prevents open redirects by guaranteeing Stripe success/cancel/return URLs
 * always resolve to an allowlisted LINX origin.
 */
export function resolveSafeReturnOrigin(
  requestOrigin: string | undefined,
  allowedOrigins: Set<string>
): string {
  const tryOrigin = (raw?: string): string | null => {
    if (!raw) return null;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return parsed.origin;
    } catch {
      return null;
    }
  };

  const reqOrig = tryOrigin(requestOrigin);
  if (reqOrig && allowedOrigins.has(reqOrig.toLowerCase())) {
    return reqOrig;
  }
  const appOrig = tryOrigin(process.env.APP_URL);
  if (appOrig) return appOrig;

  const firstAllowed = Array.from(allowedOrigins)[0];
  if (firstAllowed) return firstAllowed;
  return 'http://localhost:3000';
}

export function computeServerJobCheckoutAmounts(params: {
  agreedPriceUsd: number;
  /** True only when the host's plan covers this kind of job (see hostBookingFeeWaived). */
  hostBookingFeeWaived: boolean;
}): {
  agreedPriceCents: number;
  hostBookingFeeCents: number;
  cleanerPlatformFeeCents: number;
  applicationFeeCents: number;
  cleanerNetCents: number;
  customerTotalCents: number;
} {
  const agreedPriceCents = Math.max(100, Math.round(params.agreedPriceUsd * 100));
  const hostBookingFeeCents = params.hostBookingFeeWaived
    ? 0
    : Math.round(FIELD_LIMITS.residentialPerJobFee * 100);
  const cleanerPlatformFeeCents = Math.round(
    (agreedPriceCents * FIELD_LIMITS.flatCleanerFeePct) / 100
  );
  const cleanerNetCents = Math.max(0, agreedPriceCents - cleanerPlatformFeeCents);
  const applicationFeeCents = cleanerPlatformFeeCents + hostBookingFeeCents;
  const customerTotalCents = agreedPriceCents + hostBookingFeeCents;

  return {
    agreedPriceCents,
    hostBookingFeeCents,
    cleanerPlatformFeeCents,
    applicationFeeCents,
    cleanerNetCents,
    customerTotalCents,
  };
}

function hasActiveSubscription(account: UserAccount | null): boolean {
  return (
    account?.strSubscriptionStatus === 'active' ||
    account?.strSubscriptionStatus === 'trialing'
  );
}

/**
 * A job is an STR turnover when its property is a short-term rental. Jobs do
 * not store the property type, so the property doc decides; when it is gone,
 * the job's own clean type / calendar source stand in.
 */
export function isStrJob(
  job: Pick<Job, 'cleanType' | 'source'>,
  property: Pick<Property, 'propertyType'> | null
): boolean {
  if (property) return property.propertyType === 'airbnb_str';
  return job.cleanType === 'turnover' || job.source === 'airbnb_ical';
}

/**
 * The per-booking fee is waived only by the plan that covers that kind of job:
 * Home Pass covers residential cleans, STR Pro covers short-term-rental
 * turnovers. Any other combination, or no live subscription, pays the fee.
 */
export function hostBookingFeeWaived(account: UserAccount | null, jobIsStr: boolean): boolean {
  if (!hasActiveSubscription(account)) return false;
  const plan = account?.strSubscriptionPlan;
  return jobIsStr ? plan === 'str_pro' : plan === 'home_pass';
}

async function loadJobProperty(db: Firestore, job: Job): Promise<Property | null> {
  if (!job.propertyId) return null;
  const snap = await db.collection('properties').doc(job.propertyId).get();
  return fromAdminSnapshot<Property>(snap);
}

async function ensureStripeCustomerId(
  db: Firestore,
  stripe: Stripe,
  account: UserAccount
): Promise<string> {
  if (account.stripeCustomerId) return account.stripeCustomerId;
  const customer = await stripe.customers.create({
    email: account.email,
    name: account.displayName,
    metadata: { linxUid: account.uid },
  }, { idempotencyKey: `linx:customer:${account.uid}` });
  await db.collection('users').doc(account.uid).set(
    {
      stripeCustomerId: customer.id,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  return customer.id;
}

export async function createCleanerConnectOnboardingLink(params: {
  db: Firestore;
  uid: string;
  returnOrigin: string;
}): Promise<{
  accountId: string;
  onboardingUrl: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}> {
  const stripe = getStripeClient();
  const userSnap = await params.db.collection('users').doc(params.uid).get();
  const account = fromAdminSnapshot<UserAccount>(userSnap);
  if (!account || !isCleanerAccountRole(account.role)) {
    throw new InstantBookingError(
      403,
      'CLEANER_ACCOUNT_REQUIRED',
      'Only independent cleaner accounts can connect Stripe payouts.'
    );
  }

  let connectId = account.stripeConnectAccountId || '';
  let chargesEnabled = Boolean(account.stripeConnectChargesEnabled);
  let payoutsEnabled = Boolean(account.stripeConnectPayoutsEnabled);

  if (!connectId) {
    const created = await stripe.accounts.create({
      type: 'express',
      country: 'US',
      email: account.email || undefined,
      business_type: 'individual',
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      metadata: {
        linxUid: account.uid,
      },
    }, { idempotencyKey: `linx:connect-account:${account.uid}` });
    connectId = created.id;
    chargesEnabled = Boolean(created.charges_enabled);
    payoutsEnabled = Boolean(created.payouts_enabled);

    await params.db.collection('users').doc(account.uid).set(
      {
        stripeConnectAccountId: connectId,
        stripeConnectChargesEnabled: chargesEnabled,
        stripeConnectPayoutsEnabled: payoutsEnabled,
        stripeConnectDetailsSubmitted: Boolean(created.details_submitted),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  const link = await stripe.accountLinks.create({
    account: connectId,
    refresh_url: `${params.returnOrigin}/?stripe_connect=refresh`,
    return_url: `${params.returnOrigin}/?stripe_connect=return`,
    type: 'account_onboarding',
  });

  return {
    accountId: connectId,
    onboardingUrl: link.url,
    chargesEnabled,
    payoutsEnabled,
  };
}

export async function syncCleanerConnectAccountStatus(params: {
  db: Firestore;
  uid: string;
}): Promise<{
  connected: boolean;
  accountId: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  stripeConfigured: boolean;
}> {
  const readiness = getStripeReadiness();
  const userSnap = await params.db.collection('users').doc(params.uid).get();
  const account = fromAdminSnapshot<UserAccount>(userSnap);
  if (!account || !isCleanerAccountRole(account.role)) {
    throw new InstantBookingError(
      403,
      'CLEANER_ACCOUNT_REQUIRED',
      'Only cleaner accounts have Stripe Connect payout status.'
    );
  }

  if (!account.stripeConnectAccountId || !readiness.configured) {
    return {
      connected: Boolean(account.stripeConnectAccountId),
      accountId: account.stripeConnectAccountId || null,
      chargesEnabled: Boolean(account.stripeConnectChargesEnabled),
      payoutsEnabled: Boolean(account.stripeConnectPayoutsEnabled),
      detailsSubmitted: Boolean(account.stripeConnectDetailsSubmitted),
      stripeConfigured: readiness.configured,
    };
  }

  const stripe = getStripeClient();
  const acct = await stripe.accounts.retrieve(account.stripeConnectAccountId);
  const chargesEnabled = Boolean(acct.charges_enabled);
  const payoutsEnabled = Boolean(acct.payouts_enabled);
  const detailsSubmitted = Boolean(acct.details_submitted);

  await params.db.collection('users').doc(params.uid).set(
    {
      stripeConnectChargesEnabled: chargesEnabled,
      stripeConnectPayoutsEnabled: payoutsEnabled,
      stripeConnectDetailsSubmitted: detailsSubmitted,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  await mirrorPayoutReadyToProfile(params.db, params.uid, chargesEnabled && payoutsEnabled);

  return {
    connected: true,
    accountId: acct.id,
    chargesEnabled,
    payoutsEnabled,
    detailsSubmitted,
    stripeConfigured: true,
  };
}

export async function createJobPaymentCheckoutSession(params: {
  db: Firestore;
  uid: string;
  jobId: string;
  returnOrigin: string;
}): Promise<{
  checkoutUrl: string;
  sessionId: string;
  customerTotalCents: number;
  hostBookingFeeCents: number;
  cleanerNetCents: number;
}> {
  const stripe = getStripeClient();
  const [jobSnap, hostSnap] = await Promise.all([
    params.db.collection('jobs').doc(params.jobId).get(),
    params.db.collection('users').doc(params.uid).get(),
  ]);

  const job = fromAdminSnapshot<Job>(jobSnap);
  if (!job) {
    throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Cleaning job not found.');
  }
  if (job.hostId !== params.uid) {
    throw new InstantBookingError(
      403,
      'FORBIDDEN',
      'Only the customer who owns this job can initiate payment.'
    );
  }
  if (!['hired', 'on_the_way', 'arrived', 'completed'].includes(job.status)) {
    throw new InstantBookingError(
      409,
      'INVALID_JOB_STATE',
      'Payment checkout is only available for confirmed or completed cleanings.'
    );
  }
  if (job.paymentStatus === 'captured' || job.status === 'paid') {
    throw new InstantBookingError(409, 'ALREADY_PAID', 'This job has already been paid.');
  }
  if (!job.assignedCleanerId) {
    throw new InstantBookingError(
      409,
      'NO_ASSIGNED_CLEANER',
      'A cleaner must be assigned before payment can be processed.'
    );
  }

  const hostAccount = fromAdminSnapshot<UserAccount>(hostSnap);
  if (!hostAccount || !isCustomerAccountRole(hostAccount.role)) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Customer account is required.');
  }

  const cleanerSnap = await params.db.collection('users').doc(job.assignedCleanerId).get();
  const cleanerAccount = fromAdminSnapshot<UserAccount>(cleanerSnap);

  const jobProperty = await loadJobProperty(params.db, job);
  const amounts = computeServerJobCheckoutAmounts({
    agreedPriceUsd: job.agreedPrice || job.postedPrice,
    hostBookingFeeWaived: hostBookingFeeWaived(hostAccount, isStrJob(job, jobProperty)),
  });

  const customerId = await ensureStripeCustomerId(params.db, stripe, hostAccount);

  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    {
      price_data: {
        currency: 'usd',
        unit_amount: amounts.agreedPriceCents,
        product_data: {
          name: `LINX Cleaning — ${job.propertyName}`,
          description: `${job.scheduledDate} (${job.timeWindow}) · Cleaner: ${job.assignedCleanerName || 'Solo Cleaner'}`,
        },
      },
      quantity: 1,
    },
  ];

  if (amounts.hostBookingFeeCents > 0) {
    lineItems.push({
      price_data: {
        currency: 'usd',
        unit_amount: amounts.hostBookingFeeCents,
        product_data: {
          name: 'LINX Booking Protection Fee',
          description: 'Flat per-booking platform fee ($0 with STR or Home Pass subscription)',
        },
      },
      quantity: 1,
    });
  }

  const cleanerReadyForTransfer = Boolean(
    cleanerAccount?.stripeConnectAccountId &&
      cleanerAccount.stripeConnectChargesEnabled &&
      cleanerAccount.stripeConnectPayoutsEnabled
  );

  if (!cleanerReadyForTransfer || !cleanerAccount?.stripeConnectAccountId) {
    // Without a connected account there is no destination for the cleaner's share, and
    // nothing later transfers it - so charging now would strand their pay on the platform.
    // Tell the cleaner in the app (once per job) so the host's message is true.
    if (job.assignedCleanerId) {
      const notifId = `notif_payout_setup_${job.id}`;
      await params.db
        .collection('notifications')
        .doc(notifId)
        .set(
          {
            notificationId: notifId,
            recipientUid: job.assignedCleanerId,
            actorUid: params.uid,
            type: 'verification_updated',
            jobId: job.id,
            title: 'Set up payouts to get paid',
            body: `${job.hostName || 'Your host'} is ready to pay for ${job.propertyName || 'your clean'}. Open Earnings and tap "Set up payouts" so the money can reach your bank.`,
            read: false,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        )
        .catch(() => undefined);
    }
    throw new InstantBookingError(
      409,
      'CLEANER_PAYOUTS_NOT_READY',
      "Your cleaner hasn't finished setting up payouts yet. We've sent them a reminder in LINX; you can pay as soon as they finish."
    );
  }

  const paymentIntentData: Stripe.Checkout.SessionCreateParams.PaymentIntentData = {
    metadata: {
      linxPaymentKind: 'job_payment',
      jobId: job.id,
      hostId: job.hostId,
      cleanerId: job.assignedCleanerId,
      hostBookingFeeCents: String(amounts.hostBookingFeeCents),
      cleanerPlatformFeeCents: String(amounts.cleanerPlatformFeeCents),
      cleanerNetCents: String(amounts.cleanerNetCents),
    },
    ...(cleanerReadyForTransfer && cleanerAccount?.stripeConnectAccountId
      ? {
          application_fee_amount: amounts.applicationFeeCents,
          transfer_data: {
            destination: cleanerAccount.stripeConnectAccountId,
          },
        }
      : {}),
  };

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer: customerId,
    line_items: lineItems,
    payment_intent_data: paymentIntentData,
    metadata: {
      linxPaymentKind: 'job_payment',
      jobId: job.id,
      hostId: job.hostId,
      cleanerId: job.assignedCleanerId,
    },
    success_url: `${params.returnOrigin}/?payment=success&jobId=${encodeURIComponent(job.id)}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${params.returnOrigin}/?payment=cancelled&jobId=${encodeURIComponent(job.id)}`,
  }, {
    // Same job + same amount within Stripe's 24h window returns the same session instead of a
    // second one, so a double-click or retried request cannot open two payable checkouts.
    idempotencyKey: `linx:job-checkout:v2:${job.id}:${amounts.applicationFeeCents}:${amounts.cleanerNetCents}:${amounts.hostBookingFeeCents}`,
  });

  if (!session.url) {
    throw new InstantBookingError(503, 'STRIPE_SESSION_FAILED', 'Stripe did not return a checkout URL.');
  }

  return {
    checkoutUrl: session.url,
    sessionId: session.id,
    customerTotalCents: amounts.customerTotalCents,
    hostBookingFeeCents: amounts.hostBookingFeeCents,
    cleanerNetCents: amounts.cleanerNetCents,
  };
}

/** Stripe idempotency keys must be stable for a retry but unique per distinct request. */
function stableHash(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 32);
}

const CHECKOUT_IDEMPOTENCY_WINDOW_MS = 5 * 60 * 1000;

/**
 * A double-click or a retried request within the window maps to the same Stripe
 * session instead of a second one. A different amount or note is a new request.
 */
export function buildTipCheckoutIdempotencyKey(
  jobId: string,
  uid: string,
  tipCents: number,
  tipNote: string,
  now: number = Date.now()
): string {
  const bucket = Math.floor(now / CHECKOUT_IDEMPOTENCY_WINDOW_MS);
  return `linx:tip:${stableHash(`${jobId}|${uid}|${tipCents}|${tipNote}|${bucket}`)}`;
}

export function buildSubscriptionCheckoutIdempotencyKey(
  uid: string,
  plan: 'str_pro' | 'home_pass',
  quantity: number,
  now: number = Date.now()
): string {
  const bucket = Math.floor(now / CHECKOUT_IDEMPOTENCY_WINDOW_MS);
  return `linx:sub:${stableHash(`${uid}|${plan}|${quantity}|${bucket}`)}`;
}

/**
 * True when the customer already holds a live subscription for this plan. Checked
 * against Stripe, not only our mirror, so a webhook that has not landed yet still
 * blocks a second subscription.
 */
export async function hasLiveSubscriptionForPlan(
  stripe: Pick<Stripe, 'subscriptions'>,
  customerId: string,
  plan: 'str_pro' | 'home_pass',
  priceId: string
): Promise<boolean> {
  const live = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete']);
  const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 });
  return subs.data.some((sub) => {
    if (!live.has(sub.status)) return false;
    if (sub.metadata?.plan === plan) return true;
    return (sub.items?.data || []).some((item) => item.price?.id === priceId);
  });
}

export async function createJobTipCheckoutSession(params: {
  db: Firestore;
  uid: string;
  jobId: string;
  tipAmountUsd: number;
  tipNote?: string;
  returnOrigin: string;
}): Promise<{ checkoutUrl: string; sessionId: string; tipCents: number }> {
  const stripe = getStripeClient();
  const amount = Number(params.tipAmountUsd);
  if (
    !Number.isFinite(amount) ||
    amount < FIELD_LIMITS.tipMin ||
    amount > FIELD_LIMITS.tipMax
  ) {
    throw new InstantBookingError(
      400,
      'INVALID_TIP_AMOUNT',
      `Tip amount must be between $${FIELD_LIMITS.tipMin} and $${FIELD_LIMITS.tipMax}.`
    );
  }

  const [jobSnap, hostSnap] = await Promise.all([
    params.db.collection('jobs').doc(params.jobId).get(),
    params.db.collection('users').doc(params.uid).get(),
  ]);
  const job = fromAdminSnapshot<Job>(jobSnap);
  if (!job) throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Cleaning job not found.');
  if (job.hostId !== params.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner can tip the cleaner.');
  }
  if (!['completed', 'paid'].includes(job.status)) {
    throw new InstantBookingError(
      409,
      'INVALID_JOB_STATE',
      'Tips can only be sent after a cleaning is completed.'
    );
  }
  if (!job.assignedCleanerId) {
    throw new InstantBookingError(409, 'NO_ASSIGNED_CLEANER', 'No assigned cleaner on this job.');
  }

  const hostAccount = fromAdminSnapshot<UserAccount>(hostSnap);
  if (!hostAccount) throw new InstantBookingError(403, 'FORBIDDEN', 'Account not found.');

  const cleanerSnap = await params.db.collection('users').doc(job.assignedCleanerId).get();
  const cleanerAccount = fromAdminSnapshot<UserAccount>(cleanerSnap);
  const customerId = await ensureStripeCustomerId(params.db, stripe, hostAccount);
  const tipCents = Math.round(amount * 100);
  const safeNote = String(params.tipNote || '').trim().slice(0, FIELD_LIMITS.tipNote);

  const cleanerReadyForTransfer = Boolean(
    cleanerAccount?.stripeConnectAccountId &&
      cleanerAccount.stripeConnectChargesEnabled &&
      cleanerAccount.stripeConnectPayoutsEnabled
  );

  if (!cleanerReadyForTransfer || !cleanerAccount?.stripeConnectAccountId) {
    throw new InstantBookingError(
      409,
      'CLEANER_PAYOUTS_NOT_READY',
      'Your cleaner has not finished setting up payouts yet, so a tip cannot reach them right now.'
    );
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer: customerId,
    line_items: [
      {
        price_data: {
          currency: 'usd',
          unit_amount: tipCents,
          product_data: {
            name: `Direct Tip for ${job.assignedCleanerName || 'Your Cleaner'}`,
            description: '100% pass-through gratuity ($0 LINX platform fee)',
          },
        },
        quantity: 1,
      },
    ],
    payment_intent_data: {
      metadata: {
        linxPaymentKind: 'job_tip',
        jobId: job.id,
        hostId: job.hostId,
        cleanerId: job.assignedCleanerId,
        tipCents: String(tipCents),
        tipNote: safeNote,
      },
      ...(cleanerReadyForTransfer && cleanerAccount?.stripeConnectAccountId
        ? {
            application_fee_amount: 0,
            transfer_data: {
              destination: cleanerAccount.stripeConnectAccountId,
            },
          }
        : {}),
    },
    metadata: {
      linxPaymentKind: 'job_tip',
      jobId: job.id,
      hostId: job.hostId,
      cleanerId: job.assignedCleanerId,
      tipCents: String(tipCents),
      tipNote: safeNote,
    },
    success_url: `${params.returnOrigin}/?tip=success&jobId=${encodeURIComponent(job.id)}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${params.returnOrigin}/?tip=cancelled&jobId=${encodeURIComponent(job.id)}`,
  }, { idempotencyKey: buildTipCheckoutIdempotencyKey(job.id, params.uid, tipCents, safeNote) });

  if (!session.url) {
    throw new InstantBookingError(503, 'STRIPE_SESSION_FAILED', 'Stripe did not return a checkout URL.');
  }
  return { checkoutUrl: session.url, sessionId: session.id, tipCents };
}

/** STR Pro quantity bounds: Stripe rejects 0, and 50 is the per-host property cap. */
export const STR_PRO_MIN_QUANTITY = 1;
export const STR_PRO_MAX_QUANTITY = 50;

/**
 * The number of listings an STR Pro host is billed for: short-term-rental
 * properties with a connected calendar. This is the same count the host sees
 * in the billing panel (LedgerView), so the invoice matches the screen.
 */
export async function countBillableStrProperties(db: Firestore, uid: string): Promise<number> {
  const snap = await db
    .collection('properties')
    .where('hostId', '==', uid)
    .where('propertyType', '==', 'airbnb_str')
    .where('icalConnected', '==', true)
    .get();
  return snap.size;
}

export function clampStrProQuantity(count: number): number {
  const n = Math.floor(Number(count) || 0);
  return Math.max(STR_PRO_MIN_QUANTITY, Math.min(STR_PRO_MAX_QUANTITY, n));
}

export async function createSubscriptionCheckoutSession(params: {
  db: Firestore;
  uid: string;
  plan: 'str_pro' | 'home_pass';
  returnOrigin: string;
}): Promise<{ checkoutUrl: string; sessionId: string }> {
  const stripe = getStripeClient();
  const priceId =
    params.plan === 'str_pro'
      ? (process.env.STRIPE_STR_PRICE_ID || '').trim()
      : (process.env.STRIPE_HOME_PASS_PRICE_ID || '').trim();

  if (!priceId) {
    throw new InstantBookingError(
      503,
      'STRIPE_PRICE_NOT_CONFIGURED',
      params.plan === 'str_pro'
        ? 'STR Pro subscription price (STRIPE_STR_PRICE_ID) is not configured on the server yet.'
        : 'Home Pass subscription price (STRIPE_HOME_PASS_PRICE_ID) is not configured on the server yet.'
    );
  }

  const userSnap = await params.db.collection('users').doc(params.uid).get();
  const account = fromAdminSnapshot<UserAccount>(userSnap);
  if (!account || !isCustomerAccountRole(account.role)) {
    throw new InstantBookingError(
      403,
      'CUSTOMER_ACCOUNT_REQUIRED',
      'Only customer/host accounts can subscribe to STR Pro or Home Pass.'
    );
  }

  const customerId = await ensureStripeCustomerId(params.db, stripe, account);
  // The client used to send this count; the server now derives it, so a host
  // cannot subscribe for 1 listing while running 10.
  const quantity =
    params.plan === 'str_pro'
      ? clampStrProQuantity(await countBillableStrProperties(params.db, params.uid))
      : 1;

  if (await hasLiveSubscriptionForPlan(stripe, customerId, params.plan, priceId)) {
    throw new InstantBookingError(
      409,
      'SUBSCRIPTION_ALREADY_ACTIVE',
      params.plan === 'str_pro'
        ? 'You already have an STR Pro subscription. Use Manage billing to change your listing count.'
        : 'You already have a Home Pass subscription. Use Manage billing to make changes.'
    );
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: customerId,
    line_items: [{ price: priceId, quantity }],
    subscription_data: {
      metadata: {
        linxUid: account.uid,
        plan: params.plan,
      },
    },
    metadata: {
      linxPaymentKind: 'subscription',
      linxUid: account.uid,
      plan: params.plan,
    },
    success_url: `${params.returnOrigin}/?billing=success`,
    cancel_url: `${params.returnOrigin}/?billing=cancelled`,
  }, { idempotencyKey: buildSubscriptionCheckoutIdempotencyKey(account.uid, params.plan, quantity) });

  if (!session.url) {
    throw new InstantBookingError(503, 'STRIPE_SESSION_FAILED', 'Stripe did not return a subscription checkout URL.');
  }

  return { checkoutUrl: session.url, sessionId: session.id };
}

type StripeSubscriptionsClient = Pick<Stripe, 'subscriptions'>;

const LIVE_SUBSCRIPTION_STATUSES = new Set(['active', 'trialing', 'past_due']);

/** The host's live STR Pro subscription, by plan metadata or by price id. */
export function pickStrProSubscription(
  subs: Stripe.Subscription[],
  strPriceId: string
): Stripe.Subscription | null {
  return (
    subs.find((sub) => {
      if (!LIVE_SUBSCRIPTION_STATUSES.has(sub.status)) return false;
      if (sub.metadata?.plan === 'str_pro') return true;
      if (sub.metadata?.plan === 'home_pass') return false;
      return Boolean(strPriceId) && (sub.items?.data || []).some((it) => it.price?.id === strPriceId);
    }) || null
  );
}

export type StrProQuantityReconcileResult =
  | { outcome: 'skipped'; reason: 'no_str_pro_subscription' | 'no_stripe_customer' | 'stripe_not_configured' | 'subscription_not_found' }
  | { outcome: 'unchanged'; subscriptionId: string; quantity: number; billableCount: number }
  | { outcome: 'updated'; subscriptionId: string; previousQuantity: number; quantity: number; billableCount: number };

/**
 * Keeps the STR Pro quantity equal to the host's billable listing count.
 *
 * Safe to call from anywhere properties change: it does nothing for hosts
 * without a live STR Pro subscription, and nothing when the quantity already
 * matches. The quantity never drops below 1 (Stripe rejects 0); a host with
 * no connected listings stays at 1 until they cancel in the billing portal.
 * A change is prorated so the host pays only for the days each listing was on.
 */
export async function reconcileStrProSubscriptionQuantity(params: {
  db: Firestore;
  uid: string;
  stripe?: StripeSubscriptionsClient;
  logger?: Pick<Console, 'log' | 'warn'>;
}): Promise<StrProQuantityReconcileResult> {
  const logger = params.logger || console;
  const userSnap = await params.db.collection('users').doc(params.uid).get();
  const account = fromAdminSnapshot<UserAccount>(userSnap);
  if (!account || !hasActiveSubscription(account) || account.strSubscriptionPlan !== 'str_pro') {
    return { outcome: 'skipped', reason: 'no_str_pro_subscription' };
  }
  if (!account.stripeCustomerId) {
    return { outcome: 'skipped', reason: 'no_stripe_customer' };
  }

  let stripe = params.stripe;
  if (!stripe) {
    try {
      stripe = getStripeClient();
    } catch {
      return { outcome: 'skipped', reason: 'stripe_not_configured' };
    }
  }

  const strPriceId = (process.env.STRIPE_STR_PRICE_ID || '').trim();
  const list = await stripe.subscriptions.list({
    customer: account.stripeCustomerId,
    status: 'all',
    limit: 100,
  });
  const sub = pickStrProSubscription(list.data, strPriceId);
  const item = sub?.items?.data?.[0];
  if (!sub || !item) {
    return { outcome: 'skipped', reason: 'subscription_not_found' };
  }

  const billableCount = await countBillableStrProperties(params.db, params.uid);
  const desired = clampStrProQuantity(billableCount);
  const current = typeof item.quantity === 'number' ? item.quantity : 1;

  if (current === desired) {
    return { outcome: 'unchanged', subscriptionId: sub.id, quantity: current, billableCount };
  }

  await stripe.subscriptions.update(
    sub.id,
    {
      items: [{ id: item.id, quantity: desired }],
      proration_behavior: 'create_prorations',
    },
    // Keyed on the transition, so a retry of the same change is a no-op but
    // a later move back to this quantity is still applied.
    { idempotencyKey: `linx:subqty:${stableHash(`${sub.id}|${current}->${desired}`)}` }
  );
  await params.db.collection('users').doc(params.uid).set(
    { strSubscriptionQuantity: desired, updatedAt: FieldValue.serverTimestamp() },
    { merge: true }
  );
  logger.log(
    `[billing] STR Pro quantity for ${params.uid} (${sub.id}): ${current} -> ${desired} (billable listings: ${billableCount})`
  );
  return { outcome: 'updated', subscriptionId: sub.id, previousQuantity: current, quantity: desired, billableCount };
}

/**
 * Hourly safety net: reconciles every host with a live STR Pro subscription,
 * catching property changes made directly from the app (create, delete,
 * calendar disconnect) that did not go through a server route.
 */
export async function reconcileAllStrProSubscriptions(
  db: Firestore,
  options: { stripe?: StripeSubscriptionsClient; logger?: Pick<Console, 'log' | 'warn'> } = {}
): Promise<{ hosts: number; updated: number; failed: number }> {
  const logger = options.logger || console;
  const snap = await db.collection('users').where('strSubscriptionPlan', '==', 'str_pro').get();
  let updated = 0;
  let failed = 0;
  for (const doc of snap.docs) {
    try {
      const result = await reconcileStrProSubscriptionQuantity({ db, uid: doc.id, stripe: options.stripe, logger });
      if (result.outcome === 'updated') updated += 1;
    } catch (err) {
      failed += 1;
      logger.warn(
        `[billing] STR Pro quantity reconcile failed for ${doc.id}:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }
  return { hosts: snap.size, updated, failed };
}

export async function createCustomerBillingPortalSession(params: {
  db: Firestore;
  uid: string;
  returnOrigin: string;
}): Promise<{ portalUrl: string }> {
  const stripe = getStripeClient();
  const userSnap = await params.db.collection('users').doc(params.uid).get();
  const account = fromAdminSnapshot<UserAccount>(userSnap);
  if (!account) {
    throw new InstantBookingError(404, 'ACCOUNT_NOT_FOUND', 'User account not found.');
  }
  const customerId = await ensureStripeCustomerId(params.db, stripe, account);
  const portal = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: `${params.returnOrigin}/?billing=portal_return`,
  });
  return { portalUrl: portal.url };
}

export async function refundStripeJobPayment(params: {
  db: Firestore;
  jobId: string;
  actorUid: string;
  isAdmin: boolean;
  amountCents?: number;
  reason?: string;
}): Promise<{ refundId: string; status: 'refunded' | 'partially_refunded'; amountCents: number }> {
  const stripe = getStripeClient();
  const jobRef = params.db.collection('jobs').doc(params.jobId);
  const jobSnap = await jobRef.get();
  const job = fromAdminSnapshot<Job>(jobSnap);
  if (!job) {
    throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Cleaning job not found.');
  }
  if (!params.isAdmin && job.hostId !== params.actorUid) {
    throw new InstantBookingError(
      403,
      'FORBIDDEN',
      'Only the job owner or a platform admin can issue a refund.'
    );
  }
  if (!params.isAdmin && !['hired', 'cancelled'].includes(job.status)) {
    throw new InstantBookingError(
      409,
      'REFUND_REQUIRES_ADMIN',
      'Refunds after cleaning starts require platform support review.'
    );
  }
  if (!job.stripePaymentIntentId) {
    throw new InstantBookingError(
      409,
      'NO_STRIPE_PAYMENT',
      'This job does not have a live Stripe payment intent to refund.'
    );
  }

  const requestedAmount =
    params.amountCents !== undefined && Number.isFinite(params.amountCents)
      ? Math.max(100, Math.round(params.amountCents))
      : undefined;

  // A destination charge sent the cleaner's share to their account. Without reverse_transfer the
  // customer is repaid entirely out of the platform balance while the cleaner keeps the full
  // amount; without refund_application_fee the platform keeps its fee on money it gave back.
  const intent = await stripe.paymentIntents.retrieve(job.stripePaymentIntentId);
  const isDestinationCharge = Boolean(intent.transfer_data?.destination);

  const refund = await stripe.refunds.create({
    payment_intent: job.stripePaymentIntentId,
    ...(requestedAmount ? { amount: requestedAmount } : {}),
    ...(isDestinationCharge ? { reverse_transfer: true, refund_application_fee: true } : {}),
    reason: 'requested_by_customer',
    metadata: {
      jobId: job.id,
      actorUid: params.actorUid,
      note: String(params.reason || '').slice(0, 200),
    },
  }, {
    idempotencyKey: `linx:refund:${job.id}:${requestedAmount ?? 'full'}`,
  });

  const fullCents = Math.round((job.agreedPrice || job.postedPrice) * 100);
  const isPartial = Boolean(requestedAmount && requestedAmount < fullCents);
  const nextPaymentStatus: 'refunded' | 'partially_refunded' = isPartial
    ? 'partially_refunded'
    : 'refunded';

  const nowIso = new Date().toISOString();
  await jobRef.update({
    paymentStatus: nextPaymentStatus,
    refundedAt: nowIso,
    updatedAt: FieldValue.serverTimestamp(),
  });

  const notifId = `notif_refund_${job.id}_${refund.id.slice(-8)}`;
  await params.db.collection('notifications').doc(notifId).set({
    notificationId: notifId,
    recipientUid: job.hostId,
    actorUid: params.actorUid,
    type: 'payment_refunded',
    jobId: job.id,
    title: isPartial ? 'Partial refund issued' : 'Payment refunded',
    body: `A Stripe refund of $${((refund.amount || 0) / 100).toFixed(2)} was processed for ${job.propertyName} (${job.scheduledDate}).`,
    read: false,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return {
    refundId: refund.id,
    status: nextPaymentStatus,
    amountCents: refund.amount || requestedAmount || fullCents,
  };
}

function mapStripeSubscriptionStatus(status: string): StripeSubscriptionStatus {
  if (
    status === 'trialing' ||
    status === 'active' ||
    status === 'past_due' ||
    status === 'canceled' ||
    status === 'unpaid'
  ) {
    return status;
  }
  return 'none';
}

/** Marks a job paid from a finished card checkout. Safe to call more than once. */
const PAYMENT_ALREADY_SETTLED = new Set(['captured', 'refunded', 'partially_refunded', 'disputed']);

async function applyJobPaymentCaptured(
  db: Firestore,
  jobId: string,
  paymentIntentId: string,
  nowIso: string
): Promise<void> {
  const jobRef = db.collection('jobs').doc(jobId);
  await db.runTransaction(async (tx) => {
    const jobSnap = await tx.get(jobRef);
    const job = fromAdminSnapshot<Job>(jobSnap);
    // Already paid, or paid and then refunded or disputed: an old or repeated
    // "paid" report must not undo that.
    if (!job || PAYMENT_ALREADY_SETTLED.has(String(job.paymentStatus || ''))) return;

    const hostSnap = await tx.get(db.collection('users').doc(job.hostId));
    const hostAccount = fromAdminSnapshot<UserAccount>(hostSnap);
    const propertySnap = job.propertyId
      ? await tx.get(db.collection('properties').doc(job.propertyId))
      : null;
    const jobProperty = propertySnap ? fromAdminSnapshot<Property>(propertySnap) : null;
    const amounts = computeServerJobCheckoutAmounts({
      agreedPriceUsd: job.agreedPrice || job.postedPrice,
      hostBookingFeeWaived: hostBookingFeeWaived(hostAccount, isStrJob(job, jobProperty)),
    });

    tx.update(jobRef, {
      status: job.status === 'completed' ? 'paid' : job.status,
      paymentStatus: 'captured',
      stripePaymentIntentId: paymentIntentId,
      capturedAt: nowIso,
      paidAt: job.status === 'completed' ? nowIso : job.paidAt || '',
      updatedAt: FieldValue.serverTimestamp(),
    });

    const safeJobId = job.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const ledgerId = `led_${safeJobId}_job_payout`;
    const recordedDate = nowIso.slice(0, 10);
    tx.set(
      db.collection('ledgerEntries').doc(ledgerId),
      {
        entryId: ledgerId,
        jobId: job.id,
        hostId: job.hostId,
        cleanerId: job.assignedCleanerId,
        entryType: 'job_payout',
        hostType: hostAccount?.hostType || 'str_host',
        stateCode: job.stateCode || getStateFromLocation(job.town),
        grossCents: amounts.agreedPriceCents,
        platformFeeCents: amounts.cleanerPlatformFeeCents,
        hostBookingFeeCents: amounts.hostBookingFeeCents,
        tipCents: 0,
        cleanerNetCents: amounts.cleanerNetCents,
        taxYear: Number(recordedDate.slice(0, 4)),
        recordedDate,
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    if (job.assignedCleanerId) {
      const notifId = `notif_pay_${safeJobId}`;
      tx.set(db.collection('notifications').doc(notifId), {
        notificationId: notifId,
        recipientUid: job.assignedCleanerId,
        actorUid: job.hostId,
        type: 'payment_captured',
        jobId: job.id,
        title: 'Stripe payment captured',
        body: `Payment for ${job.propertyName} (${job.scheduledDate}) was captured via Stripe ($${(amounts.cleanerNetCents / 100).toFixed(2)} net payout).`,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  });
}

/** Records a card tip from a finished tip checkout. Safe to call more than once. */
async function applyJobTipPaid(
  db: Firestore,
  jobId: string,
  session: Stripe.Checkout.Session,
  nowIso: string
): Promise<void> {
  const tipCents = Number(session.metadata?.tipCents) || 0;
  const tipNote = String(session.metadata?.tipNote || '').slice(0, FIELD_LIMITS.tipNote);
  const sessionId = session.id;
  const jobRef = db.collection('jobs').doc(jobId);
  await db.runTransaction(async (tx) => {
    const jobSnap = await tx.get(jobRef);
    const job = fromAdminSnapshot<Job>(jobSnap);
    if (!job || tipCents <= 0) return;
    // The webhook and the return-page confirm can both land: apply once per checkout.
    if ((job as Job & { tipStripeSessionId?: string }).tipStripeSessionId === sessionId) return;

    const hostSnap = await tx.get(db.collection('users').doc(job.hostId));
    const hostAccount = fromAdminSnapshot<UserAccount>(hostSnap);
    const tipDollars = Math.round(tipCents) / 100;

    tx.update(jobRef, {
      tipAmount: tipDollars,
      tipNote,
      tippedAt: nowIso,
      tipStripeSessionId: sessionId,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const safeJobId = job.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const ledgerId = `led_${safeJobId}_tip`;
    const recordedDate = nowIso.slice(0, 10);
    tx.set(
      db.collection('ledgerEntries').doc(ledgerId),
      {
        entryId: ledgerId,
        jobId: job.id,
        hostId: job.hostId,
        cleanerId: job.assignedCleanerId,
        entryType: 'tip',
        hostType: hostAccount?.hostType || 'str_host',
        stateCode: job.stateCode || getStateFromLocation(job.town),
        grossCents: tipCents,
        platformFeeCents: 0,
        hostBookingFeeCents: 0,
        tipCents,
        cleanerNetCents: tipCents,
        taxYear: Number(recordedDate.slice(0, 4)),
        recordedDate,
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });
}

function isCheckoutSessionPaid(session: Stripe.Checkout.Session): boolean {
  return session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
}

/**
 * Applies a paid checkout session (job payment or tip). Callers must check
 * the session is paid first. Used by the webhook and the return-page confirm.
 */
async function applyPaidCheckoutSession(
  db: Firestore,
  session: Stripe.Checkout.Session,
  nowIso: string
): Promise<void> {
  const kind = session.metadata?.linxPaymentKind || '';
  const jobId = session.metadata?.jobId || '';
  if (!jobId) return;
  const paymentIntentId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id || '';
  if (kind === 'job_payment') {
    await applyJobPaymentCaptured(db, jobId, paymentIntentId, nowIso);
  } else if (kind === 'job_tip') {
    await applyJobTipPaid(db, jobId, session, nowIso);
  }
}

/** Marks a job's card payment failed, unless it was already paid. */
async function markJobPaymentFailed(db: Firestore, jobId: string): Promise<void> {
  const jobRef = db.collection('jobs').doc(jobId);
  await db.runTransaction(async (tx) => {
    const job = fromAdminSnapshot<Job>(await tx.get(jobRef));
    if (!job) return;
    if (PAYMENT_ALREADY_SETTLED.has(String(job.paymentStatus || ''))) {
      return;
    }
    tx.update(jobRef, {
      paymentStatus: 'failed',
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

/**
 * Checks a checkout the host just returned from and records it if Stripe says
 * it is paid. This covers a webhook that is late, retrying, or not set up.
 * Only the host who paid can confirm, and only a LINX job checkout or tip.
 */
export async function confirmCheckoutSessionForHost(params: {
  db: Firestore;
  uid: string;
  sessionId: string;
}): Promise<{ status: 'paid' | 'processing' | 'unpaid'; kind: 'job_payment' | 'job_tip'; jobId: string }> {
  const sessionId = String(params.sessionId || '').trim();
  if (!/^cs_[A-Za-z0-9_]{6,200}$/.test(sessionId)) {
    throw new InstantBookingError(400, 'INVALID_SESSION', 'That checkout link is not valid.');
  }
  const stripe = getStripeClient();
  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId);
  } catch {
    throw new InstantBookingError(404, 'SESSION_NOT_FOUND', 'We could not find that checkout.');
  }
  const kind = session.metadata?.linxPaymentKind;
  const jobId = session.metadata?.jobId || '';
  if ((kind !== 'job_payment' && kind !== 'job_tip') || !jobId) {
    throw new InstantBookingError(400, 'NOT_A_JOB_CHECKOUT', 'That checkout is not a cleaning payment.');
  }
  if (session.metadata?.hostId !== params.uid) {
    throw new InstantBookingError(403, 'FORBIDDEN', 'Only the host who paid can confirm this checkout.');
  }
  if (isCheckoutSessionPaid(session)) {
    await applyPaidCheckoutSession(params.db, session, new Date().toISOString());
    return { status: 'paid', kind, jobId };
  }
  // Bank payments finish later; the webhook records them when they clear.
  return { status: session.status === 'complete' ? 'processing' : 'unpaid', kind, jobId };
}

export async function processVerifiedStripeWebhook(params: {
  db: Firestore;
  rawBody: Buffer;
  signatureHeader: string;
}): Promise<{ received: true; duplicate?: boolean; eventType: string }> {
  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) {
    throw new InstantBookingError(
      503,
      'STRIPE_WEBHOOK_NOT_CONFIGURED',
      'STRIPE_WEBHOOK_SECRET is not configured on this server.'
    );
  }
  if (!params.signatureHeader) {
    throw new InstantBookingError(400, 'MISSING_STRIPE_SIGNATURE', 'Missing Stripe-Signature header.');
  }

  const stripe = getStripeClient();
  let event: Stripe.Event;
  // Stripe signs platform events and connected-account events (account.updated) with two
  // different endpoint secrets, so accept either one.
  const connectSecret = (process.env.STRIPE_CONNECT_WEBHOOK_SECRET || '').trim();
  const candidateSecrets = [webhookSecret, connectSecret].filter(Boolean);
  let verified: Stripe.Event | null = null;
  for (const secret of candidateSecrets) {
    try {
      verified = stripe.webhooks.constructEvent(params.rawBody, params.signatureHeader, secret);
      break;
    } catch {
      // try the next secret
    }
  }
  if (!verified) {
    throw new InstantBookingError(400, 'INVALID_STRIPE_SIGNATURE', 'Invalid Stripe webhook signature.');
  }
  event = verified;

  // Idempotency guard via Firestore transaction
  const eventRef = params.db.collection('stripeWebhookEvents').doc(event.id);
  const alreadyProcessed = await params.db.runTransaction(async (tx) => {
    const snap = await tx.get(eventRef);
    if (snap.exists) return true;
    tx.set(eventRef, {
      eventId: event.id,
      type: event.type,
      processedAt: FieldValue.serverTimestamp(),
    });
    return false;
  });

  if (alreadyProcessed) {
    return { received: true, duplicate: true, eventType: event.type };
  }

  try {
    await handleVerifiedStripeEvent(params.db, event);
  } catch (err) {
    // Let Stripe's retry run the event again: without this, the "seen" marker
    // would turn every retry into a duplicate and the payment would never land.
    await eventRef.delete().catch(() => {});
    throw err;
  }

  return { received: true, eventType: event.type };
}

/** Applies one verified Stripe event. Every branch is safe to run twice. */
export async function handleVerifiedStripeEvent(
  db: Firestore,
  event: Stripe.Event
): Promise<void> {
  const params = { db };
  const nowIso = new Date().toISOString();

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    // Card payments arrive paid. Bank payments arrive unpaid and finish later
    // with checkout.session.async_payment_succeeded, so don't mark them paid yet.
    if (isCheckoutSessionPaid(session)) {
      await applyPaidCheckoutSession(params.db, session, nowIso);
    }
  } else if (event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object as Stripe.Checkout.Session;
    await applyPaidCheckoutSession(params.db, session, nowIso);
  } else if (event.type === 'checkout.session.async_payment_failed') {
    const session = event.data.object as Stripe.Checkout.Session;
    const jobId = session.metadata?.jobId || '';
    if (session.metadata?.linxPaymentKind === 'job_payment' && jobId) {
      await markJobPaymentFailed(params.db, jobId);
    }
  } else if (event.type === 'payment_intent.payment_failed') {
    const pi = event.data.object as Stripe.PaymentIntent;
    const jobId = pi.metadata?.jobId;
    // A failed tip must not mark the cleaning payment failed.
    if (jobId && pi.metadata?.linxPaymentKind === 'job_payment') {
      await markJobPaymentFailed(params.db, jobId);
    }
  } else if (event.type === 'charge.dispute.created') {
    const dispute = event.data.object as Stripe.Dispute;
    const piId =
      typeof dispute.payment_intent === 'string'
        ? dispute.payment_intent
        : dispute.payment_intent?.id || '';
    if (piId) {
      const snap = await params.db
        .collection('jobs')
        .where('stripePaymentIntentId', '==', piId)
        .limit(1)
        .get();
      if (!snap.empty) {
        await snap.docs[0].ref.update({
          paymentStatus: 'disputed',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
  } else if (event.type === 'account.updated') {
    const acct = event.data.object as Stripe.Account;
    const uid = acct.metadata?.linxUid;
    if (uid) {
      await params.db.collection('users').doc(uid).set(
        {
          stripeConnectAccountId: acct.id,
          stripeConnectChargesEnabled: Boolean(acct.charges_enabled),
          stripeConnectPayoutsEnabled: Boolean(acct.payouts_enabled),
          stripeConnectDetailsSubmitted: Boolean(acct.details_submitted),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      await mirrorPayoutReadyToProfile(
        params.db,
        uid,
        Boolean(acct.charges_enabled) && Boolean(acct.payouts_enabled)
      );
    }
  } else if (
    event.type === 'customer.subscription.created' ||
    event.type === 'customer.subscription.updated' ||
    event.type === 'customer.subscription.deleted'
  ) {
    const sub = event.data.object as Stripe.Subscription;
    let uid = sub.metadata?.linxUid || '';
    const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id || '';
    if (!uid && customerId) {
      const snap = await params.db
        .collection('users')
        .where('stripeCustomerId', '==', customerId)
        .limit(1)
        .get();
      if (!snap.empty) uid = snap.docs[0].id;
    }
    if (uid) {
      const subStatus = mapStripeSubscriptionStatus(sub.status);
      const rawPlan = sub.metadata?.plan;
      const plan: 'str_pro' | 'home_pass' | 'none' =
        subStatus === 'canceled'
          ? 'none'
          : rawPlan === 'home_pass'
            ? 'home_pass'
            : 'str_pro';
      const periodEndUnix = sub.items?.data?.[0]?.current_period_end;
      const periodEndIso =
        typeof periodEndUnix === 'number' ? new Date(periodEndUnix * 1000).toISOString() : '';

      const quantity = sub.items?.data?.[0]?.quantity;
      await params.db.collection('users').doc(uid).set(
        {
          strSubscriptionStatus: subStatus,
          strSubscriptionPlan: plan,
          strSubscriptionCurrentPeriodEnd: periodEndIso,
          ...(typeof quantity === 'number' ? { strSubscriptionQuantity: quantity } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
  }
}
