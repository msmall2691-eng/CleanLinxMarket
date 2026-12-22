import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, ChevronDown, ChevronUp, Clock, ShieldCheck } from 'lucide-react';
import {
  confirmWeeklyAvailability,
  saveCleanerProfile,
} from '../services/linxFirestore';
import {
  CLEANER_BOOKING_MODE_LABELS,
  CLEANER_SERVICE_OPTIONS,
  DAY_LABELS,
  FIELD_LIMITS,
  getEffectiveCleanerBookingMode,
  type CleanerBackgroundCheckStatus,
  type CleanerBookingMode,
  type CleanerProfile,
  type CleanerReview,
  type DayKey,
  type WeeklyAvailability,
} from '../types/linx';
import { ASSETS } from '../data/assets';
import { DEFAULT_WEEKLY_AVAILABILITY } from '../data/availability';
import { todayIsoDate } from '../lib/ical';
import { computeCleanerRatingSummary } from '../lib/reviews';
import { SafeImage } from './SafeImage';
import { IdVerificationCard } from './IdVerificationCard';
import { TownInput, formatTownValue, isValidTownValue, TOWN_INPUT_HINT } from './TownInput';
import {
  CleanerRatingBreakdown,
  ReviewCard,
  StarRatingDisplay,
} from './ReviewWidgets';
import { CleanerCertificationsBadge } from './CleanerCertificationsBadge';
import { CleanerCertificationsModal } from './CleanerCertificationsModal';

interface CleanerProfileViewProps {
  uid: string;
  defaultName: string;
  profile: CleanerProfile | null;
  completedJobsCount: number;
  reviews?: CleanerReview[];
  bgCheckPending?: boolean;
  bgCheckReferenceId?: string;
  googleCalendarConnected?: boolean;
  onOpenBackgroundCheckModal?: () => void;
  onOpenInsuranceModal?: () => void;
  onOpenGoogleCalendar?: () => void;
  onSaved: () => Promise<void>;
  /** Called after the cleaner uploads an ID photo. */
  onIdSubmitted?: () => void;
}

const PHOTO_PRESETS = [
  { label: 'Portrait A', url: ASSETS.marenPortrait },
  { label: 'Portrait B', url: ASSETS.devonPortrait },
  { label: 'Portrait C', url: ASSETS.sofiaPortrait },
];

const HOUR_PRESETS = ['08:00 – 16:00', '09:00 – 15:00', '10:00 – 16:30', 'Off'];

function daysSince(isoDate: string): number {
  if (!isoDate) return 99;
  const then = new Date(isoDate + 'T00:00:00').getTime();
  if (Number.isNaN(then)) return 99;
  return Math.floor((Date.now() - then) / (1000 * 60 * 60 * 24));
}

