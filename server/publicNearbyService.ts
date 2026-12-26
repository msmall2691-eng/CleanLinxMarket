import {getTodayIsoDateInTimezone} from '../src/lib/timezone.ts';
import type { Firestore } from 'firebase-admin/firestore';
import { getTownCoords } from '../src/lib/bookingEligibility.ts';

/**
 * "Look near you" on the public home page. A visitor types a town and sees
 * real open jobs (for cleaners) or real ID-checked cleaners (for hosts) within
 * a short drive. Only safe, town-level facts leave the server: never a name,
 * street, property name, note, photo or id. Cleaners show as initials only.
 */

export const NEARBY_RADIUS_MILES = 25;
export const NEARBY_MAX_ITEMS = 8;
const SNAPSHOT_MS = 2 * 60 * 1000;
const MAX_DOCS = 400;

export type NearbyKind = 'jobs' | 'cleaners';

/** Where an item sits relative to the searched town, in miles east (x) and north (y). */
interface Offset {
  distanceMiles: number;
  eastMiles: number;
  northMiles: number;
}

export interface NearbyJob extends Offset {
  town: string;
  date: string;
  timeWindow: string;
  cleanType: string;
  payUsd: number;
}

export interface NearbyCleaner extends Offset {
  initials: string;
  town: string;
  cleans: number;
}

export interface NearbyResult {
  town: string;
  known: boolean;
  radiusMiles: number;
  kind: NearbyKind;
  items: Array<NearbyJob | NearbyCleaner>;
}

interface RawJob {
  createdMs?: number;
  reserved?: boolean;
  town: string;
  scheduledDate: string;
  timeWindow: string;
  cleanType: string;
  postedPrice: number;
  platformFeePct: number;
}

interface RawCleaner {
  displayName: string;
  homeTown: string;
  serviceTowns: string[];
  serviceRadiusMiles: number | null;
  completedJobsCount: number;
  payoutsReady: boolean;
}

/** First letters of the first and last word, e.g. "Jamie Rivera" -> "JR". */
export function initialsFor(name: string): string {
  const words = String(name || '')
    .trim()
    .split(/\s+/)
    .filter((w) => /[A-Za-z]/.test(w));
  if (words.length === 0) return '?';
  const first = words[0].replace(/[^A-Za-z]/g, '').charAt(0);
  const last = words.length > 1 ? words[words.length - 1].replace(/[^A-Za-z]/g, '').charAt(0) : '';
  return (first + last).toUpperCase() || '?';
}

function offsetBetween(from: { lat: number; lng: number }, to: { lat: number; lng: number }): Offset {
  const milesPerLat = 69.0;
  const milesPerLng = 69.0 * Math.cos((from.lat * Math.PI) / 180);
  const northMiles = (to.lat - from.lat) * milesPerLat;
  const eastMiles = (to.lng - from.lng) * milesPerLng;
  const distanceMiles = Math.sqrt(northMiles * northMiles + eastMiles * eastMiles);
  const round1 = (n: number) => Math.round(n * 10) / 10;
  return { distanceMiles: round1(distanceMiles), eastMiles: round1(eastMiles), northMiles: round1(northMiles) };
}

