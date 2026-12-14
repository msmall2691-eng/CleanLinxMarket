import { CLEAN_TYPE_LABELS, URGENCY_LABELS, type Job } from '../types/linx';

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage).
let cachedCalendarAccessToken: string | null = null;

export function setInMemoryCalendarToken(token: string | null): void {
  cachedCalendarAccessToken = token;
}

export function getInMemoryCalendarToken(): string | null {
  return cachedCalendarAccessToken;
}

export function clearInMemoryCalendarToken(): void {
  cachedCalendarAccessToken = null;
}

export interface GoogleCalendarSummary {
  id: string;
  summary: string;
  description?: string;
  primary?: boolean;
  accessRole?: string;
  timeZone?: string;
  backgroundColor?: string;
}

export interface GoogleCalendarEventItem {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  status?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inclusive checkout date for all-day or timed events)
  startTimeLabel: string;
  isAllDay: boolean;
  rawStart?: string;
  rawEnd?: string;
}

export interface SyncedCalendarEventLink {
  eventId: string;
  calendarId: string;
  calendarSummary: string;
  htmlLink?: string;
  syncedAt: string;
  lastSignature?: string;
}

export type SyncedCalendarMap = Record<string, SyncedCalendarEventLink>;

export function buildJobCalendarSignature(job: Job): string {
  return [
    job.scheduledDate,
    job.timeWindow,
    job.status,
    job.assignedCleanerName || '',
    job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice,
  ].join('|');
}

const SYNCED_MAP_STORAGE_PREFIX = 'linx_gcal_synced_jobs_v1_';

export function loadSyncedCalendarMap(uid: string): SyncedCalendarMap {
  try {
    const raw = localStorage.getItem(`${SYNCED_MAP_STORAGE_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SyncedCalendarMap) : {};
  } catch {
    return {};
  }
}

export function saveSyncedCalendarMap(uid: string, map: SyncedCalendarMap): void {
  try {
    localStorage.setItem(`${SYNCED_MAP_STORAGE_PREFIX}${uid}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export class GoogleCalendarAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GoogleCalendarAuthError';
    this.status = status;
  }
}

export function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
  } catch {
    return 'America/New_York';
  }
}

async function calendarFetch<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401 || res.status === 403) {
    throw new GoogleCalendarAuthError(
      'Your Google Calendar session expired or needs permission again. Please reconnect Google Calendar.',
      res.status
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (data as { error?: { message?: string } })?.error?.message ||
      `Google Calendar request failed (${res.status}).`;
    throw new Error(msg);
  }

  return data as T;
}

export async function listGoogleCalendars(
  accessToken: string
): Promise<GoogleCalendarSummary[]> {
  interface ApiCalendarListResponse {
    items?: {
      id: string;
      summary?: string;
      description?: string;
      primary?: boolean;
      accessRole?: string;
      timeZone?: string;
      backgroundColor?: string;
    }[];
  }

  const data = await calendarFetch<ApiCalendarListResponse>(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader',
    accessToken
  );

  const items = data.items || [];
  return items
    .map((c) => ({
      id: c.id,
      summary: c.summary || (c.primary ? 'Primary Calendar' : c.id),
      description: c.description,
      primary: Boolean(c.primary),
      accessRole: c.accessRole,
      timeZone: c.timeZone,
      backgroundColor: c.backgroundColor,
    }))
    .sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)));
}

export async function createSecondaryGoogleCalendar(
  accessToken: string,
  summary = 'Linx Cleanings & Turnovers',
  description = 'Cleaning shifts and guest turnovers synced from Linx.'
): Promise<GoogleCalendarSummary> {
  const timeZone = getBrowserTimeZone();
  const data = await calendarFetch<{
    id: string;
    summary: string;
    description?: string;
    timeZone?: string;
  }>('https://www.googleapis.com/calendar/v3/calendars', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      summary,
      description,
      timeZone,
    }),
  });

  return {
    id: data.id,
    summary: data.summary,
    description: data.description,
    timeZone: data.timeZone || timeZone,
    accessRole: 'owner',
  };
}

function toLocalDateStr(isoOrDate: string): string {
  if (!isoOrDate) return '';
  return isoOrDate.slice(0, 10);
}

function formatEventTimeRange(startDt?: string, endDt?: string): string {
  if (!startDt || !endDt) return 'All day';
  const s = new Date(startDt);
  const e = new Date(endDt);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 'Scheduled';
  const fmt = (d: Date) =>
    d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
  return `${fmt(s)} – ${fmt(e)}`;
}

