import { BadgeCheck, Heart, MapPin, Star, Zap } from 'lucide-react';
import {
  CLEANER_SERVICE_OPTIONS,
  type CleanerProfile,
  type CleanerRatingSummary,
} from '../../types/linx';
import { SafeImage } from '../SafeImage';
import { cardBackdropFor } from './cardMedia';

interface CleanerMarketplaceCardProps {
  cleaner: CleanerProfile;
  isOwnProfile?: boolean;
  distanceMiles?: number | null;
  ratingSummary?: CleanerRatingSummary;
  isSaved: boolean;
  onToggleSave?: () => void;
  onViewProfile: () => void;
}

export function CleanerMarketplaceCard({
  cleaner,
  isOwnProfile = false,
  distanceMiles = null,
  ratingSummary,
  isSaved,
  onToggleSave,
  onViewProfile,
}: CleanerMarketplaceCardProps) {
  const isInstantBook =
    cleaner.bookingMode === 'instant' || cleaner.bookingMode === 'both';
  const serviceLabels = (cleaner.servicesOffered || [])
    .map((key) => CLEANER_SERVICE_OPTIONS.find((item) => item.key === key)?.label || key)
    .filter(Boolean);
  const visibleServices = serviceLabels.slice(0, 2);
  const extraServices = serviceLabels.length > 2 ? serviceLabels.length - 2 : 0;
  const coverSrc = cardBackdropFor(cleaner.uid || cleaner.displayName);

  return (
    <article className="cl-card">
      <div className="cl-card-media">
        <img
          src={coverSrc}
          alt=""
          loading="lazy"
          decoding="async"
          className="cl-card-photo"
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
                ? `Remove ${cleaner.displayName} from favorites`
                : `Save ${cleaner.displayName} to favorites`
            }
            title={isSaved ? 'Saved in Book Again favorites' : 'Save to Book Again favorites'}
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
            initialsClassName="text-lg font-bold"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      <div className="cl-card-body">
        <div className="cl-card-head">
          <h3 className="cl-card-title truncate">
            <span className="truncate">{cleaner.displayName}</span>
            {cleaner.idVerified && (
              <BadgeCheck
                className="cl-verified-icon w-5 h-5"
                aria-label="ID verified cleaner"
              />
            )}
          </h3>

          <div className="cl-rating">
            {ratingSummary && ratingSummary.reviewCount > 0 ? (
              <>
                <Star
                  className="w-4 h-4 fill-current"
                  style={{ color: 'var(--cl-star)' }}
                  aria-hidden="true"
                />
                <strong>{ratingSummary.averageRating.toFixed(2)}</strong>
                <span>({ratingSummary.reviewCount})</span>
              </>
            ) : (
              <span>New</span>
            )}
          </div>
        </div>

        <p className="cl-meta">
          <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {cleaner.homeTown}
            {distanceMiles !== null ? ` · ${distanceMiles} mi` : ''}
            {isOwnProfile ? ' · Your profile' : ''}
          </span>
        </p>

        <div className="cl-tags">
          {visibleServices.length > 0 ? (
            <>
              {visibleServices.map((label) => (
                <span key={label} className="cl-tag">
                  {label}
                </span>
              ))}
              {extraServices > 0 && (
                <span
                  className="cl-tag"
                  title={serviceLabels.slice(2).join(', ')}
                >
                  +{extraServices}
                </span>
              )}
            </>
          ) : (
            <span className="cl-tag">
              {cleaner.bringsSupplies ? 'Brings supplies' : 'Home supplies'}
            </span>
          )}
          {cleaner.insuranceStatus === 'verified' && (
            <span className="cl-tag green">Insured</span>
          )}
        </div>

        <div className="cl-card-foot">
          <div className="cl-price">
            <strong>${cleaner.hourlyGuide}</strong>/hr
          </div>
          <button
            type="button"
            onClick={onViewProfile}
            className="cl-btn cl-btn-soft"
          >
            View profile
          </button>
        </div>
      </div>
    </article>
  );
}
