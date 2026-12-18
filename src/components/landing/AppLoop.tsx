import { useEffect, useMemo, useState } from 'react';
import { ReadyBoard } from '../host/ReadyBoard';
import { UpcomingJobsCard } from '../cleaner/UpcomingJobsCard';
import { OpenJobRow } from '../cleaner/OpenJobRow';
import { todayIsoDate } from '../../lib/ical';
import type { Job, Property } from '../../types/linx';

/**
 * A quiet look at the real app on the home page. These are the app's own
 * screens (ReadyBoard, the job board row, the cleaner's schedule) drawn with
 * sample data, so what people see is exactly what they get after signing in.
 * Nothing inside can be clicked; the tabs only switch the screen.
 */

const noop = () => {};

function sampleJob(fields: Partial<Job> & Pick<Job, 'id' | 'propertyId' | 'propertyName' | 'town'>): Job {
  return {
    beds: 2,
    baths: 1,
    sqft: 1100,
    cleanType: 'turnover',
    scheduledDate: todayIsoDate(0),
    timeWindow: '11 AM – 3 PM',
    postedPrice: 140,
    platformFeePct: 10,
    status: 'open',
    assignedCleanerName: '',
    urgency: 'standard',
    allowBids: false,
    source: 'manual',
    photoCount: 0,
    notes: '',
    ...fields,
  } as Job;
}

function sampleProperty(id: string, name: string, town: string): Property {
  return { id, name, town, beds: 2, baths: 1, sqft: 1100 } as unknown as Property;
}

function useSamples() {
  return useMemo(() => {
    const now = Date.now();
    const arrivedAt = new Date(now - 55 * 60_000).toISOString();
    const doneAt = new Date(now - 3 * 60 * 60_000).toISOString();

    const properties = [
      sampleProperty('p1', 'Harbor Cottage', 'Kennebunkport, ME'),
      sampleProperty('p2', 'Pine Loft', 'Saco, ME'),
      sampleProperty('p3', 'Beach Duplex', 'Old Orchard Beach, ME'),
    ];
    const hostJobs = [
      sampleJob({ id: 'h1', propertyId: 'p1', propertyName: 'Harbor Cottage', town: 'Kennebunkport, ME', status: 'arrived', assignedCleanerName: 'JR', arrivedAt }),
      sampleJob({ id: 'h2', propertyId: 'p2', propertyName: 'Pine Loft', town: 'Saco, ME', status: 'hired', assignedCleanerName: 'SM', scheduledDate: todayIsoDate(1) }),
      sampleJob({ id: 'h3', propertyId: 'p3', propertyName: 'Beach Duplex', town: 'Old Orchard Beach, ME', status: 'completed', assignedCleanerName: 'AL', completedAt: doneAt }),
    ];

    const openJobs = [
      sampleJob({ id: 'o1', propertyId: 'x1', propertyName: 'Sample · 2 bed cottage', town: 'Saco, ME', scheduledDate: todayIsoDate(2), postedPrice: 140 }),
      sampleJob({ id: 'o2', propertyId: 'x2', propertyName: 'Sample · 3 bed house', town: 'Biddeford, ME', beds: 3, baths: 2, sqft: 1800, cleanType: 'deep', scheduledDate: todayIsoDate(3), timeWindow: '9 AM – 2 PM', postedPrice: 260, allowBids: true }),
    ];

    const myJobs = [
      sampleJob({ id: 'm1', propertyId: 'y1', propertyName: 'Sample · Lake house', town: 'Biddeford, ME', status: 'hired', scheduledDate: todayIsoDate(0) }),
      sampleJob({ id: 'm2', propertyId: 'y2', propertyName: 'Sample · Pine Loft', town: 'Saco, ME', status: 'hired', scheduledDate: todayIsoDate(1) }),
      sampleJob({ id: 'm3', propertyId: 'y3', propertyName: 'Sample · Beach Duplex', town: 'Old Orchard Beach, ME', status: 'pending_acceptance', scheduledDate: todayIsoDate(3) }),
    ];

    return { properties, hostJobs, openJobs, myJobs };
  }, []);
}

const SCREENS = [
  { key: 'jobs', tab: 'Job board', who: 'Cleaner' },
  { key: 'ready', tab: 'Ready board', who: 'Host' },
  { key: 'sched', tab: 'My schedule', who: 'Cleaner' },
] as const;

type ScreenKey = (typeof SCREENS)[number]['key'];

const ADVANCE_MS = 5200;

export function AppLoop() {
  const samples = useSamples();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduceMotion(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (paused || reduceMotion) return;
    const t = window.setTimeout(() => setIndex((i) => (i + 1) % SCREENS.length), ADVANCE_MS);
    return () => window.clearTimeout(t);
  }, [index, paused, reduceMotion]);

  const render = (key: ScreenKey) => {
    if (key === 'jobs') {
      return (
        <div className="space-y-3">
          <h3 className="font-display text-xl font-semibold text-ink">Open jobs near you</h3>
          <div className="glass-panel rounded-3xl overflow-hidden divide-y divide-line-soft">
            {samples.openJobs.map((job, i) => (
              <OpenJobRow key={job.id} job={job} distanceMiles={i === 0 ? 2 : 5} originTown="Saco" hideNotes />
            ))}
          </div>
        </div>
      );
    }
    if (key === 'ready') {
      return <ReadyBoard properties={samples.properties} jobs={samples.hostJobs} onOpenJob={noop} onOpenProperties={noop} />;
    }
    return <UpcomingJobsCard jobs={samples.myJobs} onSelectJob={noop} onOpenAll={noop} />;
  };

  return (
    <figure
      className="relative w-full max-w-[560px] mx-auto"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="rounded-[30px] p-2 bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 shadow-[0_40px_80px_-40px_rgba(15,23,32,0.45)]">
        <div className="flex items-center gap-1.5 px-3 pt-2 pb-2.5">
          <span className="w-2.5 h-2.5 rounded-full bg-line-strong" aria-hidden="true" />
          <span className="w-2.5 h-2.5 rounded-full bg-line-strong" aria-hidden="true" />
          <span className="w-2.5 h-2.5 rounded-full bg-line-strong" aria-hidden="true" />
          <div role="tablist" aria-label="App screens" className="ml-auto flex gap-1">
            {SCREENS.map((s, i) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={i === index}
                onClick={() => setIndex(i)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  i === index ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {s.tab}
              </button>
            ))}
          </div>
        </div>

        <div className="relative h-[400px] sm:h-[380px] overflow-hidden rounded-[24px] bg-surface-solid/70">
          {SCREENS.map((s, i) => (
            <div
              key={s.key}
              role="tabpanel"
              aria-label={`${s.who}: ${s.tab}, sample`}
              aria-hidden={i !== index}
              inert={i !== index ? true : undefined}
              className={`absolute inset-0 p-4 sm:p-5 transition-opacity duration-700 motion-reduce:transition-none ${
                i === index ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <div inert className="pointer-events-none select-none">
                {render(s.key)}
              </div>
            </div>
          ))}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-surface-solid to-transparent" aria-hidden="true" />
        </div>
      </div>
      <figcaption className="mt-3 flex items-center justify-center gap-2 text-xs text-ink-muted">
        <span className="rounded-full bg-surface-muted px-2 py-0.5 font-semibold text-ink-secondary">Sample</span>
        {SCREENS[index].who} view · the real app screens
      </figcaption>
    </figure>
  );
}
