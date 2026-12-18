import React, { useEffect, useId, useState } from 'react';
import { ChevronDown, Users } from 'lucide-react';
import {
  fetchPropertyBackupCleaners,
  savePropertyBackupCleaners,
} from '../lib/apiClient';
import type { CleanerProfile, Job, Property } from '../types/linx';

const MAX_BACKUPS = 2;
const ORDINALS = ['1st', '2nd', '3rd'];

function firstName(name: string | undefined): string {
  const trimmed = String(name || '').trim();
  return trimmed.split(/\s+/)[0] || trimmed;
}

interface BackupCleanersControlProps {
  property: Property;
  cleaners: CleanerProfile[];
}

/**
 * Lets a host line up to two backup cleaners behind a property's preferred cleaner.
 * Stored server-side (never on the property document) and loaded only when opened,
 * so a long property list doesn't fire a request per card.
 */
export function BackupCleanersControl({ property, cleaners }: BackupCleanersControlProps) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [savedNames, setSavedNames] = useState<string[]>([]);
  const [draft, setDraft] = useState<string[]>(['', '']);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const preferredId = property.defaultCleanerId;
  const preferredName =
    cleaners.find((c) => c.uid === preferredId)?.displayName ||
    property.defaultCleanerName ||
    'Preferred cleaner';

  useEffect(() => {
    // A different preferred cleaner may now be one of the backups: reload next open.
    setLoaded(false);
  }, [property.id, preferredId]);

  useEffect(() => {
    if (!open || loaded) return;
    let cancelled = false;
    setLoading(true);
    setStatus(null);
    fetchPropertyBackupCleaners(property.id)
      .then((res) => {
        if (cancelled) return;
        const ids = (res.cleanerIds || []).filter((id) => id && id !== preferredId);
        setSavedIds(ids);
        setSavedNames(res.cleanerNames || []);
        setDraft([ids[0] || '', ids[1] || '']);
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStatus({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Unable to load backup cleaners.',
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, loaded, property.id, preferredId]);

  const nameFor = (id: string, fallback = ''): string =>
    cleaners.find((c) => c.uid === id)?.displayName || fallback || 'Cleaner';

  const savedChainNames = savedIds.map((id, idx) => nameFor(id, savedNames[idx]));

  const draftIds = draft.filter(Boolean);
  const isDirty =
    draftIds.length !== savedIds.length || draftIds.some((id, idx) => id !== savedIds[idx]);

  const optionsFor = (slot: number) =>
    cleaners.filter(
      (c) =>
        c.uid !== preferredId &&
        !draft.some((picked, idx) => idx !== slot && picked === c.uid)
    );

  const setSlot = (slot: number, value: string) => {
    setStatus(null);
    setDraft((prev) => {
      const next = [...prev];
      next[slot] = value;
      // Keep the chain gap-free: clearing the 2nd pick moves the 3rd up.
      const compact = next.filter(Boolean);
      return [compact[0] || '', compact[1] || ''];
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setStatus(null);
    try {
      const res = await savePropertyBackupCleaners(property.id, draftIds.slice(0, MAX_BACKUPS));
      setSavedIds(res.cleanerIds || []);
      setSavedNames(res.cleanerNames || []);
      setDraft([res.cleanerIds?.[0] || '', res.cleanerIds?.[1] || '']);
      setStatus({
        tone: 'ok',
        text:
          (res.cleanerIds || []).length > 0
            ? 'Backups saved.'
            : 'Backups cleared. Requests go to your preferred cleaner only.',
      });
    } catch (err) {
      setStatus({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to save backup cleaners.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (!preferredId) return null;

  const summary = loaded
    ? savedChainNames.length > 0
      ? `${firstName(preferredName)} → ${savedChainNames.map(firstName).join(' → ')}`
      : 'None yet'
    : null;

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface-solid px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent-line hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
      >
        <Users className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
        <span>Backup cleaners</span>
        {summary && <span className="font-normal text-ink-muted">· {summary}</span>}
        <ChevronDown
          className={`h-3.5 w-3.5 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={panelId}
          className="mt-2.5 max-w-xl space-y-3 rounded-2xl border border-line bg-surface p-4"
        >
          <p className="text-xs leading-relaxed text-ink-secondary">
            If {firstName(preferredName)} declines or doesn&apos;t answer in time, LINX offers the
            same clean to your next pick automatically: same date, time and price.
          </p>

          {loading && !loaded ? (
            <p className="text-xs text-ink-muted" role="status">
              Loading backups…
            </p>
          ) : (
            <ol className="space-y-2" aria-label={`Backup order for ${property.name}`}>
              <li className="flex items-center gap-3">
                <span className="w-9 shrink-0 font-mono text-[11px] font-semibold tabular-nums text-accent">
                  {ORDINALS[0]}
                </span>
                <span className="inline-flex min-w-0 items-center gap-1.5 rounded-xl border border-accent-line bg-accent-soft px-3 py-1.5 text-xs font-semibold text-ink">
                  <span className="truncate">{preferredName}</span>
                  <span className="font-normal text-ink-muted">preferred</span>
                </span>
              </li>
              {[0, 1].map((slot) => {
                const selectId = `${panelId}-slot-${slot}`;
                const disabled = slot === 1 && !draft[0];
                return (
                  <li key={slot} className="flex items-center gap-3">
                    <label
                      htmlFor={selectId}
                      className="w-9 shrink-0 font-mono text-[11px] font-semibold tabular-nums text-ink-muted"
                    >
                      <span aria-hidden="true">{ORDINALS[slot + 1]}</span>
                      <span className="sr-only">{`${ORDINALS[slot + 1]} pick`}</span>
                    </label>
                    <select
                      id={selectId}
                      value={draft[slot]}
                      disabled={disabled || saving}
                      onChange={(e) => setSlot(slot, e.target.value)}
                      className="min-w-0 flex-1 rounded-xl border border-line-strong bg-surface-solid/90 px-3 py-1.5 text-xs text-ink disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <option value="">{disabled ? 'Pick the 2nd first' : 'No backup'}</option>
                      {optionsFor(slot).map((c) => (
                        <option key={c.uid} value={c.uid}>
                          {c.displayName}
                          {c.homeTown ? ` (${c.homeTown})` : ''}
                        </option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ol>
          )}

          {cleaners.filter((c) => c.uid !== preferredId).length === 0 && loaded && (
            <p className="text-xs text-ink-muted">
              Once you&apos;ve worked with or saved another cleaner, you can line them up here.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSave}
              disabled={!loaded || saving || !isDirty}
              className="rounded-full bg-cta px-4 py-1.5 text-xs font-semibold text-cta-ink transition-colors hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving…' : 'Save backups'}
            </button>
            <p
              role="status"
              aria-live="polite"
              className={`text-xs ${
                status?.tone === 'error' ? 'text-[#DC2626] dark:text-red-400' : 'text-ink-muted'
              }`}
            >
              {status?.text || ''}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Compact host-facing trail for a job that moved down the backup chain,
 * e.g. "Sarah passed · Jess has it".
 */
export function BackupChainTrail({ job }: { job: Job }) {
  const passes = Array.isArray(job.backupPasses) ? job.backupPasses : [];
  if (passes.length === 0) return null;

  let tail: { text: string; tone: 'accent' | 'muted' | 'ok' } | null = null;
  if (job.status === 'pending_acceptance' && !job.backupChainExhausted) {
    tail = { text: `${firstName(job.backupCurrentCleanerName) || 'Backup'} has it`, tone: 'accent' };
  } else if (
    ['hired', 'on_the_way', 'arrived', 'completed', 'paid'].includes(job.status) &&
    job.assignedCleanerName
  ) {
    tail = { text: `${firstName(job.assignedCleanerName)} took it`, tone: 'ok' };
  } else if (job.backupChainExhausted) {
    tail = { text: 'no backups left', tone: 'muted' };
  }

  const label = [
    ...passes.map(
      (p) => `${p.cleanerName} ${p.reason === 'declined' ? 'declined' : 'did not answer in time'}`
    ),
    tail?.text,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div
      className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-xl border border-line bg-surface px-3 py-2 text-xs"
      role="note"
    >
      <Users className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
      <span className="sr-only">{`Backup cleaners: ${label}`}</span>
      <span aria-hidden="true" className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {passes.map((p, idx) => (
          <React.Fragment key={`${p.cleanerId}-${idx}`}>
            {idx > 0 && <span className="text-ink-muted">·</span>}
            <span
              className="text-ink-muted"
              title={p.reason === 'declined' ? 'Declined' : 'Did not answer in time'}
            >
              <span className="text-ink-secondary">{firstName(p.cleanerName)}</span> passed
            </span>
          </React.Fragment>
        ))}
        {tail && (
          <>
            <span className="text-ink-muted">·</span>
            <span
              className={
                tail.tone === 'accent'
                  ? 'font-semibold text-accent'
                  : tail.tone === 'ok'
                    ? 'font-semibold text-ink'
                    : 'text-ink-muted'
              }
            >
              {tail.text}
            </span>
          </>
        )}
      </span>
    </div>
  );
}
