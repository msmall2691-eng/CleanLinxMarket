import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Eye,
  FileCheck2,
  FileText,
  Lock,
  Paperclip,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import type { CleanerProfile, CleanerInsuranceRecord } from '../types/linx';

interface InsuranceBondingModalProps {
  isOpen: boolean;
  onClose: () => void;
  cleanerName: string;
  cleanerUid?: string;
  isOwnerCleaner: boolean;
  profile?: Partial<CleanerProfile> | null;
  onSaveInsurance?: (patch: {
    insuranceStatus: 'none' | 'pending';
    insuranceCarrier: string;
    insurancePolicyNumber: string;
    insuranceCoverageLimit: string;
    insuranceBonded: boolean;
    insuranceBondAmount: string;
    insuranceExpiresAt: string;
    insuranceCertificateUrl: string;
    insuranceVerifiedAt: '';
  }) => Promise<void>;
}

function getStorageKey(uid: string): string {
  return `linx_insurance_record_${uid || 'sandbox'}`;
}

export function loadInsuranceRecord(uid: string): CleanerInsuranceRecord | null {
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return null;
    return JSON.parse(raw) as CleanerInsuranceRecord;
  } catch {
    return null;
  }
}

export function saveInsuranceRecord(uid: string, record: CleanerInsuranceRecord): void {
  try {
    window.localStorage.setItem(getStorageKey(uid), JSON.stringify(record));
  } catch {
    // ignore quota error
  }
}

export function clearInsuranceRecord(uid: string): void {
  try {
    window.localStorage.removeItem(getStorageKey(uid));
  } catch {
    // ignore
  }
}

