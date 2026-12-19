import { auth } from './firebase';

function resolveApiBaseUrl(): string {
  const configured =
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL || '';
  return configured.trim().replace(/\/+$/, '');
}

export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = resolveApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export interface ApiRateLimitMetadata {
  scope?: 'ip' | 'user';
  limit?: number;
  remaining?: number;
  retryAfterSeconds?: number;
  resetAt?: string;
}

export class ApiRequestError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly reasons: string[];
  readonly retryAfterSeconds?: number;
  readonly rateLimit?: ApiRateLimitMetadata;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    reasons: string[] = [],
    options?: {
      retryAfterSeconds?: number;
      rateLimit?: ApiRateLimitMetadata;
    }
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.statusCode = statusCode;
    this.code = code;
    this.reasons = reasons;
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.rateLimit = options?.rateLimit;
  }
}

export async function getFreshIdToken(forceRefresh = false): Promise<string> {
  const user = auth?.currentUser;
  if (!user) {
    throw new ApiRequestError(
      401,
      'NOT_AUTHENTICATED',
      'Please sign in to perform this action.'
    );
  }
  try {
    return await user.getIdToken(forceRefresh);
  } catch (err) {
    const firebaseCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (firebaseCode === 'auth/too-many-requests') {
      throw new ApiRequestError(
        429,
        'auth/too-many-requests',
        'Too many token refresh attempts. Please wait a moment before trying again.',
        ['Firebase Authentication temporarily throttled token refresh requests.'],
        { retryAfterSeconds: 60 }
      );
    }
    if (firebaseCode === 'auth/network-request-failed') {
      throw new ApiRequestError(
        503,
        'auth/network-request-failed',
        'Unable to refresh your authentication token due to a network error.',
        ['Could not reach Firebase Authentication to obtain a signed ID token.']
      );
    }
    throw new ApiRequestError(
      401,
      firebaseCode || 'INVALID_AUTH_TOKEN',
      'Unable to obtain a valid Firebase ID token for this session.',
      ['Refreshing the browser ID token failed. Please sign in again.']
    );
  }
}

