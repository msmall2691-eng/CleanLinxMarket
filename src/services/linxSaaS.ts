import { apiFetchJson } from '../lib/apiClient';
import type {
  CleanerBackgroundCheckStatus,
  CleanerInsuranceStatus,
  Job,
  ParsedTurnoverEvent,
  StripeSubscriptionStatus,
  UserNotificationPreferences,
} from '../types/linx';

export interface StripeReadiness {
  configured: boolean;
  webhookConfigured: boolean;
  strPriceConfigured: boolean;
  homePassPriceConfigured: boolean;
}

export interface NotificationChannelReadiness {
  smsConfigured: boolean;
  emailConfigured: boolean;
}

export interface PlatformStatusResponse {
  isAdmin: boolean;
  stripe: StripeReadiness;
  notifications: NotificationChannelReadiness;
  storage: { configured: boolean };
}

export interface StripeConnectStatusResponse {
  connected: boolean;
  accountId: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  stripeConfigured: boolean;
}

export interface StripeConnectOnboardingResponse {
  accountId: string;
  onboardingUrl: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}

export interface StripeCheckoutResponse {
  sessionId?: string;
  checkoutSessionId?: string;
  checkoutUrl: string;
  amounts?: {
    agreedPriceCents: number;
    hostBookingFeeCents: number;
    cleanerPlatformFeeCents: number;
    applicationFeeCents: number;
    cleanerNetCents: number;
    customerTotalCents: number;
  };
}

export interface SubscriptionCheckoutResponse {
  sessionId?: string;
  checkoutUrl: string;
  plan?: 'str_pro' | 'home_pass';
}

export interface BillingPortalResponse {
  portalUrl: string;
}

export interface RefundResponse {
  refundId: string;
  status: string;
  amountCents: number;
}

export interface NotificationPreferencesResponse {
  preferences: UserNotificationPreferences;
  readiness: NotificationChannelReadiness;
}

export interface ServerIcalSyncResponse {
  propertyId: string;
  fetchedAt: string;
  rawIcs: string;
  upcomingEvents: ParsedTurnoverEvent[];
  totalEvents: number;
}

export interface SignedUploadResponse {
  uploadUrl: string;
  objectPath: string;
  contentType: string;
  expiresAt: string;
}

export interface AdminAuditEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt?: unknown;
}

export interface AdminOverviewResponse {
  counts: {
    totalCleaners: number;
    verifiedCleaners: number;
    pendingVerifications: number;
    activeJobs: number;
    disputedOrFailedPayments: number;
  };
  readiness: {
    stripe: StripeReadiness;
    notifications: NotificationChannelReadiness;
    storage: { configured: boolean };
  };
  recentAuditLogs: AdminAuditEntry[];
}

export interface AdminVerificationQueueItem {
  cleanerId: string;
  displayName: string;
  homeTown: string;
  marketplaceActive: boolean;
  idVerified: boolean;
  backgroundCheckStatus: CleanerBackgroundCheckStatus;
  insuranceStatus: CleanerInsuranceStatus;
  insuranceCarrier: string;
  insurancePolicyNumber: string;
  insuranceCoverageLimit: string;
  insuranceBonded: boolean;
  insuranceBondAmount: string;
  insuranceExpiresAt: string;
  insuranceCertificateUrl: string;
  insuranceSubmittedAt: string;
  backgroundCheckRequestedAt: string;
  idDocumentSubmittedAt: string;
  completedJobsCount: number;
}

export async function fetchPlatformStatus(): Promise<PlatformStatusResponse> {
  return apiFetchJson<PlatformStatusResponse>('/api/platform/status', {
    method: 'GET',
  });
}

export async function fetchCleanerStripeStatus(): Promise<StripeConnectStatusResponse> {
  return apiFetchJson<StripeConnectStatusResponse>('/api/stripe/connect/status', {
    method: 'GET',
  });
}

