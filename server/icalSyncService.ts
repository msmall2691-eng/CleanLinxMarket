import { profileRef, type SyncDefaults } from './ownerWorkflow.ts';
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { parseAirbnbIcs, todayIsoDate } from '../src/lib/ical.ts';
import {
  isCustomerAccountRole,
  type Job,
  type ParsedTurnoverEvent,
  type Property,
  type UserAccount,
} from '../src/types/linx.ts';
import { InstantBookingError, type VerifiedAuthIdentity } from './instantBookingService.ts';
import { fromAdminSnapshot } from './adminAdapters.ts';
import {
  createMarketplaceJobForHost,
  type CreateMarketplaceJobPayload,
  type CreateMarketplaceJobResult,
  type MarketplaceAdapter,
} from './marketplaceService.ts';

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

  // Preview only. Enabling the sweep requires an explicit save with its posting preferences.
  return {
    propertyId: prop.id,
    fetchedAt,
    rawIcs,
    upcomingEvents,
    totalEvents: allEvents.length,
  };
}

/** Checkouts further out than this are left for a later sweep so the board isn't flooded. */
export const ICAL_AUTO_IMPORT_HORIZON_DAYS = 60;
const ICAL_DEFAULT_TIME_WINDOW = '10:30 AM – 3:30 PM';
const ICAL_FALLBACK_TURNOVER_PRICE = 200;

/** Collection of one marker doc per imported checkout; `create()` on it is the idempotency lock. */
export const ICAL_IMPORT_MARKERS_COLLECTION = 'icalImports';

export function buildIcalImportMarkerId(propertyId: string, eventUid: string): string {
  const safeUid = eventUid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90);
  return `${propertyId}__${safeUid}`.slice(0, 128);
}

/**
 * Mirrors the host's manual "Save & import" payload in AirbnbIcalSyncModal so
 * scheduled imports produce the same job the host would have posted by hand.
 */
export function buildIcalTurnoverJobPayload(
  prop: Property,
  event: ParsedTurnoverEvent,
  defaults?: SyncDefaults
): CreateMarketplaceJobPayload {
  const platform: 'airbnb' | 'vrbo' = /vrbo|homeaway/i.test(prop.icalUrl || '') ? 'vrbo' : 'airbnb';
  const basePrice = Math.max(40, Math.min(5000, Number(prop.defaultPrice) || ICAL_FALLBACK_TURNOVER_PRICE));
  return {
    propertyId: prop.id,
    propertyName: prop.name,
    town: prop.town,
    beds: prop.beds,
    baths: prop.baths,
    sqft: prop.sqft,
    cleanType: 'turnover',
    scheduledDate: event.checkoutDate,
    timeWindow: defaults?.defaultTimeWindow || (event.sameDayFlip
      ? ICAL_DEFAULT_TIME_WINDOW
      : event.timeWindow || ICAL_DEFAULT_TIME_WINDOW),
    urgency: event.sameDayFlip ? 'same_day' : 'standard',
    postedPrice: Math.min(5000, basePrice + (event.sameDayFlip ? defaults?.sameDayBonus ?? 0 : 0)),
    allowBids: defaults?.allowBids ?? true,
    source: 'airbnb_ical',
    guestCheckoutNote: event.note,
    notes: `Auto-imported from ${platform.toUpperCase()} calendar checkout.`,
    invitedCleanerId: prop.defaultCleanerId || '',
    streetAddress: prop.streetAddress,
    gateCode: prop.gateCode,
    accessNotes: prop.accessNotes,
    externalBookingUid: event.uid,
    feedChannel: platform,
  };
}

/**
 * Picks the checkouts a sweep should turn into jobs: upcoming, inside the
 * horizon, and not already represented by a job for this property (matched by
 * calendar uid first, then by checkout date so manual/Google imports count).
 */
export function selectNewIcalCheckouts(
  events: ParsedTurnoverEvent[],
  existingJobs: Pick<Job, 'externalBookingUid' | 'scheduledDate' | 'cleanType'>[],
  today: string,
  horizonDays: number = ICAL_AUTO_IMPORT_HORIZON_DAYS
): ParsedTurnoverEvent[] {
  const horizon = todayIsoDate(horizonDays);
  const knownUids = new Set(existingJobs.map((j) => j.externalBookingUid).filter(Boolean));
  const knownTurnoverDates = new Set(
    existingJobs.filter((j) => j.cleanType === 'turnover').map((j) => j.scheduledDate)
  );
  const seen = new Set<string>();
  return events.filter((ev) => {
    if (!ev.uid || ev.checkoutDate < today || ev.checkoutDate > horizon) return false;
    if (knownUids.has(ev.uid) || knownTurnoverDates.has(ev.checkoutDate)) return false;
    if (seen.has(ev.uid)) return false;
    seen.add(ev.uid);
    return true;
  });
}

export interface IcalSweepSummary {
  scannedProperties: number;
  syncedProperties: number;
  failedProperties: number;
  upcomingEventsFound: number;
  jobsCreated: number;
  jobsSkippedExisting: number;
  jobsFailed: number;
}

export interface IcalSweepOptions {
  /** Required for job creation; without it the sweep only refreshes lastSyncedAt. */
  adapter?: MarketplaceAdapter;
  onJobCreated?: (result: CreateMarketplaceJobResult) => void;
  fetchIcal?: (url: string) => Promise<string>;
  now?: Date;
  horizonDays?: number;
}

