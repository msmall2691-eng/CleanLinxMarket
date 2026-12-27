import { jobLink } from './server/jobLinks.ts';
import {zipMarket} from './server/zipMarket.ts';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  executeInstantBooking,
  InstantBookingError,
  rescheduleConfirmedBooking,
  scheduleRecurringOccurrence,
  validateInstantBookingAvailability,
  type InstantBookingAdapter,
  type InstantBookingRequestPayload,
  type RescheduleConfirmedRequestPayload,
  type ScheduleRecurringOccurrenceRequestPayload,
} from './server/instantBookingService.ts';
import {
  runExpirationSweep,
  verifyCronSecret,
  type ExpirationSweepAdapter,
} from './server/expirationService.ts';
import { SlidingWindowRateLimiter } from './server/rateLimiter.ts';
import { createStaticAssetMiddleware } from './server/staticAssets.ts';
import { getFunnelSummary, parseFunnelEvent, recordFunnelEvent } from './server/funnelAnalytics.ts';
import {
  getAdminFirestore,
  getConfiguredFirestoreDatabaseId,
  getConfiguredProjectId,
  isEmulatorEnvironment,
  verifySchedulerOidcToken,
  type VerifiedOidcCaller,
} from './server/firebaseAdmin.ts';
import { listActiveSchedule, listAdminFollowUps, updateAdminFollowUps } from './server/adminFollowUps.ts';
import { AdminBookingAdapter, AdminExpirationAdapter } from './server/adminAdapters.ts';
import { profileRef, updateWorkflow } from './server/ownerWorkflow.ts';
import type { Firestore } from 'firebase-admin/firestore';
import {
  addJobPhotosOnBackend,
  AdminMarketplaceAdapter,
  cancelCustomerJobOnBackend,
  cleanerAcceptBookingOnBackend,
  claimFixedPriceJobOnBackend,
  cleanerDeclineBookingOnBackend,
  createMarketplaceJobOnBackend,
  deleteJobPhotoOnBackend,
  getCleanerPublicAvailability,
  getOwnCleanerPrivateVerification,
  getPropertyBackupCleanersOnBackend,
  initializeCleanerProfileOnBackend,
  migrateUserAccountRole,
  releaseJobPaymentOnBackend,
  savePropertyBackupCleanersOnBackend,
  matchOpenJob,
  sendCustomerOfferOnBackend,
  submitCleanerReviewOnBackend,
  submitJobBidOnBackend,
  updateCleanerExecutionStatusOnBackend,
  updateCleanerProfileOnBackend,
  updateJobPhotoMetaOnBackend,
  updateOpenOrPendingJobOnBackend,
  updateRecurringPlanOnBackend,
  withdrawJobBidOnBackend,
  type CreateMarketplaceJobPayload,
  type MarketplaceAdapter,
  type SubmitBidPayload,
  type SubmitReviewPayload,
  type UpdateOpenJobPayload,
  submitCleanerIdDocumentOnBackend,
} from './server/marketplaceService.ts';
import { buildAllowedCorsOrigins, createRestrictedCorsMiddleware } from './server/cors.ts';
import {
  createCleanerConnectOnboardingLink,
  createCustomerBillingPortalSession,
  createJobPaymentCheckoutSession,
  createJobTipCheckoutSession,
  confirmCheckoutSessionForHost,
  createSubscriptionCheckoutSession,
  getStripeReadiness,
  processVerifiedStripeWebhook,
  refundStripeJobPayment,
  resolveSafeReturnOrigin,
  syncCleanerConnectAccountStatus,
} from './server/stripeService.ts';
import {
  dispatchLiveLifecycleNotification,
  getNotificationReadiness,
  getUserNotificationPreferences,
  handleInboundTwilioSmsOptOut,
  saveUserNotificationPreferences,
  verifyTwilioSignature,
} from './server/notificationDeliveryService.ts';
import { queueCleanerWorkAlert } from './server/cleanerAlerts.ts';
import { queueHostAlert, queueNearbyCleanerAlerts } from './server/jobAlerts.ts';
import {
  runScheduledIcalSyncSweep,
  syncPropertyIcalOnBackend,
} from './server/icalSyncService.ts';
import { startBackgroundSweeps } from './server/backgroundSweeps.ts';
import { getPublicStats } from './server/publicStatsService.ts';
import { publicActivity, getPublicNearby, NEARBY_RADIUS_MILES, type NearbyKind } from './server/publicNearbyService.ts';
import {
  lookup as lookupTownCoords,
  search as searchTowns,
  TOWN_QUERY_MAX_LENGTH,
  TOWN_QUERY_MIN_LENGTH,
  TOWN_SEARCH_MAX_RESULTS,
} from './server/townDirectory.ts';
import { setTownCoordsResolver } from './src/lib/bookingEligibility.ts';
import {
  assertCleanerPayoutReady,
  backfillPayoutReadyFlags,
} from './server/payoutReadiness.ts';
import {
  assertAuthorizedAdmin,
  getAdminDashboardOverview,
  getAdminJobCounts,
  getPlatformReadinessStatus,
  isAuthorizedAdmin,
  listAdminPaymentDisputes,
  listAdminUsers,
  listAdminVerificationQueue,
  setAdminUserSuspension,
  submitAdminVerificationDecision,
  getCleanerIdDocumentPath,
} from './server/adminOpsService.ts';
import {
  createSignedMediaUploadUrl,
  createSignedMediaReadUrl,
  idDocumentPrefixFor,
  mediaObjectExists,
  getStorageReadiness,
  type SignedUploadPurpose,
} from './server/storageService.ts';
import type {
  AccountRole,
  CleanerBackgroundCheckStatus,
  CleanerInsuranceStatus,
  JobPhotoDraft,
  UserAccount,
  UserNotificationPreferences,
} from './src/types/linx.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new InstantBookingError(
      401,
      'MISSING_AUTH_TOKEN',
      'Authorization Bearer token is required.'
    );
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new InstantBookingError(
      401,
      'MISSING_AUTH_TOKEN',
      'Authorization Bearer token is required.'
    );
  }
  return token;
}

function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function hashTokenKey(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 24);
}

export interface CreateLinxAppOptions {
  bookingAdapter?: InstantBookingAdapter;
  marketplaceAdapter?: MarketplaceAdapter;
  createExpirationAdapter?: (authToken: string) => ExpirationSweepAdapter;
  verifySchedulerOidc?: (params: {
    bearerToken: string;
    expectedAudience: string;
    expectedServiceAccountEmail?: string;
  }) => Promise<VerifiedOidcCaller | null>;
  schedulerOidcAudience?: string;
  schedulerServiceAccountEmail?: string;
  cronSecret?: string;
  allowedOrigins?: string[];
  rateLimits?: {
    validateIpMax?: number;
    validateUserMax?: number;
    mutateIpMax?: number;
    mutateUserMax?: number;
    authIpMax?: number;
    authUserMax?: number;
    windowMs?: number;
  };
}

