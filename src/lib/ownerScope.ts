import type { HostType, Job, Property } from '../types/linx.ts';

// Property identity wins over the requested service (e.g. deep cleans at rentals).
// Jobs without a surviving property use the original service and import source.
export function ownerScope(uid: string, type: HostType, records: Property[], listings: Job[], draft?: string | null) {
  const rentals = type === 'str_host';
  const owned = records.filter(p => p.hostId === uid);
  const modes = new Map(owned.map(p => [p.id, p.propertyType === 'airbnb_str']));
  const properties = owned.filter(p => modes.get(p.id) === rentals);
  const matches = (job: Pick<Job,'propertyId'|'cleanType'|'source'>) =>
    (modes.get(job.propertyId) ?? (job.cleanType === 'turnover' || job.source === 'airbnb_ical')) === rentals;
  const jobs = listings.filter(j => j.hostId === uid && matches(j));
  let visibleDraft = false;
  if (draft) {
    try { visibleDraft = matches(JSON.parse(draft)); } catch { /* Ignore malformed legacy drafts. */ }
  }
  return {properties, jobs, visibleDraft};
}
