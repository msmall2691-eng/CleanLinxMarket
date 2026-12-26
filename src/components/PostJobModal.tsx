import {ownerWorkflow, type OwnerWorkflow} from '../services/ownerWorkflow';
import React, { useEffect, useMemo, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { AlertCircle, CheckCircle2, Clock, Lock, Repeat, Sparkles, X, Zap } from 'lucide-react';
import {
  createInstantBookingViaBackend,
  createJobWithAccess,
  fetchCleanerAvailabilityForDate,
  type CleanerPublicAvailabilityResponse,
} from '../services/linxFirestore';
import {
  CLEANER_BOOKING_MODE_LABELS,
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
import { suggestPropertyRateUsd } from '../lib/turnoverPricing';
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
  const matchedProp = initialPreset?.propertyId
    ? properties.find(p => p.id === initialPreset.propertyId)
    : !initialPreset && properties.length === 1 ? properties[0] : undefined;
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
    initialPreset?.access?.streetAddress || matchedProp?.streetAddress || ''
  );
  const [gateCode, setGateCode] = useState(
    initialPreset?.access?.gateCode || matchedProp?.gateCode || ''
  );
  const [accessNotes, setAccessNotes] = useState(
    initialPreset?.access?.accessNotes || matchedProp?.accessNotes || ''
  );
  const [photos, setPhotos] = useState<JobPhotoDraft[]>(initialPreset?.photos || []);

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
      return;
    }
    let cancelled = false;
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

  const canInstantBook = Boolean(instantEligibility?.eligible);
  const willUseInstantBook = Boolean(
    bookingPath === 'direct_cleaner' &&
      selectedCleaner &&
      canInstantBook &&
      (instantEligibility?.bookingMode === 'instant' || preferInstantBook)
  );

  const handleSelectProperty = (propId: string) => {
    if (propId === selectedPropertyId) return;
    if ((photos.length || notes.trim()) && !window.confirm('Changing properties clears the current job photos and notes. Continue?')) return;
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
    if (!prop) {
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
    if (bookingPath === 'direct_cleaner' && prop.defaultCleanerId) {
      setInvitedCleanerId(prop.defaultCleanerId);
      setBookingPath('direct_cleaner');
    }
  };

  const saveDraft = async () => {
    if (hasDraft && !initialPreset?.fromDraft && !window.confirm('Replace your previous draft?')) return;
    if (photos.length && !window.confirm('Drafts save text and settings only. You will need to attach photos again. Continue?')) return;
    setSubmitting(true);
    try {
      await ownerWorkflow({action:'draft', data:{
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
      await ownerWorkflow({action:'published',jobId,fromDraft:!!initialPreset?.fromDraft});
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
      setFormError('Please select a cleaner for direct booking, or switch to Post an open job.');
      return;
    }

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

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="post-job-title"
      className="fixed inset-0 z-50 linx-scrim flex items-center justify-center p-4"
    >
      <div className="glass-modal rounded-3xl max-w-2xl w-full max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden">
        <div className="shrink-0 px-5 sm:px-6 py-4 sm:py-5 border-b border-line-soft flex items-center justify-between gap-4">
          <div>
            <h2 id="post-job-title" className="font-display text-xl font-bold text-ink">
              {bookingPath === 'direct_cleaner'
                ? 'Book a specific cleaner'
                : 'Post a cleaning job'}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {bookingPath === 'direct_cleaner'
                ? 'Instant booking when eligible, or a direct request awaiting cleaner acceptance within 24 hours.'
                : 'Publish to the local marketplace to receive applications and custom quotes from independent cleaners.'}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting} onClick={onClose}
            aria-label="Close modal"
            className="inline-flex items-center justify-center w-10 h-10 shrink-0 text-ink-muted hover:text-ink rounded-full hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* One scroll area for the form; the action row sticks to its bottom edge. */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 pt-5 sm:pt-6 space-y-5"
        >
          {/* Primary Booking Path Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-[3fr_2fr] gap-2.5">
            <button
              type="button"
              aria-pressed={bookingPath === 'open_job'}
              onClick={() => setBookingPath('open_job')}
              className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                bookingPath === 'open_job'
                  ? 'bg-accent-soft/80 border-accent ring-1 ring-accent/30'
                  : 'bg-surface-subtle/75 border-line hover:border-line-strong'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-ink">
                <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                <span>Post to the job board</span>
              </div>
              <p className="text-xs text-ink-muted mt-1">
                Receive applications &amp; quotes from cleaners in your area, then send an offer.
              </p>
            </button>

            <button
              type="button"
              aria-pressed={bookingPath === 'direct_cleaner'}
              onClick={() => {
                setBookingPath('direct_cleaner');
                if (!invitedCleanerId) setInvitedCleanerId(properties.find(p=>p.id===selectedPropertyId)?.defaultCleanerId || '');
              }}
              className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                bookingPath === 'direct_cleaner'
                  ? 'bg-accent-soft/80 border-accent ring-1 ring-accent/30'
                  : 'bg-surface-subtle/75 border-line hover:border-line-strong'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-ink">
                <Zap className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                <span>Assign to Specific Cleaner</span>
              </div>
              <p className="text-xs text-ink-muted mt-1">
                Optional · Private request by email, no SMS. Email preferences apply.
              </p>
            </button>
          </div>

          {bookingPath === 'direct_cleaner' && (
            <div className="space-y-3 bg-surface-subtle/70 border border-line rounded-2xl p-4">
              <div>
                <label className="block text-xs font-semibold text-ink-secondary mb-1">
                  Select a cleaner *
                </label>
                <select
                  aria-label="Assign to Specific Cleaner"
                  value={invitedCleanerId}
                  onChange={(e) => setInvitedCleanerId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
                >
                  <option value="">Choose an active cleaner...</option>
                  {cleaners.map((c) => {
                    const mode = c.bookingMode || 'manual';
                    return (
                      <option key={c.uid} value={c.uid}>
                        {c.displayName} ({c.homeTown}) — {CLEANER_BOOKING_MODE_LABELS[mode]}
                      </option>
                    );
                  })}
                </select>
              </div>

              {selectedCleaner && instantEligibility && (
                <div
                  className={`rounded-xl p-3 text-xs border space-y-1.5 ${
                    canInstantBook
                      ? 'bg-success-soft border-success-line text-success'
                      : 'bg-surface-solid border-line text-ink-secondary'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold inline-flex items-center gap-1.5">
                      {canInstantBook ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                      )}
                      {checkingSlots
                        ? 'Checking live schedule...'
                        : canInstantBook
                          ? 'Eligible for Instant Booking (server-validated & double-booking protected)'
                          : 'Manual Cleaner Acceptance Required (24h window)'}
                    </span>
                    <span className="font-mono text-xs">
                      {CLEANER_BOOKING_MODE_LABELS[instantEligibility.bookingMode]}
                    </span>
                  </div>

                  {!canInstantBook && instantEligibility.reasons.length > 0 && (
                    <ul className="space-y-0.5 text-xs text-ink-muted pl-1">
                      {instantEligibility.reasons.map((reason, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <AlertCircle className="w-3 h-3 mt-0.5 shrink-0 text-warning" aria-hidden="true" />
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {canInstantBook && instantEligibility.bookingMode === 'both' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setPreferInstantBook(true)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-xl border cursor-pointer ${
                          preferInstantBook
                            ? 'bg-cta text-cta-ink border-cta'
                            : 'bg-surface-solid text-ink border-line'
                        }`}
                      >
                        Instant book now
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreferInstantBook(false)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-xl border cursor-pointer ${
                          !preferInstantBook
                            ? 'bg-cta text-cta-ink border-cta'
                            : 'bg-surface-solid text-ink border-line'
                        }`}
                      >
                        Send manual request instead
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {orderedProperties.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                Saved property
              </label>
              <select
                aria-label="Saved property"
                value={selectedPropertyId}
                onChange={(e) => handleSelectProperty(e.target.value)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-subtle/80 border border-line-strong rounded-xl text-ink"
              >
                <option value="">Enter details manually</option>
                {orderedProperties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.town} ({p.beds} bd / {p.baths} ba)
                  </option>
                ))}
              </select>
            </div>
          )}

          <details key={selectedPropertyId} open={!selectedPropertyId || !streetAddress || !propertyName || !isValidTownValue(town)}
            className="rounded-xl border border-line p-3 space-y-3">
            <summary className="cursor-pointer text-sm font-semibold text-ink">
              {selectedPropertyId ? propertyName+' · '+town+' · '+sqft+' sq ft · Edit' : 'Property details'}
            </summary>
          <div className="pt-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">Property Details</h3>
            <div className="mt-1 border-t border-line-soft" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                Property nickname (shown on board)
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.propertyName}
                value={propertyName}
                onChange={(e) => setPropertyName(e.target.value)}
                placeholder={isStr ? 'e.g. Harbor View Cottage' : 'e.g. Maple Street Home'}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
              />
            </div>

            <div>
              <label htmlFor="post-job-town" className="block text-xs font-semibold text-ink-secondary mb-1">
                City
              </label>
              <TownInput
                id="post-job-town"
                required
                value={town}
                onChange={setTown}
                extraLocations={properties.map((p) => p.town)}
                inputClassName="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink placeholder:text-ink-muted"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Beds / Rooms</label>
              <input
                type="number"
                min={0}
                max={20}
                value={beds}
                onChange={(e) => setBeds(e.target.value)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-mono tabular-nums bg-surface-subtle border border-line-strong rounded-xl text-ink"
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
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-mono tabular-nums bg-surface-subtle border border-line-strong rounded-xl text-ink"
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
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-mono tabular-nums bg-surface-subtle border border-line-strong rounded-xl text-ink"
              />
            </div>
          </div>

          </details>
          {/* ── Scheduling ── */}
          <div className="pt-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">Scheduling</h3>
            <div className="mt-1 border-t border-line-soft" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Service category</label>
              <select
                value={cleanType}
                onChange={(e) => setCleanType(e.target.value as CleanType)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
              >
                <option value="standard">Residential cleaning</option>
                <option value="turnover">Short-term rental turnover</option>
                <option value="deep">Deep cleaning</option>
                <option value="move_out">Move-in / move-out clean</option>
                <option value="commercial">Commercial / office clean</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Date</label>
              <input
                type="date"
                required
                min={todayIsoDate(0)}
                aria-label="Cleaning date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-mono tabular-nums bg-surface-subtle border border-line-strong rounded-xl text-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                Timing / urgency
              </label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as JobUrgency)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
              >
                <option value="standard">Standard</option>
                <option value="same_day">Same-Day Turnover</option>
                <option value="rush">Urgent / Rush</option>
              </select>
            </div>
          </div>

          {/* ── Pricing ── */}
          <div className="pt-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">Pricing</h3>
            <div className="mt-1 border-t border-line-soft" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">Time window</label>
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  required
                  aria-label="Earliest cleaning start"
                  value={timeStart}
                  onChange={(e) => setTimeStart(e.target.value)}
                  className="flex-1 px-3 py-2.5 text-base sm:text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
                />
                <span className="text-xs text-ink-muted shrink-0">to</span>
                <input
                  type="time"
                  required
                  aria-label="Finish by"
                  value={timeEnd}
                  onChange={(e) => setTimeEnd(e.target.value)}
                  className="flex-1 px-3 py-2.5 text-base sm:text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                Price per visit (USD)
              </label>
              <input
                type="number"
                min={30}
                max={5000}
                required
                aria-label="Price per cleaning"
                value={postedPrice}
                onChange={(e) => setPostedPrice(e.target.value)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-mono tabular-nums bg-surface-subtle border border-line-strong rounded-xl text-ink"
              />
              {(() => {
                const suggested = suggestPropertyRateUsd(Number(beds) || 0, Number(baths) || 0, Number(sqft) || 0, cleanType);
                const price = Number(postedPrice) || 0;
                if (price > 0 && price < suggested * 0.75) {
                  return (
                    <p className="mt-1.5 text-xs text-warning font-medium flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      This is below the estimated market rate of ${suggested} for this property. Low prices may get fewer applicants.
                    </p>
                  );
                }
                return null;
              })()}
            </div>
          </div>

          {/* Recurrence & Scheduling Flexibility */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                Recurrence
              </label>
              <select
                aria-label="Repeat cleaning"
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value as JobRecurrence)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
              >
                {(Object.keys(JOB_RECURRENCE_LABELS) as JobRecurrence[]).map((r) => (
                  <option key={r} value={r}>
                    {JOB_RECURRENCE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1">
                Scheduling flexibility
              </label>
              <select
                value={flexibility}
                onChange={(e) => setFlexibility(e.target.value as SchedulingFlexibility)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
              >
                {(Object.keys(SCHEDULING_FLEXIBILITY_LABELS) as SchedulingFlexibility[]).map((f) => (
                  <option key={f} value={f}>
                    {SCHEDULING_FLEXIBILITY_LABELS[f]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {recurrence !== 'one_time' && (
            <div className="flex items-start gap-2 text-xs text-ink-secondary bg-surface-subtle/75 border border-line rounded-xl px-3.5 py-2.5">
              <Repeat className="w-3.5 h-3.5 text-accent mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Saves a <strong className="text-ink">{JOB_RECURRENCE_LABELS[recurrence]}</strong>{' '}
                recurring service plan and creates <strong className="text-ink">Occurrence #1</strong>{' '}
                as its own individual appointment (use Active Schedule to post each next visit).
              </span>
            </div>
          )}

          {bookingPath === 'open_job' && (
            <label className="flex items-center gap-2.5 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={allowBids}
                onChange={(e) => setAllowBids(e.target.checked)}
                className="rounded border-line-strong accent-accent"
              />
              <span>Allow solo cleaners to submit custom quotes</span>
            </label>
          )}

          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1">
              Scope &amp; cleaning instructions
            </label>
            <textarea
              rows={2}
              maxLength={FIELD_LIMITS.notes}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Describe the scope, pets, linens, or supplies. Never put your street address or gate code here."
              className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink resize-none"
            />
          </div>

          <RoomPhotoAttachmentEditor
            photos={photos}
            onChange={setPhotos}
            disabled={submitting}
          />

          {/* ── Access & Notes ── */}
          <div className="pt-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">Access &amp; Notes</h3>
            <div className="mt-1 border-t border-line-soft" />
          </div>

          {/* Isolated Private Access Block */}
          <div className="bg-accent-soft/65 backdrop-blur-sm border border-accent-line rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                Private Address &amp; Entry Code (Hidden Until Confirmed)
              </p>
              <span className="text-xs font-medium text-accent">
                {willUseInstantBook
                  ? 'Unlocks on instant confirmation'
                  : 'Unlocked only after cleaner accepts'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Street address *
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.streetAddress}
                  value={streetAddress}
                  onChange={(e) => setStreetAddress(e.target.value)}
                  placeholder="48 Harbor View Rd, Portland, ME"
                  className="w-full px-3.5 py-2 text-base sm:text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Gate / keypad / door code
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.gateCode}
                  value={gateCode}
                  onChange={(e) => setGateCode(e.target.value)}
                  placeholder="Keypad #4819"
                  className="w-full px-3.5 py-2 text-base sm:text-sm font-mono bg-surface-solid border border-line-strong rounded-xl text-ink"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">
                Entry, parking &amp; supply instructions
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.accessNotes}
                value={accessNotes}
                onChange={(e) => setAccessNotes(e.target.value)}
                placeholder="Side mudroom door, park in driveway"
                className="w-full px-3.5 py-2 text-base sm:text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
              />
            </div>

            {cleanType === 'turnover' && (
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Guest checkout &amp; next check-in note (optional)
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.guestCheckoutNote}
                  value={guestCheckoutNote}
                  onChange={(e) => setGuestCheckoutNote(e.target.value)}
                  placeholder="Guest checks out 10:00 AM · Next check-in 4:00 PM"
                  className="w-full px-3.5 py-2 text-base sm:text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
                />
              </div>
            )}
          </div>

          <div className="sticky bottom-0 -mx-5 sm:-mx-6 px-5 sm:px-6 py-4 bg-surface-solid border-t border-line-soft flex flex-wrap items-center justify-end gap-3">
          {formError && (
            <p role="alert" className="w-full text-xs font-medium text-danger bg-danger-soft border border-danger-line rounded-xl px-3.5 py-2.5">
              {formError}
            </p>
          )}

            <button
              type="button"
              disabled={submitting}
              onClick={saveDraft}
              className="px-4 py-2.5 text-sm font-semibold text-ink-secondary hover:text-ink hover:bg-surface-muted rounded-full transition-colors cursor-pointer"
            >
              Save draft
            </button>
            <button
              type="submit"
              disabled={submitting || (bookingPath === 'direct_cleaner' && !selectedCleaner)}
              className="px-5 py-2.5 text-sm font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] disabled:opacity-50 transition-all shadow-sm cursor-pointer inline-flex items-center gap-1.5"
            >
              {willUseInstantBook && <Zap className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>
                {submitting
                  ? 'Processing...'
                  : bookingPath === 'open_job'
                    ? 'Post to job board'
                    : willUseInstantBook
                      ? `Instant book ${selectedCleaner?.displayName.split(' ')[0]}`
                      : `Send booking request to ${selectedCleaner?.displayName.split(' ')[0] || 'Cleaner'}`}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
