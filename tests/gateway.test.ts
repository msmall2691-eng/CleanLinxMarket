import test from 'node:test';
import { estimateForAuth, pageFromLocation } from '../src/components/landing/publicRoutes.ts';
import assert from 'node:assert/strict';
import { activityFrom } from '../server/publicNearbyService.ts';
import { rememberPreview, postPreview } from '../src/lib/postPreview.ts';

test('public activity excludes private data, reserved and stale jobs', () => {
  const now = Date.now();
  const job = {
    town: 'Saco, ME',
    scheduledDate: '2030-01-01',
    timeWindow: 'private',
    cleanType: 'standard',
    postedPrice: 180,
    platformFeePct: 10,
    createdMs: now - 125000,
    notes: 'secret',
  };
  const rows = [
    job,
    { ...job, reserved: true },
    { ...job, scheduledDate: '2029-12-31' },
    { ...job, town: '12 Private Road' },
    { ...job, createdMs: now - 86400000 },
  ];
  assert.deepEqual(activityFrom(rows, job.scheduledDate, now, 'Saco, ME'), {
    recent: [{ town: 'Saco, ME', minutes: 2 }],
    count: 2,
    capped: false,
  });
  assert.equal(activityFrom([], job.scheduledDate, now).count, null);
  assert.equal(activityFrom([], job.scheduledDate, now, 'Saco, ME').count, 0);
});
test('preview survives signup and expires without publishing', (t) => {
  const values = new Map();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => values.get(k),
      setItem: (k: string, v: string) => values.set(k, v),
      removeItem: (k: string) => values.delete(k),
    },
  });
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const input = { zip: '04101', beds: 3, baths: 2, rental: true, date: '2030-01-02' };
  rememberPreview(input);
  assert.equal(postPreview()?.zip, input.zip);
  assert.equal(postPreview()?.date, input.date);
  t.mock.method(Date, 'now', () => now + 16 * 60000);
  assert.equal(postPreview(), undefined);
  rememberPreview(null);
  assert.equal(values.size, 0);
});

test('public routes preserve the right audience through direct links and back navigation', () => {
  const page = (href: string) => pageFromLocation(new URL(href, 'https://example.com'));
  assert.equal(page('/'), 'home');
  assert.equal(page('/hosts/'), 'residential');
  assert.equal(page('/hosts#rental'), 'str_host');
  assert.equal(page('/hosts?type=rental'), 'str_host');
  assert.equal(page('/cleaners'), 'cleaner');
  assert.equal(page('/pricing#faq'), 'pricing');
});

test('signup and sign-in carry only the active, valid owner estimate', () => {
  const draft = { zip: '04101', beds: 3, baths: 1, date: '2030-01-02' };
  const today = '2030-01-01';
  for (const role of ['str_host', 'residential'] as const) {
    assert.deepEqual(estimateForAuth(role, role, false, draft, today), {
      ...draft,
      rental: role === 'str_host',
    });
  }
  assert.equal(estimateForAuth('cleaner', 'cleaner', false, draft, today), null);
  assert.equal(estimateForAuth('str_host', 'str_host', true, draft, today), null);
  assert.equal(estimateForAuth('home', 'residential', false, draft, today), null);
  assert.equal(estimateForAuth('str_host', 'residential', false, draft, today), null);
  for (const bad of [
    { date: '' },
    { date: '2029-12-31' },
    { date: '2030-02-31' },
    { zip: '123' },
  ]) {
    assert.equal(estimateForAuth('str_host', 'str_host', false, { ...draft, ...bad }, today), null);
  }
});
