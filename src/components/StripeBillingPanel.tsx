import { useCallback, useEffect, useState } from 'react';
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

  const loadConnectStatus = useCallback(async () => {
    if (!isSignedIn || activeView !== 'cleaner') return;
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

  if (!isSignedIn) {
    return null;
  }

  const handleStartOnboarding = async () => {
    setBusyAction('onboarding');
    setErrorMsg(null);
    setExternalUrl(null);
    try {
      const res = await startCleanerStripeOnboarding();
      setExternalUrl({
        label: 'Continue to Stripe Express Payout Setup',
        url: res.onboardingUrl,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to start Stripe Connect onboarding.'
      );
    } finally {
      setBusyAction(null);
    }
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
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#059669] dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Payouts Active
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-[#EA580C] dark:text-[#FB923C]">
                    {configured ? 'Setup Required' : 'Stripe Keys Pending on Server'}
                  </span>
                )}
              </div>
              <p className="text-xs text-ink-secondary max-w-2xl leading-relaxed">
                Receive 90% of every completed clean plus 100% of customer tips directly to your
                bank account via Stripe Connect Express. Linx never stores your bank credentials.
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
                  ? 'Preparing Link...'
                  : ready
                    ? 'Update Payout Details'
                    : 'Set Up Bank Payouts'}
              </span>
            </button>
          </div>
        </div>

        {connectStatus && connectStatus.connected && !ready && (
          <p className="text-xs text-[#C26B12] dark:text-orange-300 bg-[#FFF7ED] dark:bg-orange-950/40 border border-[#FED7AA] dark:border-orange-800/50 rounded-xl px-3.5 py-2.5">
            Your Stripe Express account is created, but Stripe still needs identity or bank details
            before automatic transfers activate. Click &ldquo;Set Up Bank Payouts&rdquo; to finish.
          </p>
        )}

        {externalUrl && (
          <div className="bg-accent-soft border border-accent-line rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink font-medium">
              Your secure Stripe onboarding link is ready. Open it in a new tab to complete setup:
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
          <div className="flex items-start gap-2 text-xs text-[#B91C1C] dark:text-red-300 bg-[#FEF2F2] dark:bg-red-950/40 border border-[#FECACA] dark:border-red-800/50 rounded-xl px-3.5 py-2.5">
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
                className={`text-[11px] font-semibold ${
                  hasActiveSub
                    ? 'text-[#059669] dark:text-emerald-400'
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
        <div className="flex items-start gap-2 text-xs text-[#B91C1C] dark:text-red-300 bg-[#FEF2F2] dark:bg-red-950/40 border border-[#FECACA] dark:border-red-800/50 rounded-xl px-3.5 py-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
