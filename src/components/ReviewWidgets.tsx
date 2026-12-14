import React, { useState } from 'react';
import { Check, Star } from 'lucide-react';
import {
  CLEAN_TYPE_LABELS,
  FIELD_LIMITS,
  type CleanerRatingSummary,
  type CleanerReview,
  type HostType,
} from '../types/linx';
import { RATING_LABELS } from '../lib/reviews';
import { formatReadableDate } from '../lib/ical';

export interface ReviewFormSubmission {
  rating: number;
  thoroughnessRating: number;
  punctualityRating: number;
  communicationRating: number;
  wouldRebook: boolean;
  comment: string;
}

export function StarRatingDisplay({
  rating,
  size = 'sm',
}: {
  rating: number;
  size?: 'xs' | 'sm' | 'md';
}) {
  const rounded = Math.round(rating);
  const iconClass =
    size === 'xs' ? 'w-3 h-3' : size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  return (
    <span
      className="inline-flex items-center gap-0.5 shrink-0"
      aria-label={`${rating.toFixed(1)} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`${iconClass} ${
            n <= rounded
              ? 'fill-[#F59E0B] text-[#F59E0B]'
              : 'fill-transparent text-[#D4D4D8]'
          }`}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

export function InteractiveStarPicker({
  value,
  onChange,
  label,
  size = 'md',
}: {
  value: number;
  onChange: (next: number) => void;
  label: string;
  size?: 'sm' | 'md';
}) {
  const [hovered, setHovered] = useState<number>(0);
  const active = hovered || value;
  const iconClass = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex items-center gap-1"
      onMouseLeave={() => setHovered(0)}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const filled = n <= active;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} ${n === 1 ? 'star' : 'stars'} — ${RATING_LABELS[n]}`}
            onMouseEnter={() => setHovered(n)}
            onClick={() => onChange(n)}
            className="p-0.5 rounded focus-visible:outline-2 focus-visible:outline-accent transition-transform hover:scale-110 cursor-pointer"
          >
            <Star
              className={`${iconClass} transition-colors ${
                filled
                  ? 'fill-[#F59E0B] text-[#F59E0B]'
                  : 'fill-transparent text-[#D4D4D8] hover:text-[#F59E0B]'
              }`}
              aria-hidden="true"
            />
          </button>
        );
      })}
    </div>
  );
}

