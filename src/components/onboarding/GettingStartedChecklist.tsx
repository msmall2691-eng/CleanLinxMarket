import { Briefcase, Check, ChevronRight, Home, PartyPopper, X } from 'lucide-react';
import { OnboardingProgress } from './OnboardingProgress';

interface ChecklistItem {
  id: string;
  label: string;
  /** One short line on what this step gets you. */
  hint?: string;
  done: boolean;
  action: () => void;
}

interface GettingStartedChecklistProps {
  persona: 'host' | 'cleaner';
  items: ChecklistItem[];
  /** 'page' is the full onboarding screen; 'card' sits at the top of the workspace. */
  variant?: 'page' | 'card';
  /** Card only: lets the user hide the checklist. */
  onDismiss?: () => void;
}

export function GettingStartedChecklist({
  persona,
  items,
  variant = 'page',
  onDismiss,
}: GettingStartedChecklistProps) {
  const isCard = variant === 'card';
  const doneCount = items.filter((i) => i.done).length;
  const allDone = items.length > 0 && doneCount === items.length;
  const nextItem = items.find((i) => !i.done);
  const PersonaIcon = persona === 'host' ? Home : Briefcase;

  const encouragement = allDone
    ? "You're all set. Nice work."
    : doneCount === 0
      ? persona === 'host'
        ? 'A few quick steps and your first clean is on the calendar.'
        : 'A few quick steps and you can start picking up local jobs.'
      : `Good start. ${items.length - doneCount} to go.`;

  return (
    <section
      aria-labelledby="linx-getting-started-title"
      className={
        isCard
          ? 'soft-card relative rounded-3xl border border-accent-line/60 p-5 sm:p-6 space-y-5'
          : 'max-w-lg mx-auto px-4 py-12 space-y-6'
      }
    >
      {!isCard && (
        <OnboardingProgress
          persona={persona}
          current={3}
          stepProgress={items.length ? doneCount / items.length : 0}
        />
      )}

      {isCard && onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Hide getting started steps"
          className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:text-ink rounded-full hover:bg-surface-muted transition-colors cursor-pointer"
        >
          <span>Hide</span>
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}

      <div className="flex items-start gap-4">
        <span className="w-12 h-12 rounded-2xl bg-accent-soft text-accent border border-accent-line/60 flex items-center justify-center shrink-0">
          {allDone ? (
            <PartyPopper className="w-6 h-6" aria-hidden="true" />
          ) : (
            <PersonaIcon className="w-6 h-6" aria-hidden="true" />
          )}
        </span>
        <div className="space-y-1">
          <h2
            id="linx-getting-started-title"
            className={`${isCard ? 'text-xl pr-16' : 'text-2xl'} font-semibold text-ink`}
          >
            {persona === 'host' ? 'Get your first clean booked' : 'Start getting jobs'}
          </h2>
          <p className="text-sm text-ink-secondary">{encouragement}</p>
          <p className="text-xs font-medium text-ink-muted" aria-live="polite">
            {doneCount} of {items.length} done
          </p>
        </div>
      </div>

      <ul className={isCard ? 'grid gap-3 md:grid-cols-3' : 'space-y-3'}>
        {items.map((item, i) => {
          const isNext = item.id === nextItem?.id;
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={item.action}
                disabled={item.done}
                className={`w-full h-full flex items-center gap-3 px-4 py-3.5 rounded-2xl border text-left transition ${
                  item.done
                    ? 'border-emerald-500/25 bg-emerald-500/[0.06] text-ink-secondary'
                    : isNext
                      ? 'soft-card soft-card-hover border-accent-line text-ink cursor-pointer'
                      : 'border-line bg-surface-solid/90 text-ink hover:border-accent-line cursor-pointer'
                }`}
              >
                <span
                  className={`flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold ${
                    item.done
                      ? 'bg-emerald-500 text-white'
                      : isNext
                        ? 'bg-accent text-white'
                        : 'border-2 border-line-strong text-ink-muted'
                  }`}
                >
                  {item.done ? <Check className="w-4 h-4" aria-hidden="true" /> : i + 1}
                </span>
                <span className="flex-1 min-w-0">
                  <span className={`block text-sm font-semibold ${item.done ? 'line-through' : ''}`}>
                    {item.label}
                  </span>
                  {item.hint && !item.done && (
                    <span className="block text-xs text-ink-muted mt-0.5 leading-snug">{item.hint}</span>
                  )}
                  {item.done && <span className="sr-only">(done)</span>}
                </span>
                {!item.done && (
                  <span
                    className={`flex items-center gap-1 text-xs font-semibold shrink-0 ${
                      isNext ? 'text-accent' : 'text-ink-muted'
                    }`}
                  >
                    {isNext && <span className="hidden sm:inline">Start</span>}
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
