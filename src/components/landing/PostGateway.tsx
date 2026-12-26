import { useEffect, useState, type RefObject } from 'react';
import { ArrowRight, CalendarSync, Mail, UsersRound, Activity } from 'lucide-react';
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
  const items = events?.map((e, i) => (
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
      {failed ? (
        'Activity temporarily unavailable'
      ) : !items ? (
        'Checking activity…'
      ) : !items.length ? (
        'No new open jobs reported in the last 24 hours.'
      ) : items.length === 1 ? (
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
  const count = g.area?.open;
  const snapshots = useStaggerReveal(3);
  const field =
    'block mt-1 rounded-xl p-3 text-base bg-white/10 border border-white/20 w-full min-w-0 text-white focus:border-teal-200';
  return (
    <section id="top" className="relative scroll-mt-20 px-4 sm:px-8 max-w-6xl mx-auto">
      <div className="grid lg:grid-cols-2 gap-6 lg:gap-14 items-center pt-4 pb-5 sm:py-14 lg:py-20">
        <div className="text-center lg:text-left">
          <p className="text-accent font-bold uppercase text-xs tracking-widest">
            New England cleaning marketplace
          </p>
          <h1 className="my-3 sm:my-6 font-display text-3xl sm:text-6xl lg:text-7xl font-bold tracking-tight leading-none">
            Post a clean.
            <br />
            <span className="linx-grad-text">Find your pro.</span>
          </h1>
          <p className="text-ink-secondary text-sm sm:text-lg max-w-md mx-auto lg:mx-0">
            Check rates by ZIP. Aim to post in 60 seconds.
          </p>
          <div className="flex flex-wrap items-center justify-center lg:justify-start gap-x-3 sm:gap-x-6 gap-y-1 mt-1 sm:mt-7 font-semibold text-xs sm:text-sm">
            <button onClick={cleaner} className="text-accent py-2">
              Find cleaning jobs →
            </button>
            <button onClick={sync} className="py-2 flex items-center gap-2">
              <CalendarSync size={17} />
              Sync Airbnb iCal
            </button>
          </div>
        </div>
        <div ref={cta} className="w-full min-w-0 max-w-lg mx-auto">
          <form
            className="post-glass text-white rounded-3xl p-4 sm:p-7 space-y-3 sm:space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (cleanerAccount) {
                cleaner();
                return;
              }
              rememberPreview({ zip, date, beds, baths, rental });
              host(rental);
            }}
          >
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-semibold">Quick Post</h2>
              <span className="text-xs text-teal-200">Free estimate</span>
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
                  required={!cleanerAccount}
                  pattern="[0-9]{5}"
                  placeholder="04101"
                  value={zip}
                  onChange={(e) => setZip(e.target.value.replace(/\D/g, '').slice(0, 5))}
                />
              </label>
              <label>
                Cleaning date
                <input
                  type="date"
                  required={!cleanerAccount}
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
              <p className="flex flex-wrap justify-between items-center gap-1">
                Estimated market rate{' '}
                <strong className="text-xl text-teal-200 tabular-nums">
                  ${g.low} – ${g.high}
                </strong>
              </p>
              <p className="text-sky-100 text-xs">
                {g.source} · ~{previewSize(beds)} sq ft · {g.duration}
              </p>
              <div className="flex gap-3 items-center pt-2">
                <span
                  aria-hidden
                  className="pulse-ring"
                  title="Ring fills at ten open jobs"
                  style={{
                    background:
                      'conic-gradient(#65f5db ' +
                      (count == null ? 0 : Math.min(100, count * 10)) +
                      '%, #ffffff26 0)',
                  }}
                />
                <span>
                  <strong>MarketPulse</strong> ·{' '}
                  {count == null
                    ? 'Town demand by ZIP'
                    : g.area?.town +
                      ' · ' +
                      count +
                      (g.area?.capped ? '+' : '') +
                      ' open ' +
                      (count === 1 ? 'job' : 'jobs')}
                </span>
              </div>
            </div>
            <button className="flex justify-center items-center gap-2 w-full rounded-xl bg-teal-200 text-slate-950 py-3 font-bold hover:bg-teal-100">
              {cleanerAccount
                ? 'Open my lead feed'
                : signedIn
                  ? 'Review saved property'
                  : 'Continue to sign up'}{' '}
              <ArrowRight size={18} />
            </button>
            <p className="text-center text-xs text-sky-100">
              {cleanerAccount
                ? 'Use this estimate to compare jobs in your area.'
                : 'Review the price and property before publishing.'}
            </p>
          </form>
        </div>
      </div>
      <Ticker />
      <div ref={snapshots.ref} className="grid sm:grid-cols-3 gap-4 py-8">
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
