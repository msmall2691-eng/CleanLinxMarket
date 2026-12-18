import { useEffect, useRef } from 'react';

type HouseState = 'ready' | 'cleaning' | 'open';

interface SampleHouse {
  name: string;
  state: HouseState;
  left: number;
  top: number;
}

// Sample rentals on a tilted glass map. The one open job glows and pulses.
const HOUSES: SampleHouse[] = [
  { name: 'Harbor Loft', state: 'ready', left: 85, top: 75 },
  { name: 'Pine Street', state: 'open', left: 295, top: 215 },
  { name: 'Beach Road', state: 'cleaning', left: 525, top: 105 },
  { name: 'Maple House', state: 'ready', left: 585, top: 315 },
];

const STATUS: Record<HouseState, { label: string; className: string }> = {
  ready: { label: 'Ready', className: 'bg-success-soft text-success' },
  cleaning: { label: 'Cleaning', className: 'bg-warning-soft text-warning' },
  open: { label: 'Needs a cleaner', className: 'bg-accent-soft text-accent' },
};

/**
 * The one showcase on the home page: a 3D glass map of sample rentals where an
 * open job lights up. It tilts a little with the pointer, unless the visitor
 * asked for reduced motion.
 */
export function JobMapShowcase() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scene = sceneRef.current;
    const plane = planeRef.current;
    if (!scene || !plane) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const onMove = (e: PointerEvent) => {
      const r = scene.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      plane.style.transform = `rotateX(${58 - y * 8}deg) rotateZ(${-32 + x * 10}deg)`;
    };
    const onLeave = () => {
      plane.style.transform = '';
    };
    scene.addEventListener('pointermove', onMove);
    scene.addEventListener('pointerleave', onLeave);
    return () => {
      scene.removeEventListener('pointermove', onMove);
      scene.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <section aria-labelledby="showcase-title" className="max-w-[1160px] mx-auto px-6 pt-6 text-center">
      <h2
        id="showcase-title"
        className="font-display text-[clamp(1.9rem,4vw,2.9rem)] font-extrabold leading-[1.05] tracking-tight text-ink"
      >
        Open jobs light up. <span className="linx-grad-text">Cleaners claim them.</span>
      </h2>

      <div
        ref={sceneRef}
        className="linx-map-scene"
        role="img"
        aria-label="Sample map of four rentals. Pine Street glows because it needs a cleaner. Harbor Loft and Maple House are ready, and Beach Road is being cleaned."
      >
        <div className="linx-map-fit">
          <div ref={planeRef} className="linx-map-plane">
            {HOUSES.map((house) => (
              <div
                key={house.name}
                className={`linx-map-house ${house.state === 'open' ? 'is-open' : ''}`}
                style={{ left: house.left, top: house.top }}
              >
                {house.state === 'open' && (
                  <>
                    <b className="linx-map-ring" />
                    <b className="linx-map-ring linx-map-ring-late" />
                  </>
                )}
                <i className="linx-map-top" />
                <i className="linx-map-front" />
                <i className="linx-map-side" />
                <div className="linx-map-tag">
                  <b>{house.name}</b>
                  <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${STATUS[house.state].className}`}>
                    {STATUS[house.state].label}
                  </span>
                  {house.state === 'open' && (
                    <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold text-white">Claim</span>
                  )}
                </div>
              </div>
            ))}
            <em className="linx-map-sample">Sample</em>
          </div>
        </div>
      </div>
    </section>
  );
}
