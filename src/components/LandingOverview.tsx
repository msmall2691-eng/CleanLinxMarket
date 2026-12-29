import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BriefcaseBusiness,
  CalendarSync,
  CreditCard,
  House,
  KeyRound,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  isCleanerAccountRole,
  type HostType,
  type LegalDocumentKey,
  type UserRole,
} from '../types/linx';
import { rememberCleanerTown } from '../lib/cleanerPreview';
import { postPreview, rememberPreview } from '../lib/postPreview';
import { getTodayIsoDateInTimezone } from '../lib/timezone';
import type { WorkspaceLaunchAction, WorkspacePersona } from './WorkspaceShell';
import type { AuthModalMode } from './AuthModal';
import type { AuthErrorFeedback } from '../lib/authErrors';
import { LinxMark } from './brand/LinxMark';
import { LegalDocumentsModal } from './LegalDocumentsModal';
import { estimateForAuth, pageFromLocation } from './landing/publicRoutes';
import { Pricing } from './landing/AudiencePage';
import { FaqSection } from './landing/FaqSection';
import { LiveNumbersRow } from './landing/LiveNumbersRow';
import { CleanLinxPublicDirectory } from './landing/CleanLinxPublicDirectory';
import { MarketplaceHero } from './marketplace/MarketplaceHero';
import './landing/landing-glass.css';

interface LandingOverviewProps {
  isSignedIn: boolean;
  userDisplayName: string | null;
  userRole: UserRole | null;
  userHostType?: HostType;
  signingIn: boolean;
  authError: string | null;
  authErrorDetails?: AuthErrorFeedback | null;
  onClearAuthError?: () => void;
  onOpenPersona: (persona: WorkspacePersona, action?: WorkspaceLaunchAction) => void;
  onOpenAuthModal: (mode: AuthModalMode, role?: WorkspacePersona, sync?: boolean) => void;
}

const PAGES = {
  home: [
    'Find local cleaners',
    'Book ID-verified independent cleaners directly or post a job to compare bids across New England.',
  ],
  residential: [
    'Home cleaning',
    'Book a local cleaner for your home or post a job to compare bids across New England.',
  ],
  str_host: [
    'Rental turnovers',
    'Plan one turnover or sync your Airbnb or Vrbo calendar to post jobs at checkout.',
  ],
  cleaner: [
    'Find cleaning jobs',
    'Browse open cleaning jobs near you. Set your own rates and get paid directly through Stripe.',
  ],
  pricing: [
    'Pricing',
    'Compare booking fees, optional monthly plans and cleaner take-home pay.',
  ],
};

