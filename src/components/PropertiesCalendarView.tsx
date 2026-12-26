import './OwnerForms.css';
import { PropertyEditor } from './PropertyEditor';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Calendar,
  Check,
  Clock,
  Home,
  Search,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  createJobWithAccess,
  deleteHostProperty,
  updatePropertyDefaultCleaner,
} from '../services/linxFirestore';
import {
  PROPERTY_TYPE_LABELS,
  URGENCY_LABELS,
  type CleanType,
  type CleanerProfile,
  type HostType,
  type JobUrgency,
  type Property,
} from '../types/linx';
import {
  formatReadableDate,
  todayIsoDate,
} from '../lib/ical';
import {
  calculatePropertyPricing,
  calculateTurnoverWindow,
} from '../lib/turnoverPricing';
import type { GoogleCalendarSyncRule } from '../lib/googleCalendar';
import type { PostJobInput } from './PostJobModal';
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
  onOpenIcalSyncModal: (prop?: Property) => void;
  onOpenGoogleCalendarModal?: (prop?: Property) => void;
  onRunGoogleSyncNow?: () => void;
}

type CheckinTimingMode = 'same_day' | 'next_day' | 'custom' | 'none';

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
  const [editor, setEditor] = useState<Property | 'new' | null>(null);
  const [search, setSearch] = useState('');
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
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

  const query = search.trim().toLowerCase();
  const visibleProperties = properties.filter(prop => !query || [prop.name, prop.town, prop.streetAddress, PROPERTY_TYPE_LABELS[prop.propertyType]]
    .some(value => value?.toLowerCase().includes(query)));

  useEffect(() => {
    if (!initialAutoSchedulePropId) return;
    const target =
      properties.find(p => p.id === initialAutoSchedulePropId && p.propertyType === 'airbnb_str');
    if (target) {
      setSearch('');
      setAutoSchedulePropId(target.id);
      setSettingsId(null);
      setCheckoutDate(todayIsoDate(1));
      setCheckoutTime('10:00');
      setCheckinMode('same_day');
      setNextCheckinDate(todayIsoDate(1));
      setNextCheckinTime('16:00');
      setBufferMinutes(30);
      setFlipBonusUsd('25');
    }
    onConsumeInitialAutoSchedule?.();
  }, [initialAutoSchedulePropId, onConsumeInitialAutoSchedule, properties]);

  useEffect(() => {
    if (autoSchedulePropId) {
      document.getElementById('linx-property-' + autoSchedulePropId)?.scrollIntoView({ block: 'nearest' });
    }
  }, [autoSchedulePropId]);

  const activeAutoProp = useMemo(
    () => properties.find((p) => p.id === autoSchedulePropId) || null,
    [autoSchedulePropId, properties]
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
    setSettingsId(null);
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
        source: 'manual',
        guestCheckoutNote: liveTurnoverCalc.guestCheckoutNote,
        notes:
          `Auto-scheduled ${liveTurnoverCalc.estimatedLabel} est. clean (${prop.beds} bd / ${prop.baths} ba).`,
        invitedCleanerId: '',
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
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not schedule this turnover. Please try again.');
    } finally {
      setSchedulingTurnover(false);
    }
  };

  const validWindow = !!liveTurnoverCalc && checkoutDate >= todayIsoDate() && !!checkoutTime &&
    (checkinMode === 'none' || (!!nextCheckinTime && !!effectiveNextCheckinDate && effectiveNextCheckinDate >= checkoutDate)) &&
    liveTurnoverCalc.availableMinutes >= 60 &&
    (checkinMode !== 'same_day' || (Number(flipBonusUsd) >= 0 && Number(flipBonusUsd) <= 500));

  const changeProperty = async (prop: Property, task: () => Promise<void>, message: string) => {
    setBusyId(prop.id);
    setNotice(null);
    try {
      await task();
      await onRefresh();
      setNotice(message);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Changes could not be saved. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="owner-fields space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold text-ink">Properties</h1>
        <button type="button" className="owner-button primary" onClick={() => { setEditor('new'); setNotice(null); }}>
          <Plus className="size-4" aria-hidden="true" /> Add property
        </button>
      </div>
      {editor && (
        <PropertyEditor
          hostId={hostId}
          initial={editor === 'new' ? null : editor}
          defaultType={isStr ? 'airbnb_str' : 'residential'}
          properties={properties}
          onClose={() => setEditor(null)}
          onSave={async (property, post) => {
            setEditor(null);
            setSearch('');
            setSettingsId(null);
            setNotice(`${property.name} saved. Your next job will use these details.`);
            try {
              await onRefresh();
            } catch {
              setNotice('Property saved. Refresh this page to see the latest changes.');
              return;
            }
            if (post) onQuickBookProperty(property);
          }}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {properties.length > 1 && (
          <div className="relative grow max-w-sm min-w-0 basis-full md:basis-52">
            <Search className="absolute size-4 text-ink-muted top-1/2 -translate-y-1/2 left-3 pointer-events-none" aria-hidden="true" />
            <input type="search" className="!pl-9" value={search} onChange={event => setSearch(event.target.value)}
              aria-label="Search properties" placeholder="Search properties" />
          </div>
        )}
        {onOpenGoogleCalendarModal && (
          <button type="button" onClick={() => onOpenGoogleCalendarModal()} className="owner-button">
            <Calendar className={`size-4 ${googleCalendarConnected ? 'text-success' : 'text-ink-muted'}`} aria-hidden="true" />
            Google Calendar
          </button>
        )}
        {googleCalendarConnected && googleSyncRules.some(rule => rule.autoSyncEnabled) && onRunGoogleSyncNow && (
          <button type="button" disabled={syncingGoogleNow} onClick={onRunGoogleSyncNow} className="owner-button">
            <RefreshCw className={`size-4 ${syncingGoogleNow ? 'animate-spin' : ''}`} aria-hidden="true" />
            {syncingGoogleNow ? 'Syncing…' : 'Sync now'}
          </button>
        )}
        <button type="button" className="owner-button" onClick={() => setShowCostEstimator(v => !v)} aria-expanded={showCostEstimator}>
          <Calculator className="size-4 text-ink-muted" aria-hidden="true" /> Cost estimator
        </button>
      </div>
      {showCostEstimator && (
        <InstantQuoteCalculatorWidget
          hostType={hostType}
          properties={properties}
          onPostJobWithQuote={preset => onPostJobWithQuote?.(preset)}
          onOpenAutoSchedule={id => {
            const property = properties.find(item => item.id === id);
            if (property) {
              setSearch('');
              openAutoScheduleForProp(property);
            }
          }}
          title="Estimate cleaning costs"
          subtitle="Check the size, timing and estimated price before posting."
        />
      )}

      {notice && <p role="status" className="text-sm bg-accent-soft text-ink-secondary rounded-lg px-3 py-2">{notice}</p>}
      {visibleProperties.length === 0 ? (
        <div className="glass-panel rounded-2xl p-7 text-center space-y-2">
          <Home className="size-6 text-accent mx-auto" aria-hidden="true" />
          <h2 className="text-base font-semibold">{query ? 'No matching properties' : 'Save your property once'}</h2>
          {query ? (
            <button type="button" className="font-semibold text-accent-hover cursor-pointer" onClick={() => setSearch('')}>Clear search</button>
          ) : (
            <p className="text-sm text-ink-secondary max-w-sm mx-auto">Add a home or rental to reuse the price, size and private instructions on every visit.</p>
          )}
        </div>
      ) : (
        <div className="glass-panel rounded-2xl divide-y divide-line overflow-hidden">
          {visibleProperties.map(prop => {
            const isAutoOpen = autoSchedulePropId === prop.id;
            const isSettingsOpen = settingsId === prop.id;
            const rental = prop.propertyType === 'airbnb_str';
            const rule = googleSyncRules.find(item => item.propertyId === prop.id);
            const type = PROPERTY_TYPE_LABELS[prop.propertyType];
            const Icon = rental ? Calendar : Home;
            return (
              <div key={prop.id} id={`linx-property-${prop.id}`} tabIndex={-1}
                className="scroll-mt-24 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <div className="p-4 sm:px-5 flex flex-wrap items-center gap-y-3 gap-x-4">
                  <div className="flex items-start gap-3 min-w-0 flex-1 basis-64">
                    <div className="grid place-items-center bg-accent-soft rounded-lg size-9 shrink-0 text-accent">
                      <Icon className="size-[18px]" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 break-words">
                      <h2 className="text-sm font-semibold">{prop.name}</h2>
                      <p className="text-sm text-ink-secondary">{prop.town} · {type}</p>
                      <p className="text-xs text-ink-muted mt-1">{prop.beds} bd · {prop.baths} ba · {prop.sqft.toLocaleString()} sq ft</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span className="text-sm font-semibold tabular-nums">${prop.defaultPrice} <span className="font-normal text-xs text-ink-muted">/ visit</span></span>
                    {rental && (
                      <button type="button" onClick={() => onOpenIcalSyncModal(prop)}
                        className="flex items-center gap-1.5 text-sm font-semibold text-accent-hover cursor-pointer hover:underline py-2">
                        {prop.icalConnected ? <Check className="size-4 text-success" aria-hidden="true"/> : <RefreshCw className="size-3.5" aria-hidden="true" />}
                        {prop.icalConnected ? 'iCal connected' : 'Connect iCal'}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="owner-button" aria-expanded={isSettingsOpen}
                      onClick={() => { setSettingsId(isSettingsOpen ? null : prop.id); setAutoSchedulePropId(null); }}>
                      <SlidersHorizontal className="size-3.5" aria-hidden="true" /> Details
                    </button>
                    <button type="button" className="owner-button primary" onClick={() => onQuickBookProperty(prop)}>
                      Post job
                    </button>
                  </div>
                </div>

                {isSettingsOpen && (
                  <div className="px-4 sm:px-5 py-4 border-t border-line-soft bg-surface-subtle/70 space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5 min-w-0 break-words">
                        <h3 className="text-sm font-semibold">Property details</h3>
                        <p className="text-ink-secondary">{prop.streetAddress}</p>
                        <p className="text-xs text-ink-muted">Private access details are hidden until booking.</p>
                        <button type="button" className="text-accent-hover font-semibold text-sm cursor-pointer hover:underline py-1" onClick={() => setEditor(prop)}>
                          Edit property and rate
                        </button>
                      </div>
                      <div>
                        <label className="owner-label">
                          Preferred cleaner
                          <select value={prop.defaultCleanerId || ''} disabled={!!busyId}
                            onChange={event => {
                              const id = event.target.value;
                              const cleaner = cleaners.find(c => c.uid === id);
                              void changeProperty(prop, () => updatePropertyDefaultCleaner(prop.id, id, cleaner?.displayName || ''), 'Cleaner preference saved.');
                            }}>
                            <option value="">Open job board</option>
                            {prop.defaultCleanerId && !cleaners.some(c => c.uid === prop.defaultCleanerId) && (
                              <option disabled value={prop.defaultCleanerId}>{prop.defaultCleanerName || 'Previous cleaner'} (unavailable)</option>
                            )}
                            {cleaners.map(c => <option value={c.uid} key={c.uid}>{c.displayName} · {c.homeTown}</option>)}
                          </select>
                        </label>
                        <p className="text-xs mt-2 text-ink-muted">
                          {prop.icalConnected ? 'Future iCal checkouts use this preference. ' : ''}Manual posts go to the board unless you choose a private email request.
                        </p>
                        {prop.defaultCleanerId && <BackupCleanersControl property={prop} cleaners={cleaners} />}
                      </div>
                    </div>
                    {(prop.icalConnected || rule) && <div className="text-xs text-ink-secondary">
                      {prop.icalConnected && <p>Automatic checkouts enabled {prop.lastSyncedAt && `· Last sync ${prop.lastSyncedAt}`}</p>}
                      {rule && <p>Google Calendar · {rule.googleCalendarSummary} · {rule.autoSyncEnabled ? 'Auto-sync on' : 'Linked'} {rule.lastSyncedAt}</p>}
                    </div>}
                    <div className="flex items-center flex-wrap gap-2">
                      {rental && (
                        <button type="button" className="owner-button" onClick={() => openAutoScheduleForProp(prop)}>
                          <Clock className="size-4" aria-hidden="true" /> Plan a turnover
                        </button>
                      )}
                      {onOpenGoogleCalendarModal && (
                        <button type="button" className="owner-button" onClick={() => onOpenGoogleCalendarModal(prop)}>
                          <Calendar className="size-4" aria-hidden="true" /> Google Calendar
                        </button>
                      )}
                      <button type="button" disabled={!!busyId} className="inline-flex items-center gap-1 ml-auto p-2 rounded-lg text-danger hover:bg-danger-soft cursor-pointer text-xs"
                        onClick={() => {
                          if (window.confirm(`Delete ${prop.name} and its saved access details? This cannot be undone.`)) {
                            void changeProperty(prop, () => deleteHostProperty(prop.id), 'Property deleted.');
                          }
                        }}>
                        <Trash2 className="size-4" aria-hidden="true" /> Delete property
                      </button>
                    </div>
                  </div>
                )}
                {isAutoOpen && (
                  <button type="button" onClick={() => setAutoSchedulePropId(null)} className="text-accent-hover text-sm font-medium px-5 pb-3 cursor-pointer">
                    Close turnover planner
                  </button>
                )}
                {/* Quick-Action: Plan a turnover Calculator */}
                {isAutoOpen && liveTurnoverCalc && liveTurnoverPricing && (
                  <div className="border-t border-line bg-surface-subtle/75 p-4 sm:p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-accent-soft border border-accent-line text-accent flex items-center justify-center shrink-0">
                          <Clock className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div>
                          <h3 className="font-display text-sm font-bold text-ink">
                            Plan a turnover
                          </h3>
                          <p className="text-xs text-ink-muted">
                            Check the time between guests before posting to the job board.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => applyAutoPreset('same_day_flip')}
                          className="px-2.5 py-1 text-xs font-semibold text-ink bg-surface-solid border border-line hover:border-accent-line rounded-lg cursor-pointer"
                        >
                          Same day
                        </button>
                        <button
                          type="button"
                          onClick={() => applyAutoPreset('late_checkout')}
                          className="px-2.5 py-1 text-xs font-semibold text-ink bg-surface-solid border border-line hover:border-accent-line rounded-lg cursor-pointer"
                        >
                          Late checkout
                        </button>
                        <button
                          type="button"
                          onClick={() => applyAutoPreset('next_day')}
                          className="px-2.5 py-1 text-xs font-semibold text-ink bg-surface-solid border border-line hover:border-accent-line rounded-lg cursor-pointer"
                        >
                          Next day
                        </button>
                        <button
                          type="button"
                          onClick={() => applyAutoPreset('open_window')}
                          className="px-2.5 py-1 text-xs font-semibold text-ink bg-surface-solid border border-line hover:border-accent-line rounded-lg cursor-pointer"
                        >
                          Open window
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                      {/* Left: Checkout / Checkin Controls */}
                      <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label htmlFor="schedule-checkoutDate" className="block text-xs font-semibold text-ink-secondary mb-1">
                            Guest checkout date
                          </label>
                          <input
                            type="date"
                            id="schedule-checkoutDate" value={checkoutDate}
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
                          <label htmlFor="schedule-checkoutTime" className="block text-xs font-semibold text-ink-secondary mb-1">
                            Guest checkout time
                          </label>
                          <input
                            type="time"
                            id="schedule-checkoutTime" value={checkoutTime}
                            onChange={(e) => setCheckoutTime(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                          />
                        </div>

                        <div>
                          <label htmlFor="schedule-checkinMode" className="block text-xs font-semibold text-ink-secondary mb-1">
                            Next guest check-in
                          </label>
                          <select
                            id="schedule-checkinMode" value={checkinMode}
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
                          <div className="grid grid-cols-1 gap-2">
                            {checkinMode === 'custom' && (
                              <div>
                                <label htmlFor="schedule-nextCheckinDate" className="block text-xs font-semibold text-ink-secondary mb-1">
                                  Check-in date
                                </label>
                                <input
                                  type="date"
                                  id="schedule-nextCheckinDate" value={nextCheckinDate}
                                  min={checkoutDate}
                                  onChange={(e) => setNextCheckinDate(e.target.value)}
                                  className="w-full px-2.5 py-2 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                                />
                              </div>
                            )}
                            <div className="min-w-0">
                              <label htmlFor="schedule-nextCheckinTime" className="block text-xs font-semibold text-ink-secondary mb-1">
                                Next guest check-in time
                              </label>
                              <input
                                type="time"
                                id="schedule-nextCheckinTime" value={nextCheckinTime}
                                onChange={(e) => setNextCheckinTime(e.target.value)}
                                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                              />
                            </div>
                          </div>
                        )}

                        <div>
                          <label htmlFor="schedule-bufferMinutes" className="block text-xs font-semibold text-ink-secondary mb-1">
                            Turnover buffer (before &amp; after)
                          </label>
                          <select
                            id="schedule-bufferMinutes" value={bufferMinutes}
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
                            <label htmlFor="schedule-flipBonusUsd" className="block text-xs font-semibold text-ink-secondary mb-1">
                              Same-day flip premium (+$)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={500}
                              id="schedule-flipBonusUsd" value={flipBonusUsd}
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

                          {!validWindow && <p className="text-xs text-danger" role="alert">Enter valid dates, times and pay. Leave at least one hour between cleaning start and finish.</p>}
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
                              disabled={!validWindow}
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
                              <span>Edit details</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={schedulingTurnover || !validWindow}
                            onClick={() => void handleConfirmAutoSchedule(prop)}
                            className="ml-auto px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-lg active:scale-[0.98] disabled:opacity-60 transition-all cursor-pointer whitespace-nowrap"
                          >
                            {schedulingTurnover
                              ? 'Scheduling...'
                              : `Post to board · $${liveTurnoverPricing.postedPrice}`}
                          </button>
                        </div>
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
