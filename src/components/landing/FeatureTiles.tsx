import { useEffect, useState, type ReactNode } from 'react';
import { useStaggerReveal } from '../../hooks/useScrollReveal';
import { Check, Search } from 'lucide-react';
import { FIELD_LIMITS } from '../../types/linx';
import {
  CalendarSyncIcon,
  DirectChatIcon,
  TownPinIcon,
} from './LinxIcons';
import { SouthernMaineGlowMap, SOUTHERN_MAINE_TOWNS } from './SouthernMaineGlowMap';

/**
 * The home page bento grid: small, static previews of what the app does,
 * one short line each. Sample data only. Hosts see the Ready board, Clean
 * report card, Backup cleaners and calendar sync; cleaners see their pay,
 * My day route and direct connections. Both see the Quick ask bar and the map.
 */
type Role = 'host' | 'cleaner';

const KEEP_PCT = 100 - FIELD_LIMITS.flatCleanerFeePct;

function Tile({
  className = '',
  title,
  line,
  children,
}: {
  className?: string;
  title: string;
  line: string;
  children?: ReactNode;
}) {
  return (
    <div className={`reveal-base soft-card soft-card-hover rounded-3xl p-4 sm:p-5 flex flex-col gap-3 ${className}`}>
      <div className="space-y-0.5">
        <h3 className="font-display text-base sm:text-lg font-semibold text-ink leading-snug">{title}</h3>
        <p className="text-sm text-ink-secondary leading-snug">{line}</p>
      </div>
      {children}
    </div>
  );
}

const chip = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap';

// Ticks the "Cleaning" row forward so the board feels live. Holds still under reduced motion.
function useLiveProgress() {
  const [pct, setPct] = useState(62);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setPct((p) => (p >= 96 ? 38 : p + 2)), 900);
    return () => window.clearInterval(id);
  }, []);
  return pct;
}

