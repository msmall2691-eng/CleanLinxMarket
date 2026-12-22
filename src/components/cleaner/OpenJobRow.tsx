import { Camera } from 'lucide-react';
import { CLEAN_TYPE_LABELS, URGENCY_LABELS, type Job } from '../../types/linx';
import { formatReadableDate } from '../../lib/ical';
import { estimateCleanMinutes, formatDurationMinutes } from '../../lib/turnoverPricing';
import { JobHouseThumb } from './JobHouseThumb';

interface OpenJobRowProps {
  job: Job;
  /** Miles from the cleaner's base town, when known. */
  distanceMiles: number | null;
  originTown?: string;
  selected?: boolean;
  invited?: boolean;
  onSelect?: () => void;
  /** Hide the host's private notes line (used by the public home page loop). */
  hideNotes?: boolean;
  /**
   * Primary action for the signed-in cleaner. On a fixed-price job it books in one
   * tap; on an open-to-applicants job it sends a posted-price application. When
   * locked, the button is disabled and the hint says what to finish first.
   */
  bookAction?: {
    label?: string;
    locked?: boolean;
    hint?: string;
    busy?: boolean;
    onClick: () => void;
  };
}

/** One open job on the cleaner job board. Shared by the app and the home page loop. */
export function OpenJobRow({
  job,
  distanceMiles,
  originTown,
  selected = false,
  invited = false,
  onSelect,
  hideNotes = false,
  bookAction,
}: OpenJobRowProps) {
  const estMinutes = estimateCleanMinutes(job.beds, job.baths, job.sqft, job.cleanType);
  const estDurationLabel = formatDurationMinutes(estMinutes);
  const cleanerNetUsd = Math.round(job.postedPrice * (1 - job.platformFeePct / 100) * 100) / 100;
  const estHourlyNetUsd = Math.round(cleanerNetUsd / Math.max(1, estMinutes / 60));
  const isRecurringOrTurnover = job.cleanType === 'turnover' || job.source === 'airbnb_ical';

  return (
    <div
      className={`relative w-full text-left p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
        selected ? 'bg-accent-soft' : 'hover:bg-surface-subtle'
      }`}
    >
      {onSelect && (
        <button
          type="button"
          onClick={onSelect}
          aria-label={`Open ${job.propertyName} in ${job.town}`}
          aria-pressed={selected}
          className="absolute inset-0 w-full h-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        />
      )}
      <div className="flex items-start gap-4 min-w-0 flex-1">
        <JobHouseThumb job={job} className="w-20 h-16 sm:w-24 sm:h-20" />
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
            <span className="font-semibold text-ink">{job.town}</span>
            {distanceMiles !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-accent">
                  {distanceMiles} mi{originTown ? ` from ${originTown}` : ''}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{CLEAN_TYPE_LABELS[job.cleanType]}</span>
            <span aria-hidden="true">·</span>
            <span className="text-ink-secondary font-medium">
              {isRecurringOrTurnover ? 'Turnover / Recurring' : 'One-Time'}
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                job.urgency === 'rush'
                  ? 'text-danger font-medium'
                  : job.urgency === 'same_day'
                    ? 'text-warning font-medium'
                    : 'text-ink-muted'
              }
            >
              {URGENCY_LABELS[job.urgency]}
            </span>
            {invited && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-accent font-semibold">Direct invite</span>
              </>
            )}
          </div>

          <p className="text-base font-semibold text-ink truncate">{job.propertyName}</p>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-ink-muted">
            <span className="text-ink">
              {job.beds} bd · {job.baths} ba · {job.sqft.toLocaleString()} sqft
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-accent font-medium">Est. ~{estDurationLabel}</span>
            <span aria-hidden="true">·</span>
            <span>
              {formatReadableDate(job.scheduledDate)} · {job.timeWindow}
            </span>
            {(job.photoCount || 0) > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-sans inline-flex items-center gap-1 text-accent font-medium">
                  <Camera className="w-3 h-3 inline" aria-hidden="true" />
                  {job.photoCount} {job.photoCount === 1 ? 'photo' : 'photos'}
                </span>
              </>
            )}
          </div>

          {!hideNotes && job.notes && (
            <p className="text-xs text-ink-secondary line-clamp-1 pt-0.5">{job.notes}</p>
          )}
        </div>
      </div>

      <div className="sm:text-right shrink-0 space-y-0.5 sm:pl-4 sm:border-l border-line-soft">
        <p className="font-mono tabular-nums text-lg font-semibold text-ink leading-tight">${job.postedPrice}</p>
        <p className="font-mono tabular-nums text-xs font-semibold text-success">
          Net ${cleanerNetUsd.toFixed(2).replace(/\.00$/, '')}{' '}
          <span className="font-normal text-ink-muted">(~${estHourlyNetUsd}/hr)</span>
        </p>
        {bookAction && !job.allowBids ? (
          <div className="relative z-10 pt-1.5 sm:flex sm:flex-col sm:items-end">
            <button
              type="button"
              onClick={bookAction.onClick}
              disabled={bookAction.locked || bookAction.busy}
              className="px-4 py-2 rounded-full bg-cta hover:bg-cta-hover text-cta-ink text-sm font-semibold shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
            >
              {bookAction.busy ? 'Booking...' : bookAction.label || 'Book now'}
            </button>
            {bookAction.locked && bookAction.hint && (
              <p className="text-xs text-ink-muted pt-1">{bookAction.hint}</p>
            )}
          </div>
        ) : bookAction && job.allowBids ? (
          <div className="relative z-10 pt-1.5 sm:flex sm:flex-col sm:items-end">
            <button
              type="button"
              onClick={bookAction.onClick}
              disabled={bookAction.locked || bookAction.busy}
              className="px-4 py-2 rounded-full bg-accent text-white text-sm font-semibold shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
            >
              {bookAction.busy ? 'Applying...' : bookAction.label || 'Apply at posted price'}
            </button>
            {bookAction.locked && bookAction.hint && (
              <p className="text-xs text-ink-muted pt-1">{bookAction.hint}</p>
            )}
          </div>
        ) : (
          <p className="text-xs font-semibold text-accent pt-0.5">
            {job.allowBids ? 'Open to quotes · Apply' : 'Fixed price · Book in one tap'}
          </p>
        )}
      </div>
    </div>
  );
}
