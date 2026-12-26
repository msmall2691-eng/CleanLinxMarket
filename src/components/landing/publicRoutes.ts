import type { Preview } from '../../lib/postPreview';
import { getTodayIsoDateInTimezone, isValidCalendarIsoDate } from '../../lib/timezone.ts';
import type { WorkspacePersona } from '../WorkspaceShell';

export type PublicPage = 'home' | WorkspacePersona | 'pricing';
export type Estimate = Omit<Preview, 'rental'>;

export function pageFromLocation({
  pathname,
  hash,
  search,
}: Pick<Location, 'pathname' | 'hash' | 'search'>): PublicPage {
  switch (pathname.toLowerCase().replace(/\/+$/, '')) {
    case '/hosts':
      return hash === '#rental' || new URLSearchParams(search).get('type') === 'rental'
        ? 'str_host'
        : 'residential';
    case '/cleaners':
      return 'cleaner';
    case '/pricing':
      return 'pricing';
    default:
      return 'home';
  }
}

// Only continue a matching, complete owner estimate. Starting calendar sync,
// choosing cleaner signup, or leaving the estimate must clear a stale handoff.
export function estimateForAuth(
  page: PublicPage,
  role: WorkspacePersona,
  sync: boolean,
  { zip, beds, baths, date }: Estimate,
  today = getTodayIsoDateInTimezone(),
): Preview | null {
  if (sync || page !== role || role === 'cleaner') return null;
  if (!/^\d{5}$/.test(zip) || !isValidCalendarIsoDate(date) || date < today) return null;
  return { zip, beds, baths, date, rental: role === 'str_host' };
}
