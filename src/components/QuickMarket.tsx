import { postPreview, rememberPreview } from '../lib/postPreview';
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
  publish: (input: PostJobInput) => Promise<string>;
  advanced: (property: Property, date: string, price: number) => void;
  profile: (cleaner: CleanerProfile) => void;
}
const field =
  'block w-full min-w-0 mt-1 rounded-xl bg-white text-slate-950 p-3 text-base font-semibold';
export function QuickMarket(props: Props) {
  const [preview] = useState(postPreview);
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
  const [jobId, show] = useState('');
  const [request, confirm] = useState('');
  const p = props.properties.find((x) => x.id === propertyId) || props.properties[0];
  const open = props.jobs
    .filter((j) => j.status === 'open' && !j.invitedCleanerId && j.scheduledDate >= todayIsoDate())
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  const job =
    open.find((j) => j.id === jobId) || open.find((j) => j.propertyId === p.id) || open[0];
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <Composer
        key={p.id}
        initialDate={preview?.date}
        {...props}
        p={p}
        select={(id) => {
          select(id);
          show('');
        }}
        show={show}
      />
      <section className="min-w-0 p-4 sm:p-6 rounded-3xl border border-line space-y-3">
        <h2 className="font-display font-bold text-xl">
          Find a cleaner <span className="text-sm font-medium text-ink-muted">· Optional</span>
        </h2>
        {request && (
          <p role="status" className="text-sm text-success">
            {request}
          </p>
        )}
        {job ? (
          <>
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
              <p>Review applications in Scheduled cleans below.</p>
            ) : (
              <Matches
                confirm={confirm}
                key={job.id + job.scheduledDate + job.timeWindow}
                job={job}
                {...props}
              />
            )}
          </>
        ) : (
          <div className="rounded-2xl bg-surface-muted p-6 space-y-2">
            <strong>Start with a public job</strong>
            <p className="text-sm">
              Once you publish, compare nearby cleaners here or wait for applications. Your address
              stays private until hiring.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

function Composer({
  initialDate,
  p,
  properties,
  select,
  show,
  jobs,
  publish,
  advanced,
}: Props & {
  initialDate?: string;
  p: Property;
  select: (id: string) => void;
  show: (id: string) => void;
}) {
  const [date, setDate] = useState(initialDate || '');
  const [pay, setPay] = useState(String(p.defaultPrice || ''));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const cleanType =
    p.propertyType === 'airbnb_str'
      ? 'turnover'
      : p.propertyType === 'commercial'
        ? 'commercial'
        : 'standard';
  const g = useMarket(p.postalCode || p.streetAddress, p.town, p.beds, p.baths, p.sqft, cleanType);
  const price = Number(pay);
  const duplicate = jobs.some(
    (j) => j.propertyId === p.id && j.scheduledDate === date && j.status !== 'cancelled',
  );
  const timeWindow = '10:30 AM – 3:30 PM';
  const local = getLocalDatePartsInTimezone(
    new Date(),
    resolvePropertyTimezone(p.ianaTimezone, p.town),
  );
  const past = date === local.isoDate && local.minutesSinceMidnight >= 630;
  return (
    <form
      className="min-w-0 rounded-3xl p-5 sm:p-6 text-white space-y-4 shadow-lg"
      style={{
        background: 'radial-gradient(ellipse at top right,#12576d,transparent 68%),#0d203b',
      }}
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
          setMessage('Published for ' + date + ' · Now accepting applications.');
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
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-2xl font-semibold">Post New Cleaning Job</h2>
        <span className="text-xs font-bold uppercase tracking-widest text-teal-200">
          Quick post
        </span>
      </div>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <select
          aria-label="Saved property"
          className={field}
          value={p.id}
          onChange={(e) => select(e.target.value)}
        >
          {properties.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name} · {x.town}
            </option>
          ))}
        </select>
        <p className="text-sm text-sky-100 capitalize">
          {cleanType} · {p.sqft} sq ft · {p.beds} bed · {p.baths} bath
        </p>
        <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-3 text-sm">
          <label>
            Cleaning date
            <input
              required
              type="date"
              className={field}
              min={local.isoDate}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setMessage('');
              }}
            />
          </label>
          <label>
            Offer ($)
            <input
              required
              type="number"
              className={field}
              min={30}
              max={5000}
              value={pay}
              onChange={(e) => setPay(e.target.value)}
            />
          </label>
        </div>
        <MarketGuide guide={g} offer={price} />
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          {timeWindow}
          <button
            type="button"
            className="underline text-teal-200"
            onClick={() => advanced(p, date, price)}
          >
            Edit time, repeat or save draft
          </button>
        </div>
        {duplicate && <p>Already scheduled for this date. Check My Jobs.</p>}
        {past && <p>Choose a later time or another date.</p>}
        <button
          disabled={duplicate || busy || past}
          className="w-full rounded-xl py-3 font-bold bg-teal-200 hover:bg-teal-100 text-slate-950 disabled:opacity-60"
        >
          {busy ? 'Publishing…' : 'Publish to Market →'}
        </button>
      </fieldset>
      <p role="status" className="text-sm">
        {message}
      </p>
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
  const visible = candidates.slice(offset, offset + 3);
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
        Matching takes this job off the feed and requests confirmation by email. A decline cancels
        the request.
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
          onClick={() => page(offset + 3 >= candidates.length ? 0 : offset + 3)}
        >
          More profiles →
        </button>
      )}
      <p role="status">{message}</p>
    </>
  );
}