function parsePositiveIntHeader(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function extractRateLimitDetails(
  resp: Response,
  parsed: Record<string, unknown>
): { retryAfterSeconds?: number; rateLimit?: ApiRateLimitMetadata } {
  const headerRetryAfter = parsePositiveIntHeader(resp.headers.get('retry-after'));
  const headerLimit = parsePositiveIntHeader(resp.headers.get('x-ratelimit-limit'));
  const headerRemaining = parsePositiveIntHeader(resp.headers.get('x-ratelimit-remaining'));

  const bodyRateLimit =
    parsed.rateLimit && typeof parsed.rateLimit === 'object'
      ? (parsed.rateLimit as Record<string, unknown>)
      : undefined;

  const bodyRetryAfter =
    typeof parsed.retryAfterSeconds === 'number' && Number.isFinite(parsed.retryAfterSeconds)
      ? parsed.retryAfterSeconds
      : typeof bodyRateLimit?.retryAfterSeconds === 'number' &&
          Number.isFinite(bodyRateLimit.retryAfterSeconds)
        ? bodyRateLimit.retryAfterSeconds
        : undefined;

  const retryAfterSeconds = bodyRetryAfter ?? headerRetryAfter;

  const scope =
    bodyRateLimit?.scope === 'ip' || bodyRateLimit?.scope === 'user'
      ? bodyRateLimit.scope
      : undefined;
  const limit =
    typeof bodyRateLimit?.limit === 'number' && Number.isFinite(bodyRateLimit.limit)
      ? bodyRateLimit.limit
      : headerLimit;
  const remaining =
    typeof bodyRateLimit?.remaining === 'number' && Number.isFinite(bodyRateLimit.remaining)
      ? bodyRateLimit.remaining
      : headerRemaining;
  const resetAt =
    typeof bodyRateLimit?.resetAt === 'string' ? bodyRateLimit.resetAt : undefined;

  if (
    retryAfterSeconds === undefined &&
    scope === undefined &&
    limit === undefined &&
    remaining === undefined &&
    resetAt === undefined
  ) {
    return {};
  }

  return {
    retryAfterSeconds,
    rateLimit: {
      scope,
      limit,
      remaining,
      retryAfterSeconds,
      resetAt,
    },
  };
}

const RETRYABLE_STATUS_CODES = new Set([502, 503, 504]);
const MAX_RETRIES = 2;
const BASE_DELAY_MS = 1000;

function isRetryable(status: number, method: string): boolean {
  if (!RETRYABLE_STATUS_CODES.has(status)) return false;
  return method === 'GET';
}

function retryDelay(attempt: number, retryAfterSeconds?: number): number {
  if (retryAfterSeconds && retryAfterSeconds > 0) {
    return Math.min(retryAfterSeconds * 1000, 10_000);
  }
  return Math.min(BASE_DELAY_MS * 2 ** attempt, 8_000);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function apiFetchJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    requireAuth?: boolean;
    forceTokenRefresh?: boolean;
    maxRetries?: number;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const maxRetries = options.maxRetries ?? MAX_RETRIES;
  const headers: Record<string, string> = {};

  if (options.requireAuth !== false) {
    const idToken = await getFreshIdToken(Boolean(options.forceTokenRefresh));
    headers.Authorization = `Bearer ${idToken}`;
  }

  let serializedBody: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(options.body);
  }

  let lastError: ApiRequestError | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let resp: Response;
    try {
      resp = await fetch(buildApiUrl(path), {
        method,
        headers,
        body: serializedBody,
      });
    } catch {
      lastError = new ApiRequestError(
        503,
        'API_NETWORK_ERROR',
        'Unable to reach the LINX API service. Please check your connection and try again.'
      );
      if (attempt < maxRetries && method === 'GET') {
        await sleep(retryDelay(attempt));
        continue;
      }
      throw lastError;
    }

    let parsed: Record<string, unknown> = {};
    const contentType = resp.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      parsed = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    }

    if (!resp.ok) {
      const rlDetails = extractRateLimitDetails(resp, parsed);
      lastError = new ApiRequestError(
        resp.status,
        typeof parsed.code === 'string' ? parsed.code : `HTTP_${resp.status}`,
        typeof parsed.error === 'string'
          ? parsed.error
          : `Request failed with status ${resp.status}.`,
        Array.isArray(parsed.reasons) ? parsed.reasons.map(String) : [],
        rlDetails
      );

      if (attempt < maxRetries && isRetryable(resp.status, method)) {
        await sleep(retryDelay(attempt, rlDetails.retryAfterSeconds));
        continue;
      }
      throw lastError;
    }

    return parsed as T;
  }

  throw lastError ?? new ApiRequestError(503, 'API_NETWORK_ERROR', 'Request failed after retries.');
}

export interface VerifySessionResponse {
  verified: boolean;
  uid: string;
  emailVerified: boolean;
}

export async function verifyBackendSession(options?: {
  forceTokenRefresh?: boolean;
}): Promise<VerifySessionResponse> {
  return apiFetchJson<VerifySessionResponse>('/api/auth/verify', {
    method: 'POST',
    forceTokenRefresh: options?.forceTokenRefresh,
  });
}

// ---------------------------------------------------------------------------
// Backup cleaners per property (stored server-side, never on the property doc)
// ---------------------------------------------------------------------------
export interface PropertyBackupCleanersResponse {
  propertyId: string;
  hostId: string;
  cleanerIds: string[];
  cleanerNames: string[];
  updatedAt?: string;
}

export async function fetchPropertyBackupCleaners(
  propertyId: string
): Promise<PropertyBackupCleanersResponse> {
  const result = await apiFetchJson<{ backups: PropertyBackupCleanersResponse }>(
    `/api/properties/${encodeURIComponent(propertyId)}/backup-cleaners`
  );
  return result.backups;
}

export async function savePropertyBackupCleaners(
  propertyId: string,
  cleanerIds: string[]
): Promise<PropertyBackupCleanersResponse> {
  const result = await apiFetchJson<{ backups: PropertyBackupCleanersResponse }>(
    `/api/properties/${encodeURIComponent(propertyId)}/backup-cleaners`,
    { method: 'PATCH', body: { cleanerIds } }
  );
  return result.backups;
}
