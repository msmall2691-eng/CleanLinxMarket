import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Menu,
  X,
} from 'lucide-react';
import { PHOTOS } from '../data/assets';
import { BookingDemo } from './landing/BookingDemo';
import {
  CalendarSyncIcon,
  CardPayoutIcon,
  CleanerKitIcon,
  DirectChatIcon,
  DoorKeyIcon,
  HomeHostIcon,
  IdShieldIcon,
  TownPinIcon,
} from './landing/LinxIcons';
import { ServiceMap } from './landing/ServiceMap';
import { TurnoverTimeline } from './landing/TurnoverTimeline';
import {
  FIELD_LIMITS,
  NEW_ENGLAND_LOCATIONS,
  isCleanerAccountRole,
  type LegalDocumentKey,
  type UserRole,
} from '../types/linx';
import { LegalDocumentsModal } from './LegalDocumentsModal';
import { SafeImage } from './SafeImage';
import { ThemeCustomizer } from './ThemeCustomizer';
import type { WorkspaceLaunchAction, WorkspacePersona } from './WorkspaceShell';
import type { AuthModalMode } from './AuthModal';
import type { AuthErrorFeedback } from '../lib/authErrors';
import { useScrollReveal, useStaggerReveal } from '../hooks/useScrollReveal';
import { FaqSection } from './landing/FaqSection';
import { LinxMark } from './brand/LinxMark';
import { LinxBuddy } from './brand/LinxBuddy';

const HERO_PHOTOS = [PHOTOS.roomKitchen, PHOTOS.roomLiving, PHOTOS.roomBathroom, PHOTOS.roomMudroom];

// Live-looking status labels that ride along with each hero photo, in the same order.
const HERO_ROOM_STATUSES = [
  { label: 'Cleaning now · ready about 1:30 PM', dot: 'bg-[var(--linx-accent)]' },
  { label: 'Ready for 4:00 PM check-in', dot: 'bg-emerald-500' },
  { label: 'Photos checked', dot: 'bg-[var(--linx-warm)]' },
  { label: 'Ready · cleaned 12:48 PM', dot: 'bg-emerald-500' },
];

type Audience = 'both' | 'host' | 'cleaner';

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

const CUSTOMER_STEPS = [
  {
    num: '01',
    title: 'Post a job or pick a solo cleaner',
    detail: 'Use the instant quote estimator for fair pricing or browse independent cleaners by service and town.',
  },
  {
    num: '02',
    title: 'Choose fixed price or compare quotes',
    detail: 'Review verified ID, insurance, and background badges before confirming. Door codes unlock only after hiring.',
  },
  {
    num: '03',
    title: 'Track arrival & pay directly',
    detail: 'Get live check-in SMS alerts, manage recurring or Airbnb turnovers, and release payout once clean.',
  },
];

