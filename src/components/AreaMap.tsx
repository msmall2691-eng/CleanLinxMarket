import { useEffect, useState } from 'react';

/**
 * A small area map: an abstract drawing with pins placed by real distance and
 * bearing from the center town. Used on the home page and the cleaner job board.
 */

export type AreaMapSide = 'host' | 'cleaner';

export function shortTown(town: string): string {
  return town.replace(/,\s*[A-Z]{2}$/, '');
}

const MAP_W = 360;
const MAP_H = 240;
const CX = 180;
const CY = 120;
const RING = 92; // the 25 mile circle, in map units

export interface Pin {
  key: string;
  x: number;
  y: number;
  label: string;
  count: number;
}

export function pinsFor(items: Array<{ town: string; eastMiles: number; northMiles: number }>, radius: number, label: (town: string, n: number) => string): Pin[] {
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

export function AreaMap({
  town,
  pins,
  side,
  emptyNote,
  compact = false,
}: {
  town: string;
  pins: Pin[];
  side: AreaMapSide;
  emptyNote?: string;
  compact?: boolean;
}) {
  return (
    <div className={`relative overflow-hidden rounded-[22px] border border-line bg-[#EEF4F6] dark:bg-surface-muted ${compact ? 'h-40 sm:h-48' : 'min-h-[230px]'}`}>
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} preserveAspectRatio="xMidYMid slice" className={`block w-full h-full ${compact ? '' : 'min-h-[230px]'}`} role="img" aria-label={`Area within 25 miles of ${town}`}>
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


interface NearbyJobPoint {
  town: string;
  eastMiles: number;
  northMiles: number;
}

/**
 * The cleaner board's area map: open jobs within 25 miles of the cleaner's home town,
 * from the same town-level data the home page uses. It sits above the job list.
 */
export function CleanerAreaMap({ town, onOpenMap }: { town: string; onOpenMap?: () => void }) {
  const [items, setItems] = useState<NearbyJobPoint[] | null>(null);
  const [radius, setRadius] = useState(25);

  useEffect(() => {
    if (!town) return;
    const ctrl = new AbortController();
    fetch(`/api/public/nearby?kind=jobs&town=${encodeURIComponent(town)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { items?: NearbyJobPoint[]; radiusMiles?: number } | null) => {
        setItems(json?.items ?? []);
        if (json?.radiusMiles) setRadius(json.radiusMiles);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setItems(null);
      });
    return () => ctrl.abort();
  }, [town]);

  if (!town || items === null) return null;
  const pins = pinsFor(items, radius, (t, n) => `${n} open ${n === 1 ? 'job' : 'jobs'} in ${t}`);
  const count = items.length;

  return (
    <div className="space-y-2">
      <AreaMap
        town={town}
        pins={pins}
        side="cleaner"
        compact
        emptyNote={count === 0 ? 'No open jobs yet' : `${count} open ${count === 1 ? 'job' : 'jobs'}`}
      />
      {onOpenMap && count > 0 && (
        <button
          type="button"
          onClick={onOpenMap}
          className="text-xs font-semibold text-accent hover:underline cursor-pointer"
        >
          Open the full map
        </button>
      )}
    </div>
  );
}
