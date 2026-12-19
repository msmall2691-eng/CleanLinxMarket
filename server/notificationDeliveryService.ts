import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { UserAccount, UserNotificationPreferences } from '../src/types/linx.ts';
import { InstantBookingError } from './instantBookingService.ts';
import { fromAdminSnapshot } from './adminAdapters.ts';

export type NotificationEventKey =
  | 'booking_confirmed'
  | 'on_the_way'
  | 'arrived'
  | 'completed'
  | 'booking_expired'
  | 'verification_updated'
  | 'payment_captured'
  | 'new_work';

export interface NotificationChannelReadiness {
  smsConfigured: boolean;
  emailConfigured: boolean;
}

export function getNotificationReadiness(): NotificationChannelReadiness {
  return {
    smsConfigured: Boolean(
      (process.env.TWILIO_ACCOUNT_SID || '').trim() &&
        (process.env.TWILIO_AUTH_TOKEN || '').trim() &&
        (process.env.TWILIO_FROM_NUMBER || '').trim()
    ),
    emailConfigured: Boolean((process.env.RESEND_API_KEY || '').trim()),
  };
}

export function normalizeE164Phone(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) {
    return /^\+[1-9]\d{9,14}$/.test(digits) ? digits : '';
  }
  // Auto-normalize 10-digit US/Canada numbers to +1
  if (/^\d{10}$/.test(digits)) {
    return `+1${digits}`;
  }
  if (/^1\d{10}$/.test(digits)) {
    return `+${digits}`;
  }
  return '';
}

export function defaultNotificationPreferences(uid: string): UserNotificationPreferences {
  return {
    uid,
    phoneE164: '',
    smsOptIn: false,
    smsOptedOutViaStop: false,
    emailEnabled: true,
    notifyBookingConfirmed: true,
    notifyOnTheWay: true,
    notifyArrived: true,
    notifyCompleted: true,
    notifyExpirations: true,
  };
}

export async function getUserNotificationPreferences(
  db: Firestore,
  uid: string
): Promise<UserNotificationPreferences> {
  const snap = await db
    .collection('users')
    .doc(uid)
    .collection('private')
    .doc('notificationPrefs')
    .get();
  const existing = fromAdminSnapshot<UserNotificationPreferences>(snap);
  if (!existing) return defaultNotificationPreferences(uid);
  return {
    ...defaultNotificationPreferences(uid),
    ...existing,
    uid,
  };
}

