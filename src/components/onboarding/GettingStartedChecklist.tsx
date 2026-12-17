import { Check, ChevronRight } from 'lucide-react';

interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
  action: () => void;
}

interface GettingStartedChecklistProps {
  persona: 'host' | 'cleaner';
  items: ChecklistItem[];
}

export function GettingStartedChecklist({ persona, items }: GettingStartedChecklistProps) {
  const doneCount = items.filter((i) => i.done).length;

  return (
    <div className="max-w-lg mx-auto px-4 py-12">
      <h2 className="text-2xl font-semibold text-ink mb-2">
        {persona === 'host' ? 'Get your first clean booked' : 'Start getting jobs'}
      </h2>
      <p className="text-sm text-ink-secondary mb-6">
        {doneCount} of {items.length} done
      </p>

      <ul className="space-y-3">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={item.action}
              disabled={item.done}
              className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl border text-left transition ${
                item.done
                  ? 'border-green-200 bg-green-50/60 text-ink-secondary'
                  : 'border-line-strong bg-surface-solid/90 text-ink hover:border-cta/40 cursor-pointer'
              }`}
            >
              <span
                className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center ${
                  item.done ? 'bg-green-500 text-white' : 'border-2 border-ink-muted'
                }`}
              >
                {item.done && <Check className="w-3.5 h-3.5" />}
              </span>
              <span className={`flex-1 text-sm font-medium ${item.done ? 'line-through' : ''}`}>
                {item.label}
              </span>
              {!item.done && <ChevronRight className="w-4 h-4 text-ink-muted" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
