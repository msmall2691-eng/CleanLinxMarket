import type { Job } from '../types/linx';

export type EarningsMetric = 'net' | 'gross';

export interface JobFinancials {
  gross: number;
  fee: number;
  tip: number;
  net: number;
  hostTotal: number;
  isPaid: boolean;
  isPending: boolean;
  monthKey: string; // YYYY-MM
}

export interface MonthlyEarningsPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g. "Aug 26"
  fullLabel: string; // e.g. "August 2026"
  paidValue: number;
  pendingValue: number;
  totalValue: number;
  grossTotal: number;
  feeTotal: number;
  tipTotal: number;
  netTotal: number;
  jobCount: number;
  avgPerJob: number;
  townBreakdown: Record<string, number>;
}

export interface TownEarningsPoint {
  town: string;
  paidValue: number;
  pendingValue: number;
  totalValue: number;
  grossTotal: number;
  feeTotal: number;
  tipTotal: number;
  netTotal: number;
  jobCount: number;
  avgPerJob: number;
  sharePct: number;
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function roundCurrency(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export function getMonthKeyFromIso(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(isoDate || '');
  if (!match) return 'unknown';
  return `${match[1]}-${match[2]}`;
}

export function formatMonthKeyShort(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const yearShort = match[1].slice(2);
  const monthIdx = Number(match[2]) - 1;
  const name = MONTH_SHORT[monthIdx] || match[2];
  return `${name} '${yearShort}`;
}

export function formatMonthKeyFull(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const monthIdx = Number(match[2]) - 1;
  const name = MONTH_FULL[monthIdx] || match[2];
  return `${name} ${match[1]}`;
}

export function formatUsdCompact(amount: number): string {
  if (amount >= 1000) {
    const k = amount / 1000;
    return `$${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return `$${Math.round(amount)}`;
}

export function formatUsd(amount: number): string {
  return `$${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function computeJobFinancials(job: Job): JobFinancials {
  const gross = roundCurrency(job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice);
  const fee = roundCurrency(gross * (job.platformFeePct / 100));
  const tip = roundCurrency(Math.max(0, Number(job.tipAmount) || 0));
  const net = roundCurrency(gross - fee + tip);
  const hostTotal = roundCurrency(gross + tip);
  return {
    gross,
    fee,
    tip,
    net,
    hostTotal,
    isPaid: job.status === 'paid',
    isPending: job.status === 'completed',
    monthKey: getMonthKeyFromIso(job.scheduledDate),
  };
}

export function filterSettledCleanerJobs(
  jobs: Job[],
  options?: {
    town?: string | null;
    monthKey?: string | null;
    includePending?: boolean;
  }
): Job[] {
  const includePending = options?.includePending ?? true;
  return jobs.filter((job) => {
    const eligibleStatus = includePending
      ? job.status === 'paid' || job.status === 'completed'
      : job.status === 'paid';
    if (!eligibleStatus) return false;
    if (options?.town && job.town !== options.town) return false;
    if (options?.monthKey && getMonthKeyFromIso(job.scheduledDate) !== options.monthKey) {
      return false;
    }
    return true;
  });
}

export function buildMonthlyEarningsSeries(
  jobs: Job[],
  metric: EarningsMetric,
  options?: {
    townFilter?: string | null;
    includePending?: boolean;
  }
): MonthlyEarningsPoint[] {
  const filtered = filterSettledCleanerJobs(jobs, {
    town: options?.townFilter ?? null,
    includePending: options?.includePending ?? true,
  });

  const bucketMap = new Map<string, MonthlyEarningsPoint>();

  for (const job of filtered) {
    const fin = computeJobFinancials(job);
    if (fin.monthKey === 'unknown') continue;

    const value = metric === 'net' ? fin.net : fin.gross;
    const existing = bucketMap.get(fin.monthKey) || {
      monthKey: fin.monthKey,
      label: formatMonthKeyShort(fin.monthKey),
      fullLabel: formatMonthKeyFull(fin.monthKey),
      paidValue: 0,
      pendingValue: 0,
      totalValue: 0,
      grossTotal: 0,
      feeTotal: 0,
      tipTotal: 0,
      netTotal: 0,
      jobCount: 0,
      avgPerJob: 0,
      townBreakdown: {},
    };

    if (fin.isPaid) {
      existing.paidValue = roundCurrency(existing.paidValue + value);
    } else if (fin.isPending) {
      existing.pendingValue = roundCurrency(existing.pendingValue + value);
    }

    existing.totalValue = roundCurrency(existing.totalValue + value);
    existing.grossTotal = roundCurrency(existing.grossTotal + fin.gross);
    existing.feeTotal = roundCurrency(existing.feeTotal + fin.fee);
    existing.tipTotal = roundCurrency(existing.tipTotal + fin.tip);
    existing.netTotal = roundCurrency(existing.netTotal + fin.net);
    existing.jobCount += 1;
    existing.avgPerJob = roundCurrency(existing.totalValue / existing.jobCount);
    existing.townBreakdown[job.town] = roundCurrency((existing.townBreakdown[job.town] || 0) + value);

    bucketMap.set(fin.monthKey, existing);
  }

  return Array.from(bucketMap.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
}

export function buildTownEarningsSeries(
  jobs: Job[],
  metric: EarningsMetric,
  options?: {
    monthKeyFilter?: string | null;
    includePending?: boolean;
  }
): TownEarningsPoint[] {
  const filtered = filterSettledCleanerJobs(jobs, {
    monthKey: options?.monthKeyFilter ?? null,
    includePending: options?.includePending ?? true,
  });

  const bucketMap = new Map<string, TownEarningsPoint>();
  let grandTotal = 0;

  for (const job of filtered) {
    const fin = computeJobFinancials(job);
    const value = metric === 'net' ? fin.net : fin.gross;
    grandTotal += value;

    const existing = bucketMap.get(job.town) || {
      town: job.town,
      paidValue: 0,
      pendingValue: 0,
      totalValue: 0,
      grossTotal: 0,
      feeTotal: 0,
      tipTotal: 0,
      netTotal: 0,
      jobCount: 0,
      avgPerJob: 0,
      sharePct: 0,
    };

    if (fin.isPaid) {
      existing.paidValue = roundCurrency(existing.paidValue + value);
    } else if (fin.isPending) {
      existing.pendingValue = roundCurrency(existing.pendingValue + value);
    }

    existing.totalValue = roundCurrency(existing.totalValue + value);
    existing.grossTotal = roundCurrency(existing.grossTotal + fin.gross);
    existing.feeTotal = roundCurrency(existing.feeTotal + fin.fee);
    existing.tipTotal = roundCurrency(existing.tipTotal + fin.tip);
    existing.netTotal = roundCurrency(existing.netTotal + fin.net);
    existing.jobCount += 1;
    existing.avgPerJob = roundCurrency(existing.totalValue / existing.jobCount);

    bucketMap.set(job.town, existing);
  }

  return Array.from(bucketMap.values())
    .map((item) => ({
      ...item,
      sharePct: grandTotal > 0 ? Math.round((item.totalValue / grandTotal) * 100) : 0,
    }))
    .sort((a, b) => b.totalValue - a.totalValue || b.jobCount - a.jobCount);
}

/**
 * Picks up to maxTowns highest-earning towns across the dataset so stacked monthly
 * bars remain crisp and readable, grouping any remainder into "Other towns".
 */
export function buildStackedMonthlyTownData(
  monthly: MonthlyEarningsPoint[],
  townSeries: TownEarningsPoint[],
  maxTowns = 4
): {
  stackKeys: string[];
  rows: Array<Record<string, string | number>>;
} {
  const topTowns = townSeries.slice(0, maxTowns).map((t) => t.town);
  const topSet = new Set(topTowns);
  const hasOther = townSeries.length > maxTowns;
  const stackKeys = hasOther ? [...topTowns, 'Other towns'] : topTowns;

  const rows = monthly.map((m) => {
    const row: Record<string, string | number> = {
      monthKey: m.monthKey,
      label: m.label,
      fullLabel: m.fullLabel,
      totalValue: m.totalValue,
      jobCount: m.jobCount,
    };

    for (const town of topTowns) {
      row[town] = roundCurrency(m.townBreakdown[town] || 0);
    }

    if (hasOther) {
      let otherSum = 0;
      for (const [town, amount] of Object.entries(m.townBreakdown)) {
        if (!topSet.has(town)) otherSum += amount;
      }
      row['Other towns'] = roundCurrency(otherSum);
    }

    return row;
  });

  return { stackKeys, rows };
}
