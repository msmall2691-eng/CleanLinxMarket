import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';

export interface TownGeoPoint {
  town: string;
  lat: number;
  lng: number;
  displayName?: string;
}

const SESSION_CACHE_KEY = 'linx_gmp_town_cache_v2';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24h (strictly within 30-day Maps ToS caching limit)

interface CachedTownEntry {
  lat: number;
  lng: number;
  displayName?: string;
  savedAt: number;
}

const memoryCache: Record<string, TownGeoPoint> = {};
const inFlightRequests: Record<string, Promise<TownGeoPoint | null> | undefined> = {};
let quotaHalted = false;

function readSessionCache(): Record<string, CachedTownEntry> {
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedTownEntry>;
    const now = Date.now();
    const valid: Record<string, CachedTownEntry> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.lat === 'number' && typeof v.lng === 'number' && now - v.savedAt < CACHE_TTL_MS) {
        valid[k] = v;
        memoryCache[k] = { town: k, lat: v.lat, lng: v.lng, displayName: v.displayName };
      }
    }
    return valid;
  } catch {
    return {};
  }
}

function writeSessionCacheEntry(town: string, point: TownGeoPoint) {
  try {
    const existing = readSessionCache();
    existing[town] = {
      lat: point.lat,
      lng: point.lng,
      displayName: point.displayName,
      savedAt: Date.now(),
    };
    sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(existing));
  } catch {
    // sessionStorage unavailable
  }
}

// Hydrate session cache once on module load
readSessionCache();

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('429') ||
    msg.includes('QuotaExceeded')
  );
}

/**
 * Resolves New England city & town coordinates strictly via Google Maps Platform Places API (New)
 * (`Place.searchByText`). Uses primitive dependency keys, shared in-flight requests, and
 * error latching to guarantee zero hardcoded coordinates and zero retry loops.
 */
export function useMaineTownLocations(towns: string[]) {
  const placesLibrary = useMapsLibrary('places');
  const [locations, setLocations] = useState<Record<string, TownGeoPoint>>(() => ({
    ...memoryCache,
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const failedTownsRef = useRef<Record<string, boolean>>({});

  // Serialize to a stable primitive dependency key (Guardrail #6)
  const uniqueSortedTowns = Array.from(new Set(towns.filter(Boolean))).sort();
  const townsKey = uniqueSortedTowns.join('|');

  useEffect(() => {
    if (!placesLibrary || !townsKey || quotaHalted) return;

    const requested = townsKey.split('|').filter(Boolean);
    const missing = requested.filter(
      (town) => !memoryCache[town] && !failedTownsRef.current[town]
    );

    if (missing.length === 0) {
      setLocations({ ...memoryCache });
      return;
    }

    let cancelled = false;
    setLoading(true);

    const resolveTown = async (town: string): Promise<TownGeoPoint | null> => {
      if (memoryCache[town]) return memoryCache[town];
      if (inFlightRequests[town]) return inFlightRequests[town];

      const queryText = town.includes(',') ? `${town}, USA` : `${town}, New England, USA`;
      const promise = placesLibrary.Place.searchByText({
        textQuery: queryText,
        fields: ['location', 'displayName'],
        maxResultCount: 1,
        language: 'en-US',
        region: 'us',
      })
        .then((response) => {
          const first = response?.places?.[0];
          const loc = first?.location;
          if (!loc) {
            failedTownsRef.current[town] = true;
            return null;
          }
          const point: TownGeoPoint = {
            town,
            lat: loc.lat(),
            lng: loc.lng(),
            displayName: first.displayName || town,
          };
          memoryCache[town] = point;
          writeSessionCacheEntry(town, point);
          return point;
        })
        .catch((err: unknown) => {
          failedTownsRef.current[town] = true;
          if (isQuotaError(err)) {
            quotaHalted = true;
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          throw err;
        })
        .finally(() => {
          delete inFlightRequests[town];
        });

      inFlightRequests[town] = promise;
      return promise;
    };

    Promise.allSettled(missing.map((t) => resolveTown(t)))
      .then((results) => {
        if (cancelled) return;
        const hadQuotaErr = results.some(
          (r) => r.status === 'rejected' && isQuotaError(r.reason)
        );
        if (hadQuotaErr) {
          setError('Unable to load all town locations due to API quota limits.');
        }
        setLocations({ ...memoryCache });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [placesLibrary, townsKey]);

  return { locations, loading, error };
}

/**
 * Computes distance in miles between two resolved coordinates using Google Maps
 * Geometry spherical calculations when loaded (with standard spherical fallback).
 */
export function computeMilesBetween(
  a: { lat: number; lng: number } | undefined,
  b: { lat: number; lng: number } | undefined,
  geometryLib: google.maps.GeometryLibrary | null
): number | null {
  if (!a || !b) return null;
  if (geometryLib?.spherical) {
    const meters = geometryLib.spherical.computeDistanceBetween(a, b);
    return Math.round((meters / 1609.344) * 10) / 10;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 3958.7613;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))) * 10) / 10;
}
