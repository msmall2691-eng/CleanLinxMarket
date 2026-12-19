import { useEffect, useRef } from 'react';

const FOCUSABLE =
  'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, iframe, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

// Open dialogs, innermost last, so only the top one answers Escape and Tab.
const openDialogs: HTMLElement[] = [];

// While any dialog is open, the page behind it stays still.
let savedBodyOverflow: string | null = null;

function lockBodyScroll() {
  if (typeof document === 'undefined' || savedBodyOverflow !== null) return;
  savedBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
}

function unlockBodyScroll() {
  if (typeof document === 'undefined' || savedBodyOverflow === null) return;
  document.body.style.overflow = savedBodyOverflow;
  savedBodyOverflow = null;
}

function visibleFocusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.closest('[inert]') && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0)
  );
}

/**
 * Keyboard support for a modal dialog:
 * - moves focus into the dialog when it opens,
 * - keeps Tab and Shift+Tab inside it,
 * - closes it on Escape when `onClose` is given,
 * - puts focus back where it was when the dialog closes,
 * - stops the page behind it from scrolling while it is open.
 * Attach the returned ref to the element that has role="dialog".
 */
export function useDialogA11y<T extends HTMLElement = HTMLDivElement>(onClose?: () => void, active = true) {
  const ref = useRef<T>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    if (!node) return;

    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openDialogs.push(node);
    lockBodyScroll();

    if (!node.contains(document.activeElement)) {
      const first = visibleFocusables(node)[0];
      if (first) {
        first.focus({ preventScroll: true });
      } else {
        if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '-1');
        node.focus({ preventScroll: true });
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== node) return;

      if (event.key === 'Escape' && closeRef.current) {
        event.stopPropagation();
        closeRef.current();
        return;
      }

      if (event.key !== 'Tab') return;
      const items = visibleFocusables(node);
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || !node.contains(current))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || !node.contains(current))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const index = openDialogs.lastIndexOf(node);
      if (index >= 0) openDialogs.splice(index, 1);
      if (openDialogs.length === 0) unlockBodyScroll();
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [active]);

  return ref;
}
