import { isSettled, needsPayment } from '../../lib/jobState';
import { Camera, ChevronRight, CalendarSync } from 'lucide-react';
import type { CleanerReview, Job } from '../../types/linx';
import { CLEAN_TYPE_LABELS, JOB_STATUS_LABELS } from '../../types/linx';
import { formatReadableDate } from '../../lib/ical';

interface Props {
  jobs: Job[];
  selectedId: string | null;
  reviews: ReadonlyMap<string, CleanerReview>;
  open: (id: string) => void;
  cleaner?: boolean;
}

/** One accessible button per job. The amount and the next action stay visible on phones. */
export function JobList({jobs, selectedId, reviews, open, cleaner}: Props) {
  return (
    <div className="glass-panel ws-table" role="list" aria-label="My cleaning jobs">
      <div className="ws-columns" aria-hidden="true">
        <span>Property</span><span>Schedule</span><span>Status</span><span>Amount</span>
      </div>
      {jobs.map(job => {
        const review = reviews.get(job.id);
        const needsReview = Boolean(job.assignedCleanerId) && !review;
        const action = cleaner ? (job.status === 'pending_acceptance' ? 'Respond' : '')
          : needsPayment(job) ? needsReview ? 'Pay & review' : 'Pay'
          : isSettled(job) ? needsReview ? 'Leave review' : 'Rebook'
          : job.status === 'open' && job.applicantCount ? job.applicantCount + ' applied · Hire' : '';
        return (
          <div key={job.id} role="listitem">
            <button type="button" className="ws-columns" aria-pressed={selectedId === job.id} onClick={() => open(job.id)}>
              <span>
                <strong>{job.propertyName}</strong>
                <small>{job.town} · {CLEAN_TYPE_LABELS[job.cleanType]}</small>
                {Boolean(job.photoCount || review || job.source === 'airbnb_ical') && <small className="ws-extras">
                  {!!job.photoCount && <span><Camera aria-label="Photos" /> {job.photoCount}</span>}
                  {review && <span>{review.rating.toFixed(1)} ★</span>}
                  {job.source === 'airbnb_ical' && <span><CalendarSync /> iCal</span>}
                </small>}
              </span>
              <span>
                <time dateTime={job.scheduledDate}>{formatReadableDate(job.scheduledDate)}</time>
                <small>{job.timeWindow}</small>
                {job.urgency === 'same_day' && <small className="text-warning">Same day</small>}
              </span>
              <span>
                <span className="ws-state" data-status={job.status}>{JOB_STATUS_LABELS[job.status]}</span>
                <small>{cleaner ? job.hostName : job.assignedCleanerName}</small>
              </span>
              <span>
                <strong>${job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice}</strong>
                {!!job.tipAmount && <small>+${job.tipAmount} tip</small>}
                {action && <b>{action}</b>}
              </span>
              <ChevronRight aria-hidden="true"/>
            </button>
          </div>
        );
      })}
    </div>
  );
}
