import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Heart,
  Lock,
  RotateCw,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import {
  type CleanerProfile,
  type CleanerRatingSummary,
  type HostType,
  type Job,
  type Property,
} from '../types/linx';
import type { PostJobInput } from './PostJobModal';
import { SafeImage } from './SafeImage';
import { TownInput, isValidTownValue, TOWN_INPUT_HINT } from './TownInput';
import { formatReadableDate, todayIsoDate } from '../lib/ical';
import { suggestedPropertyPriceUsd } from '../lib/turnoverPricing';

interface BookAgainQuickCardProps {
  hostType: HostType;
  favoriteCleaners: CleanerProfile[];
  starredCleanerIds: Set<string>;
  properties: Property[];
  hostJobs: Job[];
  ratingSummaryByCleaner: Record<string, CleanerRatingSummary>;
  onToggleFavorite: (cleanerUid: string) => void;
  onQuickBook: (input: PostJobInput) => Promise<string>;
  onCustomizeBooking: (
    cleaner: CleanerProfile,
    property?: Property,
    lastJob?: Job
  ) => void;
  onBrowseCleaners: () => void;
  onViewBookedJob: (jobId: string) => void;
}

interface BookedConfirmation {
  jobId: string;
  cleanerName: string;
  propertyName: string;
  scheduledDate: string;
  price: number;
}

const TIME_WINDOW_OPTIONS_STR = [
  '11:00 AM – 3:00 PM',
  '10:00 AM – 2:00 PM',
  '12:00 PM – 4:00 PM',
];

const TIME_WINDOW_OPTIONS_RESIDENTIAL = [
  '9:00 AM – 1:00 PM',
  '10:00 AM – 2:00 PM',
  '1:00 PM – 5:00 PM',
];

function getNextSaturdayIso(): string {
  const now = new Date();
  const day = now.getDay();
  const diff = day === 6 ? 7 : (6 - day + 7) % 7;
  return todayIsoDate(Math.max(1, diff));
}

