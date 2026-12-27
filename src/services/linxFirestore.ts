import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  limitToLast,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiFetchJson } from '../lib/apiClient';
import {
  FIELD_LIMITS,
  getStateFromLocation,
  type AccountRole,
  type ActiveView,
  type CleanerBookingMode,
  type CleanerPrivateVerification,
  type CleanerProfile,
  type CleanerReview,
  type CleanerSlotReservation,
  type CleanType,
  type HostType,
  type Job,
  type JobAccessDetails,
  type JobBid,
  type JobBookingType,
  type JobMessage,
  type JobPhoto,
  type JobPhotoDraft,
  type JobRecurrence,
  type JobSource,
  type JobUrgency,
  type LedgerEntry,
  type MarketplaceNotification,
  type Property,
  type PropertyType,
  type RecurringServicePlan,
  type SchedulingFlexibility,
  type UserAccount,
  type WeeklyAvailability,
  type WeeklyReminderDay,
} from '../types/linx';
import { todayIsoDate } from '../lib/ical';
import { sanitizePhotoDrafts } from '../lib/jobPhotos';
import { isCleanerActiveInMarketplace } from '../lib/bookingEligibility';
import {
  parseTimeWindowStrict,
  SLOT_BUCKET_MINUTES,
} from '../lib/slotReservation';
import { resolvePropertyTimezone } from '../lib/timezone';
import { buildCleanerSetupPatch, type CleanerSetupInput } from '../lib/cleanerSetup';
import type {
  GoogleCalendarSyncRule,
  SyncedCalendarEventLink,
  SyncedCalendarMap,
} from '../lib/googleCalendar';

export interface CleanerAvailabilityInterval {
  startMinute: number;
  endMinute: number;
  slotType: 'appointment' | 'buffer';
}

export interface CleanerPublicAvailabilityResponse {
  cleanerId: string;
  date: string;
  dayAvailable: boolean;
  weeklyHours: string;
  blocked: boolean;
  travelBufferMinutes: 0 | 30 | 60;
  busyIntervals: CleanerAvailabilityInterval[];
}

function deriveUsStateCode(location: string, explicit?: string): string {
  if (explicit && /^[A-Z]{2}$/.test(explicit.trim().toUpperCase())) {
    return explicit.trim().toUpperCase();
  }
  const parsed = getStateFromLocation(location);
  return /^[A-Z]{2}$/.test(parsed) ? parsed : 'ME';
}

function clampStr(value: string, max: number): string {
  return value.trim().slice(0, max);
}

function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export async function checkUserAccountExists(uid: string): Promise<boolean> {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  return snap.exists();
}

