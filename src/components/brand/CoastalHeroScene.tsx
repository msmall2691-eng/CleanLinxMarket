/**
 * Coastal New England hero artwork (lighthouse, cottage, pines, sailboat, sun, gulls)
 * plus the CleanLinx hero sparkle flourish.
 */
export function HeroSparkle({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className || 'w-8 h-8'}`}
    >
      <path
        d="M15 4.5c.8 6.4 3.1 8.7 9.5 9.5-6.4.8-8.7 3.1-9.5 9.5-.8-6.4-3.1-8.7-9.5-9.5 6.4-.8 8.7-3.1 9.5-9.5Z"
        fill="#2b69f5"
      />
      <path
        d="M27.5 19.5c.45 3.1 1.65 4.3 4.75 4.75-3.1.45-4.3 1.65-4.75 4.75-.45-3.1-1.65-4.3-4.75-4.75 3.1-.45 4.3-1.65 4.75-4.75Z"
        fill="#598bff"
      />
    </svg>
  );
}

export function CoastalHeroScene({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 760 280"
      fill="none"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <defs>
        <linearGradient id="cl-coast-water" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#9ed5ff" stopOpacity="0" />
          <stop offset="30%" stopColor="#77c3fb" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#3c9be3" stopOpacity="0.85" />
        </linearGradient>
        <linearGradient id="cl-coast-sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe484" />
          <stop offset="100%" stopColor="#ffd166" />
        </linearGradient>
        <linearGradient id="cl-coast-hills" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#a7d7fa" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#5aa7df" stopOpacity="0.82" />
        </linearGradient>
      </defs>

      {/* Soft coastal clouds */}
      <path
        d="M210 92c0-11 9-20 20-20 3 0 6 .7 8.5 2 4-11 14.5-19 27-19 16 0 29 13 29 29 0 .8-.1 1.6-.2 2.4 7.5 1.8 13.2 8.5 13.2 16.6H210V92Z"
        fill="#ffffff"
        fillOpacity="0.72"
      />
      <path
        d="M360 72c0-7.5 6-13.5 13.5-13.5 2.5 0 4.8.7 6.8 1.9 3.2-7.8 10.8-13.4 19.7-13.4 11.7 0 21.2 9.4 21.4 21 5.5 1.4 9.6 6.4 9.6 12.4H360V72Z"
        fill="#ffffff"
        fillOpacity="0.6"
      />
      <path
        d="M645 64c0-7 5.5-12.5 12.5-12.5 2 0 4 .5 5.7 1.4 2.8-7 9.6-11.9 17.6-11.9 10.5 0 19 8.5 19.2 19 4.8 1.2 8.5 5.6 8.5 10.8H645V64Z"
        fill="#ffffff"
        fillOpacity="0.58"
      />

      {/* Warm morning sun */}
      <circle cx="445" cy="96" r="39" fill="url(#cl-coast-sun)" />

      {/* Gulls */}
      <g stroke="#294f78" strokeWidth="2.1" strokeLinecap="round" fill="none" opacity="0.8">
        <path d="M326 62c4-5 9-5 13 0 4-5 9-5 13 0" />
        <path d="M352 84c3-3.5 6.5-3.5 9.5 0 3-3.5 6.5-3.5 9.5 0" />
        <path d="M500 54c3.5-4.5 7.5-4.5 11 0 3.5-4.5 7.5-4.5 11 0" />
        <path d="M518 76c2.5-3 5.5-3 8 0 2.5-3 5.5-3 8 0" />
      </g>

      {/* Distant coastal hills & pines */}
      <path
        d="M80 184c65-28 140-44 215-26 64 15 126-10 196-32 76-24 162-12 269 24v60H80v-26Z"
        fill="url(#cl-coast-hills)"
      />
      <path
        d="M170 184l10-26 10 26h-20Zm22 0l8-20 8 20h-16Zm16 0l11-30 11 30h-22Z"
        fill="#8fc6ef"
        opacity="0.7"
      />

      {/* Ocean bay + shimmer lines */}
      <rect x="0" y="182" width="760" height="98" fill="url(#cl-coast-water)" />
      <g stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" opacity="0.65">
        <line x1="255" y1="198" x2="318" y2="198" />
        <line x1="358" y1="205" x2="462" y2="205" />
        <line x1="210" y1="216" x2="294" y2="216" />
        <line x1="390" y1="220" x2="478" y2="220" />
      </g>

      {/* Sailboat on the bay */}
      <g transform="translate(330, 126)">
        <path d="M24 2v48H3L24 2Z" fill="#ffffff" />
        <path d="M28 14l16 36H28V14Z" fill="#e5f2ff" />
        <line x1="26" y1="0" x2="26" y2="54" stroke="#1e4268" strokeWidth="2" />
        <path d="M0 54h46l-6 10H6L0 54Z" fill="#174c78" />
        <path d="M6 61h34" stroke="#7dd3fc" strokeWidth="2" />
      </g>

      {/* Rocky headland & pine trees */}
      <path
        d="M474 280c12-44 45-78 96-90 54-12 115-16 190-18v108H474Z"
        fill="#165d85"
      />
      <path
        d="M500 218c38-22 92-36 168-36 38 0 70 4 92 10v88H486l14-62Z"
        fill="#1c7a8d"
      />

      {/* Pine grove behind cottage */}
      <g fill="#196b75">
        <path d="M510 198l18-56 18 56h-36Z" />
        <path d="M532 195l16-48 16 48h-32Z" />
        <path d="M674 192l24-78 24 78h-48Z" />
        <path d="M706 198l26-96 26 96h-52Z" />
        <path d="M734 196l22-86 22 86h-44Z" />
      </g>
      <g fill="#21868c">
        <path d="M502 204l15-42 15 42h-30Z" />
        <path d="M664 198l18-54 18 54h-36Z" />
        <path d="M694 202l20-66 20 66h-40Z" />
      </g>

      {/* New England Lighthouse */}
      <g transform="translate(546, 36)">
        {/* Tower base */}
        <path d="M22 38h28l9 116H13l9-116Z" fill="#ffffff" />
        {/* Navy bands */}
        <path d="M19.8 66h32.4l1.5 18H18.3l1.5-18Z" fill="#173d66" />
        <path d="M16.5 106h39l1.5 19H15l1.5-19Z" fill="#173d66" />
        {/* Gallery deck */}
        <rect x="14" y="34" width="44" height="6" rx="2" fill="#173d66" />
        {/* Lantern room */}
        <rect x="23" y="16" width="26" height="18" fill="#ffe794" />
        <path d="M23 16h26v18H23V16Z" stroke="#173d66" strokeWidth="2.4" />
        <line x1="36" y1="16" x2="36" y2="34" stroke="#173d66" strokeWidth="2" />
        {/* Red cupola roof */}
        <path d="M19 16L36 3l17 13H19Z" fill="#d94f4f" />
        <circle cx="36" cy="2" r="2.5" fill="#d94f4f" />
        {/* Tower windows */}
        <rect x="33" y="48" width="6" height="10" rx="2" fill="#173d66" />
        <rect x="33" y="90" width="6" height="10" rx="2" fill="#173d66" />
      </g>

      {/* Coastal keeper's cottage */}
      <g transform="translate(604, 118)">
        {/* Chimney */}
        <rect x="60" y="6" width="10" height="22" fill="#173d66" />
        {/* Main house */}
        <path d="M10 38L44 10l34 28v46H10V38Z" fill="#ffffff" />
        <path d="M5 40L44 7l39 33" stroke="#173d66" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        {/* Side wing */}
        <rect x="66" y="42" width="46" height="42" fill="#f2f7fc" />
        <path d="M62 42l25-18 28 18" fill="#173d66" />
        {/* Windows & door */}
        <g fill="#1d4973">
          <rect x="38" y="25" width="12" height="11" rx="1.5" />
          <rect x="22" y="46" width="13" height="14" rx="1.5" />
          <rect x="44" y="46" width="13" height="14" rx="1.5" />
          <rect x="76" y="50" width="11" height="13" rx="1.5" />
          <rect x="93" y="50" width="11" height="13" rx="1.5" />
          <rect x="22" y="66" width="13" height="18" rx="1.5" />
        </g>
        {/* Porch light glow */}
        <circle cx="39" cy="67" r="2.2" fill="#ffd166" />
      </g>

      {/* Foreground coastal foliage silhouettes */}
      <path
        d="M520 280c24-28 66-40 120-34 45 5 82-8 120-26v60H520Z"
        fill="#0f496e"
      />
    </svg>
  );
}
