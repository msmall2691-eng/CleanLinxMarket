import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  FileCheck2,
  Lock,
  MapPin,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  FIELD_LIMITS,
  getStateFromLocation,
  type CleanerProfile,
} from '../types/linx';
import { formatReadableDate, todayIsoDate } from '../lib/ical';
import { NewEnglandTownOptions } from './NewEnglandTownOptions';

export interface BackgroundCheckRecord {
  status: 'pending' | 'verified';
  referenceId: string;
  legalName: string;
  county: string;
  serviceTown: string;
  requestedAt: string;
  verifiedAt?: string;
  includeFreeIdCheck: boolean;
}

const NEW_ENGLAND_JURISDICTIONS = [
  'Maine (Statewide & County Courts)',
  'New Hampshire (Statewide & County Courts)',
  'Vermont (Statewide & County Courts)',
  'Massachusetts (Statewide & County Courts)',
  'Rhode Island (Statewide & County Courts)',
  'Connecticut (Statewide & County Courts)',
] as const;

function defaultJurisdictionForLocation(loc: string): string {
  const code = getStateFromLocation(loc);
  const map: Record<string, string> = {
    ME: NEW_ENGLAND_JURISDICTIONS[0],
    NH: NEW_ENGLAND_JURISDICTIONS[1],
    VT: NEW_ENGLAND_JURISDICTIONS[2],
    MA: NEW_ENGLAND_JURISDICTIONS[3],
    RI: NEW_ENGLAND_JURISDICTIONS[4],
    CT: NEW_ENGLAND_JURISDICTIONS[5],
  };
  return map[code] || NEW_ENGLAND_JURISDICTIONS[0];
}

function getStorageKey(uid: string): string {
  return `linx_bg_check_record_${uid || 'sandbox'}`;
}

