import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Download,
  FileUp,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  FIELD_LIMITS,
  type CleanerProfile,
  type Job,
  type ParsedTurnoverEvent,
  type Property,
} from '../types/linx';
import {
  formatReadableDate,
  generateSampleAirbnbIcs,
  parseAirbnbIcs,
  todayIsoDate,
} from '../lib/ical';
import { syncPropertyIcalOnServer } from '../services/linxSaaS';

export interface IcalSyncRuleConfig {
  platform: 'airbnb' | 'vrbo' | 'other';
  autoSyncEnabled: boolean;
  defaultTimeWindow: string;
  turnoverRate: number;
  sameDayBonus: number;
  allowBids: boolean;
  preferredCleanerId: string;
  preferredCleanerName: string;
}

interface AirbnbIcalSyncModalProps {
  isSignedIn?: boolean;
  properties: Property[];
  initialPropertyId?: string | null;
  cleaners: CleanerProfile[];
  existingJobs: Job[];
  onSaveSettings: (
    prop: Property,
    icalUrl: string,
    icalConnected: boolean,
    rules: IcalSyncRuleConfig
  ) => Promise<void>;
  onImportTurnovers: (
    prop: Property,
    icalUrl: string,
    icalConnected: boolean,
    events: ParsedTurnoverEvent[],
    rules: IcalSyncRuleConfig
  ) => Promise<void>;
  onAddRentalClick: () => void;
  onOpenGoogleCalendarModal?: () => void;
  onClose: () => void;
}

const TIME_WINDOW_PRESETS = [
  '10:30 AM – 3:30 PM',
  '11:00 AM – 4:00 PM',
  '10:00 AM – 2:30 PM',
];

