import { AlertCircle, Clock, X } from 'lucide-react';
import {
  formatAuthCountdown,
  getRateLimitScopeLabel,
  getVerificationStageLabel,
  type AuthErrorFeedback,
} from '../lib/authErrors';

interface AuthFeedbackAlertProps {
  error: AuthErrorFeedback;
  cooldownRemainingSeconds: number;
  busy: boolean;
  onRetryTokenVerification?: () => void;
  onSignOutAndRetry?: () => void;
  onDismiss?: () => void;
}

export function AuthFeedbackAlert({
  error,
  cooldownRemainingSeconds,
  busy,
  onRetryTokenVerification,
  onSignOutAndRetry,
  onDismiss,
}: AuthFeedbackAlertProps) {
  const limited = error.category === 'rate_limit';
  const waiting = limited && cooldownRemainingSeconds > 0;
  const refresh = error.recoverableAction === 'refresh_token';
  const reauthenticate = error.recoverableAction === 'reauthenticate' || refresh;
  const warning = limited || error.severity === 'warning';
  const Icon = limited ? Clock : AlertCircle;

  return (
    <div
      className={`rounded-xl border p-3 text-sm leading-relaxed space-y-2 ${
        warning ? 'bg-warning-soft border-warning-line text-warning' : 'bg-danger-soft border-danger-line text-danger'
      }`}
    >
      <div className="flex items-start gap-2">
        <Icon className="size-4 mt-0.5 shrink-0" aria-hidden="true" />
        <div role="alert" className="min-w-0 flex-1">
          <h3 className="font-semibold text-sm">{error.title}</h3>
          <p className="mt-1">{error.message}</p>
          {limited && (
            <p>{waiting ? 'The Google button will unlock automatically.' : 'You can try again now.'}</p>
          )}
          {!limited && error.guidance[0] && <p className="mt-1">{error.guidance[0]}</p>}
        </div>
        {onDismiss && !waiting && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss authentication alert"
            className="shrink-0 p-2 -m-1.5 rounded-lg hover:bg-black/5"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {reauthenticate && (
        <div className="flex flex-wrap items-center gap-2">
          {refresh && onRetryTokenVerification && (
            <button
              type="button"
              disabled={busy || waiting}
              onClick={onRetryTokenVerification}
              className="min-h-10 px-3 py-1.5 rounded-lg font-semibold bg-cta text-cta-ink hover:bg-cta-hover"
            >
              {busy ? 'Checking…' : 'Retry verification'}
            </button>
          )}
          {reauthenticate && onSignOutAndRetry && (
            <button
              type="button"
              disabled={busy || waiting}
              onClick={onSignOutAndRetry}
              className="min-h-10 px-3 py-1.5 rounded-lg font-semibold border border-current/25 bg-surface-solid/70"
            >
              Sign out and retry
            </button>
          )}
        </div>
      )}
      <details className="pl-6">
        <summary className="font-semibold cursor-pointer">Sign-in details</summary>
        <div className="mt-2 space-y-1 text-xs break-words">
          <p className="font-mono">{error.code} {error.httpStatus && `· HTTP ${error.httpStatus}`}</p>
          {error.verificationStage && <p>{getVerificationStageLabel(error.verificationStage)}</p>}
          {error.failureReason && <p>{error.failureReason}</p>}
          {limited && (
            <>
              <p>{getRateLimitScopeLabel(error.rateLimitScope)}</p>
              {error.rateLimitLimit !== undefined && (
                <p>{error.rateLimitRemaining ?? 0} of {error.rateLimitLimit} attempts remaining</p>
              )}
              {error.retryAfterSeconds !== undefined && (
                <p>Retry window · {formatAuthCountdown(error.retryAfterSeconds)}</p>
              )}
            </>
          )}
          {error.reasons?.map((reason, i) => <p key={i}>{reason}</p>)}
          {error.guidance.slice(limited ? 0 : 1).map((step, i) => <p key={i}>{step}</p>)}
        </div>
      </details>
    </div>
  );
}
