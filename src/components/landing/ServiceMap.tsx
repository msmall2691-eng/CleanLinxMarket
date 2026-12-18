import { NEW_ENGLAND_LOCATIONS } from '../../types/linx';
import { NE_MAP_VIEWBOX, NE_STATE_PATHS, NE_TOWN_POINTS } from './newEnglandMapData';

/** Towns that get a visible label, with which side the label sits on. */
const LABELS: Record<string, { side: 'left' | 'right' | 'top'; text?: string }> = {
  'Bar Harbor, ME': { side: 'right', text: 'Bar Harbor' },
  'Bangor, ME': { side: 'right', text: 'Bangor' },
  'Portland, ME': { side: 'right', text: 'Portland' },
  'Portsmouth, NH': { side: 'right', text: 'Portsmouth' },
  'Burlington, VT': { side: 'top', text: 'Burlington' },
  'Boston, MA': { side: 'right', text: 'Boston' },
  'Chatham, MA': { side: 'top', text: 'Cape Cod' },
  'Providence, RI': { side: 'top', text: 'Providence' },
  'New Haven, CT': { side: 'top', text: 'New Haven' },
};

/** Where each state's short name sits, in map units. */
const STATE_LABELS: Record<string, [number, number]> = {
  ME: [300, 150],
  NH: [156, 196],
  VT: [78, 312],
  MA: [112, 368],
  CT: [74, 422],
};

const PULSE = new Set(['Portland, ME', 'Boston, MA', 'Burlington, VT']);

export function ServiceMap({ className = '' }: { className?: string }) {
  const towns = NEW_ENGLAND_LOCATIONS.filter((t) => NE_TOWN_POINTS[t]);

  return (
    <figure className={`service-map ${className}`}>
      <svg
        viewBox={NE_MAP_VIEWBOX}
        role="img"
        aria-labelledby="service-map-title"
        className="w-full h-auto"
      >
        <title id="service-map-title">
          {`Map of New England with the ${towns.length} towns on LINX marked`}
        </title>
        <g>
          {NE_STATE_PATHS.map((s) => (
            <path key={s.abbr} d={s.d} className="service-map-state">
              <title>{s.name}</title>
            </path>
          ))}
        </g>
        <g aria-hidden="true">
          {Object.entries(STATE_LABELS).map(([abbr, [x, y]]) => (
            <text key={abbr} x={x} y={y} className="service-map-state-label" textAnchor="middle">
              {abbr}
            </text>
          ))}
        </g>
        <g>
          {towns.map((town) => {
            const [x, y] = NE_TOWN_POINTS[town];
            return (
              <g key={town}>
                {PULSE.has(town) && <circle cx={x} cy={y} r={4} className="service-map-pulse" />}
                <circle cx={x} cy={y} r={3.6} className="service-map-dot">
                  <title>{town}</title>
                </circle>
              </g>
            );
          })}
        </g>
        <g aria-hidden="true">
          {Object.entries(LABELS).map(([town, { side, text }]) => {
            const pt = NE_TOWN_POINTS[town];
            if (!pt) return null;
            const [x, y] = pt;
            const dx = side === 'left' ? -7 : side === 'right' ? 7 : 0;
            const dy = side === 'top' ? -8 : 3.5;
            const anchor = side === 'left' ? 'end' : side === 'right' ? 'start' : 'middle';
            return (
              <text key={town} x={x + dx} y={y + dy} textAnchor={anchor} className="service-map-label">
                {text ?? town.split(',')[0]}
              </text>
            );
          })}
        </g>
      </svg>
      <figcaption className="sr-only">
        Towns on LINX: {towns.join('; ')}.
      </figcaption>
    </figure>
  );
}
