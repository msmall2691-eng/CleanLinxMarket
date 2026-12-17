import { useEffect, useRef, useState } from 'react';

/**
 * One turnover day, drawn as a timeline: the Airbnb guest checks out, the clean
 * fills the gap, and the next guest checks in. The numbers come from the app's
 * calculateTurnoverWindow for a 2 bd / 1 ba home with a 10:00 AM checkout and a
 * 4:00 PM check-in: a 10:30 AM – 3:30 PM window (30 minute buffer) and a 3h clean.
 */
const DAY_START = 8 * 60; // 8 AM
const DAY_END = 18 * 60; // 6 PM
const pct = (minutes: number) => ((minutes - DAY_START) / (DAY_END - DAY_START)) * 100;

const CHECKOUT = 10 * 60;
const WINDOW_START = 10 * 60 + 30;
const WINDOW_END = 15 * 60 + 30;
const CLEAN_END = 13 * 60 + 30;
const CHECKIN = 16 * 60;

const HOURS = [8, 10, 12, 14, 16, 18];
const hourLabel = (h: number) => `${h > 12 ? h - 12 : h} ${h >= 12 ? 'PM' : 'AM'}`;

export function TurnoverTimeline() {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const rect = node.getBoundingClientRect();
    const alreadyInView = rect.top < window.innerHeight && rect.bottom > 0;
    if (typeof IntersectionObserver === 'undefined' || reduceMotion || alreadyInView) {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: 0, rootMargin: '0px 0px -15% 0px' },
    );
    io.observe(node);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`turnover-timeline ${shown ? 'is-shown' : ''}`}
      role="img"
      aria-label="Saturday at Ocean View Cottage: the Airbnb guest checks out at 10:00 AM, Sarah's booked clean runs 10:30 AM to 1:30 PM inside a 10:30 AM to 3:30 PM window, and the next guest checks in at 4:00 PM."
    >
      <div aria-hidden="true">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink truncate">Ocean View Cottage</p>
            <p className="text-xs text-ink-muted">Kennebunkport, ME · Saturday</p>
          </div>
          <span className="shrink-0 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 text-[11px] font-semibold">
            Same-day turnover
          </span>
        </div>
        <div className="relative h-5 text-[11px] text-ink-muted">
          {HOURS.map((h) => (
            <span
              key={h}
              className="absolute -translate-x-1/2 whitespace-nowrap first:translate-x-0 last:-translate-x-full"
              style={{ left: `${pct(h * 60)}%` }}
            >
              {hourLabel(h)}
            </span>
          ))}
        </div>

        <div className="relative mt-1 rounded-2xl border border-line-soft bg-surface-subtle/70 py-4">
          {HOURS.map((h) => (
            <span
              key={h}
              className="absolute top-0 bottom-0 w-px bg-line-soft"
              style={{ left: `${pct(h * 60)}%` }}
            />
          ))}

          {/* Guest staying, out at 10 */}
          <div className="relative h-10">
            <div
              className="tt-bar tt-guest absolute inset-y-0 left-0 rounded-r-xl rounded-l-none"
              style={{ width: `${pct(CHECKOUT)}%` }}
            />
            <span
              className="absolute inset-y-0 flex items-center text-[11px] sm:text-xs font-semibold text-ink pl-2 whitespace-nowrap"
              style={{ left: `${pct(CHECKOUT)}%` }}
            >
              Guest out 10:00 AM
            </span>
          </div>

          {/* Clean window with the booked clean inside it */}
          <div className="relative h-12 mt-2.5">
            <div
              className="tt-window absolute inset-y-0 rounded-xl"
              style={{ left: `${pct(WINDOW_START)}%`, width: `${pct(WINDOW_END) - pct(WINDOW_START)}%` }}
            />
            <div
              className="tt-bar tt-clean absolute inset-y-1 rounded-lg flex items-center gap-1.5 px-1.5 overflow-hidden"
              style={{ left: `${pct(WINDOW_START)}%`, width: `${pct(CLEAN_END) - pct(WINDOW_START)}%` }}
            >
              <span className="w-6 h-6 rounded-full bg-white/25 text-[10px] font-bold flex items-center justify-center shrink-0">
                SM
              </span>
              <span className="text-[11px] sm:text-xs font-semibold whitespace-nowrap">Sarah<span className="hidden sm:inline"> · booked</span></span>
            </div>
          </div>

          {/* Next guest in at 4 */}
          <div className="relative h-10 mt-2.5">
            <span
              className="absolute inset-y-0 flex items-center justify-end text-[11px] sm:text-xs font-semibold text-ink pr-2 whitespace-nowrap"
              style={{ right: `${100 - pct(CHECKIN)}%` }}
            >
              Next guest 4:00 PM
            </span>
            <div
              className="tt-bar tt-guest absolute inset-y-0 right-0 rounded-l-xl rounded-r-none"
              style={{ left: `${pct(CHECKIN)}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
