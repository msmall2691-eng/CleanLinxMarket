import { useEffect, useMemo, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  ArrowRight,
  Check,
  ClipboardCheck,
  Clock,
  Home,
  Building2,
  X,
} from 'lucide-react';
import {
  CURRENT_LEGAL_VERSIONS,


  type LegalDocumentKey,
} from '../types/linx';
import type { SignUpWithGoogleOptions } from '../context/AuthContext';
import {
  formatAuthCountdown,
  normalizeAuthError,
  type AuthErrorFeedback,
} from '../lib/authErrors';
import { AuthFeedbackAlert } from './AuthFeedbackAlert';
import { LegalDocumentsModal } from './LegalDocumentsModal';
import { LinxMark } from './brand/LinxMark';
import type { WorkspacePersona } from './WorkspaceShell';

export type AuthModalMode = 'signup' | 'signin';

interface AuthModalProps {
  initialMode: AuthModalMode;
  initialRole?: WorkspacePersona;
  signingIn: boolean;
  authError: string | null;
  authErrorDetails?: AuthErrorFeedback | null;
  onClose: () => void;
  onClearAuthError?: () => void;
  onSignUp: (options: SignUpWithGoogleOptions) => Promise<void>;
  onSignIn: () => Promise<'needs_signup' | void>;
  onRetrySessionVerification?: () => Promise<void>;
  onSignOutAndRetry?: () => Promise<void>;
}

const ROLE_OPTIONS: {
  key: WorkspacePersona;
  title: string;
  subtitle: string;
  icon: typeof Home;
}[] = [
  {
    key: 'residential',
    title: 'Clean my home',
    subtitle: 'Book a one-time or recurring home clean.',
    icon: Home,
  },
  {
    key: 'str_host',
    title: 'Manage a vacation rental',
    subtitle: 'Schedule Airbnb or Vrbo turnovers between guests.',
    icon: Building2,
  },
  {
    key: 'cleaner',
    title: "I'm a cleaner",
    subtitle: 'Set your area and rate, verify your ID and find local jobs.',
    icon: ClipboardCheck,
  },
];