/** Scheduled calendar sweep that also posts turnover jobs and alerts cleaners like a manual post. */
function runIcalSweepWithJobs(db: Firestore) {
  return runScheduledIcalSyncSweep(db, {
    adapter: new AdminMarketplaceAdapter(db),
    onJobCreated: (result) => {
      if (result.bookingType === 'direct_request') {
        queueCleanerWorkAlert(getAdminFirestore, { jobId: result.jobId, kind: 'direct_request' });
      } else if (result.status === 'open') {
        queueNearbyCleanerAlerts(getAdminFirestore, result.jobId, new Date().toISOString().slice(0, 10));
      }
    },
  });
}

export function createLinxApp(options: CreateLinxAppOptions = {}) {
  const app = express();

  // Booking checks run here, so give them coordinates for any US town (loaded on first use).
  setTownCoordsResolver(lookupTownCoords);

  // Configure Express trust proxy for Cloud Run (single reverse proxy hop)
  app.set('trust proxy', process.env.TRUST_PROXY === 'false' ? false : 1);
  app.disable('x-powered-by');

  // Baseline security headers (preserves iframe embedding compatibility)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=()');
    next();
  });

  // Restricted CORS for browser-to-Cloud-Run API communication
  const allowedOrigins = buildAllowedCorsOrigins({
    explicitOrigins: options.allowedOrigins,
  });
  app.use('/api', createRestrictedCorsMiddleware(allowedOrigins));

  // Verified Stripe Webhook (MUST precede express.json() so raw Buffer signature verification works)
  app.post(
    '/api/webhooks/stripe',
    express.raw({ type: 'application/json', limit: '2mb' }),
    async (req: Request, res: Response) => {
      try {
        const sig = typeof req.headers['stripe-signature'] === 'string'
          ? req.headers['stripe-signature']
          : '';
        const rawBody = Buffer.isBuffer(req.body)
          ? req.body
          : Buffer.from(typeof req.body === 'string' ? req.body : '', 'utf8');
        const result = await processVerifiedStripeWebhook({
          db: getAdminFirestore(),
          rawBody,
          signatureHeader: sig,
        });
        res.status(200).json(result);
      } catch (err: unknown) {
        if (err instanceof InstantBookingError) {
          res.status(err.statusCode).json({ code: err.code, error: err.message });
          return;
        }
        res.status(500).json({ code: 'WEBHOOK_ERROR', error: 'Unable to process Stripe webhook.' });
      }
    }
  );

  // TCPA-compliant Twilio inbound SMS webhook (STOP / START opt-out management)
  app.post(
    '/api/webhooks/twilio/sms',
    express.urlencoded({ extended: false, limit: '64kb' }),
    async (req: Request, res: Response) => {
      try {
        const authToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
        if (!authToken) {
          res.status(503).json({ code: 'TWILIO_NOT_CONFIGURED', error: 'Twilio webhook token not configured.' });
          return;
        }
        const sig = typeof req.headers['x-twilio-signature'] === 'string'
          ? req.headers['x-twilio-signature']
          : '';
        const proto = req.protocol || 'https';
        const host = req.get('host') || '';
        const fullUrl = `${proto}://${host}${req.originalUrl}`;
        const bodyParams: Record<string, string> = {};
        if (req.body && typeof req.body === 'object') {
          for (const [k, v] of Object.entries(req.body as Record<string, unknown>)) {
            bodyParams[k] = String(v ?? '');
          }
        }
        if (!verifyTwilioSignature({ requestUrl: fullUrl, bodyParams, signatureHeader: sig, authToken })) {
          res.status(403).json({ code: 'INVALID_TWILIO_SIGNATURE', error: 'Invalid Twilio request signature.' });
          return;
        }
        await handleInboundTwilioSmsOptOut({
          db: getAdminFirestore(),
          fromPhone: bodyParams.From || '',
          messageBody: bodyParams.Body || '',
        });
        res.setHeader('Content-Type', 'text/xml');
        res.status(200).send('<Response></Response>');
      } catch {
        res.status(500).json({ code: 'TWILIO_WEBHOOK_ERROR', error: 'Unable to process Twilio webhook.' });
      }
    }
  );

  app.use(express.json({ limit: '4mb' }));

  let lazyBookingAdapter: InstantBookingAdapter | null = options.bookingAdapter ?? null;
  let lazyMarketplaceAdapter: MarketplaceAdapter | null = options.marketplaceAdapter ?? null;

  function getBookingAdapter(): InstantBookingAdapter {
    if (!lazyBookingAdapter) {
      lazyBookingAdapter = new AdminBookingAdapter(getAdminFirestore());
    }
    return lazyBookingAdapter;
  }

  function getMarketplaceAdapter(): MarketplaceAdapter {
    if (!lazyMarketplaceAdapter) {
      lazyMarketplaceAdapter = new AdminMarketplaceAdapter(getAdminFirestore());
    }
    return lazyMarketplaceAdapter;
  }


  const windowMs = options.rateLimits?.windowMs ?? 60_000;
  const validateIpLimiter = new SlidingWindowRateLimiter({
    maxRequests: options.rateLimits?.validateIpMax ?? 60,
    windowMs,
  });
  const validateUserLimiter = new SlidingWindowRateLimiter({
    maxRequests: options.rateLimits?.validateUserMax ?? 30,
    windowMs,
  });
  const mutateIpLimiter = new SlidingWindowRateLimiter({
    maxRequests: options.rateLimits?.mutateIpMax ?? 45,
    windowMs,
  });
  const mutateUserLimiter = new SlidingWindowRateLimiter({
    maxRequests: options.rateLimits?.mutateUserMax ?? 24,
    windowMs,
  });
  const authIpLimiter = new SlidingWindowRateLimiter({
    maxRequests: options.rateLimits?.authIpMax ?? 30,
    windowMs,
  });
  const authUserLimiter = new SlidingWindowRateLimiter({
    maxRequests: options.rateLimits?.authUserMax ?? 15,
    windowMs,
  });
  const funnelIpLimiter = new SlidingWindowRateLimiter({
    maxRequests: 20,
    windowMs,
  });
  const townSearchIpLimiter = new SlidingWindowRateLimiter({
    maxRequests: 60,
    windowMs,
  });
  const nearbyIpLimiter = new SlidingWindowRateLimiter({
    maxRequests: 30,
    windowMs,
  });

  function enforceRateLimit(
    limiter: SlidingWindowRateLimiter,
    key: string,
    res: Response,
    scope: 'ip' | 'user'
  ): boolean {
    const decision = limiter.check(key);
    res.setHeader('X-RateLimit-Limit', String(decision.limit));
    res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
    if (!decision.allowed) {
      const resetAt = new Date(Date.now() + decision.retryAfterSeconds * 1000).toISOString();
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      res.status(429).json({
        code: 'RATE_LIMIT_EXCEEDED',
        error:
          scope === 'user'
            ? 'Too many requests from this account. Please wait a moment and try again.'
            : 'Too many requests from this network. Please wait a moment and try again.',
        retryAfterSeconds: decision.retryAfterSeconds,
        rateLimit: {
          scope,
          limit: decision.limit,
          remaining: decision.remaining,
          retryAfterSeconds: decision.retryAfterSeconds,
          resetAt,
        },
        reasons: [],
      });
      return false;
    }
    return true;
  }

  function handleBookingError(err: unknown, res: Response, fallbackMessage: string): void {
    if (err instanceof InstantBookingError) {
      res.status(err.statusCode).json({
        code: err.code,
        error: err.message,
        reasons: err.reasons,
      });
      return;
    }
    console.error(fallbackMessage, err);
    res.status(500).json({
      code: 'INTERNAL_ERROR',
      error: fallbackMessage,
      reasons: [],
    });
  }

  function paramValue(req: Request, key: string): string {
    const val = req.params[key];
    return Array.isArray(val) ? val[0] || '' : val || '';
  }

  // Non-sensitive health endpoint (never returns secrets or container metadata)
  app.get('/api/health', async (_req: Request, res: Response) => {
    const emu = isEmulatorEnvironment();

    // Verify Firestore connectivity with a lightweight read
    let dbReachable = false;
    let dbLatencyMs: number | undefined;
    try {
      const start = Date.now();
      const db = getAdminFirestore();
      await db.collection('_health_check').limit(1).get();
      dbLatencyMs = Date.now() - start;
      dbReachable = true;
    } catch {
      dbReachable = false;
    }

    res.status(200).json({
      ok: true,
      service: 'linx-api',
      brand: 'LINX',
      instantBookingEnabled: true,
      slotGranularityMinutes: 30,
      projectId: getConfiguredProjectId() || undefined,
      databaseId: getConfiguredFirestoreDatabaseId(),
      mode: emu.firestoreEmulator ? 'emulator' : 'admin_sdk',
      db: {
        reachable: dbReachable,
        latencyMs: dbLatencyMs,
      },
      integrations: {
        stripe: getStripeReadiness().configured,
        sms: getNotificationReadiness().smsConfigured,
        email: getNotificationReadiness().emailConfigured,
        mediaStorage: getStorageReadiness().configured,
      },
    });
  });

  // Public home page numbers: real counts only, each hidden until it is big enough.
  app.get('/api/public/activity', async (req,res)=>{
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`,res,'ip')) return;
    try {
      res.set('Cache-Control','public, max-age=30');
      res.json(await publicActivity(getAdminFirestore()));
    } catch {res.status(503).json({error:'Activity unavailable'});}
  });

  app.get('/api/public/market/:zip', async (req,res)=>{
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`,res,'ip')) return;
    const zip=paramValue(req,'zip');
    if(!/^\d{5}$/.test(zip)){res.sendStatus(400);return;}
    try {
      const db=getAdminFirestore();
      const area=await zipMarket(db,zip);
      const activity=await publicActivity(db,area.town).catch(()=>null);
      res.set('Cache-Control','public, max-age=120');
      res.json({...area,count:area.hourly ? area.count : 0,open:activity?.count??null,capped:activity?.capped});
    } catch {res.status(503).json({error:'Local data unavailable'});}
  });

  app.get('/api/public/stats', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    res.set('Cache-Control', 'public, max-age=300');
    try {
      res.status(200).json(await getPublicStats(getAdminFirestore()));
    } catch {
      res.status(200).json({ turnoversDone: null, cleaners: null });
    }
  });

  // Public town suggestions for the town pickers: {towns: ["Saco, ME", ...]}, at most 8.
  app.get('/api/public/towns', (req: Request, res: Response) => {
    if (!enforceRateLimit(townSearchIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    const raw = typeof req.query.q === 'string' ? req.query.q : '';
    const q = raw.trim().slice(0, TOWN_QUERY_MAX_LENGTH);
    res.set('Cache-Control', 'public, max-age=3600');
    if (q.length < TOWN_QUERY_MIN_LENGTH) {
      res.status(200).json({ towns: [] });
      return;
    }
    res.status(200).json({ towns: searchTowns(q, TOWN_SEARCH_MAX_RESULTS) });
  });

  // Public "Look near you": real open jobs or bookable cleaners within 25 miles of one town.
  // Town-level facts only (no names, streets, notes or ids); cleaners show as initials.
  app.get('/api/public/nearby', async (req: Request, res: Response) => {
    if (!enforceRateLimit(nearbyIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    const town = (typeof req.query.town === 'string' ? req.query.town : '').trim().slice(0, TOWN_QUERY_MAX_LENGTH);
    const kind: NearbyKind = req.query.kind === 'cleaners' ? 'cleaners' : 'jobs';
    res.set('Cache-Control', 'public, max-age=120');
    if (town.length < TOWN_QUERY_MIN_LENGTH) {
      res.status(200).json({ town, known: false, radiusMiles: NEARBY_RADIUS_MILES, kind, items: [] });
      return;
    }
    try {
      const today = new Date().toISOString().slice(0, 10);
      res.status(200).json(await getPublicNearby(getAdminFirestore(), town, kind, today));
    } catch {
      res.status(200).json({ town, known: false, radiusMiles: NEARBY_RADIUS_MILES, kind, items: [], unavailable: true });
    }
  });

  // Authenticated non-sensitive integration readiness + admin role discovery
  app.get('/api/platform/status', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const status = await getPlatformReadinessStatus(identity);
      res.status(200).json(status);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to load platform integration status.');
    }
  });

  // -------------------------------------------------------------------------
  // Session Token Verification Endpoint
  // -------------------------------------------------------------------------
  app.post('/api/auth/verify', async (req: Request, res: Response) => {
    if (!enforceRateLimit(authIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(authUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      if (!identity.emailVerified) {
        throw new InstantBookingError(
          403,
          'EMAIL_NOT_VERIFIED',
          'A verified Google email address is required to access LINX.',
          ['Your Google account email is not marked as verified.']
        );
      }
      res.status(200).json({
        verified: true,
        uid: identity.uid,
        emailVerified: identity.emailVerified,
      });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to verify authentication session right now.');
    }
  });

  // -------------------------------------------------------------------------
  // Account Role Migration & Cleaner Profile / Privacy Endpoints
  // -------------------------------------------------------------------------
  app.post('/api/accounts/migrate-role', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const targetRole = (req.body as { targetRole?: AccountRole })?.targetRole;
      const updated = await migrateUserAccountRole(
        targetRole as AccountRole,
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ account: updated });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to complete account role migration.');
    }
  });

  app.post('/api/cleaner-profiles/init', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const displayName = (req.body as { displayName?: string })?.displayName;
      const profile = await initializeCleanerProfileOnBackend(
        displayName,
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ profile });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to initialize cleaner profile.');
    }
  });

  app.get('/api/cleaner-profiles/me/private', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const privateVerification = await getOwnCleanerPrivateVerification(
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ privateVerification });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to load private verification details.');
    }
  });

  // Cleaner submits the government ID photo they just uploaded through a signed URL
  app.post('/api/cleaner-profiles/me/id-document', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const body = (req.body || {}) as { objectPath?: string };
      const result = await submitCleanerIdDocumentOnBackend(
        String(body.objectPath || ''),
        idToken,
        getMarketplaceAdapter(),
        { prefixFor: idDocumentPrefixFor, exists: mediaObjectExists }
      );
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to submit your ID for review.');
    }
  });

  app.patch('/api/cleaner-profiles/me', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const result = await updateCleanerProfileOnBackend(
        (req.body || {}) as Record<string, unknown>,
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to update cleaner profile.');
    }
  });

  // -------------------------------------------------------------------------
  // Non-PII Cleaner Schedule Availability Lookup (replaces direct /cleanerSlots read)
  // -------------------------------------------------------------------------
  app.get('/api/cleaners/:cleanerId/availability', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(validateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const cleanerId = paramValue(req, 'cleanerId');
      const date = typeof req.query.date === 'string' ? req.query.date : '';
      const result = await getCleanerPublicAvailability(
        cleanerId,
        date,
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to fetch cleaner availability right now.');
    }
  });

  // -------------------------------------------------------------------------
  // Instant Booking, Rescheduling & Recurring Occurrences
  // -------------------------------------------------------------------------
  app.post('/api/bookings/validate-instant', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(validateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const payload = req.body as InstantBookingRequestPayload;
      const result = await validateInstantBookingAvailability(
        payload,
        idToken,
        getBookingAdapter()
      );
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(
        err,
        res,
        'Unable to validate instant booking availability right now.'
      );
    }
  });

  app.post('/api/bookings/instant', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const payload = req.body as InstantBookingRequestPayload;
      // Authenticate before any account lookup, then make sure the cleaner can be paid.
      await getBookingAdapter().verifyIdToken(idToken);
      if (payload?.cleanerId) {
        await assertCleanerPayoutReady(
          async (uid) => {
            const snap = await getAdminFirestore().collection('users').doc(uid).get();
            return snap.exists ? (snap.data() as UserAccount) : null;
          },
          String(payload.cleanerId).slice(0, 128),
          'host'
        );
      }
      const booking = await executeInstantBooking(payload, idToken, getBookingAdapter());
      queueCleanerWorkAlert(getAdminFirestore, {
        cleanerId: booking.assignedCleanerId,
        jobId: booking.jobId,
        kind: 'instant_booking',
      });
      res.status(201).json(booking);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to complete instant booking right now.');
    }
  });

  app.post('/api/bookings/reschedule', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const payload = req.body as RescheduleConfirmedRequestPayload;
      const result = await rescheduleConfirmedBooking(payload, idToken, getBookingAdapter());
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to reschedule confirmed appointment right now.');
    }
  });

  app.post('/api/bookings/recurring/next', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const payload = req.body as ScheduleRecurringOccurrenceRequestPayload;
      const result = await scheduleRecurringOccurrence(payload, idToken, getBookingAdapter());
      if (result.status === 'open') {
        queueNearbyCleanerAlerts(getAdminFirestore, result.jobId, new Date().toISOString().slice(0, 10));
      } else {
        queueCleanerWorkAlert(getAdminFirestore, {
          jobId: result.jobId,
          kind: result.status === 'hired' ? 'instant_booking' : 'direct_request',
        });
      }
      res.status(201).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to schedule next recurring occurrence right now.');
    }
  });

  app.patch('/api/recurring-plans/:planId', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const updated = await updateRecurringPlanOnBackend(
        paramValue(req, 'planId'),
        (req.body || {}) as Record<string, unknown>,
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ plan: updated });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to update recurring plan.');
    }
  });

  // -------------------------------------------------------------------------
  // Marketplace Jobs, Bids, Offers, Execution, Photos, Payment & Reviews
  // -------------------------------------------------------------------------
  app.all('/api/owner-workflow', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enforceRateLimit(mutateIpLimiter, 'workflow:'+getClientIp(req), res, 'ip')) return;
    try {
      const adapter = getMarketplaceAdapter();
      const {uid} = await adapter.verifyIdToken(extractBearerToken(req));
      const account = await adapter.getUserAccount(uid);
      if (!account || account.accountSuspended || !['customer','host'].includes(account.role)) {
        res.sendStatus(403); return;
      }
      const db = getAdminFirestore();
      if (req.method === 'GET') {
        res.json((await profileRef(db, uid).get()).data() || {});
      } else if (req.method === 'POST' && await updateWorkflow(db, uid, req.body || {})) {
        res.json({ok:true});
      } else res.sendStatus(400);
    } catch (err) {
      handleBookingError(err, res, 'Unable to access saved settings.');
    }
  });

  app.post('/api/jobs', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const result = await createMarketplaceJobOnBackend(
        req.body as CreateMarketplaceJobPayload,
        idToken,
        getMarketplaceAdapter()
      );
      if (result.bookingType === 'direct_request') {
        // Direct assignments use email alongside the in-app request.
        queueCleanerWorkAlert(getAdminFirestore, {
          jobId: result.jobId,
          kind: 'direct_request',
        });
      } else if (result.status === 'open') {
        // Ready cleaners nearby get a text so the job is seen fast.
        queueNearbyCleanerAlerts(getAdminFirestore, result.jobId, new Date().toISOString().slice(0, 10));
      }
      res.status(201).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to create cleaning job right now.');
    }
  });

  app.patch('/api/jobs/:jobId', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const job = await updateOpenOrPendingJobOnBackend(
        paramValue(req, 'jobId'),
        (req.body || {}) as UpdateOpenJobPayload,
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ job });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to update job details.');
    }
  });

  app.post('/api/jobs/:jobId/cancel', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      await cancelCustomerJobOnBackend(
        paramValue(req, 'jobId'),
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ ok: true, status: 'cancelled' });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to cancel job.');
    }
  });

  app.post('/api/jobs/:jobId/bids', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const result = await submitJobBidOnBackend(
        paramValue(req, 'jobId'),
        (req.body || {}) as SubmitBidPayload,
        idToken,
        getMarketplaceAdapter()
      );
      queueHostAlert(getAdminFirestore, {
        jobId: paramValue(req, 'jobId'),
        kind: 'applied',
        cleanerName: result.cleanerName,
      });
      res.status(201).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to submit job application.');
    }
  });

  app.post('/api/jobs/:jobId/bids/:bidId/withdraw', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      await withdrawJobBidOnBackend(
        paramValue(req, 'jobId'),
        paramValue(req, 'bidId'),
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ ok: true, status: 'withdrawn' });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to withdraw application.');
    }
  });

  app.get('/api/market/:zip', async (req, res) => {
    if (!enforceRateLimit(mutateIpLimiter, `market:${getClientIp(req)}`, res, 'ip')) return;
    try {
      await getBookingAdapter().verifyIdToken(extractBearerToken(req));
      res.json(await zipMarket(getAdminFirestore(), paramValue(req, 'zip')));
    } catch (err) {
      handleBookingError(err, res, 'Market data unavailable.');
    }
  });

  app.post('/api/jobs/:jobId/match', async (req, res) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const jobId = paramValue(req, 'jobId'),
        cleanerId = String(req.body?.cleanerId || '');
      const result = await matchOpenJob(
        getAdminFirestore(),
        getMarketplaceAdapter(),
        extractBearerToken(req),
        jobId,
        cleanerId,
      );
      queueCleanerWorkAlert(getAdminFirestore, {
        jobId,
        cleanerId,
        kind: 'direct_request',
        ...result,
      });
      res.json(result);
    } catch (err) {
      handleBookingError(err, res, 'Could not send the request.');
    }
  });

  app.post('/api/jobs/:jobId/offers', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const bidId = String((req.body as { bidId?: string })?.bidId || '');
      const jobId = paramValue(req, 'jobId');
      const result = await sendCustomerOfferOnBackend(
        jobId,
        bidId,
        idToken,
        getMarketplaceAdapter()
      );
      queueCleanerWorkAlert(getAdminFirestore, {
        cleanerId: result.cleanerId,
        jobId,
        kind: 'offer',
        acceptanceExpiresAt: result.acceptanceExpiresAt,
        priceOverride: result.offerAmount,
      });
      res.status(200).json({ acceptanceExpiresAt: result.acceptanceExpiresAt });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to send offer to cleaner.');
    }
  });

  app.post('/api/jobs/:jobId/accept', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const bidId = (req.body as { bidId?: string })?.bidId;
      const jobId = paramValue(req, 'jobId');
      const result = await cleanerAcceptBookingOnBackend(
        jobId,
        bidId,
        idToken,
        getMarketplaceAdapter()
      );
      const hired = await getMarketplaceAdapter().getJob(jobId);
      queueHostAlert(getAdminFirestore, {
        jobId,
        kind: 'booked',
        cleanerName: hired?.assignedCleanerName || 'A cleaner',
      });
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to accept booking.');
    }
  });

  app.post('/api/jobs/:jobId/claim', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) {
        return;
      }
      const jobId = paramValue(req, 'jobId');
      const result = await claimFixedPriceJobOnBackend(jobId, idToken, getMarketplaceAdapter());
      const job = await getMarketplaceAdapter().getJob(jobId);
      queueHostAlert(getAdminFirestore, {
        jobId,
        kind: 'booked',
        cleanerName: job?.assignedCleanerName || 'A cleaner',
      });
      res.status(200).json({
        status: result.status,
        agreedPrice: result.agreedPrice,
        slotReservationIds: result.slotReservationIds,
      });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to book this clean.');
    }
  });

  app.post('/api/jobs/:jobId/decline', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const bidId = (req.body as { bidId?: string })?.bidId;
      await cleanerDeclineBookingOnBackend(
        paramValue(req, 'jobId'),
        bidId,
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ ok: true });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to decline booking.');
    }
  });

  app.post('/api/jobs/:jobId/status', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const nextStatus = (req.body as { status?: 'on_the_way' | 'arrived' | 'completed' })?.status;
      if (
        nextStatus !== 'on_the_way' &&
        nextStatus !== 'arrived' &&
        nextStatus !== 'completed'
      ) {
        throw new InstantBookingError(
          400,
          'INVALID_STATUS',
          'Execution status must be on_the_way, arrived, or completed.'
        );
      }
      const jobId = paramValue(req, 'jobId');
      await updateCleanerExecutionStatusOnBackend(
        jobId,
        nextStatus,
        idToken,
        getMarketplaceAdapter()
      );

      // Fire non-blocking live SMS & email lifecycle notification to customer
      // Skip when running with an injected test adapter (no real Firestore available)
      if (!options.marketplaceAdapter) void (async () => {
        try {
          const db = getAdminFirestore();
          const jobSnap = await db.collection('jobs').doc(jobId).get();
          if (!jobSnap.exists) return;
          const job = jobSnap.data() as {
            hostId: string;
            propertyName: string;
            town: string;
            timeWindow: string;
            assignedCleanerName?: string;
          };
          const labels: Record<'on_the_way' | 'arrived' | 'completed', { subject: string; body: string }> = {
            on_the_way: {
              subject: `Cleaner on the way — ${job.propertyName}`,
              body: `LINX: ${job.assignedCleanerName || 'Your cleaner'} is on the way to ${job.propertyName} (${job.town}) for your ${job.timeWindow} clean.`,
            },
            arrived: {
              subject: `Cleaner arrived — ${job.propertyName}`,
              body: `LINX: ${job.assignedCleanerName || 'Your cleaner'} has checked in at ${job.propertyName} (${job.town}).`,
            },
            completed: {
              subject: `Cleaning completed — ${job.propertyName}`,
              body: `LINX: ${job.assignedCleanerName || 'Your cleaner'} finished cleaning ${job.propertyName}. Open LINX to inspect completion proof and finalize payment.`,
            },
          };
          await dispatchLiveLifecycleNotification({
            db,
            recipientUid: job.hostId,
            event: nextStatus,
            subject: labels[nextStatus].subject,
            smsBody: labels[nextStatus].body,
            emailBody: labels[nextStatus].body + '\n\nView your cleaning job: ' + jobLink('host', jobId),
          });
        } catch {
          // Never fail status transitions on notification provider error
        }
      })();

      res.status(200).json({ ok: true, status: nextStatus });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to update job execution status.');
    }
  });

  app.post('/api/jobs/:jobId/photos', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const body = req.body as {
        photos?: JobPhotoDraft[];
        photoRole?: 'focus_area' | 'completion_proof';
      };
      const created = await addJobPhotosOnBackend(
        paramValue(req, 'jobId'),
        body?.photos || [],
        body?.photoRole,
        idToken,
        getMarketplaceAdapter()
      );
      res.status(201).json({ photos: created });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to upload job photos.');
    }
  });

  app.patch('/api/jobs/:jobId/photos/:photoId', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const body = req.body as { roomLabel?: string; focusArea?: string; sortOrder?: number };
      await updateJobPhotoMetaOnBackend(
        paramValue(req, 'jobId'),
        paramValue(req, 'photoId'),
        {
          roomLabel: String(body?.roomLabel || 'Room'),
          focusArea: String(body?.focusArea || ''),
          sortOrder: Number(body?.sortOrder) || 0,
        },
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ ok: true });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to update photo metadata.');
    }
  });

  app.delete('/api/jobs/:jobId/photos/:photoId', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      await deleteJobPhotoOnBackend(
        paramValue(req, 'jobId'),
        paramValue(req, 'photoId'),
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ ok: true });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to delete job photo.');
    }
  });

  app.post('/api/jobs/:jobId/payment/release', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const result = await releaseJobPaymentOnBackend(
        paramValue(req, 'jobId'),
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to release job payment.');
    }
  });

  app.post('/api/jobs/:jobId/reviews', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const result = await submitCleanerReviewOnBackend(
        paramValue(req, 'jobId'),
        (req.body || {}) as SubmitReviewPayload,
        idToken,
        getMarketplaceAdapter()
      );
      res.status(201).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to submit cleaner review.');
    }
  });

  /**
   * Authenticated server-side expiration sweep (Cloud Scheduler OIDC or Cron Secret ready).
   * 1. Cloud Scheduler authenticates via Google OIDC Bearer ID token (audience verified)
   *    OR legacy constant-time X-Linx-Cron-Secret for global sweeps using Firebase Admin SDK.
   * 2. Authenticated marketplace users may invoke a scoped sweep for their own overdue jobs.
   */
  app.post('/api/internal/expire-bookings', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const configuredCronSecret = options.cronSecret ?? process.env.EXPIRATION_CRON_SECRET;
      const bearerToken = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : undefined;
      const headerCronSecret =
        (typeof req.headers['x-linx-cron-secret'] === 'string'
          ? req.headers['x-linx-cron-secret']
          : undefined) || bearerToken;

      const isCronSecretAuthorized = verifyCronSecret(headerCronSecret, configuredCronSecret);

      let isOidcAuthorized = false;
      const expectedOidcAudience =
        options.schedulerOidcAudience ?? process.env.SCHEDULER_OIDC_AUDIENCE ?? '';
      const expectedOidcEmail =
        options.schedulerServiceAccountEmail ?? process.env.SCHEDULER_SERVICE_ACCOUNT_EMAIL ?? '';
      const oidcVerifier = options.verifySchedulerOidc ?? verifySchedulerOidcToken;

      if (!isCronSecretAuthorized && bearerToken && expectedOidcAudience) {
        const verifiedOidc = await oidcVerifier({
          bearerToken,
          expectedAudience: expectedOidcAudience,
          expectedServiceAccountEmail: expectedOidcEmail || undefined,
        });
        isOidcAuthorized = Boolean(verifiedOidc);
      }

      let scopeUid: string | undefined;
      let sweepAuthToken = '';

      if (isCronSecretAuthorized || isOidcAuthorized) {
        scopeUid = undefined;
      } else {
        const idToken = extractBearerToken(req);
        const identity = await getBookingAdapter().verifyIdToken(idToken);
        if (!identity.emailVerified) {
          throw new InstantBookingError(
            403,
            'EMAIL_NOT_VERIFIED',
            'Verified email is required to run booking expiration sync.'
          );
        }
        sweepAuthToken = idToken;
        scopeUid = identity.uid;
      }

      const expirationAdapter = options.createExpirationAdapter
        ? options.createExpirationAdapter(sweepAuthToken)
        : new AdminExpirationAdapter(getAdminFirestore());

      const summary = await runExpirationSweep(expirationAdapter, { scopeUid });
      res.status(200).json(summary);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to execute booking expiration sweep right now.');
    }
  });

  // -------------------------------------------------------------------------
  // Stripe Connect, Card Checkout, Tips, Refunds & SaaS Subscriptions
  // -------------------------------------------------------------------------
  app.post('/api/stripe/connect/onboarding', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const returnOrigin = resolveSafeReturnOrigin(req.header('origin'), allowedOrigins);
      const result = await createCleanerConnectOnboardingLink({
        db: getAdminFirestore(),
        uid: identity.uid,
        returnOrigin,
      });
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to start Stripe payout onboarding.');
    }
  });

  app.get('/api/stripe/connect/status', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const status = await syncCleanerConnectAccountStatus({
        db: getAdminFirestore(),
        uid: identity.uid,
      });
      res.status(200).json(status);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to fetch Stripe payout status.');
    }
  });

  app.post('/api/payments/jobs/:jobId/checkout', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const returnOrigin = resolveSafeReturnOrigin(req.header('origin'), allowedOrigins);
      const session = await createJobPaymentCheckoutSession({
        db: getAdminFirestore(),
        uid: identity.uid,
        jobId: paramValue(req, 'jobId'),
        returnOrigin,
      });
      res.status(200).json(session);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to create Stripe checkout session for this job.');
    }
  });

  app.post('/api/payments/jobs/:jobId/tip-checkout', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const returnOrigin = resolveSafeReturnOrigin(req.header('origin'), allowedOrigins);
      const body = (req.body || {}) as { tipAmount?: number; tipNote?: string };
      const session = await createJobTipCheckoutSession({
        db: getAdminFirestore(),
        uid: identity.uid,
        jobId: paramValue(req, 'jobId'),
        tipAmountUsd: Number(body.tipAmount),
        tipNote: body.tipNote,
        returnOrigin,
      });
      res.status(200).json(session);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to create Stripe tip checkout session.');
    }
  });

  // The host lands back here from Stripe. Record the payment now instead of
  // waiting on the webhook (which may be late, retrying, or not set up).
  app.post('/api/payments/checkout/confirm', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const body = (req.body || {}) as { sessionId?: string };
      const result = await confirmCheckoutSessionForHost({
        db: getAdminFirestore(),
        uid: identity.uid,
        sessionId: String(body.sessionId || ''),
      });
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to confirm this payment right now.');
    }
  });

  app.post('/api/payments/jobs/:jobId/refund', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const body = (req.body || {}) as { amountCents?: number; reason?: string };
      const result = await refundStripeJobPayment({
        db: getAdminFirestore(),
        jobId: paramValue(req, 'jobId'),
        actorUid: identity.uid,
        isAdmin: isAuthorizedAdmin(identity),
        amountCents: body.amountCents !== undefined ? Number(body.amountCents) : undefined,
        reason: body.reason,
      });
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to process Stripe refund.');
    }
  });

  app.post('/api/billing/subscription/checkout', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const body = (req.body || {}) as { plan?: 'str_pro' | 'home_pass'; propertyCount?: number };
      const plan = body.plan === 'home_pass' ? 'home_pass' : 'str_pro';
      const returnOrigin = resolveSafeReturnOrigin(req.header('origin'), allowedOrigins);
      const session = await createSubscriptionCheckoutSession({
        db: getAdminFirestore(),
        uid: identity.uid,
        plan,
        propertyCount: body.propertyCount,
        returnOrigin,
      });
      res.status(200).json(session);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to start subscription checkout.');
    }
  });

  app.post('/api/billing/subscription/portal', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const returnOrigin = resolveSafeReturnOrigin(req.header('origin'), allowedOrigins);
      const result = await createCustomerBillingPortalSession({
        db: getAdminFirestore(),
        uid: identity.uid,
        returnOrigin,
      });
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to open Stripe billing portal.');
    }
  });

  // -------------------------------------------------------------------------
  // Live SMS & Transactional Email Preferences
  // -------------------------------------------------------------------------
  app.get('/api/notifications/preferences', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const preferences = await getUserNotificationPreferences(getAdminFirestore(), identity.uid);
      res.status(200).json({
        preferences,
        readiness: getNotificationReadiness(),
      });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to load notification preferences.');
    }
  });

  app.patch('/api/notifications/preferences', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const preferences = await saveUserNotificationPreferences(
        getAdminFirestore(),
        identity.uid,
        (req.body || {}) as Partial<UserNotificationPreferences>
      );
      res.status(200).json({
        preferences,
        readiness: getNotificationReadiness(),
      });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to update notification preferences.');
    }
  });

  // -------------------------------------------------------------------------
  // Server-Side SSRF-Protected iCal Sync & Scheduled Polling
  // -------------------------------------------------------------------------
  app.post('/api/properties/:propertyId/ical-sync', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const icalUrl =
        typeof (req.body as { icalUrl?: unknown })?.icalUrl === 'string'
          ? (req.body as { icalUrl: string }).icalUrl
          : undefined;
      const result = await syncPropertyIcalOnBackend({
        db: getAdminFirestore(),
        uid: identity.uid,
        propertyId: paramValue(req, 'propertyId'),
        icalUrlOverride: icalUrl,
      });
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to sync iCal feed right now.');
    }
  });

  // -------------------------------------------------------------------------
  // Backup cleaners per property (server-only collection; host must own the property)
  // -------------------------------------------------------------------------
  app.get('/api/properties/:propertyId/backup-cleaners', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(validateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const backups = await getPropertyBackupCleanersOnBackend(
        paramValue(req, 'propertyId'),
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ backups });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to load backup cleaners.');
    }
  });

  app.patch('/api/properties/:propertyId/backup-cleaners', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const backups = await savePropertyBackupCleanersOnBackend(
        paramValue(req, 'propertyId'),
        (req.body || {}) as { cleanerIds?: unknown },
        idToken,
        getMarketplaceAdapter()
      );
      res.status(200).json({ backups });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to save backup cleaners.');
    }
  });

  app.post('/api/internal/sync-ical', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const configuredCronSecret = options.cronSecret ?? process.env.EXPIRATION_CRON_SECRET;
      const bearerToken = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : undefined;
      const headerCronSecret =
        (typeof req.headers['x-linx-cron-secret'] === 'string'
          ? req.headers['x-linx-cron-secret']
          : undefined) || bearerToken;

      const isCronSecretAuthorized = verifyCronSecret(headerCronSecret, configuredCronSecret);
      let isOidcAuthorized = false;
      const expectedOidcAudience =
        options.schedulerOidcAudience ?? process.env.SCHEDULER_OIDC_AUDIENCE ?? '';
      const expectedOidcEmail =
        options.schedulerServiceAccountEmail ?? process.env.SCHEDULER_SERVICE_ACCOUNT_EMAIL ?? '';
      const oidcVerifier = options.verifySchedulerOidc ?? verifySchedulerOidcToken;

      if (!isCronSecretAuthorized && bearerToken && expectedOidcAudience) {
        const verifiedOidc = await oidcVerifier({
          bearerToken,
          expectedAudience: expectedOidcAudience,
          expectedServiceAccountEmail: expectedOidcEmail || undefined,
        });
        isOidcAuthorized = Boolean(verifiedOidc);
      }

      if (!isCronSecretAuthorized && !isOidcAuthorized) {
        throw new InstantBookingError(
          403,
          'SCHEDULER_AUTH_REQUIRED',
          'Cloud Scheduler OIDC or cron secret authorization is required.'
        );
      }

      const summary = await runIcalSweepWithJobs(getAdminFirestore());
      res.status(200).json(summary);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to execute scheduled iCal sync.');
    }
  });

  // -------------------------------------------------------------------------
  // Cloud Storage Signed Media Upload URLs
  // -------------------------------------------------------------------------
  app.post('/api/storage/signed-upload', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      const body = (req.body || {}) as {
        purpose?: SignedUploadPurpose;
        contentType?: string;
        byteSize?: number;
        jobId?: string;
      };
      const validPurposes: SignedUploadPurpose[] = [
        'job_photo',
        'completion_proof',
        'insurance_certificate',
        'profile_avatar',
        'id_document',
      ];
      if (!body.purpose || !validPurposes.includes(body.purpose)) {
        throw new InstantBookingError(400, 'INVALID_UPLOAD_PURPOSE', 'Invalid media upload purpose.');
      }
      const result = await createSignedMediaUploadUrl({
        db: getAdminFirestore(),
        uid: identity.uid,
        purpose: body.purpose,
        contentType: String(body.contentType || ''),
        byteSize: Number(body.byteSize || 0),
        jobId: body.jobId,
      });
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to create signed media upload URL.');
    }
  });

  // -------------------------------------------------------------------------
  // First-party sign-up funnel counts (no cookies, no visitor IDs, no outside service)
  // -------------------------------------------------------------------------
  app.post('/api/analytics/event', async (req: Request, res: Response) => {
    const decision = funnelIpLimiter.check(`ip:${getClientIp(req)}`);
    if (!decision.allowed) {
      // Drop quietly: a busy page should never show an error for counting
      res.status(204).end();
      return;
    }
    const event = parseFunnelEvent(req.body);
    if (!event) {
      res.status(400).json({ code: 'INVALID_EVENT', error: 'Unknown analytics event.' });
      return;
    }
    try {
      await recordFunnelEvent(getAdminFirestore(), event);
    } catch (err) {
      console.warn('[analytics] could not record funnel event', err instanceof Error ? err.message : err);
    }
    res.status(204).end();
  });

  // -------------------------------------------------------------------------
  // Role-Gated Platform Admin Operations Console Endpoints
  // -------------------------------------------------------------------------
  app.get('/api/admin/analytics/funnel', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      assertAuthorizedAdmin(identity);
      const days = Number.parseInt(String(req.query.days ?? '30'), 10);
      const summary = await getFunnelSummary(getAdminFirestore(), Number.isFinite(days) ? days : 30);
      res.status(200).json(summary);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to load sign-up numbers.');
    }
  });

  // Invalidation only. Job details still require a fresh, authorized overview request.
  app.get('/api/admin/job-events', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const identity = await getBookingAdapter().verifyIdToken(extractBearerToken(req));
      assertAuthorizedAdmin(identity);
      if (res.destroyed) return;
      const unsubscribe = getAdminFirestore().collection('jobs').orderBy('updatedAt', 'desc').limit(1)
        .onSnapshot(() => {
          if (!res.destroyed && !res.writableEnded) res.write('data: refresh\n\n');
        }, () => res.end());
      const heartbeat = setInterval(() => res.write(': ping\n\n'), 20000);
      const expiry = setTimeout(() => res.end(), 240000);
      res.once('close', () => {
        clearInterval(heartbeat);
        clearTimeout(expiry);
        unsubscribe();
      });
      res.set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders();
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to follow job updates.');
    }
  });

  app.get('/api/admin/overview', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      assertAuthorizedAdmin(identity);
      if (req.query.counts === 'jobs') {
        const db = getAdminFirestore();
        const [counts, schedule] = await Promise.all([
          getAdminJobCounts(db),
          req.query.schedule === '1' ? listActiveSchedule(db, identity) : undefined,
        ]);
        res.set('Cache-Control', 'no-store').json({ ...counts, schedule });
        return;
      }
      const overview = await getAdminDashboardOverview(getAdminFirestore());
      res.status(200).json(overview);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to load admin overview.');
    }
  });

  app.get('/api/admin/follow-ups', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const identity = await getBookingAdapter().verifyIdToken(extractBearerToken(req));
      assertAuthorizedAdmin(identity);
      res.set('Cache-Control', 'no-store').json(await listAdminFollowUps(getAdminFirestore(), identity));
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to load staff reminders.');
    }
  });

  app.post('/api/admin/follow-ups', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const token = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(token)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(token);
      assertAuthorizedAdmin(identity);
      const changed = await updateAdminFollowUps(getAdminFirestore(), identity, req.body);
      res.set('Cache-Control', 'no-store').json({ changed });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to save staff reminders.');
    }
  });

  app.get('/api/admin/users', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      assertAuthorizedAdmin(identity);
      const directory = await listAdminUsers(getAdminFirestore());
      res.status(200).json(directory);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to load user directory.');
    }
  });

  app.get('/api/admin/verifications', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      assertAuthorizedAdmin(identity);
      const queue = await listAdminVerificationQueue(getAdminFirestore());
      res.status(200).json({ queue });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to load verification review queue.');
    }
  });

  app.post('/api/admin/verifications/:cleanerId/decision', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      assertAuthorizedAdmin(identity);
      const body = (req.body || {}) as {
        idVerified?: boolean;
        backgroundCheckStatus?: CleanerBackgroundCheckStatus;
        insuranceStatus?: CleanerInsuranceStatus;
        note?: string;
      };
      const result = await submitAdminVerificationDecision({
        db: getAdminFirestore(),
        admin: identity,
        cleanerId: paramValue(req, 'cleanerId'),
        decision: body,
      });
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to save verification decision.');
    }
  });

  // Short-lived link for an admin to look at a cleaner's submitted ID photo
  app.get('/api/admin/verifications/:cleanerId/id-document', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      assertAuthorizedAdmin(identity);
      const path = await getCleanerIdDocumentPath(getAdminFirestore(), paramValue(req, 'cleanerId'));
      const url = await createSignedMediaReadUrl(path);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ url });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to open this ID photo.');
    }
  });

  app.get('/api/admin/disputes', async (req: Request, res: Response) => {
    if (!enforceRateLimit(validateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      assertAuthorizedAdmin(identity);
      const jobs = await listAdminPaymentDisputes(getAdminFirestore());
      res.status(200).json({ jobs });
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to load payment disputes.');
    }
  });

  app.post('/api/admin/users/:uid/suspension', async (req: Request, res: Response) => {
    if (!enforceRateLimit(mutateIpLimiter, `ip:${getClientIp(req)}`, res, 'ip')) return;
    try {
      const idToken = extractBearerToken(req);
      if (!enforceRateLimit(mutateUserLimiter, `tok:${hashTokenKey(idToken)}`, res, 'user')) return;
      const identity = await getBookingAdapter().verifyIdToken(idToken);
      assertAuthorizedAdmin(identity);
      const body = (req.body || {}) as { suspended?: boolean; reason?: string };
      if (typeof body.suspended !== 'boolean') {
        throw new InstantBookingError(400, 'INVALID_PAYLOAD', 'Boolean suspended flag is required.');
      }
      const result = await setAdminUserSuspension({
        db: getAdminFirestore(),
        admin: identity,
        targetUid: paramValue(req, 'uid'),
        suspended: body.suspended,
        reason: body.reason,
      });
      res.status(200).json(result);
    } catch (err: unknown) {
      handleBookingError(err, res, 'Unable to update user suspension status.');
    }
  });

  // Structured JSON errors for malformed JSON bodies or oversized payloads
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    const parseErr = err as { status?: number; type?: string };
    if (
      err instanceof SyntaxError &&
      (parseErr.status === 400 || parseErr.type === 'entity.parse.failed')
    ) {
      res.status(400).json({
        code: 'INVALID_JSON',
        error: 'Request body must be valid JSON.',
        reasons: [],
      });
      return;
    }
    if (parseErr.status === 413 || parseErr.type === 'entity.too.large') {
      res.status(413).json({
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Request body exceeds the maximum allowed size.',
        reasons: [],
      });
      return;
    }
    next(err);
  });

  return app;
}

