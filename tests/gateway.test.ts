import test from 'node:test';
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
