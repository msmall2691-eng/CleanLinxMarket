import './OwnerForms.css';
import { ownerWorkflow, type OwnerWorkflow } from '../services/ownerWorkflow';
import React, { useEffect, useMemo, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { AlertCircle, CalendarDays, CheckCircle2, Clock, Lock, Mail, NotebookPen, X } from 'lucide-react';
import {
  createInstantBookingViaBackend,
  createJobWithAccess,
  fetchCleanerAvailabilityForDate,
  type CleanerPublicAvailabilityResponse,
} from '../services/linxFirestore';
import {
  CLEANER_BOOKING_MODE_LABELS,
  CLEAN_TYPE_LABELS,
  URGENCY_LABELS,
  FIELD_LIMITS,
  JOB_RECURRENCE_LABELS,
  SCHEDULING_FLEXIBILITY_LABELS,
  type CleanerProfile,
  type CleanerSlotReservation,
  type CleanType,
  type HostType,
  type Job,
  type JobAccessDetails,
  type JobBookingType,
  type JobPhotoDraft,
  type JobRecurrence,
  type JobUrgency,
  type Property,
  type SchedulingFlexibility,
} from '../types/linx';
import { todayIsoDate } from '../lib/ical';
import { evaluateInstantBookingEligibility } from '../lib/bookingEligibility';
import { estimateCleanMinutes } from '../lib/turnoverPricing';
import { getLocalDatePartsInTimezone, resolvePropertyTimezone } from '../lib/timezone';
import { parseTimeWindowStrict } from '../lib/slotReservation';
import { useMarket } from './MarketGuide';
import { splitSetupAddress } from './onboarding/address';
import { TownInput, isValidTownValue, TOWN_INPUT_HINT } from './TownInput';
import { RoomPhotoAttachmentEditor } from './RoomPhotoAttachmentEditor';

export interface PostJobInput {
  propertyId?: string;
  propertyName: string;
  town: string;
  beds: number;
  baths: number;
  sqft: number;
  cleanType: CleanType;
  scheduledDate: string;
  timeWindow: string;
  urgency: JobUrgency;
  postedPrice: number;
  allowBids: boolean;
  source: 'manual' | 'airbnb_ical';
  guestCheckoutNote: string;
  notes: string;
  invitedCleanerId: string;
  invitedCleanerName?: string;
  bookingType?: JobBookingType;
  recurrence?: JobRecurrence;
  flexibility?: SchedulingFlexibility;
  streetAddress: string;
  gateCode: string;
  accessNotes: string;
  photos?: JobPhotoDraft[];
  stateCode?: string;
  externalBookingUid?: string;
  feedChannel?: 'manual' | 'airbnb' | 'vrbo' | 'google_calendar';
}

interface PostJobModalProps {
  hostId: string;
  hostName: string;
  hostType: HostType;
  properties: Property[];
  cleaners: CleanerProfile[];
  existingJobs?: Job[];
  onDraftSaved: () => void;
  hasDraft: boolean;
  cadences?: OwnerWorkflow['cadences'];
  initialPreset?: {
    fromDraft?: boolean;
    direct?: boolean;
    allowBids?: boolean;
    recurrence?: JobRecurrence;
    flexibility?: SchedulingFlexibility;
    timeStart?: string;
    timeEnd?: string;
    preferInstantBook?: boolean;
    propertyId?: string;
    propertyName?: string;
    town?: string;
    beds?: number;
    baths?: number;
    sqft?: number;
    cleanType?: CleanType;
    scheduledDate?: string;
    timeWindow?: string;
    urgency?: JobUrgency;
    guestCheckoutNote?: string;
    postedPrice?: number;
    notes?: string;
    invitedCleanerId?: string;
    access?: JobAccessDetails | null;
    photos?: JobPhotoDraft[];
  };
  onClose: () => void;
  onCreated: (jobId: string) => void;
}

export function PostJobModal({
  hostId,
  hostName,
  hostType,
  properties,
  cleaners,
  existingJobs = [],
  initialPreset, onDraftSaved, hasDraft, cadences,
  onClose,
  onCreated,
}: PostJobModalProps) {
  // No Escape-to-close here: like the backdrop, it would throw away a half-filled job.
  const dialogRef = useDialogA11y<HTMLDivElement>();
  const [dirty, setDirty] = useState(false);
  const matchedProp = initialPreset?.propertyId
    ? properties.find(p => p.id === initialPreset.propertyId)
    : !initialPreset?.fromDraft && !initialPreset?.propertyName && !initialPreset?.town && properties.length === 1
      ? properties[0] : undefined;
  const isStr = matchedProp ? matchedProp.propertyType === 'airbnb_str' : hostType === 'str_host';

  const orderedProperties = [...properties].sort((a, b) => {
    const aMatch = isStr ? a.propertyType === 'airbnb_str' : a.propertyType === 'residential';
    const bMatch = isStr ? b.propertyType === 'airbnb_str' : b.propertyType === 'residential';
    return aMatch === bMatch ? 0 : aMatch ? -1 : 1;
  });

  const initialCleanerId = initialPreset?.invitedCleanerId || '';

  const [bookingPath, setBookingPath] = useState<'open_job' | 'direct_cleaner'>(
    initialCleanerId || initialPreset?.direct ? 'direct_cleaner' : 'open_job'
  );
  const [preferInstantBook, setPreferInstantBook] = useState<boolean>(initialPreset?.preferInstantBook ?? false);
  const [selectedPropertyId, setSelectedPropertyId] = useState(matchedProp?.id || '');
  const selectedProperty = properties.find(p => p.id === selectedPropertyId);
  const [propertyName, setPropertyName] = useState(
    initialPreset?.propertyName || matchedProp?.name || ''
  );
  const [town, setTown] = useState(
    initialPreset?.town || matchedProp?.town || ''
  );
  const [beds, setBeds] = useState(String(initialPreset?.beds ?? matchedProp?.beds ?? 3));
  const [baths, setBaths] = useState(String(initialPreset?.baths ?? matchedProp?.baths ?? 2));
  const [sqft, setSqft] = useState(String(initialPreset?.sqft ?? matchedProp?.sqft ?? 1600));
  const [cleanType, setCleanType] = useState<CleanType>(
    initialPreset?.cleanType || (isStr ? 'turnover' : matchedProp?.propertyType === 'commercial' ? 'commercial' : 'standard')
  );
  const [scheduledDate, setScheduledDate] = useState(
    initialPreset?.scheduledDate ?? todayIsoDate(3)
  );
  const parseTimeWindow = (tw: string): [string, string] => {
    const m = tw.match(/(\d{1,2}:\d{2})\s*(AM|PM)?\s*[–-]\s*(\d{1,2}:\d{2})\s*(AM|PM)?/i);
    if (!m) return ['10:30', '15:30'];
    const to24 = (t: string, ampm?: string) => {
      let [h, min] = t.split(':').map(Number);
      if (ampm?.toUpperCase() === 'PM' && h < 12) h += 12;
      if (ampm?.toUpperCase() === 'AM' && h === 12) h = 0;
      return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    };
    return [to24(m[1], m[2]), to24(m[3], m[4])];
  };
  const defaultTw = initialPreset?.timeWindow || (isStr ? '10:30 AM – 3:30 PM' : '09:30 AM – 1:30 PM');
  const [twParsed] = useState(() => parseTimeWindow(defaultTw));
  const [timeStart, setTimeStart] = useState(initialPreset?.timeStart ?? twParsed[0]);
  const [timeEnd, setTimeEnd] = useState(initialPreset?.timeEnd ?? twParsed[1]);
  const fmt12 = (t: string) => {
    let [h, min] = t.split(':').map(Number);
    const ampm = h >= 12 ? 'PM' : 'AM';
    if (h > 12) h -= 12;
    if (h === 0) h = 12;
    return `${h}:${String(min).padStart(2, '0')} ${ampm}`;
  };
  const timeWindow = `${fmt12(timeStart)} – ${fmt12(timeEnd)}`;
  const [urgency, setUrgency] = useState<JobUrgency>(
    initialPreset?.urgency || (isStr ? 'same_day' : 'standard')
  );
  const [recurrence, setRecurrence] = useState<JobRecurrence>(initialPreset?.recurrence ?? cadences?.['p_'+selectedPropertyId] ?? 'one_time');
  const [flexibility, setFlexibility] = useState<SchedulingFlexibility>(initialPreset?.flexibility ?? 'exact');
  const [postedPrice, setPostedPrice] = useState(
    String(initialPreset?.postedPrice ?? matchedProp?.defaultPrice ?? (isStr ? 210 : 225))
  );
  const [allowBids, setAllowBids] = useState(initialPreset?.allowBids ?? true);
  const [invitedCleanerId, setInvitedCleanerId] = useState(initialCleanerId);
  const [guestCheckoutNote, setGuestCheckoutNote] = useState(
    initialPreset?.guestCheckoutNote || ''
  );
  const [notes, setNotes] = useState(initialPreset?.notes || '');

  // Private fields stored strictly in /jobs/{jobId}/access/details
  const [streetAddress, setStreetAddress] = useState(
    initialPreset?.access?.streetAddress ?? matchedProp?.streetAddress ?? ''
  );
  const [gateCode, setGateCode] = useState(
    initialPreset?.access?.gateCode ?? matchedProp?.gateCode ?? ''
  );
  const [accessNotes, setAccessNotes] = useState(
    initialPreset?.access?.accessNotes ?? matchedProp?.accessNotes ?? ''
  );
  const [photos, setPhotos] = useState<JobPhotoDraft[]>(initialPreset?.photos || []);

  const guide = useMarket(
    selectedProperty?.streetAddress === streetAddress ? selectedProperty.postalCode || streetAddress : streetAddress,
    town, Number(beds), Number(baths), Number(sqft), cleanType
  );
  const localTime = () => getLocalDatePartsInTimezone(new Date(), resolvePropertyTimezone(selectedProperty?.ianaTimezone, town));
  const windowMinutes = timeStart && timeEnd ? parseTimeWindowStrict(timeWindow) : null;
  const tooShort = windowMinutes && windowMinutes.durationMinutes < estimateCleanMinutes(Number(beds), Number(baths), Number(sqft), cleanType);
  const anotherVisit = selectedPropertyId && existingJobs.some(job =>
    job.propertyId === selectedPropertyId && job.scheduledDate === scheduledDate && job.status !== 'cancelled'
  );
  const [cleanerAvailability, setCleanerAvailability] =
    useState<CleanerPublicAvailabilityResponse | null>(null);
  const [cleanerSlots, setCleanerSlots] = useState<CleanerSlotReservation[]>([]);
  const [checkingSlots, setCheckingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedCleaner = useMemo(
    () => cleaners.find((c) => c.uid === invitedCleanerId) || null,
    [cleaners, invitedCleanerId]
  );

  // Fetch non-PII schedule busy intervals from backend availability endpoint in live mode
  useEffect(() => {
    if (bookingPath !== 'direct_cleaner' || !invitedCleanerId || !scheduledDate) {
      setCleanerAvailability(null);
      setCleanerSlots([]);
      setCheckingSlots(false);
      return;
    }
    let cancelled = false;
    setCleanerAvailability(null);
    setCleanerSlots([]);
    setCheckingSlots(true);
    fetchCleanerAvailabilityForDate(invitedCleanerId, scheduledDate)
      .then((avail) => {
        if (cancelled) return;
        setCleanerAvailability(avail);
        const syntheticSlots: CleanerSlotReservation[] = [];
        for (const interval of avail.busyIntervals) {
          const startB = Math.max(0, Math.floor(interval.startMinute / 30));
          const endB = Math.min(48, Math.ceil(interval.endMinute / 30));
          for (let b = startB; b < endB; b += 1) {
            syntheticSlots.push({
              id: `avail_${invitedCleanerId}_${scheduledDate}_${b}`,
              slotId: `avail_${invitedCleanerId}_${scheduledDate}_${b}`,
              cleanerId: invitedCleanerId,
              hostId: '',
              jobId: '',
              scheduledDate,
              slotBucket: b,
              hourBucket: Math.floor(b / 2),
              slotType: interval.slotType,
              timeWindow: avail.weeklyHours,
            });
          }
        }
        setCleanerSlots(syntheticSlots);
      })
      .catch(() => {
        if (!cancelled) {
          setCleanerAvailability(null);
          setCleanerSlots([]);
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingSlots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bookingPath, invitedCleanerId, scheduledDate]);

  const instantEligibility = useMemo(() => {
    if (bookingPath !== 'direct_cleaner' || !selectedCleaner) return null;
    const cleanerForEval: CleanerProfile = cleanerAvailability
      ? {
          ...selectedCleaner,
          blockedDates: cleanerAvailability.blocked ? [scheduledDate] : [],
        }
      : selectedCleaner;
    return evaluateInstantBookingEligibility({
      cleaner: cleanerForEval,
      town,
      scheduledDate,
      timeWindow,
      cleanType,
      beds: Number(beds) || 0,
      baths: Number(baths) || 0,
      sqft: Math.max(150, Number(sqft) || 1200),
      existingSlotReservations: cleanerSlots,
      existingConfirmedJobs: existingJobs,
    });
  }, [
    bookingPath,
    selectedCleaner,
    cleanerAvailability,
    town,
    scheduledDate,
    timeWindow,
    cleanType,
    beds,
    baths,
    sqft,
    cleanerSlots,
    existingJobs,
  ]);

  const canInstantBook = Boolean(instantEligibility?.eligible && cleanerAvailability && !checkingSlots);
  const willUseInstantBook = Boolean(
    bookingPath === 'direct_cleaner' &&
      selectedCleaner &&
      canInstantBook &&
      (instantEligibility?.bookingMode === 'instant' || preferInstantBook)
  );

  const handleSelectProperty = (propId: string) => {
    if (propId === selectedPropertyId) return;
    if ((photos.length || notes.trim() || guestCheckoutNote.trim()) && !window.confirm('Changing properties clears the current job photos and notes. Continue?')) return;
    setFormError(null);
    setSelectedPropertyId(propId);
    setRecurrence(cadences?.['p_'+propId] ?? 'one_time');
    setGuestCheckoutNote('');
    setPhotos([]);
    setNotes('');
    const prop = properties.find((p) => p.id === propId);
    // Never carry private access instructions or a previous property's default cleaner.
    // Keep a direct request private until the owner chooses a replacement.
    if (selectedPropertyId) setInvitedCleanerId('');
    setPreferInstantBook(false);
    const rental = prop ? prop.propertyType === 'airbnb_str' : hostType === 'str_host';
    setUrgency(rental ? 'same_day' : 'standard');
    setTimeStart(rental ? '10:30' : '09:30');
    setTimeEnd(rental ? '15:30' : '13:30');
    if (!prop) {
      setCleanType(rental ? 'turnover' : 'standard');
      setBeds('3');
      setBaths('2');
      setSqft('1600');
      setPostedPrice(rental ? '210' : '225');
      setPropertyName('');
      setTown('');
      setStreetAddress('');
      setGateCode('');
      setAccessNotes('');
      return;
    }
    setPropertyName(prop.name);
    setTown(prop.town);
    setBeds(String(prop.beds));
    setBaths(String(prop.baths));
    setSqft(String(prop.sqft));
    setPostedPrice(String(prop.defaultPrice));
    setStreetAddress(prop.streetAddress);
    setGateCode(prop.gateCode);
    setAccessNotes(prop.accessNotes);
    setCleanType(
      prop.propertyType === 'airbnb_str'
        ? 'turnover'
        : prop.propertyType === 'commercial'
          ? 'commercial'
          : 'standard'
    );
    if (bookingPath === 'direct_cleaner' && prop.defaultCleanerId && (!invitedCleanerId || selectedPropertyId)) {
      setInvitedCleanerId(prop.defaultCleanerId);
      setBookingPath('direct_cleaner');
    }
  };

  const saveDraft = async () => {
    if (hasDraft && !initialPreset?.fromDraft && !window.confirm('Replace your previous draft?')) return;
    if (photos.length && !window.confirm('Drafts save text and settings only. You will need to attach photos again. Continue?')) return;
    setSubmitting(true);
    try {
      await ownerWorkflow({action:'draft', hostType, data:{
        propertyId:selectedPropertyId, propertyName, town, beds, baths, sqft, cleanType, scheduledDate,
        timeStart, timeEnd, urgency, postedPrice, allowBids, guestCheckoutNote, notes, recurrence,
        flexibility, preferInstantBook, direct:bookingPath==='direct_cleaner',
        invitedCleanerId:bookingPath==='direct_cleaner'?invitedCleanerId:'',
        access:{streetAddress,gateCode,accessNotes},
      }});
      onDraftSaved();
    } catch {setFormError('Draft was not saved. Please try again.');}
    finally {setSubmitting(false);}
  };

  const published = async (jobId:string) => {
    try {
      await ownerWorkflow({action:'published',hostType,jobId,fromDraft:!!initialPreset?.fromDraft});
    } catch {
      window.alert('Your job was created. Saved preferences or drafts could not be updated. Check My Jobs before posting again.');
    }
    onCreated(jobId);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (submitting) return;
    if (!propertyName.trim() || !streetAddress.trim()) {
      setFormError('Please enter a property title and private street address.');
      return;
    }
    if (!isValidTownValue(town)) {
      setFormError(TOWN_INPUT_HINT);
      return;
    }
    if (bookingPath === 'direct_cleaner' && !selectedCleaner) {
      setFormError('Choose a cleaner or post to the job board.');
      return;
    }

    if (!windowMinutes) {
      setFormError('Choose a window between 30 minutes and 12 hours, ending after the start time.');
      return;
    }
    const now = localTime();
    if (scheduledDate < now.isoDate || (scheduledDate === now.isoDate && windowMinutes.startMinutes <= now.minutesSinceMidnight)) {
      setFormError('Choose a future date or a later start time at the property.');
      return;
    }
    if (bookingPath === 'direct_cleaner' && checkingSlots) return;
    if (anotherVisit && !window.confirm('This property already has a cleaning that day. Post a separate cleaning?')) return;
    setSubmitting(true);
    try {
      const targetBookingType: JobBookingType =
        bookingPath === 'open_job'
          ? 'open_job'
          : willUseInstantBook
            ? 'instant_book'
            : 'direct_request';

      const payload: PostJobInput = {
        propertyId: selectedPropertyId,
        propertyName,
        town,
        beds: Number(beds) || 0,
        baths: Number(baths) || 0,
        sqft: Math.max(150, Number(sqft) || 1200),
        cleanType,
        scheduledDate,
        timeWindow,
        urgency,
        postedPrice: Math.max(30, Number(postedPrice) || 160),
        allowBids: targetBookingType === 'open_job' ? allowBids : false,
        source: 'manual',
        guestCheckoutNote: cleanType === 'turnover' ? guestCheckoutNote : '',
        notes,
        invitedCleanerId: bookingPath === 'direct_cleaner' ? invitedCleanerId : '',
        invitedCleanerName: bookingPath === 'direct_cleaner' ? selectedCleaner?.displayName : '',
        bookingType: targetBookingType,
        recurrence,
        flexibility,
        streetAddress,
        gateCode,
        accessNotes,
        photos,
      };

      if (targetBookingType === 'instant_book' && selectedCleaner) {
        const res = await createInstantBookingViaBackend({
          cleanerId: selectedCleaner.uid,
          propertyId: payload.propertyId || '',
          propertyName: payload.propertyName,
          town: payload.town,
          streetAddress: payload.streetAddress,
          gateCode: payload.gateCode,
          accessNotes: payload.accessNotes,
          beds: payload.beds,
          baths: payload.baths,
          sqft: payload.sqft,
          cleanType: payload.cleanType,
          scheduledDate: payload.scheduledDate,
          timeWindow: payload.timeWindow,
          urgency: payload.urgency,
          postedPrice: payload.postedPrice,
          source: payload.source,
          guestCheckoutNote: payload.guestCheckoutNote,
          notes: payload.notes,
          recurrence: payload.recurrence,
          flexibility: payload.flexibility,
          photos: payload.photos,
        });
        await published(res.jobId);
        return;
      }

      const id = await createJobWithAccess(hostId, hostName, {
        ...payload,
        bookingType: targetBookingType === 'direct_request' ? 'direct_request' : 'open_job',
      });
      await published(id);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Could not save booking. Please check all required fields.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const direct = bookingPath === 'direct_cleaner';
  const price = Number(postedPrice);
  const ready = selectedProperty?.name?.trim() && selectedProperty.streetAddress?.trim() && isValidTownValue(selectedProperty.town);
  const repeatLabel = JOB_RECURRENCE_LABELS[recurrence];
  const timeLabel = windowMinutes ? timeWindow : 'Set start and finish';
  const close = () => {
    if (!dirty || window.confirm('Discard your changes? To keep them, cancel and choose Save draft.')) onClose();
  };
  const setPrivateRequest = (checked: boolean) => {
    setBookingPath(checked ? 'direct_cleaner' : 'open_job');
    setFormError(null);
    if (checked && !invitedCleanerId) setInvitedCleanerId(selectedProperty?.defaultCleanerId || '');
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="post-job-title"
      className="fixed inset-0 z-50 linx-scrim flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="owner-fields glass-modal rounded-t-2xl sm:rounded-2xl max-w-xl w-full max-h-[96dvh] sm:max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden">
        <header className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-line flex items-center justify-between gap-3">
          <div>
            <h2 id="post-job-title" className="font-display text-xl font-semibold text-ink">
              {direct ? 'Private cleaning request' : 'Post a cleaning job'}
            </h2>
            <p className="text-sm text-ink-secondary mt-0.5">
              {direct ? 'Only the selected cleaner will receive this request.' : 'Local cleaners can apply on the job board.'}
            </p>
          </div>
          <button type="button" disabled={submitting} onClick={close} aria-label="Close modal"
            className="grid place-items-center size-10 shrink-0 text-ink-muted hover:text-ink rounded-lg hover:bg-surface-muted cursor-pointer">
            <X className="size-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} onChangeCapture={() => { setDirty(true); setFormError(null); }}
          onInvalidCapture={event => {
            // A draft can have a required field inside a collapsed section.
            const section = (event.target as HTMLElement).closest('details');
            if (section) section.open = true;
          }}
          className="flex flex-col flex-1 min-h-0">
          <fieldset disabled={submitting} className="flex-1 min-w-0 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-4 pb-1">
            {orderedProperties.length > 0 && (
              <label className="owner-label">
                Saved property
                <select aria-label="Saved property" value={selectedPropertyId} onChange={e => handleSelectProperty(e.target.value)}>
                  <option value="">Enter a one-time address</option>
                  {orderedProperties.map(p => (
                    <option key={p.id} value={p.id}>{p.name} · {p.town}</option>
                  ))}
                </select>
              </label>
            )}
            <details key={selectedPropertyId} open={!ready} className="owner-fold !border-t-0">
              <summary>
                <Lock className="size-4 text-ink-muted shrink-0" aria-hidden="true" />
                {selectedPropertyId ? `${beds} bd · ${baths} ba · ${sqft} sq ft · Edit details` : 'Property and access'}
              </summary>
              <div className="space-y-3 pb-4">
                <p className="text-xs text-ink-secondary">Only a confirmed cleaner gets the address and entry instructions. Changes here apply to this job.</p>
                <label className="owner-label">Private street address
                  <input required maxLength={FIELD_LIMITS.streetAddress} value={streetAddress} onChange={e => {
                    setStreetAddress(e.target.value);
                    const parsed = splitSetupAddress(e.target.value);
                    if (parsed.town) setTown(parsed.town);
                  }} placeholder="Street, city, state and ZIP" />
                </label>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="owner-label">Public nickname
                    <input required maxLength={FIELD_LIMITS.propertyName} value={propertyName}
                      onChange={e => setPropertyName(e.target.value)} placeholder="Lakeside home" />
                  </label>
                  <div>
                    <label htmlFor="post-job-town" className="owner-label mb-1.5">City</label>
                    <TownInput id="post-job-town" required value={town} onChange={setTown}
                      extraLocations={properties.map(p => p.town)} inputClassName="w-full" />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <label className="owner-label">Beds
                    <input type="number" min={0} max={20} required value={beds} onChange={e => setBeds(e.target.value)} />
                  </label>
                  <label className="owner-label">Baths
                    <input type="number" step="0.5" min={0} max={20} required value={baths} onChange={e => setBaths(e.target.value)} />
                  </label>
                  <label className="owner-label">Sq ft
                    <input type="number" min={150} max={30000} required value={sqft} onChange={e => setSqft(e.target.value)} />
                  </label>
                </div>
                <div className="grid sm:grid-cols-[2fr_3fr] gap-3">
                  <label className="owner-label">Door or gate code
                    <input autoComplete="off" maxLength={FIELD_LIMITS.gateCode} value={gateCode} onChange={e => setGateCode(e.target.value)} />
                  </label>
                  <label className="owner-label">Entry and parking
                    <input maxLength={FIELD_LIMITS.accessNotes} value={accessNotes} onChange={e => setAccessNotes(e.target.value)} />
                  </label>
                </div>
              </div>
            </details>

            <div className="grid grid-cols-[minmax(0,1.24fr)_minmax(0,1fr)] gap-2.5">
              <label className="owner-label">Cleaning date
                <input type="date" required min={localTime().isoDate} aria-label="Cleaning date"
                  value={scheduledDate} onChange={e => setScheduledDate(e.target.value)} />
              </label>
              <label className="owner-label">Price per visit ($)
                <input type="number" min={30} max={5000} required aria-label="Price per cleaning"
                  value={postedPrice} onChange={e => setPostedPrice(e.target.value)} />
              </label>
            </div>
            {anotherVisit && <p role="status" className="text-xs text-warning mt-2">A cleaning is already scheduled here on this date.</p>}
            <div className="my-3 rounded-xl bg-accent-soft/65 px-3 py-2.5 text-xs text-ink-secondary space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <strong className="font-semibold text-ink">Estimate ${guide.low}–${guide.high} · ~{guide.duration}</strong>
                {guide.price !== price && (
                  <button type="button" onClick={() => { setDirty(true); setPostedPrice(String(guide.price)); }}
                    className="font-semibold text-accent-hover hover:underline cursor-pointer">Use ${guide.price}</button>
                )}
              </div>
              <div>{guide.source}</div>
              {price > 0 && price < guide.low && (
                <p className="font-medium text-warning">A lower offer may get fewer replies.</p>
              )}
            </div>

            <details className="owner-fold">
              <summary>
                <CalendarDays className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
                <span>{timeLabel} · {repeatLabel}
                  <span className="block text-xs font-medium text-ink-secondary mt-0.5">{CLEAN_TYPE_LABELS[cleanType]} · {!isStr && urgency === 'same_day' ? 'Same day' : URGENCY_LABELS[urgency]} · {SCHEDULING_FLEXIBILITY_LABELS[flexibility]}</span>
                </span>
              </summary>
              <div className="grid grid-cols-2 gap-3 pt-3 pb-4">
                <label className="owner-label">Earliest start
                  <input type="time" required aria-label="Earliest cleaning start" value={timeStart} onChange={e => setTimeStart(e.target.value)} />
                </label>
                <label className="owner-label">Finish by
                  <input type="time" required aria-label="Finish by" value={timeEnd} onChange={e => setTimeEnd(e.target.value)} />
                </label>
                <label className="owner-label">Service
                  <select value={cleanType} onChange={e => setCleanType(e.target.value as CleanType)}>
                    {Object.entries(CLEAN_TYPE_LABELS).filter(([key]) => isStr || key !== 'turnover').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
                <label className="owner-label">Repeat
                  <select aria-label="Repeat cleaning" value={recurrence} onChange={e => setRecurrence(e.target.value as JobRecurrence)}>
                    {Object.entries(JOB_RECURRENCE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
                <label className="owner-label">Timing
                  <select value={urgency} onChange={e => setUrgency(e.target.value as JobUrgency)}>
                    {Object.entries(URGENCY_LABELS).map(([key, label]) => <option key={key} value={key}>{!isStr && key === 'same_day' ? 'Same day' : label}</option>)}
                  </select>
                </label>
                <label className="owner-label">Flexibility
                  <select value={flexibility} onChange={e => setFlexibility(e.target.value as SchedulingFlexibility)}>
                    {Object.entries(SCHEDULING_FLEXIBILITY_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
              </div>
            </details>
            {tooShort && <p className="text-xs text-warning pb-2">This window is shorter than the estimated solo cleaning time.</p>}
            {recurrence !== 'one_time' && <p className="text-xs text-ink-secondary pb-2">This posts the first visit. Post the next one from Active Schedule.</p>}

            <details className="owner-fold">
              <summary>
                <NotebookPen aria-hidden="true" className="size-4 text-ink-muted" />
                {notes || guestCheckoutNote || photos.length ? 'Review notes and photos' : 'Add notes and photos'}
              </summary>
              <div className="space-y-3 pb-4">
                <p className="text-xs text-ink-secondary">Cleaners can see these details before booking. Keep addresses and codes in private access.</p>
                {cleanType === 'turnover' && (
                  <label className="owner-label">Checkout and next check-in
                    <input maxLength={FIELD_LIMITS.guestCheckoutNote} value={guestCheckoutNote} onChange={e => setGuestCheckoutNote(e.target.value)} />
                  </label>
                )}
                <label className="owner-label">Cleaning instructions
                  <textarea rows={2} maxLength={FIELD_LIMITS.notes} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Pets, linens, supplies or special requests" />
                </label>
                <RoomPhotoAttachmentEditor photos={photos} onChange={next => { setPhotos(next); setDirty(true); }} disabled={submitting} />
              </div>
            </details>

            <div className="border-t border-line py-2">
              {!direct && (
                <label className="flex items-center gap-2.5 min-h-9 text-sm cursor-pointer">
                  <input type="checkbox" className="accent-accent size-4" checked={allowBids} onChange={e => setAllowBids(e.target.checked)} />
                  Accept custom quotes
                </label>
              )}
              <label className="flex items-center gap-2.5 min-h-9 text-sm cursor-pointer">
                <input type="checkbox" className="accent-accent size-4" checked={direct} onChange={e => setPrivateRequest(e.target.checked)} />
                {direct ? 'Private request by email only' : 'Invite one cleaner by email instead'}
                <Mail className="size-4 text-ink-muted shrink-0" aria-hidden="true" />
              </label>
              {direct && (
                <div className="space-y-2 pb-2 mt-1">
                  <label className="owner-label">Choose a cleaner
                    <select aria-label="Assign to Specific Cleaner" required value={invitedCleanerId}
                      onChange={e => { setInvitedCleanerId(e.target.value); setPreferInstantBook(false); }}>
                      <option value="">{cleaners.length ? 'Select a cleaner' : 'No active cleaners yet'}</option>
                      {cleaners.map(c => <option key={c.uid} value={c.uid}>{c.displayName} · {c.homeTown} · {CLEANER_BOOKING_MODE_LABELS[c.bookingMode || 'manual']}</option>)}
                    </select>
                  </label>
                  <p className="text-xs text-ink-muted">Uncheck to post to the job board. Email preferences apply. No SMS.</p>
                  {selectedCleaner && instantEligibility && (
                    <div className="text-sm text-ink-secondary space-y-2">
                      {canInstantBook && instantEligibility.bookingMode === 'both' && (
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" className="size-4 accent-accent" checked={preferInstantBook} onChange={e => setPreferInstantBook(e.target.checked)} />
                          Confirm instantly instead of waiting for a reply
                        </label>
                      )}
                      <p role="status" className="flex items-start gap-2">
                        {willUseInstantBook ? <CheckCircle2 className="size-4 text-success shrink-0" aria-hidden="true" /> : <Clock className="size-4 shrink-0" aria-hidden="true" />}
                        {checkingSlots ? 'Checking availability…' : willUseInstantBook ? 'Booking confirms immediately and shares private access.' : 'This cleaner has 24 hours to accept.'}
                      </p>
                      {!checkingSlots && !canInstantBook && instantEligibility.reasons.map(reason => (
                        <p key={reason} className="text-xs flex items-start gap-1.5"><AlertCircle className="size-3.5 text-warning shrink-0" aria-hidden="true" />{reason}</p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </fieldset>
          <footer className="owner-footer shrink-0 border-t border-line bg-surface-solid">
            {formError && <p role="alert" className="text-xs text-danger font-medium mb-2">{formError}</p>}
            <div className="flex items-center justify-between gap-2">
              <button type="button" disabled={submitting} className="owner-button" onClick={saveDraft}>Save draft</button>
              <button type="submit" className="owner-button primary"
                disabled={submitting || (direct && (!selectedCleaner || checkingSlots))}>
                {submitting ? 'Saving…' : !direct ? 'Post to job board' : checkingSlots ? 'Checking…' : willUseInstantBook ? 'Book instantly' : 'Send request'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
