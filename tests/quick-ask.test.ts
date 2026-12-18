/**
 * Quick ask bar: plain words to places in LINX.
 *
 * Run with:
 *   npx tsx --test tests/quick-ask.test.ts
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysIso,
  dayKeyOf,
  formatQuickAskDate,
  matchQuickAsk,
  parseQuickAskWhen,
  quickAskStarters,
  type QuickAskContext,
} from '../src/lib/quickAsk.ts';

// Friday, December 18, 2026
const TODAY = '2026-12-18';

const hostCtx: QuickAskContext = {
  role: 'host',
  today: TODAY,
  properties: [
    { id: 'p1', name: 'Ocean View Cottage', town: 'Kennebunkport, ME' },
    { id: 'p2', name: 'Keystone Loft', town: 'Portland, ME' },
  ],
  cleaners: [
    { id: 'c1', name: 'Sarah Lin' },
    { id: 'c2', name: 'Marcus Reed' },
  ],
  jobs: [
    { id: 'j1', date: '2026-12-10', propertyName: 'Ocean View Cottage', propertyId: 'p1', counterpartId: 'c1', counterpartName: 'Sarah Lin' },
    { id: 'j2', date: '2026-12-22', propertyName: 'Keystone Loft', propertyId: 'p2', counterpartId: 'c1', counterpartName: 'Sarah Lin' },
    { id: 'j3', date: '2026-12-19', propertyName: 'Keystone Loft', propertyId: 'p2' },
  ],
};

const cleanerCtx: QuickAskContext = {
  role: 'cleaner',
  today: TODAY,
  jobs: [
    { id: 'm1', date: '2026-12-19', propertyName: 'Harbor House', counterpartId: 'h1', counterpartName: 'Dana Fox' },
    { id: 'm2', date: '2026-12-24', propertyName: 'Pine Cabin', counterpartId: 'h2', counterpartName: 'Lee Park' },
  ],
};

function top(text: string, ctx: QuickAskContext) {
  const results = matchQuickAsk(text, ctx);
  assert.ok(results.length > 0, `expected a match for "${text}"`);
  return results[0];
}

describe('dates', () => {
  test('relative days and weekdays', () => {
    assert.equal(parseQuickAskWhen('today', TODAY).date?.kind, 'day');
    assert.deepEqual(
      (parseQuickAskWhen('tomorrow', TODAY).date as { date: string }).date,
      '2026-12-19'
    );
    assert.equal((parseQuickAskWhen('saturday', TODAY).date as { date: string }).date, '2026-12-19');
    // Today is a Friday, so "friday" is today.
    assert.equal((parseQuickAskWhen('fri', TODAY).date as { date: string }).date, TODAY);
    assert.equal((parseQuickAskWhen('monday', TODAY).date as { date: string }).date, '2026-12-21');
    // "next saturday" is the Saturday of next week (weeks run Monday to Sunday).
    assert.equal((parseQuickAskWhen('next saturday', TODAY).date as { date: string }).date, '2026-12-26');
    assert.equal((parseQuickAskWhen('day after tomorrow', TODAY).date as { date: string }).date, '2026-12-20');
  });

  test('calendar dates roll into next year once passed', () => {
    assert.equal((parseQuickAskWhen('12/24', TODAY).date as { date: string }).date, '2026-12-24');
    assert.equal((parseQuickAskWhen('jan 3', TODAY).date as { date: string }).date, '2027-01-03');
    assert.equal((parseQuickAskWhen('december 2', TODAY).date as { date: string }).date, '2027-12-02');
    assert.equal(parseQuickAskWhen('2/30', TODAY).date, undefined);
    assert.equal(
      (parseQuickAskWhen('deep clean 2026-12-24', TODAY).date as { date: string }).date,
      '2026-12-24'
    );
  });

  test('weeks and months', () => {
    const next = parseQuickAskWhen('next week', TODAY).date;
    assert.equal(next?.kind, 'week');
    assert.equal((next as { start: string }).start, '2026-12-21');
    assert.equal((next as { end: string }).end, '2026-12-27');
    assert.equal(parseQuickAskWhen('this month', TODAY).monthKey, '2026-12');
    assert.equal(parseQuickAskWhen('last month', TODAY).monthKey, '2026-11');
    assert.equal(parseQuickAskWhen('november', TODAY).monthKey, '2026-11');
    // A word that only looks like a table key is not a date.
    assert.equal(parseQuickAskWhen('constructor', TODAY).date, undefined);
  });

  test('helpers', () => {
    assert.equal(addDaysIso('2026-12-31', 1), '2027-01-01');
    assert.equal(dayKeyOf('2026-12-19'), 'sat');
    assert.equal(formatQuickAskDate('2026-12-19'), 'Sat, Dec 19');
  });
});

describe('host', () => {
  test('turnover at a property on a day opens the post form prefilled', () => {
    const first = top('turnover at Ocean View Saturday', hostCtx);
    assert.deepEqual(first.action, {
      type: 'post_job',
      propertyId: 'p1',
      date: '2026-12-19',
      cleanerId: undefined,
      cleanType: 'turnover',
    });
  });

  test('a day alone filters the dashboard to that day', () => {
    const first = top('saturday', hostCtx);
    assert.deepEqual(first.action, { type: 'host_day', date: '2026-12-19' });
    assert.match(first.detail || '', /1 job/);
  });

  test('tabs by keyword', () => {
    assert.deepEqual(top('properties', hostCtx).action, { type: 'host_tab', tab: 'properties' });
    assert.deepEqual(top('cleaners', hostCtx).action, { type: 'host_tab', tab: 'cleaners' });
    assert.deepEqual(top('ledger', hostCtx).action, { type: 'host_tab', tab: 'ledger' });
    assert.deepEqual(top('payments', hostCtx).action, { type: 'host_tab', tab: 'ledger' });
    assert.deepEqual(top('calendar', hostCtx).action, { type: 'host_tab', tab: 'properties' });
  });

  test('message a cleaner opens the chat for their next job', () => {
    assert.deepEqual(top('message Sarah', hostCtx).action, { type: 'messages', jobId: 'j2' });
    assert.deepEqual(top('chat with sar', hostCtx).action, { type: 'messages', jobId: 'j2' });
  });

  test('a property name alone opens that property', () => {
    assert.deepEqual(top('keystone', hostCtx).action, { type: 'open_property', propertyId: 'p2' });
  });

  test('sync opens calendar sync rather than running it', () => {
    assert.deepEqual(top('sync', hostCtx).action, { type: 'calendar_sync' });
  });

  test('book a cleaner invites them on the post form', () => {
    const first = top('book Marcus friday', hostCtx);
    assert.equal(first.action.type, 'post_job');
    assert.equal((first.action as { cleanerId?: string }).cleanerId, 'c2');
    assert.equal((first.action as { date?: string }).date, TODAY);
  });

  test('typing a prefix still matches', () => {
    assert.deepEqual(top('paym', hostCtx).action, { type: 'host_tab', tab: 'ledger' });
  });

  test('nonsense matches nothing', () => {
    assert.deepEqual(matchQuickAsk('zzqx', hostCtx), []);
    assert.deepEqual(matchQuickAsk('   ', hostCtx), []);
  });

  test('never more than six results, and no repeats', () => {
    const results = matchQuickAsk('message sarah ocean view calendar sync payments saturday', hostCtx);
    assert.ok(results.length <= 6);
    assert.equal(new Set(results.map((r) => r.id)).size, results.length);
  });
});

describe('cleaner', () => {
  test('earnings this month opens the ledger on this month', () => {
    assert.deepEqual(top('my earnings this month', cleanerCtx).action, { type: 'earnings', monthKey: '2026-12' });
    assert.deepEqual(top('earnings', cleanerCtx).action, { type: 'earnings', monthKey: undefined });
  });

  test('open jobs and jobs near me', () => {
    assert.deepEqual(top('open jobs', cleanerCtx).action, { type: 'open_jobs', weekday: undefined, near: undefined });
    assert.deepEqual(top('jobs near me', cleanerCtx).action, { type: 'open_jobs', weekday: undefined, near: true });
    assert.deepEqual(top('open jobs saturday', cleanerCtx).action, { type: 'open_jobs', weekday: 'sat', near: undefined });
  });

  test('my jobs tomorrow opens that day’s job', () => {
    const first = top('my jobs tomorrow', cleanerCtx);
    assert.deepEqual(first.action, { type: 'my_jobs', jobId: 'm1' });
    assert.match(first.detail || '', /Harbor House/);
  });

  test('profile, availability, insurance and messages', () => {
    assert.deepEqual(top('profile', cleanerCtx).action, { type: 'profile' });
    assert.deepEqual(top('availability', cleanerCtx).action, { type: 'profile' });
    assert.deepEqual(top('insurance', cleanerCtx).action, { type: 'insurance' });
    assert.deepEqual(top('messages', cleanerCtx).action, { type: 'messages' });
    assert.deepEqual(top('background check', cleanerCtx).action, { type: 'background_check' });
  });

  test('message a host by name or property', () => {
    assert.deepEqual(top('message Dana', cleanerCtx).action, { type: 'messages', jobId: 'm1' });
    assert.deepEqual(top('chat pine cabin', cleanerCtx).action, { type: 'messages', jobId: 'm2' });
  });
});

describe('starters', () => {
  test('role-aware starters', () => {
    const host = quickAskStarters(hostCtx);
    const cleaner = quickAskStarters(cleanerCtx);
    assert.ok(host.length >= 4 && host.length <= 6);
    assert.ok(cleaner.length >= 4 && cleaner.length <= 6);
    assert.ok(host.some((s) => s.action.type === 'post_job'));
    assert.ok(cleaner.some((s) => s.action.type === 'earnings'));
    assert.ok(!cleaner.some((s) => s.action.type === 'post_job'));
  });
});
