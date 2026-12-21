import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  CLEAN_TYPE_LABELS,
  FIELD_LIMITS,
  type ActiveView,
  type HostType,
  type Job,
  type Property,
  type UserAccount,
} from '../types/linx';
import { formatReadableDate } from '../lib/ical';
import {
  computeJobFinancials,
  formatMonthKeyFull,
  getMonthKeyFromIso,
} from '../lib/earnings';
import { CleanerEarningsCharts } from './CleanerEarningsCharts';
import { StripeBillingPanel } from './StripeBillingPanel';

interface LedgerViewProps {
  activeView: ActiveView;
  hostType?: HostType;
  isSignedIn?: boolean;
  userAccount?: UserAccount | null;
  jobs: Job[];
  properties: Property[];
  onBrowseOpenJobs?: () => void;
  /** Cleaner earnings: open already filtered to this month (YYYY-MM), e.g. from the quick ask bar. */
  initialMonthKey?: string | null;
  onConsumeInitialMonth?: () => void;
}

function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function LedgerView({
  activeView,
  hostType = 'str_host',
  isSignedIn = false,
  userAccount = null,
  jobs,
  properties,
  onBrowseOpenJobs,
  initialMonthKey = null,
  onConsumeInitialMonth,
}: LedgerViewProps) {
  const isResidentialHost = activeView === 'host' && hostType === 'residential';
  const isStrHost = activeView === 'host' && hostType === 'str_host';
  const [residentialPlan, setResidentialPlan] = useState<'per_clean' | 'home_pass'>('per_clean');
  const [selectedTown, setSelectedTown] = useState<string | null>(null);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(initialMonthKey);

  useEffect(() => {
    if (!initialMonthKey) return;
    setSelectedMonthKey(initialMonthKey);
    onConsumeInitialMonth?.();
  }, [initialMonthKey, onConsumeInitialMonth]);

  const settledJobs = useMemo(
    () =>
      jobs
        .filter((j) => j.status === 'paid' || j.status === 'completed')
        .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate)),
    [jobs]
  );

  const visibleLedgerJobs = useMemo(() => {
    if (activeView !== 'cleaner') return settledJobs;
    return settledJobs.filter((j) => {
      if (selectedTown && j.town !== selectedTown) return false;
      if (selectedMonthKey && getMonthKeyFromIso(j.scheduledDate) !== selectedMonthKey) {
        return false;
      }
      return true;
    });
  }, [activeView, settledJobs, selectedTown, selectedMonthKey]);

  const paidJobs = useMemo(() => jobs.filter((j) => j.status === 'paid'), [jobs]);

  const paidFinancials = useMemo(
    () => paidJobs.map((j) => computeJobFinancials(j)),
    [paidJobs]
  );
  const totalGross =
    Math.round(paidFinancials.reduce((sum, f) => sum + f.gross, 0) * 100) / 100;
  const totalFee =
    Math.round(paidFinancials.reduce((sum, f) => sum + f.fee, 0) * 100) / 100;
  const totalTips =
    Math.round(paidFinancials.reduce((sum, f) => sum + f.tip, 0) * 100) / 100;
  const totalNet = Math.round((totalGross - totalFee + totalTips) * 100) / 100;
  const totalHostPaid = Math.round((totalGross + totalTips) * 100) / 100;

  const strPropertiesAll = properties.filter((p) => p.propertyType === 'airbnb_str');
  const strPropertiesCount = strPropertiesAll.filter((p) => p.icalConnected).length;
  const completedJobs = useMemo(() => jobs.filter((j) => j.status === 'completed'), [jobs]);
  const pendingPayout =
    Math.round(
      jobs
        .filter((j) => j.status === 'completed')
        .reduce((sum, j) => {
          const fin = computeJobFinancials(j);
          return sum + (activeView === 'cleaner' ? fin.net : fin.hostTotal);
        }, 0) * 100
    ) / 100;

  const handleExportCsv = () => {
    const year = new Date().getFullYear();
    if (activeView === 'cleaner') {
      downloadCsv(
        `linx-${year}-cleaner-income-record.csv`,
        [
          'Date',
          'Town',
          'Property',
          'Clean Type',
          'Status',
          'Base Clean Gross USD',
          'LINX Platform Fee USD (Deductible)',
          'Direct Tip USD (0% Fee)',
          'Net Payout USD',
        ],
        visibleLedgerJobs.map((j) => {
          const fin = computeJobFinancials(j);
          return [
            j.scheduledDate,
            j.town,
            j.propertyName,
            CLEAN_TYPE_LABELS[j.cleanType],
            j.status === 'paid' ? 'Paid' : 'Awaiting release',
            fin.gross.toFixed(2),
            fin.fee.toFixed(2),
            fin.tip.toFixed(2),
            fin.net.toFixed(2),
          ];
        })
      );
    } else if (isStrHost) {
      downloadCsv(
        `linx-${year}-rental-cleaning-expenses.csv`,
        [
          'Date',
          'City',
          'Rental Property',
          'Solo Cleaner',
          'Clean Type',
          'Source',
          'Status',
          'Base Clean USD',
          'Direct Tip USD',
          'Total Paid USD',
        ],
        settledJobs.map((j) => {
          const fin = computeJobFinancials(j);
          return [
            j.scheduledDate,
            j.town,
            j.propertyName,
            j.assignedCleanerName || 'Unassigned',
            CLEAN_TYPE_LABELS[j.cleanType],
            j.source === 'airbnb_ical' ? 'Airbnb Calendar' : 'Manual',
            j.status === 'paid' ? 'Paid' : 'Awaiting release',
            fin.gross.toFixed(2),
            fin.tip.toFixed(2),
            fin.hostTotal.toFixed(2),
          ];
        })
      );
    } else {
      downloadCsv(
        `linx-${year}-household-cleaning-receipts.csv`,
        [
          'Date',
          'Town',
          'Home',
          'Solo Cleaner',
          'Clean Type',
          'Status',
          'Base Clean USD',
          'Direct Tip USD',
          'Total Paid USD',
        ],
        settledJobs.map((j) => {
          const fin = computeJobFinancials(j);
          return [
            j.scheduledDate,
            j.town,
            j.propertyName,
            j.assignedCleanerName || 'Unassigned',
            CLEAN_TYPE_LABELS[j.cleanType],
            j.status === 'paid' ? 'Paid' : 'Awaiting release',
            fin.gross.toFixed(2),
            fin.tip.toFixed(2),
            fin.hostTotal.toFixed(2),
          ];
        })
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl leading-tight font-semibold text-ink">
            {activeView === 'cleaner'
              ? 'Earnings & Tax Summary'
              : isStrHost
                ? 'Cleaning Expenses'
                : 'Household Receipts & Plan'}
          </h1>
          <p className="text-sm text-ink-secondary mt-1">
            {activeView === 'cleaner'
              ? `Monthly payouts, flat ${FIELD_LIMITS.flatCleanerFeePct}% fee, and tax-ready CSV export.`
              : isStrHost
                ? 'Per-property receipts and calendar sync totals ready for tax export.'
                : 'Household cleaning receipts plus pay-per-clean or Home Pass options.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={visibleLedgerJobs.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] disabled:opacity-50 transition-all shadow-xs whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>
            {activeView === 'cleaner'
              ? selectedTown || selectedMonthKey
                ? 'Download Filtered CSV'
                : 'Download Tax-Ready CSV'
              : isStrHost
                ? 'Download Expense CSV'
                : 'Download Receipts CSV'}
          </span>
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {activeView === 'cleaner' ? (
          <>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Net payouts received</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-success mt-1">
                ${totalNet.toFixed(2)}
              </p>
              {totalTips > 0 && (
                <p className="text-xs text-ink-muted mt-0.5">
                  Includes ${totalTips.toFixed(2)} in 0%-fee direct tips
                </p>
              )}
            </div>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Gross job totals</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-ink mt-1">
                ${totalGross.toFixed(2)}
              </p>
            </div>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">
                Deductible LINX fee (flat {FIELD_LIMITS.flatCleanerFeePct}%)
              </p>
              <p className="font-mono tabular-nums text-2xl font-bold text-ink mt-1">
                ${totalFee.toFixed(2)}
              </p>
              <p className="text-xs text-ink-muted mt-0.5">$0 fee on direct tips</p>
            </div>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Awaiting host release</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-warning mt-1">
                ${pendingPayout.toFixed(2)}
              </p>
            </div>
          </>
        ) : isStrHost ? (
          <>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Total paid for turnovers</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-ink mt-1">
                ${totalHostPaid.toFixed(2)}
              </p>
              {totalTips > 0 && (
                <p className="text-xs text-ink-muted mt-0.5">
                  Includes ${totalTips.toFixed(2)} direct tips
                </p>
              )}
            </div>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Turnovers logged</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-ink mt-1">
                {settledJobs.length}
              </p>
              <p className="text-xs text-ink-muted mt-0.5">
                {paidJobs.length} paid{completedJobs.length > 0 ? ` · ${completedJobs.length} pending` : ''}
              </p>
            </div>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Awaiting your release</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-warning mt-1">
                ${pendingPayout.toFixed(2)}
              </p>
            </div>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Calendar sync plan</p>
              {strPropertiesCount > 0 ? (
                <>
                  <p className="font-mono tabular-nums text-2xl font-bold text-accent mt-1">
                    ${strPropertiesCount * FIELD_LIMITS.strMonthlyFeePerProperty}/mo
                  </p>
                  <p className="text-xs text-ink-muted mt-0.5">
                    {strPropertiesCount} synced {strPropertiesCount === 1 ? 'rental' : 'rentals'} × $
                    {FIELD_LIMITS.strMonthlyFeePerProperty} (residential excluded)
                  </p>
                </>
              ) : (
                <>
                  <p className="font-mono tabular-nums text-2xl font-bold text-ink-muted mt-1">$0/mo</p>
                  <p className="text-xs text-ink-muted mt-0.5">
                    No calendars synced yet — connect iCal on a rental to start ($
                    {FIELD_LIMITS.strMonthlyFeePerProperty}/property/mo)
                  </p>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Total paid to solo cleaners</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-ink mt-1">
                ${totalHostPaid.toFixed(2)}
              </p>
              {totalTips > 0 && (
                <p className="text-xs text-ink-muted mt-0.5">
                  Includes ${totalTips.toFixed(2)} direct tips
                </p>
              )}
            </div>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Completed home cleans</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-ink mt-1">
                {paidJobs.length}
              </p>
            </div>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Awaiting your release</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-warning mt-1">
                ${pendingPayout.toFixed(2)}
              </p>
            </div>
            <div className="glass-panel-glow rounded-2xl p-5">
              <p className="text-xs font-medium text-ink-muted">Your residential plan</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-accent mt-1">
                {residentialPlan === 'per_clean'
                  ? `$${FIELD_LIMITS.residentialPerJobFee}/clean`
                  : `$${FIELD_LIMITS.residentialHomePassMonthly}/mo`}
              </p>
              <p className="text-xs text-ink-muted mt-0.5">
                {residentialPlan === 'per_clean'
                  ? '$0/mo · Pay only when cleaned'
                  : 'Home Pass · Unlimited $0-fee cleans'}
              </p>
            </div>
          </>
        )}
      </div>

      {/* Live Stripe Connect Payouts & Subscription Billing */}
      <StripeBillingPanel
        activeView={activeView}
        hostType={hostType}
        isSignedIn={isSignedIn}
        userAccount={userAccount}
        strPropertiesCount={strPropertiesCount}
      />

      {/* Cleaner Earnings Breakdown Charts (Month + Town via Recharts) */}
      {activeView === 'cleaner' && (
        <CleanerEarningsCharts
          jobs={jobs}
          selectedTown={selectedTown}
          selectedMonthKey={selectedMonthKey}
          onSelectTown={setSelectedTown}
          onSelectMonthKey={setSelectedMonthKey}
          onBrowseOpenJobs={onBrowseOpenJobs}
        />
      )}

      {/* Residential Plan Selector */}
      {isResidentialHost && (
        <div className="glass-panel rounded-3xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-bold text-ink">
              Residential pricing — works even when you bring your own cleaner
            </p>
            <p className="text-xs text-ink-secondary leading-relaxed max-w-2xl">
              Pay ${FIELD_LIMITS.residentialPerJobFee} per completed clean ($0/mo) or switch to the $
              {FIELD_LIMITS.residentialHomePassMonthly}/mo Home Pass for unlimited $0-fee bookings.
            </p>
          </div>

          <div
            role="group"
            aria-label="Residential billing plan"
            className="inline-flex items-center gap-1 p-1 bg-surface-muted/80 backdrop-blur-md border border-line-soft rounded-full shrink-0 self-start md:self-auto"
          >
            <button
              type="button"
              onClick={() => setResidentialPlan('per_clean')}
              className={`px-3 py-2 min-h-10 text-xs font-semibold rounded-full transition-all whitespace-nowrap cursor-pointer ${
                residentialPlan === 'per_clean'
                  ? 'bg-surface-solid text-ink shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Pay per clean ($6)
            </button>
            <button
              type="button"
              onClick={() => setResidentialPlan('home_pass')}
              className={`px-3 py-2 min-h-10 text-xs font-semibold rounded-full transition-all whitespace-nowrap cursor-pointer ${
                residentialPlan === 'home_pass'
                  ? 'bg-surface-solid text-ink shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Home Pass ($9/mo)
            </button>
          </div>
        </div>
      )}

      {/* Ledger Table */}
      <div className="glass-panel rounded-3xl overflow-hidden">
        <div className="px-6 py-4 border-b border-line-soft flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 className="text-sm font-bold text-ink">
              {isResidentialHost
                ? `Household Receipt History (${visibleLedgerJobs.length})`
                : `Completed & Paid Ledger (${visibleLedgerJobs.length})`}
            </h2>
            {activeView === 'cleaner' && (selectedTown || selectedMonthKey) && (
              <>
                <span className="text-xs text-ink-muted" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs text-accent font-semibold">
                  Showing{' '}
                  {[selectedTown, selectedMonthKey ? formatMonthKeyFull(selectedMonthKey) : null]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTown(null);
                    setSelectedMonthKey(null);
                  }}
                  className="text-xs font-semibold text-ink-muted underline underline-offset-2 hover:text-ink cursor-pointer"
                >
                  Clear filter
                </button>
              </>
            )}
          </div>
          <span className="text-xs text-ink-muted">
            Flat {FIELD_LIMITS.flatCleanerFeePct}% cleaner rate · Zero seasonal spikes year-round
          </span>
        </div>

        {visibleLedgerJobs.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-ink">
              {settledJobs.length > 0
                ? 'No completed cleans match the active chart filter'
                : 'No completed jobs recorded yet'}
            </p>
            <p className="text-xs text-ink-muted">
              {settledJobs.length > 0
                ? 'Clear the city or month selection above to view your full payment history.'
                : 'Once a clean is checked out as Finished and paid, it appears here automatically.'}
            </p>
            {settledJobs.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTown(null);
                    setSelectedMonthKey(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-ink bg-surface-subtle border border-line-strong rounded-full hover:border-accent-line transition-colors cursor-pointer"
                >
                  Show all completed jobs
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line bg-surface-subtle text-xs font-semibold text-ink-muted">
                  <th className="py-3 px-6">Date</th>
                  <th className="py-3 px-4">
                    {isResidentialHost ? 'Home & City' : 'Property & City'}
                  </th>
                  <th className="py-3 px-4">
                    {activeView === 'cleaner' ? 'Scope' : 'Solo cleaner'}
                  </th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Base clean</th>
                  {activeView === 'cleaner' && (
                    <th className="py-3 px-4 text-right">Fee ({FIELD_LIMITS.flatCleanerFeePct}%)</th>
                  )}
                  <th className="py-3 px-4 text-right">Tip (0% fee)</th>
                  <th className="py-3 px-6 text-right">
                    {activeView === 'cleaner' ? 'Net payout' : 'Total paid'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft text-sm">
                {visibleLedgerJobs.map((j) => {
                  const fin = computeJobFinancials(j);
                  return (
                    <tr key={j.id} className="hover:bg-surface-subtle transition-colors">
                      <td className="py-3.5 px-6 font-mono tabular-nums text-xs text-ink whitespace-nowrap">
                        {formatReadableDate(j.scheduledDate)}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-ink">{j.propertyName}</p>
                        <p className="text-xs text-ink-muted">
                          {j.town}
                          {!isResidentialHost && (
                            <>
                              {' · '}
                              {j.source === 'airbnb_ical' ? 'Airbnb sync' : 'Manual'}
                            </>
                          )}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-ink-secondary whitespace-nowrap">
                        {activeView === 'cleaner'
                          ? CLEAN_TYPE_LABELS[j.cleanType]
                          : j.assignedCleanerName}
                      </td>
                      <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            j.status === 'paid'
                              ? 'text-success font-semibold'
                              : 'text-warning font-semibold'
                          }
                        >
                          {j.status === 'paid' ? 'Paid' : 'Awaiting release'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink">
                        ${fin.gross.toFixed(2)}
                      </td>
                      {activeView === 'cleaner' && (
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-muted">
                          -${fin.fee.toFixed(2)}
                        </td>
                      )}
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {fin.tip > 0 ? (
                          <span className="font-semibold text-success">
                            +${fin.tip.toFixed(2)}
                          </span>
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-right font-mono tabular-nums font-bold text-ink">
                        ${activeView === 'cleaner' ? fin.net.toFixed(2) : fin.hostTotal.toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
