import { FieldValue, type Firestore } from 'firebase-admin/firestore';

/**
 * First-party sign-up funnel counts. No outside service, no cookies, no visitor IDs:
 * each event only adds 1 to a daily counter in Firestore (analytics_daily/{YYYY-MM-DD}).
 */
export const FUNNEL_EVENTS = [
  'landing_view',
  'page_view',
  'path_selected',
  'signup_started',
  'signup_completed',
] as const;
export type FunnelEventName = (typeof FUNNEL_EVENTS)[number];

export const FUNNEL_PATHS = ['residential', 'str_host', 'cleaner', 'unspecified'] as const;
export type FunnelPath = (typeof FUNNEL_PATHS)[number];

export const FUNNEL_ROUTES = [
  'home',
  'hosts',
  'cleaners',
  'pricing',
  'host_workspace',
  'cleaner_workspace',
] as const;
export type FunnelRoute = (typeof FUNNEL_ROUTES)[number];

export const FUNNEL_COLLECTION = 'analytics_daily';
export const FUNNEL_TIME_ZONE = 'America/New_York';
export const FUNNEL_MAX_DAYS = 90;

export interface FunnelEvent {
  event: FunnelEventName;
  path: FunnelPath | null;
  route?: FunnelRoute | null;
}

export type FunnelPathCounts = Record<FunnelPath, number>;
export type FunnelRouteCounts = Record<FunnelRoute, number>;

export interface FunnelDay {
  date: string;
  landingViews: number;
  pageViews?: FunnelRouteCounts;
  pathSelected: FunnelPathCounts;
  signupStarted: FunnelPathCounts;
  signupCompleted: FunnelPathCounts;
}

export interface FunnelSummary {
  days: number;
  from: string;
  to: string;
  timeZone: string;
  totals: Omit<FunnelDay, 'date'>;
  daily: FunnelDay[];
}

/** Returns the event when the body is one we accept, otherwise null. */
export function parseFunnelEvent(body: unknown): FunnelEvent | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { event, path, route } = body as { event?: unknown; path?: unknown; route?: unknown };
  if (typeof event !== 'string' || !(FUNNEL_EVENTS as readonly string[]).includes(event)) return null;
  const name = event as FunnelEventName;
  if (name === 'landing_view') {
    return path === undefined || path === null ? { event: name, path: null } : null;
  }
  if (name === 'page_view') {
    if (typeof route !== 'string' || !(FUNNEL_ROUTES as readonly string[]).includes(route)) return null;
    return { event: name, path: null, route: route as FunnelRoute };
  }
  const cleanPath = path === undefined || path === null ? 'unspecified' : path;
  if (typeof cleanPath !== 'string' || !(FUNNEL_PATHS as readonly string[]).includes(cleanPath)) return null;
  return { event: name, path: cleanPath as FunnelPath };
}

/** The calendar day (YYYY-MM-DD) in New England time for a moment. */
export function funnelDayKey(at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: FUNNEL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** The last `days` day keys, oldest first, ending today. */
export function recentFunnelDayKeys(days: number, now: Date = new Date()): string[] {
  const count = Math.min(Math.max(Math.floor(days) || 1, 1), FUNNEL_MAX_DAYS);
  // Count back whole calendar days from today's New England date
  const [y, m, d] = funnelDayKey(now).split('-').map(Number);
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    keys.push(new Date(Date.UTC(y, m - 1, d - i, 12)).toISOString().slice(0, 10));
  }
  return keys;
}

const FIELD_BY_EVENT: Record<Exclude<FunnelEventName, 'landing_view' | 'page_view'>, string> = {
  path_selected: 'pathSelected',
  signup_started: 'signupStarted',
  signup_completed: 'signupCompleted',
};

export async function recordFunnelEvent(db: Firestore, event: FunnelEvent, at: Date = new Date()): Promise<void> {
  const date = funnelDayKey(at);
  const update: Record<string, unknown> = { date, updatedAt: FieldValue.serverTimestamp() };
  if (event.event === 'landing_view') {
    update.landingViews = FieldValue.increment(1);
  } else if (event.event === 'page_view') {
    if (event.route) {
      update.pageViews = { [event.route]: FieldValue.increment(1) };
    }
  } else {
    update[FIELD_BY_EVENT[event.event]] = { [event.path ?? 'unspecified']: FieldValue.increment(1) };
  }
  await db.collection(FUNNEL_COLLECTION).doc(date).set(update, { merge: true });
}

function emptyPathCounts(): FunnelPathCounts {
  return { residential: 0, str_host: 0, cleaner: 0, unspecified: 0 };
}

function emptyRouteCounts(): FunnelRouteCounts {
  return {
    home: 0,
    hosts: 0,
    cleaners: 0,
    pricing: 0,
    host_workspace: 0,
    cleaner_workspace: 0,
  };
}

function readPathCounts(value: unknown): FunnelPathCounts {
  const counts = emptyPathCounts();
  if (value && typeof value === 'object') {
    for (const path of FUNNEL_PATHS) {
      const n = (value as Record<string, unknown>)[path];
      if (typeof n === 'number' && Number.isFinite(n)) counts[path] = n;
    }
  }
  return counts;
}

function readRouteCounts(value: unknown): FunnelRouteCounts {
  const counts = emptyRouteCounts();
  if (value && typeof value === 'object') {
    for (const route of FUNNEL_ROUTES) {
      const n = (value as Record<string, unknown>)[route];
      if (typeof n === 'number' && Number.isFinite(n)) counts[route] = n;
    }
  }
  return counts;
}

export function buildFunnelDay(date: string, data: Record<string, unknown> | undefined): FunnelDay {
  const views = data?.landingViews;
  return {
    date,
    landingViews: typeof views === 'number' && Number.isFinite(views) ? views : 0,
    pageViews: readRouteCounts(data?.pageViews),
    pathSelected: readPathCounts(data?.pathSelected),
    signupStarted: readPathCounts(data?.signupStarted),
    signupCompleted: readPathCounts(data?.signupCompleted),
  };
}

export function summarizeFunnelDays(daily: FunnelDay[]): FunnelSummary['totals'] {
  const totals = {
    landingViews: 0,
    pageViews: emptyRouteCounts(),
    pathSelected: emptyPathCounts(),
    signupStarted: emptyPathCounts(),
    signupCompleted: emptyPathCounts(),
  };
  for (const day of daily) {
    totals.landingViews += day.landingViews;
    if (day.pageViews) {
      for (const route of FUNNEL_ROUTES) {
        totals.pageViews[route] += day.pageViews[route] || 0;
      }
    }
    for (const path of FUNNEL_PATHS) {
      totals.pathSelected[path] += day.pathSelected[path];
      totals.signupStarted[path] += day.signupStarted[path];
      totals.signupCompleted[path] += day.signupCompleted[path];
    }
  }
  return totals;
}

export async function getFunnelSummary(db: Firestore, days = 30, now: Date = new Date()): Promise<FunnelSummary> {
  const keys = recentFunnelDayKeys(days, now);
  const refs = keys.map((key) => db.collection(FUNNEL_COLLECTION).doc(key));
  const snaps = refs.length ? await db.getAll(...refs) : [];
  const daily = keys.map((key, i) => buildFunnelDay(key, snaps[i]?.exists ? (snaps[i].data() as Record<string, unknown>) : undefined));
  return {
    days: keys.length,
    from: keys[0],
    to: keys[keys.length - 1],
    timeZone: FUNNEL_TIME_ZONE,
    totals: summarizeFunnelDays(daily),
    daily,
  };
}
