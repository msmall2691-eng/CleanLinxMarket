import { NE_STATE_PATHS, NE_TOWN_POINTS } from './newEnglandMapData';

type PinState = 'ready' | 'cleaning' | 'open';

interface SamplePin {
  town: string;
  label: string;
  state: PinState;
}

// The map shows the real southern Maine coast, cropped from the New England
// outline the service map already uses. Pins sit on real towns; the jobs are samples.
const VIEW = { x: 150, y: 225, w: 145, h: 110 };

const PINS: SamplePin[] = [
  { town: 'Camden, ME', label: 'Camden', state: 'ready' },
  { town: 'Portland, ME', label: 'Portland', state: 'open' },
  { town: 'Kennebunkport, ME', label: 'Kennebunkport', state: 'cleaning' },
  { town: 'York, ME', label: 'York', state: 'ready' },
];

const STATUS: Record<PinState, { label: string; className: string; dot: string }> = {
  ready: { label: 'Ready', className: 'bg-success-soft text-success', dot: '#22c55e' },
  cleaning: { label: 'Cleaning', className: 'bg-warning-soft text-warning', dot: '#f59e0b' },
  open: { label: 'Needs a cleaner', className: 'bg-accent-soft text-accent', dot: '#0a74d6' },
};

function place(town: string) {
  const [x, y] = NE_TOWN_POINTS[town];
  return { left: `${((x - VIEW.x) / VIEW.w) * 100}%`, top: `${((y - VIEW.y) / VIEW.h) * 100}%` };
}

/**
 * The one showcase on the home page: a calm, flat map of the southern Maine
 * coast with sample jobs pinned on real towns. The open job glows.
 */
export function JobMapShowcase() {
  return (
    <section aria-labelledby="showcase-title" className="max-w-[1160px] mx-auto px-6 pt-6 text-center">
      <h2
        id="showcase-title"
        className="font-display text-[clamp(1.9rem,4vw,2.9rem)] font-extrabold leading-[1.05] tracking-tight text-ink"
      >
        Open jobs light up. <span className="linx-grad-text">Cleaners claim them.</span>
      </h2>

      <div
        className="linx-jobmap"
        role="img"
        aria-label="Sample map of the southern Maine coast. A job in Portland glows because it needs a cleaner. Camden and York are ready, and Kennebunkport is being cleaned."
      >
        <svg viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          {NE_STATE_PATHS.filter((s) => s.abbr === 'ME' || s.abbr === 'NH').map((s) => (
            <path key={s.abbr} d={s.d} className="linx-jobmap-land" />
          ))}
          <text x={262} y={308} textAnchor="middle" className="linx-jobmap-sea">
            GULF OF MAINE
          </text>
        </svg>

        {PINS.filter((p) => p.state === 'open').map((p) => (
          <span key={`ring-${p.town}`} aria-hidden="true">
            <i className="linx-jobmap-ring" style={place(p.town)} />
            <i className="linx-jobmap-ring is-late" style={place(p.town)} />
          </span>
        ))}

        {PINS.map((p) => (
          <div
            key={p.town}
            aria-hidden="true"
            className={`linx-jobmap-pin ${p.state === 'open' ? 'is-open' : ''}`}
            style={{ ...place(p.town), ['--pin' as string]: STATUS[p.state].dot }}
          >
            <b>{p.label}</b>
            <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${STATUS[p.state].className}`}>
              {STATUS[p.state].label}
            </span>
            {p.state === 'open' && (
              <span className="linx-jobmap-extra rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold text-white">
                Claim
              </span>
            )}
          </div>
        ))}

        <span className="linx-jobmap-sample">Sample</span>
      </div>
    </section>
  );
}
