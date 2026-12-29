import { CalendarDays, Clock, Heart, MapPin, Sparkles, Users } from 'lucide-react';
import {
  CLEAN_TYPE_LABELS,
  JOB_STATUS_LABELS,
  type Job,
} from '../../types/linx';
import { formatReadableDate } from '../../lib/ical';
import { estimateCleanMinutes, formatDurationMinutes } from '../../lib/turnoverPricing';
import { cardBackdropFor } from './cardMedia';

interface JobMarketplaceCardProps {
  job: Job;
  mode: 'customer' | 'cleaner';
  priceUsd: number;
  priceSuffix?: string;
  distanceMiles?: number | null;
  bestMatch?: boolean;
  invited?: boolean;
  isSaved?: boolean;
  onToggleSave?: () => void;
  actionLabel: string;
  onOpen: () => void;
}

export function JobMarketplaceCard({
  job,
  mode,
  priceUsd,
  priceSuffix = 'budget',
  distanceMiles = null,
  bestMatch = false,
  invited = false,
  isSaved = false,
  onToggleSave,
  actionLabel,
  onOpen,
}: JobMarketplaceCardProps) {
  const serviceLabel = CLEAN_TYPE_LABELS[job.cleanType] || 'Standard Clean';
  const statusLabel = JOB_STATUS_LABELS[job.status] || job.status;
  const statusTone =
    job.status === 'open' ||
    job.status === 'hired' ||
    job.status === 'completed' ||
    job.status === 'paid'
      ? 'green'
      : job.status === 'pending_acceptance' ||
          job.status === 'on_the_way' ||
          job.status === 'arrived'
        ? 'amber'
        : '';
  const coverSrc = cardBackdropFor(job.id || job.propertyName || job.town);
  const estMinutes = estimateCleanMinutes(job.beds, job.baths, job.sqft, job.cleanType);
  const applicants = job.applicantCount || 0;

  return (
    <article className="cl-card">
      <div className="cl-card-media job">
        <img
          src={coverSrc}
          alt=""
          loading="lazy"
          decoding="async"
          className="cl-card-photo"
        />

        <span className="cl-photo-tag">{serviceLabel}</span>

        {mode === 'cleaner' && onToggleSave && (
          <button
            type="button"
            onClick={onToggleSave}
            aria-pressed={isSaved}
            aria-label={
              isSaved
                ? `Remove ${job.propertyName} from saved jobs`
                : `Save ${job.propertyName}`
            }
            className={`cl-heart-btn ${isSaved ? 'loved' : ''}`}
          >
            <Heart
              className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      <div className="cl-card-body no-portrait">
        <div className="cl-card-head">
          <h3 className="cl-card-title truncate">
            <span className="truncate">{job.propertyName || `${job.town} clean`}</span>
          </h3>
          <span className={`cl-tag ${statusTone}`}>{statusLabel}</span>
        </div>

        <p className="cl-meta">
          <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {job.town}
            {distanceMiles !== null ? ` · ${distanceMiles} mi` : ''}
          </span>
        </p>

        <p className="cl-meta">
          <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            {formatReadableDate(job.scheduledDate)}
            {job.timeWindow ? ` · ${job.timeWindow}` : ''}
          </span>
        </p>

        <div className="cl-tags">
          <span className="cl-tag">
            {job.beds} bd · {job.baths} ba
          </span>
          {estMinutes > 0 && (
            <span className="cl-tag">
              <Clock className="w-3 h-3" aria-hidden="true" />
              ~{formatDurationMinutes(estMinutes)}
            </span>
          )}
          {mode === 'customer' && applicants > 0 && (
            <span className="cl-tag blue">
              <Users className="w-3 h-3" aria-hidden="true" />
              {applicants} {applicants === 1 ? 'bid' : 'bids'}
            </span>
          )}
          {bestMatch && (
            <span className="cl-tag green">
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              Best match
            </span>
          )}
          {invited && <span className="cl-tag amber">Invited</span>}
        </div>

        <div className="cl-card-foot">
          <div className="cl-price">
            <strong>${Math.round(priceUsd)}</strong> {priceSuffix}
          </div>
          <button
            type="button"
            onClick={onOpen}
            className="cl-btn cl-btn-soft"
          >
            {actionLabel}
          </button>
        </div>
      </div>
    </article>
  );
}
