import { lazy, Suspense, useEffect, useRef, useState } from 'react';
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
import { isCleanerAccountRole } from './types/linx';
import { trackFunnel } from './lib/analytics';
import { isChunkLoadError, reloadOnceForNewVersion } from './lib/chunkReload';
import { LinxMark } from './components/brand/LinxMark';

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

function WorkspaceLoading() {
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center" role="status" aria-live="polite">
      <p className="text-sm font-medium text-ink-muted">Loading your workspace...</p>
    </div>
  );
}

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

  const [inWorkspace, setInWorkspace] = useState(false);
  const [selectedPersona, setSelectedPersona] = useState<WorkspacePersona>('str_host');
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
    void handleOpenPersona(persona);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redirectSignInOutcome, user, userAccount]);

  // Count one landing page view per visit for signed-out visitors (no cookies or IDs).
  useEffect(() => {
    if (authReady && !user && !inWorkspace) trackFunnel('landing_view');
  }, [authReady, user, inWorkspace]);

  const handleOpenAuthModal = (mode: AuthModalMode, role?: WorkspacePersona) => {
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
      } else {
        const customerPersona: WorkspacePersona =
          persona === 'residential' || persona === 'str_host'
            ? persona
            : userAccount.hostType || 'residential';
        setSelectedPersona(customerPersona);
        setLaunchIntent((prev) => ({ action, nonce: prev.nonce + 1 }));
        // Host type changes are handled in account settings, not on persona open
      }
    } else {
      setSelectedPersona(persona);
      setLaunchIntent((prev) => ({ action, nonce: prev.nonce + 1 }));
    }
    setInWorkspace(true);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleSignUpSubmit = async (options: SignUpWithGoogleOptions) => {
    const signupPath: WorkspacePersona = options.role === 'cleaner' ? 'cleaner' : options.hostType;
    trackFunnel('signup_started', signupPath);
    const ok = await signUpWithGoogle(options);
    if (ok) {
      trackFunnel('signup_completed', signupPath);
      const targetPersona: WorkspacePersona =
        options.role === 'cleaner' ? 'cleaner' : options.hostType;
      setSelectedPersona(targetPersona);
      setAuthModal((prev) => ({ ...prev, open: false }));
      setInWorkspace(true);
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  const handleSignInSubmit = async () => {
    const result = await signInWithGoogle();
    if (result === 'needs_signup') {
      setAuthModal((prev) => ({ ...prev, open: true, mode: 'signup' }));
      return;
    }
    if (result) {
      setAuthModal((prev) => ({ ...prev, open: false }));
      setInWorkspace(true);
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  const handleRetrySessionVerification = async () => {
    const ok = await retrySessionVerification();
    if (ok) {
      setAuthModal((prev) => ({ ...prev, open: false }));
      setInWorkspace(true);
      window.scrollTo({ top: 0, behavior: 'instant' });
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

  if (needsRoleMigration && userAccount && user) {
    return (
      <div className="min-h-screen bg-canvas">
        <LegacyRoleMigrationModal
          account={userAccount}
          email={user.email || userAccount.email}
          onConfirmRole={async (targetRole) => {
            await completeLegacyRoleMigration(targetRole);
            setSelectedPersona(
              targetRole === 'cleaner' ? 'cleaner' : userAccount.hostType || 'residential'
            );
            setInWorkspace(true);
            window.scrollTo({ top: 0, behavior: 'instant' });
          }}
          onSignOut={async () => {
            await logout();
            setInWorkspace(false);
          }}
        />
      </div>
    );
  }

  return (
    <>
      {inWorkspace && user && userAccount ? (
        <Suspense fallback={<WorkspaceLoading />}>
          <WorkspaceShell
            initialPersona={selectedPersona}
            launchAction={launchIntent.action}
            launchNonce={launchIntent.nonce}
            onReturnHome={() => {
              setInWorkspace(false);
              window.scrollTo({ top: 0, behavior: 'instant' });
            }}
            onOpenAuthModal={handleOpenAuthModal}
          />
        </Suspense>
      ) : (
        <LandingOverview
          isSignedIn={Boolean(user)}
          userDisplayName={userAccount?.displayName || user?.displayName || null}
          userRole={userAccount?.role || null}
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
          <LinxAppShell />
        </AuthProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
