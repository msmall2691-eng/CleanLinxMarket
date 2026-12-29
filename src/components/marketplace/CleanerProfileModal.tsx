import { useEffect, useRef } from 'react';
import {
  BadgeCheck,
  CalendarDays,
  Check,
  Heart,
  MapPin,
  ShieldCheck,
  Star,
  X,
  Zap,
} from 'lucide-react';
import {
  CLEANER_SERVICE_OPTIONS,
  DAY_LABELS,
  type CleanerProfile,
  type CleanerRatingSummary,
  type CleanerReview,
} from '../../types/linx';
import { SafeImage } from '../SafeImage';
import { cardBackdropFor } from './cardMedia';

interface CleanerProfileModalProps {
  cleaner: CleanerProfile | null;
  isOwnProfile?: boolean;
  distanceMiles?: number | null;
  ratingSummary?: CleanerRatingSummary;
  reviews?: CleanerReview[];
  isSaved: boolean;
  onToggleSave?: () => void;
  onBook: (cleaner: CleanerProfile) => void;
  onInspectInsurance?: (cleaner: CleanerProfile) => void;
  onClose: () => void;
}

export function CleanerProfileModal({
  cleaner,
  isOwnProfile = false,
  distanceMiles = null,
  ratingSummary,
  reviews = [],
  isSaved,
  onToggleSave,
  onBook,
  onInspectInsurance,
  onClose,
}: CleanerProfileModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (cleaner) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [cleaner]);

  if (!cleaner) {
    return <dialog ref={dialogRef} className="cl-dialog" aria-label="Cleaner profile" />;
  }

  const isInstantBook =
    cleaner.bookingMode === 'instant' || cleaner.bookingMode === 'both';
  const canBook = !isOwnProfile && cleaner.payoutsReady !== false;
  const coverSrc = cardBackdropFor(cleaner.uid || cleaner.displayName);
  const services = (cleaner.servicesOffered || []).map(
    (key) => CLEANER_SERVICE_OPTIONS.find((item) => item.key === key)?.label || key
  );
  const featuredReview = reviews.find((rev) => rev.comment && rev.comment.trim()) || reviews[0];
  const cleansCount = cleaner.completedJobsCount || 0;

  return (
    <dialog
      ref={dialogRef}
      className="cl-dialog"
      aria-labelledby="cl-profile-dialog-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          dialogRef.current?.close();
        }
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="cl-dialog-head">
        <h1 id="cl-profile-dialog-title">Cleaner profile</h1>
        <button
          type="button"
          className="cl-dialog-close"
          aria-label="Close cleaner profile"
          onClick={() => dialogRef.current?.close()}
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="cl-dialog-body p-0">
        <div className="relative h-40 bg-surface-muted">
          <img
            src={coverSrc}
            alt=""
            className="w-full h-full object-cover"
          />
          {isInstantBook && cleaner.payoutsReady !== false && (
            <span className="cl-instant-pill">
              <Zap className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              Instant book
            </span>
          )}
          {!isOwnProfile && onToggleSave && (
            <button
              type="button"
              onClick={onToggleSave}
              aria-pressed={isSaved}
              aria-label={
                isSaved
                  ? `Remove ${cleaner.displayName} from saved`
                  : `Save ${cleaner.displayName}`
              }
              className={`cl-heart-btn ${isSaved ? 'loved' : ''}`}
            >
              <Heart
                className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`}
                aria-hidden="true"
              />
            </button>
          )}
          <div className="cl-portrait">
            <SafeImage
              src={cleaner.photoUrl}
              alt={cleaner.displayName}
              fallbackLabel={cleaner.displayName}
              variant="avatar"
              initialsClassName="text-xl font-bold"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        <div className="px-6 pt-12 pb-6 space-y-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-ink flex items-center gap-1.5">
                <span>{cleaner.displayName}</span>
                {cleaner.idVerified && (
                  <BadgeCheck
                    className="cl-verified-icon w-5 h-5"
                    aria-label="ID verified"
                  />
                )}
              </h2>
              {ratingSummary && ratingSummary.reviewCount > 0 ? (
                <span className="cl-rating">
                  <Star
                    className="w-4 h-4 fill-current"
                    style={{ color: 'var(--cl-star)' }}
                    aria-hidden="true"
                  />
                  <strong>{ratingSummary.averageRating.toFixed(2)}</strong>
                  <span>
                    ({ratingSummary.reviewCount}{' '}
                    {ratingSummary.reviewCount === 1 ? 'review' : 'reviews'})
                  </span>
                </span>
              ) : (
                <span className="text-sm text-ink-muted">New on CleanLinx</span>
              )}
            </div>
            <p className="cl-meta">
              <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {cleaner.homeTown}
                {distanceMiles !== null ? ` · ${distanceMiles} mi away` : ''}
                {cleaner.serviceTowns.length > 1
                  ? ` · Serves ${cleaner.serviceTowns.length} towns`
                  : ''}
              </span>
            </p>
          </div>

          <div className="cl-stats-grid">
            <div>
              <strong>{cleansCount}</strong>
              <span>Cleanings</span>
            </div>
            <div>
              <strong>
                {cleaner.yearsExperience > 0 ? `${cleaner.yearsExperience} yrs` : 'Solo'}
              </strong>
              <span>Experience</span>
            </div>
            <div>
              <strong>${cleaner.hourlyGuide}/hr</strong>
              <span>Hourly guide</span>
            </div>
          </div>

          {cleaner.bio && (
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-ink">About</h3>
              <p className="text-sm text-ink-secondary leading-relaxed">{cleaner.bio}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {cleaner.idVerified && (
              <span className="cl-tag green">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                ID verified
              </span>
            )}
            {cleaner.backgroundCheckStatus === 'verified' && (
              <span className="cl-tag green">
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                Background checked
              </span>
            )}
            {cleaner.insuranceStatus === 'verified' && (
              <button
                type="button"
                className="cl-tag green cursor-pointer border-0"
                onClick={() => onInspectInsurance?.(cleaner)}
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Insured &amp; bonded
              </button>
            )}
            <span className="cl-tag">
              {cleaner.bringsSupplies ? 'Brings own supplies' : 'Uses home supplies'}
            </span>
            {cleaner.languages.length > 0 && (
              <span className="cl-tag">{cleaner.languages.join(', ')}</span>
            )}
          </div>

          {services.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-ink">Services offered</h3>
              <div className="flex flex-wrap gap-1.5">
                {services.map((label) => (
                  <span key={label} className="cl-tag">
                    {label}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-accent" aria-hidden="true" />
              Weekly availability
            </h3>
            <div className="cl-day-strip">
              {DAY_LABELS.map((day) => {
                const slot = cleaner.availability?.[day.key] || 'Off';
                const isOpen = Boolean(slot && slot.toLowerCase() !== 'off');
                return (
                  <div
                    key={day.key}
                    className={`cl-day-pill ${isOpen ? 'open' : ''}`}
                    title={`${day.full}: ${slot}`}
                  >
                    <div>{day.short}</div>
                    <div className="text-xs font-normal mt-0.5 truncate">
                      {isOpen ? 'Open' : 'Off'}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="cl-notice">
              {cleaner.payoutsReady === false
                ? 'This cleaner is finishing Stripe payout verification and cannot be booked yet.'
                : isInstantBook
                  ? 'Instant book is enabled when your property, service, and requested time match their open calendar.'
                  : 'Booking requests are sent directly to this cleaner for confirmation before payment is finalized.'}
            </div>
          </div>

          {featuredReview && (
            <div className="space-y-1.5 rounded-2xl border border-line p-4 bg-surface-subtle">
              <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                <span className="font-bold text-ink">Featured review</span>
                <span className="inline-flex items-center gap-1 font-bold text-ink">
                  <Star
                    className="w-3.5 h-3.5 fill-current"
                    style={{ color: 'var(--cl-star)' }}
                    aria-hidden="true"
                  />
                  {featuredReview.rating.toFixed(1)}
                </span>
              </div>
              {featuredReview.comment && (
                <p className="text-sm text-ink-secondary leading-relaxed">
                  “{featuredReview.comment}”
                </p>
              )}
              <p className="text-xs text-ink-muted">
                — {featuredReview.hostName || 'Verified customer'}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="cl-dialog-foot">
        <div className="cl-price">
          <strong>${cleaner.hourlyGuide}</strong>/hr
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="cl-btn cl-btn-outline"
            onClick={() => dialogRef.current?.close()}
          >
            Close
          </button>
          {canBook && (
            <button
              type="button"
              className="cl-btn cl-btn-primary"
              onClick={() => {
                dialogRef.current?.close();
                onBook(cleaner);
              }}
            >
              {isInstantBook ? 'Book now' : 'Request booking'}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
