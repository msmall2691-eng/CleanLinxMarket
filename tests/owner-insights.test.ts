import assert from 'node:assert/strict';
import test from 'node:test';
import { moveTile, ownerInsights, readTileOrder } from '../src/components/workspace/ownerInsights.ts';
import type { Job, Property } from '../src/types/linx.ts';

const home = { id: 'a', propertyType: 'residential', icalConnected: false } as Property;
const today = '2027-03-16';
const visit = (date: string, override: Partial<Job> = {}) =>
  ({
    id: date,
    propertyId: home.id,
    scheduledDate: date,
    status: 'paid',
    source: 'manual',
    timeWindow: '9:00 AM – 1:00 PM',
    cleanType: 'standard',
    postedPrice: 140,
    agreedPrice: 155,
    assignedCleanerId: 'cleaner',
    ...override,
  }) as Job;
const history = ['2027-03-01', '2027-03-08', '2027-03-15'].map((d) => visit(d));

test('prepares a weekly suggestion only for repeated manual visits, including a DST change', () => {
  const data = ownerInsights([...history].reverse(), [home], today);
  assert.equal(data.suggestion?.date, '2027-03-22');
  assert.equal(data.suggestion?.job.id, '2027-03-15');
  assert.equal(ownerInsights(history.slice(1), [home], today).suggestion, null);
  assert.equal(ownerInsights(history, [{ ...home, icalConnected: true }], today).suggestion, null);
  assert.equal(ownerInsights(history, [home], '2027-03-23').suggestion, null);
  for (const patch of [
    { status: 'cancelled' },
    { source: 'airbnb_ical' },
    { cleanType: 'deep' },
    { propertyId: 'b' },
    { recurrence: 'weekly' },
  ] as Partial<Job>[]) {
    assert.equal(
      ownerInsights([history[0], { ...history[1], ...patch }, history[2]], [home], today).suggestion,
      null,
    );
  }
  assert.equal(
    ownerInsights([...history, visit('2027-03-22', { status: 'open' })], [home], today).suggestion,
    null,
  );
});

test('spending uses settled prices and tips, excluding canceled, refunded, and pending jobs', () => {
  const jobs = [
    visit('2027-03-01', { tipAmount: 7.35 }),
    visit('2027-03-03', { status: 'completed', paymentStatus: 'captured' }),
    visit('2027-03-02', { status: 'cancelled' }),
    visit('2027-03-04', { paymentStatus: 'refunded' }),
    visit('2027-03-05', { status: 'completed', paymentStatus: 'authorized' }),
    visit(today, { status: 'hired' }),
  ];
  const { spent, paidCount, action } = ownerInsights(jobs, [home], today);
  assert.equal(spent, 317.35);
  assert.equal(paidCount, 2);
  assert.equal(action?.job.id, '2027-03-05');
});

test('seven-day activity counts real jobs and properties and surfaces applicants before reviews', () => {
  const open = visit('2027-03-21', { status: 'open', applicantCount: 2 });
  const jobs = [
    ...history,
    open,
    visit('2027-03-23', { status: 'hired' }),
    visit(today, { status: 'expired' }),
    visit(today, { status: 'hired', propertyId: 'b' }),
    visit(today, { status: 'cancelled' }),
  ];
  const info = ownerInsights(jobs, [home], today, new Map());
  assert.equal(info.weekCount, 2);
  assert.equal(info.sites, 2);
  assert.equal(info.action?.job.id, open.id);
  assert.equal(ownerInsights(history, [home], today, new Set()).action?.label, 'Review cleaner');
  assert.equal(ownerInsights(history, [home], today, new Set(history.map((j) => j.id))).action, null);
});

test('moves a tile without mutation and recovers from malformed or duplicate saved widgets', () => {
  const original = readTileOrder(null);
  const updated = moveTile(original, 'expenses', 0);
  assert.deepEqual(updated, ['expenses', 'focus', 'schedule']);
  assert.deepEqual(readTileOrder(JSON.stringify(updated)), updated);
  assert.deepEqual(original, ['focus', 'schedule', 'expenses']);
  assert.deepEqual(readTileOrder('broken'), original);
  assert.deepEqual(readTileOrder('["focus","expenses","expenses"]'), original);
  assert.equal(moveTile(original, 'focus', -1), original);
});
