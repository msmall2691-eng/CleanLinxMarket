import { useEffect, useRef, useState } from 'react';

/**
 * A short looping demo of booking a clean, drawn inside the hero phone frame.
 * It follows the real "Book a Specific Cleaner" flow and uses the app's own
 * wording. Sample data: a 2 bd / 1 ba turnover priced with suggestPropertyRateUsd
 * and timed with calculateTurnoverWindow (checkout 10 AM, next guest 4 PM).
 *
 * Steps: 0 choose a cleaner, 1 eligible for instant booking, 2 press the button,
 * 3 booking confirmed. Under reduced motion it holds on step 1.
 */
const STEP_MS = [1500, 1500, 1000, 2300] as const;
const STATIC_STEP = 1;

const CLEANERS = [
  { id: 'sarah', initials: 'SM', name: 'Sarah M.', town: 'Biddeford, ME' },
  { id: 'jess', initials: 'JR', name: 'Jess R.', town: 'Portland, ME' },
] as const;

export function BookingDemo() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<number>(0);
  const [animate, setAnimate] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [pageVisible, setPageVisible] = useState(() => typeof document === 'undefined' || !document.hidden);

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const update = () => {
      const allowed = !reduce?.matches;
      setAnimate(allowed);
      if (!allowed) setStep(STATIC_STEP);
    };
    update();
    reduce?.addEventListener?.('change', update);
    return () => reduce?.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), {
      threshold: 0.2,
    });
    io.observe(node);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const onVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (!animate || !onScreen || !pageVisible) return;
    const id = window.setTimeout(() => {
      setStep((s) => (s + 1) % STEP_MS.length);
    }, STEP_MS[step]);
    return () => window.clearTimeout(id);
  }, [animate, onScreen, pageVisible, step]);

  const selected = step >= 1;
  const pressed = step === 2;
  const confirmed = step === 3;

  return (
    <div ref={rootRef} className="booking-demo" data-step={step} aria-hidden="true">
      <div className="bd-screen">
        <p className="bd-title">Book a Specific Cleaner</p>
        <p className="bd-sub">Instant booking when eligible, or a direct request.</p>

        <div className="bd-card">
          <p className="bd-label">Property</p>
          <p className="bd-strong">Ocean View Cottage</p>
          <p className="bd-muted">Kennebunkport, ME · 2 bd / 1 ba</p>
          <div className="bd-row">
            <span className="bd-chip">Turnover</span>
            <span className="bd-muted">Sat · 10:30 AM – 3:30 PM</span>
          </div>
          <div className="bd-row bd-price">
            <span className="bd-muted">Fixed price</span>
            <span className="bd-strong">$170</span>
          </div>
        </div>

        <p className="bd-label bd-gap">Select solo cleaner</p>
        <ul className="bd-list">
          {CLEANERS.map((c) => {
            const isPick = c.id === 'sarah';
            return (
              <li key={c.id} className={`bd-cleaner ${isPick && selected ? 'is-selected' : ''}`}>
                <span className={`bd-avatar ${isPick ? '' : 'is-alt'}`}>{c.initials}</span>
                <span className="bd-cleaner-text">
                  <span className="bd-strong">{c.name}</span>
                  <span className="bd-muted">{c.town}</span>
                </span>
                <span className="bd-radio" />
                {isPick && step === 0 && <span className="bd-tap" />}
              </li>
            );
          })}
        </ul>

        <div className={`bd-eligible ${selected ? 'is-on' : ''}`}>
          <span className="bd-dot" />
          Eligible for Instant Booking
        </div>

        <div className={`bd-button ${selected ? 'is-ready' : ''} ${pressed ? 'is-pressed' : ''}`}>
          Instant Book Sarah
          {pressed && <span className="bd-tap is-button" />}
        </div>
      </div>

      <div className={`bd-confirm ${confirmed ? 'is-on' : ''}`}>
        <span className="bd-check">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 12.5 4 4 8-9" />
          </svg>
        </span>
        <p className="bd-confirm-title">Booking confirmed at $170</p>
        <p className="bd-confirm-text">
          Your calendar slot is reserved and property entry details are now unlocked.
        </p>
        <div className="bd-confirm-card">
          <span className="bd-avatar">SM</span>
          <span className="bd-cleaner-text">
            <span className="bd-strong">Sarah M.</span>
            <span className="bd-muted">Sat · 10:30 AM</span>
          </span>
        </div>
      </div>
    </div>
  );
}
