import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Bath,
  BedDouble,
  BriefcaseBusiness,
  CalendarDays,
  CalendarSync,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  House,
  MapPin,
  Plus,
  UsersRound,
  Wallet,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { ASSETS, PHOTOS } from '../../data/assets';
import { previewSize } from '../../lib/postPreview';
import { getTodayIsoDateInTimezone } from '../../lib/timezone';
import { cleanerTabPath } from '../../lib/workspaceRoutes';
import { FIELD_LIMITS } from '../../types/linx';
import { useMarket } from '../MarketGuide';
import type { WorkspaceLaunchAction, WorkspacePersona } from '../WorkspaceShell';
import { NearbyLook } from './NearbyLook';

import type { Estimate } from './publicRoutes';

export type Start = (role: WorkspacePersona, sync?: boolean) => void;

interface GatewayProps {
  account: WorkspacePersona | null;
  path: WorkspacePersona | null;
  name: string | null;
  open: (action?: WorkspaceLaunchAction) => void;
  start: Start;
  draft: Estimate;
  onDraft: (value: Estimate) => void;
  town: string;
  onTown: (value: string) => void;
  busy: boolean;
}

const photos = {
  home: PHOTOS.heroCottage,
  residential: PHOTOS.roomLiving,
  cleaner: PHOTOS.roomKitchen,
  str_host: { src: ASSETS.turnoverBedroom },
};

function Choice({
  icon: Icon,
  children,
  to,
  onClick,
}: {
  icon: typeof House;
  children: ReactNode;
  to?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className="linx-choice-icon">
        <Icon aria-hidden size={21} />
      </span>
      {children}
      <ArrowRight aria-hidden size={19} />
    </>
  );
  return to ? <Link to={to}>{content}</Link> : <button onClick={onClick}>{content}</button>;
}

function Welcome({ account, name, open }: Pick<GatewayProps, 'account' | 'name' | 'open'>) {
  if (!account) {
    return (
      <>
        <h1 tabIndex={-1}>
          Cleaning,
          <br />
          <span>connected.</span>
        </h1>
        <p>
          Book a clean for your home or rental.
          <br />
          Find local jobs that fit your schedule.
        </p>
        <nav aria-label="What would you like to do?" className="linx-choices">
          <Choice icon={House} to="/hosts">
            Clean my home
          </Choice>
          <Choice icon={CalendarSync} to="/hosts#rental">
            Plan a rental turnover
          </Choice>
          <Choice icon={BriefcaseBusiness} to="/cleaners">
            Find cleaning jobs
          </Choice>
        </nav>
      </>
    );
  }
  const cleaner = account === 'cleaner';
  const firstName = name?.trim().split(/\s+/)[0];
  return (
    <>
      <div className="linx-kicker">
        {cleaner ? 'Cleaner' : account === 'str_host' ? 'Rental host' : 'Property owner'}
      </div>
      <h1 tabIndex={-1}>
        Welcome back
        {firstName && firstName.length < 22 ? (
          <>
            , <span>{firstName}.</span>
          </>
        ) : (
          '.'
        )}
      </h1>
      <nav aria-label="Workspace shortcuts" className="linx-choices">
        {cleaner ? (
          <>
            <Choice icon={BriefcaseBusiness} onClick={() => open()}>
              Find cleaning jobs
            </Choice>
            <Choice icon={CalendarDays} to={cleanerTabPath('my_jobs')}>
              My schedule
            </Choice>
            <Choice icon={Wallet} onClick={() => open('ledger')}>
              Earnings
            </Choice>
          </>
        ) : (
          <>
            <Choice icon={Plus} onClick={() => open('post_job')}>
              Post a cleaning job
            </Choice>
            <Choice icon={ClipboardList} onClick={() => open()}>
              My jobs
            </Choice>
            {account === 'str_host' ? (
              <Choice icon={CalendarSync} onClick={() => open('ical_sync')}>
                Sync a rental calendar
              </Choice>
            ) : (
              <Choice icon={UsersRound} onClick={() => open('cleaners')}>
                Find a cleaner
              </Choice>
            )}
          </>
        )}
      </nav>
    </>
  );
}