export function CleanerProfileView({
  uid,
  defaultName,
  profile,
  completedJobsCount,
  reviews = [],
  bgCheckPending = false,
  bgCheckReferenceId,
  googleCalendarConnected = false,
  onOpenBackgroundCheckModal,
  onOpenInsuranceModal,
  onOpenGoogleCalendar,
  onSaved,
  onIdSubmitted,
}: CleanerProfileViewProps) {
  const ratingSummary = useMemo(() => computeCleanerRatingSummary(reviews), [reviews]);
  const splitDefault = (profile?.displayName || defaultName).split(' ');
  const [firstName, setFirstName] = useState(splitDefault[0] || '');
  const [lastName, setLastName] = useState(splitDefault.slice(1).join(' ') || '');
  const [businessName, setBusinessName] = useState(profile?.businessName || '');
  const displayName = `${firstName} ${lastName}`.trim() || defaultName;
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    personal: true,
    services: true,
    booking: true,
    verification: true,
    availability: true,
  });
  const toggleSection = (key: string) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  const [photoUrl, setPhotoUrl] = useState(profile?.photoUrl || ASSETS.marenPortrait);
  const [homeTown, setHomeTown] = useState(profile?.homeTown || 'Portland, ME');
  const [serviceTowns, setServiceTowns] = useState<string[]>(
    profile?.serviceTowns || ['Portland, ME', 'South Portland, ME', 'Kennebunkport, ME', 'Portsmouth, NH']
  );
  const [serviceTownDraft, setServiceTownDraft] = useState('');
  const [yearsExperience, setYearsExperience] = useState(String(profile?.yearsExperience ?? 4));
  const [languagesText, setLanguagesText] = useState(
    (profile?.languages || ['English']).join(', ')
  );
  const [bringsSupplies, setBringsSupplies] = useState(profile?.bringsSupplies ?? true);
  const [supplyNotes, setSupplyNotes] = useState(
    profile?.supplyNotes || 'HEPA vacuum, unscented sprays, microfiber cloths.'
  );
  const [bio, setBio] = useState(
    profile?.bio ||
      'Independent solo cleaner serving New England homeowners and vacation rentals.'
  );
  const [referencesText, setReferencesText] = useState(
    (profile?.references || ['Portland, ME homeowner — "Consistent and thorough every visit."']).join('\n')
  );
  const idVerified = Boolean(profile?.idVerified);
  const backgroundCheckStatus: CleanerBackgroundCheckStatus =
    profile?.backgroundCheckStatus || 'none';
  const insuranceStatus = profile?.insuranceStatus || 'none';
  const [availability, setAvailability] = useState<WeeklyAvailability>(
    profile?.availability || DEFAULT_WEEKLY_AVAILABILITY
  );
  const [availabilityUpdatedAt, setAvailabilityUpdatedAt] = useState(
    profile?.availabilityUpdatedAt || todayIsoDate(-8)
  );
  const [hourlyGuide, setHourlyGuide] = useState(String(profile?.hourlyGuide ?? 50));
  const [serviceRadiusMiles, setServiceRadiusMiles] = useState(
    String(profile?.serviceRadiusMiles ?? 25)
  );
  const [minBookingHours, setMinBookingHours] = useState(
    String(profile?.minBookingHours ?? 2)
  );
  const [servicesOffered, setServicesOffered] = useState<string[]>(
    profile?.servicesOffered && profile.servicesOffered.length > 0
      ? profile.servicesOffered
      : ['residential', 'airbnb_turnover']
  );
  const [ecoCertified, setEcoCertified] = useState<boolean>(Boolean(profile?.ecoCertified));
  const [deepCertified, setDeepCertified] = useState<boolean>(Boolean(profile?.deepCertified));
  const [oshaCertified, setOshaCertified] = useState<boolean>(Boolean(profile?.oshaCertified));
  const [bookingMode, setBookingMode] = useState<CleanerBookingMode>(
    getEffectiveCleanerBookingMode(profile)
  );
  const [marketplaceActive, setMarketplaceActive] = useState<boolean>(
    profile?.marketplaceActive !== false
  );
  const [showCertModal, setShowCertModal] = useState<boolean>(false);

  const [saving, setSaving] = useState(false);
  const [confirmingHours, setConfirmingHours] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    const parts = profile.displayName.split(' ');
    setFirstName(parts[0] || '');
    setLastName(parts.slice(1).join(' ') || '');
    setBusinessName(profile.businessName || '');
    setPhotoUrl(profile.photoUrl);
    setHomeTown(profile.homeTown);
    setServiceTowns(profile.serviceTowns);
    setYearsExperience(String(profile.yearsExperience));
    setLanguagesText(profile.languages.join(', '));
    setBringsSupplies(profile.bringsSupplies);
    setSupplyNotes(profile.supplyNotes);
    setBio(profile.bio);
    setReferencesText(profile.references.join('\n'));
    setAvailability(profile.availability);
    setAvailabilityUpdatedAt(profile.availabilityUpdatedAt);
    setHourlyGuide(String(profile.hourlyGuide));
    setServiceRadiusMiles(String(profile.serviceRadiusMiles ?? 25));
    setMinBookingHours(String(profile.minBookingHours ?? 2));
    setServicesOffered(
      profile.servicesOffered && profile.servicesOffered.length > 0
        ? profile.servicesOffered
        : ['residential', 'airbnb_turnover']
    );
    setEcoCertified(Boolean(profile.ecoCertified));
    setDeepCertified(Boolean(profile.deepCertified));
    setOshaCertified(Boolean(profile.oshaCertified));
    setBookingMode(getEffectiveCleanerBookingMode(profile));
    setMarketplaceActive(profile.marketplaceActive !== false);
  }, [profile]);

  const staleDays = daysSince(availabilityUpdatedAt);
  const needsWeeklyConfirm = staleDays >= 7;

  const toggleTown = (town: string) => {
    setServiceTowns((prev) =>
      prev.includes(town)
        ? prev.filter((t) => t !== town)
        : [...prev, town].slice(0, FIELD_LIMITS.serviceTownsMax)
    );
  };

  const toggleService = (serviceKey: string) => {
    setServicesOffered((prev) =>
      prev.includes(serviceKey)
        ? prev.filter((s) => s !== serviceKey)
        : [...prev, serviceKey].slice(0, FIELD_LIMITS.servicesOfferedMax)
    );
  };

  const updateDayHours = (day: DayKey, val: string) => {
    setAvailability((prev) => ({ ...prev, [day]: val }));
  };

  const handleConfirmWeeklyHours = async () => {
    setConfirmingHours(true);
    setNotice(null);
    try {
      const today = todayIsoDate(0);
      if (!profile) {
        await handleSubmitInternal(today);
      } else {
        const confirmedDate = await confirmWeeklyAvailability(uid, availability);
        setAvailabilityUpdatedAt(confirmedDate);
        await onSaved();
      }
      setNotice(
        'Weekly availability confirmed for this week. You remain eligible for direct homeowner invites.'
      );
    } finally {
      setConfirmingHours(false);
    }
  };

  const handleSubmitInternal = async (
    overrideUpdatedAt?: string,
    certOverride?: { ecoCertified: boolean; deepCertified: boolean; oshaCertified: boolean }
  ) => {
    const langs = languagesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const refs = referencesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const updatedDate = overrideUpdatedAt || todayIsoDate(0);
    const nextEco = certOverride ? certOverride.ecoCertified : ecoCertified;
    const nextDeep = certOverride ? certOverride.deepCertified : deepCertified;
    const nextOsha = certOverride ? certOverride.oshaCertified : oshaCertified;

    // Never save half-typed text as the home town.
    const savedHomeTown = isValidTownValue(homeTown)
      ? formatTownValue(homeTown)
      : profile?.homeTown || formatTownValue(homeTown);

    await saveCleanerProfile(uid, Boolean(profile), {
      displayName,
      businessName: businessName.trim() || undefined,
      photoUrl,
      homeTown: savedHomeTown,
      serviceTowns: serviceTowns.length > 0 ? serviceTowns : [savedHomeTown],
      yearsExperience: Number(yearsExperience) || 0,
      languages: langs.length > 0 ? langs : ['English'],
      bringsSupplies,
      supplyNotes,
      bio,
      references: refs,
      availability,
      availabilityUpdatedAt: updatedDate,
      hourlyGuide: Number(hourlyGuide) || 48,
      bookingMode,
      marketplaceActive,
      serviceRadiusMiles: Math.max(1, Math.min(250, Number(serviceRadiusMiles) || 25)),
      minBookingHours: Math.max(1, Math.min(12, Number(minBookingHours) || 2)),
      servicesOffered,
      ecoCertified: nextEco,
      deepCertified: nextDeep,
      oshaCertified: nextOsha,
    });
    setAvailabilityUpdatedAt(updatedDate);
    await onSaved();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidTownValue(homeTown)) {
      setNotice(TOWN_INPUT_HINT);
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await handleSubmitInternal();
      setNotice('Solo cleaner profile and weekly availability saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Weekly Availability Reminder Banner */}
      <div
        className={`rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          needsWeeklyConfirm
            ? 'glass-panel bg-warning-soft/85 border-warning-line'
            : 'glass-panel'
        }`}
      >
        <div className="flex items-start gap-3">
          <CalendarClock
            className={`w-5 h-5 mt-0.5 shrink-0 ${
              needsWeeklyConfirm ? 'text-warning' : 'text-accent'
            }`}
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-bold text-ink">
              {needsWeeklyConfirm
                ? 'Weekly availability check-in due'
                : 'Weekly hours confirmed'}
            </p>
            <p className="text-xs text-ink-secondary mt-0.5">
              {needsWeeklyConfirm
                ? `Last confirmed ${new Date(availabilityUpdatedAt + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}. Confirm weekly to stay prioritized for homeowner invites.`
                : `Confirmed ${new Date(availabilityUpdatedAt + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}. Days marked Off are automatically filtered out.`}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={confirmingHours}
          onClick={handleConfirmWeeklyHours}
          className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] disabled:opacity-50 transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          {confirmingHours ? 'Confirming...' : 'Confirm Hours for This Week'}
        </button>
      </div>

      {notice && (
        <div className="bg-accent-soft border border-accent-line rounded-xl px-4 py-3 text-xs text-accent-hover font-medium">
          {notice}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Identity & Solo Track Record */}
        <section className="glass-panel rounded-3xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-line-soft cursor-pointer" onClick={() => toggleSection('personal')} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSection('personal'); } }}>
            <div className="flex items-center gap-4">
              <SafeImage
                src={photoUrl}
                alt={displayName}
                fallbackLabel={displayName}
                variant="avatar"
                initialsClassName="text-lg"
                className="w-16 h-16 rounded-2xl object-cover border border-line shrink-0"
              />
              <div>
                <h2 className="font-display text-xl font-semibold text-ink">
                  {displayName || 'Your Solo Profile'}
                </h2>
                <p className="text-xs text-ink-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>One person, one calendar, one payout</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums font-medium text-ink">
                    {completedJobsCount} completed jobs on LINX
                  </span>
                  {ratingSummary.reviewCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums font-semibold text-ink">
                        <StarRatingDisplay rating={ratingSummary.averageRating} size="xs" />
                        {ratingSummary.averageRating.toFixed(1)} ({ratingSummary.reviewCount}{' '}
                        {ratingSummary.reviewCount === 1 ? 'review' : 'reviews'})
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {PHOTO_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setPhotoUrl(preset.url); }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                    photoUrl === preset.url
                      ? 'border-accent bg-accent-soft text-accent-hover'
                      : 'border-line text-ink-secondary hover:text-ink'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              {openSections.personal ? <ChevronUp className="w-5 h-5 text-ink-muted ml-2 shrink-0" /> : <ChevronDown className="w-5 h-5 text-ink-muted ml-2 shrink-0" />}
            </div>
          </div>

          {openSections.personal && <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">First name</label>
              <input
                type="text"
                required
                maxLength={40}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Last name</label>
              <input
                type="text"
                required
                maxLength={40}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Business name <span className="text-ink-muted font-normal">(optional)</span></label>
              <input
                type="text"
                maxLength={60}
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g. Sparkle Clean Co."
                className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink placeholder:text-ink-muted"
              />
            </div>

            <div>
              <label htmlFor="cleaner-profile-home-town" className="block text-xs font-semibold text-ink-secondary mb-1">Home city</label>
              <TownInput
                id="cleaner-profile-home-town"
                required
                value={homeTown}
                onChange={setHomeTown}
                extraLocations={serviceTowns}
                inputClassName="w-full px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink placeholder:text-ink-muted"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1">
                  Years doing this
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={yearsExperience}
                  onChange={(e) => setYearsExperience(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1">
                  Hourly guide ($)
                </label>
                <input
                  type="number"
                  min={15}
                  max={300}
                  value={hourlyGuide}
                  onChange={(e) => setHourlyGuide(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                Languages (comma separated)
              </label>
              <input
                type="text"
                value={languagesText}
                onChange={(e) => setLanguagesText(e.target.value)}
                placeholder="English, Spanish, French"
                className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>

            <div className="flex flex-col justify-end">
              <label className="flex items-center gap-2.5 text-sm text-ink py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bringsSupplies}
                  onChange={(e) => setBringsSupplies(e.target.checked)}
                  className="rounded border-line-strong accent-accent"
                />
                <span>I bring my own cleaning supplies &amp; vacuum</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1">Supply notes</label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.supplyNotes}
              value={supplyNotes}
              onChange={(e) => setSupplyNotes(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1">
              About your work (no street address or private phone)
            </label>
            <textarea
              rows={3}
              maxLength={FIELD_LIMITS.bio}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                Service radius (miles from home city)
              </label>
              <input
                type="number"
                min={5}
                max={150}
                value={serviceRadiusMiles}
                onChange={(e) => setServiceRadiusMiles(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                Minimum booking (hours)
              </label>
              <input
                type="number"
                min={1}
                max={12}
                value={minBookingHours}
                onChange={(e) => setMinBookingHours(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
          </div>

          {/* Structured Services Offered */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-ink-secondary">
                Services offered
              </p>
              <span className="font-mono text-xs font-medium text-accent tabular-nums">
                {servicesOffered.length}{' '}
                {servicesOffered.length === 1 ? 'service' : 'services'} selected
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {CLEANER_SERVICE_OPTIONS.map((service) => {
                const checked = servicesOffered.includes(service.key);
                return (
                  <label
                    key={service.key}
                    className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm transition-colors cursor-pointer ${
                      checked
                        ? 'bg-accent-soft/75 border-accent text-ink font-medium'
                        : 'bg-surface-solid/90 border-line text-ink-secondary hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleService(service.key)}
                      className="rounded border-line-strong accent-accent cursor-pointer"
                    />
                    <span>{service.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1">
              Homeowner references (one per line)
            </label>
            <textarea
              rows={2}
              value={referencesText}
              onChange={(e) => setReferencesText(e.target.value)}
              placeholder='Jane D., Portsmouth, NH — "Always punctual and thorough."'
              className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink resize-none"
            />
          </div>

          {/* Service cities: any US town */}
          <div className="space-y-3">
            <label htmlFor="cleaner-profile-service-town" className="block text-xs font-semibold text-ink-secondary">
              Cities you cover ({serviceTowns.length} of {FIELD_LIMITS.serviceTownsMax} max)
            </label>
            <TownInput
              id="cleaner-profile-service-town"
              value={serviceTownDraft}
              onChange={setServiceTownDraft}
              onPick={(town) => {
                if (!serviceTowns.includes(town)) toggleTown(town);
              }}
              disabled={serviceTowns.length >= FIELD_LIMITS.serviceTownsMax}
              placeholder={
                serviceTowns.length >= FIELD_LIMITS.serviceTownsMax
                  ? 'Remove a city to add another'
                  : 'Add a city, like Biddeford, ME'
              }
              inputClassName="w-full px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink placeholder:text-ink-muted disabled:opacity-60"
            />
            {serviceTowns.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {serviceTowns.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-0.5 pl-3 pr-0.5 py-0.5 rounded-full bg-cta/10 text-cta text-xs font-medium"
                  >
                    {t}
                    <button
                      type="button"
                      onClick={() => toggleTown(t)}
                      aria-label={`Remove ${t}`}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-full text-base leading-none hover:text-danger hover:bg-danger-soft transition-colors cursor-pointer"
                    >
                      <span aria-hidden="true">&times;</span>
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
          </div>}
        </section>

        {/* Booking Mode & Directory Visibility Preferences */}
        <section className="glass-panel rounded-3xl p-6 space-y-4">
          <button type="button" className="w-full flex items-center justify-between gap-3 cursor-pointer" onClick={() => toggleSection('booking')}>
            <div className="text-left">
              <h3 className="font-display text-lg font-bold text-ink">
                Booking Preferences &amp; Directory Visibility
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                Control whether direct customer bookings confirm instantly for eligible open slots or require your manual approval.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono font-semibold text-accent hidden sm:inline">
                Current: {CLEANER_BOOKING_MODE_LABELS[bookingMode]}
              </span>
              {openSections.booking ? <ChevronUp className="w-5 h-5 text-ink-muted" /> : <ChevronDown className="w-5 h-5 text-ink-muted" />}
            </div>
          </button>

          {openSections.booking && (
          <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  mode: 'manual' as const,
                  title: 'Manual Approval Only',
                  desc: 'Every direct booking request waits for your explicit acceptance (24h window). No automatic confirmations.',
                },
                {
                  mode: 'instant' as const,
                  title: 'Instant Booking',
                  desc: 'Server-validated bookings within your service area, offered services, minimum hours, and open schedule confirm immediately.',
                },
                {
                  mode: 'both' as const,
                  title: 'Both — Instant + Manual',
                  desc: 'Eligible open slots confirm instantly; custom or outside-window requests come to you for manual approval.',
                },
              ] as const
            ).map((option) => {
              const active = bookingMode === option.mode;
              return (
                <button
                  key={option.mode}
                  type="button"
                  onClick={() => setBookingMode(option.mode)}
                  className={`text-left p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                    active
                      ? 'bg-accent-soft/80 border-accent ring-1 ring-accent/30'
                      : 'bg-surface-subtle/75 border-line hover:border-line-strong'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">{option.title}</span>
                    {active && <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />}
                  </div>
                  <p className="text-xs text-ink-secondary leading-relaxed">{option.desc}</p>
                </button>
              );
            })}
          </div>

          <label className="flex items-start gap-3 p-4 rounded-2xl bg-surface-subtle/75 border border-line cursor-pointer">
            <input
              type="checkbox"
              checked={marketplaceActive}
              onChange={(e) => setMarketplaceActive(e.target.checked)}
              className="mt-0.5 rounded border-line-strong accent-accent cursor-pointer"
            />
            <div>
              <p className="text-sm font-semibold text-ink">
                Show my profile in public cleaner directory searches
              </p>
              <p className="text-xs text-ink-muted mt-0.5">
                Uncheck to pause new direct booking requests while preserving your profile, reviews, and job history.
              </p>
            </div>
          </label>
          </div>
          )}
        </section>

        {/* Transparent Verification Controls */}
        <section className="glass-panel rounded-3xl p-6 space-y-4">
          <button
            type="button"
            onClick={() => toggleSection('verification')}
            className="w-full flex items-center justify-between gap-3 text-left"
          >
            <div>
              <h3 className="font-display text-lg font-bold text-ink">
                Verification &amp; Credentials (Shown Honestly to Customers)
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                Verified badges are only displayed after independent third-party clearance—never self-activated. Training specialties below are clearly labeled as self-reported.
              </p>
            </div>
            {openSections.verification ? <ChevronUp className="w-5 h-5 text-ink-muted shrink-0" /> : <ChevronDown className="w-5 h-5 text-ink-muted shrink-0" />}
          </button>

          {openSections.verification && (
          <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <IdVerificationCard
              idVerified={idVerified}
              idReviewPending={Boolean(profile?.idReviewPending)}
              idRejectionNote={profile?.idRejectionNote || ''}
              onSubmitted={onIdSubmitted}
            />

            <div className="bg-surface-subtle/75 border border-line rounded-2xl p-4 flex flex-col justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-ink">Background Check Screening</p>
                <p className="text-xs text-ink-secondary mt-0.5">
                  Optional one-time ${FIELD_LIMITS.backgroundCheckOneTimeFee} FCRA screening when external provider is enabled. Never required to join.
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-line">
                <span
                  className={`text-xs font-semibold inline-flex items-center gap-1 ${
                    backgroundCheckStatus === 'verified'
                      ? 'text-success'
                      : backgroundCheckStatus === 'pending' || bgCheckPending
                        ? 'text-warning'
                        : 'text-ink-muted'
                  }`}
                >
                  {backgroundCheckStatus === 'verified' && (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {backgroundCheckStatus !== 'verified' &&
                    (backgroundCheckStatus === 'pending' || bgCheckPending) && (
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  {backgroundCheckStatus === 'verified'
                    ? 'Background check verified'
                    : backgroundCheckStatus === 'pending' || bgCheckPending
                      ? `Pending review${bgCheckReferenceId ? ` (${bgCheckReferenceId})` : ''}`
                      : 'Not run (optional)'}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenBackgroundCheckModal?.()}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 ${
                    backgroundCheckStatus === 'verified' ||
                    backgroundCheckStatus === 'pending' ||
                    bgCheckPending
                      ? 'text-ink bg-surface-solid border border-line-strong hover:bg-surface-muted'
                      : 'text-cta-ink bg-cta hover:bg-cta-hover'
                  }`}
                >
                  {backgroundCheckStatus === 'verified'
                    ? 'View Details'
                    : backgroundCheckStatus === 'pending' || bgCheckPending
                      ? 'View Status'
                      : 'Request Screening'}
                </button>
              </div>
            </div>

            <div className="bg-surface-subtle/75 border border-line rounded-2xl p-4 flex flex-col justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-ink">Liability Insurance &amp; Bonding</p>
                <p className="text-xs text-ink-secondary mt-0.5">
                  Submit your active policy details and COI for review. Policies remain pending until audited.
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-line">
                <span
                  className={`text-xs font-semibold inline-flex items-center gap-1 ${
                    insuranceStatus === 'verified'
                      ? 'text-success'
                      : insuranceStatus === 'pending'
                        ? 'text-warning'
                        : 'text-ink-muted'
                  }`}
                >
                  {insuranceStatus === 'verified' && (
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {insuranceStatus === 'pending' && (
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {insuranceStatus === 'verified'
                    ? 'Insurance verified'
                    : insuranceStatus === 'pending'
                      ? 'Submitted — pending review'
                      : 'No policy on file'}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenInsuranceModal?.()}
                  className="px-3.5 py-1.5 text-xs font-semibold text-ink bg-surface-solid border border-line-strong hover:bg-surface-muted rounded-xl transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
                >
                  {insuranceStatus === 'none' ? 'Submit Policy' : 'Manage Policy'}
                </button>
              </div>
            </div>

            <div className="bg-surface-subtle/75 border border-line rounded-2xl p-4 flex flex-col justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-ink">Training Specialties (Self-Reported)</p>
                <p className="text-xs text-ink-secondary mt-0.5">
                  List eco-friendly, deep-clean, or OSHA training specialties. Shown clearly as self-reported.
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-line">
                <div className="truncate">
                  <CleanerCertificationsBadge
                    cleaner={{
                      ...profile,
                      uid,
                      displayName,
                      photoUrl,
                      homeTown,
                      serviceTowns,
                      yearsExperience: Number(yearsExperience) || 0,
                      languages: [],
                      bringsSupplies,
                      supplyNotes,
                      bio,
                      references: [],
                      idVerified,
                      backgroundCheckStatus,
                      availability: DEFAULT_WEEKLY_AVAILABILITY,
                      availabilityUpdatedAt,
                      completedJobsCount,
                      onTimeRate: 99,
                      hourlyGuide: Number(hourlyGuide) || 48,
                      isSoloVerified: true,
                      ecoCertified,
                      deepCertified,
                      oshaCertified,
                    }}
                    size="sm"
                  />
                  {!ecoCertified && !deepCertified && !oshaCertified && (
                    <span className="text-xs text-ink-muted">None selected</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowCertModal(true)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-ink bg-surface-solid border border-line-strong hover:bg-surface-muted rounded-xl transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Manage Specialties
                </button>
              </div>
            </div>
          </div>
          </div>
          )}
        </section>

        {showCertModal && (
          <CleanerCertificationsModal
            cleaner={{
              uid,
              displayName,
              photoUrl,
              homeTown,
              serviceTowns,
              yearsExperience: Number(yearsExperience) || 0,
              languages: [],
              bringsSupplies,
              supplyNotes,
              bio,
              references: [],
              idVerified,
              backgroundCheckStatus,
              availability: DEFAULT_WEEKLY_AVAILABILITY,
              availabilityUpdatedAt,
              completedJobsCount,
              onTimeRate: 99,
              hourlyGuide: Number(hourlyGuide) || 48,
              isSoloVerified: true,
              ecoCertified,
              deepCertified,
              oshaCertified,
            }}
            isOwner={true}
            onSaveCertifications={async (patch) => {
              setEcoCertified(patch.ecoCertified);
              setDeepCertified(patch.deepCertified);
              setOshaCertified(patch.oshaCertified);
              setShowCertModal(false);
              await handleSubmitInternal(undefined, patch);
            }}
            onClose={() => setShowCertModal(false)}
          />
        )}

        {/* Weekly Availability Schedule */}
        <section className="glass-panel rounded-3xl p-6 space-y-4">
          <button
            type="button"
            onClick={() => toggleSection('availability')}
            className="w-full flex items-center justify-between gap-3 text-left"
          >
            <div>
              <h3 className="font-display text-lg font-bold text-ink">
                Days &amp; Hours You Work
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                Days marked Off are hidden automatically from your open job board.
              </p>
            </div>
            {openSections.availability ? <ChevronUp className="w-5 h-5 text-ink-muted shrink-0" /> : <ChevronDown className="w-5 h-5 text-ink-muted shrink-0" />}
          </button>

          {openSections.availability && (
          <div className="space-y-4">
            {onOpenGoogleCalendar && (
              <div className="flex justify-end">
              <button
                type="button"
                onClick={onOpenGoogleCalendar}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink bg-surface-solid border border-line-strong rounded-full hover:border-accent-line transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CalendarClock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                <span>
                  {googleCalendarConnected ? 'Google Calendar Connected' : 'Sync Google Calendar'}
                </span>
              </button>
              </div>
            )}

          <div className="divide-y divide-line-soft border border-line rounded-2xl overflow-hidden">
            {DAY_LABELS.map(({ key, full }) => (
              <div
                key={key}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface-subtle/60"
              >
                <span className="text-sm font-semibold text-ink w-28 shrink-0">{full}</span>

                <div className="flex flex-wrap items-center gap-1.5">
                  {HOUR_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => updateDayHours(key, preset)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                        availability[key] === preset
                          ? preset === 'Off'
                            ? 'bg-cta text-cta-ink border-cta'
                            : 'bg-cta text-cta-ink border-accent'
                          : 'bg-surface-solid text-ink-secondary border-line hover:text-ink'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  maxLength={40}
                  value={availability[key]}
                  onChange={(e) => updateDayHours(key, e.target.value)}
                  className="w-full sm:w-40 px-3 py-1.5 text-xs font-mono bg-surface-solid border border-line-strong rounded-xl text-ink"
                />
              </div>
            ))}
          </div>
          </div>
          )}
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 text-sm font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] disabled:opacity-50 transition-all shadow-sm cursor-pointer"
          >
            {saving ? 'Saving Profile...' : 'Save Cleaner Profile & Hours'}
          </button>
        </div>
      </form>

      {/* Verified Homeowner Reviews & Track Record */}
      <section className="glass-panel rounded-3xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-line-soft">
          <div>
            <h3 className="font-display text-lg font-bold text-ink">
              Verified Homeowner Reviews
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Earned strictly from completed LINX jobs.
            </p>
          </div>
          {ratingSummary.reviewCount > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <StarRatingDisplay rating={ratingSummary.averageRating} size="md" />
              <span className="font-mono tabular-nums text-lg font-bold text-ink">
                {ratingSummary.averageRating.toFixed(1)}
              </span>
              <span className="text-xs text-ink-muted font-mono tabular-nums">
                ({ratingSummary.reviewCount}{' '}
                {ratingSummary.reviewCount === 1 ? 'review' : 'reviews'})
              </span>
            </div>
          )}
        </div>

        <CleanerRatingBreakdown summary={ratingSummary} />

        {reviews.length > 0 && (
          <div className="divide-y divide-line-soft border-t border-line-soft">
            {reviews.map((rev) => (
              <ReviewCard key={rev.id} review={rev} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
