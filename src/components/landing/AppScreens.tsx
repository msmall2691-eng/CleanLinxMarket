import type { ReactNode } from 'react';
import { CalendarDays, Check, MessageCircle, ShieldCheck } from 'lucide-react';

/**
 * Small, static pictures of LINX screens for the public pages.
 * Every screen is sample data, so each one carries a "Sample" tag and
 * sample people only appear as initials.
 */

export type AppScreenKey =
  | 'find'
  | 'ready'
  | 'report'
  | 'backup'
  | 'sync'
  | 'ask'
  | 'jobs'
  | 'sched'
  | 'pay'
  | 'verify';

type Tone = 'ok' | 'live' | 'warn' | 'mute';

const TONE_CLASS: Record<Tone, string> = {
  ok: 'bg-success-soft text-success',
  live: 'bg-accent-soft text-accent',
  warn: 'bg-warning-soft text-warning',
  mute: 'bg-surface-muted text-ink-muted',
};

function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-bold ${TONE_CLASS[tone]}`}>
      {children}
    </span>
  );
}

function Bar({ title, tag = 'Sample' }: { title: string; tag?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 pb-1">
      <span className="font-display text-[15px] font-extrabold tracking-tight text-ink">{title}</span>
      <span className="rounded-full border border-line bg-surface-solid px-2 py-0.5 text-[10px] text-ink-muted">
        {tag}
      </span>
    </div>
  );
}

function Row({ children, slim = false }: { children: ReactNode; slim?: boolean }) {
  return (
    <div
      className={`flex items-center gap-2.5 rounded-2xl border border-line bg-surface-solid ${
        slim ? 'px-2.5 py-2 text-[12.5px]' : 'p-2.5'
      }`}
    >
      {children}
    </div>
  );
}

function Initials({ text, verified = false }: { text: string; verified?: boolean }) {
  return (
    <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">
      {text}
      {verified && (
        <span className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full bg-surface-solid">
          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
        </span>
      )}
    </span>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl bg-accent-soft px-2 py-2 text-center text-[11.5px] text-ink-secondary">{children}</p>
  );
}

/** A soft drawn house, used wherever a job has no photo of its own. */
export function HouseTile({ variant = 0, className = '' }: { variant?: number; className?: string }) {
  const skies = [
    'from-sky-200 via-sky-400 to-teal-200',
    'from-teal-100 via-teal-300 to-sky-200',
    'from-amber-100 via-stone-300 to-sky-200',
  ];
  return (
    <span
      aria-hidden="true"
      className={`relative block overflow-hidden rounded-xl bg-gradient-to-br ${skies[variant % skies.length]} ${className}`}
    >
      <span
        className="absolute inset-x-[18%] bottom-0 h-[58%] bg-white/60"
        style={{ clipPath: 'polygon(0 45%, 50% 0, 100% 45%, 100% 100%, 0 100%)' }}
      />
    </span>
  );
}

function FindScreen() {
  const rows = [
    ['S.M.', '4.9', 'Biddeford', 170],
    ['J.R.', '5.0', 'Saco', 180],
    ['A.L.', '4.8', 'Wells', 165],
  ] as const;
  return (
    <>
      <Bar title="Cleaners near you" />
      {rows.map(([who, rating, town, price], i) => (
        <Row key={who}>
          <Initials text={who.replace(/\./g, '')} verified />
          <div className="min-w-0 flex-1">
            <b className="block text-[13px] text-ink">Cleaner {who}</b>
            <small className="text-[11px] text-ink-muted">
              ★ {rating} · {town}
            </small>
          </div>
          <div className="flex flex-col items-end gap-0.5 text-right">
            <b className="text-[13.5px] text-ink">${price}</b>
            {i === 0 ? (
              <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold text-white">Book</span>
            ) : (
              <small className="text-[11px] text-ink-muted">per clean</small>
            )}
          </div>
        </Row>
      ))}
    </>
  );
}

function ReadyScreen() {
  const rows: [string, string, Tone][] = [
    ['Harbor Loft', 'Ready', 'ok'],
    ['Pine Street Cottage', 'Done in 40 min', 'live'],
    ['Beach Road Suite', 'Needs a clean', 'warn'],
  ];
  return (
    <>
      <Bar title="Ready board" />
      <div className="grid grid-cols-3 gap-1.5">
        {[
          ['2', 'Ready'],
          ['1', 'Cleaning'],
          ['1', 'Up next'],
        ].map(([n, label]) => (
          <div key={label} className="rounded-xl border border-line bg-surface-solid p-1.5 text-center">
            <b className="block font-display text-lg text-ink">{n}</b>
            <small className="text-[10.5px] text-ink-muted">{label}</small>
          </div>
        ))}
      </div>
      {rows.map(([name, status, tone]) => (
        <Row key={name} slim>
          <b className="min-w-0 flex-1 truncate text-ink">{name}</b>
          <Chip tone={tone}>{status}</Chip>
        </Row>
      ))}
    </>
  );
}

function ReportScreen() {
  return (
    <>
      <Bar title="Clean report" />
      <div className="grid grid-cols-3 gap-1.5">
        {[0, 1, 2].map((v) => (
          <HouseTile key={v} variant={v} className="aspect-square" />
        ))}
      </div>
      {['Kitchen', 'Bathroom', 'Bedrooms'].map((room) => (
        <Row key={room} slim>
          <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
          <span className="flex-1 text-ink">{room}</span>
        </Row>
      ))}
      <Row slim>
        <Chip tone="warn">Low</Chip>
        <span className="flex-1 text-ink">Paper towels</span>
      </Row>
    </>
  );
}

function BackupScreen() {
  const rows: [string, string, string, Tone][] = [
    ['JR', 'Cleaner J.R.', 'Declined', 'mute'],
    ['AL', 'Cleaner A.L.', 'Asked next', 'live'],
    ['SM', 'Cleaner S.M.', 'Then this one', 'mute'],
  ];
  return (
    <>
      <Bar title="Backup cleaners" />
      {rows.map(([init, name, note, tone], i) => (
        <Row key={init}>
          <Initials text={init} />
          <div className="min-w-0 flex-1">
            <b className={`block text-[13px] text-ink ${i === 0 ? 'line-through opacity-60' : ''}`}>{name}</b>
            <small className="text-[11px] text-ink-muted">{note}</small>
          </div>
          <Chip tone={tone}>{i === 0 ? 'Passed' : i === 1 ? 'Waiting' : 'Queued'}</Chip>
        </Row>
      ))}
    </>
  );
}

function SyncScreen() {
  return (
    <>
      <Bar title="Calendar sync" tag="Airbnb · VRBO" />
      {[
        ['Guest out 10', 'Clean 10:30 to 1:30', 'Next in 4'],
        ['Guest out 11', 'Clean 11:30 to 2', 'Next in 3'],
      ].map(([out, clean, next]) => (
        <div key={out} className="flex gap-1 text-center text-[10px] font-semibold">
          <span className="flex-1 rounded-lg bg-surface-muted px-1 py-2.5 text-ink-secondary">{out}</span>
          <span className="flex-[1.4] rounded-lg bg-accent px-1 py-2.5 text-white">{clean}</span>
          <span className="flex-1 rounded-lg bg-success-soft px-1 py-2.5 text-success">{next}</span>
        </div>
      ))}
      <Note>Every checkout gets a clean, on its own.</Note>
    </>
  );
}

function AskScreen() {
  return (
    <>
      <Bar title="Ask LINX" />
      <p className="max-w-[82%] self-end rounded-2xl rounded-br-md bg-accent px-3 py-2 text-[12.5px] text-white">
        When is Harbor Loft ready?
      </p>
      <p className="max-w-[86%] self-start rounded-2xl rounded-bl-md border border-line bg-surface-solid px-3 py-2 text-[12.5px] text-ink">
        Ready by 1:30. The cleaner is on 2 of 3 rooms.
      </p>
      <p className="max-w-[82%] self-end rounded-2xl rounded-br-md bg-accent px-3 py-2 text-[12.5px] text-white">
        Anything running low?
      </p>
      <p className="max-w-[86%] self-start rounded-2xl rounded-bl-md border border-line bg-surface-solid px-3 py-2 text-[12.5px] text-ink">
        Towels and dish soap, from today's report.
      </p>
      <div className="mt-auto flex items-center gap-2 rounded-full border border-line bg-surface-solid px-3 py-2 text-xs text-ink-muted">
        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
        Ask about any rental
      </div>
    </>
  );
}

function JobsScreen() {
  const rows = [
    ['Harbor Loft', 'Sat 10:30 · Kennebunk', 152],
    ['Pine Street Cottage', 'Sun 11:00 · Wells', 138],
    ['Beach Road Suite', 'Mon 9:00 · Ogunquit', 164],
  ] as const;
  return (
    <>
      <Bar title="Job board" />
      {rows.map(([name, when, pay], i) => (
        <Row key={name}>
          <HouseTile variant={i} className="h-11 w-14 shrink-0" />
          <div className="min-w-0 flex-1">
            <b className="block truncate text-[13px] text-ink">{name}</b>
            <small className="text-[11px] text-ink-muted">{when}</small>
          </div>
          <div className="flex flex-col items-end gap-0.5 text-right">
            <b className="text-[13.5px] text-ink">${pay}</b>
            {i === 0 ? (
              <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold text-white">Claim</span>
            ) : (
              <small className="text-[11px] text-ink-muted">take-home</small>
            )}
          </div>
        </Row>
      ))}
      <Note>3 open near you</Note>
    </>
  );
}

function SchedScreen() {
  const rows: [string, string, string, string, Tone][] = [
    ['Fri', 'Maple House', '10:00 · York', 'Today', 'live'],
    ['Sat', 'Harbor Loft', '10:30 · Kennebunk', 'Claimed', 'ok'],
    ['Tue', 'Dune Cottage', '11:00 · Wells', 'Claimed', 'ok'],
  ];
  return (
    <>
      <Bar title="My schedule" />
      {rows.map(([day, name, when, status, tone]) => (
        <Row key={name}>
          <span className="grid h-6 min-w-[30px] place-items-center rounded-lg bg-accent px-1.5 text-[11px] font-bold text-white">
            {day}
          </span>
          <div className="min-w-0 flex-1">
            <b className="block truncate text-[13px] text-ink">{name}</b>
            <small className="text-[11px] text-ink-muted">{when}</small>
          </div>
          <Chip tone={tone}>{status}</Chip>
        </Row>
      ))}
      <Note>
        <CalendarDays className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />
        Next guest in at 4 PM Friday
      </Note>
    </>
  );
}

function PayScreen() {
  return (
    <>
      <Bar title="Payouts" tag="Stripe" />
      <div className="rounded-2xl border border-line bg-surface-solid p-3 text-center">
        <small className="text-[11px] text-ink-muted">Paid this week</small>
        <b className="block font-display text-3xl tracking-tight text-ink">$454</b>
      </div>
      {[
        ['Harbor Loft', 152],
        ['Pine Street Cottage', 138],
        ['Beach Road Suite', 164],
      ].map(([name, pay]) => (
        <Row key={name} slim>
          <span className="flex-1 text-ink">{name}</span>
          <b className="text-ink">${pay}</b>
        </Row>
      ))}
    </>
  );
}

function VerifyScreen() {
  return (
    <>
      <Bar title="Verification" tag="ID check" />
      <div className="rounded-2xl border border-line bg-surface-solid p-3 text-center space-y-1">
        <span className="inline-grid place-items-center w-10 h-10 rounded-full bg-success-soft text-success text-lg">✓</span>
        <b className="block text-sm text-ink">Identity verified</b>
        <small className="text-[11px] text-ink-muted">Government ID confirmed</small>
      </div>
      {[
        ['Photo ID', 'Approved'],
        ['Background', 'Clear'],
        ['Trust badge', 'Active'],
      ].map(([label, status]) => (
        <Row key={label} slim>
          <span className="flex-1 text-ink">{label}</span>
          <Chip tone="ok">{status}</Chip>
        </Row>
      ))}
    </>
  );
}

const SCREENS: Record<AppScreenKey, () => ReactNode> = {
  find: FindScreen,
  ready: ReadyScreen,
  report: ReportScreen,
  backup: BackupScreen,
  sync: SyncScreen,
  ask: AskScreen,
  jobs: JobsScreen,
  sched: SchedScreen,
  pay: PayScreen,
  verify: VerifyScreen,
};

/** The inside of one screen: a short column of sample rows. */
export function AppScreen({ screen, className = '' }: { screen: AppScreenKey; className?: string }) {
  const Body = SCREENS[screen];
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <Body />
    </div>
  );
}

/** A light phone frame around a screen, for the For hosts and For cleaners pages. */
export function PhoneFrame({ screen, floating = false }: { screen: AppScreenKey; floating?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`linx-phone relative w-[260px] max-w-full rounded-[42px] p-2.5 ${floating ? 'linx-float' : ''}`}
    >
      <div className="absolute left-1/2 top-[18px] z-10 h-5 w-[76px] -translate-x-1/2 rounded-full bg-[#0F1720]" />
      <div className="linx-phone-screen min-h-[470px] rounded-[33px] px-3.5 pb-4 pt-12">
        <AppScreen screen={screen} />
      </div>
    </div>
  );
}
