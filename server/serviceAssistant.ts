import { GoogleGenAI } from '@google/genai';
import { FIELD_LIMITS } from '../src/types/linx.ts';
import { lookup as lookupTownCoords, search as searchTowns } from './townDirectory.ts';

let sharedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!sharedClient) {
    sharedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return sharedClient;
}

export interface AssistantTownCheck {
  query: string;
  matchedTown: string | null;
  supported: boolean;
  suggestions: string[];
}

export interface ServiceAssistantResponse {
  answer: string;
  townCheck: AssistantTownCheck | null;
  suggestedAction: 'quote' | 'nearby' | 'pricing' | 'cleaners' | 'none';
}

const SERVICE_CLEAN_SCOPES = `
Official LINX Cleaning Scopes & Facts:
- Standard Home Clean: Dusting, vacuuming, mopping all floors, sanitizing kitchen counters/exterior appliances/sink, cleaning bathroom vanities/mirrors/toilets/showers, emptying trash. Flat $${FIELD_LIMITS.residentialPerJobFee} LINX booking fee per clean, or $${FIELD_LIMITS.residentialHomePassMonthly}/month Home Pass for unlimited $0-fee bookings.
- Deep Clean (1.45x base estimate): Everything in a standard clean plus baseboards, door frames, window sills, heavy shower/tub descaling, backsplash & cabinet fronts, and high-touch trim detailing.
- Short-Term Rental Turnover: Hotel-style reset between guest stays — bed stripping & fresh linens, restock check & "running low" supply notes, bathroom/kitchen sanitization, floor reset, trash out, and room-by-room completion photos. Syncs with Airbnb/VRBO iCal and Google Calendar. $${FIELD_LIMITS.strMonthlyFeePerProperty}/property/month subscription ($0 booking fee per turnover).
- Move-Out Clean (1.55x base estimate): Comprehensive empty-home reset including interior surfaces, baseboards, fixtures, kitchen/bath detailing, and floors ready for handover.
- Cleaner Payouts & Vetting: Free to join, zero lead fees, zero subscription. Cleaners keep ${100 - FIELD_LIMITS.flatCleanerFeePct}% of every job (${FIELD_LIMITS.flatCleanerFeePct}% flat LINX fee) and 100% of tips. Paid directly through Stripe Connect (typically 2 business days after completion depending on Stripe bank schedule). Every cleaner completes government ID review before they can apply to or accept jobs. Optional background check and insurance badges are shown only after verification.
- Privacy & Access: Property street address and door/lockbox codes remain hidden until a cleaner is officially hired for that job.
- Coverage Area: LINX supports every US town in its directory, with strong local density across New England (Maine, New Hampshire, Vermont, Massachusetts, Rhode Island, Connecticut). Users can check open jobs or ID-verified cleaners within 25 miles of any town via the "Look near you" map.
`.trim();

