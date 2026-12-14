import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  Image as ImageIcon,
  Maximize2,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { ROOM_CATEGORY_OPTIONS, type JobPhoto, type RoomCategory } from '../types/linx';
import { SafeImage } from './SafeImage';

export interface PropertyPhotoGalleryViewerProps {
  photos: JobPhoto[];
  propertyName?: string;
  town?: string;
  interactive?: boolean;
  onAddPhoto?: () => void;
  onDeletePhoto?: (photoId: string) => void;
}

export function PropertyPhotoGalleryViewer({
  photos = [],
  propertyName = 'Property',
  town = '',
  interactive = false,
  onAddPhoto,
  onDeletePhoto,
}: PropertyPhotoGalleryViewerProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [activeLightboxIndex, setActiveLightboxIndex] = useState<number | null>(null);

  // Available room categories present in the current photo set
  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const p of photos) {
      if (p.roomLabel) set.add(p.roomLabel);
    }
    return ['All', ...Array.from(set)];
  }, [photos]);

  const filteredPhotos = useMemo(() => {
    if (selectedCategory === 'All') return photos;
    return photos.filter((p) => p.roomLabel === selectedCategory);
  }, [photos, selectedCategory]);

  const activePhoto =
    activeLightboxIndex !== null && filteredPhotos[activeLightboxIndex]
      ? filteredPhotos[activeLightboxIndex]
      : null;

  const handlePrevPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (activeLightboxIndex === null || filteredPhotos.length === 0) return;
    setActiveLightboxIndex((prev) =>
      prev === null ? 0 : (prev - 1 + filteredPhotos.length) % filteredPhotos.length
    );
  };

  const handleNextPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (activeLightboxIndex === null || filteredPhotos.length === 0) return;
    setActiveLightboxIndex((prev) => (prev === null ? 0 : (prev + 1) % filteredPhotos.length));
  };

  if (photos.length === 0) {
    return (
      <div className="glass-panel rounded-3xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-accent-soft text-accent flex items-center justify-center mx-auto">
          <ImageIcon className="w-6 h-6" aria-hidden="true" />
        </div>
        <p className="text-sm font-semibold text-ink">No property photos uploaded yet</p>
        <p className="text-xs text-ink-muted max-w-sm mx-auto">
          Hosts can attach room photos, pantry locations, and keypad instructions for cleaners to review before arriving.
        </p>
        {interactive && onAddPhoto && (
          <button
            type="button"
            onClick={onAddPhoto}
            className="mt-2 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover cursor-pointer"
          >
            Upload Room Photos
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Room Category Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold text-ink flex items-center gap-2">
            <span>Property Photo Gallery</span>
            <span className="text-xs font-mono font-medium text-ink-muted px-2 py-0.5 rounded-full bg-surface-muted">
              {photos.length} {photos.length === 1 ? 'photo' : 'photos'}
            </span>
          </h3>
          <p className="text-xs text-ink-muted">
            Inspect room tags, fragile item notices, and focus areas before arrival.
          </p>
        </div>

        {interactive && onAddPhoto && (
          <button
            type="button"
            onClick={onAddPhoto}
            className="self-start sm:self-auto px-3.5 py-1.5 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover cursor-pointer whitespace-nowrap"
          >
            + Add / Edit Photos
          </button>
        )}
      </div>

      {/* Room Category Filter Pills */}
      {availableCategories.length > 2 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {availableCategories.map((cat) => {
            const count =
              cat === 'All'
                ? photos.length
                : photos.filter((p) => p.roomLabel === cat).length;
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-full border transition-all whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-accent text-white border-accent shadow-xs'
                    : 'bg-surface-solid text-ink-secondary border-line hover:border-line-strong hover:text-ink'
                }`}
              >
                <Tag className={`w-3 h-3 ${active ? 'text-white' : 'text-accent'}`} aria-hidden="true" />
                <span>{cat}</span>
                <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${active ? 'bg-white/20 text-white' : 'bg-surface-muted text-ink-muted'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Masonry / Grid View */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredPhotos.map((photo, idx) => (
          <div
            key={photo.id || idx}
            onClick={() => setActiveLightboxIndex(idx)}
            className="group relative glass-panel rounded-2xl overflow-hidden border border-line hover:border-accent-line transition-all duration-200 cursor-pointer flex flex-col"
          >
            {/* Image Container with Aspect Ratio */}
            <div className="relative aspect-[4/3] w-full bg-surface-muted overflow-hidden">
              <SafeImage
                src={photo.imageDataUrl}
                alt={photo.roomLabel || 'Property room'}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-3">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-white bg-black/50 backdrop-blur-md px-2.5 py-1 rounded-full">
                  <Maximize2 className="w-3 h-3" aria-hidden="true" />
                  <span>Click to Inspect</span>
                </span>
              </div>

              {/* Room Tag Badge */}
              <div className="absolute top-2.5 left-2.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-white bg-black/60 backdrop-blur-md px-2.5 py-1 rounded-full shadow-sm">
                  <Tag className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  <span>{photo.roomLabel || 'Room'}</span>
                </span>
              </div>

              {interactive && onDeletePhoto && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeletePhoto(photo.id);
                  }}
                  className="absolute top-2.5 right-2.5 p-1.5 bg-black/60 backdrop-blur-md hover:bg-red-600 text-white rounded-full transition-colors"
                  title="Delete photo"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Focus Area Notes Footer */}
            {photo.focusArea && (
              <div className="p-3 bg-surface-subtle/80 border-t border-line flex-1 flex items-center">
                <p className="text-xs text-ink line-clamp-2 leading-relaxed">
                  <span className="font-semibold text-accent mr-1">Focus:</span>
                  {photo.focusArea}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Full-Screen Lightbox Modal */}
      {activePhoto && activeLightboxIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Property Photo Lightbox"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xl flex items-center justify-center p-4 sm:p-8"
          onClick={() => setActiveLightboxIndex(null)}
        >
          <div
            className="relative w-full max-w-4xl bg-surface-solid rounded-3xl overflow-hidden border border-line shadow-2xl flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Lightbox Top Toolbar */}
            <div className="px-5 py-4 border-b border-line flex items-center justify-between bg-surface-subtle">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-accent px-3 py-1 rounded-full">
                  <Tag className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{activePhoto.roomLabel || 'Room'}</span>
                </span>
                <span className="text-xs text-ink-muted font-mono">
                  Photo {activeLightboxIndex + 1} of {filteredPhotos.length}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setActiveLightboxIndex(null)}
                className="p-2 text-ink-muted hover:text-ink rounded-full hover:bg-surface-muted transition-colors cursor-pointer"
                aria-label="Close photo viewer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {/* Lightbox Image Preview */}
            <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden min-h-[360px] sm:min-h-[480px]">
              <SafeImage
                src={activePhoto.imageDataUrl}
                alt={activePhoto.roomLabel || 'Property room detail'}
                className="max-h-[60vh] max-w-full object-contain select-none"
              />

              {/* Navigation Arrows */}
              {filteredPhotos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={handlePrevPhoto}
                    className="absolute left-3 p-2.5 bg-black/60 hover:bg-black/80 text-white rounded-full backdrop-blur-md transition-colors cursor-pointer"
                    aria-label="Previous photo"
                  >
                    <ChevronLeft className="w-5 h-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextPhoto}
                    className="absolute right-3 p-2.5 bg-black/60 hover:bg-black/80 text-white rounded-full backdrop-blur-md transition-colors cursor-pointer"
                    aria-label="Next photo"
                  >
                    <ChevronRight className="w-5 h-5" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>

            {/* Lightbox Footer Details */}
            <div className="p-5 bg-surface-solid border-t border-line space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-ink">
                  {propertyName} {town ? `· ${town}` : ''}
                </p>
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Cleaner Arrival Reference Verified</span>
                </span>
              </div>

              {activePhoto.focusArea ? (
                <p className="text-xs text-ink-secondary leading-relaxed bg-surface-subtle p-3 rounded-xl border border-line">
                  <span className="font-semibold text-accent mr-1">Cleaning Focus &amp; Instructions:</span>
                  {activePhoto.focusArea}
                </p>
              ) : (
                <p className="text-xs text-ink-muted">
                  No special cleaning focus notes specified for this room. Follow standard checklist.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
