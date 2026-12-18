import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, Map as MapIcon, ShieldCheck } from 'lucide-react';
import { CommittedTownInput } from '../TownInput';
import { CLEAN_TYPE_LABELS, type CleanType } from '../../types/linx';
import { formatReadableDate } from '../../lib/ical';

/**
 * "Look near you": pick a town and see what is really there, within 25 miles.
 * Cleaners see open jobs on a small area map first (that's what they came for).
 * Hosts see nearby ID-checked cleaners as cards, with the map one tap away.
 * Everything comes from /api/public/nearby: real data only, town level only.
 */

type Side = 'host' | 'cleaner';

interface NearbyJob {
  town: string;
  date: string;
  timeWindow: string;
  cleanType: string;
  payUsd: number;
  distanceMiles: number;
  eastMiles: number;
  northMiles: number;
}

interface NearbyCleaner {
  initials: string;
  town: string;
  cleans: number;
  distanceMiles: number;
  eastMiles: number;
  northMiles: number;
}

interface NearbyResponse {
  town: string;
  known: boolean;
  radiusMiles: number;
  items: Array<NearbyJob | NearbyCleaner>;
  unavailable?: boolean;
}

const TOWN_KEY = 'linx.nearTown';
const SIDE_KEY = 'linx.nearSide';

function readStored(key: string): string {
  try {
    return window.localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function store(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode: fine to forget */
  }
}

function shortTown(town: string): string {
  return town.replace(/,\s*[A-Z]{2}$/, '');
}

// ---- the area map: an abstract drawing, pins placed by real distance and bearing ----

const MAP_W = 360;
const MAP_H = 240;
const CX = 180;
const CY = 120;
const RING = 92; // the 25 mile circle, in map units

interface Pin {
  key: string;
  x: number;
  y: number;
  label: string;
  count: number;
}

function pinsFor(items: Array<{ town: string; eastMiles: number; northMiles: number }>, radius: number, label: (town: string, n: number) => string): Pin[] {
  const byTown = new Map<string, { e: number; n: number; count: number }>();
  for (const it of items) {
    const cur = byTown.get(it.town);
    if (cur) cur.count += 1;
    else byTown.set(it.town, { e: it.eastMiles, n: it.northMiles, count: 1 });
  }
  const scale = RING / Math.max(1, radius);
  return [...byTown.entries()].map(([town, p]) => {
    let dx = p.e * scale;
    let dy = -p.n * scale;
    const d = Math.hypot(dx, dy);
    const max = RING + 18;
    if (d > max) {
      dx = (dx / d) * max;
      dy = (dy / d) * max;
    }
    if (d < 6 && p.count > 0) {
      // Same town as the center: sit just above the center dot.
      dy -= 14;
    }
    return { key: town, x: CX + dx, y: CY + dy, label: label(town, p.count), count: p.count };
  });
}

function AreaMap({ town, pins, side, emptyNote }: { town: string; pins: Pin[]; side: Side; emptyNote?: string }) {
  return (
    <div className="relative overflow-hidden rounded-[22px] border border-line bg-[#EEF4F6] dark:bg-surface-muted min-h-[230px]">
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} preserveAspectRatio="xMidYMid slice" className="block w-full h-full min-h-[230px]" role="img" aria-label={`Area within 25 miles of ${town}`}>
        <g stroke="currentColor" className="text-white dark:text-white/10" fill="none" strokeLinecap="round">
          <path d="M0 150 C80 140 120 110 200 120 S300 100 360 108" strokeWidth="5" />
          <path d="M120 0 C130 70 150 130 140 240" strokeWidth="4" />
          <path d="M0 60 C60 70 120 55 200 70" strokeWidth="2.5" />
          <path d="M240 0 C230 80 270 150 260 240" strokeWidth="2.5" />
          <path d="M30 240 C60 200 90 190 140 175" strokeWidth="2" />
        </g>
        <circle cx={CX} cy={CY} r={RING} fill="rgba(56,189,248,.08)" stroke="#38BDF8" strokeWidth="1.5" strokeDasharray="5 6" />
        <circle cx={CX} cy={CY} r={5} fill="#0F1720" />
        {pins.map((p) =>
          side === 'cleaner' ? (
            <g key={p.key}>
              <title>{p.label}</title>
              <rect x={p.x - 15} y={p.y - 13} width={30} height={26} rx={9} fill="#fff" stroke="#0A74D6" strokeWidth={3} />
              <path d={`M${p.x - 6} ${p.y + 1} L${p.x} ${p.y - 5} L${p.x + 6} ${p.y + 1} V${p.y + 6} H${p.x - 6} Z`} fill="#0A74D6" />
              {p.count > 1 && (
                <g>
                  <circle cx={p.x + 14} cy={p.y - 12} r={8} fill="#0A74D6" />
                  <text x={p.x + 14} y={p.y - 9} textAnchor="middle" fontSize="10" fontWeight="800" fill="#fff">{p.count}</text>
                </g>
              )}
            </g>
          ) : (
            <g key={p.key}>
              <title>{p.label}</title>
              <circle cx={p.x} cy={p.y} r={15} fill="#fff" stroke="#14b8a6" strokeWidth={3} />
              <text x={p.x} y={p.y + 4} textAnchor="middle" fontSize="11" fontWeight="800" fill="#0F1720">{p.count}</text>
            </g>
          )
        )}
      </svg>
      <span className="absolute left-2.5 top-2.5 rounded-full bg-white/90 dark:bg-surface-solid/90 px-2.5 py-1 text-xs font-semibold text-ink shadow-2xs">
        {shortTown(town)} · 25 mi
      </span>
      {emptyNote && (
        <span className="absolute right-2.5 top-2.5 rounded-full bg-white/90 dark:bg-surface-solid/90 px-2.5 py-1 text-xs font-semibold text-ink-secondary shadow-2xs">
          {emptyNote}
        </span>
      )}
    </div>
  );
}

