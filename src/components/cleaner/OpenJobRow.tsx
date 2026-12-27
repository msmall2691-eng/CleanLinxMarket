import { Camera } from 'lucide-react';
import { CLEAN_TYPE_LABELS, URGENCY_LABELS, type Job } from '../../types/linx';
import { formatReadableDate } from '../../lib/ical';
import { estimateCleanMinutes, formatDurationMinutes } from '../../lib/turnoverPricing';


interface OpenJobRowProps {
  job: Job;
  /** Miles from the cleaner's base town, when known. */
  distanceMiles: number | null;
  originTown?: string;
  selected?: boolean;
  invited?: boolean;
  bestMatch?: boolean;
  onSelect?: () => void;
  /** Hide the host's private notes line (used by the public home page loop). */
  hideNotes?: boolean;
  /**
   * One-tap booking for fixed-price jobs. When locked, the button is disabled and
   * the hint says what to finish first.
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
  bestMatch,
  onSelect,
  hideNotes = false,
  bookAction,
}: OpenJobRowProps) {
  const estMinutes = estimateCleanMinutes(job.beds, job.baths, job.sqft, job.cleanType);
  const estDurationLabel = formatDurationMinutes(estMinutes);
  const cleanerNetUsd = Math.round(job.postedPrice * (1 - (job.platformFeePct ?? 10) / 100) * 100) / 100;
  const estHourlyNetUsd = Math.round(cleanerNetUsd * 60 / Math.max(1, estMinutes));

  return (
    <div className="ws-lead" data-selected={selected}>
      {onSelect && (
        <button type="button" className="ws-lead-hit" onClick={onSelect}
          aria-label={`Open ${job.propertyName} in ${job.town}`} aria-pressed={selected} />
      )}
      <div>
        <strong>{job.propertyName}</strong>
        <small>{job.town}{distanceMiles !== null && ` · ${distanceMiles} mi${originTown ? ' from ' + originTown : ''}`}</small>
        {bestMatch && <b title="Matches your area, hours and rate">Matches your preferences</b>}
        {invited && <b>Direct invite</b>}
      </div>
      <div>
        <time dateTime={job.scheduledDate}>{formatReadableDate(job.scheduledDate)}</time>
        <small>{job.timeWindow} · Est. {estDurationLabel}</small>
        {job.urgency !== 'standard' && <b>{URGENCY_LABELS[job.urgency]}</b>}
      </div>
      <div>
        <span>{CLEAN_TYPE_LABELS[job.cleanType]}</span>
        <small>{job.beds} bd · {job.baths} ba · {job.sqft.toLocaleString()} sq ft
          {!!job.photoCount && <> · <Camera className="inline size-3" aria-label="Photos" /> {job.photoCount}</>}
        </small>
        {!hideNotes && job.notes && <small className="truncate lead-notes">{job.notes}</small>}
      </div>
      <div>
        <strong>${job.postedPrice}</strong>
        <small>Net ${cleanerNetUsd.toFixed(2).replace(/\.00$/, '')} · ~${estHourlyNetUsd}/hr</small>
      </div>
      <div>
        {bookAction ? <>
          <button type="button" className="ws-primary" onClick={bookAction.onClick}
            disabled={bookAction.locked || bookAction.busy}>
            {bookAction.busy ? 'Booking…' : job.allowBids ? 'Apply' : bookAction.label || 'Book now'}
          </button>
          {bookAction.locked && bookAction.hint && <small>{bookAction.hint}</small>}
        </> : <b>{invited ? 'Respond' : 'View job'}</b>}
      </div>
    </div>
  );
}
