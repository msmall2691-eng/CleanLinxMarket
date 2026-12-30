import React, { useEffect, useState, Suspense, type MouseEvent } from 'react';
import { ArrowRight, Check, Menu, X } from 'lucide-react';
import { AudiencePage } from './landing/AudiencePage';
import { LiveNumbersRow } from './landing/LiveNumbersRow';
import { ServiceAssistantSection } from './landing/ServiceAssistantSection';
import { QuoteWizardModal } from './landing/QuoteWizardModal';
import { AnimatedCounter } from './landing/AnimatedCounter';
import { MarketplaceExplore, type ExploreRole } from './landing/MarketplaceExplore';
import {
  FIELD_LIMITS,
  isCleanerAccountRole,
  type LegalDocumentKey,
  type UserRole,
} from '../types/linx';
import { LegalDocumentsModal } from './LegalDocumentsModal';
import type { WorkspaceLaunchAction, WorkspacePersona } from './WorkspaceShell';
import type { AuthModalMode } from './AuthModal';
import type { AuthErrorFeedback } from '../lib/authErrors';
import { useStaggerReveal } from '../hooks/useScrollReveal';
import { LinxMark } from './brand/LinxMark';

const SocialProof = React.lazy(() =>
  import('./landing/SocialProof').then((m) => ({ default: m.SocialProof }))
);
const QuickQuote = React.lazy(() =>
  import('./landing/QuickQuote').then((m) => ({ default: m.QuickQuote }))
);
const FaqSection = React.lazy(() =>
  import('./landing/FaqSection').then((m) => ({ default: m.FaqSection }))
);

type Audience = 'host' | 'cleaner';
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
  home: 'CleanLinx · Find a local cleaner or cleaning job',
  hosts: 'CleanLinx for hosts & homeowners',
  cleaners: 'CleanLinx for independent cleaners',
  pricing: 'CleanLinx · Transparent pricing',
};

const PAGE_DESCRIPTIONS: Record<LandingPage, string> = {
  home: 'Book ID-verified independent cleaners directly, or find local cleaning jobs across New England and US towns. Direct Stripe payouts and Airbnb/VRBO calendar sync.',
  hosts: 'Book verified local cleaners for your home or short-term rental with flat transparent fees and automated iCal turnover sync.',
  cleaners: 'Find local cleaning jobs with upfront take-home pay, keep 90% plus 100% of tips, and get paid directly via Stripe Connect.',
  pricing: 'Transparent marketplace pricing: $6 flat residential fee, $9/mo Home Pass, $19/property/mo for STR hosts, and 10% cleaner platform fee.',
};

interface LandingOverviewProps {
  isSignedIn: boolean;
  userDisplayName: string | null;
  userRole: UserRole | null;
  signingIn: boolean;
  authError: string | null;
  authErrorDetails?: AuthErrorFeedback | null;
  onClearAuthError?: () => void;
  onOpenPersona: (persona: WorkspacePersona, action?: WorkspaceLaunchAction) => void;
  onOpenAuthModal: (mode: AuthModalMode, role?: WorkspacePersona) => void;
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
  const [exploreRole, setExploreRole] = useState<ExploreRole>('customer');
  const [quoteModal, setQuoteModal] = useState<{
    open: boolean;
    persona: WorkspacePersona;
    town?: string;
  }>({
    open: false,
    persona: 'residential',
  });

  const defaultSignedInPersona: WorkspacePersona = isCleanerAccountRole(userRole)
    ? 'cleaner'
    : 'residential';
  const activeQuotePersona: WorkspacePersona =
    exploreRole === 'cleaner'
      ? 'cleaner'
      : exploreRole === 'str_host'
        ? 'str_host'
        : 'residential';
  const cleanerKeepPct = 100 - FIELD_LIMITS.flatCleanerFeePct;

