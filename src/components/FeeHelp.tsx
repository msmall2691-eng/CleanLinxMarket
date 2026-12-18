import { useEffect, useId, useRef, useState } from 'react';
import { FIELD_LIMITS } from '../types/linx';

/**
 * A small "?" beside a fee. Tap it for one plain line on how the fee works.
 * The figures come from FIELD_LIMITS, the same numbers the server charges.
 */
export function FeeHelp({ side }: { side: 'host' | 'cleaner' }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const text =
    side === 'cleaner'
      ? `LINX keeps ${FIELD_LIMITS.flatCleanerFeePct}% of each paid job. No sign-up or lead fees, and tips are all yours.`
      : `Homes pay a flat $${FIELD_LIMITS.residentialPerJobFee} per booking, or $0 with the $${FIELD_LIMITS.residentialHomePassMonthly}/month Home Pass. Rentals pay $${FIELD_LIMITS.strMonthlyFeePerProperty}/month per property and no booking fee. Tips have no fee.`;

  return (
    <span ref={ref} className="relative inline-flex align-middle">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={id}
        aria-label="How fees work"
        className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-line text-ink-muted text-xs leading-none hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta cursor-pointer"
      >
        ?
      </button>
      {open && (
        <span
          id={id}
          role="note"
          className="absolute z-20 right-0 top-6 w-64 rounded-xl glass-panel px-3 py-2 text-xs font-normal text-ink-secondary shadow-md"
        >
          {text}
        </span>
      )}
    </span>
  );
}
