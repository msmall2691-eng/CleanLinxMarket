import type { SVGProps } from 'react';

/**
 * Linx icon set for the landing page.
 * One shared style: 24px grid, 1.75 rounded stroke in currentColor, plus a soft
 * duotone fill in the same color so the icons pick up the theme's accent.
 */
export type LinxIconProps = SVGProps<SVGSVGElement>;

function Base({ children, ...props }: LinxIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

const DUO = { fill: 'currentColor', fillOpacity: 0.2, stroke: 'none' } as const;

export function IdShieldIcon(props: LinxIconProps) {
  return (
    <Base {...props}>
      <path {...DUO} d="M12 3.2 18.8 6v5c0 4.4-2.9 8.1-6.8 9.4C8.1 19.1 5.2 15.4 5.2 11V6L12 3.2Z" />
      <path d="M12 3.2 18.8 6v5c0 4.4-2.9 8.1-6.8 9.4C8.1 19.1 5.2 15.4 5.2 11V6L12 3.2Z" />
      <path d="m9.2 11.6 2 2 3.8-3.9" />
    </Base>
  );
}

export function CardPayoutIcon(props: LinxIconProps) {
  return (
    <Base {...props}>
      <rect {...DUO} x="3" y="8.6" width="18" height="3.2" />
      <rect x="3" y="5.5" width="18" height="13" rx="2.6" />
      <path d="M3 8.8h18" />
      <path d="M7 15.2h3.5" />
      <path d="m15.2 13.6 1.6 1.6 1.6-1.6" />
    </Base>
  );
}

export function DoorKeyIcon(props: LinxIconProps) {
  return (
    <Base {...props}>
      <circle {...DUO} cx="8" cy="15.5" r="4" />
      <circle cx="8" cy="15.5" r="4" />
      <circle cx="8" cy="15.5" r="0.9" fill="currentColor" stroke="none" />
      <path d="m10.9 12.6 8.3-8.3" />
      <path d="m16.4 7.1 2.1 2.1" />
      <path d="m14.2 9.3 1.6 1.6" />
    </Base>
  );
}

export function TownPinIcon(props: LinxIconProps) {
  return (
    <Base {...props}>
      <path {...DUO} d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11Z" />
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11Z" />
      <path d="M9.4 10.4 12 8.2l2.6 2.2v2.7H9.4v-2.7Z" />
    </Base>
  );
}

export function DirectChatIcon(props: LinxIconProps) {
  return (
    <Base {...props}>
      <path {...DUO} d="M5.6 4.5h12.8c.9 0 1.6.7 1.6 1.6v8.6c0 .9-.7 1.6-1.6 1.6h-7.2L7 19.8v-3.5H5.6c-.9 0-1.6-.7-1.6-1.6V6.1c0-.9.7-1.6 1.6-1.6Z" />
      <path d="M5.6 4.5h12.8c.9 0 1.6.7 1.6 1.6v8.6c0 .9-.7 1.6-1.6 1.6h-7.2L7 19.8v-3.5H5.6c-.9 0-1.6-.7-1.6-1.6V6.1c0-.9.7-1.6 1.6-1.6Z" />
      <path d="m12.8 7.4-2.3 3.2h3l-2.3 3.2" />
    </Base>
  );
}

export function CalendarSyncIcon(props: LinxIconProps) {
  return (
    <Base {...props}>
      <path {...DUO} d="M6 5.5h12a2.5 2.5 0 0 1 2.5 2.5v2H3.5V8A2.5 2.5 0 0 1 6 5.5Z" />
      <rect x="3.5" y="5.5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17" />
      <path d="M8 3.5v4M16 3.5v4" />
      <path d="m9.2 15 2 2 3.6-3.6" />
    </Base>
  );
}

export function HomeHostIcon(props: LinxIconProps) {
  return (
    <Base {...props}>
      <path {...DUO} d="M6 10.2 12 5.4l6 4.8v9.6H6v-9.6Z" />
      <path d="M3.8 11.4 12 4.8l8.2 6.6" />
      <path d="M6 10v9.8h12V10" />
      <path d="M10.4 19.8v-4.6h3.2v4.6" />
    </Base>
  );
}

export function CleanerKitIcon(props: LinxIconProps) {
  return (
    <Base {...props}>
      <path {...DUO} d="M8.2 11h5.6l1 2.2v6.6c0 .7-.5 1.2-1.2 1.2H8.4c-.7 0-1.2-.5-1.2-1.2v-6.6l1-2.2Z" />
      <path d="M8.2 11h5.6l1 2.2v6.6c0 .7-.5 1.2-1.2 1.2H8.4c-.7 0-1.2-.5-1.2-1.2v-6.6l1-2.2Z" />
      <path d="M9.3 11V7.6h3.4V11" />
      <path d="M12.7 8.2h3.1l-.9 1.9" />
      <path d="M18.6 3.6v2.4M17.4 4.8h2.4" />
      <path d="M19.8 9.2v1.6M19 10h1.6" />
    </Base>
  );
}

export function SparkleIcon(props: LinxIconProps) {
  return (
    <Base {...props}>
      <path {...DUO} d="M12 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5Z" />
      <path d="M12 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5Z" />
      <path d="M18.5 16v3.5M16.75 17.75h3.5" />
    </Base>
  );
}
