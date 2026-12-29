import { useEffect, useMemo, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { BriefcaseBusiness, House, CalendarSync, X } from 'lucide-react';
import { postPreview, rememberPreview } from '../lib/postPreview';
import { rememberCleanerTown } from '../lib/cleanerPreview';
import { GoogleSignInButton } from './GoogleSignInButton';
import './onboarding/setup.css';
import { CURRENT_LEGAL_VERSIONS, type LegalDocumentKey } from '../types/linx';
import type { SignUpWithGoogleOptions } from '../context/AuthContext';
import { formatAuthCountdown, normalizeAuthError, type AuthErrorFeedback } from '../lib/authErrors';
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
}[] = [
  {
    key: 'residential',
    title: 'Homeowner',
    subtitle: 'Book a one-time or recurring home clean.',
  },
  {
    key: 'str_host',
    title: 'Vacation rental host',
    subtitle: 'Schedule Airbnb or Vrbo turnovers between guests.',
  },
  {
    key: 'cleaner',
    title: 'Cleaner',
    subtitle: 'Find local jobs and send offers. Cleaning and booking use separate accounts.',
  },
];

export function AuthModal({
  initialMode,
  initialRole = 'residential',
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
  const dialogRef = useDialogA11y<HTMLDivElement>(signingIn ? undefined : onClose);
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [roleChoice, setRoleChoice] = useState<WorkspacePersona>(initialRole);
  const [newToLinx, setNewToLinx] = useState(false);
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
      displayName: undefined,
      termsAccepted,
      termsVersion: CURRENT_LEGAL_VERSIONS.terms,
      privacyVersion: CURRENT_LEGAL_VERSIONS.privacy,
    };
  };

  const handleContinue = async () => {
    if (isRateLimited || signingIn) return;
    if (mode === 'signin') {
      if ((await onSignIn()) === 'needs_signup') {
        setNewToLinx(true);
        setMode('signup');
      }
      return;
    }
    if (!termsAccepted) {
      setTermsError(true);
      return;
    }
    setTermsError(false);
    if (isCleanerRole) {
      rememberPreview(null);
    } else {
      rememberCleanerTown(null);
      const preview = postPreview();
      if (preview) rememberPreview({ ...preview, rental: roleChoice === 'str_host' });
    }
    await onSignUp(buildSignUpOptions());
  };

  const handleSwitchMode = (nextMode: AuthModalMode) => {
    setMode(nextMode);
    setTermsError(false);
    setTermsAccepted(false);
    setNewToLinx(false);
    // Keep active rate-limit alerts visible across tabs; clear non-blocking errors.
    if (onClearAuthError && !isRateLimited) {
      onClearAuthError();
    }
  };

  const signup = mode === 'signup';
  const RoleIcon = isCleanerRole ? BriefcaseBusiness : roleChoice === 'str_host' ? CalendarSync : House;
  const label = isRateLimited
    ? `Try again in ${formatAuthCountdown(cooldownRemainingSeconds)}`
    : signingIn
      ? 'Connecting…'
      : signup ? 'Continue with Google' : 'Sign in with Google';

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={signup ? 'Create your CleanLinx account' : 'Sign in to CleanLinx'}
      className="identity-overlay fixed inset-0 z-50 linx-scrim flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !signingIn) onClose();
      }}
    >
      <div className="identity-panel">
        <div className="flex items-center justify-between gap-4 mb-5">
          <span className="inline-flex items-center gap-2 linx-wordmark text-xl font-bold">
            <LinxMark className="size-8" /> CleanLinx
          </span>
          <button
            type="button"
            disabled={signingIn}
            onClick={onClose}
            aria-label="Close authentication modal"
            className="identity-close"
          >
            <X className="size-5" />
          </button>
        </div>
        <h2>{signup ? 'Create your account' : 'Welcome back'}</h2>
        <p className="mt-2 mb-5 text-sm text-ink-secondary" aria-live="polite">
          {signup
            ? newToLinx
              ? 'That Google account is new to CleanLinx. Confirm your account type to get started.'
              : 'We’ll use the name and email from your Google account.'
            : 'Use the Google account you joined CleanLinx with.'}
        </p>

        {effectiveError && (
          <div className="mb-4">
            <AuthFeedbackAlert
              error={effectiveError}
              cooldownRemainingSeconds={cooldownRemainingSeconds}
              busy={signingIn}
              onRetryTokenVerification={
                onRetrySessionVerification
                  ? () => void onRetrySessionVerification()
                  : () => void handleContinue()
              }
              onSignOutAndRetry={onSignOutAndRetry ? () => void onSignOutAndRetry() : undefined}
              onDismiss={onClearAuthError}
            />
          </div>
        )}

        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void handleContinue();
          }}
        >
          {signup && (
            <>
              <div>
                <label htmlFor="signup-role">Account type</label>
                <div className="identity-role relative">
                  <RoleIcon className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-accent pointer-events-none" aria-hidden="true" />
                  <select
                    id="signup-role"
                    aria-describedby="role-info"
                    value={roleChoice}
                    disabled={signingIn}
                    onChange={(e) => {
                      setRoleChoice(e.target.value as WorkspacePersona);
                      setTermsAccepted(false);
                      setTermsError(false);
                    }}
                  >
                    {ROLE_OPTIONS.map((opt) => <option key={opt.key} value={opt.key}>{opt.title}</option>)}
                  </select>
                </div>
                <p id="role-info" className="mt-1.5 text-sm text-ink-secondary">
                  {ROLE_OPTIONS.find((opt) => opt.key === roleChoice)?.subtitle}
                </p>
              </div>

              <div>
                <label className="flex items-start gap-2.5 text-sm text-ink-secondary cursor-pointer leading-relaxed">
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    disabled={signingIn}
                    aria-invalid={termsError}
                    aria-describedby={termsError ? 'terms-error' : undefined}
                    onChange={(e) => {
                      setTermsAccepted(e.target.checked);
                      if (e.target.checked) setTermsError(false);
                    }}
                  />
                  <span>
                    I agree to the CleanLinx{' '}
                    <button
                      type="button"
                      onClick={() => setLegalModalTab('terms')}
                      className="font-semibold text-accent hover:underline"
                    >
                      Terms of Service
                    </button>
                    {isCleanerRole ? ',' : ' and'}{' '}
                    <button
                      type="button"
                      onClick={() => setLegalModalTab('privacy')}
                      className="font-semibold text-accent hover:underline"
                    >
                      Privacy Policy
                    </button>
                    {isCleanerRole && (
                      <>
                        , and{' '}
                        <button
                          type="button"
                          onClick={() => setLegalModalTab('contractor')}
                          className="font-semibold text-accent hover:underline"
                        >
                          Independent Contractor Agreement
                        </button>
                      </>
                    )}.
                  </span>
                </label>
                {termsError && (
                  <p id="terms-error" role="alert" className="mt-1 text-sm text-danger pl-7">
                    Accept the agreements above to create your account.
                  </p>
                )}
              </div>
            </>
          )}
          <GoogleSignInButton type="submit" disabled={signingIn || isRateLimited} label={label} />
        </form>
        <p className="mt-5 border-t border-line pt-3 text-center text-sm text-ink-secondary">
          {signup ? 'Already have an account? ' : 'New to CleanLinx? '}
          <button
            type="button"
            disabled={signingIn}
            className="font-semibold text-accent py-2"
            onClick={() => handleSwitchMode(signup ? 'signin' : 'signup')}
          >
            {signup ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </div>

      {legalModalTab && (
        <LegalDocumentsModal initialTab={legalModalTab} onClose={() => setLegalModalTab(null)} />
      )}
    </div>
  );
}
