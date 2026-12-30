import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  ArrowUpDown,
  BadgeCheck,
  CalendarDays,
  ChevronDown,
  Heart,
  Lock,
  Map as MapIcon,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { ASSETS, EDITORIAL_MEDIA } from '../../data/assets';
import { CLEAN_TYPE_LABELS, FIELD_LIMITS, type CleanType } from '../../types/linx';
import { formatReadableDate } from '../../lib/ical';
import { CommittedTownInput } from '../TownInput';
import { AreaMap, pinsFor, shortTown } from '../AreaMap';
import { AnimatedCounter } from './AnimatedCounter';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import type { WorkspaceLaunchAction, WorkspacePersona } from '../WorkspaceShell';

export type ExploreRole = 'customer' | 'str_host' | 'cleaner';
type ServiceFilter = '' | 'standard' | 'deep' | 'turnover' | 'move_out';
type TimingFilter = '' | 'this_week' | 'next_7' | 'same_day' | 'recurring';
type SortOption = 'recommended' | 'nearest' | 'price_low' | 'price_high' | 'experience';

interface NearbyJobApi {
  town: string;
  date: string;
  timeWindow: string;
  cleanType: string;
  payUsd: number;
  distanceMiles: number;
  eastMiles: number;
  northMiles: number;
}

interface NearbyCleanerApi {
  initials: string;
  town: string;
  cleans: number;
  distanceMiles: number;
  eastMiles: number;
  northMiles: number;
}

interface NearbyResponse {
  town: string;
  known: boolean;
  radiusMiles: number;
  items: Array<NearbyJobApi | NearbyCleanerApi>;
  unavailable?: boolean;
}

interface CleanerListing {
  id: string;
  name: string;
  initials: string;
  town: string;
  distanceMiles: number;
  eastMiles: number;
  northMiles: number;
  rateUsd: number | null;
  cleans: number;
  instantBook: boolean;
  services: CleanType[];
  bio: string;
  availabilityNote: string;
  coverPhoto: string;
  portraitPhoto: string | null;
  isSample: boolean;
}

interface JobListing {
  id: string;
  title: string;
  town: string;
  distanceMiles: number;
  eastMiles: number;
  northMiles: number;
  cleanType: CleanType;
  dateLabel: string;
  timeWindow: string;
  hours: number;
  payUsd: number;
  propertySize: string;
  notes: string;
  coverPhoto: string;
  isSample: boolean;
}

const TOWN_COORDS: Record<string, { lat: number; lng: number }> = {
  'Portland, ME': { lat: 43.6591, lng: -70.2568 },
  'South Portland, ME': { lat: 43.6415, lng: -70.2409 },
  'Cape Elizabeth, ME': { lat: 43.5637, lng: -70.2001 },
  'Scarborough, ME': { lat: 43.578, lng: -70.322 },
  'Saco, ME': { lat: 43.5009, lng: -70.4428 },
  'Old Orchard Beach, ME': { lat: 43.5179, lng: -70.3773 },
  'Biddeford, ME': { lat: 43.4926, lng: -70.4534 },
  'Kennebunk, ME': { lat: 43.3842, lng: -70.5448 },
  'Freeport, ME': { lat: 43.857, lng: -70.1031 },
  'Yarmouth, ME': { lat: 43.8006, lng: -70.1867 },
  'Portsmouth, NH': { lat: 43.0718, lng: -70.7626 },
};

const POPULAR_TOWNS = Object.keys(TOWN_COORDS);

function distanceBetweenTowns(a: string, b: string): { miles: number; east: number; north: number } {
  const ca = TOWN_COORDS[a] ?? TOWN_COORDS['Portland, ME'];
  const cb = TOWN_COORDS[b] ?? TOWN_COORDS['Portland, ME'];
  const north = (cb.lat - ca.lat) * 69;
  const east = (cb.lng - ca.lng) * 69 * Math.cos((ca.lat * Math.PI) / 180);
  const miles = Math.max(1, Math.round(Math.hypot(east, north)));
  return { miles, east: Math.round(east * 10) / 10, north: Math.round(north * 10) / 10 };
}

const SERVICE_OPTIONS: ReadonlyArray<{ value: ServiceFilter; label: string }> = [
  { value: '', label: 'All services' },
  { value: 'standard', label: 'Standard Home Clean' },
  { value: 'deep', label: 'Deep Clean' },
  { value: 'turnover', label: 'Airbnb / STR Turnover' },
  { value: 'move_out', label: 'Move-In / Move-Out' },
];

const TIMING_OPTIONS: ReadonlyArray<{ value: TimingFilter; label: string }> = [
  { value: '', label: 'Any date' },
  { value: 'this_week', label: 'This week' },
  { value: 'next_7', label: 'Next 7 days' },
  { value: 'same_day', label: 'Same-day turnover' },
  { value: 'recurring', label: 'Recurring weekly' },
];

const HERO_ROLE_META: Record<
  ExploreRole,
  {
    tabLabel: string;
    headline: string;
    subtitleLead: string;
    subtitleLinkLabel: string;
    subtitleTail: string;
    persona: WorkspacePersona;
    launchAction?: WorkspaceLaunchAction;
    kpis: ReadonlyArray<{ value: number; prefix?: string; suffix?: string; label: string }>;
  }
> = {
  customer: {
    tabLabel: 'Find a cleaner',
    headline: 'Find a cleaner',
    subtitleLead: 'Book ID-verified cleaners directly, or',
    subtitleLinkLabel: 'post a job',
    subtitleTail: 'to compare local bids.',
    persona: 'residential',
    launchAction: 'post_job',
    kpis: [
      { value: FIELD_LIMITS.residentialPerJobFee, prefix: '$', label: 'Flat booking fee' },
      { value: FIELD_LIMITS.residentialHomePassMonthly, prefix: '$', label: 'Home Pass / mo' },
      { value: 100, suffix: '%', label: 'ID-verified pros' },
    ],
  },
  str_host: {
    tabLabel: 'Rental hosts',
    headline: 'Turn rentals on time',
    subtitleLead: 'Sync Airbnb & VRBO checkouts automatically, or',
    subtitleLinkLabel: 'get a turnover quote',
    subtitleTail: 'with backup cleaners ready.',
    persona: 'str_host',
    launchAction: 'ical_sync',
    kpis: [
      { value: FIELD_LIMITS.strMonthlyFeePerProperty, prefix: '$', label: 'Per property / mo' },
      { value: 0, prefix: '$', label: 'Booking fees' },
      { value: 2, suffix: ' days', label: 'Typical payout' },
    ],
  },
  cleaner: {
    tabLabel: 'Find jobs',
    headline: 'Find a job',
    subtitleLead: 'Browse local cleanings with upfront take-home pay, or',
    subtitleLinkLabel: 'estimate your earnings',
    subtitleTail: 'before claiming.',
    persona: 'cleaner',
    kpis: [
      { value: 100 - FIELD_LIMITS.flatCleanerFeePct, suffix: '%', label: 'Cleaner keep rate' },
      { value: 100, suffix: '%', label: 'Tips kept' },
      { value: 0, prefix: '$', label: 'Lead fees' },
    ],
  },
};

const SAMPLE_CLEANERS: ReadonlyArray<
  Omit<CleanerListing, 'distanceMiles' | 'eastMiles' | 'northMiles' | 'isSample'>
