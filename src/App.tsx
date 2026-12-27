import { WorkspaceSkeleton } from './components/WorkspaceSkeleton';
import { rememberCleanerTown } from './lib/cleanerPreview';
import { rememberPreview } from './lib/postPreview';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BrowserRouter, useLocation, useNavigate } from 'react-router-dom';
import {
  AuthProvider,
  useAuth,
  type SignUpWithGoogleOptions,
} from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingOverview } from './components/LandingOverview';
import type { WorkspaceLaunchAction, WorkspacePersona } from './components/WorkspaceShell';
import { AuthModal, type AuthModalMode } from './components/AuthModal';
import { LegacyRoleMigrationModal } from './components/LegacyRoleMigrationModal';
import { isCleanerAccountRole, isCustomerAccountRole } from './types/linx';
import { trackFunnel, trackPageView } from './lib/analytics';
import { isChunkLoadError, reloadOnceForNewVersion } from './lib/chunkReload';
import { LinxMark } from './components/brand/LinxMark';
import {
  adminTabPath,
  parseAdminPath,
  parseWorkspacePath,
  workspaceRootPath,
  type WorkspaceRole,
} from './lib/workspaceRoutes';
import { fetchPlatformStatus } from './services/linxSaaS';

// The workspace (and Google Maps) is a separate download, so the landing page opens faster.
const loadWorkspace = () =>
  import('./components/WorkspaceRoot').catch((error: unknown) => {
    // After a new deploy the old file is gone; reload once to get the new one.
    if (isChunkLoadError(error) && reloadOnceForNewVersion()) {
      return new Promise<never>(() => {});
    }
    throw error;
  });
// Named WorkspaceShell here because it is the WorkspaceShell, wrapped with Google Maps.
const WorkspaceShell = lazy(loadWorkspace);

