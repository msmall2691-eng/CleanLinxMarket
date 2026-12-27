/**
 * Quick ask: turns a short plain-words request ("turnover at Ocean View saturday",
 * "my earnings this month") into a ranked list of places LINX can jump to.
 *
 * Pure and deterministic: no network, no AI. Every result only navigates or opens an
 * existing form prefilled, so the person still confirms anything that posts, books,
 * pays or sends.
 */
import type { DayKey } from '../types/linx';

export type QuickAskRole = 'host' | 'cleaner';
export type QuickAskCleanType = 'turnover' | 'standard' | 'deep' | 'move_out';

export type QuickAskAction =
  | { type: 'host_tab'; tab: 'jobs' | 'properties' | 'cleaners' | 'ledger' }
  | { type: 'host_day'; date: string }
  | {
      type: 'post_job';
      propertyId?: string;
      date?: string;
      cleanerId?: string;
      cleanType?: QuickAskCleanType;
    }
  | { type: 'open_property'; propertyId: string }
  | { type: 'view_cleaner'; cleanerId: string }
  | { type: 'messages'; jobId?: string }
  | { type: 'calendar_sync' }
  | { type: 'google_calendar' }
  | { type: 'sms_inbox' }
  | { type: 'open_jobs'; weekday?: DayKey; near?: boolean }
  | { type: 'my_jobs'; jobId?: string }
  | { type: 'earnings'; monthKey?: string }
  | { type: 'profile' }
  | { type: 'insurance' }
  | { type: 'background_check' };

export interface QuickAskSuggestion {
  /** Stable key, also used to drop duplicates. */
  id: string;
  title: string;
  detail?: string;
  action: QuickAskAction;
  score: number;
}

export interface QuickAskProperty {
  id: string;
  name: string;
  town?: string;
}

export interface QuickAskPerson {
  id: string;
  name: string;
}

/** A job the person is part of. For hosts the counterpart is the cleaner; for cleaners, the host. */
export interface QuickAskJob {
  id: string;
  date: string;
  propertyName: string;
  propertyId?: string;
  counterpartId?: string;
  counterpartName?: string;
}

export interface QuickAskContext {
  hostType?: 'str_host' | 'residential';
  role: QuickAskRole;
  /** Today's date as YYYY-MM-DD in the person's own time zone. */
  today: string;
  properties?: QuickAskProperty[];
  /** Hosts: the cleaner directory. */
  cleaners?: QuickAskPerson[];
  jobs?: QuickAskJob[];
}

export const QUICK_ASK_MAX_RESULTS = 6;

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

export function normalizeQuickAsk(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9/\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text: string): string[] {
  // Split on spaces and hyphens, but keep a full date like 2026-12-24 in one piece.
  return normalizeQuickAsk(text)
    .split(/\s+/)
    .flatMap((word) => (/^\d{4}-\d{2}-\d{2}$/.test(word) ? [word] : word.split('-')))
    .filter(Boolean);
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'at', 'on', 'for', 'to', 'in', 'of', 'my', 'me', 'i', 'and', 'with',
  'please', 'show', 'open', 'go', 'see', 'view', 'find', 'is', 'are', 'what', 'whats',
  'whos', 'who', 'how', 'can', 'do', 'get', 'jump', 'take', 'want', 'need', 'all',
  'house', 'home', 'place', 'property', 'unit', 'this', 'next', 'last', 'about',
]);

/**
 * True when one of the person's words matches a keyword. A word may be a typed
 * prefix of the keyword ("earn" → "earnings") once it is 4+ letters, or 3+ when it
 * is the last word (still being typed).
 */
function tokenMatches(token: string, keyword: string, isLast: boolean): boolean {
  if (token === keyword) return true;
  const minPrefix = isLast ? 3 : 4;
  return token.length >= minPrefix && keyword.startsWith(token);
}

function hasAny(tokens: string[], keywords: string[]): boolean {
  return tokens.some((t, i) => keywords.some((k) => tokenMatches(t, k, i === tokens.length - 1)));
}

function hasPhrase(normalized: string, phrases: string[]): boolean {
  const padded = ` ${normalized} `;
  return phrases.some((p) => padded.includes(` ${p} `));
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const DAY_KEYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY_WORDS: Record<string, number> = {
  sunday: 0, sun: 0, sundays: 0,
  monday: 1, mon: 1, mondays: 1,
  tuesday: 2, tue: 2, tues: 2, tuesdays: 2,
  wednesday: 3, wed: 3, weds: 3, wednesdays: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, thursdays: 4,
  friday: 5, fri: 5, fridays: 5,
  saturday: 6, sat: 6, saturdays: 6,
};
const MONTH_WORDS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9,
  sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December',
];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function own(table: Record<string, number>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(table, key);
}

