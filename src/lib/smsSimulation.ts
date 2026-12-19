import type { Job } from '../types/linx';

export type SmsTriggerEvent = 'on_the_way' | 'arrived';

export interface SmsPreferences {
  enabled: boolean;
  phoneNumber: string;
  notifyOnTheWay: boolean;
  notifyArrived: boolean;
}

export interface SimulatedSmsNotification {
  id: string;
  jobId: string;
  propertyName: string;
  town: string;
  cleanerName: string;
  recipientName: string;
  recipientPhone: string;
  event: SmsTriggerEvent;
  body: string;
  sentAtLabel: string;
  sentIso: string;
  isPreviewTest?: boolean;
  read: boolean;
}

const STORAGE_KEY = 'linx_homeowner_sms_prefs_v1';

/**
 * The simulated texts (fake number, fake "Delivered" log) are a local preview
 * only. Real users get real Twilio / Resend alerts from the server instead.
 */
export const SMS_SIMULATION_ENABLED: boolean = Boolean(
  (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
);

export const DEFAULT_SMS_PREFS: SmsPreferences = {
  enabled: true,
  phoneNumber: '(207) 555-0148',
  notifyOnTheWay: true,
  notifyArrived: true,
};

export function loadSmsPreferences(): SmsPreferences {
  if (typeof window === 'undefined') return DEFAULT_SMS_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SMS_PREFS;
    const parsed = JSON.parse(raw) as Partial<SmsPreferences>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_SMS_PREFS.enabled,
      phoneNumber:
        typeof parsed.phoneNumber === 'string' && parsed.phoneNumber.trim()
          ? parsed.phoneNumber.trim().slice(0, 32)
          : DEFAULT_SMS_PREFS.phoneNumber,
      notifyOnTheWay:
        typeof parsed.notifyOnTheWay === 'boolean'
          ? parsed.notifyOnTheWay
          : DEFAULT_SMS_PREFS.notifyOnTheWay,
      notifyArrived:
        typeof parsed.notifyArrived === 'boolean'
          ? parsed.notifyArrived
          : DEFAULT_SMS_PREFS.notifyArrived,
    };
  } catch {
    return DEFAULT_SMS_PREFS;
  }
}

export function saveSmsPreferences(prefs: SmsPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
}

export function isSmsEventEnabled(prefs: SmsPreferences, event: SmsTriggerEvent): boolean {
  if (!prefs.enabled) return false;
  return event === 'on_the_way' ? prefs.notifyOnTheWay : prefs.notifyArrived;
}

export function formatSmsEventLabel(event: SmsTriggerEvent): string {
  return event === 'on_the_way' ? 'On My Way' : 'Arrived & Checked In';
}

export function buildSmsMessageBody(
  job: Pick<Job, 'propertyName' | 'town' | 'timeWindow' | 'assignedCleanerName'>,
  event: SmsTriggerEvent,
  timeLabel: string
): string {
  const cleaner = job.assignedCleanerName || 'Your solo cleaner';
  if (event === 'on_the_way') {
    return `Linx: ${cleaner} is on the way to ${job.propertyName} (${job.town}) for your ${job.timeWindow} clean. Est. arrival ~15–20 min. Message them in Linx if guest timing changes.`;
  }
  return `Linx: ${cleaner} arrived and checked in at ${job.propertyName} (${job.town}) at ${timeLabel}. We'll notify you once the clean is finished.`;
}

export function createSimulatedSms(
  job: Job,
  event: SmsTriggerEvent,
  prefs: SmsPreferences,
  options?: { isPreviewTest?: boolean; timestampLabel?: string }
): SimulatedSmsNotification {
  const now = new Date();
  const timeLabel =
    options?.timestampLabel ||
    now.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });

  return {
    id: `sms_${job.id}_${event}_${Date.now().toString(36)}`,
    jobId: job.id,
    propertyName: job.propertyName,
    town: job.town,
    cleanerName: job.assignedCleanerName || 'Your solo cleaner',
    recipientName: job.hostName || 'Homeowner',
    recipientPhone: prefs.phoneNumber || DEFAULT_SMS_PREFS.phoneNumber,
    event,
    body: buildSmsMessageBody(job, event, timeLabel),
    sentAtLabel: timeLabel,
    sentIso: now.toISOString(),
    isPreviewTest: options?.isPreviewTest,
    read: false,
  };
}

/**
 * Generates baseline historical SMS delivery entries from already-stamped completed/paid jobs
 * so homeowners can inspect past arrival notifications immediately.
 */
export function buildInitialSmsHistoryFromJobs(
  jobs: Job[],
  prefs: SmsPreferences
): SimulatedSmsNotification[] {
  const items: SimulatedSmsNotification[] = [];
  const relevant = jobs
    .filter((j) => (j.onTheWayAt || j.arrivedAt) && j.assignedCleanerName)
    .slice(0, 3);

  for (const job of relevant) {
    if (job.arrivedAt) {
      const timeOnly = job.arrivedAt.split(' ').slice(1).join(' ') || job.arrivedAt;
      items.push({
        id: `sms_hist_${job.id}_arrived`,
        jobId: job.id,
        propertyName: job.propertyName,
        town: job.town,
        cleanerName: job.assignedCleanerName,
        recipientName: job.hostName || 'Homeowner',
        recipientPhone: prefs.phoneNumber,
        event: 'arrived',
        body: buildSmsMessageBody(job, 'arrived', timeOnly),
        sentAtLabel: job.arrivedAt,
        sentIso: job.scheduledDate,
        read: true,
      });
    }
    if (job.onTheWayAt) {
      const timeOnly = job.onTheWayAt.split(' ').slice(1).join(' ') || job.onTheWayAt;
      items.push({
        id: `sms_hist_${job.id}_on_the_way`,
        jobId: job.id,
        propertyName: job.propertyName,
        town: job.town,
        cleanerName: job.assignedCleanerName,
        recipientName: job.hostName || 'Homeowner',
        recipientPhone: prefs.phoneNumber,
        event: 'on_the_way',
        body: buildSmsMessageBody(job, 'on_the_way', timeOnly),
        sentAtLabel: job.onTheWayAt,
        sentIso: job.scheduledDate,
        read: true,
      });
    }
  }

  return items;
}