export function AirbnbIcalSyncModal({
  isSignedIn = false,
  properties,
  initialPropertyId = null,
  cleaners,
  existingJobs,
  onSaveSettings,
  onImportTurnovers,
  onAddRentalClick,
  onOpenGoogleCalendarModal,
  onClose,
}: AirbnbIcalSyncModalProps) {
  const rentalProperties = useMemo(() => {
    const str = properties.filter((p) => p.propertyType === 'airbnb_str');
    return str.length > 0 ? str : properties;
  }, [properties]);

  const [selectedPropId, setSelectedPropId] = useState<string>(() => {
    if (initialPropertyId && rentalProperties.some((p) => p.id === initialPropertyId)) {
      return initialPropertyId;
    }
    return rentalProperties[0]?.id || '';
  });

  const selectedProp = useMemo(
    () => rentalProperties.find((p) => p.id === selectedPropId) || null,
    [rentalProperties, selectedPropId]
  );

  const [platform, setPlatform] = useState<'airbnb' | 'vrbo' | 'other'>('airbnb');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(
    selectedProp?.icalConnected ?? true
  );
  const [icalUrl, setIcalUrl] = useState<string>(
    selectedProp?.icalUrl ||
      (selectedProp ? `https://www.airbnb.com/calendar/ical/${selectedProp.id}.ics` : '')
  );
  const [defaultTimeWindow, setDefaultTimeWindow] = useState<string>('10:30 AM – 3:30 PM');
  const [turnoverRate, setTurnoverRate] = useState<string>(
    String(selectedProp?.defaultPrice ?? 210)
  );
  const [sameDayBonus, setSameDayBonus] = useState<string>('25');
  const [allowBids, setAllowBids] = useState<boolean>(true);
  const [preferredCleanerId, setPreferredCleanerId] = useState<string>(
    selectedProp?.defaultCleanerId || ''
  );

  const [rawIcsInput, setRawIcsInput] = useState<string>(() =>
    selectedProp ? generateSampleAirbnbIcs(selectedProp.name) : ''
  );
  const [showRawEditor, setShowRawEditor] = useState(false);
  const [showPastEvents, setShowPastEvents] = useState(false);
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fetchNote, setFetchNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedProp) return;
    setAutoSyncEnabled(selectedProp.icalConnected || true);
    const defaultUrl =
      selectedProp.icalUrl ||
      `https://www.airbnb.com/calendar/ical/${selectedProp.id}.ics`;
    setIcalUrl(defaultUrl);
    if (defaultUrl.toLowerCase().includes('vrbo')) setPlatform('vrbo');
    else if (defaultUrl.toLowerCase().includes('airbnb')) setPlatform('airbnb');
    else setPlatform('other');
    setTurnoverRate(String(selectedProp.defaultPrice || 210));
    setPreferredCleanerId(selectedProp.defaultCleanerId || '');
    setRawIcsInput(generateSampleAirbnbIcs(selectedProp.name));
    setFetchNote(null);
    setErrorMsg(null);
  }, [selectedProp]);

  const parsedEvents = useMemo(() => {
    const all = parseAirbnbIcs(rawIcsInput);
    if (showPastEvents) return all;
    const today = todayIsoDate(0);
    return all.filter((e) => e.checkoutDate >= today);
  }, [rawIcsInput, showPastEvents]);

  const scheduledDatesForProp = useMemo(() => {
    const set = new Set<string>();
    if (!selectedProp) return set;
    for (const j of existingJobs) {
      if (j.status !== 'cancelled' && j.propertyId === selectedProp.id) {
        set.add(j.scheduledDate);
      }
    }
    return set;
  }, [existingJobs, selectedProp]);

  const removedBookingJobs = useMemo(() => {
    if (!selectedProp) return [];
    const today = todayIsoDate(0);
    const activeFeedDates = new Set(
      parseAirbnbIcs(rawIcsInput).map((ev) => ev.checkoutDate)
    );
    return existingJobs.filter(
      (j) =>
        j.propertyId === selectedProp.id &&
        j.source === 'airbnb_ical' &&
        (j.status === 'open' || j.status === 'hired') &&
        j.scheduledDate >= today &&
        !activeFeedDates.has(j.scheduledDate)
    );
  }, [existingJobs, rawIcsInput, selectedProp]);

  useEffect(() => {
    const newOnes = parsedEvents
      .filter((ev) => !scheduledDatesForProp.has(ev.checkoutDate))
      .map((ev) => ev.uid);
    setSelectedUids(newOnes);
  }, [parsedEvents, scheduledDatesForProp]);

  const buildRuleConfig = (): IcalSyncRuleConfig => {
    const cleaner = cleaners.find((c) => c.uid === preferredCleanerId);
    return {
      platform,
      autoSyncEnabled,
      defaultTimeWindow: defaultTimeWindow.trim() || '10:30 AM – 3:30 PM',
      turnoverRate: Math.max(40, Math.min(5000, Number(turnoverRate) || 200)),
      sameDayBonus: Math.max(0, Math.min(500, Number(sameDayBonus) || 0)),
      allowBids,
      preferredCleanerId,
      preferredCleanerName: cleaner?.displayName || '',
    };
  };

  const handlePlatformSwitch = (nextPlatform: 'airbnb' | 'vrbo' | 'other') => {
    setPlatform(nextPlatform);
    if (!selectedProp) return;
    if (!selectedProp.icalUrl) {
      if (nextPlatform === 'airbnb') {
        setIcalUrl(`https://www.airbnb.com/calendar/ical/${selectedProp.id}.ics`);
      } else if (nextPlatform === 'vrbo') {
        setIcalUrl(`https://www.vrbo.com/icalendar/${selectedProp.id}.ics`);
      } else {
        setIcalUrl(`https://calendar.example.com/${selectedProp.id}.ics`);
      }
    }
  };

  const handleTryLiveFetch = async () => {
    if (!icalUrl.trim()) return;
    setFetchingUrl(true);
    setFetchNote(null);
    setErrorMsg(null);
    try {
      if (isSignedIn && selectedProp) {
        const synced = await syncPropertyIcalOnServer(selectedProp.id, icalUrl.trim());
        setRawIcsInput(synced.rawIcs);
        setFetchNote(
          synced.upcomingEvents.length > 0
            ? `Server-side sync loaded ${synced.upcomingEvents.length} upcoming checkout(s) directly from your feed.`
            : `Connected to feed via Linx server (${synced.totalEvents} total events, 0 upcoming checkouts found).`
        );
        return;
      }

      const res = await fetch(icalUrl.trim());
      if (!res.ok) {
        throw new Error(`Calendar server returned status ${res.status}`);
      }
      const text = await res.text();
      if (!text.includes('BEGIN:VCALENDAR')) {
        throw new Error('The URL did not return valid .ics calendar data.');
      }
      setRawIcsInput(text);
      setFetchNote('Live .ics calendar feed loaded and parsed.');
    } catch (err) {
      if (isSignedIn) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to fetch the iCal URL from the server. Check that it is a valid HTTPS .ics feed.'
        );
      } else {
        setFetchNote(
          'Direct browser fetch was blocked by the external host (CORS). Sign in for server-side syncing, or upload/paste your exported .ics file below.'
        );
        setShowRawEditor(true);
      }
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleUploadIcsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawIcsInput(text);
    setFetchNote(`Loaded ${file.name} (${parseAirbnbIcs(text).length} checkouts found).`);
  };

  const toggleEventUid = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSaveOnly = async () => {
    if (!selectedProp) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSaveSettings(
        selectedProp,
        icalUrl.trim(),
        autoSyncEnabled,
        buildRuleConfig()
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save calendar settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndImport = async () => {
    if (!selectedProp) return;
    const chosen = parsedEvents.filter(
      (ev) => selectedUids.includes(ev.uid) && !scheduledDatesForProp.has(ev.checkoutDate)
    );
    if (chosen.length === 0) return;

    setSaving(true);
    setErrorMsg(null);
    try {
      const rules = buildRuleConfig();
      const enriched = chosen.map((ev) => ({
        ...ev,
        timeWindow: ev.sameDayFlip
          ? rules.defaultTimeWindow
          : ev.timeWindow || rules.defaultTimeWindow,
      }));
      await onImportTurnovers(
        selectedProp,
        icalUrl.trim(),
        autoSyncEnabled,
        enriched,
        rules
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not import turnovers.');
    } finally {
      setSaving(false);
    }
  };

  const importableCount = parsedEvents.filter(
    (ev) => selectedUids.includes(ev.uid) && !scheduledDatesForProp.has(ev.checkoutDate)
  ).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Airbnb & iCal Sync Configuration"
      className="fixed inset-0 z-50 bg-[#050912]/55 backdrop-blur-md flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="glass-modal rounded-3xl w-full max-w-4xl max-h-[92vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-line flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-accent-soft border border-accent-line text-accent flex items-center justify-center shrink-0">
              <RefreshCw className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-ink">
                Airbnb &amp; iCal Turnover Sync
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Link your .ics calendar feed to import guest checkouts cleanly without duplicates.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close Airbnb iCal modal"
            className="p-2 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {errorMsg && (
            <div className="bg-[#FEF2F2] dark:bg-red-950/45 border border-[#FECACA] dark:border-red-800/60 rounded-2xl px-4 py-3 text-xs font-medium text-[#B91C1C] dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {!selectedProp ? (
            <div className="bg-surface-subtle border border-line rounded-2xl p-10 text-center space-y-3">
              <Calendar className="w-8 h-8 text-accent mx-auto" aria-hidden="true" />
              <h3 className="font-display text-lg font-bold text-ink">
                Add a vacation rental first
              </h3>
              <p className="text-xs text-ink-secondary max-w-md mx-auto">
                Save your rental nickname, beds/baths, and private keypad code once so every
                imported Airbnb checkout creates a complete turnover job automatically.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onAddRentalClick();
                }}
                className="px-5 py-2.5 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover cursor-pointer"
              >
                Add Rental Listing
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Feed URL + Turnover Automation Rules */}
              <div className="lg:col-span-6 space-y-4">
                <div className="bg-surface-subtle/80 border border-line rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <label className="text-xs font-bold text-ink">1. Rental &amp; Feed</label>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoSyncEnabled}
                        onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                        className="accent-accent rounded"
                      />
                      <span>Auto-sync active</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                        Rental property
                      </label>
                      <select
                        value={selectedPropId}
                        onChange={(e) => setSelectedPropId(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-medium bg-surface-solid border border-line-strong rounded-xl text-ink"
                      >
                        {rentalProperties.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.town})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                        Booking platform
                      </label>
                      <select
                        value={platform}
                        onChange={(e) =>
                          handlePlatformSwitch(e.target.value as 'airbnb' | 'vrbo' | 'other')
                        }
                        className="w-full px-3 py-2 text-xs font-medium bg-surface-solid border border-line-strong rounded-xl text-ink"
                      >
                        <option value="airbnb">Airbnb (.ics export)</option>
                        <option value="vrbo">VRBO (.ics export)</option>
                        <option value="other">Other calendar (.ics)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                      iCal / .ics export URL
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        maxLength={FIELD_LIMITS.icalUrl}
                        value={icalUrl}
                        onChange={(e) => setIcalUrl(e.target.value)}
                        placeholder="https://www.airbnb.com/calendar/ical/..."
                        className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-surface-solid border border-line-strong rounded-xl text-ink"
                      />
                      <button
                        type="button"
                        disabled={fetchingUrl || !icalUrl.trim()}
                        onClick={() => void handleTryLiveFetch()}
                        className="px-3 py-2 text-xs font-semibold text-ink bg-surface-solid border border-line-strong rounded-xl hover:bg-surface-muted disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {fetchingUrl ? 'Checking...' : 'Fetch URL'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setRawIcsInput(generateSampleAirbnbIcs(selectedProp.name));
                        setFetchNote('Loaded sample upcoming reservations for preview.');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-accent bg-accent-soft border border-accent-line rounded-lg cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" aria-hidden="true" />
                      <span>Load Sample Feed</span>
                    </button>

                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-ink bg-surface-solid border border-line-strong rounded-lg hover:bg-surface-muted cursor-pointer">
                      <FileUp className="w-3 h-3" aria-hidden="true" />
                      <span>Upload .ics File</span>
                      <input
                        type="file"
                        accept=".ics,text/calendar"
                        onChange={(e) => void handleUploadIcsFile(e)}
                        className="sr-only"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => setShowRawEditor((v) => !v)}
                      className="px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      {showRawEditor ? 'Hide .ics Text' : 'Edit .ics Text'}
                    </button>
                  </div>

                  {fetchNote && (
                    <p className="text-[11px] text-ink-secondary bg-surface-solid border border-line rounded-xl px-3 py-2">
                      {fetchNote}
                    </p>
                  )}

                  {showRawEditor && (
                    <textarea
                      rows={5}
                      value={rawIcsInput}
                      onChange={(e) => setRawIcsInput(e.target.value)}
                      className="w-full px-3 py-2 text-[11px] font-mono bg-surface-solid border border-line-strong rounded-xl text-ink resize-none"
                    />
                  )}
                </div>

                {/* Step 2: Turnover Rules */}
                <div className="bg-surface-subtle/80 border border-line rounded-2xl p-4 space-y-3">
                  <p className="text-xs font-bold text-ink">2. Automatic Turnover Rules</p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                        Default clean window
                      </label>
                      <select
                        value={
                          TIME_WINDOW_PRESETS.includes(defaultTimeWindow)
                            ? defaultTimeWindow
                            : 'custom'
                        }
                        onChange={(e) => {
                          if (e.target.value !== 'custom') {
                            setDefaultTimeWindow(e.target.value);
                          }
                        }}
                        className="w-full px-3 py-2 text-xs bg-surface border border-line-strong rounded-xl text-ink"
                      >
                        {TIME_WINDOW_PRESETS.map((win) => (
                          <option key={win} value={win}>
                            {win}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                        Preferred solo cleaner auto-invite
                      </label>
                      <select
                        value={preferredCleanerId}
                        onChange={(e) => setPreferredCleanerId(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-surface border border-line-strong rounded-xl text-ink"
                      >
                        <option value="">Open job board (all cleaners)</option>
                        {cleaners.map((c) => (
                          <option key={c.uid} value={c.uid}>
                            {c.displayName} ({c.homeTown})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                        Standard turnover pay ($)
                      </label>
                      <input
                        type="number"
                        min={40}
                        max={5000}
                        value={turnoverRate}
                        onChange={(e) => setTurnoverRate(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface border border-line-strong rounded-xl text-ink"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                        Same-day rush bonus (+$)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={sameDayBonus}
                        onChange={(e) => setSameDayBonus(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface border border-line-strong rounded-xl text-ink"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={allowBids}
                      onChange={(e) => setAllowBids(e.target.checked)}
                      className="accent-accent rounded"
                    />
                    <span>Allow solo cleaners to submit custom quotes on turnovers</span>
                  </label>
                </div>
              </div>

              {/* Right Column: Parsed Guest Checkouts + Duplicate Guard */}
              <div className="lg:col-span-6 bg-surface-subtle/80 border border-line rounded-2xl p-4 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-ink">
                        3. Detected Guest Checkouts ({parsedEvents.length})
                      </p>
                      <p className="text-[11px] text-ink-muted">
                        Duplicates already on your schedule are locked automatically.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={showPastEvents}
                        onChange={(e) => setShowPastEvents(e.target.checked)}
                        className="accent-accent rounded"
                      />
                      <span>Include past</span>
                    </label>
                  </div>

                  {removedBookingJobs.length > 0 && (
                    <div className="bg-[#FFF7ED] dark:bg-orange-950/35 border border-[#FED7AA] dark:border-orange-800/50 rounded-xl px-3 py-2.5 text-[11px] text-[#9A3412] dark:text-orange-200 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        <strong>Feed change detected:</strong> {removedBookingJobs.length} upcoming synced{' '}
                        {removedBookingJobs.length === 1 ? 'turnover' : 'turnovers'} (
                        {removedBookingJobs
                          .slice(0, 2)
                          .map((j) => formatReadableDate(j.scheduledDate))
                          .join(', ')}
                        ) no longer appear in this .ics feed—check Turnovers if a guest cancelled or moved dates.
                      </span>
                    </div>
                  )}

                  {parsedEvents.length === 0 ? (
                    <div className="bg-surface-solid border border-line rounded-xl p-6 text-center text-xs text-ink-muted">
                      No upcoming guest checkouts found in this calendar feed. Try loading the
                      sample feed or uploading your Airbnb `.ics` export.
                    </div>
                  ) : (
                    <div className="bg-surface-solid border border-line rounded-xl divide-y divide-line-soft max-h-[340px] overflow-y-auto">
                      {parsedEvents.map((evt) => {
                        const alreadyScheduled = scheduledDatesForProp.has(evt.checkoutDate);
                        const checked = selectedUids.includes(evt.uid) && !alreadyScheduled;
                        const basePay = Number(turnoverRate) || selectedProp.defaultPrice;
                        const effectivePay = evt.sameDayFlip
                          ? basePay + (Number(sameDayBonus) || 0)
                          : basePay;

                        return (
                          <label
                            key={evt.uid}
                            className={`p-3.5 flex items-start gap-3 transition-colors ${
                              alreadyScheduled
                                ? 'opacity-65 cursor-default bg-surface-subtle'
                                : 'hover:bg-surface-subtle cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={alreadyScheduled}
                              checked={checked}
                              onChange={() => toggleEventUid(evt.uid)}
                              className="mt-1 accent-accent rounded"
                            />
                            <div className="flex-1 min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono tabular-nums text-xs font-bold text-ink">
                                  {formatReadableDate(evt.checkoutDate)}
                                </span>
                                <div className="flex items-center gap-2 text-[11px]">
                                  {alreadyScheduled ? (
                                    <span className="inline-flex items-center gap-1 font-semibold text-[#059669] dark:text-emerald-400">
                                      <Check className="w-3 h-3" aria-hidden="true" />
                                      Already scheduled
                                    </span>
                                  ) : (
                                    <span
                                      className={
                                        evt.sameDayFlip
                                          ? 'font-semibold text-[#EA580C] dark:text-[#FB923C]'
                                          : 'text-ink-muted'
                                      }
                                    >
                                      {evt.sameDayFlip ? 'Same-day flip' : 'Standard turnover'}
                                    </span>
                                  )}
                                  <span className="font-mono tabular-nums font-bold text-ink">
                                    ${effectivePay}
                                  </span>
                                </div>
                              </div>
                              <p className="text-[11px] text-ink-secondary">{evt.note}</p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="space-y-3 pt-2 border-t border-line">
                  <div className="flex flex-wrap items-center justify-end gap-2.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveOnly()}
                      className="px-4 py-2.5 text-xs font-semibold text-ink bg-surface-solid border border-line-strong rounded-full hover:bg-surface-muted disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      Save Sync Settings
                    </button>
                    <button
                      type="button"
                      disabled={saving || importableCount === 0}
                      onClick={() => void handleSaveAndImport()}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-50 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {saving
                          ? 'Saving & Importing...'
                          : `Save & Import ${importableCount} ${
                              importableCount === 1 ? 'Turnover' : 'Turnovers'
                            }`}
                      </span>
                    </button>
                  </div>

                  {onOpenGoogleCalendarModal && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted pt-1">
                      <span>Also want events synced with Google Calendar?</span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenGoogleCalendarModal();
                        }}
                        className="font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
                      >
                        Open Google Calendar Sync →
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
