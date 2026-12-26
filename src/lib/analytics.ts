/**
 * Sign-up funnel counts, kept inside LINX.
 * Sends only the step name and which path was picked. No cookies, no visitor or
 * device IDs, nothing about the person. Skipped when the browser asks not to be
 * tracked (Do Not Track or Global Privacy Control).
 */
export type FunnelEventName = 'landing_view' | 'path_selected' | 'signup_started' | 'signup_completed';
export type FunnelPath = 'residential' | 'str_host' | 'cleaner';

const ENDPOINT = '/api/analytics/event';
let landingViewSent = false;

function trackingDeclined(): boolean {
  if (typeof navigator === 'undefined') return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  const win = window as Window & { doNotTrack?: string };
  return (
    nav.globalPrivacyControl === true ||
    nav.doNotTrack === '1' ||
    nav.doNotTrack === 'yes' ||
    nav.msDoNotTrack === '1' ||
    win.doNotTrack === '1'
  );
}

export type FunnelRoute =
  | 'home'
  | 'hosts'
  | 'cleaners'
  | 'pricing'
  | 'host_workspace'
  | 'cleaner_workspace';

let lastTrackedRoute: string | null = null;

function mapPathnameToRoute(pathname: string): FunnelRoute | null {
  const clean = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (clean === '/') return 'home';
  if (clean === '/hosts') return 'hosts';
  if (clean === '/cleaners') return 'cleaners';
  if (clean === '/pricing') return 'pricing';
  if (clean === '/host' || clean.startsWith('/host/')) return 'host_workspace';
  if (clean === '/cleaner' || clean.startsWith('/cleaner/')) return 'cleaner_workspace';
  return null;
}

export function trackPageView(pathname: string): void {
  try {
    if (typeof window === 'undefined' || trackingDeclined()) return;
    const route = mapPathnameToRoute(pathname);
    if (!route || route === lastTrackedRoute) return;
    lastTrackedRoute = route;
    const body = JSON.stringify({ event: 'page_view', route });
    if (typeof navigator.sendBeacon === 'function') {
      const sent = navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }));
      if (sent) return;
    }
    void fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
      credentials: 'same-origin',
    }).catch(() => undefined);
  } catch {
    // Counting must never get in the way of the page
  }
}

export function trackFunnel(event: FunnelEventName, path?: FunnelPath | null): void {
  try {
    if (typeof window === 'undefined' || trackingDeclined()) return;
    if (event === 'landing_view') {
      if (landingViewSent) return;
      landingViewSent = true;
    }
    const body = JSON.stringify(event === 'landing_view' ? { event } : { event, path: path ?? null });
    if (typeof navigator.sendBeacon === 'function') {
      const sent = navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }));
      if (sent) return;
    }
    void fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
      credentials: 'same-origin',
    }).catch(() => undefined);
  } catch {
    // Counting must never get in the way of the page
  }
}