/** Extract a candidate town/location phrase from natural language questions if present. */
function detectLocationPhrase(question: string): string | null {
  const patterns = [
    /\b(?:service|cover|clean|work|available|operate)\s+(?:in|near|around|at)\s+([A-Za-z][A-Za-z\s.'-]{1,40}(?:,\s*[A-Za-z]{2})?)/i,
    /\b(?:in|near|around)\s+([A-Z][A-Za-z\s.'-]{1,35}(?:,\s*[A-Z]{2})?)/,
  ];
  for (const re of patterns) {
    const match = re.exec(question);
    if (!match?.[1]) continue;
    const cleaned = match[1]
      .replace(/[?.!,;:]+$/g, '')
      .replace(/\b(area|right now|today|tomorrow|please|too|yet)\b/gi, '')
      .trim();
    if (cleaned.length >= 3) return cleaned;
  }
  return null;
}

function checkTownAvailability(question: string): AssistantTownCheck | null {
  const candidate = detectLocationPhrase(question);
  if (!candidate) return null;

  const exact = lookupTownCoords(candidate);
  const suggestions = searchTowns(candidate, 4);
  const matchedTown = exact ? candidate : suggestions[0] ?? null;

  return {
    query: candidate,
    matchedTown,
    supported: Boolean(matchedTown),
    suggestions,
  };
}

function inferSuggestedAction(
  question: string,
  townCheck: AssistantTownCheck | null
): ServiceAssistantResponse['suggestedAction'] {
  const q = question.toLowerCase();
  if (townCheck || /\b(service|cover|town|city|near me|area|location|maine|nh|vt|ma|ri|ct|portland|boston|saco)\b/.test(q)) {
    return 'nearby';
  }
  if (/\b(quote|cost|price|how much|estimate|rate|bedroom|bath)\b/.test(q)) {
    return 'quote';
  }
  if (/\b(fee|subscription|home pass|str|airbnb fee|pricing|plan|monthly)\b/.test(q)) {
    return 'pricing';
  }
  if (/\b(cleaner|payout|earn|stripe|tip|join|work|id check|background)\b/.test(q)) {
    return 'cleaners';
  }
  return 'none';
}

export class ServiceAssistantError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'ServiceAssistantError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function answerServiceQuestion(rawQuestion: string): Promise<ServiceAssistantResponse> {
  const question = rawQuestion.trim().slice(0, 400);
  if (question.length < 3) {
    throw new ServiceAssistantError(400, 'QUESTION_TOO_SHORT', 'Please enter a short question (at least 3 characters).');
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw new ServiceAssistantError(
      503,
      'GEMINI_NOT_CONFIGURED',
      'The AI assistant is not configured yet. Set GEMINI_API_KEY in Settings > Secrets to enable live answers.'
    );
  }

  const townCheck = checkTownAvailability(question);
  const townContext = townCheck
    ? `\nLive US Town Directory Check for "${townCheck.query}": ${
        townCheck.supported
          ? `Found matching town(s): ${townCheck.suggestions.length > 0 ? townCheck.suggestions.join(', ') : townCheck.matchedTown}. LINX supports this town and shows live listings within 25 miles in the Look Near You section.`
          : 'No exact town match found in the directory lookup. Ask the user to include the city and 2-letter state (for example, "Portland, ME").'
      }`
    : '';

  const systemInstruction = [
    'You are the concise, helpful concierge for LINX, a direct cleaning marketplace across New England and US towns.',
    'Answer strictly using the provided LINX facts and town directory check. Never invent prices, phone numbers, fake review scores, guaranteed availability, or unverified promises.',
    'Keep answers clear, direct, and easy to scan in 2 to 4 short sentences (or up to 4 short bullet points for clean checklists). Use plain language with no markdown headings.',
    'If the user asks about a specific town, confirm whether it appears in the directory check and point them to the Look Near You section or Get a Quote wizard.',
    SERVICE_CLEAN_SCOPES,
    townContext,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: question,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const answer = (interaction.output_text || '').trim();
    if (!answer) {
      throw new ServiceAssistantError(
        502,
        'EMPTY_AI_RESPONSE',
        'Could not generate an answer right now. Please try rephrasing your question.'
      );
    }

    return {
      answer,
      townCheck,
      suggestedAction: inferSuggestedAction(question, townCheck),
    };
  } catch (err: unknown) {
    if (err instanceof ServiceAssistantError) throw err;
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: unknown }).status)
        : 0;
    const message = err instanceof Error ? err.message : '';
    if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(message)) {
      throw new ServiceAssistantError(
        429,
        'AI_QUOTA_EXCEEDED',
        'The AI assistant hit a temporary rate limit. Please try again shortly.'
      );
    }
    if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(message)) {
      throw new ServiceAssistantError(
        503,
        'AI_AUTH_ERROR',
        'The AI assistant key needs attention in Settings > Secrets.'
      );
    }
    console.error('[LINX Assistant] Gemini interaction failed:', message || err);
    throw new ServiceAssistantError(
      502,
      'AI_UPSTREAM_ERROR',
      'Could not reach the assistant right now. Please try again in a moment.'
    );
  }
}
