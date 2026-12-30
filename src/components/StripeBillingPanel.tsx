import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Landmark,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  FIELD_LIMITS,
  type ActiveView,
  type HostType,
  type UserAccount,
} from '../types/linx';
import {
  createSubscriptionCheckout,
  fetchCleanerStripeStatus,
  formatSubscriptionStatusLabel,
  openBillingPortal,
  startCleanerStripeOnboarding,
  type StripeConnectStatusResponse,
} from '../services/linxSaaS';
import { ApiRequestError } from '../lib/apiClient';
import { useAuth } from '../context/AuthContext';
import {
  isStripeOnboardingUrl,
  readPayoutReturnFlag,
  stripPayoutReturnFlag,
  type PayoutReturnFlag,
} from '../lib/payoutReturn';

interface StripeBillingPanelProps {
  activeView: ActiveView;
  hostType: HostType;
  isSignedIn: boolean;
  userAccount?: UserAccount | null;
  strPropertiesCount: number;
}

export function StripeBillingPanel({
  activeView,
  hostType,
  isSignedIn,
  userAccount,
  strPropertiesCount,
}: StripeBillingPanelProps) {
  const [connectStatus, setConnectStatus] = useState<StripeConnectStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [externalUrl, setExternalUrl] = useState<{ label: string; url: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { refreshAccount } = useAuth();

  // Back from Stripe payout setup in this tab: ?stripe_connect=return (finished or left
  // early) or ?stripe_connect=refresh (the setup link expired). Read once, then tidy the address.
  const [payoutReturn, setPayoutReturn] = useState<PayoutReturnFlag | null>(() =>
    typeof window === 'undefined' ? null : readPayoutReturnFlag(window.location.search)
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!readPayoutReturnFlag(window.location.search)) return;
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${stripPayoutReturnFlag(window.location.search)}${window.location.hash}`
    );
  }, []);

  const lastStatusLoadRef = useRef(0);
  const loadConnectStatus = useCallback(async () => {
    if (!isSignedIn || activeView !== 'cleaner') return;
    lastStatusLoadRef.current = Date.now();
    setLoadingStatus(true);
    setErrorMsg(null);
    try {
      const status = await fetchCleanerStripeStatus();
      setConnectStatus(status);
    } catch (err) {
      const msg =
        err instanceof ApiRequestError
          ? err.message
          : 'Could not check Stripe payout status right now.';
      setErrorMsg(msg);
    } finally {
      setLoadingStatus(false);
    }
  }, [isSignedIn, activeView]);

  useEffect(() => {
    void loadConnectStatus();
  }, [loadConnectStatus]);

  // The status check saves the latest payout state on the account; reload the account
  // when it differs so the getting-started steps and booking checks see it.
  const accountChargesEnabled = Boolean(userAccount?.stripeConnectChargesEnabled);
  const accountPayoutsEnabled = Boolean(userAccount?.stripeConnectPayoutsEnabled);
  const accountRefreshedForRef = useRef<StripeConnectStatusResponse | null>(null);
  useEffect(() => {
    if (!connectStatus || accountRefreshedForRef.current === connectStatus) return;
    if (
      connectStatus.chargesEnabled !== accountChargesEnabled ||
      connectStatus.payoutsEnabled !== accountPayoutsEnabled
    ) {
      // Once per status check, so a stale read can't loop.
      accountRefreshedForRef.current = connectStatus;
      void refreshAccount().catch(() => {});
    }
  }, [connectStatus, accountChargesEnabled, accountPayoutsEnabled, refreshAccount]);

  // Setup finished in another tab or window: check again when this one comes back into view.
  const awaitingStripe = Boolean(
    connectStatus?.connected && !(connectStatus.chargesEnabled && connectStatus.payoutsEnabled)
  );
  useEffect(() => {
    if (!awaitingStripe || typeof window === 'undefined') return;
    const recheck = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastStatusLoadRef.current < 15_000) return;
      void loadConnectStatus();
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [awaitingStripe, loadConnectStatus]);

  if (!isSignedIn) {
    return null;
  }

  // One tap: get a fresh setup link and go to Stripe in this tab. Stripe sends the cleaner
  // back to /?stripe_connect=return when they finish.
  const handleStartOnboarding = async () => {
    setBusyAction('onboarding');
    setErrorMsg(null);
    setExternalUrl(null);
    try {
      const res = await startCleanerStripeOnboarding();
      if (!isStripeOnboardingUrl(res.onboardingUrl)) {
        throw new Error('Could not open Stripe payout setup. Please try again.');
      }
      window.location.assign(res.onboardingUrl);
      // Keep the button busy while the browser leaves for Stripe.
      return;
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to start Stripe Connect onboarding.'
      );
    }
    setBusyAction(null);
  };

  const handleStartSubscription = async (plan: 'str_pro' | 'home_pass') => {
    setBusyAction(plan);
    setErrorMsg(null);
    setExternalUrl(null);
    try {
      const quantity = plan === 'str_pro' ? Math.max(1, strPropertiesCount) : 1;
      const res = await createSubscriptionCheckout(plan, quantity);
      setExternalUrl({
        label:
          plan === 'str_pro'
            ? `Complete STR Pro Checkout (${quantity} ${quantity === 1 ? 'listing' : 'listings'})`
            : 'Complete Home Pass Checkout ($9/mo)',
        url: res.checkoutUrl,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to create Stripe Checkout session.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenPortal = async () => {
    setBusyAction('portal');
    setErrorMsg(null);
    setExternalUrl(null);
    try {
      const res = await openBillingPortal();
      setExternalUrl({
        label: 'Open Stripe Billing Portal',
        url: res.portalUrl,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to open Stripe Billing Portal.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  if (activeView === 'cleaner') {
    const ready = Boolean(
      connectStatus?.chargesEnabled && connectStatus?.payoutsEnabled
    );
    const configured = connectStatus?.stripeConfigured ?? true;

    return (
      <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-accent-soft border border-accent-line text-accent flex items-center justify-center shrink-0">
              <Landmark className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-ink">
                  Direct Bank Payouts (Stripe Connect)
                </h2>
                {ready ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Payouts Active
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-warning">
                    {configured ? 'Setup Required' : 'Stripe Keys Pending on Server'}
                  </span>
                )}
              </div>
              <p className="text-xs text-ink-secondary max-w-2xl leading-relaxed">
                Receive 90% of every completed clean plus 100% of customer tips directly to your
                bank account via Stripe Connect Express. LINX never stores your bank credentials.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingStatus}
              onClick={() => void loadConnectStatus()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink bg-surface-muted hover:bg-surface-subtle border border-line rounded-full transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              disabled={busyAction === 'onboarding'}
              onClick={() => void handleStartOnboarding()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full transition-colors disabled:opacity-60 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {busyAction === 'onboarding'
                  ? 'Opening Stripe...'
                  : ready
                    ? 'Update Payout Details'
                    : 'Set Up Bank Payouts'}
              </span>
            </button>
          </div>
        </div>

        {connectStatus && connectStatus.connected && !ready && (
          <p className="text-xs text-warning bg-warning-soft border border-warning-line rounded-xl px-3.5 py-2.5">
            Your Stripe Express account is created, but Stripe still needs identity or bank details
            before automatic transfers activate. Click &ldquo;Set Up Bank Payouts&rdquo; to finish.
          </p>
        )}

        {payoutReturn === 'return' && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 text-xs bg-accent-soft border border-accent-line rounded-2xl px-3.5 py-2.5"
          >
            <span className="font-medium text-ink">
              {loadingStatus && !connectStatus
                ? 'Back from Stripe. Checking your payouts...'
                : ready
                  ? 'Payouts are set up. Hosts can now pay you by card.'
                  : 'Back from Stripe. A few details are still needed to turn on payouts.'}
            </span>
            <button
              type="button"
              onClick={() => setPayoutReturn(null)}
              className="text-xs font-semibold text-ink-muted hover:text-ink cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {payoutReturn === 'refresh' && !ready && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 text-xs bg-accent-soft border border-accent-line rounded-2xl px-3.5 py-2.5"
          >
            <span className="font-medium text-ink">Your Stripe link expired. Pick up where you left off.</span>
            <button
              type="button"
              disabled={busyAction === 'onboarding'}
              onClick={() => void handleStartOnboarding()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full transition-colors disabled:opacity-60 cursor-pointer"
            >
              {busyAction === 'onboarding' ? 'Opening Stripe...' : 'Continue payout setup'}
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2 text-xs text-danger bg-danger-soft border border-danger-line rounded-xl px-3.5 py-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    );
  }

  const subStatus = userAccount?.strSubscriptionStatus || 'none';
  const hasActiveSub = subStatus === 'active' || subStatus === 'trialing';
  const subPlan = userAccount?.strSubscriptionPlan || 'none';

  return (
    <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-accent-soft border border-accent-line text-accent flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-ink">
                Stripe Subscription &amp; Billing
              </h2>
              <span
                className={`text-xs font-semibold ${
                  hasActiveSub
                    ? 'text-success'
                    : 'text-ink-muted'
                }`}
              >
                {hasActiveSub
                  ? `${subPlan === 'str_pro' ? 'STR Pro' : 'Home Pass'} · ${formatSubscriptionStatusLabel(subStatus)}`
                  : 'Pay-Per-Clean ($0/mo)'}
              </span>
            </div>
            <p className="text-xs text-ink-secondary max-w-2xl leading-relaxed">
              {hostType === 'str_host'
                ? `STR Pro ($${FIELD_LIMITS.strMonthlyFeePerProperty}/property/mo) unlocks automated server-side Airbnb/VRBO iCal syncing and waives the $${FIELD_LIMITS.residentialPerJobFee} per-booking fee on every turnover.`
                : `Pay $${FIELD_LIMITS.residentialPerJobFee} flat per clean, or subscribe to Home Pass ($${FIELD_LIMITS.residentialHomePassMonthly}/mo) for unlimited $0-fee home bookings.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!hasActiveSub && (
            <>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleStartSubscription('str_pro')}
                className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full transition-colors disabled:opacity-60 cursor-pointer"
              >
                {busyAction === 'str_pro'
                  ? 'Creating Checkout...'
                  : `Subscribe STR Pro ($${FIELD_LIMITS.strMonthlyFeePerProperty}/prop/mo)`}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleStartSubscription('home_pass')}
                className="px-4 py-2 text-xs font-semibold text-ink bg-surface-muted hover:bg-surface-subtle border border-line rounded-full transition-colors disabled:opacity-60 cursor-pointer"
              >
                {busyAction === 'home_pass'
                  ? 'Creating Checkout...'
                  : `Home Pass ($${FIELD_LIMITS.residentialHomePassMonthly}/mo)`}
              </button>
            </>
          )}

          {(hasActiveSub || Boolean(userAccount?.stripeCustomerId)) && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleOpenPortal()}
              className="px-4 py-2 text-xs font-semibold text-ink bg-surface-muted hover:bg-surface-subtle border border-line rounded-full transition-colors disabled:opacity-60 cursor-pointer"
            >
              {busyAction === 'portal' ? 'Opening Portal...' : 'Manage Billing in Stripe'}
            </button>
          )}
        </div>
      </div>

      {externalUrl && (
        <div className="bg-accent-soft border border-accent-line rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-ink font-medium">
            Your secure Stripe billing link is ready:
          </p>
          <a
            href={externalUrl.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full transition-colors"
          >
            <span>{externalUrl.label}</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 text-xs text-danger bg-danger-soft border border-danger-line rounded-xl px-3.5 py-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
