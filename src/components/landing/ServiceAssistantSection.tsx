import { useState, type FormEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Loader2, Search } from 'lucide-react';

interface AssistantTownCheck {
  query: string;
  matchedTown: string | null;
  supported: boolean;
  suggestions: string[];
}

interface AssistantResponse {
  answer: string;
  townCheck: AssistantTownCheck | null;
  suggestedAction: 'quote' | 'nearby' | 'pricing' | 'cleaners' | 'none';
}

interface ServiceAssistantSectionProps {
  onOpenQuote: (town?: string) => void;
  onJumpNearby: () => void;
  onOpenPricing: () => void;
  onStartCleaner: () => void;
}

const STARTER_PROMPTS = [
  'Do you service Portland, ME?',
  "What's included in a deep clean?",
  'How do cleaner payouts work?',
  'How does Airbnb turnover sync work?',
] as const;

export function ServiceAssistantSection({
  onOpenQuote,
  onJumpNearby,
  onOpenPricing,
  onStartCleaner,
}: ServiceAssistantSectionProps) {
  const prefersReduced = useReducedMotion();
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AssistantResponse | null>(null);

  const ask = async (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed.length < 3) {
      setError('Enter a short question (for example, "Do you service Saco, ME?").');
      return;
    }
    setQuestion(trimmed);
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const resp = await fetch('/api/public/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed }),
      });
      const data = (await resp.json().catch(() => ({}))) as Partial<AssistantResponse> & {
        error?: string;
      };
      if (!resp.ok) {
        setError(data.error || 'Could not answer that question right now. Please try again.');
        return;
      }
      if (!data.answer) {
        setError('No response was returned. Please try rephrasing your question.');
        return;
      }
      setResult({
        answer: data.answer,
        townCheck: data.townCheck ?? null,
        suggestedAction: data.suggestedAction ?? 'none',
      });
    } catch {
      setError('Could not reach the assistant right now. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  const actionMeta = (() => {
    if (!result) return null;
    if (result.suggestedAction === 'nearby') {
      return {
        label: result.townCheck?.matchedTown
          ? `Check ${result.townCheck.matchedTown} on the map`
          : 'Check coverage near you',
        onClick: onJumpNearby,
      };
    }
    if (result.suggestedAction === 'quote') {
      return {
        label: 'Open Quote Wizard',
        onClick: () => onOpenQuote(result.townCheck?.matchedTown ?? undefined),
      };
    }
    if (result.suggestedAction === 'pricing') {
      return { label: 'View full pricing', onClick: onOpenPricing };
    }
    if (result.suggestedAction === 'cleaners') {
      return { label: 'Join as a cleaner', onClick: onStartCleaner };
    }
    return null;
  })();

  return (
    <section
      id="ask"
      aria-labelledby="ask-heading"
      className="max-w-[1216px] mx-auto px-5 sm:px-6 py-12 sm:py-16 scroll-mt-24"
    >
      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: prefersReduced ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-3xl border border-line bg-surface-solid p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-8 lg:gap-12 items-start"
      >
        <div className="space-y-3">
          <p className="text-xs font-semibold text-accent">
            Instant answers · Powered by live directory data
          </p>
          <h2
            id="ask-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink leading-tight"
          >
            Ask about coverage, scope, or fees.
          </h2>
          <p className="text-sm sm:text-base text-ink-secondary leading-relaxed max-w-md">
            Check whether a town is in our directory, compare what is included in a deep clean versus a rental turnover, or verify cleaner payout rules.
          </p>

          <div className="pt-2 flex flex-wrap gap-x-4 gap-y-2 text-xs">
            {STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={loading}
                onClick={() => void ask(prompt)}
                className="text-ink-secondary hover:text-accent underline underline-offset-4 decoration-line-strong hover:decoration-accent transition-colors text-left cursor-pointer disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="linx-ask-field flex items-center gap-3 rounded-xl border border-line bg-surface-subtle/60 px-4 py-2 min-h-14">
              <Search className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask: Do you service Kennebunk, ME? or What is in a deep clean?"
                aria-label="Ask a question about CleanLinx services"
                className="flex-1 min-w-0 bg-transparent text-sm sm:text-base text-ink placeholder:text-ink-muted outline-none"
                maxLength={400}
              />
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center justify-center gap-1.5 min-h-10 px-4 py-2 rounded-xl bg-cta hover:bg-cta-hover text-cta-ink text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Checking</span>
                  </>
                ) : (
                  <span>Ask</span>
                )}
              </button>
            </div>
          </form>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-line bg-surface-subtle px-4 py-3 text-sm text-ink-secondary"
            >
              {error}
            </div>
          )}

          {result && (
            <motion.div
              initial={prefersReduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReduced ? 0 : 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="rounded-xl border border-line bg-surface-solid p-5 space-y-3"
              aria-live="polite"
            >
              {result.townCheck && (
                <p className="text-xs font-medium text-ink-muted">
                  Town lookup: {result.townCheck.matchedTown ?? result.townCheck.query}
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className={result.townCheck.supported ? 'text-success' : 'text-ink-secondary'}>
                    {result.townCheck.supported ? 'In directory' : 'Confirm city & state'}
                  </span>
                </p>
              )}

              <p className="text-sm leading-relaxed text-ink whitespace-pre-line">
                {result.answer}
              </p>

              {actionMeta && (
                <button
                  type="button"
                  onClick={actionMeta.onClick}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-accent-hover transition-colors cursor-pointer"
                >
                  {actionMeta.label}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </motion.div>
          )}
        </div>
      </motion.div>
    </section>
  );
}