export async function startCleanerStripeOnboarding(): Promise<StripeConnectOnboardingResponse> {
  return apiFetchJson<StripeConnectOnboardingResponse>('/api/stripe/connect/onboarding', {
    method: 'POST',
    body: {},
  });
}

export async function createJobStripeCheckout(jobId: string): Promise<StripeCheckoutResponse> {
  return apiFetchJson<StripeCheckoutResponse>(
    `/api/payments/jobs/${encodeURIComponent(jobId)}/checkout`,
    {
      method: 'POST',
      body: {},
    }
  );
}

export async function createJobStripeTipCheckout(
  jobId: string,
  tipAmount: number,
  tipNote?: string
): Promise<StripeCheckoutResponse> {
  return apiFetchJson<StripeCheckoutResponse>(
    `/api/payments/jobs/${encodeURIComponent(jobId)}/tip-checkout`,
    {
      method: 'POST',
      body: { tipAmount, tipNote },
    }
  );
}

export interface ConfirmCheckoutResponse {
  status: 'paid' | 'processing' | 'unpaid';
  kind: 'job_payment' | 'job_tip';
  jobId: string;
}

/** Records a checkout the host just finished, without waiting on Stripe's webhook. */
export async function confirmCheckoutSession(sessionId: string): Promise<ConfirmCheckoutResponse> {
  return apiFetchJson<ConfirmCheckoutResponse>('/api/payments/checkout/confirm', {
    method: 'POST',
    body: { sessionId },
  });
}

export async function refundJobPayment(
  jobId: string,
  options?: { amountCents?: number; reason?: string }
): Promise<RefundResponse> {
  return apiFetchJson<RefundResponse>(
    `/api/payments/jobs/${encodeURIComponent(jobId)}/refund`,
    {
      method: 'POST',
      body: options || {},
    }
  );
}

export async function createSubscriptionCheckout(
  plan: 'str_pro' | 'home_pass'
): Promise<SubscriptionCheckoutResponse> {
  // STR Pro quantity is computed on the server from connected listings.
  return apiFetchJson<SubscriptionCheckoutResponse>('/api/billing/subscription/checkout', {
    method: 'POST',
    body: { plan },
  });
}

/**
 * Asks the server to bring the STR Pro listing count on Stripe in line with
 * the host's properties. Fire-and-forget: a failure here never blocks the
 * property change, and the hourly server sweep catches up.
 */
export function requestStrProQuantityReconcile(): void {
  apiFetchJson<unknown>('/api/billing/subscription/reconcile', { method: 'POST', body: {} }).catch(
    () => undefined
  );
}

export async function openBillingPortal(): Promise<BillingPortalResponse> {
  return apiFetchJson<BillingPortalResponse>('/api/billing/subscription/portal', {
    method: 'POST',
    body: {},
  });
}

export async function fetchNotificationPreferences(): Promise<NotificationPreferencesResponse> {
  return apiFetchJson<NotificationPreferencesResponse>('/api/notifications/preferences', {
    method: 'GET',
  });
}

export async function updateNotificationPreferences(
  patch: Partial<UserNotificationPreferences>
): Promise<NotificationPreferencesResponse> {
  return apiFetchJson<NotificationPreferencesResponse>('/api/notifications/preferences', {
    method: 'PATCH',
    body: patch,
  });
}

export async function syncPropertyIcalOnServer(
  propertyId: string,
  icalUrl?: string
): Promise<ServerIcalSyncResponse> {
  return apiFetchJson<ServerIcalSyncResponse>(
    `/api/properties/${encodeURIComponent(propertyId)}/ical-sync`,
    {
      method: 'POST',
      body: icalUrl ? { icalUrl } : {},
    }
  );
}

export async function requestSignedMediaUpload(params: {
  purpose: 'job_photo' | 'completion_proof' | 'insurance_certificate' | 'profile_avatar' | 'id_document';
  contentType: string;
  byteSize: number;
  jobId?: string;
}): Promise<SignedUploadResponse> {
  return apiFetchJson<SignedUploadResponse>('/api/storage/signed-upload', {
    method: 'POST',
    body: params,
  });
}

