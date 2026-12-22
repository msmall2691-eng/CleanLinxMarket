import type { Timestamp } from 'firebase/firestore';

export const NEW_ENGLAND_LOCATIONS = [
  // Maine
  'Portland, ME',
  'Bar Harbor, ME',
  'Camden, ME',
  'Kennebunkport, ME',
  'Bangor, ME',
  'Cape Elizabeth, ME',
  'Ogunquit, ME',
  'York, ME',
  // New Hampshire
  'Portsmouth, NH',
  'North Conway, NH',
  'Manchester, NH',
  'Meredith, NH',
  // Vermont
  'Burlington, VT',
  'Stowe, VT',
  'Woodstock, VT',
  // Massachusetts
  'Boston, MA',
  'Cambridge, MA',
  'Salem, MA',
  'Chatham, MA',
  // Rhode Island
  'Providence, RI',
  'Newport, RI',
  'Narragansett, RI',
  // Connecticut
  'Mystic, CT',
  'New Haven, CT',
  'Westport, CT',
] as const;

export const SOUTHERN_MAINE_TOWNS = NEW_ENGLAND_LOCATIONS;

export type NewEnglandLocation = (typeof NEW_ENGLAND_LOCATIONS)[number];
export type SouthernMaineTown = NewEnglandLocation;

export const NEW_ENGLAND_STATES = [
  { code: 'ALL', label: 'All New England' },
  { code: 'ME', label: 'Maine' },
  { code: 'NH', label: 'New Hampshire' },
  { code: 'VT', label: 'Vermont' },
  { code: 'MA', label: 'Massachusetts' },
  { code: 'RI', label: 'Rhode Island' },
  { code: 'CT', label: 'Connecticut' },
] as const;

export type NewEnglandStateCode = (typeof NEW_ENGLAND_STATES)[number]['code'];
export type NewEnglandSpecificStateCode = Exclude<NewEnglandStateCode, 'ALL'>;

export const NEW_ENGLAND_LOCATIONS_BY_STATE: readonly {
  code: NewEnglandSpecificStateCode;
  label: string;
  locations: readonly string[];
}[] = [
  {
    code: 'ME',
    label: 'Maine',
    locations: NEW_ENGLAND_LOCATIONS.filter((loc) => loc.endsWith(', ME')),
  },
  {
    code: 'NH',
    label: 'New Hampshire',
    locations: NEW_ENGLAND_LOCATIONS.filter((loc) => loc.endsWith(', NH')),
  },
  {
    code: 'VT',
    label: 'Vermont',
    locations: NEW_ENGLAND_LOCATIONS.filter((loc) => loc.endsWith(', VT')),
  },
  {
    code: 'MA',
    label: 'Massachusetts',
    locations: NEW_ENGLAND_LOCATIONS.filter((loc) => loc.endsWith(', MA')),
  },
  {
    code: 'RI',
    label: 'Rhode Island',
    locations: NEW_ENGLAND_LOCATIONS.filter((loc) => loc.endsWith(', RI')),
  },
  {
    code: 'CT',
    label: 'Connecticut',
    locations: NEW_ENGLAND_LOCATIONS.filter((loc) => loc.endsWith(', CT')),
  },
];

export const STATE_DEFAULT_LOCATION: Record<NewEnglandSpecificStateCode, NewEnglandLocation> = {
  ME: 'Portland, ME',
  NH: 'Portsmouth, NH',
  VT: 'Burlington, VT',
  MA: 'Boston, MA',
  RI: 'Newport, RI',
  CT: 'Mystic, CT',
};

export function getStateFromLocation(location: string): string {
  const parts = location.split(',');
  if (parts.length < 2) return 'ME';
  return parts[parts.length - 1].trim().toUpperCase();
}

export function getStateLabel(code: NewEnglandStateCode): string {
  return NEW_ENGLAND_STATES.find((s) => s.code === code)?.label || 'All New England';
}

export function getLocationsForState(stateCode: NewEnglandStateCode): readonly string[] {
  if (stateCode === 'ALL') return NEW_ENGLAND_LOCATIONS;
  return NEW_ENGLAND_LOCATIONS_BY_STATE.find((g) => g.code === stateCode)?.locations || [];
}

