import { Check, ChevronRight, X } from 'lucide-react';

export interface SetupStripStep {
  id: string;
  /** One or two words, shown in the strip. */
  label: string;
  done: boolean;
  /** Shown instead of "done" while something is waiting on LINX (an ID in review). */
  waiting?: boolean;
  /** One short line for the current step. */
  hint: string;
  /** Button text for the current step. */
  actionLabel: string;
  action: () => void;
}

interface SetupStripProps {
  steps: SetupStripStep[];
  onDismiss?: () => void;
}

/**
 * A thin row of setup steps that sits at the top of the workspace until every step
 * is done. Only the current step gets a hint and a button, so it never takes over.
 */
export function SetupStrip({ steps, onDismiss }: SetupStripProps) {
  const current = steps.find((s) => !s.done && !s.waiting) ?? steps.find((s) => !s.done);
  if (!current) return null;
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <section
      aria-label={`Setup, ${doneCount} of ${steps.length} done`}
      className="glass-panel rounded-2xl px-4 py-3 flex flex-col md:flex-row md:items-center gap-3"
    >
      <ol className="flex items-center gap-1 overflow-x-auto shrink-0" role="list">
        {steps.map((step, i) => {
          const isCurrent = step.id === current.id;
          return (
            <li key={step.id} className="flex items-center gap-1 shrink-0">
              {i > 0 && <span aria-hidden="true" className="w-3 h-px bg-line-strong" />}
              <span
                aria-current={isCurrent ? 'step' : undefined}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${
                  step.done
                    ? 'text-success bg-success-soft'
                    : isCurrent
                      ? 'text-cta-ink bg-cta'
                      : step.waiting
                        ? 'text-warning bg-warning-soft'
                        : 'text-ink-muted bg-surface-muted'
                }`}
              >
                {step.done && <Check className="w-3 h-3" aria-hidden="true" />}
                {step.label}
                {step.waiting && !step.done && <span className="font-normal">· in review</span>}
                <span className="sr-only">{step.done ? ', done' : isCurrent ? ', next' : ''}</span>
              </span>
            </li>
          );
        })}
      </ol>

      <div className="flex items-center gap-3 min-w-0 flex-1">
        <p className="text-sm text-ink-secondary min-w-0 flex-1">{current.hint}</p>
        <button
          type="button"
          onClick={current.action}
          className="shrink-0 inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-surface-solid border border-accent-line text-accent text-xs font-semibold hover:bg-accent-soft transition-colors cursor-pointer"
        >
          {current.actionLabel}
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Hide setup steps"
            className="shrink-0 p-1.5 rounded-full text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
