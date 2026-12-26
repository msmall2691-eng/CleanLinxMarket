import React, { useEffect, useRef, useState, Suspense, type MouseEvent } from 'react';
import {
  ArrowRight,
  CalendarSync,
  Check,
  CreditCard,
  LayoutGrid,
  MessageCircle,
  MessageSquareText,
  Home,
  Menu,
  Sparkles,
  X,
} from 'lucide-react';
import { PHOTOS } from '../data/assets';
import { AudiencePage } from './landing/AudiencePage';
import { LiveNumbersRow } from './landing/LiveNumbersRow';
import {
  CardPayoutIcon,
  DoorKeyIcon,
  IdShieldIcon,
  TownPinIcon,
} from './landing/LinxIcons';
import {
  FIELD_LIMITS,
  isCleanerAccountRole,
  type LegalDocumentKey,
  type UserRole,
} from '../types/linx';
import { LegalDocumentsModal } from './LegalDocumentsModal';
import { ThemeCustomizer } from './ThemeCustomizer';
import type { WorkspaceLaunchAction, WorkspacePersona } from './WorkspaceShell';
import type { AuthModalMode } from './AuthModal';
import type { AuthErrorFeedback } from '../lib/authErrors';
import { useStaggerReveal } from '../hooks/useScrollReveal';
import { LinxMark } from './brand/LinxMark';

const NearbyLook = React.lazy(() => import('./landing/NearbyLook').then(m => ({ default: m.NearbyLook })));
const SocialProof = React.lazy(() => import('./landing/SocialProof').then(m => ({ default: m.SocialProof })));
const QuickQuote = React.lazy(() => import('./landing/QuickQuote').then(m => ({ default: m.QuickQuote })));
const FaqSection = React.lazy(() => import('./landing/FaqSection').then(m => ({ default: m.FaqSection })));

type Audience = 'host' | 'cleaner';

// The public site has four pages. There is no router, so each one is a plain
// path that the server already sends to the app (see the catch-all in server.ts).
type LandingPage = 'home' | 'hosts' | 'cleaners' | 'pricing';

const PAGE_PATHS: Record<LandingPage, string> = {
  home: '/',
  hosts: '/hosts',
  cleaners: '/cleaners',
  pricing: '/pricing',
};

function pageFromPath(pathname: string): LandingPage {
  const path = pathname.replace(/\/+$/, '').toLowerCase();
  if (path === '/hosts') return 'hosts';
  if (path === '/cleaners') return 'cleaners';
  if (path === '/pricing') return 'pricing';
  return 'home';
}

const PAGE_TITLES: Record<LandingPage, string> = {
  home: 'LINX · Cleaning, connected',
  hosts: 'LINX for hosts & homeowners',
  cleaners: 'LINX for cleaners',
  pricing: 'LINX pricing',
};

const PAGE_DESCRIPTIONS: Record<LandingPage, string> = {
  home: 'LINX connects New England hosts and homeowners with ID-verified cleaners. Payments through Stripe, no hidden fees.',
  hosts: 'Find reliable, ID-verified cleaners for your rental or home. Post a job, compare rates, and book — all through LINX.',
  cleaners: 'Join LINX to find cleaning jobs near you. Set your own rates, get paid through Stripe, and build your client base.',
  pricing: 'Transparent pricing for hosts and cleaners. Pay per booking or choose an optional monthly plan — no hidden fees.',
};

// Each claim here is backed by the app: ID approval is enforced before booking
// (bookingEligibility + marketplaceService), payments run on Stripe Checkout and
// Connect, and the access doc (address, door code) is readable only once hired.
const TRUST_POINTS = [
  { icon: IdShieldIcon, title: 'ID checked before booking', detail: 'Cleaners need an approved government ID' },
  { icon: CardPayoutIcon, title: 'Payments through Stripe', detail: 'Card checkout and cleaner payouts' },
  { icon: DoorKeyIcon, title: 'Door codes stay private', detail: 'Shared only with the cleaner you hire' },
  { icon: TownPinIcon, title: 'Across New England', detail: 'See who cleans near you' },
] as const;

// Home page feature tiles. Each one is a working part of the app today.
const FEATURE_TILES = [
  { icon: LayoutGrid, title: 'Ready board', line: 'Every place and its clean, at a glance.', pill: 'Airbnb calendar' },
  { icon: CalendarSync, title: 'Calendar sync', line: 'Airbnb checkouts and Google Calendar events turn into cleans. Homeowners: schedule recurring cleans from your calendar.', pill: 'Google Calendar' },
  { icon: MessageSquareText, title: 'Text alerts', line: 'On the way, arrived, done. Sent to your phone.', pill: 'SMS alerts' },
  { icon: CreditCard, title: 'Paid in the app', line: 'Card checkout and cleaner payouts with Stripe.', pill: 'Stripe payments' },
] as const;

interface LandingOverviewProps {
  isSignedIn: boolean;
  userDisplayName: string | null;
  userRole: UserRole | null;
  signingIn: boolean;
  authError: string | null;
  authErrorDetails?: AuthErrorFeedback | null;
  onClearAuthError?: () => void;
  onOpenPersona: (persona: WorkspacePersona, action?: WorkspaceLaunchAction) => void;
  onOpenAuthModal: (mode: AuthModalMode, role?: WorkspacePersona, sync?: boolean) => void;
}

