import type { ComponentType } from 'react';
import {
  ArrowRight,
  CalendarDays,
  ClipboardCheck,
  Home,
  LayoutGrid,
  MessageCircle,
  Search,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import { PhoneFrame, type AppScreenKey } from './AppScreens';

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
  { key: 'ready', icon: LayoutGrid, chip: 'Ready board', title: 'Every rental, at a glance.', tags: ['Ready', 'Cleaning', 'Up next'] },
  { key: 'report', icon: ClipboardCheck, chip: 'Report card', title: 'Proof of every clean.', tags: ['Photos', 'Rooms', 'Running low'] },
  { key: 'backup', icon: Users, chip: 'Backups', title: 'Never left without a cleaner.', tags: ['Declines pass on', 'Automatic'] },
  { key: 'sync', icon: CalendarDays, chip: 'Calendar sync', title: 'Checkouts book the clean.', tags: ['Airbnb', 'VRBO', 'iCal'] },
  { key: 'ask', icon: MessageCircle, chip: 'Quick ask', title: 'Just ask.', tags: ['Ready times', 'Supplies', 'Any rental'] },
];

const CLEANER_FEATURES: Feature[] = [
  { key: 'jobs', icon: Home, chip: 'Job board', title: 'Open jobs, first thing you see.', tags: ['House photo', 'Take-home pay', 'Claim in a tap'] },
  { key: 'sched', icon: CalendarDays, chip: 'My schedule', title: 'Your week, lined up.', tags: ['Times', 'Towns', 'Next guest in'] },
  { key: 'pay', icon: Wallet, chip: 'Payouts', title: 'Paid through Stripe.', tags: ['Direct deposit', 'No invoices'] },
];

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
            ? 'Book a cleaner and watch every rental from your phone.'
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

      <nav
        aria-label={isHosts ? 'Host features' : 'Cleaner features'}
        className="sticky top-14 z-20 border-y border-line-soft bg-glass backdrop-blur-2xl"
      >
        <div className="max-w-[1160px] mx-auto flex gap-2.5 overflow-x-auto px-6 py-3 sm:justify-center [scrollbar-width:none]">
          {features.map((f) => (
            <a
              key={f.key}
              href={`#${f.key}`}
              className="inline-flex shrink-0 items-center gap-2 rounded-full border border-line bg-surface-solid/80 px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
            >
              <f.icon className="h-4 w-4 text-accent" aria-hidden="true" />
              {f.chip}
            </a>
          ))}
        </div>
      </nav>

      <div className="max-w-[1060px] mx-auto px-6">
        {features.map((f, i) => (
          <section
            key={f.key}
            id={f.key}
            aria-labelledby={`${f.key}-title`}
            className="grid grid-cols-1 items-center gap-8 py-12 text-center sm:py-16 md:grid-cols-2 md:gap-12 md:text-left scroll-mt-32"
          >
            <div className={i % 2 === 1 ? 'md:order-2' : ''}>
              <span className="mb-4 inline-grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent">
                <f.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2
                id={`${f.key}-title`}
                className="font-display text-[clamp(2rem,4.4vw,3.2rem)] font-extrabold leading-none tracking-tight text-ink"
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
            <div className="flex justify-center">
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