// ---- the section ----

interface NearbyLookProps {
  defaultSide?: Side;
  onStartHost: () => void;
  onStartCleaner: () => void;
}

export function NearbyLook({ defaultSide = 'cleaner', onStartHost, onStartCleaner }: NearbyLookProps) {
  const [side, setSide] = useState<Side>(() => (readStored(SIDE_KEY) === 'host' ? 'host' : defaultSide));
  const [town, setTown] = useState<string>(() => readStored(TOWN_KEY));
  const [data, setData] = useState<NearbyResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [showHostMap, setShowHostMap] = useState(false);

  useEffect(() => {
    if (!town) {
      setData(null);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const kind = side === 'cleaner' ? 'jobs' : 'cleaners';
    fetch(`/api/public/nearby?kind=${kind}&town=${encodeURIComponent(town)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: NearbyResponse | null) => setData(json))
      .catch(() => {
        if (!ctrl.signal.aborted) setData(null);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [town, side]);

  const pickTown = (t: string) => {
    setTown(t);
    store(TOWN_KEY, t);
  };
  const pickSide = (s: Side) => {
    setSide(s);
    store(SIDE_KEY, s);
  };

  const radius = data?.radiusMiles ?? 25;
  const jobs = side === 'cleaner' ? ((data?.items as NearbyJob[] | undefined) ?? []) : [];
  const cleaners = side === 'host' ? ((data?.items as NearbyCleaner[] | undefined) ?? []) : [];

  const pins = useMemo(
    () =>
      side === 'cleaner'
        ? pinsFor(jobs, radius, (t, n) => `${n} open ${n === 1 ? 'job' : 'jobs'} in ${t}`)
        : pinsFor(cleaners, radius, (t, n) => `${n} ${n === 1 ? 'cleaner' : 'cleaners'} in ${t}`),
    [side, jobs, cleaners, radius]
  );

  const ready = Boolean(town) && !loading && data !== null;
  const empty = ready && data.items.length === 0;

  return (
    <section aria-labelledby="near-title" className="max-w-[1100px] mx-auto px-6 pt-4 pb-10 scroll-mt-20" id="near">
      <div className="rounded-[32px] p-5 sm:p-7 bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 shadow-[0_30px_60px_-36px_rgba(15,23,32,0.4)] space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 id="near-title" className="font-display text-[clamp(1.75rem,3.4vw,2.25rem)] font-extrabold tracking-tight text-ink leading-none">
              Look near you
            </h2>
            <p className="text-sm text-ink-secondary">Real listings within 25 miles. Town only, never an address.</p>
          </div>
          <div role="group" aria-label="Show" className="inline-flex rounded-full bg-surface-muted p-1">
            {([
              ['cleaner', 'Open jobs'],
              ['host', 'Cleaners'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={side === value}
                onClick={() => pickSide(value)}
                className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors cursor-pointer ${
                  side === value ? 'bg-surface-solid text-ink shadow-2xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <CommittedTownInput
          value={town}
          onCommit={pickTown}
          aria-label="Your town"
          placeholder="Type your town, like Saco, ME"
          className="max-w-[460px]"
        />

        {!town && (
          <p className="text-sm text-ink-muted">Pick a town to see {side === 'cleaner' ? 'open jobs' : 'cleaners'} close by.</p>
        )}

        {town && loading && <p className="text-sm text-ink-muted" role="status">Looking near {shortTown(town)}…</p>}

        {town && !loading && data === null && (
          <p className="text-sm text-ink-muted" role="status">Couldn't load listings right now. Try again in a moment.</p>
        )}

        {ready && side === 'cleaner' && (
          <div className="grid grid-cols-1 md:grid-cols-[1.1fr_1fr] gap-4 items-start">
            <AreaMap town={town} pins={pins} side="cleaner" emptyNote={empty ? 'No open jobs yet' : undefined} />
            <div className="space-y-3" aria-live="polite">
              {empty ? (
                <div className="space-y-3">
                  <p className="font-display text-xl font-bold text-ink">No open jobs near {shortTown(town)} yet</p>
                  <p className="text-sm text-ink-secondary">Set up your profile so hosts nearby can find and book you.</p>
                  <button type="button" onClick={onStartCleaner} className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full cursor-pointer">
                    Set up my profile <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <>
                  <p className="font-display text-xl font-bold text-ink">
                    {jobs.length} open {jobs.length === 1 ? 'job' : 'jobs'} near {shortTown(town)}
                  </p>
                  <ul className="divide-y divide-line-soft rounded-2xl border border-line-soft bg-surface-solid/70">
                    {jobs.map((j, i) => (
                      <li key={`${j.town}-${j.date}-${i}`} className="flex items-center gap-3 px-4 py-3">
                        <CalendarDays className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                        <span className="flex-1 min-w-0">
                          <b className="block text-sm font-semibold text-ink truncate">
                            {CLEAN_TYPE_LABELS[j.cleanType as CleanType] ?? 'Clean'} · {shortTown(j.town)}
                          </b>
                          <span className="block text-xs text-ink-muted truncate">
                            {formatReadableDate(j.date)}
                            {j.timeWindow ? ` · ${j.timeWindow}` : ''} · {j.distanceMiles} mi
                          </span>
                        </span>
                        <span className="shrink-0 font-mono tabular-nums text-sm font-semibold text-success">${j.payUsd}</span>
                      </li>
                    ))}
                  </ul>
                  <button type="button" onClick={onStartCleaner} className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full cursor-pointer">
                    Claim a job <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <p className="text-xs text-ink-muted">Pay shown is what you keep. The address shows once you're hired.</p>
                </>
              )}
            </div>
          </div>
        )}

        {ready && side === 'host' && (
          <div className="space-y-4" aria-live="polite">
            {empty ? (
              <div className="space-y-3">
                <p className="font-display text-xl font-bold text-ink">No cleaners listed near {shortTown(town)} yet</p>
                <p className="text-sm text-ink-secondary">Post your clean. Cleaners who join nearby see it on their job board.</p>
                <button type="button" onClick={onStartHost} className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full cursor-pointer">
                  Post a clean <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-display text-xl font-bold text-ink">
                    {cleaners.length} {cleaners.length === 1 ? 'cleaner' : 'cleaners'} near {shortTown(town)}
                  </p>
                  <button
                    type="button"
                    aria-pressed={showHostMap}
                    onClick={() => setShowHostMap((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-accent hover:bg-accent-soft cursor-pointer"
                  >
                    <MapIcon className="w-4 h-4" aria-hidden="true" />
                    {showHostMap ? 'Hide map' : 'Show map'}
                  </button>
                </div>
                {showHostMap && <AreaMap town={town} pins={pins} side="host" />}
                <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {cleaners.map((c, i) => (
                    <li key={`${c.initials}-${c.town}-${i}`} className="flex items-center gap-3 rounded-2xl border border-line-soft bg-surface-solid/70 px-4 py-3">
                      <span className="grid place-items-center w-10 h-10 shrink-0 rounded-full bg-accent-soft font-display text-sm font-extrabold text-accent">
                        {c.initials}
                      </span>
                      <span className="flex-1 min-w-0">
                        <b className="block text-sm font-semibold text-ink truncate">{shortTown(c.town)}</b>
                        <span className="block text-xs text-ink-muted">
                          {c.distanceMiles} mi{c.cleans > 0 ? ` · ${c.cleans} ${c.cleans === 1 ? 'clean' : 'cleans'}` : ''}
                        </span>
                      </span>
                      <ShieldCheck className="w-4 h-4 text-success shrink-0" aria-label="ID checked" />
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={onStartHost} className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full cursor-pointer">
                  Book a cleaner <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
