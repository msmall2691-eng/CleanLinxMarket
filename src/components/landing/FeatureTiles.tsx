import type { ReactNode } from 'react';
import { Check, Search } from 'lucide-react';
import { FIELD_LIMITS, NEW_ENGLAND_LOCATIONS } from '../../types/linx';
import {
  CalendarSyncIcon,
  DirectChatIcon,
  TownPinIcon,
} from './LinxIcons';
import { ServiceMap } from './ServiceMap';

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
    <div className={`soft-card soft-card-hover rounded-3xl p-4 sm:p-5 flex flex-col gap-3 ${className}`}>
      <div className="space-y-0.5">
        <h3 className="font-display text-base sm:text-lg font-semibold text-ink leading-snug">{title}</h3>
        <p className="text-sm text-ink-secondary leading-snug">{line}</p>
      </div>
      {children}
    </div>
  );
}

const chip = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap';

function ReadyBoardPreview() {
  const rows = [
    { name: 'Harbor Loft', state: 'Ready', tone: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400', bar: 100 },
    { name: 'Pine Street Cottage', state: 'Cleaning', tone: 'bg-accent-soft text-accent', bar: 60 },
    { name: 'Beach Road Suite', state: 'Needs a clean', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', bar: 0 },
  ];
  return (
    <ul aria-hidden="true" className="mt-auto space-y-2">
      {rows.map((r) => (
        <li key={r.name} className="rounded-2xl border border-line-soft bg-surface-solid/70 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-ink truncate">{r.name}</span>
            <span className={`${chip} ${r.tone}`}>{r.state}</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-surface-subtle overflow-hidden">
            <div className="h-full rounded-full bg-[linear-gradient(90deg,var(--linx-accent),#14B8A6)]" style={{ width: `${r.bar}%` }} />
          </div>
        </li>
      ))}
    </ul>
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
          <Check className="w-3.5 h-3.5 text-emerald-600" />
          {room}
        </li>
      ))}
      <li className={`${chip} bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300`}>Running low: paper towels</li>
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
        <span className={`${chip} bg-emerald-500/12 text-emerald-700 dark:text-emerald-400`}>Asked next</span>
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
        <span className="flex-[2] bg-[#DDF5F0] dark:bg-[#14B8A6]/15 text-[#0B7A69] dark:text-[#5EEAD4] flex items-center justify-end px-2">Next in 4 PM</span>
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
  return (
    <div key={role} className="audience-swap grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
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
      <div className="col-span-2 soft-card soft-card-hover rounded-3xl p-4 sm:p-5 flex items-center gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="font-display text-base sm:text-lg font-semibold text-ink leading-snug">
            {NEW_ENGLAND_LOCATIONS.length} towns across New England
          </h3>
          <p className="text-sm text-ink-secondary leading-snug">
            {isHost ? 'Find cleaners by town and distance.' : 'Find jobs by town and distance.'}
          </p>
          <p className="inline-flex items-center gap-1.5 pt-1 text-xs font-semibold text-accent">
            <TownPinIcon className="w-4 h-4" aria-hidden="true" />
            Bar Harbor to Westport
          </p>
        </div>
        <ServiceMap className="w-[36%] max-w-[120px] shrink-0" />
      </div>
    </div>
  );
}