export async function listGoogleCalendarEvents(
  accessToken: string,
  calendarId = 'primary',
  daysAhead = 35
): Promise<GoogleCalendarEventItem[]> {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  const endWindow = new Date(startOfToday.getTime() + daysAhead * 24 * 60 * 60 * 1000);

  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '40',
    timeMin: startOfToday.toISOString(),
    timeMax: endWindow.toISOString(),
  });

  interface ApiEventListResponse {
    items?: {
      id: string;
      summary?: string;
      description?: string;
      location?: string;
      htmlLink?: string;
      status?: string;
      start?: { date?: string; dateTime?: string };
      end?: { date?: string; dateTime?: string };
    }[];
  }

  const data = await calendarFetch<ApiEventListResponse>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
    accessToken
  );

  return (data.items || [])
    .filter((ev) => ev.status !== 'cancelled')
    .map((ev) => {
      const isAllDay = Boolean(ev.start?.date && !ev.start?.dateTime);
      const rawStart = ev.start?.dateTime || ev.start?.date || '';
      const rawEnd = ev.end?.dateTime || ev.end?.date || rawStart;
      const startDate = toLocalDateStr(rawStart);
      const endDate = toLocalDateStr(rawEnd) || startDate;

      return {
        id: ev.id,
        summary: ev.summary || '(No title)',
        description: ev.description,
        location: ev.location,
        htmlLink: ev.htmlLink,
        status: ev.status,
        startDate,
        endDate,
        isAllDay,
        startTimeLabel: isAllDay
          ? 'All day'
          : formatEventTimeRange(ev.start?.dateTime, ev.end?.dateTime),
        rawStart,
        rawEnd,
      };
    });
}

function parseClockToken(token: string, fallbackAmPm?: 'AM' | 'PM'): { hour: number; minute: number } | null {
  const m = token.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] || '0');
  const ampm = (m[3]?.toUpperCase() as 'AM' | 'PM' | undefined) || fallbackAmPm;

  if (ampm === 'PM' && hour < 12) hour += 12;
  if (ampm === 'AM' && hour === 12) hour = 0;

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function parseTimeWindowToLocalIsoRange(
  scheduledDate: string,
  timeWindow: string
): { startDateTime: string; endDateTime: string; timeZone: string } {
  const timeZone = getBrowserTimeZone();
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)
    ? scheduledDate
    : new Date().toISOString().slice(0, 10);

  const parts = timeWindow.split(/–|-|to/i).map((p) => p.trim()).filter(Boolean);
  const startToken = parts[0] || '10:30 AM';
  const endToken = parts[1] || '3:00 PM';

  const endParsed = parseClockToken(endToken) || { hour: 15, minute: 0 };
  const inferredStartAmPm = endParsed.hour < 12 ? 'AM' : undefined;
  const startParsed = parseClockToken(startToken, inferredStartAmPm) || { hour: 10, minute: 30 };

  const startHour = startParsed.hour;
  const startMin = startParsed.minute;
  let endHour = endParsed.hour;
  let endMin = endParsed.minute;

  if (endHour * 60 + endMin <= startHour * 60 + startMin) {
    endHour = Math.min(22, startHour + 3);
    endMin = startMin;
  }

  return {
    startDateTime: `${safeDate}T${pad2(startHour)}:${pad2(startMin)}:00`,
    endDateTime: `${safeDate}T${pad2(endHour)}:${pad2(endMin)}:00`,
    timeZone,
  };
}

function sanitizeAttendeeEmails(emails?: string[]): { email: string }[] {
  if (!emails || emails.length === 0) return [];
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const seen = new Set<string>();
  const valid: { email: string }[] = [];
  for (const raw of emails) {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed && emailRe.test(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      valid.push({ email: trimmed });
    }
  }
  return valid.slice(0, 10);
}

