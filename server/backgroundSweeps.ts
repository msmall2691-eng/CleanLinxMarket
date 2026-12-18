import type { Firestore } from 'firebase-admin/firestore';

/**
 * In-process timers for the jobs nothing else runs on Railway.
 *
 * LINX has no external scheduler, so without these the internal sweep
 * endpoints only ran when a signed-in user happened to trigger a scoped sweep.
 * That left expired requests and offers sitting open, backup cleaners never
 * getting their turn, and calendar feeds never re-checked.
 *
 * - Expiry sweep (default every 5 minutes): expires overdue direct requests
 *   and offers, releases held time slots, and hands requests to the next
 *   backup cleaner. Its writes are transactional and idempotent, so running
 *   it from more than one server copy is safe.
 * - Calendar sweep (default every 60 minutes): re-reads connected Airbnb/VRBO
 *   feeds and stamps each property's last sync time.
 *
 * Settings (all optional):
 *   LINX_BACKGROUND_SWEEPS=off        turn both timers off
 *   LINX_EXPIRY_SWEEP_MINUTES=5       1 to 60
 *   LINX_ICAL_SWEEP_MINUTES=60        5 to 1440
 */

type Logger = Pick<Console, 'log' | 'warn'>;

export interface SweepRunner {
  /** Runs the task unless the previous run is still going. Never throws. */
  run(): Promise<'ran' | 'skipped_busy' | 'failed'>;
  readonly name: string;
}

export function createSweepRunner(
  name: string,
  task: () => Promise<unknown>,
  logger: Logger = console
): SweepRunner {
  let busy = false;
  return {
    name,
    async run() {
      if (busy) return 'skipped_busy';
      busy = true;
      try {
        const summary = await task();
        logger.log(`[sweep:${name}] done`, summary ?? '');
        return 'ran';
      } catch (err) {
        logger.warn(
          `[sweep:${name}] failed:`,
          err instanceof Error ? err.message : String(err)
        );
        return 'failed';
      } finally {
        busy = false;
      }
    },
  };
}

/** Reads a minutes setting, falling back to the default when missing or out of range. */
export function readSweepMinutes(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const n = Number((raw || '').trim());
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return n;
}

export function backgroundSweepsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = (env.LINX_BACKGROUND_SWEEPS || '').trim().toLowerCase();
  return !['off', 'false', '0', 'no'].includes(flag);
}

export interface BackgroundSweepDeps {
  getDb: () => Firestore;
  runExpiry: (db: Firestore) => Promise<unknown>;
  runIcal: (db: Firestore) => Promise<unknown>;
  env?: NodeJS.ProcessEnv;
  logger?: Logger;
  /** Delay before the first run so the server finishes starting. */
  firstRunDelayMs?: number;
}

/**
 * Starts both timers. Returns a stop function. Timers are unref'd so they
 * never keep the process alive during shutdown.
 */
export function startBackgroundSweeps(deps: BackgroundSweepDeps): () => void {
  const env = deps.env ?? process.env;
  const logger = deps.logger ?? console;
  if (!backgroundSweepsEnabled(env)) {
    logger.log('[sweep] background sweeps are off (LINX_BACKGROUND_SWEEPS)');
    return () => {};
  }

  const withDb = (fn: (db: Firestore) => Promise<unknown>) => async () => fn(deps.getDb());
  const expiry = createSweepRunner('expiry', withDb(deps.runExpiry), logger);
  const ical = createSweepRunner('calendar', withDb(deps.runIcal), logger);

  const expiryMinutes = readSweepMinutes(env.LINX_EXPIRY_SWEEP_MINUTES, 5, 1, 60);
  const icalMinutes = readSweepMinutes(env.LINX_ICAL_SWEEP_MINUTES, 60, 5, 1440);
  const firstDelay = deps.firstRunDelayMs ?? 30_000;

  const timers: NodeJS.Timeout[] = [];
  const schedule = (runner: SweepRunner, minutes: number, offsetMs: number) => {
    const first = setTimeout(() => {
      void runner.run();
      const every = setInterval(() => void runner.run(), minutes * 60_000);
      every.unref();
      timers.push(every);
    }, offsetMs);
    first.unref();
    timers.push(first);
  };

  schedule(expiry, expiryMinutes, firstDelay);
  // Stagger the calendar sweep so both don't start in the same second.
  schedule(ical, icalMinutes, firstDelay + 60_000);

  logger.log(
    `[sweep] expiry every ${expiryMinutes} min, calendar every ${icalMinutes} min`
  );

  return () => {
    for (const t of timers) {
      clearTimeout(t);
      clearInterval(t);
    }
  };
}
