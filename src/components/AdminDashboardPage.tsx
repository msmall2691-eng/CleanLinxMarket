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
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Users,
  UserX,
  XCircle,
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
import type { Job } from '../types/linx';
import { LinxMark } from './brand/LinxMark';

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

  // User directory filters
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'host' | 'cleaner'>('all');
  const [healthFilter, setHealthFilter] = useState<'all' | 'healthy' | 'needs_attention' | 'suspended'>('all');

  // Action states
  const [reviewNotesByCleaner, setReviewNotesByCleaner] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const selectTab = (next: AdminDashboardTab) => {
    setTab(next);
    onTabChange?.(next);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ov, usr, ver, disp] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminUsers(),
        fetchAdminVerifications(),
        fetchAdminDisputes(),
      ]);
      setOverview(ov);
      setUsersData(usr);
      setVerifications(ver.queue);
      setDisputes(disp.jobs);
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

  const filteredUsers = useMemo(() => {
    const list = usersData?.users ?? [];
    const q = userSearch.trim().toLowerCase();
    return list.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (healthFilter !== 'all' && u.healthStatus !== healthFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.homeTown.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [usersData, userSearch, roleFilter, healthFilter]);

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
      `Are you sure you want to ${label} ${userEntry.displayName} (${userEntry.email})?`
    );
    if (!confirmed) return;

    setBusyId(`user:${userEntry.uid}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await updateAdminUserSuspension(
        userEntry.uid,
        nextSuspended,
        nextSuspended ? 'Suspended from Admin Dashboard' : 'Reinstated from Admin Dashboard'
      );
      setNoticeMsg(
        nextSuspended
          ? `Suspended ${userEntry.displayName}.`
          : `Reinstated ${userEntry.displayName}.`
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
      | { insuranceStatus: 'verified' | 'none' }
  ) => {
    setBusyId(`ver:${cleanerId}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const note = (reviewNotesByCleaner[cleanerId] || '').trim();
      await submitAdminVerificationDecision(cleanerId, {
        ...decision,
        note: note || undefined,
      });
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
    setBusyId(`ref:${job.id}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await refundJobPayment(job.id, {
        reason: 'Admin dispute resolution refund',
      });
      setNoticeMsg(
        `Refunded $${(res.amountCents / 100).toFixed(2)} for ${job.propertyName} (${res.status}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to refund job payment.');
    } finally {
      setBusyId(null);
    }
  };

  const navItems: Array<{
    id: AdminDashboardTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { id: 'traffic', label: 'Visitors & Traffic', icon: <BarChart3 className="w-4 h-4" /> },
    {
      id: 'users',
      label: 'Users & Health',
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
      label: 'Disputes & Payments',
      icon: <CreditCard className="w-4 h-4" />,
      badge: overview?.counts.disputedOrFailedPayments || undefined,
    },
  ];

  const totalVisitors = funnel?.totals.landingViews ?? 0;
  const totalPathPicks = funnel ? sumPathCounts(funnel.totals.pathSelected) : 0;
  const totalSignupStarts = funnel ? sumPathCounts(funnel.totals.signupStarted) : 0;
  const totalSignups = funnel ? sumPathCounts(funnel.totals.signupCompleted) : 0;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur-md border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onReturnHome}
              className="flex items-center gap-2.5 text-left hover:opacity-85 transition-opacity"
            >
              <LinxMark className="w-8 h-8 rounded-xl shrink-0" />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="linx-wordmark text-base font-semibold text-ink">LINX</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-accent-soft text-accent border border-accent-line">
                    <Shield className="w-3 h-3" />
                    Admin
                  </span>
                </div>
                <p className="text-xs text-ink-muted truncate">{adminEmail}</p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { setRefreshKey(k => k + 1); void loadAll(); }}
              disabled={loading} aria-label="Refresh dashboard"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-line bg-surface hover:bg-canvas text-xs font-medium text-ink transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onBackToWorkspace}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cta text-cta-ink text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Workspace</span>
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1 overflow-x-auto pb-0">
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                  active
                    ? 'border-accent text-accent'
                    : 'border-transparent text-ink-muted hover:text-ink hover:border-line'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-xs font-semibold ${
                      active ? 'bg-accent text-white' : 'bg-warning-soft text-warning'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {errorMsg && (
          <div className="rounded-2xl border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger flex items-center gap-2">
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

        {/* OVERVIEW TAB */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="glass-panel rounded-2xl p-4 space-y-1">
                <p className="text-xs font-medium text-ink-muted">Total Accounts</p>
                <p className="text-2xl font-bold text-ink tabular-nums">
                  {overview?.counts.totalUsers ?? usersData?.summary.totalUsers ?? '–'}
                </p>
                <p className="text-xs text-ink-muted">
                  {overview?.counts.totalHosts ?? 0} hosts · {overview?.counts.totalCleanerAccounts ?? overview?.counts.totalCleaners ?? 0} cleaners
                </p>
              </div>
              <div className="glass-panel rounded-2xl p-4 space-y-1">
                <p className="text-xs font-medium text-ink-muted">Landing views ({funnelDays}d)</p>
                <p className="text-2xl font-bold text-ink tabular-nums">{funnel ? totalVisitors : '—'}</p>
                <p className="text-xs text-ink-muted">
                  {funnel ? totalSignups + ' signup completions' : funnelError ? 'Analytics unavailable' : 'Loading analytics…'}
                </p>
              </div>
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
                  {overview?.counts.completedJobs ?? 0} completed · {overview?.counts.activeJobs ?? 0} active
                </p>
              </div>
            </div>
            {overview && <section aria-label="Live job demand" className="glass-panel rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-semibold text-ink">Jobs awaiting a cleaner</h2>
              <div className="grid grid-cols-2 gap-4">
                <div><p className="text-2xl font-bold text-ink tabular-nums">{overview.counts.openJobs ?? '—'}</p>
                  <p className="text-xs text-ink-muted">Open marketplace jobs</p></div>
                <div><p className="text-2xl font-bold text-ink tabular-nums">{overview.counts.pendingJobs ?? '—'}</p>
                  <p className="text-xs text-ink-muted">Waiting for acceptance</p></div>
              </div>
              <p className="text-xs text-ink-muted">Active job counts include all matching jobs. Account, property and completed job metrics use up to 300 records each. Job value includes unpaid completions.</p>
            </section>}


            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-semibold text-ink">Account Health Snapshot</h2>
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-muted">Healthy accounts</span>
                    <span className="font-semibold text-success tabular-nums">
                      {usersData?.summary.healthyAccounts ?? 0}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-ink-muted">Needs attention</span>
                    <span className="font-semibold text-warning tabular-nums">
                      {usersData?.summary.needsAttentionAccounts ?? 0}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-ink-muted">Payout-ready cleaners</span>
                    <span className="font-semibold text-ink tabular-nums">
                      {overview?.counts.payoutReadyCleaners ?? 0} / {overview?.counts.totalCleaners ?? 0}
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
                    { label: 'Stripe Webhook', ok: Boolean(overview?.readiness.stripe.webhookConfigured) },
                    { label: 'STR Pro Price ID', ok: Boolean(overview?.readiness.stripe.strPriceConfigured) },
                    { label: 'Home Pass Price ID', ok: Boolean(overview?.readiness.stripe.homePassPriceConfigured) },
                    { label: 'Cloud Storage', ok: Boolean(overview?.readiness.storage.configured) },
                    {
                      label: 'SMS / Email Delivery',
                      ok: Boolean(
                        overview?.readiness.notifications.smsConfigured ||
                          overview?.readiness.notifications.emailConfigured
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
                        <p className="text-ink-muted truncate">{log.note || log.summary || log.targetId}</p>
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
                <h1 className="text-lg font-semibold text-ink">Visitors, Traffic & Sign-up Funnel</h1>
                <p className="text-xs text-ink-muted">
                  These counts measure events. People can visit or try again, so percentages compare event totals.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-line bg-surface p-1">
                {[7, 14, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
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
            {funnel && <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="glass-panel rounded-2xl p-4 space-y-1">
                <p className="text-xs text-ink-muted">Landing views</p>
                <p className="text-2xl font-bold text-ink tabular-nums">{funnel ? totalVisitors : '—'}</p>
                <p className="text-xs text-ink-muted">Once per page load</p>
              </div>
              <div className="glass-panel rounded-2xl p-4 space-y-1">
                <p className="text-xs text-ink-muted">Picked a Path</p>
                <p className="text-2xl font-bold text-ink tabular-nums">{totalPathPicks}</p>
                <p className="text-xs text-ink-muted">{percentOf(totalPathPicks, totalVisitors)} of views</p>
              </div>
              <div className="glass-panel rounded-2xl p-4 space-y-1">
                <p className="text-xs text-ink-muted">Started Sign-up</p>
                <p className="text-2xl font-bold text-ink tabular-nums">{totalSignupStarts}</p>
                <p className="text-xs text-ink-muted">{percentOf(totalSignupStarts, totalPathPicks)} of path picks</p>
              </div>
              <div className="glass-panel rounded-2xl p-4 space-y-1">
                <p className="text-xs text-ink-muted">Completed Sign-up</p>
                <p className="text-2xl font-bold text-success tabular-nums">{totalSignups}</p>
                <p className="text-xs text-ink-muted">{percentOf(totalSignups, totalVisitors)} of views</p>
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
                  <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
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
                      ...ROUTE_LABELS.map((r) => funnel?.totals.pageViews?.[r.route] ?? 0)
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
                  <table className="w-full text-xs text-left">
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
                            {percentOf(funnel.totals.signupCompleted[path], funnel.totals.signupStarted[path])}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
            </>}
          </div>
        )}

        {/* USERS & ACCOUNT HEALTH TAB */}
        {tab === 'users' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold text-ink">Users & Account Health</h1>
                <p className="text-xs text-ink-muted">
                  Verify every host and cleaner account is configured properly for bookings, billing, and payouts.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-full bg-success-soft text-success font-semibold">
                  {usersData?.summary.healthyAccounts ?? 0} Healthy
                </span>
                <span className="px-2.5 py-1 rounded-full bg-warning-soft text-warning font-semibold">
                  {usersData?.summary.needsAttentionAccounts ?? 0} Needs Attention
                </span>
                <span className="px-2.5 py-1 rounded-full bg-danger-soft text-danger font-semibold">
                  {usersData?.summary.suspendedAccounts ?? 0} Suspended
                </span>
              </div>
            </div>

            {/* Filters */}
            <div className="glass-panel rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search by name, email, town, or UID..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-line bg-canvas text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Filter by role"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as 'all' | 'host' | 'cleaner')}
                  className="px-3 py-2 rounded-xl border border-line bg-canvas text-xs font-medium text-ink"
                >
                  <option value="all">All Roles ({usersData?.summary.totalUsers ?? 0})</option>
                  <option value="host">Hosts ({usersData?.summary.totalHosts ?? 0})</option>
                  <option value="cleaner">Cleaners ({usersData?.summary.totalCleaners ?? 0})</option>
                </select>
                <select
                  aria-label="Filter by account health"
                  value={healthFilter}
                  onChange={(e) =>
                    setHealthFilter(
                      e.target.value as 'all' | 'healthy' | 'needs_attention' | 'suspended'
                    )
                  }
                  className="px-3 py-2 rounded-xl border border-line bg-canvas text-xs font-medium text-ink"
                >
                  <option value="all">All Health States</option>
                  <option value="healthy">Healthy Only</option>
                  <option value="needs_attention">Needs Attention</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
            </div>

            {/* User List */}
            {loading && !usersData ? (
              <div className="glass-panel rounded-2xl p-8 text-center text-sm text-ink-muted">
                Loading accounts...
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="glass-panel rounded-2xl p-8 text-center text-sm text-ink-muted">
                No accounts match the current filters.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredUsers.map((u) => (
                  <div
                    key={u.uid}
                    className="glass-panel rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-ink">{u.displayName}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                            u.role === 'cleaner'
                              ? 'bg-accent-soft text-accent'
                              : 'bg-canvas border border-line text-ink-muted'
                          }`}
                        >
                          {u.role === 'cleaner'
                            ? 'Cleaner'
                            : u.hostType === 'str_host'
                              ? 'STR Host'
                              : 'Homeowner'}
                        </span>
                        {u.healthStatus === 'healthy' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-success-soft text-success">
                            <UserCheck className="w-3 h-3" /> Healthy
                          </span>
                        )}
                        {u.healthStatus === 'needs_attention' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-warning-soft text-warning">
                            <ShieldAlert className="w-3 h-3" /> Needs Attention
                          </span>
                        )}
                        {u.healthStatus === 'suspended' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-danger-soft text-danger">
                            <UserX className="w-3 h-3" /> Suspended
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-ink-muted">
                        {u.email || 'No email'} {u.homeTown ? `· ${u.homeTown}` : ''} ·{' '}
                        <span className="font-mono">{u.uid.slice(0, 12)}</span>
                      </p>

                      {/* Role-specific diagnostics */}
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted pt-1">
                        {u.role === 'host' ? (
                          <>
                            <span>
                              Properties: <strong className="text-ink">{u.propertyCount}</strong>
                            </span>
                            <span>
                              iCal synced: <strong className="text-ink">{u.icalSyncedCount}</strong>
                            </span>
                            <span>
                              Plan:{' '}
                              <strong className="text-ink">
                                {u.strSubscriptionStatus === 'active' ||
                                u.strSubscriptionStatus === 'trialing'
                                  ? u.strSubscriptionPlan || 'Active'
                                  : 'Pay per clean ($6)'}
                              </strong>
                            </span>
                            <span>
                              Jobs:{' '}
                              <strong className="text-ink">
                                {u.activeJobsCount} active / {u.completedJobsCount} done
                              </strong>
                            </span>
                          </>
                        ) : (
                          <>
                            <span>
                              Towns: <strong className="text-ink">{u.serviceTownsCount}</strong>
                            </span>
                            <span>
                              Directory:{' '}
                              <strong className="text-ink">
                                {u.marketplaceActive ? 'Live' : 'Hidden'}
                              </strong>
                            </span>
                            <span>
                              Stripe Payouts:{' '}
                              <strong
                                className={
                                  u.stripeConnectPayoutsEnabled && u.stripeConnectChargesEnabled
                                    ? 'text-success'
                                    : 'text-warning'
                                }
                              >
                                {u.stripeConnectPayoutsEnabled && u.stripeConnectChargesEnabled
                                  ? 'Ready'
                                  : u.stripeConnectConnected
                                    ? 'Incomplete'
                                    : 'Not connected'}
                              </strong>
                            </span>
                            <span>
                              ID: <strong className="text-ink">{u.idVerified ? 'Verified' : 'Unverified'}</strong>
                            </span>
                            <span>
                              Jobs:{' '}
                              <strong className="text-ink">
                                {u.activeJobsCount} active / {u.completedJobsCount} done
                              </strong>
                            </span>
                          </>
                        )}
                      </div>

                      {u.healthIssues.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {u.healthIssues.map((issue) => (
                            <span
                              key={issue}
                              className="px-2 py-0.5 rounded-lg bg-warning-soft/70 text-warning text-xs font-medium"
                            >
                              {issue}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === `user:${u.uid}` || u.email.toLowerCase() === adminEmail.toLowerCase()}
                        onClick={() => void handleToggleSuspend(u)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-40 ${
                          u.suspended
                            ? 'border-success-line bg-success-soft text-success hover:opacity-90'
                            : 'border-danger-line bg-danger-soft text-danger hover:opacity-90'
                        }`}
                      >
                        {u.suspended ? 'Reinstate Account' : 'Suspend Account'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* VERIFICATIONS TAB */}
        {tab === 'verifications' && (
          <div className="space-y-4">
            <div>
              <h1 className="text-lg font-semibold text-ink">Cleaner Verification Queue</h1>
              <p className="text-xs text-ink-muted">
                Review ID documents, background checks, and insurance certificates.
              </p>
            </div>

            {verifications.length === 0 ? (
              <div className="glass-panel rounded-2xl p-8 text-center text-sm text-ink-muted">
                All cleaner verifications are up to date.
              </div>
            ) : (
              <div className="space-y-3">
                {verifications.map((item) => (
                  <div key={item.cleanerId} className="glass-panel rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold text-ink">{item.displayName}</h3>
                        <p className="text-xs text-ink-muted">
                          {item.homeTown} · {item.completedJobsCount} completed jobs
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2 text-xs">
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            item.idVerified ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'
                          }`}
                        >
                          ID: {item.idVerified ? 'Verified' : item.idDocumentSubmittedAt ? 'Submitted' : 'Missing'}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-canvas border border-line text-ink-muted font-semibold">
                          BG Check: {item.backgroundCheckStatus}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-canvas border border-line text-ink-muted font-semibold">
                          Insurance: {item.insuranceStatus}
                        </span>
                      </div>
                    </div>

                    {item.insuranceCarrier && (
                      <p className="text-xs text-ink-muted">
                        Insurance: <strong className="text-ink">{item.insuranceCarrier}</strong> · Policy{' '}
                        {item.insurancePolicyNumber || 'N/A'} · Coverage {item.insuranceCoverageLimit || 'N/A'}
                      </p>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={reviewNotesByCleaner[item.cleanerId] || ''}
                        onChange={(e) =>
                          setReviewNotesByCleaner((prev) => ({
                            ...prev,
                            [item.cleanerId]: e.target.value,
                          }))
                        }
                        placeholder="Optional reviewer note..."
                        className="flex-1 px-3 py-1.5 rounded-xl border border-line bg-canvas text-xs text-ink"
                      />
                      <div className="flex flex-wrap gap-2">
                        {item.idDocumentSubmittedAt && (
                          <button
                            type="button"
                            disabled={busyId === `id:${item.cleanerId}`}
                            onClick={() => void handleOpenIdPhoto(item.cleanerId)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-line bg-surface text-xs font-semibold text-ink hover:bg-canvas"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> View ID
                          </button>
                        )}
                        {!item.idVerified && (
                          <button
                            type="button"
                            disabled={busyId === `ver:${item.cleanerId}`}
                            onClick={() => void handleVerificationDecision(item.cleanerId, { idVerified: true })}
                            className="px-3 py-1.5 rounded-xl bg-success text-white text-xs font-semibold hover:opacity-90"
                          >
                            Approve ID
                          </button>
                        )}
                        {item.backgroundCheckStatus !== 'verified' && (
                          <button
                            type="button"
                            disabled={busyId === `ver:${item.cleanerId}`}
                            onClick={() =>
                              void handleVerificationDecision(item.cleanerId, {
                                backgroundCheckStatus: 'verified',
                              })
                            }
                            className="px-3 py-1.5 rounded-xl bg-accent text-white text-xs font-semibold hover:opacity-90"
                          >
                            Approve BG
                          </button>
                        )}
                        {item.insuranceStatus !== 'verified' && (
                          <button
                            type="button"
                            disabled={busyId === `ver:${item.cleanerId}`}
                            onClick={() =>
                              void handleVerificationDecision(item.cleanerId, {
                                insuranceStatus: 'verified',
                              })
                            }
                            className="px-3 py-1.5 rounded-xl bg-accent text-white text-xs font-semibold hover:opacity-90"
                          >
                            Approve Insurance
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* DISPUTES & PAYMENTS TAB */}
        {tab === 'disputes' && (
          <div className="space-y-4">
            <div>
              <h1 className="text-lg font-semibold text-ink">Disputes & Payment Issues</h1>
              <p className="text-xs text-ink-muted">
                Inspect disputed, failed, or captured job payments and issue refunds when needed.
              </p>
            </div>

            {disputes.length === 0 ? (
              <div className="glass-panel rounded-2xl p-8 text-center text-sm text-ink-muted">
                No payment disputes or failed charges right now.
              </div>
            ) : (
              <div className="space-y-3">
                {disputes.map((job) => (
                  <div
                    key={job.id}
                    className="glass-panel rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-ink">{job.propertyName}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                            job.paymentStatus === 'disputed' || job.paymentStatus === 'failed'
                              ? 'bg-danger-soft text-danger'
                              : 'bg-canvas border border-line text-ink-muted'
                          }`}
                        >
                          {job.paymentStatus || 'unpaid'}
                        </span>
                      </div>
                      <p className="text-xs text-ink-muted">
                        {job.town} · {job.scheduledDate} · $
                        {(job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice).toFixed(2)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === `ref:${job.id}` || job.paymentStatus === 'refunded'}
                      onClick={() => void handleRefundDispute(job)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-danger-line bg-danger-soft text-danger text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Issue Full Refund
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
