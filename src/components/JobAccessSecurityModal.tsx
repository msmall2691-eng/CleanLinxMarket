import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  KeyRound,
  Lock,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react';
import { FIELD_LIMITS, type Job, type JobAccessDetails, type KeyHandoverMethod } from '../types/linx';
import { formatReadableDate } from '../lib/ical';

interface JobAccessSecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
  job: Job;
  accessDetails: JobAccessDetails | null;
  isHost: boolean;
  isAssignedCleaner: boolean;
  isConfirmationFlow?: boolean;
  assignedCleanerName?: string;
  onSaveAccess?: (updated: {
    streetAddress: string;
    gateCode: string;
    accessNotes: string;
    notifyInChat?: boolean;
    chatMessageText?: string;
  }) => Promise<void>;
}

interface ParsedAccessFields {
  handoverMethod: KeyHandoverMethod;
  entryDoor: string;
  lockboxLocation: string;
  alarmCode: string;
  keyReturnNotes: string;
  parkingNotes: string;
  emergencyPhone: string;
  generalNotes: string;
}

/**
 * Parses free-form or delimited access notes into structured fields
 */
function parseNotesToFields(rawNotes: string): ParsedAccessFields {
  const fields: ParsedAccessFields = {
    handoverMethod: 'keypad',
    entryDoor: 'Front Door',
    lockboxLocation: '',
    alarmCode: '',
    keyReturnNotes: '',
    parkingNotes: '',
    emergencyPhone: '',
    generalNotes: '',
  };

  if (!rawNotes) return fields;

  const lines = rawNotes.split('\n');
  const leftoverLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const lower = trimmed.toLowerCase();
    if (lower.startsWith('method:')) {
      const val = trimmed.slice(7).trim().toLowerCase();
      if (val.includes('lockbox')) fields.handoverMethod = 'lockbox';
      else if (val.includes('hidden')) fields.handoverMethod = 'hidden_key';
      else if (val.includes('person') || val.includes('meet')) fields.handoverMethod = 'in_person';
      else if (val.includes('smart')) fields.handoverMethod = 'smart_lock';
      else fields.handoverMethod = 'keypad';
    } else if (lower.startsWith('door:') || lower.startsWith('entry:')) {
      fields.entryDoor = trimmed.replace(/^[^:]+:/, '').trim();
    } else if (lower.startsWith('lockbox:')) {
      fields.lockboxLocation = trimmed.replace(/^[^:]+:/, '').trim();
      fields.handoverMethod = 'lockbox';
    } else if (lower.startsWith('alarm:')) {
      fields.alarmCode = trimmed.replace(/^[^:]+:/, '').trim();
    } else if (lower.startsWith('lockup:') || lower.startsWith('return:')) {
      fields.keyReturnNotes = trimmed.replace(/^[^:]+:/, '').trim();
    } else if (lower.startsWith('parking:')) {
      fields.parkingNotes = trimmed.replace(/^[^:]+:/, '').trim();
    } else if (lower.startsWith('emergency:') || lower.startsWith('phone:')) {
      fields.emergencyPhone = trimmed.replace(/^[^:]+:/, '').trim();
    } else {
      leftoverLines.push(trimmed);
    }
  }

  fields.generalNotes = leftoverLines.join(' ');
  return fields;
}

/**
 * Composes structured fields into a compact human-readable string (<= 400 chars)
 * conforming strictly to Firestore security rules.
 */
function composeFieldsToNotes(fields: ParsedAccessFields): string {
  const parts: string[] = [];

  const methodLabels: Record<KeyHandoverMethod, string> = {
    keypad: 'Keypad / Code',
    lockbox: 'Lockbox',
    hidden_key: 'Hidden key',
    in_person: 'Host meets in person',
    smart_lock: 'Smart lock app',
    other: 'Special instructions',
  };

  if (fields.handoverMethod && fields.handoverMethod !== 'keypad') {
    parts.push(`Method: ${methodLabels[fields.handoverMethod]}`);
  }
  if (fields.entryDoor && fields.entryDoor !== 'Front Door') {
    parts.push(`Door: ${fields.entryDoor.trim()}`);
  }
  if (fields.handoverMethod === 'lockbox' && fields.lockboxLocation.trim()) {
    parts.push(`Lockbox: ${fields.lockboxLocation.trim()}`);
  }
  if (fields.alarmCode.trim()) {
    parts.push(`Alarm: ${fields.alarmCode.trim()}`);
  }
  if (fields.keyReturnNotes.trim()) {
    parts.push(`Lockup: ${fields.keyReturnNotes.trim()}`);
  }
  if (fields.parkingNotes.trim()) {
    parts.push(`Parking: ${fields.parkingNotes.trim()}`);
  }
  if (fields.emergencyPhone.trim()) {
    parts.push(`Emergency: ${fields.emergencyPhone.trim()}`);
  }
  if (fields.generalNotes.trim()) {
    parts.push(fields.generalNotes.trim());
  }

  const composed = parts.join(' · ');
  return composed.slice(0, FIELD_LIMITS.accessNotes);
}

