import { useState } from 'react';
import { Home } from 'lucide-react';

interface SafeImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  /**
   * 'photo' (default) shows a soft placeholder with a house icon.
   * 'avatar' shows the person's initials on a gradient, like the landing page.
   */
  variant?: 'photo' | 'avatar';
  /** Text size for the initials when variant is 'avatar'. */
  initialsClassName?: string;
  /** Optional responsive sources, e.g. "a-800.webp 800w, a-1200.webp 1200w". */
  srcSet?: string;
  sizes?: string;
  /** Images load as they scroll into view unless this is 'eager' (use for the first screen). */
  loading?: 'lazy' | 'eager';
  fetchPriority?: 'high' | 'low' | 'auto';
  /** Intrinsic size, so the page doesn't jump when the image arrives. */
  width?: number;
  height?: number;
}

export function initialsFrom(name?: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return `${first}${last}`.toUpperCase();
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackLabel,
  variant = 'photo',
  initialsClassName = 'text-sm',
  srcSet,
  sizes,
  loading = 'lazy',
  fetchPriority,
  width,
  height,
}: SafeImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    if (variant === 'avatar') {
      return (
        <div
          className={`linx-initials-avatar flex items-center justify-center font-display font-bold text-white select-none ${initialsClassName} ${className}`}
          role="img"
          aria-label={alt}
        >
          <span aria-hidden="true">{initialsFrom(fallbackLabel || alt)}</span>
        </div>
      );
    }

    return (
      <div
        className={`flex flex-col items-center justify-center bg-surface-muted text-ink-muted ${className}`}
        role="img"
        aria-label={alt}
      >
        <Home className="w-6 h-6 opacity-60 mb-1.5" aria-hidden="true" />
        {fallbackLabel && (
          <span className="text-xs font-medium tracking-tight px-3 text-center">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      alt={alt}
      loading={loading}
      decoding="async"
      fetchPriority={fetchPriority}
      width={width}
      height={height}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