async function startServer() {
  const app = createLinxApp();
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production' && process.env.DISABLE_VITE_DEV !== 'true') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    if (fs.existsSync(path.join(distDir, 'index.html'))) {
      app.use(createStaticAssetMiddleware(distDir));
      app.use(express.static(distDir));
      // A file from an older deploy is gone: answer 404, not the HTML page,
      // so the browser reports a load error and the app can reload itself.
      app.use('/assets', (_req: Request, res: Response) => {
        res.status(404).end();
      });
      // An unknown API path is an error, not the app page.
      app.all('/api/*', (_req: Request, res: Response) => {
        res.status(404).json({ code: 'NOT_FOUND', error: 'Unknown API route.', reasons: [] });
      });
      app.get('*', (_req: Request, res: Response) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const httpServer = app.listen(port, '0.0.0.0', () => {
    console.log(`LINX API server listening on http://0.0.0.0:${port}`);
    // Keep each cleaner's payoutsReady flag in step with their account and the
    // LINX_REQUIRE_CLEANER_PAYOUTS setting (switching the check off clears blocks).
    backfillPayoutReadyFlags(getAdminFirestore())
      .then((n) => {
        if (n > 0) console.log(`Payout readiness: updated ${n} cleaner profile(s).`);
      })
      .catch((err) => console.error('Payout readiness backfill failed:', err));
  });

  // Railway has no cron, so run expiries, backup hand-offs and calendar
  // re-checks on timers inside the server.
  const stopBackgroundSweeps = startBackgroundSweeps({
    getDb: getAdminFirestore,
    runExpiry: (db) => runExpirationSweep(new AdminExpirationAdapter(db), {}),
    runIcal: (db) => runIcalSweepWithJobs(db),
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}; closing LINX API server gracefully...`);
    stopBackgroundSweeps();
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 9000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start Linx server:', err);
    process.exit(1);
  });
}
