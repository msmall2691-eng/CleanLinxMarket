import React, { useState } from 'react';
import { CheckCircle2, Heart } from 'lucide-react';
import { FIELD_LIMITS, type ActiveView, type Job } from '../types/linx';

export const TIP_PRESET_AMOUNTS = [10, 20, 35] as const;

interface PostJobTipPanelProps {
  job: Job;
  activeView: ActiveView;
  isHost: boolean;
  isAssignedCleaner: boolean;
  submitting: boolean;
  onSendTip: (amount: number, note: string) => Promise<void>;
}

export function PostJobTipPanel({
  job,
  activeView,
  isHost,
  isAssignedCleaner,
  submitting,
  onSendTip,
}: PostJobTipPanelProps) {
  const existingTip = Number(job.tipAmount || 0);
  const hasTip = existingTip > 0;

  const [mode, setMode] = useState<'preset' | 'custom'>('preset');
  const [presetAmount, setPresetAmount] = useState<number>(20);
  const [customInput, setCustomInput] = useState<string>('25');
  const [tipNote, setTipNote] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  const resolvedTip =
    mode === 'preset'
      ? presetAmount
      : Math.round((Number(customInput) || 0) * 100) / 100;

  const cleanerLabel = job.assignedCleanerName || 'your solo cleaner';

  if (hasTip) {
    if (!isHost && !isAssignedCleaner) return null;
    const viewingAsCleaner = activeView === 'cleaner' && isAssignedCleaner;
    return (
      <div className="bg-emerald-500/10 backdrop-blur-sm border border-emerald-500/30 rounded-2xl p-4 space-y-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <CheckCircle2
              className="w-4 h-4 text-[#059669] dark:text-emerald-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ink">
                {viewingAsCleaner
                  ? `Direct tip received from ${job.hostName}`
                  : `Direct tip sent to ${cleanerLabel}`}
              </p>
              <p className="text-[11px] text-ink-muted mt-0.5">
                100% pass-through · $0 Linx fee
                {job.tippedAt ? ` · ${job.tippedAt}` : ''}
              </p>
            </div>
          </div>
          <span className="font-mono tabular-nums text-base font-bold text-[#059669] dark:text-emerald-400 shrink-0">
            +${existingTip.toFixed(2)}
          </span>
        </div>
        {job.tipNote && (
          <p className="text-xs text-ink-secondary italic pl-6.5 pt-0.5">
            &ldquo;{job.tipNote}&rdquo;
          </p>
        )}
      </div>
    );
  }

  // Only host can send a standalone tip once the job is paid (for completed jobs, tipping is inline in Pay & Release)
  const canHostSendStandaloneTip =
    activeView === 'host' &&
    isHost &&
    job.status === 'paid' &&
    Boolean(job.assignedCleanerId) &&
    !job.isPreviewOnly;

  if (!canHostSendStandaloneTip) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (
      !Number.isFinite(resolvedTip) ||
      resolvedTip < FIELD_LIMITS.tipMin ||
      resolvedTip > FIELD_LIMITS.tipMax
    ) {
      setFormError(
        `Enter a tip between $${FIELD_LIMITS.tipMin} and $${FIELD_LIMITS.tipMax}.`
      );
      return;
    }
    await onSendTip(resolvedTip, tipNote);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2 min-w-0">
          <Heart className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">
              Send a direct tip to {cleanerLabel}
            </p>
            <p className="text-[11px] text-ink-muted mt-0.5">
              Optional · 100% pass-through ($0 Linx fee)
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Tip amount options">
        {TIP_PRESET_AMOUNTS.map((amt) => {
          const active = mode === 'preset' && presetAmount === amt;
          return (
            <button
              key={amt}
              type="button"
              onClick={() => {
                setMode('preset');
                setPresetAmount(amt);
                setFormError(null);
              }}
              className={`py-2 text-xs font-mono tabular-nums font-semibold rounded-xl border transition-all cursor-pointer ${
                active
                  ? 'bg-cta text-cta-ink border-cta shadow-[0_0_16px_-4px_var(--linx-accent-line)]'
                  : 'bg-surface-solid text-ink border-line hover:border-accent-line'
              }`}
            >
              ${amt}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            setMode('custom');
            setFormError(null);
          }}
          className={`py-2 text-xs font-semibold rounded-xl border transition-all cursor-pointer ${
            mode === 'custom'
              ? 'bg-cta text-cta-ink border-cta shadow-[0_0_16px_-4px_var(--linx-accent-line)]'
              : 'bg-surface-solid text-ink border-line hover:border-accent-line'
          }`}
        >
          Custom
        </button>
      </div>

      {mode === 'custom' && (
        <div>
          <label className="block text-[11px] font-medium text-ink-muted mb-1">
            Custom tip amount (${FIELD_LIMITS.tipMin}–${FIELD_LIMITS.tipMax})
          </label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-ink-muted pointer-events-none">
              $
            </span>
            <input
              type="number"
              min={FIELD_LIMITS.tipMin}
              max={FIELD_LIMITS.tipMax}
              step="1"
              required
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              className="w-full pl-7 pr-3 py-2 text-sm font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
            />
          </div>
        </div>
      )}

      <div>
        <label className="block text-[11px] font-medium text-ink-muted mb-1">
          Appreciation note (optional)
        </label>
        <input
          type="text"
          maxLength={FIELD_LIMITS.tipNote}
          value={tipNote}
          onChange={(e) => setTipNote(e.target.value)}
          placeholder="Thank you for leaving every room spotless!"
          className="w-full px-3 py-2 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink"
        />
      </div>

      {formError && (
        <p className="text-xs text-[#DC2626] dark:text-red-400 font-medium">{formError}</p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <span className="text-[11px] text-ink-muted">
          100% goes to {cleanerLabel}
        </span>
        <button
          type="submit"
          disabled={submitting || resolvedTip < FIELD_LIMITS.tipMin}
          className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
        >
          {submitting
            ? 'Sending tip...'
            : `Send $${Number.isFinite(resolvedTip) ? resolvedTip.toFixed(2).replace(/\.00$/, '') : '0'} Direct Tip`}
        </button>
      </div>
    </form>
  );
}
