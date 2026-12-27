import { postPreview, rememberPreview } from '../lib/postPreview';
import { CalendarPlus, ChevronDown, CircleCheck, Plus, UserRoundSearch } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Property, Job, CleanerProfile } from '../types/linx';
import { getLocalDatePartsInTimezone, resolvePropertyTimezone } from '../lib/timezone';
import { todayIsoDate } from '../lib/ical';
import { apiFetchJson } from '../lib/apiClient';
import { fitsWindow, leadFit } from '../lib/leadFit';
import { fetchCleanerAvailabilityForDate } from '../services/linxFirestore';
import type { PostJobInput } from './PostJobModal';
import { MarketGuide, useMarket } from './MarketGuide';

interface Props {
  properties: Property[];
  jobs: Job[];
  cleaners: CleanerProfile[];
  openJob: (id: string) => void;
  publish: (input: PostJobInput) => Promise<string>;
  advanced: (property: Property, date: string, price: number) => void;
  profile: (cleaner: CleanerProfile) => void;
}
const field =
  'ws-input';
export function QuickMarket(props: Props) {
  const [preview] = useState(() => {
    const saved = postPreview();
    return saved && props.properties.some(p => (p.propertyType === 'airbnb_str') === saved.rental) ? saved : null;
  });
  const [propertyId, select] = useState(() =>
    preview
      ? props.properties.find(
          (p) =>
            (p.postalCode === preview.zip || p.streetAddress?.endsWith(preview.zip)) &&
            (p.propertyType === 'airbnb_str') === preview.rental,
        )?.id || ''
      : '',
  );
  useEffect(() => {
    rememberPreview(null);
  }, []);
  const [date, setDate] = useState(preview?.date || '');
  const [jobId, show] = useState('');
  const [request, confirm] = useState('');
  const [showMatches, setShowMatches] = useState(false);
  const p = props.properties.find((x) => x.id === propertyId) || props.properties[0];
  const open = props.jobs
    .filter((j) => j.status === 'open' && !j.invitedCleanerId && j.scheduledDate >= todayIsoDate())
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  const job =
    open.find((j) => j.id === jobId) || open.find((j) => j.propertyId === p.id) || open[0];
  return (
    <div className="glass-panel ws-post">
      <Composer
        key={p.id}
        date={date} setDate={setDate}
        {...props}
        p={p}
        select={(id) => {
          select(id);
          show('');
        }}
        show={id => {
          confirm('');
          show(id);
          setShowMatches(false);
        }}
      />
      {request && <p role="status" className="ws-success">{request}</p>}
      {job && <section className="ws-match">
        <button className="ws-match-toggle" type="button" onClick={() => setShowMatches(!showMatches)} aria-expanded={showMatches}>
          <UserRoundSearch /> Find a cleaner for an open job <ChevronDown />
        </button>
        {showMatches && <div className="space-y-3 pt-2">
            <select
              aria-label="Open job"
              className="bg-surface-muted rounded-xl w-full p-3"
              value={job.id}
              onChange={(e) => show(e.target.value)}
            >
              {open.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.propertyName} · {j.scheduledDate} · ${j.postedPrice}
                </option>
              ))}
            </select>
            <p className="text-sm">
              {job.town} · {job.timeWindow}
            </p>
            {job.applicantCount ? (
              <button className="ws-small" onClick={() => props.openJob(job.id)}>Review {job.applicantCount} {job.applicantCount === 1 ? 'application' : 'applications'}</button>
            ) : (
              <Matches
                confirm={confirm}
                key={job.id + job.scheduledDate + job.timeWindow}
                job={job}
                {...props}
              />
            )}
        </div>}
      </section>}
    </div>
  );
}

