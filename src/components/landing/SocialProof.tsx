import { Shield, Zap, Wallet } from 'lucide-react';
import { useStaggerReveal } from '../../hooks/useScrollReveal';

const VALUE_PROPS = [
  {
    text: 'Post a turnover, get matched with an ID-verified cleaner, and pay through Stripe — no phone tag, no invoicing.',
    label: 'For hosts',
    icon: Zap,
  },
  {
    text: 'Set your own rate, pick your own schedule, and get paid within two business days. No agency middleman.',
    label: 'For cleaners',
    icon: Wallet,
  },
  {
    text: 'Door codes stay locked until a cleaner is confirmed. One app for scheduling, paying, and communicating.',
    label: 'For homeowners',
    icon: Shield,
  },
] as const;

const STATS = [
  { value: '90%', label: 'Cleaner keep rate' },
  { value: '$0', label: 'Hidden fees' },
  { value: '2 days', label: 'Typical payout speed' },
  { value: '100%', label: 'ID-verified cleaners' },
] as const;

export function SocialProof() {
  const cards = useStaggerReveal(3, 0);

  return (
    <section aria-label="How LINX works for you" className="max-w-[1100px] mx-auto px-6 pt-6 pb-10 space-y-8">
      <div className="text-center space-y-2">
        <p className="inline-flex items-center rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-accent">
          Built for both sides
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-ink">
          One platform, every clean.
        </h2>
      </div>

      <div ref={cards.ref}>
      <ul
        className="grid grid-cols-1 sm:grid-cols-3 gap-4"
      >
        {VALUE_PROPS.map((v, i) => (
          <li
            key={v.label}
            className="rounded-[22px] p-5 sm:p-6 bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 transition-all duration-500 motion-reduce:transition-none"
            style={{
              opacity: cards.isVisible ? 1 : 0,
              transform: cards.isVisible ? 'translateY(0)' : 'translateY(16px)',
              transitionDelay: `${i * 120}ms`,
            }}
          >
            <v.icon className="w-6 h-6 text-accent mb-3" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-ink-secondary mb-4">
              {v.text}
            </p>
            <p className="text-sm font-semibold text-ink">{v.label}</p>
          </li>
        ))}
      </ul>
      </div>

      <ul aria-label="Key stats" className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {STATS.map((s) => (
          <li key={s.label} className="text-center rounded-2xl p-4 bg-surface-subtle/60 border border-line">
            <span className="block font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-accent">{s.value}</span>
            <span className="block text-xs font-medium text-ink-secondary mt-1">{s.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