export async function saveUserNotificationPreferences(
  db: Firestore,
  uid: string,
  patch: Partial<UserNotificationPreferences>
): Promise<UserNotificationPreferences> {
  const current = await getUserNotificationPreferences(db, uid);

  let phoneE164 = current.phoneE164;
  if (patch.phoneE164 !== undefined) {
    const raw = String(patch.phoneE164 || '').trim();
    if (!raw) {
      phoneE164 = '';
    } else {
      const normalized = normalizeE164Phone(raw);
      if (!normalized) {
        throw new InstantBookingError(
          400,
          'INVALID_PHONE_NUMBER',
          'Phone number must be a valid US or E.164 mobile number (for example, +12075550199).'
        );
      }
      phoneE164 = normalized;
    }
  }

  const smsOptIn =
    typeof patch.smsOptIn === 'boolean' ? patch.smsOptIn : current.smsOptIn;
  if (smsOptIn && !phoneE164) {
    throw new InstantBookingError(
      400,
      'PHONE_REQUIRED_FOR_SMS',
      'Enter a valid mobile phone number to enable live SMS notifications.'
    );
  }

  // Proof of consent: keep when and on which number the person opted in.
  const newlyOptedIn = smsOptIn && (!current.smsOptIn || current.phoneE164 !== phoneE164);
  const consentFields: Partial<UserNotificationPreferences> = newlyOptedIn
    ? { smsConsentAt: new Date().toISOString(), smsConsentPhoneE164: phoneE164 }
    : {};

  const updated: UserNotificationPreferences = {
    ...(current.smsConsentAt ? { smsConsentAt: current.smsConsentAt } : {}),
    ...(current.smsConsentPhoneE164 ? { smsConsentPhoneE164: current.smsConsentPhoneE164 } : {}),
    ...consentFields,
    uid,
    phoneE164,
    smsOptIn,
    smsOptedOutViaStop: smsOptIn ? false : Boolean(current.smsOptedOutViaStop),
    emailEnabled:
      typeof patch.emailEnabled === 'boolean' ? patch.emailEnabled : current.emailEnabled,
    notifyBookingConfirmed:
      typeof patch.notifyBookingConfirmed === 'boolean'
        ? patch.notifyBookingConfirmed
        : current.notifyBookingConfirmed,
    notifyOnTheWay:
      typeof patch.notifyOnTheWay === 'boolean'
        ? patch.notifyOnTheWay
        : current.notifyOnTheWay,
    notifyArrived:
      typeof patch.notifyArrived === 'boolean'
        ? patch.notifyArrived
        : current.notifyArrived,
    notifyCompleted:
      typeof patch.notifyCompleted === 'boolean'
        ? patch.notifyCompleted
        : current.notifyCompleted,
    notifyExpirations:
      typeof patch.notifyExpirations === 'boolean'
        ? patch.notifyExpirations
        : current.notifyExpirations,
  };

  await db
    .collection('users')
    .doc(uid)
    .collection('private')
    .doc('notificationPrefs')
    .set(
      {
        ...updated,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

  return updated;
}

/**
 * Verifies Twilio's X-Twilio-Signature header using HMAC-SHA1 per Twilio security specification.
 */
export function verifyTwilioSignature(params: {
  requestUrl: string;
  bodyParams: Record<string, string>;
  signatureHeader: string;
  authToken: string;
}): boolean {
  if (!params.signatureHeader || !params.authToken) return false;
  const sortedKeys = Object.keys(params.bodyParams).sort();
  let data = params.requestUrl;
  for (const key of sortedKeys) {
    data += key + String(params.bodyParams[key] ?? '');
  }
  const expected = createHmac('sha1', params.authToken).update(data).digest('base64');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(params.signatureHeader.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Processes TCPA-compliant inbound STOP / START replies from Twilio.
 */
export async function handleInboundTwilioSmsOptOut(params: {
  db: Firestore;
  fromPhone: string;
  messageBody: string;
}): Promise<{ action: 'opted_out' | 'opted_in' | 'ignored'; updatedCount: number }> {
  const normalizedPhone = normalizeE164Phone(params.fromPhone);
  if (!normalizedPhone) return { action: 'ignored', updatedCount: 0 };

  const keyword = (params.messageBody || '').trim().toUpperCase().split(/\s+/)[0] || '';
  const isStop = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT'].includes(keyword);
  const isStart = ['START', 'YES', 'UNSTOP'].includes(keyword);
  if (!isStop && !isStart) return { action: 'ignored', updatedCount: 0 };

  const snap = await params.db
    .collectionGroup('private')
    .where('phoneE164', '==', normalizedPhone)
    .limit(10)
    .get();

  let updatedCount = 0;
  for (const docSnap of snap.docs) {
    if (docSnap.id !== 'notificationPrefs') continue;
    await docSnap.ref.set(
      {
        smsOptIn: isStart,
        smsOptedOutViaStop: isStop,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    updatedCount += 1;
  }

  return { action: isStop ? 'opted_out' : 'opted_in', updatedCount };
}

function isEventEnabledForPrefs(
  prefs: UserNotificationPreferences,
  event: NotificationEventKey
): boolean {
  switch (event) {
    case 'booking_confirmed':
    case 'new_work':
      // New requests, offers and backup turns ride on the booking alerts switch.
      return prefs.notifyBookingConfirmed;
    case 'on_the_way':
      return prefs.notifyOnTheWay;
    case 'arrived':
      return prefs.notifyArrived;
    case 'completed':
      return prefs.notifyCompleted;
    case 'booking_expired':
      return prefs.notifyExpirations;
    case 'verification_updated':
    case 'payment_captured':
      return true;
  }
}

async function logDelivery(
  db: Firestore,
  entry: {
    recipientUid: string;
    channel: 'sms' | 'email';
    event: NotificationEventKey;
    status: 'sent' | 'skipped' | 'provider_unconfigured' | 'failed';
    providerMessageId?: string;
  }
): Promise<void> {
  const deliveryId = `dlv_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
  try {
    await db.collection('notificationDeliveries').doc(deliveryId).set({
      deliveryId,
      recipientUid: entry.recipientUid,
      channel: entry.channel,
      event: entry.event,
      status: entry.status,
      providerMessageId: entry.providerMessageId || '',
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch {
    // Delivery log failures must never block primary marketplace operations
  }
}

async function sendTwilioSms(toPhone: string, body: string): Promise<{
  status: 'sent' | 'provider_unconfigured' | 'failed';
  providerMessageId?: string;
}> {
  const sid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const token = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const from = (process.env.TWILIO_FROM_NUMBER || '').trim();
  if (!sid || !token || !from) {
    return { status: 'provider_unconfigured' };
  }

  try {
    const basicAuth = Buffer.from(`${sid}:${token}`).toString('base64');
    const form = new URLSearchParams({
      To: toPhone,
      From: from,
      Body: `${body.slice(0, 280)} Reply STOP to opt out.`,
    });

    const resp = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!resp.ok) {
      return { status: 'failed' };
    }
    const json = (await resp.json().catch(() => ({}))) as { sid?: string };
    return { status: 'sent', providerMessageId: json.sid || '' };
  } catch {
    return { status: 'failed' };
  }
}

async function sendResendEmail(params: {
  toEmail: string;
  subject: string;
  textBody: string;
}): Promise<{
  status: 'sent' | 'provider_unconfigured' | 'failed';
  providerMessageId?: string;
}> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const from = (process.env.EMAIL_FROM_ADDRESS || 'LINX <notifications@linxcleaning.com>').trim();
  if (!apiKey) {
    return { status: 'provider_unconfigured' };
  }

  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.toEmail],
        subject: params.subject.slice(0, 140),
        text: params.textBody.slice(0, 4000),
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      return { status: 'failed' };
    }
    const json = (await resp.json().catch(() => ({}))) as { id?: string };
    return { status: 'sent', providerMessageId: json.id || '' };
  } catch {
    return { status: 'failed' };
  }
}

/**
 * Dispatches real SMS (Twilio) and transactional Email (Resend) for marketplace
 * lifecycle events while respecting user opt-in preferences and never transmitting door codes.
 */
export async function dispatchLiveLifecycleNotification(params: {
  db: Firestore;
  recipientUid: string;
  event: NotificationEventKey;
  subject: string;
  smsBody: string;
  emailBody: string;
  /** 'sms' skips email, for frequent nudges like a new job nearby. */
  channels?: 'all' | 'sms';
}): Promise<{
  smsStatus: 'sent' | 'skipped' | 'provider_unconfigured' | 'failed';
  emailStatus: 'sent' | 'skipped' | 'provider_unconfigured' | 'failed';
}> {
  const [userSnap, prefs] = await Promise.all([
    params.db.collection('users').doc(params.recipientUid).get(),
    getUserNotificationPreferences(params.db, params.recipientUid),
  ]);
  const account = fromAdminSnapshot<UserAccount>(userSnap);
  const eventAllowed = isEventEnabledForPrefs(prefs, params.event);

  let smsStatus: 'sent' | 'skipped' | 'provider_unconfigured' | 'failed' = 'skipped';
  if (eventAllowed && prefs.smsOptIn && !prefs.smsOptedOutViaStop && prefs.phoneE164) {
    const res = await sendTwilioSms(prefs.phoneE164, params.smsBody);
    smsStatus = res.status;
    await logDelivery(params.db, {
      recipientUid: params.recipientUid,
      channel: 'sms',
      event: params.event,
      status: res.status,
      providerMessageId: res.providerMessageId,
    });
  }

  let emailStatus: 'sent' | 'skipped' | 'provider_unconfigured' | 'failed' = 'skipped';
  if (eventAllowed && params.channels !== 'sms' && prefs.emailEnabled && account?.email) {
    const res = await sendResendEmail({
      toEmail: account.email,
      subject: params.subject,
      textBody: params.emailBody,
    });
    emailStatus = res.status;
    await logDelivery(params.db, {
      recipientUid: params.recipientUid,
      channel: 'email',
      event: params.event,
      status: res.status,
      providerMessageId: res.providerMessageId,
    });
  }

  return { smsStatus, emailStatus };
}
