import { computeJobFinancials } from '../../lib/earnings';
import { computeNextOccurrenceDate, parseTimeWindowStrict } from '../../lib/slotReservation';
import { isValidCalendarIsoDate } from '../../lib/timezone';
import { getEffectiveJobPaymentStatus, JOB_STATUS_LABELS, type Job, type Property } from '../../types/linx';

export type Reviewed = Pick<ReadonlyMap<string, unknown>, 'has'>;
export type TileId = 'focus' | 'schedule' | 'expenses';
const defaultOrder: TileId[] = ['focus', 'schedule', 'expenses'];

export function readTileOrder(raw: string | null): TileId[] {
  try {
    const saved = raw && JSON.parse(raw);
    if (
      Array.isArray(saved) &&
      saved.length === defaultOrder.length &&
      defaultOrder.every((id) => saved.includes(id))
    )
      return saved;
  } catch {
    /* A corrupt preference should never prevent the jobs page from loading. */
  }
  return [...defaultOrder];
}

export function moveTile(order: TileId[], id: TileId, to: number): TileId[] {
  if (to < 0 || to >= order.length || order[to] === id) return order;
  const next = order.filter((key) => key !== id);
  next.splice(to, 0, id);
  return next;
}

function start(job: Job) {
  return parseTimeWindowStrict(job.timeWindow || '')?.startMinutes ?? 1440;
}

// Three completed visits establish two consecutive weekly intervals. Suggest
// only the immediate next visit, never a catch-up date or a calendar import.
function weeklySuggestion(history: Job[], properties: Property[], today: string, jobs: Job[]) {
  const manual = new Set(properties.filter((p) => !p.icalConnected).map((p) => p.id));
  // A deliberately canceled future visit is also a reason not to prompt.
  const blocked = new Set(jobs.filter((j) => j.scheduledDate >= today).map((j) => j.propertyId));
  const patterns = new Map<string, Job[]>();
  for (const job of history) {
    if (
      !manual.has(job.propertyId) ||
      blocked.has(job.propertyId) ||
      job.source !== 'manual' ||
      job.externalBookingUid ||
      job.recurringSeriesId ||
      (job.recurrence && job.recurrence !== 'one_time') ||
      !['paid', 'completed'].includes(job.status) ||
      !isValidCalendarIsoDate(job.scheduledDate)
    )
      continue;
    const key = JSON.stringify([job.propertyId, job.cleanType, job.timeWindow]);
    const visits = patterns.get(key) || [];
    visits.push(job);
    patterns.set(key, visits);
  }
  let suggestion: { job: Job; date: string } | null = null;
  const weekAfter = (date: string) => computeNextOccurrenceDate(date, 'weekly');
  for (const visits of patterns.values()) {
    const [last, previous, first] = visits;
    if (
      !first ||
      weekAfter(first.scheduledDate) !== previous.scheduledDate ||
      weekAfter(previous.scheduledDate) !== last.scheduledDate
    )
      continue;
    const date = weekAfter(last.scheduledDate);
    if (date > today && (!suggestion || date < suggestion.date)) suggestion = { job: last, date };
  }
  return suggestion;
}

export function ownerInsights(jobs: Job[], properties: Property[], today: string, reviewed?: Reviewed) {
  const active = jobs.filter((j) => j.status !== 'cancelled' && j.status !== 'expired');
  const history = [...active].sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate));
  const upcoming = active
    .filter((j) => j.scheduledDate >= today && j.status !== 'paid' && j.status !== 'completed')
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || start(a) - start(b));
  const end = computeNextOccurrenceDate(today, 'weekly');
  const week = upcoming.filter((j) => j.scheduledDate < end);
  const live = upcoming.find((j) => j.status === 'arrived' || j.status === 'on_the_way');
  const applicants = upcoming.find((j) => j.status === 'open' && (j.applicantCount || 0) > 0);
  const completed = history.find(
    (j) =>
      j.status === 'completed' &&
      ['unpaid', 'authorized', 'failed'].includes(getEffectiveJobPaymentStatus(j)),
  );
  const review =
    reviewed &&
    history.find(
      (j) => (j.status === 'completed' || j.status === 'paid') && j.assignedCleanerId && !reviewed.has(j.id),
    );
  const action = live
    ? { job: live, label: live.status === 'arrived' ? 'Cleaning now' : 'On the way' }
    : applicants
      ? { job: applicants, label: 'Review applicants' }
      : completed
        ? { job: completed, label: 'Check payment' }
        : upcoming[0]?.scheduledDate === today
          ? { job: upcoming[0], label: JOB_STATUS_LABELS[upcoming[0].status] + ' · Today' }
          : review
            ? { job: review, label: 'Review cleaner' }
            : null;

  // Gross cost and tips match the owner's ledger. Never count a quote,
  // authorization, refund or disputed amount as settled spending.
  const paid = active.filter((j) =>
    ['captured', 'recorded_manual'].includes(getEffectiveJobPaymentStatus(j)),
  );
  const cents = paid.reduce((sum, j) => sum + Math.round(computeJobFinancials(j).hostTotal * 100), 0);
  return {
    next: upcoming[0],
    action,
    suggestion: weeklySuggestion(history, properties, today, jobs),
    weekCount: week.length,
    sites: new Set(week.map((j) => j.propertyId).filter(Boolean)).size,
    feeds: properties.filter((p) => p.propertyType === 'airbnb_str' && p.icalConnected).length,
    paidCount: paid.length,
    spent: cents / 100,
  };
}
