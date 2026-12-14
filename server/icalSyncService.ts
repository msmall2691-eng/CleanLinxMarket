import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { parseAirbnbIcs, todayIsoDate } from '../src/lib/ical.ts';
import type { ParsedTurnoverEvent, Property } from '../src/types/linx.ts';
import { InstantBookingError } from './instantBookingService.ts';
import { fromAdminSnapshot } from './adminAdapters.ts';

const MAX_ICAL_BYTES = 1_048_576; // 1 MB cap
const MAX_REDIRECTS = 2;

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const v4Mapped = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized;

  if (net.isIPv4(v4Mapped)) {
    const parts = v4Mapped.split('.').map((p) => Number.parseInt(p, 10));
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Link-local / Cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80') ||
      normalized.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }

  return true;
}

/**
 * Validates that an iCal feed URL is safe against SSRF before any outbound HTTP fetch.
 */
export async function assertSafeIcalUrl(
  rawUrl: string,
  dnsLookupFn: (host: string) => Promise<{ address: string }[]> = (host) =>
    lookup(host, { all: true })
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL((rawUrl || '').trim());
  } catch {
    throw new InstantBookingError(
      400,
      'INVALID_ICAL_URL',
      'Please enter a valid https:// calendar (.ics) feed URL.'
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new InstantBookingError(
      400,
      'INSECURE_ICAL_URL',
      'Only HTTPS calendar (.ics) feed URLs are permitted.'
    );
  }

  if (parsed.username || parsed.password) {
    throw new InstantBookingError(
      400,
      'INVALID_ICAL_URL',
      'Calendar URLs must not contain embedded credentials.'
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new InstantBookingError(
      400,
      'BLOCKED_ICAL_HOST',
      'That calendar host is not permitted.'
    );
  }

  if (net.isIP(host)) {
    throw new InstantBookingError(
      400,
      'BLOCKED_ICAL_HOST',
      'Direct IP addresses are not permitted for calendar feed URLs.'
    );
  }

  let addresses: { address: string }[];
  try {
    addresses = await dnsLookupFn(host);
  } catch {
    throw new InstantBookingError(
      422,
      'ICAL_HOST_UNREACHABLE',
      'Could not resolve the calendar host domain.'
    );
  }

  if (!addresses.length || addresses.some((a) => isPrivateOrReservedIp(a.address))) {
    throw new InstantBookingError(
      400,
      'BLOCKED_ICAL_HOST',
      'Calendar feed resolved to a restricted network address.'
    );
  }

  return parsed;
}

export async function fetchVerifiedIcalText(
  rawUrl: string,
  options?: {
    fetchImpl?: typeof fetch;
    dnsLookupFn?: (host: string) => Promise<{ address: string }[]>;
  }
): Promise<string> {
  const fetchFn = options?.fetchImpl ?? fetch;
  let currentUrl = await assertSafeIcalUrl(rawUrl, options?.dnsLookupFn);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const resp = await fetchFn(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'text/calendar, text/plain;q=0.9',
        'User-Agent': 'LINX-CalendarSync/1.0',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location || hop === MAX_REDIRECTS) {
        throw new InstantBookingError(
          422,
          'ICAL_REDIRECT_ERROR',
          'Calendar feed redirected too many times or returned an invalid redirect.'
        );
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await assertSafeIcalUrl(nextUrl, options?.dnsLookupFn);
      continue;
    }

    if (!resp.ok) {
      throw new InstantBookingError(
        502,
        'ICAL_UPSTREAM_ERROR',
        `Calendar provider returned HTTP ${resp.status}. Verify your Airbnb/VRBO export link is still active.`
      );
    }

    const text = await resp.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_ICAL_BYTES) {
      throw new InstantBookingError(
        413,
        'ICAL_TOO_LARGE',
        'Calendar feed exceeds the 1 MB maximum size.'
      );
    }

    if (!text.includes('BEGIN:VCALENDAR')) {
      throw new InstantBookingError(
        422,
        'INVALID_ICAL_CONTENT',
        'The URL did not return a valid iCalendar (VCALENDAR) feed.'
      );
    }

    return text;
  }

  throw new InstantBookingError(502, 'ICAL_FETCH_FAILED', 'Unable to fetch calendar feed.');
}

export async function syncPropertyIcalOnBackend(params: {
  db: Firestore;
  uid: string;
  propertyId: string;
  icalUrlOverride?: string;
}): Promise<{
  propertyId: string;
  fetchedAt: string;
  rawIcs: string;
  upcomingEvents: ParsedTurnoverEvent[];
  totalEvents: number;
}> {
  const propRef = params.db.collection('properties').doc(params.propertyId);
  const propSnap = await propRef.get();
  const prop = fromAdminSnapshot<Property>(propSnap);
  if (!prop) {
    throw new InstantBookingError(404, 'PROPERTY_NOT_FOUND', 'Property not found.');
  }
  if (prop.hostId !== params.uid) {
    throw new InstantBookingError(
      403,
      'FORBIDDEN',
      'You can only sync calendar feeds for properties you own.'
    );
  }

  const targetUrl = (params.icalUrlOverride || prop.icalUrl || '').trim();
  if (!targetUrl) {
    throw new InstantBookingError(
      400,
      'MISSING_ICAL_URL',
      'Enter your Airbnb or VRBO .ics feed URL first.'
    );
  }

  const rawIcs = await fetchVerifiedIcalText(targetUrl);
  const allEvents = parseAirbnbIcs(rawIcs);
  const today = todayIsoDate(0);
  const upcomingEvents = allEvents.filter((ev) => ev.checkoutDate >= today);
  const fetchedAt = new Date().toISOString();

  await propRef.update({
    icalUrl: targetUrl.slice(0, 500),
    icalConnected: true,
    lastSyncedAt: fetchedAt,
    updatedAt: FieldValue.serverTimestamp(),
  });

  return {
    propertyId: prop.id,
    fetchedAt,
    rawIcs,
    upcomingEvents,
    totalEvents: allEvents.length,
  };
}

export async function runScheduledIcalSyncSweep(db: Firestore): Promise<{
  scannedProperties: number;
  syncedProperties: number;
  failedProperties: number;
  upcomingEventsFound: number;
}> {
  const snap = await db
    .collection('properties')
    .where('icalConnected', '==', true)
    .limit(100)
    .get();

  let syncedProperties = 0;
  let failedProperties = 0;
  let upcomingEventsFound = 0;
  const today = todayIsoDate(0);

  for (const docSnap of snap.docs) {
    const prop = fromAdminSnapshot<Property>(docSnap);
    if (!prop?.icalUrl) continue;
    try {
      const rawIcs = await fetchVerifiedIcalText(prop.icalUrl);
      const events = parseAirbnbIcs(rawIcs).filter((e) => e.checkoutDate >= today);
      upcomingEventsFound += events.length;
      await docSnap.ref.update({
        lastSyncedAt: new Date().toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      syncedProperties += 1;
    } catch {
      failedProperties += 1;
    }
  }

  return {
    scannedProperties: snap.size,
    syncedProperties,
    failedProperties,
    upcomingEventsFound,
  };
}
