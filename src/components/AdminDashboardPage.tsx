import { watchJobEvents } from './admin/watchJobEvents';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  fetchAdminDisputes,
  fetchAdminFunnel,
  fetchAdminIdDocumentUrl,
  fetchAdminOverview,
  fetchAdminUsers,
  fetchAdminVerifications,
  refundJobPayment,
  updateAdminUserSuspension,
  submitAdminVerificationDecision,
  type AdminFunnelPath,
  type AdminFunnelResponse,
  type AdminFunnelRoute,
  type AdminOverviewResponse,
  type AdminUserHealthEntry,
  type AdminUsersDirectoryResponse,
  type AdminVerificationQueueItem,
} from '../services/linxSaaS';
import { OperationsTable, FollowUpSummary, type RecordRow } from './admin/OperationsTable';
import { useAdminSchedule } from './admin/useAdminSchedule';
import { apiFetchJson } from '../lib/apiClient';
import { JOB_STATUS_LABELS, CLEAN_TYPE_LABELS, type Job } from '../types/linx';
import { activeLimit, scheduledDay, type ActiveSchedule } from '../lib/adminFollowUps';
import { WorkspaceFrame } from './workspace/WorkspaceFrame';

export type AdminDashboardTab = 'overview' | 'traffic' | 'users' | 'verifications' | 'disputes';

interface AdminDashboardPageProps {
  adminEmail: string;
  initialTab?: AdminDashboardTab;
  onTabChange?: (tab: AdminDashboardTab) => void;
  onBackToWorkspace: () => void;
  onReturnHome: () => void;
}

const FUNNEL_PATH_LABELS: Array<{ path: AdminFunnelPath; label: string }> = [
  { path: 'residential', label: 'Home cleaning' },
  { path: 'str_host', label: 'Short-term rental host' },
  { path: 'cleaner', label: 'Cleaner' },
  { path: 'unspecified', label: 'No path picked' },
];

const ROUTE_LABELS: Array<{ route: AdminFunnelRoute; label: string; path: string }> = [
  { route: 'home', label: 'Landing Home', path: '/' },
  { route: 'hosts', label: 'For Hosts', path: '/hosts' },
  { route: 'cleaners', label: 'For Cleaners', path: '/cleaners' },
  { route: 'pricing', label: 'Pricing Page', path: '/pricing' },
  { route: 'host_workspace', label: 'Host Workspace', path: '/host' },
  { route: 'cleaner_workspace', label: 'Cleaner Workspace', path: '/cleaner' },
];

function sumPathCounts(counts: Record<AdminFunnelPath, number>): number {
  return counts.residential + counts.str_host + counts.cleaner + counts.unspecified;
}

function percentOf(part: number, whole: number): string {
  if (!whole) return '–';
  return `${Math.round((part / whole) * 100)}%`;
}

function formatShortDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function formatCurrencyFromCents(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format((cents || 0) / 100);
}

