/**
 * CleanLinx brand mark: interlocking coastal-blue/teal links with subtle sparkle accents.
 */
export function LinxMark({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className || 'w-8 h-8'}`}
    >
      <defs>
        <linearGradient id="cl-mark-grad-a" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#235bf0" />
          <stop offset="100%" stopColor="#1ca7c9" />
        </linearGradient>
        <linearGradient id="cl-mark-grad-b" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#18b7a5" />
          <stop offset="100%" stopColor="#235bf0" />
        </linearGradient>
      </defs>
      {/* Interlocking diagonal chain links */}
      <g fill="none" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M15.4 22.8l-2.6 2.6a4.7 4.7 0 0 1-6.65-6.65l4.2-4.2a4.7 4.7 0 0 1 6.65 0"
          stroke="url(#cl-mark-grad-a)"
        />
        <path
          d="M20.6 13.2l2.6-2.6a4.7 4.7 0 0 1 6.65 6.65l-4.2 4.2a4.7 4.7 0 0 1-6.65 0"
          stroke="url(#cl-mark-grad-b)"
        />
        <path
          d="M14.2 21.8l7.6-7.6"
          stroke="#235bf0"
          strokeWidth="3.2"
        />
      </g>
      {/* Signature CleanLinx sparkle accent */}
      <path
        d="M8.5 5.2l.95 2.45 2.45.95-2.45.95-.95 2.45-.95-2.45-2.45-.95 2.45-.95z"
        fill="#22b4d6"
      />
      <circle cx="28.5" cy="27.5" r="1.6" fill="#235bf0" opacity="0.7" />
    </svg>
  );
}
