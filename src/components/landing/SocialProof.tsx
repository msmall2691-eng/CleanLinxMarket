import { Star } from 'lucide-react';
import { useStaggerReveal } from '../../hooks/useScrollReveal';

const TESTIMONIALS = [
  {
    quote: 'I listed my Airbnb turnovers and had a cleaner booked within a day. The calendar sync alone saves me hours every week.',
    name: 'Sarah M.',
    role: 'STR host, Cape Cod',
    stars: 5,
  },
  {
    quote: 'I set my own rate, pick my own hours, and get paid the same week. Way better than working through an agency.',
    name: 'Daniela R.',
    role: 'Independent cleaner, Boston',
    stars: 5,
  },
  {
    quote: 'Having the door codes show up only after I hire someone gives me real peace of mind. Simple app, does what it says.',
    name: 'Jason K.',
    role: 'Homeowner, Providence',
    stars: 5,
  },
] as const;

const STATS = [
  { value: '4.9', label: 'Avg cleaner rating' },
  { value: '<24h', label: 'Avg time to first booking' },
  { value: '90%', label: 'Cleaner keep rate' },
  { value: '0%', label: 'Hidden fees' },
] as const;

export function SocialProof() {
  const cards = useStaggerReveal(3, 0);

  return (
    <section aria-label="What people are saying" className="max-w-[1100px] mx-auto px-6 pt-6 pb-10 space-y-8">
      <div className="text-center space-y-2">
        <p className="inline-flex items-center rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-accent">
          Trusted by hosts & cleaners
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-ink">
          Real people, real results.
        </h2>
      </div>

      <div ref={cards.ref}>
      <ul
        className="grid grid-cols-1 sm:grid-cols-3 gap-4"
      >
        {TESTIMONIALS.map((t, i) => (
          <li
            key={t.name}
            className="rounded-[22px] p-5 sm:p-6 bg-glass backdrop-blur-2xl border border-white/90 dark:border-white/10 transition-all duration-500 motion-reduce:transition-none"
            style={{
              opacity: cards.isVisible ? 1 : 0,
              transform: cards.isVisible ? 'translateY(0)' : 'translateY(16px)',
              transitionDelay: `${i * 120}ms`,
            }}
          >
            <div className="flex gap-0.5 mb-3" role="img" aria-label={`${t.stars} out of 5 stars`}>
              {Array.from({ length: t.stars }, (_, j) => (
                <Star key={j} className="w-4 h-4 fill-amber-400 text-amber-400" aria-hidden="true" />
              ))}
            </div>
            <blockquote className="text-sm leading-relaxed text-ink-secondary mb-4">
              &ldquo;{t.quote}&rdquo;
            </blockquote>
            <div>
              <p className="text-sm font-semibold text-ink">{t.name}</p>
              <p className="text-xs text-ink-muted">{t.role}</p>
            </div>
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
