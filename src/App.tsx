import { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  AuthProvider,
  useAuth,
  type SignUpWithGoogleOptions,
} from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingOverview } from './components/LandingOverview';
import {
  WorkspaceShell,
  type WorkspaceLaunchAction,
  type WorkspacePersona,
} from './components/WorkspaceShell';
import { AuthModal, type AuthModalMode } from './components/AuthModal';
import { LegacyRoleMigrationModal } from './components/LegacyRoleMigrationModal';
import { isCleanerAccountRole } from './types/linx';

function LinxAppShell() {
  const {
    user,
    authReady,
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

  const handleOpenAuthModal = (mode: AuthModalMode, role?: WorkspacePersona) => {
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
        setLaunchIntent((prev) => ({ action: 'default', nonce: prev.nonce + 1 }));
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
    const ok = await signUpWithGoogle(options);
    if (ok) {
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
          <div className="w-12 h-12 rounded-2xl bg-cta text-cta-ink linx-wordmark font-semibold text-2xl flex items-center justify-center mx-auto shadow-md">
            L
          </div>
          <div className="space-y-1">
            <p className="linx-wordmark text-xl font-semibold text-ink">
              Linx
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
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  useEffect(() => {
    const handleQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  return (
    <ThemeProvider>
      <ErrorBoundary>
        {quotaExceeded && (
          <div className="bg-[#FFF7ED] dark:bg-orange-950/60 border-b border-[#FED7AA] dark:border-orange-800/60 text-[#9A3412] dark:text-orange-200 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-[#7C2D12] dark:text-orange-100 hover:opacity-80"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        <APIProvider
          apiKey={mapsApiKey}
          libraries={['places', 'marker', 'geometry']}
          language="en"
          region="US"
        >
          <AuthProvider>
            <LinxAppShell />
          </AuthProvider>
        </APIProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