  const pricing = useStaggerReveal(3, 0);
  const [pricingSettled, setPricingSettled] = useState(false);
  useEffect(() => {
    if (!pricing.isVisible) return;
    const t = window.setTimeout(() => setPricingSettled(true), 1200);
    return () => window.clearTimeout(t);
  }, [pricing.isVisible]);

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

  const goTo = (next: LandingPage, anchor?: string) => {
    setMobileMenuOpen(false);
    const url = PAGE_PATHS[next] + (anchor ? `#${anchor}` : '');
    if (window.location.pathname + window.location.hash !== url) {
      window.history.pushState(null, '', url);
    }
    setPage(next);
    window.requestAnimationFrame(() => {
      const target = anchor ? document.getElementById(anchor) : null;
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  const [pricingAudience, setPricingAudience] = useState<'all' | 'host' | 'cleaner'>('all');
  const [homePassMode, setHomePassMode] = useState<'per_booking' | 'home_pass'>('per_booking');
  const showHost = pricingAudience !== 'cleaner';
  const showCleaner = pricingAudience !== 'host';

  const startAs = (audience: Audience) => {
    if (audience === 'cleaner') {
      if (isSignedIn) onOpenPersona('cleaner');
      else onOpenAuthModal('signup', 'cleaner');
    } else if (isSignedIn) {
      onOpenPersona('residential', 'cleaners');
    } else {
      onOpenAuthModal('signup', 'residential');
    }
  };

  const handleStartWorkspace = (persona: WorkspacePersona, action?: WorkspaceLaunchAction) => {
    if (isSignedIn) onOpenPersona(persona, action);
    else onOpenAuthModal('signup', persona);
  };

  const openQuoteFor = (persona: WorkspacePersona, town?: string) => {
    setMobileMenuOpen(false);
    setQuoteModal({ open: true, persona, town });
  };

  const handleQuoteComplete = (persona: WorkspacePersona) => {
    if (persona === 'cleaner') {
      if (isSignedIn) onOpenPersona('cleaner');
      else onOpenAuthModal('signup', 'cleaner');
    } else if (isSignedIn) {
      onOpenPersona(persona, 'post_job');
    } else {
      onOpenAuthModal('signup', persona);
    }
  };

  return (
    <div className="min-h-screen text-ink bg-canvas overflow-x-clip">
      <a href="#main" className="skip-link">
        Skip to main content
      </a>

      {/* Strict 3-Zone Top Navigation Contract */}
      <header
        className={`sticky top-0 z-30 bg-surface-solid/95 backdrop-blur-xl border-b transition-colors ${
          scrolled ? 'border-line shadow-2xs' : 'border-line-soft'
        }`}
      >
        <div className="relative max-w-[1216px] mx-auto px-5 sm:px-6 h-16 sm:h-[72px] flex items-center justify-between gap-8">
          {/* Zone 1: Clean single-line brand wordmark */}
          <a
            {...pageLink('home')}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <LinxMark className="w-8 h-8 rounded-lg" />
            <span className="font-display text-xl font-bold tracking-tight text-ink whitespace-nowrap shrink-0">
              Clean<span className="text-accent">Linx</span>
            </span>
          </a>

          {/* Zone 2: Clean single-line nav links with cobalt active bar */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center self-stretch gap-7 text-sm font-semibold text-ink-muted"
          >
            <a
              {...pageLink('home')}
              aria-current={page === 'home' ? 'page' : undefined}
              className={`relative h-full inline-flex items-center whitespace-nowrap shrink-0 transition-colors hover:text-accent ${
                page === 'home'
                  ? 'text-accent after:content-[""] after:absolute after:bottom-0 after:inset-x-0 after:h-[3px] after:rounded-t-sm after:bg-accent'
                  : ''
              }`}
            >
              Explore
            </a>
            <a
              {...pageLink('hosts')}
              aria-current={page === 'hosts' ? 'page' : undefined}
              className={`relative h-full inline-flex items-center whitespace-nowrap shrink-0 transition-colors hover:text-accent ${
                page === 'hosts'
                  ? 'text-accent after:content-[""] after:absolute after:bottom-0 after:inset-x-0 after:h-[3px] after:rounded-t-sm after:bg-accent'
                  : ''
              }`}
            >
              Hosts
            </a>
            <a
              {...pageLink('cleaners')}
              aria-current={page === 'cleaners' ? 'page' : undefined}
              className={`relative h-full inline-flex items-center whitespace-nowrap shrink-0 transition-colors hover:text-accent ${
                page === 'cleaners'
                  ? 'text-accent after:content-[""] after:absolute after:bottom-0 after:inset-x-0 after:h-[3px] after:rounded-t-sm after:bg-accent'
                  : ''
              }`}
            >
              Cleaners
            </a>
            <a
              {...pageLink('pricing')}
              aria-current={page === 'pricing' ? 'page' : undefined}
              className={`relative h-full inline-flex items-center whitespace-nowrap shrink-0 transition-colors hover:text-accent ${
                page === 'pricing'
                  ? 'text-accent after:content-[""] after:absolute after:bottom-0 after:inset-x-0 after:h-[3px] after:rounded-t-sm after:bg-accent'
                  : ''
              }`}
            >
              Pricing
            </a>
            {isSignedIn ? (
              <a
                {...pageLink('home', 'ask')}
                className="relative h-full inline-flex items-center whitespace-nowrap shrink-0 transition-colors hover:text-accent"
              >
                Ask AI
              </a>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => onOpenAuthModal('signin')}
                className="relative h-full inline-flex items-center whitespace-nowrap shrink-0 transition-colors hover:text-accent cursor-pointer"
              >
                Sign in
              </button>
            )}
          </nav>

          {/* Zone 3: Single primary action + mobile menu toggle */}
          <div className="flex items-center gap-2 shrink-0">
            {isSignedIn ? (
              <button
                type="button"
                onClick={() => {
                  if (isSignedIn) onOpenPersona(defaultSignedInPersona);
                }}
                className="inline-flex items-center gap-1.5 min-h-10 px-4 py-2 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-xl active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{userDisplayName ? 'Open App' : 'Open App'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openQuoteFor(activeQuotePersona)}
                className="inline-flex items-center gap-1.5 min-h-10 px-4 py-2 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-xl active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Get a Quote</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="landing-mobile-menu"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl text-ink hover:bg-surface-subtle transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>

          {mobileMenuOpen && (
            <nav
              id="landing-mobile-menu"
              aria-label="Mobile menu"
              className="md:hidden absolute left-4 right-4 top-full mt-2 rounded-2xl border border-line bg-surface-solid shadow-xl p-2 flex flex-col text-sm font-semibold text-ink"
            >
              {([
                ['home', 'Explore'],
                ['hosts', 'For hosts'],
                ['cleaners', 'For cleaners'],
                ['pricing', 'Pricing'],
              ] as const).map(([target, label]) => (
                <a
                  key={target}
                  {...pageLink(target)}
                  aria-current={page === target ? 'page' : undefined}
                  className={`px-4 py-3 rounded-xl hover:bg-surface-subtle ${
                    page === target ? 'text-accent bg-accent-soft/60' : ''
                  }`}
                >
                  {label}
                </a>
              ))}
              <a
                {...pageLink('home', 'ask')}
                className="px-4 py-3 rounded-xl hover:bg-surface-subtle"
              >
                Ask AI
              </a>
              {!isSignedIn && (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAuthModal('signin');
                  }}
                  className="px-4 py-3 rounded-xl hover:bg-surface-subtle text-left cursor-pointer"
                >
                  Sign in
                </button>
              )}
            </nav>
          )}
        </div>
      </header>

      {(authErrorDetails || authError) && (
        <div className="max-w-[1216px] mx-auto px-5 sm:px-6 pt-4">
          <div
            role="alert"
            className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm bg-surface-solid ${
              authErrorDetails?.category === 'rate_limit' || authErrorDetails?.severity === 'warning'
                ? 'border-warning-line text-warning'
                : 'border-danger-line text-danger'
            }`}
          >
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold">
                {authErrorDetails?.title || 'Authentication Alert'}
              </p>
              <p className="text-xs opacity-90">{authErrorDetails?.message || authError}</p>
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
                  className="px-2 py-1 text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <main id="main">
        {page === 'home' && (
          <>
            {/* Signature Coastal Marketplace Hero + Search Bar + 3-Column Discovery Grid */}
            <MarketplaceExplore
              role={exploreRole}
              onRoleChange={setExploreRole}
              isSignedIn={isSignedIn}
              onOpenQuote={openQuoteFor}
              onStartWorkspace={handleStartWorkspace}
            />

            <LiveNumbersRow />

            {/* Gemini AI Search & Service Concierge */}
            <ServiceAssistantSection
              onOpenQuote={(town) => openQuoteFor(activeQuotePersona, town)}
              onOpenPricing={() => goTo('pricing')}
              onStartCleaner={() => startAs('cleaner')}
              onJumpNearby={() => {
                const el = document.getElementById('marketplace-results');
                el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            />

            {/* Platform Guarantees & Animated Economics */}
            <Suspense fallback={null}>
              <SocialProof />
            </Suspense>

            {/* Clean Closing Conversion Band */}
            <section
              aria-label="Get started with CleanLinx"
              className="max-w-[1216px] mx-auto px-5 sm:px-6 pt-4 pb-16"
            >
              <div className="rounded-3xl border border-accent-line/60 bg-gradient-to-br from-[#EAF4FF] via-[#E3F1FF] to-[#D4EBFF] dark:from-[#0C1930] dark:via-[#102242] dark:to-[#142D57] p-8 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-2 max-w-xl">
                  <p className="text-xs font-semibold text-accent">
                    Free to browse · Pay only when a clean is booked
                  </p>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink text-balance">
                    Ready for a cleaner home or steadier local work?
                  </h2>
                  <p className="text-sm sm:text-base text-ink-secondary">
                    Get a live price estimate in three steps, or join as an ID-verified cleaner keeping{' '}
                    {cleanerKeepPct}% of every job plus 100% of tips.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => openQuoteFor('residential')}
                    className="inline-flex items-center gap-2 min-h-12 px-6 py-3 rounded-xl bg-cta hover:bg-cta-hover text-cta-ink text-sm font-semibold active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <span>Get a Quote</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startAs('cleaner')}
                    className="inline-flex items-center min-h-12 px-5 py-3 rounded-xl border border-line bg-surface-solid hover:border-accent hover:text-accent text-ink text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {isSignedIn ? 'Open Cleaner Board' : 'Join as a Cleaner'}
                  </button>
                </div>
              </div>
            </section>
          </>
        )}

        {page === 'hosts' && (
          <AudiencePage
            kind="hosts"
            startLabel={isSignedIn ? 'Find a cleaner' : 'Get started as a host'}
            onStart={() => startAs('host')}
            onOpenOther={() => goTo('cleaners')}
          />
        )}

        {page === 'cleaners' && (
          <AudiencePage
            kind="cleaners"
            startLabel={isSignedIn ? 'Open job board' : 'Join as a cleaner'}
            onStart={() => startAs('cleaner')}
            onOpenOther={() => goTo('hosts')}
          />
        )}

        {page === 'pricing' && (
          <>
            <section
              ref={pricing.ref}
              aria-labelledby="pricing-heading"
              className="max-w-[1160px] mx-auto px-5 sm:px-6 pt-12 pb-16 space-y-12"
            >
              <div className="text-center max-w-2xl mx-auto space-y-3">
                <p className="text-xs font-semibold text-accent">
                  Transparent pricing · No agency markup
                </p>
                <h1
                  id="pricing-heading"
                  className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-ink text-balance"
                >
                  Clear fees for every side.
                </h1>
                <p className="text-base text-ink-secondary">
                  Cleaners keep {cleanerKeepPct}% of every booking plus 100% of tips. Hosts see every
                  platform fee up front before confirming.
                </p>
              </div>

              <div className="flex justify-center">
                <div
                  role="tablist"
                  aria-label="Filter pricing by audience"
                  className="inline-flex items-center p-1 rounded-xl bg-surface-muted border border-line"
                >
                  {([
                    ['all', 'All plans'],
                    ['host', 'Homeowners & hosts'],
                    ['cleaner', 'Cleaners'],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={pricingAudience === key}
                      onClick={() => setPricingAudience(key)}
                      className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        pricingAudience === key
                          ? 'bg-surface-solid text-accent shadow-2xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`grid grid-cols-1 gap-6 max-w-[1060px] mx-auto ${
                  pricingAudience === 'all'
                    ? 'md:grid-cols-3'
                    : pricingAudience === 'host'
                      ? 'md:grid-cols-2 max-w-[740px]'
                      : 'max-w-[420px]'
                }`}
              >
                {showHost && (
                  <div
                    className={`rounded-2xl border border-line bg-surface-solid p-6 sm:p-7 flex flex-col justify-between gap-7 reveal-base ${pricing.isVisible ? 'reveal-visible' : ''} ${pricingSettled ? 'reveal-settled' : ''}`}
                    style={pricingSettled ? undefined : { transitionDelay: `${pricing.delays[0]}ms` }}
                  >
                    <div className="space-y-5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-ink-muted">Homeowners</p>
                        <div className="inline-flex rounded-lg bg-surface-muted p-0.5 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() => setHomePassMode('per_booking')}
                            className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                              homePassMode === 'per_booking'
                                ? 'bg-surface-solid text-accent shadow-2xs'
                                : 'text-ink-muted hover:text-ink'
                            }`}
                          >
                            Per clean
                          </button>
                          <button
                            type="button"
                            onClick={() => setHomePassMode('home_pass')}
                            className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                              homePassMode === 'home_pass'
                                ? 'bg-surface-solid text-accent shadow-2xs'
                                : 'text-ink-muted hover:text-ink'
                            }`}
                          >
                            Home Pass
                          </button>
                        </div>
                      </div>

                      {homePassMode === 'per_booking' ? (
                        <>
                          <p className="text-sm text-ink-secondary">
                            Pay per booking, no subscription.
                          </p>
                          <p className="linx-kpi text-5xl font-bold text-ink tabular-nums">
                            <AnimatedCounter
                              value={FIELD_LIMITS.residentialPerJobFee}
                              prefix="$"
                              duration={0.85}
                            />
                            <span className="font-sans text-sm font-medium text-ink-muted">
                              {' '}
                              flat / booking
                            </span>
                          </p>
                          <ul className="space-y-2.5 text-sm text-ink-secondary border-t border-line-soft pt-5">
                            <li className="flex items-center gap-2">
                              <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                              <span>Any home size or clean type</span>
                            </li>
                            <li className="flex items-center gap-2">
                              <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                              <span>No monthly commitment</span>
                            </li>
                          </ul>
                        </>
                      ) : (
                        <>
                          <p className="text-sm text-ink-secondary">
                            Unlimited $0-fee bookings, one monthly price.
                          </p>
                          <p className="linx-kpi text-5xl font-bold text-ink tabular-nums">
                            <AnimatedCounter
                              value={FIELD_LIMITS.residentialHomePassMonthly}
                              prefix="$"
                              duration={0.85}
                            />
                            <span className="font-sans text-sm font-medium text-ink-muted">
                              {' '}
                              / month
                            </span>
                          </p>
                          <ul className="space-y-2.5 text-sm text-ink-secondary border-t border-line-soft pt-5">
                            <li className="flex items-center gap-2">
                              <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                              <span>$0 booking fees on every clean</span>
                            </li>
                            <li className="flex items-center gap-2">
                              <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                              <span>Best for weekly or biweekly care</span>
                            </li>
                            <li className="flex items-center gap-2">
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
                      className="w-full min-h-11 py-2.5 text-sm font-semibold text-accent bg-accent-soft hover:bg-cta hover:text-cta-ink rounded-xl transition-colors cursor-pointer"
                    >
                      {isSignedIn ? 'Book a Home Clean' : 'Find a Cleaner'}
                    </button>
                  </div>
                )}

                {showHost && (
                  <div
                    className={`rounded-2xl border border-accent bg-surface-solid p-6 sm:p-7 flex flex-col justify-between gap-7 reveal-base ${pricing.isVisible ? 'reveal-visible' : ''} ${pricingSettled ? 'reveal-settled' : ''}`}
                    style={pricingSettled ? undefined : { transitionDelay: `${pricing.delays[1]}ms` }}
                  >
                    <div className="space-y-5">
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-accent">
                          Short-term rentals · Recommended for hosts
                        </p>
                        <p className="text-sm text-ink-secondary">
                          One monthly price per rental, $0 booking fees.
                        </p>
                      </div>
                      <p className="linx-kpi text-5xl font-bold text-ink tabular-nums">
                        <AnimatedCounter
                          value={FIELD_LIMITS.strMonthlyFeePerProperty}
                          prefix="$"
                          duration={0.95}
                          delay={0.08}
                        />
                        <span className="font-sans text-sm font-medium text-ink-muted">
                          {' '}
                          / property / mo
                        </span>
                      </p>
                      <ul className="space-y-2.5 text-sm text-ink-secondary border-t border-line-soft pt-5">
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                          <span>$0 booking fees on turnovers</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                          <span>Airbnb &amp; VRBO calendar sync</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                          <span>Backup cleaner queue included</span>
                        </li>
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        isSignedIn
                          ? onOpenPersona('str_host', 'ical_sync')
                          : onOpenAuthModal('signup', 'str_host')
                      }
                      className="w-full min-h-11 py-2.5 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-xl transition-colors cursor-pointer"
                    >
                      {isSignedIn ? 'Set Up Rental Sync' : 'List Your Rental'}
                    </button>
                  </div>
                )}

                {showCleaner && (
                  <div
                    className={`rounded-2xl border border-line bg-surface-solid p-6 sm:p-7 flex flex-col justify-between gap-7 reveal-base ${pricing.isVisible ? 'reveal-visible' : ''} ${pricingSettled ? 'reveal-settled' : ''}`}
                    style={pricingSettled ? undefined : { transitionDelay: `${pricing.delays[2]}ms` }}
                  >
                    <div className="space-y-5">
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-ink-muted">Independent cleaners</p>
                        <p className="text-sm text-ink-secondary">
                          Free to join, a fee only when you&apos;re paid.
                        </p>
                      </div>
                      <p className="linx-kpi text-5xl font-bold text-ink tabular-nums">
                        <AnimatedCounter
                          value={FIELD_LIMITS.flatCleanerFeePct}
                          suffix="%"
                          duration={0.95}
                          delay={0.14}
                        />
                        <span className="font-sans text-sm font-medium text-ink-muted">
                          {' '}
                          platform fee
                        </span>
                      </p>
                      <ul className="space-y-2.5 text-sm text-ink-secondary border-t border-line-soft pt-5">
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                          <span>100% of tips go to you</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                          <span>No lead fees or subscriptions</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                          <span>Set your own rate and hours</span>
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
                      className="w-full min-h-11 py-2.5 text-sm font-semibold text-accent bg-accent-soft hover:bg-cta hover:text-cta-ink rounded-xl transition-colors cursor-pointer"
                    >
                      {isSignedIn ? 'Browse Open Jobs' : 'Join as a Cleaner'}
                    </button>
                  </div>
                )}
              </div>

              <div className="max-w-[960px] mx-auto rounded-2xl border border-line bg-surface-solid p-6 sm:p-8 space-y-5">
                <h2 className="font-display text-lg font-bold text-ink">How CleanLinx compares</h2>
                <div className="overflow-x-auto -mx-2">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line-soft">
                        <th className="text-left py-2.5 px-2 font-medium text-ink-muted">&nbsp;</th>
                        <th className="text-center py-2.5 px-2 font-semibold text-accent">
                          CleanLinx
                        </th>
                        <th className="text-center py-2.5 px-2 font-medium text-ink-muted">
                          Traditional agencies
                        </th>
                        <th className="text-center py-2.5 px-2 font-medium text-ink-muted">
                          Other platforms
                        </th>
                      </tr>
                    </thead>
                    <tbody className="text-ink-secondary tabular-nums">
                      {[
                        [
                          'Home booking fee',
                          `$${FIELD_LIMITS.residentialPerJobFee} flat`,
                          'Typically 20–30% markup',
                          'Typically $15–25/booking',
                        ],
                        [
                          'STR subscription',
                          `$${FIELD_LIMITS.strMonthlyFeePerProperty}/property/mo`,
                          'Often $100+/month',
                          'Typically $29–49/property',
                        ],
                        [
                          'Cleaner fee',
                          `${FIELD_LIMITS.flatCleanerFeePct}%`,
                          'Often 40–50%',
                          'Typically 20–30%',
                        ],
                        ['Calendar sync', 'Included', 'Usually extra', 'Some plans'],
                        ['ID verification', 'Included', 'Varies', 'Varies'],
                      ].map(([label, linx, trad, other]) => (
                        <tr key={label} className="border-b border-line-soft/70 last:border-b-0">
                          <td className="py-3 px-2 font-medium text-ink">{label}</td>
                          <td className="py-3 px-2 text-center font-semibold text-accent">{linx}</td>
                          <td className="py-3 px-2 text-center">{trad}</td>
                          <td className="py-3 px-2 text-center">{other}</td>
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

      {/* Quiet Footer */}
      <footer className="border-t border-line bg-surface-solid/60 pt-12 pb-12 mt-4 text-sm">
        <div className="max-w-[1216px] mx-auto px-5 sm:px-6">
          <div className="grid gap-10 grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
            <div className="col-span-2 md:col-span-1 space-y-3">
              <a {...pageLink('home')} className="inline-flex items-center gap-2">
                <LinxMark className="w-7 h-7 rounded-lg" />
                <span className="font-display text-lg font-bold tracking-tight text-ink">
                  Clean<span className="text-accent">Linx</span>
                </span>
              </a>
              <p className="text-ink-muted max-w-xs leading-relaxed">
                Direct cleaning marketplace for homes and short-term rentals across New England and
                US towns.
              </p>
              <p className="text-ink-muted">
                Questions?{' '}
                <a
                  href="mailto:linx@mlinx.studio"
                  className="text-ink font-medium hover:text-accent transition-colors"
                >
                  linx@mlinx.studio
                </a>
              </p>
            </div>

            <nav aria-label="For hosts and homeowners" className="space-y-3">
              <p className="text-xs font-semibold text-ink">For hosts</p>
              <ul className="space-y-2 text-ink-muted">
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      isSignedIn
                        ? onOpenPersona('residential')
                        : onOpenAuthModal('signup', 'residential')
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
              <p className="text-xs font-semibold text-ink">For cleaners</p>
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
              <p className="text-xs font-semibold text-ink">Company</p>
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

          <div className="mt-10 pt-6 border-t border-line-soft flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-ink-muted">
            <p>© {new Date().getFullYear()} CleanLinx. Made in Maine.</p>
          </div>
        </div>
      </footer>

      {quoteModal.open && (
        <QuoteWizardModal
          initialPersona={quoteModal.persona}
          initialTown={quoteModal.town}
          isSignedIn={isSignedIn}
          onClose={() => setQuoteModal((prev) => ({ ...prev, open: false }))}
          onComplete={handleQuoteComplete}
        />
      )}

      {legalModalTab && (
        <LegalDocumentsModal
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
        />
      )}
    </div>
  );
}
