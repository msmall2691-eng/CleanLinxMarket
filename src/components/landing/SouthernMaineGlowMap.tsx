import { NEW_ENGLAND_TOWN_COORDS } from '../../lib/bookingEligibility';

/**
 * A soft, glowing dot map of the southern Maine towns LINX already has
 * coordinates for (the same list the day route uses). Southern Maine here
 * means Kittery up the coast to Bath. Decorative: the tile text says the count.
 */
const BOUNDS = { west: -70.82, north: 43.97 };
const PX_PER_DEG = 160;
const LNG_SCALE = 0.724; // a degree of longitude is shorter this far north
const PAD = 10;

export const SOUTHERN_MAINE_TOWNS = Object.entries(NEW_ENGLAND_TOWN_COORDS)
  .filter(([name, p]) => name.endsWith(', ME') && p.lat < 44 && p.lng < -69.7)
  .map(([name, p]) => ({
    name: name.replace(', ME', ''),
    x: PAD + (p.lng - BOUNDS.west) * LNG_SCALE * PX_PER_DEG,
    y: PAD + (BOUNDS.north - p.lat) * PX_PER_DEG,
  }));

const LABELS = new Set(['Portland', 'Kennebunk', 'Kittery']);

export function SouthernMaineGlowMap({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 150 170" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="sm-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-accent, #0A74D6)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--color-accent, #0A74D6)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="80" cy="85" rx="75" ry="85" fill="url(#sm-glow)" />
      {SOUTHERN_MAINE_TOWNS.map((t) => (
        <g key={t.name}>
          <circle cx={t.x} cy={t.y} r="7" fill="var(--color-accent, #0A74D6)" opacity="0.12" />
          <circle cx={t.x} cy={t.y} r="2.6" fill="var(--color-accent, #0A74D6)" />
          {t.name === 'Portland' && (
            <circle
              cx={t.x}
              cy={t.y}
              r="6"
              fill="none"
              stroke="var(--color-accent, #0A74D6)"
              strokeOpacity="0.5"
              className="motion-safe:animate-ping origin-center"
              style={{ transformBox: 'fill-box' }}
            />
          )}
          {LABELS.has(t.name) && (
            <text
              x={t.x + 6}
              y={t.y + 3}
              className="fill-ink-secondary"
              style={{ fontSize: 9, fontWeight: 600 }}
            >
              {t.name}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
