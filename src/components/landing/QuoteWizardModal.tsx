import { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import { FIELD_LIMITS, type CleanType } from '../../types/linx';
import {
  calculateInstantQuote,
  FREQUENCY_LABELS,
  type CleanFrequency,
} from '../../lib/turnoverPricing';
import { CommittedTownInput } from '../TownInput';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import type { WorkspacePersona } from '../WorkspaceShell';

interface QuoteWizardModalProps {
  initialPersona?: WorkspacePersona;
  initialTown?: string;
  isSignedIn: boolean;
  onClose: () => void;
  onComplete: (persona: WorkspacePersona) => void;
}

const STEPS = [
  { num: 1, label: 'Path & scope' },
  { num: 2, label: 'Property details' },
  { num: 3, label: 'Your estimate' },
] as const;

const CLEAN_OPTIONS: Array<{ id: CleanType; title: string; detail: string }> = [
  { id: 'standard', title: 'Standard clean', detail: 'Routine upkeep for kitchens, baths, floors, and dusting.' },
  { id: 'deep', title: 'Deep clean', detail: 'Adds baseboards, sills, cabinet fronts, and descaling.' },
  { id: 'turnover', title: 'Rental turnover', detail: 'Guest-ready reset with linens, restock check, and photos.' },
  { id: 'move_out', title: 'Move-out clean', detail: 'Full empty-home reset prepared for handover.' },
];

const sqftForBeds = (beds: number) => 650 + beds * 400;

export function QuoteWizardModal({
  initialPersona = 'residential',
  initialTown = '',
  isSignedIn,
  onClose,
  onComplete,
}: QuoteWizardModalProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onClose);
  const prefersReduced = useReducedMotion();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [persona, setPersona] = useState<WorkspacePersona>(initialPersona);
  const [cleanType, setCleanType] = useState<CleanType>(
    initialPersona === 'str_host' ? 'turnover' : 'standard'
  );
  const [beds, setBeds] = useState(2);
  const [baths, setBaths] = useState(2);
  const [frequency, setFrequency] = useState<CleanFrequency>(
    initialPersona === 'str_host' ? 'one_time' : 'biweekly'
  );
  const [town, setTown] = useState(initialTown);
  const [petsOrLinens, setPetsOrLinens] = useState(false);
  const [sameDayFlip, setSameDayFlip] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const isCleaner = persona === 'cleaner';

  const quote = useMemo(
    () =>
      calculateInstantQuote({
        beds,
        baths,
        sqft: sqftForBeds(beds),
        cleanType,
        frequency: cleanType === 'standard' ? frequency : 'one_time',
        petsOrLinens,
        sameDayFlip: cleanType === 'turnover' ? sameDayFlip : false,
      }),
    [beds, baths, cleanType, frequency, petsOrLinens, sameDayFlip]
  );

  const handleSelectPersona = (next: WorkspacePersona) => {
    setPersona(next);
    if (next === 'str_host') setCleanType('turnover');
    else if (next === 'residential' && cleanType === 'turnover') setCleanType('standard');
  };

  const handleContinueAction = () => {
    setConfirmed(true);
    window.setTimeout(
      () => {
        onComplete(persona);
        onClose();
      },
      prefersReduced ? 120 : 650
    );
  };

  const progressPct = confirmed ? 100 : (step / STEPS.length) * 100;

  return (
    <div
      className="fixed inset-0 z-50 linx-scrim flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quote-wizard-title"
        className="glass-modal w-full max-w-[600px] rounded-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Top bar + thin animated progress indicator */}
        <div className="px-6 pt-5 pb-4 border-b border-line-soft space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2
                id="quote-wizard-title"
                className="font-display text-xl font-bold tracking-tight text-ink"
              >
                {confirmed
                  ? 'Estimate ready'
                  : isCleaner
                    ? 'Estimate your take-home'
                    : 'Get an instant clean estimate'}
              </h2>
              <p className="mt-1 text-xs text-ink-muted">
                Step {step} of {STEPS.length} · {STEPS[step - 1].label}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close quote wizard"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface-subtle transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div
            className="h-1 w-full rounded-full bg-surface-muted overflow-hidden"
            role="progressbar"
            aria-valuenow={Math.round(progressPct)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <motion.div
              className="h-full bg-accent origin-left"
              initial={false}
              animate={{ scaleX: progressPct / 100 }}
              transition={{ duration: prefersReduced ? 0 : 0.35, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto px-6 py-6 flex-1">
          <AnimatePresence mode="wait" initial={false}>
            {confirmed ? (
              <motion.div
                key="confirmed"
                initial={prefersReduced ? false : { opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                className="py-10 text-center space-y-3"
              >
                <motion.div
                  initial={prefersReduced ? false : { scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 22 }}
                  className="mx-auto w-14 h-14 rounded-full bg-success-soft border border-success-line flex items-center justify-center text-success"
                >
                  <Check className="w-7 h-7" aria-hidden="true" />
                </motion.div>
                <p className="font-display text-lg font-bold text-ink">
                  {isSignedIn ? 'Opening your workspace' : 'Taking you to account setup'}
                </p>
                <p className="text-sm text-ink-secondary">
                  {isCleaner
                    ? `Estimated take-home: $${Math.round(quote.cleanerNetUsd)} per ${cleanType.replace('_', '-')} clean`
                    : `Suggested price: $${quote.recommendedUsd} (${quote.estimatedLabel})`}
                </p>
              </motion.div>
            ) : step === 1 ? (
              <motion.div
                key="step-1"
                initial={prefersReduced ? false : { opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, x: -16 }}
                transition={{ duration: prefersReduced ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-6"
              >
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-ink-muted">Who is this quote for?</p>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-surface-muted" role="group" aria-label="Select your role">
                    {([
                      ['residential', 'Homeowner'],
                      ['str_host', 'Rental host'],
                      ['cleaner', 'Cleaner'],
                    ] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={persona === id}
                        onClick={() => handleSelectPersona(id)}
                        className={`min-h-10 px-2 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          persona === id
                            ? 'bg-surface-solid text-ink shadow-2xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-ink-muted">Select clean type</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {CLEAN_OPTIONS.map((opt) => {
                      const active = cleanType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setCleanType(opt.id)}
                          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                            active
                              ? 'border-accent bg-accent-soft'
                              : 'border-line bg-surface-subtle hover:border-line-strong'
                          }`}
                        >
                          <span className="block text-sm font-semibold text-ink">{opt.title}</span>
                          <span className="mt-1 block text-xs leading-relaxed text-ink-secondary">
                            {opt.detail}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            ) : step === 2 ? (
              <motion.div
                key="step-2"
                initial={prefersReduced ? false : { opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, x: -16 }}
                transition={{ duration: prefersReduced ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <CounterRow
                    label="Bedrooms"
                    value={beds}
                    onDec={() => setBeds((n) => Math.max(1, n - 1))}
                    onInc={() => setBeds((n) => Math.min(8, n + 1))}
                    disableDec={beds <= 1}
                    disableInc={beds >= 8}
                  />
                  <CounterRow
                    label="Bathrooms"
                    value={baths}
                    onDec={() => setBaths((n) => Math.max(1, n - 0.5))}
                    onInc={() => setBaths((n) => Math.min(6, n + 0.5))}
                    disableDec={baths <= 1}
                    disableInc={baths >= 6}
                  />
                </div>

                {cleanType === 'standard' && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-ink-muted">Frequency</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-lg bg-surface-muted">
                      {(['one_time', 'monthly', 'biweekly', 'weekly'] as CleanFrequency[]).map((f) => (
                        <button
                          key={f}
                          type="button"
                          aria-pressed={frequency === f}
                          onClick={() => setFrequency(f)}
                          className={`min-h-9 px-2 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            frequency === f
                              ? 'bg-surface-solid text-ink shadow-2xs'
                              : 'text-ink-muted hover:text-ink'
                          }`}
                        >
                          {f === 'one_time' ? 'One-time' : FREQUENCY_LABELS[f].split(' ')[0]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-ink-muted">
                    Town or city (optional)
                  </label>
                  <CommittedTownInput
                    value={town}
                    onCommit={setTown}
                    placeholder="e.g. Portland, ME"
                    aria-label="Town or city"
                  />
                </div>

                <div className="space-y-2.5 pt-1">
                  <p className="text-xs font-semibold text-ink-muted">Optional extras</p>
                  <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-line bg-surface-subtle cursor-pointer">
                    <div>
                      <span className="block text-sm font-medium text-ink">Pets or extra linens</span>
                      <span className="text-xs text-ink-muted">Adds $25 for pet hair or extra bed resets</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={petsOrLinens}
                      onChange={(e) => setPetsOrLinens(e.target.checked)}
                      className="w-4 h-4 accent-accent cursor-pointer shrink-0"
                    />
                  </label>
                  {cleanType === 'turnover' && (
                    <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-line bg-surface-subtle cursor-pointer">
                      <div>
                        <span className="block text-sm font-medium text-ink">Same-day guest flip</span>
                        <span className="text-xs text-ink-muted">Adds $25 priority window allowance</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={sameDayFlip}
                        onChange={(e) => setSameDayFlip(e.target.checked)}
                        className="w-4 h-4 accent-accent cursor-pointer shrink-0"
                      />
                    </label>
                  )}
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="step-3"
                initial={prefersReduced ? false : { opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, x: -16 }}
                transition={{ duration: prefersReduced ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-6"
              >
                <div className="rounded-xl border border-line bg-surface-subtle p-6 text-center space-y-2">
                  <p className="text-xs font-medium text-ink-muted">
                    {isCleaner
                      ? `Estimated take-home (${100 - FIELD_LIMITS.flatCleanerFeePct}% kept)`
                      : 'Suggested clean price'}
                  </p>
                  <p className="linx-kpi text-5xl font-bold text-ink tabular-nums">
                    ${isCleaner ? Math.round(quote.cleanerNetUsd) : quote.recommendedUsd}
                  </p>
                  <p className="text-xs text-ink-secondary tabular-nums">
                    {isCleaner
                      ? `About ${quote.estimatedLabel} · ~$${quote.estimatedHourlyNetUsd}/hr net · plus 100% of tips`
                      : `Typical range $${quote.rangeLowUsd}–$${quote.rangeHighUsd} · est. ${quote.estimatedLabel}`}
                  </p>
                </div>

                <dl className="divide-y divide-line-soft text-sm border-y border-line-soft">
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-ink-secondary">Scope</dt>
                    <dd className="font-medium text-ink capitalize">
                      {cleanType.replace('_', ' ')} · {beds} bed / {baths} bath
                    </dd>
                  </div>
                  {town && (
                    <div className="flex items-center justify-between py-3">
                      <dt className="text-ink-secondary">Location</dt>
                      <dd className="font-medium text-ink">{town}</dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-ink-secondary">
                      {isCleaner ? 'Platform fee' : persona === 'str_host' ? 'Host plan' : 'Booking fee'}
                    </dt>
                    <dd className="font-medium text-ink tabular-nums">
                      {isCleaner
                        ? `${FIELD_LIMITS.flatCleanerFeePct}% only when paid`
                        : persona === 'str_host'
                          ? `$${FIELD_LIMITS.strMonthlyFeePerProperty}/property/mo · $0 per booking`
                          : `$${FIELD_LIMITS.residentialPerJobFee} flat (or $${FIELD_LIMITS.residentialHomePassMonthly}/mo pass)`}
                    </dd>
                  </div>
                </dl>

                <p className="text-xs text-ink-muted leading-relaxed">
                  Exact final rates are set directly between hosts and independent cleaners. No card is charged until a cleaner is confirmed for your job.
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footer controls */}
        {!confirmed && (
          <div className="px-6 py-4 border-t border-line-soft flex items-center justify-between gap-3 bg-surface-subtle/50">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1.5 min-h-10 px-4 py-2 text-sm font-medium text-ink-secondary hover:text-ink transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                Back
              </button>
            ) : (
              <span className="text-xs text-ink-muted">No sign-up required to preview</span>
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="inline-flex items-center gap-2 min-h-10 px-5 py-2 rounded-lg bg-cta hover:bg-cta-hover text-cta-ink text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                Continue
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleContinueAction}
                className="inline-flex items-center gap-2 min-h-10 px-5 py-2 rounded-lg bg-cta hover:bg-cta-hover text-cta-ink text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                {isCleaner
                  ? isSignedIn
                    ? 'Browse open jobs'
                    : 'Start earning'
                  : isSignedIn
                    ? 'Post this clean'
                    : 'Book with LINX'}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function CounterRow({
  label,
  value,
  onDec,
  onInc,
  disableDec,
  disableInc,
}: {
  label: string;
  value: number;
  onDec: () => void;
  onInc: () => void;
  disableDec: boolean;
  disableInc: boolean;
}) {
  const btn =
    'w-9 h-9 rounded-lg border border-line bg-surface-solid text-ink flex items-center justify-center hover:bg-surface-subtle disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer';
  return (
    <div className="flex items-center justify-between gap-2 p-3.5 rounded-xl border border-line bg-surface-subtle">
      <span className="text-sm font-medium text-ink">{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onDec} disabled={disableDec} aria-label={`Fewer ${label.toLowerCase()}`} className={btn}>
          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <span className="w-7 text-center text-sm font-semibold text-ink tabular-nums" aria-live="polite">
          {value}
        </span>
        <button type="button" onClick={onInc} disabled={disableInc} aria-label={`More ${label.toLowerCase()}`} className={btn}>
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
