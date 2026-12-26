import { FIELD_LIMITS } from '../types/linx.ts';

export function ownerFeedback(
  street: string,
  townReady: boolean,
  zip: string,
  address: string,
  sqft: number,
) {
  if (!street.trim() || /^\d{5}(-\d{4})?$/.test(street.trim()))
    return 'Enter a street address, including the street name.';
  if (zip && !/^\d{5}$/.test(zip)) return 'Enter all five ZIP digits or clear the ZIP field.';
  if (address.length > FIELD_LIMITS.streetAddress)
    return 'Shorten the address to leave space for the ZIP.';
  if (!townReady) return 'Choose a town or enter the town and state, like Portland, ME.';
  if (sqft < 150 || sqft > 30000) return 'Open property details and enter 150 to 30,000 sq ft.';
  return '';
}

export function cleanerFeedback(
  homeReady: boolean,
  draftReady: boolean,
  townCount: number,
  rate: number,
) {
  if (!homeReady) return 'Enter your town and state, like Portland, ME.';
  if (!draftReady) return 'Finish entering the extra town or clear that field.';
  if (townCount > FIELD_LIMITS.serviceTownsMax)
    return `Choose up to ${FIELD_LIMITS.serviceTownsMax} towns including your home town.`;
  if (!rate) return 'Enter the hourly rate you want to earn.';
  if (rate < 15 || rate > 300) return 'Enter a rate between $15 and $300 per hour.';
  return '';
}
