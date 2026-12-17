export type OnboardingStep = 'host_setup' | 'cleaner_setup' | 'checklist' | 'ready';

export function getOnboardingStep(i: {
  role: 'customer' | 'cleaner';
  propertyCount: number;
  jobCount: number;
  cleanerActive: boolean;
  cleanerHasRate: boolean;
}): OnboardingStep {
  if (i.role === 'customer') {
    if (i.jobCount > 0) return 'ready';
    if (i.propertyCount > 0) return 'checklist';
    return 'host_setup';
  }
  if (!i.cleanerActive || !i.cleanerHasRate) return 'cleaner_setup';
  if (i.jobCount === 0) return 'checklist';
  return 'ready';
}
