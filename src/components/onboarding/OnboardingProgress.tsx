import { Check } from 'lucide-react';

interface OnboardingProgressProps {
  persona: 'host' | 'cleaner';
  current: 1 | 2 | 3;
  stepProgress?: number;
  sync?: boolean;
}

export function OnboardingProgress({ persona, current, stepProgress = 0, sync }: OnboardingProgressProps) {
  const cleaner = persona === 'cleaner';
  const steps = ['Account', cleaner ? 'Profile' : 'Property', cleaner ? 'Find jobs' : sync ? 'Calendar' : 'Post job'];
  const percent = Math.round(((current - 1 + Math.max(0, Math.min(1, stepProgress))) / steps.length) * 100);

  return (
    <div className="join-progress">
      <ol aria-label="Setup progress" className="flex items-center justify-between gap-1 text-xs font-semibold">
        {steps.map((label, i) => (
          <li
            key={label}
            aria-current={current === i + 1 ? 'step' : undefined}
            className={`inline-flex items-center gap-1 ${current === i + 1 ? 'text-ink' : 'text-ink-secondary'}`}
          >
            {i + 1 < current && <Check className="size-3.5 text-accent" aria-hidden="true" />}
            {label}
            {i + 1 < current && <span className="sr-only">complete</span>}
          </li>
        ))}
      </ol>
      <div
        className="mt-2 h-1 rounded-full bg-line-strong overflow-hidden"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={`Step ${current} of ${steps.length}`}
      >
        <div
          className="h-full rounded-full bg-accent motion-safe:transition-[width]"
          style={{ width: `${Math.max(percent, 6)}%` }}
        />
      </div>
    </div>
  );
}
