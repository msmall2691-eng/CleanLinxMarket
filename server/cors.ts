import type { NextFunction, Request, Response } from 'express';

const DEFAULT_AI_STUDIO_ORIGINS = [
  'https://ais-dev-bwybhqmxn5zwjqoyl3zf2p-582242294249.us-west1.run.app',
  'https://ais-pre-bwybhqmxn5zwjqoyl3zf2p-582242294249.us-west1.run.app',
];

function extractOrigin(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function buildAllowedCorsOrigins(options?: {
  explicitOrigins?: string[];
  appUrl?: string;
  nodeEnv?: string;
}): Set<string> {
  const set = new Set<string>();
  const envRaw = process.env.CORS_ALLOWED_ORIGINS || '';
  const candidates: string[] = [];

  if (options?.explicitOrigins) {
    candidates.push(...options.explicitOrigins);
  } else if (envRaw.trim()) {
    candidates.push(...envRaw.split(','));
  } else {
    candidates.push(...DEFAULT_AI_STUDIO_ORIGINS);
  }

  const appUrl = options?.appUrl ?? process.env.APP_URL ?? '';
  if (appUrl) candidates.push(appUrl);

  const env = options?.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  if (env !== 'production') {
    candidates.push('http://localhost:3000', 'http://127.0.0.1:3000');
  }

  for (const raw of candidates) {
    const origin = extractOrigin(raw);
    if (origin) {
      set.add(origin);
    }
  }

  return set;
}

export function createRestrictedCorsMiddleware(allowedOrigins: Set<string>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('Vary', 'Origin');

    const rawOrigin = req.header('origin');
    if (!rawOrigin) {
      // Non-browser callers (Cloud Scheduler, server-to-server, curl) do not send Origin
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
      return;
    }

    const normalizedOrigin = extractOrigin(rawOrigin);
    if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
      res.status(403).json({
        error: 'Origin is not allowed by CORS policy.',
        code: 'CORS_ORIGIN_FORBIDDEN',
      });
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', rawOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Linx-Cron-Secret'
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining'
    );
    res.setHeader('Access-Control-Max-Age', '86400');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}