export function loadBackgroundCheckRecord(uid: string): BackgroundCheckRecord | null {
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BackgroundCheckRecord;
    if (!parsed || (parsed.status !== 'pending' && parsed.status !== 'verified')) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveBackgroundCheckRecord(
  uid: string,
  record: BackgroundCheckRecord
): void {
  try {
    window.localStorage.setItem(getStorageKey(uid), JSON.stringify(record));
  } catch {
    // ignore storage quota errors
  }
}

export function clearBackgroundCheckRecord(uid: string): void {
  try {
    window.localStorage.removeItem(getStorageKey(uid));
  } catch {
    // ignore storage errors
  }
}

function generateReferenceId(): string {
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `LINX-NE-${digits}`;
}

interface BackgroundCheckModalProps {
  uid: string;
  cleanerName: string;
  homeTown: string;
  idVerified: boolean;
  backgroundCheckStatus: CleanerProfile['backgroundCheckStatus'];
  existingRecord: BackgroundCheckRecord | null;
  onRecordChanged: (record: BackgroundCheckRecord | null) => void;
  onApplyVerification: (patch: {
    backgroundCheckStatus: 'none' | 'pending';
  }) => Promise<void>;
  onClose: () => void;
}

export function BackgroundCheckModal({
  uid,
  cleanerName,
  homeTown,
  idVerified,
  backgroundCheckStatus,
  existingRecord,
  onRecordChanged,
  onApplyVerification,
  onClose,
}: BackgroundCheckModalProps) {
  const [legalName, setLegalName] = useState(
    existingRecord?.legalName || cleanerName || ''
  );
  const [county, setCounty] = useState<string>(
    existingRecord?.county || defaultJurisdictionForLocation(homeTown)
  );
  const [serviceTown, setServiceTown] = useState<string>(
    existingRecord?.serviceTown || homeTown || 'Portland, ME'
  );
  const [fcraConsent, setFcraConsent] = useState<boolean>(false);
  const [soloConfirm, setSoloConfirm] = useState<boolean>(false);

  const [record, setRecord] = useState<BackgroundCheckRecord | null>(existingRecord);
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const effectiveView: 'verified' | 'pending' | 'request' =
    backgroundCheckStatus === 'verified'
      ? 'verified'
      : backgroundCheckStatus === 'pending' || record?.status === 'pending'
        ? 'pending'
        : 'request';

  const canSubmitRequest =
    legalName.trim().length >= 2 && fcraConsent && soloConfirm && !saving;

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitRequest) return;
    setSaving(true);
    setErrorMsg('');

    try {
      await onApplyVerification({ backgroundCheckStatus: 'pending' });

      const nextRecord: BackgroundCheckRecord = {
        status: 'pending',
        referenceId: generateReferenceId(),
        legalName: legalName.trim(),
        county,
        serviceTown,
        requestedAt: todayIsoDate(0),
        includeFreeIdCheck: false,
      };
      saveBackgroundCheckRecord(uid, nextRecord);
      setRecord(nextRecord);
      onRecordChanged(nextRecord);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not record your screening request. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCancelPendingRequest = async () => {
    setSaving(true);
    setErrorMsg('');
    try {
      await onApplyVerification({ backgroundCheckStatus: 'none' });
      clearBackgroundCheckRecord(uid);
      setRecord(null);
      onRecordChanged(null);
      setFcraConsent(false);
      setSoloConfirm(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not withdraw request right now. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveBadge = async () => {
    setSaving(true);
    setErrorMsg('');
    try {
      await onApplyVerification({ backgroundCheckStatus: 'none' });
      clearBackgroundCheckRecord(uid);
      setRecord(null);
      onRecordChanged(null);
      setConfirmRemove(false);
      setFcraConsent(false);
      setSoloConfirm(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not remove badge right now. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const shortCounty = (record?.county || county).split(' (')[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bg-check-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#050912]/55 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="glass-modal rounded-3xl max-w-xl w-full overflow-hidden my-auto">
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-line-soft flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                effectiveView === 'verified'
                  ? 'bg-[#ECFDF5] dark:bg-emerald-950/45 text-[#059669] dark:text-emerald-400'
                  : effectiveView === 'pending'
                    ? 'bg-[#FFF7ED] dark:bg-orange-950/45 text-[#EA580C] dark:text-[#FB923C]'
                    : 'bg-accent-soft text-accent'
              }`}
            >
              {effectiveView === 'pending' ? (
                <Clock className="w-5 h-5" aria-hidden="true" />
              ) : (
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="bg-check-modal-title"
                className="font-display text-lg font-bold text-ink"
              >
                {effectiveView === 'verified'
                  ? 'Background Check Verified'
                  : effectiveView === 'pending'
                    ? 'Verification Request In Review'
                    : 'Request Background Check Badge'}
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Optional one-time{' '}
                <span className="font-mono tabular-nums font-semibold text-ink">
                  ${FIELD_LIMITS.backgroundCheckOneTimeFee}
                </span>{' '}
                screening for independent cleaners — optional, never required to join or apply.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close background check modal"
            className="p-1.5 text-ink-muted hover:text-ink rounded-lg hover:bg-surface-subtle transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {errorMsg && (
            <div className="bg-[#FEF2F2] dark:bg-red-950/45 border border-[#FECACA] dark:border-red-800/60 rounded-xl px-4 py-3 text-xs text-[#DC2626] dark:text-red-400 font-medium">
              {errorMsg}
            </div>
          )}

          {/* STATE 1: REQUEST FORM */}
          {effectiveView === 'request' && (
            <form onSubmit={handleSubmitRequest} className="space-y-5">
              {/* Scope & Honest Display Preview */}
              <div className="bg-surface-subtle border border-line rounded-xl p-4 space-y-3">
                <p className="text-xs font-semibold text-ink">
                  What the background check covers
                </p>
                <div className="space-y-2 text-xs text-ink-secondary">
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      State &amp; county court search across{' '}
                      <strong className="font-semibold text-ink">
                        your primary New England state
                      </strong>{' '}
                      plus multi-state criminal &amp; national registry checks.
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <FileCheck2 className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Shown honestly on your profile &amp; job bids as{' '}
                      <strong className="font-semibold text-[#059669] dark:text-emerald-400">
                        Background check verified
                      </strong>{' '}
                      — never implied if you skip it.
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Lock className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Linx never stores your SSN or raw ID numbers. You only verify once as a solo
                      individual.
                    </span>
                  </div>
                </div>
              </div>

              {/* Cleaner Screening Details */}
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="bg-legal-name"
                    className="block text-xs font-semibold text-ink-secondary mb-1"
                  >
                    Legal full name (must match your Government ID)
                  </label>
                  <input
                    id="bg-legal-name"
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.displayName}
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    placeholder="e.g., Alex Morgan"
                    className="w-full px-3.5 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink focus:outline-none focus:border-accent"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="bg-county"
                      className="block text-xs font-semibold text-ink-secondary mb-1"
                    >
                      Primary state
                    </label>
                    <select
                      id="bg-county"
                      value={county}
                      onChange={(e) => setCounty(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink focus:outline-none focus:border-accent"
                    >
                      {NEW_ENGLAND_JURISDICTIONS.map((c) => (
                        <option key={c} value={c}>
                          {c.split(' (')[0]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="bg-town"
                      className="block text-xs font-semibold text-ink-secondary mb-1"
                    >
                      Home city
                    </label>
                    <select
                      id="bg-town"
                      value={serviceTown}
                      onChange={(e) => setServiceTown(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink focus:outline-none focus:border-accent"
                    >
                      <NewEnglandTownOptions />
                    </select>
                  </div>
                </div>
              </div>

              {/* Authorizations */}
              <div className="space-y-2.5 pt-2 border-t border-line-soft">
                <p className="text-[11px] text-ink-muted">
                  Government ID status:{' '}
                  <strong className="font-semibold text-ink">
                    {idVerified ? 'Verified' : 'Not yet verified. Upload your ID on your profile.'}
                  </strong>
                </p>

                <label className="flex items-start gap-2.5 text-xs text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fcraConsent}
                    onChange={(e) => setFcraConsent(e.target.checked)}
                    className="mt-0.5 rounded border-line-strong accent-accent"
                  />
                  <span>
                    I authorize an optional independent FCRA background screening (one-time $
                    {FIELD_LIMITS.backgroundCheckOneTimeFee} fee, no recurring subscription) so
                    homeowners can see verified status on my profile.
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={soloConfirm}
                    onChange={(e) => setSoloConfirm(e.target.checked)}
                    className="mt-0.5 rounded border-line-strong accent-accent"
                  />
                  <span>
                    I confirm I work independently as a solo cleaner (one person, one calendar, one
                    payout — no staff or sub-cleaners).
                  </span>
                </label>
              </div>

              {/* Fee Summary + Actions */}
              <div className="pt-4 border-t border-line-soft flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-ink-muted">One-time verification fee</p>
                  <p className="text-sm font-mono tabular-nums font-bold text-ink">
                    ${FIELD_LIMITS.backgroundCheckOneTimeFee}.00{' '}
                    <span className="font-sans text-xs font-normal text-ink-muted">
                      · No annual renewal
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-2.5 self-end sm:self-auto">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-semibold text-ink-secondary hover:text-ink bg-surface-subtle border border-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!canSubmitRequest}
                    className="px-5 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover disabled:opacity-45 rounded-full active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                  >
                    Request Verification (${FIELD_LIMITS.backgroundCheckOneTimeFee})
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* STATE 2: REQUEST SUBMITTED / PENDING EXTERNAL PROVIDER */}
          {effectiveView === 'pending' && (
            <div className="space-y-5">
              <div className="bg-[#FFF7ED] dark:bg-orange-950/45 border border-[#FED7AA] dark:border-orange-800/60 rounded-xl p-4 space-y-1.5">
                <p className="text-sm font-semibold text-[#9A3412] dark:text-orange-200">
                  Screening request recorded (Pending external provider)
                </p>
                <p className="text-xs text-[#9A3412] dark:text-orange-200/85 leading-relaxed">
                  Third-party FCRA background check verification is not yet connected. Your
                  profile does <strong className="font-semibold">not</strong> display a verified
                  badge until an external screening clears. No fee has been charged.
                </p>
              </div>

              <div className="divide-y divide-line-soft border border-line rounded-xl text-xs">
                {record?.referenceId && (
                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-ink-muted">Reference ID</span>
                    <span className="font-mono tabular-nums font-semibold text-ink">
                      {record.referenceId}
                    </span>
                  </div>
                )}
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-ink-muted">Cleaner</span>
                  <span className="font-semibold text-ink">{record?.legalName || cleanerName}</span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-ink-muted">State coverage</span>
                  <span className="text-ink text-right">
                    {shortCounty} · {record?.serviceTown || homeTown}
                  </span>
                </div>
                {record?.requestedAt && (
                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-ink-muted">Requested on</span>
                    <span className="font-mono tabular-nums text-ink">
                      {formatReadableDate(record.requestedAt)}
                    </span>
                  </div>
                )}
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-ink-muted">Status</span>
                  <span className="font-semibold text-[#EA580C] dark:text-[#FB923C]">
                    Pending external screening
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-line-soft flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleCancelPendingRequest()}
                  className="text-xs font-medium text-ink-muted hover:text-[#DC2626] dark:hover:text-red-400 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {saving ? 'Withdrawing...' : 'Withdraw request'}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-ink bg-surface-subtle border border-line-strong hover:bg-surface-muted rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          )}

          {/* STATE 3: VERIFIED BADGE ACTIVE */}
          {effectiveView === 'verified' && (
            <div className="space-y-5">
              <div className="bg-[#ECFDF5] dark:bg-emerald-950/45 border border-[#A7F3D0] dark:border-emerald-800/60 rounded-xl p-4 flex items-start gap-3">
                <CheckCircle2
                  className="w-5 h-5 text-[#059669] dark:text-emerald-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#065F46] dark:text-emerald-200">
                    Background check verified across New England
                  </p>
                  <p className="text-xs text-[#065F46] dark:text-emerald-200/90 leading-relaxed">
                    Homeowners and rental hosts now see{' '}
                    <strong className="font-semibold">Background check verified</strong> on your
                    profile and every job application you send.
                  </p>
                </div>
              </div>

              <div className="divide-y divide-line-soft border border-line rounded-xl text-xs">
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-ink-muted">Badge status</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#059669] dark:text-emerald-400">
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Active &amp; visible to hosts
                  </span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-ink-muted">Verified solo cleaner</span>
                  <span className="font-semibold text-ink">
                    {record?.legalName || cleanerName}
                  </span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-ink-muted">Coverage</span>
                  <span className="text-ink text-right">
                    {shortCounty} &amp; Multi-State Registry
                  </span>
                </div>
                {record?.referenceId && (
                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-ink-muted">Verification ref</span>
                    <span className="font-mono tabular-nums font-medium text-ink">
                      {record.referenceId}
                    </span>
                  </div>
                )}
                {record?.verifiedAt && (
                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-ink-muted">Verified date</span>
                    <span className="font-mono tabular-nums text-ink">
                      {formatReadableDate(record.verifiedAt)}
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-3">
                {!confirmRemove ? (
                  <button
                    type="button"
                    onClick={() => setConfirmRemove(true)}
                    className="text-xs font-medium text-ink-muted hover:text-[#DC2626] dark:hover:text-red-400 transition-colors cursor-pointer"
                  >
                    Remove badge from profile
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#DC2626] dark:text-red-400 font-medium">
                      Hide verified badge?
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleRemoveBadge}
                      className="px-3 py-1 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
                    >
                      {saving ? 'Removing...' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRemove(false)}
                      className="px-2.5 py-1 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