function buildGoogleCalendarEventBody(
  job: Job,
  roleLabel: 'host' | 'cleaner',
  attendeeEmails?: string[]
) {
  const { startDateTime, endDateTime, timeZone } = parseTimeWindowToLocalIsoRange(
    job.scheduledDate,
    job.timeWindow
  );

  const price = job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice;
  const cleanLabel = CLEAN_TYPE_LABELS[job.cleanType] || 'Clean';
  const urgencyLabel = URGENCY_LABELS[job.urgency] || '';
  const summary =
    roleLabel === 'cleaner'
      ? `Linx Clean: ${job.propertyName} (${job.town})`
      : `Linx ${cleanLabel}: ${job.propertyName}`;

  const descriptionLines = [
    `Service: ${cleanLabel}${urgencyLabel ? ` · ${urgencyLabel}` : ''}`,
    `Location: ${job.town} (${job.beds} bd / ${job.baths} ba)`,
    `Time window: ${job.timeWindow}`,
    roleLabel === 'cleaner'
      ? `Pay: $${price} (${100 - job.platformFeePct}% cleaner net)`
      : `Price: $${price}${job.assignedCleanerName ? ` · Cleaner: ${job.assignedCleanerName}` : ' · Open for bids'}`,
    job.guestCheckoutNote ? `Schedule note: ${job.guestCheckoutNote}` : '',
    job.notes ? `Scope: ${job.notes}` : '',
    'Privacy note: Street address and door/keypad codes stay locked inside Linx.',
  ].filter(Boolean);

  const attendees = sanitizeAttendeeEmails(attendeeEmails);

  return {
    body: {
      summary,
      location: job.town,
      description: descriptionLines.join('\n'),
      start: { dateTime: startDateTime, timeZone },
      end: { dateTime: endDateTime, timeZone },
      ...(attendees.length > 0 ? { attendees } : {}),
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 120 },
          { method: 'popup', minutes: 1440 },
        ],
      },
    },
    hasAttendees: attendees.length > 0,
  };
}

export async function createGoogleCalendarEventForJob(
  accessToken: string,
  calendarId: string,
  job: Job,
  roleLabel: 'host' | 'cleaner',
  attendeeEmails?: string[]
): Promise<{ eventId: string; htmlLink?: string }> {
  const { body, hasAttendees } = buildGoogleCalendarEventBody(job, roleLabel, attendeeEmails);
  const queryStr = hasAttendees ? '?sendUpdates=all' : '';

  const res = await calendarFetch<{ id: string; htmlLink?: string }>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events${queryStr}`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify(body),
    }
  );

  return {
    eventId: res.id,
    htmlLink: res.htmlLink,
  };
}

export async function updateGoogleCalendarEventForJob(
  accessToken: string,
  calendarId: string,
  eventId: string,
  job: Job,
  roleLabel: 'host' | 'cleaner',
  attendeeEmails?: string[]
): Promise<{ eventId: string; htmlLink?: string }> {
  const { body, hasAttendees } = buildGoogleCalendarEventBody(job, roleLabel, attendeeEmails);
  const queryStr = hasAttendees ? '?sendUpdates=all' : '';

  const res = await calendarFetch<{ id: string; htmlLink?: string }>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}${queryStr}`,
    accessToken,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    }
  );

  return {
    eventId: res.id,
    htmlLink: res.htmlLink,
  };
}

export async function shareGoogleCalendarWithEmail(
  accessToken: string,
  calendarId: string,
  recipientEmail: string,
  role: 'reader' = 'reader'
): Promise<{ aclId: string }> {
  if (!calendarId || calendarId === 'primary') {
    throw new Error(
      'Create or select a dedicated Linx calendar before sharing access so your personal Google Calendar stays private.'
    );
  }
  const cleanEmail = recipientEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address to share this calendar.');
  }

  const res = await calendarFetch<{ id: string }>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/acl?sendNotifications=true`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        role,
        scope: {
          type: 'user',
          value: cleanEmail,
        },
      }),
    }
  );

  return { aclId: res.id };
}

export async function deleteGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string
): Promise<void> {
  await calendarFetch<void>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    accessToken,
    { method: 'DELETE' }
  );
}

export function downloadScheduleIcs(
  jobs: Job[],
  roleLabel: 'host' | 'cleaner',
  filename = 'linx-cleaning-schedule.ics'
): void {
  const formatIcsDateTime = (localIso: string) => localIso.replace(/[-:]/g, '');
  const escapeIcs = (text: string) =>
    text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Linx//Cleaning Schedule//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const job of jobs) {
    const { startDateTime, endDateTime } = parseTimeWindowToLocalIsoRange(
      job.scheduledDate,
      job.timeWindow
    );
    const cleanLabel = CLEAN_TYPE_LABELS[job.cleanType] || 'Clean';
    const summary =
      roleLabel === 'cleaner'
        ? `Linx Clean: ${job.propertyName} (${job.town})`
        : `Linx ${cleanLabel}: ${job.propertyName}`;
    const desc = [
      `Service: ${cleanLabel}`,
      `Town: ${job.town}`,
      `Window: ${job.timeWindow}`,
      job.assignedCleanerName ? `Cleaner: ${job.assignedCleanerName}` : 'Status: Open for cleaner',
      'Private street address and door codes stay locked in Linx.',
    ].join('\n');

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${job.id}@linx-schedule`);
    lines.push(`DTSTART:${formatIcsDateTime(startDateTime)}`);
    lines.push(`DTEND:${formatIcsDateTime(endDateTime)}`);
    lines.push(`SUMMARY:${escapeIcs(summary)}`);
    lines.push(`LOCATION:${escapeIcs(job.town)}`);
    lines.push(`DESCRIPTION:${escapeIcs(desc)}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export type GoogleCalendarMatchMode = 'bookings_only' | 'all_events';

export interface GoogleCalendarSyncRule {
  propertyId: string;
  googleCalendarId: string;
  googleCalendarSummary: string;
  autoSyncEnabled: boolean;
  matchMode: GoogleCalendarMatchMode;
  defaultTimeWindow: string;
  turnoverRate: number;
  sameDayBonus: number;
  allowBids: boolean;
  preferredCleanerId: string;
  lastSyncedAt?: string;
  lastImportedCount?: number;
}

const SYNC_RULES_STORAGE_PREFIX = 'linx_gcal_auto_rules_v1_';

export function loadGoogleCalendarSyncRules(uid: string): GoogleCalendarSyncRule[] {
  try {
    const raw = localStorage.getItem(`${SYNC_RULES_STORAGE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GoogleCalendarSyncRule[]) : [];
  } catch {
    return [];
  }
}

