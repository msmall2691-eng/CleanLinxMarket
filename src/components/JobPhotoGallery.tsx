import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Maximize2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  FIELD_LIMITS,
  ROOM_CATEGORY_OPTIONS,
  type JobPhoto,
  type JobPhotoDraft,
} from '../types/linx';
import {
  FOCUS_AREA_SUGGESTIONS,
  SAMPLE_ROOM_PRESETS,
  compressRoomPhotoFile,
  guessRoomFromFilename,
} from '../lib/jobPhotos';
import { SafeImage } from './SafeImage';

interface JobPhotoGalleryProps {
  photos: JobPhoto[];
  loading?: boolean;
  canEditHost?: boolean;
  jobId: string;
  onAddPhotos?: (drafts: JobPhotoDraft[]) => Promise<void>;
  onUpdatePhoto?: (
    photoId: string,
    patch: { roomLabel: string; focusArea: string; sortOrder: number }
  ) => Promise<void>;
  onDeletePhoto?: (photoId: string) => Promise<void>;
}

export function JobPhotoGallery({
  photos,
  loading = false,
  canEditHost = false,
  jobId,
  onAddPhotos,
  onUpdatePhoto,
  onDeletePhoto,
}: JobPhotoGalleryProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showAddBox, setShowAddBox] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Lightbox inline edit state for host
  const [editingMeta, setEditingMeta] = useState(false);
  const [editRoomLabel, setEditRoomLabel] = useState('');
  const [editFocusArea, setEditFocusArea] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  const sortedPhotos = [...photos].sort((a, b) => a.sortOrder - b.sortOrder);
  const remainingSlots = Math.max(0, FIELD_LIMITS.jobPhotosMax - sortedPhotos.length);

  // Reset modal/lightbox state when switching jobs
  useEffect(() => {
    setLightboxIndex(null);
    setShowAddBox(false);
    setUploadError(null);
    setEditingMeta(false);
  }, [jobId]);

  // Keep lightbox index bounded if photos change
  useEffect(() => {
    if (lightboxIndex === null) return;
    if (sortedPhotos.length === 0) {
      setLightboxIndex(null);
      return;
    }
    if (lightboxIndex >= sortedPhotos.length) {
      setLightboxIndex(sortedPhotos.length - 1);
    }
  }, [sortedPhotos.length, lightboxIndex]);

  const activePhoto =
    lightboxIndex !== null && sortedPhotos[lightboxIndex] ? sortedPhotos[lightboxIndex] : null;

  useEffect(() => {
    if (!activePhoto) {
      setEditingMeta(false);
      return;
    }
    setEditRoomLabel(activePhoto.roomLabel);
    setEditFocusArea(activePhoto.focusArea);
    setEditingMeta(false);
  }, [activePhoto?.id]);

  // Keyboard navigation in Lightbox
  useEffect(() => {
    if (lightboxIndex === null || sortedPhotos.length === 0) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) =>
          prev === null ? 0 : (prev + 1) % sortedPhotos.length
        );
      } else if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) =>
          prev === null ? 0 : (prev - 1 + sortedPhotos.length) % sortedPhotos.length
        );
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [lightboxIndex, sortedPhotos.length]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !onAddPhotos || remainingSlots <= 0) return;
    setUploadError(null);
    setUploading(true);
    try {
      const files = Array.from(fileList).slice(0, remainingSlots);
      const drafts: JobPhotoDraft[] = [];
      for (const file of files) {
        const compressed = await compressRoomPhotoFile(file);
        const room = guessRoomFromFilename(file.name);
        drafts.push({
          roomLabel: room,
          focusArea: FOCUS_AREA_SUGGESTIONS[room]?.[0] || '',
          imageDataUrl: compressed,
        });
      }
      await onAddPhotos(drafts);
      setShowAddBox(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not upload room photos.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddSample = async (presetId: string) => {
    if (!onAddPhotos || remainingSlots <= 0 || uploading) return;
    const preset = SAMPLE_ROOM_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setUploadError(null);
    setUploading(true);
    try {
      await onAddPhotos([
        {
          roomLabel: preset.roomLabel,
          focusArea: preset.focusArea,
          imageDataUrl: preset.imageDataUrl,
        },
      ]);
      if (remainingSlots <= 1) setShowAddBox(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not attach sample photo.');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePhoto || !onUpdatePhoto) return;
    setSavingMeta(true);
    try {
      await onUpdatePhoto(activePhoto.id, {
        roomLabel: editRoomLabel.trim() || activePhoto.roomLabel,
        focusArea: editFocusArea.trim(),
        sortOrder: activePhoto.sortOrder,
      });
      setEditingMeta(false);
    } finally {
      setSavingMeta(false);
    }
  };

  const handleRemoveActivePhoto = async () => {
    if (!activePhoto || !onDeletePhoto) return;
    setSavingMeta(true);
    try {
      await onDeletePhoto(activePhoto.id);
    } finally {
      setSavingMeta(false);
    }
  };

  if (!loading && sortedPhotos.length === 0 && !canEditHost) {
    return null;
  }

  return (
    <div className="space-y-3 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Camera className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
          <span className="text-xs font-semibold text-ink">
            Rooms &amp; Cleaning Focus Areas
          </span>
          <span className="text-xs font-mono tabular-nums text-ink-muted">
            ({sortedPhotos.length}/{FIELD_LIMITS.jobPhotosMax})
          </span>
        </div>

        {canEditHost && remainingSlots > 0 && onAddPhotos && (
          <button
            type="button"
            onClick={() => {
              setUploadError(null);
              setShowAddBox((v) => !v);
            }}
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showAddBox ? 'Close Uploader' : 'Add Photos'}</span>
          </button>
        )}
      </div>

      {/* Host Quick-Add Photo Drawer on Existing Open/Hired Job */}
      {canEditHost && showAddBox && remainingSlots > 0 && (
        <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-3.5 space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            disabled={uploading}
            onChange={(e) => void handleFilesSelected(e.target.files)}
            className="sr-only"
            id={`detail-add-photo-${jobId}`}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-ink-muted">
              Add up to {remainingSlots} more photo{remainingSlots === 1 ? '' : 's'} to help your
              cleaner spot focus areas.
            </p>
            <label
              htmlFor={`detail-add-photo-${jobId}`}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-cta-ink bg-cta rounded-lg hover:bg-cta-hover transition-colors whitespace-nowrap ${
                uploading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{uploading ? 'Uploading...' : 'Browse Files'}</span>
            </label>
          </div>

          <div className="pt-2 border-t border-line-soft space-y-1.5">
            <p className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
              <Sparkles className="w-3 h-3 text-accent" aria-hidden="true" />
              <span>Or add a sample room view:</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_ROOM_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleAddSample(preset.id)}
                  className="px-2.5 py-1 text-[11px] font-medium text-ink bg-surface border border-line hover:border-accent-line rounded-lg cursor-pointer"
                >
                  + {preset.roomLabel}
                </button>
              ))}
            </div>
          </div>

          {uploadError && (
            <p className="text-xs text-[#DC2626] dark:text-red-400">{uploadError}</p>
          )}
        </div>
      )}

      {loading ? (
        <div className="bg-surface-subtle/80 border border-line rounded-2xl px-4 py-5 text-xs text-ink-muted">
          Loading room focus photos...
        </div>
      ) : sortedPhotos.length === 0 ? (
        <div className="bg-surface-subtle/80 border border-line rounded-2xl px-4 py-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-ink-muted">
            No room photos attached yet. Add kitchen, bath, or focus photos to help scope this job.
          </p>
          {!showAddBox && onAddPhotos && (
            <button
              type="button"
              onClick={() => setShowAddBox(true)}
              className="px-3 py-1.5 text-xs font-semibold text-ink bg-surface-solid border border-line-strong rounded-full hover:border-accent-line whitespace-nowrap cursor-pointer"
            >
              Add Room Photos
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {sortedPhotos.map((photo, idx) => (
            <button
              key={photo.id}
              type="button"
              onClick={() => setLightboxIndex(idx)}
              className="group relative aspect-[4/3] rounded-xl overflow-hidden border border-line bg-surface-muted text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent"
            >
              <SafeImage
                src={photo.imageDataUrl}
                alt={`${photo.roomLabel}: ${photo.focusArea || 'Cleaning focus area'}`}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent flex flex-col justify-between p-2.5">
                <div className="flex justify-end">
                  <span className="p-1 rounded-md bg-black/50 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                    <Maximize2 className="w-3 h-3" aria-hidden="true" />
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">
                    {photo.roomLabel}
                  </p>
                  {photo.focusArea && (
                    <p className="text-[11px] text-white/85 line-clamp-2 leading-snug mt-0.5">
                      {photo.focusArea}
                    </p>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Keyboard-Navigable Gallery Lightbox */}
      {activePhoto && lightboxIndex !== null && (
        <div
          className="fixed inset-0 z-[70] bg-[#050912]/80 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${activePhoto.roomLabel} focus photo viewer`}
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="glass-modal rounded-3xl max-w-3xl w-full overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Bar */}
            <div className="px-5 py-3.5 border-b border-line flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xs font-mono tabular-nums text-ink-muted">
                  {lightboxIndex + 1} / {sortedPhotos.length}
                </span>
                <span className="text-ink-muted" aria-hidden="true">
                  ·
                </span>
                <h3 className="text-sm font-semibold text-ink truncate">
                  {activePhoto.roomLabel}
                </h3>
              </div>

              <div className="flex items-center gap-1.5">
                {sortedPhotos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxIndex(
                          (lightboxIndex - 1 + sortedPhotos.length) % sortedPhotos.length
                        )
                      }
                      aria-label="Previous photo"
                      className="p-1.5 text-ink-muted hover:text-ink hover:bg-surface-muted rounded-lg cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxIndex((lightboxIndex + 1) % sortedPhotos.length)
                      }
                      aria-label="Next photo"
                      className="p-1.5 text-ink-muted hover:text-ink hover:bg-surface-muted rounded-lg cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxIndex(null)}
                  aria-label="Close photo viewer"
                  className="p-1.5 text-ink-muted hover:text-ink hover:bg-surface-muted rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Image Stage */}
            <div className="relative bg-black flex items-center justify-center max-h-[54vh] min-h-[260px] overflow-hidden">
              <SafeImage
                src={activePhoto.imageDataUrl}
                alt={`${activePhoto.roomLabel} detail`}
                className="max-h-[54vh] w-full object-contain"
              />
            </div>

            {/* Focus Instructions & Optional Host Edit Controls */}
            <div className="p-5 space-y-4 overflow-y-auto">
              {editingMeta && canEditHost ? (
                <form onSubmit={handleSaveMeta} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Room
                      </label>
                      <select
                        value={editRoomLabel}
                        onChange={(e) => setEditRoomLabel(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-surface-subtle border border-line-strong rounded-lg text-ink"
                      >
                        {ROOM_CATEGORY_OPTIONS.map((room) => (
                          <option key={room} value={room}>
                            {room}
                          </option>
                        ))}
                        {!ROOM_CATEGORY_OPTIONS.includes(
                          editRoomLabel as (typeof ROOM_CATEGORY_OPTIONS)[number]
                        ) && <option value={editRoomLabel}>{editRoomLabel}</option>}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Cleaning focus instructions
                      </label>
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.photoFocusArea}
                        value={editFocusArea}
                        onChange={(e) => setEditFocusArea(e.target.value)}
                        placeholder="Describe exact surfaces or focus priorities..."
                        className="w-full px-3 py-2 text-xs bg-surface-subtle border border-line-strong rounded-lg text-ink"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingMeta(false)}
                      className="px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingMeta}
                      className="px-3.5 py-1.5 text-xs font-semibold text-cta-ink bg-cta rounded-lg hover:bg-cta-hover disabled:opacity-50 cursor-pointer"
                    >
                      {savingMeta ? 'Saving...' : 'Save Note'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-ink-muted">
                      Cleaning focus note
                    </p>
                    <p className="text-sm text-ink leading-relaxed">
                      {activePhoto.focusArea || 'General clean and reset for this room.'}
                    </p>
                  </div>

                  {canEditHost && (onUpdatePhoto || onDeletePhoto) && (
                    <div className="flex items-center gap-2 shrink-0">
                      {onUpdatePhoto && (
                        <button
                          type="button"
                          onClick={() => setEditingMeta(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ink bg-surface-subtle border border-line rounded-lg hover:border-accent-line cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                          <span>Edit Note</span>
                        </button>
                      )}
                      {onDeletePhoto && (
                        <button
                          type="button"
                          disabled={savingMeta}
                          onClick={() => void handleRemoveActivePhoto()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#DC2626] dark:text-red-400 bg-surface-subtle border border-line rounded-lg hover:border-red-400 cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Thumbnail Strip */}
              {sortedPhotos.length > 1 && (
                <div className="flex items-center gap-2 pt-2 border-t border-line-soft overflow-x-auto">
                  {sortedPhotos.map((thumb, idx) => (
                    <button
                      key={thumb.id}
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      className={`relative w-16 aspect-[4/3] rounded-lg overflow-hidden border shrink-0 cursor-pointer transition-all ${
                        idx === lightboxIndex
                          ? 'border-accent ring-2 ring-accent/40'
                          : 'border-line opacity-65 hover:opacity-100'
                      }`}
                    >
                      <SafeImage
                        src={thumb.imageDataUrl}
                        alt={thumb.roomLabel}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
