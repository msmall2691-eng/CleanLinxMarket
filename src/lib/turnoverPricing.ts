import {
  FIELD_LIMITS,
  type CleanType,
  type JobUrgency,
  type PropertyType,
} from '../types/linx.ts';

export interface TurnoverWindowInput {
  checkoutDate: string; // YYYY-MM-DD
  checkoutTime: string; // HH:mm 24h (e.g., "10:00")
  nextCheckinDate: string | null; // YYYY-MM-DD or null if no incoming guest
  nextCheckinTime: string; // HH:mm 24h (e.g., "16:00")
  entryBufferMinutes?: number;
  exitBufferMinutes?: number;
  beds: number;
  baths: number;
  sqft: number;
}

export interface TurnoverWindowCalculation {
  timeWindow: string;
  startTimeLabel: string;
  endTimeLabel: string;
  startMinutes: number;
  endMinutes: number;
  availableMinutes: number;
  availableLabel: string;
  estimatedCleanMinutes: number;
  estimatedHours: number;
  estimatedLabel: string;
  sameDayFlip: boolean;
  tightTurn: boolean;
  windowTooTight: boolean;
  recommendedUrgency: JobUrgency;
  recommendedBonusUsd: number;
  guestCheckoutNote: string;
}

export interface PropertyPricingBreakdown {
  baseRate: number;
  urgencyBonus: number;
  postedPrice: number;
  suggestedSizeRate: number;
  cleanerFeePct: number;
  cleanerFeeUsd: number;
  cleanerNetUsd: number;
  estimatedCleanMinutes: number;
  estimatedCleanLabel: string;
  estimatedHourlyNetUsd: number;
  hostPlanSummary: string;
  hostPlanSubtext: string;
}

export function parseTimeToMinutes(hhmm: string, fallbackMinutes: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return fallbackMinutes;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallbackMinutes;
  }
  return h * 60 + m;
}

