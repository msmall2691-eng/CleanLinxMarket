/**
 * First-party sign-up funnel counts.
 *
 * Run with:
 *   npx tsx --test tests/funnel-analytics.test.ts
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createLinxApp } from '../server.ts';
import {
  buildFunnelDay,
  funnelDayKey,
  parseFunnelEvent,
  recentFunnelDayKeys,
  summarizeFunnelDays,
} from '../server/funnelAnalytics.ts';

describe('funnel event parsing', () => {
  test('accepts the four known steps', () => {
    assert.deepEqual(parseFunnelEvent({ event: 'landing_view' }), { event: 'landing_view', path: null });
    assert.deepEqual(parseFunnelEvent({ event: 'path_selected', path: 'cleaner' }), { event: 'path_selected', path: 'cleaner' });
    assert.deepEqual(parseFunnelEvent({ event: 'signup_started', path: 'str_host' }), { event: 'signup_started', path: 'str_host' });
    assert.deepEqual(parseFunnelEvent({ event: 'signup_completed', path: 'residential' }), { event: 'signup_completed', path: 'residential' });
    assert.deepEqual(parseFunnelEvent({ event: 'path_selected', path: null }), { event: 'path_selected', path: 'unspecified' });
  });

  test('rejects anything else, including extra data', () => {
    assert.equal(parseFunnelEvent(null), null);
    assert.equal(parseFunnelEvent([]), null);
    assert.equal(parseFunnelEvent({ event: 'purchase' }), null);
    assert.equal(parseFunnelEvent({ event: 'path_selected', path: 'admin' }), null);
    assert.equal(parseFunnelEvent({ event: 'path_selected', path: 42 }), null);
    assert.equal(parseFunnelEvent({ event: 'landing_view', path: 'cleaner' }), null);
    assert.equal(parseFunnelEvent({ event: 'signup_started', path: 'cleaner.__proto__' }), null);
  });
});

describe('funnel days', () => {
  test('uses New England dates', () => {
    // 03:00 UTC on Jan 2 is still Jan 1 in Maine
    assert.equal(funnelDayKey(new Date('2026-01-02T03:00:00Z')), '2026-01-01');
    assert.equal(funnelDayKey(new Date('2026-07-04T16:00:00Z')), '2026-07-04');
  });

  test('lists consecutive days ending today, across a clock change', () => {
    const keys = recentFunnelDayKeys(7, new Date('2026-03-10T15:00:00Z'));
    assert.deepEqual(keys, ['2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10']);
    assert.equal(recentFunnelDayKeys(500).length, 90);
    assert.equal(recentFunnelDayKeys(0).length, 1);
    const lateEvening = recentFunnelDayKeys(3, new Date('2026-12-19T03:30:00Z'));
    assert.deepEqual(lateEvening, ['2026-12-16', '2026-12-17', '2026-12-18']);
  });

  test('reads stored counts safely and totals them', () => {
    const a = buildFunnelDay('2026-12-17', { landingViews: 10, pathSelected: { cleaner: 3, residential: 2 }, signupStarted: { cleaner: 2 }, signupCompleted: { cleaner: 1, bogus: 9 } });
    const b = buildFunnelDay('2026-12-18', undefined);
    const c = buildFunnelDay('2026-12-19', { landingViews: 'x', pathSelected: { str_host: 4 } });
    const totals = summarizeFunnelDays([a, b, c]);
    assert.equal(totals.landingViews, 10);
    assert.deepEqual(totals.pathSelected, { residential: 2, str_host: 4, cleaner: 3, unspecified: 0 });
    assert.deepEqual(totals.signupCompleted, { residential: 0, str_host: 0, cleaner: 1, unspecified: 0 });
  });
});

describe('funnel endpoints', () => {
  test('rejects unknown events and keeps the admin numbers behind sign-in', async () => {
    const app = createLinxApp({});
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const { port } = server.address() as AddressInfo;
      const bad = await fetch(`http://127.0.0.1:${port}/api/analytics/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'purchase', email: 'someone@example.com' }),
      });
      assert.equal(bad.status, 400);
      const admin = await fetch(`http://127.0.0.1:${port}/api/admin/analytics/funnel`);
      assert.ok(admin.status === 401 || admin.status === 403, `expected 401/403, got ${admin.status}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('the browser helper sends no cookies, IDs or personal details', () => {
    const src = fs.readFileSync(new URL('../src/lib/analytics.ts', import.meta.url), 'utf8');
    assert.match(src, /globalPrivacyControl/);
    assert.match(src, /doNotTrack/);
    assert.doesNotMatch(src, /document\.cookie|localStorage|uid|email/i);
  });
});
