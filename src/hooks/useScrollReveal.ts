import { useCallback, useEffect, useRef, useState } from 'react';

interface ScrollRevealOptions {
  threshold?: number;
  rootMargin?: string;
  once?: boolean;
}

const ARMED_CLASS = 'reveal-armed';
// If the observer has not reported anything by then, assume it is broken and show the content.
const OBSERVER_FAILSAFE_MS = 1500;

function canAnimateReveal(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (typeof IntersectionObserver === 'undefined') return false;
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Fades an element in when it scrolls into view.
 *
 * Content is visible by default: the CSS only hides `.reveal-*` elements once
 * this hook has added `reveal-armed` to <html>, which it does only when
 * IntersectionObserver exists and motion is allowed. `ref` is a callback ref,
 * so an element that mounts after the first render is still observed.
 */
export function useScrollReveal<T extends HTMLElement = HTMLElement>(
  options: ScrollRevealOptions = {},
) {
  const { threshold = 0.15, rootMargin = '0px 0px -40px 0px', once = true } = options;
  const [node, setNode] = useState<T | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const ref = useCallback((el: T | null) => setNode(el), []);

  useEffect(() => {
    if (!node) return;

    if (!canAnimateReveal()) {
      setIsVisible(true);
      return;
    }

    document.documentElement.classList.add(ARMED_CLASS);

    let reported = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        reported = true;
        if (entry.isIntersecting) {
          setIsVisible(true);
          if (once) observer.unobserve(node);
        } else if (!once) {
          setIsVisible(false);
        }
      },
      { threshold, rootMargin },
    );
    observer.observe(node);

    // IntersectionObserver always reports once right after observe(); if it never does, show the content.
    const failsafe = window.setTimeout(() => {
      if (!reported) setIsVisible(true);
    }, OBSERVER_FAILSAFE_MS);

    return () => {
      window.clearTimeout(failsafe);
      observer.disconnect();
    };
  }, [node, threshold, rootMargin, once]);

  return { ref, isVisible };
}

export function useStaggerReveal(count: number, staggerMs = 120) {
  const container = useScrollReveal<HTMLDivElement>();
  const delays = Array.from({ length: count }, (_, i) => i * staggerMs);
  return { ...container, delays };
}

export function useCountUp(end: number, duration = 1200) {
  const [value, setValue] = useState(0);
  const rafRef = useRef<number>(0);

  const start = useCallback(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setValue(end);
      return;
    }
    const startTime = performance.now();
    const animate = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(Math.max(elapsed / duration, 0), 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(eased * end));
      if (progress < 1) rafRef.current = requestAnimationFrame(animate);
    };
    rafRef.current = requestAnimationFrame(animate);
  }, [end, duration]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  return { value, start };
}

export function useParallax(strength = 0.02) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const handleMove = (e: MouseEvent) => {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (e.clientX - cx) * strength;
      const dy = (e.clientY - cy) * strength;
      el.style.transform = `translate(${dx}px, ${dy}px)`;
    };

    const handleLeave = () => {
      el.style.transform = 'translate(0, 0)';
      el.style.transition = 'transform 0.5s ease-out';
      setTimeout(() => { el.style.transition = ''; }, 500);
    };

    window.addEventListener('mousemove', handleMove);
    el.addEventListener('mouseleave', handleLeave);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      el.removeEventListener('mouseleave', handleLeave);
    };
  }, [strength]);

  return ref;
}
