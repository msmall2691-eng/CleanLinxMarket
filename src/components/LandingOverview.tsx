import { useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  Calendar,
  Check,
  Home,
  MapPin,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { ASSETS } from '../data/assets';
import {
  FIELD_LIMITS,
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
import { useScrollReveal, useStaggerReveal, useCountUp, useParallax } from '../hooks/useScrollReveal';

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
    title: 'Keep 90% + 100% of tips',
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
  const valuePillars = useStaggerReveal(4, 150);
  const howItWorks = useScrollReveal({ threshold: 0.1 });
  const community = useScrollReveal({ threshold: 0.12 });
  const pricing = useStaggerReveal(3, 180);

  return (
    <div className="min-h-screen text-ink bg-canvas">
      {/* Clean 3-Zone Top Navigation */}
      <header className="sticky top-0 z-30 bg-glass backdrop-blur-2xl border-b border-line-soft">
        <div className="max-w-[1160px] mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <span className="w-9 h-9 rounded-xl bg-cta text-cta-ink linx-wordmark font-semibold text-base flex items-center justify-center shadow-xs">
              L
            </span>
            <span className="linx-wordmark text-xl font-semibold text-ink">
              Linx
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
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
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
                  className="hidden sm:inline-flex px-5 py-2 text-xs font-semibold text-ink bg-surface-solid hover:bg-surface-subtle border border-line rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => onOpenAuthModal('signup', 'residential')}
                  className="px-5 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full active:scale-[0.98] disabled:opacity-60 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Get Started
                </button>
              </>
            )}
          </div>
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

      {/* Full-Bleed Sunlit Hero Section */}
      <section id="top" className="relative overflow-hidden">
        {/* Animated Room Carousel — cycles through real product shots */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute inset-y-0 right-0 w-full lg:w-[72%]">
            {[ASSETS.roomKitchen, ASSETS.roomLiving, ASSETS.roomBathroom, ASSETS.roomMudroom].map(
              (src, i) => (
                <SafeImage
                  key={i}
                  src={src}
                  alt=""
                  fallbackLabel=""
                  className="hero-carousel-item w-full h-full object-cover object-center"
                />
              ),
            )}
          </div>

          {/* Floating ambient accent blobs */}
          <div
            className="float-blob absolute top-16 right-[18%] w-72 h-72 rounded-full opacity-[0.07] blur-3xl"
            style={{ backgroundColor: 'var(--linx-accent)' }}
          />
          <div
            className="float-blob-alt absolute bottom-20 right-[8%] w-56 h-56 rounded-full opacity-[0.05] blur-3xl"
            style={{ backgroundColor: 'var(--linx-accent)' }}
          />
          {/* Soft atmospheric left-to-right canvas veil matching light & dark modes */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(95deg, var(--linx-canvas) 0%, var(--linx-canvas) 36%, color-mix(in srgb, var(--linx-canvas) 82%, transparent) 52%, color-mix(in srgb, var(--linx-canvas) 14%, transparent) 72%, transparent 100%)',
            }}
          />
          {/* Subtle bottom blend into canvas */}
          <div
            className="absolute inset-x-0 bottom-0 h-28"
            style={{
              background:
                'linear-gradient(to top, var(--linx-canvas) 0%, transparent 100%)',
            }}
          />
        </div>

        {/* Hero Copy Column */}
        <div className="relative z-10 max-w-[1160px] mx-auto px-6 pt-12 pb-24 sm:pt-16 sm:pb-28 lg:pt-20 lg:pb-32">
          <div className="max-w-[540px] space-y-5">
            <div className="flex items-center gap-4">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accent whitespace-nowrap">
                The Cleaning Marketplace
              </p>
              <span
                aria-hidden="true"
                className="h-px flex-1 max-w-[120px] bg-accent-line line-shimmer"
              />
            </div>

            <h1 className="linx-hero-title text-[clamp(2.85rem,5.5vw,4.5rem)] leading-[0.98] font-semibold text-ink">
              <span className="hero-word inline-block" style={{ animationDelay: '0.1s' }}>Cleaning,</span>
              <br />
              <span className="hero-word inline-block" style={{ animationDelay: '0.35s' }}>connected.</span>
            </h1>

            <p className="font-display text-base sm:text-xl font-medium text-ink leading-snug pt-1">
              Find cleaning. Find work. Connect directly.
            </p>

            <p className="text-sm sm:text-base text-ink-secondary leading-relaxed max-w-[46ch]">
              A modern marketplace connecting homeowners, property managers, and independent cleaners through direct bookings, flexible work opportunities, and smarter cleaning management.
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              {isSignedIn ? (
                <button
                  type="button"
                  onClick={() => onOpenPersona(defaultSignedInPersona)}
                  className="inline-flex items-center gap-2.5 px-6 py-3.5 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full shadow-[0_12px_30px_-10px_rgba(11,18,32,0.4)] active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                >
                  <span>Open Your Workspace</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenAuthModal('signup', 'residential')}
                    className="inline-flex items-center gap-2.5 px-6 py-3.5 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full shadow-[0_12px_30px_-10px_rgba(11,18,32,0.4)] active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <span>I need a cleaner</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuthModal('signup', 'cleaner')}
                    className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-semibold text-ink bg-surface-solid/95 hover:bg-surface-subtle border border-line rounded-full active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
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
        </div>
      </section>

      {/* Overlapping Decision Card: "What brings you to Linx?" */}
      <section
        ref={decisionCard.ref}
        id="choose-path"
        aria-labelledby="choose-path-heading"
        className={`relative z-20 max-w-[1040px] mx-auto px-6 -mt-14 sm:-mt-16 scroll-mt-24 reveal-blur ${decisionCard.isVisible ? 'reveal-visible' : ''}`}
      >
        <div className="bg-surface-solid border border-line rounded-[28px] p-6 sm:p-9 shadow-[0_24px_64px_-24px_rgba(15,23,42,0.16)] dark:shadow-[0_24px_64px_-20px_rgba(0,0,0,0.65)] space-y-6">
          <div className="text-center space-y-1">
            <h2
              id="choose-path-heading"
              className="font-display text-2xl sm:text-3xl font-semibold text-ink"
            >
              What brings you to Linx?
            </h2>
            <p className="text-xs text-ink-muted">
              {isSignedIn ? 'Switch to a different workspace.' : 'Create an account to get started.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
            {/* Option 1: Customers (Homeowners & Property Managers) */}
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('residential')
                  : onOpenAuthModal('signup', 'residential')
              }
              className="group relative rounded-2xl bg-accent-soft/55 hover:bg-accent-soft border border-accent-line/65 hover:border-accent px-6 py-7 text-center transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 cursor-pointer flex flex-col items-center justify-center gap-2.5"
            >
              <span className="w-12 h-12 rounded-2xl bg-surface-solid text-accent border border-accent-line/60 flex items-center justify-center shadow-2xs group-hover:scale-110 transition-transform duration-300">
                <Home className="w-6 h-6" aria-hidden="true" />
              </span>
              <div className="space-y-1 max-w-[32ch]">
                <p className="font-display text-lg font-semibold text-ink">
                  I need cleaning
                </p>
                <p className="text-xs sm:text-sm text-ink-secondary leading-snug">
                  Homeowners &amp; property managers — book home cleans, deep cleans, or Airbnb turnovers.
                </p>
              </div>
              <span
                aria-hidden="true"
                className="sm:absolute sm:right-5 sm:top-1/2 sm:-translate-y-1/2 w-9 h-9 rounded-full bg-surface-solid border border-line group-hover:border-accent group-hover:text-accent text-ink-secondary flex items-center justify-center transition-colors shadow-2xs mt-1 sm:mt-0"
              >
                <ArrowRight className="w-4 h-4" />
              </span>
            </button>

            {/* Option 2: Cleaners */}
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('cleaner')
                  : onOpenAuthModal('signup', 'cleaner')
              }
              className="group relative rounded-2xl bg-accent-soft/55 hover:bg-accent-soft border border-accent-line/65 hover:border-accent px-6 py-7 text-center transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 cursor-pointer flex flex-col items-center justify-center gap-2.5"
            >
              <span className="w-12 h-12 rounded-2xl bg-surface-solid text-accent border border-accent-line/60 flex items-center justify-center shadow-2xs group-hover:scale-110 transition-transform duration-300">
                <Briefcase className="w-6 h-6" aria-hidden="true" />
              </span>
              <div className="space-y-1 max-w-[32ch]">
                <p className="font-display text-lg font-semibold text-ink">
                  I’m a cleaner
                </p>
                <p className="text-xs sm:text-sm text-ink-secondary leading-snug">
                  Browse open local jobs, set your own schedule, and keep {cleanerKeepPct}% + 100% of direct tips.
                </p>
              </div>
              <span
                aria-hidden="true"
                className="sm:absolute sm:right-5 sm:top-1/2 sm:-translate-y-1/2 w-9 h-9 rounded-full bg-surface-solid border border-line group-hover:border-accent group-hover:text-accent text-ink-secondary flex items-center justify-center transition-colors shadow-2xs mt-1 sm:mt-0"
              >
                <ArrowRight className="w-4 h-4" />
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* 4-Column Value Pillar Strip with Hairline Dividers */}
      <section aria-label="Why Linx" className="max-w-[1080px] mx-auto px-6 py-14 sm:py-16">
        <div ref={valuePillars.ref} className="grid grid-cols-2 lg:grid-cols-4 gap-y-8 lg:divide-x divide-line">
          {[
            { icon: ShieldCheck, title: 'Clear Verification', desc: 'Separate ID, background, and insurance checks—plus locked door codes.' },
            { icon: Zap, title: 'Direct Connections', desc: 'Message and book solo pros directly with transparent platform fees.' },
            { icon: Calendar, title: 'Smarter Scheduling', desc: 'Instant quotes, weekly cleaner hours, and optional Airbnb & iCal sync.' },
            { icon: MapPin, title: 'Built for Local Work', desc: 'Live map, distance filters, and reliable New England pros nearby.' },
          ].map((pillar, i) => (
            <div
              key={pillar.title}
              className={`px-4 flex flex-col items-center text-center gap-2.5 ${i % 2 === 0 ? 'reveal-left' : 'reveal-right'} ${valuePillars.isVisible ? 'reveal-visible' : ''}`}
              style={{ transitionDelay: `${valuePillars.delays[i]}ms` }}
            >
              <span className="w-12 h-12 rounded-full bg-accent-soft text-accent flex items-center justify-center group-hover:scale-110 transition-transform">
                <pillar.icon className="w-5 h-5" aria-hidden="true" />
              </span>
              <h3 className="font-display text-sm sm:text-base font-semibold text-ink">
                {pillar.title}
              </h3>
              <p className="text-xs text-ink-secondary max-w-[22ch]">
                {pillar.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Clean, Scannable How It Works Section */}
      <section
        ref={howItWorks.ref}
        id="how-it-works"
        className="max-w-[1120px] mx-auto px-6 pb-16 sm:pb-20 space-y-8 scroll-mt-20"
      >
        <div className="text-center max-w-xl mx-auto space-y-2">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accent">
            How Linx Works
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-ink">
            Simple for both sides of the clean.
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Customer Journey */}
          <div className={`glass-panel rounded-3xl p-6 sm:p-7 space-y-5 reveal-left ${howItWorks.isVisible ? 'reveal-visible' : ''}`}>
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-line-soft">
              <div>
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-accent">
                  For Homeowners &amp; Hosts
                </p>
                <h3 className="font-display text-lg font-semibold text-ink mt-0.5">
                  Book and manage cleans with clarity
                </h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  isSignedIn
                    ? onOpenPersona('residential', 'post_job')
                    : onOpenAuthModal('signup', 'residential')
                }
                className="text-xs font-semibold text-accent hover:underline whitespace-nowrap cursor-pointer"
              >
                {isSignedIn ? 'Get a quote →' : 'Get started →'}
              </button>
            </div>
            <div className="space-y-4">
              {CUSTOMER_STEPS.map((step, i) => (
                <div key={step.num} className="flex items-start gap-3.5">
                  <span
                    className={`font-mono text-xs font-semibold text-accent pt-0.5 shrink-0 ${howItWorks.isVisible ? 'step-pop' : ''}`}
                    style={{ animationDelay: `${0.3 + i * 0.15}s` }}
                  >
                    {step.num}
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-ink">{step.title}</p>
                    <p className="text-xs text-ink-secondary leading-relaxed">{step.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Cleaner Journey */}
          <div className={`glass-panel rounded-3xl p-6 sm:p-7 space-y-5 reveal-right ${howItWorks.isVisible ? 'reveal-visible' : ''}`}>
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-line-soft">
              <div>
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-emerald-600 dark:text-emerald-400">
                  For Independent Cleaners
                </p>
                <h3 className="font-display text-lg font-semibold text-ink mt-0.5">
                  Pick the jobs that fit your week
                </h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  isSignedIn
                    ? onOpenPersona('cleaner')
                    : onOpenAuthModal('signup', 'cleaner')
                }
                className="text-xs font-semibold text-accent hover:underline whitespace-nowrap cursor-pointer"
              >
                {isSignedIn ? 'Open board →' : 'Get started →'}
              </button>
            </div>
            <div className="space-y-4">
              {CLEANER_STEPS.map((step, i) => (
                <div key={step.num} className="flex items-start gap-3.5">
                  <span
                    className={`font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 pt-0.5 shrink-0 ${howItWorks.isVisible ? 'step-pop' : ''}`}
                    style={{ animationDelay: `${0.3 + i * 0.15}s` }}
                  >
                    {step.num}
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-ink">{step.title}</p>
                    <p className="text-xs text-ink-secondary leading-relaxed">{step.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Coastal Community & Short-Term Rental Automation Showcase */}
      <section
        id="community"
        className="relative overflow-hidden pt-4 pb-20 sm:pb-24 scroll-mt-20"
      >
        <div ref={community.ref} className="max-w-[1120px] mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          <div className={`lg:col-span-6 reveal-left ${community.isVisible ? 'reveal-visible' : ''}`}>
            <div className="rounded-3xl overflow-hidden border border-line shadow-[0_24px_60px_-22px_rgba(11,18,32,0.22)] aspect-[4/3]">
              <SafeImage
                src={ASSETS.coastalLighthouse}
                alt="New England coastal lighthouse overlooking the Atlantic at sunset"
                fallbackLabel="New England Coastal Community"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className={`lg:col-span-6 space-y-5 reveal-right ${community.isVisible ? 'reveal-visible' : ''}`}>
            <div className="flex items-center gap-4">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accent whitespace-nowrap">
                A Stronger Cleaning Community
              </p>
              <span
                aria-hidden="true"
                className="h-px flex-1 max-w-[120px] bg-accent-line"
              />
            </div>

            <h2 className="linx-hero-title text-3xl sm:text-4xl leading-[1.04] font-semibold text-ink">
              A marketplace built for you.
            </h2>

            <p className="text-sm sm:text-base text-ink-secondary leading-relaxed max-w-[46ch]">
              Whether you’re booking regular home care, automating short-term rental turnovers with Airbnb &amp; iCal sync, or running your own independent cleaning business, Linx keeps schedules, access codes, and payouts in one place.
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-3">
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
                className="inline-flex items-center gap-2 px-5 py-3 text-xs font-semibold text-ink bg-surface-solid hover:bg-surface-subtle border border-line rounded-full transition-colors cursor-pointer whitespace-nowrap"
              >
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                <span>See Airbnb &amp; iCal Sync</span>
              </button>
            </div>
          </div>
        </div>

        {/* Soft Translucent Coastal Wave Divider */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-16 overflow-hidden opacity-75"
        >
          <svg
            viewBox="0 0 1440 80"
            preserveAspectRatio="none"
            className="w-full h-full"
          >
            <path
              d="M0,48 C320,8 620,76 980,32 C1180,8 1340,26 1440,38 L1440,80 L0,80 Z"
              fill="var(--linx-accent-soft)"
            />
          </svg>
        </div>
      </section>

      {/* Transparent Pricing: Clear Separation of Subscriptions vs. Transaction Fees */}
      <section
        id="pricing"
        className="max-w-[1120px] mx-auto px-6 py-14 sm:py-16 space-y-8 scroll-mt-20"
      >
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accent">
            Transparent Economics
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-ink">
            Independent work. Transparent platform fees. Direct connections.
          </h2>
          <p className="text-sm text-ink-secondary">
            Clear separation between optional software subscriptions and per-booking fees—no hidden agency markups.
          </p>
        </div>

        <div ref={pricing.ref} className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Homeowners */}
          <div
            className={`glass-panel-glow rounded-3xl p-6 flex flex-col justify-between gap-6 reveal-base hover:scale-[1.02] transition-transform duration-300 ${pricing.isVisible ? 'reveal-visible' : ''}`}
            style={{ transitionDelay: `${pricing.delays[0]}ms` }}
          >
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-accent">Homeowners</p>
                <p className="font-mono text-xs text-ink-muted mt-0.5">
                  Per-booking fee · $0/mo subscription
                </p>
              </div>
              <p className="linx-kpi text-4xl font-semibold text-ink">
                ${FIELD_LIMITS.residentialPerJobFee}
                <span className="font-sans text-sm font-normal tracking-normal text-ink-muted">
                  {' '}flat / booking
                </span>
              </p>
              <ul className="space-y-2 text-xs text-ink-secondary">
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Flat ${FIELD_LIMITS.residentialPerJobFee} fee per booking regardless of clean size (or ${FIELD_LIMITS.residentialHomePassMonthly}/mo Home Pass for $0 booking fees)</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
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
              className="w-full py-2.5 text-xs font-semibold text-ink bg-surface-muted hover:bg-cta hover:text-cta-ink rounded-full transition-colors cursor-pointer"
            >
              {isSignedIn ? 'Book a Home Clean' : 'Get Started'}
            </button>
          </div>

          {/* Short-Term Rental Subscription Add-On */}
          <div
            className={`relative overflow-hidden glass-focal text-white rounded-3xl p-6 flex flex-col justify-between gap-6 reveal-base hover:scale-[1.02] transition-transform duration-300 ${pricing.isVisible ? 'reveal-visible glow-pulse' : ''}`}
            style={{ transitionDelay: `${pricing.delays[1]}ms` }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full blur-3xl"
              style={{ backgroundColor: 'var(--linx-focal-glow)' }}
            />
            <div className="relative space-y-4">
              <div>
                <p className="text-xs font-semibold text-[#7DD3FC]">Short-Term Rental Add-On</p>
                <p className="font-mono text-xs text-slate-300 mt-0.5">
                  Host software subscription · $0 booking fees
                </p>
              </div>
              <p className="linx-kpi text-4xl font-semibold text-white">
                ${FIELD_LIMITS.strMonthlyFeePerProperty}
                <span className="font-sans text-sm font-normal tracking-normal text-slate-300">
                  {' '}/ property / mo
                </span>
              </p>
              <ul className="space-y-2 text-xs text-slate-200">
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-[#7DD3FC] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Replaces per-booking host fees—$0 booking surcharge on synced turnovers</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-[#7DD3FC] shrink-0 mt-0.5" aria-hidden="true" />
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
              className="relative w-full py-2.5 text-xs font-semibold text-[#0B1220] bg-white hover:bg-slate-100 rounded-full transition-colors cursor-pointer"
            >
              {isSignedIn ? 'Set Up Rental Sync' : 'Get Started'}
            </button>
          </div>

          {/* Independent Cleaners */}
          <div
            className={`glass-panel-glow rounded-3xl p-6 flex flex-col justify-between gap-6 reveal-base hover:scale-[1.02] transition-transform duration-300 ${pricing.isVisible ? 'reveal-visible' : ''}`}
            style={{ transitionDelay: `${pricing.delays[2]}ms` }}
          >
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Independent Cleaners
                </p>
                <p className="font-mono text-xs text-ink-muted mt-0.5">
                  $0/mo to join · transaction fee only when paid
                </p>
              </div>
              <p className="linx-kpi text-4xl font-semibold text-ink">
                {FIELD_LIMITS.flatCleanerFeePct}%
                <span className="font-sans text-sm font-normal tracking-normal text-ink-muted">
                  {' '}platform fee
                </span>
              </p>
              <ul className="space-y-2 text-xs text-ink-secondary">
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Keep {cleanerKeepPct}% of every completed job (board or direct profile booking) plus 100% of tips</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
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
              className="w-full py-2.5 text-xs font-semibold text-ink bg-surface-muted hover:bg-cta hover:text-cta-ink rounded-full transition-colors cursor-pointer"
            >
              {isSignedIn ? 'Browse Open Jobs' : 'Get Started'}
            </button>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-line py-8 mt-4">
        <div className="max-w-[1160px] mx-auto px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-ink-muted">
          <p className="linx-wordmark text-sm font-semibold text-ink">
            Linx{' '}
            <span className="font-sans font-normal tracking-normal text-ink-muted">
              · New England Cleaning Marketplace
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-6 font-medium">
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('residential')
                  : onOpenAuthModal('signup', 'residential')
              }
              className="hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              {isSignedIn ? 'Need Cleaning' : 'Find a Cleaner'}
            </button>
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('str_host')
                  : onOpenAuthModal('signup', 'str_host')
              }
              className="hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              Short-Term Rentals
            </button>
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('cleaner')
                  : onOpenAuthModal('signup', 'cleaner')
              }
              className="hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              Cleaners
            </button>
            <button
              type="button"
              onClick={() => setLegalModalTab('terms')}
              className="hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => setLegalModalTab('privacy')}
              className="hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => setLegalModalTab('contractor')}
              className="hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              Contractor Policy
            </button>
            <button
              type="button"
              onClick={() => setLegalModalTab('cancellation')}
              className="hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              Cancellations
            </button>
            {!isSignedIn && (
              <button
                type="button"
                onClick={() => onOpenAuthModal('signup')}
                className="text-ink font-semibold hover:text-accent transition-colors cursor-pointer whitespace-nowrap"
              >
                Create Account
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
