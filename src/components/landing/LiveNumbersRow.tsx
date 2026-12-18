import { useEffect, useState } from 'react';

interface PublicStats {
  turnoversDone: number | null;
  cleaners: number | null;
}

/**
 * One thin row of real LINX numbers. The server only sends a figure once it is
 * big enough to show, so this row stays hidden until then. Nothing here is
 * ever made up or filled in on the page.
 */
export function LiveNumbersRow() {
  const [stats, setStats] = useState<PublicStats | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/public/stats')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PublicStats | null) => {
        if (!cancelled && data) setStats(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const items = [
    stats?.turnoversDone ? { value: stats.turnoversDone, label: 'cleans finished on LINX' } : null,
    stats?.cleaners ? { value: stats.cleaners, label: 'ID-checked cleaners' } : null,
  ].filter((x): x is { value: number; label: string } => Boolean(x));

  if (items.length === 0) return null;

  return (
    <section aria-label="LINX in numbers" className="max-w-[1120px] mx-auto px-6 pb-6">
      <ul className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 rounded-full border border-line-soft bg-surface-solid/60 px-5 py-2.5 text-sm text-ink-secondary">
        {items.map((item) => (
          <li key={item.label} className="inline-flex items-baseline gap-1.5">
            <span className="font-display text-base font-semibold text-ink tabular-nums">
              {item.value.toLocaleString('en-US')}
            </span>
            {item.label}
          </li>
        ))}
      </ul>
    </section>
  );
}
