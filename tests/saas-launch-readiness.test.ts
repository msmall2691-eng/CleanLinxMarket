import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createLinxApp } from '../server.ts';
import {
  computeServerJobCheckoutAmounts,
  resolveSafeReturnOrigin,
} from '../server/stripeService.ts';
import {
  normalizeE164Phone,
  verifyTwilioSignature,
} from '../server/notificationDeliveryService.ts';
import {
  assertSafeIcalUrl,
  isPrivateOrReservedIp,
} from '../server/icalSyncService.ts';
import {
  assertAuthorizedAdmin,
  isAuthorizedAdmin,
} from '../server/adminOpsService.ts';
import { createSignedMediaUploadUrl } from '../server/storageService.ts';
import type { InstantBookingAdapter, VerifiedAuthIdentity } from '../server/instantBookingService.ts';
import { InstantBookingError } from '../server/instantBookingService.ts';

function createStubBookingAdapter(identity: VerifiedAuthIdentity): InstantBookingAdapter {
  return {
    verifyIdToken: async () => identity,
    getUserAccount: async () => null,
    getCleanerProfile: async () => null,
    getProperty: async () => null,
    listCleanerSlotsForDate: async () => [],
    listConfirmedCleanerJobsForDate: async () => [],
    commitInstantBooking: async () => {},
  };
}

