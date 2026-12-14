import { useState } from 'react';
import {
  AlertTriangle,
  AppWindow,
  ChevronDown,
  ChevronUp,
  Clock,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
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
  onRetrySignIn?: () => void;
  onDismiss?: () => void;
}

export function AuthFeedbackAlert({
  error,
  cooldownRemainingSeconds,
  busy,
  onRetryTokenVerification,
  onSignOutAndRetry,
  onRetrySignIn,
  onDismiss,
}: AuthFeedbackAlertProps) {
  const [detailsExpanded, setDetailsExpanded] = useState(
    error.category === 'token_verification'
  );

  const isRateLimit = error.category === 'rate_limit';
  const isTokenError = error.category === 'token_verification';
  const isCooldownActive = isRateLimit && cooldownRemainingSeconds > 0;
  const isWarning = error.severity === 'warning' || isRateLimit;

  const containerClasses = isWarning
    ? 'bg-[#FFFBEB] dark:bg-amber-950/40 border-[#FCD34D] dark:border-amber-700/60 text-[#92400E] dark:text-amber-200'
    : 'bg-[#FEF2F2] dark:bg-red-950/45 border-[#FCA5A5] dark:border-red-800/60 text-[#991B1B] dark:text-red-200';

  const iconBoxClasses = isWarning
    ? 'bg-[#FEF3C7] dark:bg-amber-900/50 text-[#B45309] dark:text-amber-300'
    : 'bg-[#FEE2E2] dark:bg-red-900/50 text-[#B91C1C] dark:text-red-300';

  const detailSurfaceClasses = isWarning
    ? 'bg-white/70 dark:bg-amber-950/50 border-[#FDE68A] dark:border-amber-800/50'
    : 'bg-white/70 dark:bg-red-950/50 border-[#FECACA] dark:border-red-800/50';

  const mutedTextClasses = isWarning
    ? 'text-[#B45309] dark:text-amber-300/90'
    : 'text-[#B91C1C] dark:text-red-300/90';

  const Icon = isRateLimit
    ? Clock
    : isTokenError
      ? KeyRound
      : error.category === 'popup'
        ? AppWindow
        : error.category === 'network'
          ? WifiOff
          : error.category === 'account' || error.category === 'configuration'
            ? ShieldAlert
            : AlertTriangle;

  const categoryBadgeLabel = isRateLimit
    ? getRateLimitScopeLabel(error.rateLimitScope)
    : isTokenError
      ? 'Token Verification Failure'
      : error.category === 'popup'
        ? 'Browser Popup Blocked'
        : error.category === 'network'
          ? 'Connection Issue'
          : error.category === 'account'
            ? 'Account Restriction'
            : error.category === 'configuration'
              ? 'Configuration Alert'
              : 'Authentication Alert';

  const showDiagnosticToggle =
    isTokenError ||
    isRateLimit ||
    Boolean(error.httpStatus) ||
    Boolean(error.reasons && error.reasons.length > 0);

  return (
    <div
      role="alert"
      aria-live={isRateLimit ? 'polite' : 'assertive'}
      className={`rounded-2xl border p-4 space-y-3 transition-colors ${containerClasses}`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${iconBoxClasses}`}
          >
            <Icon className="w-4 h-4" aria-hidden="true" />
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] opacity-90">
                {categoryBadgeLabel}
              </span>
              {error.httpStatus && (
                <span className="font-mono text-[10px] font-medium px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
                  HTTP {error.httpStatus}
                </span>
              )}
            </div>

            <h3 className="text-sm font-semibold leading-snug text-current">
              {error.title}
            </h3>

            <p className={`text-xs leading-relaxed ${mutedTextClasses}`}>
              {error.message}
            </p>
          </div>
        </div>

        {onDismiss && !isCooldownActive && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss authentication alert"
            className="p-1 rounded-lg opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Live Rate-Limit Cooldown Banner */}
      {isRateLimit && (
        <div
          className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 ${detailSurfaceClasses}`}
        >
          <div className="space-y-0.5">
            <p className="text-[11px] font-semibold text-current">
              {isCooldownActive
                ? 'Temporary cooldown active'
                : 'Cooldown complete'}
            </p>
            <p className={`text-[11px] ${mutedTextClasses}`}>
              {isCooldownActive
                ? 'Sign-in buttons will unlock automatically once the window resets.'
                : 'You can safely try signing in again now.'}
            </p>
          </div>

          <div
            aria-live="polite"
            className={`font-mono text-xs font-semibold tabular-nums px-2.5 py-1 rounded-lg shrink-0 ${
              isCooldownActive
                ? 'bg-[#FDE68A]/70 dark:bg-amber-800/60 text-[#78350F] dark:text-amber-100'
                : 'bg-[#DCFCE7] dark:bg-emerald-900/50 text-[#166534] dark:text-emerald-200'
            }`}
          >
            {isCooldownActive
              ? `Retry in ${formatAuthCountdown(cooldownRemainingSeconds)}`
              : 'Ready to retry'}
          </div>
        </div>
      )}

      {/* Specific Failure Reason Callout */}
      {error.failureReason && (
        <div
          className={`rounded-xl border px-3 py-2.5 space-y-1 ${detailSurfaceClasses}`}
        >
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] opacity-80">
            {isTokenError ? 'Verification failure reason' : 'Alert details'}
          </p>
          <p className="text-xs leading-relaxed text-current">
            {error.failureReason}
          </p>
        </div>
      )}

      {/* Collapsible Structured Diagnostics */}
      {showDiagnosticToggle && (
        <div>
          <button
            type="button"
            onClick={() => setDetailsExpanded((prev) => !prev)}
            aria-expanded={detailsExpanded}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold opacity-85 hover:opacity-100 transition-opacity cursor-pointer"
          >
            {detailsExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {detailsExpanded ? 'Hide verification details' : 'Show verification details'}
            </span>
          </button>

          {detailsExpanded && (
            <div
              className={`mt-2 rounded-xl border px-3 py-2.5 space-y-2 text-[11px] ${detailSurfaceClasses}`}
            >
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                <div>
                  <dt className="font-mono text-[10px] uppercase tracking-[0.06em] opacity-70">
                    Error Code
                  </dt>
                  <dd className="font-mono font-semibold break-all text-current">
                    {error.code}
                  </dd>
                </div>

                {error.verificationStage && (
                  <div>
                    <dt className="font-mono text-[10px] uppercase tracking-[0.06em] opacity-70">
                      Stage
                    </dt>
                    <dd className="font-medium text-current">
                      {getVerificationStageLabel(error.verificationStage)}
                    </dd>
                  </div>
                )}

                {isRateLimit && error.rateLimitLimit !== undefined && (
                  <div>
                    <dt className="font-mono text-[10px] uppercase tracking-[0.06em] opacity-70">
                      Request Quota
                    </dt>
                    <dd className="font-mono tabular-nums font-medium text-current">
                      {error.rateLimitRemaining ?? 0} of {error.rateLimitLimit} remaining
                    </dd>
                  </div>
                )}

                {isRateLimit && error.retryAfterSeconds !== undefined && (
                  <div>
                    <dt className="font-mono text-[10px] uppercase tracking-[0.06em] opacity-70">
                      Retry Window
                    </dt>
                    <dd className="font-mono tabular-nums font-medium text-current">
                      {formatAuthCountdown(error.retryAfterSeconds)}
                    </dd>
                  </div>
                )}
              </dl>

              {error.reasons && error.reasons.length > 0 && (
                <div className="pt-1.5 border-t border-black/10 dark:border-white/10 space-y-1">
                  <p className="font-mono text-[10px] uppercase tracking-[0.06em] opacity-70">
                    Server Response
                  </p>
                  <ul className="space-y-0.5 list-disc pl-4">
                    {error.reasons.map((reason, idx) => (
                      <li key={idx} className="leading-snug text-current">
                        {reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Actionable Guidance */}
      {error.guidance.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold text-current">
            Recommended next steps
          </p>
          <ul className={`space-y-1 text-[11px] leading-snug list-disc pl-4 ${mutedTextClasses}`}>
            {error.guidance.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Contextual Recovery Actions */}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        {error.recoverableAction === 'refresh_token' && onRetryTokenVerification && (
          <button
            type="button"
            disabled={busy || isCooldownActive}
            onClick={onRetryTokenVerification}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cta text-cta-ink hover:bg-cta-hover disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{busy ? 'Refreshing token...' : 'Refresh Token & Retry'}</span>
          </button>
        )}

        {(error.recoverableAction === 'reauthenticate' ||
          (error.recoverableAction === 'refresh_token' && onSignOutAndRetry)) &&
          onSignOutAndRetry && (
            <button
              type="button"
              disabled={busy}
              onClick={onSignOutAndRetry}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                error.recoverableAction === 'reauthenticate'
                  ? 'bg-cta text-cta-ink hover:bg-cta-hover'
                  : 'bg-white/80 dark:bg-white/10 border border-current/20 text-current hover:bg-white dark:hover:bg-white/15'
              }`}
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out & Re-authenticate</span>
            </button>
          )}

        {((error.recoverableAction === 'retry_signin' ||
          error.recoverableAction === 'check_popups') ||
          (isRateLimit && !isCooldownActive)) &&
          onRetrySignIn && (
            <button
              type="button"
              disabled={busy || isCooldownActive}
              onClick={onRetrySignIn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cta text-cta-ink hover:bg-cta-hover disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{isRateLimit ? 'Try Again Now' : 'Retry Sign-In'}</span>
            </button>
          )}
      </div>
    </div>
  );
}
