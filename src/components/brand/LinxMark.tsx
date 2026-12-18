/**
 * The LINX mark: two joined links in a rounded tile.
 * The tile takes the brand button colour and the links take the button text colour,
 * so the mark follows every theme and dark mode.
 */
export function LinxMark({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
    >
      <rect width="32" height="32" rx="9" className="fill-cta" />
      <g
        fill="none"
        className="stroke-cta-ink"
        strokeWidth="2.6"
        transform="rotate(-35 16 16)"
      >
        <rect x="5" y="12" width="13.5" height="8" rx="4" />
        <rect x="13.5" y="12" width="13.5" height="8" rx="4" />
      </g>
    </svg>
  );
}
