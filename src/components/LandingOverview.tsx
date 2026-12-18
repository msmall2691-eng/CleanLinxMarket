import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Menu,
  X,
} from 'lucide-react';
import { HeroMatchDemo } from './landing/HeroMatchDemo';
import { FeatureTiles } from './landing/FeatureTiles';
import { LiveNumbersRow } from './landing/LiveNumbersRow';
import { QuickQuote } from './landing/QuickQuote';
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
import { FaqSection } from './landing/FaqSection';
import { LinxMark } from './brand/LinxMark';

type Audience = 'host' | 'cleaner';

// Each claim here is backed by the app: ID approval is enforced before booking
// (bookingEligibility + marketplaceService), payments run on Stripe Checkout and
// Connect, and the access doc (address, door code) is readable only once hired.
const TRUST_POINTS = [
  { icon: IdShieldIcon, title: 'ID checked before booking', detail: 'Cleaners need an approved government ID' },
  { icon: CardPayoutIcon, title: 'Payments through Stripe', detail: 'Card checkout and cleaner payouts' },
  { icon: DoorKeyIcon, title: 'Door codes stay private', detail: 'Shared only with the cleaner you hire' },
  { icon: TownPinIcon, title: 'Built for Maine & New England', detail: 'Local towns, local pros' },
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

  // Which visitor the page is tuned for: the hero switch picks hosts or cleaners.
  const [audience, setAudience] = useState<Audience>('host');
  const showHost = audience === 'host';
  const showCleaner = audience === 'cleaner';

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

  const startForAudience = () => {
    if (audience === 'cleaner') {
      if (isSignedIn) onOpenPersona('cleaner');
      else onOpenAuthModal('signup', 'cleaner');
    } else if (isSignedIn) {
      onOpenPersona('residential', 'cleaners');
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
            href="#top"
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
            <a
              href="#how-it-works"
              className="hover:text-ink transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#pricing"
              className="hover:text-ink transition-colors whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            <a
              href="#faq"
              className="hover:text-ink transition-colors whitespace-nowrap shrink-0"
            >
              FAQ
            </a>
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
              {[
                ['#how-it-works', 'How it works'],
                ['#pricing', 'Pricing'],
                ['#faq', 'FAQ'],
              ].map(([href, label]) => (
                <a
                  key={href}
                  href={href}
                  onClick={() => setMobileMenuOpen(false)}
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
      {/* Hero: who LINX connects, a Host/Cleaner switch, and a live sample of the app */}
      <section id="top" className="relative scroll-mt-20 overflow-x-clip">
        <div className="max-w-[1160px] mx-auto px-6 pt-8 pb-10 sm:pt-12 sm:pb-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-5">
            <div
              role="group"
              aria-label="Show LINX for"
              className="inline-flex rounded-full bg-surface-solid/80 border border-line p-1 shadow-2xs"
            >
              {([
                ['host', "I'm a host"],
                ['cleaner', "I'm a cleaner"],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={audience === value}
                  aria-controls="how-it-works pricing"
                  onClick={() => setAudience(value)}
                  className={`min-h-10 px-4 sm:px-5 rounded-full text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    audience === value
                      ? 'bg-accent text-white shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <h1 className="linx-hero-title text-[clamp(2.9rem,6vw,4.75rem)] leading-[0.96] font-extrabold text-ink">
              <span className="hero-word inline-block" style={{ animationDelay: '0.1s' }}>Cleaning,</span>
              <br />
              <span className="hero-word inline-block linx-hero-accent" style={{ animationDelay: '0.2s' }}>connected.</span>
            </h1>

            <p className="font-display text-lg sm:text-2xl font-semibold text-ink leading-snug max-w-[30ch]">
              LINX connects property owners and rental hosts with trusted local cleaners.
            </p>

            <p key={audience} className="audience-swap text-[15px] sm:text-base text-ink-secondary leading-relaxed max-w-[46ch]">
              {audience === 'host'
                ? 'Browse ID-checked cleaners near your home or rental, book in a few taps, and see every clean in one place.'
                : `Browse open cleaning jobs near you, claim the ones that fit your week, and keep ${cleanerKeepPct}% of each job plus all tips.`}
            </p>

            <div ref={heroCtaRef} className="pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={startForAudience}
                className="inline-flex items-center gap-2.5 px-6 py-3.5 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full linx-cta-glow active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
              >
                <span>
                  {isSignedIn
                    ? audience === 'cleaner'
                      ? 'Browse jobs'
                      : 'Find a cleaner'
                    : audience === 'cleaner'
                      ? 'Find work'
                      : 'Find a cleaner'}
                </span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <a
                href="#pricing"
                className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold text-ink bg-surface-solid hover:bg-surface-subtle border border-line rounded-full shadow-2xs transition-colors whitespace-nowrap"
              >
                {audience === 'cleaner' ? 'How pay works' : 'See pricing'}
              </a>
              {isSignedIn && (
                <p className="text-xs text-ink-muted basis-full">
                  Signed in as{' '}
                  <strong className="font-semibold text-ink">{userDisplayName || 'Member'}</strong>
                </p>
              )}
            </div>

            <ul className="flex flex-wrap gap-x-4 gap-y-2 pt-1 text-xs font-medium text-ink-secondary">
              {TRUST_POINTS.slice(0, 3).map((point) => (
                <li key={point.title} className="inline-flex items-center gap-1.5">
                  <point.icon className="w-4 h-4 text-accent" aria-hidden="true" />
                  {point.title}
                </li>
              ))}
            </ul>
          </div>

          <div id="how-it-works" className="lg:col-span-6 pb-4 scroll-mt-24">
            <HeroMatchDemo role={audience} />
          </div>
        </div>
      </section>

      <LiveNumbersRow />

      {/* One bento grid of glass tiles: small previews of what the app does */}
      <section aria-label="What LINX does" className="max-w-[1120px] mx-auto px-6 pt-2">
        <FeatureTiles role={audience} />
      </section>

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
          <p className="text-[15px] text-ink-secondary">
            A flat fee per booking or an optional monthly plan, and no hidden agency markups.
          </p>
        </div>

        <div
          ref={pricing.ref}
          className={`grid grid-cols-1 gap-5 items-stretch ${
            audience === 'host' ? 'md:grid-cols-2 max-w-3xl mx-auto audience-swap' : 'max-w-md mx-auto audience-swap'
          }`}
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
                <p className="text-sm text-ink-muted">Pay per booking, no subscription.</p>
              </div>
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
                  <span>${FIELD_LIMITS.residentialHomePassMonthly}/mo Home Pass option</span>
                </li>
              </ul>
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
              {isSignedIn ? 'Book a Home Clean' : 'Get Started'}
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
                  : onOpenAuthModal('signup', 'str_host')
              }
              className="relative w-full py-3 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full transition-colors cursor-pointer"
            >
              {isSignedIn ? 'Set Up Rental Sync' : 'Get Started'}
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
              <ul className="flex flex-wrap gap-2 text-sm text-ink-secondary border-t border-line-soft pt-5">
                <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                  <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span>All tips are yours</span>
                </li>
                <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle/70 px-3 py-1.5">
                  <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span>No lead fees</span>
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
              {isSignedIn ? 'Browse Open Jobs' : 'Get Started'}
            </button>
          </div>
          )}
        </div>

        <QuickQuote role={audience} onStart={startForAudience} />
      </section>

      <FaqSection />
      </main>

      {/* Footer: who it is for, the company, and how to reach us */}
      <footer className="border-t border-line pt-12 pb-28 sm:pb-8 mt-4 text-sm">
        <div className="max-w-[1160px] mx-auto px-6">
          <div className="grid gap-10 grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
            <div className="col-span-2 md:col-span-1 space-y-3">
              <a href="#top" className="inline-flex items-center gap-2.5">
                <LinxMark className="w-8 h-8 rounded-xl" />
                <span className="linx-wordmark text-lg font-semibold text-ink">LINX</span>
              </a>
              <p className="text-ink-muted max-w-xs leading-relaxed">
                The cleaning marketplace for New England homes and short-term rentals.
              </p>
              <p className="text-ink-muted">
                Questions?{' '}
                <a
                  href="mailto:msmall2691@gmail.com"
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
                  <a href="#how-it-works" className="hover:text-ink transition-colors">
                    How it works
                  </a>
                </li>
                <li>
                  <a href="#pricing" className="hover:text-ink transition-colors">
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
                  <a href="#faq" className="hover:text-ink transition-colors">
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
            {!isSignedIn && (
              <button
                type="button"
                onClick={() => onOpenAuthModal('signup')}
                className="text-ink font-semibold hover:text-accent transition-colors cursor-pointer"
              >
                Create an account
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Phones only: one Get started button that stays at the bottom after the hero */}
      <div
        className={`sm:hidden fixed inset-x-0 bottom-0 z-30 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-glass backdrop-blur-2xl border-t border-line-soft transition-transform duration-300 motion-reduce:transition-none ${
          showPhoneBar && !mobileMenuOpen ? 'translate-y-0' : 'translate-y-full'
        }`}
        aria-hidden={!showPhoneBar || mobileMenuOpen}
        inert={!showPhoneBar || mobileMenuOpen ? true : undefined}
      >
        <button
          type="button"
          onClick={startForAudience}
          className="w-full inline-flex items-center justify-center gap-2 min-h-12 rounded-full bg-cta text-cta-ink text-sm font-semibold linx-cta-glow active:scale-[0.98] transition-transform cursor-pointer"
        >
          {isSignedIn ? (audience === 'cleaner' ? 'Browse jobs' : 'Find a cleaner') : 'Get started'}
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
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
