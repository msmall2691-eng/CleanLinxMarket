import { useEffect, useId, useMemo, useState } from 'react';
import { Car, Check, Clock, MapPin, Route } from 'lucide-react';
import { JOB_STATUS_LABELS, type Job, type JobStatus } from '../../types/linx';
import { todayIsoDate } from '../../lib/ical';
import {
  distanceMilesBetweenTowns,
  normalizeTownName,
  NEW_ENGLAND_TOWN_COORDS,
  parseAvailabilityWindow,
} from '../../lib/bookingEligibility';
import {
  estimateCleanMinutes,
  formatDurationMinutes,
  formatMinutesTo12h,
} from '../../lib/turnoverPricing';
import { computeJobFinancials, formatUsd } from '../../lib/earnings';

/** Statuses that belong on a cleaner's day route. */
const ACTIVE_STATUSES: JobStatus[] = ['hired', 'on_the_way', 'arrived'];
const DONE_STATUSES: JobStatus[] = ['completed', 'paid'];
const ROUTE_STATUSES = new Set<JobStatus>([...ACTIVE_STATUSES, ...DONE_STATUSES]);

/** Straight-line miles → rough road minutes (1.3 road factor, 35 mph average). */
const ROAD_FACTOR = 1.3;
const AVERAGE_MPH = 35;
const FALLBACK_LEAD_MINUTES = 15;

interface DayRouteCardProps {
  /** The cleaner's assigned jobs (any status; filtered here). */
  jobs: Job[];
  /** The cleaner's home / base town from their profile, if set. */
  homeTown?: string;
  /** Opens a job, same as picking it from the cleaner's job list. */
  onSelectJob: (job: Job) => void;
}

interface Leg {
  miles: number | null;
  minutes: number | null;
}

interface RouteStop {
  job: Job;
  startMinutes: number | null;
  done: boolean;
  inProgress: boolean;
  cleanMinutes: number;
  net: number;
  /** Drive from the previous stop (null for the first stop). */
  legIn: Leg | null;
}

function estimateDriveMinutes(miles: number): number {
  const raw = ((miles * ROAD_FACTOR) / AVERAGE_MPH) * 60;
  return Math.max(5, Math.round(raw / 5) * 5);
}

function legBetween(fromTown: string, toTown: string): Leg {
  const miles = distanceMilesBetweenTowns(fromTown, toTown);
  if (miles === null) return { miles: null, minutes: null };
  return { miles, minutes: estimateDriveMinutes(miles) };
}

function townHasCoords(town: string): boolean {
  const target = normalizeTownName(town);
  return Object.keys(NEW_ENGLAND_TOWN_COORDS).some((k) => normalizeTownName(k) === target);
}

function shortTown(town: string): string {
  const name = (town || '').split(',')[0].trim() || 'Unknown town';
  return name.length > 13 ? `${name.slice(0, 12)}…` : name;
}

function dayChipLabel(iso: string, offset: number): string {
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });
}