async function listPropertyJobsForDedupe(
  db: Firestore,
  propertyId: string,
  today: string
): Promise<Pick<Job, 'externalBookingUid' | 'scheduledDate' | 'cleanType'>[]> {
  const snap = await db
    .collection('jobs')
    .where('propertyId', '==', propertyId)
    .where('scheduledDate', '>=', today)
    .limit(500)
    .get();
  return snap.docs.map((d) => {
    const data = d.data() as Partial<Job>;
    return {
      externalBookingUid: data.externalBookingUid,
      scheduledDate: String(data.scheduledDate || ''),
      cleanType: data.cleanType as Job['cleanType'],
    };
  });
}

async function createTurnoverJobFromEvent(
  db: Firestore,
  adapter: MarketplaceAdapter,
  caller: { identity: VerifiedAuthIdentity; account: UserAccount },
  prop: Property,
  event: ParsedTurnoverEvent,
  now: Date,
  defaults?: SyncDefaults
): Promise<CreateMarketplaceJobResult | 'exists'> {
  const markerRef = db
    .collection(ICAL_IMPORT_MARKERS_COLLECTION)
    .doc(buildIcalImportMarkerId(prop.id, event.uid));
  try {
    await markerRef.create({
      propertyId: prop.id,
      hostId: prop.hostId,
      eventUid: event.uid,
      checkoutDate: event.checkoutDate,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    const code = (err as { code?: number | string })?.code;
    if (code === 6 || code === 'ALREADY_EXISTS' || /already exists/i.test(String((err as Error)?.message))) {
      return 'exists';
    }
    throw err;
  }

  const payload = buildIcalTurnoverJobPayload(prop, event, defaults);
  try {
    try {
      const result = await createMarketplaceJobForHost(payload, caller, adapter, now);
      await markerRef.update({ jobId: result.jobId });
      return result;
    } catch (err) {
      // Legacy feeds allowed a public fallback. New private requests stay private.
      if (!defaults && payload.invitedCleanerId && err instanceof InstantBookingError) {
        const result = await createMarketplaceJobForHost(
          { ...payload, invitedCleanerId: '' },
          caller,
          adapter,
          now
        );
        await markerRef.update({ jobId: result.jobId, invitedCleanerSkipped: true });
        return result;
      }
      throw err;
    }
  } catch (err) {
    await markerRef.delete().catch(() => {});
    throw err;
  }
}

export async function runScheduledIcalSyncSweep(
  db: Firestore,
  options: IcalSweepOptions = {}
): Promise<IcalSweepSummary> {
  const snap = await db
    .collection('properties')
    .where('icalConnected', '==', true)
    .limit(100)
    .get();

  const summary: IcalSweepSummary = {
    scannedProperties: snap.size,
    syncedProperties: 0,
    failedProperties: 0,
    upcomingEventsFound: 0,
    jobsCreated: 0,
    jobsSkippedExisting: 0,
    jobsFailed: 0,
  };
  const now = options.now ?? new Date();
  const today = todayIsoDate(0);
  const fetchIcal = options.fetchIcal ?? ((url: string) => fetchVerifiedIcalText(url));
  const hostCache = new Map<string, UserAccount | null>();

  for (const docSnap of snap.docs) {
    const prop = fromAdminSnapshot<Property>(docSnap);
    // Only short-term rentals get turnover jobs from a booking calendar.
    if (!prop?.icalUrl || prop.propertyType !== 'airbnb_str') continue;
    try {
      const rawIcs = await fetchIcal(prop.icalUrl);
      const events = parseAirbnbIcs(rawIcs).filter((e) => e.checkoutDate >= today);
      summary.upcomingEventsFound += events.length;

      if (options.adapter && prop.hostId) {
        let account = hostCache.get(prop.hostId);
        if (account === undefined) {
          account = await options.adapter.getUserAccount(prop.hostId);
          hostCache.set(prop.hostId, account);
        }
        if (account && isCustomerAccountRole(account.role) && !account.accountSuspended) {
          const caller = {
            identity: {
              uid: account.uid,
              email: account.email,
              displayName: account.displayName,
              emailVerified: true,
            },
            account,
          };
          const existingJobs = await listPropertyJobsForDedupe(db, prop.id, today);
          const fresh = selectNewIcalCheckouts(events, existingJobs, today, options.horizonDays);
          const defaults = fresh.length ? (await profileRef(db, prop.hostId).get()).data()?.sync?.['p_'+prop.id] : undefined;
          for (const event of fresh) {
            try {
              const result = await createTurnoverJobFromEvent(
                db,
                options.adapter,
                caller,
                prop,
                event,
                now, defaults
              );
              if (result === 'exists') {
                summary.jobsSkippedExisting += 1;
              } else {
                summary.jobsCreated += 1;
                options.onJobCreated?.(result);
              }
            } catch (err) {
              summary.jobsFailed += 1;
              console.error(
                `[ical-sweep] job create failed for property ${prop.id} checkout ${event.checkoutDate}:`,
                err instanceof Error ? err.message : err
              );
            }
          }
        }
      }

      await docSnap.ref.update({
        lastSyncedAt: new Date().toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      summary.syncedProperties += 1;
    } catch (err) {
      summary.failedProperties += 1;
      console.error(
        `[ical-sweep] property ${prop.id} sync failed:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return summary;
}
