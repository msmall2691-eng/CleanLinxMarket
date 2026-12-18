import { useMemo, useState } from 'react';
import { ArrowRight, Calculator, Minus, Plus } from 'lucide-react';
import { FIELD_LIMITS } from '../../types/linx';
import { calculateInstantQuote } from '../../lib/turnoverPricing';

/**
 * A small price check under the pricing cards. It uses the same pricing math as
 * the app's quote tool (calculateInstantQuote), with square footage estimated
 * from the bedroom count. Hosts see a suggested price; cleaners see what they
 * would keep after the LINX fee.
 */
type QuoteKind = 'standard' | 'turnover';

const MIN_BEDS = 1;
const MAX_BEDS = 6;
const MIN_BATHS = 1;
const MAX_BATHS = 4;

/** Rough home size from bedrooms, in line with the app quote tool's presets. */
const sqftForBeds = (beds: number) => 650 + beds * 400;

export function QuickQuote({
  role,
  onStart,
}: {
  role: 'host' | 'cleaner';
  onStart: () => void;
}) {
  const [beds, setBeds] = useState(2);
  const [baths, setBaths] = useState(1);
  const [kind, setKind] = useState<QuoteKind>('turnover');

  const quote = useMemo(
    () => calculateInstantQuote({ beds, baths, sqft: sqftForBeds(beds), cleanType: kind }),
    [beds, baths, kind]
  );

  const isHost = role === 'host';
  const amount = isHost ? quote.recommendedUsd : Math.round(quote.cleanerNetUsd);

  return (
    <div className="soft-card rounded-3xl p-5 sm:p-6 max-w-3xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center gap-5 md:gap-6">
        <div className="flex-1 space-y-3">
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Calculator className="w-4 h-4 text-accent" aria-hidden="true" />
            {isHost ? 'Quick quote' : 'Quick pay check'}
          </p>

          <div>
            <div role="group" aria-label="Type of clean" className="inline-flex rounded-full bg-surface-subtle/70 p-1">
              {([
                ['turnover', 'Rental turnover'],
                ['standard', 'Home clean'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={kind === value}
                  onClick={() => setKind(value)}
                  className={`min-h-9 px-3.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    kind === value ? 'bg-surface-solid text-ink shadow-2xs' : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Stepper
              label="Bedrooms"
              value={beds}
              onDown={() => setBeds((b) => Math.max(MIN_BEDS, b - 1))}
              onUp={() => setBeds((b) => Math.min(MAX_BEDS, b + 1))}
              canDown={beds > MIN_BEDS}
              canUp={beds < MAX_BEDS}
            />
            <Stepper
              label="Baths"
              value={baths}
              onDown={() => setBaths((b) => Math.max(MIN_BATHS, b - 0.5))}
              onUp={() => setBaths((b) => Math.min(MAX_BATHS, b + 0.5))}
              canDown={baths > MIN_BATHS}
              canUp={baths < MAX_BATHS}
            />
          </div>
        </div>

        <div className="md:w-[220px] md:border-l md:border-line-soft md:pl-6 space-y-2">
          <p className="text-xs font-medium text-ink-muted">
            {isHost ? 'Suggested price' : `You'd keep (${100 - FIELD_LIMITS.flatCleanerFeePct}%)`}
          </p>
          <p aria-live="polite" className="linx-kpi text-4xl font-semibold text-ink tabular-nums">
            ${amount}
          </p>
          <p className="text-xs text-ink-muted">
            {isHost
              ? `Range $${quote.rangeLowUsd} to $${quote.rangeHighUsd} · about ${quote.estimatedLabel}`
              : `About ${quote.estimatedLabel} · plus all tips`}
          </p>
          <button
            type="button"
            onClick={onStart}
            className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-cta-hover cursor-pointer"
          >
            {isHost ? 'Find a cleaner' : 'Find work'}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

function Stepper({
  label,
  value,
  onDown,
  onUp,
  canDown,
  canUp,
}: {
  label: string;
  value: number;
  onDown: () => void;
  onUp: () => void;
  canDown: boolean;
  canUp: boolean;
}) {
  const btn =
    'w-9 h-9 rounded-full border border-line bg-surface-solid text-ink flex items-center justify-center transition-colors hover:bg-surface-subtle disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer';
  const name = label.toLowerCase();
  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-line-soft bg-surface-solid/60 pl-3.5 pr-1 py-1">
      <span className="text-xs font-medium text-ink-secondary mr-1">{label}</span>
      <button type="button" className={btn} onClick={onDown} disabled={!canDown} aria-label={`Fewer ${name}`}>
        <Minus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <span className="w-7 text-center text-sm font-semibold text-ink tabular-nums" aria-live="polite" aria-label={`${value} ${name}`}>
        {value}
      </span>
      <button type="button" className={btn} onClick={onUp} disabled={!canUp} aria-label={`More ${name}`}>
        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
