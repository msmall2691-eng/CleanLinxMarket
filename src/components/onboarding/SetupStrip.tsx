import { ArrowRight, X } from 'lucide-react';

export interface SetupStripStep {
  id: string;
  label: string;
  done: boolean;
  waiting?: boolean;
  hint: string;
  actionLabel: string;
  action: () => void;
}

interface SetupStripProps {
  steps: SetupStripStep[];
  onDismiss?: () => void;
}

export function SetupStrip({ steps, onDismiss }: SetupStripProps) {
  const current = steps.find((s) => !s.done && !s.waiting) ?? steps.find((s) => !s.done);
  if (!current) return null;
  const doneCount = steps.filter((s) => s.done).length;
  return (
    <section
      aria-label={`Setup, ${doneCount} of ${steps.length} done`}
      className="relative grid gap-2 sm:gap-4 sm:grid-cols-[1fr_auto] items-center rounded-xl border border-line bg-surface px-4 py-3"
    >
      <div className="min-w-0 pr-7 sm:pr-0">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className="text-ink-secondary tabular-nums">Setup · {doneCount}/{steps.length}</span>
          <span className="inline-flex gap-1" aria-hidden="true">
            {steps.map((s) => (
              <span key={s.id} className={`h-1 w-4 rounded-full ${s.done ? 'bg-accent' : s.waiting ? 'bg-warning' : 'bg-line-strong'}`} />
            ))}
          </span>
          {steps.filter((s) => s.waiting && !s.done).map((s) => (
            <span key={s.id} className="text-warning">{s.label} in review</span>
          ))}
        </div>
        <p className="text-sm mt-1 text-ink">{current.hint}</p>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={current.action}
          className="inline-flex items-center gap-2 min-h-10 px-3 rounded-lg bg-surface-solid border border-line text-ink text-sm font-semibold hover:bg-accent-soft cursor-pointer"
        >
          {current.actionLabel}
          <ArrowRight className="size-4" aria-hidden="true" />
        </button>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Hide setup steps"
            className="absolute top-1 right-1 sm:static inline-flex items-center justify-center size-10 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
