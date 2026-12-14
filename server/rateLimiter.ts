/**
 * Lightweight, zero-dependency sliding-window rate limiter supporting both
 * per-IP and per-authenticated-user limits on booking endpoints.
 */

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, number[]>();
  private lastPruneMs = 0;

  constructor(options: { maxRequests: number; windowMs: number }) {
    this.maxRequests = Math.max(1, options.maxRequests);
    this.windowMs = Math.max(1000, options.windowMs);
  }

  check(key: string, nowMs: number = Date.now()): RateLimitDecision {
    const safeKey = key.trim() || 'unknown';
    this.pruneIfNeeded(nowMs);

    const cutoff = nowMs - this.windowMs;
    const existing = this.buckets.get(safeKey) || [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      const oldestActive = active[0];
      const retryAfterMs = Math.max(1000, oldestActive + this.windowMs - nowMs);
      this.buckets.set(safeKey, active);
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    active.push(nowMs);
    this.buckets.set(safeKey, active);
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
  }

  private pruneIfNeeded(nowMs: number): void {
    if (nowMs - this.lastPruneMs < this.windowMs) return;
    this.lastPruneMs = nowMs;
    const cutoff = nowMs - this.windowMs;
    for (const [k, timestamps] of this.buckets.entries()) {
      const kept = timestamps.filter((ts) => ts > cutoff);
      if (kept.length === 0) {
        this.buckets.delete(k);
      } else {
        this.buckets.set(k, kept);
      }
    }
  }
}
