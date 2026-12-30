import { useEffect, useRef } from 'react';
import { animate, useInView, useReducedMotion } from 'motion/react';

export interface AnimatedCounterProps {
  /** Target numeric value to count toward. */
  value: number;
  /** Optional text rendered before the formatted number (e.g. "$"). */
  prefix?: string;
  /** Optional text rendered after the formatted number (e.g. "%", " days"). */
  suffix?: string;
  /** Animation duration in seconds. */
  duration?: number;
  /** Delay before starting the count in seconds. */
  delay?: number;
  /** Decimal precision for the displayed number. */
  decimals?: number;
  /** Extra classes applied to the outer wrapper span. */
  className?: string;
  /** Optional starting value when first scrolled into view. Defaults to 0. */
  initialValue?: number;
  /** Accessible label override; defaults to the exact final formatted string. */
  ariaLabel?: string;
}

function formatNumber(n: number, decimals: number): string {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Smooth, viewport-triggered numeric counter built on `motion/react`.
 *
 * Updates the visible text node directly inside `onUpdate` to keep 60fps
 * animations free of React re-renders, while rendering the exact final value
 * for assistive technologies. Honors `prefers-reduced-motion`.
 */
export function AnimatedCounter({
  value,
  prefix = '',
  suffix = '',
  duration = 1.05,
  delay = 0,
  decimals = 0,
  className = '',
  initialValue = 0,
  ariaLabel,
}: AnimatedCounterProps) {
  const prefersReduced = useReducedMotion();
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const displayRef = useRef<HTMLSpanElement>(null);
  const hasEnteredRef = useRef(false);
  const currentValueRef = useRef<number>(prefersReduced ? value : initialValue);
  const isInView = useInView(wrapperRef, { once: true, amount: 0.25 });

  const finalFormatted = `${prefix}${formatNumber(value, decimals)}${suffix}`;

  useEffect(() => {
    const node = displayRef.current;
    if (!node) return;

    // Immediately show exact target value when reduced motion is preferred.
    if (prefersReduced) {
      node.textContent = finalFormatted;
      currentValueRef.current = value;
      return;
    }

    // Hold initial value until scrolled into view for the first time.
    if (!isInView) {
      node.textContent = `${prefix}${formatNumber(initialValue, decimals)}${suffix}`;
      currentValueRef.current = initialValue;
      return;
    }

    const from = hasEnteredRef.current ? currentValueRef.current : initialValue;
    const isFirstRun = !hasEnteredRef.current;
    hasEnteredRef.current = true;

    if (from === value) {
      node.textContent = finalFormatted;
      currentValueRef.current = value;
      return;
    }

    const controls = animate(from, value, {
      duration: isFirstRun ? duration : Math.min(duration, 0.55),
      delay: isFirstRun ? delay : 0,
      ease: [0.16, 1, 0.3, 1],
      onUpdate(latest) {
        currentValueRef.current = latest;
        node.textContent = `${prefix}${formatNumber(latest, decimals)}${suffix}`;
      },
      onComplete() {
        currentValueRef.current = value;
        node.textContent = finalFormatted;
      },
    });

    return () => {
      controls.stop();
    };
  }, [value, prefix, suffix, duration, delay, decimals, initialValue, isInView, prefersReduced, finalFormatted]);

  return (
    <span
      ref={wrapperRef}
      className={`inline-block tabular-nums ${className}`.trim()}
      aria-label={ariaLabel ?? finalFormatted}
    >
      <span ref={displayRef} aria-hidden="true">
        {prefersReduced ? finalFormatted : `${prefix}${formatNumber(initialValue, decimals)}${suffix}`}
      </span>
    </span>
  );
}
