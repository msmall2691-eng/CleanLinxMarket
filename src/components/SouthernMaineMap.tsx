import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Check, Lock, MapPin, ShieldCheck } from 'lucide-react';
import {
  CLEAN_TYPE_LABELS,
  type CleanerProfile,
  type Job,
} from '../types/linx';
import { formatReadableDate } from '../lib/ical';
import {
  computeMilesBetween,
  type TownGeoPoint,
} from '../hooks/useMaineTownLocations';
import { useTheme } from '../context/ThemeContext';

export const RADIUS_OPTIONS_MILES = [0, 10, 15, 25, 40] as const;

interface SouthernMaineMapProps {
  mode: 'jobs' | 'cleaners';
  jobs?: Job[];
  cleaners?: CleanerProfile[];
  townLocations: Record<string, TownGeoPoint>;
  loadingLocations?: boolean;
  originTown: string;
  radiusMiles: number; // 0 = All Southern Maine
  selectedJobId?: string | null;
  onSelectJob?: (job: Job) => void;
  onInviteCleaner?: (cleaner: CleanerProfile) => void;
  onInspectInsurance?: (cleaner: CleanerProfile) => void;
  onSelectOriginTown?: (town: string) => void;
  heightClassName?: string;
}

/**
 * Imperative google.maps.Circle overlay managed via useRef (Guardrail #6).
 */
function RadiusCircleOverlay({
  centerLat,
  centerLng,
  radiusMiles,
  accentColor,
}: {
  centerLat: number | null;
  centerLng: number | null;
  radiusMiles: number;
  accentColor: string;
}) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map || !mapsLib) return;

    if (centerLat === null || centerLng === null || radiusMiles <= 0) {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
      return;
    }

    const radiusMeters = radiusMiles * 1609.344;
    if (!circleRef.current) {
      circleRef.current = new mapsLib.Circle({
        map,
        center: { lat: centerLat, lng: centerLng },
        radius: radiusMeters,
        strokeColor: accentColor,
        strokeOpacity: 0.78,
        strokeWeight: 2,
        fillColor: accentColor,
        fillOpacity: 0.12,
        clickable: false,
      });
    } else {
      circleRef.current.setMap(map);
      circleRef.current.setCenter({ lat: centerLat, lng: centerLng });
      circleRef.current.setRadius(radiusMeters);
      circleRef.current.setOptions({ strokeColor: accentColor, fillColor: accentColor });
    }

    return () => {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
    };
  }, [map, mapsLib, centerLat, centerLng, radiusMiles, accentColor]);

  return null;
}

/**
 * Fits camera smoothly to resolved Southern Maine towns and/or active radius circle.
 */
