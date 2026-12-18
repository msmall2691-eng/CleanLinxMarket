import { ChevronDown } from 'lucide-react';
import { FIELD_LIMITS } from '../../types/linx';

interface FaqItem {
  q: string;
  a: string;
}

interface FaqGroup {
  title: string;
  items: FaqItem[];
}

const cleanerKeepPct = 100 - FIELD_LIMITS.flatCleanerFeePct;

// Every answer here is backed by the app's code (server/stripeService.ts,
// server/marketplaceService.ts, firestore.rules and FIELD_LIMITS). Keep it that way:
// don't add a promise, such as a payout date, that the app doesn't enforce.
export const FAQ_GROUPS: FaqGroup[] = [
  {
    title: 'Fees',
    items: [
      {
        q: 'What does LINX cost if I need a cleaner?',
        a: `There's no subscription. Each booking has a flat $${FIELD_LIMITS.residentialPerJobFee} LINX fee, whatever the size of the clean. If you book often, the $${FIELD_LIMITS.residentialHomePassMonthly}/month Home Pass brings that fee to $0.`,
      },
      {
        q: 'What do short-term rental hosts pay?',
        a: `$${FIELD_LIMITS.strMonthlyFeePerProperty} a month for each rental property, with no LINX booking fee on top. You pay your cleaner's price for each turnover.`,
      },
      {
        q: 'What do cleaners pay?',
        a: `Nothing to join, and no subscription or lead fees. LINX keeps ${FIELD_LIMITS.flatCleanerFeePct}% of each paid job, so you keep ${cleanerKeepPct}%.`,
      },
      {
        q: 'Do tips have a fee?',
        a: 'No. Tips go through Stripe to your cleaner with a $0 LINX fee, so the cleaner gets all of it.',
      },
    ],
  },
  {
    title: 'Payments and payouts',
    items: [
      {
        q: 'How do I pay for a cleaning?',
        a: "By card, through Stripe's secure checkout, once a cleaner is confirmed for your job. You can pay any time from then until after the clean is done.",
      },
      {
        q: 'How do cleaners get paid?',
        a: `Connect a Stripe account from your LINX profile. When a customer pays, your share (the job price minus the ${FIELD_LIMITS.flatCleanerFeePct}% fee) goes straight to your Stripe account, and Stripe sends it to your bank on your account's payout schedule.`,
      },
      {
        q: "What if a cleaner hasn't set up payouts yet?",
        a: "The customer can't pay for that job until the cleaner finishes Stripe payout setup, so a cleaner's pay never gets stuck on LINX.",
      },
    ],
  },
  {
    title: 'Vetting and safety',
    items: [
      {
        q: 'How are cleaners checked?',
        a: "Every cleaner uploads a photo of a government ID, and the LINX team reviews it. A cleaner can't apply to or accept jobs until their ID is approved.",
      },
      {
        q: 'What about background checks and insurance?',
        a: "They're optional. A background or insurance badge shows on a cleaner's profile only after it's verified, and cleaners can't switch a badge on themselves.",
      },
      {
        q: 'Who can see my address and door code?',
        a: 'Only you and the cleaner you hire. The cleaner can see them only once they are hired for that job.',
      },
      {
        q: 'Where does LINX work?',
        a: 'In towns across New England: Maine, New Hampshire, Vermont, Massachusetts, Rhode Island and Connecticut.',
      },
    ],
  },
];

function faqJsonLd(): string {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ_GROUPS.flatMap((g) =>
      g.items.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      }))
    ),
  };
  // Escape "<" so the text can never close the script tag.
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function FaqSection() {
  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="max-w-[1120px] mx-auto px-6 pt-10 sm:pt-14 pb-6 scroll-mt-20"
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: faqJsonLd() }} />
      <div className="max-w-2xl">
        <p className="inline-flex items-center rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-accent">
          Questions
        </p>
        <h2
          id="faq-heading"
          className="linx-hero-title mt-3 text-3xl sm:text-4xl leading-tight font-semibold text-ink"
        >
          Fees, payouts and safety, answered.
        </h2>
      </div>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-3 gap-5">
        {FAQ_GROUPS.map((group) => (
          <div key={group.title} className="soft-card rounded-[24px] p-2 sm:p-3">
            <h3 className="px-3 pt-3 pb-2 font-display text-lg font-semibold text-ink">
              {group.title}
            </h3>
            <ul className="divide-y divide-line">
              {group.items.map((item) => (
                <li key={item.q}>
                  <details className="faq-item group">
                    <summary className="flex cursor-pointer list-none items-start justify-between gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-ink hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      <span>{item.q}</span>
                      <ChevronDown
                        className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180 motion-reduce:transition-none"
                        aria-hidden="true"
                      />
                    </summary>
                    <p className="px-3 pb-4 text-sm leading-relaxed text-ink-secondary">{item.a}</p>
                  </details>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