> = [
  {
    id: 'sample-maren',
    name: 'Maren L.',
    initials: 'ML',
    town: 'Portland, ME',
    rateUsd: 46,
    cleans: 68,
    instantBook: true,
    services: ['turnover', 'standard', 'deep'],
    bio: 'Detail-focused coastal home and Airbnb turnover specialist. Brings fragrance-free supplies, photographs every finished room, and notes running-low guest supplies.',
    availabilityNote: 'Mon–Sat · 8 AM to 5 PM ET',
    coverPhoto: EDITORIAL_MEDIA.heroCoastalLuxury,
    portraitPhoto: ASSETS.marenPortrait,
  },
  {
    id: 'sample-claire',
    name: 'Claire R.',
    initials: 'CR',
    town: 'South Portland, ME',
    rateUsd: 42,
    cleans: 54,
    instantBook: true,
    services: ['standard', 'deep', 'move_out'],
    bio: 'Recurring weekly and biweekly home care across Greater Portland. Reliable arrival windows, natural surface cleaners, and careful kitchen and bath detailing.',
    availabilityNote: 'Mon–Fri · 8:30 AM to 4:30 PM ET',
    coverPhoto: ASSETS.roomKitchen,
    portraitPhoto: ASSETS.clairePortrait,
  },
  {
    id: 'sample-devon',
    name: 'Devon K.',
    initials: 'DK',
    town: 'Saco, ME',
    rateUsd: 48,
    cleans: 81,
    instantBook: true,
    services: ['turnover', 'deep', 'move_out'],
    bio: 'Same-day rental flip specialist covering Saco, Old Orchard Beach, and Kennebunkport. Experienced with crisp hotel bed staging, laundry resets, and checklist proofs.',
    availabilityNote: 'Tue–Sun · 9 AM to 5:30 PM ET',
    coverPhoto: EDITORIAL_MEDIA.editorialBedroom,
    portraitPhoto: ASSETS.devonPortrait,
  },
  {
    id: 'sample-sofia',
    name: 'Sofia M.',
    initials: 'SM',
    town: 'Cape Elizabeth, ME',
    rateUsd: 52,
    cleans: 47,
    instantBook: false,
    services: ['deep', 'standard', 'turnover'],
    bio: 'Thorough deep cleans, post-renovation resets, and seasonal opening prep for coastal residences. Skilled with natural stone, honed marble, and brass fixtures.',
    availabilityNote: 'Mon–Fri · 9 AM to 5 PM ET',
    coverPhoto: EDITORIAL_MEDIA.editorialBath,
    portraitPhoto: ASSETS.sofiaPortrait,
  },
  {
    id: 'sample-marcus',
    name: 'Marcus T.',
    initials: 'MT',
    town: 'Scarborough, ME',
    rateUsd: 44,
    cleans: 39,
    instantBook: true,
    services: ['standard', 'move_out', 'turnover'],
    bio: 'Steady, punctual home cleaner serving Scarborough and Pine Point. Ideal for move-out handovers, pet-friendly households, and consistent recurring upkeep.',
    availabilityNote: 'Mon–Sat · 8 AM to 4 PM ET',
    coverPhoto: ASSETS.roomLiving,
    portraitPhoto: ASSETS.marcusPortrait,
  },
  {
    id: 'sample-hannah',
    name: 'Hannah B.',
    initials: 'HB',
    town: 'Kennebunk, ME',
    rateUsd: 45,
    cleans: 62,
    instantBook: true,
    services: ['turnover', 'standard', 'deep'],
    bio: 'Trusted Southern Maine short-term rental and family home specialist. Known for spotless glass showers, fast same-day turnovers, and clear host communication.',
    availabilityNote: 'Wed–Sun · 9 AM to 5 PM ET',
    coverPhoto: ASSETS.heroCottage,
    portraitPhoto: ASSETS.hannahPortrait,
  },
];

const SAMPLE_JOBS: ReadonlyArray<
  Omit<JobListing, 'distanceMiles' | 'eastMiles' | 'northMiles' | 'isSample'>
> = [
  {
    id: 'sample-job-1',
    title: 'Coastal 3BR checkout turnover',
    town: 'Kennebunk, ME',
    cleanType: 'turnover',
    dateLabel: 'This Friday',
    timeWindow: '11:00 AM – 3:00 PM',
    hours: 3.5,
    payUsd: 168,
    propertySize: '3 beds · 2 baths · 1,650 sq ft',
    notes: 'Linen reset on 3 beds, kitchen wipe-down, bathroom sanitizing, and photo proof before 4 PM guest check-in. Backup cleaner queue enabled.',
    coverPhoto: EDITORIAL_MEDIA.editorialBedroom,
  },
  {
    id: 'sample-job-2',
    title: 'Biweekly sunlit home upkeep',
    town: 'Portland, ME',
    cleanType: 'standard',
    dateLabel: 'Next Tuesday',
    timeWindow: '9:30 AM – 12:30 PM',
    hours: 3,
    payUsd: 126,
    propertySize: '2 beds · 2 baths · 1,280 sq ft',
    notes: 'Kitchen counters, bathrooms, hardwood floors, and light dusting. Fragrance-free supplies preferred. Recurring client opportunity.',
    coverPhoto: ASSETS.roomKitchen,
  },
  {
    id: 'sample-job-3',
    title: 'Cottage deep clean & seasonal reset',
    town: 'Cape Elizabeth, ME',
    cleanType: 'deep',
    dateLabel: 'Next Thursday',
    timeWindow: '10:00 AM – 2:30 PM',
    hours: 4.5,
    payUsd: 215,
    propertySize: '3 beds · 2.5 baths · 1,950 sq ft',
    notes: 'Includes baseboards, window sills, cabinet fronts, and limestone shower descaling. Supplies on site or bring preferred kit.',
    coverPhoto: EDITORIAL_MEDIA.editorialBath,
  },
  {
    id: 'sample-job-4',
    title: 'Same-day beach loft flip',
    town: 'Old Orchard Beach, ME',
    cleanType: 'turnover',
    dateLabel: 'This Saturday',
    timeWindow: '11:00 AM – 2:00 PM',
    hours: 3,
    payUsd: 148,
    propertySize: '2 beds · 1 bath · 980 sq ft',
    notes: 'Synced from Airbnb checkout. Strip & remake two queen beds, vacuum sand from entry rug, restock coffee and bath amenities.',
    coverPhoto: ASSETS.roomLiving,
  },
  {
    id: 'sample-job-5',
    title: 'Empty-home move-out handover',
    town: 'Scarborough, ME',
    cleanType: 'move_out',
    dateLabel: 'Next Monday',
    timeWindow: '9:00 AM – 2:00 PM',
    hours: 5,
    payUsd: 245,
    propertySize: '4 beds · 2.5 baths · 2,200 sq ft',
    notes: 'Home will be completely empty. Inside fridge/oven, closet shelves, trim, baths, and all floors before closing walkthrough.',
    coverPhoto: ASSETS.heroCottage,
  },
  {
    id: 'sample-job-6',
    title: 'Harbor duplex turnover',
    town: 'Saco, ME',
    cleanType: 'turnover',
    dateLabel: 'Next Sunday',
    timeWindow: '10:30 AM – 1:30 PM',
    hours: 3,
    payUsd: 142,
    propertySize: '2 beds · 1.5 baths · 1,150 sq ft',
    notes: 'Standard guest turnover with room proof checklist and running-low supply check. Keyless door code unlocks automatically upon hire.',
    coverPhoto: ASSETS.roomBathroom,
  },
];