export function saveGoogleCalendarSyncRules(
  uid: string,
  rules: GoogleCalendarSyncRule[]
): void {
  try {
    localStorage.setItem(`${SYNC_RULES_STORAGE_PREFIX}${uid}`, JSON.stringify(rules));
  } catch {
    // Ignore storage quota errors
  }
}

export interface DetectedGoogleTurnover {
  eventId: string;
  summary: string;
  checkoutDate: string;
  sameDayFlip: boolean;
  timeWindow: string;
  note: string;
  htmlLink?: string;
}

function isoDayDiff(startIso: string, endIso: string): number {
  const s = new Date(`${startIso}T12:00:00`).getTime();
  const e = new Date(`${endIso}T12:00:00`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return 0;
  return Math.round((e - s) / (1000 * 60 * 60 * 24));
}

const BOOKING_KEYWORD_RE =
  /\b(reserved|reservation|airbnb|vrbo|booking|booked|guest|stay|check[\s-]?out|turnover|clean|cleaning)\b/i;

const EXPLICIT_STAY_RE = /\b(reserved|reservation|airbnb|vrbo|booking|booked|stay)\b/i;

export function detectTurnoversFromGoogleEvents(
  events: GoogleCalendarEventItem[],
  matchMode: GoogleCalendarMatchMode = 'bookings_only',
  defaultTimeWindow = '10:30 AM – 3:30 PM'
): DetectedGoogleTurnover[] {
  const todayIso = new Date().toISOString().slice(0, 10);

  const candidates = events.filter((ev) => {
    const lower = ev.summary.toLowerCase();
    if (lower.includes('not available') || lower.includes('blocked')) return false;
    if (lower.startsWith('linx ')) return false; // Avoid re-importing events pushed by Linx itself
    if (matchMode === 'all_events') return true;
    const spanDays = isoDayDiff(ev.startDate, ev.endDate);
    return BOOKING_KEYWORD_RE.test(ev.summary) || (ev.isAllDay && spanDays >= 2);
  });

  const checkInDates = new Set(candidates.map((ev) => ev.startDate));

  const detected: DetectedGoogleTurnover[] = [];
  for (const ev of candidates) {
    const spanDays = isoDayDiff(ev.startDate, ev.endDate);
    let checkoutDate = ev.startDate;
    if (ev.isAllDay) {
      if (spanDays >= 2 || (spanDays === 1 && EXPLICIT_STAY_RE.test(ev.summary))) {
        checkoutDate = ev.endDate;
      } else {
        checkoutDate = ev.startDate;
      }
    } else {
      checkoutDate = ev.endDate >= ev.startDate ? ev.endDate : ev.startDate;
    }

    if (!checkoutDate || checkoutDate < todayIso) continue;

    const sameDayFlip = checkInDates.has(checkoutDate);
    const timeWindow =
      ev.isAllDay || spanDays >= 1
        ? defaultTimeWindow
        : ev.startTimeLabel || defaultTimeWindow;

    detected.push({
      eventId: ev.id,
      summary: ev.summary,
      checkoutDate,
      sameDayFlip,
      timeWindow,
      htmlLink: ev.htmlLink,
      note: sameDayFlip
        ? `Google Calendar (${ev.summary}) · Next guest checks in same day`
        : `Google Calendar (${ev.summary})`,
    });
  }

  return detected.sort((a, b) => a.checkoutDate.localeCompare(b.checkoutDate));
}

