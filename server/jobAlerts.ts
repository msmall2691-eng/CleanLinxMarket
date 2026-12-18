import type { Firestore } from 'firebase-admin/firestore';
import { getTownCoords } from '../src/lib/bookingEligibility.ts';

/**
 * Texts that bring hosts and cleaners together fast.
 *
 * - A new open job texts nearby cleaners who are ready to work (ID approved,
 *   payouts set up, active) and have texts turned on.
 * - A host gets a text when someone applies, and when a cleaner books their
 *   fixed-price clean.
 *
 * Messages carry town-level facts only: never a street, door code or note.
 * Every call is fire-and-forget: an alert failure must never fail a booking.
 */

export const NEW_JOB_ALERT_RADIUS_MILES = 25;
export const NEW_JOB_ALERT_MAX_CLEANERS = 15;
/** Jobs further out than this don't text anyone; cleaners see them on the board. */
export const NEW_JOB_ALERT_MAX_DAYS_AHEAD = 30;
const SMS_MAX = 280;

export interface JobForNearbyAlert {
  hostId: string;
  town: string;
  scheduledDate: string;
  timeWindow: string;
  beds?: number;
  cleanType?: string;
  postedPrice: number;
  platformFeePct?: number;
  allowBids?: boolean;
  status?: string;
  bookingType?: string;
}

export interface CleanerForNearbyAlert {
  uid: string;
  homeTown: string;
  serviceTowns: string[];
  serviceRadiusMiles?: number | null;
  idVerified?: boolean;
  marketplaceActive?: boolean;
  payoutsReady?: boolean;
}

function sameTown(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const north = (b.lat - a.lat) * 69.0;
  const east = (b.lng - a.lng) * 69.0 * Math.cos((a.lat * Math.PI) / 180);
  return Math.sqrt(north * north + east * east);
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.NaN;
  return Math.round((b - a) / 86400000);
}

/** What the cleaner takes home after the LINX fee. */
export function cleanerPayFor(job: Pick<JobForNearbyAlert, 'postedPrice' | 'platformFeePct'>): number {
  const fee = Number.isFinite(job.platformFeePct) ? Number(job.platformFeePct) : 0;
  return Math.max(0, Math.round((job.postedPrice || 0) * (1 - fee / 100)));
}

/**
 * Which cleaners hear about a new job: ready to work, covering the town, not the
 * host, nearest first, capped. Pure, for tests.
 */
export function pickCleanersForNewJob(
  job: JobForNearbyAlert,
  cleaners: CleanerForNearbyAlert[],
  today: string
): string[] {
  if (job.status && job.status !== 'open') return [];
  if (job.bookingType && job.bookingType !== 'open_job') return [];
  const ahead = daysBetween(today, job.scheduledDate);
  if (!Number.isFinite(ahead) || ahead < 0 || ahead > NEW_JOB_ALERT_MAX_DAYS_AHEAD) return [];
  const center = getTownCoords(job.town);
  const scored: Array<{ uid: string; miles: number }> = [];
  for (const c of cleaners) {
    if (!c.uid || c.uid === job.hostId) continue;
    if (c.idVerified !== true || c.marketplaceActive === false || c.payoutsReady !== true) continue;
    const listsTown = c.serviceTowns.some((t) => sameTown(t, job.town)) || sameTown(c.homeTown || '', job.town);
    let miles = listsTown ? 0 : Number.POSITIVE_INFINITY;
    if (!listsTown && center) {
      const home = getTownCoords(c.homeTown || '');
      if (home) {
        const d = milesBetween(center, home);
        const radius =
          c.serviceRadiusMiles && c.serviceRadiusMiles > 0
            ? Math.min(c.serviceRadiusMiles, NEW_JOB_ALERT_RADIUS_MILES)
            : NEW_JOB_ALERT_RADIUS_MILES;
        if (d <= radius) miles = d;
      }
    }
    if (Number.isFinite(miles)) scored.push({ uid: c.uid, miles });
  }
  scored.sort((a, b) => a.miles - b.miles);
  return scored.slice(0, NEW_JOB_ALERT_MAX_CLEANERS).map((s) => s.uid);
}