function sameTown(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Open jobs from today on, within the radius, soonest first. Pure, for tests. */
export function nearbyJobsFrom(town: string, jobs: RawJob[], today: string): NearbyJob[] {
  const center = getTownCoords(town);
  if (!center) return [];
  const out: NearbyJob[] = [];
  for (const j of jobs) {
    if (j.reserved || !j.town || !j.scheduledDate || j.scheduledDate < today) continue;
    const at = getTownCoords(j.town);
    if (!at) continue;
    const off = offsetBetween(center, at);
    if (off.distanceMiles > NEARBY_RADIUS_MILES) continue;
    const fee = Number.isFinite(j.platformFeePct) ? j.platformFeePct : 0;
    const payUsd = Math.round(Math.max(0, j.postedPrice || 0) * (1 - fee / 100));
    if (payUsd <= 0) continue;
    out.push({ ...off, town: j.town, date: j.scheduledDate, timeWindow: j.timeWindow || '', cleanType: j.cleanType, payUsd });
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.distanceMiles - b.distanceMiles);
  return out.slice(0, NEARBY_MAX_ITEMS);
}

/** Bookable cleaners whose area covers the town, nearest first. Pure, for tests. */
export function nearbyCleanersFrom(town: string, cleaners: RawCleaner[]): NearbyCleaner[] {
  const center = getTownCoords(town);
  if (!center) return [];
  const out: NearbyCleaner[] = [];
  for (const c of cleaners) {
    if (!c.homeTown || !c.payoutsReady) continue;
    const home = getTownCoords(c.homeTown);
    if (!home) continue;
    const off = offsetBetween(center, home);
    const radius = c.serviceRadiusMiles && c.serviceRadiusMiles > 0 ? c.serviceRadiusMiles : NEARBY_RADIUS_MILES;
    const covers =
      c.serviceTowns.some((t) => sameTown(t, town)) || off.distanceMiles <= Math.min(radius, NEARBY_RADIUS_MILES);
    if (!covers || off.distanceMiles > NEARBY_RADIUS_MILES * 2) continue;
    out.push({ ...off, initials: initialsFor(c.displayName), town: c.homeTown, cleans: Math.max(0, Math.floor(c.completedJobsCount || 0)) });
  }
  out.sort((a, b) => a.distanceMiles - b.distanceMiles || b.cleans - a.cleans);
  return out.slice(0, NEARBY_MAX_ITEMS);
}

let jobSnapshot: { at: number; rows: RawJob[] } | null = null;
let cleanerSnapshot: { at: number; rows: RawCleaner[] } | null = null;

async function openJobs(db: Firestore, now: number): Promise<RawJob[]> {
  if (jobSnapshot && now - jobSnapshot.at < SNAPSHOT_MS) return jobSnapshot.rows;
  const snap = await db.collection('jobs').where('status', '==', 'open').limit(MAX_DOCS).get();
  const rows = snap.docs.map((d) => {
    const x = d.data();
    return {
      createdMs: x.createdAt?.toMillis?.() || 0,
      reserved: Boolean(x.invitedCleanerId || x.selectedBidId),
      town: String(x.town || ''),
      scheduledDate: String(x.scheduledDate || ''),
      timeWindow: String(x.timeWindow || ''),
      cleanType: String(x.cleanType || 'standard'),
      postedPrice: Number(x.postedPrice) || 0,
      platformFeePct: Number(x.platformFeePct) || 0,
    };
  });
  jobSnapshot = { at: now, rows };
  return rows;
}

async function liveCleaners(db: Firestore, now: number): Promise<RawCleaner[]> {
  if (cleanerSnapshot && now - cleanerSnapshot.at < SNAPSHOT_MS) return cleanerSnapshot.rows;
  const snap = await db
    .collection('cleanerProfiles')
    .where('idVerified', '==', true)
    .limit(MAX_DOCS)
    .get();
  const rows = snap.docs
    .map((d) => d.data())
    .filter((x) => x.marketplaceActive !== false)
    .map((x) => ({
      displayName: String(x.displayName || ''),
      homeTown: String(x.homeTown || ''),
      serviceTowns: Array.isArray(x.serviceTowns) ? x.serviceTowns.map(String) : [],
      serviceRadiusMiles: Number.isFinite(Number(x.serviceRadiusMiles)) ? Number(x.serviceRadiusMiles) : null,
      completedJobsCount: Number(x.completedJobsCount) || 0,
      payoutsReady: x.payoutsReady === true,
    }));
  cleanerSnapshot = { at: now, rows };
  return rows;
}

export function __resetNearbySnapshotsForTests(): void {
  jobSnapshot = null;
  cleanerSnapshot = null;
}

export async function getPublicNearby(
  db: Firestore,
  town: string,
  kind: NearbyKind,
  today: string,
  now = Date.now()
): Promise<NearbyResult> {
  const known = Boolean(getTownCoords(town));
  const base = { town, known, radiusMiles: NEARBY_RADIUS_MILES, kind };
  if (!known) return { ...base, items: [] };
  if (kind === 'jobs') return { ...base, items: nearbyJobsFrom(town, await openJobs(db, now), today) };
  return { ...base, items: nearbyCleanersFrom(town, await liveCleaners(db, now)) };
}


// Never return raw job fields or unrecognized free-form locations to the ticker.
export function activityFrom(rows:RawJob[],today:string,now:number,town?:string){
  const active=rows.filter(j=>!j.reserved && j.scheduledDate>=today && j.postedPrice>0);
  const recent=active.filter(j=>j.createdMs && j.createdMs<=now && now-j.createdMs<86400000 && getTownCoords(j.town))
    .sort((a,b)=>b.createdMs!-a.createdMs!).slice(0,8)
    .map(j=>({town:j.town,minutes:Math.floor((now-j.createdMs!)/60000)}));
  const count=town ? active.filter(j=>sameTown(j.town,town)).length : null;
  return {recent,count,capped:rows.length>=MAX_DOCS};
}
export async function publicActivity(db:Firestore,town?:string){
 const now=Date.now();
 return activityFrom(await openJobs(db,now),getTodayIsoDateInTimezone(new Date(now),'America/New_York'),now,town);
}