export function JobAccessSecurityModal({
  isOpen,
  onClose,
  job,
  accessDetails,
  isHost,
  isAssignedCleaner,
  isConfirmationFlow = false,
  assignedCleanerName,
  onSaveAccess,
}: JobAccessSecurityModalProps) {
  const cleanerName =
    assignedCleanerName || job.assignedCleanerName || 'Hired Solo Cleaner';

  const [activeTab, setActiveTab] = useState<'edit' | 'preview'>(
    isHost ? 'edit' : 'preview'
  );

  // Form states
  const [streetAddress, setStreetAddress] = useState('');
  const [gateCode, setGateCode] = useState('');
  const [handoverMethod, setHandoverMethod] = useState<KeyHandoverMethod>('keypad');
  const [entryDoor, setEntryDoor] = useState('Front Door');
  const [lockboxLocation, setLockboxLocation] = useState('');
  const [alarmCode, setAlarmCode] = useState('');
  const [keyReturnNotes, setKeyReturnNotes] = useState('');
  const [parkingNotes, setParkingNotes] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [generalNotes, setGeneralNotes] = useState('');
  const [notifyInChat, setNotifyInChat] = useState(true);

  const [saving, setSaving] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedAddress, setCopiedAddress] = useState(false);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState<string | null>(null);

  // Hydrate fields on open or accessDetails change
  useEffect(() => {
    if (!isOpen) return;

    const baseAddress = accessDetails?.streetAddress || '';
    const baseCode = accessDetails?.gateCode || '';
    const rawNotes = accessDetails?.accessNotes || '';

    setStreetAddress(baseAddress);
    setGateCode(baseCode);

    const parsed = parseNotesToFields(rawNotes);
    setHandoverMethod(accessDetails?.handoverMethod || parsed.handoverMethod);
    setEntryDoor(accessDetails?.entryDoor || parsed.entryDoor);
    setLockboxLocation(accessDetails?.lockboxLocation || parsed.lockboxLocation);
    setAlarmCode(accessDetails?.alarmCode || parsed.alarmCode);
    setKeyReturnNotes(accessDetails?.keyReturnNotes || parsed.keyReturnNotes);
    setParkingNotes(accessDetails?.parkingNotes || parsed.parkingNotes);
    setEmergencyPhone(accessDetails?.emergencyPhone || parsed.emergencyPhone);
    setGeneralNotes(parsed.generalNotes);

    setActiveTab(isHost ? 'edit' : 'preview');
    setSaveSuccessNotice(null);
  }, [isOpen, accessDetails, isHost]);

  // Handle ESC key close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, saving]);

  // Current preview data
  const currentComposedNotes = useMemo(() => {
    return composeFieldsToNotes({
      handoverMethod,
      entryDoor,
      lockboxLocation,
      alarmCode,
      keyReturnNotes,
      parkingNotes,
      emergencyPhone,
      generalNotes,
    });
  }, [
    handoverMethod,
    entryDoor,
    lockboxLocation,
    alarmCode,
    keyReturnNotes,
    parkingNotes,
    emergencyPhone,
    generalNotes,
  ]);

  if (!isOpen) return null;

  // Preset Handlers
  const applyPreset = (preset: 'keypad' | 'lockbox' | 'hidden_key' | 'in_person') => {
    if (preset === 'keypad') {
      setHandoverMethod('keypad');
      setEntryDoor('Front Door Keypad');
      setKeyReturnNotes('Press lock button on keypad upon departure.');
    } else if (preset === 'lockbox') {
      setHandoverMethod('lockbox');
      setEntryDoor('Front Door via Lockbox');
      setLockboxLocation('Mounted on front porch railing');
      setKeyReturnNotes('Return physical key into lockbox and scramble dials.');
    } else if (preset === 'hidden_key') {
      setHandoverMethod('hidden_key');
      setEntryDoor('Side Mudroom Entry');
      setLockboxLocation('');
      setGeneralNotes('Key is stored under terracotta planter by side porch.');
      setKeyReturnNotes('Place key securely back under planter.');
    } else if (preset === 'in_person') {
      setHandoverMethod('in_person');
      setEntryDoor('Front Door');
      setGateCode('N/A (In-person)');
      setGeneralNotes('Host will be on-site to open the door and introduce the layout.');
      setKeyReturnNotes('Lock front deadbolt latch upon leaving.');
    }
  };

  const handleCopy = async (text: string, type: 'code' | 'address') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      } else {
        setCopiedAddress(true);
        setTimeout(() => setCopiedAddress(false), 2000);
      }
    } catch {
      // Clipboard fallback
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveAccess) return;
    setSaving(true);
    setSaveSuccessNotice(null);

    try {
      const cleanAddress = streetAddress.trim().slice(0, FIELD_LIMITS.streetAddress);
      const cleanCode = gateCode.trim().slice(0, FIELD_LIMITS.gateCode);
      const cleanNotes = currentComposedNotes.slice(0, FIELD_LIMITS.accessNotes);

      const chatMessage = notifyInChat
        ? `🔑 Access details confirmed by host:\n• Street: ${cleanAddress || job.town}\n• Entry Code: ${cleanCode || 'None'}\n• Instructions: ${cleanNotes || 'See job panel'}`
        : undefined;

      await onSaveAccess({
        streetAddress: cleanAddress,
        gateCode: cleanCode,
        accessNotes: cleanNotes,
        notifyInChat,
        chatMessageText: chatMessage,
      });

      setSaveSuccessNotice('Access details securely saved and shared with cleaner.');
      setTimeout(() => {
        onClose();
      }, 1200);
    } catch (err) {
      console.error('Failed to save access details:', err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="access-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-md overflow-y-auto"
    >
      <div
        className="relative w-full max-w-2xl bg-surface-solid border border-line-strong rounded-3xl shadow-2xl overflow-hidden my-6 transition-all"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Ribbon */}
        <div className="px-6 py-5 border-b border-line bg-glass backdrop-blur-xl flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-xl bg-accent-soft text-accent border border-accent-line">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-accent">
                Private Isolation Subcollection
              </span>
            </div>
            <h2 id="access-modal-title" className="font-display text-xl font-bold text-ink">
              {isConfirmationFlow
                ? 'Cleaner Confirmed · Set Gate & Key Handover'
                : isHost
                  ? 'Key Handover & Gate Security'
                  : 'Property Entry & Key Handover Guide'}
            </h2>
            <p className="text-xs text-ink-muted">
              {isHost ? (
                <>
                  Strictly decrypted and shared with{' '}
                  <strong className="text-ink font-semibold">{cleanerName}</strong> for scheduled job{' '}
                  <span className="font-mono">#{job.id.slice(-6)}</span>.
                </>
              ) : (
                <>
                  Authorized access instructions for your turnover at{' '}
                  <strong className="text-ink">{job.propertyName}</strong>.
                </>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close access modal"
            className="p-2 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Confirmation Celebration Banner (when opened upon hire) */}
        {isConfirmationFlow && (
          <div className="mx-6 mt-5 p-3.5 bg-accent-soft/70 border border-accent-line rounded-2xl flex items-start gap-3 text-xs text-ink">
            <Sparkles className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold text-accent">
                {cleanerName} is hired! Confirm their day-of access details below.
              </p>
              <p className="text-ink-secondary mt-0.5">
                They can now view the exact street address, entry codes, and key return instructions.
              </p>
            </div>
          </div>
        )}

        {/* Host Mode Tabs: Edit vs Preview */}
        {isHost && (
          <div className="px-6 pt-4 flex items-center justify-between border-b border-line-soft">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveTab('edit')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'edit'
                    ? 'border-accent text-accent'
                    : 'border-transparent text-ink-muted hover:text-ink'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Access Details</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'preview'
                    ? 'border-accent text-accent'
                    : 'border-transparent text-ink-muted hover:text-ink'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Cleaner Phone Preview</span>
              </button>
            </div>

            <span className="text-[11px] font-mono text-ink-muted hidden sm:inline">
              Turnover: {formatReadableDate(job.scheduledDate)} ({job.timeWindow})
            </span>
          </div>
        )}

        {/* Body Content */}
        <div className="p-6 max-h-[calc(85vh-200px)] overflow-y-auto space-y-5">
          {saveSuccessNotice && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <Check className="w-4 h-4" />
              <span>{saveSuccessNotice}</span>
            </div>
          )}

          {/* EDIT FORM TAB */}
          {isHost && activeTab === 'edit' && (
            <form onSubmit={handleSave} className="space-y-5">
              {/* Quick Preset Buttons */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-ink-muted">
                  Quick Presets for New England Properties:
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => applyPreset('keypad')}
                    className={`px-3 py-2 text-xs font-medium rounded-xl border text-left transition-colors cursor-pointer ${
                      handoverMethod === 'keypad'
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-surface hover:border-accent-line text-ink'
                    }`}
                  >
                    <span className="block font-semibold">🔢 Keypad</span>
                    <span className="text-[11px] text-ink-muted">Smart lock code</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('lockbox')}
                    className={`px-3 py-2 text-xs font-medium rounded-xl border text-left transition-colors cursor-pointer ${
                      handoverMethod === 'lockbox'
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-surface hover:border-accent-line text-ink'
                    }`}
                  >
                    <span className="block font-semibold">📦 Lockbox</span>
                    <span className="text-[11px] text-ink-muted">Combo on porch</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('hidden_key')}
                    className={`px-3 py-2 text-xs font-medium rounded-xl border text-left transition-colors cursor-pointer ${
                      handoverMethod === 'hidden_key'
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-surface hover:border-accent-line text-ink'
                    }`}
                  >
                    <span className="block font-semibold">🪴 Hidden Key</span>
                    <span className="text-[11px] text-ink-muted">Secret spot</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('in_person')}
                    className={`px-3 py-2 text-xs font-medium rounded-xl border text-left transition-colors cursor-pointer ${
                      handoverMethod === 'in_person'
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-surface hover:border-accent-line text-ink'
                    }`}
                  >
                    <span className="block font-semibold">🤝 In Person</span>
                    <span className="text-[11px] text-ink-muted">Host on-site</span>
                  </button>
                </div>
              </div>

              {/* Main Fields: Address & Primary Code */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label htmlFor="street-address-input" className="block text-xs font-semibold text-ink">
                    Street Address (Isolated) <span className="text-accent">*</span>
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="street-address-input"
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.streetAddress}
                      value={streetAddress}
                      onChange={(e) => setStreetAddress(e.target.value)}
                      placeholder="e.g. 74 Atlantic Way, Apt 2"
                      className="w-full pl-9 pr-3 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink focus:border-accent focus:ring-1 focus:ring-accent"
                    />
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    Stored in private subcollection. Shown only to {cleanerName}.
                  </p>
                </div>

                <div className="space-y-1">
                  <label htmlFor="gate-code-input" className="block text-xs font-semibold text-ink">
                    Door / Gate / Keypad Code
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-accent absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="gate-code-input"
                      type="text"
                      maxLength={FIELD_LIMITS.gateCode}
                      value={gateCode}
                      onChange={(e) => setGateCode(e.target.value)}
                      placeholder="e.g. 4821# or 9283"
                      className="w-full pl-9 pr-3 py-2 text-sm font-mono font-bold bg-surface-solid border border-line-strong rounded-xl text-ink tracking-wider focus:border-accent focus:ring-1 focus:ring-accent"
                    />
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    Rendered in high-visibility monospace for cleaner arrival.
                  </p>
                </div>
              </div>

              {/* Key Handover Protocol Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1">
                  <label htmlFor="entry-door-input" className="block text-xs font-semibold text-ink">
                    Entry Door / Access Point
                  </label>
                  <input
                    id="entry-door-input"
                    type="text"
                    value={entryDoor}
                    onChange={(e) => setEntryDoor(e.target.value)}
                    placeholder="e.g. Front Door, Side Porch Mudroom"
                    className="w-full px-3 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="alarm-code-input" className="block text-xs font-semibold text-ink">
                    Alarm System Disarm Code (if active)
                  </label>
                  <input
                    id="alarm-code-input"
                    type="text"
                    value={alarmCode}
                    onChange={(e) => setAlarmCode(e.target.value)}
                    placeholder="e.g. 1984 (disarm within 45s)"
                    className="w-full px-3 py-2 text-sm font-mono bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>
              </div>

              {/* Lockbox Specific Field */}
              {handoverMethod === 'lockbox' && (
                <div className="space-y-1 p-3.5 bg-surface-subtle/80 border border-line rounded-2xl">
                  <label htmlFor="lockbox-loc-input" className="block text-xs font-semibold text-ink">
                    Lockbox Physical Location
                  </label>
                  <input
                    id="lockbox-loc-input"
                    type="text"
                    value={lockboxLocation}
                    onChange={(e) => setLockboxLocation(e.target.value)}
                    placeholder="e.g. Mounted to railing on left side of front porch stairs"
                    className="w-full px-3 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                  <p className="text-[11px] text-ink-muted">
                    Provide clear visual landmarks so the cleaner finds it immediately in rain or snow.
                  </p>
                </div>
              )}

              {/* Lockup & Departure Instructions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label htmlFor="key-return-input" className="block text-xs font-semibold text-ink">
                    Key Return &amp; Lockup Checklist
                  </label>
                  <input
                    id="key-return-input"
                    type="text"
                    value={keyReturnNotes}
                    onChange={(e) => setKeyReturnNotes(e.target.value)}
                    placeholder="e.g. Return key to lockbox, scramble dials, check front latch"
                    className="w-full px-3 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="parking-notes-input" className="block text-xs font-semibold text-ink">
                    Parking &amp; Driveway Spot
                  </label>
                  <input
                    id="parking-notes-input"
                    type="text"
                    value={parkingNotes}
                    onChange={(e) => setParkingNotes(e.target.value)}
                    placeholder="e.g. Park on right side of driveway. Spot #2"
                    className="w-full px-3 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>
              </div>

              {/* Emergency Contact & General Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label htmlFor="emergency-phone-input" className="block text-xs font-semibold text-ink">
                    Emergency Contact Phone (Host / Manager)
                  </label>
                  <input
                    id="emergency-phone-input"
                    type="tel"
                    value={emergencyPhone}
                    onChange={(e) => setEmergencyPhone(e.target.value)}
                    placeholder="e.g. (207) 555-0199"
                    className="w-full px-3 py-2 text-sm font-mono bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="general-notes-input" className="block text-xs font-semibold text-ink">
                    Other Property Notes (Pets, Trash, WiFi)
                  </label>
                  <input
                    id="general-notes-input"
                    type="text"
                    value={generalNotes}
                    onChange={(e) => setGeneralNotes(e.target.value)}
                    placeholder="e.g. No indoor pets. Trash bins behind garage"
                    className="w-full px-3 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>
              </div>

              {/* Character Limit and Firestore Safety Guard */}
              <div className="flex items-center justify-between text-[11px] text-ink-muted pt-1 border-t border-line-soft">
                <span>Composed Firestore payload limit</span>
                <span
                  className={
                    currentComposedNotes.length > FIELD_LIMITS.accessNotes - 20
                      ? 'text-amber-500 font-mono font-bold'
                      : 'font-mono'
                  }
                >
                  {currentComposedNotes.length} / {FIELD_LIMITS.accessNotes} chars
                </span>
              </div>

              {/* Notify in Chat Checkbox */}
              <label className="flex items-center gap-2.5 p-3 bg-surface-subtle border border-line rounded-xl text-xs text-ink cursor-pointer hover:bg-surface-muted transition-colors">
                <input
                  type="checkbox"
                  checked={notifyInChat}
                  onChange={(e) => setNotifyInChat(e.target.checked)}
                  className="rounded border-line-strong text-accent focus:ring-accent"
                />
                <Bell className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                <span>
                  Post an updated access notification directly into the cleaner coordination chat
                </span>
              </label>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-line">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-ink hover:text-ink-secondary bg-surface border border-line rounded-xl hover:bg-surface-muted transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover transition-colors shadow-sm disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  {saving ? (
                    <>Saving...</>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Save &amp; Share Access Details</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* CLEANER VIEW / HOST PREVIEW TAB */}
          {(activeTab === 'preview' || !isHost) && (
            <div className="space-y-4">
              <div className="p-3 bg-surface-subtle border border-line rounded-2xl flex items-center justify-between text-xs text-ink-muted">
                <span>Cleaners see this mobile briefing card upon job confirmation</span>
                <span className="text-accent font-semibold flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> End-to-End Isolated
                </span>
              </div>

              {/* Hero Keypad / Code Card */}
              <div className="bg-glass backdrop-blur-xl border-2 border-accent/40 rounded-2xl p-5 space-y-3 shadow-lg">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-accent uppercase tracking-wider inline-flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4" />
                    Entry Code &amp; Gate Access
                  </span>
                  <span className="text-xs font-mono text-ink-muted">
                    Door: {entryDoor || 'Front Door'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 py-2 px-4 bg-surface-solid border border-accent/25 rounded-xl">
                  <div>
                    <p className="text-[10px] text-ink-muted uppercase font-mono tracking-wider">
                      Access Code
                    </p>
                    <p className="font-mono text-2xl font-black text-ink tracking-widest mt-0.5">
                      {gateCode || '(No code required - see notes)'}
                    </p>
                  </div>
                  {gateCode && (
                    <button
                      type="button"
                      onClick={() => handleCopy(gateCode, 'code')}
                      className="px-3.5 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCode ? 'Copied!' : 'Copy Code'}</span>
                    </button>
                  )}
                </div>

                {alarmCode && (
                  <div className="flex items-center justify-between gap-2 p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs">
                    <div className="space-y-0.5">
                      <p className="font-bold text-amber-700 dark:text-amber-300">
                        Alarm System Active
                      </p>
                      <p className="font-mono text-ink">Disarm Code: {alarmCode}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(alarmCode, 'code')}
                      className="px-2.5 py-1 text-[11px] font-semibold text-ink bg-surface border border-line rounded-lg hover:border-accent-line cursor-pointer"
                    >
                      Copy Alarm
                    </button>
                  </div>
                )}
              </div>

              {/* Address Card */}
              <div className="bg-surface-subtle/80 border border-line rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-accent" />
                    Property Address
                  </span>
                  {streetAddress && (
                    <a
                      href={`https://maps.google.com/?q=${encodeURIComponent(
                        `${streetAddress}, ${job.town}`
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-accent font-semibold hover:underline"
                    >
                      <span>Google Maps</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <div className="flex items-center justify-between gap-3 pt-1">
                  <p className="text-sm font-semibold text-ink">
                    {streetAddress || 'Address will be provided prior to arrival'}
                  </p>
                  {streetAddress && (
                    <button
                      type="button"
                      onClick={() => handleCopy(`${streetAddress}, ${job.town}`, 'address')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-ink-secondary hover:text-ink bg-surface border border-line rounded-lg cursor-pointer"
                    >
                      {copiedAddress ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedAddress ? 'Copied' : 'Copy'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Step-by-Step Handover Checklist */}
              <div className="space-y-2.5 pt-1">
                <p className="text-xs font-semibold text-ink">Arrival &amp; Departure Checklist</p>
                <div className="space-y-2">
                  {/* Step 1: Parking */}
                  <div className="p-3 bg-surface border border-line-soft rounded-xl text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-ink">1. Parking</span>
                      <span className="text-[11px] text-ink-muted">Arrival</span>
                    </div>
                    <p className="text-ink-secondary">
                      {parkingNotes || 'Park in designated property driveway without blocking traffic.'}
                    </p>
                  </div>

                  {/* Step 2: Lockbox Location */}
                  {handoverMethod === 'lockbox' && (
                    <div className="p-3 bg-surface border border-line-soft rounded-xl text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-ink">2. Lockbox Location</span>
                        <span className="text-[11px] text-accent font-medium">Physical Key</span>
                      </div>
                      <p className="text-ink-secondary">
                        {lockboxLocation || 'Check porch or main door frame for lockbox.'}
                      </p>
                    </div>
                  )}

                  {/* Step 3: Key Return */}
                  <div className="p-3 bg-surface border border-line-soft rounded-xl text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-ink">
                        {handoverMethod === 'lockbox' ? '3. Departure & Lockup' : '2. Departure & Lockup'}
                      </span>
                      <span className="text-[11px] text-ink-muted">Check-out</span>
                    </div>
                    <p className="text-ink-secondary">
                      {keyReturnNotes || 'Lock all doors, return keys to original location, and verify secure latch.'}
                    </p>
                  </div>

                  {/* Emergency Contact */}
                  {emergencyPhone && (
                    <div className="p-3 bg-surface border border-line-soft rounded-xl text-xs flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="font-semibold text-ink">Host Emergency Contact</p>
                        <p className="font-mono text-ink-muted">{emergencyPhone}</p>
                      </div>
                      <a
                        href={`tel:${emergencyPhone.replace(/[^0-9+]/g, '')}`}
                        className="px-3 py-1.5 text-xs font-semibold text-accent bg-accent-soft rounded-lg border border-accent-line hover:bg-accent-soft/80 inline-flex items-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>Call</span>
                      </a>
                    </div>
                  )}
                </div>
              </div>

              {/* Close Button in Preview Mode */}
              <div className="flex justify-end pt-3 border-t border-line">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 text-xs font-semibold text-ink bg-surface border border-line rounded-xl hover:bg-surface-muted transition-colors cursor-pointer"
                >
                  Close Guide
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