/** Canonical account types for new and migrated accounts */
export type AccountRole = 'customer' | 'cleaner';
/** Includes legacy 'host' and 'both' solely for safe non-destructive reading and one-time migration */
export type UserRole = AccountRole | 'host' | 'both';
export type ActiveView = 'cleaner' | 'host';

export function isCustomerAccountRole(role: UserRole | null | undefined): boolean {
  return role === 'customer' || role === 'host';
}

export function isCleanerAccountRole(role: UserRole | null | undefined): boolean {
  return role === 'cleaner';
}

export function needsLegacyRoleMigration(role: UserRole | null | undefined): boolean {
  return role === 'both';
}
export type HostType = 'str_host' | 'residential';
export type WeeklyReminderDay = 'Sunday' | 'Monday' | 'Saturday';
export type CleanType = 'turnover' | 'standard' | 'deep' | 'move_out' | 'commercial';
export type PropertyType = 'airbnb_str' | 'residential' | 'commercial';
export type JobUrgency = 'standard' | 'same_day' | 'rush';
export type JobSource = 'manual' | 'airbnb_ical';

export type CleanerBookingMode = 'manual' | 'instant' | 'both';
export type JobBookingType = 'open_job' | 'direct_request' | 'instant_book';
export type JobRecurrence = 'one_time' | 'weekly' | 'biweekly' | 'monthly';
export type SchedulingFlexibility = 'exact' | 'flexible_same_day' | 'flexible_week';

export type JobStatus =
  | 'open'
  | 'pending_acceptance'
  | 'hired'
  | 'on_the_way'
  | 'arrived'
  | 'completed'
  | 'paid'
  | 'cancelled'
  | 'expired';

export type JobPaymentStatus =
  | 'unpaid'
  | 'authorized'
  | 'captured'
  | 'refunded'
  | 'partially_refunded'
  | 'failed'
  | 'disputed'
  | 'recorded_manual';

export type JobBidStatus =
  | 'pending'
  | 'offer_sent'
  | 'accepted'
  | 'declined'
  | 'withdrawn'
  | 'expired';

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type WeeklyAvailability = Record<DayKey, string>;

export const DAY_LABELS: { key: DayKey; short: string; full: string }[] = [
  { key: 'mon', short: 'Mon', full: 'Monday' },
  { key: 'tue', short: 'Tue', full: 'Tuesday' },
  { key: 'wed', short: 'Wed', full: 'Wednesday' },
  { key: 'thu', short: 'Thu', full: 'Thursday' },
  { key: 'fri', short: 'Fri', full: 'Friday' },
  { key: 'sat', short: 'Sat', full: 'Saturday' },
  { key: 'sun', short: 'Sun', full: 'Sunday' },
];

export const CLEAN_TYPE_LABELS: Record<CleanType, string> = {
  turnover: 'Guest Turnover',
  standard: 'Standard Clean',
  deep: 'Deep Clean',
  move_out: 'Move-Out Clean',
  commercial: 'Commercial / Office',
};

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  airbnb_str: 'Short-Term Rental',
  residential: 'Residential Home',
  commercial: 'Commercial Space',
};

export const CLEANER_BOOKING_MODE_LABELS: Record<CleanerBookingMode, string> = {
  manual: 'Manual Approval',
  instant: 'Instant Book',
  both: 'Instant + Manual',
};

export const JOB_BOOKING_TYPE_LABELS: Record<JobBookingType, string> = {
  open_job: 'Open Marketplace Job',
  direct_request: 'Direct Request',
  instant_book: 'Instant Booking',
};

export const JOB_RECURRENCE_LABELS: Record<JobRecurrence, string> = {
  one_time: 'One-time',
  weekly: 'Weekly',
  biweekly: 'Bi-weekly',
  monthly: 'Monthly',
};

export const SCHEDULING_FLEXIBILITY_LABELS: Record<SchedulingFlexibility, string> = {
  exact: 'Exact date & time',
  flexible_same_day: 'Flexible time (same day)',
  flexible_week: 'Flexible within the week',
};

export const URGENCY_LABELS: Record<JobUrgency, string> = {
  standard: 'Standard',
  same_day: 'Same-Day Turnover',
  rush: 'Urgent',
};

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  open: 'Open',
  pending_acceptance: 'Awaiting Cleaner',
  hired: 'Confirmed',
  on_the_way: 'On the way',
  arrived: 'Arrived',
  completed: 'Completed',
  paid: 'Completed',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