function OwnerEstimate({
  draft,
  onDraft,
  path,
  start,
  busy,
}: Pick<GatewayProps, 'draft' | 'onDraft' | 'path' | 'start' | 'busy'>) {
  const rental = path === 'str_host';
  const { zip, beds, baths, date } = draft;
  const size = previewSize(beds);
  const market = useMarket(zip, '', beds, baths, size, rental ? 'turnover' : 'standard', true);
  const area = market.area;
  const minDate = getTodayIsoDateInTimezone();
  return (
    <>
      <div className="linx-kicker">{rental ? 'Vacation rentals' : 'Home cleaning'}</div>
      <h1 tabIndex={-1}>
        {rental ? (
          <>
            Ready for the
            <br />
            next check-in
          </>
        ) : (
          <>
            A cleaner home.
            <br />
            On your time
          </>
        )}
        <span>.</span>
      </h1>
      <p>
        {rental
          ? 'Plan one turnover or sync your Airbnb or Vrbo calendar for every checkout.'
          : 'Get a price estimate, then compare offers from local cleaners.'}
      </p>
      <form
        className="linx-estimate"
        onSubmit={(event) => {
          event.preventDefault();
          start(rental ? 'str_host' : 'residential');
        }}
      >
        <label>
          <MapPin aria-hidden />
          <span>
            ZIP code
            <input
              name="zip"
              required
              inputMode="numeric"
              autoComplete="postal-code"
              pattern="[0-9]{5}"
              placeholder="Enter ZIP"
              maxLength={5}
              value={zip}
              onChange={(e) =>
                onDraft({ ...draft, zip: e.target.value.replace(/\D/g, '').slice(0, 5) })
              }
            />
          </span>
        </label>
        <label>
          <CalendarDays aria-hidden />
          <span>
            {rental ? 'Checkout date' : 'Cleaning date'}
            <input
              name="date"
              type="date"
              min={minDate}
              required
              value={date}
              onChange={(e) => onDraft({ ...draft, date: e.target.value })}
            />
            <span className="linx-date-label" aria-hidden>
              {date
                ? new Date(date + 'T12:00:00').toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })
                : 'Pick a date'}
            </span>
          </span>
        </label>
        {(
          [
            ['beds', 'Bedrooms', BedDouble, 8],
            ['baths', 'Bathrooms', Bath, 6],
          ] as const
        ).map(([key, label, Icon, count]) => (
          <label key={key}>
            <Icon aria-hidden />
            <span>
              {label}
              <select
                name={key}
                value={draft[key]}
                onChange={(e) => onDraft({ ...draft, [key]: Number(e.target.value) })}
              >
                {Array.from({ length: count }, (_, i) => (
                  <option key={i}>{i + 1}</option>
                ))}
              </select>
              <span className="linx-count" aria-hidden>
                {draft[key]}
              </span>
            </span>
            <ChevronDown aria-hidden />
          </label>
        ))}
        {zip.length === 5 && (
          <div className="linx-market" aria-live="polite">
            <div>
              <span>Estimated price</span>
              <strong>
                ${market.low} – ${market.high}
              </strong>
            </div>
            <details>
              <summary>
                {area?.hourly
                  ? 'Local rates in ' + area.town
                  : !area
                    ? 'Size estimate · Checking ZIP…'
                    : 'Size estimate · No local rates yet'}
              </summary>
              <p>
                Based on about {size.toLocaleString('en-US')} sq ft and {market.duration} for one
                cleaner. Booking fees are separate.
              </p>
              {area?.hourly && <p>{market.source}</p>}
              {area?.housing && <p>{area.housing}</p>}
              {area?.open != null && area.town && (
                <p className="flex gap-2 items-center">
                  <span
                    className="pulse-ring"
                    aria-hidden
                    style={{
                      background:
                        'conic-gradient(#0769c9 ' +
                        Math.min(100, area.open * 10) +
                        '%, #9cbad96b 0)',
                    }}
                  />
                  {area.town} · {area.open}
                  {area.capped ? '+' : ''} open {area.open === 1 ? 'job' : 'jobs'}
                </p>
              )}
            </details>
          </div>
        )}
        <button className="linx-primary" type="submit" disabled={busy}>
          Sign up to post <ArrowRight aria-hidden size={18} />
        </button>
      </form>
      {rental ? (
        <button className="linx-secondary" onClick={() => start('str_host', true)} disabled={busy}>
          <CalendarSync aria-hidden size={17} />
          Sync iCal · ${FIELD_LIMITS.strMonthlyFeePerProperty}/property per month
          <ArrowUpRight aria-hidden size={15} />
        </button>
      ) : (
        <p className="linx-secondary">You’ll review the details before posting.</p>
      )}
    </>
  );
}

export function PostGateway(props: GatewayProps) {
  const { account, path, start, town, onTown } = props;
  const page = account || path || 'home';
  return (
    <>
      <img className="linx-room" {...photos[page]} alt="" sizes="100vw" fetchPriority="high" />
      <div className="linx-entry">
        <div className="linx-pane">
          {account || !path ? (
            <Welcome {...props} />
          ) : path === 'cleaner' ? (
            <>
              <div className="linx-kicker">For cleaners</div>
              <h1 tabIndex={-1}>
                Local jobs.
                <br />
                Your schedule<span>.</span>
              </h1>
              <p>Search your area to see open jobs and what you’ll earn after fees.</p>
              <NearbyLook account={account} path={path} town={town} onTown={onTown} start={start} />
            </>
          ) : (
            <OwnerEstimate {...props} />
          )}
        </div>
        <button
          className="linx-how"
          onClick={() => {
            const how = document.getElementById('how');
            how?.focus({ preventScroll: true });
            how?.scrollIntoView({ block: 'start' });
          }}
        >
          <CircleHelp size={19} aria-hidden />
          How it works
        </button>
      </div>
    </>
  );
}
