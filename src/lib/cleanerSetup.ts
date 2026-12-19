import { FIELD_LIMITS } from '../types/linx';
import { DEFAULT_WEEKLY_AVAILABILITY } from '../data/availability';

export interface CleanerSetupInput {
  /** True when a cleaner profile document already exists for this account. */
  existsAlready: boolean;
  displayName: string;
  photoUrl: string;
  homeTown: string;
  serviceTowns: string[];
  hourlyGuide: number;
  marketplaceActive: boolean;
}

/**
 * Body for PATCH /api/cleaner-profiles/me from the setup screen.
 *
 * The setup screen only edits home town, service towns and rate. When a profile already
 * exists we send just those (plus going live), so the bio, references, hours, experience,
 * certifications and booking mode a cleaner saved earlier are kept. A brand-new profile
 * gets blank starting values instead of the server's sample text.
 */
export function buildCleanerSetupPatch(input: CleanerSetupInput): Record<string, unknown> {
  const homeTown = input.homeTown.trim().slice(0, FIELD_LIMITS.homeTown);
  const serviceTowns = input.serviceTowns
    .map((t) => t.trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, FIELD_LIMITS.serviceTownsMax);
  const hourlyGuide = Math.max(15, Math.min(300, Math.round(Number(input.hourlyGuide) || 45)));

  const edited: Record<string, unknown> = {
    homeTown,
    serviceTowns,
    hourlyGuide,
    marketplaceActive: Boolean(input.marketplaceActive),
  };

  if (input.existsAlready) return edited;

  return {
    displayName: input.displayName.trim().slice(0, FIELD_LIMITS.displayName) || 'Solo Cleaner',
    photoUrl: input.photoUrl.slice(0, 500),
    yearsExperience: 0,
    languages: ['English'],
    bringsSupplies: false,
    supplyNotes: '',
    bio: '',
    references: [],
    availability: DEFAULT_WEEKLY_AVAILABILITY,
    bookingMode: 'manual',
    ecoCertified: false,
    deepCertified: false,
    oshaCertified: false,
    ...edited,
  };
}