function parseIso(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

function isoFromUtc(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: string, days: number): string {
  const { y, m, d } = parseIso(iso);
  return isoFromUtc(Date.UTC(y, m - 1, d + days));
}

function weekdayOf(iso: string): number {
  const { y, m, d } = parseIso(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function dayKeyOf(iso: string): DayKey {
  return DAY_KEYS[weekdayOf(iso)];
}

/** "Sat, Dec 20" */
export function formatQuickAskDate(iso: string): string {
  const { m, d } = parseIso(iso);
  return `${DAY_SHORT[weekdayOf(iso)]}, ${MONTH_SHORT[m - 1]} ${d}`;
}

function monthKeyOf(iso: string): string {
  return iso.slice(0, 7);
}

function formatMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTH_LONG[m - 1]} ${y}`;
}

export type QuickAskDate =
  | { kind: 'day'; date: string; label: string }
  | { kind: 'week'; start: string; end: string; label: string };

export interface ParsedQuickAskWhen {
  date?: QuickAskDate;
  /** Set for "this month", "last month" or a month name. */
  monthKey?: string;
  /** Words that were read as a date, so they are not also read as names. */
  usedTokens: Set<number>;
}

function relativeLabel(today: string, iso: string): string {
  if (iso === today) return `Today · ${formatQuickAskDate(iso)}`;
  if (iso === addDaysIso(today, 1)) return `Tomorrow · ${formatQuickAskDate(iso)}`;
  return formatQuickAskDate(iso);
}

function nextWeekday(today: string, weekday: number): string {
  const diff = (weekday - weekdayOf(today) + 7) % 7;
  return addDaysIso(today, diff);
}

/** Monday of the week after this one (weeks run Monday to Sunday). */
function mondayOfNextWeek(today: string): string {
  const dow = weekdayOf(today); // 0 = Sunday
  const daysToMonday = dow === 0 ? 1 : 8 - dow;
  return addDaysIso(today, daysToMonday);
}

function mondayOfThisWeek(today: string): string {
  const dow = weekdayOf(today);
  return addDaysIso(today, dow === 0 ? -6 : 1 - dow);
}

function validDay(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** A month and day with no year: this year, or next year if that date has passed. */
function resolveMonthDay(today: string, m: number, d: number): string | null {
  const { y } = parseIso(today);
  for (const year of [y, y + 1]) {
    if (!validDay(year, m, d)) continue;
    const iso = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (iso >= today) return iso;
  }
  return null;
}

export function parseQuickAskWhen(text: string, today: string): ParsedQuickAskWhen {
  const tokens = tokenize(text);
  const used = new Set<number>();
  let date: QuickAskDate | undefined;
  let monthKey: string | undefined;

  const setDay = (iso: string, ...idx: number[]) => {
    if (date) return;
    date = { kind: 'day', date: iso, label: relativeLabel(today, iso) };
    idx.forEach((i) => used.add(i));
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1];
    const prev = tokens[i - 1];

    if (t === 'today' || t === 'tonight') {
      setDay(today, i);
    } else if (t === 'day' && next === 'after' && tokens[i + 2]?.startsWith('tom')) {
      // "day after tomorrow" (read before its last word is reached)
      setDay(addDaysIso(today, 2), i, i + 1, i + 2);
    } else if (t === 'tomorrow' || t === 'tmrw' || t === 'tmr' || t === 'tomorow') {
      setDay(addDaysIso(today, 1), i);
    } else if (own(WEEKDAY_WORDS, t)) {
      const wd = WEEKDAY_WORDS[t];
      if (prev === 'next') {
        const monday = mondayOfNextWeek(today);
        setDay(addDaysIso(monday, (wd + 6) % 7), i - 1, i);
      } else {
        setDay(nextWeekday(today, wd), i);
        if (prev === 'this') used.add(i - 1);
      }
    } else if (t === 'week' && (prev === 'next' || prev === 'this')) {
      if (!date) {
        const start = prev === 'next' ? mondayOfNextWeek(today) : today;
        const end = prev === 'next' ? addDaysIso(start, 6) : addDaysIso(mondayOfThisWeek(today), 6);
        date = {
          kind: 'week',
          start,
          end,
          label: `${prev === 'next' ? 'Next week' : 'This week'} · ${formatQuickAskDate(start)} – ${formatQuickAskDate(end)}`,
        };
        used.add(i - 1);
        used.add(i);
      }
    } else if (t === 'weekend' && prev !== 'last') {
      if (!date) {
        let sat = nextWeekday(today, 6);
        if (weekdayOf(today) === 0) sat = addDaysIso(today, -1);
        if (prev === 'next') sat = addDaysIso(sat, 7);
        const start = sat < today ? today : sat;
        const end = addDaysIso(sat, 1);
        date = {
          kind: 'week',
          start,
          end,
          label: `${prev === 'next' ? 'Next weekend' : 'This weekend'} · ${formatQuickAskDate(start)}${start !== end ? ` – ${formatQuickAskDate(end)}` : ''}`,
        };
        used.add(i);
        if (prev === 'this' || prev === 'next') used.add(i - 1);
      }
    } else if (t === 'month' && (prev === 'this' || prev === 'last')) {
      const { y, m } = parseIso(today);
      if (prev === 'this') {
        monthKey = monthKeyOf(today);
      } else {
        const pm = m === 1 ? 12 : m - 1;
        const py = m === 1 ? y - 1 : y;
        monthKey = `${py}-${String(pm).padStart(2, '0')}`;
      }
      used.add(i - 1);
      used.add(i);
    } else if (own(MONTH_WORDS, t)) {
      const m = MONTH_WORDS[t];
      const dayNum = next ? parseInt(next.replace(/(st|nd|rd|th)$/, ''), 10) : NaN;
      if (Number.isFinite(dayNum) && /^\d{1,2}(st|nd|rd|th)?$/.test(next || '')) {
        const iso = resolveMonthDay(today, m, dayNum);
        if (iso) setDay(iso, i, i + 1);
      } else if (t !== 'may' && t !== 'mar' && t !== 'sat') {
        // A month on its own reads as that month: the latest one that has started.
        const { y, m: tm } = parseIso(today);
        const year = m > tm ? y - 1 : y;
        monthKey = `${year}-${String(m).padStart(2, '0')}`;
        used.add(i);
      }
    } else {
      const slash = /^(\d{1,2})\/(\d{1,2})$/.exec(t);
      if (slash) {
        const iso = resolveMonthDay(today, Number(slash[1]), Number(slash[2]));
        if (iso) setDay(iso, i);
      } else {
        const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
        if (isoMatch && validDay(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]))) {
          setDay(t, i);
        }
      }
    }
  }

  return { date, monthKey, usedTokens: used };
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

function nameTokens(name: string): string[] {
  return tokenize(name).filter((t) => !STOP_WORDS.has(t) && t.length > 1);
}

/**
 * How well the person's words name something, 0 to 1. Each word of the name counts
 * once; a typed word may be the start of a name word ("ocea" → "ocean").
 */
function nameScore(queryTokens: string[], name: string): number {
  const parts = nameTokens(name);
  if (parts.length === 0) return 0;
  let hits = 0;
  let strongHit = false;
  for (const part of parts) {
    const hit = queryTokens.some((q, i) => tokenMatches(q, part, i === queryTokens.length - 1));
    if (hit) {
      hits += 1;
      if (part.length >= 3) strongHit = true;
    }
  }
  if (!strongHit) return 0;
  return hits / parts.length;
}

function bestMatch<T>(
  queryTokens: string[],
  items: T[],
  nameOf: (item: T) => string,
  minScore: number
): { item: T; score: number } | null {
  let best: { item: T; score: number } | null = null;
  for (const item of items) {
    const score = nameScore(queryTokens, nameOf(item));
    if (score >= minScore && (!best || score > best.score)) best = { item, score };
  }
  return best;
}

/** People match on any one of their names ("sarah" finds "Sarah Lin"). */
function personScore(queryTokens: string[], name: string): number {
  const parts = nameTokens(name);
  if (parts.length === 0) return 0;
  let hits = 0;
  for (const part of parts) {
    if (part.length < 3) continue;
    if (queryTokens.some((q, i) => q === part || (i === queryTokens.length - 1 && q.length >= 3 && part.startsWith(q)))) {
      hits += 1;
    }
  }
  return hits === 0 ? 0 : 0.6 + 0.4 * (hits / parts.length);
}

function bestPerson<T>(queryTokens: string[], items: T[], nameOf: (item: T) => string): T | null {
  let best: { item: T; score: number } | null = null;
  for (const item of items) {
    const score = personScore(queryTokens, nameOf(item));
    if (score > 0 && (!best || score > best.score)) best = { item, score };
  }
  return best?.item ?? null;
}

/** The job a chat or jump is most likely about: the next one coming up, else the most recent. */
function pickJob(jobs: QuickAskJob[], today: string): QuickAskJob | undefined {
  const upcoming = jobs.filter((j) => j.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  if (upcoming[0]) return upcoming[0];
  return [...jobs].sort((a, b) => b.date.localeCompare(a.date))[0];
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// ---------------------------------------------------------------------------
// Keyword groups
// ---------------------------------------------------------------------------

const K = {
  post: ['post', 'turnover', 'turnovers', 'turn', 'flip', 'clean', 'cleaning', 'book', 'schedule', 'request', 'deep', 'moveout', 'checkout'],
  turnover: ['turnover', 'turnovers', 'turn', 'flip', 'checkout'],
  deep: ['deep'],
  moveOut: ['moveout'],
  properties: ['properties', 'property', 'homes', 'rentals', 'rental', 'listings', 'listing', 'houses', 'airbnbs', 'airbnb', 'vrbo'],
  cleaners: ['cleaners', 'cleaner', 'directory', 'hire', 'team', 'crew'],
  ledger: ['ledger', 'payments', 'payment', 'pay', 'paid', 'billing', 'invoices', 'invoice', 'receipts', 'receipt', 'spend', 'spending', 'costs', 'cost', 'taxes', 'tax', 'expenses'],
  dashboard: ['dashboard', 'jobs', 'job', 'overview', 'cockpit', 'upcoming'],
  calendar: ['calendar', 'calender', 'cal'],
  sync: ['sync', 'ical', 'import', 'resync', 'refresh'],
  google: ['google', 'gcal'],
  message: ['message', 'messages', 'msg', 'chat', 'chats', 'text', 'talk', 'inbox', 'dm', 'reply', 'write'],
  sms: ['sms', 'alerts', 'alert', 'notifications', 'notification'],
  earnings: ['earnings', 'earned', 'earn', 'income', 'money', 'payout', 'payouts', 'ledger', 'paid', 'pay', 'taxes', 'tax', '1099', 'mileage', 'made'],
  openJobs: ['board', 'available', 'bid', 'bids', 'work', 'gigs', 'gig', 'new', 'nearby', 'near', 'local', 'browse'],
  myJobs: ['assigned', 'hired', 'booked', 'upcoming', 'schedule', 'agenda'],
  jobs: ['jobs', 'job', 'cleans'],
  profile: ['profile', 'hours', 'availability', 'available', 'rate', 'rates', 'bio', 'photo', 'services', 'towns', 'settings', 'id', 'verify', 'verification'],
  availability: ['availability', 'hours'],
  insurance: ['insurance', 'insured', 'bond', 'bonded', 'bonding', 'coi', 'liability'],
  background: ['background', 'screening', 'screen', 'checkr'],
};

// ---------------------------------------------------------------------------
// Starters
// ---------------------------------------------------------------------------

export function quickAskStarters(ctx: QuickAskContext): QuickAskSuggestion[] {
  const today = ctx.today;
  if (ctx.role === 'host') {
    const firstProp = ctx.properties?.[0];
    return [
      {
        id: 'starter:post',
        title: firstProp ? `Post a ${ctx.hostType === 'residential' ? 'clean' : 'turnover'} at ${firstProp.name}` : 'Post a clean',
        detail: firstProp && ctx.hostType !== 'residential' ? 'Try “turnover at ' + firstProp.name + ' saturday”' : 'Try “deep clean tomorrow”',
        action: { type: 'post_job', propertyId: firstProp?.id },
        score: 0,
      },
      {
        id: 'starter:today',
        title: 'Jobs today',
        detail: formatQuickAskDate(today),
        action: { type: 'host_day', date: today },
        score: 0,
      },
      {
        id: 'starter:properties',
        title: 'Properties and calendar',
        action: { type: 'host_tab', tab: 'properties' },
        score: 0,
      },
      {
        id: 'starter:cleaners',
        title: 'Find a cleaner',
        action: { type: 'host_tab', tab: 'cleaners' },
        score: 0,
      },
      {
        id: 'starter:ledger',
        title: 'Payments',
        action: { type: 'host_tab', tab: 'ledger' },
        score: 0,
      },
      {
        id: 'starter:messages',
        title: 'Messages',
        detail: 'Try “message Sarah”',
        action: { type: 'messages' },
        score: 0,
      },
    ];
  }
  return [
    {
      id: 'starter:near',
      title: 'Open jobs near me',
      action: { type: 'open_jobs', near: true },
      score: 0,
    },
    {
      id: 'starter:tomorrow',
      title: 'My jobs tomorrow',
      detail: formatQuickAskDate(addDaysIso(today, 1)),
      action: { type: 'my_jobs', jobId: (ctx.jobs || []).find((j) => j.date === addDaysIso(today, 1))?.id },
      score: 0,
    },
    {
      id: 'starter:earnings',
      title: 'My earnings this month',
      detail: formatMonthKey(monthKeyOf(today)),
      action: { type: 'earnings', monthKey: monthKeyOf(today) },
      score: 0,
    },
    {
      id: 'starter:profile',
      title: 'Profile and hours',
      action: { type: 'profile' },
      score: 0,
    },
    {
      id: 'starter:messages',
      title: 'Messages',
      action: { type: 'messages' },
      score: 0,
    },
    {
      id: 'starter:insurance',
      title: 'Insurance and bonding',
      action: { type: 'insurance' },
      score: 0,
    },
  ];
}

// ---------------------------------------------------------------------------
// Matcher
// ---------------------------------------------------------------------------

/**
 * Ranked places to jump to for what the person typed, best first, at most
 * QUICK_ASK_MAX_RESULTS. An empty list means nothing matched.
 */
export function matchQuickAsk(text: string, ctx: QuickAskContext): QuickAskSuggestion[] {
  const normalized = normalizeQuickAsk(text);
  if (!normalized) return [];

  const allTokens = tokenize(normalized);
  const when = parseQuickAskWhen(normalized, ctx.today);
  // Words left over once dates are read: these are checked for keywords and names.
  const tokens = allTokens.filter((_, i) => !when.usedTokens.has(i));
  const nameQuery = tokens.filter((t) => !STOP_WORDS.has(t));

  const out: QuickAskSuggestion[] = [];
  const add = (s: QuickAskSuggestion) => out.push(s);

  if (ctx.role === 'host') {
    matchHost(normalized, tokens, nameQuery, when, ctx, add);
  } else {
    matchCleaner(normalized, tokens, nameQuery, when, ctx, add);
  }

  const seen = new Map<string, QuickAskSuggestion>();
  for (const s of out) {
    const prior = seen.get(s.id);
    if (!prior || s.score > prior.score) seen.set(s.id, s);
  }
  return Array.from(seen.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, QUICK_ASK_MAX_RESULTS);
}

function matchHost(
  normalized: string,
  tokens: string[],
  nameQuery: string[],
  when: ParsedQuickAskWhen,
  ctx: QuickAskContext,
  add: (s: QuickAskSuggestion) => void
) {
  const properties = ctx.properties || [];
  const cleaners = ctx.cleaners || [];
  const jobs = ctx.jobs || [];
  const day = when.date?.kind === 'day' ? when.date : undefined;
  const week = when.date?.kind === 'week' ? when.date : undefined;

  const propMatch = bestMatch(nameQuery, properties, (p) => p.name, 0.5);
  const prop = propMatch?.item;
  // People the host has worked with come first, then the whole directory.
  const jobPeople: QuickAskPerson[] = [];
  const seenPeople = new Set<string>();
  for (const j of jobs) {
    if (j.counterpartId && j.counterpartName && !seenPeople.has(j.counterpartId)) {
      seenPeople.add(j.counterpartId);
      jobPeople.push({ id: j.counterpartId, name: j.counterpartName });
    }
  }
  const cleanerTokens = prop
    ? nameQuery.filter((t) => !nameTokens(prop.name).some((p) => tokenMatches(t, p, false) || p === t))
    : nameQuery;
  const person =
    bestPerson(cleanerTokens, jobPeople, (p) => p.name) ||
    bestPerson(cleanerTokens, cleaners, (p) => p.name);

  const wantsPost = hasAny(tokens, K.post) || hasPhrase(normalized, ['move out', 'need a cleaner', 'need cleaner']);
  const cleanType: QuickAskCleanType | undefined = hasAny(tokens, K.deep)
    ? 'deep'
    : hasAny(tokens, K.moveOut) || hasPhrase(normalized, ['move out'])
      ? 'move_out'
      : ctx.hostType !== 'residential' && hasAny(tokens, K.turnover)
        ? 'turnover'
        : undefined;
  const wantsMessage = hasAny(tokens, K.message);
  const wantsCalendar = hasAny(tokens, K.calendar);
  const wantsSync = hasAny(tokens, K.sync);
  const wantsGoogle = hasAny(tokens, K.google);

  const cleanWord =
    cleanType === 'deep'
      ? 'deep clean'
      : cleanType === 'move_out'
        ? 'move-out clean'
        : cleanType === 'turnover'
          ? 'turnover'
          : 'clean';
  const postDate = day?.date ?? week?.start;
  const postDateLabel = day ? day.label : week ? formatQuickAskDate(week.start) : undefined;

  const postTitle = (p?: QuickAskProperty, c?: QuickAskPerson) =>
    `Post a ${cleanWord}${p ? ` at ${p.name}` : ''}${c ? ` for ${firstName(c.name)}` : ''}`;
  const postDetail = (extra?: string) =>
    [postDateLabel, extra, 'Opens the form for you to check and post'].filter(Boolean).join(' · ');

  // Posting: "turnover at Ocean View saturday", "deep clean tomorrow", "book Sarah friday".
  if (wantsPost || (prop && (day || week) && !wantsMessage && !wantsCalendar)) {
    const inviting = person && hasAny(tokens, ['book', 'invite', 'with', 'for', 'hire']) ? person : undefined;
    add({
      id: 'post',
      title: postTitle(prop, inviting),
      detail: postDetail(),
      action: {
        type: 'post_job',
        propertyId: prop?.id,
        date: postDate,
        cleanerId: inviting?.id,
        cleanType,
      },
      score: 92 + (prop ? 4 : 0) + (postDate ? 3 : 0) + (wantsPost ? 0 : -6),
    });
  }

  // A day: "saturday", "jobs tomorrow", "calendar friday".
  if (day && !wantsMessage) {
    const count = jobs.filter((j) => j.date === day.date).length;
    add({
      id: `day:${day.date}`,
      title: `Jobs on ${formatQuickAskDate(day.date)}`,
      detail: count > 0 ? plural(count, 'job') : 'Nothing booked that day yet',
      action: { type: 'host_day', date: day.date },
      score: wantsPost ? 70 : wantsCalendar || hasAny(tokens, K.dashboard) ? 95 : prop ? 74 : 90,
    });
    if (!wantsPost) {
      add({
        id: 'post',
        title: postTitle(prop),
        detail: postDetail(),
        action: { type: 'post_job', propertyId: prop?.id, date: day.date, cleanType },
        score: 60,
      });
    }
  }

  if (week && !wantsMessage) {
    const count = jobs.filter((j) => j.date >= week.start && j.date <= week.end).length;
    add({
      id: 'tab:jobs',
      title: 'Your jobs, soonest first',
      detail: `${week.label} · ${count > 0 ? plural(count, 'job') : 'nothing booked yet'}`,
      action: { type: 'host_tab', tab: 'jobs' },
      score: wantsPost ? 68 : 88,
    });
  }

  // A property by name.
  if (prop) {
    add({
      id: `property:${prop.id}`,
      title: `Open ${prop.name}`,
      detail: prop.town ? `${prop.town} · Properties` : 'Properties',
      action: { type: 'open_property', propertyId: prop.id },
      score: wantsPost || day ? 72 : 88,
    });
    if (!wantsPost && !day && !week) {
      add({
        id: 'post',
        title: postTitle(prop),
        detail: postDetail(),
        action: { type: 'post_job', propertyId: prop.id, cleanType },
        score: 70,
      });
    }
    const propJob = pickJob(jobs.filter((j) => (j.propertyId ? j.propertyId === prop.id : j.propertyName === prop.name) && j.counterpartId), ctx.today);
    if (propJob && wantsMessage) {
      add({
        id: `message:${propJob.id}`,
        title: `Message ${firstName(propJob.counterpartName || 'your cleaner')} about ${prop.name}`,
        detail: `${formatQuickAskDate(propJob.date)} · Opens the chat`,
        action: { type: 'messages', jobId: propJob.id },
        score: 94,
      });
    }
  }

  // A cleaner by name.
  if (person) {
    const theirJob = pickJob(jobs.filter((j) => j.counterpartId === person.id), ctx.today);
    if (theirJob) {
      add({
        id: `message:${theirJob.id}`,
        title: `Message ${firstName(person.name)}`,
        detail: `${theirJob.propertyName} · ${formatQuickAskDate(theirJob.date)} · Opens the chat`,
        action: { type: 'messages', jobId: theirJob.id },
        score: wantsMessage ? 97 : 76,
      });
    } else if (wantsMessage) {
      add({
        id: 'messages',
        title: 'Open messages',
        detail: `No job with ${firstName(person.name)} yet, so there is no chat to open`,
        action: { type: 'messages' },
        score: 70,
      });
    }
    const inDirectory = cleaners.some((c) => c.id === person.id);
    if (inDirectory) {
      add({
        id: `cleaner:${person.id}`,
        title: `View ${person.name}`,
        detail: 'Cleaner profile and insurance',
        action: { type: 'view_cleaner', cleanerId: person.id },
        score: wantsMessage || wantsPost ? 66 : 84,
      });
      if (!wantsMessage) {
        add({
          id: 'post',
          title: postTitle(prop, person),
          detail: postDetail(),
          action: { type: 'post_job', propertyId: prop?.id, date: postDate, cleanerId: person.id, cleanType },
          score: wantsPost ? 96 : 68,
        });
      }
    }
  }

  if (wantsMessage && !person && !(prop && jobs.some((j) => j.propertyName === prop.name && j.counterpartId))) {
    add({ id: 'messages', title: 'Open messages', detail: 'All your job chats', action: { type: 'messages' }, score: 90 });
  }

  if (wantsCalendar) {
    add({
      id: 'tab:properties',
      title: 'Properties and calendar',
      detail: ctx.hostType === 'residential' ? 'Saved addresses and upcoming cleanings' : 'Turnovers, auto-schedule and calendar sync',
      action: { type: 'host_tab', tab: 'properties' },
      score: day ? 80 : 90,
    });
  }

  if (ctx.hostType !== 'residential' && (wantsSync || wantsCalendar)) {
    add({
      id: 'sync',
      title: 'Sync Airbnb / VRBO calendar',
      detail: 'Opens calendar sync, you choose what to import',
      action: { type: 'calendar_sync' },
      score: wantsSync && !wantsGoogle ? 92 : hasAny(tokens, ['airbnb', 'vrbo', 'ical']) ? 84 : 66,
    });
  }
  if (wantsGoogle || (wantsSync && !hasAny(tokens, ['airbnb', 'vrbo', 'ical']))) {
    add({
      id: 'google',
      title: 'Google Calendar sync',
      detail: 'Opens your Google Calendar settings',
      action: { type: 'google_calendar' },
      score: wantsGoogle ? 91 : 76,
    });
  }

  if (hasAny(tokens, K.properties) && !prop) {
    add({ id: 'tab:properties', title: 'Properties and calendar', action: { type: 'host_tab', tab: 'properties' }, score: 89 });
  }
  if (hasAny(tokens, K.cleaners) && !person) {
    add({ id: 'tab:cleaners', title: 'Find a cleaner', detail: 'Local cleaners near your properties', action: { type: 'host_tab', tab: 'cleaners' }, score: wantsPost ? 70 : 89 });
  }
  if (hasAny(tokens, K.ledger)) {
    add({ id: 'tab:ledger', title: 'Payments', detail: 'What you have paid and what is due', action: { type: 'host_tab', tab: 'ledger' }, score: 89 });
  }
  if (hasAny(tokens, K.dashboard) && !day) {
    add({ id: 'tab:jobs', title: 'Dashboard', detail: 'Your jobs, soonest first', action: { type: 'host_tab', tab: 'jobs' }, score: wantsPost ? 65 : 86 });
  }
  if (hasAny(tokens, K.sms)) {
    add({ id: 'sms', title: 'Text alerts', detail: 'Your SMS notices', action: { type: 'sms_inbox' }, score: 86 });
  }
}

function matchCleaner(
  normalized: string,
  tokens: string[],
  nameQuery: string[],
  when: ParsedQuickAskWhen,
  ctx: QuickAskContext,
  add: (s: QuickAskSuggestion) => void
) {
  const jobs = ctx.jobs || [];
  const day = when.date?.kind === 'day' ? when.date : undefined;
  const week = when.date?.kind === 'week' ? when.date : undefined;

  const wantsEarnings = hasAny(tokens, K.earnings) || hasPhrase(normalized, ['how much']);
  const wantsNear = hasPhrase(normalized, ['near me', 'nearby', 'close by', 'close to me']) || hasAny(tokens, ['nearby', 'near', 'local']);
  const saysMy = /\bmy\b/.test(normalized) || hasAny(tokens, K.myJobs);
  const saysOpen = /\bopen\b/.test(normalized) || hasAny(tokens, K.openJobs) || hasPhrase(normalized, ['find work', 'new jobs']);
  const mentionsJobs = hasAny(tokens, K.jobs);
  const wantsMessage = hasAny(tokens, K.message);
  const wantsCalendar = hasAny(tokens, ['calendar', 'calender', 'google', 'gcal']);

  // Jobs the cleaner is on, matched by property or host name.
  const propName = bestMatch(nameQuery, jobs, (j) => j.propertyName, 0.5)?.item.propertyName;
  const propJob = propName ? pickJob(jobs.filter((j) => j.propertyName === propName), ctx.today) : undefined;
  const hostJobs = jobs.filter((j) => j.counterpartName && personScore(nameQuery, j.counterpartName) > 0);
  const namedJob = propJob || pickJob(hostJobs, ctx.today);

  if (wantsEarnings) {
    const monthKey = when.monthKey;
    add({
      id: 'earnings',
      title: monthKey ? `Earnings for ${formatMonthKey(monthKey)}` : 'My earnings',
      detail: monthKey ? 'Earnings, filtered to that month' : 'Income, payouts and tax records',
      action: { type: 'earnings', monthKey },
      score: 95,
    });
  }

  const openJobsTitle = (wd?: DayKey, near?: boolean) =>
    `Open jobs${near ? ' near me' : ''}${wd ? ` on ${DAY_LONG[DAY_KEYS.indexOf(wd)]}s` : ''}`;

  // "open jobs", "jobs near me", "open jobs saturday"
  if (saysOpen || wantsNear || (mentionsJobs && !saysMy && !day && !wantsEarnings)) {
    const wd = day ? dayKeyOf(day.date) : undefined;
    add({
      id: 'open_jobs',
      title: openJobsTitle(wd, wantsNear),
      detail: wantsNear ? 'Within 25 miles of your home town' : wd ? 'Open board, filtered to that weekday' : 'Open board',
      action: { type: 'open_jobs', weekday: wd, near: wantsNear || undefined },
      score: saysOpen || wantsNear ? 94 : 84,
    });
  }

  // "my jobs tomorrow", "tomorrow", "my schedule"
  const plainJobs = mentionsJobs && !saysOpen && !wantsNear && !wantsEarnings;
  if (
    (saysMy && (mentionsJobs || day || week || hasAny(tokens, K.myJobs)) && !wantsEarnings) ||
    (day && !saysOpen && !wantsEarnings) ||
    week ||
    plainJobs
  ) {
    const onDay = day ? jobs.filter((j) => j.date === day.date) : week ? jobs.filter((j) => j.date >= week.start && j.date <= week.end) : [];
    const first = onDay.sort((a, b) => a.date.localeCompare(b.date))[0];
    const whenLabel = day ? formatQuickAskDate(day.date) : week ? week.label : undefined;
    add({
      id: 'my_jobs',
      title: day ? `My jobs on ${formatQuickAskDate(day.date)}` : week ? 'My jobs, soonest first' : 'My jobs',
      detail: whenLabel
        ? onDay.length > 0
          ? `${week ? `${week.label} · ` : ''}${plural(onDay.length, 'job')}${first ? ` · opens ${first.propertyName}` : ''}`
          : `${week ? `${week.label} · ` : ''}Nothing booked ${day ? 'that day' : 'then'} yet`
        : 'Your hired and pending jobs',
      action: { type: 'my_jobs', jobId: first?.id },
      score: saysMy ? 95 : day || week ? 88 : 82,
    });
    if (day && !saysMy) {
      const wd = dayKeyOf(day.date);
      add({
        id: 'open_jobs',
        title: openJobsTitle(wd, wantsNear),
        detail: 'Open board, filtered to that weekday',
        action: { type: 'open_jobs', weekday: wd, near: wantsNear || undefined },
        score: saysOpen ? 94 : 76,
      });
    }
  }

  if (namedJob) {
    if (wantsMessage) {
      add({
        id: `message:${namedJob.id}`,
        title: `Message ${namedJob.counterpartName ? firstName(namedJob.counterpartName) : 'the host'} about ${namedJob.propertyName}`,
        detail: `${formatQuickAskDate(namedJob.date)} · Opens the chat`,
        action: { type: 'messages', jobId: namedJob.id },
        score: 97,
      });
    }
    add({
      id: `job:${namedJob.id}`,
      title: `Open ${namedJob.propertyName}`,
      detail: `${formatQuickAskDate(namedJob.date)} · My jobs`,
      action: { type: 'my_jobs', jobId: namedJob.id },
      score: wantsMessage ? 74 : 86,
    });
    if (!wantsMessage) {
      add({
        id: `message:${namedJob.id}`,
        title: `Message ${namedJob.counterpartName ? firstName(namedJob.counterpartName) : 'the host'}`,
        detail: `${namedJob.propertyName} · Opens the chat`,
        action: { type: 'messages', jobId: namedJob.id },
        score: 70,
      });
    }
  } else if (wantsMessage) {
    add({ id: 'messages', title: 'Open messages', detail: 'All your job chats', action: { type: 'messages' }, score: 92 });
  }

  if (hasAny(tokens, K.profile)) {
    const availability = hasAny(tokens, K.availability);
    add({
      id: 'profile',
      title: availability ? 'Update my hours' : 'Profile and hours',
      detail: 'Rate, towns, weekly hours and ID',
      action: { type: 'profile' },
      score: 90,
    });
  }
  if (hasAny(tokens, K.insurance)) {
    add({ id: 'insurance', title: 'Insurance and bonding', detail: 'Upload or check your coverage', action: { type: 'insurance' }, score: 93 });
  }
  if (hasAny(tokens, K.background) || hasPhrase(normalized, ['background check'])) {
    add({ id: 'background', title: 'Background check', detail: 'Start or check your screening', action: { type: 'background_check' }, score: 93 });
  }
  if (wantsCalendar) {
    add({ id: 'google', title: 'Google Calendar', detail: 'Connect or check your calendar', action: { type: 'google_calendar' }, score: 88 });
    if (!day) {
      add({ id: 'my_jobs', title: 'My jobs', detail: 'Your hired and pending jobs', action: { type: 'my_jobs' }, score: 72 });
    }
  }
  if (hasAny(tokens, K.sms)) {
    add({ id: 'sms', title: 'Text alerts', detail: 'Your SMS notices', action: { type: 'sms_inbox' }, score: 86 });
  }
}