export function CleanerReviewForm({
  cleanerName,
  hostType,
  submitting,
  onSubmit,
}: {
  cleanerName: string;
  hostType: HostType;
  submitting: boolean;
  onSubmit: (submission: ReviewFormSubmission) => Promise<void>;
}) {
  const [rating, setRating] = useState<number>(5);
  const [thoroughnessRating, setThoroughnessRating] = useState<number>(5);
  const [punctualityRating, setPunctualityRating] = useState<number>(5);
  const [communicationRating, setCommunicationRating] = useState<number>(5);
  const [subRatingsTouched, setSubRatingsTouched] = useState<boolean>(false);
  const [wouldRebook, setWouldRebook] = useState<boolean>(true);
  const [comment, setComment] = useState<string>('');

  const handleOverallChange = (next: number) => {
    setRating(next);
    if (!subRatingsTouched) {
      setThoroughnessRating(next);
      setPunctualityRating(next);
      setCommunicationRating(next);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      rating,
      thoroughnessRating,
      punctualityRating,
      communicationRating,
      wouldRebook,
      comment: comment.trim(),
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-4 space-y-4"
    >
      <div className="space-y-1">
        <p className="text-sm font-bold text-ink">
          Rate &amp; Review {cleanerName}
        </p>
        <p className="text-xs text-ink-muted">
          Verified review shown on {cleanerName.split(' ')[0]}&apos;s public profile without
          your street address.
        </p>
      </div>

      {/* Overall Rating */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-xs font-semibold text-ink">Overall rating</span>
        <div className="flex items-center gap-2.5">
          <InteractiveStarPicker
            value={rating}
            onChange={handleOverallChange}
            label="Overall rating"
            size="md"
          />
          <span className="text-xs font-mono tabular-nums font-medium text-ink-secondary min-w-[105px] text-right">
            {rating}.0 · {RATING_LABELS[rating]}
          </span>
        </div>
      </div>

      {/* Three Practical Cleaning Dimensions */}
      <div className="pt-3 border-t border-line space-y-2">
        {[
          {
            label: 'Thoroughness',
            hint: hostType === 'str_host' ? 'Linens, kitchen & guest readiness' : 'Kitchen, baths & details',
            value: thoroughnessRating,
            setter: setThoroughnessRating,
          },
          {
            label: 'Punctuality',
            hint: hostType === 'str_host' ? 'Hit the turnover window' : 'Arrived on time',
            value: punctualityRating,
            setter: setPunctualityRating,
          },
          {
            label: 'Communication',
            hint: 'On My Way & job messages',
            value: communicationRating,
            setter: setCommunicationRating,
          },
        ].map((dim) => (
          <div key={dim.label} className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ink">{dim.label}</p>
              <p className="text-[11px] text-ink-muted truncate">{dim.hint}</p>
            </div>
            <InteractiveStarPicker
              value={dim.value}
              onChange={(next) => {
                setSubRatingsTouched(true);
                dim.setter(next);
              }}
              label={`${dim.label} rating`}
              size="sm"
            />
          </div>
        ))}
      </div>

      {/* Would Book Again Toggle */}
      <div className="pt-3 border-t border-line flex items-center justify-between gap-3">
        <span className="text-xs font-semibold text-ink">
          Would you book {cleanerName.split(' ')[0]} again?
        </span>
        <div className="inline-flex items-center gap-1 p-0.5 bg-surface-muted/80 backdrop-blur-sm border border-line-soft rounded-xl">
          <button
            type="button"
            onClick={() => setWouldRebook(true)}
            className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              wouldRebook ? 'bg-surface-solid text-[#059669] dark:text-emerald-400 shadow-xs' : 'text-ink-muted'
            }`}
          >
            Yes
          </button>
          <button
            type="button"
            onClick={() => setWouldRebook(false)}
            className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              !wouldRebook ? 'bg-surface-solid text-ink shadow-xs' : 'text-ink-muted'
            }`}
          >
            No
          </button>
        </div>
      </div>

      {/* Written Review */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-xs text-ink-muted">
          <label htmlFor="cleaner-review-comment" className="font-semibold text-ink">
            Written review
          </label>
          <span className="font-mono tabular-nums text-[11px]">
            {comment.length}/{FIELD_LIMITS.reviewComment}
          </span>
        </div>
        <textarea
          id="cleaner-review-comment"
          rows={3}
          maxLength={FIELD_LIMITS.reviewComment}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={
            hostType === 'str_host'
              ? 'How did the turnover go? Mention linen staging, timing before check-in, or details guests noticed...'
              : 'Share what stood out — kitchen and bath detail, respect for house notes, or communication...'
          }
          className="w-full px-3.5 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink resize-none"
        />
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={submitting}
          className="px-5 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] disabled:opacity-50 transition-all whitespace-nowrap cursor-pointer"
        >
          {submitting ? 'Publishing Review...' : 'Publish Verified Review'}
        </button>
      </div>
    </form>
  );
}

export function CleanerRatingBreakdown({
  summary,
}: {
  summary: CleanerRatingSummary;
}) {
  if (summary.reviewCount === 0) {
    return (
      <p className="text-xs text-ink-muted">
        No verified reviews yet. Reviews appear here after completed cleans.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
      <div>
        <p className="text-ink-muted">Thoroughness</p>
        <p className="font-mono tabular-nums text-sm font-bold text-ink mt-0.5">
          {summary.thoroughnessAvg.toFixed(1)} / 5
        </p>
      </div>
      <div>
        <p className="text-ink-muted">Punctuality</p>
        <p className="font-mono tabular-nums text-sm font-bold text-ink mt-0.5">
          {summary.punctualityAvg.toFixed(1)} / 5
        </p>
      </div>
      <div>
        <p className="text-ink-muted">Communication</p>
        <p className="font-mono tabular-nums text-sm font-bold text-ink mt-0.5">
          {summary.communicationAvg.toFixed(1)} / 5
        </p>
      </div>
      <div>
        <p className="text-ink-muted">Would rebook</p>
        <p className="font-mono tabular-nums text-sm font-bold text-[#059669] dark:text-emerald-400 mt-0.5">
          {summary.wouldRebookPct}%
        </p>
      </div>
    </div>
  );
}

export function ReviewCard({
  review,
  compact = false,
}: {
  review: CleanerReview;
  compact?: boolean;
}) {
  return (
    <div className={compact ? 'py-3 space-y-1.5' : 'py-4 space-y-2'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          <StarRatingDisplay rating={review.rating} size="xs" />
          <span className="font-mono tabular-nums font-bold text-ink">
            {review.rating.toFixed(1)}
          </span>
          <span aria-hidden="true" className="text-ink-muted">·</span>
          <span className="font-semibold text-ink">{review.hostName}</span>
          <span aria-hidden="true" className="text-ink-muted">·</span>
          <span className="text-ink-muted">{review.town}</span>
        </div>
        <span className="font-mono tabular-nums text-[11px] text-ink-muted">
          {formatReadableDate(review.completedDate)}
        </span>
      </div>

      {review.comment && (
        <p className="text-xs sm:text-sm text-ink leading-relaxed">
          &ldquo;{review.comment}&rdquo;
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-ink-muted">
        <span>{review.hostType === 'str_host' ? 'Rental Host' : 'Homeowner'}</span>
        <span aria-hidden="true">·</span>
        <span>{CLEAN_TYPE_LABELS[review.cleanType]}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">
          Thoroughness {review.thoroughnessRating} · Punctuality {review.punctualityRating} · Comm {review.communicationRating}
        </span>
        {review.wouldRebook && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-semibold text-[#059669] dark:text-emerald-400">
              <Check className="w-3 h-3" aria-hidden="true" />
              Would book again
            </span>
          </>
        )}
      </div>
    </div>
  );
}
