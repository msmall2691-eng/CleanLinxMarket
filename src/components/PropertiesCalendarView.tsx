import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Calendar,
  Check,
  Clock,
  DollarSign,
  Home,
  KeyRound,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  createJobWithAccess,
  createProperty,
  deleteHostProperty,
  updatePropertyDefaultCleaner,
  updatePropertyDefaultPrice,
  updatePropertyIcal,
} from '../services/linxFirestore';
import { requestStrProQuantityReconcile } from '../services/linxSaaS';
import {
  CLEAN_TYPE_LABELS,
  FIELD_LIMITS,
  PROPERTY_TYPE_LABELS,
  URGENCY_LABELS,
  type CleanType,
  type CleanerProfile,
  type HostType,
  type JobUrgency,
  type ParsedTurnoverEvent,
  type Property,
  type PropertyType,
} from '../types/linx';
import {
  formatReadableDate,
  parseAirbnbIcs,
  todayIsoDate,
} from '../lib/ical';
import {
  calculateInstantQuote,
  calculatePropertyPricing,
  calculateTurnoverWindow,
  suggestPropertyRateUsd,
  suggestedPriceUsd,
} from '../lib/turnoverPricing';
import type { GoogleCalendarSyncRule } from '../lib/googleCalendar';
import type { PostJobInput } from './PostJobModal';
import { TownInput, isValidTownValue, TOWN_INPUT_HINT } from './TownInput';
import { InstantQuoteCalculatorWidget } from './InstantQuoteCalculatorWidget';
import { BackupCleanersControl } from './BackupCleanersControl';

export interface AutoScheduleCustomizePreset {
  property: Property;
  scheduledDate: string;
  timeWindow: string;
  urgency: JobUrgency;
  postedPrice: number;
  guestCheckoutNote: string;
}

interface PropertiesCalendarViewProps {
  hostId: string;
  hostName: string;
  hostType: HostType;
  properties: Property[];
  cleaners: CleanerProfile[];
  googleCalendarConnected?: boolean;
  googleSyncRules?: GoogleCalendarSyncRule[];
  syncingGoogleNow?: boolean;
  initialAutoSchedulePropId?: string | null;
  onConsumeInitialAutoSchedule?: () => void;
  onRefresh: () => Promise<void>;
  onJobsCreated: (createdJobId?: string) => void;
  onAutoScheduleJob?: (input: PostJobInput) => Promise<string>;
  onCustomizeTurnover?: (preset: AutoScheduleCustomizePreset) => void;
  onQuickBookProperty: (prop: Property) => void;
  onPostJobWithQuote?: (preset: {
    propertyId?: string;
    propertyName?: string;
    town?: string;
    beds: number;
    baths: number;
    sqft: number;
    cleanType: CleanType;
    postedPrice: number;
    urgency?: JobUrgency;
    notes?: string;
  }) => void;
  onOpenIcalSyncModal?: (prop?: Property) => void;
  onOpenGoogleCalendarModal?: (prop?: Property) => void;
  onRunGoogleSyncNow?: () => void;
}

type CheckinTimingMode = 'same_day' | 'next_day' | 'custom' | 'none';

// Same 75% threshold as PostJobModal so hosts hear it once at setup, not only when posting.
function LowRateWarning({ price, suggested }: { price: number; suggested: number }) {
  if (!(price > 0) || !(suggested > 0) || price >= suggested * 0.75) return null;
  return (
    <p className="mt-1.5 text-xs text-warning font-medium flex items-center gap-1">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Below the estimated market rate of ${suggested}. Low rates get fewer applicants.
    </p>
  );
}