const FALLBACK_COVERS = [
  EDITORIAL_MEDIA.heroCoastalLuxury,
  ASSETS.roomKitchen,
  EDITORIAL_MEDIA.editorialBedroom,
  EDITORIAL_MEDIA.editorialBath,
  ASSETS.roomLiving,
  ASSETS.heroCottage,
];

const SAVED_STORAGE_KEY = 'linx.savedExploreIds.v1';

function readSavedIds(): string[] {
  try {
    const raw = window.localStorage.getItem(SAVED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function storeSavedIds(ids: string[]) {
  try {
    window.localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // private browsing fallback
  }
}

function ResilientPhoto({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex items-center justify-center bg-gradient-to-br from-accent-soft via-surface-subtle to-surface-muted text-ink-muted ${className ?? ''}`}
      >
        <Sparkles className="w-6 h-6 text-accent/60" aria-hidden="true" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

interface MarketplaceExploreProps {
  role: ExploreRole;
  onRoleChange: (next: ExploreRole) => void;
  isSignedIn: boolean;
  onOpenQuote: (persona: WorkspacePersona, town?: string) => void;
  onStartWorkspace: (persona: WorkspacePersona, action?: WorkspaceLaunchAction) => void;
}

export function MarketplaceExplore({
  role,
  onRoleChange,
  isSignedIn,
  onOpenQuote,
  onStartWorkspace,
}: MarketplaceExploreProps) {
  const prefersReduced = useReducedMotion();
  const resultsRef = useRef<HTMLDivElement>(null);

  // Search bar state
  const [town, setTown] = useState<string>('Portland, ME');
  const [customTownMode, setCustomTownMode] = useState(false);
  const [service, setService] = useState<ServiceFilter>('');
  const [timing, setTiming] = useState<TimingFilter>('');

  // Toolbar & filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('recommended');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [radiusMiles, setRadiusMiles] = useState<number>(25);
  const [instantOnly, setInstantOnly] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [maxRateUsd, setMaxRateUsd] = useState<number>(0);

  // Saved items + toast
  const [savedIds, setSavedIds] = useState<string[]>(() => readSavedIds());
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Live API state
  const [liveResponse, setLiveResponse] = useState<NearbyResponse | null>(null);
  const [loadingLive, setLoadingLive] = useState(false);

  // Detail modal state
  const [selectedCleaner, setSelectedCleaner] = useState<CleanerListing | null>(null);
  const [selectedJob, setSelectedJob] = useState<JobListing | null>(null);

  const isCleanerView = role === 'cleaner';
  const apiKind = isCleanerView ? 'jobs' : 'cleaners';
  const activeHero = HERO_ROLE_META[role];

  // Auto-select turnover service filter subtly if user clicks "Rental hosts" without an active filter
  const handleRoleSwitch = (next: ExploreRole) => {
    onRoleChange(next);
    if (next === 'str_host' && service === '') {
      setService('turnover');
    } else if (next === 'customer' && service === 'turnover') {
      setService('');
    }
  };

  // Query live /api/public/nearby whenever town or perspective changes
  useEffect(() => {
    if (!town) {
      setLiveResponse(null);
      return;
    }
    const ctrl = new AbortController();
    setLoadingLive(true);
    fetch(`/api/public/nearby?kind=${apiKind}&town=${encodeURIComponent(town)}`, {
      signal: ctrl.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: NearbyResponse | null) => {
        if (!ctrl.signal.aborted) setLiveResponse(json);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setLiveResponse(null);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingLive(false);
      });
    return () => ctrl.abort();
  }, [town, apiKind]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2400);
  };

  const toggleSave = (id: string, label: string) => {
    setSavedIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((item) => item !== id) : [...prev, id];
      storeSavedIds(next);
      showToast(exists ? `Removed ${label} from saved` : `Saved ${label}`);
      return next;
    });
  };

  // Build normalized cleaner listings (live DB items first, sample preview fallback when empty)
  const { cleanerListings, isUsingSampleCleaners } = useMemo(() => {
    const liveItems =
      !isCleanerView && liveResponse && !liveResponse.unavailable && liveResponse.items.length > 0
        ? (liveResponse.items as NearbyCleanerApi[])
        : [];

    if (liveItems.length > 0) {
      const mapped: CleanerListing[] = liveItems.map((c, idx) => ({
        id: `live-cleaner-${c.initials}-${c.town}-${idx}`,
        name: `Verified Pro ${c.initials}`,
        initials: c.initials,
        town: c.town,
        distanceMiles: c.distanceMiles,
        eastMiles: c.eastMiles,
        northMiles: c.northMiles,
        rateUsd: null,
        cleans: c.cleans,
        instantBook: true,
        services: ['standard', 'turnover', 'deep'],
        bio: `ID-verified independent cleaner operating near ${shortTown(c.town)}. Sign in to view full profile, hourly rate, and available windows.`,
        availabilityNote: 'Live availability inside app',
        coverPhoto: FALLBACK_COVERS[idx % FALLBACK_COVERS.length],
        portraitPhoto: null,
        isSample: false,
      }));
      return { cleanerListings: mapped, isUsingSampleCleaners: false };
    }

    const mappedSamples: CleanerListing[] = SAMPLE_CLEANERS.map((s) => {
      const d = distanceBetweenTowns(town, s.town);
      return {
        ...s,
        distanceMiles: d.miles,
        eastMiles: d.east,
        northMiles: d.north,
        isSample: true,
      };
    });
    return { cleanerListings: mappedSamples, isUsingSampleCleaners: true };
  }, [isCleanerView, liveResponse, town]);

  // Build normalized job listings (live DB items first, sample preview fallback when empty)
  const { jobListings, isUsingSampleJobs } = useMemo(() => {
    const liveItems =
      isCleanerView && liveResponse && !liveResponse.unavailable && liveResponse.items.length > 0
        ? (liveResponse.items as NearbyJobApi[])
        : [];

    if (liveItems.length > 0) {
      const mapped: JobListing[] = liveItems.map((j, idx) => {
        const cleanType = (j.cleanType in CLEAN_TYPE_LABELS ? j.cleanType : 'standard') as CleanType;
        return {
          id: `live-job-${j.town}-${j.date}-${idx}`,
          title: `${CLEAN_TYPE_LABELS[cleanType]} · ${shortTown(j.town)}`,
          town: j.town,
          distanceMiles: j.distanceMiles,
          eastMiles: j.eastMiles,
          northMiles: j.northMiles,
          cleanType,
          dateLabel: formatReadableDate(j.date),
          timeWindow: j.timeWindow || 'Flexible window',
          hours: 3,
          payUsd: j.payUsd,
          propertySize: 'Details shown after sign-in',
          notes: 'Live job posted on LINX. Exact street address and door code unlock only after hire.',
          coverPhoto: FALLBACK_COVERS[idx % FALLBACK_COVERS.length],
          isSample: false,
        };
      });
      return { jobListings: mapped, isUsingSampleJobs: false };
    }

    const mappedSamples: JobListing[] = SAMPLE_JOBS.map((j) => {
      const d = distanceBetweenTowns(town, j.town);
      return {
        ...j,
        distanceMiles: d.miles,
        eastMiles: d.east,
        northMiles: d.north,
        isSample: true,
      };
    });
    return { jobListings: mappedSamples, isUsingSampleJobs: true };
  }, [isCleanerView, liveResponse, town]);

  // Apply search, filter, and sort
  const filteredCleaners = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const list = cleanerListings.filter((c) => {
      if (c.distanceMiles > radiusMiles) return false;
      if (service && !c.services.includes(service)) return false;
      if (instantOnly && !c.instantBook) return false;
      if (savedOnly && !savedIds.includes(c.id)) return false;
      if (maxRateUsd > 0 && c.rateUsd !== null && c.rateUsd > maxRateUsd) return false;
      if (timing === 'same_day' && !c.services.includes('turnover')) return false;
      if (term) {
        const hay = `${c.name} ${c.town} ${c.bio} ${c.services.map((s) => CLEAN_TYPE_LABELS[s]).join(' ')}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'nearest') sorted.sort((a, b) => a.distanceMiles - b.distanceMiles);
    else if (sortBy === 'price_low') sorted.sort((a, b) => (a.rateUsd ?? 999) - (b.rateUsd ?? 999));
    else if (sortBy === 'price_high') sorted.sort((a, b) => (b.rateUsd ?? 0) - (a.rateUsd ?? 0));
    else if (sortBy === 'experience') sorted.sort((a, b) => b.cleans - a.cleans);
    else sorted.sort((a, b) => a.distanceMiles - b.distanceMiles || b.cleans - a.cleans);
    return sorted;
  }, [cleanerListings, radiusMiles, service, instantOnly, savedOnly, savedIds, maxRateUsd, timing, searchTerm, sortBy]);

  const filteredJobs = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const list = jobListings.filter((j) => {
      if (j.distanceMiles > radiusMiles) return false;
      if (service && j.cleanType !== service) return false;
      if (savedOnly && !savedIds.includes(j.id)) return false;
      if (maxRateUsd > 0 && j.payUsd < maxRateUsd) return false;
      if (timing === 'same_day' && j.cleanType !== 'turnover') return false;
      if (term) {
        const hay = `${j.title} ${j.town} ${j.notes} ${CLEAN_TYPE_LABELS[j.cleanType]}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'nearest') sorted.sort((a, b) => a.distanceMiles - b.distanceMiles);
    else if (sortBy === 'price_high' || sortBy === 'experience') sorted.sort((a, b) => b.payUsd - a.payUsd);
    else if (sortBy === 'price_low') sorted.sort((a, b) => a.payUsd - b.payUsd);
    return sorted;
  }, [jobListings, radiusMiles, service, savedOnly, savedIds, maxRateUsd, timing, searchTerm, sortBy]);

  const activeFilterCount = [
    radiusMiles !== 25,
    instantOnly && !isCleanerView,
    savedOnly,
    maxRateUsd > 0,
  ].filter(Boolean).length;

  const hasAnyActiveFilter = Boolean(service || timing || searchTerm.trim() || activeFilterCount > 0);

  const clearAllFilters = () => {
    setService('');
    setTiming('');
    setSearchTerm('');
    setRadiusMiles(25);
    setInstantOnly(false);
    setSavedOnly(false);
    setMaxRateUsd(0);
    setSortBy('recommended');
  };

  const mapPins = useMemo(() => {
    if (isCleanerView) {
      return pinsFor(
        filteredJobs.map((j) => ({
          town: j.town,
          eastMiles: j.eastMiles,
          northMiles: j.northMiles,
        })),
        radiusMiles,
        (t, n) => `${n} open ${n === 1 ? 'job' : 'jobs'} in ${t}`
      );
    }
    return pinsFor(
      filteredCleaners.map((c) => ({
        town: c.town,
        eastMiles: c.eastMiles,
        northMiles: c.northMiles,
      })),
      radiusMiles,
      (t, n) => `${n} ${n === 1 ? 'cleaner' : 'cleaners'} in ${t}`
    );
  }, [isCleanerView, filteredJobs, filteredCleaners, radiusMiles]);

  const handleSearchSubmit = () => {
    resultsRef.current?.scrollIntoView({
      behavior: prefersReduced ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  const resultCount = isCleanerView ? filteredJobs.length : filteredCleaners.length;
  const isSampleMode = isCleanerView ? isUsingSampleJobs : isUsingSampleCleaners;

  return (
    <div className="max-w-[1216px] mx-auto px-5 sm:px-6 pt-6 sm:pt-8 pb-12 space-y-8 sm:space-y-10">
      {/* ─── Signature Coastal Marketplace Hero Banner ─── */}
      <section
        aria-label="CleanLinx marketplace search"
        className="relative isolate overflow-hidden rounded-3xl border border-accent-line/60 bg-gradient-to-br from-[#EAF4FF] via-[#DFF0FF] to-[#C6E8FF] dark:from-[#0C1930] dark:via-[#102242] dark:to-[#142D57] px-5 sm:px-8 lg:px-10 pt-6 sm:pt-8 pb-6 sm:pb-8"
      >
        {/* Right-aligned coastal Maine cottage backdrop softly faded into the sky canvas */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-full sm:w-[70%] lg:w-[64%] -z-10 opacity-40 sm:opacity-85 dark:opacity-35"
          style={{
            WebkitMaskImage:
              'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.65) 30%, #000 56%)',
            maskImage:
              'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.65) 30%, #000 56%)',
          }}
        >
          <img
            src={EDITORIAL_MEDIA.heroCoastalBanner}
            alt=""
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-right"
          />
        </div>

        <div className="space-y-6">
          {/* Role Switcher Segmented Control */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Choose your marketplace view"
              className="inline-flex items-center p-1 rounded-xl bg-white/80 dark:bg-surface-solid/80 backdrop-blur-md border border-white/90 dark:border-line shadow-2xs"
            >
              {(['customer', 'str_host', 'cleaner'] as const).map((id) => {
                const active = role === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleRoleSwitch(id)}
                    className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-accent text-white shadow-xs'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {HERO_ROLE_META[id].tabLabel}
                  </button>
                );
              })}
            </div>

            <span className="hidden sm:inline text-xs font-medium text-ink-secondary">
              New England &amp; US coverage · Direct Stripe payouts
            </span>
          </div>

          {/* Display Headline + Concrete Subtitle */}
          <div className="max-w-xl space-y-2.5">
            <motion.h1
              key={`explore-h1-${role}`}
              initial={prefersReduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReduced ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-ink leading-tight text-balance"
            >
              {activeHero.headline}
            </motion.h1>
            <p className="text-sm sm:text-base text-ink-secondary leading-relaxed">
              {activeHero.subtitleLead}{' '}
              <button
                type="button"
                onClick={() => onOpenQuote(activeHero.persona, town)}
                className="font-semibold text-accent underline underline-offset-4 hover:text-accent-hover transition-colors cursor-pointer"
              >
                {activeHero.subtitleLinkLabel}
              </button>{' '}
              {activeHero.subtitleTail}
            </p>
          </div>

          {/* Floating White Multi-Facet Search Bar */}
          <div className="rounded-2xl bg-surface-solid border border-line/80 shadow-[0_12px_30px_-12px_rgba(35,73,132,0.22)] p-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.15fr_1fr_auto] items-stretch gap-2 lg:gap-0">
            {/* Facet 1: Location */}
            <div className="flex items-center gap-3 px-3.5 py-2.5 min-w-0 lg:border-r lg:border-line">
              <MapPin className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="explore-town-select" className="block text-xs font-bold text-ink">
                    Location
                  </label>
                  <button
                    type="button"
                    onClick={() => setCustomTownMode((v) => !v)}
                    className="text-xs font-medium text-accent hover:text-accent-hover whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {customTownMode ? 'Quick list' : 'Any US town'}
                  </button>
                </div>
                {customTownMode ? (
                  <div className="mt-1">
                    <CommittedTownInput
                      value={town}
                      onCommit={(nextTown) => {
                        setTown(nextTown);
                        setCustomTownMode(false);
                      }}
                      aria-label="Search any US town"
                      placeholder="Type town, e.g. Bar Harbor, ME"
                    />
                  </div>
                ) : (
                  <div className="relative flex items-center">
                    <select
                      id="explore-town-select"
                      value={POPULAR_TOWNS.includes(town) ? town : '__custom__'}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          setCustomTownMode(true);
                        } else {
                          setTown(e.target.value);
                        }
                      }}
                      className="w-full appearance-none bg-transparent pr-6 text-sm font-medium text-ink-secondary focus:outline-none truncate cursor-pointer"
                    >
                      {!POPULAR_TOWNS.includes(town) && (
                        <option value="__custom__">{town}</option>
                      )}
                      {POPULAR_TOWNS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                      <option value="__custom__">Search another US town…</option>
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute right-0 w-4 h-4 text-ink-muted"
                      aria-hidden="true"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Facet 2: Service type */}
            <label className="flex items-center gap-3 px-3.5 py-2.5 min-w-0 lg:border-r lg:border-line cursor-pointer">
              <Sparkles className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block text-xs font-bold text-ink">Service type</span>
                <span className="relative flex items-center">
                  <select
                    aria-label="Service type"
                    value={service}
                    onChange={(e) => setService(e.target.value as ServiceFilter)}
                    className="w-full appearance-none bg-transparent pr-6 text-sm font-medium text-ink-secondary focus:outline-none truncate cursor-pointer"
                  >
                    {SERVICE_OPTIONS.map((opt) => (
                      <option key={opt.value || 'all'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-0 w-4 h-4 text-ink-muted"
                    aria-hidden="true"
                  />
                </span>
              </span>
            </label>

            {/* Facet 3: Timing */}
            <label className="flex items-center gap-3 px-3.5 py-2.5 min-w-0 cursor-pointer">
              <CalendarDays className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block text-xs font-bold text-ink">Timing</span>
                <span className="relative flex items-center">
                  <select
                    aria-label="Timing"
                    value={timing}
                    onChange={(e) => setTiming(e.target.value as TimingFilter)}
                    className="w-full appearance-none bg-transparent pr-6 text-sm font-medium text-ink-secondary focus:outline-none truncate cursor-pointer"
                  >
                    {TIMING_OPTIONS.map((opt) => (
                      <option key={opt.value || 'any'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-0 w-4 h-4 text-ink-muted"
                    aria-hidden="true"
                  />
                </span>
              </span>
            </label>

            {/* Primary Cobalt Search CTA */}
            <button
              type="button"
              onClick={handleSearchSubmit}
              className="min-h-14 lg:ml-2 px-7 rounded-xl bg-cta hover:bg-cta-hover text-cta-ink text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
              <span>Search</span>
            </button>
          </div>

          {/* Role-Synced Animated KPI Strip */}
          <dl
            aria-label="Platform highlights"
            className="grid grid-cols-3 gap-4 sm:gap-8 pt-2 max-w-xl"
          >
            {activeHero.kpis.map((kpi, idx) => (
              <div key={`${role}-${kpi.label}`} className="flex flex-col-reverse gap-0.5">
                <dt className="text-xs font-medium text-ink-secondary">{kpi.label}</dt>
                <dd className="linx-kpi text-xl sm:text-2xl font-bold text-ink leading-none">
                  <AnimatedCounter
                    value={kpi.value}
                    prefix={kpi.prefix}
                    suffix={kpi.suffix}
                    duration={0.95}
                    delay={idx * 0.08}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ─── Marketplace Toolbar & Interactive Discovery Grid ─── */}
      <section
        id="marketplace-results"
        ref={resultsRef}
        aria-labelledby="marketplace-results-heading"
        className="space-y-5 scroll-mt-24"
      >
        {/* Toolbar Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h2
                id="marketplace-results-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink"
              >
                {isCleanerView ? 'Open jobs' : 'Cleaners'} near {shortTown(town)}
              </h2>
              <span className="text-sm font-semibold text-accent tabular-nums">
                {loadingLive ? 'Checking…' : `${resultCount} ${resultCount === 1 ? 'match' : 'matches'}`}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-ink-muted">
              {isSampleMode
                ? 'Sample marketplace preview · Real local listings sync automatically as members join.'
                : `Live listings within ${radiusMiles} miles · Town level only until hire.`}
            </p>
          </div>

          {/* Search, Filter, Map & Sort Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-line bg-surface-solid text-sm text-ink focus-within:border-accent transition-colors flex-1 sm:flex-none sm:w-48">
              <Search className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={isCleanerView ? 'Search jobs' : 'Search by name'}
                aria-label={isCleanerView ? 'Search jobs' : 'Search by name'}
                className="w-full min-w-0 bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none"
              />
            </label>

            <button
              type="button"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((v) => !v)}
              className={`inline-flex items-center gap-2 h-11 px-4 rounded-xl border text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filtersOpen || activeFilterCount > 0
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-line bg-surface-solid text-ink hover:border-line-strong'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </button>

            <button
              type="button"
              aria-pressed={showMap}
              onClick={() => setShowMap((v) => !v)}
              className={`inline-flex items-center gap-2 h-11 px-4 rounded-xl border text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showMap
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-line bg-surface-solid text-ink hover:border-line-strong'
              }`}
            >
              <MapIcon className="w-4 h-4" aria-hidden="true" />
              <span>{showMap ? 'Hide map' : 'Map'}</span>
            </button>

            <label className="relative inline-flex items-center h-11 rounded-xl border border-line bg-surface-solid px-3.5 text-sm font-semibold text-ink focus-within:border-accent cursor-pointer">
              <ArrowUpDown className="w-4 h-4 text-ink-muted mr-2 shrink-0" aria-hidden="true" />
              <select
                aria-label="Sort results"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="appearance-none bg-transparent pr-5 text-sm font-semibold text-ink focus:outline-none cursor-pointer"
              >
                <option value="recommended">Recommended</option>
                <option value="nearest">Nearest first</option>
                <option value="price_low">{isCleanerView ? 'Pay: low to high' : 'Rate: low to high'}</option>
                <option value="price_high">{isCleanerView ? 'Pay: high to low' : 'Rate: high to low'}</option>
                {!isCleanerView && <option value="experience">Most cleans</option>}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 w-4 h-4 text-ink-muted"
                aria-hidden="true"
              />
            </label>
          </div>
        </div>

        {/* Collapsible Filter Panel */}
        <AnimatePresence initial={false}>
          {filtersOpen && (
            <motion.div
              initial={prefersReduced ? false : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
              transition={{ duration: prefersReduced ? 0 : 0.18 }}
              className="rounded-2xl border border-line bg-surface-solid p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-end"
            >
              <div className="space-y-1.5">
                <label htmlFor="filter-radius" className="block text-xs font-semibold text-ink">
                  Search radius
                </label>
                <select
                  id="filter-radius"
                  value={radiusMiles}
                  onChange={(e) => setRadiusMiles(Number(e.target.value))}
                  className="w-full h-10 rounded-xl border border-line bg-surface-subtle px-3 text-sm text-ink focus:border-accent focus:outline-none cursor-pointer"
                >
                  <option value={10}>Within 10 miles</option>
                  <option value={25}>Within 25 miles</option>
                  <option value={50}>Within 50 miles</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="filter-rate" className="block text-xs font-semibold text-ink">
                  {isCleanerView ? 'Minimum take-home' : 'Max hourly rate'}
                </label>
                <select
                  id="filter-rate"
                  value={maxRateUsd}
                  onChange={(e) => setMaxRateUsd(Number(e.target.value))}
                  className="w-full h-10 rounded-xl border border-line bg-surface-subtle px-3 text-sm text-ink focus:border-accent focus:outline-none cursor-pointer"
                >
                  <option value={0}>Any amount</option>
                  {isCleanerView ? (
                    <>
                      <option value={125}>$125+ take-home</option>
                      <option value={150}>$150+ take-home</option>
                      <option value={200}>$200+ take-home</option>
                    </>
                  ) : (
                    <>
                      <option value={45}>Up to $45/hr</option>
                      <option value={50}>Up to $50/hr</option>
                      <option value={60}>Up to $60/hr</option>
                    </>
                  )}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-4 h-10">
                {!isCleanerView && (
                  <label className="inline-flex items-center gap-2 text-sm font-medium text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={instantOnly}
                      onChange={(e) => setInstantOnly(e.target.checked)}
                      className="w-4 h-4 accent-accent rounded cursor-pointer"
                    />
                    <span>Instant book</span>
                  </label>
                )}
                <label className="inline-flex items-center gap-2 text-sm font-medium text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={savedOnly}
                    onChange={(e) => setSavedOnly(e.target.checked)}
                    className="w-4 h-4 accent-accent rounded cursor-pointer"
                  />
                  <span>Saved ({savedIds.length})</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="h-10 px-4 rounded-xl text-sm font-semibold text-ink-secondary hover:text-ink cursor-pointer"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => setFiltersOpen(false)}
                  className="h-10 px-5 rounded-xl bg-cta hover:bg-cta-hover text-cta-ink text-sm font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active Filter Actions Strip */}
        {hasAnyActiveFilter && (
          <div className="flex flex-wrap items-center gap-2">
            {service && (
              <button
                type="button"
                onClick={() => setService('')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-soft text-accent text-xs font-semibold hover:bg-accent hover:text-white transition-colors cursor-pointer"
              >
                <span>{CLEAN_TYPE_LABELS[service]}</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            {timing && (
              <button
                type="button"
                onClick={() => setTiming('')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-soft text-accent text-xs font-semibold hover:bg-accent hover:text-white transition-colors cursor-pointer"
              >
                <span>{TIMING_OPTIONS.find((t) => t.value === timing)?.label}</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            {radiusMiles !== 25 && (
              <button
                type="button"
                onClick={() => setRadiusMiles(25)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-soft text-accent text-xs font-semibold hover:bg-accent hover:text-white transition-colors cursor-pointer"
              >
                <span>Within {radiusMiles} mi</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            {instantOnly && !isCleanerView && (
              <button
                type="button"
                onClick={() => setInstantOnly(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-soft text-accent text-xs font-semibold hover:bg-accent hover:text-white transition-colors cursor-pointer"
              >
                <span>Instant book</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            {savedOnly && (
              <button
                type="button"
                onClick={() => setSavedOnly(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-soft text-accent text-xs font-semibold hover:bg-accent hover:text-white transition-colors cursor-pointer"
              >
                <span>Saved only</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            {maxRateUsd > 0 && (
              <button
                type="button"
                onClick={() => setMaxRateUsd(0)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-soft text-accent text-xs font-semibold hover:bg-accent hover:text-white transition-colors cursor-pointer"
              >
                <span>{isCleanerView ? `$${maxRateUsd}+` : `Up to $${maxRateUsd}/hr`}</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={clearAllFilters}
              className="px-2 py-1 text-xs font-semibold text-accent hover:text-accent-hover cursor-pointer"
            >
              Clear all
            </button>
          </div>
        )}

        {/* Optional Live Area Map */}
        {showMap && (
          <div className="rounded-2xl border border-line bg-surface-solid p-4">
            <AreaMap
              town={town}
              pins={mapPins}
              side={isCleanerView ? 'cleaner' : 'host'}
              emptyNote={resultCount === 0 ? 'No matches in this radius' : undefined}
            />
          </div>
        )}

        {/* ─── 3-Column Marketplace Cards Grid ─── */}
        {resultCount === 0 ? (
          <div className="rounded-2xl border border-line bg-surface-solid px-6 py-14 text-center space-y-3">
            <Search className="w-8 h-8 text-accent mx-auto" aria-hidden="true" />
            <h3 className="font-display text-xl font-bold text-ink">No matches yet</h3>
            <p className="text-sm text-ink-secondary max-w-sm mx-auto">
              Try widening your radius, clearing a service filter, or switching to another coastal town.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={clearAllFilters}
                className="min-h-11 px-5 py-2.5 rounded-xl bg-accent-soft text-accent hover:bg-accent hover:text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          </div>
        ) : !isCleanerView ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCleaners.map((cleaner, idx) => {
              const saved = savedIds.includes(cleaner.id);
              return (
                <motion.article
                  key={cleaner.id}
                  initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{
                    duration: prefersReduced ? 0 : 0.32,
                    delay: prefersReduced ? 0 : Math.min(idx, 5) * 0.04,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  onClick={() => setSelectedCleaner(cleaner)}
                  className="group rounded-2xl border border-line bg-surface-solid shadow-[var(--linx-card-shadow)] hover:shadow-[0_10px_28px_-10px_rgba(35,73,132,0.18)] hover:-translate-y-0.5 transition-all flex flex-col overflow-hidden cursor-pointer"
                >
                  {/* Cover photo + overlapping circular portrait */}
                  <div className="relative h-44 bg-surface-muted">
                    <ResilientPhoto
                      src={cleaner.coverPhoto}
                      alt={`Recent cleaning showcase by ${cleaner.name}`}
                      className="w-full h-full object-cover object-center"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/30 to-transparent"
                    />

                    {/* Subtle top-left instant indicator (clean typography on frosted backdrop) */}
                    {cleaner.instantBook && (
                      <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-lg bg-white/95 dark:bg-surface-solid/95 px-2.5 py-1 text-xs font-semibold text-[#07664B] dark:text-emerald-300 shadow-xs">
                        <Zap className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        <span>Instant book</span>
                      </span>
                    )}

                    {/* Top-right Heart save toggle */}
                    <button
                      type="button"
                      aria-label={saved ? `Remove ${cleaner.name} from saved` : `Save ${cleaner.name}`}
                      aria-pressed={saved}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSave(cleaner.id, cleaner.name);
                      }}
                      className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/95 dark:bg-surface-solid/95 flex items-center justify-center text-ink-secondary hover:scale-105 transition-transform shadow-xs cursor-pointer"
                    >
                      <Heart
                        className={`w-4 h-4 ${saved ? 'fill-rose-500 text-rose-500' : ''}`}
                        aria-hidden="true"
                      />
                    </button>

                    {/* Overlapping circular portrait avatar */}
                    <div className="absolute -bottom-8 left-5 w-[72px] h-[72px] rounded-full border-4 border-surface-solid bg-accent-soft overflow-hidden shadow-xs flex items-center justify-center">
                      {cleaner.portraitPhoto ? (
                        <ResilientPhoto
                          src={cleaner.portraitPhoto}
                          alt={cleaner.name}
                          className="w-full h-full object-cover object-top"
                        />
                      ) : (
                        <span className="font-display text-lg font-bold text-accent">
                          {cleaner.initials}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card body */}
                  <div className="pt-11 px-5 pb-5 flex-1 flex flex-col">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-ink flex items-center gap-1.5 min-w-0 truncate">
                        <span className="truncate">{cleaner.name}</span>
                        <BadgeCheck
                          className="w-4 h-4 text-accent shrink-0"
                          aria-label="ID verified"
                        />
                      </h3>
                      <span className="text-xs font-medium text-ink-muted whitespace-nowrap shrink-0 tabular-nums">
                        {cleaner.cleans > 0 ? `${cleaner.cleans} cleans` : 'ID-checked'}
                        {cleaner.isSample ? ' · Sample' : ''}
                      </span>
                    </div>

                    <p className="mt-1 flex items-center gap-1.5 text-xs sm:text-sm text-ink-muted">
                      <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {cleaner.town} · {cleaner.distanceMiles} mi
                      </span>
                    </p>

                    {/* Clean unboxed specialties separated by · (zero-pill discipline) */}
                    <p className="mt-3 text-xs font-medium text-ink-secondary leading-relaxed">
                      {cleaner.services.map((s) => CLEAN_TYPE_LABELS[s]).join(' · ')}
                    </p>

                    {/* Footer row: bold tabular rate + soft cobalt action */}
                    <div className="mt-auto pt-4 border-t border-line-soft flex items-center justify-between gap-3">
                      <span className="text-sm text-ink-muted tabular-nums">
                        {cleaner.rateUsd !== null ? (
                          <>
                            <strong className="font-display text-xl font-bold text-ink">
                              ${cleaner.rateUsd}
                            </strong>
                            /hr
                          </>
                        ) : (
                          <strong className="font-display text-base font-bold text-ink">
                            Direct rate
                          </strong>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedCleaner(cleaner);
                        }}
                        className="min-h-10 px-4 py-2 rounded-xl bg-accent-soft text-accent group-hover:bg-accent group-hover:text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        View profile
                      </button>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredJobs.map((job, idx) => {
              const saved = savedIds.includes(job.id);
              return (
                <motion.article
                  key={job.id}
                  initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{
                    duration: prefersReduced ? 0 : 0.32,
                    delay: prefersReduced ? 0 : Math.min(idx, 5) * 0.04,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  onClick={() => setSelectedJob(job)}
                  className="group rounded-2xl border border-line bg-surface-solid shadow-[var(--linx-card-shadow)] hover:shadow-[0_10px_28px_-10px_rgba(35,73,132,0.18)] hover:-translate-y-0.5 transition-all flex flex-col overflow-hidden cursor-pointer"
                >
                  <div className="relative h-40 bg-surface-muted">
                    <ResilientPhoto
                      src={job.coverPhoto}
                      alt={job.title}
                      className="w-full h-full object-cover object-center"
                    />
                    <button
                      type="button"
                      aria-label={saved ? `Remove ${job.title} from saved` : `Save ${job.title}`}
                      aria-pressed={saved}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSave(job.id, job.title);
                      }}
                      className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/95 dark:bg-surface-solid/95 flex items-center justify-center text-ink-secondary hover:scale-105 transition-transform shadow-xs cursor-pointer"
                    >
                      <Heart
                        className={`w-4 h-4 ${saved ? 'fill-rose-500 text-rose-500' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  <div className="p-5 flex-1 flex flex-col">
                    <p className="text-xs font-semibold text-accent">
                      {CLEAN_TYPE_LABELS[job.cleanType]} · Open{job.isSample ? ' · Sample' : ''}
                    </p>

                    <h3 className="mt-1.5 font-display text-lg font-bold text-ink leading-snug">
                      {job.title}
                    </h3>

                    <p className="mt-2 flex items-center gap-1.5 text-xs sm:text-sm text-ink-muted">
                      <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {job.town} · {job.distanceMiles} mi
                      </span>
                    </p>

                    <p className="mt-1 flex items-center gap-1.5 text-xs sm:text-sm text-ink-muted">
                      <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {job.dateLabel} · {job.hours} hrs
                      </span>
                    </p>

                    <div className="mt-auto pt-4 border-t border-line-soft flex items-center justify-between gap-3">
                      <span className="text-sm text-ink-muted tabular-nums">
                        <strong className="font-display text-xl font-bold text-ink">
                          ${job.payUsd}
                        </strong>{' '}
                        take-home
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedJob(job);
                        }}
                        className="min-h-10 px-4 py-2 rounded-xl bg-accent-soft text-accent group-hover:bg-accent group-hover:text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        View job
                      </button>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </section>

      {/* Cleaner Detail Modal */}
      {selectedCleaner && (
        <CleanerDetailDialog
          cleaner={selectedCleaner}
          isSaved={savedIds.includes(selectedCleaner.id)}
          isSignedIn={isSignedIn}
          persona={activeHero.persona}
          onToggleSave={() => toggleSave(selectedCleaner.id, selectedCleaner.name)}
          onClose={() => setSelectedCleaner(null)}
          onOpenQuote={() => {
            const pickedTown = selectedCleaner.town;
            setSelectedCleaner(null);
            onOpenQuote(activeHero.persona, pickedTown);
          }}
          onBook={() => {
            setSelectedCleaner(null);
            onStartWorkspace(activeHero.persona, 'post_job');
          }}
        />
      )}

      {/* Job Detail Modal */}
      {selectedJob && (
        <JobDetailDialog
          job={selectedJob}
          isSaved={savedIds.includes(selectedJob.id)}
          isSignedIn={isSignedIn}
          onToggleSave={() => toggleSave(selectedJob.id, selectedJob.title)}
          onClose={() => setSelectedJob(null)}
          onClaim={() => {
            setSelectedJob(null);
            onStartWorkspace('cleaner');
          }}
        />
      )}

      {/* Quiet Toast Feedback */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: 8 }}
            className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-ink text-canvas px-4 py-2.5 text-sm font-medium shadow-lg whitespace-nowrap"
          >
            {toastMsg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function CleanerDetailDialog({
  cleaner,
  isSaved,
  isSignedIn,
  persona,
  onToggleSave,
  onClose,
  onOpenQuote,
  onBook,
}: {
  cleaner: CleanerListing;
  isSaved: boolean;
  isSignedIn: boolean;
  persona: WorkspacePersona;
  onToggleSave: () => void;
  onClose: () => void;
  onOpenQuote: () => void;
  onBook: () => void;
}) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onClose);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cleaner-dialog-title"
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border border-line bg-surface-solid shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
          <h2 id="cleaner-dialog-title" className="font-display text-lg font-bold text-ink">
            Cleaner profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="w-9 h-9 rounded-full bg-surface-subtle hover:bg-surface-muted flex items-center justify-center text-ink-secondary cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          <div className="relative -mx-5 -mt-5 mb-12 h-40 bg-surface-muted">
            <ResilientPhoto
              src={cleaner.coverPhoto}
              alt={`Cleaning showcase by ${cleaner.name}`}
              className="w-full h-full object-cover"
            />
            <div className="absolute -bottom-10 left-5 w-20 h-20 rounded-full border-4 border-surface-solid bg-accent-soft overflow-hidden shadow-sm flex items-center justify-center">
              {cleaner.portraitPhoto ? (
                <ResilientPhoto
                  src={cleaner.portraitPhoto}
                  alt={cleaner.name}
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <span className="font-display text-xl font-bold text-accent">{cleaner.initials}</span>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-2xl font-bold text-ink flex items-center gap-2">
                <span>{cleaner.name}</span>
                <BadgeCheck className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
              </h3>
              <button
                type="button"
                onClick={onToggleSave}
                aria-pressed={isSaved}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line text-xs font-semibold text-ink hover:border-accent cursor-pointer"
              >
                <Heart
                  className={`w-3.5 h-3.5 ${isSaved ? 'fill-rose-500 text-rose-500' : ''}`}
                  aria-hidden="true"
                />
                <span>{isSaved ? 'Saved' : 'Save'}</span>
              </button>
            </div>
            <p className="text-sm text-ink-muted">
              {cleaner.town} · {cleaner.distanceMiles} miles away · {cleaner.availabilityNote}
            </p>
          </div>

          <div className="grid grid-cols-3 divide-x divide-line rounded-2xl border border-line py-3.5 text-center">
            <div>
              <strong className="block font-display text-lg font-bold text-ink tabular-nums">
                {cleaner.rateUsd !== null ? `$${cleaner.rateUsd}/hr` : 'Direct'}
              </strong>
              <span className="text-xs text-ink-muted">Rate</span>
            </div>
            <div>
              <strong className="block font-display text-lg font-bold text-ink tabular-nums">
                {cleaner.cleans > 0 ? cleaner.cleans : 'Verified'}
              </strong>
              <span className="text-xs text-ink-muted">Cleans</span>
            </div>
            <div>
              <strong className="block font-display text-lg font-bold text-ink">
                {cleaner.instantBook ? 'Instant' : 'Request'}
              </strong>
              <span className="text-xs text-ink-muted">Booking</span>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-ink-secondary">{cleaner.bio}</p>

          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold text-ink-muted">Services offered</h4>
            <p className="text-sm font-medium text-ink">
              {cleaner.services.map((s) => CLEAN_TYPE_LABELS[s]).join(' · ')}
            </p>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl bg-accent-soft p-3.5 text-xs leading-relaxed text-ink-secondary">
            <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {cleaner.isSample
                ? 'Sample marketplace profile showing how verified local cleaners appear. Create a free account to post your job and book real pros in your town.'
                : 'Government ID verified. Street addresses and door codes stay locked until you confirm a hire.'}
            </span>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-line bg-surface-solid flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onOpenQuote}
            className="min-h-11 px-4 py-2.5 rounded-xl border border-line hover:border-line-strong text-sm font-semibold text-ink cursor-pointer"
          >
            Estimate total
          </button>
          <button
            type="button"
            onClick={onBook}
            className="flex-1 sm:flex-none min-h-11 px-5 py-2.5 rounded-xl bg-cta hover:bg-cta-hover text-cta-ink text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>
              {isSignedIn
                ? persona === 'str_host'
                  ? 'Post turnover in app'
                  : 'Book in app'
                : 'Sign up to book'}
            </span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

function JobDetailDialog({
  job,
  isSaved,
  isSignedIn,
  onToggleSave,
  onClose,
  onClaim,
}: {
  job: JobListing;
  isSaved: boolean;
  isSignedIn: boolean;
  onToggleSave: () => void;
  onClose: () => void;
  onClaim: () => void;
}) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onClose);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="job-dialog-title"
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border border-line bg-surface-solid shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
          <h2 id="job-dialog-title" className="font-display text-lg font-bold text-ink">
            Job details
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="w-9 h-9 rounded-full bg-surface-subtle hover:bg-surface-muted flex items-center justify-center text-ink-secondary cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          <div className="-mx-5 -mt-5 h-44 bg-surface-muted">
            <ResilientPhoto
              src={job.coverPhoto}
              alt={job.title}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-accent">
              {CLEAN_TYPE_LABELS[job.cleanType]} · Open{job.isSample ? ' · Sample listing' : ''}
            </p>
            <h3 className="font-display text-2xl font-bold text-ink">{job.title}</h3>
            <p className="text-sm text-ink-muted">
              {job.town} · {job.distanceMiles} miles away
            </p>
          </div>

          <div className="rounded-2xl border border-line p-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-4">
              <span className="text-ink-muted">Visit window</span>
              <strong className="text-ink text-right">
                {job.dateLabel} · {job.timeWindow}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-ink-muted">Property</span>
              <strong className="text-ink text-right">{job.propertySize}</strong>
            </div>
            <div className="flex items-center justify-between gap-4 pt-2.5 border-t border-line-soft">
              <span className="text-ink-muted">Cleaner take-home</span>
              <strong className="font-display text-lg font-bold text-ink tabular-nums">
                ${job.payUsd} · {job.hours} hrs
              </strong>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-ink-secondary">{job.notes}</p>

          <div className="flex items-start gap-2.5 rounded-xl bg-accent-soft p-3.5 text-xs leading-relaxed text-ink-secondary">
            <Lock className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {job.isSample
                ? 'Sample job preview showing upfront take-home pay. Sign in as a cleaner to view and claim live openings in your area.'
                : 'Street address and entry instructions unlock automatically once your claim or bid is confirmed.'}
            </span>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-line bg-surface-solid flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onToggleSave}
            aria-pressed={isSaved}
            className="inline-flex items-center gap-1.5 min-h-11 px-4 py-2.5 rounded-xl border border-line text-sm font-semibold text-ink hover:border-accent cursor-pointer"
          >
            <Heart
              className={`w-4 h-4 ${isSaved ? 'fill-rose-500 text-rose-500' : ''}`}
              aria-hidden="true"
            />
            <span>{isSaved ? 'Saved' : 'Save'}</span>
          </button>
          <button
            type="button"
            onClick={onClaim}
            className="flex-1 sm:flex-none min-h-11 px-5 py-2.5 rounded-xl bg-cta hover:bg-cta-hover text-cta-ink text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>{isSignedIn ? 'Open job board' : 'Join as a cleaner'}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
