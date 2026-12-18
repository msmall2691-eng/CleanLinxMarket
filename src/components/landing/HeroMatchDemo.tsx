import { useEffect, useRef, useState } from 'react';
import { Check, Search, ShieldCheck, Star } from 'lucide-react';
import { FIELD_LIMITS } from '../../types/linx';
import { CleanerKitIcon, HomeHostIcon } from './LinxIcons';
import { LinxMark } from '../brand/LinxMark';

/**
 * The home page hero demo. A host browses cleaners near a rental and books one;
 * a cleaner browses open jobs nearby and claims one. A strip at the top shows
 * LINX joining the two sides. Sample data only: names, towns and prices are
 * made up and labelled Sample, initials stand in for photos so no made-up
 * person is shown as real, and the $170 turnover matches the sample used in BookingDemo.
 *
 * The first row slowly steps through its states (ask, waiting, confirmed).
 * Under reduced motion it holds on "confirmed". It pauses when off screen.
 */
export type HeroDemoRole = 'host' | 'cleaner';

const STEP_MS = [2200, 1600, 2600] as const;
const STATIC_STEP = 2;

const JOB_PRICE = 170;
const CLEANER_KEEPS = Math.round((JOB_PRICE * (100 - FIELD_LIMITS.flatCleanerFeePct)) / 100);

const CLEANERS = [
  { initials: 'SM', name: 'Sarah M.', where: 'Biddeford · 6 mi', rating: '4.9', free: 'Available tomorrow', price: `$${JOB_PRICE}` },
  { initials: 'JR', name: 'Jess R.', where: 'Saco · 8 mi', rating: '5.0', free: 'Available tomorrow', price: '$180' },
  { initials: 'AL', name: 'Ana L.', where: 'Wells · 11 mi', rating: '4.8', free: 'Available Sunday', price: '$165' },
] as const;

const HOST_STEPS = ['Find a cleaner', 'Book in a tap', 'Track the clean'] as const;
const CLEANER_STEPS = ['Find a job', 'Claim it', 'Get paid'] as const;

const JOBS = [
  { title: 'Beach Road Suite', where: 'Kennebunk · 2 bd / 1 ba', when: 'Sat 10 AM to 4 PM', keep: `$${CLEANER_KEEPS}` },
  { title: 'Pine Street Cottage', where: 'Saco · 3 bd / 2 ba', when: 'Sun 11 AM to 3 PM', keep: '$198' },
  { title: 'Harbor Loft', where: 'Portland · 1 bd / 1 ba', when: 'Mon 10 AM to 2 PM', keep: '$117' },
] as const;

