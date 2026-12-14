/**
 * Automated Auth Token Verification & Rate-Limiting Error Handling Test Suite
 *
 * Run with:
 *   npx tsx --test tests/auth-error-handling.test.ts
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createLinxApp } from '../server.ts';
import {
  InstantBookingError,
  type InstantBookingAdapter,
  type VerifiedAuthIdentity,
} from '../server/instantBookingService.ts';
import {
  formatAuthCountdown,
  normalizeAuthError,
} from '../src/lib/authErrors.ts';

function createAuthOnlyAdapter(
  verifyFn: (token: string) => Promise<VerifiedAuthIdentity>
): InstantBookingAdapter {
  return {
    verifyIdToken: verifyFn,
    async getUserAccount() {
      return null;
    },
    async getCleanerProfile() {
      return null;
    },
    async getProperty() {
      return null;
    },
    async getJob() {
      return null;
    },
    async getRecurringPlan() {
      return null;
    },
    async listCleanerSlotsForDate() {
      return [];
    },
    async listConfirmedCleanerJobsForDate() {
      return [];
    },
    async commitInstantBooking() {},
    async commitConfirmedReschedule() {},
    async commitRecurringOccurrence() {},
  };
}

describe('POST /api/auth/verify token verification & rate limiting', () => {
  test('returns structured token verification failures for missing, expired, revoked, signature, disabled, and unverified tokens', async () => {
    const adapter = createAuthOnlyAdapter(async (token) => {
      if (token === 'expired-token') {
        throw new InstantBookingError(
          401,
          'AUTH_TOKEN_EXPIRED',
          'Firebase ID token has expired. Please refresh your session.',
          ['Your authentication token passed its expiration window.']
        );
      }
      if (token === 'revoked-token') {
        throw new InstantBookingError(
          401,
          'AUTH_TOKEN_REVOKED',
          'Firebase ID token has been revoked. Please sign in again.',
          ['Your previous session was revoked.']
        );
      }
      if (token === 'bad-sig-token') {
        throw new InstantBookingError(
          401,
          'AUTH_TOKEN_INVALID_SIGNATURE',
          'Authentication token signature could not be verified.',
          ['The signing key ID did not match Firebase public certificates.']
        );
      }
      if (token === 'disabled-user') {
        throw new InstantBookingError(
          403,
          'AUTH_USER_DISABLED',
          'This account has been disabled and cannot authenticate.',
          ['Account disabled in Firebase Authentication.']
        );
      }
      if (token === 'unverified-email') {
        return {
          uid: 'user_unverified',
          email: 'unverified@linx.test',
          displayName: 'Unverified User',
          emailVerified: false,
        };
      }
      if (token === 'service-down') {
        throw new InstantBookingError(
          503,
          'AUTH_VERIFICATION_UNAVAILABLE',
          'Authentication verification service is temporarily unavailable.',
          ['Revocation service unreachable.']
        );
      }
      if (token === 'valid-token') {
        return {
          uid: 'user_123',
          email: 'member@linx.test',
          displayName: 'Linx Member',
          emailVerified: true,
        };
      }
      throw new InstantBookingError(401, 'INVALID_AUTH_TOKEN', 'Invalid token.');
    });

    const app = createLinxApp({
      bookingAdapter: adapter,
      allowedOrigins: ['https://ais-dev.example.com'],
      rateLimits: { authIpMax: 50, authUserMax: 50 },
    });

    const server = app.listen(0);
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Missing Bearer header
      const missingResp = await fetch(`${baseUrl}/api/auth/verify`, { method: 'POST' });
      assert.equal(missingResp.status, 401);
      const missingJson = (await missingResp.json()) as Record<string, unknown>;
      assert.equal(missingJson.code, 'MISSING_AUTH_TOKEN');

      // Expired token
      const expiredResp = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { Authorization: 'Bearer expired-token' },
      });
      assert.equal(expiredResp.status, 401);
      const expiredJson = (await expiredResp.json()) as Record<string, unknown>;
      assert.equal(expiredJson.code, 'AUTH_TOKEN_EXPIRED');
      assert.ok(Array.isArray(expiredJson.reasons) && expiredJson.reasons.length === 1);

      // Revoked token
      const revokedResp = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { Authorization: 'Bearer revoked-token' },
      });
      assert.equal(revokedResp.status, 401);
      assert.equal(((await revokedResp.json()) as Record<string, unknown>).code, 'AUTH_TOKEN_REVOKED');

      // Signature failure
      const sigResp = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { Authorization: 'Bearer bad-sig-token' },
      });
      assert.equal(sigResp.status, 401);
      assert.equal(
        ((await sigResp.json()) as Record<string, unknown>).code,
        'AUTH_TOKEN_INVALID_SIGNATURE'
      );

      // Disabled user
      const disabledResp = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { Authorization: 'Bearer disabled-user' },
      });
      assert.equal(disabledResp.status, 403);
      assert.equal(
        ((await disabledResp.json()) as Record<string, unknown>).code,
        'AUTH_USER_DISABLED'
      );

      // Unverified email
      const unverifiedResp = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { Authorization: 'Bearer unverified-email' },
      });
      assert.equal(unverifiedResp.status, 403);
      assert.equal(
        ((await unverifiedResp.json()) as Record<string, unknown>).code,
        'EMAIL_NOT_VERIFIED'
      );

      // Verification unavailable
      const downResp = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { Authorization: 'Bearer service-down' },
      });
      assert.equal(downResp.status, 503);
      assert.equal(
        ((await downResp.json()) as Record<string, unknown>).code,
        'AUTH_VERIFICATION_UNAVAILABLE'
      );

      // Valid token + CORS exposed headers
      const okResp = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-token',
          Origin: 'https://ais-dev.example.com',
        },
      });
      assert.equal(okResp.status, 200);
      const exposed = okResp.headers.get('access-control-expose-headers') || '';
      assert.match(exposed, /Retry-After/i);
      assert.match(exposed, /X-RateLimit-Limit/i);
      const okJson = (await okResp.json()) as Record<string, unknown>;
      assert.equal(okJson.verified, true);
      assert.equal(okJson.uid, 'user_123');
      assert.equal(okJson.emailVerified, true);
    } finally {
      server.close();
    }
  });

  test('enforces per-user and per-IP rate limits with structured 429 metadata and headers', async () => {
    const adapter = createAuthOnlyAdapter(async () => ({
      uid: 'user_rate',
      email: 'rate@linx.test',
      displayName: 'Rate User',
      emailVerified: true,
    }));

    const app = createLinxApp({
      bookingAdapter: adapter,
      rateLimits: { authIpMax: 5, authUserMax: 2, windowMs: 60_000 },
    });

    const server = app.listen(0);
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const r1 = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { Authorization: 'Bearer same-user-token' },
      });
      assert.equal(r1.status, 200);

      const r2 = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { Authorization: 'Bearer same-user-token' },
      });
      assert.equal(r2.status, 200);

      // 3rd request with same token hits per-user rate limit
      const r3 = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { Authorization: 'Bearer same-user-token' },
      });
      assert.equal(r3.status, 429);
      assert.ok(Number(r3.headers.get('retry-after')) >= 1);
      assert.equal(r3.headers.get('x-ratelimit-limit'), '2');
      assert.equal(r3.headers.get('x-ratelimit-remaining'), '0');

      const body3 = (await r3.json()) as {
        code: string;
        retryAfterSeconds: number;
        rateLimit: { scope: string; limit: number; remaining: number; resetAt: string };
      };
      assert.equal(body3.code, 'RATE_LIMIT_EXCEEDED');
      assert.ok(body3.retryAfterSeconds >= 1);
      assert.equal(body3.rateLimit.scope, 'user');
      assert.equal(body3.rateLimit.limit, 2);
      assert.equal(body3.rateLimit.remaining, 0);
      assert.ok(Date.parse(body3.rateLimit.resetAt) > Date.now());
    } finally {
      server.close();
    }
  });
});

describe('normalizeAuthError structured client error mapping', () => {
  test('returns null for benign popup dismissal codes', () => {
    assert.equal(
      normalizeAuthError({ code: 'auth/popup-closed-by-user', message: 'Popup closed' }),
      null
    );
    assert.equal(
      normalizeAuthError({ code: 'auth/cancelled-popup-request', message: 'Cancelled' }),
      null
    );
  });

  test('maps 429 backend rate limit errors with scope, quota, and retryAtMs', () => {
    const nowMs = Date.parse('2026-12-13T12:00:00.000Z');
    const feedback = normalizeAuthError(
      {
        statusCode: 429,
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests from this account.',
        retryAfterSeconds: 45,
        rateLimit: {
          scope: 'user',
          limit: 15,
          remaining: 0,
          retryAfterSeconds: 45,
        },
      },
      { flow: 'session_verify', nowMs }
    );

    assert.ok(feedback);
    assert.equal(feedback.category, 'rate_limit');
    assert.equal(feedback.rateLimitScope, 'user');
    assert.equal(feedback.rateLimitLimit, 15);
    assert.equal(feedback.rateLimitRemaining, 0);
    assert.equal(feedback.retryAfterSeconds, 45);
    assert.equal(feedback.retryAtMs, nowMs + 45_000);
    assert.equal(feedback.recoverableAction, 'wait_cooldown');
  });

  test('maps Firebase auth/too-many-requests into provider rate-limiting alert', () => {
    const nowMs = Date.parse('2026-12-13T12:00:00.000Z');
    const feedback = normalizeAuthError(
      {
        code: 'auth/too-many-requests',
        message: 'Firebase: Access to this account has been temporarily disabled (auth/too-many-requests).',
      },
      { flow: 'signin', nowMs }
    );

    assert.ok(feedback);
    assert.equal(feedback.category, 'rate_limit');
    assert.equal(feedback.rateLimitScope, 'provider');
    assert.equal(feedback.retryAfterSeconds, 60);
    assert.equal(feedback.retryAtMs, nowMs + 60_000);
  });

  test('maps detailed token verification failures with appropriate recovery actions', () => {
    const expired = normalizeAuthError({
      statusCode: 401,
      code: 'AUTH_TOKEN_EXPIRED',
      message: 'Token expired',
      reasons: ['Clock skew or expired ID token.'],
    });
    assert.ok(expired);
    assert.equal(expired.category, 'token_verification');
    assert.equal(expired.recoverableAction, 'refresh_token');
    assert.equal(expired.failureReason, 'Clock skew or expired ID token.');

    const revoked = normalizeAuthError({
      statusCode: 401,
      code: 'AUTH_TOKEN_REVOKED',
      message: 'Token revoked',
    });
    assert.ok(revoked);
    assert.equal(revoked.category, 'token_verification');
    assert.equal(revoked.recoverableAction, 'reauthenticate');

    const sig = normalizeAuthError({
      statusCode: 401,
      code: 'AUTH_TOKEN_INVALID_SIGNATURE',
      message: 'Bad signature',
    });
    assert.ok(sig);
    assert.equal(sig.category, 'token_verification');
    assert.equal(sig.code, 'AUTH_TOKEN_INVALID_SIGNATURE');

    const aud = normalizeAuthError({
      statusCode: 401,
      code: 'AUTH_TOKEN_AUDIENCE_MISMATCH',
      message: 'Audience mismatch',
    });
    assert.ok(aud);
    assert.equal(aud.category, 'token_verification');
    assert.equal(aud.recoverableAction, 'reauthenticate');

    const email = normalizeAuthError({
      statusCode: 403,
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Unverified email',
    });
    assert.ok(email);
    assert.equal(email.category, 'token_verification');
    assert.equal(email.recoverableAction, 'reauthenticate');
  });

  test('redacts raw JWT strings from displayed error messages and formats countdowns cleanly', () => {
    const fakeJwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.signaturepart123';
    const feedback = normalizeAuthError(
      new Error(`Unexpected failure with Bearer ${fakeJwt}`),
      { flow: 'signin' }
    );
    assert.ok(feedback);
    assert.ok(!feedback.message.includes(fakeJwt));
    assert.match(feedback.message, /\[redacted\]/);

    assert.equal(formatAuthCountdown(42), '42s');
    assert.equal(formatAuthCountdown(60), '1m');
    assert.equal(formatAuthCountdown(95), '1m 35s');
  });
});
