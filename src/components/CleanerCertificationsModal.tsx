import React, { useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  Award,
  Check,
  CheckCircle2,
  Leaf,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import { type CleanerProfile } from '../types/linx';
import { SafeImage } from './SafeImage';

export interface CleanerCertificationsModalProps {
  cleaner: CleanerProfile;
  isOwner?: boolean;
  onSaveCertifications?: (patch: {
    ecoCertified: boolean;
    deepCertified: boolean;
    oshaCertified: boolean;
  }) => Promise<void>;
  onClose: () => void;
}

export function CleanerCertificationsModal({
  cleaner,
  isOwner = false,
  onSaveCertifications,
  onClose,
}: CleanerCertificationsModalProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onClose);
  const [eco, setEco] = useState<boolean>(Boolean(cleaner.ecoCertified));
  const [deep, setDeep] = useState<boolean>(Boolean(cleaner.deepCertified));
  const [osha, setOsha] = useState<boolean>(Boolean(cleaner.oshaCertified));

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSave = async () => {
    if (!onSaveCertifications) return;
    setSaving(true);
    setNotice(null);
    try {
      await onSaveCertifications({
        ecoCertified: eco,
        deepCertified: deep,
        oshaCertified: osha,
      });
      setNotice('Specialized training certifications successfully updated!');
    } catch (err: any) {
      setNotice(err?.message || 'Failed to update certifications.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Cleaner Specialized Training & Certifications"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl bg-surface-solid rounded-3xl overflow-hidden border border-line shadow-2xl flex flex-col my-auto max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-line flex items-center justify-between bg-surface-subtle">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <Award className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-ink">
                Specialized Training &amp; Specialties
              </h2>
              <p className="text-xs text-ink-muted">
                {cleaner.displayName} · Self-Reported Training Credentials
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-ink-muted hover:text-ink rounded-full hover:bg-surface-muted transition-colors cursor-pointer"
            aria-label="Close certifications modal"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-6 overflow-y-auto">
          {notice && (
            <div className="bg-emerald-500/15 border border-emerald-500/30 rounded-2xl px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
              {notice}
            </div>
          )}

          <p className="text-xs text-ink-secondary leading-relaxed">
            Cleaners can list specialized training areas to help customers understand their background. These selections are{' '}
            <strong className="font-semibold text-ink">self-reported</strong> and are not independently verified by Linx until third-party credential verification is connected.
          </p>

          <div className="space-y-4">
            {/* 1. Eco-Friendly Training */}
            <div className={`p-4 rounded-2xl border transition-all ${eco ? 'bg-emerald-500/8 border-emerald-500/30' : 'bg-surface-subtle border-line'}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Leaf className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                      <span>Eco-Friendly Cleaning Training</span>
                      {eco && (
                        <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/20 px-2 py-0.5 rounded-full">
                          Self-Reported
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                      Trained in Green Seal and EPA Safer Choice standards. Uses 100% plant-based, biodegradable, hypoallergenic, and pet-safe cleaning solutions without harsh chemical vapors.
                    </p>
                  </div>
                </div>

                {isOwner && (
                  <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
                    <input
                      type="checkbox"
                      checked={eco}
                      onChange={(e) => setEco(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-surface-muted peer-focus:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-line after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                  </label>
                )}
              </div>
            </div>

            {/* 2. Advanced Deep Clean & Turnover Master */}
            <div className={`p-4 rounded-2xl border transition-all ${deep ? 'bg-sky-500/8 border-sky-500/30' : 'bg-surface-subtle border-line'}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                      <span>Deep Clean &amp; Turnover Specialty</span>
                      {deep && (
                        <span className="text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-500/20 px-2 py-0.5 rounded-full">
                          Self-Reported
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                      Experience in detailed vacation rental flips, glass polishing, grout restoration, stainless steel care, and crisp linen presentation.
                    </p>
                  </div>
                </div>

                {isOwner && (
                  <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
                    <input
                      type="checkbox"
                      checked={deep}
                      onChange={(e) => setDeep(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-surface-muted peer-focus:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-line after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-sky-600"></div>
                  </label>
                )}
              </div>
            </div>

            {/* 3. OSHA Safety & Hazard Communication */}
            <div className={`p-4 rounded-2xl border transition-all ${osha ? 'bg-amber-500/8 border-amber-500/30' : 'bg-surface-subtle border-line'}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Shield className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                      <span>OSHA Safety &amp; Hazard Communication</span>
                      {osha && (
                        <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded-full">
                          Self-Reported
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                      Completed professional training in chemical safety data sheets (SDS), proper PPE utilization, electrical and ladder safety, and slip/preventative hazard management.
                    </p>
                  </div>
                </div>

                {isOwner && (
                  <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
                    <input
                      type="checkbox"
                      checked={osha}
                      onChange={(e) => setOsha(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-surface-muted peer-focus:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-line after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
                  </label>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-line bg-surface-subtle flex items-center justify-between">
          <p className="text-xs text-ink-muted">
            {isOwner
              ? 'Selections display honestly as self-reported training specialties.'
              : 'Training specialties are self-reported by the cleaner (not platform-verified).'}
          </p>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-ink bg-surface-solid border border-line rounded-xl hover:bg-surface-muted cursor-pointer"
            >
              {isOwner ? 'Done' : 'Close'}
            </button>

            {isOwner && onSaveCertifications && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="px-5 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover disabled:opacity-50 cursor-pointer shadow-sm"
              >
                {saving ? 'Saving...' : 'Save Specialties'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