function ReadyBoardPreview() {
  const pct = useLiveProgress();
  const minsLeft = Math.max(5, Math.round(((100 - pct) / 100) * 180 / 5) * 5);
  const rows = [
    { name: 'Harbor Loft', state: 'Ready', ready: true, bar: 100 },
    { name: 'Pine Street Cottage', state: `Done in ${minsLeft} min`, ready: false, bar: pct },
    { name: 'Beach Road Suite', state: 'Needs a clean', ready: false, bar: 0 },
  ];
  return (
    <div aria-hidden="true" className="mt-auto space-y-2">
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          ['1', 'Ready'],
          ['1', 'Cleaning'],
          ['1', 'Up next'],
        ].map(([n, label]) => (
          <div key={label} className="rounded-2xl bg-surface-subtle/70 py-2">
            <p className="font-display text-xl font-semibold text-ink tabular-nums">{n}</p>
            <p className="text-xs text-ink-muted">{label}</p>
          </div>
        ))}
      </div>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.name} className="rounded-2xl border border-line-soft bg-surface-solid/70 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink truncate">{r.name}</span>
              <span className={`${chip} tabular-nums ${r.ready ? 'bg-accent text-white' : 'bg-surface-subtle text-ink-secondary'}`}>
                {r.ready && <Check className="w-3 h-3" />}
                {r.state}
              </span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-surface-subtle overflow-hidden">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-700 ease-out motion-reduce:transition-none"
                style={{ width: `${r.bar}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PayPreview() {
  return (
    <div aria-hidden="true" className="mt-auto flex items-end gap-3">
      <span className="linx-hero-title text-6xl sm:text-7xl leading-none font-extrabold text-ink">
        {KEEP_PCT}%
      </span>
      <span className="pb-1.5 text-sm font-semibold text-ink-secondary leading-snug">
        of each job is yours,
        <br />
        plus all tips
      </span>
    </div>
  );
}

function ReportPreview() {
  return (
    <ul aria-hidden="true" className="mt-auto space-y-1.5 text-xs text-ink-secondary">
      {['Kitchen', 'Bathroom', 'Bedrooms'].map((room) => (
        <li key={room} className="flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 text-accent" />
          {room}
        </li>
      ))}
      <li className={`${chip} bg-surface-subtle text-ink-secondary`}>Running low: paper towels</li>
    </ul>
  );
}

function BackupPreview() {
  return (
    <div aria-hidden="true" className="mt-auto space-y-1.5 text-xs">
      <p className="flex items-center justify-between gap-2 text-ink-muted">
        <span className="line-through">Jess R.</span>
        <span>Declined</span>
      </p>
      <p className="flex items-center justify-between gap-2 font-semibold text-ink">
        <span>Ana L.</span>
        <span className={`${chip} bg-accent-soft text-accent`}>Asked next</span>
      </p>
    </div>
  );
}

function TurnoverPreview() {
  return (
    <div aria-hidden="true" className="mt-auto">
      <div className="flex h-8 rounded-xl overflow-hidden text-xs font-semibold">
        <span className="flex-[2] bg-surface-subtle text-ink-muted flex items-center px-2">Guest out 10 AM</span>
        <span className="flex-[3] bg-accent text-white flex items-center justify-center">Clean 10:30 to 1:30</span>
        <span className="flex-[2] bg-accent-soft text-accent flex items-center justify-end px-2">Next in 4 PM</span>
      </div>
    </div>
  );
}

function RoutePreview() {
  const stops = [
    { time: '9:00', place: 'Saco', pay: '$117' },
    { time: '11:30', place: 'Kennebunk', pay: '$153' },
    { time: '2:15', place: 'Wells', pay: '$149' },
  ];
  return (
    <ol aria-hidden="true" className="mt-auto grid grid-cols-3 gap-2">
      {stops.map((s, i) => (
        <li key={s.place} className="rounded-2xl border border-line-soft bg-surface-solid/70 px-2.5 py-2">
          <p className="text-xs font-semibold text-accent">Stop {i + 1} · {s.time}</p>
          <p className="text-sm font-semibold text-ink truncate">{s.place}</p>
          <p className="text-xs text-ink-muted">{s.pay}</p>
        </li>
      ))}
    </ol>
  );
}

function QuickAskPreview() {
  return (
    <div aria-hidden="true" className="mt-auto flex items-center gap-2 rounded-2xl border border-line bg-surface-solid px-3 py-2.5">
      <Search className="w-4 h-4 text-ink-muted shrink-0" />
      <span className="text-sm text-ink-muted truncate">Book a turnover for Saturday</span>
      <kbd className="ml-auto rounded-md border border-line bg-surface-subtle px-1.5 py-0.5 text-xs font-semibold text-ink-secondary">Ctrl K</kbd>
    </div>
  );
}

export function FeatureTiles({ role }: { role: Role }) {
  const isHost = role === 'host';
  const reveal = useStaggerReveal(1, 0);
  return (
    <div
      ref={reveal.ref}
      key={role}
      className={`feature-tiles grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 ${reveal.isVisible ? 'is-shown' : ''}`}
    >
      {isHost ? (
        <Tile className="col-span-2 lg:row-span-2" title="Ready board" line="Every rental's state at a glance, with a finish time during a clean.">
          <ReadyBoardPreview />
        </Tile>
      ) : (
        <Tile className="col-span-2 lg:row-span-2" title="Fair, clear pay" line={`A flat ${FIELD_LIMITS.flatCleanerFeePct}% fee and nothing from tips. See your payout before you claim.`}>
          <PayPreview />
        </Tile>
      )}

      {isHost ? (
        <>
          <Tile title="Clean report card" line="Rooms done and what's running low.">
            <ReportPreview />
          </Tile>
          <Tile title="Backup cleaners" line="A declined job goes to the next cleaner.">
            <BackupPreview />
          </Tile>
          <Tile className="col-span-2" title="Calendar sync" line="Airbnb, VRBO and iCal checkouts line up with a clean.">
            <TurnoverPreview />
          </Tile>
        </>
      ) : (
        <>
          <Tile title="Direct connections" line="Message hosts and keep repeat clients.">
            <DirectChatIcon aria-hidden="true" className="mt-auto w-8 h-8 text-accent" />
          </Tile>
          <Tile title="Your hours" line="Pick your towns and weekly hours.">
            <CalendarSyncIcon aria-hidden="true" className="mt-auto w-8 h-8 text-accent" />
          </Tile>
          <Tile className="col-span-2" title="My day route" line="Today's stops in order, with drive time and pay.">
            <RoutePreview />
          </Tile>
        </>
      )}

      <Tile className="col-span-2" title="Quick ask bar" line="Press Ctrl or Cmd + K to jump anywhere or start a booking.">
        <QuickAskPreview />
      </Tile>
      <div className="reveal-base col-span-2 soft-card soft-card-hover rounded-3xl p-4 sm:p-5 flex items-center gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="font-display text-base sm:text-lg font-semibold text-ink leading-snug">
            Local across southern Maine
          </h3>
          <p className="text-sm text-ink-secondary leading-snug">
            {SOUTHERN_MAINE_TOWNS.length} towns from Kittery to Bath, and more across New England.
          </p>
          <p className="inline-flex items-center gap-1.5 pt-1 text-xs font-semibold text-accent">
            <TownPinIcon className="w-4 h-4" aria-hidden="true" />
            {isHost ? 'Find cleaners by town' : 'Find jobs by town'}
          </p>
        </div>
        <SouthernMaineGlowMap className="w-[34%] max-w-[110px] shrink-0" />
      </div>
    </div>
  );
}
