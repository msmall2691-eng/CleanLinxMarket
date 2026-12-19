import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Home, Sparkles } from 'lucide-react';
import { getEffectiveJobPaymentStatus, type Job, type Property } from '../../types/linx';
import { estimateCleanMinutes } from '../../lib/turnoverPricing';
import { todayIsoDate } from '../../lib/ical';

type BoardState = 'cleaning' | 'on_the_way' | 'needs_cleaner' | 'to_pay' | 'booked' | 'ready' | 'idle';

interface BoardRow {
  property: Property;
  state: BoardState;
  job: Job | null;
  detail: string;
  progress: number | null;
  /** Open job with applications waiting: the pill becomes "N applied · Hire". */
  applicants?: number;
}

interface ReadyBoardProps {
  properties: Property[];
  jobs: Job[];
  onOpenJob: (jobId: string) => void;
  onOpenProperties: () => void;
}

const UPCOMING: Job['status'][] = ['open', 'pending_acceptance', 'hired'];
const DONE: Job['status'][] = ['completed', 'paid'];

const STATE_ORDER: Record<BoardState, number> = {
  cleaning: 0,
  on_the_way: 1,
  needs_cleaner: 2,
  to_pay: 3,
  booked: 4,
  ready: 5,
  idle: 6,
};

const STATE_LABEL: Record<BoardState, string> = {
  cleaning: 'Cleaning',
  on_the_way: 'On the way',
  needs_cleaner: 'Needs a cleaner',
  to_pay: 'Pay',
  booked: 'Clean booked',
  ready: 'Ready',
  idle: 'No cleans yet',
};

const STATE_PILL: Record<BoardState, string> = {
  cleaning: 'bg-accent-soft text-accent',
  on_the_way: 'bg-accent-soft text-accent',
  needs_cleaner: 'bg-warning-soft text-warning',
  to_pay: 'bg-cta text-cta-ink',
  booked: 'bg-surface-muted text-ink-secondary',
  ready: 'bg-success-soft text-success',
  idle: 'bg-surface-muted text-ink-muted',
};

const STATE_DOT: Record<BoardState, string> = {
  cleaning: 'bg-accent',
  on_the_way: 'bg-accent',
  needs_cleaner: 'bg-warning',
  to_pay: 'bg-success',
  booked: 'bg-ink-muted',
  ready: 'bg-success',
  idle: 'bg-line-strong',
};

function parseDate(value: string | undefined | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatClock(d: Date): string {
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  if (iso === todayIsoDate(0)) return 'Today';
  if (iso === todayIsoDate(1)) return 'Tomorrow';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function firstName(name: string): string {
  return (name || '').trim().split(/\s+/)[0] || 'Your cleaner';
}

function buildRow(property: Property, jobs: Job[], now: Date): BoardRow {
  const mine = jobs.filter((j) => j.propertyId === property.id);
  const today = todayIsoDate(0);

  const active = mine.find((j) => j.status === 'arrived') || mine.find((j) => j.status === 'on_the_way');
  if (active) {
    const who = firstName(active.assignedCleanerName);
    if (active.status === 'on_the_way') {
      return {
        property,
        state: 'on_the_way',
        job: active,
        detail: `${who} is on the way`,
        progress: null,
      };
    }
    const arrived = parseDate(active.arrivedAt);
    const minutes = estimateCleanMinutes(active.beds, active.baths, active.sqft, active.cleanType);
    if (arrived) {
      const readyAt = new Date(arrived.getTime() + minutes * 60_000);
      const elapsed = (now.getTime() - arrived.getTime()) / 60_000;
      const progress = Math.max(0.04, Math.min(0.96, elapsed / minutes));
      const late = now.getTime() > readyAt.getTime();
      return {
        property,
        state: 'cleaning',
        job: active,
        detail: late
          ? `${who} arrived ${formatClock(arrived)} · finishing up`
          : `${who} arrived ${formatClock(arrived)} · ready about ${formatClock(readyAt)}`,
        progress,
      };
    }
    return { property, state: 'cleaning', job: active, detail: `${who} is cleaning now`, progress: null };
  }

  const upcoming = mine
    .filter((j) => UPCOMING.includes(j.status) && j.scheduledDate >= today)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0];
  if (upcoming) {
    const when = [formatDay(upcoming.scheduledDate), upcoming.timeWindow].filter(Boolean).join(' · ');
    if (upcoming.status === 'hired') {
      return {
        property,
        state: 'booked',
        job: upcoming,
        detail: `${firstName(upcoming.assignedCleanerName)} · ${when}`,
        progress: null,
      };
    }
    const applicants = upcoming.status === 'open' ? upcoming.applicantCount || 0 : 0;
    return {
      property,
      state: 'needs_cleaner',
      job: upcoming,
      detail:
        upcoming.status === 'pending_acceptance'
          ? `Waiting for a cleaner to accept · ${when}`
          : applicants > 0
            ? `Pick a cleaner · ${when}`
            : `No cleaner yet · ${when}`,
      progress: null,
      applicants,
    };
  }

  const lastDone = mine
    .filter((j) => DONE.includes(j.status))
    .sort((a, b) => (b.completedAt || b.scheduledDate).localeCompare(a.completedAt || a.scheduledDate))[0];

  // A clean whose date has passed but never finished: never show the place as ready.
  const overdue = mine
    .filter((j) => UPCOMING.includes(j.status) && j.scheduledDate < today)
    .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate))[0];
  if (overdue && (!lastDone || overdue.scheduledDate >= lastDone.scheduledDate)) {
    const when = [formatDay(overdue.scheduledDate), overdue.timeWindow].filter(Boolean).join(' · ');
    return {
      property,
      state: 'needs_cleaner',
      job: overdue,
      detail: `Not finished yet · was set for ${when}`,
      progress: null,
    };
  }

  if (lastDone) {
    const doneAt = parseDate(lastDone.completedAt);
    const when = doneAt
      ? `${formatDay(todayIsoDateFrom(doneAt))} at ${formatClock(doneAt)}`
      : formatDay(lastDone.scheduledDate);
    const unpaid =
      lastDone.status === 'completed' && getEffectiveJobPaymentStatus(lastDone) !== 'captured';
    return {
      property,
      state: unpaid ? 'to_pay' : 'ready',
      job: lastDone,
      detail: `Cleaned by ${firstName(lastDone.assignedCleanerName)} · ${when}`,
      progress: null,
    };
  }

  return { property, state: 'idle', job: null, detail: 'Book a clean to see it here', progress: null };
}

