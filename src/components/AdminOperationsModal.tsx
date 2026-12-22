import React, { useCallback, useEffect, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  Shield,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  fetchAdminDisputes,
  fetchAdminFunnel,
  fetchAdminOverview,
  fetchAdminVerifications,
  refundJobPayment,
  submitAdminVerificationDecision,
  fetchAdminIdDocumentUrl,
  type AdminFunnelPath,
  type AdminFunnelResponse,
  type AdminOverviewResponse,
  type AdminVerificationQueueItem,
} from '../services/linxSaaS';
import type { Job } from '../types/linx';

interface AdminOperationsModalProps {
  onClose: () => void;
}

type AdminTab = 'overview' | 'signups' | 'verifications' | 'disputes';

const FUNNEL_PATH_LABELS: Array<{ path: AdminFunnelPath; label: string }> = [
  { path: 'residential', label: 'Home cleaning' },
  { path: 'str_host', label: 'Short-term rental host' },
  { path: 'cleaner', label: 'Cleaner' },
  { path: 'unspecified', label: 'No path picked' },
];

function sumCounts(counts: Record<AdminFunnelPath, number>): number {
  return counts.residential + counts.str_host + counts.cleaner + counts.unspecified;
}

function percentOf(part: number, whole: number): string {
  if (!whole) return '–';
  return `${Math.round((part / whole) * 100)}%`;
}

function formatFunnelDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function AdminOperationsModal({ onClose }: AdminOperationsModalProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onClose);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [verifications, setVerifications] = useState<AdminVerificationQueueItem[]>([]);
  const [disputes, setDisputes] = useState<Job[]>([]);
  const [funnel, setFunnel] = useState<AdminFunnelResponse | null>(null);
  const [funnelDays, setFunnelDays] = useState(30);
  const [funnelError, setFunnelError] = useState<string | null>(null);
  const [reviewNotesByCleaner, setReviewNotesByCleaner] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ov, ver, disp] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminVerifications(),
        fetchAdminDisputes(),
      ]);
      setOverview(ov);
      setVerifications(ver.queue);
      setDisputes(disp.jobs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load admin operations data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Sign-up numbers load on their own, so a problem here never blocks the rest of the console.
  useEffect(() => {
    let cancelled = false;
    setFunnelError(null);
    fetchAdminFunnel(funnelDays)
      .then((data) => {
        if (!cancelled) setFunnel(data);
      })
      .catch((err) => {
        if (!cancelled) setFunnelError(err instanceof Error ? err.message : 'Unable to load sign-up numbers.');
      });
    return () => {
      cancelled = true;
    };
  }, [funnelDays]);

  type CredentialDecision =
    | { idVerified: boolean }
    | { backgroundCheckStatus: 'verified' | 'none' }
    | { insuranceStatus: 'verified' | 'none' };

  const handleVerificationDecision = async (
    cleanerId: string,
    decision: CredentialDecision,
    doneMessage: string
  ) => {
    setBusyId(cleanerId);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const note = reviewNotesByCleaner[cleanerId]?.trim() || '';
      await submitAdminVerificationDecision(cleanerId, { ...decision, note });
      setNoticeMsg(doneMessage);
      await loadAll();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not apply verification decision.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleViewId = async (cleanerId: string) => {
    setErrorMsg(null);
    // Open the tab synchronously so pop-up blockers allow it, then point it at the short-lived link
    const win = window.open('', '_blank');
    if (win) win.opener = null;
    try {
      const url = await fetchAdminIdDocumentUrl(cleanerId);
      if (win) win.location.href = url;
      else window.open(url, '_blank', 'noopener');
    } catch (err) {
      win?.close();
      setErrorMsg(err instanceof Error ? err.message : 'Could not open this ID photo.');
    }
  };

  const handleRefundJob = async (job: Job) => {
    setBusyId(job.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await refundJobPayment(job.id, {
        reason: 'Admin dispute resolution refund',
      });
      setNoticeMsg(
        `Stripe refund ${res.refundId} processed ($${(res.amountCents / 100).toFixed(2)}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not issue Stripe refund.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="LINX Platform Operations Console"
      className="fixed inset-0 z-50 linx-scrim flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-modal rounded-3xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-cta text-cta-ink flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-ink">
                LINX Operations Console
              </h2>
              <p className="text-xs text-ink-muted">
                Cleaner verification reviews, Stripe refunds, and live integration readiness
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-ink bg-surface-muted rounded-full hover:bg-surface-subtle cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close admin console"
              className="p-2 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="px-6 py-2.5 border-b border-line-soft flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('overview')}
            aria-pressed={tab === 'overview'}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'overview'
                ? 'bg-cta text-cta-ink'
                : 'bg-surface-muted text-ink-secondary hover:text-ink'
            }`}
          >
            Overview &amp; Readiness
          </button>
          <button
            type="button"
            onClick={() => setTab('signups')}
            aria-pressed={tab === 'signups'}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'signups'
                ? 'bg-cta text-cta-ink'
                : 'bg-surface-muted text-ink-secondary hover:text-ink'
            }`}
          >
            Sign-ups
          </button>
          <button
            type="button"
            onClick={() => setTab('verifications')}
            aria-pressed={tab === 'verifications'}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'verifications'
                ? 'bg-cta text-cta-ink'
                : 'bg-surface-muted text-ink-secondary hover:text-ink'
            }`}
          >
            Verification Queue ({verifications.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('disputes')}
            aria-pressed={tab === 'disputes'}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'disputes'
                ? 'bg-cta text-cta-ink'
                : 'bg-surface-muted text-ink-secondary hover:text-ink'
            }`}
          >
            Payments &amp; Disputes ({disputes.length})
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-2 text-xs text-danger bg-danger-soft border border-danger-line rounded-xl px-4 py-3">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {noticeMsg && (
            <div className="flex items-start gap-2 text-xs text-success bg-success-soft border border-success-line rounded-xl px-4 py-3">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{noticeMsg}</span>
            </div>
          )}

          {loading && !overview ? (
            <p className="text-sm text-ink-muted py-12 text-center">
              Loading marketplace operations...
            </p>
          ) : (
            <>
              {tab === 'overview' && overview && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                    <div className="bg-surface-subtle border border-line rounded-2xl p-4">
                      <p className="text-xs text-ink-muted">Verified Cleaners</p>
                      <p className="font-mono tabular-nums text-2xl font-bold text-success mt-1">
                        {overview.counts.verifiedCleaners}
                      </p>
                      <p className="text-xs text-ink-muted mt-0.5">
                        of {overview.counts.totalCleaners} total
                      </p>
                    </div>
                    <div className="bg-surface-subtle border border-line rounded-2xl p-4">
                      <p className="text-xs text-ink-muted">Pending Reviews</p>
                      <p className="font-mono tabular-nums text-2xl font-bold text-warning mt-1">
                        {overview.counts.pendingVerifications}
                      </p>
                    </div>
                    <div className="bg-surface-subtle border border-line rounded-2xl p-4">
                      <p className="text-xs text-ink-muted">Active Jobs</p>
                      <p className="font-mono tabular-nums text-2xl font-bold text-ink mt-1">
                        {overview.counts.activeJobs}
                      </p>
                    </div>
                    <div className="bg-surface-subtle border border-line rounded-2xl p-4">
                      <p className="text-xs text-ink-muted">Disputed / Failed Pay</p>
                      <p className="font-mono tabular-nums text-2xl font-bold text-ink mt-1">
                        {overview.counts.disputedOrFailedPayments}
                      </p>
                    </div>
                  </div>

                  {/* Integration Readiness Checklist */}
                  <div className="bg-surface-subtle border border-line rounded-2xl p-5 space-y-3">
                    <h3 className="text-sm font-bold text-ink">
                      Production Integration Readiness
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                      {[
                        { label: 'Stripe Payments & Connect', ok: overview.readiness.stripe.configured },
                        { label: 'Stripe Webhook Secret', ok: overview.readiness.stripe.webhookConfigured },
                        { label: 'STR Pro Subscription Price', ok: overview.readiness.stripe.strPriceConfigured },
                        { label: 'Home Pass Subscription Price', ok: overview.readiness.stripe.homePassPriceConfigured },
                        { label: 'Twilio Live SMS', ok: overview.readiness.notifications.smsConfigured },
                        { label: 'Resend Transactional Email', ok: overview.readiness.notifications.emailConfigured },
                        { label: 'GCS Signed Media Uploads', ok: overview.readiness.storage.configured },
                      ].map((item) => (
                        <div
                          key={item.label}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface-solid border border-line-soft"
                        >
                          <span className="font-medium text-ink">{item.label}</span>
                          <span
                            className={`font-semibold ${
                              item.ok
                                ? 'text-success'
                                : 'text-warning'
                            }`}
                          >
                            {item.ok ? 'Configured' : 'Env Needed'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Recent Audit Logs */}
                  <div className="bg-surface-subtle border border-line rounded-2xl p-5 space-y-3">
                    <h3 className="text-sm font-bold text-ink">Recent Admin Audit Trail</h3>
                    {overview.recentAuditLogs.length === 0 ? (
                      <p className="text-xs text-ink-muted">No admin actions logged yet.</p>
                    ) : (
                      <div className="divide-y divide-line-soft text-xs">
                        {overview.recentAuditLogs.map((log) => (
                          <div key={log.id} className="py-2.5 flex items-center justify-between gap-4">
                            <div className="min-w-0">
                              <p className="font-semibold text-ink">{log.summary}</p>
                              <p className="text-ink-muted">
                                {log.actorEmail || log.actorUid} · {log.action} · {log.targetCollection}/{log.targetId}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'signups' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-ink">Sign-up funnel</h3>
                      <p className="text-xs text-ink-muted mt-0.5">
                        How many visitors reach each step, counted inside LINX.
                      </p>
                    </div>
                    <div className="flex gap-1.5" role="group" aria-label="Time period">
                      {[7, 30, 90].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setFunnelDays(d)}
                          aria-pressed={funnelDays === d}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                            funnelDays === d
                              ? 'bg-cta text-cta-ink'
                              : 'bg-surface-muted text-ink-secondary hover:text-ink'
                          }`}
                        >
                          {d} days
                        </button>
                      ))}
                    </div>
                  </div>

                  {funnelError ? (
                    <p className="text-xs text-danger">{funnelError}</p>
                  ) : !funnel ? (
                    <p className="text-sm text-ink-muted py-8 text-center">Loading sign-up numbers...</p>
                  ) : (
                    (() => {
                      const picked = sumCounts(funnel.totals.pathSelected);
                      const started = sumCounts(funnel.totals.signupStarted);
                      const finished = sumCounts(funnel.totals.signupCompleted);
                      const steps = [
                        { label: 'Visited the landing page', value: funnel.totals.landingViews, note: '' },
                        { label: 'Picked a path', value: picked, note: percentOf(picked, funnel.totals.landingViews) },
                        { label: 'Started sign-up', value: started, note: percentOf(started, funnel.totals.landingViews) },
                        { label: 'Finished sign-up', value: finished, note: percentOf(finished, funnel.totals.landingViews) },
                      ];
                      const activeDays = [...funnel.daily]
                        .reverse()
                        .filter(
                          (day) =>
                            day.landingViews +
                              sumCounts(day.pathSelected) +
                              sumCounts(day.signupStarted) +
                              sumCounts(day.signupCompleted) >
                            0
                        )
                        .slice(0, 14);
                      return (
                        <>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                            {steps.map((step) => (
                              <div key={step.label} className="bg-surface-subtle border border-line rounded-2xl p-4">
                                <p className="text-xs text-ink-muted">{step.label}</p>
                                <p className="font-mono tabular-nums text-2xl font-bold text-ink mt-1">{step.value}</p>
                                {step.note && (
                                  <p className="text-xs text-ink-muted mt-0.5">{step.note} of visits</p>
                                )}
                              </div>
                            ))}
                          </div>

                          <div className="bg-surface-subtle border border-line rounded-2xl p-5 space-y-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Sign-ups by path">
                            <h4 className="text-sm font-bold text-ink">By path</h4>
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="text-left text-ink-muted">
                                  <th scope="col" className="font-medium py-1.5 pr-3">Path</th>
                                  <th scope="col" className="font-medium py-1.5 px-3 text-right">Picked</th>
                                  <th scope="col" className="font-medium py-1.5 px-3 text-right">Started</th>
                                  <th scope="col" className="font-medium py-1.5 px-3 text-right">Finished</th>
                                  <th scope="col" className="font-medium py-1.5 pl-3 text-right">Finished of started</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-line-soft">
                                {FUNNEL_PATH_LABELS.map(({ path, label }) => (
                                  <tr key={path}>
                                    <th scope="row" className="text-left font-semibold text-ink py-2 pr-3">{label}</th>
                                    <td className="font-mono tabular-nums text-right text-ink py-2 px-3">{funnel.totals.pathSelected[path]}</td>
                                    <td className="font-mono tabular-nums text-right text-ink py-2 px-3">{funnel.totals.signupStarted[path]}</td>
                                    <td className="font-mono tabular-nums text-right text-ink py-2 px-3">{funnel.totals.signupCompleted[path]}</td>
                                    <td className="font-mono tabular-nums text-right text-ink-secondary py-2 pl-3">
                                      {percentOf(funnel.totals.signupCompleted[path], funnel.totals.signupStarted[path])}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          <div className="bg-surface-subtle border border-line rounded-2xl p-5 space-y-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Sign-ups by day">
                            <h4 className="text-sm font-bold text-ink">Recent days</h4>
                            {activeDays.length === 0 ? (
                              <p className="text-xs text-ink-muted">No visits counted in this period yet.</p>
                            ) : (
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="text-left text-ink-muted">
                                    <th scope="col" className="font-medium py-1.5 pr-3">Day</th>
                                    <th scope="col" className="font-medium py-1.5 px-3 text-right">Visits</th>
                                    <th scope="col" className="font-medium py-1.5 px-3 text-right">Picked</th>
                                    <th scope="col" className="font-medium py-1.5 px-3 text-right">Started</th>
                                    <th scope="col" className="font-medium py-1.5 pl-3 text-right">Finished</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-line-soft">
                                  {activeDays.map((day) => (
                                    <tr key={day.date}>
                                      <th scope="row" className="text-left font-semibold text-ink py-2 pr-3">{formatFunnelDate(day.date)}</th>
                                      <td className="font-mono tabular-nums text-right text-ink py-2 px-3">{day.landingViews}</td>
                                      <td className="font-mono tabular-nums text-right text-ink py-2 px-3">{sumCounts(day.pathSelected)}</td>
                                      <td className="font-mono tabular-nums text-right text-ink py-2 px-3">{sumCounts(day.signupStarted)}</td>
                                      <td className="font-mono tabular-nums text-right text-ink py-2 pl-3">{sumCounts(day.signupCompleted)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>

                          <p className="text-xs text-ink-muted">
                            Counted without cookies or visitor IDs. Browsers set to Do Not Track or Global Privacy
                            Control are not counted, so real numbers are a little higher. Days follow New England time.
                          </p>
                        </>
                      );
                    })()
                  )}
                </div>
              )}

              {tab === 'verifications' && (
                <div className="space-y-3">
                  {verifications.length === 0 ? (
                    <div className="bg-surface-subtle border border-line rounded-2xl p-10 text-center space-y-1">
                      <ShieldCheck className="w-7 h-7 text-success mx-auto" aria-hidden="true" />
                      <p className="text-sm font-semibold text-ink">
                        Verification queue is clear
                      </p>
                      <p className="text-xs text-ink-muted">
                        All submitted cleaner ID, background check, and insurance applications have
                        been reviewed.
                      </p>
                    </div>
                  ) : (
                    verifications.map((item) => {
                      const busy = busyId === item.cleanerId;
                      return (
                        <div
                          key={item.cleanerId}
                          className="bg-surface-subtle border border-line rounded-2xl p-5 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <h3 className="text-sm font-bold text-ink">
                                {item.displayName || 'Unnamed Cleaner'}
                              </h3>
                              <p className="text-xs text-ink-muted">
                                {item.homeTown || 'New England'}
                                {item.completedJobsCount > 0 ? ` · ${item.completedJobsCount} jobs completed` : ''}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2 text-xs font-semibold">
                              <span className="px-2.5 py-1 rounded-xl bg-surface-solid border border-line">
                                ID: {item.idVerified ? 'verified' : 'unverified'}
                              </span>
                              <span className="px-2.5 py-1 rounded-xl bg-surface-solid border border-line">
                                BG Check: {item.backgroundCheckStatus}
                              </span>
                              <span className="px-2.5 py-1 rounded-xl bg-surface-solid border border-line">
                                Insurance: {item.insuranceStatus}
                              </span>
                            </div>
                          </div>

                          {(item.insuranceCarrier || item.insurancePolicyNumber) && (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs bg-surface-solid border border-line-soft rounded-xl p-3">
                              <div>
                                <span className="text-ink-muted block">Carrier</span>
                                <span className="font-medium text-ink">
                                  {item.insuranceCarrier || '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-ink-muted block">Policy / Expiration</span>
                                <span className="font-mono text-ink">
                                  {item.insurancePolicyNumber || '—'} ·{' '}
                                  {item.insuranceExpiresAt || '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-ink-muted block">Coverage</span>
                                <span className="font-medium text-ink">
                                  {item.insuranceCoverageLimit || '—'}
                                  {item.insuranceBonded ? ' (Bonded)' : ''}
                                </span>
                              </div>
                            </div>
                          )}

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                            <input
                              aria-label="Review notes for cleaner"
                              type="text"
                              maxLength={240}
                              value={reviewNotesByCleaner[item.cleanerId] || ''}
                              onChange={(e) =>
                                setReviewNotesByCleaner((prev) => ({
                                  ...prev,
                                  [item.cleanerId]: e.target.value,
                                }))
                              }
                              placeholder="Note (shown to the cleaner if you reject their ID; always logged)"
                              className="flex-1 px-3 py-2 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink"
                            />
                          </div>

                          <div className="space-y-2 text-xs">
                            <CredentialRow
                              label="Government ID (required)"
                              status={
                                item.idVerified
                                  ? 'Approved'
                                  : item.idDocumentSubmittedAt
                                    ? `Photo submitted ${item.idDocumentSubmittedAt.slice(0, 10)}`
                                    : 'Awaiting upload from cleaner'
                              }
                              busy={busy}
                              extra={
                                item.idDocumentSubmittedAt ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleViewId(item.cleanerId)}
                                    className="px-3 py-1.5 font-semibold rounded-full border border-line-strong bg-surface-solid text-ink cursor-pointer"
                                  >
                                    View ID
                                  </button>
                                ) : null
                              }
                              canApprove={!item.idVerified && Boolean(item.idDocumentSubmittedAt)}
                              canReject={item.idVerified || Boolean(item.idDocumentSubmittedAt)}
                              onApprove={() =>
                                void handleVerificationDecision(
                                  item.cleanerId,
                                  { idVerified: true },
                                  'ID approved. This cleaner can now apply to and accept jobs.'
                                )
                              }
                              onReject={() =>
                                void handleVerificationDecision(
                                  item.cleanerId,
                                  { idVerified: false },
                                  'ID not approved. The cleaner was told and can upload a new photo.'
                                )
                              }
                            />
                            {item.backgroundCheckStatus !== 'none' && (
                              <CredentialRow
                                label="Background check (optional)"
                                status={item.backgroundCheckStatus}
                                busy={busy}
                                canApprove={item.backgroundCheckStatus !== 'verified'}
                                canReject
                                approveLabel="Mark cleared"
                                onApprove={() =>
                                  void handleVerificationDecision(
                                    item.cleanerId,
                                    { backgroundCheckStatus: 'verified' },
                                    'Background check marked cleared.'
                                  )
                                }
                                onReject={() =>
                                  void handleVerificationDecision(
                                    item.cleanerId,
                                    { backgroundCheckStatus: 'none' },
                                    'Background check badge removed.'
                                  )
                                }
                              />
                            )}
                            {item.insuranceStatus !== 'none' && (
                              <CredentialRow
                                label="Insurance (optional)"
                                status={item.insuranceStatus}
                                busy={busy}
                                canApprove={item.insuranceStatus !== 'verified'}
                                canReject
                                onApprove={() =>
                                  void handleVerificationDecision(
                                    item.cleanerId,
                                    { insuranceStatus: 'verified' },
                                    'Insurance approved.'
                                  )
                                }
                                onReject={() =>
                                  void handleVerificationDecision(
                                    item.cleanerId,
                                    { insuranceStatus: 'none' },
                                    'Insurance badge removed.'
                                  )
                                }
                              />
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {tab === 'disputes' && (
                <div className="space-y-3">
                  {disputes.length === 0 ? (
                    <div className="bg-surface-subtle border border-line rounded-2xl p-10 text-center space-y-1">
                      <CreditCard className="w-7 h-7 text-accent mx-auto" aria-hidden="true" />
                      <p className="text-sm font-semibold text-ink">
                        No open payment disputes or refundable Stripe charges
                      </p>
                      <p className="text-xs text-ink-muted">
                        Captured or disputed Stripe jobs appear here for refund management.
                      </p>
                    </div>
                  ) : (
                    disputes.map((job) => {
                      const busy = busyId === job.id;
                      const price = job.agreedPrice || job.postedPrice;
                      return (
                        <div
                          key={job.id}
                          className="bg-surface-subtle border border-line rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div className="space-y-1">
                            <p className="text-sm font-bold text-ink">
                              {job.propertyName} · {job.town}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {job.scheduledDate} · Cleaner: {job.assignedCleanerName || 'Unassigned'} ·
                              Status: {job.status} · Payment: {job.paymentStatus || 'unpaid'}
                            </p>
                            <p className="text-xs font-mono tabular-nums text-ink">
                              Amount: ${price.toFixed(2)}
                              {job.stripePaymentIntentId ? ` · PI: ${job.stripePaymentIntentId}` : ''}
                            </p>
                          </div>

                          {job.stripePaymentIntentId && job.paymentStatus !== 'refunded' ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRefundJob(job)}
                              className="px-4 py-2 text-xs font-semibold text-danger bg-danger-soft hover:bg-danger-soft border border-danger-line rounded-full disabled:opacity-60 cursor-pointer shrink-0"
                            >
                              {busy ? 'Refunding...' : 'Issue Full Stripe Refund'}
                            </button>
                          ) : (
                            <span className="text-xs font-semibold text-ink-muted">
                              {job.paymentStatus === 'refunded' ? 'Refunded' : 'No Stripe Charge'}
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function CredentialRow(props: {
  label: string;
  status: string;
  busy: boolean;
  canApprove: boolean;
  canReject: boolean;
  approveLabel?: string;
  extra?: React.ReactNode;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-solid border border-line-soft rounded-xl px-3 py-2">
      <div>
        <span className="font-semibold text-ink">{props.label}</span>
        <span className="text-ink-muted"> · {props.status}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {props.extra}
        {props.canApprove && (
          <button
            type="button"
            disabled={props.busy}
            onClick={props.onApprove}
            className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full disabled:opacity-60 cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            {props.approveLabel || 'Approve'}
          </button>
        )}
        {props.canReject && (
          <button
            type="button"
            disabled={props.busy}
            onClick={props.onReject}
            className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-danger bg-danger-soft hover:bg-danger-soft border border-danger-line rounded-full disabled:opacity-60 cursor-pointer"
          >
            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
            Reject
          </button>
        )}
      </div>
    </div>
  );
}