export function BookAgainQuickCard({
  hostType,
  favoriteCleaners,
  starredCleanerIds,
  properties,
  hostJobs,
  ratingSummaryByCleaner,
  onToggleFavorite,
  onQuickBook,
  onCustomizeBooking,
  onBrowseCleaners,
  onViewBookedJob,
}: BookAgainQuickCardProps) {
  const isStr = hostType === 'str_host';

  const [selectedCleanerUid, setSelectedCleanerUid] = useState<string | null>(null);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('');
  const [fallbackTown, setFallbackTown] = useState<string>('Portland, ME');
  const [scheduledDate, setScheduledDate] = useState<string>(() => todayIsoDate(2));
  const [timeWindow, setTimeWindow] = useState<string>(
    isStr ? TIME_WINDOW_OPTIONS_STR[0] : TIME_WINDOW_OPTIONS_RESIDENTIAL[0]
  );
  const [price, setPrice] = useState<number>(185);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmation, setConfirmation] = useState<BookedConfirmation | null>(null);

  // Build quick history lookup per cleaner for smart pre-fill
  const historyByCleaner = useMemo(() => {
    const map: Record<
      string,
      {
        pastCleansCount: number;
        lastJob?: Job;
        defaultProperty?: Property;
      }
    > = {};

    for (const cleaner of favoriteCleaners) {
      const jobsWithCleaner = hostJobs
        .filter((j) => j.assignedCleanerId === cleaner.uid)
        .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate));
      const defaultProp = properties.find((p) => p.defaultCleanerId === cleaner.uid);
      map[cleaner.uid] = {
        pastCleansCount: jobsWithCleaner.filter(
          (j) => j.status === 'paid' || j.status === 'completed'
        ).length,
        lastJob: jobsWithCleaner[0],
        defaultProperty: defaultProp,
      };
    }
    return map;
  }, [favoriteCleaners, hostJobs, properties]);

  const selectedCleaner = useMemo(
    () => favoriteCleaners.find((c) => c.uid === selectedCleanerUid) || null,
    [favoriteCleaners, selectedCleanerUid]
  );

  // If the selected cleaner was removed from favorites or mode changed, clear stale selection
  useEffect(() => {
    if (selectedCleanerUid && !favoriteCleaners.some((c) => c.uid === selectedCleanerUid)) {
      setSelectedCleanerUid(null);
    }
  }, [favoriteCleaners, selectedCleanerUid]);

  // Reset default time window when host mode switches
  useEffect(() => {
    setTimeWindow(
      isStr ? TIME_WINDOW_OPTIONS_STR[0] : TIME_WINDOW_OPTIONS_RESIDENTIAL[0]
    );
  }, [isStr]);

  const quickDatePresets = useMemo(
    () => [
      { label: 'In 2 days', iso: todayIsoDate(2) },
      { label: 'In 4 days', iso: todayIsoDate(4) },
      { label: 'Next Sat', iso: getNextSaturdayIso() },
    ],
    []
  );

  // Click 1: Select a favorite cleaner and pre-populate smart defaults
  const handleSelectCleaner = (cleaner: CleanerProfile) => {
    if (selectedCleanerUid === cleaner.uid) {
      setSelectedCleanerUid(null);
      setErrorMsg('');
      return;
    }

    const hist = historyByCleaner[cleaner.uid];
    const matchedProp =
      hist?.defaultProperty ||
      (hist?.lastJob?.propertyId
        ? properties.find((p) => p.id === hist.lastJob?.propertyId)
        : undefined) ||
      properties[0];

    const suggestedPrice =
      hist?.lastJob && (hist.lastJob.agreedPrice > 0 || hist.lastJob.postedPrice > 0)
        ? hist.lastJob.agreedPrice > 0
          ? hist.lastJob.agreedPrice
          : hist.lastJob.postedPrice
        : matchedProp?.defaultPrice ||
          (matchedProp ? suggestedPropertyPriceUsd(matchedProp) : Math.max(120, Math.round(cleaner.hourlyGuide * 3.5)));

    setSelectedCleanerUid(cleaner.uid);
    setSelectedPropertyId(matchedProp?.id || '');
    setFallbackTown(matchedProp?.town || cleaner.homeTown || 'Portland, ME');
    setScheduledDate(todayIsoDate(2));
    setTimeWindow(
      hist?.lastJob?.timeWindow ||
        (isStr ? TIME_WINDOW_OPTIONS_STR[0] : TIME_WINDOW_OPTIONS_RESIDENTIAL[0])
    );
    setPrice(suggestedPrice);
    setErrorMsg('');
    setConfirmation(null);
  };

  const selectedProperty = useMemo(
    () => properties.find((p) => p.id === selectedPropertyId) || properties[0] || null,
    [properties, selectedPropertyId]
  );

  const handlePropertyChange = (nextPropId: string) => {
    setSelectedPropertyId(nextPropId);
    const prop = properties.find((p) => p.id === nextPropId);
    if (prop) {
      setPrice(prop.defaultPrice > 0 ? prop.defaultPrice : suggestedPropertyPriceUsd(prop));
    }
  };

  // Click 2: Confirm & Book immediately
  const handleConfirmTwoClickBook = async () => {
    if (!selectedCleaner) return;
    if (!scheduledDate) {
      setErrorMsg('Please pick a date before confirming.');
      return;
    }
    if (!selectedProperty && !isValidTownValue(fallbackTown)) {
      setErrorMsg(TOWN_INPUT_HINT);
      return;
    }
    const cleanPrice = Math.max(40, Math.min(5000, Math.round(Number(price) || 160)));
    setSubmitting(true);
    setErrorMsg('');

    try {
      const hist = historyByCleaner[selectedCleaner.uid];
      const prop = selectedProperty;
      const propertyName = prop
        ? prop.name
        : isStr
          ? `${fallbackTown} Coastal Rental`
          : `${fallbackTown} Residence`;
      const town = prop ? prop.town : fallbackTown;

      const payload: PostJobInput = {
        propertyId: prop?.id || '',
        propertyName,
        town,
        beds: prop?.beds ?? hist?.lastJob?.beds ?? 2,
        baths: prop?.baths ?? hist?.lastJob?.baths ?? 2,
        sqft: prop?.sqft ?? hist?.lastJob?.sqft ?? 1450,
        cleanType: isStr ? 'turnover' : hist?.lastJob?.cleanType || 'standard',
        scheduledDate,
        timeWindow,
        urgency: isStr ? 'same_day' : 'standard',
        postedPrice: cleanPrice,
        allowBids: false,
        source: 'manual',
        guestCheckoutNote: isStr ? 'Direct rebook invite for favorite turnover cleaner.' : '',
        notes:
          hist?.lastJob?.notes ||
          (isStr
            ? `Direct 2-click rebook with ${selectedCleaner.displayName}. Standard turnover reset.`
            : `Direct 2-click rebook with ${selectedCleaner.displayName}. Standard whole-home clean.`),
        invitedCleanerId: selectedCleaner.uid,
        invitedCleanerName: selectedCleaner.displayName,
        bookingType: 'direct_request',
        recurrence: 'one_time',
        flexibility: 'exact',
        streetAddress: prop?.streetAddress || `${town} address shared upon confirmation`,
        gateCode: prop?.gateCode || '',
        accessNotes: prop?.accessNotes || '',
      };

      const jobId = await onQuickBook(payload);
      setConfirmation({
        jobId,
        cleanerName: selectedCleaner.displayName,
        propertyName,
        scheduledDate,
        price: cleanPrice,
      });
      setSelectedCleanerUid(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not send booking invite. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const timeWindowOptions = isStr
    ? TIME_WINDOW_OPTIONS_STR
    : TIME_WINDOW_OPTIONS_RESIDENTIAL;

  return (
    <section
      aria-label="Book Again in Two Clicks"
      className="glass-panel rounded-3xl overflow-hidden"
    >
      {/* Header Row */}
      <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <RotateCw className="w-4 h-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-sm font-bold text-ink truncate">
            Quick Rebook
          </h2>
          <span className="text-xs font-mono tabular-nums text-ink-muted shrink-0">
            · {favoriteCleaners.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onBrowseCleaners}
          className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:text-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>All cleaners</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Confirmation Banner */}
      {confirmation && (
        <div className="mx-5 mb-4 px-4 py-3 bg-success-soft border border-success-line rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <CheckCircle2
              className="w-4 h-4 text-success shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="text-xs text-success leading-relaxed">
              <span className="font-semibold">Request sent!</span> Direct booking request sent to{' '}
              <span className="font-semibold">{confirmation.cleanerName}</span> for{' '}
              <span className="font-semibold">{confirmation.propertyName}</span> on{' '}
              <span className="font-mono tabular-nums font-medium">
                {formatReadableDate(confirmation.scheduledDate)}
              </span>{' '}
              (<span className="font-mono tabular-nums font-medium">${confirmation.price}</span>).
              Awaiting cleaner acceptance (24h window); street address &amp; gate code unlock only after acceptance.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onViewBookedJob(confirmation.jobId)}
              className="text-xs font-semibold text-success hover:text-success underline underline-offset-2 whitespace-nowrap cursor-pointer"
            >
              View Job
            </button>
            <button
              type="button"
              onClick={() => setConfirmation(null)}
              aria-label="Dismiss booking confirmation"
              className="p-1 text-success hover:text-success cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Click 1: Favorite Cleaner Tiles or Empty State */}
      {favoriteCleaners.length === 0 ? (
        <div className="px-5 pb-4">
          <div className="bg-surface-subtle/80 border border-dashed border-line-strong rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-medium text-ink-muted">
              Pin favorite cleaners to rebook in 2 clicks.
            </p>
            <button
              type="button"
              onClick={onBrowseCleaners}
              className="px-3.5 py-1.5 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              Browse Cleaners
            </button>
          </div>
        </div>
      ) : (
        <div className="px-5 pb-4 grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {favoriteCleaners.slice(0, 3).map((cleaner) => {
            const isSelected = selectedCleanerUid === cleaner.uid;
            const isStarred = starredCleanerIds.has(cleaner.uid);
            const summary = ratingSummaryByCleaner[cleaner.uid];
            const hist = historyByCleaner[cleaner.uid];
            const usualPrice =
              hist?.lastJob && (hist.lastJob.agreedPrice > 0 || hist.lastJob.postedPrice > 0)
                ? hist.lastJob.agreedPrice > 0
                  ? hist.lastJob.agreedPrice
                  : hist.lastJob.postedPrice
                : hist?.defaultProperty?.defaultPrice ||
                  properties[0]?.defaultPrice ||
                  (hist?.defaultProperty || properties[0]
                    ? suggestedPropertyPriceUsd((hist?.defaultProperty || properties[0])!)
                    : Math.max(120, Math.round(cleaner.hourlyGuide * 3.5)));

            return (
              <div
                key={cleaner.uid}
                className={`rounded-2xl border transition-all flex items-center justify-between gap-2.5 px-3.5 py-2.5 ${
                  isSelected
                    ? 'bg-accent-soft/85 border-accent ring-1 ring-accent/35 shadow-[0_0_24px_-6px_var(--linx-accent-line)]'
                    : 'glass-panel-glow'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectCleaner(cleaner)}
                  className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                >
                  <SafeImage
                    src={cleaner.photoUrl}
                    alt={cleaner.displayName}
                    fallbackLabel={cleaner.displayName}
                    variant="avatar"
                    initialsClassName="text-xs"
                    className="w-9 h-9 rounded-xl object-cover border border-line shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink truncate">
                      {cleaner.displayName}
                    </p>
                    <div className="flex items-center gap-x-1.5 text-xs text-ink-muted">
                      {summary && summary.reviewCount > 0 ? (
                        <span className="inline-flex items-center gap-0.5 font-mono tabular-nums font-medium text-ink">
                          <Star
                            className="w-2.5 h-2.5 text-warning fill-[#F59E0B]"
                            aria-hidden="true"
                          />
                          {summary.averageRating.toFixed(1)}
                        </span>
                      ) : (
                        <span>Solo</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-semibold text-ink">
                        ${usualPrice}
                      </span>
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(cleaner.uid)}
                    aria-label={
                      isStarred
                        ? `Remove ${cleaner.displayName} from favorites`
                        : `Save ${cleaner.displayName} to favorites`
                    }
                    className={`p-1.5 rounded-xl transition-colors cursor-pointer ${
                      isStarred
                        ? 'text-danger'
                        : 'text-ink-muted hover:text-danger'
                    }`}
                  >
                    <Heart
                      className={`w-3.5 h-3.5 ${isStarred ? 'fill-danger' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectCleaner(cleaner)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-full transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'bg-cta text-cta-ink'
                        : 'bg-surface-solid text-accent border border-accent-line hover:bg-accent-soft'
                    }`}
                  >
                    {isSelected ? (
                      <>
                        <Check className="w-3 h-3" aria-hidden="true" />
                        <span>Picked</span>
                      </>
                    ) : (
                      <span>Book</span>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Click 2: Inline Quick-Confirm Drawer */}
      {selectedCleaner && (
        <div className="border-t border-line bg-surface-subtle/85 backdrop-blur-md px-5 py-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-mono font-semibold text-accent">
                Step 2 of 2
              </span>
              <span className="text-line-strong" aria-hidden="true">
                ·
              </span>
              <p className="text-sm font-semibold text-ink truncate">
                Confirm direct invite for {selectedCleaner.displayName}
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onCustomizeBooking(
                    selectedCleaner,
                    selectedProperty || undefined,
                    historyByCleaner[selectedCleaner.uid]?.lastJob
                  )
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-ink transition-colors whitespace-nowrap cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Customize details</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedCleanerUid(null);
                  setErrorMsg('');
                }}
                aria-label="Cancel quick booking"
                className="p-1 text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            {/* Property or Town */}
            <div className="lg:col-span-3 space-y-1">
              <label
                htmlFor="quick-book-property"
                className="block text-xs font-medium text-ink-muted"
              >
                {properties.length > 0 ? (isStr ? 'Rental property' : 'Home') : 'City'}
              </label>
              {properties.length > 0 ? (
                <select
                  id="quick-book-property"
                  value={selectedProperty?.id || ''}
                  onChange={(e) => handlePropertyChange(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium bg-surface-solid border border-line-strong rounded-xl text-ink focus:outline-none focus:border-accent"
                >
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.town})
                    </option>
                  ))}
                </select>
              ) : (
                <TownInput
                  id="quick-book-property"
                  value={fallbackTown}
                  onChange={setFallbackTown}
                  extraLocations={selectedCleaner ? [selectedCleaner.homeTown, ...selectedCleaner.serviceTowns] : []}
                  placeholder="Saco, ME"
                  inputClassName="w-full px-3 py-2 text-base sm:text-xs font-medium bg-surface-solid border border-line-strong rounded-xl text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                />
              )}
            </div>

            {/* Date with Quick Presets */}
            <div className="lg:col-span-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="quick-book-date"
                  className="text-xs font-medium text-ink-muted inline-flex items-center gap-1"
                >
                  <Calendar className="w-3 h-3" aria-hidden="true" />
                  <span>Date</span>
                </label>
                <div className="flex items-center gap-1.5">
                  {quickDatePresets.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setScheduledDate(preset.iso)}
                      className={`text-xs font-medium px-1.5 py-0.5 rounded transition-colors cursor-pointer whitespace-nowrap ${
                        scheduledDate === preset.iso
                          ? 'bg-accent-soft text-accent'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="quick-book-date"
                aria-label="Select booking date"
                type="date"
                value={scheduledDate}
                min={todayIsoDate(0)}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink focus:outline-none focus:border-accent"
              />
            </div>

            {/* Time Window */}
            <div className="lg:col-span-2 space-y-1">
              <label
                htmlFor="quick-book-window"
                className="block text-xs font-medium text-ink-muted"
              >
                Window
              </label>
              <select
                id="quick-book-window"
                value={timeWindow}
                onChange={(e) => setTimeWindow(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink focus:outline-none focus:border-accent"
              >
                {timeWindowOptions.map((win) => (
                  <option key={win} value={win}>
                    {win}
                  </option>
                ))}
                {!timeWindowOptions.includes(timeWindow) && (
                  <option value={timeWindow}>{timeWindow}</option>
                )}
              </select>
            </div>

            {/* Price + Confirm CTA */}
            <div className="lg:col-span-3 flex items-end gap-2">
              <div className="w-24 shrink-0 space-y-1">
                <label
                  htmlFor="quick-book-price"
                  className="block text-xs font-medium text-ink-muted"
                >
                  Pay ($)
                </label>
                <input
                  id="quick-book-price"
                  type="number"
                  min={40}
                  max={5000}
                  step={5}
                  value={price}
                  onChange={(e) => setPrice(Number(e.target.value))}
                  className="w-full px-2.5 py-2 text-xs font-mono tabular-nums font-semibold bg-surface-solid border border-line-strong rounded-xl text-ink focus:outline-none focus:border-accent"
                />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmTwoClickBook}
                className="flex-1 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover disabled:opacity-60 rounded-full shadow-[0_2px_8px_rgba(9,9,11,0.18)] transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer"
              >
                {submitting
                  ? 'Booking...'
                  : `Book ${selectedCleaner.displayName.split(' ')[0]}`}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-accent shrink-0" aria-hidden="true" />
              <span>Address &amp; door code unlock after acceptance</span>
            </span>
            {errorMsg && <span className="text-danger font-medium">{errorMsg}</span>}
          </div>
        </div>
      )}
    </section>
  );
}
