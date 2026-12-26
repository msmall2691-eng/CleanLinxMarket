import { useEffect, useState } from 'react';

/**
 * Backup house picture from Google Street View, for a cleaner who has claimed
 * a job whose host added no photos.
 *
 * Cost: the metadata check is free and runs first, so a paid image is only
 * requested when Street View actually has a picture of that address. Google's
 * terms do not allow storing these images, so nothing is cached in LINX.
 * The Maps key needs the "Street View Static API" turned on in Google Cloud;
 * without it the check fails quietly and nothing is shown.
 */
const META_URL = 'https://maps.googleapis.com/maps/api/streetview/metadata';
const IMAGE_URL = 'https://maps.googleapis.com/maps/api/streetview';

// One metadata answer per address per visit.
const metaCache = new Map<string, boolean>();

export function StreetViewPreview({ address }: { address: string }) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const location = address.trim();
  const [available, setAvailable] = useState<boolean | null>(() =>
    metaCache.has(location) ? (metaCache.get(location) ?? false) : null
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!apiKey || !location) {
      setAvailable(false);
      return;
    }
    if (metaCache.has(location)) {
      setAvailable(metaCache.get(location) ?? false);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({ location, key: apiKey, source: 'outdoor' });
    fetch(`${META_URL}?${params.toString()}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { status?: string } | null) => {
        const ok = data?.status === 'OK';
        metaCache.set(location, ok);
        setAvailable(ok);
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setAvailable(false);
      });
    return () => controller.abort();
  }, [apiKey, location]);

  if (!available || failed) return null;

  const params = new URLSearchParams({
    size: '640x320',
    location,
    key: apiKey,
    source: 'outdoor',
    fov: '80',
  });

  return (
    <figure className="space-y-1.5">
      <img
        src={`${IMAGE_URL}?${params.toString()}`}
        alt={`Street view of ${location}`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="w-full aspect-[2/1] object-cover rounded-2xl border border-line-soft bg-surface-muted"
      />
      <figcaption className="text-caption text-ink-muted">Street View from Google. It may not be current.</figcaption>
    </figure>
  );
}
