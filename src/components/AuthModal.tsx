import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ClipboardCheck,
  Clock,
  Home,
  X,
} from 'lucide-react';
import {
  CURRENT_LEGAL_VERSIONS,
  type AccountRole,
  type HostType,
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
import { NewEnglandTownOptions } from './NewEnglandTownOptions';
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
  onSignIn: () => Promise<void>;
  onRetrySessionVerification?: () => Promise<void>;
  onSignOutAndRetry?: () => Promise<void>;
  onTryDemo: (persona: WorkspacePersona) => void;
}

const ROLE_OPTIONS: {
  key: AccountRole;
  title: string;
  subtitle: string;
  meta: string;
  icon: typeof Home;
}[] = [
  {
    key: 'customer',
    title: 'Customer',
    subtitle:
      'Homeowners, property managers, short-term rental hosts, and commercial property representatives.',
    meta: 'Manage multiple properties · $0/mo home ($6/booking) · Optional $19/mo STR sync',
    icon: Home,
  },
  {
    key: 'cleaner',
    title: 'Cleaner',
    subtitle: 'Independent cleaning professionals and solo cleaning businesses.',
    meta: 'Free to join · 10% platform fee · 100% tips',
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
  onTryDemo,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [roleChoice, setRoleChoice] = useState<AccountRole>(
    initialRole === 'cleaner' ? 'cleaner' : 'customer'
  );
  const [displayName, setDisplayName] = useState('');
  const [homeTown, setHomeTown] = useState<string>('Portland, ME');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsError, setTermsError] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<LegalDocumentKey | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const isCleanerRole = roleChoice === 'cleaner';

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
    const hostType: HostType = initialRole === 'residential' ? 'residential' : 'str_host';
    return {
      role: roleChoice,
      hostType,
      displayName: displayName.trim() || undefined,
      homeTown: isCleanerRole ? homeTown : undefined,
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

  const handleTriggerCurrentFlow = () => {
    if (isRateLimited || signingIn) return;
    if (mode === 'signup') {
      void onSignUp(buildSignUpOptions());
    } else {
      void onSignIn();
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
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'signup' ? 'Create your Linx account' : 'Sign in to Linx'}
      className="fixed inset-0 z-50 bg-[#050912]/55 backdrop-blur-md flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !signingIn) onClose();
      }}
    >
      <div className="glass-modal rounded-3xl w-full max-w-lg max-h-[92vh] overflow-hidden flex flex-col">
        {/* Top Bar */}
        <div className="px-6 pt-6 pb-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-cta text-cta-ink font-display font-bold text-lg flex items-center justify-center shrink-0">
              L
            </div>
            <div>
              <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
                {mode === 'signup' ? 'Create your Linx account' : 'Welcome back'}
              </h2>
              <p className="text-xs text-ink-muted">
                {mode === 'signup'
                  ? 'Choose Customer or Cleaner to keep account permissions cleanly separated.'
                  : 'Sign in with Google to open your account.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={signingIn}
            onClick={onClose}
            aria-label="Close authentication modal"
            className="p-2 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer shrink-0"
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
              className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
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
              className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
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
        <div className="px-6 pb-6 overflow-y-auto space-y-5">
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
                  Select your account type
                </p>
                <div className="space-y-2">
                  {ROLE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = roleChoice === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setRoleChoice(opt.key)}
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
                            <p className="text-[11px] font-mono tabular-nums text-ink-muted pt-0.5">
                              {opt.meta}
                            </p>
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className={isCleanerRole ? '' : 'sm:col-span-2'}>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">
                    Your name (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Defaults to your Google name"
                    className="w-full px-3.5 py-2.5 text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
                  />
                </div>

                {isCleanerRole && (
                  <div>
                    <label className="block text-xs font-medium text-ink-secondary mb-1">
                      Home city
                    </label>
                    <select
                      value={homeTown}
                      onChange={(e) => setHomeTown(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
                    >
                      <NewEnglandTownOptions />
                    </select>
                  </div>
                )}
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
                    I agree to the Linx{' '}
                    <button
                      type="button"
                      onClick={() => setLegalModalTab('terms')}
                      className="font-semibold text-accent hover:underline cursor-pointer"
                    >
                      Terms of Service
                    </button>
                    ,{' '}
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
                  <p className="text-[11px] font-medium text-[#DC2626] dark:text-red-400 pl-6">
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

              <p className="text-[11px] text-ink-muted text-center leading-relaxed">
                Uses verified Google Sign-In. Customer and Cleaner accounts are kept separate to
                protect property access codes and marketplace permissions.
              </p>
            </form>
          ) : (
            <div className="space-y-5 pt-1">
              <div className="bg-surface-subtle border border-line rounded-2xl p-5 space-y-2">
                <p className="text-sm font-semibold text-ink">
                  One-tap Google Sign-In
                </p>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  We verify your session token and load your saved Customer or Cleaner account,
                  active jobs, properties, and payment history automatically.
                </p>
              </div>

              <button
                type="button"
                disabled={signingIn || isRateLimited}
                onClick={() => void onSignIn()}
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

              <div className="pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
                <span>Want to look around first?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onTryDemo(
                      roleChoice === 'cleaner'
                        ? 'cleaner'
                        : initialRole === 'residential'
                          ? 'residential'
                          : 'str_host'
                    );
                  }}
                  className="font-semibold text-accent hover:underline cursor-pointer"
                >
                  Open Interactive Preview →
                </button>
              </div>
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