const CLEANER_STEPS = [
  {
    num: '01',
    title: 'Set your services, towns & hours',
    detail: 'Pick residential, deep clean, or turnover work and confirm weekly hours so off days stay hidden.',
  },
  {
    num: '02',
    title: 'Claim fixed jobs or send quotes',
    detail: 'See full property size, estimated clean duration, and your exact net payout before accepting any job.',
  },
  {
    num: '03',
    title: 'Keep 90% of each job, plus all tips',
    detail: 'Build repeat local clients directly with transparent 10% platform fees and automatic year-end payout logs.',
  },
];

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

  const decisionCard = useScrollReveal({ threshold: 0.1 });
  const valuePillars = useStaggerReveal(4, 0);
  const howItWorks = useScrollReveal({ threshold: 0.1 });
  const community = useScrollReveal({ threshold: 0.12 });
  const pricing = useStaggerReveal(3, 0);

  // After the pricing cards have faded in, drop their stagger delay so hover feels instant.
  const [pricingSettled, setPricingSettled] = useState(false);
  useEffect(() => {
    if (!pricing.isVisible) return;
    const t = window.setTimeout(() => setPricingSettled(true), 1200);
    return () => window.clearTimeout(t);
  }, [pricing.isVisible]);

  // Which visitor the page is tuned for. 'both' shows everything.
  // Load the other hero photos only after the page has finished loading.
  const [heroExtrasReady, setHeroExtrasReady] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    const start = () => {
      timer = window.setTimeout(() => setHeroExtrasReady(true), 600);
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
    return () => {
      window.removeEventListener('load', start);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  const [audience, setAudience] = useState<Audience>('both');
  const showHost = audience !== 'cleaner';
  const showCleaner = audience !== 'host';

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

  const startForAudience = () => {
    if (audience === 'cleaner') {
      if (isSignedIn) onOpenPersona('cleaner');
      else onOpenAuthModal('signup', 'cleaner');
    } else if (isSignedIn) {
      onOpenPersona('residential');
    } else {
      onOpenAuthModal('signup', 'residential');
    }
  };

  return (
    <div className="min-h-screen text-ink bg-canvas overflow-x-clip">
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
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('residential', 'cleaners')
                  : onOpenAuthModal('signup', 'residential')
              }
              className="hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSignedIn ? 'Find a Cleaner' : 'I need a cleaner'}
            </button>
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('cleaner')
                  : onOpenAuthModal('signup', 'cleaner')
              }
              className="hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSignedIn ? 'Browse Jobs' : "I'm a cleaner"}
            </button>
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
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  if (isSignedIn) onOpenPersona('residential', 'cleaners');
                  else onOpenAuthModal('signup', 'residential');
                }}
                className="text-left px-4 py-3 rounded-2xl hover:bg-surface-subtle cursor-pointer"
              >
                {isSignedIn ? 'Find a cleaner' : 'I need a cleaner'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  if (isSignedIn) onOpenPersona('cleaner');
                  else onOpenAuthModal('signup', 'cleaner');
                }}
                className="text-left px-4 py-3 rounded-2xl hover:bg-surface-subtle cursor-pointer"
              >
                {isSignedIn ? 'Browse jobs' : "I'm a cleaner"}
              </button>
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
      {/* Hero: copy on the left, photo in a soft rounded frame on the right */}
      <section id="top" className="relative scroll-mt-20 overflow-x-clip">
        <div className="max-w-[1160px] mx-auto px-6 pt-10 pb-10 sm:pt-14 sm:pb-12 lg:pt-16 lg:pb-14 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-5">
            <p className="inline-flex items-center gap-2 rounded-full bg-accent-soft border border-accent-line/60 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-accent">
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[var(--linx-warm)]" />
              The Cleaning Marketplace
            </p>

            <h1 className="linx-hero-title text-[clamp(2.9rem,6vw,4.75rem)] leading-[0.96] font-extrabold text-ink">
              <span className="hero-word inline-block" style={{ animationDelay: '0.1s' }}>Cleaning,</span>
              <br />
              <span className="hero-word inline-block linx-hero-accent" style={{ animationDelay: '0.2s' }}>connected.</span>
            </h1>

            <p className="font-display text-lg sm:text-2xl font-semibold text-ink leading-snug">
              Find cleaning. Find work. Connect directly.
            </p>

            <p className="text-[15px] sm:text-base text-ink-secondary leading-relaxed max-w-[48ch]">
              A modern marketplace connecting homeowners, property managers, and independent cleaners through direct bookings, flexible work opportunities, and smarter cleaning management.
            </p>

            <div className="pt-1 flex flex-wrap items-center gap-3">
              {isSignedIn ? (
                <button
                  type="button"
                  onClick={() => onOpenPersona(defaultSignedInPersona)}
                  className="inline-flex items-center gap-2.5 px-6 py-3.5 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full linx-cta-glow active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                >
                  <span>Open Your Workspace</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenAuthModal('signup', 'residential')}
                    className="inline-flex items-center gap-2.5 px-6 py-3.5 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full linx-cta-glow active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <span>I need a cleaner</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuthModal('signup', 'cleaner')}
                    className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold text-ink bg-surface-solid hover:bg-surface-subtle border border-line rounded-full shadow-2xs active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <span>I'm a cleaner</span>
                  </button>
                </>
              )}

              {isSignedIn && (
                <p className="text-xs text-ink-muted">
                  Signed in as{' '}
                  <strong className="font-semibold text-ink">
                    {userDisplayName || 'Member'}
                  </strong>
                </p>
              )}
            </div>
          </div>

          {/* Photo frame with the room carousel, plus the real booking screen in a phone frame */}
          <div className="lg:col-span-6 relative pb-6 sm:pb-8">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-6 rounded-[40px] blur-3xl opacity-70"
              style={{
                background:
                  'radial-gradient(60% 60% at 70% 30%, var(--linx-ambient-a), transparent 70%), radial-gradient(50% 50% at 20% 80%, var(--linx-ambient-b), transparent 70%)',
              }}
            />
            <div
              aria-hidden="true"
              className="relative ml-auto w-[84%] sm:w-[86%] rounded-[28px] overflow-hidden border border-line bg-surface-muted shadow-[0_30px_70px_-30px_rgba(15,23,42,0.35)] aspect-[4/5] sm:aspect-[4/3]"
            >
              {HERO_PHOTOS.map((p, i) => {
                const status = HERO_ROOM_STATUSES[i];
                // One wrapper per slide that never remounts, so each photo and its label
                // share one animation clock even though photos 2-4 load after the page does.
                return (
                  <div key={i} className="hero-carousel-item">
                    {i === 0 || heroExtrasReady ? (
                      <SafeImage
                        src={p.src}
                        srcSet={p.srcSet}
                        sizes="(min-width: 1024px) 560px, 90vw"
                        width={p.width}
                        height={p.height}
                        loading={i === 0 ? 'eager' : 'lazy'}
                        fetchPriority={i === 0 ? 'high' : 'low'}
                        alt=""
                        fallbackLabel=""
                        className="w-full h-full object-cover object-center"
                      />
                    ) : null}
                    {status ? (
                      <span className="hero-status-chip absolute right-3 top-3 sm:right-4 sm:top-4 inline-flex items-center gap-2 rounded-full bg-white/92 dark:bg-[#0B1220]/85 backdrop-blur px-3 py-1.5 text-xs font-semibold text-[#121212] dark:text-white shadow-[0_8px_24px_-12px_rgba(15,23,42,0.45)]">
                        <span className={`w-2 h-2 rounded-full ${status.dot}`} />
                        {status.label}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <figure className="phone-frame absolute left-0 bottom-0 w-[42%] sm:w-[34%] max-w-[230px] z-10">
              <div className="rounded-[2rem] bg-[#0B1220] p-[6px] sm:p-2 shadow-[0_30px_60px_-20px_rgba(11,18,32,0.55)] ring-1 ring-white/10">
                <div className="relative rounded-[1.6rem] overflow-hidden bg-white aspect-[9/18.5] flex flex-col">
                  <span
                    aria-hidden="true"
                    className="shrink-0 h-[22px] sm:h-[26px] flex items-center justify-center bg-white"
                  >
                    <span className="w-[34%] h-[12px] sm:h-[14px] rounded-full bg-[#0B1220]" />
                  </span>
                  <BookingDemo />
                </div>
              </div>
              <figcaption className="sr-only">
                A short demo of the LINX app: a host picks Sarah, a cleaner eligible for
                instant booking, for a Saturday turnover at a sample cottage, and the booking
                is confirmed at $170.
              </figcaption>
            </figure>

            <div className="absolute right-3 bottom-0 sm:right-4 sm:bottom-2 soft-card rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center gap-3 max-w-[220px] sm:max-w-[250px] z-10">
              <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Check className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="leading-tight">
                <p className="font-display text-sm sm:text-base font-semibold text-ink">
                  Keep {cleanerKeepPct}% of each job, plus all tips
                </p>
                <p className="text-xs text-ink-muted mt-0.5">For independent cleaners</p>
              </div>
            </div>

            <div className="hidden sm:flex absolute right-5 top-5 soft-card rounded-full pl-2 pr-3.5 py-1.5 items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-accent-soft text-accent flex items-center justify-center">
                <TownPinIcon className="w-3.5 h-3.5" />
              </span>
              <span className="text-xs font-semibold text-ink">New England pros nearby</span>
            </div>
          </div>
        </div>
      </section>

      {/* Trust strip: what the app actually does to keep both sides safe */}
      <section aria-label="Why people trust LINX" className="max-w-[1120px] mx-auto px-6 pb-6 sm:pb-8">
        <ul className="soft-card rounded-3xl grid grid-cols-2 lg:grid-cols-4 divide-line-soft lg:divide-x">
          {TRUST_POINTS.map((point) => (
            <li key={point.title} className="flex items-start gap-3 px-4 py-4 sm:px-5">
              <span className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <point.icon className="w-[18px] h-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0 leading-tight">
                <p className="text-[13px] sm:text-sm font-semibold text-ink">{point.title}</p>
                <p className="text-xs text-ink-muted mt-1">{point.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Two clear paths: "What brings you to Linx?" */}
      <section
        ref={decisionCard.ref}
        id="choose-path"
        aria-labelledby="choose-path-heading"
        className={`relative z-20 max-w-[1120px] mx-auto px-6 scroll-mt-24 reveal-blur ${decisionCard.isVisible ? 'reveal-visible' : ''}`}
      >
        <div className="soft-card rounded-[28px] p-5 sm:p-7 grid grid-cols-1 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,2fr)] gap-5 lg:gap-8 items-center">
          <div className="space-y-1 text-center lg:text-left">
            <LinxBuddy className="w-20 sm:w-24 h-auto mx-auto lg:mx-0 mb-2 text-ink" />
            <h2
              id="choose-path-heading"
              className="font-display text-2xl sm:text-[28px] font-semibold text-ink"
            >
              What brings you to LINX?
            </h2>
            <p className="text-sm text-ink-muted">
              Pick one and the page below will fit you.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
            {/* Option 1: Customers (Homeowners & Property Managers) */}
            <button
              type="button"
              aria-pressed={audience === 'host'}
              aria-controls="how-it-works pricing"
              onClick={() => setAudience(audience === 'host' ? 'both' : 'host')}
              className={`group relative rounded-2xl border p-4 sm:p-5 ${
                audience === 'host'
                  ? 'bg-accent-soft border-accent ring-2 ring-accent/30'
                  : audience === 'cleaner'
                    ? 'bg-surface-subtle/60 border-line opacity-80 hover:opacity-100'
                    : 'bg-accent-soft/60 hover:bg-accent-soft border-accent-line/60 hover:border-accent'
              } text-left transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 cursor-pointer flex items-center gap-4`}
            >
              <span className="w-12 h-12 rounded-2xl bg-surface-solid text-accent border border-accent-line/60 flex items-center justify-center shadow-2xs shrink-0 group-hover:scale-105 transition-transform duration-300">
                <HomeHostIcon className="w-6 h-6" />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-display text-lg font-semibold text-ink">
                  I need cleaning
                </p>
                <p className="text-sm text-ink-secondary leading-snug">
                  Homeowners &amp; property managers — book home cleans, deep cleans, or Airbnb turnovers.
                </p>
              </div>
              <span
                aria-hidden="true"
                className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors shadow-2xs shrink-0 ${
                  audience === 'host'
                    ? 'bg-accent border-accent text-white'
                    : 'bg-surface-solid border-line group-hover:border-accent group-hover:bg-accent group-hover:text-white text-ink-secondary'
                }`}
              >
                {audience === 'host' ? <Check className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
              </span>
            </button>

            {/* Option 2: Cleaners */}
            <button
              type="button"
              aria-pressed={audience === 'cleaner'}
              aria-controls="how-it-works pricing"
              onClick={() => setAudience(audience === 'cleaner' ? 'both' : 'cleaner')}
              className={`group relative rounded-2xl border p-4 sm:p-5 text-left transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 cursor-pointer flex items-center gap-4 ${
                audience === 'cleaner'
                  ? 'bg-emerald-500/[0.12] border-emerald-500 ring-2 ring-emerald-500/30'
                  : audience === 'host'
                    ? 'bg-surface-subtle/60 border-line opacity-80 hover:opacity-100'
                    : 'bg-emerald-500/[0.07] hover:bg-emerald-500/[0.12] border-emerald-500/25 hover:border-emerald-500/60'
              }`}
            >
              <span className="w-12 h-12 rounded-2xl bg-surface-solid text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 flex items-center justify-center shadow-2xs shrink-0 group-hover:scale-105 transition-transform duration-300">
                <CleanerKitIcon className="w-6 h-6" />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-display text-lg font-semibold text-ink">
                  I’m a cleaner
                </p>
                <p className="text-sm text-ink-secondary leading-snug">
                  Browse open local jobs, set your own schedule, and keep {cleanerKeepPct}% + 100% of direct tips.
                </p>
              </div>
              <span
                aria-hidden="true"
                className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors shadow-2xs shrink-0 ${
                  audience === 'cleaner'
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-surface-solid border-line group-hover:border-emerald-700 group-hover:bg-emerald-700 group-hover:text-white text-ink-secondary'
                }`}
              >
                {audience === 'cleaner' ? <Check className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
              </span>
            </button>
          </div>

          <div
            aria-live="polite"
            className={`lg:col-span-2 flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4 ${
              audience === 'both' ? 'hidden' : 'audience-swap'
            }`}
          >
            <p className="text-sm text-ink-secondary">
              {audience === 'cleaner'
                ? 'Showing how LINX works for cleaners.'
                : audience === 'host'
                  ? 'Showing how LINX works for homeowners and hosts.'
                  : ''}{' '}
              <button
                type="button"
                onClick={() => setAudience('both')}
                className="font-semibold text-accent hover:underline cursor-pointer"
              >
                Show both
              </button>
            </p>
            <button
              type="button"
              onClick={startForAudience}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                audience === 'cleaner'
                  ? 'text-white bg-emerald-700 hover:bg-emerald-800'
                  : 'text-cta-ink bg-cta hover:bg-cta-hover'
              }`}
            >
              <span>
                {isSignedIn
                  ? audience === 'cleaner'
                    ? 'Open the job board'
                    : 'Open your workspace'
                  : audience === 'cleaner'
                    ? 'Sign up as a cleaner'
                    : 'Sign up to book'}
              </span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Feature cards */}
      <section aria-label="Why LINX" className="max-w-[1120px] mx-auto px-6 pt-6 sm:pt-8">
        <div ref={valuePillars.ref} className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {[
            { icon: IdShieldIcon, title: 'Clear verification', desc: 'Separate ID, background, and insurance checks—plus locked door codes.' },
            { icon: DirectChatIcon, title: 'Direct connections', desc: 'Message and book solo pros directly with transparent platform fees.' },
            { icon: CalendarSyncIcon, title: 'Smarter scheduling', desc: 'Instant quotes, weekly cleaner hours, and optional Airbnb & iCal sync.' },
            { icon: TownPinIcon, title: 'Built for local work', desc: 'Live map, distance filters, and reliable New England pros nearby.' },
          ].map((pillar, i) => (
            <div
              key={pillar.title}
              className={`${i % 2 === 0 ? 'reveal-left' : 'reveal-right'} ${valuePillars.isVisible ? 'reveal-visible' : ''}`}
              style={{ transitionDelay: `${valuePillars.delays[i]}ms` }}
            >
            <div className="soft-card soft-card-hover h-full rounded-3xl p-4 sm:p-6 flex flex-col items-start gap-3">
              <span className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${i === 1 ? 'bg-[var(--linx-warm-soft)] text-[var(--linx-warm-ink)]' : 'bg-accent-soft text-accent'}`}>
                <pillar.icon className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="space-y-1.5 sm:space-y-2">
                <h3 className="font-display text-base sm:text-lg font-semibold text-ink leading-snug">
                  {pillar.title}
                </h3>
                <p className="text-sm text-ink-secondary leading-relaxed">
                  {pillar.desc}
                </p>
              </div>
            </div>
            </div>
          ))}
        </div>
      </section>

      {/* In practice: a turnover day on the calendar, and the towns on Linx */}
      <section
        aria-label="How LINX fits your week"
        className="max-w-[1120px] mx-auto px-6 pt-4 sm:pt-6"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 soft-card rounded-3xl p-5 sm:p-7 flex flex-col gap-5">
            <div className="space-y-2">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
                <CalendarSyncIcon className="w-3.5 h-3.5" />
                Airbnb, VRBO &amp; iCal sync
              </p>
              <h2 className="font-display text-2xl sm:text-[28px] leading-tight font-semibold text-ink">
                Every checkout lines up with a clean.
              </h2>
              <p className="text-sm sm:text-[15px] text-ink-secondary leading-relaxed max-w-[52ch]">
                Sync your booking calendar and LINX finds the gap between guests, so each clean
                fits before the next check-in.
              </p>
            </div>
            <TurnoverTimeline />
            <ul className="mt-auto flex flex-wrap gap-2 text-xs text-ink-secondary">
              <li className="rounded-full border border-line px-3 py-1">30 min buffer after checkout</li>
              <li className="rounded-full border border-line px-3 py-1">About 3 hours for 2 bd / 1 ba</li>
              <li className="rounded-full border border-line px-3 py-1">Same-day turnovers flagged</li>
            </ul>
          </div>

          <div className="lg:col-span-5 soft-card rounded-3xl p-5 sm:p-7 flex flex-col gap-4">
            <div className="space-y-2">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
                <TownPinIcon className="w-3.5 h-3.5" />
                Where LINX works
              </p>
              <h2 className="font-display text-2xl sm:text-[28px] leading-tight font-semibold text-ink">
                {NEW_ENGLAND_LOCATIONS.length} towns across New England.
              </h2>
              <p className="text-sm sm:text-[15px] text-ink-secondary leading-relaxed">
                From Bar Harbor to Westport. Hosts and cleaners find each other by town and distance.
              </p>
            </div>
            <ServiceMap className="mt-auto mx-auto w-full max-w-[300px]" />
          </div>
        </div>
      </section>

      {/* How It Works: two soft cards with numbered steps */}
      <section
        ref={howItWorks.ref}
        id="how-it-works"
        className="max-w-[1120px] mx-auto px-6 py-14 sm:py-16 space-y-8 scroll-mt-20"
      >
        <div className="text-center max-w-xl mx-auto space-y-3">
          <p className="inline-flex items-center rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-accent">
            How LINX Works
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-ink">
            {audience === 'host'
              ? 'Booking a clean, step by step.'
              : audience === 'cleaner'
                ? 'Finding work, step by step.'
                : 'Simple for both sides of the clean.'}
          </h2>
        </div>

        <div
          key={audience}
          className={`grid grid-cols-1 gap-5 ${audience === 'both' ? 'lg:grid-cols-2' : 'max-w-2xl mx-auto audience-swap'}`}
        >
          {/* Customer Journey */}
          {showHost && (
          <div
            className={`rounded-[28px] p-6 sm:p-7 flex flex-col gap-6 border border-accent-line/50 reveal-left ${howItWorks.isVisible ? 'reveal-visible' : ''}`}
            style={{
              background:
                'linear-gradient(160deg, var(--linx-accent-soft) 0%, var(--linx-surface-solid) 75%)',
              boxShadow: 'var(--linx-card-shadow)',
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">
                  For Homeowners &amp; Hosts
                </p>
                <h3 className="font-display text-xl sm:text-2xl font-semibold text-ink mt-1">
                  Book and manage cleans with clarity
                </h3>
              </div>
            </div>
            <ol className="space-y-3">
              {CUSTOMER_STEPS.map((step, i) => (
                <li key={step.num} className="flex items-start gap-4 rounded-2xl bg-surface-solid/80 border border-line-soft p-4">
                  <span
                    className={`w-8 h-8 rounded-full bg-accent text-white text-sm font-semibold flex items-center justify-center shrink-0 tabular-nums ${howItWorks.isVisible ? 'step-pop' : ''}`}
                    style={{ animationDelay: `${0.3 + i * 0.15}s` }}
                  >
                    {i + 1}
                  </span>
                  <div className="space-y-1">
                    <p className="text-[15px] font-semibold text-ink">{step.title}</p>
                    <p className="text-sm text-ink-secondary leading-relaxed">{step.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-auto">
                <button
                  type="button"
                  onClick={() =>
                    isSignedIn
                      ? onOpenPersona('residential', 'post_job')
                      : onOpenAuthModal('signup', 'residential')
                  }
                  className="inline-flex items-center justify-center gap-1.5 min-h-11 px-5 py-2.5 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full whitespace-nowrap transition-colors cursor-pointer"
                >
                  <span>{isSignedIn ? 'Get a quote' : 'Get started'}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
            </div>
          </div>
          )}

          {/* Cleaner Journey */}
          {showCleaner && (
          <div
            className={`rounded-[28px] p-6 sm:p-7 flex flex-col gap-6 border border-emerald-500/25 reveal-right ${howItWorks.isVisible ? 'reveal-visible' : ''}`}
            style={{
              background:
                'linear-gradient(160deg, rgba(16, 185, 129, 0.09) 0%, var(--linx-surface-solid) 75%)',
              boxShadow: 'var(--linx-card-shadow)',
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-400">
                  For Independent Cleaners
                </p>
                <h3 className="font-display text-xl sm:text-2xl font-semibold text-ink mt-1">
                  Pick the jobs that fit your week
                </h3>
              </div>
            </div>
            <ol className="space-y-3">
              {CLEANER_STEPS.map((step, i) => (
                <li key={step.num} className="flex items-start gap-4 rounded-2xl bg-surface-solid/80 border border-line-soft p-4">
                  <span
                    className={`w-8 h-8 rounded-full bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center shrink-0 tabular-nums ${howItWorks.isVisible ? 'step-pop' : ''}`}
                    style={{ animationDelay: `${0.3 + i * 0.15}s` }}
                  >
                    {i + 1}
                  </span>
                  <div className="space-y-1">
                    <p className="text-[15px] font-semibold text-ink">{step.title}</p>
                    <p className="text-sm text-ink-secondary leading-relaxed">{step.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-auto">
                <button
                  type="button"
                  onClick={() =>
                    isSignedIn
                      ? onOpenPersona('cleaner')
                      : onOpenAuthModal('signup', 'cleaner')
                  }
                  className="inline-flex items-center justify-center gap-1.5 min-h-11 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-full whitespace-nowrap transition-colors cursor-pointer"
                >
                  <span>{isSignedIn ? 'Open board' : 'Get started'}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
            </div>
          </div>
          )}
        </div>
      </section>

      {/* Community & short-term rental showcase, framed as one soft panel */}
      <section id="community" className="max-w-[1120px] mx-auto px-6 scroll-mt-20">
        <div
          ref={community.ref}
          className="soft-card rounded-[32px] p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center"
        >
          <div className={`lg:col-span-6 reveal-left ${community.isVisible ? 'reveal-visible' : ''}`}>
            <div className="rounded-[24px] overflow-hidden aspect-[16/10] lg:aspect-[5/4]">
              <SafeImage
                src={PHOTOS.coastalLighthouse.src}
                srcSet={PHOTOS.coastalLighthouse.srcSet}
                sizes="(min-width: 1024px) 540px, 92vw"
                width={PHOTOS.coastalLighthouse.width}
                height={PHOTOS.coastalLighthouse.height}
                alt="New England coastal lighthouse overlooking the Atlantic at sunset"
                fallbackLabel="New England Coastal Community"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className={`lg:col-span-6 space-y-5 px-3 pb-5 lg:px-2 lg:pb-0 lg:pr-8 reveal-right ${community.isVisible ? 'reveal-visible' : ''}`}>
            <p className="inline-flex items-center rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-accent">
              A Stronger Cleaning Community
            </p>

            <h2 className="linx-hero-title text-3xl sm:text-4xl leading-[1.04] font-semibold text-ink">
              A marketplace built for you.
            </h2>

            <p className="text-[15px] sm:text-base text-ink-secondary leading-relaxed max-w-[46ch]">
              Whether you’re booking regular home care, automating short-term rental turnovers with Airbnb &amp; iCal sync, or running your own independent cleaning business, LINX keeps schedules, access codes, and payouts in one place.
            </p>

            <div className="pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  isSignedIn
                    ? onOpenPersona(defaultSignedInPersona)
                    : onOpenAuthModal('signup', 'residential')
                }
                className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
              >
                <span>{isSignedIn ? 'Open Workspace' : 'Get Started'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() =>
                  isSignedIn
                    ? onOpenPersona('str_host', 'ical_sync')
                    : onOpenAuthModal('signup', 'str_host')
                }
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-ink bg-surface-solid hover:bg-surface-subtle border border-line rounded-full transition-colors cursor-pointer whitespace-nowrap"
              >
                <CalendarSyncIcon className="w-4 h-4" />
                <span>See Airbnb &amp; iCal Sync</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Transparent Pricing: Clear Separation of Subscriptions vs. Transaction Fees */}
      <section
        id="pricing"
        className="max-w-[1120px] mx-auto px-6 py-14 sm:py-16 space-y-8 scroll-mt-20"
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
            audience === 'both'
              ? 'md:grid-cols-3'
              : audience === 'host'
                ? 'md:grid-cols-2 max-w-3xl mx-auto audience-swap'
                : 'max-w-md mx-auto audience-swap'
          }`}
        >
          {/* Homeowners */}
          {showHost && (
          <div
            className={`soft-card soft-card-hover rounded-[28px] p-6 sm:p-7 flex flex-col justify-between gap-7 reveal-base ${pricing.isVisible ? 'reveal-visible' : ''} ${pricingSettled ? 'reveal-settled' : ''}`}
            style={pricingSettled ? undefined : { transitionDelay: `${pricing.delays[0]}ms` }}
          >
            <div className="space-y-5">
              <div className="space-y-2">
                <p className="inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">Homeowners</p>
                <p className="text-sm text-ink-muted">
                  Per-booking fee · $0/mo subscription
                </p>
              </div>
              <p className="linx-kpi text-5xl font-semibold text-ink">
                ${FIELD_LIMITS.residentialPerJobFee}
                <span className="font-sans text-sm font-medium tracking-normal text-ink-muted">
                  {' '}flat / booking
                </span>
              </p>
              <ul className="space-y-2.5 text-sm text-ink-secondary border-t border-line-soft pt-5">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Flat ${FIELD_LIMITS.residentialPerJobFee} fee per booking regardless of clean size (or ${FIELD_LIMITS.residentialHomePassMonthly}/mo Home Pass for $0 booking fees)</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Instant quote estimator, direct profile bookings &amp; SMS alerts included</span>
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
            className={`relative overflow-hidden glass-focal text-white rounded-[28px] p-6 sm:p-7 flex flex-col justify-between gap-7 soft-card-hover reveal-base ${pricing.isVisible ? 'reveal-visible' : ''} ${pricingSettled ? 'reveal-settled' : ''}`}
            style={pricingSettled ? undefined : { transitionDelay: `${pricing.delays[1]}ms` }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full blur-3xl"
              style={{ backgroundColor: 'var(--linx-focal-glow)' }}
            />
            <div className="relative space-y-5">
              <div className="space-y-2">
                <p className="inline-flex rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-semibold text-[var(--linx-warm-line)]">Short-Term Rental Add-On</p>
                <p className="text-sm text-slate-300">
                  Host software subscription · $0 booking fees
                </p>
              </div>
              <p className="linx-kpi text-5xl font-semibold text-white">
                ${FIELD_LIMITS.strMonthlyFeePerProperty}
                <span className="font-sans text-sm font-medium tracking-normal text-slate-300">
                  {' '}/ property / mo
                </span>
              </p>
              <ul className="space-y-2.5 text-sm text-slate-200 border-t border-white/10 pt-5">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[var(--linx-warm-line)] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Replaces per-booking host fees—$0 booking surcharge on synced turnovers</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[var(--linx-warm-line)] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Airbnb/VRBO iCal &amp; Google Calendar auto-sync, locked door codes &amp; SMS alerts included</span>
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
              className="relative w-full py-3 text-sm font-semibold text-[#0B1220] bg-white hover:bg-slate-100 rounded-full transition-colors cursor-pointer"
            >
              {isSignedIn ? 'Set Up Rental Sync' : 'Get Started'}
            </button>
          </div>
          )}

          {/* Independent Cleaners */}
          {showCleaner && (
          <div
            className={`soft-card soft-card-hover rounded-[28px] p-6 sm:p-7 flex flex-col justify-between gap-7 reveal-base ${pricing.isVisible ? 'reveal-visible' : ''} ${pricingSettled ? 'reveal-settled' : ''}`}
            style={pricingSettled ? undefined : { transitionDelay: `${pricing.delays[2]}ms` }}
          >
            <div className="space-y-5">
              <div className="space-y-2">
                <p className="inline-flex rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  Independent Cleaners
                </p>
                <p className="text-sm text-ink-muted">
                  $0/mo to join · transaction fee only when paid
                </p>
              </div>
              <p className="linx-kpi text-5xl font-semibold text-ink">
                {FIELD_LIMITS.flatCleanerFeePct}%
                <span className="font-sans text-sm font-medium tracking-normal text-ink-muted">
                  {' '}platform fee
                </span>
              </p>
              <ul className="space-y-2.5 text-sm text-ink-secondary border-t border-line-soft pt-5">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Keep {cleanerKeepPct}% of every completed job (board or direct profile booking), plus all tips</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>No subscription, no lead fees, and SMS job updates included</span>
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
              className="w-full py-3 text-sm font-semibold text-ink bg-surface-solid border border-line hover:bg-emerald-700 hover:border-emerald-700 hover:text-white rounded-full transition-colors cursor-pointer"
            >
              {isSignedIn ? 'Browse Open Jobs' : 'Get Started'}
            </button>
          </div>
          )}
        </div>
      </section>

      <FaqSection />
      </main>

      {/* Footer: who it is for, the company, and how to reach us */}
      <footer className="border-t border-line pt-12 pb-8 mt-4 text-sm">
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

      {legalModalTab && (
        <LegalDocumentsModal
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
        />
      )}
    </div>
  );
}