function clip(value: string | undefined, max: number): string {
  const text = (value || '').trim().replace(/\s+/g, ' ');
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function cap(text: string): string {
  return text.length > SMS_MAX ? `${text.slice(0, SMS_MAX - 1)}…` : text;
}

/** The text a nearby cleaner gets. Town only, never the street. Pure, for tests. */
export function buildNewJobNearbyMessage(job: JobForNearbyAlert): { subject: string; smsBody: string } {
  const size = job.beds && job.beds > 0 ? `${job.beds} bed` : 'Clean';
  const when = [clip(job.scheduledDate, 12), clip(job.timeWindow, 20)].filter(Boolean).join(', ');
  const pay = cleanerPayFor(job);
  const payText = pay > 0 ? ` · you earn $${pay}` : '';
  const action = job.allowBids === false ? 'Book it in LINX.' : 'Apply in LINX.';
  const smsBody = cap(`LINX: New clean near you. ${size} in ${clip(job.town, 28)} (${when}${payText}). ${action}`);
  return { subject: `New clean in ${job.town}`, smsBody };
}

export type HostAlertKind = 'applied' | 'booked';

/** The text a host gets when a cleaner applies or books. Pure, for tests. */
export function buildHostAlertMessage(
  kind: HostAlertKind,
  job: { propertyName?: string; scheduledDate?: string },
  cleanerName: string,
  applicantCount = 1
): { subject: string; smsBody: string; emailBody: string } {
  const place = clip(job.propertyName, 30) || 'your place';
  const date = clip(job.scheduledDate, 12);
  const who = clip(cleanerName, 24) || 'A cleaner';
  if (kind === 'booked') {
    const body = `LINX: ${who} booked your ${date} clean at ${place}. You're all set.`;
    return { subject: `Booked: ${place}`, smsBody: cap(body), emailBody: body };
  }
  const more = applicantCount > 1 ? ` ${applicantCount} have applied so far.` : '';
  const body = `LINX: ${who} applied to clean ${place} on ${date}.${more} Open LINX to hire.`;
  return { subject: `New applicant: ${place}`, smsBody: cap(body), emailBody: body };
}

async function dispatch(
  db: Firestore,
  params: { recipientUid: string; subject: string; smsBody: string; emailBody: string; channels?: 'all' | 'sms' }
): Promise<void> {
  const { dispatchLiveLifecycleNotification } = await import('./notificationDeliveryService.ts');
  await dispatchLiveLifecycleNotification({ db, event: 'new_work', ...params });
}

/** Texts ready cleaners near a newly posted open job. Never throws. */
export async function alertNearbyCleanersOfNewJob(db: Firestore, jobId: string, today: string): Promise<number> {
  try {
    const snap = await db.collection('jobs').doc(jobId).get();
    if (!snap.exists) return 0;
    const x = snap.data() || {};
    const job: JobForNearbyAlert = {
      hostId: String(x.hostId || ''),
      town: String(x.town || ''),
      scheduledDate: String(x.scheduledDate || ''),
      timeWindow: String(x.timeWindow || ''),
      beds: Number(x.beds) || 0,
      cleanType: String(x.cleanType || ''),
      postedPrice: Number(x.postedPrice) || 0,
      platformFeePct: Number(x.platformFeePct) || 0,
      allowBids: x.allowBids !== false,
      status: String(x.status || ''),
      bookingType: String(x.bookingType || ''),
    };
    const cleanersSnap = await db
      .collection('cleanerProfiles')
      .where('idVerified', '==', true)
      .limit(400)
      .get();
    const cleaners: CleanerForNearbyAlert[] = cleanersSnap.docs.map((d) => {
      const c = d.data();
      return {
        uid: d.id,
        homeTown: String(c.homeTown || ''),
        serviceTowns: Array.isArray(c.serviceTowns) ? c.serviceTowns.map(String) : [],
        serviceRadiusMiles: Number.isFinite(Number(c.serviceRadiusMiles)) ? Number(c.serviceRadiusMiles) : null,
        idVerified: c.idVerified === true,
        marketplaceActive: c.marketplaceActive !== false,
        payoutsReady: c.payoutsReady === true,
      };
    });
    const recipients = pickCleanersForNewJob(job, cleaners, today);
    if (recipients.length === 0) return 0;
    const { subject, smsBody } = buildNewJobNearbyMessage(job);
    await Promise.allSettled(
      recipients.map((uid) => dispatch(db, { recipientUid: uid, subject, smsBody, emailBody: smsBody, channels: 'sms' }))
    );
    return recipients.length;
  } catch {
    return 0;
  }
}

/** Texts the host that someone applied or booked. Never throws. */
export async function alertHostAboutCleaner(
  db: Firestore,
  params: { jobId: string; kind: HostAlertKind; cleanerName: string }
): Promise<void> {
  try {
    const snap = await db.collection('jobs').doc(params.jobId).get();
    if (!snap.exists) return;
    const x = snap.data() || {};
    const hostId = String(x.hostId || '');
    if (!hostId) return;
    let count = 1;
    if (params.kind === 'applied') {
      const bids = await db.collection('jobs').doc(params.jobId).collection('bids').where('status', '==', 'pending').limit(50).get();
      count = Math.max(1, bids.size);
    }
    const msg = buildHostAlertMessage(
      params.kind,
      { propertyName: String(x.propertyName || ''), scheduledDate: String(x.scheduledDate || '') },
      params.cleanerName,
      count
    );
    await dispatch(db, { recipientUid: hostId, ...msg });
  } catch {
    // Best effort; the in-app notification is still there.
  }
}

/** Fire-and-forget wrappers, so a route never waits on Twilio or Resend. */
export function queueNearbyCleanerAlerts(getDb: () => Firestore, jobId: string, today: string): void {
  let db: Firestore;
  try {
    db = getDb();
  } catch {
    return;
  }
  void alertNearbyCleanersOfNewJob(db, jobId, today);
}

export function queueHostAlert(
  getDb: () => Firestore,
  params: { jobId: string; kind: HostAlertKind; cleanerName: string }
): void {
  let db: Firestore;
  try {
    db = getDb();
  } catch {
    return;
  }
  void alertHostAboutCleaner(db, params);
}