function Composer({
  date, setDate,
  p,
  properties,
  select,
  show,
  jobs,
  publish,
  advanced,
  openJob,
}: Props & {
  date: string; setDate: (date: string) => void;
  p: Property;
  select: (id: string) => void;
  show: (id: string) => void;
}) {
  const [pay, setPay] = useState(String(p.defaultPrice || ''));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [published,setPublished] = useState('');
  const cleanType =
    p.propertyType === 'airbnb_str'
      ? 'turnover'
      : p.propertyType === 'commercial'
        ? 'commercial'
        : 'standard';
  const g = useMarket(p.postalCode || p.streetAddress, p.town, p.beds, p.baths, p.sqft, cleanType);
  const price = Number(pay);
  const duplicate = jobs.some(
    (j) => j.propertyId === p.id && j.scheduledDate === date && !['cancelled','expired'].includes(j.status),
  );
  const timeWindow = '10:30 AM – 3:30 PM';
  const local = getLocalDatePartsInTimezone(
    new Date(),
    resolvePropertyTimezone(p.ianaTimezone, p.town),
  );
  const past = date === local.isoDate && local.minutesSinceMidnight >= 630;
  return (
    <form
      className="ws-composer"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || duplicate || past) return;
        const now = getLocalDatePartsInTimezone(
          new Date(),
          resolvePropertyTimezone(p.ianaTimezone, p.town),
        );
        if (date < now.isoDate || (date === now.isoDate && now.minutesSinceMidnight >= 630)) {
          setMessage('Choose a future date or edit the time.');
          return;
        }
        setBusy(true);
        setPublished('');
        setMessage('');
        try {
          const id = await publish({
            propertyId: p.id,
            propertyName: p.name,
            town: p.town,
            beds: p.beds,
            baths: p.baths,
            sqft: p.sqft,
            cleanType,
            scheduledDate: date,
            timeWindow,
            urgency: 'standard',
            postedPrice: price,
            allowBids: true,
            source: 'manual',
            guestCheckoutNote: '',
            notes: '',
            invitedCleanerId: '',
            bookingType: 'open_job',
            streetAddress: p.streetAddress,
            gateCode: p.gateCode,
            accessNotes: p.accessNotes,
            stateCode: p.stateCode,
          });
          show(id);
          setPublished(id);
          setDate('');
        } catch (err) {
          setMessage(
            err instanceof Error ? err.message : 'Could not publish. Check your connection.',
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="ws-row">
        <h2><CalendarPlus /> Post a cleaning job</h2>
        <span className="ws-mode">{cleanType === 'turnover' ? 'Rental turnover' : cleanType === 'commercial' ? 'Commercial' : 'Home cleaning'}</span>
      </div>
      <fieldset disabled={busy} className="ws-compose-fields">
        <label>Saved property
          <select aria-label="Saved property" className={field} value={p.id} onChange={e => select(e.target.value)}>
            {properties.map(x => <option key={x.id} value={x.id}>{x.name} · {x.town}</option>)}
          </select>
        </label>
        <label>Cleaning date
          <input required id="quick-post-date" type="date" className={field} min={local.isoDate} value={date}
            onChange={e => { setDate(e.target.value); setMessage(''); setPublished(''); }} />
        </label>
        <label>Offer ($)
          <input required type="number" inputMode="decimal" className={field} min={30} max={5000} step="0.01"
            value={pay} onChange={e => setPay(e.target.value)} />
        </label>
        <button type="submit" disabled={duplicate || busy || past} className="ws-primary">
          <Plus /> {busy ? 'Publishing…' : 'Publish to market'}
        </button>
      </fieldset>
      <div className="ws-post-meta">
        <span>{p.beds} bed · {p.baths} bath · {p.sqft.toLocaleString()} sq ft</span>
        <span>{timeWindow}</span>
        <button type="button" disabled={busy} onClick={() => advanced(p, date, price)}>Edit time, repeat or save draft</button>
      </div>
      <details className="ws-rate">
        <summary>Estimated range <strong>${g.low} – ${g.high}</strong>{price > 0 && price < g.low && <span className="text-warning">Below estimate</span>}<ChevronDown /></summary>
        <MarketGuide guide={g} offer={price} />
      </details>
      {duplicate && <p role="alert">Already scheduled for this date. Check My jobs.</p>}
      {past && <p role="alert">Choose a later time or another date.</p>}
      {message && <p role="alert" className="text-danger">{message}</p>}
      {published && <p role="status" className="ws-success"><CircleCheck /> Job published.
        <button type="button" onClick={() => openJob(published)}>View job</button>
      </p>}
    </form>
  );
}

function Matches({
  job,
  cleaners,
  profile,
  confirm,
}: {
  confirm: (value: string) => void;
  job: Job;
  cleaners: CleanerProfile[];
  profile: Props['profile'];
}) {
  const [offset, page] = useState(0);
  const [status, set] = useState<Record<string, string>>({});
  const [message, report] = useState('');
  const [busy, lock] = useState(false);
  const candidates = cleaners
    .filter(
      (c) =>
        c.uid !== job.hostId && c.idVerified && c.payoutsReady !== false && leadFit(c, job).local,
    )
    .sort((a, b) => leadFit(b, job).score - leadFit(a, job).score);
  const start = offset >= candidates.length ? 0 : offset;
  const visible = candidates.slice(start, start + 3);
  const ids = JSON.stringify(visible.map((c) => c.uid));
  useEffect(() => {
    let active = true;
    for (const uid of JSON.parse(ids) as string[]) {
      fetchCleanerAvailabilityForDate(uid, job.scheduledDate)
        .then((a) => (fitsWindow(job.timeWindow, a) ? 'Available' : 'Unavailable'))
        .catch(() => 'Unknown')
        .then((value) => {
          if (active) set((prev) => ({ ...prev, [uid]: value }));
        });
    }
    return () => {
      active = false;
    };
  }, [ids, job.scheduledDate, job.timeWindow]);
  if (!candidates.length)
    return (
      <p className="bg-surface-muted rounded-xl p-4 text-sm">
        No verified matches nearby yet. Your post is open for applications.
      </p>
    );
  return (
    <>
      <p className="text-sm text-ink-muted">
        Matching removes the public post and emails the cleaner for confirmation. If they decline, the request is cancelled.
      </p>
      {visible.map((c) => (
        <article
          key={c.uid}
          className="flex flex-wrap gap-3 items-center justify-between border-t border-line pt-3"
        >
          <button className="text-left flex items-center gap-3" onClick={() => profile(c)}>
            <span className="grid place-items-center rounded-full bg-accent-soft text-accent w-10 h-10 font-bold">
              {c.displayName?.[0]}
            </span>
            <span>
              <strong className="block">{c.displayName} ↗</strong>
              <span className="text-xs">
                {c.homeTown} · ${c.hourlyGuide}/hr · {status[c.uid] || 'Checking…'}
              </span>
            </span>
          </button>
          <button
            disabled={busy || status[c.uid] !== 'Available'}
            className="rounded-full bg-cta text-cta-ink px-4 py-2 text-sm font-semibold disabled:opacity-50"
            onClick={async () => {
              lock(true);
              report('Sending request…');
              try {
                await apiFetchJson('/api/jobs/' + encodeURIComponent(job.id) + '/match', {
                  method: 'POST',
                  body: { cleanerId: c.uid },
                });
                confirm(
                  'Request sent to ' +
                    c.displayName +
                    ' for ' +
                    job.scheduledDate +
                    '. Awaiting acceptance.',
                );
              } catch (err) {
                lock(false);
                report(err instanceof Error ? err.message : 'Could not match.');
              }
            }}
          >
            Match &amp; Notify
          </button>
        </article>
      ))}
      {candidates.length > 3 && (
        <button
          className="text-accent"
          onClick={() => page(start + 3 >= candidates.length ? 0 : start + 3)}
        >
          More profiles →
        </button>
      )}
      <p role="status">{message}</p>
    </>
  );
}
