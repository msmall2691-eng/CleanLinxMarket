import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { X } from 'lucide-react';
import type { Job } from '../types/linx';
import {
  buildMonthlyEarningsSeries,
  buildStackedMonthlyTownData,
  buildTownEarningsSeries,
  formatMonthKeyFull,
  formatUsd,
  formatUsdCompact,
  type EarningsMetric,
  type MonthlyEarningsPoint,
  type TownEarningsPoint,
} from '../lib/earnings';

import { useTheme } from '../context/ThemeContext';

type MonthlyChartMode = 'status' | 'town_stack';

interface CleanerEarningsChartsProps {
  jobs: Job[];
  selectedTown: string | null;
  selectedMonthKey: string | null;
  onSelectTown: (town: string | null) => void;
  onSelectMonthKey: (monthKey: string | null) => void;
  onBrowseOpenJobs?: () => void;
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<CustomTooltipPayloadItem>;
  label?: string | number;
}

function MonthlyStatusTooltip({
  active,
  payload,
  metric,
}: CustomTooltipProps & { metric: EarningsMetric }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload as MonthlyEarningsPoint | undefined;
  if (!point) return null;

  return (
    <div className="glass-modal rounded-xl px-3.5 py-2.5 text-xs space-y-1.5 min-w-[196px]">
      <div className="flex items-center justify-between gap-4 border-b border-line-soft pb-1.5">
        <span className="font-semibold text-ink">{point.fullLabel}</span>
        <span className="font-mono tabular-nums text-ink-muted">
          {point.jobCount} {point.jobCount === 1 ? 'clean' : 'cleans'}
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-muted">
            {metric === 'net' ? 'Paid net payout' : 'Paid gross total'}
          </span>
          <span className="font-mono tabular-nums font-semibold text-[#059669] dark:text-emerald-400">
            {formatUsd(point.paidValue)}
          </span>
        </div>

        {point.pendingValue > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-ink-muted">Awaiting release</span>
            <span className="font-mono tabular-nums font-medium text-[#EA580C] dark:text-[#FB923C]">
              {formatUsd(point.pendingValue)}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-4 pt-1 border-t border-line-soft">
          <span className="text-ink-muted">Gross · 10% Linx fee</span>
          <span className="font-mono tabular-nums text-ink">
            {formatUsd(point.grossTotal)} · -{formatUsd(point.feeTotal)}
          </span>
        </div>

        {point.tipTotal > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-ink-muted">Direct tips (0% fee)</span>
            <span className="font-mono tabular-nums font-semibold text-[#059669] dark:text-emerald-400">
              +{formatUsd(point.tipTotal)}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-muted">Avg per clean</span>
          <span className="font-mono tabular-nums text-ink">
            {formatUsd(point.avgPerJob)}
          </span>
        </div>
      </div>
    </div>
  );
}

function MonthlyTownStackTooltip({
  active,
  payload,
  metric,
}: CustomTooltipProps & { metric: EarningsMetric }) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as Record<string, string | number> | undefined;
  if (!row) return null;

  const nonZeroItems = payload.filter((item) => Number(item.value || 0) > 0);
  const totalVal = Number(row.totalValue || 0);
  const jobCount = Number(row.jobCount || 0);

  return (
    <div className="glass-modal rounded-xl px-3.5 py-2.5 text-xs space-y-1.5 min-w-[205px]">
      <div className="flex items-center justify-between gap-4 border-b border-line-soft pb-1.5">
        <span className="font-semibold text-ink">{String(row.fullLabel || '')}</span>
        <span className="font-mono tabular-nums text-ink-muted">
          {jobCount} {jobCount === 1 ? 'clean' : 'cleans'}
        </span>
      </div>

      <div className="space-y-1">
        {nonZeroItems.map((item) => (
          <div key={String(item.name)} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-ink-muted">
              <span
                className="w-2 h-2 rounded-[2px] shrink-0"
                style={{ backgroundColor: item.color || 'var(--linx-accent)' }}
                aria-hidden="true"
              />
              <span>{item.name}</span>
            </span>
            <span className="font-mono tabular-nums text-ink">
              {formatUsd(Number(item.value || 0))}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-4 pt-1 border-t border-line-soft">
        <span className="font-medium text-ink">
          {metric === 'net' ? 'Month net total' : 'Month gross total'}
        </span>
        <span className="font-mono tabular-nums font-semibold text-ink">
          {formatUsd(totalVal)}
        </span>
      </div>
    </div>
  );
}

function TownBarTooltip({
  active,
  payload,
  metric,
}: CustomTooltipProps & { metric: EarningsMetric }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload as TownEarningsPoint | undefined;
  if (!point) return null;

  return (
    <div className="glass-modal rounded-xl px-3.5 py-2.5 text-xs space-y-1.5 min-w-[196px]">
      <div className="flex items-center justify-between gap-4 border-b border-line-soft pb-1.5">
        <span className="font-semibold text-ink">{point.town}</span>
        <span className="font-mono tabular-nums text-ink-muted">{point.sharePct}% share</span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-muted">
            {metric === 'net' ? 'Net earnings' : 'Gross job total'}
          </span>
          <span className="font-mono tabular-nums font-semibold text-ink">
            {formatUsd(point.totalValue)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-muted">Completed cleans</span>
          <span className="font-mono tabular-nums text-ink">{point.jobCount}</span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-muted">Average per clean</span>
          <span className="font-mono tabular-nums text-ink">
            {formatUsd(point.avgPerJob)}
          </span>
        </div>

        {point.tipTotal > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-ink-muted">Direct tips (0% fee)</span>
            <span className="font-mono tabular-nums font-semibold text-[#059669] dark:text-emerald-400">
              +{formatUsd(point.tipTotal)}
            </span>
          </div>
        )}

        {point.pendingValue > 0 && (
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-line-soft">
            <span className="text-ink-muted">Awaiting host release</span>
            <span className="font-mono tabular-nums text-[#EA580C] dark:text-[#FB923C]">
              {formatUsd(point.pendingValue)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function extractFieldFromBarClick(barArg: unknown, key: string): string | null {
  if (!barArg || typeof barArg !== 'object') return null;
  const obj = barArg as Record<string, unknown>;
  if (typeof obj[key] === 'string') return obj[key] as string;
  if (obj.payload && typeof obj.payload === 'object') {
    const nested = obj.payload as Record<string, unknown>;
    if (typeof nested[key] === 'string') return nested[key] as string;
  }
  return null;
}

export function CleanerEarningsCharts({
  jobs,
  selectedTown,
  selectedMonthKey,
  onSelectTown,
  onSelectMonthKey,
  onBrowseOpenJobs,
}: CleanerEarningsChartsProps) {
  const { activeTheme, activeAccentHex, isDark } = useTheme();
  const [metric, setMetric] = useState<EarningsMetric>('net');
  const [monthlyMode, setMonthlyMode] = useState<MonthlyChartMode>('town_stack');

  const townPalette = useMemo(() => {
    const base = [...activeTheme.chartPalette];
    if (base.length > 1) {
      base[isDark ? 0 : 1] = activeAccentHex;
    }
    return base;
  }, [activeTheme.chartPalette, activeAccentHex, isDark]);

  const colorPaid = isDark ? activeAccentHex : activeTheme.chartPaid;
  const colorPending = isDark ? activeTheme.chartPending : activeAccentHex;

  const settledCount = useMemo(
    () => jobs.filter((j) => j.status === 'paid' || j.status === 'completed').length,
    [jobs]
  );

  // Monthly series reacts to selectedTown (while keeping all months visible so user can pick another month)
  const monthlySeries = useMemo(
    () =>
      buildMonthlyEarningsSeries(jobs, metric, {
        townFilter: selectedTown,
        includePending: true,
      }),
    [jobs, metric, selectedTown]
  );

  // Town series reacts to selectedMonthKey (while keeping all towns visible so user can switch towns)
  const townSeries = useMemo(
    () =>
      buildTownEarningsSeries(jobs, metric, {
        monthKeyFilter: selectedMonthKey,
        includePending: true,
      }),
    [jobs, metric, selectedMonthKey]
  );

  // Consistent color assignment across top Southern Maine towns (unfiltered order so colors don't jump)
  const allTownsBaseline = useMemo(
    () => buildTownEarningsSeries(jobs, metric, { includePending: true }),
    [jobs, metric]
  );

  const stackedMonthly = useMemo(
    () => buildStackedMonthlyTownData(monthlySeries, allTownsBaseline, 4),
    [monthlySeries, allTownsBaseline]
  );

  const townColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    stackedMonthly.stackKeys.forEach((key, idx) => {
      map[key] = townPalette[idx % townPalette.length];
    });
    return map;
  }, [stackedMonthly.stackKeys, townPalette]);

  // Data-driven summary facts
  const peakMonth = useMemo(() => {
    if (monthlySeries.length === 0) return null;
    return monthlySeries.reduce((best, cur) =>
      cur.totalValue > best.totalValue ? cur : best
    );
  }, [monthlySeries]);

  const topTown = townSeries[0] || null;
  const totalJobsInMonthly = monthlySeries.reduce((sum, m) => sum + m.jobCount, 0);
  const totalEarningsInMonthly = monthlySeries.reduce((sum, m) => sum + m.totalValue, 0);
  const avgPerClean =
    totalJobsInMonthly > 0 ? Math.round((totalEarningsInMonthly / totalJobsInMonthly) * 100) / 100 : 0;

  const hasActiveFilter = Boolean(selectedTown || selectedMonthKey);

  const handleToggleMonth = (monthKey: string | null) => {
    if (!monthKey) return;
    onSelectMonthKey(selectedMonthKey === monthKey ? null : monthKey);
  };

  const handleToggleTown = (town: string | null) => {
    if (!town) return;
    onSelectTown(selectedTown === town ? null : town);
  };

  if (settledCount === 0) {
    return (
      <section className="glass-panel rounded-3xl p-8 text-center space-y-3">
        <h2 className="font-display text-lg font-semibold text-ink">
          Monthly &amp; City Earnings Breakdown
        </h2>
        <p className="text-sm text-ink-muted max-w-lg mx-auto">
          Once you mark your first clean Finished or receive a payout, your monthly income trend and
          earnings by city will chart here automatically.
        </p>
        {onBrowseOpenJobs && (
          <div className="pt-1">
            <button
              type="button"
              onClick={onBrowseOpenJobs}
              className="px-4 py-2 text-xs font-medium text-cta-ink bg-cta rounded-lg hover:bg-cta-hover transition-colors cursor-pointer whitespace-nowrap"
            >
              Browse Open Jobs
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section aria-label="Cleaner earnings breakdown by month and town" className="space-y-4">
      {/* Unified Chart Controls & Active Cross-Filter Strip */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
          {peakMonth && (
            <span>
              Peak month:{' '}
              <strong className="font-semibold text-ink">{peakMonth.fullLabel}</strong>{' '}
              <span className="font-mono tabular-nums text-ink">
                ({formatUsd(peakMonth.totalValue)})
              </span>
            </span>
          )}
          {topTown && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Top city: <strong className="font-semibold text-ink">{topTown.town}</strong>{' '}
                <span className="font-mono tabular-nums text-ink">
                  ({topTown.sharePct}%)
                </span>
              </span>
            </>
          )}
          {avgPerClean > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Avg per clean:{' '}
                <span className="font-mono tabular-nums font-medium text-ink">
                  {formatUsd(avgPerClean)}
                </span>
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                onSelectTown(null);
                onSelectMonthKey(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-accent bg-accent-soft border border-accent-line rounded-lg hover:bg-accent-soft transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>
                Filter:{' '}
                {[selectedTown, selectedMonthKey ? formatMonthKeyFull(selectedMonthKey) : null]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          <div
            role="group"
            aria-label="Earnings amount basis"
            className="inline-flex items-center gap-1 p-1 bg-surface-muted/80 backdrop-blur-md border border-line-soft rounded-full"
          >
            <button
              type="button"
              onClick={() => setMetric('net')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                metric === 'net'
                  ? 'bg-surface-solid text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Net Payout
            </button>
            <button
              type="button"
              onClick={() => setMetric('gross')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                metric === 'gross'
                  ? 'bg-surface-solid text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Gross Total
            </button>
          </div>
        </div>
      </div>

      {/* 2-Column Responsive Chart Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: Earnings by Month */}
        <div className="xl:col-span-7 glass-panel rounded-3xl p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Earnings by Month
                {selectedTown ? ` · ${selectedTown}` : ''}
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                {metric === 'net'
                  ? 'Net take-home after 10% Linx fee + 100% tips · Click a bar to filter'
                  : 'Gross agreed totals before fees · Click a bar to filter'}
              </p>
            </div>

            <div
              role="group"
              aria-label="Monthly bar breakdown mode"
              className="inline-flex items-center gap-1 p-1 bg-surface-muted/80 backdrop-blur-md border border-line-soft rounded-full self-start shrink-0"
            >
              <button
                type="button"
                onClick={() => setMonthlyMode('town_stack')}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                  monthlyMode === 'town_stack'
                    ? 'bg-surface-solid text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                By City
              </button>
              <button
                type="button"
                onClick={() => setMonthlyMode('status')}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                  monthlyMode === 'status'
                    ? 'bg-surface-solid text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Paid vs. Pending
              </button>
            </div>
          </div>

          <div className="w-full h-[276px]">
            <ResponsiveContainer width="100%" height="100%">
              {monthlyMode === 'status' ? (
                <BarChart
                  data={monthlySeries}
                  margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                  barCategoryGap="26%"
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={activeTheme.chartGrid} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: activeTheme.chartTick, fontSize: 12, fontFamily: 'var(--font-sans)' }}
                    tickLine={false}
                    axisLine={{ stroke: activeTheme.chartAxis }}
                  />
                  <YAxis
                    tickFormatter={formatUsdCompact}
                    tick={{
                      fill: activeTheme.chartTick,
                      fontSize: 11,
                      fontFamily: 'var(--font-mono)',
                    }}
                    tickLine={false}
                    axisLine={false}
                    width={50}
                  />
                  <Tooltip
                    cursor={{ fill: activeTheme.chartCursor }}
                    content={(props) => (
                      <MonthlyStatusTooltip
                        active={props.active}
                        payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                        label={props.label}
                        metric={metric}
                      />
                    )}
                  />
                  <Bar
                    dataKey="paidValue"
                    name={metric === 'net' ? 'Paid Net' : 'Paid Gross'}
                    stackId="monthly"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={44}
                    className="cursor-pointer"
                    onClick={(barData) =>
                      handleToggleMonth(extractFieldFromBarClick(barData, 'monthKey'))
                    }
                  >
                    {monthlySeries.map((entry) => (
                      <Cell
                        key={entry.monthKey}
                        fill={colorPaid}
                        fillOpacity={
                          !selectedMonthKey || selectedMonthKey === entry.monthKey ? 1 : 0.35
                        }
                      />
                    ))}
                  </Bar>
                  <Bar
                    dataKey="pendingValue"
                    name="Awaiting Release"
                    stackId="monthly"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={44}
                    className="cursor-pointer"
                    onClick={(barData) =>
                      handleToggleMonth(extractFieldFromBarClick(barData, 'monthKey'))
                    }
                  >
                    {monthlySeries.map((entry) => (
                      <Cell
                        key={entry.monthKey}
                        fill={colorPending}
                        fillOpacity={
                          !selectedMonthKey || selectedMonthKey === entry.monthKey ? 1 : 0.35
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              ) : (
                <BarChart
                  data={stackedMonthly.rows}
                  margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                  barCategoryGap="26%"
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={activeTheme.chartGrid} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: activeTheme.chartTick, fontSize: 12, fontFamily: 'var(--font-sans)' }}
                    tickLine={false}
                    axisLine={{ stroke: activeTheme.chartAxis }}
                  />
                  <YAxis
                    tickFormatter={formatUsdCompact}
                    tick={{
                      fill: activeTheme.chartTick,
                      fontSize: 11,
                      fontFamily: 'var(--font-mono)',
                    }}
                    tickLine={false}
                    axisLine={false}
                    width={50}
                  />
                  <Tooltip
                    cursor={{ fill: activeTheme.chartCursor }}
                    content={(props) => (
                      <MonthlyTownStackTooltip
                        active={props.active}
                        payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                        label={props.label}
                        metric={metric}
                      />
                    )}
                  />
                  {stackedMonthly.stackKeys.map((townKey, idx) => {
                    const isTopSeries = idx === stackedMonthly.stackKeys.length - 1;
                    const color = townColorMap[townKey] || colorPaid;
                    return (
                      <Bar
                        key={townKey}
                        dataKey={townKey}
                        name={townKey}
                        stackId="towns"
                        fill={color}
                        radius={isTopSeries ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                        maxBarSize={44}
                        className="cursor-pointer"
                        onClick={(barData) =>
                          handleToggleMonth(extractFieldFromBarClick(barData, 'monthKey'))
                        }
                      >
                        {stackedMonthly.rows.map((row) => {
                          const rowMonth = String(row.monthKey || '');
                          return (
                            <Cell
                              key={`${townKey}_${rowMonth}`}
                              fill={color}
                              fillOpacity={
                                !selectedMonthKey || selectedMonthKey === rowMonth ? 1 : 0.35
                              }
                            />
                          );
                        })}
                      </Bar>
                    );
                  })}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>

          {/* Clean Inline Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-line-soft text-xs text-ink-muted">
            {monthlyMode === 'status' ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                    style={{ backgroundColor: colorPaid }}
                    aria-hidden="true"
                  />
                  <span>Paid {metric === 'net' ? 'net payout' : 'gross'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                    style={{ backgroundColor: colorPending }}
                    aria-hidden="true"
                  />
                  <span>Finished · awaiting host release</span>
                </span>
              </>
            ) : (
              stackedMonthly.stackKeys.map((townKey) => (
                <button
                  key={townKey}
                  type="button"
                  disabled={townKey === 'Other towns'}
                  onClick={() => townKey !== 'Other towns' && handleToggleTown(townKey)}
                  className={`inline-flex items-center gap-1.5 transition-colors ${
                    townKey === 'Other towns'
                      ? 'cursor-default'
                      : 'hover:text-ink cursor-pointer'
                  } ${
                    selectedTown && selectedTown !== townKey
                      ? 'opacity-45'
                      : 'text-ink font-medium'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                    style={{ backgroundColor: townColorMap[townKey] || colorPaid }}
                    aria-hidden="true"
                  />
                  <span>{townKey}</span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right: Earnings by Town */}
        <div className="xl:col-span-5 glass-panel rounded-3xl p-6 flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Earnings by City
              {selectedMonthKey ? ` · ${formatMonthKeyFull(selectedMonthKey)}` : ''}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {townSeries.length} {townSeries.length === 1 ? 'city' : 'cities'} · Click a bar or row
              to filter
            </p>
          </div>

          <div className="w-full h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={townSeries}
                layout="vertical"
                margin={{ top: 4, right: 14, left: 0, bottom: 4 }}
                barCategoryGap="24%"
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={activeTheme.chartGrid} />
                <XAxis
                  type="number"
                  tickFormatter={formatUsdCompact}
                  tick={{
                    fill: activeTheme.chartTick,
                    fontSize: 11,
                    fontFamily: 'var(--font-mono)',
                  }}
                  tickLine={false}
                  axisLine={{ stroke: activeTheme.chartAxis }}
                />
                <YAxis
                  type="category"
                  dataKey="town"
                  width={126}
                  tick={{ fill: isDark ? '#FAFAFA' : '#09090B', fontSize: 11, fontFamily: 'var(--font-sans)' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  cursor={{ fill: activeTheme.chartCursor }}
                  content={(props) => (
                    <TownBarTooltip
                      active={props.active}
                      payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                      label={props.label}
                      metric={metric}
                    />
                  )}
                />
                <Bar
                  dataKey="totalValue"
                  name={metric === 'net' ? 'Net Payout' : 'Gross Total'}
                  radius={[0, 6, 6, 0]}
                  maxBarSize={22}
                  className="cursor-pointer"
                  onClick={(barData) =>
                    handleToggleTown(extractFieldFromBarClick(barData, 'town'))
                  }
                >
                  {townSeries.map((entry) => {
                    const baseColor = townColorMap[entry.town] || '#0EA5E9';
                    const isSelected = !selectedTown || selectedTown === entry.town;
                    return (
                      <Cell
                        key={entry.town}
                        fill={baseColor}
                        fillOpacity={isSelected ? 1 : 0.32}
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Compact Tabular Town Breakdown Rows */}
          <div className="border-t border-line-soft divide-y divide-line-soft max-h-[144px] overflow-y-auto">
            {townSeries.map((row) => {
              const active = selectedTown === row.town;
              return (
                <button
                  key={row.town}
                  type="button"
                  onClick={() => handleToggleTown(row.town)}
                  className={`w-full py-2 px-1.5 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                    active ? 'bg-accent-soft text-accent' : 'hover:bg-surface-subtle text-ink'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-[2px] shrink-0"
                      style={{ backgroundColor: townColorMap[row.town] || '#0EA5E9' }}
                      aria-hidden="true"
                    />
                    <span className="font-medium truncate">{row.town}</span>
                    <span className="text-ink-muted whitespace-nowrap">
                      {row.jobCount} {row.jobCount === 1 ? 'clean' : 'cleans'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                    <span className="text-ink-muted">{row.sharePct}%</span>
                    <span className="font-semibold text-ink w-[72px] text-right">
                      {formatUsd(row.totalValue)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
