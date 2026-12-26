import { parseTimeWindowStrict } from '../../lib/slotReservation.ts';
import { resolvePropertyTimezone, zonedWallClockToUtcDate } from '../../lib/timezone.ts';
import type { CleanType, Job, JobAccessDetails, JobPhoto } from '../../types/linx.ts';

export const proofStages = ['Before', 'After'] as const;
export type ProofStage = typeof proofStages[number];

export function proofStage(photo: JobPhoto) {
  if (photo.photoRole !== 'completion_proof') return undefined;
  return proofStages.find(stage => photo.roomLabel === stage + ' cleaning');
}

// These are personal reminders, never represented as requirements from the owner.
const scope: Record<CleanType, string> = {
  turnover: 'Reset beds and linens for guests',
  standard: 'Dust and wipe surfaces',
  deep: 'Detail fixtures, edges and trim',
  move_out: 'Check cupboards and closets',
  commercial: 'Wipe desks and shared surfaces',
};

export function visitTasks(job: Job, photos: JobPhoto[]) {
  const tasks = photos.filter(p => (p.photoRole ?? 'focus_area') === 'focus_area' && p.jobId === job.id)
    .map(p => ({
      id: 'area-' + p.id,
      label: [p.roomLabel, p.focusArea].filter(Boolean).join(' · ') || 'Check owner photo',
      photo: p,
    }));
  const suggestions = [
    ['scope', scope[job.cleanType]],
    ['kitchen', job.cleanType === 'commercial' ? 'Clean break areas' : 'Clean kitchen and counters'],
    ...(job.baths ? [['bath', 'Clean bathrooms']] : []),
    ['floors', 'Vacuum and mop floors'],
    ['finish', 'Remove trash and check rooms'],
  ];
  return [...tasks, ...suggestions.map(([id, label]) => ({ id, label, photo: undefined }))];
}

function visitTime(job: Job, edge: 'startMinutes' | 'endMinutes') {
  const minutes = parseTimeWindowStrict(job.timeWindow)?.[edge];
  if (minutes == null) return undefined;
  const zone = resolvePropertyTimezone(job.ianaTimezone, job.stateCode || job.town);
  return zonedWallClockToUtcDate(job.scheduledDate, Math.floor(minutes / 60), minutes % 60, zone)?.getTime();
}

export function nextVisit(current: Job, assigned: Job[], uid: string, now = Date.now()) {
  if (!uid || current.assignedCleanerId !== uid || !['completed', 'paid'].includes(current.status)) return;
  const currentStart = visitTime(current, 'startMinutes');
  let soonest = Infinity;
  let next: Job | undefined;
  for (const job of assigned) {
    if (job.id === current.id || job.assignedCleanerId !== uid || !['hired', 'on_the_way'].includes(job.status)) continue;
    const start = visitTime(job, 'startMinutes');
    if (start == null || start >= soonest || start <= (currentStart ?? -Infinity)) continue;
    if ((visitTime(job, 'endMinutes') ?? 0) <= now) continue;
    next = job;
    soonest = start;
  }
  return next;
}

export function directionsUrl(job: Job, uid: string, access: JobAccessDetails | null) {
  if (!uid || job.assignedCleanerId !== uid || !['hired', 'on_the_way', 'arrived'].includes(job.status) ||
      !access?.streetAddress?.trim() || access.hostId !== job.hostId) return;
  const street = access.streetAddress.trim();
  const zip = street.match(/\s(\d{5}(?:-\d{4})?)$/);
  const town = job.town.trim();
  const state = !town.includes(',') ? job.stateCode : '';
  const destination = [zip ? street.slice(0, zip.index) : street, town, state, zip?.[1]].filter(Boolean).join(', ');
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(destination);
}
