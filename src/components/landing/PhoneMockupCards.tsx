import { useEffect, useState } from 'react';
import { AppScreen } from './AppScreens';
import type { AppScreenKey } from './AppScreens';

const WORKFLOWS: { label: string; who: string; screens: AppScreenKey[]; interval: number }[] = [
  { label: 'Host view', who: 'Hosts', screens: ['ready', 'sync', 'report'], interval: 3800 },
  { label: 'Find & book', who: 'Cleaners', screens: ['jobs', 'find', 'backup'], interval: 4200 },
  { label: 'Work & earn', who: 'Cleaners', screens: ['sched', 'pay', 'ask'], interval: 4600 },
];

function PhoneCard({ screens, interval, label, who }: (typeof WORKFLOWS)[number]) {
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (paused || prefersReducedMotion) return;
    const t = setTimeout(() => setIdx((i) => (i + 1) % screens.length), interval);
    return () => clearTimeout(t);
  }, [idx, paused, prefersReducedMotion, screens.length, interval]);

  return (
    <div
      className="flex flex-col items-center gap-3"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      aria-label={`${label} — ${who}`}
    >
      <div className="linx-phone relative w-[220px] sm:w-[240px] rounded-[36px] p-2 shadow-[0_30px_60px_-24px_rgba(15,23,32,0.35)]">
        <div className="absolute left-1/2 top-[14px] z-10 h-4 w-[60px] -translate-x-1/2 rounded-full bg-[#0F1720]" aria-hidden="true" />
        <div className="linx-phone-screen min-h-[380px] sm:min-h-[400px] rounded-[28px] px-3 pb-3 pt-10 overflow-hidden relative">
          {screens.map((screen, i) => (
            <div
              key={screen}
              className={`transition-opacity duration-500 motion-reduce:transition-none ${
                i === idx ? 'opacity-100' : 'opacity-0 pointer-events-none absolute inset-0 px-3 pb-3 pt-10'
              }`}
              aria-hidden={i !== idx}
            >
              <div className="pointer-events-none select-none">
                <AppScreen screen={screen} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="text-center">
        <span className="block text-sm font-bold text-ink">{label}</span>
        <span className="text-xs text-ink-muted">{who}</span>
      </div>
      <div className="flex gap-1" role="tablist" aria-label={`${label} screens`}>
        {screens.map((_, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={i === idx}
            aria-label={`Screen ${i + 1}`}
            onClick={() => setIdx(i)}
            className={`h-1.5 rounded-full transition-all cursor-pointer ${
              i === idx ? 'w-4 bg-accent' : 'w-1.5 bg-line-strong'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

export function PhoneMockupCards() {
  return (
    <section aria-label="App demos" className="max-w-[1100px] mx-auto px-6 py-12">
      <div className="text-center mb-10">
        <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-ink">
          See it in action
        </h2>
        <p className="mt-2 text-base text-ink-secondary max-w-md mx-auto">
          Real app screens — what hosts and cleaners see after signing in.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-6 sm:gap-10">
        {WORKFLOWS.map((w) => (
          <PhoneCard key={w.label} {...w} />
        ))}
      </div>
    </section>
  );
}
