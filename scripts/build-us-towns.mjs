#!/usr/bin/env node
/**
 * Builds server/data/usTowns.json from the BSD-licensed `zipcodes` npm package
 * (https://github.com/davglass/zipcodes). The package is NOT a runtime dependency:
 * unpack it somewhere, then run
 *
 *   node scripts/build-us-towns.mjs /path/to/zipcodes-package
 *
 * The data file is read as text and parsed as JSON (never executed). ZIP rows are
 * grouped by city + state and each town gets the MEDIAN latitude/longitude of its
 * ZIP codes (means get pulled off by far-flung PO box ZIPs), rounded to 3 decimals.
 * Output rows: [city, state, lat, lng], sorted by state then city.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = process.argv[2];
if (!pkgDir) {
  console.error('Usage: node scripts/build-us-towns.mjs /path/to/zipcodes-package');
  process.exit(1);
}

const codesPath = path.join(path.resolve(pkgDir), 'lib', 'codes.js');
const text = fs.readFileSync(codesPath, 'utf8');
const firstLine = text.split('\n', 1)[0];
const prefix = 'exports.codes = ';
if (!firstLine.startsWith(prefix)) {
  console.error(`Unexpected format in ${codesPath}: first line should start with "${prefix}"`);
  process.exit(1);
}
const codes = JSON.parse(firstLine.slice(prefix.length).replace(/;\s*$/, ''));

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function titleCase(city) {
  // Source names are already title-cased; only fix fully upper-case entries.
  if (city !== city.toUpperCase()) return city;
  return city.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

// 50 states, DC and the inhabited territories. Military mail codes (AA/AE/AP) and
// the freely associated states (FM/MH/PW) are not towns anyone books a clean in.
const EXCLUDED_STATES = new Set(['AA', 'AE', 'AP', 'FM', 'MH', 'PW']);

const groups = new Map();
for (const entry of Object.values(codes)) {
  if (!entry || entry.country !== 'US') continue;
  const city = typeof entry.city === 'string' ? titleCase(entry.city.trim().replace(/\s+/g, ' ')) : '';
  const state = typeof entry.state === 'string' ? entry.state.trim().toUpperCase() : '';
  const lat = Number(entry.latitude);
  const lng = Number(entry.longitude);
  if (!city || !/^[A-Z]{2}$/.test(state) || EXCLUDED_STATES.has(state)) continue;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
  if (`${city}, ${state}`.length > 60) continue; // matches the Firestore town length limit
  const key = `${city.toLowerCase()}|${state}`;
  let g = groups.get(key);
  if (!g) {
    g = { city, state, lats: [], lngs: [] };
    groups.set(key, g);
  }
  g.lats.push(lat);
  g.lngs.push(lng);
}

const round3 = (n) => Math.round(n * 1000) / 1000;
const rows = [...groups.values()]
  .map((g) => [g.city, g.state, round3(median(g.lats)), round3(median(g.lngs))])
  .sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1].localeCompare(b[1])));

const here = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.join(here, '..', 'server', 'data', 'usTowns.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
// One row per line keeps diffs readable.
fs.writeFileSync(outPath, `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
console.log(`Wrote ${rows.length} towns to ${path.relative(process.cwd(), outPath)}`);
