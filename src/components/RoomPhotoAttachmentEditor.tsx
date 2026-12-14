import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  ImagePlus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  FIELD_LIMITS,
  ROOM_CATEGORY_OPTIONS,
  type JobPhotoDraft,
} from '../types/linx';
import {
  FOCUS_AREA_SUGGESTIONS,
  SAMPLE_ROOM_PRESETS,
  compressRoomPhotoFile,
  guessRoomFromFilename,
} from '../lib/jobPhotos';
import { SafeImage } from './SafeImage';

interface RoomPhotoAttachmentEditorProps {
  photos: JobPhotoDraft[];
  onChange: (next: JobPhotoDraft[]) => void;
  disabled?: boolean;
}

export function RoomPhotoAttachmentEditor({
  photos,
  onChange,
  disabled = false,
}: RoomPhotoAttachmentEditorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showSamplePresets, setShowSamplePresets] = useState(false);

  const remainingSlots = Math.max(0, FIELD_LIMITS.jobPhotosMax - photos.length);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || disabled) return;
    if (remainingSlots <= 0) {
      setUploadError(`Maximum ${FIELD_LIMITS.jobPhotosMax} room photos per job reached.`);
      return;
    }

    setUploadError(null);
    setProcessing(true);
    try {
      const selectedFiles = Array.from(fileList).slice(0, remainingSlots);
      const nextDrafts: JobPhotoDraft[] = [];

      for (const file of selectedFiles) {
        const compressed = await compressRoomPhotoFile(file);
        const guessedRoom = guessRoomFromFilename(file.name);
        const firstTip = FOCUS_AREA_SUGGESTIONS[guessedRoom]?.[0] || '';
        nextDrafts.push({
          roomLabel: guessedRoom,
          focusArea: firstTip,
          imageDataUrl: compressed,
        });
      }

      if (fileList.length > remainingSlots) {
        setUploadError(
          `Added ${selectedFiles.length} photo${selectedFiles.length === 1 ? '' : 's'} (up to ${FIELD_LIMITS.jobPhotosMax} total per job).`
        );
      }

      onChange([...photos, ...nextDrafts].slice(0, FIELD_LIMITS.jobPhotosMax));
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Could not process one of the selected photos.'
      );
    } finally {
      setProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddSamplePreset = (presetId: string) => {
    if (disabled || remainingSlots <= 0) return;
    const preset = SAMPLE_ROOM_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setUploadError(null);
    onChange(
      [
        ...photos,
        {
          roomLabel: preset.roomLabel,
          focusArea: preset.focusArea,
          imageDataUrl: preset.imageDataUrl,
        },
      ].slice(0, FIELD_LIMITS.jobPhotosMax)
    );
  };

  const handleUpdateAt = (index: number, patch: Partial<JobPhotoDraft>) => {
    onChange(photos.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const handleRemoveAt = (index: number) => {
    onChange(photos.filter((_, i) => i !== index));
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= photos.length) return;
    const copy = [...photos];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChange(copy);
  };

  const handleApplySuggestion = (index: number, tip: string) => {
    const current = photos[index]?.focusArea?.trim() || '';
    if (!current) {
      handleUpdateAt(index, { focusArea: tip.slice(0, FIELD_LIMITS.photoFocusArea) });
      return;
    }
    if (current.toLowerCase().includes(tip.toLowerCase())) return;
    const combined = `${current}; ${tip}`.slice(0, FIELD_LIMITS.photoFocusArea);
    handleUpdateAt(index, { focusArea: combined });
  };

  return (
    <div className="space-y-3 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary">
            <Camera className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            <span>Rooms &amp; Cleaning Focus Photos (optional)</span>
          </label>
          <p className="text-[11px] text-ink-muted mt-0.5">
            Help solo cleaners estimate time accurately by showing key rooms and trouble spots.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowSamplePresets((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            <span>{showSamplePresets ? 'Hide sample rooms' : 'Use sample room photo'}</span>
          </button>
          <span className="text-xs font-mono tabular-nums text-ink-muted">
            {photos.length}/{FIELD_LIMITS.jobPhotosMax}
          </span>
        </div>
      </div>

      {/* Collapsible Sample Room Quick-Add Strip */}
      {showSamplePresets && (
        <div className="bg-surface-subtle border border-line rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>Quick-attach sample room views for testing or standard walkthroughs</span>
            {remainingSlots === 0 && (
              <span className="font-medium text-accent">Gallery full ({FIELD_LIMITS.jobPhotosMax})</span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {SAMPLE_ROOM_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={disabled || remainingSlots <= 0}
                onClick={() => handleAddSamplePreset(preset.id)}
                className="group text-left bg-surface border border-line hover:border-accent-line rounded-lg overflow-hidden transition-colors disabled:opacity-45 cursor-pointer"
              >
                <div className="aspect-[4/3] overflow-hidden bg-surface-muted">
                  <SafeImage
                    src={preset.imageDataUrl}
                    alt={preset.roomLabel}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                </div>
                <p className="px-2 py-1.5 text-[11px] font-semibold text-ink truncate">
                  + {preset.roomLabel}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Drag & Drop / Multi-File Picker */}
      {remainingSlots > 0 && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFiles(e.dataTransfer.files);
          }}
          className={`border border-dashed rounded-2xl px-4 py-4 transition-colors ${
            dragging
              ? 'border-accent bg-accent-soft/60'
              : 'border-line-strong bg-surface-subtle/70 hover:border-accent-line'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            disabled={disabled || processing}
            onChange={(e) => void handleFiles(e.target.files)}
            className="sr-only"
            id="room-photo-upload-input"
          />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-surface border border-line flex items-center justify-center shrink-0 text-accent">
                <ImagePlus className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-ink">
                  {processing
                    ? 'Optimizing photos for fast cleaner loading...'
                    : 'Drag room photos here or browse files'}
                </p>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Attach up to {remainingSlots} more photo{remainingSlots === 1 ? '' : 's'} (kitchen,
                  showers, mudroom, bedrooms). Auto-compressed before saving.
                </p>
              </div>
            </div>

            <label
              htmlFor="room-photo-upload-input"
              className={`px-3.5 py-2 text-xs font-semibold text-ink bg-surface border border-line-strong rounded-lg hover:border-accent-line transition-colors whitespace-nowrap shrink-0 text-center ${
                disabled || processing ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
              }`}
            >
              {processing ? 'Processing...' : 'Choose Photos'}
            </label>
          </div>
        </div>
      )}

      {uploadError && (
        <p className="text-xs text-[#DC2626] dark:text-red-400 bg-[#FEF2F2] dark:bg-red-950/40 border border-[#FECACA] dark:border-red-800/60 rounded-lg px-3 py-2">
          {uploadError}
        </p>
      )}

      {/* Privacy reminder when attaching photos */}
      <p className="flex items-center gap-1.5 text-[11px] text-ink-muted">
        <ShieldAlert className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
        <span>
          Privacy tip: For open job postings, avoid photos showing exterior house numbers, mail, or
          keypad codes.
        </span>
      </p>

      {/* Attached Photo Rows with Room & Focus Area Editors */}
      {photos.length > 0 && (
        <div className="bg-surface-subtle/75 border border-line rounded-2xl divide-y divide-line-soft overflow-hidden">
          {photos.map((photo, idx) => {
            const suggestions =
              FOCUS_AREA_SUGGESTIONS[photo.roomLabel] || FOCUS_AREA_SUGGESTIONS.Other;

            return (
              <div
                key={`${photo.id || 'draft'}_${idx}`}
                className="p-3.5 flex flex-col sm:flex-row gap-3.5 items-start"
              >
                <div className="relative w-full sm:w-32 aspect-[4/3] rounded-lg overflow-hidden bg-surface-muted border border-line shrink-0">
                  <SafeImage
                    src={photo.imageDataUrl}
                    alt={`${photo.roomLabel} photo ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-mono tabular-nums">
                    #{idx + 1}
                  </span>
                </div>

                <div className="flex-1 min-w-0 w-full space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <label className="text-[11px] font-medium text-ink-muted shrink-0">
                        Room:
                      </label>
                      <select
                        value={photo.roomLabel}
                        disabled={disabled}
                        onChange={(e) => handleUpdateAt(idx, { roomLabel: e.target.value })}
                        className="px-2.5 py-1 text-xs font-semibold bg-surface-solid border border-line-strong rounded-lg text-ink"
                      >
                        {ROOM_CATEGORY_OPTIONS.map((room) => (
                          <option key={room} value={room}>
                            {room}
                          </option>
                        ))}
                        {!ROOM_CATEGORY_OPTIONS.includes(
                          photo.roomLabel as (typeof ROOM_CATEGORY_OPTIONS)[number]
                        ) && <option value={photo.roomLabel}>{photo.roomLabel}</option>}
                      </select>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={disabled || idx === 0}
                        onClick={() => handleMove(idx, -1)}
                        title="Move photo earlier"
                        aria-label="Move photo up"
                        className="p-1.5 text-ink-muted hover:text-ink hover:bg-surface rounded-md disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={disabled || idx === photos.length - 1}
                        onClick={() => handleMove(idx, 1)}
                        title="Move photo later"
                        aria-label="Move photo down"
                        className="p-1.5 text-ink-muted hover:text-ink hover:bg-surface rounded-md disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => handleRemoveAt(idx)}
                        title="Remove photo"
                        aria-label="Remove photo"
                        className="p-1.5 text-[#DC2626] dark:text-red-400 hover:bg-surface rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <input
                      type="text"
                      disabled={disabled}
                      maxLength={FIELD_LIMITS.photoFocusArea}
                      value={photo.focusArea}
                      onChange={(e) => handleUpdateAt(idx, { focusArea: e.target.value })}
                      placeholder="Specific focus area (e.g. Degrease range hood, scrub shower grout...)"
                      className="w-full px-3 py-1.5 text-xs bg-surface-solid border border-line-strong rounded-lg text-ink"
                    />
                  </div>

                  {suggestions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-ink-muted">Quick tags:</span>
                      {suggestions.map((tip) => (
                        <button
                          key={tip}
                          type="button"
                          disabled={disabled}
                          onClick={() => handleApplySuggestion(idx, tip)}
                          className="px-2 py-0.5 text-[11px] font-medium text-ink-secondary bg-surface border border-line hover:border-accent-line hover:text-accent rounded-md transition-colors cursor-pointer"
                        >
                          + {tip}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
