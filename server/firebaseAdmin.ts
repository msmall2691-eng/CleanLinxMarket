import fs from 'node:fs';
import path from 'node:path';
import { cert, getApp, getApps, initializeApp, type App, type AppOptions } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { OAuth2Client } from 'google-auth-library';
import type { VerifiedAuthIdentity } from './instantBookingService.ts';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

function readAppletConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      cachedConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
      return cachedConfig;
    }
  } catch {
    // Fallback to environment variables when config file is unavailable
  }
  cachedConfig = {};
  return cachedConfig;
}

export function getConfiguredProjectId(): string {
  const fromEnv = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    ''
  ).trim();
  if (fromEnv) return fromEnv;
  return (readAppletConfig().projectId || '').trim();
}

export function getConfiguredFirestoreDatabaseId(): string {
  const fromEnv = (process.env.FIRESTORE_DATABASE_ID || '').trim();
  if (fromEnv) return fromEnv;
  return (readAppletConfig().firestoreDatabaseId || '(default)').trim() || '(default)';
}

export function isEmulatorEnvironment(): {
  firestoreEmulator: boolean;
  authEmulator: boolean;
} {
  return {
    firestoreEmulator: Boolean((process.env.FIRESTORE_EMULATOR_HOST || '').trim()),
    authEmulator: Boolean((process.env.FIREBASE_AUTH_EMULATOR_HOST || '').trim()),
  };
}

/**
 * Reads a Google service account key from FIREBASE_SERVICE_ACCOUNT_JSON.
 * Accepts the raw JSON key file contents or a base64-encoded copy of it, and
 * tolerates common copy/paste damage (wrapping quotes, real line breaks inside
 * the private key, escaped quotes).
 */
function readServiceAccountFromEnv(): Record<string, string> | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;

  const candidates: string[] = [];
  const push = (value: string) => {
    const v = value.trim();
    if (v && !candidates.includes(v)) candidates.push(v);
  };

  push(raw);
  // Wrapped in quotes by the host or the person pasting it.
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    try {
      const unwrapped = JSON.parse(raw);
      if (typeof unwrapped === 'string') push(unwrapped);
    } catch {
      // not a JSON string literal
    }
    push(raw.slice(1, -1));
  }
  // Base64-encoded copy of the key file.
  if (!raw.startsWith('{')) {
    try {
      push(Buffer.from(raw, 'base64').toString('utf8'));
    } catch {
      // not base64
    }
  }
  // Real line breaks inside the private key string make the JSON invalid;
  // turn them back into \\n escapes.
  for (const c of [...candidates]) {
    push(
      c.replace(/-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----(\r?\n)?/, (block) =>
        block.replace(/\r?\n/g, '\\n')
      )
    );
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, string>;
      if (!parsed || typeof parsed !== 'object' || typeof parsed.private_key !== 'string') continue;
      // Some hosts store the key with literal "\\n" sequences instead of newlines.
      parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
      return parsed;
    } catch {
      // try the next candidate
    }
  }

  // Safe diagnostics only: never log the value itself.
  console.error(
    '[LINX Auth] FIREBASE_SERVICE_ACCOUNT_JSON is set but could not be parsed.',
    JSON.stringify({
      length: raw.length,
      startsWith: raw.slice(0, 1),
      endsWith: raw.slice(-1),
      hasRealNewlines: /\n/.test(raw),
      hasPrivateKeyField: raw.includes('private_key'),
    })
  );
  return null;
}

let adminApp: App | null = null;
let adminDb: Firestore | null = null;
let adminAuth: Auth | null = null;
const oidcClient = new OAuth2Client();

export function getAdminApp(): App {
  if (adminApp) return adminApp;
  const projectId = getConfiguredProjectId();
  if (getApps().length > 0) {
    adminApp = getApp();
    return adminApp;
  }
  const options: AppOptions = {};
  if (projectId) options.projectId = projectId;
  const serviceAccount = readServiceAccountFromEnv();
  if (serviceAccount) {
    // Hosts outside Google Cloud (e.g. Railway) have no metadata server, so
    // Application Default Credentials cannot be found. Use the explicit key.
    options.credential = cert(serviceAccount);
    if (!options.projectId && typeof serviceAccount.project_id === 'string') {
      options.projectId = serviceAccount.project_id;
    }
  }
  const bucket = (process.env.GCS_MEDIA_BUCKET || '').trim();
  if (bucket) options.storageBucket = bucket;
  adminApp = initializeApp(Object.keys(options).length > 0 ? options : undefined);
  return adminApp;
}

export function getAdminFirestore(): Firestore {
  if (adminDb) return adminDb;
  const app = getAdminApp();
  const dbId = getConfiguredFirestoreDatabaseId();
  const isDefault = !dbId || dbId === '(default)';
  adminDb = isDefault ? getFirestore(app) : getFirestore(app, dbId);
  return adminDb;
}

export function getAdminAuth(): Auth {
  if (adminAuth) return adminAuth;
  adminAuth = getAuth(getAdminApp());
  return adminAuth;
}

export class FirebaseAuthVerificationError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly reason?: string;

  constructor(statusCode: number, code: string, message: string, reason?: string) {
    super(message);
    this.name = 'FirebaseAuthVerificationError';
    this.statusCode = statusCode;
    this.code = code;
    this.reason = reason;
  }
}

