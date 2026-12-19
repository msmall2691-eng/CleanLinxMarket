import { useCallback, useEffect, useRef, useState } from 'react';
import { buildApiUrl } from '../lib/apiClient';

export interface BackendHealthState {
  /** Whether the last health check succeeded */
  ok: boolean;
  /** True while the very first check is in flight */
  loading: boolean;
  /** Firestore reachability reported by the backend */
  dbReachable: boolean | null;
  /** Round-trip latency of the last successful check (ms) */
  latencyMs: number | null;
  /** ISO timestamp of the last successful check */
  lastCheckedAt: string | null;
  /** Number of consecutive failed checks */
  consecutiveFailures: number;
  /** Force an immediate health check */
  checkNow: () => void;
}

const POLL_INTERVAL_MS = 60_000;
const POLL_INTERVAL_DEGRADED_MS = 15_000;
const FETCH_TIMEOUT_MS = 8_000;

export function useBackendHealth(): BackendHealthState {
  const [ok, setOk] = useState(true);
  const [loading, setLoading] = useState(true);
  const [dbReachable, setDbReachable] = useState<boolean | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [consecutiveFailures, setConsecutiveFailures] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  const runCheck = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const start = Date.now();
    try {
      const resp = await fetch(buildApiUrl('/api/health'), {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!mountedRef.current) return;

      if (resp.ok) {
        const body = await resp.json().catch(() => ({})) as Record<string, unknown>;
        setOk(true);
        setDbReachable(
          typeof body.db === 'object' && body.db !== null
            ? Boolean((body.db as Record<string, unknown>).reachable)
            : null
        );
        setLatencyMs(Date.now() - start);
        setLastCheckedAt(new Date().toISOString());
        setConsecutiveFailures(0);
      } else {
        setOk(false);
        setDbReachable(false);
        setConsecutiveFailures((c) => c + 1);
      }
    } catch {
      clearTimeout(timeout);
      if (!mountedRef.current) return;
      setOk(false);
      setDbReachable(null);
      setConsecutiveFailures((c) => c + 1);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  const scheduleNext = useCallback(() => {
    if (!mountedRef.current) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    const interval = ok ? POLL_INTERVAL_MS : POLL_INTERVAL_DEGRADED_MS;
    timerRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      runCheck().then(scheduleNext);
    }, interval);
  }, [ok, runCheck]);

  useEffect(() => {
    mountedRef.current = true;
    runCheck().then(scheduleNext);
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, [runCheck, scheduleNext]);

  const checkNow = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    runCheck().then(scheduleNext);
  }, [runCheck, scheduleNext]);

  return { ok, loading, dbReachable, latencyMs, lastCheckedAt, consecutiveFailures, checkNow };
}
