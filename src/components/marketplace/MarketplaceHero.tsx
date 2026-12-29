import { CalendarDays, MapPin, Search, Sparkles } from 'lucide-react';
import { NEW_ENGLAND_LOCATIONS } from '../../types/linx';
import { CoastalHeroScene, HeroSparkle } from '../brand/CoastalHeroScene';

export interface MarketplaceServiceOption {
  value: string;
  label: string;
}

export const DEFAULT_SERVICE_OPTIONS: MarketplaceServiceOption[] = [
  { value: 'all', label: 'All services' },
  { value: 'standard', label: 'Standard clean' },
  { value: 'deep', label: 'Deep clean' },
  { value: 'move_out', label: 'Move-in / move-out' },
  { value: 'turnover', label: 'Rental turnover' },
  { value: 'commercial', label: 'Office / commercial' },
];

interface MarketplaceHeroProps {
  title: string;
  subtitlePrefix: string;
  inlineActionLabel?: string;
  subtitleSuffix?: string;
  onInlineAction?: () => void;
  location: string;
  onLocationChange: (value: string) => void;
  locationOptions?: readonly string[];
  allowAllLocations?: boolean;
  service: string;
  onServiceChange: (value: string) => void;
  serviceOptions?: MarketplaceServiceOption[];
  date: string;
  onDateChange: (value: string) => void;
  minDate?: string;
  onSearch?: () => void;
  searchLabel?: string;
}

export function MarketplaceHero({
  title,
  subtitlePrefix,
  inlineActionLabel,
  subtitleSuffix = '',
  onInlineAction,
  location,
  onLocationChange,
  locationOptions = NEW_ENGLAND_LOCATIONS,
  allowAllLocations = false,
  service,
  onServiceChange,
  serviceOptions = DEFAULT_SERVICE_OPTIONS,
  date,
  onDateChange,
  minDate,
  onSearch,
  searchLabel = 'Search',
}: MarketplaceHeroProps) {
  const uniqueLocations = Array.from(
    new Set(
      [location, ...locationOptions].filter((item) => item && item !== 'All')
    )
  );

  return (
    <section className="cl-hero" aria-label={title}>
      <CoastalHeroScene className="cl-hero-scene" />

      <div className="cl-hero-intro">
        <h1 className="cl-hero-title" tabIndex={-1}>
          <span>{title}</span>
          <HeroSparkle className="w-8 h-8" />
        </h1>
        <p className="cl-hero-sub">
          {subtitlePrefix}
          {inlineActionLabel && onInlineAction && (
            <>
              {' '}
              <button
                type="button"
                className="cl-inline-link"
                onClick={onInlineAction}
              >
                {inlineActionLabel}
              </button>
            </>
          )}
          {subtitleSuffix ? ` ${subtitleSuffix}` : ''}
        </p>
      </div>

      <form
        className="cl-searchbar"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch?.();
        }}
      >
        <div className="cl-field-seg">
          <MapPin className="cl-field-icon w-5 h-5" aria-hidden="true" />
          <div className="cl-field-body">
            <label htmlFor="cl-hero-location" className="cl-field-label">
              Location
            </label>
            <select
              id="cl-hero-location"
              className="cl-field-control"
              value={location}
              onChange={(event) => onLocationChange(event.target.value)}
            >
              {allowAllLocations && <option value="All">All New England</option>}
              {uniqueLocations.map((town) => (
                <option key={town} value={town}>
                  {town}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="cl-field-seg">
          <Sparkles className="cl-field-icon w-5 h-5" aria-hidden="true" />
          <div className="cl-field-body">
            <label htmlFor="cl-hero-service" className="cl-field-label">
              Service type
            </label>
            <select
              id="cl-hero-service"
              className="cl-field-control"
              value={service}
              onChange={(event) => onServiceChange(event.target.value)}
            >
              {serviceOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="cl-field-seg">
          <CalendarDays className="cl-field-icon w-5 h-5" aria-hidden="true" />
          <div className="cl-field-body">
            <label htmlFor="cl-hero-date" className="cl-field-label">
              Date
            </label>
            <input
              id="cl-hero-date"
              type="date"
              min={minDate}
              className="cl-field-control"
              value={date}
              aria-label="Preferred cleaning date"
              onChange={(event) => onDateChange(event.target.value)}
            />
          </div>
        </div>

        <button type="submit" className="cl-search-btn">
          <Search className="w-4 h-4" aria-hidden="true" />
          <span>{searchLabel}</span>
        </button>
      </form>
    </section>
  );
}