export const JOB_PAYMENT_STATUS_LABELS: Record<JobPaymentStatus, string> = {
  unpaid: 'Unpaid',
  authorized: 'Authorized',
  captured: 'Captured',
  refunded: 'Refunded',
  partially_refunded: 'Partially Refunded',
  failed: 'Payment Failed',
  disputed: 'Disputed',
  recorded_manual: 'Paid (Recorded)',
};

export function getEffectiveJobPaymentStatus(job: Pick<Job, 'status' | 'paymentStatus'>): JobPaymentStatus {
  if (job.paymentStatus) return job.paymentStatus;
  return job.status === 'paid' ? 'recorded_manual' : 'unpaid';
}

export function getEffectiveCleanerBookingMode(
  profile?: Pick<CleanerProfile, 'bookingMode'> | null
): CleanerBookingMode {
  if (profile?.bookingMode === 'instant' || profile?.bookingMode === 'both') {
    return profile.bookingMode;
  }
  return 'manual';
}

/** Validation bounds synchronized verbatim with firebase-blueprint.json & firestore.rules */
export const FIELD_LIMITS = {
  displayName: 80,
  email: 160,
  homeTown: 60,
  propertyName: 100,
  streetAddress: 200,
  gateCode: 80,
  accessNotes: 400,
  supplyNotes: 200,
  bio: 600,
  notes: 600,
  guestCheckoutNote: 240,
  bidMessage: 400,
  chatText: 1000,
  reviewComment: 500,
  icalUrl: 500,
  serviceTownsMax: 15,
  languagesMax: 8,
  referencesMax: 6,
  servicesOfferedMax: 10,
  jobPhotosMax: 6,
  photoRoomLabel: 60,
  photoFocusArea: 140,
  photoUrlMax: 240000,
  tipMin: 1,
  tipMax: 500,
  tipNote: 200,
  flatCleanerFeePct: 10,
  strMonthlyFeePerProperty: 19,
  residentialPerJobFee: 6,
  residentialHomePassMonthly: 9,
  backgroundCheckOneTimeFee: 29,
} as const;

export const CLEANER_SERVICE_OPTIONS = [
  { key: 'residential', label: 'Residential cleaning', shortLabel: 'Residential' },
  { key: 'airbnb_turnover', label: 'Airbnb / vacation rental turnovers', shortLabel: 'Airbnb turnovers' },
  { key: 'commercial', label: 'Commercial / office cleaning', shortLabel: 'Commercial' },
  { key: 'deep_clean', label: 'Deep cleaning', shortLabel: 'Deep cleaning' },
  { key: 'move_in_out', label: 'Move-in / move-out cleaning', shortLabel: 'Move-in / out' },
  { key: 'post_construction', label: 'Post-construction cleaning', shortLabel: 'Post-construction' },
  { key: 'laundry_linens', label: 'Laundry and linen services', shortLabel: 'Laundry & linens' },
] as const;

export type CleanerServiceKey = (typeof CLEANER_SERVICE_OPTIONS)[number]['key'];

export const CLEANER_SERVICE_LABELS: Record<CleanerServiceKey, string> = {
  residential: 'Residential cleaning',
  airbnb_turnover: 'Airbnb / vacation rental turnovers',
  commercial: 'Commercial / office cleaning',
  deep_clean: 'Deep cleaning',
  move_in_out: 'Move-in / move-out cleaning',
  post_construction: 'Post-construction cleaning',
  laundry_linens: 'Laundry and linen services',
};

export const ROOM_CATEGORY_OPTIONS = [
  'Kitchen',
  'Primary Bath',
  'Guest Bath',
  'Living Room',
  'Primary Bedroom',
  'Guest Bedroom',
  'Entry / Mudroom',
  'Laundry / Pantry',
  'Patio / Porch',
  'Other',
] as const;

export type RoomCategory = (typeof ROOM_CATEGORY_OPTIONS)[number];

export type LegalDocumentKey = 'terms' | 'privacy' | 'contractor' | 'cancellation';

export const CURRENT_LEGAL_VERSIONS = {
  terms: '2026-01',
  privacy: '2026-01',
} as const;

export type StripeSubscriptionStatus =
  | 'none'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'unpaid';

