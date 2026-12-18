export type OnboardingStep = 'host_setup' | 'cleaner_setup' | 'checklist' | 'ready';

/**
 * A cleaner has finished setup once their profile has a rate and service towns.
 * "Show my profile" (marketplaceActive) is a visibility switch, not a setup marker:
 * hiding the profile must keep the cleaner in the app. Older profiles that are live
 * but have no service towns saved still count as set up.
 */
export function hasFinishedCleanerSetup(i: {
  cleanerActive: boolean;
  cleanerHasRate: boolean;
  cleanerHasServiceTowns?: boolean;
}): boolean {
  if (!i.cleanerHasRate) return false;
  return i.cleanerActive || Boolean(i.cleanerHasServiceTowns);
}

export function getOnboardingStep(i: {
  role: 'customer' | 'cleaner';
  propertyCount: number;
  jobCount: number;
  cleanerActive: boolean;
  cleanerHasRate: boolean;
  cleanerHasServiceTowns?: boolean;
}): OnboardingStep {
  if (i.role === 'customer') {
    if (i.jobCount > 0) return 'ready';
    if (i.propertyCount > 0) return 'checklist';
    return 'host_setup';
  }
  if (!hasFinishedCleanerSetup(i)) return 'cleaner_setup';
  if (i.jobCount === 0) return 'checklist';
  return 'ready';
}

/**
 * Account host type for the property picked at setup. Host type only has two modes:
 * short-term rental ('str_host') and everyone else ('residential', which also sets
 * per-clean billing on the server). A commercial pick keeps 'commercial' on the
 * property itself, which is what sets commercial cleans and pricing.
 */
export function hostTypeForPropertyType(
  propertyType: 'airbnb_str' | 'residential' | 'commercial'
): 'str_host' | 'residential' {
  return propertyType === 'airbnb_str' ? 'str_host' : 'residential';
}