function longDayLabel(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

function buildStops(jobs: Job[]): RouteStop[] {
  const sorted = jobs
    .map((job) => {
      const win = parseAvailabilityWindow(job.timeWindow);
      return { job, startMinutes: win.available ? win.startMinutes : null };
    })
    .sort((a, b) => {
      if (a.startMinutes === null && b.startMinutes === null) return 0;
      if (a.startMinutes === null) return 1;
      if (b.startMinutes === null) return -1;
      return a.startMinutes - b.startMinutes;
    });

  return sorted.map(({ job, startMinutes }, i) => ({
    job,
    startMinutes,
    done: DONE_STATUSES.includes(job.status),
    inProgress: job.status === 'on_the_way' || job.status === 'arrived',
    cleanMinutes: estimateCleanMinutes(job.beds, job.baths, job.sqft, job.cleanType),
    net: computeJobFinancials(job).net,
    legIn: i === 0 ? null : legBetween(sorted[i - 1].job.town, job.town),
  }));
}

export function DayRouteCard({ jobs, homeTown, onSelectJob }: DayRouteCardProps) {
  const gradientId = useId().replace(/:/g, '');
  const routeJobs = useMemo(() => jobs.filter((j) => ROUTE_STATUSES.has(j.status)), [jobs]);

  // Track the local day so a board left open overnight moves on to the new "Today".
  const [todayIso, setTodayIso] = useState(() => todayIsoDate(0));
  useEffect(() => {
    const check = () => {
      const next = todayIsoDate(0);
      setTodayIso((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(check, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, []);

  // Today plus any of the next six days that have cleans.
  const dayOptions = useMemo(() => {
    const options: { iso: string; label: string; count: number }[] = [];
    for (let offset = 0; offset < 7; offset++) {
      const iso = todayIsoDate(offset);
      const count = routeJobs.filter((j) => j.scheduledDate === iso).length;
      if (offset === 0 || count > 0) {
        options.push({ iso, label: dayChipLabel(iso, offset), count });
      }
    }
    return options;
    // todayIso is a dependency so the chips rebuild when the day changes.
  }, [routeJobs, todayIso]);

  const [chosenIso, setChosenIso] = useState<string>(() => todayIsoDate(0));
  // On a new day, go back to showing today.
  useEffect(() => {
    setChosenIso(todayIso);
  }, [todayIso]);
  const selectedIso = dayOptions.some((d) => d.iso === chosenIso) ? chosenIso : dayOptions[0].iso;

  const stops = useMemo(
    () => buildStops(routeJobs.filter((j) => j.scheduledDate === selectedIso)),
    [routeJobs, selectedIso]
  );

  const home = (homeTown || '').trim();
  const homeKnown = home.length > 0 && townHasCoords(home);
  const firstStop = stops[0] ?? null;
  const homeLeg = useMemo<Leg | null>(
    () => (firstStop && homeKnown ? legBetween(home, firstStop.job.town) : null),
    [firstStop, homeKnown, home]
  );

  const leaveBy = useMemo(() => {
    if (!firstStop || firstStop.startMinutes === null) return null;
    if (homeLeg && homeLeg.minutes !== null) {
      return {
        minutes: firstStop.startMinutes - homeLeg.minutes,
        note: `about ${homeLeg.minutes} min from ${shortTown(home)}`,
      };
    }
    return {
      minutes: firstStop.startMinutes - FALLBACK_LEAD_MINUTES,
      note: !home
        ? `${FALLBACK_LEAD_MINUTES} min early. Add your home town in your profile for a closer guess`
        : homeKnown
          ? `${FALLBACK_LEAD_MINUTES} min early, since we can't place ${shortTown(firstStop.job.town)} on the map yet`
          : `${FALLBACK_LEAD_MINUTES} min early, since we can't place ${shortTown(home)} on the map yet`,
    };
  }, [firstStop, homeLeg, home, homeKnown]);

  const totals = useMemo(() => {
    let driveMinutes = homeLeg?.minutes ?? 0;
    let unknownLegs = home && homeLeg?.minutes == null && stops.length > 0 ? 1 : 0;
    for (const s of stops) {
      if (!s.legIn) continue;
      if (s.legIn.minutes === null) unknownLegs += 1;
      else driveMinutes += s.legIn.minutes;
    }
    const pay = stops.reduce((sum, s) => sum + s.net, 0);
    return { driveMinutes, unknownLegs, pay: Math.round(pay * 100) / 100 };
  }, [stops, homeLeg, home]);

  const dayUnderWay = Boolean(firstStop && (firstStop.done || firstStop.inProgress));

  // ── Schematic geometry (viewBox units) ──
  const showHome = Boolean(homeLeg && stops.length > 0);
  const points = useMemo(() => {
    const count = stops.length + (showHome ? 1 : 0);
    const width = 600;
    const pad = 48;
    const span = width - pad * 2;
    return Array.from({ length: count }, (_, i) => {
      const x = count === 1 ? width / 2 : pad + (span * i) / (count - 1);
      const y = count === 1 ? 54 : 54 + (i % 2 === 0 ? -12 : 12);
      return { x, y };
    });
  }, [stops.length, showHome]);

  const pathD = useMemo(() => {
    if (points.length < 2) return '';
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i++) {
      const p0 = points[i - 1];
      const p1 = points[i];
      const mx = (p0.x + p1.x) / 2;
      d += ` C ${mx} ${p0.y}, ${mx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  }, [points]);

  const legLabels = useMemo(() => {
    const labels: { x: number; y: number; text: string }[] = [];
    const legs: (Leg | null)[] = [...(showHome ? [homeLeg] : []), ...stops.slice(1).map((s) => s.legIn)];
    legs.forEach((leg, i) => {
      const p0 = points[i];
      const p1 = points[i + 1];
      if (!p0 || !p1 || !leg) return;
      labels.push({
        x: (p0.x + p1.x) / 2,
        y: Math.min(p0.y, p1.y) - 16,
        text: leg.minutes === null ? '?' : `${leg.minutes}m`,
      });
    });
    return labels;
  }, [points, stops, homeLeg, showHome]);

  // No jobs to route on any day yet: leave the space for the open jobs instead.
  if (routeJobs.length === 0) return null;

  return (
    <section
      aria-labelledby={`${gradientId}-title`}
      className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Route className="w-4 h-4" aria-hidden="true" />
          </span>
          <div>
            <h2 id={`${gradientId}-title`} className="font-display text-sm font-bold text-ink">
              My day route
            </h2>
            <p className="text-xs text-ink-muted">{longDayLabel(selectedIso)}</p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Choose a day"
          className="flex flex-nowrap items-center gap-1 p-1 max-w-full overflow-x-auto bg-surface-muted/80 border border-line-soft rounded-full"
        >
          {dayOptions.map((d) => {
            const active = d.iso === selectedIso;
            return (
              <button
                key={d.iso}
                type="button"
                aria-pressed={active}
                onClick={() => setChosenIso(d.iso)}
                className={`inline-flex shrink-0 items-center gap-1.5 min-h-9 px-3 py-1.5 text-xs font-semibold rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                  active ? 'bg-surface text-ink shadow-sm' : 'text-ink-secondary hover:text-ink'
                }`}
              >
                <span>{d.label}</span>
                {d.count > 0 && (
                  <span
                    className={`font-mono tabular-nums text-xs ${active ? 'text-accent' : 'text-ink-muted'}`}
                  >
                    {d.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {stops.length === 0 ? (
        <p className="rounded-2xl bg-surface-subtle border border-line-soft px-4 py-6 text-center text-sm text-ink-secondary">
          No cleans on your route {selectedIso === todayIsoDate(0) ? 'today' : 'this day'}. Enjoy the breather.
        </p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Schematic + totals */}
          <div className="lg:col-span-7 space-y-4">
            {/* The drawing's labels get too small on phones; the stop list below says the same. */}
            <div className="hidden sm:block rounded-2xl bg-surface-subtle border border-line-soft px-2 py-3">
              <svg
                aria-hidden="true"
                focusable="false"
                viewBox="0 0 600 112"
                className="w-full h-auto"
              >
                <defs>
                  <linearGradient
                    id={`${gradientId}-line`}
                    gradientUnits="userSpaceOnUse"
                    x1={points[0]?.x ?? 0}
                    y1="0"
                    x2={points[points.length - 1]?.x ?? 600}
                    y2="0"
                  >
                    <stop offset="0%" style={{ stopColor: 'var(--linx-accent)' }} />
                    <stop offset="100%" style={{ stopColor: 'var(--linx-accent-2, var(--linx-accent))' }} />
                  </linearGradient>
                </defs>

                {pathD && (
                  <path
                    d={pathD}
                    fill="none"
                    stroke={`url(#${gradientId}-line)`}
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeDasharray="0.5 8"
                  />
                )}

                {legLabels.map((l, i) => (
                  <text
                    key={`leg-${i}`}
                    x={l.x}
                    y={l.y}
                    textAnchor="middle"
                    fontSize={11}
                    style={{ fill: 'var(--linx-ink-muted)' }}
                  >
                    {l.text}
                  </text>
                ))}

                {showHome && points[0] && (
                  <g>
                    <rect
                      x={points[0].x - 9}
                      y={points[0].y - 9}
                      width={18}
                      height={18}
                      rx={6}
                      style={{
                        fill: 'var(--linx-surface-solid)',
                        stroke: 'var(--linx-line-strong)',
                      }}
                      strokeWidth={1.5}
                    />
                    <text
                      x={points[0].x}
                      y={points[0].y + 30}
                      textAnchor="middle"
                      fontSize={11}
                      style={{ fill: 'var(--linx-ink-muted)' }}
                    >
                      Home
                    </text>
                  </g>
                )}

                {stops.map((s, i) => {
                  const p = points[i + (showHome ? 1 : 0)];
                  if (!p) return null;
                  const filled = s.inProgress;
                  return (
                    <g key={s.job.id} opacity={s.done ? 0.55 : 1}>
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={14}
                        strokeWidth={2}
                        style={{
                          fill: filled ? 'var(--linx-cta)' : 'var(--linx-surface-solid)',
                          stroke: 'var(--linx-accent)',
                        }}
                      />
                      <text
                        x={p.x}
                        y={p.y + 4}
                        textAnchor="middle"
                        fontSize={12}
                        fontWeight={700}
                        style={{ fill: filled ? 'var(--linx-cta-ink)' : 'var(--linx-accent)' }}
                      >
                        {s.done ? '✓' : i + 1}
                      </text>
                      <text
                        x={p.x}
                        y={p.y + 32}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={600}
                        style={{ fill: 'var(--linx-ink-secondary)' }}
                      >
                        {shortTown(s.job.town)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <dl className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-surface-subtle border border-line-soft px-3 py-2.5">
                <dt className="text-xs font-medium text-ink-muted">Cleans</dt>
                <dd className="linx-kpi text-lg font-semibold text-ink leading-tight">{stops.length}</dd>
              </div>
              <div className="rounded-2xl bg-surface-subtle border border-line-soft px-3 py-2.5">
                <dt className="text-xs font-medium text-ink-muted">Driving</dt>
                <dd className="linx-kpi text-lg font-semibold text-ink leading-tight">
                  {totals.driveMinutes > 0 ? `~${formatDurationMinutes(totals.driveMinutes)}` : '—'}
                </dd>
                {totals.unknownLegs > 0 && (
                  <dd className="text-xs text-ink-muted leading-snug">
                    plus {totals.unknownLegs} we can't estimate
                  </dd>
                )}
              </div>
              <div className="rounded-2xl px-3 py-2.5 border border-[var(--linx-warm-line,#38BDF8)] bg-[var(--linx-warm-soft,#DDF5F0)]">
                <dt className="text-xs font-medium text-[var(--linx-warm-ink,#0B7A69)]">Take-home</dt>
                <dd className="linx-kpi text-lg font-semibold text-[var(--linx-warm-ink,#0B7A69)] leading-tight">
                  {formatUsd(totals.pay)}
                </dd>
              </div>
            </dl>

            {leaveBy && (
              <p className="flex items-start gap-2 text-sm text-ink">
                <Clock className="w-4 h-4 text-accent mt-0.5 shrink-0" aria-hidden="true" />
                {dayUnderWay ? (
                  <span>Your day is under way. Drive times are rough guesses from straight-line miles.</span>
                ) : (
                  <span>
                    <span className="font-semibold">Leave by {formatMinutesTo12h(leaveBy.minutes)}</span>
                    <span className="text-ink-muted"> ({leaveBy.note})</span>
                  </span>
                )}
              </p>
            )}
          </div>

          {/* Real info: ordered stop list */}
          <ol className="lg:col-span-5 space-y-1.5" aria-label="Stops in order">
            {stops.map((s, i) => (
              <li key={s.job.id} className="space-y-1.5">
                {i === 0 && homeLeg && homeLeg.minutes !== null && (
                  <p className="flex items-center gap-1.5 pl-3 text-xs text-ink-muted">
                    <Car className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      From home in {home}: about {homeLeg.minutes} min
                      {homeLeg.miles ? ` · ${homeLeg.miles} mi as the crow flies` : ''}
                    </span>
                  </p>
                )}
                {s.legIn && (
                  <p className="flex items-center gap-1.5 pl-3 text-xs text-ink-muted">
                    <Car className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {s.legIn.minutes === null ? (
                      <span>Drive time unknown (no map point for one of these towns)</span>
                    ) : s.legIn.miles === 0 ? (
                      <span>Same town, about {s.legIn.minutes} min</span>
                    ) : (
                      <span>
                        About {s.legIn.minutes} min drive · {s.legIn.miles} mi as the crow flies
                      </span>
                    )}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => onSelectJob(s.job)}
                  className={`w-full text-left flex items-start gap-3 rounded-2xl border px-3 py-2.5 transition-colors cursor-pointer ${
                    s.inProgress
                      ? 'border-accent-line bg-accent-soft'
                      : 'border-line-soft bg-surface hover:border-accent-line hover:bg-accent-soft/60'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      s.done
                        ? 'bg-surface-muted text-ink-muted'
                        : s.inProgress
                          ? 'bg-cta text-cta-ink'
                          : 'border-2 border-accent text-accent'
                    }`}
                  >
                    {s.done ? <Check className="w-3.5 h-3.5" aria-label="Done" /> : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <span className={`text-sm font-semibold ${s.done ? 'text-ink-muted' : 'text-ink'}`}>
                        {s.job.timeWindow || 'Time not set'}
                      </span>
                      <span className="font-mono tabular-nums text-xs text-ink-secondary">
                        {formatUsd(s.net)}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 text-xs text-ink-secondary truncate">
                      <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {s.job.town}
                        {s.job.propertyName ? ` · ${s.job.propertyName}` : ''}
                      </span>
                    </span>
                    <span className="block text-xs text-ink-muted">
                      {s.done ? 'Done' : JOB_STATUS_LABELS[s.job.status]} · about{' '}
                      {formatDurationMinutes(s.cleanMinutes)} to clean
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
