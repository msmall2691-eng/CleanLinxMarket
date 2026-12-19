import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  initialsFor,
  nearbyJobsFrom,
  nearbyCleanersFrom,
  NEARBY_MAX_ITEMS,
} from '../server/publicNearbyService.ts';

const job = (town: string, scheduledDate: string, postedPrice = 150) => ({
  town,
  scheduledDate,
  timeWindow: '10:00-14:00',
  cleanType: 'turnover',
  postedPrice,
  platformFeePct: 10,
});

const cleaner = (displayName: string, homeTown: string, extra: Partial<{ serviceTowns: string[]; payoutsReady: boolean; serviceRadiusMiles: number | null; completedJobsCount: number }> = {}) => ({
  displayName,
  homeTown,
  serviceTowns: [],
  serviceRadiusMiles: null,
  completedJobsCount: 0,
  payoutsReady: true,
  ...extra,
});

test('initials keep only first and last letters', () => {
  assert.equal(initialsFor('Jamie Rivera'), 'JR');
  assert.equal(initialsFor('  ana  '), 'A');
  assert.equal(initialsFor('Mary Ann de la Cruz'), 'MC');
  assert.equal(initialsFor(''), '?');
});

test('nearby jobs: within 25 miles, from today on, cleaner net pay, soonest first', () => {
  const items = nearbyJobsFrom(
    'Saco, ME',
    [job('Biddeford, ME', '2026-12-20'), job('Boston, MA', '2026-12-19'), job('Saco, ME', '2026-12-19'), job('Saco, ME', '2026-12-01')],
    '2026-12-18'
  );
  assert.equal(items.length, 2);
  assert.equal(items[0].town, 'Saco, ME');
  assert.equal(items[0].payUsd, 135);
  assert.equal(items[1].town, 'Biddeford, ME');
  assert.ok(items[1].distanceMiles < 3);
  for (const it of items) {
    const keys = Object.keys(it).sort();
    assert.deepEqual(keys, ['cleanType', 'date', 'distanceMiles', 'eastMiles', 'northMiles', 'payUsd', 'timeWindow', 'town']);
  }
});

test('nearby jobs: unknown town gives nothing, and the list is capped', () => {
  assert.deepEqual(nearbyJobsFrom('Nowhere, ZZ', [job('Saco, ME', '2026-12-20')], '2026-12-18'), []);
  const many = Array.from({ length: 20 }, () => job('Saco, ME', '2026-12-20'));
  assert.equal(nearbyJobsFrom('Saco, ME', many, '2026-12-18').length, NEARBY_MAX_ITEMS);
});

test('nearby cleaners: initials only, bookable only, covers the town', () => {
  const items = nearbyCleanersFrom('Saco, ME', [
    cleaner('Jamie Rivera', 'Biddeford, ME', { completedJobsCount: 12 }),
    cleaner('Not Ready', 'Saco, ME', { payoutsReady: false }),
    cleaner('Far Away', 'Boston, MA'),
    cleaner('Boston Serves Saco', 'Boston, MA', { serviceTowns: ['Saco, ME'] }),
  ]);
  assert.deepEqual(items.map((i) => i.initials), ['JR']);
  assert.equal(items[0].cleans, 12);
  assert.ok(!('displayName' in items[0]));
});
