import { Check } from 'lucide-react';

interface OnboardingProgressProps {
  persona: 'host' | 'cleaner';
  /** 1 = create account, 2 = set up, 3 = first clean or first job */
  current: 1 | 2 | 3;
  /** Share of the current step that is done, from 0 to 1. */
  stepProgress?: number;
}

/**
 * A slim three-step progress bar for sign-up: account, setup, first booking.
 */
export function OnboardingProgress({ persona, current, stepProgress = 0 }: OnboardingProgressProps) {
  const steps = [
    'Create account',
    persona === 'cleaner' ? 'Set up profile' : 'Set up property',
    persona === 'cleaner' ? 'First job' : 'First clean',
  ];
  const clamped = Math.max(0, Math.min(1, stepProgress));
  const percent = Math.round(((current - 1 + clamped) / steps.length) * 100);

  return (
    <nav aria-label="Sign-up progress" className="space-y-3">
      <div
        className="h-1.5 rounded-full bg-surface-muted overflow-hidden"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={`Step ${current} of ${steps.length}`}
      >
        <div
          className="progress-fill h-full rounded-full bg-accent"
          style={{ width: `${Math.max(percent, 6)}%` }}
        />
      </div>
      <ol className="grid grid-cols-3 gap-2 text-xs font-medium">
        {steps.map((label, i) => {
          const stepNumber = i + 1;
          const done = stepNumber < current;
          const active = stepNumber === current;
          return (
            <li
              key={label}
              aria-current={active ? 'step' : undefined}
              className={`flex items-center gap-1.5 ${
                i === 1 ? 'justify-center' : i === 2 ? 'justify-end' : ''
              } ${active ? 'text-ink' : done ? 'text-accent' : 'text-ink-muted'}`}
            >
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-xs font-semibold ${
                  done
                    ? 'bg-accent text-white'
                    : active
                      ? 'bg-accent-soft text-accent border border-accent-line'
                      : 'bg-surface-muted text-ink-muted border border-line'
                }`}
              >
                {done ? <Check className="w-3 h-3" aria-hidden="true" /> : stepNumber}
              </span>
              <span className="hidden sm:inline truncate">{label}</span>
              {done && <span className="sr-only">(done)</span>}
            </li>
          );
        })}
      </ol>
      {/* On phones the three labels don't fit, so name the current step once. */}
      <p className="sm:hidden text-xs font-medium text-ink-secondary">
        Step {current} of {steps.length}: <span className="text-ink">{steps[current - 1]}</span>
      </p>
    </nav>
  );
}