async function withServer(
  app: ReturnType<typeof createLinxApp>,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('computeServerJobCheckoutAmounts calculates 10% cleaner fee + $6 residential booking fee accurately', () => {
  const residential = computeServerJobCheckoutAmounts({
    agreedPriceUsd: 180,
    hasActiveCustomerSubscription: false,
  });
  assert.equal(residential.agreedPriceCents, 18000);
  assert.equal(residential.hostBookingFeeCents, 600);
  assert.equal(residential.cleanerPlatformFeeCents, 1800);
  assert.equal(residential.cleanerNetCents, 16200);
  assert.equal(residential.applicationFeeCents, 2400);
  assert.equal(residential.customerTotalCents, 18600);

  const subscriber = computeServerJobCheckoutAmounts({
    agreedPriceUsd: 180,
    hasActiveCustomerSubscription: true,
  });
  assert.equal(subscriber.hostBookingFeeCents, 0);
  assert.equal(subscriber.cleanerPlatformFeeCents, 1800);
  assert.equal(subscriber.applicationFeeCents, 1800);
  assert.equal(subscriber.customerTotalCents, 18000);
});

test('resolveSafeReturnOrigin prevents open redirect to untrusted origins', () => {
  const allowed = new Set(['https://app.linxclean.com']);
  const safe = resolveSafeReturnOrigin('https://app.linxclean.com', allowed);
  assert.equal(safe, 'https://app.linxclean.com');

  const malicious = resolveSafeReturnOrigin('https://evil.example.com', allowed);
  assert.notEqual(malicious, 'https://evil.example.com');
  assert.equal(malicious, process.env.APP_URL ? new URL(process.env.APP_URL).origin : 'https://app.linxclean.com');
});

test('normalizeE164Phone formats US 10-digit and E.164 numbers and rejects invalid strings', () => {
  assert.equal(normalizeE164Phone('(207) 555-0148'), '+12075550148');
  assert.equal(normalizeE164Phone('1-207-555-0148'), '+12075550148');
  assert.equal(normalizeE164Phone('+12075550148'), '+12075550148');
  assert.equal(normalizeE164Phone('not-a-phone'), '');
  assert.equal(normalizeE164Phone('12345'), '');
});

test('verifyTwilioSignature validates HMAC-SHA1 signatures in constant time', () => {
  const url = 'https://linx-api.example.com/api/webhooks/twilio/sms';
  const bodyParams = {
    From: '+12075550148',
    Body: 'STOP',
    MessageSid: 'SM123456',
  };
  const authToken = 'test_twilio_auth_token_secret';
  const sortedKeys = Object.keys(bodyParams).sort();
  const payload = sortedKeys.reduce((acc, k) => acc + k + bodyParams[k as keyof typeof bodyParams], url);
  const validSig = createHmac('sha1', authToken).update(payload).digest('base64');

  assert.equal(
    verifyTwilioSignature({
      requestUrl: url,
      bodyParams,
      signatureHeader: validSig,
      authToken,
    }),
    true
  );

  assert.equal(
    verifyTwilioSignature({
      requestUrl: url,
      bodyParams,
      signatureHeader: 'invalid_signature_value=',
      authToken,
    }),
    false
  );
});

test('isPrivateOrReservedIp and assertSafeIcalUrl block SSRF targets (localhost, metadata, RFC1918, non-HTTPS)', async () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrReservedIp('172.16.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);

  const blockedUrls = [
    'http://www.airbnb.com/calendar/ical/123.ics',
    'https://localhost/feed.ics',
    'https://127.0.0.1/feed.ics',
    'https://169.254.169.254/computeMetadata/v1/',
    'https://10.0.0.1/internal.ics',
    'https://user:pass@www.airbnb.com/calendar.ics',
    'https://metadata.google.internal/computeMetadata/v1/',
  ];

  for (const url of blockedUrls) {
    await assert.rejects(
      () => assertSafeIcalUrl(url),
      (err: unknown) => err instanceof InstantBookingError && err.statusCode === 400
    );
  }

  // DNS rebinding protection: domain resolving to private IP must be rejected
  await assert.rejects(
    () =>
      assertSafeIcalUrl('https://rebind.example.com/calendar.ics', async () => [
        { address: '169.254.169.254' },
      ]),
    (err: unknown) => err instanceof InstantBookingError && err.code === 'BLOCKED_ICAL_HOST'
  );

  // Public HTTPS domain resolving to public IP passes
  const parsed = await assertSafeIcalUrl(
    'https://www.airbnb.com/calendar/ical/12345.ics',
    async () => [{ address: '23.45.67.89' }]
  );
  assert.equal(parsed.hostname, 'www.airbnb.com');
});

test('isAuthorizedAdmin enforces the single verified owner even with an admin claim', () => {
  assert.equal(
    isAuthorizedAdmin({
      uid: 'u1',
      displayName: 'Owner Admin',
      email: 'msmall2691@gmail.com',
      emailVerified: true,
    }),
    true
  );
  assert.equal(
    isAuthorizedAdmin({
      uid: 'u2',
      displayName: 'Unverified Owner',
      email: 'msmall2691@gmail.com',
      emailVerified: false,
    }),
    false
  );
  assert.equal(
    isAuthorizedAdmin({
      uid: 'u3',
      displayName: 'Regular User',
      email: 'random@example.com',
      emailVerified: true,
    }),
    false
  );
  assert.equal(
    isAuthorizedAdmin({
      uid: 'u4',
      displayName: 'Ops Admin',
      email: 'ops@linx.example',
      emailVerified: true,
      isAdmin: true,
    }),
    false
  );
  assert.throws(
    () =>
      assertAuthorizedAdmin({
        uid: 'u3',
        displayName: 'Regular User',
        email: 'random@example.com',
        emailVerified: true,
      }),
    (err: unknown) => err instanceof InstantBookingError && err.statusCode === 403
  );
});

test('createSignedMediaUploadUrl rejects unconfigured bucket, disallowed MIME types, and oversized payloads', async () => {
  const prevBucket = process.env.GCS_MEDIA_BUCKET;
  try {
    delete process.env.GCS_MEDIA_BUCKET;
    await assert.rejects(
      () =>
        createSignedMediaUploadUrl({
          db: {} as never,
          uid: 'user_1',
          purpose: 'profile_avatar',
          contentType: 'image/jpeg',
          byteSize: 1024,
        }),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 503 &&
        err.code === 'STORAGE_BUCKET_NOT_CONFIGURED'
    );

    process.env.GCS_MEDIA_BUCKET = 'linx-test-media-bucket';
    await assert.rejects(
      () =>
        createSignedMediaUploadUrl({
          db: {} as never,
          uid: 'user_1',
          purpose: 'profile_avatar',
          contentType: 'text/html',
          byteSize: 1024,
        }),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 400 &&
        err.code === 'UNSUPPORTED_MEDIA_TYPE'
    );

    await assert.rejects(
      () =>
        createSignedMediaUploadUrl({
          db: {} as never,
          uid: 'user_1',
          purpose: 'profile_avatar',
          contentType: 'image/png',
          byteSize: 20 * 1024 * 1024,
        }),
      (err: unknown) =>
        err instanceof InstantBookingError &&
        err.statusCode === 400 &&
        err.code === 'INVALID_FILE_SIZE'
    );
  } finally {
    if (prevBucket === undefined) delete process.env.GCS_MEDIA_BUCKET;
    else process.env.GCS_MEDIA_BUCKET = prevBucket;
  }
});

test('HTTP endpoints enforce admin RBAC, Stripe webhook signature checks, and Twilio signature checks', async () => {
  const nonAdminApp = createLinxApp({
    bookingAdapter: createStubBookingAdapter({
      uid: 'customer_1',
      displayName: 'Customer One',
      email: 'customer@example.com',
      emailVerified: true,
    }),
  });

  const validJwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJjdXN0b21lcl8xIn0.c2lnbmF0dXJl';
  await withServer(nonAdminApp, async (baseUrl) => {
    // 1. Non-admin blocked from /api/admin/overview
    const adminResp = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${validJwt}` },
    });
    assert.equal(adminResp.status, 403);
    const adminBody = (await adminResp.json()) as { code: string };
    assert.equal(adminBody.code, 'ADMIN_ACCESS_REQUIRED');

    const events = await fetch(`${baseUrl}/api/admin/job-events`, {
      headers: { Authorization: `Bearer ${validJwt}` },
    });
    assert.equal(events.status, 403);

    // 2. /api/platform/status returns isAdmin: false and non-sensitive integration booleans
    const statusResp = await fetch(`${baseUrl}/api/platform/status`, {
      headers: { Authorization: `Bearer ${validJwt}` },
    });
    assert.equal(statusResp.status, 200);
    const statusBody = (await statusResp.json()) as {
      isAdmin: boolean;
      stripe: { configured: boolean };
    };
    assert.equal(statusBody.isAdmin, false);
    assert.equal(typeof statusBody.stripe.configured, 'boolean');

    // 3. Stripe webhook fails closed when signature missing or unconfigured
    const stripeResp = await fetch(`${baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'evt_test' }),
    });
    assert.ok(stripeResp.status === 400 || stripeResp.status === 503);

    // 4. Twilio inbound webhook fails closed without valid signature
    const twilioResp = await fetch(`${baseUrl}/api/webhooks/twilio/sms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'From=%2B12075550148&Body=STOP',
    });
    assert.ok(twilioResp.status === 403 || twilioResp.status === 503);

    // 5. Scheduled iCal sync rejects unauthenticated calls
    const syncResp = await fetch(`${baseUrl}/api/internal/sync-ical`, {
      method: 'POST',
    });
    assert.equal(syncResp.status, 403);
  });
});
