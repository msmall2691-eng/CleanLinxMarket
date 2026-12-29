import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, CalendarSync, House, Mail, UsersRound, Wallet } from 'lucide-react';
import { apiFetchJson } from '../../lib/apiClient';
import { FIELD_LIMITS } from '../../types/linx';
import type { WorkspacePersona } from '../WorkspaceShell';
import type { Start } from './PostGateway';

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

const {
  flatCleanerFeePct: fee,
  residentialPerJobFee: booking,
  residentialHomePassMonthly: pass,
  strMonthlyFeePerProperty: sync,
} = FIELD_LIMITS;

interface AudienceProps {
  path: WorkspacePersona | null;
  start: Start;
}

export function AudiencePage({ path, start }: AudienceProps) {
  const cleaner = path === 'cleaner';
  const steps = cleaner
    ? ([
        [
          UsersRound,
          'Set up once',
          'Save your service area, availability and rates. Verify your ID before applying.',
        ],
        [
          CalendarSync,
          'Choose a job',
          'Check take-home pay and dates. Apply for work that fits your schedule.',
        ],
        [
          Wallet,
          'Get paid',
          'Stay in touch in job chat and receive payment through your connected Stripe account.',
        ],
      ] as const)
    : ([
        [
          House,
          'Post a job',
          'Save your property once. Set the date, cleaning details and price for local cleaners.',
        ],
        [
          UsersRound,
          'Choose a cleaner',
          'Compare offers from ID-verified cleaners, or invite your own cleaner by email.',
        ],
        [
          Mail,
          'Stay in touch',
          'Coordinate in job chat, track your cleaning schedule and pay through Stripe.',
        ],
      ] as const);
  return (
    <section id="how" className="linx-section" tabIndex={-1}>
      <Ticker />
      <div className="linx-section-heading">
        <h2>How it works</h2>
        <Link to="/pricing">
          View pricing <ArrowRight size={16} aria-hidden />
        </Link>
      </div>
      <ol className="linx-steps">
        {steps.map(([Icon, title, description]) => (
          <li key={title}>
            <Icon size={20} aria-hidden />
            <h3>{title}</h3>
            <p>{description}</p>
          </li>
        ))}
      </ol>
      {cleaner ? (
        <Earnings />
      ) : (
        <div className="linx-calendar">
          <CalendarSync aria-hidden />
          <div>
            <h3>Turn checkouts into cleaning jobs</h3>
            <p>Sync your Airbnb or Vrbo iCal feed for ${sync} per property each month.</p>
          </div>
          <button onClick={() => start('str_host', true)}>
            Set up iCal <ArrowRight size={16} aria-hidden />
          </button>
        </div>
      )}
    </section>
  );
}

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function Earnings() {
  const [rate, setRate] = useState(150);
  const [jobs, setJobs] = useState(5);
  const netCents = rate * (100 - fee);
  return (
    <div className="linx-earnings">
      <div>
        <h3>Estimate your earnings</h3>
        <label>
          Job price <b>{usd.format(rate)}</b>
          <input
            type="range"
            value={rate}
            aria-valuetext={usd.format(rate)}
            min={30}
            max={500}
            step={5}
            onChange={(e) => setRate(Number(e.target.value))}
          />
        </label>
        <label>
          Jobs per week <b>{jobs}</b>
          <input
            type="range"
            value={jobs}
            min={1}
            max={20}
            onChange={(e) => setJobs(Number(e.target.value))}
          />
        </label>
      </div>
      <output>
        <span>After the {fee}% fee</span>
        <strong>{usd.format((netCents * jobs) / 100)} per week</strong>
        <span>
          {usd.format(netCents / 100)} per job · {usd.format((netCents * jobs * 4) / 100)} in four
          weeks
        </span>
      </output>
    </div>
  );
}

export function Pricing({ account, start }: { account: WorkspacePersona | null; start: Start }) {
  const cleaner = account === 'cleaner';
  return (
    <div className="linx-prices">
      <h1 tabIndex={-1}>Pricing</h1>
      <p>Owners and cleaners agree on a job price. These are the CleanLinx fees.</p>
      <div className="linx-plans">
        {(
          [
            [
              House,
              'Pay per booking',
              'One-time home cleans or turnovers.',
              '$' + booking,
              'per booking',
            ],
            [House, 'Home Pass', 'No booking fees with a monthly plan.', '$' + pass, 'per month'],
            [
              CalendarSync,
              'Rental sync',
              'Airbnb and Vrbo iCal sync with no booking fees.',
              '$' + sync,
              'per property per month',
            ],
            [
              Wallet,
              'Cleaners',
              'Keep ' + (100 - fee) + '% of the job price and all your tips.',
              fee + '%',
              'per paid job',
            ],
          ] as const
        ).map(([Icon, name, description, price, period]) => (
          <article key={name}>
            <Icon aria-hidden size={20} />
            <div>
              <h2>{name}</h2>
              <p>{description}</p>
            </div>
            <div>
              <strong>{price}</strong>
              <small>{period}</small>
            </div>
          </article>
        ))}
      </div>
      <div className="linx-price-links">
        {account ? (
          <button className="linx-primary" onClick={() => start(account)}>
            {cleaner ? 'Find jobs' : 'Post a job'}
          </button>
        ) : (
          <>
            <Link className="linx-primary" to="/hosts">
              Get an estimate
            </Link>
            <Link to="/cleaners">Find jobs</Link>
          </>
        )}
        {!cleaner && (
          <button onClick={() => start('str_host', true)}>
            Set up iCal <ArrowRight size={16} aria-hidden />
          </button>
        )}
      </div>
      <Earnings />
    </div>
  );
}
