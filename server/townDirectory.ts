/**
 * US town directory: "Town, ST" names with approximate coordinates.
 *
 * Data comes from server/data/usTowns.json (built by scripts/build-us-towns.mjs from
 * the BSD-licensed zipcodes package). It is read from disk once, on first use, so
 * server start-up stays fast. If the file is missing the directory is simply empty:
 * search returns nothing and lookup returns null (callers already treat an unknown
 * town as "no distance").
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type TownRow = [city: string, state: string, lat: number, lng: number];

interface TownEntry {
  label: string; // "Saco, ME"
  cityLower: string; // "saco"
  labelLower: string; // "saco, me"
  state: string;
  lat: number;
  lng: number;
}

interface TownIndex {
  entries: TownEntry[]; // sorted alphabetically by label
  byLabel: Map<string, TownEntry>;
}

const NEW_ENGLAND_STATES = new Set(['ME', 'NH', 'VT', 'MA', 'RI', 'CT']);
export const TOWN_SEARCH_MAX_RESULTS = 8;
export const TOWN_QUERY_MAX_LENGTH = 60;
export const TOWN_QUERY_MIN_LENGTH = 2;

let index: TownIndex | null = null;
let overrideRows: TownRow[] | null = null;

function candidateDataPaths(): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return [
    path.join(here, 'data', 'usTowns.json'), // tsx: server/townDirectory.ts
    path.join(here, 'server', 'data', 'usTowns.json'), // bundled: /app/server.mjs
    path.join(process.cwd(), 'server', 'data', 'usTowns.json'),
  ];
}

function readRows(): TownRow[] {
  if (overrideRows) return overrideRows;
  for (const p of candidateDataPaths()) {
    try {
      if (!fs.existsSync(p)) continue;
      const parsed: unknown = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (Array.isArray(parsed)) return parsed as TownRow[];
    } catch (err) {
      console.error(`[towns] Could not read ${p}:`, err);
    }
  }
  console.error('[towns] usTowns.json not found; town search is disabled.');
  return [];
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function getIndex(): TownIndex {
  if (index) return index;
  const entries: TownEntry[] = [];
  const byLabel = new Map<string, TownEntry>();
  for (const row of readRows()) {
    if (!Array.isArray(row) || row.length < 4) continue;
    const [city, state, lat, lng] = row;
    if (typeof city !== 'string' || typeof state !== 'string') continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const label = `${city}, ${state}`;
    const entry: TownEntry = {
      label,
      cityLower: normalize(city),
      labelLower: normalize(label),
      state,
      lat,
      lng,
    };
    if (byLabel.has(entry.labelLower)) continue;
    byLabel.set(entry.labelLower, entry);
    entries.push(entry);
  }
  entries.sort((a, b) => a.cityLower.localeCompare(b.cityLower) || a.state.localeCompare(b.state));
  index = { entries, byLabel };
  return index;
}

/** Tests only: swap in a small table (or null to go back to the real file). */
export function __setTownRowsForTests(rows: TownRow[] | null): void {
  overrideRows = rows;
  index = null;
}

/**
 * Case-insensitive prefix search on the town name. "Sac" and "saco, m" both match
 * "Saco, ME". Exact name matches come first, then New England towns, then the rest
 * alphabetically. Queries shorter than 2 characters return an empty list.
 */
export function search(query: string, limit: number = TOWN_SEARCH_MAX_RESULTS): string[] {
  const q = normalize(String(query ?? '').slice(0, TOWN_QUERY_MAX_LENGTH));
  if (q.length < TOWN_QUERY_MIN_LENGTH) return [];
  const max = Math.max(1, Math.min(TOWN_SEARCH_MAX_RESULTS, Math.floor(limit) || TOWN_SEARCH_MAX_RESULTS));

  // "town, st" input matches on the full label; plain input matches the town name.
  const hasComma = q.includes(',');
  const cityPart = hasComma ? normalize(q.split(',')[0]) : q;
  const matches: TownEntry[] = [];
  for (const entry of getIndex().entries) {
    const hit = hasComma ? entry.labelLower.startsWith(q) : entry.cityLower.startsWith(q);
    if (hit) matches.push(entry);
  }

  const rank = (e: TownEntry): number => {
    const exact = hasComma ? e.labelLower === q || e.cityLower === cityPart : e.cityLower === q;
    return (exact ? 0 : 2) + (NEW_ENGLAND_STATES.has(e.state) ? 0 : 1);
  };
  matches.sort(
    (a, b) =>
      rank(a) - rank(b) || a.cityLower.localeCompare(b.cityLower) || a.state.localeCompare(b.state)
  );
  return matches.slice(0, max).map((e) => e.label);
}

/** Coordinates for a "Town, ST" string, or null when the town is not in the table. */
export function lookup(town: string): { lat: number; lng: number } | null {
  if (typeof town !== 'string') return null;
  const entry = getIndex().byLabel.get(normalize(town).replace(/\s*,\s*/g, ', '));
  return entry ? { lat: entry.lat, lng: entry.lng } : null;
}