const HOST_ROWS = [
  { name: 'Harbor Loft', tag: 'Turnover', date: 'Dec 22', status: 'Claimed', accent: true },
  { name: 'Oak Lane', tag: 'Home clean', date: 'Dec 23', status: 'Open', accent: false },
  { name: 'Pine Cottage', tag: 'Turnover', date: 'Dec 24', status: 'Backup queued', accent: true },
  { name: 'Elm Street', tag: 'Home clean', date: 'Dec 26', status: 'Open', accent: false },
];
const CLEANER_ROWS = [
  { name: 'Harbor Loft', tag: 'Turnover', date: 'Dec 22', status: '$135 take-home', accent: true },
  { name: 'Oak Lane', tag: 'Home clean', date: 'Dec 23', status: '$90 take-home', accent: false },
  { name: 'Pine Cottage', tag: 'Turnover', date: 'Dec 24', status: 'Payout Dec 26', accent: true },
  { name: 'Elm Street', tag: 'Home clean', date: 'Dec 26', status: 'Claim it', accent: false },
];

function WorkspacePreview({ onAskLinx }: { onAskLinx: () => void }) {
  const [role, setRole] = useState<'host' | 'cleaner'>('host');
  const rows = role === 'host' ? HOST_ROWS : CLEANER_ROWS;
  return (
    <section aria-label="Your workspace" className="max-w-[860px] mx-auto px-6 py-6">
      <div className="rounded-3xl bg-glass backdrop-blur-2xl border border-amber-200/50 dark:border-white/10 shadow-[0_30px_60px_-36px_rgba(15,23,32,0.4)] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-line">
          <h2 className="font-display text-base font-bold text-ink">Your LINX workspace</h2>
          <div className="inline-flex rounded-full bg-surface-muted p-0.5 text-xs font-semibold">
            {(['host', 'cleaner'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRole(r)}
                aria-pressed={role === r}
                className={`px-3 py-1 rounded-full transition-colors cursor-pointer ${role === r ? 'bg-surface-solid text-ink shadow-2xs' : 'text-ink-muted hover:text-ink'}`}
              >
                {r === 'host' ? 'Owner / Host' : 'Cleaner'}
              </button>
            ))}
          </div>
        </div>
        <div className="hidden sm:flex items-center justify-between px-5 py-2 text-xs font-semibold uppercase tracking-wider text-ink-muted border-b border-line-soft">
          <span>Property</span>
          <div className="flex items-center gap-4">
            <span className="w-16 text-right">Date</span>
            <span className="w-28 text-right">{role === 'host' ? 'Status' : 'Payout'}</span>
          </div>
        </div>
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li key={row.name} className="flex items-center justify-between px-5 py-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-semibold text-sm text-ink truncate">{row.name}</span>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  row.accent ? 'bg-accent-soft text-accent' : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                }`}>
                  {row.tag}
                </span>
              </div>
              <div className="flex items-center gap-4 text-sm">
                <span className="text-ink-secondary hidden sm:inline w-16 text-right">{row.date}</span>
                <span className={`font-semibold w-28 text-right ${
                  row.status === 'Claimed' || row.status.includes('take-home')
                    ? 'text-green-600 dark:text-green-400'
                    : row.status === 'Claim it'
                      ? 'text-accent'
                      : row.status === 'Open'
                        ? 'text-amber-700 dark:text-amber-300'
                        : row.status === 'Backup queued'
                          ? 'text-slate-600 dark:text-slate-300'
                          : 'text-ink-secondary'
                }`}>
                  {row.status}
                </span>
              </div>
            </li>
          ))}
        </ul>
        <div className="px-5 py-3 border-t border-line flex items-center gap-2">
          <button type="button" onClick={onAskLinx} className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-accent-soft text-accent text-sm font-semibold hover:bg-accent-soft/60 transition-colors cursor-pointer">
            <MessageCircle className="w-4 h-4" />
            {role === 'host' ? 'Find me a backup cleaner' : 'View open jobs near me'}
          </button>
        </div>
      </div>
    </section>
  );
}

export function LandingOverview({
  isSignedIn,
  userDisplayName,
  userRole,
  signingIn,
  authError,
  authErrorDetails,
  onClearAuthError,
  onOpenPersona,
  onOpenAuthModal,
}: LandingOverviewProps) {
  const [legalModalTab, setLegalModalTab] = useState<LegalDocumentKey | null>(null);
  const defaultSignedInPersona: WorkspacePersona =
    isCleanerAccountRole(userRole) ? 'cleaner' : 'residential';
  const cleanerKeepPct = 100 - FIELD_LIMITS.flatCleanerFeePct;

  const pricing = useStaggerReveal(3, 0);

  // After the pricing cards have faded in, drop their stagger delay so hover feels instant.
  const [pricingSettled, setPricingSettled] = useState(false);
  useEffect(() => {
    if (!pricing.isVisible) return;
    const t = window.setTimeout(() => setPricingSettled(true), 1200);
    return () => window.clearTimeout(t);
  }, [pricing.isVisible]);

  // Which of the four public pages is showing, kept in step with the address bar.
  const [page, setPage] = useState<LandingPage>(() =>
    typeof window === 'undefined' ? 'home' : pageFromPath(window.location.pathname)
  );
  useEffect(() => {
    const onPop = () => setPage(pageFromPath(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    document.title = PAGE_TITLES[page];
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', PAGE_DESCRIPTIONS[page]);
  }, [page]);
  const goTo = (next: LandingPage, anchor?: string) => {
    setMobileMenuOpen(false);
    const url = PAGE_PATHS[next] + (anchor ? `#${anchor}` : '');
    if (window.location.pathname + window.location.hash !== url) {
      window.history.pushState(null, '', url);
    }
    setPage(next);
    window.requestAnimationFrame(() => {
      const target = anchor ? document.getElementById(anchor) : null;
      if (target) target.scrollIntoView({ block: 'start' });
      else window.scrollTo({ top: 0 });
    });
  };
  const pageLink = (next: LandingPage, anchor?: string) => ({
    href: PAGE_PATHS[next] + (anchor ? `#${anchor}` : ''),
    onClick: (e: MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      goTo(next, anchor);
    },
  });

  // The pricing page shows the host and cleaner plans side by side.
  const [pricingAudience, setPricingAudience] = useState<'all' | 'host' | 'cleaner'>('all');
  const [homePassMode, setHomePassMode] = useState<'per_booking' | 'home_pass'>('per_booking');
  const showHost = pricingAudience !== 'cleaner';
  const showCleaner = pricingAudience !== 'host';

  // Shrink the sticky header once the page has scrolled a little.
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Phones: once the hero button scrolls away, keep one Get started button in reach.
  const heroCtaRef = useRef<HTMLDivElement>(null);
  const [showPhoneBar, setShowPhoneBar] = useState(false);
  useEffect(() => {
    const node = heroCtaRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => setShowPhoneBar(!entry.isIntersecting && entry.boundingClientRect.top < 0),
      { threshold: 0 }
    );
    io.observe(node);
    return () => io.disconnect();
  }, []);

  const startAs = (audience: Audience) => {
    if (audience === 'cleaner') {
      if (isSignedIn) onOpenPersona('cleaner');
      else onOpenAuthModal('signup', 'cleaner');
    } else if (isSignedIn) {
      onOpenPersona('residential', 'post_job');
    } else {
      onOpenAuthModal('signup', 'residential');
    }
  };

  return (
    <div className="landing-glass min-h-screen text-ink bg-canvas overflow-x-clip">
      <a href="#main" className="skip-link">
        Skip to main content
      </a>
      {/* Clean 3-Zone Top Navigation */}
      <header
        className={`landing-header sticky top-0 z-30 bg-glass backdrop-blur-2xl border-b ${
          scrolled
            ? 'border-line shadow-[0_8px_24px_-18px_rgba(15,23,42,0.45)]'
            : 'border-line-soft'
        }`}
      >
        <div
          className={`landing-header-inner relative max-w-[1160px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-6 ${
            scrolled ? 'h-14' : 'h-16'
          }`}
        >
          <a
            {...pageLink('home')}
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <LinxMark
              className={`shadow-xs rounded-xl transition-[width,height] duration-200 motion-reduce:transition-none ${
                scrolled ? 'w-8 h-8' : 'w-9 h-9'
              }`}
            />
            <span className="linx-wordmark text-xl font-semibold text-ink">
              LINX
            </span>
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-8 text-sm font-medium text-ink-secondary"
          >
            {([
              ['hosts', 'For hosts'],
              ['cleaners', 'For cleaners'],
              ['pricing', 'Pricing'],
            ] as const).map(([target, label]) => (
              <a
                key={target}
                {...pageLink(target)}
                aria-current={page === target ? 'page' : undefined}
                className={`transition-colors whitespace-nowrap shrink-0 ${
                  page === target ? 'text-ink' : 'hover:text-ink'
                }`}
              >
                {label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {isSignedIn ? (
              <button
                type="button"
                onClick={() => onOpenPersona(defaultSignedInPersona)}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Open App</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => onOpenAuthModal('signin')}
                  className="inline-flex items-center min-h-10 px-3.5 sm:px-5 py-2 text-xs font-semibold text-ink bg-surface-solid hover:bg-surface-subtle border border-line rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => onOpenAuthModal('signup', 'residential')}
                  className="inline-flex items-center min-h-10 px-3.5 sm:px-5 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full active:scale-[0.98] disabled:opacity-60 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Get started
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="landing-mobile-menu"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-full text-ink hover:bg-surface-subtle transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
            </button>
          </div>

          {mobileMenuOpen && (
            <nav
              id="landing-mobile-menu"
              aria-label="Menu"
              className="md:hidden absolute left-4 right-4 top-full mt-2 rounded-3xl glass-panel p-2 shadow-[0_24px_48px_-24px_rgba(15,23,42,0.45)] flex flex-col text-base font-medium text-ink"
            >
              {([
                ['home', 'Home'],
                ['hosts', 'For hosts'],
                ['cleaners', 'For cleaners'],
                ['pricing', 'Pricing'],
              ] as const).map(([target, label]) => (
                <a
                  key={target}
                  {...pageLink(target)}
                  aria-current={page === target ? 'page' : undefined}
                  className="px-4 py-3 rounded-2xl hover:bg-surface-subtle"
                >
                  {label}
                </a>
              ))}
            </nav>
          )}
        </div>
      </header>

      {(authErrorDetails || authError) && (
        <div className="max-w-[1160px] mx-auto px-6 pt-4">
          <div
            role="alert"
            className={`glass-panel rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm ${
              authErrorDetails?.category === 'rate_limit' || authErrorDetails?.severity === 'warning'
                ? 'border-amber-300/80 dark:border-amber-700/60 text-amber-800 dark:text-amber-200'
                : 'border-red-300/80 dark:border-red-800/60 text-red-700 dark:text-red-300'
            }`}
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">
                  {authErrorDetails?.title || 'Authentication Alert'}
                </span>
                {authErrorDetails?.code && (
                  <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
                    {authErrorDetails.code}
                  </span>
                )}
              </div>
              <p className="text-xs opacity-90">
                {authErrorDetails?.message || authError}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenAuthModal('signin')}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cta text-cta-ink hover:bg-cta-hover transition-colors cursor-pointer"
              >
                View Details
              </button>
              {onClearAuthError && authErrorDetails?.category !== 'rate_limit' && (
                <button
                  type="button"
                  onClick={onClearAuthError}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium opacity-75 hover:opacity-100 cursor-pointer"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <main id="main" tabIndex={-1} className="focus:outline-none">
      {page === 'home' && (
        <>
          {/* Hero: centered, value-first — no fake demo */}
          <section id="top" className="relative scroll-mt-20 overflow-x-clip">
            {/* Animated gradient mesh */}
            <div className="hero-mesh-bg absolute inset-0 motion-reduce:hidden" aria-hidden="true" />
            {/* Cottage background image */}
            <div
              className="hero-bg-image motion-reduce:hidden"
              style={{ backgroundImage: `url(${PHOTOS.heroCottage.src})` }}
              aria-hidden="true"
            />
            {/* Floating orbs */}
            <div className="hero-orb hero-orb-1 -top-32 -left-24 motion-reduce:hidden" aria-hidden="true" />
            <div className="hero-orb hero-orb-2 top-20 -right-16 motion-reduce:hidden" aria-hidden="true" />

            <div className="relative z-10 max-w-[860px] mx-auto px-6 pt-16 pb-10 sm:pt-24 sm:pb-14 text-center">
              <p className="hero-word inline-flex items-center gap-2 rounded-full bg-accent-soft/60 backdrop-blur-sm px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-accent mb-6 w-fit mx-auto" style={{ animationDelay: '0.1s' }}>
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                New England&apos;s cleaning marketplace
              </p>

              <h1 className="linx-hero-title text-hero leading-[1] font-extrabold text-ink">
                <span className="hero-word inline-block" style={{ animationDelay: '0.15s' }}>Every clean,</span>
                <br />
                <span className="hero-word inline-block linx-grad-text" style={{ animationDelay: '0.4s' }}>matched locally.</span>
              </h1>

              <p className="hero-word mt-5 text-lg sm:text-xl text-ink-secondary leading-relaxed max-w-[36rem] mx-auto" style={{ animationDelay: '0.55s' }}>
                Airbnb hosts, homeowners, and ID-verified cleaners in one place. Post a turnover or a home clean, hire a pro, message and pay — all in the app.
              </p>

              <div ref={heroCtaRef} className="hero-word flex flex-wrap items-center justify-center gap-3 mt-8" style={{ animationDelay: '0.65s' }}>
                <button
                  type="button"
                  onClick={() => startAs('host')}
                  className="inline-flex items-center gap-2.5 px-7 py-4 text-base font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full linx-cta-glow active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                >
                  Post a clean
                </button>
                <button
                  type="button"
                  onClick={() => startAs('cleaner')}
                  className="inline-flex items-center gap-2.5 px-7 py-4 text-base font-semibold text-ink bg-glass backdrop-blur-xl hover:bg-surface-subtle border border-line rounded-full shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
                >
                  Find cleaning jobs
                </button>
              </div>

              <button type="button" className="mt-4 inline-flex flex-wrap justify-center gap-x-2 rounded-2xl border border-accent-line bg-accent-soft px-4 py-3 text-sm text-ink"
                onClick={() => isSignedIn ? onOpenPersona('str_host','ical_sync') : onOpenAuthModal('signup','str_host',true)}>
                <strong>Sync Airbnb or Vrbo with iCal →</strong>
                <span>Automatically post a cleaning for every checkout.</span>
              </button>
              {isSignedIn && (
                <p className="mt-3 text-xs text-ink-muted">
                  Signed in as{' '}
                  <strong className="font-semibold text-ink">{userDisplayName || 'Member'}</strong>
                </p>
              )}

              <ul className="flex flex-wrap justify-center gap-x-5 gap-y-2 mt-8 text-sm font-medium text-ink-secondary">
                {TRUST_POINTS.slice(0, 3).map((point) => (
                  <li key={point.title} className="inline-flex items-center gap-2">
                    <span className="grid place-items-center w-6 h-6 rounded-full bg-accent-soft">
                      <point.icon className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                    </span>
                    {point.title}
                  </li>
                ))}
              </ul>
            </div>

            {/* How it works – one connected handoff, not two walls */}
            <div className="relative z-10 max-w-[900px] mx-auto px-6 pb-10">
              <div className="rounded-3xl bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 p-6 sm:p-8">
                <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-ink text-center mb-8">One loop, three steps</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-4 relative">
                  {/* Connecting line (desktop) */}
                  <div className="hidden sm:block absolute top-8 left-[16.7%] right-[16.7%] h-px bg-line-strong" aria-hidden="true" />
                  {[
                    {
                      num: 1,
                      title: 'Post',
                      detail: 'Checkout sync or home clean request — date, town, your rate.',
                    },
                    {
                      num: 2,
                      title: 'Match',
                      detail: 'A local cleaner claims it with upfront pay. Backup queue if needed.',
                    },
                    {
                      num: 3,
                      title: 'Finish',
                      detail: `Door code unlocks after hire. Stripe pays out — cleaners keep ${cleanerKeepPct}%.`,
                    },
                  ].map((step) => (
                    <div key={step.num} className="relative text-center space-y-3">
                      <span className="relative z-10 inline-grid place-items-center w-10 h-10 rounded-full bg-accent text-white text-base font-bold shadow-md">
                        {step.num}
                      </span>
                      <b className="block font-display text-lg font-extrabold text-ink">{step.title}</b>
                      <p className="text-sm text-ink-secondary leading-snug max-w-[260px] mx-auto">{step.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <LiveNumbersRow />

          <Suspense fallback={null}>
            <NearbyLook onStartHost={() => startAs('host')} onStartCleaner={() => startAs('cleaner')} />
          </Suspense>

          {/* Compact integration badges — single row, no duplication with workspace */}
          <section aria-label="Integrations" className="max-w-[1100px] mx-auto px-6 pb-6">
            <div className="flex flex-wrap justify-center gap-2">
              {FEATURE_TILES.map((tile) => (
                <span key={tile.title} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-solid/60 px-3 py-1.5 text-xs font-medium text-ink-muted">
                  <tile.icon className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                  {tile.pill}
                </span>
              ))}
            </div>
          </section>

          {/* Unified workspace preview — interactive toggle */}
          <WorkspacePreview onAskLinx={() => startAs('host')} />

          <Suspense fallback={null}>
            <SocialProof />
          </Suspense>

          {/* Two doors: everything else lives on its own page */}
          <section aria-label="Learn more" className="max-w-[860px] mx-auto px-6 pt-2 pb-10 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {([
              ['hosts', Home, 'For hosts', 'Book, track, relax.'],
              ['cleaners', Sparkles, 'For cleaners', 'Claim jobs, get paid.'],
            ] as const).map(([target, Icon, title, line]) => (
              <a
                key={target}
                {...pageLink(target)}
                className="group flex items-center gap-4 rounded-[28px] p-5 sm:p-6 bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 shadow-[0_30px_60px_-36px_rgba(15,23,32,0.4)] transition-transform hover:-translate-y-1 motion-reduce:transition-none"
              >
                <span className="grid place-items-center w-12 h-12 shrink-0 rounded-2xl bg-accent-soft text-accent">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0">
                  <b className="block font-display text-xl font-extrabold tracking-tight text-ink">{title}</b>
                  <span className="text-sm text-ink-secondary">{line}</span>
                </span>
                <ArrowRight className="w-5 h-5 text-accent transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </a>
            ))}
          </section>
        </>
      )}

      {(page === 'hosts' || page === 'cleaners') && (
        <AudiencePage
          kind={page}
          startLabel={
            page === 'hosts'
              ? 'I need a cleaner'
              : isSignedIn
                ? 'Browse jobs'
                : "I'm a cleaner"
          }
          onStart={() => startAs(page === 'hosts' ? 'host' : 'cleaner')}
          onOpenOther={() => goTo(page === 'hosts' ? 'cleaners' : 'hosts')}
        />
      )}

      {page === 'pricing' && (
        <>
      {/* Transparent Pricing: Clear Separation of Subscriptions vs. Transaction Fees */}
      <section
        id="pricing"
        className="max-w-[1120px] mx-auto px-6 pt-8 pb-4 sm:pt-10 sm:pb-6 space-y-7 scroll-mt-20"
      >
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <p className="inline-flex items-center rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-accent">
            Transparent Economics
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-ink">
            Simple, clear pricing.
          </h2>
          <p className="text-base text-ink-secondary">
            A flat fee per booking or an optional monthly plan, and no hidden agency markups.
          </p>
          <div className="text-sm text-ink-secondary space-y-1 mx-auto max-w-md">
            <p><strong className="text-ink">Homeowners:</strong> ${FIELD_LIMITS.residentialPerJobFee}/booking, or ${FIELD_LIMITS.residentialHomePassMonthly}/mo for unlimited</p>
            <p><strong className="text-ink">STR hosts:</strong> ${FIELD_LIMITS.strMonthlyFeePerProperty}/property/mo, $0 per booking</p>
            <p><strong className="text-ink">Cleaners:</strong> Keep {100 - FIELD_LIMITS.flatCleanerFeePct}% of every job. 100% of tips.</p>
          </div>
          <div role="group" aria-label="Filter pricing by audience" className="flex items-center justify-center gap-1 rounded-full bg-surface-subtle p-1 w-fit mx-auto">
            {(['all', 'host', 'cleaner'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={pricingAudience === v}
                onClick={() => setPricingAudience(v)}
                className={`px-4 py-1.5 text-sm font-medium rounded-full transition-colors cursor-pointer ${
                  pricingAudience === v
                    ? 'bg-white text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {v === 'all' ? 'Everyone' : v === 'host' ? 'Hosts' : 'Cleaners'}
              </button>
            ))}
          </div>
        </div>

        <div
          ref={pricing.ref}
          className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch max-w-[1040px] mx-auto"
        >
          {/* Homeowners */}
          {showHost && (
          <div
            className={`soft-card soft-card-hover rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-7 reveal-base ${pricing.isVisible ? 'reveal-visible' : ''} ${pricingSettled ? 'reveal-settled' : ''}`}
            style={pricingSettled ? undefined : { transitionDelay: `${pricing.delays[0]}ms` }}
          >
            <div className="space-y-5">
              <div className="space-y-2">
                <p className="inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">Homeowners</p>
                <div className="flex rounded-full border border-line bg-surface-muted p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setHomePassMode('per_booking')}
                    className={`flex-1 rounded-full px-3 py-1.5 transition-colors cursor-pointer ${
                      homePassMode === 'per_booking'
                        ? 'bg-surface-solid text-ink shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Pay per clean
                  </button>
                  <button
                    type="button"
                    onClick={() => setHomePassMode('home_pass')}
                    className={`flex-1 rounded-full px-3 py-1.5 transition-colors cursor-pointer ${
                      homePassMode === 'home_pass'
                        ? 'bg-accent text-white shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Home Pass
                  </button>
                </div>
              </div>
              {homePassMode === 'per_booking' ? (
                <>
                  <p className="text-sm text-ink-muted">Pay per booking, no subscription.</p>
                  <p className="linx-kpi text-5xl font-semibold text-ink">
                    ${FIELD_LIMITS.residentialPerJobFee}
                    <span className="font-sans text-sm font-medium tracking-normal text-ink-muted">
                      {' '}flat / booking
                    </span>
                  </p>
                  <ul className="flex flex-wrap gap-2 text-sm text-ink-secondary border-t border-line-soft pt-5">
                    <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                      <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <span>Any size clean</span>
                    </li>
                    <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                      <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <span>No commitment</span>
                    </li>
                  </ul>
                </>
              ) : (
                <>
                  <p className="text-sm text-ink-muted">Unlimited $0-fee bookings, one monthly price.</p>
                  <p className="linx-kpi text-5xl font-semibold text-ink">
                    ${FIELD_LIMITS.residentialHomePassMonthly}
                    <span className="font-sans text-sm font-medium tracking-normal text-ink-muted">
                      {' '}/ month
                    </span>
                  </p>
                  <ul className="flex flex-wrap gap-2 text-sm text-ink-secondary border-t border-line-soft pt-5">
                    <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                      <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <span>$0 booking fees</span>
                    </li>
                    <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                      <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <span>Best for weekly or biweekly</span>
                    </li>
                    <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                      <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <span>Cancel anytime</span>
                    </li>
                  </ul>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('residential', 'post_job')
                  : onOpenAuthModal('signup', 'residential')
              }
              className="w-full py-3 text-sm font-semibold text-ink bg-surface-solid border border-line hover:bg-cta hover:border-cta hover:text-cta-ink rounded-full transition-colors cursor-pointer"
            >
              {isSignedIn ? 'Book a Home Clean' : 'Find a Cleaner'}
            </button>
          </div>
          )}

          {/* Short-Term Rental Subscription Add-On */}
          {showHost && (
          <div
            className={`relative overflow-hidden soft-card ring-2 ring-accent/45 shadow-[0_24px_60px_-28px_rgba(10,116,214,0.55)] rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-7 soft-card-hover reveal-base ${pricing.isVisible ? 'reveal-visible' : ''} ${pricingSettled ? 'reveal-settled' : ''}`}
            style={pricingSettled ? undefined : { transitionDelay: `${pricing.delays[1]}ms` }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full blur-3xl"
              style={{ backgroundColor: 'var(--linx-focal-glow)' }}
            />
            <div className="relative space-y-5">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">Short-term rentals</p>
                  <p className="inline-flex rounded-full bg-accent px-3 py-1 text-xs font-semibold text-white">Best for hosts</p>
                </div>
                <p className="text-sm text-ink-muted">One monthly price, $0 booking fees.</p>
              </div>
              <p className="linx-kpi text-5xl font-semibold text-ink">
                ${FIELD_LIMITS.strMonthlyFeePerProperty}
                <span className="font-sans text-sm font-medium tracking-normal text-ink-muted">
                  {' '}/ property / mo
                </span>
              </p>
              <ul className="flex flex-wrap gap-2 text-sm text-ink-secondary border-t border-line-soft pt-5">
                <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                  <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span>$0 booking fees</span>
                </li>
                <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                  <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span>Airbnb &amp; VRBO sync</span>
                </li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('str_host', 'ical_sync')
                  : onOpenAuthModal('signup', 'str_host', true)
              }
              className="relative w-full py-3 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full transition-colors cursor-pointer"
            >
              {isSignedIn ? 'Set Up Rental Sync' : 'List Your Rental'}
            </button>
          </div>
          )}

          {/* Independent Cleaners */}
          {showCleaner && (
          <div
            className={`soft-card soft-card-hover rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-7 reveal-base ${pricing.isVisible ? 'reveal-visible' : ''} ${pricingSettled ? 'reveal-settled' : ''}`}
            style={pricingSettled ? undefined : { transitionDelay: `${pricing.delays[2]}ms` }}
          >
            <div className="space-y-5">
              <div className="space-y-2">
                <p className="inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
                  Independent Cleaners
                </p>
                <p className="text-sm text-ink-muted">Free to join, a fee only when you're paid.</p>
              </div>
              <p className="linx-kpi text-5xl font-semibold text-ink">
                {FIELD_LIMITS.flatCleanerFeePct}%
                <span className="font-sans text-sm font-medium tracking-normal text-ink-muted">
                  {' '}platform fee
                </span>
              </p>
              <p className="text-xs text-ink-muted">
                Most cleaners charge $30–$50/hr. You set your own rate and keep the rest after the platform fee.
              </p>
              <ul className="flex flex-wrap gap-2 text-sm text-ink-secondary border-t border-line-soft pt-5">
                <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                  <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span>All tips are yours</span>
                </li>
                <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                  <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span>No lead fees</span>
                </li>
                <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                  <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span>Set your own hours</span>
                </li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('cleaner')
                  : onOpenAuthModal('signup', 'cleaner')
              }
              className="w-full py-3 text-sm font-semibold text-ink bg-surface-solid border border-line hover:bg-cta hover:border-cta hover:text-cta-ink rounded-full transition-colors cursor-pointer"
            >
              {isSignedIn ? 'Browse Open Jobs' : 'Join as a Cleaner'}
            </button>
          </div>
          )}
        </div>

        {/* Fee comparison + payout timing */}
        <div className="max-w-[860px] mx-auto mt-6 rounded-3xl bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 p-6 sm:p-8 space-y-5">
          <h3 className="font-display text-lg font-extrabold text-ink">How fees work</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="space-y-2">
              <p className="font-semibold text-ink">Short-term rental turnovers</p>
              <p className="text-ink-secondary">Subscribe at ${FIELD_LIMITS.strMonthlyFeePerProperty}/property/month — then every turnover booking is $0 in fees. Best if you have recurring checkouts.</p>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-ink">Home cleans (one-time)</p>
              <p className="text-ink-secondary">No subscription required. Pay a flat ${FIELD_LIMITS.residentialPerJobFee} per booking, or save with the ${FIELD_LIMITS.residentialHomePassMonthly}/month Home Pass for unlimited bookings.</p>
            </div>
          </div>
          <div className="border-t border-line-soft pt-4 space-y-2 text-sm">
            <p className="font-semibold text-ink">Cleaner payouts</p>
            <p className="text-ink-secondary">
              Cleaners keep {100 - FIELD_LIMITS.flatCleanerFeePct}% of every job. Stripe pays out within 2 business days after the clean is marked done — no invoicing, no chasing payments.
            </p>
          </div>
        </div>

        {/* How LINX compares */}
        <div className="max-w-[860px] mx-auto mt-6 rounded-3xl bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 p-6 sm:p-8 space-y-5">
          <h3 className="font-display text-lg font-extrabold text-ink">How LINX compares</h3>
          <div className="overflow-x-auto -mx-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line-soft">
                  <th className="text-left py-2 px-2 font-medium text-ink-muted">&nbsp;</th>
                  <th className="text-center py-2 px-2 font-bold text-accent">LINX</th>
                  <th className="text-center py-2 px-2 font-medium text-ink-muted">Traditional agencies</th>
                  <th className="text-center py-2 px-2 font-medium text-ink-muted">Other platforms</th>
                </tr>
              </thead>
              <tbody className="text-ink-secondary">
                {[
                  ['Home booking fee', `$${FIELD_LIMITS.residentialPerJobFee} flat`, 'Typically 20–30% markup', 'Typically $15–25/booking'],
                  ['STR subscription', `$${FIELD_LIMITS.strMonthlyFeePerProperty}/property/mo`, 'Often $100+/month', 'Typically $29–49/property'],
                  ['Cleaner fee', `${FIELD_LIMITS.flatCleanerFeePct}%`, 'Often 40–50%', 'Typically 20–30%'],
                  ['Calendar sync', 'Included', 'Usually extra', 'Some plans'],
                  ['ID verification', 'Included', 'Varies', 'Varies'],
                ].map(([label, linx, trad, other]) => (
                  <tr key={label} className="border-b border-line-soft/50">
                    <td className="py-2.5 px-2 font-medium text-ink">{label}</td>
                    <td className="py-2.5 px-2 text-center font-semibold text-accent">{linx}</td>
                    <td className="py-2.5 px-2 text-center">{trad}</td>
                    <td className="py-2.5 px-2 text-center">{other}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <Suspense fallback={null}>
          <QuickQuote role="host" onStart={() => startAs('host')} />
        </Suspense>
      </section>

      <Suspense fallback={null}>
        <FaqSection />
      </Suspense>
        </>
      )}
      </main>

      {/* Footer: who it is for, the company, and how to reach us */}
      <footer className="border-t border-line pt-12 pb-28 sm:pb-8 mt-4 text-sm">
        <div className="max-w-[1160px] mx-auto px-6">
          <div className="grid gap-10 grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
            <div className="col-span-2 md:col-span-1 space-y-3">
              <a {...pageLink('home')} className="inline-flex items-center gap-2.5">
                <LinxMark className="w-8 h-8 rounded-xl" />
                <span className="linx-wordmark text-lg font-semibold text-ink">LINX</span>
              </a>
              <p className="text-ink-muted max-w-xs leading-relaxed">
                The cleaning marketplace for homes and short-term rentals across New England.
              </p>
              <p className="text-ink-muted">
                Questions?{' '}
                <a
                  href="mailto:linx@mlinx.studio"
                  className="text-ink font-medium hover:text-accent transition-colors"
                >
                  Email us
                </a>
              </p>
            </div>

            <nav aria-label="For hosts and homeowners" className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink">For hosts</p>
              <ul className="space-y-2 text-ink-muted">
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      isSignedIn ? onOpenPersona('residential') : onOpenAuthModal('signup', 'residential')
                    }
                    className="hover:text-ink transition-colors cursor-pointer text-left"
                  >
                    {isSignedIn ? 'Need cleaning' : 'Find a cleaner'}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      isSignedIn ? onOpenPersona('str_host') : onOpenAuthModal('signup', 'str_host')
                    }
                    className="hover:text-ink transition-colors cursor-pointer text-left"
                  >
                    Short-term rentals
                  </button>
                </li>
                <li>
                  <a {...pageLink('hosts')} className="hover:text-ink transition-colors">
                    How it works
                  </a>
                </li>
                <li>
                  <a {...pageLink('pricing')} className="hover:text-ink transition-colors">
                    Pricing
                  </a>
                </li>
              </ul>
            </nav>

            <nav aria-label="For cleaners" className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink">For cleaners</p>
              <ul className="space-y-2 text-ink-muted">
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      isSignedIn ? onOpenPersona('cleaner') : onOpenAuthModal('signup', 'cleaner')
                    }
                    className="hover:text-ink transition-colors cursor-pointer text-left"
                  >
                    {isSignedIn ? 'Cleaner workspace' : 'Join as a cleaner'}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('contractor')}
                    className="hover:text-ink transition-colors cursor-pointer text-left"
                  >
                    Contractor policy
                  </button>
                </li>
                <li>
                  <a {...pageLink('pricing', 'faq')} className="hover:text-ink transition-colors">
                    FAQ
                  </a>
                </li>
              </ul>
            </nav>

            <nav aria-label="Company" className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink">Company</p>
              <ul className="space-y-2 text-ink-muted">
                <li>
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('terms')}
                    className="hover:text-ink transition-colors cursor-pointer text-left"
                  >
                    Terms
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('privacy')}
                    className="hover:text-ink transition-colors cursor-pointer text-left"
                  >
                    Privacy
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('cancellation')}
                    className="hover:text-ink transition-colors cursor-pointer text-left"
                  >
                    Cancellations
                  </button>
                </li>
              </ul>
            </nav>
          </div>

          <div className="mt-10 pt-6 border-t border-line flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-ink-muted">
            <p>© {new Date().getFullYear()} LINX. Made in Maine.</p>
          </div>
        </div>
      </footer>

      {/* Phones only: dual CTA bar for both audiences */}
      <div
        className={`sm:hidden fixed inset-x-0 bottom-0 z-30 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-glass backdrop-blur-2xl border-t border-line-soft transition-transform duration-300 motion-reduce:transition-none ${
          showPhoneBar && !mobileMenuOpen ? 'translate-y-0' : 'translate-y-full'
        }`}
        aria-hidden={!showPhoneBar || mobileMenuOpen}
        inert={!showPhoneBar || mobileMenuOpen ? true : undefined}
      >
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => startAs('host')}
            className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-12 rounded-full bg-cta text-cta-ink text-sm font-semibold linx-cta-glow active:scale-[0.98] transition-transform cursor-pointer"
          >
            Post a clean
          </button>
          <button
            type="button"
            onClick={() => startAs('cleaner')}
            className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-12 rounded-full bg-surface-solid text-ink text-sm font-semibold border border-line hover:border-accent active:scale-[0.98] transition-all cursor-pointer"
          >
            Find cleaning jobs
          </button>
        </div>
      </div>

      {legalModalTab && (
        <LegalDocumentsModal
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
        />
      )}
    </div>
  );
}