export function AuthModal({
  initialMode,
  initialRole = 'str_host',
  signingIn,
  authError,
  authErrorDetails,
  onClose,
  onClearAuthError,
  onSignUp,
  onSignIn,
  onRetrySessionVerification,
  onSignOutAndRetry,
}: AuthModalProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onClose);
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [roleChoice, setRoleChoice] = useState<WorkspacePersona>(initialRole);
  const [displayName, setDisplayName] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const isCleanerRole = roleChoice === 'cleaner';
  const [termsError, setTermsError] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<LegalDocumentKey | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());


  const effectiveError = useMemo<AuthErrorFeedback | null>(() => {
    if (authErrorDetails) return authErrorDetails;
    if (authError) {
      return normalizeAuthError(authError, {
        flow: mode === 'signup' ? 'signup' : 'signin',
      });
    }
    return null;
  }, [authErrorDetails, authError, mode]);

  const retryAtMs =
    effectiveError?.category === 'rate_limit' ? effectiveError.retryAtMs : undefined;

  useEffect(() => {
    if (!retryAtMs) return;
    setNowMs(Date.now());
    if (retryAtMs <= Date.now()) return;

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= retryAtMs) {
        window.clearInterval(timer);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [retryAtMs]);

  const cooldownRemainingSeconds = retryAtMs
    ? Math.max(0, Math.ceil((retryAtMs - nowMs) / 1000))
    : 0;
  const isRateLimited = cooldownRemainingSeconds > 0;

  const buildSignUpOptions = (): SignUpWithGoogleOptions => {
    return {
      role: isCleanerRole ? 'cleaner' : 'customer',
      hostType: roleChoice === 'str_host' ? 'str_host' : 'residential',
      displayName: displayName.trim() || undefined,
      termsAccepted,
      termsVersion: CURRENT_LEGAL_VERSIONS.terms,
      privacyVersion: CURRENT_LEGAL_VERSIONS.privacy,
    };
  };

  const handleSubmitSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRateLimited || signingIn) return;
    if (!termsAccepted) {
      setTermsError(true);
      return;
    }
    setTermsError(false);
    await onSignUp(buildSignUpOptions());
  };

  const submitSignIn = async () => {
    if (await onSignIn() === 'needs_signup') setMode('signup');
  };

  const handleTriggerCurrentFlow = () => {
    if (isRateLimited || signingIn) return;
    if (mode === 'signup') {
      if (!termsAccepted) { setTermsError(true); return; }
      void onSignUp(buildSignUpOptions());
    } else {
      void submitSignIn();
    }
  };

  const handleSwitchMode = (nextMode: AuthModalMode) => {
    setMode(nextMode);
    // Keep active rate-limit alerts visible across tabs; clear non-blocking errors.
    if (onClearAuthError && !isRateLimited) {
      onClearAuthError();
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'signup' ? 'Create your LINX account' : 'Sign in to LINX'}
      className="fixed inset-0 z-50 linx-scrim flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !signingIn) onClose();
      }}
    >
      <div className="glass-modal rounded-3xl w-full max-w-lg max-h-[calc(100dvh-1.5rem)] sm:max-h-[92vh] overflow-hidden flex flex-col">
        {/* Top Bar */}
        <div className="px-6 pt-6 pb-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <LinxMark className="w-9 h-9 rounded-xl shadow-xs shrink-0" />
            <div>
              <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
                {mode === 'signup' ? 'Create your LINX account' : 'Welcome back'}
              </h2>
              <p className="text-xs text-ink-muted">
                {mode === 'signup'
                  ? 'Pick whether you need cleaning or do the cleaning.'
                  : 'Sign in with Google to open your account.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={signingIn}
            onClick={onClose}
            aria-label="Close authentication modal"
            className="w-10 h-10 inline-flex items-center justify-center text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-6 pb-4">
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 gap-1 p-1 bg-surface-muted rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => handleSwitchMode('signup')}
              className={`py-2 text-xs font-semibold rounded-xl transition-all cursor-pointer ${
                mode === 'signup'
                  ? 'bg-surface-solid text-ink shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => handleSwitchMode('signin')}
              className={`py-2 text-xs font-semibold rounded-xl transition-all cursor-pointer ${
                mode === 'signin'
                  ? 'bg-surface-solid text-ink shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Sign In
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="px-6 pb-6 min-h-0 overflow-y-auto overscroll-contain space-y-5">
          {effectiveError && (
            <AuthFeedbackAlert
              error={effectiveError}
              cooldownRemainingSeconds={cooldownRemainingSeconds}
              busy={signingIn}
              onRetryTokenVerification={
                onRetrySessionVerification
                  ? () => void onRetrySessionVerification()
                  : handleTriggerCurrentFlow
              }
              onSignOutAndRetry={
                onSignOutAndRetry
                  ? () => void onSignOutAndRetry()
                  : undefined
              }
              onRetrySignIn={handleTriggerCurrentFlow}
              onDismiss={onClearAuthError}
            />
          )}

          {mode === 'signup' ? (
            <form onSubmit={handleSubmitSignUp} className="space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-ink">
                  What would you like to do?
                </p>
                <div role="group" aria-label="Account type" className="space-y-2">
                  {ROLE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = roleChoice === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        aria-pressed={active}
                        disabled={signingIn}
                        onClick={() => {
                          if (active) return;
                          setRoleChoice(opt.key);
                          setTermsAccepted(false);
                          setTermsError(false);
                        }}
                        className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                          active
                            ? 'bg-accent-soft border-accent shadow-[0_0_0_1px_var(--linx-accent-line)]'
                            : 'bg-surface-subtle border-line hover:border-accent-line'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                              active
                                ? 'bg-cta text-cta-ink'
                                : 'bg-surface-muted text-ink-secondary'
                            }`}
                          >
                            <Icon className="w-4 h-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-semibold text-ink">{opt.title}</p>
                            <p className="text-xs text-ink-secondary leading-snug">{opt.subtitle}</p>
                          </div>
                        </div>
                        {active && (
                          <span className="w-5 h-5 rounded-full bg-cta text-cta-ink flex items-center justify-center shrink-0 mt-0.5">
                            <Check className="w-3 h-3" aria-hidden="true" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="signup-name" className="block text-xs font-medium text-ink-secondary mb-1">
                  Your name (optional)
                </label>
                <input
                  type="text"
                  id="signup-name" autoComplete="name" maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Defaults to your Google name"
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
                />
              </div>

              <div className="space-y-1.5">
                <label className="flex items-start gap-2.5 text-xs text-ink-secondary cursor-pointer leading-snug">
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => {
                      setTermsAccepted(e.target.checked);
                      if (e.target.checked) setTermsError(false);
                    }}
                    className="accent-accent mt-0.5 w-4 h-4 shrink-0 cursor-pointer"
                  />
                  <span>
                    I agree to the LINX{' '}
                    <button
                      type="button"
                      onClick={() => setLegalModalTab('terms')}
                      className="font-semibold text-accent hover:underline cursor-pointer"
                    >
                      Terms of Service
                    </button>
                    {isCleanerRole ? ',' : ' and'}{' '}
                    <button
                      type="button"
                      onClick={() => setLegalModalTab('privacy')}
                      className="font-semibold text-accent hover:underline cursor-pointer"
                    >
                      Privacy Policy
                    </button>
                    {isCleanerRole && (
                      <>
                        , and{' '}
                        <button
                          type="button"
                          onClick={() => setLegalModalTab('contractor')}
                          className="font-semibold text-accent hover:underline cursor-pointer"
                        >
                          Independent Contractor Agreement
                        </button>
                      </>
                    )}
                    .
                  </span>
                </label>
                {termsError && (
                  <p role="alert" className="text-xs font-medium text-danger pl-6">
                    Please accept the Terms of Service and Privacy Policy to create your account.
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={signingIn || isRateLimited}
                className="w-full h-12 inline-flex items-center justify-center gap-2 px-5 text-sm font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed transition-all shadow-sm cursor-pointer"
              >
                {isRateLimited ? (
                  <>
                    <Clock className="w-4 h-4" aria-hidden="true" />
                    <span className="font-mono tabular-nums">
                      Wait {formatAuthCountdown(cooldownRemainingSeconds)} to continue
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      {signingIn
                        ? 'Verifying & creating account...'
                        : 'Continue with Google'}
                    </span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </>
                )}
              </button>

              <p className="text-xs text-ink-muted text-center leading-relaxed">
                LINX uses Google for secure, passwordless sign-in. Host and cleaner accounts stay separate.
              </p>
            </form>
          ) : (
            <div className="space-y-5 pt-1">
              <div className="bg-surface-subtle border border-line rounded-2xl p-5 space-y-2">
                <p className="text-sm font-semibold text-ink">
                  One-tap Google Sign-In
                </p>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  LINX uses Google for secure sign-in — no extra password to remember. Your jobs, properties and payments load right away.
                </p>
              </div>

              <button
                type="button"
                disabled={signingIn || isRateLimited}
                onClick={() => void submitSignIn()}
                className="w-full h-12 inline-flex items-center justify-center gap-2 px-5 text-sm font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed transition-all shadow-sm cursor-pointer"
              >
                {isRateLimited ? (
                  <>
                    <Clock className="w-4 h-4" aria-hidden="true" />
                    <span className="font-mono tabular-nums">
                      Wait {formatAuthCountdown(cooldownRemainingSeconds)} to sign in
                    </span>
                  </>
                ) : (
                  <>
                    <span>{signingIn ? 'Verifying session...' : 'Sign In with Google'}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </>
                )}
              </button>

            </div>
          )}
        </div>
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
