export type AuthErrorCategory =
  | 'token_verification'
  | 'rate_limit'
  | 'popup'
  | 'network'
  | 'account'
  | 'configuration'
  | 'generic';

export type AuthVerificationStage =
  | 'google_oauth'
  | 'token_fetch'
  | 'token_verification'
  | 'session_sync';

export type AuthRecoverableAction =
  | 'refresh_token'
  | 'reauthenticate'
  | 'retry_signin'
  | 'check_popups'
  | 'wait_cooldown';

export interface AuthErrorFeedback {
  category: AuthErrorCategory;
  severity: 'error' | 'warning';
  code: string;
  title: string;
  message: string;
  verificationStage?: AuthVerificationStage;
  failureReason?: string;
  reasons?: string[];
  httpStatus?: number;
  retryAfterSeconds?: number;
  retryAtMs?: number;
  rateLimitScope?: 'ip' | 'user' | 'provider';
  rateLimitLimit?: number;
  rateLimitRemaining?: number;
  guidance: string[];
  recoverableAction?: AuthRecoverableAction;
  occurredAt: string;
}

export interface NormalizeAuthErrorContext {
  flow?: 'signin' | 'signup' | 'session_verify' | 'account_load';
  nowMs?: number;
}

interface ErrorLike {
  code?: unknown;
  statusCode?: unknown;
  message?: unknown;
  reasons?: unknown;
  retryAfterSeconds?: unknown;
  rateLimit?: {
    scope?: unknown;
    limit?: unknown;
    remaining?: unknown;
    retryAfterSeconds?: unknown;
    resetAt?: unknown;
  };
}

const BENIGN_CANCEL_CODES = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
]);

function extractErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const raw = (err as ErrorLike).code;
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
  }
  if (err instanceof Error && err.message) {
    const firebaseMatch = err.message.match(/\((auth\/[a-z0-9-]+)\)/i);
    if (firebaseMatch?.[1]) {
      return firebaseMatch[1].toLowerCase();
    }
  }
  return '';
}

function extractStatusCode(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null && 'statusCode' in err) {
    const val = Number((err as ErrorLike).statusCode);
    if (Number.isFinite(val) && val > 0) return val;
  }
  return undefined;
}

function extractReasons(err: unknown): string[] {
  if (typeof err === 'object' && err !== null && 'reasons' in err) {
    const raw = (err as ErrorLike).reasons;
    if (Array.isArray(raw)) {
      return raw
        .map((item) => sanitizeDisplayText(String(item || '')))
        .filter(Boolean);
    }
  }
  return [];
}

function sanitizeDisplayText(text: string): string {
  // Never surface raw JWTs or Bearer strings in UI feedback.
  return text
    .replace(/Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\b/g, '[redacted-token]')
    .trim();
}

export function formatAuthCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  if (clamped < 60) return `${clamped}s`;
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function getVerificationStageLabel(stage?: AuthVerificationStage): string {
  switch (stage) {
    case 'google_oauth':
      return 'Google Sign-In Handshake';
    case 'token_fetch':
      return 'ID Token Retrieval';
    case 'token_verification':
      return 'Server Token Verification';
    case 'session_sync':
      return 'Account Session Sync';
    default:
      return 'Authentication';
  }
}

export function getRateLimitScopeLabel(scope?: 'ip' | 'user' | 'provider'): string {
  switch (scope) {
    case 'user':
      return 'Account Rate Limit';
    case 'ip':
      return 'Network Rate Limit';
    case 'provider':
      return 'Sign-In Provider Limit';
    default:
      return 'Rate Limit Active';
  }
}

/**
 * Converts Firebase Auth errors, backend API token verification failures, and HTTP 429
 * rate-limit responses into structured, user-safe feedback for AuthModal.
 *
 * Returns `null` when the user intentionally closed or superseded the Google sign-in popup.
 */