export async function ensureUserAccount(
  user: User,
  signupDefaults?: {
    displayName?: string;
    role?: AccountRole;
    hostType?: HostType;
    termsAccepted?: boolean;
    termsVersion?: string;
    privacyVersion?: string;
  }
): Promise<{ account: UserAccount; isNewUser: boolean }> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { account: { ...snap.data(), uid: user.uid } as UserAccount, isNewUser: false };
    }

    const chosenRole: AccountRole =
      signupDefaults?.role === 'cleaner' ? 'cleaner' : 'customer';
    const chosenView: ActiveView = chosenRole === 'cleaner' ? 'cleaner' : 'host';
    const chosenHostType: HostType = signupDefaults?.hostType || 'str_host';
    const chosenName =
      clampStr(
        signupDefaults?.displayName || user.displayName || 'Linx Member',
        FIELD_LIMITS.displayName
      ) || 'Linx Member';

    const newAccount: UserAccount = {
      uid: user.uid,
      displayName: chosenName,
      email: clampStr(user.email || 'member@example.com', FIELD_LIMITS.email),
      role: chosenRole,
      activeView: chosenView,
      hostType: chosenHostType,
      weeklyReminderDay: 'Sunday',
      ...(signupDefaults?.termsAccepted
        ? {
            termsAcceptedAt: new Date().toISOString(),
            termsVersion: clampStr(signupDefaults.termsVersion || '2026-04-01', 32),
            privacyVersion: clampStr(signupDefaults.privacyVersion || '2026-04-01', 32),
          }
        : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, newAccount);
    return { account: newAccount, isNewUser: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * One-time non-destructive migration for legacy accounts ('host' -> 'customer',
 * or 'both' -> 'customer' | 'cleaner') executed authoritatively on the trusted backend.
 */
export async function migrateLegacyAccountRole(
  _uid: string,
  targetRole: AccountRole
): Promise<UserAccount> {
  const res = await apiFetchJson<{ account: UserAccount }>('/api/accounts/migrate-role', {
    method: 'POST',
    body: { targetRole },
  });
  return res.account;
}

export async function updateUserPreferences(
  uid: string,
  patch: Partial<{
    displayName: string;
    hostType: HostType;
    weeklyReminderDay: WeeklyReminderDay;
  }>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.displayName !== undefined) {
      payload.displayName = clampStr(patch.displayName, FIELD_LIMITS.displayName) || 'Linx Member';
    }
    if (patch.hostType !== undefined) payload.hostType = patch.hostType;
    if (patch.weeklyReminderDay !== undefined) payload.weeklyReminderDay = patch.weeklyReminderDay;
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchOwnCleanerPrivateVerification(): Promise<CleanerPrivateVerification | null> {
  const res = await apiFetchJson<{ privateVerification: CleanerPrivateVerification | null }>(
    '/api/cleaner-profiles/me/private',
    { method: 'GET' }
  );
  return res.privateVerification || null;
}

export async function getOwnCleanerProfile(uid: string): Promise<CleanerProfile | null> {
  const path = `cleanerProfiles/${uid}`;
  try {
    const [pubSnap, privSnap] = await Promise.all([
      getDoc(doc(db, 'cleanerProfiles', uid)),
      getDoc(doc(db, 'cleanerProfiles', uid, 'private', 'verification')).catch(() => null),
    ]);
    if (!pubSnap.exists()) return null;
    const pub = { id: pubSnap.id, ...(pubSnap.data() as CleanerProfile) };
    const priv =
      privSnap && privSnap.exists() ? (privSnap.data() as CleanerPrivateVerification) : null;
    if (!priv) return pub;
    return {
      ...pub,
      blockedDates: Array.isArray(priv.blockedDates) ? priv.blockedDates : pub.blockedDates,
      insuranceCarrier: priv.insuranceCarrier || pub.insuranceCarrier,
      insuranceCoverageLimit: priv.insuranceCoverageLimit || pub.insuranceCoverageLimit,
      insuranceBonded:
        typeof priv.insuranceBonded === 'boolean' ? priv.insuranceBonded : pub.insuranceBonded,
      insuranceBondAmount: priv.insuranceBondAmount || pub.insuranceBondAmount,
      insuranceExpiresAt: priv.insuranceExpiresAt || pub.insuranceExpiresAt,
      insurancePolicyNumber: priv.insurancePolicyNumber || pub.insurancePolicyNumber,
      insuranceCertificateUrl: priv.insuranceCertificateUrl || pub.insuranceCertificateUrl,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listCleanerProfiles(): Promise<CleanerProfile[]> {
  const path = 'cleanerProfiles';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('marketplaceActive', '==', true), limit(50))
    );
    const profiles: CleanerProfile[] = [];
    for (const d of snap.docs) {
      const profile: CleanerProfile = { id: d.id, ...(d.data() as CleanerProfile) };
      if (isCleanerActiveInMarketplace(profile)) {
        profiles.push(profile);
      }
    }
    return profiles;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function initializeCleanerProfile(
  displayName?: string
): Promise<CleanerProfile> {
  const res = await apiFetchJson<{ profile: CleanerProfile }>('/api/cleaner-profiles/init', {
    method: 'POST',
    body: displayName ? { displayName } : {},
  });
  return res.profile;
}

/**
 * Archives an existing cleaner profile when a legacy Both account migrates to Customer.
 * Executed on the trusted backend to preserve historical data while hiding from search.
 */
export async function archiveCleanerProfileForCustomerMigration(
  _uid: string
): Promise<boolean> {
  const res = await migrateLegacyAccountRole(_uid, 'customer');
  return res.role === 'customer';
}

export async function saveCleanerProfile(
  _uid: string,
  existsAlready: boolean,
  input: {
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
    availability: WeeklyAvailability;
    availabilityUpdatedAt: string;
    hourlyGuide: number;
    bookingMode?: CleanerBookingMode;
    marketplaceActive?: boolean;
    serviceRadiusMiles?: number;
    minBookingHours?: number;
    servicesOffered?: string[];
    ecoCertified?: boolean;
    deepCertified?: boolean;
    oshaCertified?: boolean;
    blockedDates?: string[];
  }
): Promise<void> {
  if (!existsAlready) {
    await initializeCleanerProfile(input.displayName);
  }
  await apiFetchJson('/api/cleaner-profiles/me', {
    method: 'PATCH',
    body: {
      displayName: clampStr(input.displayName, FIELD_LIMITS.displayName) || 'Solo Cleaner',
      photoUrl: clampStr(input.photoUrl, 500),
      homeTown: clampStr(input.homeTown, FIELD_LIMITS.homeTown) || 'Portland, ME',
      serviceTowns: input.serviceTowns.slice(0, FIELD_LIMITS.serviceTownsMax).map((t) => clampStr(t, 60)),
      yearsExperience: Math.max(0, Math.min(60, Math.round(Number(input.yearsExperience) || 0))),
      languages: input.languages.slice(0, FIELD_LIMITS.languagesMax).map((l) => clampStr(l, 40)),
      bringsSupplies: Boolean(input.bringsSupplies),
      supplyNotes: clampStr(input.supplyNotes, FIELD_LIMITS.supplyNotes),
      bio: clampStr(input.bio, FIELD_LIMITS.bio),
      references: input.references
        .map((r) => clampStr(r, 160))
        .filter(Boolean)
        .slice(0, FIELD_LIMITS.referencesMax),
      availability: input.availability,
      hourlyGuide: Math.max(15, Math.min(300, Math.round(Number(input.hourlyGuide) || 45))),
      bookingMode:
        input.bookingMode === 'instant' || input.bookingMode === 'both'
          ? input.bookingMode
          : 'manual',
      ...(input.marketplaceActive !== undefined
        ? { marketplaceActive: Boolean(input.marketplaceActive) }
        : {}),
      ...(input.serviceRadiusMiles !== undefined
        ? { serviceRadiusMiles: Number(input.serviceRadiusMiles) }
        : {}),
      ...(input.minBookingHours !== undefined
        ? { minBookingHours: Number(input.minBookingHours) }
        : {}),
      ...(input.servicesOffered !== undefined ? { servicesOffered: input.servicesOffered } : {}),
      ...(input.blockedDates !== undefined ? { blockedDates: input.blockedDates } : {}),
      ecoCertified: Boolean(input.ecoCertified),
      deepCertified: Boolean(input.deepCertified),
      oshaCertified: Boolean(input.oshaCertified),
    },
  });
}

/** Setup screen save: only the fields that screen edits, so the rest of the profile stays. */
export async function saveCleanerSetup(input: CleanerSetupInput): Promise<void> {
  if (!input.existsAlready) {
    await initializeCleanerProfile(input.displayName);
  }
  await apiFetchJson('/api/cleaner-profiles/me', {
    method: 'PATCH',
    body: buildCleanerSetupPatch(input),
  });
}

export async function confirmWeeklyAvailability(
  _uid: string,
  availability: WeeklyAvailability
): Promise<string> {
  const res = await apiFetchJson<{ publicProfile?: CleanerProfile }>('/api/cleaner-profiles/me', {
    method: 'PATCH',
    body: { availability },
  });
  return res.publicProfile?.availabilityUpdatedAt || todayIsoDate(0);
}

export async function updateCleanerVerificationStatus(
  _uid: string,
  existsAlready: boolean,
  fallbackDefaults: {
    displayName: string;
    homeTown: string;
  },
  patch: {
    backgroundCheckStatus: 'none' | 'pending';
  }
): Promise<void> {
  if (!existsAlready) {
    await initializeCleanerProfile(fallbackDefaults.displayName);
  }
  await apiFetchJson('/api/cleaner-profiles/me', {
    method: 'PATCH',
    body: {
      backgroundCheckStatus: patch.backgroundCheckStatus === 'pending' ? 'pending' : 'none',
    },
  });
}

export async function updateCleanerInsuranceVerification(
  _uid: string,
  existsAlready: boolean,
  fallbackDefaults: {
    displayName: string;
    homeTown: string;
  },
  patch: {
    insuranceStatus: 'none' | 'pending';
    insuranceCarrier?: string;
    insurancePolicyNumber?: string;
    insuranceCoverageLimit?: string;
    insuranceBonded?: boolean;
    insuranceBondAmount?: string;
    insuranceExpiresAt?: string;
    insuranceCertificateUrl?: string;
  }
): Promise<void> {
  if (!existsAlready) {
    await initializeCleanerProfile(fallbackDefaults.displayName);
  }
  await apiFetchJson('/api/cleaner-profiles/me', {
    method: 'PATCH',
    body: {
      insuranceStatus: patch.insuranceStatus === 'pending' ? 'pending' : 'none',
      ...(patch.insuranceCarrier !== undefined
        ? { insuranceCarrier: patch.insuranceCarrier }
        : {}),
      ...(patch.insurancePolicyNumber !== undefined
        ? { insurancePolicyNumber: patch.insurancePolicyNumber }
        : {}),
      ...(patch.insuranceCoverageLimit !== undefined
        ? { insuranceCoverageLimit: patch.insuranceCoverageLimit }
        : {}),
      ...(patch.insuranceBonded !== undefined
        ? { insuranceBonded: Boolean(patch.insuranceBonded) }
        : {}),
      ...(patch.insuranceBondAmount !== undefined
        ? { insuranceBondAmount: patch.insuranceBondAmount }
        : {}),
      ...(patch.insuranceExpiresAt !== undefined
        ? { insuranceExpiresAt: patch.insuranceExpiresAt }
        : {}),
      ...(patch.insuranceCertificateUrl !== undefined
        ? { insuranceCertificateUrl: patch.insuranceCertificateUrl.slice(0, FIELD_LIMITS.photoUrlMax) }
        : {}),
    },
  });
}

export async function listHostProperties(hostId: string): Promise<Property[]> {
  const path = 'properties';
  try {
    const q = query(collection(db, path), where('hostId', '==', hostId), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Property, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createProperty(
  hostId: string,
  input: {
    name: string;
    town: string;
    streetAddress: string;
    gateCode: string;
    accessNotes: string;
    beds: number;
    baths: number;
    sqft: number;
    propertyType: PropertyType;
    icalUrl?: string;
    defaultCleanerId?: string;
    defaultCleanerName?: string;
    defaultPrice: number;
  }
): Promise<Property> {
  const id = generateSafeId('prop');
  const path = `properties/${id}`;
  try {
    const payload = {
      hostId,
      name: clampStr(input.name, FIELD_LIMITS.propertyName) || 'My Home',
      town: clampStr(input.town, FIELD_LIMITS.homeTown),
      streetAddress: clampStr(input.streetAddress, FIELD_LIMITS.streetAddress),
      postalCode: input.streetAddress.match(/\b(\d{5})(?:-\d{4})?$/)?.[1] || '',
      gateCode: clampStr(input.gateCode || '', FIELD_LIMITS.gateCode),
      accessNotes: clampStr(input.accessNotes || '', FIELD_LIMITS.accessNotes),
      beds: Math.max(0, Math.min(20, Number.isFinite(input.beds) ? input.beds : 2)),
      baths: Math.max(0, Math.min(20, Number.isFinite(input.baths) ? input.baths : 1)),
      sqft: Math.max(150, Math.min(30000, Math.round(Number(input.sqft) || 1200))),
      propertyType: input.propertyType,
      icalUrl: clampStr(input.icalUrl || '', FIELD_LIMITS.icalUrl),
      icalConnected: Boolean(input.icalUrl && input.icalUrl.trim().length > 0),
      lastSyncedAt: input.icalUrl ? todayIsoDate(0) : '',
      defaultCleanerId: input.defaultCleanerId || '',
      defaultCleanerName: clampStr(input.defaultCleanerName || '', FIELD_LIMITS.displayName),
      defaultPrice: Math.max(30, Math.min(5000, Math.round(Number(input.defaultPrice) || 180))),
      stateCode: deriveUsStateCode(input.town),
      ianaTimezone: resolvePropertyTimezone(null, input.town),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'properties', id), payload);
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/** Change only fields that the owner edited. Existing calendar rules, preferred
 * cleaners and jobs must never be overwritten by a stale property form. */
export async function updatePropertyDetails(
  original: Property,
  input: Pick<Property, 'name' | 'town' | 'streetAddress' | 'gateCode' | 'accessNotes' | 'beds' | 'baths' | 'sqft' | 'defaultPrice'>
): Promise<Property> {
  const fields = {
    name: clampStr(input.name, FIELD_LIMITS.propertyName),
    streetAddress: clampStr(input.streetAddress, FIELD_LIMITS.streetAddress),
    town: clampStr(input.town, FIELD_LIMITS.homeTown),
    gateCode: clampStr(input.gateCode, FIELD_LIMITS.gateCode),
    accessNotes: clampStr(input.accessNotes, FIELD_LIMITS.accessNotes),
    beds: input.beds,
    baths: input.baths,
    sqft: input.sqft,
    defaultPrice: input.defaultPrice,
  };
  if (!fields.name || !fields.streetAddress || !fields.town ||
      !(fields.beds >= 0 && fields.beds <= 20 && fields.baths >= 0 && fields.baths <= 20 &&
        fields.sqft >= 150 && fields.sqft <= 30000 && fields.defaultPrice >= 30 && fields.defaultPrice <= 5000)) {
    throw new Error('Check the address, property size and rate before saving.');
  }
  const changed = Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => original[key as keyof typeof fields] !== value)
  );
  if (!Object.keys(changed).length) return original;
  if ('town' in changed) {
    changed.stateCode = deriveUsStateCode(fields.town);
    changed.ianaTimezone = resolvePropertyTimezone(null, fields.town);
  }
  if ('streetAddress' in changed || 'town' in changed) {
    changed.postalCode = fields.streetAddress.match(/\b(\d{5})(?:-\d{4})?$/)?.[1] || '';
  }
  const path = 'properties/' + original.id;
  try {
    await updateDoc(doc(db, 'properties', original.id), { ...changed, updatedAt: serverTimestamp() });
    return { ...original, ...changed };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePropertyIcal(
  propertyId: string,
  icalUrl: string,
  icalConnected: boolean
): Promise<void> {
  const path = `properties/${propertyId}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId), {
      icalUrl: clampStr(icalUrl, FIELD_LIMITS.icalUrl),
      icalConnected,
      lastSyncedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePropertyDefaultCleaner(
  propertyId: string,
  defaultCleanerId: string,
  defaultCleanerName: string
): Promise<void> {
  const path = `properties/${propertyId}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId), {
      defaultCleanerId,
      defaultCleanerName: clampStr(defaultCleanerName, FIELD_LIMITS.displayName),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePropertyDefaultPrice(
  propertyId: string,
  defaultPrice: number
): Promise<void> {
  const path = `properties/${propertyId}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId), {
      defaultPrice: Math.max(30, Math.min(5000, Math.round(Number(defaultPrice) || 180))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHostProperty(propertyId: string): Promise<void> {
  const path = `properties/${propertyId}`;
  try {
    await deleteDoc(doc(db, 'properties', propertyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createJobWithAccess(
  _hostId: string,
  _hostName: string,
  input: {
    propertyId?: string;
    propertyName: string;
    town: string;
    ianaTimezone?: string;
    beds: number;
    baths: number;
    sqft: number;
    cleanType: CleanType;
    scheduledDate: string;
    timeWindow: string;
    urgency: JobUrgency;
    postedPrice: number;
    allowBids: boolean;
    source: JobSource;
    guestCheckoutNote?: string;
    notes?: string;
    invitedCleanerId?: string;
    invitedCleanerName?: string;
    bookingType?: JobBookingType;
    acceptanceExpiresAt?: string;
    recurrence?: JobRecurrence;
    flexibility?: SchedulingFlexibility;
    recurringSeriesId?: string;
    occurrenceIndex?: number;
    streetAddress: string;
    gateCode: string;
    accessNotes: string;
    photos?: JobPhotoDraft[];
    stateCode?: string;
    externalBookingUid?: string;
    feedChannel?: 'manual' | 'airbnb' | 'vrbo' | 'google_calendar';
  }
): Promise<string> {
  if (input.bookingType === 'instant_book') {
    throw new Error('Instant bookings must be created through createInstantBookingViaBackend.');
  }
  const cleanTimeWindow = clampStr(input.timeWindow, 60);
  if (!parseTimeWindowStrict(cleanTimeWindow)) {
    throw new Error(
      'Please enter a valid start and end time window (for example, "10:00 AM - 2:00 PM").'
    );
  }
  const ianaTimezone = resolvePropertyTimezone(input.ianaTimezone, input.town);
  const res = await apiFetchJson<{ jobId: string }>('/api/jobs', {
    method: 'POST',
    body: {
      propertyId: input.propertyId || '',
      propertyName: input.propertyName,
      town: input.town,
      ianaTimezone,
      streetAddress: input.streetAddress,
      gateCode: input.gateCode || '',
      accessNotes: input.accessNotes || '',
      beds: input.beds,
      baths: input.baths,
      sqft: input.sqft,
      cleanType: input.cleanType,
      scheduledDate: input.scheduledDate,
      timeWindow: cleanTimeWindow,
      urgency: input.urgency,
      postedPrice: input.postedPrice,
      allowBids: input.allowBids,
      source: input.source,
      guestCheckoutNote: input.guestCheckoutNote || '',
      notes: input.notes || '',
      invitedCleanerId: input.invitedCleanerId || '',
      recurrence: input.recurrence || 'one_time',
      flexibility: input.flexibility || 'exact',
      photos: sanitizePhotoDrafts(input.photos || []),
      ...(input.externalBookingUid ? { externalBookingUid: input.externalBookingUid } : {}),
      ...(input.feedChannel ? { feedChannel: input.feedChannel } : {}),
    },
  });
  return res.jobId;
}

export interface InstantBookingClientInput {
  cleanerId: string;
  propertyId: string;
  propertyName: string;
  town: string;
  streetAddress: string;
  gateCode: string;
  accessNotes: string;
  beds: number;
  baths: number;
  sqft: number;
  cleanType: CleanType;
  scheduledDate: string;
  timeWindow: string;
  urgency: JobUrgency;
  postedPrice: number;
  source?: JobSource;
  guestCheckoutNote?: string;
  notes?: string;
  recurrence?: JobRecurrence;
  flexibility?: SchedulingFlexibility;
  photos?: JobPhotoDraft[];
}

export interface InstantBookingClientResponse {
  jobId: string;
  status: 'hired';
  bookingType: 'instant_book';
  paymentStatus: 'unpaid';
  assignedCleanerId: string;
  assignedCleanerName: string;
  agreedPrice: number;
  confirmedAt: string;
  slotReservationIds: string[];
  recurringSeriesId?: string;
  occurrenceIndex?: number;
}

/**
 * Executes an instant booking through the trusted backend API (`VITE_API_BASE_URL` aware).
 */
export async function createInstantBookingViaBackend(
  input: InstantBookingClientInput
): Promise<InstantBookingClientResponse> {
  try {
    return await apiFetchJson<InstantBookingClientResponse>('/api/bookings/instant', {
      method: 'POST',
      body: {
        ...input,
        photos: sanitizePhotoDrafts(input.photos || []),
      },
    });
  } catch (err) {
    const reasons = (err as { reasons?: string[] })?.reasons;
    if (reasons && reasons.length > 0) {
      throw new Error(reasons.join(' '));
    }
    throw err;
  }
}

export async function fetchCleanerAvailabilityForDate(
  cleanerId: string,
  scheduledDate: string
): Promise<CleanerPublicAvailabilityResponse> {
  const qs = new URLSearchParams({ date: scheduledDate }).toString();
  return apiFetchJson<CleanerPublicAvailabilityResponse>(
    `/api/cleaners/${encodeURIComponent(cleanerId)}/availability?${qs}`,
    { method: 'GET' }
  );
}

/**
 * Converts sanitized non-PII schedule busy intervals from `/api/cleaners/:cleanerId/availability`
 * into slot-bucket structs so UI eligibility checks never touch locked `/cleanerSlots`.
 */
export async function listCleanerSlotsForDate(
  cleanerId: string,
  scheduledDate: string
): Promise<CleanerSlotReservation[]> {
  const availability = await fetchCleanerAvailabilityForDate(cleanerId, scheduledDate);
  const rows: CleanerSlotReservation[] = [];
  for (const interval of availability.busyIntervals) {
    const startBucket = Math.max(0, Math.floor(interval.startMinute / SLOT_BUCKET_MINUTES));
    const endBucket = Math.min(48, Math.ceil(interval.endMinute / SLOT_BUCKET_MINUTES));
    for (let b = startBucket; b < endBucket; b += 1) {
      rows.push({
        id: `busy_${cleanerId}_${scheduledDate}_${b}`,
        slotId: `busy_${cleanerId}_${scheduledDate}_${b}`,
        cleanerId,
        hostId: '',
        jobId: '',
        scheduledDate,
        slotBucket: b,
        hourBucket: Math.floor(b / 2),
        slotType: interval.slotType,
        timeWindow: availability.weeklyHours,
      });
    }
  }
  return rows;
}

export async function listRecurringPlans(hostId: string): Promise<RecurringServicePlan[]> {
  const path = 'recurringPlans';
  try {
    const q = query(collection(db, path), where('hostId', '==', hostId), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RecurringServicePlan, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function toggleRecurringPlanActive(
  planId: string,
  active: boolean
): Promise<void> {
  await apiFetchJson(`/api/recurring-plans/${encodeURIComponent(planId)}`, {
    method: 'PATCH',
    body: { active: Boolean(active) },
  });
}

export async function scheduleNextRecurringOccurrence(
  _hostId: string,
  _hostName: string,
  plan: RecurringServicePlan,
  access?: { streetAddress?: string; gateCode?: string; accessNotes?: string },
  options?: { requirePreferredCleaner?: boolean }
): Promise<{
  jobId: string;
  occurrenceIndex: number;
  status: 'hired' | 'pending_acceptance' | 'open';
  bookingType: 'instant_book' | 'direct_request' | 'open_job';
  nextOccurrenceDate: string;
  cleanerUnavailableReason?: string;
}> {
  const body = await apiFetchJson<{
    jobId: string;
    occurrenceIndex?: number;
    status?: 'hired' | 'pending_acceptance' | 'open';
    bookingType?: 'instant_book' | 'direct_request' | 'open_job';
    nextOccurrenceDate?: string;
    cleanerUnavailableReason?: string;
  }>('/api/bookings/recurring/next', {
    method: 'POST',
    body: {
      planId: plan.id,
      expectedDate: plan.nextOccurrenceDate,
      ...(access?.streetAddress ? { streetAddress: access.streetAddress } : {}),
      ...(access?.gateCode !== undefined ? { gateCode: access.gateCode } : {}),
      ...(access?.accessNotes !== undefined ? { accessNotes: access.accessNotes } : {}),
      ...(options?.requirePreferredCleaner ? { requirePreferredCleaner: true } : {}),
    },
  });
  return {
    jobId: body.jobId,
    occurrenceIndex: body.occurrenceIndex || (plan.occurrencesCreated || 1) + 1,
    status: body.status || 'open',
    bookingType: body.bookingType || 'open_job',
    nextOccurrenceDate: body.nextOccurrenceDate || plan.nextOccurrenceDate,
    ...(body.cleanerUnavailableReason
      ? { cleanerUnavailableReason: body.cleanerUnavailableReason }
      : {}),
  };
}

export async function listUserNotifications(uid: string): Promise<MarketplaceNotification[]> {
  const path = 'notifications';
  try {
    const q = query(
      collection(db, path),
      where('recipientUid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<MarketplaceNotification, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      read: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function triggerScopedExpirationSweep(): Promise<{
  expiredDirectRequests: number;
  expiredOffers: number;
}> {
  try {
    const data = await apiFetchJson<{
      expiredDirectRequests?: number;
      expiredOffers?: number;
    }>('/api/internal/expire-bookings', {
      method: 'POST',
      body: {},
    });
    return {
      expiredDirectRequests: data.expiredDirectRequests || 0,
      expiredOffers: data.expiredOffers || 0,
    };
  } catch {
    return { expiredDirectRequests: 0, expiredOffers: 0 };
  }
}

export async function addJobPhoto(
  jobId: string,
  _hostId: string,
  draft: JobPhotoDraft,
  _sortOrder?: number,
  _nextTotalCount?: number,
  photoRole: 'focus_area' | 'completion_proof' = 'focus_area'
): Promise<string> {
  const res = await apiFetchJson<{ photos: JobPhoto[] }>(
    `/api/jobs/${encodeURIComponent(jobId)}/photos`,
    {
      method: 'POST',
      body: {
        photoRole,
        photos: [
          {
            roomLabel: clampStr(draft.roomLabel, FIELD_LIMITS.photoRoomLabel) || 'Room',
            focusArea: clampStr(draft.focusArea, FIELD_LIMITS.photoFocusArea),
            imageDataUrl: draft.imageDataUrl.slice(0, FIELD_LIMITS.photoUrlMax),
          },
        ],
      },
    }
  );
  return res.photos?.[0]?.id || '';
}

export async function updateJobPhotoMeta(
  jobId: string,
  photoId: string,
  patch: { roomLabel: string; focusArea: string; sortOrder: number }
): Promise<void> {
  await apiFetchJson(
    `/api/jobs/${encodeURIComponent(jobId)}/photos/${encodeURIComponent(photoId)}`,
    {
      method: 'PATCH',
      body: {
        roomLabel: clampStr(patch.roomLabel, FIELD_LIMITS.photoRoomLabel) || 'Room',
        focusArea: clampStr(patch.focusArea, FIELD_LIMITS.photoFocusArea),
        sortOrder: Math.max(0, Math.min(FIELD_LIMITS.jobPhotosMax - 1, patch.sortOrder)),
      },
    }
  );
}

export async function deleteJobPhoto(
  jobId: string,
  photoId: string,
  _nextTotalCount?: number
): Promise<void> {
  await apiFetchJson(
    `/api/jobs/${encodeURIComponent(jobId)}/photos/${encodeURIComponent(photoId)}`,
    {
      method: 'DELETE',
    }
  );
}

export async function fetchJobAccessDetails(jobId: string): Promise<JobAccessDetails | null> {
  const path = `jobs/${jobId}/access/details`;
  try {
    const snap = await getDoc(doc(db, 'jobs', jobId, 'access', 'details'));
    if (!snap.exists()) return null;
    return snap.data() as JobAccessDetails;
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateJobAccessDetails(
  jobId: string,
  access: {
    streetAddress: string;
    gateCode: string;
    accessNotes: string;
  }
): Promise<void> {
  const path = `jobs/${jobId}/access/details`;
  try {
    const accessRef = doc(db, 'jobs', jobId, 'access', 'details');
    await updateDoc(accessRef, {
      streetAddress:
        clampStr(access.streetAddress, FIELD_LIMITS.streetAddress) ||
        'Address shared on confirmation',
      gateCode: clampStr(access.gateCode || '', FIELD_LIMITS.gateCode),
      accessNotes: clampStr(access.accessNotes || '', FIELD_LIMITS.accessNotes),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitJobBid(
  job: Job,
  _cleaner: {
    uid: string;
    displayName: string;
    idVerified: boolean;
    backgroundChecked: boolean;
    isInsured?: boolean;
    insuranceBonded?: boolean;
    insuranceCarrier?: string;
    insuranceCoverageLimit?: string;
    yearsExperience: number;
    bringsSupplies: boolean;
  },
  bidAmount: number,
  bidType: 'take_posted' | 'custom_bid',
  message: string
): Promise<string> {
  const res = await apiFetchJson<{ bidId: string }>(
    `/api/jobs/${encodeURIComponent(job.id)}/bids`,
    {
      method: 'POST',
      body: {
        bidAmount,
        bidType,
        message: clampStr(message, FIELD_LIMITS.bidMessage),
      },
    }
  );
  return res.bidId;
}

export async function listBidsForJob(jobId: string, uid: string, asHost: boolean): Promise<JobBid[]> {
  const path = `jobs/${jobId}/bids`;
  try {
    const q = query(
      collection(db, 'jobs', jobId, 'bids'),
      where(asHost ? 'hostId' : 'cleanerId', '==', uid),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<JobBid, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Customer sends a marketplace offer on the trusted backend (derives timestamp expiry).
 */
export async function sendOfferToApplicant(
  jobId: string,
  bid: Pick<JobBid, 'id' | 'cleanerId'>,
  _scheduledDate?: string,
  _ianaTimezone?: string
): Promise<string> {
  const res = await apiFetchJson<{ acceptanceExpiresAt: string }>(
    `/api/jobs/${encodeURIComponent(jobId)}/offers`,
    {
      method: 'POST',
      body: { bidId: bid.id },
    }
  );
  return res.acceptanceExpiresAt;
}

/**
 * Cleaner accepts a direct booking request or customer offer via trusted backend transaction.
 */
export async function cleanerAcceptBooking(
  job: Job,
  _cleanerId: string,
  _cleanerName: string,
  _agreedPrice: number,
  bidId?: string,
  _otherPendingBidIds: string[] = []
): Promise<string[]> {
  const res = await apiFetchJson<{ slotReservationIds: string[] }>(
    `/api/jobs/${encodeURIComponent(job.id)}/accept`,
    {
      method: 'POST',
      body: bidId ? { bidId } : {},
    }
  );
  return res.slotReservationIds || [];
}

/**
 * Cleaner declines a direct request or customer offer on an open job via trusted backend.
 */
export async function cleanerDeclineBooking(
  job: Job,
  bidId?: string
): Promise<void> {
  await apiFetchJson(`/api/jobs/${encodeURIComponent(job.id)}/decline`, {
    method: 'POST',
    body: bidId || job.selectedBidId ? { bidId: bidId || job.selectedBidId } : {},
  });
}

/**
 * Triggers a scoped server-side expiration sweep for overdue requests/offers.
 */
export async function markBookingOrOfferExpired(
  _job: Job,
  _bidId?: string
): Promise<void> {
  await triggerScopedExpirationSweep();
}

export async function withdrawJobBid(jobId: string, bidId: string): Promise<void> {
  await apiFetchJson(
    `/api/jobs/${encodeURIComponent(jobId)}/bids/${encodeURIComponent(bidId)}/withdraw`,
    {
      method: 'POST',
      body: {},
    }
  );
}

export async function updateJobExecutionStatus(
  jobId: string,
  nextStatus: 'on_the_way' | 'arrived' | 'completed'
): Promise<void> {
  await apiFetchJson(`/api/jobs/${encodeURIComponent(jobId)}/status`, {
    method: 'POST',
    body: { status: nextStatus },
  });
}

export async function rescheduleConfirmedJobViaBackend(
  jobId: string,
  input: {
    scheduledDate: string;
    timeWindow: string;
    guestCheckoutNote: string;
    notes: string;
    postedPrice: number;
  }
): Promise<{
  scheduledDate: string;
  timeWindow: string;
  rescheduledAt: string;
  rescheduleCount: number;
  slotReservationIds: string[];
}> {
  try {
    const body = await apiFetchJson<{
      scheduledDate?: string;
      timeWindow?: string;
      rescheduledAt?: string;
      rescheduleCount?: number;
      slotReservationIds?: string[];
    }>('/api/bookings/reschedule', {
      method: 'POST',
      body: {
        jobId,
        scheduledDate: input.scheduledDate,
        timeWindow: clampStr(input.timeWindow, 60),
        guestCheckoutNote: clampStr(input.guestCheckoutNote, FIELD_LIMITS.guestCheckoutNote),
        notes: clampStr(input.notes, FIELD_LIMITS.notes),
        postedPrice: Math.max(30, Math.min(5000, Math.round(input.postedPrice))),
      },
    });
    return {
      scheduledDate: body.scheduledDate || input.scheduledDate,
      timeWindow: body.timeWindow || input.timeWindow,
      rescheduledAt: body.rescheduledAt || new Date().toISOString(),
      rescheduleCount: body.rescheduleCount || 1,
      slotReservationIds: body.slotReservationIds || [],
    };
  } catch (err) {
    const reasons = (err as { reasons?: string[] })?.reasons;
    if (reasons && reasons.length > 0) {
      throw new Error(reasons.join(' '));
    }
    throw err;
  }
}

export async function rescheduleJob(
  jobId: string,
  input: {
    scheduledDate: string;
    timeWindow: string;
    guestCheckoutNote: string;
    notes: string;
    postedPrice: number;
  },
  currentStatus?: Job['status']
): Promise<void> {
  const cleanWindow = clampStr(input.timeWindow, 60);
  if (!parseTimeWindowStrict(cleanWindow)) {
    throw new Error(
      'Please enter a valid start and end time window (for example, "10:00 AM - 2:00 PM").'
    );
  }
  if (currentStatus === 'hired') {
    await rescheduleConfirmedJobViaBackend(jobId, input);
    return;
  }
  await apiFetchJson(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'PATCH',
    body: {
      scheduledDate: input.scheduledDate,
      timeWindow: cleanWindow,
      guestCheckoutNote: clampStr(input.guestCheckoutNote, FIELD_LIMITS.guestCheckoutNote),
      notes: clampStr(input.notes, FIELD_LIMITS.notes),
      postedPrice: Math.max(30, Math.min(5000, Math.round(input.postedPrice))),
    },
  });
}

export async function releaseJobPayment(
  jobId: string,
  tip?: { amount: number; note?: string },
  _jobSnapshot?: Job
): Promise<void> {
  await apiFetchJson(`/api/jobs/${encodeURIComponent(jobId)}/payment/release`, {
    method: 'POST',
    body: {},
  });

  const numericTip = Number(tip?.amount || 0);
  if (tip && Number.isFinite(numericTip) && numericTip >= FIELD_LIMITS.tipMin) {
    await apiFetchJson(`/api/jobs/${encodeURIComponent(jobId)}/tip`, {
      method: 'POST',
      body: {
        tipAmount: numericTip,
        tipNote: clampStr(tip.note || '', FIELD_LIMITS.tipNote),
      },
    });
  }
}

export async function cancelHostJob(
  jobId: string,
  _slotReservationIds: string[] = []
): Promise<void> {
  await apiFetchJson(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    body: {},
  });
}

export async function sendJobMessage(
  jobId: string,
  senderId: string,
  senderName: string,
  senderRole: 'host' | 'cleaner',
  text: string
): Promise<void> {
  const msgId = generateSafeId('msg');
  const path = `jobs/${jobId}/messages/${msgId}`;
  try {
    await setDoc(doc(db, 'jobs', jobId, 'messages', msgId), {
      jobId,
      senderId,
      senderName: clampStr(senderName, FIELD_LIMITS.displayName) || 'Member',
      senderRole,
      text: clampStr(text, FIELD_LIMITS.chatText),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listJobMessages(jobId: string): Promise<JobMessage[]> {
  const path = `jobs/${jobId}/messages`;
  try {
    const q = query(
      collection(db, 'jobs', jobId, 'messages'),
      orderBy('createdAt', 'asc'),
      limitToLast(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<JobMessage, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function clampStar(val: number): number {
  return Math.max(1, Math.min(5, Math.round(Number(val) || 5)));
}

export async function submitCleanerReview(input: {
  job: Job;
  hostId: string;
  hostName: string;
  hostType: HostType;
  rating: number;
  thoroughnessRating: number;
  punctualityRating: number;
  communicationRating: number;
  wouldRebook: boolean;
  comment: string;
}): Promise<CleanerReview> {
  const res = await apiFetchJson<{ reviewId: string }>(
    `/api/jobs/${encodeURIComponent(input.job.id)}/reviews`,
    {
      method: 'POST',
      body: {
        rating: clampStar(input.rating),
        thoroughnessRating: clampStar(input.thoroughnessRating),
        punctualityRating: clampStar(input.punctualityRating),
        communicationRating: clampStar(input.communicationRating),
        wouldRebook: Boolean(input.wouldRebook),
        comment: clampStr(input.comment, FIELD_LIMITS.reviewComment),
      },
    }
  );
  return {
    id: res.reviewId || `rev_${input.job.id}`,
    jobId: input.job.id,
    cleanerId: input.job.assignedCleanerId,
    cleanerName:
      clampStr(input.job.assignedCleanerName, FIELD_LIMITS.displayName) || 'Solo Cleaner',
    hostId: input.hostId,
    hostName: clampStr(input.hostName, FIELD_LIMITS.displayName) || 'Homeowner',
    hostType: input.hostType,
    town: clampStr(input.job.town, FIELD_LIMITS.homeTown) || 'Portland, ME',
    cleanType: input.job.cleanType,
    completedDate: input.job.scheduledDate,
    rating: clampStar(input.rating),
    thoroughnessRating: clampStar(input.thoroughnessRating),
    punctualityRating: clampStar(input.punctualityRating),
    communicationRating: clampStar(input.communicationRating),
    wouldRebook: Boolean(input.wouldRebook),
    comment: clampStr(input.comment, FIELD_LIMITS.reviewComment),
    isPublished: true,
    createdAt: new Date().toISOString(),
  };
}

export async function listPublishedReviews(): Promise<CleanerReview[]> {
  const path = 'reviews';
  try {
    const q = query(
      collection(db, path),
      where('isPublished', '==', true),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CleanerReview, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listUserLedgerEntries(uid: string): Promise<LedgerEntry[]> {
  const path = 'ledgerEntries';
  try {
    const [hostSnap, cleanerSnap] = await Promise.all([
      getDocs(query(collection(db, path), where('hostId', '==', uid), limit(100))),
      getDocs(query(collection(db, path), where('cleanerId', '==', uid), limit(100))),
    ]);
    const byId = new Map<string, LedgerEntry>();
    for (const d of [...hostSnap.docs, ...cleanerSnap.docs]) {
      byId.set(d.id, { id: d.id, ...(d.data() as Omit<LedgerEntry, 'id'>) });
    }
    return Array.from(byId.values()).sort((a, b) =>
      b.recordedDate.localeCompare(a.recordedDate)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listUserCalendarRules(
  uid: string
): Promise<GoogleCalendarSyncRule[]> {
  const path = `users/${uid}/calendarRules`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'calendarRules'), limit(30)));
    return snap.docs.map((d) => d.data() as GoogleCalendarSyncRule);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertUserCalendarRule(
  uid: string,
  rule: GoogleCalendarSyncRule
): Promise<void> {
  const path = `users/${uid}/calendarRules/${rule.propertyId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'calendarRules', rule.propertyId), {
      propertyId: rule.propertyId,
      googleCalendarId: clampStr(rule.googleCalendarId, 240),
      googleCalendarSummary: clampStr(rule.googleCalendarSummary, 160),
      autoSyncEnabled: Boolean(rule.autoSyncEnabled),
      matchMode: rule.matchMode === 'all_events' ? 'all_events' : 'bookings_only',
      defaultTimeWindow: clampStr(rule.defaultTimeWindow || '10:30 AM – 3:30 PM', 60),
      turnoverRate: Math.max(30, Math.min(5000, Number(rule.turnoverRate) || 200)),
      sameDayBonus: Math.max(0, Math.min(500, Number(rule.sameDayBonus) || 0)),
      allowBids: Boolean(rule.allowBids),
      preferredCleanerId: clampStr(rule.preferredCleanerId || '', 128),
      ...(rule.lastSyncedAt ? { lastSyncedAt: clampStr(rule.lastSyncedAt, 40) } : {}),
      ...(typeof rule.lastImportedCount === 'number'
        ? { lastImportedCount: Math.max(0, Math.min(1000, Math.round(rule.lastImportedCount))) }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserCalendarRule(
  uid: string,
  propertyId: string
): Promise<void> {
  const path = `users/${uid}/calendarRules/${propertyId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'calendarRules', propertyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listUserSyncedCalendarEvents(
  uid: string
): Promise<SyncedCalendarMap> {
  const path = `users/${uid}/syncedCalendarEvents`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'syncedCalendarEvents'), limit(150))
    );
    const map: SyncedCalendarMap = {};
    for (const d of snap.docs) {
      const data = d.data() as SyncedCalendarEventLink & { jobId?: string };
      map[d.id] = {
        eventId: data.eventId,
        calendarId: data.calendarId,
        calendarSummary: data.calendarSummary,
        htmlLink: data.htmlLink,
        syncedAt: data.syncedAt,
        lastSignature: data.lastSignature,
      };
    }
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertUserSyncedCalendarEvent(
  uid: string,
  jobId: string,
  link: SyncedCalendarEventLink
): Promise<void> {
  const path = `users/${uid}/syncedCalendarEvents/${jobId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'syncedCalendarEvents', jobId), {
      jobId,
      eventId: clampStr(link.eventId, 240),
      calendarId: clampStr(link.calendarId, 240),
      calendarSummary: clampStr(link.calendarSummary, 160),
      ...(link.htmlLink ? { htmlLink: clampStr(link.htmlLink, 400) } : {}),
      syncedAt: clampStr(link.syncedAt || todayIsoDate(0), 40),
      ...(link.lastSignature ? { lastSignature: clampStr(link.lastSignature, 200) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserSyncedCalendarEvent(
  uid: string,
  jobId: string
): Promise<void> {
  const path = `users/${uid}/syncedCalendarEvents/${jobId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'syncedCalendarEvents', jobId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Book a fixed-price open job in one tap. The server checks the cleaner's ID check,
 * payouts and calendar, then confirms the booking and tells the host.
 */
export async function claimJob(jobId: string): Promise<{ status: 'hired'; agreedPrice: number }> {
  return apiFetchJson<{ status: 'hired'; agreedPrice: number }>(
    `/api/jobs/${encodeURIComponent(jobId)}/claim`,
    { method: 'POST' }
  );
}