export interface UserAccount {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  activeView: ActiveView;
  hostType: HostType;
  weeklyReminderDay: WeeklyReminderDay;
  termsAcceptedAt?: string;
  termsVersion?: string;
  privacyVersion?: string;
  stripeCustomerId?: string;
  strSubscriptionStatus?: StripeSubscriptionStatus;
  strSubscriptionPlan?: 'str_pro' | 'home_pass' | 'none';
  strSubscriptionCurrentPeriodEnd?: string;
  stripeConnectAccountId?: string;
  stripeConnectChargesEnabled?: boolean;
  stripeConnectPayoutsEnabled?: boolean;
  stripeConnectDetailsSubmitted?: boolean;
  accountSuspended?: boolean;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface UserNotificationPreferences {
  uid?: string;
  phoneE164: string;
  smsOptIn: boolean;
  smsOptedOutViaStop?: boolean;
  /** When the person ticked the text alerts box (ISO time), kept as proof of consent. */
  smsConsentAt?: string;
  /** The number they opted in with at that time. */
  smsConsentPhoneE164?: string;
  emailEnabled: boolean;
  notifyBookingConfirmed: boolean;
  notifyOnTheWay: boolean;
  notifyArrived: boolean;
  notifyCompleted: boolean;
  notifyExpirations: boolean;
  updatedAt?: Timestamp | unknown;
}

export type CleanerBackgroundCheckStatus = 'none' | 'pending' | 'verified';
export type CleanerInsuranceStatus = 'none' | 'pending' | 'verified';

export interface CleanerInsuranceRecord {
  status: CleanerInsuranceStatus;
  carrier: string;
  policyNumber: string;
  coverageLimit: string;
  isBonded: boolean;
  bondAmount?: string;
  expiresAt: string;
  certificateUrl?: string;
  verifiedAt?: string;
}

export type CleanerTravelBufferMinutes = 0 | 30 | 60;

export interface CleanerProfile {
  id?: string;
  uid: string;
  displayName: string;
  businessName?: string;
  photoUrl: string;
  homeTown: string;
  serviceTowns: string[];
  yearsExperience: number;
  languages: string[];
  bringsSupplies: boolean;
  supplyNotes: string;
  bio: string;
  references: string[];
  idVerified: boolean;
  /** Server-set mirror of the cleaner's Stripe payout setup. False = can't be booked yet. */
  payoutsReady?: boolean;
  /** Set when a cleaner uploads an ID photo; cleared when an admin approves or rejects it. */
  idReviewPending?: boolean;
  /** Reviewer's reason when an ID photo was not accepted, shown to the cleaner. */
  idRejectionNote?: string;
  backgroundCheckStatus: CleanerBackgroundCheckStatus;
  insuranceStatus?: CleanerInsuranceStatus;
  insuranceCarrier?: string;
  insurancePolicyNumber?: string;
  insuranceCoverageLimit?: string;
  insuranceBonded?: boolean;
  insuranceBondAmount?: string;
  insuranceExpiresAt?: string;
  insuranceCertificateUrl?: string;
  insuranceVerifiedAt?: string;
  availability: WeeklyAvailability;
  availabilityUpdatedAt: string;
  completedJobsCount: number;
  onTimeRate: number;
  hourlyGuide: number;
  isSoloVerified: boolean;
  marketplaceActive?: boolean;
  bookingMode?: CleanerBookingMode;
  travelBufferMinutes?: CleanerTravelBufferMinutes;
  instantBookLeadHours?: number;
  blockedDates?: string[];
  isFeaturedDirectory?: boolean;
  ecoCertified?: boolean;
  deepCertified?: boolean;
  oshaCertified?: boolean;
  stateCode?: string;
  postalCode?: string;
  serviceRadiusMiles?: number;
  servicesOffered?: string[];
  minBookingHours?: number;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface CleanerPrivateVerification {
  uid: string;
  blockedDates?: string[];
  insuranceCarrier?: string;
  insurancePolicyNumber?: string;
  insuranceCoverageLimit?: string;
  insuranceBonded?: boolean;
  insuranceBondAmount?: string;
  insuranceExpiresAt?: string;
  insuranceCertificateUrl?: string;
  insuranceSubmittedAt?: string;
  backgroundCheckRequestedAt?: string;
  /** Storage path of the cleaner's government ID photo. Admin-readable only via short-lived signed URL. */
  idDocumentPath?: string;
  idDocumentSubmittedAt?: string;
  migratedAt?: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface Property {
  id: string;
  hostId: string;
  name: string;
  town: string;
  streetAddress: string;
  gateCode: string;
  accessNotes: string;
  beds: number;
  baths: number;
  sqft: number;
  propertyType: PropertyType;
  icalUrl: string;
  icalConnected: boolean;
  lastSyncedAt: string;
  defaultCleanerId: string;
  defaultCleanerName: string;
  defaultPrice: number;
  stateCode?: string;
  postalCode?: string;
  ianaTimezone?: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

/** One step of a property's backup-cleaner chain where a cleaner passed on a job. */
export interface JobBackupPass {
  cleanerId: string;
  cleanerName: string;
  reason: 'declined' | 'expired';
  at: string;
}

export interface Job {
  id: string;
  hostId: string;
  hostName: string;
  propertyId: string;
  propertyName: string;
  town: string;
  beds: number;
  baths: number;
  sqft: number;
  cleanType: CleanType;
  scheduledDate: string;
  timeWindow: string;
  ianaTimezone?: string;
  urgency: JobUrgency;
  postedPrice: number;
  agreedPrice: number;
  platformFeePct: number;
  allowBids: boolean;
  /** Live applications on an open job. Kept by the server; shown as "N applied". */
  applicantCount?: number;
  source: JobSource;
  guestCheckoutNote: string;
  notes: string;
  status: JobStatus;
  bookingType?: JobBookingType;
  paymentStatus?: JobPaymentStatus;
  selectedBidId?: string;
  acceptanceExpiresAt?: string;
  acceptanceExpiresAtTimestamp?: Timestamp | unknown;
  confirmedAt?: string;
  declinedAt?: string;
  expiredAt?: string;
  rescheduledAt?: string;
  rescheduleCount?: number;
  lastRescheduleSummary?: string;
  recurrence?: JobRecurrence;
  flexibility?: SchedulingFlexibility;
  recurringSeriesId?: string;
  occurrenceIndex?: number;
  slotReservationIds?: string[];
  stripePaymentIntentId?: string;
  stripeTransferId?: string;
  stripeChargeId?: string;
  authorizedAt?: string;
  capturedAt?: string;
  refundedAt?: string;
  assignedCleanerId: string;
  assignedCleanerName: string;
  invitedCleanerId: string;
  onTheWayAt: string;
  arrivedAt: string;
  completedAt: string;
  paidAt: string;
  tipAmount?: number;
  tipNote?: string;
  tippedAt?: string;
  photoCount?: number;
  stateCode?: string;
  externalBookingUid?: string;
  feedChannel?: 'manual' | 'airbnb' | 'vrbo' | 'google_calendar';
  /** Server-written: cleaners in the property's backup chain who passed on this job, oldest first. */
  backupPasses?: JobBackupPass[];
  /** Server-written: name of the cleaner the chain most recently offered this job to. */
  backupCurrentCleanerName?: string;
  /** Server-written: chain position of the current offer (0 preferred, 1 first backup, 2 second backup). */
  backupStep?: number;
  /** Server-written: true once every cleaner in the chain passed and the request closed. */
  backupChainExhausted?: boolean;

  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface JobPhoto {
  id: string;
  jobId: string;
  hostId: string;
  roomLabel: string;
  focusArea: string;
  imageDataUrl: string;
  sortOrder: number;
  photoRole?: 'focus_area' | 'completion_proof';
  uploadedBy?: string;
  createdAt?: Timestamp | unknown;
}

export interface JobPhotoDraft {
  id?: string;
  roomLabel: string;
  focusArea: string;
  imageDataUrl: string;
}

export type KeyHandoverMethod =
  | 'keypad'
  | 'lockbox'
  | 'hidden_key'
  | 'in_person'
  | 'smart_lock'
  | 'other';

export interface JobAccessDetails {
  hostId: string;
  streetAddress: string;
  gateCode: string;
  accessNotes: string;
  handoverMethod?: KeyHandoverMethod;
  entryDoor?: string;
  lockboxLocation?: string;
  alarmCode?: string;
  keyReturnNotes?: string;
  parkingNotes?: string;
  emergencyPhone?: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface JobBid {
  id: string;
  jobId: string;
  cleanerId: string;
  cleanerName: string;
  hostId: string;
  bidAmount: number;
  bidType: 'take_posted' | 'custom_bid';
  message: string;
  idVerified: boolean;
  backgroundChecked: boolean;
  isInsured?: boolean;
  insuranceBonded?: boolean;
  insuranceCarrier?: string;
  insuranceCoverageLimit?: string;
  yearsExperience: number;
  bringsSupplies: boolean;
  status: JobBidStatus;
  offerExpiresAt?: string;
  offerExpiresAtTimestamp?: Timestamp | unknown;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface CleanerSlotReservation {
  id?: string;
  slotId: string;
  cleanerId: string;
  hostId: string;
  jobId: string;
  scheduledDate: string;
  /** 30-minute half-open interval bucket index 0..47 (0 = 00:00–00:30, 47 = 23:30–24:00) */
  slotBucket?: number;
  /** Legacy hour index 0..23 retained alongside slotBucket for backward compatibility */
  hourBucket: number;
  /** Distinguishes active cleaning time from trailing cleaner travel buffer */
  slotType?: 'appointment' | 'buffer';
  bufferMinutes?: CleanerTravelBufferMinutes;
  timeWindow: string;
  createdAt?: Timestamp | unknown;
}

export interface RecurringServicePlan {
  id: string;
  hostId: string;
  propertyId: string;
  propertyName: string;
  town: string;
  ianaTimezone?: string;
  beds: number;
  baths: number;
  sqft: number;
  cleanType: CleanType;
  recurrence: Exclude<JobRecurrence, 'one_time'>;
  flexibility: SchedulingFlexibility;
  timeWindow: string;
  pricePerVisit: number;
  preferredCleanerId: string;
  preferredCleanerName: string;
  active: boolean;
  nextOccurrenceDate: string;
  occurrencesCreated: number;
  lastGeneratedJobId?: string;
  notes: string;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export type MarketplaceNotificationType =
  | 'booking_expired'
  | 'offer_expired'
  | 'booking_rescheduled'
  | 'recurring_occurrence_created'
  | 'recurring_cleaner_unavailable'
  | 'booking_confirmed'
  | 'offer_received'
  | 'verification_updated'
  | 'payment_captured'
  | 'payment_refunded';

export interface MarketplaceNotification {
  id?: string;
  notificationId: string;
  recipientUid: string;
  actorUid: string;
  type: MarketplaceNotificationType;
  jobId: string;
  title: string;
  body: string;
  read: boolean;
  createdAt?: Timestamp | unknown;
  updatedAt?: Timestamp | unknown;
}

export interface JobMessage {
  id: string;
  jobId: string;
  senderId: string;
  senderName: string;
  senderRole: 'host' | 'cleaner';
  text: string;
  createdAt?: Timestamp | unknown;
}

export interface ParsedTurnoverEvent {
  uid: string;
  summary: string;
  checkoutDate: string; // YYYY-MM-DD
  nextCheckinDate?: string;
  sameDayFlip: boolean;
  timeWindow: string;
  note: string;
}

export interface CleanerReview {
  id: string;
  jobId: string;
  cleanerId: string;
  cleanerName: string;
  hostId: string;
  hostName: string;
  hostType: HostType;
  town: string;
  cleanType: CleanType;
  completedDate: string; // YYYY-MM-DD
  rating: number; // 1..5
  thoroughnessRating: number; // 1..5
  punctualityRating: number; // 1..5
  communicationRating: number; // 1..5
  wouldRebook: boolean;
  comment: string;
  isPublished: boolean;
  createdAt?: Timestamp | unknown;
}

export interface CleanerRatingSummary {
  averageRating: number;
  reviewCount: number;
  wouldRebookPct: number;
  thoroughnessAvg: number;
  punctualityAvg: number;
  communicationAvg: number;
}

export interface LedgerEntry {
  id?: string;
  entryId: string;
  jobId: string;
  hostId: string;
  cleanerId: string;
  entryType: 'job_payout' | 'tip';
  hostType: HostType;
  stateCode: string;
  grossCents: number;
  platformFeeCents: number;
  hostBookingFeeCents: number;
  tipCents: number;
  cleanerNetCents: number;
  taxYear: number;
  recordedDate: string;
  createdAt?: Timestamp | unknown;
}