function todayIsoDateFrom(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

// Rows shown before "See all". Rows are sorted so the ones that need attention come first.
const COLLAPSED_ROW_LIMIT = 4;

export function ReadyBoard({ properties, jobs, onOpenJob, onOpenProperties }: ReadyBoardProps) {
  const [now, setNow] = useState(() => new Date());
  const [showAll, setShowAll] = useState(false);

  const rows = useMemo(
    () =>
      properties
        .map((p) => buildRow(p, jobs, now))
        .sort(
          (a, b) =>
            STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
            a.property.name.localeCompare(b.property.name)
        ),
    [properties, jobs, now]
  );

  const hasLive = rows.some((r) => r.state === 'cleaning' || r.state === 'on_the_way');

  useEffect(() => {
    if (!hasLive) return;
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, [hasLive]);

  if (properties.length === 0) return null;

  const readyCount = rows.filter((r) => r.state === 'ready').length;
  const liveCount = rows.filter((r) => r.state === 'cleaning' || r.state === 'on_the_way').length;
  const needsCount = rows.filter((r) => r.state === 'needs_cleaner').length;
  const payCount = rows.filter((r) => r.state === 'to_pay').length;
  const canCollapse = rows.length > COLLAPSED_ROW_LIMIT;
  const visibleRows = canCollapse && !showAll ? rows.slice(0, COLLAPSED_ROW_LIMIT) : rows;

  return (
    <section className="glass-panel rounded-3xl overflow-hidden" aria-labelledby="ready-board-title">
      <div className="px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <h2 id="ready-board-title" className="font-display text-sm font-bold text-ink truncate">
            Ready board
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
          {liveCount > 0 && <span className={`px-2.5 py-1 rounded-full ${STATE_PILL.cleaning}`}>{liveCount} cleaning</span>}
          {needsCount > 0 && <span className={`px-2.5 py-1 rounded-full ${STATE_PILL.needs_cleaner}`}>{needsCount} need a cleaner</span>}
          {payCount > 0 && <span className="px-2.5 py-1 rounded-full bg-success-soft text-success">{payCount} to pay</span>}
          <span className={`px-2.5 py-1 rounded-full ${STATE_PILL.ready}`}>{readyCount} ready</span>
        </div>
      </div>

      <ul id="ready-board-rows" className="px-2 pb-2">
        {visibleRows.map((row) => {
          const clickable = Boolean(row.job);
          const body = (
            <>
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${STATE_DOT[row.state]}`} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink truncate">{row.property.name}</span>
                <span className="block text-xs text-ink-muted truncate">{row.detail}</span>
                {row.progress !== null && (
                  <span
                    className="mt-1.5 block h-1.5 rounded-full bg-surface-muted overflow-hidden"
                    role="progressbar"
                    aria-label={`${row.property.name} clean progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(row.progress * 100)}
                  >
                    <span
                      className="block h-full rounded-full transition-[width] duration-700"
                      style={{
                        width: `${Math.round(row.progress * 100)}%`,
                        background: 'linear-gradient(90deg, var(--linx-accent), var(--linx-accent-2))',
                      }}
                    />
                  </span>
                )}
              </span>
              <span
                className={`shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full ${
                  row.applicants ? 'bg-cta text-cta-ink' : STATE_PILL[row.state]
                }`}
              >
                {row.applicants ? `${row.applicants} applied · Hire` : STATE_LABEL[row.state]}
              </span>
            </>
          );
          return (
            <li key={row.property.id}>
              {clickable ? (
                <button
                  type="button"
                  onClick={() => row.job && onOpenJob(row.job.id)}
                  className="w-full text-left flex items-center gap-3 px-3 py-3 rounded-2xl hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-accent transition-colors cursor-pointer"
                >
                  {body}
                </button>
              ) : (
                <div className="flex items-center gap-3 px-3 py-3">{body}</div>
              )}
            </li>
          );
        })}
      </ul>

      {canCollapse && (
        <div className="px-5 pb-3 -mt-1">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            aria-expanded={showAll}
            aria-controls="ready-board-rows"
            className="inline-flex items-center gap-1 min-h-10 text-xs font-semibold text-accent hover:text-accent-hover cursor-pointer"
          >
            {showAll ? 'Show fewer' : `See all (${rows.length})`}
          </button>
        </div>
      )}

      {rows.every((r) => r.state === 'idle') && (
        <div className="px-5 pb-4 -mt-1">
          <button
            type="button"
            onClick={onOpenProperties}
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:text-accent-hover cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" aria-hidden="true" />
            Manage properties
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}
