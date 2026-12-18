/**
 * LinxBuddy: the LINX house character. An original cobalt house with an
 * apricot door that shows up on friendly moments (empty screens, the
 * "What brings you to LINX?" card). It is decorative only, has no motion,
 * and takes its colours from the active theme so it fits every palette.
 */
type LinxBuddyProps = {
  className?: string;
  /** Show the two little sparkles by the raised hand. */
  sparkles?: boolean;
};

export function LinxBuddy({ className = 'w-24 h-auto', sparkles = true }: LinxBuddyProps) {
  return (
    <svg
      viewBox="170 96 350 256"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <ellipse cx="320" cy="338" rx="120" ry="12" fill="currentColor" opacity="0.07" />
      {/* body: a little house */}
      <path
        d="M228 330 V 196 Q 228 182 238 174 L 308 118 Q 320 108 332 118 L 402 174 Q 412 182 412 196 V 330 Q 412 340 402 340 H 238 Q 228 340 228 330 Z"
        fill="var(--linx-accent, #0A74D6)"
      />
      <path
        d="M238 174 L 308 118 Q 320 108 332 118 L 402 174"
        stroke="var(--linx-accent-hover, #2444D6)"
        strokeWidth="6"
        strokeLinecap="round"
      />
      {/* face */}
      <circle cx="290" cy="220" r="9" fill="#fff" />
      <circle cx="350" cy="220" r="9" fill="#fff" />
      <circle cx="292" cy="222" r="4.5" fill="#121212" />
      <circle cx="352" cy="222" r="4.5" fill="#121212" />
      <path d="M302 248 Q 320 262 338 248" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <circle cx="272" cy="246" r="8" fill="var(--linx-accent-2, #7A5CFA)" opacity="0.55" />
      <circle cx="368" cy="246" r="8" fill="var(--linx-accent-2, #7A5CFA)" opacity="0.55" />
      {/* door */}
      <rect x="300" y="282" width="40" height="58" rx="12" fill="var(--linx-warm-line, #F7B57A)" />
      <circle cx="330" cy="312" r="3" fill="var(--linx-warm-ink, #9A4A12)" />
      {/* arms: one waving */}
      <path
        d="M412 250 Q 448 236 456 204"
        stroke="var(--linx-accent, #0A74D6)"
        strokeWidth="12"
        strokeLinecap="round"
      />
      <path
        d="M228 262 Q 196 272 186 300"
        stroke="var(--linx-accent, #0A74D6)"
        strokeWidth="12"
        strokeLinecap="round"
      />
      {sparkles && (
        <>
          <path
            d="M462 168 l6 16 16 6 -16 6 -6 16 -6 -16 -16 -6 16 -6 z"
            fill="var(--linx-warm, #F28C38)"
          />
          <path
            d="M500 140 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z"
            fill="var(--linx-warm-line, #F7B57A)"
          />
        </>
      )}
    </svg>
  );
}