export async function verifyAdminFirebaseIdToken(
  idToken: string
): Promise<VerifiedAuthIdentity> {
  const trimmed = (idToken || '').trim();
  if (!trimmed) {
    throw new FirebaseAuthVerificationError(
      401,
      'MISSING_AUTH_TOKEN',
      'Missing Firebase Bearer ID token.',
      'No authentication token was attached to the request.'
    );
  }
  try {
    const auth = getAdminAuth();
    // Enforce revocation check by default (requires roles/firebaseauth.viewer on linx-backend);
    // can only be disabled explicitly via FIREBASE_CHECK_TOKEN_REVOCATION=false.
    const checkRevoked = process.env.FIREBASE_CHECK_TOKEN_REVOCATION !== 'false';
    const decoded = await auth.verifyIdToken(trimmed, checkRevoked);
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : '',
      displayName: typeof decoded.name === 'string' ? decoded.name : '',
      emailVerified: decoded.email_verified === true,
      isAdmin: decoded.admin === true,
    };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const rawMessage = err instanceof Error ? err.message : '';

    if (code === 'auth/id-token-revoked') {
      throw new FirebaseAuthVerificationError(
        401,
        'AUTH_TOKEN_REVOKED',
        'Firebase ID token has been revoked. Please sign in again.',
        'Your previous session was revoked or invalidated. Re-authenticating with Google will issue a fresh session.'
      );
    }
    if (code === 'auth/id-token-expired') {
      throw new FirebaseAuthVerificationError(
        401,
        'AUTH_TOKEN_EXPIRED',
        'Firebase ID token has expired. Please refresh your session.',
        'Your authentication token passed its expiration window or your device clock may be skewed.'
      );
    }
    if (code === 'auth/user-disabled') {
      throw new FirebaseAuthVerificationError(
        403,
        'AUTH_USER_DISABLED',
        'This account has been disabled and cannot authenticate.',
        'The account associated with this Google identity is currently disabled.'
      );
    }
    if (
      code !== 'auth/insufficient-permission' &&
      code !== 'auth/internal-error'
    ) {
      if (/\baud\b|audience|project id/i.test(rawMessage)) {
        throw new FirebaseAuthVerificationError(
          401,
          'AUTH_TOKEN_AUDIENCE_MISMATCH',
          'Authentication token audience does not match this LINX environment.',
          'The ID token was issued for a different Firebase project or environment.'
        );
      }
      if (/\biss\b|issuer/i.test(rawMessage)) {
        throw new FirebaseAuthVerificationError(
          401,
          'AUTH_TOKEN_ISSUER_MISMATCH',
          'Authentication token issuer could not be verified.',
          'The ID token issuer claim did not match the expected Firebase Authentication authority.'
        );
      }
      if (/signature|\bkid\b|public key|certificate/i.test(rawMessage)) {
        throw new FirebaseAuthVerificationError(
          401,
          'AUTH_TOKEN_INVALID_SIGNATURE',
          'Authentication token signature could not be verified.',
          'The cryptographic signature or signing key ID on the token failed verification.'
        );
      }
      if (
        code === 'auth/argument-error' ||
        /decoding|malformed|three parts|jwt/i.test(rawMessage)
      ) {
        throw new FirebaseAuthVerificationError(
          401,
          'AUTH_TOKEN_MALFORMED',
          'Authentication token format is invalid or corrupted.',
          'The submitted token could not be decoded as a valid Firebase ID token.'
        );
      }
      if (
        code.startsWith('auth/') ||
        /token|jwt|signature|aud|iss|kid/i.test(rawMessage)
      ) {
        throw new FirebaseAuthVerificationError(
          401,
          'INVALID_AUTH_TOKEN',
          'Invalid or malformed Firebase ID token.',
          'The server rejected the authentication token during verification.'
        );
      }
    }
    console.error(
      '[LINX Auth] Firebase ID token verification unavailable:',
      code || (err instanceof Error ? err.name : 'UNKNOWN_ERROR')
    );
    throw new FirebaseAuthVerificationError(
      503,
      'AUTH_VERIFICATION_UNAVAILABLE',
      'Authentication verification service is temporarily unavailable.',
      'The backend could not complete token verification right now. Please retry shortly.'
    );
  }
}

export interface VerifiedOidcCaller {
  email: string;
  subject: string;
  audience: string;
}

/**
 * Verifies a Google-signed OIDC ID token sent by Cloud Scheduler to internal cron endpoints.
 */
export async function verifySchedulerOidcToken(params: {
  bearerToken: string;
  expectedAudience: string;
  expectedServiceAccountEmail?: string;
}): Promise<VerifiedOidcCaller | null> {
  const token = (params.bearerToken || '').trim();
  const expectedAud = (params.expectedAudience || '').trim();
  if (!token || !expectedAud) return null;

  try {
    const ticket = await oidcClient.verifyIdToken({
      idToken: token,
      audience: expectedAud,
    });
    const payload = ticket.getPayload();
    if (!payload) return null;
    if (payload.email_verified !== true) return null;

    const email = (payload.email || '').trim().toLowerCase();
    if (!email) return null;

    const expectedEmail = (params.expectedServiceAccountEmail || '')
      .trim()
      .toLowerCase();
    if (expectedEmail && email !== expectedEmail) {
      return null;
    }

    return {
      email,
      subject: payload.sub || '',
      audience: Array.isArray(payload.aud) ? payload.aud[0] || '' : String(payload.aud || ''),
    };
  } catch {
    return null;
  }
}
