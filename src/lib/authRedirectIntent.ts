import type { AccountRole, HostType } from '../types/linx';

/**
 * Sign-in intent that must survive a full-page Google redirect (used when the
 * popup is blocked, which is common on mobile). Stored in sessionStorage so
 * the chosen role, host type and terms acceptance are still known when the
 * redirect result comes back.
 */
export interface StoredAuthIntent {
  flow: 'signin' | 'signup';
  signup?: {
    role: AccountRole;
    hostType: HostType;
    displayName?: string;
    termsAccepted?: boolean;
    termsVersion?: string;
    privacyVersion?: string;
  };
  preferredHostType?: HostType;
  savedAt: number;
}

export const AUTH_INTENT_STORAGE_KEY = 'linx:auth-redirect-intent';
const MAX_AGE_MS = 15 * 60 * 1000;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isRole(value: unknown): value is AccountRole {
  return value === 'cleaner' || value === 'customer';
}

function isHostType(value: unknown): value is HostType {
  return value === 'str_host' || value === 'residential';
}

export function saveAuthRedirectIntent(
  intent: Omit<StoredAuthIntent, 'savedAt'>,
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(
      AUTH_INTENT_STORAGE_KEY,
      JSON.stringify({ ...intent, savedAt: Date.now() } satisfies StoredAuthIntent)
    );
  } catch {
    // Storage full or disabled: the redirect still works, just without the stored role.
  }
}

export function readAuthRedirectIntent(
  storage: StorageLike | null = defaultStorage(),
  now: number = Date.now()
): StoredAuthIntent | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(AUTH_INTENT_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAuthIntent>;
    if (parsed.flow !== 'signin' && parsed.flow !== 'signup') return null;
    if (typeof parsed.savedAt !== 'number' || now - parsed.savedAt > MAX_AGE_MS) return null;

    const intent: StoredAuthIntent = { flow: parsed.flow, savedAt: parsed.savedAt };
    if (parsed.flow === 'signup') {
      const s = parsed.signup;
      if (!s || !isRole(s.role) || !isHostType(s.hostType)) return null;
      intent.signup = {
        role: s.role,
        hostType: s.hostType,
        ...(typeof s.displayName === 'string' ? { displayName: s.displayName } : {}),
        ...(typeof s.termsAccepted === 'boolean' ? { termsAccepted: s.termsAccepted } : {}),
        ...(typeof s.termsVersion === 'string' ? { termsVersion: s.termsVersion } : {}),
        ...(typeof s.privacyVersion === 'string' ? { privacyVersion: s.privacyVersion } : {}),
      };
    }
    if (isHostType(parsed.preferredHostType)) {
      intent.preferredHostType = parsed.preferredHostType;
    }
    return intent;
  } catch {
    return null;
  }
}

export function clearAuthRedirectIntent(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(AUTH_INTENT_STORAGE_KEY);
  } catch {
    // ignore
  }
}
