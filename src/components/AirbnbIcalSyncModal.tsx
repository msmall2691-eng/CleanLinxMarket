import './OwnerForms.css';
import type {OwnerWorkflow} from '../services/ownerWorkflow';
import React, { useMemo, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { CalendarDays, FileUp, X } from 'lucide-react';
import { checkoutPreview } from './checkoutPreview';
import { getLocalDatePartsInTimezone, resolvePropertyTimezone } from '../lib/timezone';
import {
  FIELD_LIMITS,
  type CleanerProfile,
  type Job,
  type ParsedTurnoverEvent,
  type Property,
} from '../types/linx';
import {
  formatReadableDate,
  parseAirbnbIcs,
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
  savedSync?: OwnerWorkflow['sync'];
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

function feedPlatform(url: string): IcalSyncRuleConfig['platform'] {
  if (!url || url.toLowerCase().includes('airbnb')) return 'airbnb';
  return url.toLowerCase().includes('vrbo') ? 'vrbo' : 'other';
}

export function AirbnbIcalSyncModal(props: AirbnbIcalSyncModalProps) {
  // A home must never get checkout jobs, even when opened via an old deep link.
  const rentals = props.properties.filter(p => p.propertyType === 'airbnb_str');
  const [id, setId] = useState(props.initialPropertyId);
  const property = rentals.find(p => p.id === id) || rentals[0];

  // Changing properties clears the entire preview and private URL together.
  // A live refresh of the same property must not erase an in-progress edit.
  return <CalendarForm key={property?.id} {...props} properties={rentals} property={property} selectProperty={setId} />;
}

function CalendarForm({
  property, properties, selectProperty, cleaners, existingJobs, savedSync,
  isSignedIn, onClose, onSaveSettings, onImportTurnovers, onAddRentalClick, onOpenGoogleCalendarModal,
}: AirbnbIcalSyncModalProps & { property?: Property; selectProperty: (id: string) => void }) {
  const defaults = savedSync?.['p_' + property?.id];
  const [url, setUrl] = useState(property?.icalUrl || '');
  const [platform, setPlatform] = useState(feedPlatform(url));
  const [auto, setAuto] = useState(!!property?.icalConnected);
  const [windowValue, setWindowValue] = useState(defaults?.defaultTimeWindow ?? TIME_WINDOW_PRESETS[0]);
  const [rate, setRate] = useState(String(property?.defaultPrice ?? 210));
  const [bonus, setBonus] = useState(String(defaults?.sameDayBonus ?? 25));
  const [allowBids, setAllowBids] = useState(defaults?.allowBids ?? true);
  const [cleanerId, setCleanerId] = useState(property?.defaultCleanerId || '');
  const [raw, setRaw] = useState('');
  const [showPast, setShowPast] = useState(false);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const busy = loading || saving;
  const close = () => {
    if (!saving && (!dirty || window.confirm('Discard your calendar changes?'))) onClose();
  };
  const dialog = useDialogA11y<HTMLDivElement>(close);
  const today = getLocalDatePartsInTimezone(new Date(), resolvePropertyTimezone(property?.ianaTimezone, property?.town || '')).isoDate;
  const validCalendar = raw.includes('BEGIN:VCALENDAR') && raw.includes('END:VCALENDAR');
  const { rows, missing } = useMemo(() => checkoutPreview(
    validCalendar ? parseAirbnbIcs(raw) : [], existingJobs, property?.id || '', today
  ), [raw, validCalendar, existingJobs, property?.id, today]);
  const available = rows.filter(row => !row.existing && !row.past);
  const chosen = available.filter(row => !excluded.has(row.event.uid));
  const cleaner = cleaners.find(c => c.uid === cleanerId);
  const cleanerName = cleaner?.displayName || property?.defaultCleanerName || 'Saved cleaner';
  const price = (sameDay: boolean) => Math.min(5000, Number(rate) + (sameDay ? Number(bonus) : 0));
  const feed = url.trim();
  const validUrl = useMemo(() => {
    try {
      return feed.startsWith('https://') && !!new URL(feed).hostname;
    } catch {
      return false;
    }
  }, [feed]);
  const canSave = (!feed && !auto) || validUrl;

  const replacePreview = (text: string) => {
    setRaw(text);
    setExcluded(new Set());
    setShowPast(false);
    setError('');
    if (text && !feed) setAuto(false);
  };

  const preview = async (file?: File) => {
    if (!property || busy) return;
    setLoading(true);
    replacePreview('');
    try {
      let text: string;
      if (file) {
        text = await file.text();
      } else if (isSignedIn) {
        text = (await syncPropertyIcalOnServer(property.id, feed)).rawIcs;
      } else {
        const response = await fetch(feed);
        if (!response.ok) throw new Error('Check the link or upload a calendar file.');
        text = await response.text();
      }
      if (!text.includes('BEGIN:VCALENDAR') || !text.includes('END:VCALENDAR')) {
        throw new Error('Use the exported .ics calendar file or its private link.');
      }
      replacePreview(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this calendar.');
    } finally {
      setLoading(false);
    }
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!property || busy || !canSave) return;
    const publish = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'publish';
    if (publish && !chosen.length) return;
    const rules: IcalSyncRuleConfig = {
      platform, autoSyncEnabled: auto, defaultTimeWindow: windowValue,
      turnoverRate: Number(rate), sameDayBonus: Number(bonus), allowBids,
      preferredCleanerId: cleanerId, preferredCleanerName: cleanerId ? cleanerName : '',
    };
    setError('');
    setSaving(true);
    try {
      if (publish) {
        const visits = chosen.map(({ event }) => ({
          ...event, timeWindow: windowValue,
          note: event.sameDayFlip ? 'Checkout and new arrival on the same day' : 'Guest checkout',
        }));
        await onImportTurnovers(property, feed, auto, visits, rules);
      } else {
        await onSaveSettings(property, feed, auto, rules);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Check your jobs before trying again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="calendar-sync-title"
      className="fixed inset-0 z-50 linx-scrim flex items-end sm:items-center justify-center sm:p-4"
      onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <form onSubmit={save} onInvalidCapture={e => (e.target as HTMLElement).closest('details')?.setAttribute('open', '')}
        className="owner-fields glass-modal rounded-t-2xl sm:rounded-2xl max-w-xl w-full max-h-[96dvh] sm:max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden">
        <header className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-line flex items-center justify-between gap-3">
          <div>
            <h2 id="calendar-sync-title" className="font-display text-xl font-semibold text-ink">Sync rental checkouts</h2>
            <p className="text-sm text-ink-secondary mt-0.5">Turn Airbnb and Vrbo stays into cleaning jobs.</p>
          </div>
          <button type="button" disabled={saving} aria-label="Close calendar sync" onClick={close} className="grid place-items-center size-10 shrink-0 rounded-lg hover:bg-surface-muted cursor-pointer">
            <X className="size-4" />
          </button>
        </header>
        {!property ? (
          <div className="p-5 space-y-4">
            <p>Add a short-term rental to connect a booking calendar.</p>
            <button type="button" className="owner-button primary" onClick={() => { onClose(); onAddRentalClick(); }}>Go to properties</button>
          </div>
        ) : (
          <>
            <fieldset disabled={busy} onChangeCapture={e => { if ((e.target as HTMLElement).id !== 'sync-property') setDirty(true); setError(''); }}
              className="min-w-0 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3">
              <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-2.5">
                <label className="owner-label">Rental
                  <select id="sync-property" value={property.id} onChange={e => {
                    if (!dirty || window.confirm('Discard your changes and switch rentals?')) selectProperty(e.target.value);
                  }}>
                    {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <label className="owner-label">Platform
                  <select value={platform} onChange={e => setPlatform(e.target.value as IcalSyncRuleConfig['platform'])}>
                    <option value="airbnb">Airbnb</option>
                    <option value="vrbo">Vrbo</option>
                    <option value="other">Other iCal</option>
                  </select>
                </label>
              </div>
              <div>
                <label className="owner-label mb-1.5" htmlFor="sync-url">Private iCal link</label>
                <div className="flex gap-2">
                  <input id="sync-url" type="url" autoComplete="off" placeholder="Paste https://…" maxLength={FIELD_LIMITS.icalUrl}
                    value={url} onChange={e => {
                      const value = e.target.value;
                      setUrl(value);
                      if (/airbnb|vrbo/i.test(value)) setPlatform(feedPlatform(value));
                      replacePreview('');
                    }} />
                  <button type="button" className="owner-button shrink-0" disabled={!validUrl} onClick={() => preview()}>
                    {loading ? 'Loading…' : 'Preview'}
                  </button>
                </div>
                <p className="text-xs mt-1.5 text-ink-secondary">Copy the export link from your booking calendar, then preview checkouts.</p>
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer py-1">
                <input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} className="size-4 mt-0.5 accent-accent" />
                <span className="text-sm font-semibold">Post checkouts automatically
                  <span className="block text-xs text-ink-secondary font-normal mt-0.5">Requires STR Pro · ${FIELD_LIMITS.strMonthlyFeePerProperty} per rental per month</span>
                </span>
              </label>
              {auto && <p className="text-xs text-warning">Sync can post all upcoming checkouts, including dates you skip in this preview. Turn it off to post only selected dates.</p>}
              <details className="owner-fold">
                <summary>
                  <CalendarDays className="size-4 text-ink-muted shrink-0" aria-hidden="true" />
                  <span>${rate || 0} per visit · {windowValue}
                    <span className="block text-xs text-ink-secondary font-medium mt-0.5">
                      {cleanerId ? `Email request to ${cleanerName}` : 'Job board'} · +${bonus || 0} for same-day arrivals
                    </span>
                  </span>
                </summary>
                <div className="space-y-3 pt-2 pb-3">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="owner-label">Price per visit ($)
                      <input type="number" required min={40} max={5000} value={rate} onChange={e => setRate(e.target.value)} />
                    </label>
                    <label className="owner-label">Same-day bonus ($)
                      <input type="number" required min={0} max={500} value={bonus} onChange={e => setBonus(e.target.value)} />
                    </label>
                  </div>
                  {Number(rate) + Number(bonus) > 5000 && <p className="text-xs text-warning">Total price is capped at $5,000 per visit.</p>}
                  <label className="owner-label">Cleaning window
                    <select value={windowValue} onChange={e => setWindowValue(e.target.value)}>
                      {[...new Set([...TIME_WINDOW_PRESETS, defaults?.defaultTimeWindow])].map(value => value && <option key={value}>{value}</option>)}
                    </select>
                  </label>
                  <label className="owner-label">Default for this property
                    <select value={cleanerId} onChange={e => setCleanerId(e.target.value)}>
                      <option value="">Post to job board</option>
                      {property.defaultCleanerId && !cleaners.some(c => c.uid === property.defaultCleanerId) &&
                        <option value={property.defaultCleanerId}>{property.defaultCleanerName || 'Saved cleaner'}</option>}
                      {cleaners.map(c => <option key={c.uid} value={c.uid}>Email {c.displayName}</option>)}
                    </select>
                  </label>
                  <label className="flex gap-2 items-center text-sm cursor-pointer">
                    <input type="checkbox" className="size-4 accent-accent" checked={allowBids} onChange={e => setAllowBids(e.target.checked)} />
                    Accept custom quotes
                  </label>
                </div>
              </details>
              <details className="owner-fold">
                <summary><FileUp className="size-4 text-ink-muted" aria-hidden="true" /> Import an .ics file or paste a calendar</summary>
                <div className="space-y-3 pb-3">
                  <input className="block max-w-full text-sm file:mr-2 file:rounded-lg file:bg-surface-muted file:p-2 file:cursor-pointer"
                    type="file" aria-label="Upload calendar file" accept=".ics,text/calendar" onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) preview(file);
                      e.target.value = '';
                    }} />
                  <label className="owner-label">Calendar text
                    <textarea spellCheck={false} rows={3} value={raw} placeholder="BEGIN:VCALENDAR" onChange={e => replacePreview(e.target.value)} />
                  </label>
                </div>
              </details>
              {raw && !validCalendar && <p className="text-xs text-warning">Paste the full calendar including BEGIN:VCALENDAR and END:VCALENDAR.</p>}
              {validCalendar && (
                <section className="border-t border-line pt-3">
                  <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
                    <h3 className="font-semibold text-sm" role="status">{chosen.length} of {available.length} new checkouts selected</h3>
                    {rows.some(row => row.past) && (
                      <label className="flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={showPast} onChange={e => setShowPast(e.target.checked)} /> Show past
                      </label>
                    )}
                  </div>
                  {!available.length && <p className="text-xs text-ink-secondary">No new upcoming checkouts to import.</p>}
                  {missing.length > 0 && <p className="text-xs text-warning py-2">Review existing jobs missing from this calendar on {missing.map(j => formatReadableDate(j.scheduledDate)).join(', ')}. They remain scheduled.</p>}
                  {rows.map(({ event, past, existing }) => (showPast || !past) && (
                    <label key={event.uid} className="flex items-center gap-3 min-h-11 border-b border-line text-sm">
                      <input type="checkbox" className="size-4 accent-accent" disabled={past || existing}
                        checked={!past && !existing && !excluded.has(event.uid)} onChange={e => {
                          const next = new Set(excluded);
                          if (e.target.checked) next.delete(event.uid);
                          else next.add(event.uid);
                          setExcluded(next);
                        }} />
                      <span>{formatReadableDate(event.checkoutDate)}, {event.checkoutDate.slice(0, 4)}</span>
                      <span className="ml-auto text-xs text-ink-muted">{past ? 'Past' : existing ? 'Scheduled' : event.sameDayFlip ? 'Same day' : ''}</span>
                      <strong>${price(event.sameDayFlip)}</strong>
                    </label>
                  ))}
                </section>
              )}
              {onOpenGoogleCalendarModal && (
                <button type="button" className="text-sm font-medium text-accent-hover hover:underline cursor-pointer"
                  onClick={() => { if (!dirty || window.confirm('Discard these changes and open Google Calendar?')) { onClose(); onOpenGoogleCalendarModal(); } }}>
                  Open Google Calendar sync
                </button>
              )}
            </fieldset>
            <footer className="owner-footer shrink-0 border-t border-line bg-surface-solid">
              {error && <p role="alert" className="text-xs text-danger mb-2">{error}</p>}
              {!canSave && <p className="text-xs text-warning mb-2">Paste an HTTPS link{auto && !feed ? ' or turn off automatic posting' : ''}.</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <button type="submit" value="settings" disabled={busy || !canSave || !dirty} className={chosen.length ? 'owner-button' : 'owner-button primary'}>
                  {saving ? 'Saving…' : 'Save settings'}
                </button>
                {chosen.length > 0 && (
                  <button type="submit" value="publish" disabled={busy || !canSave} className="owner-button primary">
                    {cleanerId ? 'Send' : 'Post'} {chosen.length} {cleanerId ? (chosen.length === 1 ? 'request' : 'requests') : (chosen.length === 1 ? 'job' : 'jobs')}
                  </button>
                )}
              </div>
            </footer>
          </>
        )}
      </form>
    </div>
  );
}
