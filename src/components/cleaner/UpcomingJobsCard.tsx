import { ArrowRight, CalendarDays } from 'lucide-react';
import { formatReadableDate, todayIsoDate } from '../../lib/ical';
import { JOB_STATUS_LABELS, type Job } from '../../types/linx';
import { JobHouseThumb } from './JobHouseThumb';

const UPCOMING_STATUSES: Job['status'][] = ['pending_acceptance', 'hired', 'on_the_way', 'arrived'];

interface UpcomingJobsCardProps {
  jobs: Job[];
  onSelectJob: (job: Job) => void;
  onOpenAll: () => void;
}

/**
 * The cleaner's own scheduled jobs, shown under the open job board.
 * Today and later only, soonest first, five at most.
 */
export function UpcomingJobsCard({ jobs, onSelectJob, onOpenAll }: UpcomingJobsCardProps) {
  const today = todayIsoDate();
  const upcoming = jobs
    .filter((j) => UPCOMING_STATUSES.includes(j.status) && j.scheduledDate >= today)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    .slice(0, 5);

  return (
    <section aria-labelledby="upcoming-jobs-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="upcoming-jobs-title"
          className="font-display text-xl sm:text-2xl leading-tight font-semibold text-ink"
        >
          Your scheduled jobs
        </h2>
        <button
          type="button"
          onClick={onOpenAll}
          className="inline-flex items-center gap-1.5 min-h-10 px-3.5 text-xs font-semibold text-accent rounded-full hover:bg-accent-soft transition-colors cursor-pointer"
        >
          All my jobs
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {upcoming.length === 0 ? (
        <div className="glass-panel rounded-3xl px-5 py-4 flex items-center gap-3 text-sm text-ink-muted">
          <CalendarDays className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
          Nothing scheduled yet. Jobs you claim show up here.
        </div>
      ) : (
        <ul className="glass-panel rounded-3xl overflow-hidden divide-y divide-line-soft">
          {upcoming.map((job) => {
            const isToday = job.scheduledDate === today;
            return (
              <li key={job.id}>
                <button
                  type="button"
                  onClick={() => onSelectJob(job)}
                  className="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <JobHouseThumb job={job} className="w-14 h-12" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink truncate">{job.propertyName}</span>
                    <span className="block text-xs text-ink-muted">
                      {isToday ? 'Today' : formatReadableDate(job.scheduledDate)} · {job.timeWindow} · {job.town}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-caption font-bold ${
                      isToday ? 'bg-accent-soft text-accent' : 'bg-success-soft text-success'
                    }`}
                  >
                    {isToday ? 'Today' : JOB_STATUS_LABELS[job.status]}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