export async function fetchAdminOverview(): Promise<AdminOverviewResponse> {
  return apiFetchJson<AdminOverviewResponse>('/api/admin/overview', {
    method: 'GET',
  });
}

export type AdminFunnelPath = 'residential' | 'str_host' | 'cleaner' | 'unspecified';
export type AdminFunnelPathCounts = Record<AdminFunnelPath, number>;

export interface AdminFunnelDay {
  date: string;
  landingViews: number;
  pathSelected: AdminFunnelPathCounts;
  signupStarted: AdminFunnelPathCounts;
  signupCompleted: AdminFunnelPathCounts;
}

export interface AdminFunnelResponse {
  days: number;
  from: string;
  to: string;
  timeZone: string;
  totals: Omit<AdminFunnelDay, 'date'>;
  daily: AdminFunnelDay[];
}

export async function fetchAdminFunnel(days = 30): Promise<AdminFunnelResponse> {
  return apiFetchJson<AdminFunnelResponse>(`/api/admin/analytics/funnel?days=${encodeURIComponent(String(days))}`, {
    method: 'GET',
  });
}

export async function fetchAdminVerifications(): Promise<{ queue: AdminVerificationQueueItem[] }> {
  return apiFetchJson<{ queue: AdminVerificationQueueItem[] }>('/api/admin/verifications', {
    method: 'GET',
  });
}

export async function submitAdminVerificationDecision(
  cleanerId: string,
  decision: {
    idVerified?: boolean;
    backgroundCheckStatus?: CleanerBackgroundCheckStatus;
    insuranceStatus?: CleanerInsuranceStatus;
    note?: string;
  }
): Promise<{ cleanerId: string }> {
  return apiFetchJson<{ cleanerId: string }>(
    `/api/admin/verifications/${encodeURIComponent(cleanerId)}/decision`,
    {
      method: 'POST',
      body: decision,
    }
  );
}

export async function fetchAdminDisputes(): Promise<{ jobs: Job[] }> {
  return apiFetchJson<{ jobs: Job[] }>('/api/admin/disputes', {
    method: 'GET',
  });
}

export async function updateAdminUserSuspension(
  uid: string,
  suspended: boolean,
  reason: string
): Promise<{ uid: string; accountSuspended: boolean }> {
  return apiFetchJson<{ uid: string; accountSuspended: boolean }>(
    `/api/admin/users/${encodeURIComponent(uid)}/suspension`,
    {
      method: 'POST',
      body: { suspended, reason },
    }
  );
}

export function formatSubscriptionStatusLabel(status?: StripeSubscriptionStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'trialing':
      return 'Trialing';
    case 'past_due':
      return 'Past Due';
    case 'canceled':
      return 'Canceled';
    case 'unpaid':
      return 'Unpaid';
    default:
      return 'None';
  }
}

/**
 * Uploads a photo of the cleaner's government ID straight to private storage, then sends it to
 * LINX for review. The file never passes through our server and is only viewable by an admin.
 */
export async function uploadCleanerIdDocument(file: File): Promise<void> {
  const signed = await requestSignedMediaUpload({
    purpose: 'id_document',
    contentType: file.type,
    byteSize: file.size,
  });
  const put = await fetch(signed.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': signed.contentType },
    body: file,
  });
  if (!put.ok) {
    throw new Error('The ID photo could not be uploaded. Please try again.');
  }
  await apiFetchJson<{ idReviewPending: true }>('/api/cleaner-profiles/me/id-document', {
    method: 'POST',
    body: { objectPath: signed.objectPath },
  });
}

export async function fetchAdminIdDocumentUrl(cleanerId: string): Promise<string> {
  const res = await apiFetchJson<{ url: string }>(
    `/api/admin/verifications/${encodeURIComponent(cleanerId)}/id-document`,
    { method: 'GET' }
  );
  return res.url;
}