function CameraBoundsController({
  pointsKey,
  points,
  originLat,
  originLng,
  radiusMiles,
}: {
  pointsKey: string;
  points: { lat: number; lng: number }[];
  originLat: number | null;
  originLng: number | null;
  radiusMiles: number;
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const lastFitKeyRef = useRef<string>('');

  useEffect(() => {
    if (!map || !coreLib || points.length === 0) return;
    const fitKey = `${pointsKey}|${originLat ?? ''},${originLng ?? ''}|${radiusMiles}`;
    if (lastFitKeyRef.current === fitKey) return;
    lastFitKeyRef.current = fitKey;

    if (originLat !== null && originLng !== null && radiusMiles > 0) {
      const latDelta = radiusMiles / 69;
      const lngDelta = radiusMiles / (69 * Math.cos((originLat * Math.PI) / 180));
      const bounds = new coreLib.LatLngBounds(
        { lat: originLat - latDelta, lng: originLng - lngDelta },
        { lat: originLat + latDelta, lng: originLng + lngDelta }
      );
      map.fitBounds(bounds, 48);
      return;
    }

    if (points.length === 1) {
      map.panTo(points[0]);
      map.setZoom(11);
      return;
    }

    const bounds = new coreLib.LatLngBounds();
    for (const p of points) {
      bounds.extend(p);
    }
    map.fitBounds(bounds, 56);
  }, [map, coreLib, pointsKey, originLat, originLng, radiusMiles, points]);

  return null;
}

function TownJobsPin({
  town,
  point,
  jobsInTown,
  distanceMiles,
  isSelected,
  isOpenInfo,
  onOpenInfo,
  onCloseInfo,
  onSelectJob,
}: {
  town: string;
  point: TownGeoPoint;
  jobsInTown: Job[];
  distanceMiles: number | null;
  isSelected: boolean;
  isOpenInfo: boolean;
  onOpenInfo: () => void;
  onCloseInfo: () => void;
  onSelectJob?: (job: Job) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const minPrice = Math.min(...jobsInTown.map((j) => j.postedPrice));
  const hasUrgent = jobsInTown.some((j) => j.urgency === 'rush' || j.urgency === 'same_day');

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: point.lat, lng: point.lng }}
        title={`${town} (${jobsInTown.length} open ${jobsInTown.length === 1 ? 'job' : 'jobs'})`}
        zIndex={isSelected || isOpenInfo ? 50 : 20}
        onClick={onOpenInfo}
      >
        <div
          className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium shadow-sm transition-transform cursor-pointer select-none whitespace-nowrap ${
            isSelected || isOpenInfo
              ? 'bg-[#09090B] text-white border-[#09090B] scale-105'
              : hasUrgent
                ? 'bg-[#09090B] text-white border-[#4838E6] hover:scale-105'
                : 'bg-white text-[#09090B] border-[#5B4BFF] hover:bg-[#F3F1FF]'
          }`}
        >
          <span className="font-semibold">{town}</span>
          <span className="mx-1 opacity-60">·</span>
          <span className="font-mono tabular-nums">
            ${minPrice}
            {jobsInTown.length > 1 ? ` (${jobsInTown.length})` : ''}
          </span>
        </div>
      </AdvancedMarker>

      {isOpenInfo && marker && (
        <InfoWindow anchor={marker} maxWidth={300} onCloseClick={onCloseInfo}>
          <div className="p-1 space-y-2.5 text-[#09090B]">
            <div className="flex items-baseline justify-between gap-3 border-b border-[#F4F4F5] pb-2">
              <p className="font-display text-sm font-semibold">{town}</p>
              {distanceMiles !== null && (
                <span className="font-mono tabular-nums text-[11px] text-[#71717A]">
                  {distanceMiles} mi away
                </span>
              )}
            </div>

            <div className="space-y-2 max-h-48 overflow-y-auto">
              {jobsInTown.map((job) => (
                <div
                  key={job.id}
                  className="space-y-1 pb-2 border-b last:border-b-0 last:pb-0 border-[#F4F4F5]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#09090B] truncate">
                      {job.propertyName}
                    </p>
                    <span className="font-mono tabular-nums text-xs font-semibold text-[#5B4BFF] shrink-0">
                      ${job.postedPrice}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#71717A]">
                    {CLEAN_TYPE_LABELS[job.cleanType]} · {job.beds} bd / {job.baths} ba ·{' '}
                    {formatReadableDate(job.scheduledDate)}
                  </p>
                  {onSelectJob && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectJob(job);
                        onCloseInfo();
                      }}
                      className="mt-1 px-2.5 py-1 text-[11px] font-medium text-white bg-[#09090B] rounded-md hover:bg-[#27272A] cursor-pointer"
                    >
                      Inspect &amp; Bid
                    </button>
                  )}
                </div>
              ))}
            </div>

            <p className="text-[10px] text-[#71717A] flex items-center gap-1 pt-1">
              <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
              City center shown · exact address unlocks once hired
            </p>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function TownCleanersPin({
  town,
  point,
  cleanersInTown,
  distanceMiles,
  isOpenInfo,
  onOpenInfo,
  onCloseInfo,
  onInviteCleaner,
  onInspectInsurance,
}: {
  town: string;
  point: TownGeoPoint;
  cleanersInTown: CleanerProfile[];
  distanceMiles: number | null;
  isOpenInfo: boolean;
  onOpenInfo: () => void;
  onCloseInfo: () => void;
  onInviteCleaner?: (cleaner: CleanerProfile) => void;
  onInspectInsurance?: (cleaner: CleanerProfile) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: point.lat, lng: point.lng }}
        title={`${town} (${cleanersInTown.length} solo ${cleanersInTown.length === 1 ? 'cleaner' : 'cleaners'})`}
        zIndex={isOpenInfo ? 50 : 20}
        onClick={onOpenInfo}
      >
        <div
          className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium shadow-sm transition-transform cursor-pointer select-none whitespace-nowrap ${
            isOpenInfo
              ? 'bg-[#09090B] text-white border-[#09090B] scale-105'
              : 'bg-white text-[#09090B] border-[#5B4BFF] hover:bg-[#F3F1FF]'
          }`}
        >
          <span className="font-semibold">{town}</span>
          <span className="mx-1 opacity-60">·</span>
          <span className="font-mono tabular-nums">
            {cleanersInTown.length} {cleanersInTown.length === 1 ? 'cleaner' : 'cleaners'}
          </span>
        </div>
      </AdvancedMarker>

      {isOpenInfo && marker && (
        <InfoWindow anchor={marker} maxWidth={310} onCloseClick={onCloseInfo}>
          <div className="p-1 space-y-2.5 text-[#09090B]">
            <div className="flex items-baseline justify-between gap-3 border-b border-[#F4F4F5] pb-2">
              <p className="font-display text-sm font-semibold">{town}</p>
              {distanceMiles !== null && (
                <span className="font-mono tabular-nums text-[11px] text-[#71717A]">
                  {distanceMiles} mi away
                </span>
              )}
            </div>

            <div className="space-y-2.5 max-h-52 overflow-y-auto">
              {cleanersInTown.map((c) => (
                <div
                  key={c.uid}
                  className="space-y-1 pb-2 border-b last:border-b-0 last:pb-0 border-[#F4F4F5]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#09090B]">{c.displayName}</p>
                    <span className="font-mono tabular-nums text-[11px] text-[#71717A]">
                      ${c.hourlyGuide}/hr
                    </span>
                  </div>
                  <p className="text-[11px] text-[#71717A] flex flex-wrap items-center gap-x-2">
                    <span className="inline-flex items-center gap-0.5 text-[#059669]">
                      <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                      {c.idVerified ? 'ID verified' : 'ID unverified'}
                    </span>
                    <span>·</span>
                    <span>
                      {c.backgroundCheckStatus === 'verified' ? (
                        <span className="inline-flex items-center gap-0.5 text-[#059669]">
                          <Check className="w-3 h-3" aria-hidden="true" />
                          BG check
                        </span>
                      ) : (
                        'No BG check run'
                      )}
                    </span>
                    {c.insuranceStatus === 'verified' && (
                      <>
                        <span>·</span>
                        {onInspectInsurance ? (
                          <button
                            type="button"
                            onClick={() => {
                              onInspectInsurance(c);
                              onCloseInfo();
                            }}
                            className="inline-flex items-center gap-0.5 text-blue-700 hover:text-blue-900 font-medium cursor-pointer underline decoration-dotted"
                            title="Inspect verified Certificate of Insurance & Bonding"
                          >
                            <ShieldCheck className="w-3 h-3 text-blue-600" aria-hidden="true" />
                            Insured &amp; Bonded
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-blue-700 font-medium">
                            <ShieldCheck className="w-3 h-3 text-blue-600" aria-hidden="true" />
                            Insured &amp; Bonded
                          </span>
                        )}
                      </>
                    )}
                  </p>
                  {onInviteCleaner && (
                    <button
                      type="button"
                      onClick={() => {
                        onInviteCleaner(c);
                        onCloseInfo();
                      }}
                      className="mt-1 px-2.5 py-1 text-[11px] font-medium text-white bg-[#09090B] rounded-md hover:bg-[#27272A] cursor-pointer"
                    >
                      Invite Directly
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function OriginBasePin({
  originTown,
  point,
  radiusMiles,
}: {
  originTown: string;
  point: TownGeoPoint;
  radiusMiles: number;
}) {
  return (
    <AdvancedMarker
      position={{ lat: point.lat, lng: point.lng }}
      title={`Base: ${originTown}${radiusMiles > 0 ? ` (${radiusMiles} mi radius)` : ''}`}
      zIndex={15}
    >
      <div className="w-4 h-4 rounded-full bg-[#09090B] border-2 border-white shadow-md" />
    </AdvancedMarker>
  );
}

export function SouthernMaineMap({
  mode,
  jobs = [],
  cleaners = [],
  townLocations,
  loadingLocations = false,
  originTown,
  radiusMiles,
  selectedJobId,
  onSelectJob,
  onInviteCleaner,
  onInspectInsurance,
  onSelectOriginTown,
  heightClassName = 'h-[480px]',
}: SouthernMaineMapProps) {
  const geometryLib = useMapsLibrary('geometry');
  const [openTown, setOpenTown] = useState<string | null>(null);

  const originPoint = originTown && originTown !== 'All' ? townLocations[originTown] : undefined;

  // Group items by town using plain objects (never `new Map()` since Map is aliased)
  const jobsByTown = useMemo(() => {
    const grouped: Record<string, Job[]> = {};
    for (const j of jobs) {
      if (!grouped[j.town]) grouped[j.town] = [];
      grouped[j.town].push(j);
    }
    return grouped;
  }, [jobs]);

  const cleanersByTown = useMemo(() => {
    const grouped: Record<string, CleanerProfile[]> = {};
    for (const c of cleaners) {
      if (!grouped[c.homeTown]) grouped[c.homeTown] = [];
      grouped[c.homeTown].push(c);
    }
    return grouped;
  }, [cleaners]);

  const activeTownNames = useMemo(() => {
    return mode === 'jobs' ? Object.keys(jobsByTown) : Object.keys(cleanersByTown);
  }, [mode, jobsByTown, cleanersByTown]);

  const resolvedPoints = useMemo(() => {
    const pts: { lat: number; lng: number }[] = [];
    if (originPoint) pts.push({ lat: originPoint.lat, lng: originPoint.lng });
    for (const t of activeTownNames) {
      const p = townLocations[t];
      if (p) pts.push({ lat: p.lat, lng: p.lng });
    }
    return pts;
  }, [originPoint, activeTownNames, townLocations]);

  const pointsKey = useMemo(
    () => resolvedPoints.map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`).join(';'),
    [resolvedPoints]
  );

  // Initial viewport center derived strictly from resolved Google Places coordinates when ready
  const initialCenter =
    resolvedPoints[0] || townLocations['Portland, ME'] || townLocations['Boston, MA'];
  const { activeAccentHex } = useTheme();
  const apiKeyPresent = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);

  if (!apiKeyPresent) {
    return (
      <div
        className={`${heightClassName} glass-panel rounded-3xl flex items-center justify-center p-6 text-center`}
      >
        <div className="space-y-2 max-w-sm">
          <MapPin className="w-6 h-6 text-ink-muted mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-ink">Google Maps key not configured</p>
          <p className="text-xs text-ink-muted">
            Enable Google Maps Platform to browse New England cities and cleaner distance radius
            overlays interactively.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="glass-panel rounded-3xl overflow-hidden flex flex-col">
      {/* Map Viewport with explicit CSS height (CF2) */}
      <div className={`relative w-full ${heightClassName} bg-surface-muted`}>
        {initialCenter ? (
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={initialCenter}
            defaultZoom={10}
            gestureHandling="greedy"
            streetViewControl={false}
            mapTypeControl={false}
            fullscreenControl={true}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            className="w-full h-full"
          >
            <CameraBoundsController
              pointsKey={pointsKey}
              points={resolvedPoints}
              originLat={originPoint ? originPoint.lat : null}
              originLng={originPoint ? originPoint.lng : null}
              radiusMiles={radiusMiles}
            />

            <RadiusCircleOverlay
              centerLat={originPoint ? originPoint.lat : null}
              centerLng={originPoint ? originPoint.lng : null}
              radiusMiles={radiusMiles}
              accentColor={activeAccentHex}
            />

            {originPoint && radiusMiles > 0 && (
              <OriginBasePin
                originTown={originTown}
                point={originPoint}
                radiusMiles={radiusMiles}
              />
            )}

            {mode === 'jobs' &&
              activeTownNames.map((town) => {
                const pt = townLocations[town];
                if (!pt) return null;
                const jobsInTown = jobsByTown[town] || [];
                const dist = computeMilesBetween(originPoint, pt, geometryLib);
                const isSelected = Boolean(
                  selectedJobId && jobsInTown.some((j) => j.id === selectedJobId)
                );
                return (
                  <TownJobsPin
                    key={town}
                    town={town}
                    point={pt}
                    jobsInTown={jobsInTown}
                    distanceMiles={dist}
                    isSelected={isSelected}
                    isOpenInfo={openTown === town}
                    onOpenInfo={() => setOpenTown(town)}
                    onCloseInfo={() => setOpenTown(null)}
                    onSelectJob={onSelectJob}
                  />
                );
              })}

            {mode === 'cleaners' &&
              activeTownNames.map((town) => {
                const pt = townLocations[town];
                if (!pt) return null;
                const cleanersInTown = cleanersByTown[town] || [];
                const dist = computeMilesBetween(originPoint, pt, geometryLib);
                return (
                  <TownCleanersPin
                    key={town}
                    town={town}
                    point={pt}
                    cleanersInTown={cleanersInTown}
                    distanceMiles={dist}
                    isOpenInfo={openTown === town}
                    onOpenInfo={() => setOpenTown(town)}
                    onCloseInfo={() => setOpenTown(null)}
                    onInviteCleaner={onInviteCleaner}
                    onInspectInsurance={onInspectInsurance}
                  />
                );
              })}
          </GoogleMap>
        ) : (
          <div className="w-full h-full flex items-center justify-center p-6 text-center">
            <p className="text-xs text-ink-muted">
              {loadingLocations
                ? 'Loading New England city locations via Google Maps...'
                : 'Select a city to center the map.'}
            </p>
          </div>
        )}
      </div>

      {/* Clean Map Context Footer */}
      <div className="px-4 py-3 bg-glass backdrop-blur-md border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1 font-medium text-ink">
            <Lock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            {mode === 'jobs'
              ? 'City-level locations only — street addresses stay hidden until hired'
              : 'Cleaner home cities shown — personal contact details stay private'}
          </span>
          {originPoint && radiusMiles > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-accent font-medium">
                Within {radiusMiles} mi of {originTown}
              </span>
            </>
          )}
        </div>

        {onSelectOriginTown && activeTownNames.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <span>Center on:</span>
            {activeTownNames.slice(0, 4).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  onSelectOriginTown(t);
                  setOpenTown(t);
                }}
                className="text-accent hover:underline font-medium whitespace-nowrap cursor-pointer"
              >
                {t}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