export function normalizeAuthError(
  err: unknown,
  context: NormalizeAuthErrorContext = {}
): AuthErrorFeedback | null {
  const nowMs = context.nowMs ?? Date.now();
  const occurredAt = new Date(nowMs).toISOString();
  const flow = context.flow || 'signin';
  const code = extractErrorCode(err);
  const normalizedCode = code.toLowerCase();
  const upperCode = code.toUpperCase();
  const statusCode = extractStatusCode(err);
  const reasons = extractReasons(err);
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';
  const safeMessage = sanitizeDisplayText(rawMessage);

  // 1. User cancelled popup intentionally -> no error banner
  if (
    BENIGN_CANCEL_CODES.has(normalizedCode) ||
    /popup-closed-by-user|cancelled-popup-request/i.test(rawMessage)
  ) {
    return null;
  }

  // 2. Backend / Provider Rate-Limiting Alerts (HTTP 429 or Firebase too-many-requests)
  if (
    statusCode === 429 ||
    upperCode === 'RATE_LIMIT_EXCEEDED' ||
    normalizedCode === 'auth/too-many-requests' ||
    normalizedCode === 'auth/quota-exceeded'
  ) {
    const errObj = (typeof err === 'object' && err !== null ? err : {}) as ErrorLike;
    const rl = errObj.rateLimit;
    const rawRetry =
      Number(errObj.retryAfterSeconds) ||
      Number(rl?.retryAfterSeconds) ||
      (normalizedCode === 'auth/too-many-requests' ? 60 : 30);
    const retryAfterSeconds = Math.max(1, Math.min(3600, Math.ceil(rawRetry)));

    let retryAtMs = nowMs + retryAfterSeconds * 1000;
    if (rl?.resetAt && typeof rl.resetAt === 'string') {
      const parsedReset = Date.parse(rl.resetAt);
      if (Number.isFinite(parsedReset) && parsedReset > nowMs) {
        retryAtMs = parsedReset;
      }
    }

    const scope: 'ip' | 'user' | 'provider' =
      rl?.scope === 'user' || rl?.scope === 'ip'
        ? rl.scope
        : normalizedCode.startsWith('auth/')
          ? 'provider'
          : 'ip';

    const rateLimitLimit =
      typeof rl?.limit === 'number' && Number.isFinite(rl.limit) ? rl.limit : undefined;
    const rateLimitRemaining =
      typeof rl?.remaining === 'number' && Number.isFinite(rl.remaining)
        ? rl.remaining
        : 0;

    return {
      category: 'rate_limit',
      severity: 'warning',
      code: upperCode === 'RATE_LIMIT_EXCEEDED' ? 'RATE_LIMIT_EXCEEDED' : code || 'RATE_LIMIT_EXCEEDED',
      title:
        scope === 'provider'
          ? 'Too Many Sign-In Attempts'
          : scope === 'user'
            ? 'Account Verification Rate Limited'
            : 'Too Many Requests From This Network',
      message:
        scope === 'provider'
          ? 'Google & Firebase temporarily paused sign-in attempts from this device to protect your account.'
          : safeMessage ||
            'Authentication requests are temporarily throttled. Please wait for the cooldown timer to finish.',
      verificationStage: flow === 'session_verify' ? 'token_verification' : 'google_oauth',
      failureReason:
        scope === 'provider'
          ? 'Multiple rapid authentication attempts triggered Firebase abuse protection.'
          : scope === 'user'
            ? 'Per-account verification request quota was exceeded for the current 1-minute window.'
            : 'Per-network request quota was exceeded for the current 1-minute window.',
      reasons,
      httpStatus: statusCode || (scope === 'provider' ? undefined : 429),
      retryAfterSeconds,
      retryAtMs,
      rateLimitScope: scope,
      rateLimitLimit,
      rateLimitRemaining,
      guidance: [
        'Wait for the cooldown countdown to finish before retrying.',
        'Avoid clicking Sign In repeatedly while a Google popup is already opening.',
        scope === 'ip'
          ? 'If you are on a shared office or VPN network, retry after the window resets.'
          : 'Once unlocked, a single fresh sign-in attempt will restore access.',
      ],
      recoverableAction: 'wait_cooldown',
      occurredAt,
    };
  }

  // 3. Detailed Token Verification Failures (Backend Admin SDK & Firebase Client Token Errors)
  if (
    upperCode === 'AUTH_TOKEN_EXPIRED' ||
    normalizedCode === 'auth/id-token-expired' ||
    normalizedCode === 'auth/user-token-expired'
  ) {
    return {
      category: 'token_verification',
      severity: 'error',
      code: upperCode === 'AUTH_TOKEN_EXPIRED' ? 'AUTH_TOKEN_EXPIRED' : code,
      title: 'Session Token Expired',
      message: 'Your authentication token expired before verification could finish.',
      verificationStage: 'token_verification',
      failureReason:
        reasons[0] ||
        'The Firebase ID token passed its validity window or your device clock is out of sync.',
      reasons,
      httpStatus: statusCode || 401,
      guidance: [
        'Click "Refresh Token & Retry" to request a new signed token immediately.',
        'Verify your device date and time are set automatically.',
      ],
      recoverableAction: 'refresh_token',
      occurredAt,
    };
  }

  if (
    upperCode === 'AUTH_TOKEN_REVOKED' ||
    normalizedCode === 'auth/id-token-revoked'
  ) {
    return {
      category: 'token_verification',
      severity: 'error',
      code: upperCode === 'AUTH_TOKEN_REVOKED' ? 'AUTH_TOKEN_REVOKED' : code,
      title: 'Session Token Revoked',
      message: 'This session was invalidated and can no longer be verified.',
      verificationStage: 'token_verification',
      failureReason:
        reasons[0] ||
        'Your credentials were revoked (for example, after a password change or remote sign-out).',
      reasons,
      httpStatus: statusCode || 401,
      guidance: [
        'Sign out and re-authenticate with Google to issue a fresh verified session.',
        'Make sure you select the active Google account tied to your LINX profile.',
      ],
      recoverableAction: 'reauthenticate',
      occurredAt,
    };
  }

  if (upperCode === 'AUTH_TOKEN_INVALID_SIGNATURE') {
    return {
      category: 'token_verification',
      severity: 'error',
      code: 'AUTH_TOKEN_INVALID_SIGNATURE',
      title: 'Token Signature Verification Failed',
      message: 'The server could not verify the cryptographic signature on your session token.',
      verificationStage: 'token_verification',
      failureReason:
        reasons[0] ||
        'The ID token signature or signing key ID did not match Firebase public certificates.',
      reasons,
      httpStatus: statusCode || 401,
      guidance: [
        'Click "Refresh Token & Retry" to fetch a newly signed token.',
        'If the issue persists, sign out completely and sign back in with Google.',
      ],
      recoverableAction: 'refresh_token',
      occurredAt,
    };
  }

  if (
    upperCode === 'AUTH_TOKEN_AUDIENCE_MISMATCH' ||
    upperCode === 'AUTH_TOKEN_ISSUER_MISMATCH'
  ) {
    return {
      category: 'token_verification',
      severity: 'error',
      code: upperCode,
      title:
        upperCode === 'AUTH_TOKEN_AUDIENCE_MISMATCH'
          ? 'Token Project Audience Mismatch'
          : 'Token Issuer Verification Failed',
      message: 'Your authentication token does not match the configured LINX backend project.',
      verificationStage: 'token_verification',
      failureReason:
        reasons[0] ||
        (upperCode === 'AUTH_TOKEN_AUDIENCE_MISMATCH'
          ? 'The token audience claim (aud) did not match this Firebase project.'
          : 'The token issuer claim (iss) did not match the expected Firebase Auth authority.'),
      reasons,
      httpStatus: statusCode || 401,
      guidance: [
        'Reload the page so the latest app configuration is active, then sign in again.',
        'If you run a custom backend URL, confirm it targets the same Firebase project.',
      ],
      recoverableAction: 'reauthenticate',
      occurredAt,
    };
  }

  if (
    upperCode === 'AUTH_TOKEN_MALFORMED' ||
    upperCode === 'MISSING_AUTH_TOKEN' ||
    upperCode === 'INVALID_AUTH_TOKEN' ||
    upperCode === 'NOT_AUTHENTICATED' ||
    normalizedCode === 'auth/invalid-user-token' ||
    normalizedCode === 'auth/invalid-id-token' ||
    normalizedCode === 'auth/invalid-credential' ||
    normalizedCode === 'auth/invalid-oauth-response'
  ) {
    const isMissing =
      upperCode === 'MISSING_AUTH_TOKEN' || upperCode === 'NOT_AUTHENTICATED';
    return {
      category: 'token_verification',
      severity: 'error',
      code: code || 'INVALID_AUTH_TOKEN',
      title: isMissing
        ? 'Missing Authentication Token'
        : upperCode === 'AUTH_TOKEN_MALFORMED'
          ? 'Malformed Session Token'
          : 'Token Verification Failed',
      message: isMissing
        ? 'No active session token was found when verifying your account.'
        : 'Your authentication token could not be verified by the server.',
      verificationStage: isMissing ? 'token_fetch' : 'token_verification',
      failureReason:
        reasons[0] ||
        (isMissing
          ? 'The browser did not supply a valid Firebase Bearer token.'
          : 'The submitted token failed structural or claim validation.'),
      reasons,
      httpStatus: statusCode || 401,
      guidance: [
        'Click "Refresh Token & Retry" or sign in again with Google.',
        'Disable browser extensions that strip Authorization headers or block third-party auth cookies.',
      ],
      recoverableAction: isMissing ? 'retry_signin' : 'refresh_token',
      occurredAt,
    };
  }

  if (upperCode === 'EMAIL_NOT_VERIFIED') {
    return {
      category: 'token_verification',
      severity: 'error',
      code: 'EMAIL_NOT_VERIFIED',
      title: 'Verified Email Required',
      message: 'LINX requires a verified email address on your Google account.',
      verificationStage: 'token_verification',
      failureReason:
        reasons[0] || 'The email_verified claim on your ID token is false.',
      reasons,
      httpStatus: statusCode || 403,
      guidance: [
        'Verify your email address in your Google Account settings.',
        'Or sign out and choose a Google account with a verified primary email.',
      ],
      recoverableAction: 'reauthenticate',
      occurredAt,
    };
  }

  if (upperCode === 'AUTH_VERIFICATION_UNAVAILABLE') {
    return {
      category: 'token_verification',
      severity: 'warning',
      code: 'AUTH_VERIFICATION_UNAVAILABLE',
      title: 'Token Verification Service Unavailable',
      message: 'Google Sign-In succeeded, but backend token verification is temporarily unreachable.',
      verificationStage: 'token_verification',
      failureReason:
        reasons[0] ||
        'The backend could not validate token revocation status or reach the verification service.',
      reasons,
      httpStatus: statusCode || 503,
      guidance: [
        'Wait a few seconds and click "Refresh Token & Retry".',
        'If this persists, check that the LINX API backend is reachable and properly configured.',
      ],
      recoverableAction: 'refresh_token',
      occurredAt,
    };
  }

  // 4. Account-level restrictions
  if (
    upperCode === 'AUTH_USER_DISABLED' ||
    normalizedCode === 'auth/user-disabled'
  ) {
    return {
      category: 'account',
      severity: 'error',
      code: upperCode === 'AUTH_USER_DISABLED' ? 'AUTH_USER_DISABLED' : code,
      title: 'Account Disabled',
      message: 'This Google account has been disabled for LINX access.',
      verificationStage: 'token_verification',
      failureReason:
        reasons[0] || 'The account status is disabled in Firebase Authentication.',
      reasons,
      httpStatus: statusCode || 403,
      guidance: [
        'Sign out and try a different authorized Google account.',
        'Contact support if you believe this restriction was applied in error.',
      ],
      recoverableAction: 'reauthenticate',
      occurredAt,
    };
  }

  if (normalizedCode === 'auth/account-exists-with-different-credential') {
    return {
      category: 'account',
      severity: 'error',
      code,
      title: 'Account Linked to Another Sign-In Method',
      message: 'An account with this email already exists using a different sign-in provider.',
      verificationStage: 'google_oauth',
      failureReason: 'Credential conflict for an existing email address.',
      guidance: [
        'Use the sign-in method originally linked to this email address.',
      ],
      recoverableAction: 'retry_signin',
      occurredAt,
    };
  }

  // 5. Popup / browser restrictions
  if (normalizedCode === 'auth/popup-blocked') {
    return {
      category: 'popup',
      severity: 'warning',
      code,
      title: 'Google Sign-In Popup Blocked',
      message: 'Your browser blocked the Google authentication window before sign-in could start.',
      verificationStage: 'google_oauth',
      failureReason: 'Browser popup blocker prevented the OAuth window from opening.',
      guidance: [
        'Allow popups for this site in your browser address bar.',
        'Click the sign-in button again to launch the Google window.',
      ],
      recoverableAction: 'check_popups',
      occurredAt,
    };
  }

  // 6. Network & connectivity errors
  if (
    normalizedCode === 'auth/network-request-failed' ||
    normalizedCode === 'auth/timeout' ||
    upperCode === 'API_NETWORK_ERROR' ||
    statusCode === 503
  ) {
    return {
      category: 'network',
      severity: 'warning',
      code: code || 'API_NETWORK_ERROR',
      title: 'Connection Interrupted During Sign-In',
      message:
        safeMessage ||
        'Unable to reach authentication servers. Check your internet connection and retry.',
      verificationStage:
        flow === 'session_verify' ? 'token_verification' : 'session_sync',
      failureReason:
        reasons[0] ||
        'A network error or upstream timeout prevented completing authentication.',
      reasons,
      httpStatus: statusCode,
      guidance: [
        'Confirm you have an active internet connection.',
        'If using a VPN or firewall, ensure Firebase and LINX API hosts are allowed.',
      ],
      recoverableAction: 'retry_signin',
      occurredAt,
    };
  }

  // 7. Domain / CORS / Auth configuration issues
  if (
    normalizedCode === 'auth/unauthorized-domain' ||
    normalizedCode === 'auth/operation-not-allowed' ||
    normalizedCode === 'auth/app-not-authorized' ||
    normalizedCode === 'auth/invalid-api-key' ||
    upperCode === 'CORS_ORIGIN_FORBIDDEN'
  ) {
    return {
      category: 'configuration',
      severity: 'error',
      code: code || 'AUTH_CONFIGURATION_ERROR',
      title:
        upperCode === 'CORS_ORIGIN_FORBIDDEN'
          ? 'API Origin Not Permitted'
          : 'Sign-In Domain Not Authorized',
      message:
        upperCode === 'CORS_ORIGIN_FORBIDDEN'
          ? 'This browser origin is not allowed to call the configured LINX API backend.'
          : 'Google Sign-In is not currently authorized for this domain or app configuration.',
      verificationStage:
        upperCode === 'CORS_ORIGIN_FORBIDDEN' ? 'token_verification' : 'google_oauth',
      failureReason:
        reasons[0] ||
        'Firebase Auth authorized domains or backend CORS origins do not include this host.',
      reasons,
      httpStatus: statusCode,
      guidance: [
        'Open LINX from its authorized web URL.',
        'If you manage this deployment, verify authorized domains and CORS_ALLOWED_ORIGINS.',
      ],
      recoverableAction: 'retry_signin',
      occurredAt,
    };
  }

  // 8. Fallback for 401/403 API errors not explicitly matched above
  if (statusCode === 401 || statusCode === 403) {
    return {
      category: 'token_verification',
      severity: 'error',
      code: code || `HTTP_${statusCode}`,
      title:
        statusCode === 401
          ? 'Authentication Rejected'
          : 'Account Access Denied',
      message:
        safeMessage ||
        'Your authentication credentials could not be accepted for this action.',
      verificationStage: 'token_verification',
      failureReason:
        reasons[0] || 'The server denied the authenticated session token.',
      reasons,
      httpStatus: statusCode,
      guidance: [
        'Click "Refresh Token & Retry" to obtain a fresh ID token.',
        'If the problem continues, sign out and sign in with Google again.',
      ],
      recoverableAction: statusCode === 401 ? 'refresh_token' : 'reauthenticate',
      occurredAt,
    };
  }

  // 9. Generic fallback
  const isAccountLoad = flow === 'account_load';
  return {
    category: 'generic',
    severity: 'error',
    code: code || (isAccountLoad ? 'ACCOUNT_SYNC_FAILED' : 'AUTH_SIGNIN_FAILED'),
    title: isAccountLoad
      ? 'Could Not Finish Account Setup'
      : flow === 'signup'
        ? 'Google Sign-Up Interrupted'
        : 'Google Sign-In Interrupted',
    message:
      safeMessage ||
      (isAccountLoad
        ? 'Could not load your account settings. Please try signing in again.'
        : flow === 'signup'
          ? 'Google sign-up could not complete. Please allow popups and try again.'
          : 'Google sign-in could not complete. Please allow popups and try again.'),
    verificationStage: isAccountLoad ? 'session_sync' : 'google_oauth',
    reasons,
    httpStatus: statusCode,
    guidance: [
      'Check that popups and cookies are enabled for this browser tab.',
      'Try signing in again in a moment.',
    ],
    recoverableAction: 'retry_signin',
    occurredAt,
  };
}
