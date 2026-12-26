import { PHOTOS } from '../../data/assets';
import { useRef, useEffect, useState, type RefObject } from 'react';
import {
  House,
  BriefcaseBusiness,
  ArrowRight,
  CalendarSync,
  Mail,
  UsersRound,
  Activity,
} from 'lucide-react';
import { useStaggerReveal } from '../../hooks/useScrollReveal';
import { apiFetchJson } from '../../lib/apiClient';
import { rememberPreview, previewSize } from '../../lib/postPreview';
import { getTodayIsoDateInTimezone } from '../../lib/timezone';
import { useMarket } from '../MarketGuide';

type Event = { town: string; minutes: number };
function Ticker() {
  const [events, setEvents] = useState<Event[]>();
  const [failed, fail] = useState(false);
  const [paused, pause] = useState(false);
  useEffect(() => {
    let live = true;
    async function update() {
      if (document.hidden) return;
      try {
        const data = await apiFetchJson<{ recent: Event[] }>('/api/public/activity', {
          requireAuth: false,
          maxRetries: 0,
        });
        if (live) {
          setEvents(data.recent);
          fail(false);
        }
      } catch {
        if (live) fail(true);
      }
    }
    void update();
    const id = setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    return () => {
      live = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  if (failed || !events?.length) return null;
  const items = events.map((e, i) => (
    <span key={i} className="pr-10">
      Cleaning posted in <strong>{e.town}</strong> ·{' '}
      {e.minutes < 1
        ? 'just now'
        : e.minutes < 60
          ? e.minutes + ' min ago'
          : Math.floor(e.minutes / 60) + ' hr ago'}
    </span>
  ));
  return (
    <div
      className="flex gap-3 items-center border-y border-line py-4 text-sm"
      aria-label="Recent marketplace activity"
    >
      <Activity className="text-accent shrink-0" size={19} />
      <strong className="hidden sm:block shrink-0">New England</strong>
      {items.length === 1 ? (
        <div>{items}</div>
      ) : (
        <>
          <div className="min-w-0 overflow-hidden">
            <div
              className="pulse-track flex w-max whitespace-nowrap"
              style={{ animationPlayState: paused ? 'paused' : 'running' }}
            >
              <div>{items}</div>
              <div aria-hidden>{items}</div>
            </div>
          </div>
          <button
            className="motion-reduce:hidden text-accent font-semibold ml-auto"
            onClick={() => pause(!paused)}
          >
            {paused ? 'Play' : 'Pause'}
          </button>
        </>
      )}
    </div>
  );
}

export function PostGateway({
  host,
  cleaner,
  sync,
  cta,
  signedIn,
  cleanerAccount,
}: {
  cleanerAccount: boolean;
  host: (rental: boolean) => void;
  cleaner: () => void;
  sync: () => void;
  cta: RefObject<HTMLDivElement | null>;
  signedIn: boolean;
}) {
  const [zip, setZip] = useState('');
  const [date, setDate] = useState('');
  const [beds, setBeds] = useState(2);
  const [baths, setBaths] = useState(1);
  const [rental, choose] = useState(false);
  const g = useMarket(
    zip,
    '',
    beds,
    baths,
    previewSize(beds),
    rental ? 'turnover' : 'standard',
    true,
  );
  const [posting, setPosting] = useState(false);
  const ownerButton = useRef<HTMLButtonElement>(null);
  const formTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (posting) {
      formTitle.current?.focus({ preventScroll: true });
      if (formTitle.current && formTitle.current.getBoundingClientRect().top < 80)
        formTitle.current.scrollIntoView({ block: 'start' });
    }
  }, [posting]);
  const count = g.area?.open;
  const snapshots = useStaggerReveal(3);
  const field =
    'block mt-1 rounded-xl p-3 text-base bg-white/10 border border-white/20 w-full min-w-0 text-white focus:border-teal-200';
  return (
    <section id="top" className="relative scroll-mt-20 px-4 sm:px-8 max-w-6xl mx-auto">
      <div className="grid lg:grid-cols-2 gap-4 lg:gap-10 items-center py-4 sm:py-10">
        <div
          className={
            'market-scene relative overflow-hidden rounded-3xl isolate text-white ' +
            (posting ? 'hidden lg:flex' : 'flex')
          }
        >
          <img
            {...PHOTOS.heroCottage}
            alt=""
            fetchPriority="high"
            sizes="(min-width: 1024px) 540px, 100vw"
            className="absolute inset-0 h-full w-full object-cover -z-20"
          />
          <div className="mt-auto p-5 sm:p-9">
            <p className="text-teal-100 font-semibold uppercase text-xs tracking-widest">
              New England · LINX
            </p>
            <h1 className="my-2 sm:my-4 font-display text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-none">
              {cleanerAccount ? 'Cleaning jobs' : 'Local cleaners'}{' '}
              <span className="text-teal-200">near you.</span>
            </h1>
            <p className="text-sm sm:text-lg max-w-md text-white">
              {cleanerAccount
                ? 'Find work that fits your hours and rates.'
                : 'Post a home or rental cleaning. Compare offers and choose your cleaner.'}
            </p>
          </div>
        </div>
        <div ref={cta} className="w-full min-w-0 max-w-lg mx-auto">
          {!posting || cleanerAccount ? (
            <div className="space-y-3 market-choices">
              {!cleanerAccount && (
                <button
                  ref={ownerButton}
                  onClick={() => (signedIn ? host(false) : setPosting(true))}
                  className="post-glass text-white w-full rounded-3xl flex items-center gap-4 text-left p-5 sm:p-7"
                >
                  <House className="shrink-0 text-teal-200" size={26} />
                  <span className="flex-1">
                    <strong className="block text-lg">I need a cleaner</strong>
                    <span className="text-sm text-sky-100">
                      {signedIn
                        ? 'Post a job for a saved property'
                        : 'Get a free estimate and post a job'}
                    </span>
                  </span>
                  <ArrowRight className="shrink-0" size={20} />
                </button>
              )}
              {(!signedIn || cleanerAccount) && (
                <button
                  onClick={cleaner}
                  className="soft-card w-full rounded-3xl flex items-center gap-4 text-left p-5 sm:p-7"
                >
                  <BriefcaseBusiness className="shrink-0 text-accent" size={26} />
                  <span className="flex-1">
                    <strong className="block text-lg">
                      {cleanerAccount ? 'View my jobs' : 'I’m a cleaner'}
                    </strong>
                    <span className="text-sm text-ink-secondary">
                      Find cleaning jobs in my area
                    </span>
                  </span>
                  <ArrowRight className="shrink-0" size={20} />
                </button>
              )}
              {!cleanerAccount && (
                <button
                  className="flex gap-2 items-center text-sm font-semibold justify-center w-full py-3"
                  onClick={sync}
                >
                  <CalendarSync size={18} />
                  Airbnb host? Sync your calendar →
                </button>
              )}
            </div>
          ) : (
            <form
              className="post-glass text-white rounded-3xl p-4 sm:p-7 space-y-3 sm:space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                rememberPreview({ zip, date, beds, baths, rental });
                host(rental);
              }}
            >
              <div className="flex justify-between items-center">
                <h2
                  ref={formTitle}
                  tabIndex={-1}
                  className="text-xl font-semibold outline-none scroll-mt-28"
                >
                  Estimate your cleaning
                </h2>
                <button
                  type="button"
                  className="text-sm text-teal-200 py-2"
                  onClick={() => {
                    setPosting(false);
                    requestAnimationFrame(() => ownerButton.current?.focus());
                  }}
                >
                  ← Back
                </button>
              </div>
              <div className="grid grid-cols-2 rounded-2xl bg-black/20 p-1 text-sm font-semibold">
                {['Home clean', 'Airbnb turnover'].map((label, i) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={rental === !!i}
                    onClick={() => choose(!!i)}
                    className="py-2.5 rounded-xl aria-pressed:bg-white aria-pressed:text-slate-950"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-3 text-sm">
                <label>
                  ZIP code
                  <input
                    className={field}
                    autoComplete="postal-code"
                    inputMode="numeric"
                    required
                    pattern="[0-9]{5}"
                    placeholder="Enter ZIP"
                    value={zip}
                    onChange={(e) => setZip(e.target.value.replace(/\D/g, '').slice(0, 5))}
                  />
                </label>
                <label>
                  Cleaning date
                  <input
                    type="date"
                    required
                    className={field}
                    min={getTodayIsoDateInTimezone(new Date(), 'America/New_York')}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                {['Bedrooms', 'Bathrooms'].map((label, i) => (
                  <label key={label}>
                    {label}
                    <select
                      className={field}
                      value={i ? baths : beds}
                      onChange={(e) => (i ? setBaths : setBeds)(+e.target.value)}
                    >
                      {Array.from({ length: i ? 6 : 8 }, (_, j) => (
                        <option className="bg-slate-900" key={j}>
                          {j + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <div aria-live="polite" className="border-t border-white/20 pt-3 space-y-1 text-sm">
                {zip.length !== 5 ? (
                  'Enter your 5-digit ZIP to see a price estimate.'
                ) : !g.area ? (
                  'Checking local rates…'
                ) : (
                  <>
                    <p className="flex flex-wrap justify-between items-center gap-1">
                      Estimated price{' '}
                      <strong className="text-xl text-teal-200 tabular-nums">
                        ${g.low} – ${g.high}
                      </strong>
                    </p>
                    <p className="text-sm text-sky-100">
                      {g.area.hourly
                        ? 'Based on cleaner rates in ' + g.area.town
                        : 'Based on home size. Local rates unavailable.'}
                    </p>
                    <details className="text-sm text-sky-100">
                      <summary className="cursor-pointer py-2">How we estimated this</summary>
                      <p>
                        About {previewSize(beds)} sq ft · {g.duration} for one cleaner
                      </p>
                      {g.area.hourly && <p>{g.source}</p>}
                      {count != null && (
                        <p className="flex items-center gap-2 mt-2">
                          <span
                            className="pulse-ring"
                            aria-hidden
                            style={{
                              background:
                                'conic-gradient(#65f5db ' +
                                Math.min(100, count * 10) +
                                '%, #ffffff26 0)',
                            }}
                          />
                          {g.area.town} · {count}
                          {g.area.capped ? '+' : ''} open {count === 1 ? 'job' : 'jobs'}
                        </p>
                      )}
                    </details>
                  </>
                )}
              </div>
              <button className="flex justify-center items-center gap-2 w-full rounded-xl bg-teal-200 text-slate-950 py-3 font-bold hover:bg-teal-100">
                Sign up to post your job <ArrowRight size={18} />
              </button>
              <p className="text-center text-xs text-sky-100">
                You’ll confirm the details before your job goes live.
              </p>
            </form>
          )}
        </div>
      </div>
      {!posting && <Ticker />}
      <div hidden={posting} ref={snapshots.ref} className="grid sm:grid-cols-3 gap-4 py-8">
        {(
          [
            [CalendarSync, 'iCal sync', 'Turn Airbnb and Vrbo checkouts into cleaning jobs.'],
            [UsersRound, 'Cleaner match', 'Compare verified profiles, rates and availability.'],
            [Mail, 'Direct connect', 'Send a private request by email and coordinate in chat.'],
          ] as const
        ).map(([Icon, title, copy], i) => (
          <article
            key={title}
            className={
              'soft-card rounded-3xl p-6 reveal-base ' +
              (snapshots.isVisible ? 'reveal-visible' : '')
            }
            style={{ transitionDelay: snapshots.delays[i] + 'ms' }}
          >
            <Icon className="text-accent mb-4" size={23} />
            <h3 className="font-semibold text-lg">{title}</h3>
            <p className="mt-1 text-sm text-ink-secondary">{copy}</p>
            {!i && (
              <button className="mt-3 text-accent text-sm font-semibold" onClick={sync}>
                Connect calendar →
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