export function formatMinutesTo12h(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h24 = Math.floor(clamped / 60);
  const mins = clamped % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${period}`;
}

export function formatDurationMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function estimateCleanMinutes(
  beds: number,
  baths: number,
  sqft: number,
  cleanType: CleanType = 'turnover'
): number {
  const safeBeds = Math.max(0, Math.min(20, Number(beds) || 0));
  const safeBaths = Math.max(0, Math.min(20, Number(baths) || 0));
  const safeSqft = Math.max(150, Math.min(30000, Number(sqft) || 1200));

  const raw = 60 + safeBeds * 32 + safeBaths * 28 + (safeSqft / 650) * 20;
  const typeMultiplier =
    cleanType === 'deep' || cleanType === 'move_out'
      ? 1.35
      : cleanType === 'commercial'
        ? 1.15
        : cleanType === 'standard'
          ? 0.95
          : 1.0;

  const rounded15 = Math.round((raw * typeMultiplier) / 15) * 15;
  return Math.max(90, Math.min(480, rounded15));
}

export function calculateTurnoverWindow(
  input: TurnoverWindowInput
): TurnoverWindowCalculation {
  const entryBuffer = Math.max(0, Math.min(120, input.entryBufferMinutes ?? 30));
  const exitBuffer = Math.max(0, Math.min(120, input.exitBufferMinutes ?? 30));

  const checkoutMins = parseTimeToMinutes(input.checkoutTime, 10 * 60);
  const nextCheckinMins = parseTimeToMinutes(input.nextCheckinTime, 16 * 60);

  const estimatedCleanMinutes = estimateCleanMinutes(
    input.beds,
    input.baths,
    input.sqft,
    'turnover'
  );
  const estimatedHours = Math.round((estimatedCleanMinutes / 60) * 10) / 10;

  const startMinutes = Math.min(20 * 60, checkoutMins + entryBuffer);

  const hasNextCheckin = Boolean(
    input.nextCheckinDate && input.nextCheckinDate >= input.checkoutDate
  );
  const sameDayFlip = Boolean(
    input.nextCheckinDate && input.nextCheckinDate === input.checkoutDate
  );

  let endMinutes: number;
  let availableMinutes: number;

  if (sameDayFlip) {
    const hardStop = nextCheckinMins - exitBuffer;
    availableMinutes = Math.max(0, hardStop - startMinutes);
    endMinutes = Math.max(startMinutes + 60, hardStop);
  } else {
    // Open afternoon target (gives cleaner comfortable cushion beyond estimated clean time)
    const targetEnd = Math.max(
      startMinutes + estimatedCleanMinutes + 45,
      Math.min(16 * 60 + 30, startMinutes + 300)
    );
    endMinutes = Math.min(20 * 60 + 30, targetEnd);
    availableMinutes = endMinutes - startMinutes;
  }

  const tightTurn = sameDayFlip && availableMinutes <= estimatedCleanMinutes + 45;
  const windowTooTight = sameDayFlip && availableMinutes < estimatedCleanMinutes;

  const recommendedUrgency: JobUrgency = sameDayFlip
    ? tightTurn
      ? 'rush'
      : 'same_day'
    : 'standard';

  const recommendedBonusUsd =
    recommendedUrgency === 'rush' ? 40 : recommendedUrgency === 'same_day' ? 25 : 0;

  const startTimeLabel = formatMinutesTo12h(startMinutes);
  const endTimeLabel = formatMinutesTo12h(endMinutes);
  const timeWindow = `${startTimeLabel} – ${endTimeLabel}`;

  const checkoutLabel = formatMinutesTo12h(checkoutMins);
  const nextCheckinLabel = formatMinutesTo12h(nextCheckinMins);

  let guestCheckoutNote: string;
  if (sameDayFlip) {
    guestCheckoutNote = `Checkout ${checkoutLabel} · Next guest ${nextCheckinLabel} same day (${entryBuffer}m buffer)`;
  } else if (hasNextCheckin && input.nextCheckinDate) {
    guestCheckoutNote = `Checkout ${checkoutLabel} · Next arrival ${input.nextCheckinDate} at ${nextCheckinLabel}`;
  } else {
    guestCheckoutNote = `Checkout ${checkoutLabel} · Open afternoon turnover window`;
  }

  return {
    timeWindow,
    startTimeLabel,
    endTimeLabel,
    startMinutes,
    endMinutes,
    availableMinutes,
    availableLabel: formatDurationMinutes(availableMinutes),
    estimatedCleanMinutes,
    estimatedHours,
    estimatedLabel: formatDurationMinutes(estimatedCleanMinutes),
    sameDayFlip,
    tightTurn,
    windowTooTight,
    recommendedUrgency,
    recommendedBonusUsd,
    guestCheckoutNote,
  };
}

/** The clean type a property's posts default to when the host has not picked one. */
export function defaultCleanTypeForProperty(propertyType: PropertyType | undefined): CleanType {
  return propertyType === 'airbnb_str'
    ? 'turnover'
    : propertyType === 'commercial'
      ? 'commercial'
      : 'standard';
}

export interface SuggestedPriceInput {
  beds: number;
  baths: number;
  sqft: number;
  cleanType?: CleanType;
  frequency?: CleanFrequency;
}

/**
 * THE single source of a suggested clean price for a home of a given size.
 * Every default, prefill, "Est. $X" button, estimator headline and low-price
 * warning in the app must derive from this so a host never sees two numbers
 * for one property. It is the estimator's recommended figure with no
 * surcharges (same-day, linens, pets) applied.
 */
export function suggestedPriceUsd(input: SuggestedPriceInput): number {
  return calculateInstantQuote({
    beds: input.beds,
    baths: input.baths,
    sqft: input.sqft,
    cleanType: input.cleanType ?? 'standard',
    frequency: input.frequency ?? 'one_time',
  }).recommendedUsd;
}

/** Suggested price for a saved property, keyed on its own size and type. */
export function suggestedPropertyPriceUsd(
  prop: { beds: number; baths: number; sqft: number; propertyType?: PropertyType },
  cleanType?: CleanType
): number {
  return suggestedPriceUsd({
    beds: prop.beds,
    baths: prop.baths,
    sqft: prop.sqft,
    cleanType: cleanType ?? defaultCleanTypeForProperty(prop.propertyType),
  });
}

/** Positional alias of suggestedPriceUsd kept for existing call sites. */
export function suggestPropertyRateUsd(
  beds: number,
  baths: number,
  sqft: number,
  cleanType: CleanType = 'turnover'
): number {
  return suggestedPriceUsd({ beds, baths, sqft, cleanType });
}

export function calculatePropertyPricing(
  prop: {
    beds: number;
    baths: number;
    sqft: number;
    propertyType: PropertyType;
    defaultPrice: number;
  },
  options?: {
    urgency?: JobUrgency;
    customBonusUsd?: number;
    overrideBaseRate?: number;
    cleanType?: CleanType;
  }
): PropertyPricingBreakdown {
  const baseRate = Math.max(
    30,
    Math.min(5000, Math.round(options?.overrideBaseRate ?? prop.defaultPrice))
  );
  const urgency = options?.urgency ?? 'standard';
  const defaultUrgencyBonus =
    urgency === 'rush' ? 40 : urgency === 'same_day' ? 25 : 0;
  const urgencyBonus = Math.max(
    0,
    Math.min(500, Math.round(options?.customBonusUsd ?? defaultUrgencyBonus))
  );

  const postedPrice = Math.min(5000, baseRate + urgencyBonus);
  const cleanerFeePct = FIELD_LIMITS.flatCleanerFeePct;
  const cleanerFeeUsd = Math.round(postedPrice * (cleanerFeePct / 100) * 100) / 100;
  const cleanerNetUsd = Math.round((postedPrice - cleanerFeeUsd) * 100) / 100;

  const defaultCleanType: CleanType =
    prop.propertyType === 'airbnb_str'
      ? 'turnover'
      : prop.propertyType === 'commercial'
        ? 'commercial'
        : 'standard';

  const estimatedCleanMinutes = estimateCleanMinutes(
    prop.beds,
    prop.baths,
    prop.sqft,
    options?.cleanType ?? defaultCleanType
  );
  const estimatedHours = Math.max(1, estimatedCleanMinutes / 60);
  const estimatedHourlyNetUsd = Math.round(cleanerNetUsd / estimatedHours);

  const suggestedSizeRate = suggestPropertyRateUsd(
    prop.beds,
    prop.baths,
    prop.sqft,
    options?.cleanType ?? defaultCleanType
  );

  const hostPlanSummary =
    prop.propertyType === 'airbnb_str'
      ? `$${FIELD_LIMITS.strMonthlyFeePerProperty}/mo flat per rental`
      : `$0/mo · $${FIELD_LIMITS.residentialPerJobFee}/clean`;

  const hostPlanSubtext =
    prop.propertyType === 'airbnb_str'
      ? 'Unlimited auto-scheduled turnovers & iCal/Google sync · $0 booking fee'
      : prop.propertyType === 'commercial'
        ? `Pay per scheduled visit ($${FIELD_LIMITS.residentialPerJobFee}/clean) with recurring appointment support`
        : `Pay only when cleaned ($${FIELD_LIMITS.residentialPerJobFee}/clean) or $${FIELD_LIMITS.residentialHomePassMonthly}/mo Home Pass`;

  return {
    baseRate,
    urgencyBonus,
    postedPrice,
    suggestedSizeRate,
    cleanerFeePct,
    cleanerFeeUsd,
    cleanerNetUsd,
    estimatedCleanMinutes,
    estimatedCleanLabel: formatDurationMinutes(estimatedCleanMinutes),
    estimatedHourlyNetUsd,
    hostPlanSummary,
    hostPlanSubtext,
  };
}

export type CleanFrequency = 'one_time' | 'weekly' | 'biweekly' | 'monthly';

export const FREQUENCY_LABELS: Record<CleanFrequency, string> = {
  one_time: 'One-Time',
  weekly: 'Weekly (-15%)',
  biweekly: 'Biweekly (-10%)',
  monthly: 'Monthly (-5%)',
};

export interface InstantQuoteInput {
  beds: number;
  baths: number;
  sqft: number;
  cleanType: CleanType;
  frequency?: CleanFrequency;
  petsOrLinens?: boolean;
  sameDayFlip?: boolean;
}

export interface InstantQuoteResult {
  recommendedUsd: number;
  rangeLowUsd: number;
  rangeHighUsd: number;
  cleanerNetUsd: number;
  linxCleanerFeeUsd: number;
  discountPct: number;
  estimatedLabel: string;
  estimatedHourlyNetUsd: number;
}

export function calculateInstantQuote(input: InstantQuoteInput): InstantQuoteResult {
  const safeBeds = Math.max(0, Math.min(20, Number(input.beds) || 0));
  const safeBaths = Math.max(0, Math.min(20, Number(input.baths) || 0));
  const safeSqft = Math.max(150, Math.min(30000, Number(input.sqft) || 1200));

  const coreBase =
    75 + safeBeds * 24 + safeBaths * 22 + Math.round((safeSqft / 500) * 12);

  const typeMultiplier =
    input.cleanType === 'move_out'
      ? 1.55
      : input.cleanType === 'deep'
        ? 1.45
        : input.cleanType === 'commercial'
          ? 1.15
          : input.cleanType === 'turnover'
            ? 1.05
            : 1.0;

  const freq: CleanFrequency = input.frequency ?? 'one_time';
  const discountPct =
    input.cleanType === 'standard'
      ? freq === 'weekly'
        ? 15
        : freq === 'biweekly'
          ? 10
          : freq === 'monthly'
            ? 5
            : 0
      : 0;

  const petsOrLinensSurcharge = input.petsOrLinens ? 25 : 0;
  const sameDaySurcharge = input.sameDayFlip ? 25 : 0;

  const rawMid =
    coreBase * typeMultiplier * (1 - discountPct / 100) +
    petsOrLinensSurcharge +
    sameDaySurcharge;

  const round5 = (n: number) => Math.max(75, Math.min(3500, Math.round(n / 5) * 5));
  const recommendedUsd = round5(rawMid);
  const rangeLowUsd = round5(recommendedUsd * 0.9);
  const rangeHighUsd = round5(recommendedUsd * 1.12);

  const linxCleanerFeeUsd =
    Math.round(recommendedUsd * (FIELD_LIMITS.flatCleanerFeePct / 100) * 100) / 100;
  const cleanerNetUsd = Math.round((recommendedUsd - linxCleanerFeeUsd) * 100) / 100;

  const mins = estimateCleanMinutes(safeBeds, safeBaths, safeSqft, input.cleanType);
  const estimatedHourlyNetUsd = Math.round(cleanerNetUsd / Math.max(1, mins / 60));

  return {
    recommendedUsd,
    rangeLowUsd,
    rangeHighUsd,
    cleanerNetUsd,
    linxCleanerFeeUsd,
    discountPct,
    estimatedLabel: formatDurationMinutes(mins),
    estimatedHourlyNetUsd,
  };
}