export function LandingOverview({
  isSignedIn,
  userDisplayName,
  userRole,
  userHostType,
  signingIn,
  authError,
  authErrorDetails,
  onClearAuthError,
  onOpenPersona,
  onOpenAuthModal,
}: LandingOverviewProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const page = pageFromLocation(location);

  const [legal, setLegal] = useState<LegalDocumentKey | null>(null);
  const [draft] = useState(() => {
    const prior = isSignedIn ? undefined : postPreview();
    return {
      zip: prior?.zip ?? '',
      beds: prior?.beds ?? 2,
      baths: prior?.baths ?? 1,
      date: prior?.date ?? '',
    };
  });

  const [town, setTown] = useState('Portland, ME');
  const [service, setService] = useState(page === 'str_host' ? 'turnover' : 'all');
  const [date, setDate] = useState('');

  const account: WorkspacePersona | null = isSignedIn
    ? isCleanerAccountRole(userRole)
      ? 'cleaner'
      : userHostType || 'residential'
    : null;

  const path = page === 'home' || page === 'pricing' ? null : page;
  const preferred: WorkspacePersona = account || path || 'residential';
  const pricing = page === 'pricing';
  const browseMode: 'cleaners' | 'jobs' = page === 'cleaner' ? 'jobs' : 'cleaners';
  const firstRender = useRef(true);

  useEffect(() => {
    if (page === 'str_host') setService('turnover');
    else if (page === 'home' || page === 'residential') setService('all');
  }, [page]);

  useEffect(() => {
    document.title = 'CleanLinx · ' + PAGES[page][0];
    document.querySelector('meta[name="description"]')?.setAttribute('content', PAGES[page][1]);
    if (location.hash === '#faq' || location.hash === '#near' || location.hash === '#how') {
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
    } else if (!firstRender.current) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      document.querySelector<HTMLElement>('#main h1')?.focus({ preventScroll: true });
    }
    firstRender.current = false;
  }, [page, location.hash]);

  function open(action: WorkspaceLaunchAction = 'default') {
    if (isSignedIn && account) onOpenPersona(account, action);
  }

  function authenticate(mode: AuthModalMode, role: WorkspacePersona, sync = false) {
    rememberCleanerTown(role === 'cleaner' ? town || null : null);
    rememberPreview(estimateForAuth(page, role, sync, draft));
    onOpenAuthModal(mode, role, sync);
  }

  function start(role: WorkspacePersona, sync = false) {
    if (isSignedIn) {
      open(account === 'cleaner' ? 'default' : sync ? 'ical_sync' : 'post_job');
      return;
    }
    authenticate('signup', role, sync);
  }

  function signIn() {
    authenticate('signin', preferred);
  }

  const initials = (userDisplayName || 'C')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="cl-page">
      <a href="#main" className="skip-link">
        Skip to main content
      </a>

      <header className="cl-header">
        <div className="cl-shell cl-bar">
          <div className="cl-bar-left">
            <Link to="/" className="cl-brand" aria-label="CleanLinx home">
              <LinxMark className="w-8 h-8" />
              <span>
                Clean<span className="cl-brand-accent">Linx</span>
              </span>
            </Link>
          </div>

          <nav className="cl-nav" aria-label="Primary navigation">
            <Link
              to="/"
              className="cl-nav-item"
              aria-current={page === 'home' || page === 'residential' ? 'page' : undefined}
            >
              Find cleaners
            </Link>
            <Link
              to="/cleaners"
              className="cl-nav-item"
              aria-current={page === 'cleaner' ? 'page' : undefined}
            >
              Find jobs
            </Link>
            <Link
              to="/hosts#rental"
              className="cl-nav-item"
              aria-current={page === 'str_host' ? 'page' : undefined}
            >
              Rental hosts
            </Link>
            <Link
              to="/pricing"
              className="cl-nav-item"
              aria-current={pricing ? 'page' : undefined}
            >
              Pricing
            </Link>
          </nav>

          <div className="cl-bar-right">
            <div className="cl-switch cl-switch-desktop" role="group" aria-label="Browse as">
              <button
                type="button"
                aria-pressed={browseMode === 'cleaners'}
                onClick={() => navigate('/')}
              >
                <House className="w-4 h-4" aria-hidden="true" />
                <span>Customer</span>
              </button>
              <button
                type="button"
                aria-pressed={browseMode === 'jobs'}
                onClick={() => navigate('/cleaners')}
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>Cleaner</span>
              </button>
            </div>

            {account ? (
              <button
                type="button"
                className="cl-btn cl-btn-primary"
                onClick={() => open()}
              >
                <span className="hidden sm:inline">Open workspace</span>
                <span className="sm:hidden">{initials || 'App'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="cl-btn cl-btn-outline"
                  onClick={signIn}
                  disabled={signingIn}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  className="cl-btn cl-btn-primary"
                  onClick={() => start(preferred)}
                  disabled={signingIn}
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="flex-1 pb-12">
        <div className="cl-shell">
          {(authErrorDetails || authError) && (
            <div
              role="alert"
              className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger"
            >
              <div>
                <strong className="font-bold">
                  {authErrorDetails?.title || 'Sign-in issue'}
                </strong>
                <p className="mt-0.5">{authErrorDetails?.message || authError}</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" className="cl-btn cl-btn-outline" onClick={signIn}>
                  View details
                </button>
                {onClearAuthError && authErrorDetails?.category !== 'rate_limit' && (
                  <button
                    type="button"
                    className="cl-btn cl-btn-danger"
                    onClick={onClearAuthError}
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          )}

          {pricing ? (
            <div className="pt-8 space-y-10 max-w-3xl mx-auto">
              <Pricing account={account} start={start} />
              <FaqSection />
            </div>
          ) : (
            <>
              <MarketplaceHero
                title={
                  browseMode === 'jobs'
                    ? 'Find a job'
                    : page === 'str_host'
                      ? 'Rental turnovers'
                      : 'Find a cleaner'
                }
                subtitlePrefix={
                  browseMode === 'jobs'
                    ? 'Browse local jobs across New England and place your bids.'
                    : page === 'str_host'
                      ? 'Book turnovers directly, sync your Airbnb/Vrbo calendar, or'
                      : 'Book directly or'
                }
                inlineActionLabel={
                  browseMode === 'jobs'
                    ? undefined
                    : page === 'str_host'
                      ? 'sync Airbnb iCal'
                      : 'post a job'
                }
                subtitleSuffix={
                  browseMode === 'jobs'
                    ? ''
                    : page === 'str_host'
                      ? 'for automatic checkout scheduling.'
                      : 'to compare bids.'
                }
                onInlineAction={
                  browseMode === 'jobs'
                    ? undefined
                    : () => start(page === 'str_host' ? 'str_host' : 'residential', page === 'str_host')
                }
                location={town}
                onLocationChange={setTown}
                service={service}
                onServiceChange={setService}
                date={date}
                onDateChange={setDate}
                minDate={getTodayIsoDateInTimezone()}
                onSearch={() => {
                  document.getElementById('near')?.scrollIntoView({ behavior: 'smooth' });
                }}
              />

              <CleanLinxPublicDirectory
                mode={browseMode}
                town={town}
                service={service}
                date={date}
                account={account}
                path={path}
                onTownChange={setTown}
                onClearFilters={() => {
                  setService('all');
                  setDate('');
                }}
                onStart={start}
                onOpenWorkspace={open}
              />

              <section
                id="how"
                className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-5"
                aria-label="How CleanLinx works"
              >
                <article className="cl-card p-6 space-y-2.5">
                  <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent grid place-items-center">
                    <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-bold text-ink">ID-verified independent pros</h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    Every bookable cleaner verifies their government ID and Stripe payout account before accepting work.
                  </p>
                </article>
                <article className="cl-card p-6 space-y-2.5">
                  <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent grid place-items-center">
                    <CreditCard className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-bold text-ink">Protected Stripe checkout</h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    Pay securely by card with transparent fees, completion photos, and automatic payouts to your cleaner.
                  </p>
                </article>
                <article className="cl-card p-6 space-y-2.5">
                  <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent grid place-items-center">
                    <CalendarSync className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-bold text-ink">Built for homes &amp; turnovers</h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    Book one-time or recurring home cleans, or connect Airbnb &amp; Vrbo iCal feeds for same-day turnovers.
                  </p>
                </article>
              </section>

              <div className="mt-10">
                <LiveNumbersRow />
              </div>
            </>
          )}
        </div>
      </main>

      <footer className="cl-footer">
        <div className="cl-shell cl-footer-inner">
          <div className="flex items-center gap-2.5">
            <LinxMark className="w-6 h-6" />
            <span className="font-bold text-ink">CleanLinx</span>
            <span aria-hidden="true">·</span>
            <span>New England cleaning marketplace</span>
          </div>

          <nav className="cl-footer-links" aria-label="Explore CleanLinx">
            <Link to="/">Find cleaners</Link>
            <Link to="/cleaners">Find jobs</Link>
            <Link to="/hosts#rental">Rental hosts</Link>
            <Link to="/pricing">Pricing</Link>
            <Link to="/pricing#faq">FAQ</Link>
            <a href="mailto:linx@mlinx.studio">Contact</a>
          </nav>

          <nav className="cl-footer-links" aria-label="Policies">
            {(
              [
                ['terms', 'Terms'],
                ['privacy', 'Privacy'],
                ['contractor', 'Contractor policy'],
                ['cancellation', 'Cancellations'],
              ] as const
            ).map(([tab, label]) => (
              <button key={tab} type="button" onClick={() => setLegal(tab)}>
                {label}
              </button>
            ))}
          </nav>
        </div>
      </footer>

      <nav className="cl-mobile-dock" aria-label="Mobile navigation">
        <Link
          to="/"
          aria-current={page === 'home' || page === 'residential' ? 'page' : undefined}
        >
          <Search className="w-5 h-5" aria-hidden="true" />
          <span>Cleaners</span>
        </Link>
        <Link to="/cleaners" aria-current={page === 'cleaner' ? 'page' : undefined}>
          <BriefcaseBusiness className="w-5 h-5" aria-hidden="true" />
          <span>Jobs</span>
        </Link>
        <Link to="/hosts#rental" aria-current={page === 'str_host' ? 'page' : undefined}>
          <KeyRound className="w-5 h-5" aria-hidden="true" />
          <span>Rentals</span>
        </Link>
        <Link to="/pricing" aria-current={pricing ? 'page' : undefined}>
          <CreditCard className="w-5 h-5" aria-hidden="true" />
          <span>Pricing</span>
        </Link>
      </nav>

      {legal && (
        <LegalDocumentsModal
          initialTab={legal}
          onClose={() => setLegal(null)}
        />
      )}
    </div>
  );
}
