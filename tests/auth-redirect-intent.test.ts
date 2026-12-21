/**
 * Google redirect sign-in must not lose the role the person picked.
 *
 * Run with:
 *   npx tsx --test tests/auth-redirect-intent.test.ts
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_INTENT_STORAGE_KEY,
  clearAuthRedirectIntent,
  readAuthRedirectIntent,
  saveAuthRedirectIntent,
} from '../src/lib/authRedirectIntent.ts';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    raw: map,
  };
}

describe('auth redirect intent', () => {
  test('signup intent round-trips with role, host type and terms', () => {
    const storage = memoryStorage();
    saveAuthRedirectIntent(
      {
        flow: 'signup',
        signup: {
          role: 'cleaner',
          hostType: 'residential',
          displayName: 'Sam',
          termsAccepted: true,
          termsVersion: '2026-04-01',
          privacyVersion: '2026-04-01',
        },
      },
      storage
    );
    const intent = readAuthRedirectIntent(storage);
    assert.ok(intent);
    assert.equal(intent.flow, 'signup');
    assert.equal(intent.signup?.role, 'cleaner');
    assert.equal(intent.signup?.hostType, 'residential');
    assert.equal(intent.signup?.displayName, 'Sam');
    assert.equal(intent.signup?.termsAccepted, true);
  });

  test('signin intent keeps preferred host type', () => {
    const storage = memoryStorage();
    saveAuthRedirectIntent({ flow: 'signin', preferredHostType: 'str_host' }, storage);
    const intent = readAuthRedirectIntent(storage);
    assert.equal(intent?.flow, 'signin');
    assert.equal(intent?.preferredHostType, 'str_host');
    assert.equal(intent?.signup, undefined);
  });

  test('expired intent is ignored', () => {
    const storage = memoryStorage();
    saveAuthRedirectIntent({ flow: 'signin' }, storage);
    const later = Date.now() + 16 * 60 * 1000;
    assert.equal(readAuthRedirectIntent(storage, later), null);
  });

  test('tampered or malformed values are rejected', () => {
    const storage = memoryStorage();
    storage.setItem(AUTH_INTENT_STORAGE_KEY, 'not json');
    assert.equal(readAuthRedirectIntent(storage), null);

    storage.setItem(
      AUTH_INTENT_STORAGE_KEY,
      JSON.stringify({ flow: 'signup', signup: { role: 'admin', hostType: 'str_host' }, savedAt: Date.now() })
    );
    assert.equal(readAuthRedirectIntent(storage), null);

    storage.setItem(
      AUTH_INTENT_STORAGE_KEY,
      JSON.stringify({ flow: 'signup', signup: { role: 'cleaner', hostType: 'bogus' }, savedAt: Date.now() })
    );
    assert.equal(readAuthRedirectIntent(storage), null);
  });

  test('clear removes the stored intent', () => {
    const storage = memoryStorage();
    saveAuthRedirectIntent({ flow: 'signin' }, storage);
    clearAuthRedirectIntent(storage);
    assert.equal(readAuthRedirectIntent(storage), null);
  });

  test('missing storage is a no-op', () => {
    saveAuthRedirectIntent({ flow: 'signin' }, null);
    assert.equal(readAuthRedirectIntent(null), null);
    clearAuthRedirectIntent(null);
  });
});
