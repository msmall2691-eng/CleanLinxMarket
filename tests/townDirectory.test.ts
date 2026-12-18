import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { lookup, search, __setTownRowsForTests } from '../server/townDirectory.ts';
import {
  distanceMilesBetweenTowns,
  isTownInCleanerServiceArea,
  setTownCoordsResolver,
} from '../src/lib/bookingEligibility.ts';
import { resolvePropertyTimezone } from '../src/lib/timezone.ts';
import { createLinxApp } from '../server.ts';

after(() => {
  setTownCoordsResolver(null);
  __setTownRowsForTests(null);
});

test('town search: exact matches first, then New England, then A to Z', () => {
  __setTownRowsForTests([
    ['Salem', 'OR', 44.94, -123.03],
    ['Salem', 'MA', 42.52, -70.9],
    ['Salem Depot', 'NH', 42.79, -71.2],
    ['Salemburg', 'NC', 35.01, -78.5],
    ['Saco', 'ME', 43.52, -70.45],
  ]);
  try {
    assert.deepEqual(search('salem'), ['Salem, MA', 'Salem, OR', 'Salem Depot, NH', 'Salemburg, NC']);
    assert.deepEqual(search('  SAL  ', 2), ['Salem, MA', 'Salem Depot, NH']);
    // "town, st" input narrows to that state
    assert.deepEqual(search('salem, o'), ['Salem, OR']);
    assert.deepEqual(search('Salem, MA'), ['Salem, MA']);
    // never more than 8
    assert.ok(search('sa', 50).length <= 8);
  } finally {
    __setTownRowsForTests(null);
  }
});

test('town search needs at least 2 characters', () => {
  assert.deepEqual(search(''), []);
  assert.deepEqual(search('s'), []);
  assert.deepEqual(search(' s '), []);
  assert.ok(search('sa').length > 0);
});

test('real town table: Saco first for "saco", Denver found', () => {
  assert.equal(search('saco')[0], 'Saco, ME');
  assert.equal(search('denver, co')[0], 'Denver, CO');
  // New England Portlands come before the rest; other states are still reachable
  const portlands = search('portland');
  assert.deepEqual(portlands.slice(0, 2), ['Portland, CT', 'Portland, ME']);
  assert.ok(portlands.length === 8);
  assert.equal(search('portland, or')[0], 'Portland, OR');
});

test('town lookup returns coordinates for "Town, ST", null otherwise', () => {
  const denver = lookup('Denver, CO');
  assert.ok(denver);
  assert.ok(Math.abs(denver.lat - 39.74) < 0.2);
  assert.ok(Math.abs(denver.lng - -104.99) < 0.2);
  assert.deepEqual(lookup('  denver ,  co '), denver);
  assert.equal(lookup('Denver'), null);
  assert.equal(lookup('Nowhere Special, ZZ'), null);
});

test('distances work for any US town once the resolver is set', () => {
  setTownCoordsResolver(null);
  assert.equal(distanceMilesBetweenTowns('Denver, CO', 'Boulder, CO'), null);
  // built-in table still works with no resolver
  assert.ok((distanceMilesBetweenTowns('Saco, ME', 'Biddeford, ME') ?? 99) < 3);

  setTownCoordsResolver(lookup);
  const miles = distanceMilesBetweenTowns('Denver, CO', 'Boulder, CO');
  assert.ok(miles !== null && miles > 18 && miles < 32, `Denver to Boulder was ${miles} mi`);
  // mixed built-in + directory town
  const cross = distanceMilesBetweenTowns('Portland, ME', 'Denver, CO');
  assert.ok(cross !== null && cross > 1600 && cross < 1900, `Portland to Denver was ${cross} mi`);

  const area = isTownInCleanerServiceArea(
    { homeTown: 'Denver, CO', serviceTowns: [], serviceRadiusMiles: 30 },
    'Boulder, CO'
  );
  assert.equal(area.covered, true);
  setTownCoordsResolver(null);
});

test('towns outside New England get their own time zone', () => {
  assert.equal(resolvePropertyTimezone(undefined, 'Denver, CO'), 'America/Denver');
  assert.equal(resolvePropertyTimezone(undefined, 'Austin, TX'), 'America/Chicago');
  assert.equal(resolvePropertyTimezone(undefined, 'San Juan, PR'), 'America/Puerto_Rico');
  assert.equal(resolvePropertyTimezone(undefined, 'Saco, ME'), 'America/New_York');
});

test('GET /api/public/towns returns up to 8 towns and caches publicly', async () => {
  const app = createLinxApp({});
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}/api/public/towns`;

    const res = await fetch(`${base}?q=saco`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') || '', /public, max-age=3600/);
    const body = (await res.json()) as { towns: string[] };
    assert.equal(body.towns[0], 'Saco, ME');
    assert.ok(body.towns.length <= 8);

    const short = (await (await fetch(`${base}?q=s`)).json()) as { towns: string[] };
    assert.deepEqual(short.towns, []);
    const missing = (await (await fetch(base)).json()) as { towns: string[] };
    assert.deepEqual(missing.towns, []);

    // createLinxApp registers the directory for server-side booking checks
    assert.ok((distanceMilesBetweenTowns('Denver, CO', 'Boulder, CO') ?? 0) > 18);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    setTownCoordsResolver(null);
  }
});
