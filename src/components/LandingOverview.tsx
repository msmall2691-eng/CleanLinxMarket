import { useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Calendar,
  Check,
  Home,
  KeyRound,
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

      {/* Hero: copy on the left, photo in a soft rounded frame on the right */}
      <section id="top" className="relative scroll-mt-20 overflow-x-clip">
        <div className="max-w-[1160px] mx-auto px-6 pt-10 pb-10 sm:pt-14 sm:pb-12 lg:pt-16 lg:pb-14 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-5">
            <p className="inline-flex items-center gap-2 rounded-full bg-accent-soft border border-accent-line/60 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-accent">
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-accent" />
              The Cleaning Marketplace
            </p>

            <h1 className="linx-hero-title text-[clamp(2.75rem,5.4vw,4.25rem)] leading-[0.98] font-semibold text-ink">
              <span className="hero-word inline-block" style={{ animationDelay: '0.1s' }}>Cleaning,</span>
              <br />
              <span className="hero-word inline-block text-accent" style={{ animationDelay: '0.35s' }}>connected.</span>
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

            <ul className="pt-2 flex flex-wrap gap-x-5 gap-y-2 text-[13px] font-medium text-ink-secondary">
              {[
                { icon: BadgeCheck, label: 'Verified IDs' },
                { icon: KeyRound, label: 'Locked door codes' },
                { icon: Calendar, label: 'Airbnb & iCal sync' },
              ].map((item) => (
                <li key={item.label} className="inline-flex items-center gap-1.5">
                  <item.icon className="w-4 h-4 text-accent" aria-hidden="true" />
                  <span>{item.label}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Photo frame with the room carousel and a floating detail card */}
          <div className="lg:col-span-6 relative">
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
              className="relative rounded-[28px] overflow-hidden border border-line bg-surface-muted shadow-[0_30px_70px_-30px_rgba(15,23,42,0.35)] aspect-[16/11] sm:aspect-[4/3]"
            >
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

            <div className="absolute left-3 bottom-3 sm:-left-6 sm:bottom-8 soft-card rounded-2xl px-4 py-3 flex items-center gap-3 max-w-[260px]">
              <span className="w-10 h-10 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Check className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="leading-tight">
                <p className="font-display text-base font-semibold text-ink">
                  Keep {cleanerKeepPct}% + 100% of tips
                </p>
                <p className="text-xs text-ink-muted mt-0.5">For independent cleaners</p>
              </div>
            </div>

            <div className="hidden sm:flex absolute right-5 top-5 soft-card rounded-full pl-2 pr-3.5 py-1.5 items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-accent-soft text-accent flex items-center justify-center">
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <span className="text-xs font-semibold text-ink">New England pros nearby</span>
            </div>
          </div>
        </div>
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
            <h2
              id="choose-path-heading"
              className="font-display text-2xl sm:text-[28px] font-semibold text-ink"
            >
              What brings you to Linx?
            </h2>
            <p className="text-sm text-ink-muted">
              {isSignedIn ? 'Switch to a different workspace.' : 'Create an account to get started.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
            {/* Option 1: Customers (Homeowners & Property Managers) */}
            <button
              type="button"
              onClick={() =>
                isSignedIn
                  ? onOpenPersona('residential')
                  : onOpenAuthModal('signup', 'residential')
              }
              className="group relative rounded-2xl bg-accent-soft/60 hover:bg-accent-soft border border-accent-line/60 hover:border-accent p-4 sm:p-5 text-left transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 cursor-pointer flex items-center gap-4"
            >
              <span className="w-12 h-12 rounded-2xl bg-surface-solid text-accent border border-accent-line/60 flex items-center justify-center shadow-2xs shrink-0 group-hover:scale-105 transition-transform duration-300">
                <Home className="w-6 h-6" aria-hidden="true" />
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
                className="w-9 h-9 rounded-full bg-surface-solid border border-line group-hover:border-accent group-hover:bg-accent group-hover:text-white text-ink-secondary flex items-center justify-center transition-colors shadow-2xs shrink-0"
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
              className="group relative rounded-2xl bg-emerald-500/[0.07] hover:bg-emerald-500/[0.12] border border-emerald-500/25 hover:border-emerald-500/60 p-4 sm:p-5 text-left transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 cursor-pointer flex items-center gap-4"
            >
              <span className="w-12 h-12 rounded-2xl bg-surface-solid text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center justify-center shadow-2xs shrink-0 group-hover:scale-105 transition-transform duration-300">
                <Briefcase className="w-6 h-6" aria-hidden="true" />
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
                className="w-9 h-9 rounded-full bg-surface-solid border border-line group-hover:border-emerald-600 group-hover:bg-emerald-600 group-hover:text-white text-ink-secondary flex items-center justify-center transition-colors shadow-2xs shrink-0"
              >
                <ArrowRight className="w-4 h-4" />
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Feature cards */}
      <section aria-label="Why Linx" className="max-w-[1120px] mx-auto px-6 pt-6 sm:pt-8">
        <div ref={valuePillars.ref} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { icon: ShieldCheck, title: 'Clear Verification', desc: 'Separate ID, background, and insurance checks—plus locked door codes.' },
            { icon: Zap, title: 'Direct Connections', desc: 'Message and book solo pros directly with transparent platform fees.' },
            { icon: Calendar, title: 'Smarter Scheduling', desc: 'Instant quotes, weekly cleaner hours, and optional Airbnb & iCal sync.' },
            { icon: MapPin, title: 'Built for Local Work', desc: 'Live map, distance filters, and reliable New England pros nearby.' },
          ].map((pillar, i) => (
            <div
              key={pillar.title}
              className={`soft-card soft-card-hover rounded-3xl p-5 sm:p-6 flex flex-row sm:flex-col items-start gap-4 sm:gap-3 ${i % 2 === 0 ? 'reveal-left' : 'reveal-right'} ${valuePillars.isVisible ? 'reveal-visible' : ''}`}
              style={{ transitionDelay: `${valuePillars.delays[i]}ms` }}
            >
              <span className="w-11 h-11 rounded-2xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <pillar.icon className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="space-y-1.5 sm:space-y-2">
                <h3 className="font-display text-lg font-semibold text-ink">
                  {pillar.title}
                </h3>
                <p className="text-sm text-ink-secondary leading-relaxed">
                  {pillar.desc}
                </p>
              </div>
            </div>
          ))}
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
            How Linx Works
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-ink">
            Simple for both sides of the clean.
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Customer Journey */}
          <div
            className={`rounded-[28px] p-6 sm:p-7 space-y-6 border border-accent-line/50 reveal-left ${howItWorks.isVisible ? 'reveal-visible' : ''}`}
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
              <button
                type="button"
                onClick={() =>
                  isSignedIn
                    ? onOpenPersona('residential', 'post_job')
                    : onOpenAuthModal('signup', 'residential')
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full whitespace-nowrap transition-colors cursor-pointer"
              >
                <span>{isSignedIn ? 'Get a quote' : 'Get started'}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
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
          </div>

          {/* Cleaner Journey */}
          <div
            className={`rounded-[28px] p-6 sm:p-7 space-y-6 border border-emerald-500/25 reveal-right ${howItWorks.isVisible ? 'reveal-visible' : ''}`}
            style={{
              background:
                'linear-gradient(160deg, rgba(16, 185, 129, 0.09) 0%, var(--linx-surface-solid) 75%)',
              boxShadow: 'var(--linx-card-shadow)',
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-600 dark:text-emerald-400">
                  For Independent Cleaners
                </p>
                <h3 className="font-display text-xl sm:text-2xl font-semibold text-ink mt-1">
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
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-full whitespace-nowrap transition-colors cursor-pointer"
              >
                <span>{isSignedIn ? 'Open board' : 'Get started'}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <ol className="space-y-3">
              {CLEANER_STEPS.map((step, i) => (
                <li key={step.num} className="flex items-start gap-4 rounded-2xl bg-surface-solid/80 border border-line-soft p-4">
                  <span
                    className={`w-8 h-8 rounded-full bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center shrink-0 tabular-nums ${howItWorks.isVisible ? 'step-pop' : ''}`}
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
          </div>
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
                src={ASSETS.coastalLighthouse}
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
              Whether you’re booking regular home care, automating short-term rental turnovers with Airbnb &amp; iCal sync, or running your own independent cleaning business, Linx keeps schedules, access codes, and payouts in one place.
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
                <Calendar className="w-4 h-4" aria-hidden="true" />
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
            Independent work. Transparent platform fees. Direct connections.
          </h2>
          <p className="text-[15px] text-ink-secondary">
            Clear separation between optional software subscriptions and per-booking fees—no hidden agency markups.
          </p>
        </div>

        <div ref={pricing.ref} className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          {/* Homeowners */}
          <div
            className={`soft-card soft-card-hover rounded-[28px] p-6 sm:p-7 flex flex-col justify-between gap-7 reveal-base ${pricing.isVisible ? 'reveal-visible' : ''}`}
            style={{ transitionDelay: `${pricing.delays[0]}ms` }}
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

          {/* Short-Term Rental Subscription Add-On */}
          <div
            className={`relative overflow-hidden glass-focal text-white rounded-[28px] p-6 sm:p-7 flex flex-col justify-between gap-7 reveal-base ${pricing.isVisible ? 'reveal-visible' : ''}`}
            style={{ transitionDelay: `${pricing.delays[1]}ms` }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full blur-3xl"
              style={{ backgroundColor: 'var(--linx-focal-glow)' }}
            />
            <div className="relative space-y-5">
              <div className="space-y-2">
                <p className="inline-flex rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-semibold text-[#7DD3FC]">Short-Term Rental Add-On</p>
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
                  <Check className="w-4 h-4 text-[#7DD3FC] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Replaces per-booking host fees—$0 booking surcharge on synced turnovers</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#7DD3FC] shrink-0 mt-0.5" aria-hidden="true" />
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

          {/* Independent Cleaners */}
          <div
            className={`soft-card soft-card-hover rounded-[28px] p-6 sm:p-7 flex flex-col justify-between gap-7 reveal-base ${pricing.isVisible ? 'reveal-visible' : ''}`}
            style={{ transitionDelay: `${pricing.delays[2]}ms` }}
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
                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Keep {cleanerKeepPct}% of every completed job (board or direct profile booking) plus 100% of tips</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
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
              className="w-full py-3 text-sm font-semibold text-ink bg-surface-solid border border-line hover:bg-emerald-600 hover:border-emerald-600 hover:text-white rounded-full transition-colors cursor-pointer"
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
