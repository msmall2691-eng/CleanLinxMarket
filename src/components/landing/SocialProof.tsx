import { motion, useReducedMotion } from 'motion/react';
import { FIELD_LIMITS } from '../../types/linx';
import { AnimatedCounter } from './AnimatedCounter';

const GUARANTEES = [
  {
    index: '01',
    title: 'For rental hosts',
    text: 'Airbnb and VRBO checkouts sync into turnover requests with backup cleaner hand-offs, room photo proof, and $0 per-booking fees on the monthly plan.',
  },
  {
    index: '02',
    title: 'For independent cleaners',
    text: `Set your own rate, choose jobs near your town, keep ${100 - FIELD_LIMITS.flatCleanerFeePct}% of every booking plus 100% of tips, and receive payouts through Stripe Connect.`,
  },
  {
    index: '03',
    title: 'For homeowners',
    text: `Book a one-time or recurring home clean at a flat $${FIELD_LIMITS.residentialPerJobFee} fee (or $${FIELD_LIMITS.residentialHomePassMonthly}/mo Home Pass). Door codes remain locked until a cleaner is hired.`,
  },
] as const;

const METRICS = [
  { value: 100 - FIELD_LIMITS.flatCleanerFeePct, prefix: '', suffix: '%', label: 'Cleaner keep rate', detail: '100% of tips go directly to the cleaner' },
  { value: 0, prefix: '$', suffix: '', label: 'Hidden markups', detail: 'Flat host fees shown before checkout' },
  { value: 2, prefix: '', suffix: ' days', label: 'Typical payout speed', detail: 'Direct Stripe Connect deposit after completion' },
  { value: 100, prefix: '', suffix: '%', label: 'ID-reviewed pros', detail: 'Government ID verified before bidding' },
] as const;

export function SocialProof() {
  const prefersReduced = useReducedMotion();

  return (
    <section
      aria-label="Platform guarantees and economics"
      className="max-w-[1216px] mx-auto px-5 sm:px-6 py-12 sm:py-16 space-y-10"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-line pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-accent">
            Built for both sides · Direct economics
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">
            One platform, clear terms.
          </h2>
        </div>
        <p className="text-sm text-ink-secondary max-w-sm">
          Every rate, payout split, and verification step is enforced inside the platform before money changes hands.
        </p>
      </div>

      {/* 4-column unboxed tabular metric row separated by subtle hairlines */}
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-8">
        {METRICS.map((m, i) => (
          <motion.div
            key={m.label}
            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{
              duration: prefersReduced ? 0 : 0.4,
              delay: prefersReduced ? 0 : i * 0.06,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="space-y-1"
          >
            <dt className="text-xs font-medium text-ink-muted">{m.label}</dt>
            <dd className="linx-kpi text-3xl sm:text-4xl font-semibold text-ink tabular-nums">
              <AnimatedCounter
                value={m.value}
                prefix={m.prefix}
                suffix={m.suffix}
                delay={i * 0.08}
                duration={1.1}
              />
            </dd>
            <p className="text-xs text-ink-secondary leading-relaxed">{m.detail}</p>
          </motion.div>
        ))}
      </dl>

      {/* Numbered editorial columns (no pill sandwiches, no heavy shadows) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-4 border-t border-line-soft">
        {GUARANTEES.map((g, i) => (
          <motion.div
            key={g.index}
            initial={prefersReduced ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{
              duration: prefersReduced ? 0 : 0.4,
              delay: prefersReduced ? 0 : i * 0.08,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="space-y-2"
          >
            <h3 className="font-display text-lg font-semibold text-ink">
              {g.index}. {g.title}
            </h3>
            <p className="text-sm leading-relaxed text-ink-secondary">{g.text}</p>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