export function AdminDashboardPage({
  adminEmail,
  initialTab = 'overview',
  onTabChange,
  onBackToWorkspace,
  onReturnHome,
}: AdminDashboardPageProps) {
  const [tab, setTab] = useState<AdminDashboardTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [usersData, setUsersData] = useState<AdminUsersDirectoryResponse | null>(null);
  const [verifications, setVerifications] = useState<AdminVerificationQueueItem[]>([]);
  const [disputes, setDisputes] = useState<Job[]>([]);
  const [funnel, setFunnel] = useState<AdminFunnelResponse | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [funnelDays, setFunnelDays] = useState(30);
  const [funnelError, setFunnelError] = useState<string | null>(null);

  const schedule = useAdminSchedule(refreshKey);
  const [focusId, setFocusId] = useState('');
  const [countsError, setCountsError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [activeSchedule, setActiveSchedule] = useState<ActiveSchedule>();
  const [jobSearch, setJobSearch] = useState('');
  const jobsPanel = React.useRef<HTMLDetailsElement>(null);
  const [failed, setFailed] = useState<string[]>([]);

  // Action states
  const [reviewNotesByCleaner, setReviewNotesByCleaner] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const selectTab = (next: AdminDashboardTab) => {
    setFocusId('');
    setJobSearch('');
    setTab(next);
    onTabChange?.(next);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ov, usr, ver, disp] = await Promise.allSettled([
        fetchAdminOverview(),
        fetchAdminUsers(),
        fetchAdminVerifications(),
        fetchAdminDisputes(),
      ]);
      setOverview(ov.status === 'fulfilled' ? ov.value : null);
      setUsersData(usr.status === 'fulfilled' ? usr.value : null);
      setVerifications(ver.status === 'fulfilled' ? ver.value.queue : []);
      setDisputes(disp.status === 'fulfilled' ? disp.value.jobs : []);
      const failedRequests = ['overview', 'users', 'verifications', 'disputes'].filter(
        (_, i) => [ov, usr, ver, disp][i].status === 'rejected',
      );
      setFailed(failedRequests);
      setCountsError(false);
      if (failedRequests.length)
        setErrorMsg('Unable to load ' + failedRequests.join(', ') + '. Refresh to retry.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load admin dashboard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    let cancelled = false;
    setFunnel(null);
    setFunnelError(null);
    fetchAdminFunnel(funnelDays)
      .then((data) => {
        if (!cancelled) setFunnel(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setFunnelError(err instanceof Error ? err.message : 'Unable to load visitor analytics.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [funnelDays, refreshKey]);

  // Only load job rows while the schedule is expanded. The collapsed view uses counts.
  useEffect(() => {
    if (tab !== 'overview' || loading || !overview) return;
    let active = true;
    let running = false;
    let last = expanded ? 0 : Date.now();
    async function refreshCounts() {
      if (document.hidden || running || Date.now() - last < 30000) return;
      running = true;
      last = Date.now();
      try {
        const { schedule: jobs, ...counts } = await apiFetchJson<
          Pick<AdminOverviewResponse['counts'], 'activeJobs' | 'openJobs' | 'pendingJobs'> & {
            schedule?: ActiveSchedule;
          }
        >('/api/admin/overview?counts=jobs' + (expanded ? '&schedule=1' : ''), {
          method: 'GET',
          maxRetries: 0,
        });
        if (active) {
          if (
            !Number.isInteger(counts.activeJobs) ||
            !Number.isInteger(counts.openJobs) ||
            !Number.isInteger(counts.pendingJobs) ||
            (expanded && !Array.isArray(jobs?.items))
          ) {
            setCountsError(true);
            return;
          }
          if (expanded) setActiveSchedule(jobs);
          setOverview((prev) => (prev ? { ...prev, counts: { ...prev.counts, ...counts } } : null));
          setCountsError(false);
        }
      } catch {
        if (active) setCountsError(true);
      } finally {
        running = false;
      }
    }
    if (expanded) void refreshCounts();
    let stream: AbortController | undefined;
    let pending: number | undefined;
    // Coalesce bursts and retain one trailing refresh if a request is in flight.
    function invalidate() {
      if (!active || document.hidden || pending !== undefined) return;
      pending = window.setTimeout(() => {
        pending = undefined;
        if (running) return invalidate();
        last = 0;
        void refreshCounts();
      }, Math.max(250, 2500 - (Date.now() - last)));
    }
    function connect() {
      if (document.hidden) {
        stream?.abort();
        stream = undefined;
        return;
      }
      if (stream || !active) return;
      const controller = new AbortController();
      stream = controller;
      void watchJobEvents(controller.signal, invalidate)
        .catch(() => { /* Poll below when streaming is unavailable. */ })
        .finally(() => { if (stream === controller) stream = undefined; });
    }
    connect();
    const timer = window.setInterval(() => { connect(); void refreshCounts(); }, 60000);
    document.addEventListener('visibilitychange', connect);
    document.addEventListener('visibilitychange', refreshCounts);
    window.addEventListener('focus', refreshCounts);
    return () => {
      active = false;
      stream?.abort();
      window.clearTimeout(pending);
      document.removeEventListener('visibilitychange', connect);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshCounts);
      window.removeEventListener('focus', refreshCounts);
    };
  }, [tab, loading, Boolean(overview), expanded]);

  const chartData = useMemo(() => {
    if (!funnel) return [];
    return funnel.daily.map((d) => ({
      date: formatShortDate(d.date),
      visitors: d.landingViews,
      pathPicks: sumPathCounts(d.pathSelected),
      signups: sumPathCounts(d.signupCompleted),
    }));
  }, [funnel]);

  const handleToggleSuspend = async (userEntry: AdminUserHealthEntry) => {
    const nextSuspended = !userEntry.suspended;
    const label = nextSuspended ? 'suspend' : 'reinstate';
    const confirmed = window.confirm(
      `Are you sure you want to ${label} ${userEntry.displayName} (${userEntry.email})?`,
    );
    if (!confirmed) return;

    setBusyId(`user:${userEntry.uid}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await updateAdminUserSuspension(
        userEntry.uid,
        nextSuspended,
        nextSuspended ? 'Suspended from Admin Dashboard' : 'Reinstated from Admin Dashboard',
      );
      setNoticeMsg(
        nextSuspended
          ? `Suspended ${userEntry.displayName}.`
          : `Reinstated ${userEntry.displayName}.`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update account status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerificationDecision = async (
    cleanerId: string,
    decision:
      | { idVerified: boolean }
      | { backgroundCheckStatus: 'verified' | 'none' }
      | { insuranceStatus: 'verified' | 'none' },
  ) => {
    if (
      !window.confirm(
        'Submit this verification decision and notify ' +
          (verifications.find((v) => v.cleanerId === cleanerId)?.displayName || 'the cleaner') +
          '?',
      )
    )
      return;
    setBusyId(`ver:${cleanerId}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const note = (reviewNotesByCleaner[cleanerId] || '').trim();
      await submitAdminVerificationDecision(cleanerId, {
        ...decision,
        note: note || undefined,
      });
      setReviewNotesByCleaner((prev) => ({ ...prev, [cleanerId]: '' }));
      setNoticeMsg('Updated cleaner verification status.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update verification.');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenIdPhoto = async (cleanerId: string) => {
    setBusyId(`id:${cleanerId}`);
    setErrorMsg(null);
    try {
      const url = await fetchAdminIdDocumentUrl(cleanerId);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open ID photo.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRefundDispute = async (job: Job) => {
    if (
      !window.confirm(
        'Refund the remaining Stripe payment for ' +
          job.propertyName +
          ' on ' +
          job.scheduledDate +
          '? This cannot be undone.',
      )
    )
      return;
    setBusyId(`ref:${job.id}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await refundJobPayment(job.id, {
        reason: 'Admin dispute resolution refund',
      });
      setNoticeMsg(
        `Refunded $${(res.amountCents / 100).toFixed(2)} for ${job.propertyName} (${res.status}).`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to refund job payment.');
    } finally {
      setBusyId(null);
    }
  };

  const rows: RecordRow[] = [];
  if (tab === 'users')
    for (const u of usersData?.users ?? []) {
      const cleaner = u.role === 'cleaner';
      const type = cleaner ? 'Cleaner' : u.hostType === 'str_host' ? 'Rental host' : 'Homeowner';
      const status = u.suspended
        ? 'Suspended'
        : u.healthStatus === 'healthy'
          ? 'Healthy'
          : 'Needs attention';
      const payouts = u.stripeConnectChargesEnabled && u.stripeConnectPayoutsEnabled;
      const subscribed = ['active', 'trialing'].includes(u.strSubscriptionStatus);
      rows.push({
        id: u.uid,
        name: u.displayName,
        description: [type, u.email, u.homeTown].filter(Boolean).join(' · '),
        status,
        priority: status !== 'Healthy',
        tags: [
          type,
          status,
          ...u.healthIssues,
          ...(!u.setupComplete ? ['Setup incomplete'] : []),
          ...(u.activeJobsCount ? ['Active jobs'] : []),
          ...(u.icalSyncedCount ? ['iCal linked'] : []),
          ...(cleaner && !payouts ? ['Payouts incomplete'] : []),
        ],
        detail: (
          <>
            {u.activeJobsCount} active · {u.completedJobsCount} done
            <small>{u.healthIssues[0]}</small>
            <details>
              <summary>Account details</summary>
              <small>{u.uid}</small>
              {cleaner ? (
                <>
                  <p>
                    {u.serviceTownsCount} towns · {u.marketplaceActive ? 'Listed' : 'Hidden'} · ID{' '}
                    {u.idVerified ? 'verified' : 'unverified'}
                  </p>
                  <p>
                    Payouts{' '}
                    {payouts ? 'ready' : u.stripeConnectConnected ? 'incomplete' : 'not connected'}
                  </p>
                </>
              ) : (
                <>
                  <p>
                    {u.propertyCount} properties · {u.icalSyncedCount} synced
                  </p>
                  <p>{subscribed ? u.strSubscriptionPlan || 'Subscribed' : 'Pay per clean'}</p>
                </>
              )}
              {u.healthIssues.slice(1).map((issue) => (
                <p key={issue}>{issue}</p>
              ))}
            </details>
          </>
        ),
        actions: (
          <button
            type="button"
            data-critical={!u.suspended}
            disabled={Boolean(busyId) || u.email.toLowerCase() === adminEmail.toLowerCase()}
            onClick={() => void handleToggleSuspend(u)}
          >
            {u.suspended ? 'Reinstate' : 'Suspend'}
          </button>
        ),
      });
    }
  if (tab === 'verifications')
    for (const item of verifications) {
      const id = item.cleanerId;
      const status = item.idVerified
        ? 'ID verified'
        : item.idDocumentSubmittedAt
          ? 'ID submitted'
          : 'Missing ID';
      const pendingBackground = item.backgroundCheckStatus === 'pending';
      const pendingInsurance = item.insuranceStatus === 'pending';
      rows.push({
        id,
        name: item.displayName,
        description: [item.homeTown, item.completedJobsCount + ' jobs'].filter(Boolean).join(' · '),
        status,
        priority: status === 'ID submitted' || pendingBackground || pendingInsurance,
        tags: [
          status,
          item.idVerified ? 'ID verified' : 'ID unverified',
          item.marketplaceActive ? 'Listed' : 'Hidden',
          ...(pendingInsurance ? ['Insurance pending'] : []),
          ...(pendingBackground ? ['Background pending'] : []),
        ],
        detail: (
          <>
            <p>Background · {item.backgroundCheckStatus}</p>
            <p>Insurance · {item.insuranceStatus}</p>
            {item.insuranceCarrier && (
              <details>
                <summary>Policy details</summary>
                <p>
                  {item.insuranceCarrier} · {item.insurancePolicyNumber || 'No policy number'} ·{' '}
                  {item.insuranceCoverageLimit || 'No limit listed'}
                </p>
              </details>
            )}
          </>
        ),
        actions: (
          <details className="min-w-24">
            <summary>Review</summary>
            <div className="ops-edit">
              {item.idDocumentSubmittedAt && (
                <button disabled={Boolean(busyId)} onClick={() => void handleOpenIdPhoto(id)}>
                  View ID <ExternalLink className="inline" size={13} />
                </button>
              )}
              <input
                type="text"
                maxLength={240}
                aria-label={'Review note for ' + item.displayName}
                placeholder="Reviewer note"
                value={reviewNotesByCleaner[id] || ''}
                onChange={(e) =>
                  setReviewNotesByCleaner({ ...reviewNotesByCleaner, [id]: e.target.value })
                }
              />
              {!item.idVerified && item.idDocumentSubmittedAt && (
                <>
                  <button
                    disabled={Boolean(busyId)}
                    onClick={() => void handleVerificationDecision(id, { idVerified: true })}
                  >
                    Approve ID
                  </button>
                  <button
                    disabled={Boolean(busyId)}
                    data-critical
                    onClick={() => void handleVerificationDecision(id, { idVerified: false })}
                  >
                    Request new ID
                  </button>
                </>
              )}
              {pendingBackground && (
                <button
                  disabled={Boolean(busyId)}
                  onClick={() =>
                    void handleVerificationDecision(id, { backgroundCheckStatus: 'verified' })
                  }
                >
                  Approve background check
                </button>
              )}
              {pendingInsurance && (
                <button
                  disabled={Boolean(busyId)}
                  onClick={() =>
                    void handleVerificationDecision(id, { insuranceStatus: 'verified' })
                  }
                >
                  Approve insurance
                </button>
              )}
              {!item.idDocumentSubmittedAt && !pendingBackground && !pendingInsurance && (
                <small>No pending submissions</small>
              )}
            </div>
          </details>
        ),
      });
    }
  if (tab === 'disputes')
    for (const job of disputes) {
      const status = (job.paymentStatus || 'unpaid')
        .replace('_', ' ')
        .replace(/^./, (s) => s.toUpperCase());
      const priority = status === 'Disputed' || status === 'Failed';
      const refundable =
        job.paymentStatus === 'captured' || job.paymentStatus === 'partially_refunded';
      const price = job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice;
      rows.push({
        id: job.id,
        name: job.propertyName,
        description: job.town,
        status,
        priority,
        tags: [
          status,
          ...(priority ? ['Needs attention'] : []),
          job.scheduledDate === schedule.today
            ? 'Scheduled today'
            : job.scheduledDate < schedule.today
              ? 'Past'
              : 'Upcoming',
        ],
        detail: (
          <>
            {Number.isFinite(price) ? '$' + price.toFixed(2) : '—'}
            <small>{job.scheduledDate}</small>
          </>
        ),
        actions: refundable ? (
          <button
            data-critical
            disabled={Boolean(busyId)}
            onClick={() => void handleRefundDispute(job)}
          >
            Issue refund
          </button>
        ) : (
          <small>Check in Stripe</small>
        ),
      });
    }

  const navItems: Array<{
    id: AdminDashboardTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { id: 'traffic', label: 'Traffic & signups', icon: <BarChart3 className="w-4 h-4" /> },
    {
      id: 'users',
      label: 'Users',
      icon: <Users className="w-4 h-4" />,
      badge: usersData?.summary.needsAttentionAccounts || undefined,
    },
    {
      id: 'verifications',
      label: 'Verifications',
      icon: <ShieldCheck className="w-4 h-4" />,
      badge: verifications.length || undefined,
    },
    {
      id: 'disputes',
      label: 'Disputes',
      icon: <CreditCard className="w-4 h-4" />,
      badge: overview?.counts.disputedOrFailedPayments || undefined,
    },
  ];

  const totalVisitors = funnel?.totals.landingViews ?? 0;
  const totalPathPicks = funnel ? sumPathCounts(funnel.totals.pathSelected) : 0;
  const totalSignupStarts = funnel ? sumPathCounts(funnel.totals.signupStarted) : 0;
  const totalSignups = funnel ? sumPathCounts(funnel.totals.signupCompleted) : 0;

  return (
    <WorkspaceFrame
      role="admin"
      name={adminEmail}
      active={tab}
      home={onReturnHome}
      items={navItems.map((item) => ({
        ...item,
        compact:
          item.id === 'traffic' ? 'Traffic' : item.id === 'verifications' ? 'Checks' : item.label,
        open: () => selectTab(item.id),
      }))}
      tools={[
        { id: 'workspace', label: 'My workspace', icon: <ArrowLeft />, open: onBackToWorkspace },
      ]}
      toolbar={
        <button
          type="button"
          disabled={loading || Boolean(busyId) || schedule.pending}
          className="ws-small"
          onClick={() => {
            setRefreshKey((k) => k + 1);
            void loadAll();
          }}
        >
          <RefreshCw className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      }
    >
      <div className="space-y-5">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-2xl border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {noticeMsg && (
          <div className="rounded-2xl border border-success-line bg-success-soft px-4 py-3 text-sm text-success flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{noticeMsg}</span>
          </div>
        )}

        {tab !== 'traffic' && (
          <>
            {loading && (
              <p role="status" className="text-sm text-ink-muted">
                Loading admin data…
              </p>
            )}
            {schedule.error && (
              <p role="alert" className="text-sm text-danger">
                {schedule.error}
              </p>
            )}
            {schedule.notice && (
              <p role="status" className="text-sm text-success">
                {schedule.notice}
              </p>
            )}
            {!schedule.error && !schedule.data && (
              <p role="status" className="text-sm">
                Loading staff reminders…
              </p>
            )}
            {schedule.data?.truncated && (
              <p className="text-sm text-warning">
                Showing the earliest 750 staff reminders. Later reminders may be missing.
              </p>
            )}
          </>
        )}
        {/* OVERVIEW TAB */}
        {tab === 'overview' && overview && (
          <div className="space-y-6">
            <div className="ws-row">
              <h1 className="ws-heading">Marketplace overview</h1>
              <button type="button" className="ws-small" onClick={() => selectTab('traffic')}>
                <BarChart3 /> View analytics
              </button>
            </div>
            <FollowUpSummary
              schedule={schedule}
              name={(r) =>
                r.queue === 'active'
                  ? 'Cleaning #' + r.id.slice(-8)
                  : (r.queue === 'users'
                      ? usersData?.users.find((x) => x.uid === r.id)?.displayName
                      : r.queue === 'verifications'
                        ? verifications.find((x) => x.cleanerId === r.id)?.displayName
                        : disputes.find((x) => x.id === r.id)?.propertyName) || ''
              }
              review={(r) => {
                if (r.queue === 'active') {
                  setJobSearch(r.id);
                  setExpanded(true);
                  jobsPanel.current?.querySelector('summary')?.focus();
                  jobsPanel.current?.scrollIntoView({ block: 'start' });
                  return;
                }
                selectTab(r.queue);
                setFocusId(r.id);
              }}
            />
            {countsError && (
              <p role="alert" className="text-sm text-warning">
                Job counts or schedule may be out of date. Refresh to retry.
              </p>
            )}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="glass-panel rounded-2xl p-4 space-y-1">
                <p className="text-xs font-medium text-ink-muted">Total Accounts</p>
                <p className="text-2xl font-bold text-ink tabular-nums">
                  {overview?.counts.totalUsers ?? usersData?.summary.totalUsers ?? '–'}
                </p>
                <p className="text-xs text-ink-muted">
                  {overview?.counts.totalHosts ?? 0} hosts ·{' '}
                  {overview?.counts.totalCleanerAccounts ?? overview?.counts.totalCleaners ?? 0}{' '}
                  cleaners
                </p>
              </div>
              <button
                type="button"
                onClick={() => selectTab('traffic')}
                className="text-left glass-panel rounded-2xl p-4 space-y-1 hover:border-accent"
              >
                <p className="text-xs font-medium text-ink-muted">Landing views ({funnelDays}d)</p>
                <p className="text-2xl font-bold text-ink tabular-nums">
                  {funnel ? totalVisitors : '—'}
                </p>
                <p className="text-xs text-ink-muted">
                  {funnel
                    ? totalSignups + ' signup completions'
                    : funnelError
                      ? 'Analytics unavailable'
                      : 'Loading analytics…'}
                </p>
              </button>
              <div className="glass-panel rounded-2xl p-4 space-y-1">
                <p className="text-xs font-medium text-ink-muted">Active Subscriptions</p>
                <p className="text-2xl font-bold text-ink tabular-nums">
                  {overview?.counts.activeSubscriptions ?? 0}
                </p>
                <p className="text-xs text-ink-muted">
                  {overview?.counts.totalProperties ?? 0} properties listed
                </p>
              </div>
              <div className="glass-panel rounded-2xl p-4 space-y-1">
                <p className="text-xs font-medium text-ink-muted">Completed job value</p>
                <p className="text-2xl font-bold text-ink tabular-nums">
                  {formatCurrencyFromCents(overview?.counts.grossVolumeCents ?? 0)}
                </p>
                <p className="text-xs text-ink-muted">
                  {overview?.counts.completedJobs ?? 0} completed ·{' '}
                  {overview?.counts.activeJobs ?? 0} active
                </p>
              </div>
            </div>
            {overview && (
              <section
                aria-label="Live job demand"
                className="glass-panel rounded-2xl p-5 space-y-3"
              >
                <h2 className="text-sm font-semibold text-ink">Jobs awaiting a cleaner</h2>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-2xl font-bold text-ink tabular-nums">
                      {overview.counts.openJobs ?? '—'}
                    </p>
                    <p className="text-xs text-ink-muted">Open marketplace jobs</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-ink tabular-nums">
                      {overview.counts.pendingJobs ?? '—'}
                    </p>
                    <p className="text-xs text-ink-muted">Waiting for acceptance</p>
                  </div>
                </div>
                <p className="text-xs text-ink-muted">
                  Active job counts include all matching jobs. Account, property and completed job
                  metrics use up to 300 records each. Job value includes unpaid completions.
                </p>
              </section>
            )}

            <details
              className="ops-jobs"
              ref={jobsPanel}
              open={expanded}
              onToggle={(e) => {
                if (e.target !== e.currentTarget) return;
                setExpanded(e.currentTarget.open);
                if (!e.currentTarget.open) {
                  setJobSearch('');
                  setActiveSchedule(undefined);
                }
              }}
            >
              <summary>Active schedule</summary>
              {expanded &&
                (!activeSchedule ? (
                  <p role="status" className="text-sm text-ink-muted">
                    {countsError
                      ? 'Unable to load the schedule. Refresh to retry.'
                      : 'Loading active jobs…'}
                  </p>
                ) : (
                  <>
                    <p className="text-xs text-ink-muted mb-3">
                      {activeSchedule.truncated
                        ? 'Showing a sample of ' + activeLimit + ' active jobs. '
                        : ''}
                      Dates use Eastern time. Overdue means a cleaning date has passed while the job
                      remains active.
                      {jobSearch &&
                        !activeSchedule.items.some((item) => item.id === jobSearch) &&
                        ' The selected job is outside this active list.'}
                    </p>
                    <OperationsTable
                      key={jobSearch + ':' + refreshKey}
                      queue="active"
                      schedule={schedule}
                      initialSearch={jobSearch}
                      rows={activeSchedule.items.map((job) => {
                        const day = scheduledDay(job.scheduledDate, schedule.today);
                        const status = JOB_STATUS_LABELS[job.status];
                        return {
                          id: job.id,
                          name:
                            (job.cleanType ? CLEAN_TYPE_LABELS[job.cleanType] : 'Cleaning') +
                            ' #' +
                            job.id.slice(-8),
                          description: '',
                          status,
                          tags: [status, day, job.scheduledDate || ''],
                          priority: day === 'Overdue' || day === 'Missing date',
                          detail: (
                            <>
                              {job.scheduledDate}
                              <small data-due={day}>{day}</small>
                            </>
                          ),
                          actions: null,
                        };
                      })}
                    />
                  </>
                ))}
            </details>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-semibold text-ink">Account Health Snapshot</h2>
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-muted">Healthy accounts</span>
                    <span className="font-semibold text-success tabular-nums">
                      {usersData?.summary.healthyAccounts ?? '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-ink-muted">Needs attention</span>
                    <span className="font-semibold text-warning tabular-nums">
                      {usersData?.summary.needsAttentionAccounts ?? '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-ink-muted">Payout-ready cleaners</span>
                    <span className="font-semibold text-ink tabular-nums">
                      {overview?.counts.payoutReadyCleaners ?? 0} /{' '}
                      {overview?.counts.totalCleaners ?? 0}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-ink-muted">Pending verifications</span>
                    <span className="font-semibold text-ink tabular-nums">
                      {overview?.counts.pendingVerifications ?? 0}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => selectTab('users')}
                  className="w-full py-2 rounded-xl border border-line text-xs font-semibold text-ink hover:bg-canvas transition-colors"
                >
                  Inspect All User Accounts
                </button>
              </div>

              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-semibold text-ink">Platform Readiness</h2>
                <div className="space-y-2 text-xs">
                  {[
                    { label: 'Stripe API', ok: Boolean(overview?.readiness.stripe.configured) },
                    {
                      label: 'Stripe Webhook',
                      ok: Boolean(overview?.readiness.stripe.webhookConfigured),
                    },
                    {
                      label: 'STR Pro Price ID',
                      ok: Boolean(overview?.readiness.stripe.strPriceConfigured),
                    },
                    {
                      label: 'Home Pass Price ID',
                      ok: Boolean(overview?.readiness.stripe.homePassPriceConfigured),
                    },
                    { label: 'Cloud Storage', ok: Boolean(overview?.readiness.storage.configured) },
                    {
                      label: 'SMS / Email Delivery',
                      ok: Boolean(
                        overview?.readiness.notifications.smsConfigured ||
                          overview?.readiness.notifications.emailConfigured,
                      ),
                    },
                  ].map((item) => (
                    <div key={item.label} className="flex items-center justify-between">
                      <span className="text-ink-muted">{item.label}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          item.ok ? 'text-success' : 'text-warning'
                        }`}
                      >
                        {item.ok ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5" /> Not set
                          </>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-semibold text-ink">Recent Admin Actions</h2>
                {!overview?.recentAuditLogs?.length ? (
                  <p className="text-xs text-ink-muted">No admin actions recorded yet.</p>
                ) : (
                  <ul className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {overview.recentAuditLogs.slice(0, 8).map((log, idx) => (
                      <li
                        key={log.logId || log.id || `${log.action}-${idx}`}
                        className="text-xs border-b border-line/60 pb-2 last:border-b-0"
                      >
                        <p className="font-semibold text-ink">{log.action}</p>
                        <p className="text-ink-muted truncate">
                          {log.note || log.summary || log.targetId}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}

        {/* VISITORS & TRAFFIC TAB */}
        {tab === 'traffic' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold text-ink">Traffic & signups</h1>
                <p className="text-xs text-ink-muted">
                  Counts include repeat visits and signup attempts.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-line bg-surface p-1">
                {[7, 14, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={funnelDays === d}
                    onClick={() => setFunnelDays(d)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      funnelDays === d ? 'bg-accent text-white' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {d}d
                  </button>
                ))}
              </div>
            </div>

            {funnelError && (
              <div className="rounded-2xl border border-warning-line bg-warning-soft px-4 py-3 text-xs text-warning">
                {funnelError}
              </div>
            )}

            {!funnel && !funnelError && <p role="status">Loading analytics…</p>}
            {funnel && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="glass-panel rounded-2xl p-4 space-y-1">
                    <p className="text-xs text-ink-muted">Landing views</p>
                    <p className="text-2xl font-bold text-ink tabular-nums">
                      {funnel ? totalVisitors : '—'}
                    </p>
                    <p className="text-xs text-ink-muted">Once per page load</p>
                  </div>
                  <div className="glass-panel rounded-2xl p-4 space-y-1">
                    <p className="text-xs text-ink-muted">Picked a Path</p>
                    <p className="text-2xl font-bold text-ink tabular-nums">{totalPathPicks}</p>
                    <p className="text-xs text-ink-muted">
                      {percentOf(totalPathPicks, totalVisitors)} of views
                    </p>
                  </div>
                  <div className="glass-panel rounded-2xl p-4 space-y-1">
                    <p className="text-xs text-ink-muted">Started Sign-up</p>
                    <p className="text-2xl font-bold text-ink tabular-nums">{totalSignupStarts}</p>
                    <p className="text-xs text-ink-muted">
                      {percentOf(totalSignupStarts, totalPathPicks)} of path picks
                    </p>
                  </div>
                  <div className="glass-panel rounded-2xl p-4 space-y-1">
                    <p className="text-xs text-ink-muted">Completed Sign-up</p>
                    <p className="text-2xl font-bold text-success tabular-nums">{totalSignups}</p>
                    <p className="text-xs text-ink-muted">
                      {percentOf(totalSignups, totalVisitors)} of views
                    </p>
                  </div>
                </div>

                {/* Daily Traffic Trend Chart */}
                <div className="glass-panel rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-accent" />
                      Daily landing views & Sign-ups
                    </h2>
                    <span className="text-xs text-ink-muted">
                      {funnel ? `${funnel.from} → ${funnel.to}` : 'Loading...'}
                    </span>
                  </div>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={chartData}
                        margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                        <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Area
                          type="monotone"
                          dataKey="visitors"
                          name="Landing views"
                          stroke="#2563eb"
                          fill="#2563eb"
                          fillOpacity={0.18}
                          strokeWidth={2}
                        />
                        <Area
                          type="monotone"
                          dataKey="signups"
                          name="Sign-ups"
                          stroke="#16a34a"
                          fill="#16a34a"
                          fillOpacity={0.22}
                          strokeWidth={2}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Traffic by Page & Funnel by Path */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="glass-panel rounded-2xl p-5 space-y-3">
                    <h2 className="text-sm font-semibold text-ink">Traffic by Page</h2>
                    <div className="space-y-2.5">
                      {ROUTE_LABELS.map(({ route, label, path }) => {
                        const count = funnel?.totals.pageViews?.[route] ?? 0;
                        const maxRoute = Math.max(
                          1,
                          ...ROUTE_LABELS.map((r) => funnel?.totals.pageViews?.[r.route] ?? 0),
                        );
                        const pct = Math.round((count / maxRoute) * 100);
                        return (
                          <div key={route} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-ink">
                                {label} <span className="text-ink-muted font-mono">{path}</span>
                              </span>
                              <span className="font-semibold tabular-nums text-ink">{count}</span>
                            </div>
                            <div className="h-2 rounded-full bg-line/40 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-accent transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="glass-panel rounded-2xl p-5 space-y-3">
                    <h2 className="text-sm font-semibold text-ink">Sign-up Funnel by Role</h2>
                    <div className="overflow-x-auto">
                      <table className="signup-funnel w-full text-xs text-left">
                        <thead>
                          <tr className="border-b border-line text-ink-muted">
                            <th className="py-2 pr-3 font-medium">Path</th>
                            <th className="py-2 px-2 font-medium text-right">Picked</th>
                            <th className="py-2 px-2 font-medium text-right">Started</th>
                            <th className="py-2 pl-2 font-medium text-right">Completed</th>
                            <th className="py-2 pl-3 text-right">Completed / started</th>
                          </tr>
                        </thead>
                        <tbody>
                          {FUNNEL_PATH_LABELS.map(({ path, label }) => (
                            <tr key={path} className="border-b border-line/50 last:border-b-0">
                              <td className="py-2.5 pr-3 font-medium text-ink">{label}</td>
                              <td className="py-2.5 px-2 text-right tabular-nums">
                                {funnel?.totals.pathSelected[path] ?? 0}
                              </td>
                              <td className="py-2.5 px-2 text-right tabular-nums">
                                {funnel?.totals.signupStarted[path] ?? 0}
                              </td>
                              <td className="py-2.5 pl-2 text-right font-semibold text-success tabular-nums">
                                {funnel.totals.signupCompleted[path]}
                              </td>
                              <td className="py-2 pl-3 text-right tabular-nums">
                                {percentOf(
                                  funnel.totals.signupCompleted[path],
                                  funnel.totals.signupStarted[path],
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {(tab === 'users' || tab === 'verifications' || tab === 'disputes') &&
          !failed.includes(tab) &&
          (!loading || rows.length > 0) && (
            <OperationsTable
              key={tab + ':' + refreshKey}
              queue={tab}
              rows={rows}
              schedule={schedule}
              initialSearch={focusId}
            />
          )}
      </div>
    </WorkspaceFrame>
  );
}
