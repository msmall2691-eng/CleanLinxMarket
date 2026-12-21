import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, Map as MapIcon, ShieldCheck } from 'lucide-react';
import { CommittedTownInput } from '../TownInput';
import { CLEAN_TYPE_LABELS, type CleanType } from '../../types/linx';
import { formatReadableDate } from '../../lib/ical';
import { AreaMap, pinsFor, shortTown } from '../AreaMap';

/**
 * "Look near you": pick a town and see what is really there, within 25 miles.
 * Cleaners see open jobs on a small area map first (that's what they came for).
 * Hosts see nearby ID-checked cleaners as cards, with the map one tap away.
 * Everything comes from /api/public/nearby: real data only, town level only.
 */

type Side = 'all' | 'host' | 'cleaner' | 'home';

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

// ---- the section ----

interface NearbyLookProps {
  defaultSide?: Side;
  onStartHost: () => void;
  onStartCleaner: () => void;
}

export function NearbyLook({ defaultSide = 'cleaner', onStartHost, onStartCleaner }: NearbyLookProps) {
  const stored = readStored(SIDE_KEY);
  const [side, setSide] = useState<Side>(() =>
    stored === 'host' || stored === 'all' || stored === 'home' ? stored : defaultSide,
  );
  const defaultTown = readStored(TOWN_KEY) || 'Saco, ME';
  const [town, setTown] = useState<string>(defaultTown);
  const [data, setData] = useState<NearbyResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [showHostMap, setShowHostMap] = useState(false);

  // Map filter chips to API kind param
  const apiKind = side === 'host' ? 'cleaners' : 'jobs';

  useEffect(() => {
    if (!town) {
      setData(null);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    fetch(`/api/public/nearby?kind=${apiKind}&town=${encodeURIComponent(town)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: NearbyResponse | null) => setData(json))
      .catch(() => {
        if (!ctrl.signal.aborted) setData(null);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [town, apiKind]);

  const pickTown = (t: string) => {
    setTown(t);
    store(TOWN_KEY, t);
  };
  const pickSide = (s: Side) => {
    setSide(s);
    store(SIDE_KEY, s);
  };

  const radius = data?.radiusMiles ?? 25;
  const isJobView = side !== 'host';
  const allJobs = isJobView ? ((data?.items as NearbyJob[] | undefined) ?? []) : [];
  const jobs = side === 'all'
    ? allJobs
    : side === 'cleaner'
      ? allJobs.filter((j) => j.cleanType === 'turnover' || j.cleanType === 'checkout')
      : side === 'home'
        ? allJobs.filter((j) => j.cleanType !== 'turnover' && j.cleanType !== 'checkout')
        : [];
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
          <div role="group" aria-label="Filter" className="inline-flex flex-wrap rounded-full bg-surface-muted p-1 gap-0.5">
            {([
              ['all', 'All'],
              ['cleaner', 'STR turnovers'],
              ['home', 'Home cleans'],
              ['host', 'Cleaners'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={side === value}
                onClick={() => pickSide(value as typeof side)}
                className={`px-4 py-2.5 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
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
          <div className="space-y-3">
            <p className="text-sm text-ink-muted">Type your town above, or tap a sample to preview.</p>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Saco, ME', value: 'Saco, ME' },
                { label: 'Kennebunk, ME', value: 'Kennebunk, ME' },
                { label: 'Old Orchard Beach, ME', value: 'Old Orchard Beach, ME' },
              ].map((sample) => (
                <button
                  key={sample.value}
                  type="button"
                  onClick={() => pickTown(sample.value)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:border-accent hover:text-accent transition-colors cursor-pointer"
                >
                  <MapIcon className="w-3 h-3" aria-hidden="true" />
                  {sample.label}
                </button>
              ))}
            </div>
          </div>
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
                  <p className="font-display text-xl font-bold text-ink">Jobs near {shortTown(town)}</p>
                  <p className="text-xs text-ink-muted">Sample listings — real jobs appear as hosts post them.</p>
                  <ul className="divide-y divide-line-soft rounded-2xl border border-line-soft bg-surface-solid/70 opacity-80">
                    {[
                      { type: 'Turnover', town: shortTown(town), date: 'This week', miles: 3, pay: 135 },
                      { type: 'Home clean', town: shortTown(town), date: 'Next Mon', miles: 6, pay: 90 },
                      { type: 'Turnover', town: shortTown(town), date: 'Next Fri', miles: 8, pay: 150 },
                    ].map((s, i) => (
                      <li key={i} className="flex items-center gap-3 px-4 py-3">
                        <CalendarDays className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                        <span className="flex-1 min-w-0">
                          <b className="block text-sm font-semibold text-ink truncate">{s.type} · {s.town}</b>
                          <span className="block text-xs text-ink-muted truncate">{s.date} · {s.miles} mi</span>
                        </span>
                        <span className="shrink-0 font-mono tabular-nums text-sm font-semibold text-success">${s.pay}</span>
                      </li>
                    ))}
                  </ul>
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
              <div className="space-y-4">
                <p className="font-display text-xl font-bold text-ink">Cleaners near {shortTown(town)}</p>
                <p className="text-xs text-ink-muted">Sample profiles — real cleaners appear as they join.</p>
                <ul className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    { initials: 'JM', name: 'Jamie M.', rating: 4.9, jobs: 47, miles: 2 },
                    { initials: 'SR', name: 'Sarah R.', rating: 4.8, jobs: 31, miles: 5 },
                    { initials: 'KT', name: 'Kim T.', rating: 5.0, jobs: 22, miles: 7 },
                  ].map((c, i) => (
                    <li key={i} className="rounded-2xl border border-line-soft bg-surface-solid/70 p-4 text-center opacity-80">
                      <div className="mx-auto w-10 h-10 rounded-full bg-accent-soft flex items-center justify-center text-accent font-bold text-sm">{c.initials}</div>
                      <b className="mt-2 block text-sm font-semibold text-ink">{c.name}</b>
                      <span className="block text-xs text-ink-muted">★ {c.rating} · {c.jobs} jobs · {c.miles} mi</span>
                    </li>
                  ))}
                </ul>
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