export function InsuranceBondingModal({
  isOpen,
  onClose,
  cleanerName,
  cleanerUid = 'sandbox',
  isOwnerCleaner,
  profile,
  onSaveInsurance,
}: InsuranceBondingModalProps) {
  const currentStatus = profile?.insuranceStatus || 'none';
  const isVerified = currentStatus === 'verified';
  const isPending = currentStatus === 'pending';

  const [viewMode, setViewMode] = useState<'view' | 'upload'>(
    isOwnerCleaner && currentStatus === 'none' ? 'upload' : 'view'
  );

  // Form State (never pre-fill fabricated policy numbers or synthetic certificates)
  const [carrier, setCarrier] = useState(profile?.insuranceCarrier || '');
  const [policyNumber, setPolicyNumber] = useState(profile?.insurancePolicyNumber || '');
  const [coverageLimit, setCoverageLimit] = useState(profile?.insuranceCoverageLimit || '');
  const [isBonded, setIsBonded] = useState<boolean>(Boolean(profile?.insuranceBonded));
  const [bondAmount, setBondAmount] = useState(profile?.insuranceBondAmount || '');
  const [expiresAt, setExpiresAt] = useState(profile?.insuranceExpiresAt || '');
  const [certificateUrl, setCertificateUrl] = useState(profile?.insuranceCertificateUrl || '');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showFullCertificate, setShowFullCertificate] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    setCarrier(profile?.insuranceCarrier || '');
    setPolicyNumber(profile?.insurancePolicyNumber || '');
    setCoverageLimit(profile?.insuranceCoverageLimit || '');
    setIsBonded(Boolean(profile?.insuranceBonded));
    setBondAmount(profile?.insuranceBondAmount || '');
    setExpiresAt(profile?.insuranceExpiresAt || '');
    setCertificateUrl(profile?.insuranceCertificateUrl || '');
    setUploadedFileName(null);
    setConfirmRemove(false);

    setViewMode(isOwnerCleaner && currentStatus === 'none' ? 'upload' : 'view');
    setNotice(null);
    setErrorMsg(null);
    setShowFullCertificate(false);
  }, [isOpen, profile, isOwnerCleaner, currentStatus]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, saving]);

  if (!isOpen) return null;

  const hasUploadedCertificate = Boolean(
    certificateUrl && !certificateUrl.startsWith('data:image/svg+xml')
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 200 * 1024) {
      setErrorMsg('Please upload a compressed image or certificate under 200 KB.');
      return;
    }

    setErrorMsg(null);
    setUploadedFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCertificateUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitPolicyForReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNotice(null);

    if (!carrier.trim() || !policyNumber.trim() || !coverageLimit.trim()) {
      setErrorMsg('Please enter your insurance carrier, policy number, and coverage limit.');
      return;
    }

    setSaving(true);

    const patch = {
      insuranceStatus: 'pending' as const,
      insuranceCarrier: carrier.trim(),
      insurancePolicyNumber: policyNumber.trim(),
      insuranceCoverageLimit: coverageLimit.trim(),
      insuranceBonded: isBonded,
      insuranceBondAmount: isBonded ? bondAmount.trim() : '',
      insuranceExpiresAt: expiresAt,
      insuranceCertificateUrl: hasUploadedCertificate ? certificateUrl : '',
      insuranceVerifiedAt: '' as const,
    };

    try {
      if (onSaveInsurance) {
        await onSaveInsurance(patch);
      }
      saveInsuranceRecord(cleanerUid, {
        status: 'pending',
        carrier: patch.insuranceCarrier,
        policyNumber: patch.insurancePolicyNumber,
        coverageLimit: patch.insuranceCoverageLimit,
        isBonded: patch.insuranceBonded,
        bondAmount: patch.insuranceBondAmount,
        expiresAt: patch.insuranceExpiresAt,
        certificateUrl: patch.insuranceCertificateUrl,
        verifiedAt: '',
      });

      setNotice(
        'Policy details submitted for review. Your profile will display "Insurance Pending Review" until an external verification audit confirms coverage.'
      );
      window.setTimeout(() => {
        setViewMode('view');
      }, 900);
    } catch (err) {
      console.error(err);
      setErrorMsg('Could not save insurance details. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRemove = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      if (onSaveInsurance) {
        await onSaveInsurance({
          insuranceStatus: 'none',
          insuranceCarrier: '',
          insurancePolicyNumber: '',
          insuranceCoverageLimit: '',
          insuranceBonded: false,
          insuranceBondAmount: '',
          insuranceExpiresAt: '',
          insuranceCertificateUrl: '',
          insuranceVerifiedAt: '',
        });
      }
      clearInsuranceRecord(cleanerUid);
      setConfirmRemove(false);
      setNotice('Insurance details removed from your profile.');
      window.setTimeout(() => {
        onClose();
      }, 700);
    } catch (err) {
      console.error(err);
      setErrorMsg('Could not remove insurance details. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="insurance-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl bg-surface-solid border border-line-strong rounded-3xl shadow-2xl overflow-hidden my-6 transition-all"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Ribbon */}
        <div className="px-6 py-5 border-b border-line bg-glass backdrop-blur-xl flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span
                className={`p-1.5 rounded-xl border ${
                  isVerified
                    ? 'bg-[#059669]/10 text-[#059669] dark:text-emerald-400 border-[#059669]/30'
                    : isPending
                      ? 'bg-[#EA580C]/10 text-[#EA580C] dark:text-[#FB923C] border-[#EA580C]/30'
                      : 'bg-surface-muted text-ink-muted border-line'
                }`}
              >
                {isVerified ? (
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                ) : isPending ? (
                  <Clock className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                )}
              </span>
              <span
                className={`text-[11px] font-mono font-semibold uppercase tracking-wider ${
                  isVerified
                    ? 'text-[#059669] dark:text-emerald-400'
                    : isPending
                      ? 'text-[#EA580C] dark:text-[#FB923C]'
                      : 'text-ink-muted'
                }`}
              >
                {isVerified
                  ? 'Verified Liability Insurance'
                  : isPending
                    ? 'Insurance Submitted — Pending Review'
                    : 'Liability Insurance & Bonding'}
              </span>
            </div>
            <h2 id="insurance-modal-title" className="font-display text-xl font-bold text-ink">
              {isOwnerCleaner
                ? 'Liability Insurance & Bonding'
                : `Insurance Status · ${cleanerName}`}
            </h2>
            <p className="text-xs text-ink-muted">
              {isOwnerCleaner
                ? 'Submit your real policy details and Certificate of Insurance (COI). Coverage is never marked verified until audited.'
                : 'Honest insurance status reported for this independent cleaner.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab switch for Owner Cleaners */}
        {isOwnerCleaner && (
          <div className="px-6 pt-3 flex items-center justify-between border-b border-line-soft">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setViewMode('view')}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                  viewMode === 'view'
                    ? 'border-accent text-accent'
                    : 'border-transparent text-ink-muted hover:text-ink'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Customer View</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('upload')}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                  viewMode === 'upload'
                    ? 'border-accent text-accent'
                    : 'border-transparent text-ink-muted hover:text-ink'
                }`}
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Submit &amp; Manage Policy</span>
              </button>
            </div>

            <span className="text-[11px] font-mono text-ink-muted hidden sm:inline">
              Status: <strong className="text-ink">{currentStatus.toUpperCase()}</strong>
            </span>
          </div>
        )}

        {/* Body Container */}
        <div className="p-6 max-h-[calc(85vh-180px)] overflow-y-auto space-y-6">
          {notice && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <Check className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-[#FEF2F2] dark:bg-red-950/45 border border-[#FECACA] dark:border-red-800/60 rounded-xl text-xs font-semibold text-[#DC2626] dark:text-red-400">
              {errorMsg}
            </div>
          )}

          {/* VIEW MODE: Honest Customer Status View */}
          {viewMode === 'view' && (
            <div className="space-y-6">
              {currentStatus === 'none' ? (
                <div className="bg-surface-subtle border border-line rounded-2xl p-5 space-y-2 text-center">
                  <ShieldAlert className="w-7 h-7 text-ink-muted mx-auto" aria-hidden="true" />
                  <p className="text-sm font-semibold text-ink">No insurance policy on file</p>
                  <p className="text-xs text-ink-secondary max-w-md mx-auto">
                    This cleaner has not submitted a Certificate of Insurance (COI) on Linx yet.
                  </p>
                </div>
              ) : (
                <>
                  {/* Coverage Card */}
                  <div
                    className={`bg-glass backdrop-blur-xl rounded-2xl p-5 space-y-4 shadow-sm border ${
                      isVerified
                        ? 'border-emerald-500/40'
                        : 'border-[#FED7AA] dark:border-orange-800/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <span
                          className={`text-[10px] font-mono uppercase tracking-wider font-bold ${
                            isVerified
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-[#EA580C] dark:text-[#FB923C]'
                          }`}
                        >
                          {isVerified
                            ? 'Verified Policy On File'
                            : 'Cleaner-Submitted Details · Pending Review'}
                        </span>
                        <h3 className="font-display text-lg font-bold text-ink mt-0.5">
                          {carrier || 'Carrier not listed'}
                        </h3>
                      </div>

                      {isVerified ? (
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-xs font-semibold">
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            {isBonded ? 'Verified Insured & Bonded' : 'Verified Insured'}
                          </span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#FFF7ED] dark:bg-orange-950/50 text-[#C2410C] dark:text-[#FB923C] border border-[#FED7AA] dark:border-orange-800/60 text-xs font-semibold">
                          <Clock className="w-4 h-4" />
                          <span>Pending Verification</span>
                        </div>
                      )}
                    </div>

                    {!isVerified && (
                      <p className="text-xs text-[#9A3412] dark:text-orange-200/85 bg-[#FFF7ED] dark:bg-orange-950/40 border border-[#FED7AA] dark:border-orange-800/60 rounded-xl px-3.5 py-2.5 leading-relaxed">
                        These policy details were submitted by the cleaner and have not yet been
                        independently verified by a third-party insurance verification service.
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-line-soft">
                      <div>
                        <p className="text-[11px] text-ink-muted">General Liability</p>
                        <p className="text-sm font-semibold text-ink font-mono tabular-nums mt-0.5">
                          {coverageLimit || 'Not specified'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-ink-muted">Surety Bond</p>
                        <p className="text-sm font-semibold text-ink font-mono tabular-nums mt-0.5">
                          {isBonded ? bondAmount || 'Reported bonded' : 'None on file'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-ink-muted">Reported Expiration</p>
                        <p className="text-sm font-semibold text-ink font-mono tabular-nums mt-0.5">
                          {expiresAt || 'Not listed'}
                        </p>
                      </div>
                    </div>

                    {isOwnerCleaner ? (
                      <div className="flex items-center justify-between pt-1 text-xs text-ink-muted">
                        <span className="font-mono">
                          Policy #: {policyNumber || 'Not provided'}
                        </span>
                        {hasUploadedCertificate && (
                          <button
                            type="button"
                            onClick={() => setShowFullCertificate(true)}
                            className="inline-flex items-center gap-1 font-semibold text-accent hover:underline cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>View Uploaded COI</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between pt-1 text-xs text-ink-muted">
                        <span className="font-mono">
                          Policy # &amp; COI document kept private to cleaner
                        </span>
                      </div>
                    )}
                  </div>

                  {/* General Educational Info */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      What Liability Insurance &amp; Bonding Typically Cover
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 bg-surface border border-line rounded-xl text-xs space-y-1">
                        <div className="flex items-center gap-2 font-semibold text-ink">
                          <ShieldCheck className="w-4 h-4 text-accent" />
                          <span>Accidental Property Damage</span>
                        </div>
                        <p className="text-ink-secondary text-[11px] leading-relaxed">
                          Commercial general liability policies generally cover accidental damage
                          to surfaces, fixtures, or flooring up to the carrier&apos;s policy limits.
                        </p>
                      </div>

                      <div className="p-3.5 bg-surface border border-line rounded-xl text-xs space-y-1">
                        <div className="flex items-center gap-2 font-semibold text-ink">
                          <Lock className="w-4 h-4 text-accent" />
                          <span>Surety Bonding</span>
                        </div>
                        <p className="text-ink-secondary text-[11px] leading-relaxed">
                          Janitorial surety bonds are issued by third-party bonding agencies subject
                          to the bond&apos;s terms and active coverage dates.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Uploaded COI Snapshot (ONLY when a real uploaded file exists) */}
                  {hasUploadedCertificate && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-ink">
                          Uploaded Certificate of Insurance (COI)
                        </span>
                        <span className="text-[11px] text-ink-muted">
                          {isVerified ? 'Verified Copy' : 'Cleaner Upload · Pending Review'}
                        </span>
                      </div>
                      <div
                        onClick={() => setShowFullCertificate(true)}
                        className="relative group border border-line-strong rounded-2xl overflow-hidden bg-slate-900 cursor-pointer shadow-md max-h-56"
                      >
                        <img
                          src={certificateUrl}
                          alt="Uploaded Certificate of Insurance"
                          className="w-full object-cover object-top opacity-90 group-hover:opacity-100 transition-opacity"
                        />
                        <div className="absolute inset-0 bg-ink/40 group-hover:bg-ink/20 flex items-center justify-center transition-colors">
                          <span className="px-3.5 py-1.5 rounded-xl bg-surface-solid text-xs font-semibold text-ink shadow-md border border-line flex items-center gap-1.5">
                            <Eye className="w-3.5 h-3.5 text-accent" />
                            <span>Click to view full-size upload</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* UPLOAD / EDIT MODE: Cleaner Policy Submission */}
          {viewMode === 'upload' && isOwnerCleaner && (
            <form onSubmit={handleSubmitPolicyForReview} className="space-y-6">
              <div className="bg-[#FFF7ED] dark:bg-orange-950/40 border border-[#FED7AA] dark:border-orange-800/60 rounded-2xl p-4 text-xs text-[#9A3412] dark:text-orange-200 leading-relaxed">
                Submitting your policy marks it as{' '}
                <strong className="font-semibold">Pending Review</strong>. Linx does not
                auto-verify or generate placeholder certificates—verified status is only applied
                once third-party COI verification is connected and confirms active coverage.
              </div>

              {/* Upload Certificate Box */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-ink">
                  Certificate of Insurance (COI) Upload (Optional Image)
                </label>
                <div className="border-2 border-dashed border-line-strong hover:border-accent rounded-2xl p-6 text-center space-y-3 bg-surface-subtle transition-colors">
                  <UploadCloud className="w-8 h-8 text-accent mx-auto" />
                  <div>
                    <p className="text-xs font-semibold text-ink">
                      {uploadedFileName ||
                        (hasUploadedCertificate
                          ? 'Certificate image attached'
                          : 'Upload a photo or scan of your ACORD 25 Certificate')}
                    </p>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      JPG or PNG up to 200 KB. Never upload fake or placeholder documents.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover cursor-pointer shadow-xs">
                    <Paperclip className="w-3.5 h-3.5" />
                    <span>Choose Certificate Image</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Policy Details Form Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-ink">
                    Insurance Carrier / Broker *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value)}
                    placeholder="e.g. NEXT Insurance, Hiscox"
                    className="w-full px-3 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-ink">Policy Number *</label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={policyNumber}
                    onChange={(e) => setPolicyNumber(e.target.value)}
                    placeholder="Enter your actual policy number"
                    className="w-full px-3 py-2 text-sm font-mono bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-ink">
                    General Liability Coverage Limit *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={coverageLimit}
                    onChange={(e) => setCoverageLimit(e.target.value)}
                    placeholder="e.g. $1,000,000 / $2,000,000"
                    className="w-full px-3 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-ink">
                    Policy Expiration Date
                  </label>
                  <input
                    type="date"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>
              </div>

              {/* Bonding Option */}
              <div className="p-4 bg-surface-subtle border border-line rounded-2xl space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isBonded}
                    onChange={(e) => setIsBonded(e.target.checked)}
                    className="rounded border-line-strong text-accent focus:ring-accent"
                  />
                  <span className="text-xs font-semibold text-ink">
                    I also carry Janitorial / Surety Bonding
                  </span>
                </label>

                {isBonded && (
                  <div className="pt-2 border-t border-line-soft">
                    <label className="block text-[11px] text-ink-muted mb-1">
                      Bonding Amount / Description
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={bondAmount}
                      onChange={(e) => setBondAmount(e.target.value)}
                      placeholder="e.g. $25,000 Janitorial Surety Bond"
                      className="w-full px-3 py-1.5 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink"
                    />
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line">
                {currentStatus !== 'none' ? (
                  !confirmRemove ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setConfirmRemove(true)}
                      className="px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      Remove Insurance Details
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-red-600 dark:text-red-400">
                        Remove policy?
                      </span>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleConfirmRemove()}
                        className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemove(false)}
                        className="px-2 py-1 text-xs text-ink-secondary hover:text-ink cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={saving}
                    className="px-4 py-2 text-xs font-semibold text-ink bg-surface border border-line rounded-xl hover:bg-surface-muted transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover transition-colors shadow-sm disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                  >
                    {saving ? (
                      <>Submitting...</>
                    ) : (
                      <>
                        <Clock className="w-3.5 h-3.5" />
                        <span>Submit Policy for Review</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Full Certificate Lightbox Modal */}
      {showFullCertificate && hasUploadedCertificate && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-ink/80 backdrop-blur-lg"
          onClick={() => setShowFullCertificate(false)}
        >
          <div
            className="relative w-full max-w-3xl bg-surface-solid border border-line-strong rounded-3xl shadow-2xl overflow-hidden p-6 my-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-line">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-accent" />
                <h3 className="font-display text-base font-bold text-ink">
                  Uploaded Certificate of Insurance · {cleanerName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowFullCertificate(false)}
                className="p-1.5 text-ink-muted hover:text-ink rounded-lg hover:bg-surface-muted cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-4 max-h-[70vh] overflow-y-auto flex justify-center">
              <img
                src={certificateUrl}
                alt="Uploaded Certificate of Insurance"
                className="max-w-full rounded-xl shadow-lg border border-line"
              />
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-line text-xs">
              <span className="font-mono text-ink-muted">
                Policy #{policyNumber || 'Not provided'}
              </span>
              <button
                type="button"
                onClick={() => setShowFullCertificate(false)}
                className="px-4 py-1.5 text-xs font-semibold text-ink bg-surface border border-line rounded-lg hover:bg-surface-muted cursor-pointer"
              >
                Close Viewer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
