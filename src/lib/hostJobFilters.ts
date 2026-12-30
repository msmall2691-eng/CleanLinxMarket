import type { JobStatus } from '../types/linx';

export type HostStatusFilter = 'active' | 'done' | 'all';

/**
 * Host "Scheduled cleans" tabs. Each tab shows what its label says:
 * - Active: still in play, including a finished clean that is waiting to be paid.
 * - Done: the clean is finished, paid or not yet paid.
 * - All: everything.
 */
export const HOST_STATUS_FILTER_TABS: { key: HostStatusFilter; label: string }[] = [
  { key: 'active', label: 'Active' },
  { key: 'done', label: 'Done' },
  { key: 'all', label: 'All' },
];

const CLOSED_STATUSES: JobStatus[] = ['paid', 'cancelled', 'expired'];
const DONE_STATUSES: JobStatus[] = ['completed', 'paid'];

export function matchesHostStatusFilter(status: JobStatus, filter: string): boolean {
  if (filter === 'active') return !CLOSED_STATUSES.includes(status);
  if (filter === 'done') return DONE_STATUSES.includes(status);
  return true;
}
