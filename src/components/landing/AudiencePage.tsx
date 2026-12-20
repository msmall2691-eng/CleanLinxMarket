import { useState, type ComponentType } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  ClipboardCheck,
  Clock,
  DollarSign,
  Home,
  LayoutGrid,
  MapPin,
  MessageCircle,
  Search,
  Shield,
  Sparkles,
  Users,
  Wallet,
  Calculator,
} from 'lucide-react';
import { PhoneFrame, type AppScreenKey } from './AppScreens';
import { FIELD_LIMITS } from '../../types/linx';

export type AudiencePageKind = 'hosts' | 'cleaners';

interface Feature {
  key: AppScreenKey;
  icon: ComponentType<{ className?: string }>;
  chip: string;
  title: string;
  tags: string[];
}

const HOST_FEATURES: Feature[] = [
  { key: 'find', icon: Search, chip: 'Find cleaners', title: 'Find a cleaner nearby.', tags: ['ID-checked', 'Ratings', 'Book in a tap'] },
  { key: 'ready', icon: LayoutGrid, chip: 'Ready board', title: 'Every job, at a glance.', tags: ['Ready', 'Cleaning', 'Up next'] },
  { key: 'report', icon: ClipboardCheck, chip: 'Report card', title: 'Proof of every clean.', tags: ['Photos', 'Rooms', 'Running low'] },
  { key: 'backup', icon: Users, chip: 'Backups', title: 'Never left without a cleaner.', tags: ['Declines pass on', 'Automatic', 'Door codes after hire'] },
  { key: 'sync', icon: CalendarDays, chip: 'Calendar sync', title: 'Checkouts book the clean.', tags: ['Airbnb', 'VRBO', 'iCal'] },
  { key: 'ask', icon: MessageCircle, chip: 'Quick ask', title: 'Just ask.', tags: ['Ready times', 'Supplies', 'Any job'] },
];

const CLEANER_FEATURES: Feature[] = [
  { key: 'jobs', icon: Home, chip: 'Job board', title: 'Open jobs, first thing you see.', tags: ['House photo', 'Take-home pay', 'Claim in a tap'] },
  { key: 'verify', icon: Shield, chip: 'Verified profile', title: 'Verify once, work anywhere.', tags: ['Government ID', 'One-time check', 'Trust badge'] },
  { key: 'ask', icon: MessageCircle, chip: 'Messaging', title: 'Coordinate with one tap.', tags: ['Ready times', 'Door codes', 'Quick prompts'] },
  { key: 'sched', icon: CalendarDays, chip: 'My schedule', title: 'Your week, lined up.', tags: ['Times', 'Towns', 'Next guest in'] },
  { key: 'report', icon: ClipboardCheck, chip: 'Clean report', title: 'Show your work.', tags: ['Room photos', 'Before & after', 'Build your rep'] },
  { key: 'pay', icon: Wallet, chip: 'Payouts', title: 'Paid through Stripe.', tags: ['Direct deposit', 'No invoices'] },
];

type HostCleanType = 'turnover' | 'home';

interface AudiencePageProps {
  kind: AudiencePageKind;
  startLabel: string;
  onStart: () => void;
  onOpenOther: () => void;
}