const AdminDashboardPage = lazy(() =>
  import('./components/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);

function LinxAppShell() {
  const {
    user,
    authReady,
    redirectSignInOutcome,
    clearRedirectSignInOutcome,
    userAccount,
    needsRoleMigration,
    signingIn,
    authError,
    authErrorDetails,
    clearAuthError,
    signUpWithGoogle,
    signInWithGoogle,
    retrySessionVerification,
    signOutAndResetAuth,
    completeLegacyRoleMigration,
    logout,
  } = useAuth();

  const location = useLocation();
  const navigate = useNavigate();
  // The address bar decides between the public site and the workspace: `/host/*` and
  // `/cleaner/*` are the two workspaces, everything else is a landing page.
  const routeRole = parseWorkspacePath(location.pathname)?.role ?? null;
  const accountRole: WorkspaceRole | null = userAccount
    ? isCleanerAccountRole(userAccount.role)
      ? 'cleaner'
      : 'host'
    : null;
  const inWorkspace = routeRole !== null && Boolean(user && userAccount);

  // Open a role's workspace, keeping any Stripe return flags (?payment=, ?billing=…)
  // so the workspace can read them.
  const goToWorkspace = (role: WorkspaceRole, replace = false) => {
    const pathname = workspaceRootPath(role);
    if (location.pathname === pathname && !location.search) return;
    navigate({ pathname, search: location.search }, { replace });
  };
  const goHome = () => {
    navigate('/');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const [selectedPersona, setSelectedPersona] = useState<WorkspacePersona>(
    routeRole === 'cleaner' ? 'cleaner' : 'str_host'
  );
  const [launchIntent, setLaunchIntent] = useState<{
    action: WorkspaceLaunchAction;
    nonce: number;
  }>({ action: 'default', nonce: 0 });
  const [authModal, setAuthModal] = useState<{
    open: boolean;
    mode: AuthModalMode;
    role: WorkspacePersona;
  }>({
    open: false,
    mode: 'signup',
    role: 'str_host',
  });

  const hasActiveRateLimit = Boolean(
    authErrorDetails?.category === 'rate_limit' &&
      authErrorDetails.retryAtMs &&
      authErrorDetails.retryAtMs > Date.now()
  );

  // Once someone is signed in, start downloading the workspace in the background.
  useEffect(() => {
    if (user) void loadWorkspace();
  }, [user]);

  // A signed-in account on the other role's path is sent to its own workspace.
  useEffect(() => {
    if (!authReady || !routeRole || !accountRole || routeRole === accountRole) return;
    navigate({ pathname: workspaceRootPath(accountRole), search: location.search }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, routeRole, accountRole]);

  // Signed out on `/host` or `/cleaner`: show the landing page with sign-in for that
  // role already open, once per visit.
  const roleGateShownRef = useRef(false);
  useEffect(() => {
    if (!routeRole || user) {
      roleGateShownRef.current = false;
      return;
    }
    if (!authReady || roleGateShownRef.current) return;
    roleGateShownRef.current = true;
    const role: WorkspacePersona = routeRole === 'cleaner' ? 'cleaner' : 'str_host';
    setSelectedPersona(role);
    setAuthModal({ open: true, mode: 'signin', role });
  }, [authReady, user, routeRole]);

  // Coming back from Stripe (card payment, tip or plan) in the same tab lands on "/" with
  // ?payment=, ?tip= or ?billing=. Reopen the signed-in workspace so the job view (and its
  // payment banner) shows, instead of leaving the person on the home page.
  // Cleaner payout setup comes back with ?stripe_connect=return|refresh: open Earnings,
  // where the payout card reads that flag.
  const checkoutReturnPendingRef = useRef(
    typeof window !== 'undefined' &&
      /[?&](payment|tip|billing|stripe_connect)=/.test(window.location.search)
  );
  const payoutReturnRef = useRef(
    typeof window !== 'undefined' && /[?&]stripe_connect=/.test(window.location.search)
  );
  useEffect(() => {
    if (!checkoutReturnPendingRef.current || !authReady) return;
    if (!user) {
      checkoutReturnPendingRef.current = false;
      return;
    }
    if (!userAccount) return;
    checkoutReturnPendingRef.current = false;
    void handleOpenPersona(
      isCleanerAccountRole(userAccount.role) ? 'cleaner' : userAccount.hostType || 'residential',
      payoutReturnRef.current ? 'ledger' : 'default'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, userAccount]);

  // Back from a Google redirect sign-in (popup was blocked, typical on phones): finish the
  // same way the popup path does — open the workspace, or the sign-up form for a new account.
  useEffect(() => {
    if (!redirectSignInOutcome) return;
    if (redirectSignInOutcome.kind === 'needs_signup') {
      clearRedirectSignInOutcome();
      setAuthModal({
        open: true,
        mode: 'signup',
        role: redirectSignInOutcome.preferredHostType || selectedPersona,
      });
      return;
    }
    if (!user || !userAccount) return;
    clearRedirectSignInOutcome();
    const persona: WorkspacePersona = isCleanerAccountRole(redirectSignInOutcome.role)
      ? 'cleaner'
      : redirectSignInOutcome.hostType || 'residential';
    if (redirectSignInOutcome.flow === 'signup') trackFunnel('signup_completed', persona);
    setAuthModal((prev) => ({ ...prev, open: false }));
    openWorkspaceForPersona(persona);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redirectSignInOutcome, user, userAccount]);

  // Count one landing page view per visit for signed-out visitors (no cookies or IDs).
  useEffect(() => {
    if (authReady && !user && !inWorkspace) trackFunnel('landing_view');
  }, [authReady, user, inWorkspace]);

  // Track privacy-friendly page views by route for the admin traffic dashboard.
  useEffect(() => {
    if (authReady) trackPageView(location.pathname);
  }, [authReady, location.pathname]);

  const adminRoute = parseAdminPath(location.pathname);
  const [adminUid, setAdminUid] = useState<string>();
  const [adminStatus, setAdminStatus] = useState<'idle' | 'checking' | 'allowed' | 'denied'>('idle');

  useEffect(() => {
    if (!adminRoute) {
      setAdminStatus('idle');
      return;
    }
    if (!authReady) return;
    if (!user) {
      setAdminStatus('denied');
      setAuthModal({ open: true, mode: 'signin', role: 'str_host' });
      return;
    }
    let active = true;
    setAdminStatus('checking');
    fetchPlatformStatus()
      .then((res) => {
        if (active) {
          setAdminUid(res.isAdmin ? user.uid : undefined);
          setAdminStatus(res.isAdmin ? 'allowed' : 'denied');
        }
      })
      .catch(() => {
        if (active) setAdminStatus('denied');
      });
    return () => {
      active = false;
    };
  }, [adminRoute !== null, authReady, user]);

  const handleOpenAuthModal = (mode: AuthModalMode, role?: WorkspacePersona, sync = false) => {
    try {
      if (sync) sessionStorage.setItem('linx-sync-start','1');
      else sessionStorage.removeItem('linx-sync-start');
    } catch {}
    if (sync || role==='cleaner') rememberPreview(null);
    if (mode === 'signup' && !user) trackFunnel('path_selected', role ?? null);
    if (!hasActiveRateLimit) {
      clearAuthError();
    }
    setAuthModal({
      open: true,
      mode,
      role: role || selectedPersona,
    });
  };

  const handleCloseAuthModal = () => {
    rememberPreview(null);
    rememberCleanerTown(null);
    if (routeRole && !user) goHome();
    try { sessionStorage.removeItem('linx-sync-start'); } catch {}
    if (!hasActiveRateLimit) {
      clearAuthError();
    }
    setAuthModal((prev) => ({ ...prev, open: false }));
  };

  const handleOpenPersona = async (
    persona: WorkspacePersona,
    action: WorkspaceLaunchAction = 'default'
  ) => {
    if (user && userAccount) {
      // Signed-in accounts strictly open their own role's workspace
      if (isCleanerAccountRole(userAccount.role)) {
        setSelectedPersona('cleaner');
        // Earnings is the only launch target a cleaner uses (back from payout setup).
        setLaunchIntent((prev) => ({
          action: action === 'ledger' ? 'ledger' : 'default',
          nonce: prev.nonce + 1,
        }));
        goToWorkspace('cleaner');
      } else {
        const customerPersona: WorkspacePersona =
          persona === 'residential' || persona === 'str_host'
            ? persona
            : userAccount.hostType || 'residential';
        setSelectedPersona(customerPersona);
        setLaunchIntent((prev) => ({ action, nonce: prev.nonce + 1 }));
        // Host type changes are handled in account settings, not on persona open
        goToWorkspace('host');
      }
    } else {
      setSelectedPersona(persona);
      setLaunchIntent((prev) => ({ action, nonce: prev.nonce + 1 }));
      goToWorkspace(persona === 'cleaner' ? 'cleaner' : 'host');
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  function consumeSyncStart(persona: WorkspacePersona) {
    try {
      const sync = sessionStorage.getItem('linx-sync-start');
      sessionStorage.removeItem('linx-sync-start');
      return sync === '1' && persona === 'str_host';
    } catch { return false; }
  }

  const openWorkspaceForPersona = (persona: WorkspacePersona) => {
    const sync = consumeSyncStart(persona);
    setLaunchIntent(prev => ({action:sync ? 'ical_sync' : 'default',nonce:prev.nonce+1}));
    setSelectedPersona(persona);
    setAuthModal((prev) => ({ ...prev, open: false }));
    const destination = persona === 'cleaner' ? 'cleaner' : 'host';
    // Keep a bookmarked workspace page or the separately authorized admin route.
    if (!adminRoute && routeRole !== destination) goToWorkspace(destination);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  // Account loading and Google sign-in can finish in either order.
  const [openAfterAuth, setOpenAfterAuth] = useState(false);
  useEffect(() => {
    if (!openAfterAuth || !user || !userAccount) return;
    setOpenAfterAuth(false);
    openWorkspaceForPersona(
      isCleanerAccountRole(userAccount.role) ? 'cleaner' : userAccount.hostType || selectedPersona
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openAfterAuth, user, userAccount]);

  const handleSignUpSubmit = async (options: SignUpWithGoogleOptions) => {
    const signupPath: WorkspacePersona = options.role === 'cleaner' ? 'cleaner' : options.hostType;
    trackFunnel('signup_started', signupPath);
    const ok = await signUpWithGoogle(options);
    if (ok) {
      trackFunnel('signup_completed', signupPath);
      openWorkspaceForPersona(options.role === 'cleaner' ? 'cleaner' : options.hostType);
    }
  };

  const handleSignInSubmit = async (): Promise<'needs_signup' | void> => {
    const result = await signInWithGoogle();
    if (result === 'needs_signup') {
      setAuthModal((prev) => ({ ...prev, open: true, mode: 'signup' }));
      return 'needs_signup';
    }
    if (result) {
      setAuthModal((prev) => ({ ...prev, open: false }));
      setOpenAfterAuth(true);
    }
  };

  const handleRetrySessionVerification = async () => {
    const ok = await retrySessionVerification();
    if (ok) {
      setAuthModal((prev) => ({ ...prev, open: false }));
      setOpenAfterAuth(true);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <LinxMark className="w-12 h-12 mx-auto rounded-2xl shadow-md" />
          <div className="space-y-1">
            <p className="linx-wordmark text-xl font-semibold text-ink">
              LINX
            </p>
            <p className="text-xs text-ink-muted">
              Loading your workspace...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (user && userAccount?.accountSuspended && !adminRoute) {
    return <main className="min-h-screen grid place-content-center gap-4">
      <h1 className="font-semibold">This account is suspended.</h1>
      <button type="button" onClick={() => void logout()}>Sign out</button>
    </main>;
  }

  if (needsRoleMigration && userAccount && user) {
    return (
      <div className="min-h-screen bg-canvas">
        <LegacyRoleMigrationModal
          account={userAccount}
          email={user.email || userAccount.email}
          onConfirmRole={async (targetRole) => {
            await completeLegacyRoleMigration(targetRole);
            openWorkspaceForPersona(
              targetRole === 'cleaner' ? 'cleaner' : userAccount.hostType || 'residential'
            );
          }}
          onSignOut={async () => {
            await logout();
            goHome();
          }}
        />
      </div>
    );
  }

  return (
    <>
      {adminRoute ? (
        adminStatus === 'checking' || (adminStatus === 'idle' && Boolean(user)) ? (
          <WorkspaceSkeleton />
        ) : adminStatus === 'allowed' && user && user.uid === adminUid ? (
          <Suspense fallback={<WorkspaceSkeleton />}>
            <AdminDashboardPage
              key={user.uid}
              adminEmail={user.email || userAccount?.email || 'Administrator'}
              initialTab={adminRoute.tab}
              onTabChange={(nextTab) => navigate(adminTabPath(nextTab))}
              onBackToWorkspace={() =>
                goToWorkspace(accountRole ?? 'host')
              }
              onReturnHome={goHome}
            />
          </Suspense>
        ) : (
          <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
            <div className="glass-panel rounded-3xl p-8 max-w-md w-full text-center space-y-4">
              <LinxMark className="w-12 h-12 mx-auto rounded-2xl" />
              <div className="space-y-1">
                <h1 className="text-lg font-semibold text-ink">Admin Access Required</h1>
                <p className="text-sm text-ink-muted">
                  {user
                    ? 'This page is restricted to authorized LINX platform administrators.'
                    : 'Sign in with an authorized administrator account to open the SaaS Admin Dashboard.'}
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                {!user ? (
                  <button
                    type="button"
                    onClick={() => handleOpenAuthModal('signin', 'str_host')}
                    className="px-4 py-2 rounded-xl bg-cta text-cta-ink text-sm font-semibold"
                  >
                    Sign In
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => goToWorkspace(accountRole ?? 'host')}
                    className="px-4 py-2 rounded-xl bg-cta text-cta-ink text-sm font-semibold"
                  >
                    Back to Workspace
                  </button>
                )}
                <button
                  type="button"
                  onClick={goHome}
                  className="px-4 py-2 rounded-xl border border-line bg-surface text-sm font-medium text-ink"
                >
                  Home
                </button>
              </div>
            </div>
          </div>
        )
      ) : inWorkspace && user && userAccount && userAccount.uid === user.uid && (isCustomerAccountRole(userAccount.role) || isCleanerAccountRole(userAccount.role)) ? (
        <Suspense fallback={<WorkspaceSkeleton />}>
          <WorkspaceShell
            key={[user.uid,userAccount.role,userAccount.hostType].join(':')}
            initialPersona={selectedPersona}
            launchAction={launchIntent.action}
            launchNonce={launchIntent.nonce}
            onReturnHome={goHome}
            onOpenAuthModal={handleOpenAuthModal}
          />
        </Suspense>
      ) : (
        <LandingOverview
          isSignedIn={Boolean(user)}
          userDisplayName={userAccount?.displayName || user?.displayName || null}
          userRole={userAccount?.role || null}
          userHostType={userAccount?.hostType}
          signingIn={signingIn}
          authError={authError}
          authErrorDetails={authErrorDetails}
          onClearAuthError={clearAuthError}
          onOpenPersona={handleOpenPersona}
          onOpenAuthModal={handleOpenAuthModal}
        />
      )}

      {authModal.open && (
        <AuthModal
          initialMode={authModal.mode}
          initialRole={authModal.role}
          signingIn={signingIn}
          authError={authError}
          authErrorDetails={authErrorDetails}
          onClose={handleCloseAuthModal}
          onClearAuthError={clearAuthError}
          onSignUp={handleSignUpSubmit}
          onSignIn={handleSignInSubmit}
          onRetrySessionVerification={handleRetrySessionVerification}
          onSignOutAndRetry={signOutAndResetAuth}
        />
      )}

      {/* Full-screen loading overlay during Google auth — behind modal but covers blank flash */}
      {signingIn && (
        <div className="fixed inset-0 z-40 bg-canvas flex items-center justify-center">
          <div className="text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-cta text-cta-ink linx-wordmark font-semibold text-3xl flex items-center justify-center mx-auto shadow-md">
              L
            </div>
            <div className="space-y-2">
              <p className="linx-wordmark text-xl font-semibold text-ink">
                Linx
              </p>
              <div className="flex items-center justify-center gap-2">
                <svg className="animate-spin w-4 h-4 text-accent" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                <p className="text-sm text-ink-muted">
                  Connecting to Google...
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  useEffect(() => {
    const handleQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  return (
    <ThemeProvider>
      <ErrorBoundary>
        {quotaExceeded && (
          <div className="bg-warning-soft border-b border-warning-line text-warning px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-[#7C2D12] hover:opacity-80"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        <AuthProvider>
          <BrowserRouter>
            <LinxAppShell />
          </BrowserRouter>
        </AuthProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
