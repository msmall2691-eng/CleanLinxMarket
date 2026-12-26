import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BriefcaseBusiness, House, KeyRound } from 'lucide-react';
import {
  isCleanerAccountRole,
  type HostType,
  type LegalDocumentKey,
  type UserRole,
} from '../types/linx';
import { rememberCleanerTown } from '../lib/cleanerPreview';
import { postPreview, rememberPreview } from '../lib/postPreview';
import type { WorkspaceLaunchAction, WorkspacePersona } from './WorkspaceShell';
import type { AuthModalMode } from './AuthModal';
import type { AuthErrorFeedback } from '../lib/authErrors';
import { LinxMark } from './brand/LinxMark';
import { LegalDocumentsModal } from './LegalDocumentsModal';
import { PostGateway } from './landing/PostGateway';
import { estimateForAuth, pageFromLocation } from './landing/publicRoutes';
import { AudiencePage, Pricing } from './landing/AudiencePage';
import { FaqSection } from './landing/FaqSection';
import { LiveNumbersRow } from './landing/LiveNumbersRow';
import { NearbyLook } from './landing/NearbyLook';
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
    'Cleaning, connected',
    'Find a local cleaner for your home or short-term rental, or pick up nearby cleaning jobs.',
  ],
  residential: [
    'Home cleaning',
    'Estimate a home cleaning, compare offers from local cleaners and book on your schedule.',
  ],
  str_host: [
    'Rental turnovers',
    'Plan one turnover or sync your Airbnb or Vrbo calendar to post jobs at checkout.',
  ],
  cleaner: [
    'Cleaning jobs',
    'Browse open cleaning jobs near you. See take-home pay, set your own rates and get paid through Stripe.',
  ],
  pricing: ['Pricing', 'Compare booking fees, optional monthly plans and cleaner take-home pay.'],
};

const paths = [
  ['residential', '/hosts', 'Homeowners', 'Homes', House],
  ['str_host', '/hosts#rental', 'Rental hosts', 'Rentals', KeyRound],
  ['cleaner', '/cleaners', 'Cleaners', 'Cleaners', BriefcaseBusiness],
] as const;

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
  const page = pageFromLocation(location);
  const [legal, setLegal] = useState<LegalDocumentKey | null>(null);
  const [draft, setDraft] = useState(() => {
    const prior = isSignedIn ? undefined : postPreview();
    return {
      zip: prior?.zip ?? '',
      beds: prior?.beds ?? 2,
      baths: prior?.baths ?? 1,
      date: prior?.date ?? '',
    };
  });
  const [town, setTown] = useState('');
  const account = isSignedIn
    ? isCleanerAccountRole(userRole)
      ? 'cleaner'
      : userHostType || 'residential'
    : null;
  const path = page === 'home' || page === 'pricing' ? null : page;
  const preferred = account || path || 'residential';
  const pricing = page === 'pricing';
  const firstRender = useRef(true);

  useEffect(() => {
    document.title = 'LINX · ' + PAGES[page][0];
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

  const switcher = !account && path;
  return (
    <div className="linx-site bg-canvas text-ink">
      <a href="#main" className="skip-link">
        Skip to main content
      </a>
      <main id="main" tabIndex={-1}>
        <section className="linx-stage" data-page={pricing ? 'pricing' : account || page}>
          <header className="linx-public-nav" data-switcher={!!switcher}>
            <Link to="/" className="linx-public-logo" aria-label="LINX home">
              <LinxMark />
              LINX
            </Link>
            {switcher && (
              <nav aria-label="Choose your experience" className="linx-audiences">
                {paths.map(([role, href, label, short, Icon]) => (
                  <Link to={href} key={role} aria-current={role === page ? 'page' : undefined}>
                    <Icon aria-hidden size={16} />
                    <span className="hidden sm:inline">{label}</span>
                    <span className="sm:hidden">{short}</span>
                  </Link>
                ))}
              </nav>
            )}
            <nav aria-label="Account and pricing" className="linx-account">
              {pricing ? <Link to="/">Home</Link> : <Link to="/pricing">Pricing</Link>}
              {account ? (
                <button className="linx-primary" onClick={() => open()}>
                  Open app
                </button>
              ) : (
                <>
                  <button onClick={signIn} disabled={signingIn}>
                    Sign in
                  </button>
                  <button
                    className="linx-primary"
                    onClick={() => start(preferred)}
                    disabled={signingIn}
                  >
                    Sign up
                  </button>
                </>
              )}
            </nav>
          </header>
          {(authErrorDetails || authError) && (
            <div role="alert" className="linx-public-alert">
              <div>
                <strong>{authErrorDetails?.title || 'Sign-in issue'}</strong>
                <p>{authErrorDetails?.message || authError}</p>
              </div>
              <button onClick={signIn}>View details</button>
              {onClearAuthError && authErrorDetails?.category !== 'rate_limit' && (
                <button onClick={onClearAuthError}>Dismiss</button>
              )}
            </div>
          )}
          {pricing ? (
            <Pricing account={account} start={start} />
          ) : (
            <PostGateway
              path={path}
              account={account}
              name={userDisplayName}
              start={start}
              open={open}
              draft={draft}
              onDraft={setDraft}
              town={town}
              onTown={setTown}
              busy={signingIn}
            />
          )}
        </section>
        {pricing ? (
          <FaqSection />
        ) : (
          <>
            <AudiencePage path={account || path} start={start} />
            <LiveNumbersRow />
            {(account || path) !== 'cleaner' && (
              <NearbyLook
                town={town}
                onTown={setTown}
                account={account}
                path={path}
                start={start}
              />
            )}
          </>
        )}
      </main>
      <footer className="linx-public-footer">
        <Link to="/" className="linx-public-logo" aria-label="LINX home">
          <LinxMark /> LINX
        </Link>
        <nav aria-label="Explore LINX">
          {!account &&
            paths.map(([role, url, label]) => (
              <Link key={role} to={url}>
                {label}
              </Link>
            ))}
          <Link to="/pricing">Pricing</Link>
          <Link to="/pricing#faq">FAQ</Link>
          <a href="mailto:linx@mlinx.studio">Email us</a>
        </nav>
        <nav aria-label="Policies">
          {(
            [
              ['terms', 'Terms'],
              ['privacy', 'Privacy'],
              ['contractor', 'Contractor policy'],
              ['cancellation', 'Cancellations'],
            ] as const
          ).map(([tab, label]) => (
            <button key={tab} onClick={() => setLegal(tab)}>
              {label}
            </button>
          ))}
        </nav>
        <small>© {new Date().getFullYear()} LINX. Made in Maine.</small>
      </footer>
      {legal && <LegalDocumentsModal initialTab={legal} onClose={() => setLegal(null)} />}
    </div>
  );
}
