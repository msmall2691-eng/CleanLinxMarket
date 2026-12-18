import { useId } from 'react';
import { SUPPLY_CHIP_OPTIONS, SUPPLY_OTHER_MAX } from '../lib/supplyNotes';

interface RunningLowChipsProps {
  selected: string[];
  other: string;
  disabled?: boolean;
  onToggle: (item: string) => void;
  onOtherChange: (value: string) => void;
}

/** Optional quick-tap supply chips the cleaner can pick before checking out. */
export function RunningLowChips({
  selected,
  other,
  disabled = false,
  onToggle,
  onOtherChange,
}: RunningLowChipsProps) {
  const labelId = useId();
  const otherId = useId();

  return (
    <div className="space-y-2" role="group" aria-labelledby={labelId}>
      <p id={labelId} className="text-xs text-ink-secondary">
        <span className="font-semibold text-ink">Anything running low?</span> Optional. Your host
        gets a note when you check out.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {SUPPLY_CHIP_OPTIONS.map((item) => {
          const on = selected.includes(item);
          return (
            <button
              key={item}
              type="button"
              disabled={disabled}
              aria-pressed={on}
              onClick={() => onToggle(item)}
              className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                on
                  ? 'bg-accent text-white border-accent'
                  : 'bg-surface text-ink border-line hover:border-accent-line'
              }`}
            >
              {item}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={otherId} className="text-xs text-ink-muted shrink-0">
          Other
        </label>
        <input
          id={otherId}
          type="text"
          value={other}
          disabled={disabled}
          maxLength={SUPPLY_OTHER_MAX}
          onChange={(e) => onOtherChange(e.target.value)}
          placeholder="e.g. Dishwasher pods"
          className="min-w-0 flex-1 rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
        />
      </div>
    </div>
  );
}