export function HeroMatchDemo({ role }: { role: HeroDemoRole }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [animate, setAnimate] = useState(false);
  const [onScreen, setOnScreen] = useState(true);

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
    const io = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold: 0.2 });
    io.observe(node);
    return () => io.disconnect();
  }, []);

  // Start the little story over whenever the visitor switches sides.
  useEffect(() => {
    setStep(animate ? 0 : STATIC_STEP);
  }, [role, animate]);

  useEffect(() => {
    if (!animate || !onScreen) return;
    const id = window.setTimeout(() => setStep((s) => (s + 1) % STEP_MS.length), STEP_MS[step]);
    return () => window.clearTimeout(id);
  }, [animate, onScreen, step]);

  const isHost = role === 'host';
  const done = step === 2;

  const actionLabel = isHost
    ? step === 0 ? 'Book' : step === 1 ? 'Asking' : 'Booked'
    : step === 0 ? 'Claim' : step === 1 ? 'Sending' : 'Confirmed';

  return (
    <div ref={rootRef} className="relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 rounded-[40px] blur-3xl opacity-70"
        style={{
          background:
            'radial-gradient(60% 60% at 70% 30%, var(--linx-ambient-a), transparent 70%), radial-gradient(50% 50% at 20% 80%, var(--linx-ambient-b), transparent 70%)',
        }}
      />

      <div aria-hidden="true" className="relative soft-card rounded-[28px] p-3 sm:p-4">
        {/* Who LINX connects */}
        <div className="flex items-center gap-2 rounded-2xl bg-surface-subtle/70 px-3 py-2.5">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${isHost ? 'bg-accent text-white' : 'bg-surface-solid text-ink-secondary border border-line'}`}>
            <HomeHostIcon className="w-3.5 h-3.5" />
            Hosts
          </span>
          <span className="relative flex-1 h-px bg-accent opacity-40">
            <LinxMark className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-lg shadow-xs" />
          </span>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${!isHost ? 'bg-accent text-white' : 'bg-surface-solid text-ink-secondary border border-line'}`}>
            <CleanerKitIcon className="w-3.5 h-3.5" />
            Cleaners
          </span>
        </div>

        {/* Search bar */}
        <div className="mt-3 flex items-center gap-2 rounded-2xl border border-line bg-surface-solid px-3 py-2.5">
          <Search className="w-4 h-4 text-ink-muted shrink-0" />
          <span className="text-sm font-medium text-ink truncate">
            {isHost ? 'Cleaners near Kennebunk, ME' : 'Open jobs near Biddeford, ME'}
          </span>
          <span className="ml-auto rounded-full border border-line px-2 py-0.5 text-xs font-medium text-ink-muted whitespace-nowrap">
            Sample
          </span>
        </div>

        <ul key={role} className="mt-2 space-y-2 audience-swap">
          {(isHost ? CLEANERS : JOBS).map((row, i) => {
            const first = i === 0;
            const lead = 'initials' in row ? row.name : row.title;
            const sub = row.where;
            const third = 'initials' in row ? null : row.when;
            const amount = 'initials' in row ? row.price : row.keep;
            return (
              <li
                key={lead}
                className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 transition-colors duration-500 ${
                  first && done
                    ? 'border-accent/50 bg-accent-soft'
                    : 'border-line-soft bg-surface-solid/70'
                }`}
              >
                {'initials' in row ? (
                  <span className="relative w-10 h-10 rounded-full bg-gradient-to-br from-accent-soft to-surface-subtle text-accent text-sm font-semibold flex items-center justify-center shrink-0">
                    {row.initials}
                    <ShieldCheck className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-surface-solid text-accent p-px" />
                  </span>
                ) : (
                  <span className="w-10 h-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                    <HomeHostIcon className="w-5 h-5" />
                  </span>
                )}
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <span className="truncate">{lead}</span>
                    {'initials' in row && (
                      <span className="inline-flex items-center rounded-full bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent whitespace-nowrap">
                        {row.free}
                      </span>
                    )}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-ink-muted mt-0.5 min-w-0">
                    {'initials' in row && (
                      <>
                        <Star className="w-3 h-3 text-accent fill-current shrink-0" />
                        <span className="font-semibold text-ink-secondary">{row.rating}</span>
                        <span>·</span>
                      </>
                    )}
                    <span className="truncate">{third ? `${sub} · ${third}` : sub}</span>
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold text-ink">{amount}</p>
                  {first ? (
                    <span
                      className={`mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors duration-500 ${
                        step === 1
                          ? 'bg-surface-subtle text-ink-secondary border border-line'
                          : 'bg-accent text-white'
                      }`}
                    >
                      {done && <Check className="w-3 h-3" />}
                      {actionLabel}
                    </span>
                  ) : (
                    <p className="text-xs text-ink-muted mt-1">{isHost ? 'per clean' : 'you keep'}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {/* How it works, in three steps that follow the demo */}
        <ol className="mt-3 grid grid-cols-3 gap-2">
          {(isHost ? HOST_STEPS : CLEANER_STEPS).map((label, i) => (
            <li
              key={label}
              className={`flex items-center gap-2 rounded-2xl px-2.5 py-2 text-xs font-semibold transition-colors duration-500 motion-reduce:transition-none ${
                i === step ? 'bg-accent text-white' : 'bg-surface-subtle/70 text-ink-secondary'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 tabular-nums ${
                  i === step ? 'bg-white/25' : 'bg-surface-solid border border-line'
                }`}
              >
                {i + 1}
              </span>
              <span className="truncate">{label}</span>
            </li>
          ))}
        </ol>
      </div>

      {/* The other side hears about it right away */}
      <div
        aria-hidden="true"
        className={`absolute -bottom-4 right-4 sm:right-6 soft-card rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 max-w-[260px] transition-all duration-500 motion-reduce:transition-none ${
          done ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
        }`}
      >
        <span className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
          <Check className="w-4 h-4" />
        </span>
        <p className="text-xs leading-snug text-ink">
          <span className="font-semibold">
            {isHost ? 'Sarah accepted your clean' : "You're booked for Saturday"}
          </span>
          <br />
          <span className="text-ink-muted">
            {isHost ? 'Door code shared only with Sarah' : `Paid through Stripe · you keep $${CLEANER_KEEPS}`}
          </span>
        </p>
      </div>

      <p className="sr-only">
        {isHost
          ? `A sample of the LINX app: a host searches for cleaners near Kennebunk, Maine, sees three sample ID-checked cleaners with ratings, prices and when each is available, and books Sarah for a Saturday turnover at $${JOB_PRICE}.`
          : `A sample of the LINX app: a cleaner browses open jobs near Biddeford, Maine, claims a Saturday turnover in Kennebunk, and keeps $${CLEANER_KEEPS} of the $${JOB_PRICE} job.`}
      </p>
    </div>
  );
}
