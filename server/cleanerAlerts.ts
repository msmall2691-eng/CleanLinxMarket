import type { Firestore } from 'firebase-admin/firestore';

/**
 * Text and email alerts that tell a cleaner new work is waiting for them.
 *
 * In-app notifications already exist for these moments, but a cleaner who is
 * not looking at LINX would miss a request that expires in a few hours. These
 * alerts go out through the same Twilio/Resend dispatcher as the host's
 * on-the-way/arrived/completed texts, respecting the cleaner's opt-in.
 *
 * Every call is fire-and-forget: an alert failure must never fail a booking.
 */
export type CleanerAlertKind =
  | 'instant_booking'
  | 'direct_request'
  | 'offer'
  | 'backup_request';

interface JobForAlert {
  propertyName?: string;
  town?: string;
  scheduledDate?: string;
  timeWindow?: string;
  hostName?: string;
  agreedPrice?: number;
  postedPrice?: number;
  acceptanceExpiresAt?: string;
  invitedCleanerId?: string;
}

function formatWhen(job: JobForAlert): string {
  const date = (job.scheduledDate || '').trim();
  const window = (job.timeWindow || '').trim();
  return [date, window].filter(Boolean).join(', ');
}

function formatPrice(job: JobForAlert, priceOverride?: number): string {
  const amount = Number(priceOverride || job.agreedPrice || job.postedPrice || 0);
  return amount > 0 ? `$${Math.round(amount)}` : '';
}

function formatDeadline(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Builds the subject and body for a cleaner alert. Exported for tests. */
export function buildCleanerAlertMessage(
  kind: CleanerAlertKind,
  job: JobForAlert,
  acceptanceExpiresAt?: string,
  priceOverride?: number
): { subject: string; body: string } {
  const place = [job.propertyName, job.town].filter(Boolean).join(' in ') || 'a property';
  const when = formatWhen(job);
  const price = formatPrice(job, priceOverride);
  const details = [when, price].filter(Boolean).join(' · ');
  const detailText = details ? ` (${details})` : '';
  const deadline = formatDeadline(acceptanceExpiresAt || job.acceptanceExpiresAt);
  const replyBy = deadline ? ` Please accept or pass by ${deadline} ET.` : '';
  const host = (job.hostName || '').trim() || 'A host';

  switch (kind) {
    case 'instant_booking':
      return {
        subject: `New booking: ${job.propertyName || 'cleaning'}`,
        body: `LINX: ${host} booked you to clean ${place}${detailText}. It's on your schedule now. Open LINX for the details.`,
      };
    case 'direct_request':
      return {
        subject: `New cleaning request: ${job.propertyName || 'cleaning'}`,
        body: `LINX: ${host} asked you to clean ${place}${detailText}.${replyBy} Open LINX to respond.`,
      };
    case 'offer':
      return {
        subject: `You got an offer: ${job.propertyName || 'cleaning'}`,
        body: `LINX: ${host} picked you for ${place}${detailText}.${replyBy} Open LINX to accept.`,
      };
    case 'backup_request':
      return {
        subject: `Backup request: ${job.propertyName || 'cleaning'}`,
        body: `LINX: You're a backup cleaner for ${place}${detailText}, and it's your turn.${replyBy} Open LINX to respond.`,
      };
  }
}

/**
 * Reads the job and sends the cleaner an alert. Never throws.
 */
export async function sendCleanerWorkAlert(params: {
  db: Firestore;
  /** Defaults to the job's invited cleaner when left out. */
  cleanerId?: string;
  jobId: string;
  kind: CleanerAlertKind;
  acceptanceExpiresAt?: string;
  /** The amount the cleaner would earn, when it differs from the job's price (an offer on a bid). */
  priceOverride?: number;
}): Promise<void> {
  try {
    if (!params.jobId) return;
    const snap = await params.db.collection('jobs').doc(params.jobId).get();
    if (!snap.exists) return;
    const job = (snap.data() || {}) as JobForAlert;
    const cleanerId = params.cleanerId || job.invitedCleanerId || '';
    if (!cleanerId) return;
    const { subject, body } = buildCleanerAlertMessage(
      params.kind,
      job,
      params.acceptanceExpiresAt,
      params.priceOverride
    );
    // Imported lazily to avoid a module cycle with the admin adapters.
    const { dispatchLiveLifecycleNotification } = await import(
      './notificationDeliveryService.ts'
    );
    await dispatchLiveLifecycleNotification({
      db: params.db,
      recipientUid: cleanerId,
      event: 'new_work',
      subject,
      smsBody: body,
      emailBody: body,
    });
  } catch {
    // Alerts are best effort; the in-app notification is still there.
  }
}

/**
 * Fire-and-forget wrapper so callers never wait on Twilio or Resend.
 * Takes a db getter so a missing admin setup is swallowed too.
 */
export function queueCleanerWorkAlert(
  getDb: () => Firestore,
  params: Omit<Parameters<typeof sendCleanerWorkAlert>[0], 'db'>
): void {
  let db: Firestore;
  try {
    db = getDb();
  } catch {
    return;
  }
  void sendCleanerWorkAlert({ ...params, db });
}
