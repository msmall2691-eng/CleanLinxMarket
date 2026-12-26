import { useEffect, useMemo, useState } from 'react';
import { Camera, Check, ClipboardCheck, ShoppingBasket, X } from 'lucide-react';
import type { Job, JobMessage, JobPhoto } from '../../types/linx';
import { findLatestRunningLow } from '../../lib/supplyNotes';
import { proofStage } from '../cleaner/visitPlan';
import { SafeImage } from '../SafeImage';

interface CleanReportCardProps {
  job: Job;
  photos: JobPhoto[];
  messages: JobMessage[];
}

const MAX_ROOMS = 6;

function formatFinishedAt(value: unknown): string {
  if (!value) return '';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

interface RoomItem {
  room: string;
  areas: string[];
}

function buildRoomChecklist(photos: JobPhoto[]): RoomItem[] {
  const byRoom = new Map<string, RoomItem>();
  for (const p of photos) {
    if ((p.photoRole ?? 'focus_area') !== 'focus_area') continue;
    const room = (p.roomLabel || '').trim() || 'Room';
    const key = room.toLowerCase();
    const item = byRoom.get(key) ?? { room, areas: [] };
    const area = (p.focusArea || '').trim();
    if (area && !item.areas.some((a) => a.toLowerCase() === area.toLowerCase())) {
      item.areas.push(area);
    }
    byRoom.set(key, item);
  }
  return Array.from(byRoom.values());
}

/**
 * One calm summary of a finished clean for the host: finish photos, rooms covered,
 * who cleaned and when, and any "running low" supplies the cleaner flagged.
 */
export function CleanReportCard({ job, photos, messages }: CleanReportCardProps) {
  const rooms = useMemo(() => buildRoomChecklist(photos), [photos]);
  const runningLow = useMemo(
    () => findLatestRunningLow(messages, job.assignedCleanerId),
    [messages, job.assignedCleanerId]
  );

  const cleanerName = job.assignedCleanerName || 'Your cleaner';
  const finishedLabel = formatFinishedAt(job.completedAt);
  const isPaid = job.status === 'paid';
  const extraRooms = Math.max(0, rooms.length - MAX_ROOMS);

  return (
    <section
      aria-labelledby={`clean-report-${job.id}`}
      className="glass-panel rounded-3xl p-5 space-y-4"
    >
      {/* Who and when */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span
            className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent"
            aria-hidden="true"
          >
            <ClipboardCheck className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <h3
              id={`clean-report-${job.id}`}
              className="font-display text-base font-semibold text-ink"
            >
              Clean report
            </h3>
            <p className="text-sm text-ink-secondary truncate">
              {cleanerName} finished
              {finishedLabel ? (
                <>
                  {' '}
                  <span className="font-mono tabular-nums text-ink-muted">· {finishedLabel}</span>
                </>
              ) : null}
            </p>
          </div>
        </div>
        <span
          className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
            isPaid
              ? 'bg-success-soft text-success'
              : 'bg-accent-soft text-accent'
          }`}
        >
          <Check className="h-3 w-3" aria-hidden="true" />
          {isPaid ? 'Paid' : 'Done'}
        </span>
      </div>

      <ProofGallery photos={photos} />

      {/* Requested rooms */}
      {rooms.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-ink-muted">Requested rooms</p>
          <ul className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
            {rooms.slice(0, MAX_ROOMS).map((item) => (
              <li key={item.room} className="flex items-start gap-2 min-w-0">
                <span className="min-w-0 text-sm leading-snug">
                  <span className="font-medium text-ink">{item.room}</span>
                  {item.areas.length > 0 && (
                    <span className="block truncate text-xs text-ink-muted" title={item.areas.join(' · ')}>
                      {item.areas.join(' · ')}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {extraRooms > 0 && (
            <p className="text-xs text-ink-muted">
              +{extraRooms} more {extraRooms === 1 ? 'room' : 'rooms'} in the photo list below
            </p>
          )}
        </div>
      )}

      {/* Running low */}
      {runningLow && (
        <div
          className="flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 border-warning-line bg-warning-soft text-warning"
          role="note"
        >
          <ShoppingBasket className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 text-sm leading-snug">
            <p className="font-semibold">Running low</p>
            <p>{runningLow.items.join(', ')}</p>
          </div>
        </div>
      )}

    </section>
  );
}

export function ProofGallery({ photos }: { photos: JobPhoto[] }) {
  const [openPhoto, setOpenPhoto] = useState<JobPhoto | null>(null);

  const proofPhotos = useMemo(
    () => photos.filter((p) => p.photoRole === 'completion_proof' && p.imageDataUrl),
    [photos]
  );
  useEffect(() => {
    if (!openPhoto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPhoto(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openPhoto]);

  return (
    <>
      {/* Finish photos */}
      {proofPhotos.length > 0 ? (
        <ul className="grid grid-cols-4 gap-2" aria-label="Proof photos">
          {proofPhotos.map((photo) => {
            const label = photo.roomLabel?.trim() || 'Finished room';
            const stage = proofStage(photo);
            return (
              <li key={photo.id}>
                <button
                  type="button"
                  onClick={() => setOpenPhoto(photo)}
                  aria-label={`View ${label} photo`}
                  className="group relative block w-full aspect-square overflow-hidden rounded-2xl border border-line bg-surface-muted cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <SafeImage
                    src={photo.imageDataUrl}
                    alt={label}
                    className="h-full w-full object-cover transition-opacity group-hover:opacity-90"
                  />
                  {stage && (
                    <span
                      className="absolute inset-x-0 bottom-0 py-1 bg-black/65 text-xs font-semibold text-white"
                      aria-hidden="true"
                    >
                      {stage}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex items-center gap-2 rounded-2xl bg-surface-muted px-3 py-2.5 text-xs text-ink-muted">
          <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          No proof photos were added for this clean.
        </p>
      )}

      {/* Enlarged photo */}
      {openPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${openPhoto.roomLabel?.trim() || 'Finished room'} photo`}
          onClick={() => setOpenPhoto(null)}
        >
          <div
            className="relative max-h-full max-w-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <SafeImage
              src={openPhoto.imageDataUrl}
              alt={openPhoto.roomLabel || 'Proof photo'}
              loading="eager"
              className="max-h-[80vh] w-auto rounded-3xl object-contain"
            />
            <button
              type="button"
              autoFocus
              onClick={() => setOpenPhoto(null)}
              aria-label="Close photo"
              className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/70 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