export function PropertiesCalendarView({
  hostId,
  hostName,
  hostType,
  properties,
  cleaners,
  googleCalendarConnected = false,
  googleSyncRules = [],
  syncingGoogleNow = false,
  initialAutoSchedulePropId = null,
  onConsumeInitialAutoSchedule,
  onRefresh,
  onJobsCreated,
  onAutoScheduleJob,
  onCustomizeTurnover,
  onQuickBookProperty,
  onPostJobWithQuote,
  onOpenIcalSyncModal,
  onOpenGoogleCalendarModal,
  onRunGoogleSyncNow,
}: PropertiesCalendarViewProps) {
  const isStr = hostType === 'str_host';

  const [showCostEstimator, setShowCostEstimator] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [town, setTown] = useState(isStr ? 'Kennebunkport, ME' : 'Boston, MA');
  const [streetAddress, setStreetAddress] = useState('');
  const [gateCode, setGateCode] = useState('');
  const [accessNotes, setAccessNotes] = useState('');
  const [beds, setBeds] = useState('3');
  const [baths, setBaths] = useState('2');
  const [sqft, setSqft] = useState('1650');
  const [propertyType, setPropertyType] = useState<PropertyType>(
    isStr ? 'airbnb_str' : 'residential'
  );
  const [defaultPrice, setDefaultPrice] = useState(() =>
    String(
      suggestedPriceUsd({
        beds: 3,
        baths: 2,
        sqft: 1650,
        cleanType: isStr ? 'turnover' : 'standard',
      })
    )
  );
  const [icalUrl, setIcalUrl] = useState('');
  const [savingProp, setSavingProp] = useState(false);

  const [activeSyncPropId, setActiveSyncPropId] = useState<string | null>(null);
  const [syncIcalUrl, setSyncIcalUrl] = useState('');
  const [rawIcsInput, setRawIcsInput] = useState('');
  const [parsedEvents, setParsedEvents] = useState<ParsedTurnoverEvent[]>([]);
  const [syncingJobs, setSyncingJobs] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Auto-Schedule Turnover state (per-property expandable calculator)
  const [autoSchedulePropId, setAutoSchedulePropId] = useState<string | null>(null);
  const [checkoutDate, setCheckoutDate] = useState(() => todayIsoDate(1));
  const [checkoutTime, setCheckoutTime] = useState('10:00');
  const [checkinMode, setCheckinMode] = useState<CheckinTimingMode>('same_day');
  const [nextCheckinDate, setNextCheckinDate] = useState(() => todayIsoDate(1));
  const [nextCheckinTime, setNextCheckinTime] = useState('16:00');
  const [bufferMinutes, setBufferMinutes] = useState<number>(30);
  const [flipBonusUsd, setFlipBonusUsd] = useState<string>('25');
  const [schedulingTurnover, setSchedulingTurnover] = useState(false);

  // Property Pricing Breakdown & Rate Editor state
  const [pricingPropId, setPricingPropId] = useState<string | null>(null);
  const [editingPriceValue, setEditingPriceValue] = useState<string>('');
  const [savingPriceId, setSavingPriceId] = useState<string | null>(null);

  useEffect(() => {
    setPropertyType(isStr ? 'airbnb_str' : 'residential');
    setActiveSyncPropId(null);
  }, [isStr]);

  const visibleProperties = properties;
  const hasStrProperty = properties.some((p) => p.propertyType === 'airbnb_str') || isStr;

  useEffect(() => {
    if (!initialAutoSchedulePropId) return;
    const target =
      visibleProperties.find((p) => p.id === initialAutoSchedulePropId) || visibleProperties[0];
    if (target) {
      setAutoSchedulePropId(target.id);
      setPricingPropId(null);
      setActiveSyncPropId(null);
      setCheckoutDate(todayIsoDate(1));
      setCheckoutTime('10:00');
      setCheckinMode('same_day');
      setNextCheckinDate(todayIsoDate(1));
      setNextCheckinTime('16:00');
      setBufferMinutes(30);
      setFlipBonusUsd('25');
    }
    onConsumeInitialAutoSchedule?.();
  }, [initialAutoSchedulePropId, onConsumeInitialAutoSchedule, visibleProperties]);

  const activeAutoProp = useMemo(
    () => visibleProperties.find((p) => p.id === autoSchedulePropId) || null,
    [autoSchedulePropId, visibleProperties]
  );

  const effectiveNextCheckinDate = useMemo(() => {
    if (checkinMode === 'none') return null;
    if (checkinMode === 'same_day') return checkoutDate;
    if (checkinMode === 'next_day') {
      const base = new Date(checkoutDate + 'T12:00:00');
      if (Number.isNaN(base.getTime())) return checkoutDate;
      base.setDate(base.getDate() + 1);
      return base.toISOString().slice(0, 10);
    }
    return nextCheckinDate || null;
  }, [checkinMode, checkoutDate, nextCheckinDate]);

  const liveTurnoverCalc = useMemo(() => {
    if (!activeAutoProp) return null;
    return calculateTurnoverWindow({
      checkoutDate,
      checkoutTime,
      nextCheckinDate: effectiveNextCheckinDate,
      nextCheckinTime,
      entryBufferMinutes: bufferMinutes,
      exitBufferMinutes: bufferMinutes,
      beds: activeAutoProp.beds,
      baths: activeAutoProp.baths,
      sqft: activeAutoProp.sqft,
    });
  }, [
    activeAutoProp,
    bufferMinutes,
    checkoutDate,
    checkoutTime,
    effectiveNextCheckinDate,
    nextCheckinTime,
  ]);

  const liveTurnoverPricing = useMemo(() => {
    if (!activeAutoProp || !liveTurnoverCalc) return null;
    const parsedBonus = Number(flipBonusUsd);
    return calculatePropertyPricing(activeAutoProp, {
      urgency: liveTurnoverCalc.recommendedUrgency,
      customBonusUsd:
        checkinMode === 'same_day'
          ? Number.isFinite(parsedBonus)
            ? Math.max(0, parsedBonus)
            : liveTurnoverCalc.recommendedBonusUsd
          : 0,
      cleanType:
        activeAutoProp.propertyType === 'airbnb_str'
          ? 'turnover'
          : activeAutoProp.propertyType === 'commercial'
            ? 'commercial'
            : 'standard',
    });
  }, [activeAutoProp, checkinMode, flipBonusUsd, liveTurnoverCalc]);

  const openAutoScheduleForProp = (prop: Property) => {
    if (autoSchedulePropId === prop.id) {
      setAutoSchedulePropId(null);
      return;
    }
    setAutoSchedulePropId(prop.id);
    setActiveSyncPropId(null);
    setPricingPropId(null);
    setCheckoutDate(todayIsoDate(1));
    setCheckoutTime('10:00');
    setCheckinMode(prop.propertyType === 'airbnb_str' ? 'same_day' : 'none');
    setNextCheckinDate(todayIsoDate(1));
    setNextCheckinTime('16:00');
    setBufferMinutes(30);
    setFlipBonusUsd(prop.propertyType === 'airbnb_str' ? '25' : '0');
    setNotice(null);
  };

  const applyAutoPreset = (
    preset: 'same_day_flip' | 'late_checkout' | 'next_day' | 'open_window'
  ) => {
    if (preset === 'same_day_flip') {
      setCheckoutTime('10:00');
      setCheckinMode('same_day');
      setNextCheckinTime('16:00');
      setBufferMinutes(30);
      setFlipBonusUsd('25');
    } else if (preset === 'late_checkout') {
      setCheckoutTime('11:00');
      setCheckinMode('same_day');
      setNextCheckinTime('15:00');
      setBufferMinutes(15);
      setFlipBonusUsd('40');
    } else if (preset === 'next_day') {
      setCheckoutTime('10:00');
      setCheckinMode('next_day');
      setNextCheckinTime('16:00');
      setBufferMinutes(30);
      setFlipBonusUsd('0');
    } else {
      setCheckoutTime('10:00');
      setCheckinMode('none');
      setBufferMinutes(30);
      setFlipBonusUsd('0');
    }
  };

  const handleConfirmAutoSchedule = async (prop: Property) => {
    if (!liveTurnoverCalc || !liveTurnoverPricing) return;
    setSchedulingTurnover(true);
    setNotice(null);
    try {
      const payload: PostJobInput = {
        propertyId: prop.id,
        propertyName: prop.name,
        town: prop.town,
        beds: prop.beds,
        baths: prop.baths,
        sqft: prop.sqft,
        cleanType:
          prop.propertyType === 'airbnb_str'
            ? 'turnover'
            : prop.propertyType === 'commercial'
              ? 'commercial'
              : 'standard',
        scheduledDate: checkoutDate,
        timeWindow: liveTurnoverCalc.timeWindow,
        urgency: liveTurnoverCalc.recommendedUrgency,
        postedPrice: liveTurnoverPricing.postedPrice,
        allowBids: true,
        source: prop.propertyType === 'airbnb_str' ? 'airbnb_ical' : 'manual',
        guestCheckoutNote: liveTurnoverCalc.guestCheckoutNote,
        notes:
          prop.accessNotes ||
          `Auto-scheduled ${liveTurnoverCalc.estimatedLabel} est. clean (${prop.beds} bd / ${prop.baths} ba).`,
        invitedCleanerId: prop.defaultCleanerId || '',
        streetAddress: prop.streetAddress,
        gateCode: prop.gateCode,
        accessNotes: prop.accessNotes,
      };

      let createdJobId: string;
      if (onAutoScheduleJob) {
        createdJobId = await onAutoScheduleJob(payload);
      } else {
        createdJobId = await createJobWithAccess(hostId, hostName, payload);
        await onRefresh();
      }

      setAutoSchedulePropId(null);
      setNotice(
        `Scheduled ${prop.name} on ${formatReadableDate(checkoutDate)} (${liveTurnoverCalc.timeWindow}) for $${liveTurnoverPricing.postedPrice}.`
      );
      onJobsCreated(createdJobId);
    } finally {
      setSchedulingTurnover(false);
    }
  };

  const openPricingForProp = (prop: Property) => {
    if (pricingPropId === prop.id) {
      setPricingPropId(null);
      return;
    }
    setPricingPropId(prop.id);
    setEditingPriceValue(String(prop.defaultPrice));
    setAutoSchedulePropId(null);
    setActiveSyncPropId(null);
    setNotice(null);
  };

  const handleSavePropertyPrice = async (prop: Property, nextPriceNum?: number) => {
    const raw = nextPriceNum ?? Number(editingPriceValue);
    const clamped = Math.max(30, Math.min(5000, Math.round(Number.isFinite(raw) ? raw : prop.defaultPrice)));
    setSavingPriceId(prop.id);
    setNotice(null);
    try {
      await updatePropertyDefaultPrice(prop.id, clamped);
      setEditingPriceValue(String(clamped));
      await onRefresh();
      setNotice(`Saved ${prop.name} base rate at $${clamped}. Cleaner nets $${Math.round(clamped * 0.9)} (90%).`);
    } finally {
      setSavingPriceId(null);
    }
  };

  const handleAddProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !streetAddress.trim()) return;
    if (!isValidTownValue(town)) {
      setNotice(TOWN_INPUT_HINT);
      return;
    }
    setSavingProp(true);
    setNotice(null);
    try {
      const payload = {
        name,
        town,
        streetAddress,
        gateCode,
        accessNotes,
        beds: Number(beds) || 2,
        baths: Number(baths) || 1,
        sqft: Number(sqft) || 1200,
        propertyType,
        icalUrl: isStr ? icalUrl : '',
        defaultPrice: Number(defaultPrice) || addFormSuggestedRate,
      };
      await createProperty(hostId, payload);
      requestStrProQuantityReconcile();
      setName('');
      setStreetAddress('');
      setGateCode('');
      setAccessNotes('');
      setIcalUrl('');
      setShowAddForm(false);
      await onRefresh();
      setNotice(
        isStr
          ? 'Rental saved. Street address and keypad code remain locked until you hire a solo cleaner.'
          : 'Home profile saved. Your street address and garage/entry code stay private until a cleaner is hired.'
      );
    } finally {
      setSavingProp(false);
    }
  };

  const openSyncPanel = (prop: Property) => {
    setActiveSyncPropId(prop.id);
    setAutoSchedulePropId(null);
    setPricingPropId(null);
    setSyncIcalUrl(prop.icalUrl || '');
    setRawIcsInput('');
    setParsedEvents([]);
    setNotice(null);
  };

  const handleParseIcs = () => {
    setParsedEvents(parseAirbnbIcs(rawIcsInput));
  };

  const handleCreateTurnoversFromCalendar = async (prop: Property) => {
    if (parsedEvents.length === 0) return;
    setSyncingJobs(true);
    setNotice(null);
    try {
      const toCreate = parsedEvents.slice(0, 3);
      await updatePropertyIcal(prop.id, syncIcalUrl, true);
      requestStrProQuantityReconcile();
      for (const evt of toCreate) {
        await createJobWithAccess(hostId, hostName, {
          propertyId: prop.id,
          propertyName: prop.name,
          town: prop.town,
          beds: prop.beds,
          baths: prop.baths,
          sqft: prop.sqft,
          cleanType: 'turnover',
          scheduledDate: evt.checkoutDate,
          timeWindow: evt.timeWindow,
          urgency: evt.sameDayFlip ? 'same_day' : 'standard',
          postedPrice: prop.defaultPrice,
          allowBids: true,
          source: 'airbnb_ical',
          guestCheckoutNote: evt.note,
          notes: `Auto-created from Airbnb calendar (${evt.summary}). Strip beds, reset kitchen & baths.`,
          invitedCleanerId: prop.defaultCleanerId || '',
          streetAddress: prop.streetAddress,
          gateCode: prop.gateCode,
          accessNotes: prop.accessNotes,
        });
      }
      await onRefresh();
      setActiveSyncPropId(null);
      setNotice(
        `Synced ${toCreate.length} upcoming turnover jobs for ${prop.name}. Opening Turnovers now.`
      );
      onJobsCreated();
    } finally {
      setSyncingJobs(false);
    }
  };

  const handleAssignDefaultCleaner = async (prop: Property, cleanerId: string) => {
    const cleaner = cleaners.find((c) => c.uid === cleanerId);
    await updatePropertyDefaultCleaner(prop.id, cleanerId, cleaner?.displayName || '');
    await onRefresh();
  };

  const handleDeleteProp = async (propId: string) => {
    await deleteHostProperty(propId);
    requestStrProQuantityReconcile();
    await onRefresh();
  };

  const addFormCleanType: CleanType =
    propertyType === 'airbnb_str'
      ? 'turnover'
      : propertyType === 'commercial'
        ? 'commercial'
        : 'standard';

  const addFormQuote = useMemo(() => {
    return calculateInstantQuote({
      beds: Number(beds) || 2,
      baths: Number(baths) || 1,
      sqft: Number(sqft) || 1200,
      cleanType: addFormCleanType,
    });
  }, [beds, baths, sqft, addFormCleanType]);
  // The estimate shown, the "Use $X" button, the save fallback and the low-rate
  // warning all read this one number.
  const addFormSuggestedRate = addFormQuote.recommendedUsd;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="font-display text-2xl sm:text-3xl leading-tight font-semibold text-ink">
          Properties &amp; Calendar Sync
        </h1>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {hasStrProperty && visibleProperties.length > 0 && (
            <button
              type="button"
              onClick={() =>
                openAutoScheduleForProp(
                  visibleProperties.find((p) => p.propertyType === 'airbnb_str') ||
                    visibleProperties[0]
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-accent bg-accent-soft border border-accent-line rounded-full hover:bg-surface-solid transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Auto-Schedule Turnover</span>
            </button>
          )}
          {googleCalendarConnected &&
            googleSyncRules.some((r) => r.autoSyncEnabled) &&
            onRunGoogleSyncNow && (
              <button
                type="button"
                disabled={syncingGoogleNow}
                onClick={onRunGoogleSyncNow}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-accent bg-accent-soft border border-accent-line rounded-full hover:bg-surface-subtle disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${syncingGoogleNow ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{syncingGoogleNow ? 'Syncing Google...' : 'Sync Google Cal Now'}</span>
              </button>
            )}
          {onOpenGoogleCalendarModal && (
            <button
              type="button"
              onClick={() => onOpenGoogleCalendarModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink bg-surface-solid/90 border border-line-strong rounded-full hover:border-accent-line transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Calendar
                className={`w-3.5 h-3.5 ${
                  googleCalendarConnected
                    ? 'text-success'
                    : 'text-accent'
                }`}
                aria-hidden="true"
              />
              <span>
                Google Calendar
                {googleSyncRules.filter((r) => r.autoSyncEnabled).length > 0
                  ? ` (${googleSyncRules.filter((r) => r.autoSyncEnabled).length})`
                  : ''}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCostEstimator((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-full border transition-all shadow-xs whitespace-nowrap shrink-0 cursor-pointer ${
              showCostEstimator
                ? 'text-accent bg-accent-soft border-accent'
                : 'text-ink bg-surface-solid border-line-strong hover:border-accent-line'
            }`}
          >
            <Calculator className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            <span>{showCostEstimator ? 'Hide Cost Estimator' : 'Instant Cost Estimator'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] transition-all shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{showAddForm ? 'Close Form' : 'Add Property'}</span>
          </button>
        </div>
      </div>

      {/* Instant Cleaning Cost Estimator Widget */}
      {showCostEstimator && (
        <InstantQuoteCalculatorWidget
          hostType={hostType}
          properties={properties}
          onPostJobWithQuote={(preset) => {
            if (onPostJobWithQuote) {
              onPostJobWithQuote(preset);
            }
          }}
          onOpenAutoSchedule={(propId) => {
            const p = properties.find((item) => item.id === propId);
            if (p) openAutoScheduleForProp(p);
          }}
          title="Instant Cleaning Cost Estimator"
          subtitle="Estimate turnover or residential clean costs live based on square footage, bedrooms, and bathrooms."
        />
      )}

      {/* Compact Property Pricing Model Overview Strip */}
      <div className="glass-panel rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-ink-secondary">
          <span className="font-semibold text-ink inline-flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            Property Pricing
          </span>
          <span>
            <strong className="text-ink">Homes:</strong>{' '}
            <span className="font-mono tabular-nums text-ink font-semibold">
              $0/mo · ${FIELD_LIMITS.residentialPerJobFee}/clean
            </span>
          </span>
          <span aria-hidden="true" className="text-ink-muted">
            ·
          </span>
          <span>
            <strong className="text-ink">Airbnb / Rentals:</strong>{' '}
            <span className="font-mono tabular-nums text-ink font-semibold">
              ${FIELD_LIMITS.strMonthlyFeePerProperty}/mo sync
            </span>
          </span>
          <span aria-hidden="true" className="text-ink-muted">
            ·
          </span>
          <span>
            <strong className="text-ink">Cleaners:</strong>{' '}
            <span className="font-mono tabular-nums text-success font-semibold">
              90% + 100% tips
            </span>
          </span>
        </div>
      </div>

      {notice && (
        <div className="bg-accent-soft border border-accent-line rounded-xl px-4 py-3 text-xs text-accent-hover font-medium">
          {notice}
        </div>
      )}

      {/* Add Property Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddProperty}
          className="glass-panel rounded-3xl p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-ink">
            {propertyType === 'airbnb_str' ? 'Add a Rental Listing' : 'Add Your Home'}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                {propertyType === 'airbnb_str' ? 'Listing nickname *' : 'Home nickname *'}
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.propertyName}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isStr ? 'Harbor View Cottage' : 'Maple Street Family Home'}
                className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
            <div>
              <label htmlFor="add-property-town" className="block text-xs font-semibold text-ink-secondary mb-1">City</label>
              <TownInput
                id="add-property-town"
                required
                value={town}
                onChange={setTown}
                extraLocations={properties.map((p) => p.town)}
                inputClassName="w-full px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink placeholder:text-ink-muted"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Property mode</label>
              <select
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value as PropertyType)}
                className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              >
                <option value="airbnb_str">
                  Airbnb / Vacation Rental (${FIELD_LIMITS.strMonthlyFeePerProperty}/mo calendar sync)
                </option>
                <option value="residential">
                  Residential ($0/mo · ${FIELD_LIMITS.residentialPerJobFee}/clean)
                </option>
                <option value="commercial">
                  Commercial / Office Space ($0/mo · ${FIELD_LIMITS.residentialPerJobFee}/clean)
                </option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                Private street address * (hidden until hired)
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.streetAddress}
                value={streetAddress}
                onChange={(e) => setStreetAddress(e.target.value)}
                placeholder={
                  isStr
                    ? '14 Harbor View Rd, Newport, RI 02840'
                    : '214 Maple Street, Boston, MA 02116'
                }
                className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                {isStr
                  ? 'Keypad / lockbox code (hidden until hired)'
                  : 'Garage / door code (hidden until hired)'}
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.gateCode}
                value={gateCode}
                onChange={(e) => setGateCode(e.target.value)}
                placeholder={isStr ? 'Keypad #9042' : 'Garage pad 7732#'}
                className="w-full px-3.5 py-2 text-sm font-mono bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Beds</label>
              <input
                type="number"
                min={0}
                max={20}
                value={beds}
                onChange={(e) => setBeds(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Baths</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={20}
                value={baths}
                onChange={(e) => setBaths(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Sq. ft.</label>
              <input
                type="number"
                min={150}
                max={30000}
                value={sqft}
                onChange={(e) => setSqft(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-semibold text-ink-secondary">
                  {propertyType === 'airbnb_str' ? 'Default turnover pay ($)' : 'Usual clean pay ($)'}
                </label>
                <button
                  type="button"
                  onClick={() => setDefaultPrice(String(addFormSuggestedRate))}
                  className="text-xs font-mono font-semibold text-accent hover:underline cursor-pointer"
                >
                  Est. ${addFormSuggestedRate}
                </button>
              </div>
              <input
                type="number"
                min={30}
                max={5000}
                value={defaultPrice}
                onChange={(e) => setDefaultPrice(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
              <LowRateWarning price={Number(defaultPrice)} suggested={addFormSuggestedRate} />
            </div>
          </div>

          {/* Live Cleaning Cost Estimator Preview */}
          <div className="bg-surface-subtle border border-line rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <Calculator className="w-4.5 h-4.5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-ink">
                  Instant Cleaning Cost Estimate:{' '}
                  <span className="font-mono tabular-nums text-success font-semibold text-sm">
                    ${addFormSuggestedRate}
                  </span>
                  <span className="text-ink-muted font-normal ml-2 font-mono text-xs">
                    (${addFormQuote.rangeLowUsd} – ${addFormQuote.rangeHighUsd} market range)
                  </span>
                </p>
                <p className="text-xs text-ink-muted">
                  Based on {Number(sqft) || 1200} sq ft · {beds || 2} bd · {baths || 1} ba (~{addFormQuote.estimatedLabel} solo clean duration · Cleaner nets ${addFormQuote.cleanerNetUsd}).
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setDefaultPrice(String(addFormSuggestedRate))}
              className="px-3 py-1.5 text-xs font-semibold text-accent bg-accent-soft border border-accent-line rounded-xl hover:bg-surface-solid cursor-pointer"
            >
              Use ${addFormSuggestedRate} as Default Pay
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1">
              {isStr
                ? 'Linen closet & turnover instructions'
                : 'Household notes (pets, allergies, unscented supplies, parking)'}
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.accessNotes}
              value={accessNotes}
              onChange={(e) => setAccessNotes(e.target.value)}
              placeholder={
                isStr
                  ? 'Spare duvet sets in upstairs closet, trash bins on north side'
                  : 'Unscented cleaners in pantry; friendly dog at daycare on cleaning days'
              }
              className="w-full px-3.5 py-2 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 text-sm font-semibold text-ink-secondary hover:text-ink hover:bg-surface-muted rounded-full cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingProp}
              className="px-5 py-2 text-sm font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            >
              {savingProp ? 'Saving...' : isStr ? 'Save Rental' : 'Save Home'}
            </button>
          </div>
        </form>
      )}

      {/* Property List */}
      {visibleProperties.length === 0 ? (
        <div className="glass-panel rounded-3xl p-10 text-center space-y-3">
          {isStr ? (
            <Calendar className="w-7 h-7 text-accent mx-auto" aria-hidden="true" />
          ) : (
            <Home className="w-7 h-7 text-accent mx-auto" aria-hidden="true" />
          )}
          <h2 className="font-display text-lg font-bold text-ink">
            {isStr ? 'No Airbnb or VRBO rentals added yet' : 'No residential home saved yet'}
          </h2>
          <p className="text-sm text-ink-secondary max-w-md mx-auto">
            {isStr
              ? 'Add your vacation rental to connect your Airbnb or VRBO calendar once and generate turnovers automatically.'
              : 'Save your home once so private entry codes, pet notes, and your preferred solo cleaner carry over on every 2-click booking.'}
          </p>
          <button
            type="button"
            onClick={() => setShowAddForm(true)}
            className="px-5 py-2.5 text-sm font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] cursor-pointer"
          >
            {isStr ? 'Add Your First Rental' : 'Save Your Home'}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleProperties.map((prop) => {
            const isSyncOpen = activeSyncPropId === prop.id;
            const isAutoOpen = autoSchedulePropId === prop.id;
            const isPricingOpen = pricingPropId === prop.id;
            const gcalRule = googleSyncRules.find((r) => r.propertyId === prop.id);
            const propPricing = calculatePropertyPricing(prop);
            const propQuoteRange = isPricingOpen
              ? calculateInstantQuote({
                  beds: prop.beds,
                  baths: prop.baths,
                  sqft: prop.sqft,
                  cleanType: prop.propertyType === 'airbnb_str' ? 'turnover' : 'standard',
                  frequency: prop.propertyType === 'airbnb_str' ? 'one_time' : 'biweekly',
                })
              : null;
            const editPricing = isPricingOpen
              ? calculatePropertyPricing(prop, {
                  overrideBaseRate: Number(editingPriceValue) || prop.defaultPrice,
                })
              : propPricing;

            return (
              <div
                key={prop.id}
                id={`linx-property-${prop.id}`}
                tabIndex={-1}
                className="glass-panel rounded-3xl overflow-hidden scroll-mt-24 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
              >
                <div className="p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-5">
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                      <span className="font-semibold text-ink">{prop.town}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {prop.beds} bd / {prop.baths} ba / {prop.sqft.toLocaleString()} sqft
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {prop.propertyType === 'airbnb_str'
                          ? `${PROPERTY_TYPE_LABELS.airbnb_str} ($${FIELD_LIMITS.strMonthlyFeePerProperty}/mo)`
                          : `${PROPERTY_TYPE_LABELS[prop.propertyType] || 'Residential'} ($0/mo · $${FIELD_LIMITS.residentialPerJobFee}/clean)`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-semibold text-ink">
                        Rate ${prop.defaultPrice}
                      </span>
                      <span className="font-mono tabular-nums text-success">
                        (Cleaner nets ${propPricing.cleanerNetUsd})
                      </span>
                    </div>

                    <h2 className="font-display text-xl font-bold text-ink">
                      {prop.name}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary">
                      <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                        <KeyRound className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                        {prop.streetAddress}
                      </span>
                      {prop.gateCode && (
                        <span className="font-mono font-semibold text-accent">
                          Code: {prop.gateCode}
                        </span>
                      )}
                    </div>

                    {prop.accessNotes && (
                      <p className="text-xs text-ink-muted leading-relaxed max-w-2xl">
                        {prop.accessNotes}
                      </p>
                    )}

                    <div className="pt-2 flex flex-wrap items-center gap-3 text-xs">
                      <label className="text-ink-secondary font-medium">
                        {prop.propertyType === 'airbnb_str'
                          ? 'Preferred turnover cleaner:'
                          : 'Saved solo cleaner:'}
                      </label>
                      <select
                        value={prop.defaultCleanerId}
                        onChange={(e) => handleAssignDefaultCleaner(prop, e.target.value)}
                        className="px-3 py-1.5 text-xs bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
                      >
                        <option value="">Open board (no default)</option>
                        {cleaners.map((c) => (
                          <option key={c.uid} value={c.uid}>
                            {c.displayName} ({c.homeTown})
                          </option>
                        ))}
                      </select>
                      {prop.propertyType === 'airbnb_str' && prop.icalConnected && (
                        <span className="inline-flex items-center gap-1 text-success font-semibold">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Airbnb calendar connected {prop.lastSyncedAt ? `· synced ${prop.lastSyncedAt}` : ''}
                        </span>
                      )}
                      {gcalRule && (
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            gcalRule.autoSyncEnabled
                              ? 'text-success'
                              : 'text-ink-muted'
                          }`}
                        >
                          <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                          {gcalRule.autoSyncEnabled
                            ? `Google Cal auto-sync (${gcalRule.googleCalendarSummary})${gcalRule.lastSyncedAt ? ` · ${gcalRule.lastSyncedAt}` : ''}`
                            : `Google Cal linked (${gcalRule.googleCalendarSummary})`}
                        </span>
                      )}
                    </div>

                    {prop.defaultCleanerId && (
                      <div className="pt-1">
                        <BackupCleanersControl property={prop} cleaners={cleaners} />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {prop.propertyType === 'airbnb_str' && (
                      <button
                        type="button"
                        onClick={() => openAutoScheduleForProp(prop)}
                        aria-expanded={isAutoOpen}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full transition-all whitespace-nowrap cursor-pointer ${
                          isAutoOpen
                            ? 'text-cta-ink bg-cta shadow-xs'
                            : 'text-accent bg-accent-soft border border-accent-line hover:bg-surface-solid'
                        }`}
                      >
                        <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {isAutoOpen ? 'Hide Auto-Schedule' : 'Auto-Schedule Turnover'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openPricingForProp(prop)}
                      aria-expanded={isPricingOpen}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-full border transition-colors whitespace-nowrap cursor-pointer ${
                        isPricingOpen
                          ? 'text-ink bg-surface-muted border-accent-line'
                          : 'text-ink bg-surface-solid border-line-strong hover:border-accent-line'
                      }`}
                    >
                      <DollarSign className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                      <span>Pricing</span>
                    </button>

                    {onOpenGoogleCalendarModal && (
                      <button
                        type="button"
                        onClick={() => onOpenGoogleCalendarModal(prop)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink bg-surface-solid border border-line-strong rounded-full hover:border-accent-line hover:text-accent transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Calendar className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                        <span>{gcalRule ? 'Google Cal Rule' : 'Google Cal Sync'}</span>
                      </button>
                    )}

                    {prop.propertyType === 'airbnb_str' ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenIcalSyncModal) {
                            onOpenIcalSyncModal(prop);
                          } else if (isSyncOpen) {
                            setActiveSyncPropId(null);
                          } else {
                            openSyncPanel(prop);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {!onOpenIcalSyncModal && isSyncOpen
                            ? 'Hide Calendar Sync'
                            : 'Sync Airbnb Calendar'}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onQuickBookProperty(prop)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                      >
                        <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Book Next Clean</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDeleteProp(prop.id)}
                      aria-label={`Delete ${prop.name}`}
                      className="p-2 text-ink-muted hover:text-danger rounded-xl hover:bg-danger-soft cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Quick-Action: Auto-Schedule Turnover Window Calculator */}
                {isAutoOpen && liveTurnoverCalc && liveTurnoverPricing && (
                  <div className="border-t border-line bg-surface-subtle/80 p-6 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-accent-soft border border-accent-line text-accent flex items-center justify-center shrink-0">
                          <Clock className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div>
                          <h3 className="font-display text-sm font-bold text-ink">
                            Auto-Schedule Turnover Window
                          </h3>
                          <p className="text-xs text-ink-muted">
                            Enter guest checkout &amp; next check-in to calculate exact clean hours and pricing.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => applyAutoPreset('same_day_flip')}
                          className="px-2.5 py-1 text-xs font-semibold text-ink bg-surface-solid border border-line hover:border-accent-line rounded-full cursor-pointer"
                        >
                          Same-Day Flip (10a → 4p)
                        </button>
                        <button
                          type="button"
                          onClick={() => applyAutoPreset('late_checkout')}
                          className="px-2.5 py-1 text-xs font-semibold text-ink bg-surface-solid border border-line hover:border-accent-line rounded-full cursor-pointer"
                        >
                          Tight Flip (11a → 3p)
                        </button>
                        <button
                          type="button"
                          onClick={() => applyAutoPreset('next_day')}
                          className="px-2.5 py-1 text-xs font-semibold text-ink bg-surface-solid border border-line hover:border-accent-line rounded-full cursor-pointer"
                        >
                          Next-Day Turn
                        </button>
                        <button
                          type="button"
                          onClick={() => applyAutoPreset('open_window')}
                          className="px-2.5 py-1 text-xs font-semibold text-ink bg-surface-solid border border-line hover:border-accent-line rounded-full cursor-pointer"
                        >
                          Open Window
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                      {/* Left: Checkout / Checkin Controls */}
                      <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-xs font-semibold text-ink-secondary mb-1">
                            Guest checkout date
                          </label>
                          <input
                            type="date"
                            value={checkoutDate}
                            min={todayIsoDate(0)}
                            onChange={(e) => {
                              setCheckoutDate(e.target.value);
                              if (checkinMode === 'same_day') {
                                setNextCheckinDate(e.target.value);
                              }
                            }}
                            className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-ink-secondary mb-1">
                            Guest checkout time
                          </label>
                          <input
                            type="time"
                            value={checkoutTime}
                            onChange={(e) => setCheckoutTime(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-ink-secondary mb-1">
                            Next guest check-in
                          </label>
                          <select
                            value={checkinMode}
                            onChange={(e) => {
                              const mode = e.target.value as CheckinTimingMode;
                              setCheckinMode(mode);
                              if (mode === 'same_day') {
                                setNextCheckinDate(checkoutDate);
                                setFlipBonusUsd('25');
                              } else {
                                setFlipBonusUsd('0');
                              }
                            }}
                            className="w-full px-3 py-2 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink"
                          >
                            <option value="same_day">Same day (back-to-back flip)</option>
                            <option value="next_day">Next day arrival</option>
                            <option value="custom">Custom check-in date</option>
                            <option value="none">No upcoming guest yet</option>
                          </select>
                        </div>

                        {checkinMode !== 'none' && (
                          <div className="grid grid-cols-2 gap-2">
                            {checkinMode === 'custom' && (
                              <div>
                                <label className="block text-xs font-semibold text-ink-secondary mb-1">
                                  Check-in date
                                </label>
                                <input
                                  type="date"
                                  value={nextCheckinDate}
                                  min={checkoutDate}
                                  onChange={(e) => setNextCheckinDate(e.target.value)}
                                  className="w-full px-2.5 py-2 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                                />
                              </div>
                            )}
                            <div className={checkinMode === 'custom' ? '' : 'col-span-2'}>
                              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                                Next guest check-in time
                              </label>
                              <input
                                type="time"
                                value={nextCheckinTime}
                                onChange={(e) => setNextCheckinTime(e.target.value)}
                                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                              />
                            </div>
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-semibold text-ink-secondary mb-1">
                            Turnover buffer (before &amp; after)
                          </label>
                          <select
                            value={bufferMinutes}
                            onChange={(e) => setBufferMinutes(Number(e.target.value))}
                            className="w-full px-3 py-2 text-xs font-mono bg-surface-solid border border-line-strong rounded-xl text-ink"
                          >
                            <option value={0}>0 min (immediate entry)</option>
                            <option value={15}>15 min buffer</option>
                            <option value={30}>30 min buffer (recommended)</option>
                            <option value={45}>45 min buffer</option>
                          </select>
                        </div>

                        {checkinMode === 'same_day' && (
                          <div>
                            <label className="block text-xs font-semibold text-ink-secondary mb-1">
                              Same-day flip premium (+$)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={500}
                              value={flipBonusUsd}
                              onChange={(e) => setFlipBonusUsd(e.target.value)}
                              className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                            />
                          </div>
                        )}
                      </div>

                      {/* Right: Instant Calculated Result Card */}
                      <div className="lg:col-span-5 glass-focal text-ink rounded-2xl p-5 flex flex-col justify-between gap-4">
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-ink-muted font-medium">
                              Calculated Clean Window
                            </span>
                            <span
                              className={`font-semibold ${
                                liveTurnoverCalc.recommendedUrgency === 'rush'
                                  ? 'text-danger'
                                  : liveTurnoverCalc.recommendedUrgency === 'same_day'
                                    ? 'text-warning'
                                    : 'text-success'
                              }`}
                            >
                              {URGENCY_LABELS[liveTurnoverCalc.recommendedUrgency]}
                            </span>
                          </div>

                          <p className="font-mono tabular-nums text-2xl font-bold text-ink">
                            {liveTurnoverCalc.timeWindow}
                          </p>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums text-ink-muted">
                            <span>{liveTurnoverCalc.availableLabel} window</span>
                            <span aria-hidden="true">·</span>
                            <span>{liveTurnoverCalc.estimatedLabel} est. clean</span>
                          </div>

                          {liveTurnoverCalc.windowTooTight && (
                            <p className="flex items-start gap-1.5 text-xs text-warning bg-warning-soft border border-warning-line rounded-xl px-3 py-2 leading-snug">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                              <span>
                                Available window ({liveTurnoverCalc.availableLabel}) is tighter than the{' '}
                                {liveTurnoverCalc.estimatedLabel} solo clean estimate.
                              </span>
                            </p>
                          )}

                          <div className="pt-2.5 border-t border-line space-y-1 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="text-ink-muted">
                                {liveTurnoverPricing.urgencyBonus > 0
                                  ? `Rate ($${liveTurnoverPricing.baseRate} + $${liveTurnoverPricing.urgencyBonus} flip)`
                                  : 'Property rate'}
                              </span>
                              <span className="font-mono tabular-nums font-bold text-ink">
                                ${liveTurnoverPricing.postedPrice}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-xs text-ink-muted">
                              <span>
                                Cleaner keeps (90% · ~${liveTurnoverPricing.estimatedHourlyNetUsd}/hr)
                              </span>
                              <span className="font-mono tabular-nums text-success font-semibold">
                                ${liveTurnoverPricing.cleanerNetUsd}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          {onCustomizeTurnover && (
                            <button
                              type="button"
                              onClick={() =>
                                onCustomizeTurnover({
                                  property: prop,
                                  scheduledDate: checkoutDate,
                                  timeWindow: liveTurnoverCalc.timeWindow,
                                  urgency: liveTurnoverCalc.recommendedUrgency,
                                  postedPrice: liveTurnoverPricing.postedPrice,
                                  guestCheckoutNote: liveTurnoverCalc.guestCheckoutNote,
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold text-ink-secondary hover:text-ink cursor-pointer"
                            >
                              <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                              <span>Photos / Edit →</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={schedulingTurnover}
                            onClick={() => void handleConfirmAutoSchedule(prop)}
                            className="ml-auto px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full active:scale-[0.98] disabled:opacity-60 transition-all cursor-pointer whitespace-nowrap"
                          >
                            {schedulingTurnover
                              ? 'Scheduling...'
                              : `Schedule Turnover ($${liveTurnoverPricing.postedPrice})`}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Inline Property Pricing Breakdown & Rate Editor */}
                {isPricingOpen && (
                  <div className="border-t border-line bg-surface-subtle/75 p-6 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-sm font-bold text-ink">
                          Property Pricing &amp; Payout Breakdown — {prop.name}
                        </h3>
                        <p className="text-xs text-ink-muted">
                          Benchmark estimated from {prop.beds} bd / {prop.baths} ba /{' '}
                          {prop.sqft.toLocaleString()} sqft ({editPricing.estimatedCleanLabel} solo clean
                          {propQuoteRange
                            ? ` · Fair range $${propQuoteRange.rangeLowUsd}–$${propQuoteRange.rangeHighUsd}`
                            : ''}
                          ).
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setEditingPriceValue(String(editPricing.suggestedSizeRate))}
                        className="self-start sm:self-auto px-3 py-1.5 text-xs font-semibold text-accent bg-accent-soft border border-accent-line rounded-full hover:bg-surface-solid cursor-pointer whitespace-nowrap"
                      >
                        Use Size Benchmark (${editPricing.suggestedSizeRate})
                      </button>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      {/* Rate Editor */}
                      <div className="lg:col-span-5 glass-panel rounded-2xl p-4 space-y-3">
                        <label className="block text-xs font-semibold text-ink-secondary">
                          {prop.propertyType === 'airbnb_str'
                            ? 'Standard Turnover Rate ($ USD)'
                            : 'Standard Home Clean Rate ($ USD)'}
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={30}
                            max={5000}
                            value={editingPriceValue}
                            onChange={(e) => setEditingPriceValue(e.target.value)}
                            className="flex-1 min-w-0 px-3.5 py-2 text-sm font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                          />
                          <button
                            type="button"
                            disabled={savingPriceId === prop.id}
                            onClick={() => void handleSavePropertyPrice(prop)}
                            className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-xl disabled:opacity-50 cursor-pointer whitespace-nowrap"
                          >
                            {savingPriceId === prop.id ? 'Saving...' : 'Save Rate'}
                          </button>
                        </div>
                        <LowRateWarning
                          price={Number(editingPriceValue)}
                          suggested={suggestPropertyRateUsd(
                            prop.beds,
                            prop.baths,
                            prop.sqft,
                            prop.propertyType === 'airbnb_str' ? 'turnover' : 'standard'
                          )}
                        />
                        <p className="text-xs text-ink-muted leading-relaxed">
                          Used automatically for 2-click rebooking, Auto-Schedule Turnovers, and calendar sync imports.
                        </p>
                      </div>

                      {/* Transparent Split Summary */}
                      <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="glass-panel rounded-2xl p-4 space-y-1">
                          <p className="text-xs font-semibold text-ink-muted">
                            Cleaner Take-Home (90%)
                          </p>
                          <p className="font-mono tabular-nums text-xl font-bold text-success">
                            ${editPricing.cleanerNetUsd}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-ink-muted">
                            ~${editPricing.estimatedHourlyNetUsd}/hr · 100% tips
                          </p>
                        </div>

                        <div className="glass-panel rounded-2xl p-4 space-y-1">
                          <p className="text-xs font-semibold text-ink-muted">
                            LINX Cleaner Fee ({editPricing.cleanerFeePct}%)
                          </p>
                          <p className="font-mono tabular-nums text-xl font-bold text-ink">
                            ${editPricing.cleanerFeeUsd}
                          </p>
                          <p className="text-xs text-ink-muted">
                            Deducted from payout · $0 on tips
                          </p>
                        </div>

                        <div className="glass-panel rounded-2xl p-4 space-y-1">
                          <p className="text-xs font-semibold text-ink-muted">
                            Your Property Plan
                          </p>
                          <p className="font-mono tabular-nums text-sm font-bold text-ink pt-0.5">
                            {editPricing.hostPlanSummary}
                          </p>
                          <p className="text-xs text-ink-muted leading-snug">
                            {editPricing.hostPlanSubtext}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Live Airbnb iCal Parser & Turnover Generator (STR mode only) */}
                {isStr && isSyncOpen && (
                  <div className="border-t border-line bg-surface-subtle/75 p-6 space-y-4">
                    <div>
                      <p className="text-sm font-bold text-ink">
                        Airbnb / VRBO Calendar Sync
                      </p>
                      <p className="text-xs text-ink-secondary">
                        Paste your Airbnb or VRBO calendar export link (pre-loaded with sample
                        upcoming bookings so you can test automatic turnovers right away).
                      </p>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-medium text-ink-secondary mb-1">
                            Airbnb / VRBO calendar URL
                          </label>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.icalUrl}
                            value={syncIcalUrl}
                            onChange={(e) => setSyncIcalUrl(e.target.value)}
                            className="w-full px-3.5 py-2 text-xs font-mono bg-surface-solid border border-line-strong rounded-xl text-ink"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-ink-secondary mb-1">
                            Calendar feed preview (editable)
                          </label>
                          <textarea
                            rows={6}
                            value={rawIcsInput}
                            onChange={(e) => setRawIcsInput(e.target.value)}
                            className="w-full px-3.5 py-2 text-xs font-mono bg-surface-solid border border-line-strong rounded-xl text-ink resize-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleParseIcs}
                          className="px-3.5 py-2 text-xs font-semibold text-ink bg-surface-solid border border-line-strong rounded-xl hover:bg-surface-muted cursor-pointer"
                        >
                          Refresh Calendar Preview
                        </button>
                      </div>

                      <div className="glass-panel rounded-2xl p-4 flex flex-col justify-between gap-4">
                        <div className="space-y-3">
                          <p className="text-xs font-bold text-ink">
                            Detected Turnovers ({parsedEvents.length})
                          </p>
                          {parsedEvents.length === 0 ? (
                            <p className="text-xs text-ink-muted">
                              No checkout dates found in the pasted calendar data.
                            </p>
                          ) : (
                            <div className="divide-y divide-line-soft">
                              {parsedEvents.map((evt) => (
                                <div key={evt.uid} className="py-2.5 space-y-0.5">
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-mono tabular-nums font-semibold text-ink">
                                      {formatReadableDate(evt.checkoutDate)}
                                    </span>
                                    <span
                                      className={
                                        evt.sameDayFlip
                                          ? 'text-warning font-semibold'
                                          : 'text-ink-muted'
                                      }
                                    >
                                      {evt.sameDayFlip ? 'Same-day turnover' : 'Standard turnover'}
                                    </span>
                                  </div>
                                  <p className="text-xs text-ink-muted">{evt.note}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={syncingJobs || parsedEvents.length === 0}
                          onClick={() => handleCreateTurnoversFromCalendar(prop)}
                          className="w-full px-4 py-2.5 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover active:scale-[0.98] disabled:opacity-50 transition-all cursor-pointer"
                        >
                          {syncingJobs
                            ? 'Creating Turnover Jobs...'
                            : `Create ${Math.min(3, parsedEvents.length)} Turnover Jobs Now ($${prop.defaultPrice} each)`}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

        </div>
      )}
    </div>
  );
}