/** The For hosts and For cleaners pages: one short section per feature. */
export function AudiencePage({ kind, startLabel, onStart, onOpenOther }: AudiencePageProps) {
  const isHosts = kind === 'hosts';
  const features = isHosts ? HOST_FEATURES : CLEANER_FEATURES;
  const StartIcon = isHosts ? Search : Sparkles;
  const [hostCleanType, setHostCleanType] = useState<HostCleanType>('turnover');
  const cleanerKeepPct = 100 - FIELD_LIMITS.flatCleanerFeePct;
  const [cleanRate, setCleanRate] = useState(150);
  const [jobsPerWeek, setJobsPerWeek] = useState(5);
  const weeklyGross = cleanRate * jobsPerWeek;
  const weeklyTakeHome = Math.round(weeklyGross * (cleanerKeepPct / 100));
  const monthlyTakeHome = weeklyTakeHome * 4;

  return (
    <>
      <section className="max-w-[1160px] mx-auto px-6 pt-10 pb-6 text-center">
        <h1 className="linx-hero-title text-[clamp(2.6rem,6vw,4.5rem)] leading-[0.98] font-extrabold text-ink">
          {isHosts ? (
            <>
              For hosts and <span className="linx-grad-text">homeowners.</span>
            </>
          ) : (
            <>
              For <span className="linx-grad-text">cleaners.</span>
            </>
          )}
        </h1>
        <p className="mx-auto mt-4 max-w-[30rem] text-base sm:text-lg text-ink-secondary">
          {isHosts
            ? 'Book a cleaner for your rental turnover or your home — manage every job from your phone.'
            : 'Open jobs come first. Claim one, see the house, get paid in the app.'}
        </p>
        <button
          type="button"
          onClick={onStart}
          className="mt-6 inline-flex items-center gap-2.5 px-6 py-3.5 text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full linx-cta-glow active:scale-[0.98] transition-all cursor-pointer"
        >
          <StartIcon className="w-4 h-4" aria-hidden="true" />
          {startLabel}
        </button>
      </section>

      {/* Hosts: Turnover vs Home clean selector */}
      {isHosts && (
        <section className="max-w-[860px] mx-auto px-6 pb-8">
          <div className="rounded-3xl bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 p-6 sm:p-8">
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-display text-lg font-extrabold text-ink">What kind of clean?</h2>
              <div className="inline-flex rounded-full bg-surface-muted p-0.5 text-xs font-semibold">
                {([['turnover', 'Turnover'], ['home', 'Home clean']] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setHostCleanType(value)}
                    aria-pressed={hostCleanType === value}
                    className={`px-4 py-1.5 rounded-full transition-colors cursor-pointer ${
                      hostCleanType === value ? 'bg-surface-solid text-ink shadow-2xs' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {hostCleanType === 'turnover' ? (
              <div className="space-y-4">
                <p className="text-sm text-ink-secondary">Guest checking out? A turnover clean gets the place ready for the next arrival.</p>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    'Airbnb & VRBO calendar sync',
                    '$0 booking fees with subscription',
                    `$${FIELD_LIMITS.strMonthlyFeePerProperty}/property/month`,
                    'Backup cleaner queue included',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2 text-sm text-ink-secondary">
                      <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-ink-secondary">Need a one-time or recurring home clean? No subscription needed.</p>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    `$${FIELD_LIMITS.residentialPerJobFee} flat fee per booking`,
                    `Or $${FIELD_LIMITS.residentialHomePassMonthly}/month Home Pass — unlimited`,
                    'Same ID-verified cleaners',
                    'No calendar sync needed',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2 text-sm text-ink-secondary">
                      <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Cleaners: Claim-to-payout loop */}
      {!isHosts && (
        <section className="max-w-[860px] mx-auto px-6 pb-8">
          <div className="rounded-3xl bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 p-6 sm:p-8">
            <h2 className="font-display text-lg font-extrabold text-ink mb-6">From claim to payout</h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 relative">
              <div className="hidden sm:block absolute top-6 left-[12.5%] right-[12.5%] h-px bg-line-strong" aria-hidden="true" />
              {[
                { icon: MapPin, num: 1, title: 'Browse', detail: 'Filter jobs by distance — see the take-home pay upfront.' },
                { icon: Shield, num: 2, title: 'Verify', detail: 'Upload your government ID once. It stays approved for every job.' },
                { icon: Clock, num: 3, title: 'Clean', detail: 'Door code unlocks after hire. Mark done when finished.' },
                { icon: DollarSign, num: 4, title: 'Get paid', detail: `Keep ${cleanerKeepPct}% — Stripe pays out within 2 business days.` },
              ].map((step) => (
                <div key={step.num} className="relative text-center space-y-2">
                  <span className="relative z-10 inline-grid place-items-center w-10 h-10 rounded-full bg-accent text-white text-sm font-bold shadow-md">
                    {step.num}
                  </span>
                  <b className="block font-display text-base font-extrabold text-ink">{step.title}</b>
                  <p className="text-xs text-ink-secondary leading-snug max-w-[200px] mx-auto">{step.detail}</p>
                </div>
              ))}
            </div>
            <div className="mt-6 pt-5 border-t border-line-soft grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div className="flex items-start gap-2 text-ink-secondary">
                <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                <span>Free to join — no lead fees</span>
              </div>
              <div className="flex items-start gap-2 text-ink-secondary">
                <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                <span>Cancellation protection — no-shows are covered</span>
              </div>
              <div className="flex items-start gap-2 text-ink-secondary">
                <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                <span>All tips are yours — 100%</span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Cleaners: Earnings calculator */}
      {!isHosts && (
        <section className="max-w-[860px] mx-auto px-6 pb-8">
          <div className="rounded-3xl bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 p-6 sm:p-8">
            <div className="flex items-center gap-3 mb-6">
              <Calculator className="w-5 h-5 text-accent" aria-hidden="true" />
              <h2 className="font-display text-lg font-extrabold text-ink">See what you'd earn</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="space-y-4">
                <label className="block">
                  <span className="text-sm font-semibold text-ink">Average clean rate</span>
                  <div className="mt-1 flex items-center gap-3">
                    <span className="text-sm text-ink-muted">$100</span>
                    <input
                      type="range"
                      min={100}
                      max={500}
                      step={10}
                      value={cleanRate}
                      onChange={(e) => setCleanRate(Number(e.target.value))}
                      className="flex-1 accent-accent"
                    />
                    <span className="text-sm text-ink-muted">$500</span>
                  </div>
                  <span className="block mt-1 text-center text-2xl font-display font-extrabold text-ink">${cleanRate}</span>
                </label>
                <label className="block">
                  <span className="text-sm font-semibold text-ink">Jobs per week</span>
                  <div className="mt-1 flex items-center gap-3">
                    <span className="text-sm text-ink-muted">1</span>
                    <input
                      type="range"
                      min={1}
                      max={20}
                      step={1}
                      value={jobsPerWeek}
                      onChange={(e) => setJobsPerWeek(Number(e.target.value))}
                      className="flex-1 accent-accent"
                    />
                    <span className="text-sm text-ink-muted">20</span>
                  </div>
                  <span className="block mt-1 text-center text-2xl font-display font-extrabold text-ink">{jobsPerWeek}</span>
                </label>
              </div>
              <div className="flex flex-col items-center justify-center rounded-2xl bg-surface-muted p-6 text-center">
                <small className="text-xs text-ink-muted uppercase tracking-wide">Your take-home</small>
                <b className="block mt-2 font-display text-4xl tracking-tight text-ink">${weeklyTakeHome.toLocaleString()}</b>
                <span className="text-sm text-ink-secondary">per week</span>
                <div className="mt-3 pt-3 border-t border-line-soft w-full">
                  <b className="font-display text-2xl text-ink">${monthlyTakeHome.toLocaleString()}</b>
                  <span className="text-sm text-ink-secondary"> / month</span>
                </div>
                <p className="mt-3 text-xs text-ink-muted">You keep {cleanerKeepPct}% — LINX takes just {FIELD_LIMITS.flatCleanerFeePct}%</p>
              </div>
            </div>
          </div>
        </section>
      )}

      <nav
        aria-label={isHosts ? 'Host features' : 'Cleaner features'}
        className="sticky top-14 z-20 border-y border-line-soft bg-glass backdrop-blur-2xl"
      >
        <div className="max-w-[960px] mx-auto flex gap-2 overflow-x-auto px-6 py-2 sm:justify-center [scrollbar-width:none]">
          {features.map((f) => (
            <a
              key={f.key}
              href={`#${f.key}`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface-solid/80 px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
            >
              <f.icon className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              {f.chip}
            </a>
          ))}
        </div>
      </nav>

      <div className="max-w-[960px] mx-auto px-6">
        {features.map((f, i) => (
          <section
            key={f.key}
            id={f.key}
            aria-labelledby={`${f.key}-title`}
            className="grid grid-cols-1 items-center gap-6 py-10 text-center sm:py-12 md:grid-cols-[1fr_auto] md:gap-10 md:text-left scroll-mt-32"
          >
            <div className={i % 2 === 1 ? 'md:order-2' : ''}>
              <span className="mb-4 inline-grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent">
                <f.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2
                id={`${f.key}-title`}
                className="font-display text-[clamp(1.8rem,4vw,2.8rem)] font-extrabold leading-none tracking-tight text-ink"
              >
                {f.title}
              </h2>
              <ul className="mt-5 flex flex-wrap justify-center gap-2 md:justify-start">
                {f.tags.map((tag) => (
                  <li
                    key={tag}
                    className="rounded-full border border-line bg-surface-solid px-3 py-1.5 text-xs font-semibold text-ink-secondary"
                  >
                    {tag}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex justify-center md:w-[260px] shrink-0">
              <PhoneFrame screen={f.key} floating />
            </div>
          </section>
        ))}
      </div>

      <section aria-labelledby={`${kind}-cta-title`} className="flex flex-col items-center gap-4 px-6 pt-8 pb-6 text-center">
        <h2 id={`${kind}-cta-title`} className="font-display text-[clamp(1.6rem,3.6vw,2.4rem)] font-extrabold tracking-tight text-ink">
          {isHosts ? 'Cleaning instead?' : 'Need a cleaner instead?'}
        </h2>
        <a
          href={isHosts ? '/cleaners' : '/hosts'}
          onClick={(e) => {
            e.preventDefault();
            onOpenOther();
          }}
          className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold text-ink bg-surface-solid hover:bg-surface-subtle border border-line rounded-full shadow-2xs transition-colors"
        >
          {isHosts ? 'See it for cleaners' : 'See it for hosts'}
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </a>
      </section>
    </>
  );
}
