import { CalendarDays, MapPin, MessageSquare } from 'lucide-react';
import {
  CLEAN_TYPE_LABELS,
  JOB_BOOKING_TYPE_LABELS,
  JOB_STATUS_LABELS,
  type Job,
} from '../../types/linx';
import { formatReadableDate } from '../../lib/ical';
import { SafeImage } from '../SafeImage';

interface BookingListRowProps {
  job: Job;
  role: 'customer' | 'cleaner';
  counterpartName: string;
  counterpartPhotoUrl?: string;
  priceUsd: number;
  canMessage?: boolean;
  onMessage?: () => void;
  onDetails: () => void;
}

export function BookingListRow({
  job,
  role,
  counterpartName,
  counterpartPhotoUrl,
  priceUsd,
  canMessage = false,
  onMessage,
  onDetails,
}: BookingListRowProps) {
  const serviceLabel = CLEAN_TYPE_LABELS[job.cleanType] || 'Cleaning';
  const statusLabel = JOB_STATUS_LABELS[job.status] || job.status;
  const bookingTypeLabel =
    JOB_BOOKING_TYPE_LABELS[job.bookingType || 'open_job'] || 'Marketplace booking';
  const statusTone =
    job.status === 'hired' || job.status === 'completed' || job.status === 'paid'
      ? 'green'
      : job.status === 'pending_acceptance' ||
          job.status === 'on_the_way' ||
          job.status === 'arrived'
        ? 'amber'
        : '';

  return (
    <article className="cl-bookingrow">
      <div className="cl-bookingrow-main">
        <div className="cl-booking-avatar">
          <SafeImage
            src={counterpartPhotoUrl || ''}
            alt={counterpartName}
            fallbackLabel={counterpartName}
            variant="avatar"
            initialsClassName="text-base font-bold"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-ink truncate">
              {job.propertyName || serviceLabel}
            </h3>
            <span className="cl-tag">{serviceLabel}</span>
          </div>
          <p className="cl-meta">
            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {role === 'customer' ? `Cleaner: ${counterpartName}` : `Host: ${counterpartName}`} ·{' '}
              {job.town}
            </span>
          </p>
          <p className="cl-meta">
            <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {formatReadableDate(job.scheduledDate)}
              {job.timeWindow ? ` · ${job.timeWindow}` : ''} ·{' '}
              <strong className="text-ink">${Math.round(priceUsd)}</strong> · {bookingTypeLabel}
            </span>
          </p>
        </div>
      </div>

      <div className="cl-bookingrow-actions">
        <span className={`cl-tag ${statusTone}`}>{statusLabel}</span>
        {canMessage && onMessage && (
          <button
            type="button"
            className="cl-outline-btn"
            aria-label={`Message about ${job.propertyName}`}
            onClick={onMessage}
          >
            <MessageSquare className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="cl-outline-btn"
          onClick={onDetails}
        >
          Details
        </button>
      </div>
    </article>
  );
}
