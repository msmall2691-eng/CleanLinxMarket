import type { Job, ParsedTurnoverEvent } from '../types/linx';
import { isValidCalendarIsoDate } from '../lib/timezone';

type CalendarJob = Pick<Job, 'propertyId' | 'scheduledDate' | 'externalBookingUid' | 'source' | 'status'>;

// Import is a batch, so a duplicate in this feed is just as important to
// exclude as a turnover that was previously created by the nightly sync.
export function checkoutPreview(
  events: ParsedTurnoverEvent[],
  jobs: CalendarJob[],
  propertyId: string,
  today: string
) {
  const active = jobs.filter(j => j.propertyId === propertyId && j.status !== 'cancelled');
  const scheduled = new Set(active.map(j => j.scheduledDate));
  const booked = new Set(active.map(j => j.externalBookingUid).filter(Boolean));
  const seen = new Set<string>();
  const dates = new Set<string>();
  const rows = [];
  for (const event of events) {
    if (!isValidCalendarIsoDate(event.checkoutDate) || !event.uid || seen.has(event.uid) || dates.has(event.checkoutDate)) continue;
    seen.add(event.uid);
    dates.add(event.checkoutDate);
    const past = event.checkoutDate < today;
    const existing = scheduled.has(event.checkoutDate) || booked.has(event.uid);
    rows.push({ event, past, existing });
  }
  const missing = active.filter(j =>
    j.source === 'airbnb_ical' && (j.status === 'open' || j.status === 'hired') &&
    j.scheduledDate >= today && !dates.has(j.scheduledDate)
  );
  return { rows, missing };
}
