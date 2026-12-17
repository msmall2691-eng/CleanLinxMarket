import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  Briefcase,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Heart,
  Home,
  List,
  LogIn,
  LogOut,
  Map as MapIcon,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  User,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import {
  createJobWithAccess,
  deleteUserCalendarRule,
  listCleanerProfiles,
  listHostProperties,
  listUserCalendarRules,
  sendJobMessage,
  updateCleanerInsuranceVerification,
  updateCleanerVerificationStatus,
  updateJobExecutionStatus,
  updatePropertyDefaultCleaner,
  updatePropertyDefaultPrice,
  updatePropertyIcal,
  upsertUserCalendarRule,
} from '../services/linxFirestore';
import {
  CLEAN_TYPE_LABELS,
  CLEANER_BOOKING_MODE_LABELS,
  CLEANER_SERVICE_OPTIONS,
  FIELD_LIMITS,
  JOB_STATUS_LABELS,
  NEW_ENGLAND_STATES,
  STATE_DEFAULT_LOCATION,
  URGENCY_LABELS,
  getEffectiveCleanerBookingMode,
  getStateFromLocation,
  getStateLabel,
  isCleanerAccountRole,
  type ActiveView,
  type CleanType,
  type CleanerProfile,
  type CleanerRatingSummary,
  type CleanerReview,
  type DayKey,
  type HostType,
  type Job,
  type JobAccessDetails,
  type JobMessage,
  type JobPhoto,
  type JobPhotoDraft,
  type JobUrgency,
  type NewEnglandStateCode,
  type ParsedTurnoverEvent,
  type Property,
  type WeeklyAvailability,
} from '../types/linx';
import { FEATURED_MAINE_CLEANERS, SEEDED_VERIFIED_REVIEWS } from '../data/maineSeed';
import {
  createInitialSandboxState,
  SANDBOX_UID,
  SANDBOX_USER_NAME,
  type SandboxState,
} from '../data/sandboxData';
import { formatReadableDate, getDayKeyFromDate, todayIsoDate } from '../lib/ical';
import { estimateCleanMinutes, formatDurationMinutes } from '../lib/turnoverPricing';
import {
  evaluateInstantBookingEligibility,
  isCleanerActiveInMarketplace,
} from '../lib/bookingEligibility';
import {
  buildSlotReservationPayloads,
  computeAcceptanceExpirationIso,
  isTimestampExpired,
} from '../lib/slotReservation';
import { computeCleanerRatingSummary, groupReviewsByCleaner } from '../lib/reviews';
import { JobDetailPanel, type SandboxJobActions } from './JobDetailPanel';
import { PostJobModal, type PostJobInput } from './PostJobModal';
import { CleanerProfileView } from './CleanerProfileView';
import {
  PropertiesCalendarView,
  type AutoScheduleCustomizePreset,
  type SandboxPropertyActions,
} from './PropertiesCalendarView';
import { LedgerView } from './LedgerView';
import { AdminOperationsModal } from './AdminOperationsModal';
import { fetchPlatformStatus } from '../services/linxSaaS';
import { SafeImage } from './SafeImage';
import { RADIUS_OPTIONS_MILES, SouthernMaineMap } from './SouthernMaineMap';
import {
  CleanerRatingBreakdown,
  ReviewCard,
  StarRatingDisplay,
} from './ReviewWidgets';
import {
  computeMilesBetween,
  useMaineTownLocations,
} from '../hooks/useMaineTownLocations';
import {
  buildInitialSmsHistoryFromJobs,
  createSimulatedSms,
  isSmsEventEnabled,
  loadSmsPreferences,
  saveSmsPreferences,
  type SimulatedSmsNotification,
  type SmsPreferences,
  type SmsTriggerEvent,
} from '../lib/smsSimulation';
import { SmsInboxModal, SmsSimulationToast } from './SmsNotificationCenter';
import { AccountRoleModal } from './AccountRoleModal';
import { BookAgainQuickCard } from './BookAgainQuickCard';
import {
  CleanerCockpitBento,
  HostCockpitBento,
} from './CockpitBentoStrip';
import {
  BackgroundCheckModal,
  clearBackgroundCheckRecord,
  loadBackgroundCheckRecord,
  type BackgroundCheckRecord,
} from './BackgroundCheckModal';
import { InsuranceBondingBadge } from './InsuranceBondingBadge';
import { InsuranceBondingModal } from './InsuranceBondingModal';
import { InstantQuoteCalculatorWidget } from './InstantQuoteCalculatorWidget';
import { ThemeCustomizer } from './ThemeCustomizer';
import { NewEnglandTownOptions } from './NewEnglandTownOptions';
import { GoogleCalendarModal } from './GoogleCalendarModal';
import {
  GoogleCalendarAuthError,
  detectTurnoversFromGoogleEvents,
  listGoogleCalendarEvents,
  loadGoogleCalendarSyncRules,
  saveGoogleCalendarSyncRules,
  type GoogleCalendarSyncRule,
} from '../lib/googleCalendar';
import { AirbnbIcalSyncModal, type IcalSyncRuleConfig } from './AirbnbIcalSyncModal';
import { MessagingDrawer } from './MessagingDrawer';
import {
  canUserMessageJob,
  getUnreadCountForJob,
  isActiveCoordinationJob,
  loadChatReadMap,
  saveChatReadMap,
} from '../lib/jobMessaging';
import { sanitizePhotoDrafts } from '../lib/jobPhotos';
import { computeJobFinancials } from '../lib/earnings';
import type { AuthModalMode } from './AuthModal';

export type WorkspacePersona = 'str_host' | 'residential' | 'cleaner';
export type WorkspaceLaunchAction =
  | 'default'
  | 'post_job'
  | 'ical_sync'
  | 'google_calendar'
  | 'sms_alerts'
  | 'profile_hours'
  | 'ledger'
  | 'cleaners';

type CleanerTab = 'board' | 'my_jobs' | 'profile' | 'ledger';
type HostTab = 'jobs' | 'properties' | 'cleaners' | 'ledger';

interface WorkspaceShellProps {
  initialPersona: WorkspacePersona;
  launchAction?: WorkspaceLaunchAction;
  launchNonce?: number;
  onReturnHome: () => void;
  onOpenAuthModal: (mode: AuthModalMode, role?: WorkspacePersona) => void;
}

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function daysSinceIso(isoDate: string): number {
  if (!isoDate) return 99;
  const then = new Date(isoDate + 'T00:00:00').getTime();
  if (Number.isNaN(then)) return 99;
  return Math.floor((Date.now() - then) / (1000 * 60 * 60 * 24));
}

export function WorkspaceShell({
  initialPersona,
  launchAction = 'default',
  launchNonce = 0,
  onReturnHome,
  onOpenAuthModal,
}: WorkspaceShellProps) {
  const {
    user,
    authReady,
    userAccount,
    cleanerProfile: firestoreCleanerProfile,
    signingIn,
    calendarAccessToken,
    calendarConnected,
    connectingCalendar,
    calendarAuthError,
    setHostType,
    updateAccountSettings,
    refreshCleanerProfile,
    connectGoogleCalendar,
    disconnectGoogleCalendar,
    logout,
  } = useAuth();

  const isSandbox = !user;
  const [showAccountModal, setShowAccountModal] = useState(false);

  // Local persona state for instant preview mode (synced with Firestore account when signed in)
  const [sandboxView, setSandboxView] = useState<ActiveView>(
    initialPersona === 'cleaner' ? 'cleaner' : 'host'
  );
  const [sandboxHostType, setSandboxHostType] = useState<HostType>(
    initialPersona === 'residential' ? 'residential' : 'str_host'
  );
  const [sandbox, setSandbox] = useState<SandboxState>(() => createInitialSandboxState());

  useEffect(() => {
    setSandboxView(initialPersona === 'cleaner' ? 'cleaner' : 'host');
    if (initialPersona !== 'cleaner') {
      setSandboxHostType(initialPersona);
    }
  }, [initialPersona]);

  const accountRole = userAccount?.role;
  const activeView: ActiveView = isSandbox
    ? sandboxView
    : isCleanerAccountRole(accountRole)
      ? 'cleaner'
      : 'host';
  const hostType: HostType = isSandbox
    ? sandboxHostType
    : userAccount?.hostType || 'str_host';
  const currentPersona: WorkspacePersona =
    activeView === 'cleaner' ? 'cleaner' : hostType;

  const [cleanerTab, setCleanerTab] = useState<CleanerTab>('board');
  const [hostTab, setHostTab] = useState<HostTab>('jobs');

  // Firestore synced datasets (used when signed in)
  const [fsOpenJobs, setFsOpenJobs] = useState<Job[]>([]);
  const [fsHostJobs, setFsHostJobs] = useState<Job[]>([]);
  const [fsAssignedJobs, setFsAssignedJobs] = useState<Job[]>([]);
  const [fsInvitedJobs, setFsInvitedJobs] = useState<Job[]>([]);
  const [fsProperties, setFsProperties] = useState<Property[]>([]);
  const [firestoreCleaners, setFirestoreCleaners] = useState<CleanerProfile[]>([]);
  const [fsReviews, setFsReviews] = useState<CleanerReview[]>([]);
  const [loadingData, setLoadingData] = useState(!isSandbox);

  // Selection & modals
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [showPostModal, setShowPostModal] = useState(false);
  const [postPreset, setPostPreset] = useState<{
    propertyId?: string;
    propertyName?: string;
    town?: string;
    beds?: number;
    baths?: number;
    sqft?: number;
    cleanType?: Job['cleanType'];
    scheduledDate?: string;
    timeWindow?: string;
    urgency?: Job['urgency'];
    guestCheckoutNote?: string;
    postedPrice?: number;
    notes?: string;
    invitedCleanerId?: string;
    access?: JobAccessDetails | null;
    photos?: JobPhotoDraft[];
  } | undefined>(undefined);
  const [autoSchedulePropId, setAutoSchedulePropId] = useState<string | null>(null);

  // Filters & interactive New England map / distance radius controls
  const [stateFilter, setStateFilter] = useState<NewEnglandStateCode>('ALL');
  const [townFilter, setTownFilter] = useState<string>('All');
  const [cleanTypeFilter, setCleanTypeFilter] = useState<string>('all');
  const [matchWeeklyHours, setMatchWeeklyHours] = useState<boolean>(true);
  const [searchText, setSearchText] = useState<string>('');
  const [hostStatusFilter, setHostStatusFilter] = useState<string>('active');

  const [boardDisplayMode, setBoardDisplayMode] = useState<'list' | 'map'>('list');
  const [cleanerDirectoryMode, setCleanerDirectoryMode] = useState<'list' | 'map'>('list');
  const [radiusOriginTown, setRadiusOriginTown] = useState<string>('Portland, ME');
  const [radiusOriginTouched, setRadiusOriginTouched] = useState<boolean>(false);
  const [radiusMiles, setRadiusMiles] = useState<number>(0);

  const [hostRadiusOriginTown, setHostRadiusOriginTown] = useState<string>('Kennebunkport, ME');
  const [hostRadiusOriginTouched, setHostRadiusOriginTouched] = useState<boolean>(false);
  const [hostRadiusMiles, setHostRadiusMiles] = useState<number>(0);
  const [minRatingFilter, setMinRatingFilter] = useState<number>(0);
  const [expandedCleanerReviewsUid, setExpandedCleanerReviewsUid] = useState<string | null>(null);

  // Favorite solo cleaners for "Book Again in Two Clicks" (persisted per user in localStorage)
  const [pinnedFavoriteIds, setPinnedFavoriteIds] = useState<string[]>([]);
  const [dismissedFavoriteIds, setDismissedFavoriteIds] = useState<string[]>([]);

  // Optional background check verification & calendar sync modal state
  const [showBgCheckModal, setShowBgCheckModal] = useState<boolean>(false);
  const [bgCheckRecord, setBgCheckRecord] = useState<BackgroundCheckRecord | null>(null);
  const [showInsuranceModal, setShowInsuranceModal] = useState<boolean>(false);
  const [selectedViewerCleaner, setSelectedViewerCleaner] = useState<CleanerProfile | null>(null);
  const [insuredOnlyFilter, setInsuredOnlyFilter] = useState<boolean>(false);
  const [cleanerServiceFilter, setCleanerServiceFilter] = useState<string>('all');
  const [quoteWidgetExpanded, setQuoteWidgetExpanded] = useState<boolean>(false);
  const [showGoogleCalendarModal, setShowGoogleCalendarModal] = useState<boolean>(false);
  const [googleCalendarFocusJobId, setGoogleCalendarFocusJobId] = useState<string | null>(null);
  const [googleCalendarPropId, setGoogleCalendarPropId] = useState<string | null>(null);
  const [gcalSyncRules, setGcalSyncRules] = useState<GoogleCalendarSyncRule[]>([]);
  const [gcalAutoSyncing, setGcalAutoSyncing] = useState<boolean>(false);
  const [gcalAutoSyncBanner, setGcalAutoSyncBanner] = useState<string | null>(null);
  const autoSyncedTokenRef = useRef<string | null>(null);
  const autoSyncRunningRef = useRef<boolean>(false);
  const [showIcalSyncModal, setShowIcalSyncModal] = useState<boolean>(false);
  const [icalSyncPropId, setIcalSyncPropId] = useState<string | null>(null);
  const [showMessagingDrawer, setShowMessagingDrawer] = useState<boolean>(false);
  const [messagingFocusJobId, setMessagingFocusJobId] = useState<string | null>(null);
  const [fsActiveMessagesByJobId, setFsActiveMessagesByJobId] = useState<
    Record<string, JobMessage[]>
  >({});
  const [chatReadMap, setChatReadMap] = useState<Record<string, number>>({});
  const committedJobIdsRef = useRef<Set<string>>(new Set());
  const pendingBySourceRef = useRef<{
    open: Set<string>;
    host: Set<string>;
    assigned: Set<string>;
    invited: Set<string>;
  }>({
    open: new Set(),
    host: new Set(),
    assigned: new Set(),
    invited: new Set(),
  });
  const [pendingJobIds, setPendingJobIds] = useState<Set<string>>(() => new Set());

  // Interactive Bento Cockpit filters
  const [hostDateFilter, setHostDateFilter] = useState<string | null>(null);
  const [cleanerWeekdayFilter, setCleanerWeekdayFilter] = useState<DayKey | null>(null);

  // Homeowner peace-of-mind SMS notification simulation state
  const [smsPrefs, setSmsPrefs] = useState<SmsPreferences>(() => loadSmsPreferences());
  const [smsHistory, setSmsHistory] = useState<SimulatedSmsNotification[]>(() =>
    isSandbox ? buildInitialSmsHistoryFromJobs(sandbox.jobs, loadSmsPreferences()) : []
  );
  const [activeToastSms, setActiveToastSms] = useState<SimulatedSmsNotification | null>(null);
  const [showSmsInbox, setShowSmsInbox] = useState<boolean>(false);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState<boolean>(false);
  const [showAdminModal, setShowAdminModal] = useState<boolean>(false);
  const firedSmsKeysRef = useRef<Set<string>>(new Set());
  const prevHostStatusesRef = useRef<Record<string, Job['status']>>({});
  const seededFsSmsRef = useRef<boolean>(false);

  useEffect(() => {
    if (isSandbox || !user) {
      setIsPlatformAdmin(false);
      return;
    }
    let active = true;
    fetchPlatformStatus()
      .then((res) => {
        if (active) setIsPlatformAdmin(Boolean(res.isAdmin));
      })
      .catch(() => {
        if (active) setIsPlatformAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [isSandbox, user]);

  useEffect(() => {
    if (!launchAction || launchAction === 'default') {
      setHostTab('jobs');
      setCleanerTab('board');
      return;
    }
    setSelectedJobId(null);
    if (launchAction === 'post_job') {
      setHostTab('jobs');
      setPostPreset(undefined);
      setShowPostModal(true);
    } else if (launchAction === 'ical_sync') {
      setHostTab('properties');
      setIcalSyncPropId(null);
      setShowIcalSyncModal(true);
    } else if (launchAction === 'google_calendar') {
      setGoogleCalendarFocusJobId(null);
      setGoogleCalendarPropId(null);
      setShowGoogleCalendarModal(true);
    } else if (launchAction === 'sms_alerts') {
      setSmsHistory((prev) => prev.map((item) => (item.read ? item : { ...item, read: true })));
      setShowSmsInbox(true);
    } else if (launchAction === 'profile_hours') {
      if (initialPersona === 'cleaner') {
        setCleanerTab('profile');
      } else {
        setHostTab('properties');
      }
    } else if (launchAction === 'ledger') {
      if (initialPersona === 'cleaner') {
        setCleanerTab('ledger');
      } else {
        setHostTab('ledger');
      }
    } else if (launchAction === 'cleaners') {
      if (initialPersona === 'cleaner') {
        setCleanerTab('board');
      } else {
        setHostTab('cleaners');
      }
    }
  }, [launchAction, launchNonce, initialPersona]);

  const geometryLib = useMapsLibrary('geometry');

  const uid = isSandbox ? SANDBOX_UID : user?.uid || '';
  const displayName = isSandbox
    ? SANDBOX_USER_NAME
    : userAccount?.displayName || user?.displayName || 'Linx Member';
  const cleanerProfile = isSandbox ? sandbox.cleanerProfile : firestoreCleanerProfile;

  useEffect(() => {
    setBgCheckRecord(loadBackgroundCheckRecord(uid));
    const localRules = loadGoogleCalendarSyncRules(uid);
    setGcalSyncRules(localRules);
    setChatReadMap(loadChatReadMap(uid));
    setFsActiveMessagesByJobId({});
    committedJobIdsRef.current.clear();
    pendingBySourceRef.current = {
      open: new Set(),
      host: new Set(),
      assigned: new Set(),
      invited: new Set(),
    };
    setPendingJobIds(new Set());
    autoSyncedTokenRef.current = null;

    if (isSandbox || !uid) return;
    let cancelled = false;
    void listUserCalendarRules(uid).then((remoteRules) => {
      if (cancelled || !remoteRules) return;
      const byProp = new Map<string, GoogleCalendarSyncRule>();
      for (const r of localRules) byProp.set(r.propertyId, r);
      for (const r of remoteRules) byProp.set(r.propertyId, r);
      const merged = Array.from(byProp.values());
      setGcalSyncRules(merged);
      saveGoogleCalendarSyncRules(uid, merged);
    });
    return () => {
      cancelled = true;
    };
  }, [uid, isSandbox]);

  useEffect(() => {
    if (!calendarAccessToken) {
      autoSyncedTokenRef.current = null;
    }
  }, [calendarAccessToken]);

  useEffect(() => {
    const storageKey = `linx_favorites_${uid || 'sandbox'}`;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { pinned?: string[]; dismissed?: string[] };
        setPinnedFavoriteIds(Array.isArray(parsed.pinned) ? parsed.pinned : []);
        setDismissedFavoriteIds(Array.isArray(parsed.dismissed) ? parsed.dismissed : []);
        return;
      }
    } catch {
      // ignore storage errors
    }
    setPinnedFavoriteIds([]);
    setDismissedFavoriteIds([]);
  }, [uid]);

  const persistFavorites = useCallback(
    (pinned: string[], dismissed: string[]) => {
      const storageKey = `linx_favorites_${uid || 'sandbox'}`;
      try {
        window.localStorage.setItem(storageKey, JSON.stringify({ pinned, dismissed }));
      } catch {
        // ignore storage quota errors
      }
    },
    [uid]
  );

  // Unified datasets across Sandbox vs Signed-In Firestore
  const openJobs = useMemo(
    () => (isSandbox ? sandbox.jobs.filter((j) => j.status === 'open') : fsOpenJobs),
    [isSandbox, sandbox.jobs, fsOpenJobs]
  );
  const hostJobs = useMemo(
    () => (isSandbox ? sandbox.jobs.filter((j) => j.hostId === SANDBOX_UID) : fsHostJobs),
    [isSandbox, sandbox.jobs, fsHostJobs]
  );
  const assignedJobs = useMemo(
    () =>
      isSandbox
        ? sandbox.jobs.filter((j) => j.assignedCleanerId === SANDBOX_UID)
        : fsAssignedJobs,
    [isSandbox, sandbox.jobs, fsAssignedJobs]
  );
  const invitedJobs = useMemo(
    () =>
      isSandbox
        ? sandbox.jobs.filter(
            (j) =>
              j.invitedCleanerId === SANDBOX_UID &&
              j.assignedCleanerId !== SANDBOX_UID &&
              (j.status === 'pending_acceptance' ||
                (j.status === 'open' && Boolean(j.selectedBidId)))
          )
        : fsInvitedJobs.filter(
            (j) =>
              j.assignedCleanerId !== uid &&
              (j.status === 'pending_acceptance' ||
                (j.status === 'open' && Boolean(j.selectedBidId)))
          ),
    [isSandbox, sandbox.jobs, fsInvitedJobs, uid]
  );
  const properties = useMemo(
    () => (isSandbox ? sandbox.properties : fsProperties),
    [isSandbox, sandbox.properties, fsProperties]
  );

  const loadStaticCollections = async () => {
    if (isSandbox || !uid) return;
    const isCleaner = isCleanerAccountRole(accountRole);
    const [propsList, cleanersList] = await Promise.all([
      isCleaner ? Promise.resolve<Property[]>([]) : listHostProperties(uid),
      listCleanerProfiles(),
    ]);
    setFsProperties(propsList);
    setFirestoreCleaners(cleanersList);
  };

  useEffect(() => {
    if (isSandbox) {
      setLoadingData(false);
      return;
    }
    if (!authReady || !uid) return;
    setLoadingData(true);
    loadStaticCollections().finally(() => setLoadingData(false));

    const openQuery = query(
      collection(db, 'jobs'),
      where('status', '==', 'open'),
      limit(50)
    );
    const hostQuery = query(
      collection(db, 'jobs'),
      where('hostId', '==', uid),
      limit(50)
    );
    const assignedQuery = query(
      collection(db, 'jobs'),
      where('assignedCleanerId', '==', uid),
      limit(50)
    );
    const invitedQuery = query(
      collection(db, 'jobs'),
      where('invitedCleanerId', '==', uid),
      limit(50)
    );
    const reviewsQuery = query(
      collection(db, 'reviews'),
      where('isPublished', '==', true),
      limit(100)
    );

    const updatePendingFromSnap = (
      source: 'open' | 'host' | 'assigned' | 'invited',
      docs: Array<{ id: string; metadata: { hasPendingWrites: boolean } }>
    ) => {
      const nextSourcePending = new Set<string>();
      for (const d of docs) {
        if (!d.metadata.hasPendingWrites) {
          committedJobIdsRef.current.add(d.id);
        } else if (!committedJobIdsRef.current.has(d.id)) {
          nextSourcePending.add(d.id);
        }
      }
      pendingBySourceRef.current[source] = nextSourcePending;
      const combined = new Set<string>([
        ...pendingBySourceRef.current.open,
        ...pendingBySourceRef.current.host,
        ...pendingBySourceRef.current.assigned,
        ...pendingBySourceRef.current.invited,
      ]);
      setPendingJobIds((prev) => {
        if (prev.size === combined.size && Array.from(prev).every((id) => combined.has(id))) {
          return prev;
        }
        return combined;
      });
    };

    const unsubOpen = onSnapshot(
      openQuery,
      (snap) => {
        updatePendingFromSnap('open', snap.docs);
        setFsOpenJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'jobs(open)')
    );

    const unsubHost = onSnapshot(
      hostQuery,
      (snap) => {
        updatePendingFromSnap('host', snap.docs);
        setFsHostJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'jobs(host)')
    );

    const unsubAssigned = onSnapshot(
      assignedQuery,
      (snap) => {
        updatePendingFromSnap('assigned', snap.docs);
        setFsAssignedJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'jobs(assigned)')
    );

    const unsubInvited = onSnapshot(
      invitedQuery,
      (snap) => {
        updatePendingFromSnap('invited', snap.docs);
        setFsInvitedJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'jobs(invited)')
    );

    const unsubReviews = onSnapshot(
      reviewsQuery,
      (snap) => {
        setFsReviews(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CleanerReview, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'reviews')
    );

    return () => {
      unsubOpen();
      unsubHost();
      unsubAssigned();
      unsubInvited();
      unsubReviews();
    };
  }, [isSandbox, authReady, uid, accountRole]);

  const handleUpdateSmsPrefs = useCallback((next: SmsPreferences) => {
    setSmsPrefs(next);
    saveSmsPreferences(next);
  }, []);

  const dispatchSimulatedSms = useCallback(
    (job: Job, event: SmsTriggerEvent, options?: { isPreviewTest?: boolean }) => {
      const isTest = Boolean(options?.isPreviewTest);
      if (isTest) {
        if (!smsPrefs.enabled) return;
      } else {
        if (!isSmsEventEnabled(smsPrefs, event)) return;
        const dedupeKey = `${job.id}:${event}`;
        if (firedSmsKeysRef.current.has(dedupeKey)) return;
        firedSmsKeysRef.current.add(dedupeKey);
      }
      const sms = createSimulatedSms(job, event, smsPrefs, { isPreviewTest: isTest });
      setSmsHistory((prev) => [sms, ...prev].slice(0, 40));
      setActiveToastSms(sms);
    },
    [smsPrefs]
  );

  // React to live Firestore status changes (e.g. cleaner taps On My Way / Arrived in another session)
  useEffect(() => {
    if (isSandbox) {
      seededFsSmsRef.current = false;
      return;
    }

    if (!seededFsSmsRef.current) {
      if (fsHostJobs.length > 0) {
        seededFsSmsRef.current = true;
        setSmsHistory(buildInitialSmsHistoryFromJobs(fsHostJobs, smsPrefs));
      } else {
        setSmsHistory([]);
      }
    }

    const prev = prevHostStatusesRef.current;
    const isInitialLoad = Object.keys(prev).length === 0;
    const nextMap: Record<string, Job['status']> = {};

    for (const job of fsHostJobs) {
      nextMap[job.id] = job.status;
      if (!isInitialLoad) {
        const oldStatus = prev[job.id];
        if (
          oldStatus &&
          oldStatus !== job.status &&
          (job.status === 'on_the_way' || job.status === 'arrived')
        ) {
          dispatchSimulatedSms(job, job.status);
        }
      }
    }

    prevHostStatusesRef.current = nextMap;
  }, [isSandbox, fsHostJobs, smsPrefs, dispatchSimulatedSms]);

  const unreadSmsCount = useMemo(
    () => smsHistory.filter((item) => !item.read).length,
    [smsHistory]
  );

  const smsByJobId = useMemo(() => {
    const map: Record<string, SimulatedSmsNotification[]> = {};
    for (const item of smsHistory) {
      if (!map[item.jobId]) map[item.jobId] = [];
      map[item.jobId].push(item);
    }
    return map;
  }, [smsHistory]);

  const handleOpenSmsInbox = useCallback(() => {
    setSmsHistory((prev) => prev.map((item) => (item.read ? item : { ...item, read: true })));
    setShowSmsInbox(true);
  }, []);

  const handleInspectJobFromSms = useCallback(
    (jobId: string) => {
      if (activeView === 'cleaner') {
        setCleanerTab('my_jobs');
      } else {
        setHostTab('jobs');
        setHostStatusFilter('all');
      }
      setSelectedJobId(jobId);
    },
    [activeView]
  );

  // Sandbox preview switches between Customer and Cleaner; signed-in accounts stay locked to their role
  const handleSelectPersona = (next: WorkspacePersona) => {
    setSelectedJobId(null);
    if (isSandbox) {
      if (next === 'cleaner') {
        setSandboxView('cleaner');
      } else {
        setSandboxView('host');
        setSandboxHostType(next);
        setHostRadiusOriginTouched(false);
      }
      return;
    }
    if (!isCleanerAccountRole(accountRole) && next !== 'cleaner') {
      void setHostType(next);
      setHostRadiusOriginTouched(false);
    }
  };

  // Isolate sample cleaners strictly to unauthenticated sandbox preview mode
  // and exclude archived/inactive cleaner profiles from public directory searches
  const allCleaners = useMemo(() => {
    const map = new Map<string, CleanerProfile>();
    if (isSandbox) {
      if (isCleanerActiveInMarketplace(sandbox.cleanerProfile)) {
        map.set(sandbox.cleanerProfile.uid, sandbox.cleanerProfile);
      }
      for (const demo of FEATURED_MAINE_CLEANERS) {
        if (!map.has(demo.uid) && isCleanerActiveInMarketplace(demo)) {
          map.set(demo.uid, demo);
        }
      }
      return Array.from(map.values());
    }
    for (const fc of firestoreCleaners) {
      if (isCleanerActiveInMarketplace(fc)) {
        map.set(fc.uid, fc);
      }
    }
    return Array.from(map.values());
  }, [isSandbox, sandbox.cleanerProfile, firestoreCleaners]);

  // Isolate seeded reviews strictly to unauthenticated sandbox preview mode
  const allReviews = useMemo(() => {
    const map = new Map<string, CleanerReview>();
    if (isSandbox) {
      for (const r of SEEDED_VERIFIED_REVIEWS) map.set(r.id, r);
      for (const r of sandbox.reviews) map.set(r.id, r);
      return Array.from(map.values());
    }
    for (const r of fsReviews) map.set(r.id, r);
    return Array.from(map.values());
  }, [isSandbox, sandbox.reviews, fsReviews]);

  const reviewsByCleaner = useMemo(() => groupReviewsByCleaner(allReviews), [allReviews]);

  const ratingSummaryByCleaner = useMemo(() => {
    const map: Record<string, CleanerRatingSummary> = {};
    for (const cleanerId of Object.keys(reviewsByCleaner)) {
      map[cleanerId] = computeCleanerRatingSummary(reviewsByCleaner[cleanerId]);
    }
    return map;
  }, [reviewsByCleaner]);

  const reviewByJobId = useMemo(() => {
    const map = new Map<string, CleanerReview>();
    for (const r of allReviews) map.set(r.jobId, r);
    return map;
  }, [allReviews]);

  // Unified lookup for currently selected job
  const allKnownJobsMap = useMemo(() => {
    const map = new Map<string, Job>();
    for (const j of openJobs) map.set(j.id, j);
    for (const j of hostJobs) map.set(j.id, j);
    for (const j of assignedJobs) map.set(j.id, j);
    for (const j of invitedJobs) map.set(j.id, j);
    return map;
  }, [openJobs, hostJobs, assignedJobs, invitedJobs]);

  const selectedJob = selectedJobId ? allKnownJobsMap.get(selectedJobId) || null : null;

  const authorizedMessageJobs = useMemo(
    () =>
      Array.from(allKnownJobsMap.values()).filter((j) =>
        canUserMessageJob(j, uid)
      ),
    [allKnownJobsMap, uid]
  );

  const activeMessageJobIds = useMemo(
    () =>
      authorizedMessageJobs
        .filter(
          (j) =>
            !pendingJobIds.has(j.id) &&
            (isActiveCoordinationJob(j) || (j.status === 'open' && j.invitedCleanerId === uid))
        )
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
        .slice(0, 8)
        .map((j) => j.id),
    [authorizedMessageJobs, pendingJobIds, uid]
  );
  const activeMessageJobIdsKey = activeMessageJobIds.join('|');

  useEffect(() => {
    if (isSandbox || !authReady || !uid || !activeMessageJobIdsKey) {
      if (isSandbox || !uid) {
        setFsActiveMessagesByJobId({});
      }
      return;
    }

    const ids = activeMessageJobIdsKey.split('|').filter(Boolean);
    const unsubs = ids.map((jobId) => {
      const path = `jobs/${jobId}/messages`;
      const q = query(
        collection(db, 'jobs', jobId, 'messages'),
        orderBy('createdAt', 'asc'),
        limit(60)
      );
      return onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<JobMessage, 'id'>),
          }));
          setFsActiveMessagesByJobId((prev) => ({ ...prev, [jobId]: rows }));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, path)
      );
    });

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [isSandbox, authReady, uid, activeMessageJobIdsKey]);

  const drawerMessagesByJobId = isSandbox ? sandbox.messagesByJobId : fsActiveMessagesByJobId;

  const totalUnreadMessages = useMemo(() => {
    let total = 0;
    for (const job of authorizedMessageJobs) {
      total += getUnreadCountForJob(
        drawerMessagesByJobId[job.id] || [],
        uid,
        chatReadMap[job.id] || 0
      );
    }
    return total;
  }, [authorizedMessageJobs, drawerMessagesByJobId, uid, chatReadMap]);

  // Property lookup to cleanly separate Airbnb/STR jobs vs Residential home cleans
  const propertyById = useMemo(() => {
    const map = new Map<string, Property>();
    for (const p of properties) map.set(p.id, p);
    return map;
  }, [properties]);

  const hostJobsForCurrentMode = hostJobs;

  const sampleSmsJob = useMemo(() => {
    return (
      selectedJob ||
      hostJobs.find((j) => ['hired', 'on_the_way', 'arrived'].includes(j.status)) ||
      assignedJobs.find((j) => ['hired', 'on_the_way', 'arrived'].includes(j.status)) ||
      hostJobs[0] ||
      assignedJobs[0] ||
      null
    );
  }, [selectedJob, assignedJobs, hostJobs]);

  const propertiesForCurrentMode = properties;

  // Sync default origin towns once user profile or properties load
  useEffect(() => {
    if (!radiusOriginTouched && cleanerProfile?.homeTown) {
      setRadiusOriginTown(cleanerProfile.homeTown);
    }
  }, [cleanerProfile?.homeTown, radiusOriginTouched]);

  useEffect(() => {
    if (!hostRadiusOriginTouched) {
      const firstMatch = propertiesForCurrentMode[0] || properties[0];
      if (firstMatch?.town) {
        setHostRadiusOriginTown(firstMatch.town);
      } else {
        setHostRadiusOriginTown(hostType === 'str_host' ? 'Kennebunkport, ME' : 'Boston, MA');
      }
    }
  }, [propertiesForCurrentMode, properties, hostType, hostRadiusOriginTouched]);

  // Resolve only actively viewed New England cities via Google Maps Places API (New)
  const townsToResolve = useMemo(() => {
    if (
      activeView === 'cleaner' &&
      cleanerTab === 'board' &&
      (boardDisplayMode === 'map' || radiusMiles > 0)
    ) {
      const list = [radiusOriginTown, ...openJobs.map((j) => j.town)];
      if (stateFilter !== 'ALL') {
        list.push(STATE_DEFAULT_LOCATION[stateFilter]);
      }
      if (openJobs.length === 0) list.push('Portland, ME', 'Boston, MA');
      return list;
    }
    if (
      activeView === 'host' &&
      hostTab === 'cleaners' &&
      (cleanerDirectoryMode === 'map' || hostRadiusMiles > 0)
    ) {
      const list = [hostRadiusOriginTown, ...allCleaners.map((c) => c.homeTown)];
      if (stateFilter !== 'ALL') {
        list.push(STATE_DEFAULT_LOCATION[stateFilter]);
      }
      return list;
    }
    return [];
  }, [
    activeView,
    cleanerTab,
    hostTab,
    boardDisplayMode,
    cleanerDirectoryMode,
    radiusMiles,
    hostRadiusMiles,
    radiusOriginTown,
    hostRadiusOriginTown,
    stateFilter,
    openJobs,
    allCleaners,
  ]);

  const { locations: townLocations, loading: loadingLocations } =
    useMaineTownLocations(townsToResolve);

  const cleanerOriginPoint = townLocations[radiusOriginTown];
  const hostOriginPoint = townLocations[hostRadiusOriginTown];

  // Filtered cleaner open job board (honors New England state + city + weekly hours + distance radius)
  const filteredOpenJobs = useMemo(() => {
    return openJobs
      .filter((job) => {
        if (stateFilter !== 'ALL' && getStateFromLocation(job.town) !== stateFilter) return false;
        if (townFilter !== 'All' && job.town !== townFilter) return false;
        if (cleanTypeFilter !== 'all' && job.cleanType !== cleanTypeFilter) return false;
        if (searchText.trim()) {
          const q = searchText.toLowerCase();
          const match =
            job.town.toLowerCase().includes(q) ||
            job.propertyName.toLowerCase().includes(q) ||
            job.notes.toLowerCase().includes(q);
          if (!match) return false;
        }
        if (cleanerWeekdayFilter) {
          const dayKey = getDayKeyFromDate(job.scheduledDate);
          if (dayKey !== cleanerWeekdayFilter) return false;
        }
        if (matchWeeklyHours && cleanerProfile?.availability) {
          const dayKey = getDayKeyFromDate(job.scheduledDate);
          const hours = (cleanerProfile.availability[dayKey] || '').trim().toLowerCase();
          if (hours === 'off' || hours === '') return false;
        }
        if (radiusMiles > 0 && cleanerOriginPoint) {
          const jobPoint = townLocations[job.town];
          if (jobPoint) {
            const dist = computeMilesBetween(cleanerOriginPoint, jobPoint, geometryLib);
            if (dist !== null && dist > radiusMiles) return false;
          }
        }
        return true;
      })
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  }, [
    openJobs,
    stateFilter,
    townFilter,
    cleanTypeFilter,
    searchText,
    cleanerWeekdayFilter,
    matchWeeklyHours,
    cleanerProfile,
    radiusMiles,
    cleanerOriginPoint,
    townLocations,
    geometryLib,
  ]);

  // Filtered solo cleaners for host directory (honors New England state + town + distance radius + min rating)
  const filteredCleaners = useMemo(() => {
    return allCleaners.filter((c) => {
      if (stateFilter !== 'ALL') {
        const homeMatches = getStateFromLocation(c.homeTown) === stateFilter;
        const serviceMatches = c.serviceTowns.some(
          (t) => getStateFromLocation(t) === stateFilter
        );
        if (!homeMatches && !serviceMatches) return false;
      }
      if (
        townFilter !== 'All' &&
        !c.serviceTowns.includes(townFilter) &&
        c.homeTown !== townFilter
      ) {
        return false;
      }
      if (hostRadiusMiles > 0 && hostOriginPoint) {
        const cleanerPt = townLocations[c.homeTown];
        if (cleanerPt) {
          const dist = computeMilesBetween(hostOriginPoint, cleanerPt, geometryLib);
          if (dist !== null && dist > hostRadiusMiles) return false;
        }
      }
      if (minRatingFilter > 0) {
        const summary = ratingSummaryByCleaner[c.uid];
        if (!summary || summary.reviewCount === 0 || summary.averageRating < minRatingFilter) {
          return false;
        }
      }
      if (insuredOnlyFilter && c.insuranceStatus !== 'verified') {
        return false;
      }
      if (cleanerServiceFilter !== 'all') {
        const offered = c.servicesOffered || [];
        if (!offered.includes(cleanerServiceFilter)) return false;
      }
      return true;
    });
  }, [
    allCleaners,
    stateFilter,
    townFilter,
    hostRadiusMiles,
    hostOriginPoint,
    townLocations,
    geometryLib,
    minRatingFilter,
    insuredOnlyFilter,
    cleanerServiceFilter,
    ratingSummaryByCleaner,
  ]);

  const handleSelectStateFilter = useCallback(
    (nextState: NewEnglandStateCode, target: 'board' | 'cleaners') => {
      setStateFilter(nextState);
      if (nextState !== 'ALL') {
        if (townFilter !== 'All' && getStateFromLocation(townFilter) !== nextState) {
          setTownFilter('All');
        }
        if (target === 'board') {
          setRadiusMiles(0);
          if (!radiusOriginTouched) {
            setRadiusOriginTown(STATE_DEFAULT_LOCATION[nextState]);
          }
        } else {
          setHostRadiusMiles(0);
          if (!hostRadiusOriginTouched) {
            setHostRadiusOriginTown(STATE_DEFAULT_LOCATION[nextState]);
          }
        }
      }
    },
    [townFilter, radiusOriginTouched, hostRadiusOriginTouched]
  );

  const openJobExtraLocations = useMemo(
    () => openJobs.map((j) => j.town),
    [openJobs]
  );

  const cleanerDirectoryExtraLocations = useMemo(
    () => allCleaners.flatMap((c) => [c.homeTown, ...c.serviceTowns]),
    [allCleaners]
  );

  const filteredHostJobs = useMemo(() => {
    return hostJobsForCurrentMode
      .filter((j) => {
        if (hostDateFilter && j.scheduledDate !== hostDateFilter) return false;
        if (hostStatusFilter === 'active') {
          return !['paid', 'cancelled', 'expired'].includes(j.status);
        }
        if (hostStatusFilter === 'completed') return j.status === 'paid';
        return true;
      })
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  }, [hostJobsForCurrentMode, hostStatusFilter, hostDateFilter]);

  const myActiveCleanerJobs = useMemo(() => {
    const merged = new Map<string, Job>();
    for (const j of invitedJobs) merged.set(j.id, j);
    for (const j of assignedJobs) merged.set(j.id, j);
    return Array.from(merged.values()).sort((a, b) => {
      const aPending = a.status === 'pending_acceptance' || (a.status === 'open' && Boolean(a.selectedBidId));
      const bPending = b.status === 'pending_acceptance' || (b.status === 'open' && Boolean(b.selectedBidId));
      if (aPending !== bPending) return aPending ? -1 : 1;
      return a.scheduledDate.localeCompare(b.scheduledDate);
    });
  }, [assignedJobs, invitedJobs]);

  const completedCountForMe = useMemo(
    () => assignedJobs.filter((j) => j.status === 'paid' || j.status === 'completed').length,
    [assignedJobs]
  );

  // Cleaner KPI snapshot metrics
  const cleanerNetYtd = useMemo(() => {
    return assignedJobs
      .filter((j) => j.status === 'paid')
      .reduce((sum, j) => sum + computeJobFinancials(j).net, 0);
  }, [assignedJobs]);
  const cleanerHoursStale = daysSinceIso(cleanerProfile?.availabilityUpdatedAt || '') >= 7;

  // Host KPI snapshot metrics
  const hostActiveCount = hostJobsForCurrentMode.filter(
    (j) => !['paid', 'cancelled', 'expired'].includes(j.status)
  ).length;
  const hostSameDayCount = hostJobsForCurrentMode.filter(
    (j) => !['paid', 'cancelled', 'expired'].includes(j.status) && j.urgency === 'same_day'
  ).length;
  const hostReadyToPayCount = hostJobsForCurrentMode.filter(
    (j) => j.status === 'completed'
  ).length;
  const hostSyncedIcalCount = properties.filter(
    (p) => p.propertyType === 'airbnb_str' && p.icalConnected
  ).length;
  const primaryResidentialHome = propertiesForCurrentMode[0] || null;

  // Ordered favorite solo cleaners for the host's "Book Again in Two Clicks" card
  const { favoriteCleaners, starredCleanerIds } = useMemo(() => {
    const dismissedSet = new Set(dismissedFavoriteIds);
    const orderedUids: string[] = [];
    const seen = new Set<string>();
    const addUid = (id?: string) => {
      if (!id || id === uid || seen.has(id) || dismissedSet.has(id)) return;
      seen.add(id);
      orderedUids.push(id);
    };

    // 1. Explicitly pinned favorites first
    for (const id of pinnedFavoriteIds) addUid(id);

    // 2. Default cleaners saved on host's properties (current mode first, then all)
    for (const prop of propertiesForCurrentMode) addUid(prop.defaultCleanerId);
    for (const prop of properties) addUid(prop.defaultCleanerId);

    // 3. Cleaners the host has previously hired or completed cleans with
    const sortedPastJobs = [...hostJobs].sort((a, b) =>
      b.scheduledDate.localeCompare(a.scheduledDate)
    );
    for (const j of sortedPastJobs) {
      if (j.assignedCleanerId) addUid(j.assignedCleanerId);
    }

    // 4. In preview sandbox, ensure a third trusted Southern Maine cleaner is ready if none dismissed
    if (isSandbox && orderedUids.length < 3) {
      for (const c of allCleaners.slice(0, 3)) {
        addUid(c.uid);
        if (orderedUids.length >= 3) break;
      }
    }

    const cleanerMap = new Map<string, CleanerProfile>();
    for (const c of allCleaners) cleanerMap.set(c.uid, c);

    const resolved: CleanerProfile[] = [];
    for (const id of orderedUids) {
      const match = cleanerMap.get(id);
      if (match) resolved.push(match);
    }

    const starredSet = new Set<string>(resolved.map((c) => c.uid));
    for (const id of pinnedFavoriteIds) {
      if (!dismissedSet.has(id)) starredSet.add(id);
    }

    return { favoriteCleaners: resolved, starredCleanerIds: starredSet };
  }, [
    allCleaners,
    dismissedFavoriteIds,
    hostJobs,
    isSandbox,
    pinnedFavoriteIds,
    properties,
    propertiesForCurrentMode,
    uid,
  ]);

  const handleToggleFavoriteCleaner = useCallback(
    (cleanerUid: string) => {
      const isCurrentlyFav = starredCleanerIds.has(cleanerUid);
      if (isCurrentlyFav) {
        const nextPinned = pinnedFavoriteIds.filter((id) => id !== cleanerUid);
        const nextDismissed = Array.from(new Set([...dismissedFavoriteIds, cleanerUid]));
        setPinnedFavoriteIds(nextPinned);
        setDismissedFavoriteIds(nextDismissed);
        persistFavorites(nextPinned, nextDismissed);
      } else {
        const nextPinned = [cleanerUid, ...pinnedFavoriteIds.filter((id) => id !== cleanerUid)];
        const nextDismissed = dismissedFavoriteIds.filter((id) => id !== cleanerUid);
        setPinnedFavoriteIds(nextPinned);
        setDismissedFavoriteIds(nextDismissed);
        persistFavorites(nextPinned, nextDismissed);
      }
    },
    [dismissedFavoriteIds, persistFavorites, pinnedFavoriteIds, starredCleanerIds]
  );

  // Interactive Sandbox Mutation Handlers (so every single workflow works before sign-in)
  const sandboxPropertyActions: SandboxPropertyActions | undefined = isSandbox
    ? {
        createProperty: async (input) => {
          const newProp: Property = {
            id: makeLocalId('sb_prop'),
            hostId: SANDBOX_UID,
            name: input.name.trim(),
            town: input.town,
            streetAddress: input.streetAddress.trim(),
            gateCode: input.gateCode.trim(),
            accessNotes: input.accessNotes.trim(),
            beds: input.beds,
            baths: input.baths,
            sqft: input.sqft,
            propertyType: input.propertyType,
            icalUrl: input.icalUrl || '',
            icalConnected: Boolean(input.icalUrl),
            lastSyncedAt: input.icalUrl ? todayIsoDate(0) : '',
            defaultCleanerId: '',
            defaultCleanerName: '',
            defaultPrice: input.defaultPrice,
          };
          setSandbox((prev) => ({ ...prev, properties: [newProp, ...prev.properties] }));
        },
        syncTurnovers: async (prop: Property, icalUrl: string, events: ParsedTurnoverEvent[]) => {
          const newJobs: Job[] = [];
          const newAccess: Record<string, JobAccessDetails> = {};
          for (const evt of events) {
            const id = makeLocalId('sb_job_ical');
            newJobs.push({
              id,
              hostId: SANDBOX_UID,
              hostName: SANDBOX_USER_NAME,
              propertyId: prop.id,
              propertyName: prop.name,
              town: prop.town,
              beds: prop.beds,
              baths: prop.baths,
              sqft: prop.sqft,
              cleanType: 'turnover',
              scheduledDate: evt.checkoutDate,
              timeWindow: evt.timeWindow,
              urgency: evt.sameDayFlip ? 'same_day' : 'standard',
              postedPrice: prop.defaultPrice,
              agreedPrice: 0,
              platformFeePct: FIELD_LIMITS.flatCleanerFeePct,
              allowBids: true,
              source: 'airbnb_ical',
              guestCheckoutNote: evt.note,
              notes: `Auto-created from Airbnb calendar (${evt.summary}). Strip beds, reset kitchen & baths.`,
              status: 'open',
              assignedCleanerId: '',
              assignedCleanerName: '',
              invitedCleanerId: prop.defaultCleanerId || '',
              onTheWayAt: '',
              arrivedAt: '',
              completedAt: '',
              paidAt: '',
            });
            newAccess[id] = {
              hostId: SANDBOX_UID,
              streetAddress: prop.streetAddress,
              gateCode: prop.gateCode,
              accessNotes: prop.accessNotes,
            };
          }
          setSandbox((prev) => ({
            ...prev,
            properties: prev.properties.map((p) =>
              p.id === prop.id
                ? { ...p, icalUrl, icalConnected: true, lastSyncedAt: todayIsoDate(0) }
                : p
            ),
            jobs: [...newJobs, ...prev.jobs],
            accessByJobId: { ...prev.accessByJobId, ...newAccess },
          }));
        },
        assignDefaultCleaner: async (propId, cleanerId, cleanerName) => {
          setSandbox((prev) => ({
            ...prev,
            properties: prev.properties.map((p) =>
              p.id === propId
                ? { ...p, defaultCleanerId: cleanerId, defaultCleanerName: cleanerName }
                : p
            ),
          }));
        },
        updateDefaultPrice: async (propId, defaultPrice) => {
          setSandbox((prev) => ({
            ...prev,
            properties: prev.properties.map((p) =>
              p.id === propId ? { ...p, defaultPrice } : p
            ),
          }));
        },
        deleteProperty: async (propId) => {
          setSandbox((prev) => ({
            ...prev,
            properties: prev.properties.filter((p) => p.id !== propId),
          }));
        },
      }
    : undefined;

  const handleSandboxCreateJob = async (input: PostJobInput): Promise<string> => {
    const id = makeLocalId('sb_job');
    const cleanPhotos = sanitizePhotoDrafts(input.photos || []);
    const createdPhotos: JobPhoto[] = cleanPhotos.map((p, idx) => ({
      id: makeLocalId('sb_photo'),
      jobId: id,
      hostId: SANDBOX_UID,
      roomLabel: p.roomLabel,
      focusArea: p.focusArea,
      imageDataUrl: p.imageDataUrl,
      sortOrder: idx,
    }));

    const bookingType =
      input.bookingType || (input.invitedCleanerId ? 'direct_request' : 'open_job');
    const targetCleaner = input.invitedCleanerId
      ? allCleaners.find((c) => c.uid === input.invitedCleanerId)
      : undefined;

    let status: Job['status'] = 'open';
    let assignedCleanerId = '';
    let assignedCleanerName = '';
    let agreedPrice = 0;
    let acceptanceExpiresAt = '';
    let confirmedAt = '';
    let slotReservationIds: string[] = [];

    if (bookingType === 'instant_book' && targetCleaner) {
      const eligibility = evaluateInstantBookingEligibility({
        cleaner: targetCleaner,
        town: input.town,
        cleanType: input.cleanType,
        beds: input.beds,
        baths: input.baths,
        sqft: input.sqft,
        scheduledDate: input.scheduledDate,
        timeWindow: input.timeWindow,
        existingConfirmedJobs: sandbox.jobs,
      });
      if (!eligibility.eligible) {
        throw new Error(eligibility.reasons[0] || 'Instant booking is not available for this slot.');
      }
      const { slotIds } = buildSlotReservationPayloads({
        cleanerId: targetCleaner.uid,
        hostId: SANDBOX_UID,
        jobId: id,
        scheduledDate: input.scheduledDate,
        timeWindow: input.timeWindow,
        fallbackDurationMins: eligibility.estimatedMinutes,
      });
      status = 'hired';
      assignedCleanerId = targetCleaner.uid;
      assignedCleanerName = targetCleaner.displayName;
      agreedPrice = input.postedPrice;
      confirmedAt = new Date().toISOString();
      slotReservationIds = slotIds;
    } else if (bookingType === 'direct_request' && input.invitedCleanerId) {
      status = 'pending_acceptance';
      acceptanceExpiresAt = computeAcceptanceExpirationIso(input.scheduledDate, 24);
    }

    const newJob: Job = {
      id,
      hostId: SANDBOX_UID,
      hostName: SANDBOX_USER_NAME,
      propertyId: input.propertyId || '',
      propertyName: input.propertyName,
      town: input.town,
      beds: input.beds,
      baths: input.baths,
      sqft: input.sqft,
      cleanType: input.cleanType,
      scheduledDate: input.scheduledDate,
      timeWindow: input.timeWindow,
      urgency: input.urgency,
      postedPrice: input.postedPrice,
      agreedPrice,
      platformFeePct: FIELD_LIMITS.flatCleanerFeePct,
      allowBids: bookingType === 'open_job' ? input.allowBids : false,
      source: input.source,
      guestCheckoutNote: input.guestCheckoutNote,
      notes: input.notes,
      status,
      bookingType,
      paymentStatus: 'unpaid',
      recurrence: input.recurrence || 'one_time',
      flexibility: input.flexibility || 'exact',
      assignedCleanerId,
      assignedCleanerName,
      invitedCleanerId: input.invitedCleanerId,
      ...(acceptanceExpiresAt ? { acceptanceExpiresAt } : {}),
      ...(confirmedAt ? { confirmedAt } : {}),
      ...(slotReservationIds.length > 0 ? { slotReservationIds } : {}),
      onTheWayAt: '',
      arrivedAt: '',
      completedAt: '',
      paidAt: '',
      photoCount: createdPhotos.length,
      stateCode: input.stateCode || getStateFromLocation(input.town),
      externalBookingUid: input.externalBookingUid,
      feedChannel: input.feedChannel,
    };
    setSandbox((prev) => ({
      ...prev,
      jobs: [newJob, ...prev.jobs],
      accessByJobId: {
        ...prev.accessByJobId,
        [id]: {
          hostId: SANDBOX_UID,
          streetAddress: input.streetAddress,
          gateCode: input.gateCode,
          accessNotes: input.accessNotes,
        },
      },
      photosByJobId:
        createdPhotos.length > 0
          ? { ...prev.photosByJobId, [id]: createdPhotos }
          : prev.photosByJobId,
    }));
    return id;
  };

  const makeSandboxJobActions = (job: Job): SandboxJobActions | undefined => {
    if (!isSandbox) return undefined;
    return {
      accessDetails: sandbox.accessByJobId[job.id] || null,
      bids: sandbox.bidsByJobId[job.id] || [],
      messages: sandbox.messagesByJobId[job.id] || [],
      photos: sandbox.photosByJobId[job.id] || [],
      submitBid: async (targetJob, bidAmount, bidType, message) => {
        const newBid = {
          id: makeLocalId('sb_bid'),
          jobId: targetJob.id,
          cleanerId: SANDBOX_UID,
          cleanerName: sandbox.cleanerProfile.displayName,
          hostId: targetJob.hostId,
          bidAmount,
          bidType,
          message,
          idVerified: sandbox.cleanerProfile.idVerified,
          backgroundChecked: sandbox.cleanerProfile.backgroundCheckStatus === 'verified',
          yearsExperience: sandbox.cleanerProfile.yearsExperience,
          bringsSupplies: sandbox.cleanerProfile.bringsSupplies,
          status: 'pending' as const,
        };
        setSandbox((prev) => ({
          ...prev,
          bidsByJobId: {
            ...prev.bidsByJobId,
            [targetJob.id]: [...(prev.bidsByJobId[targetJob.id] || []), newBid],
          },
        }));
      },
      sendOffer: async (jobId, bid) => {
        const expiresAt = computeAcceptanceExpirationIso(job.scheduledDate, 24);
        setSandbox((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) =>
            j.id === jobId
              ? {
                  ...j,
                  invitedCleanerId: bid.cleanerId,
                  selectedBidId: bid.id,
                  acceptanceExpiresAt: expiresAt,
                }
              : j
          ),
          bidsByJobId: {
            ...prev.bidsByJobId,
            [jobId]: (prev.bidsByJobId[jobId] || []).map((b) =>
              b.id === bid.id ? { ...b, status: 'offer_sent' as const, offerExpiresAt: expiresAt } : b
            ),
          },
        }));
      },
      cleanerAccept: async (targetJob, agreedPrice, bidId) => {
        if (isTimestampExpired(targetJob.acceptanceExpiresAt)) {
          throw new Error('This booking request or offer has expired and can no longer be accepted.');
        }
        const cleanerId = SANDBOX_UID;
        const estimatedMins = estimateCleanMinutes(
          targetJob.beds,
          targetJob.baths,
          targetJob.sqft,
          targetJob.cleanType
        );
        const { slotIds } = buildSlotReservationPayloads({
          cleanerId,
          hostId: targetJob.hostId,
          jobId: targetJob.id,
          scheduledDate: targetJob.scheduledDate,
          timeWindow: targetJob.timeWindow,
          fallbackDurationMins: estimatedMins,
        });
        const existingSlotSet = new Set(
          sandbox.jobs
            .filter(
              (j) =>
                j.id !== targetJob.id &&
                j.assignedCleanerId === cleanerId &&
                ['hired', 'on_the_way', 'arrived'].includes(j.status)
            )
            .flatMap((j) => j.slotReservationIds || [])
        );
        if (slotIds.some((sid) => existingSlotSet.has(sid))) {
          throw new Error(
            `Schedule conflict: you already have a confirmed booking overlapping ${targetJob.scheduledDate} (${targetJob.timeWindow}).`
          );
        }
        const nowIso = new Date().toISOString();
        setSandbox((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) =>
            j.id === targetJob.id
              ? {
                  ...j,
                  assignedCleanerId: cleanerId,
                  assignedCleanerName: prev.cleanerProfile.displayName,
                  agreedPrice,
                  status: 'hired',
                  confirmedAt: nowIso,
                  slotReservationIds: slotIds,
                }
              : j
          ),
          bidsByJobId: {
            ...prev.bidsByJobId,
            [targetJob.id]: (prev.bidsByJobId[targetJob.id] || []).map((b) =>
              b.id === bidId
                ? { ...b, status: 'accepted' as const }
                : b.status === 'pending'
                  ? { ...b, status: 'declined' as const }
                  : b
            ),
          },
        }));
      },
      cleanerDecline: async (targetJob, bidId) => {
        setSandbox((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) => {
            if (j.id !== targetJob.id) return j;
            if (j.status === 'pending_acceptance') {
              return { ...j, status: 'cancelled', declinedAt: new Date().toISOString() };
            }
            return {
              ...j,
              invitedCleanerId: '',
              selectedBidId: '',
              acceptanceExpiresAt: '',
            };
          }),
          bidsByJobId: {
            ...prev.bidsByJobId,
            [targetJob.id]: (prev.bidsByJobId[targetJob.id] || []).map((b) =>
              b.id === (bidId || targetJob.selectedBidId) ? { ...b, status: 'declined' as const } : b
            ),
          },
        }));
      },
      markExpired: async (targetJob, bidId) => {
        setSandbox((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) => {
            if (j.id !== targetJob.id) return j;
            if (j.status === 'pending_acceptance') {
              return { ...j, status: 'expired', expiredAt: new Date().toISOString() };
            }
            return {
              ...j,
              invitedCleanerId: '',
              selectedBidId: '',
              acceptanceExpiresAt: '',
            };
          }),
          bidsByJobId: {
            ...prev.bidsByJobId,
            [targetJob.id]: (prev.bidsByJobId[targetJob.id] || []).map((b) =>
              b.id === (bidId || targetJob.selectedBidId) ? { ...b, status: 'expired' as const } : b
            ),
          },
        }));
      },
      withdrawBid: async (jobId, bidId) => {
        setSandbox((prev) => ({
          ...prev,
          bidsByJobId: {
            ...prev.bidsByJobId,
            [jobId]: (prev.bidsByJobId[jobId] || []).map((b) =>
              b.id === bidId ? { ...b, status: 'withdrawn' as const } : b
            ),
          },
        }));
      },
      updateStatus: async (jobId, next) => {
        const nowLabel = new Date().toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
        });
        const stamp = `${todayIsoDate(0)} ${nowLabel}`;
        setSandbox((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) =>
            j.id === jobId
              ? {
                  ...j,
                  status: next,
                  onTheWayAt: next === 'on_the_way' ? stamp : j.onTheWayAt,
                  arrivedAt: next === 'arrived' ? stamp : j.arrivedAt,
                  completedAt: next === 'completed' ? stamp : j.completedAt,
                }
              : j
          ),
        }));
      },
      releasePayment: async (jobId, tip) => {
        const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const cleanTipAmount =
          tip && Number.isFinite(tip.amount) && tip.amount >= FIELD_LIMITS.tipMin
            ? Math.min(FIELD_LIMITS.tipMax, Math.round(tip.amount * 100) / 100)
            : 0;
        const cleanTipNote = (tip?.note || '').trim().slice(0, FIELD_LIMITS.tipNote);
        setSandbox((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) =>
            j.id === jobId
              ? {
                  ...j,
                  status: 'paid',
                  paidAt: stamp,
                  ...(cleanTipAmount >= FIELD_LIMITS.tipMin
                    ? {
                        tipAmount: cleanTipAmount,
                        tipNote: cleanTipNote,
                        tippedAt: stamp,
                      }
                    : {}),
                }
              : j
          ),
        }));
      },
      sendTip: async (jobId, tipAmount, tipNote = '') => {
        const cleanAmount = Math.min(
          FIELD_LIMITS.tipMax,
          Math.max(FIELD_LIMITS.tipMin, Math.round(tipAmount * 100) / 100)
        );
        const cleanNote = tipNote.trim().slice(0, FIELD_LIMITS.tipNote);
        const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
        setSandbox((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) =>
            j.id === jobId
              ? {
                  ...j,
                  tipAmount: cleanAmount,
                  tipNote: cleanNote,
                  tippedAt: stamp,
                }
              : j
          ),
        }));
      },
      reschedule: async (jobId, input) => {
        setSandbox((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) =>
            j.id === jobId
              ? {
                  ...j,
                  scheduledDate: input.scheduledDate,
                  timeWindow: input.timeWindow,
                  guestCheckoutNote: input.guestCheckoutNote,
                  notes: input.notes,
                  postedPrice: input.postedPrice,
                }
              : j
          ),
        }));
      },
      cancelJob: async (jobId) => {
        setSandbox((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) =>
            j.id === jobId ? { ...j, status: 'cancelled', slotReservationIds: [] } : j
          ),
        }));
      },
      sendMessage: async (jobId, senderRole, text) => {
        const msg = {
          id: makeLocalId('sb_msg'),
          jobId,
          senderId: SANDBOX_UID,
          senderName:
            senderRole === 'cleaner'
              ? sandbox.cleanerProfile.displayName
              : SANDBOX_USER_NAME,
          senderRole,
          text: text.trim(),
          createdAt: new Date().toISOString(),
        };
        setSandbox((prev) => ({
          ...prev,
          messagesByJobId: {
            ...prev.messagesByJobId,
            [jobId]: [...(prev.messagesByJobId[jobId] || []), msg],
          },
        }));
      },
      addPhoto: async (jobId, draft) => {
        setSandbox((prev) => {
          const existingList = prev.photosByJobId[jobId] || [];
          if (existingList.length >= FIELD_LIMITS.jobPhotosMax) return prev;
          const nextPhoto: JobPhoto = {
            id: makeLocalId('sb_photo'),
            jobId,
            hostId: SANDBOX_UID,
            roomLabel: draft.roomLabel.trim().slice(0, FIELD_LIMITS.photoRoomLabel) || 'Room',
            focusArea: draft.focusArea.trim().slice(0, FIELD_LIMITS.photoFocusArea),
            imageDataUrl: draft.imageDataUrl.slice(0, FIELD_LIMITS.photoUrlMax),
            sortOrder: existingList.reduce((max, p) => Math.max(max, p.sortOrder + 1), 0),
          };
          const nextList = [...existingList, nextPhoto];
          return {
            ...prev,
            photosByJobId: { ...prev.photosByJobId, [jobId]: nextList },
            jobs: prev.jobs.map((j) =>
              j.id === jobId ? { ...j, photoCount: nextList.length } : j
            ),
          };
        });
      },
      updatePhoto: async (jobId, photoId, patch) => {
        setSandbox((prev) => ({
          ...prev,
          photosByJobId: {
            ...prev.photosByJobId,
            [jobId]: (prev.photosByJobId[jobId] || []).map((p) =>
              p.id === photoId
                ? {
                    ...p,
                    roomLabel: patch.roomLabel.trim().slice(0, FIELD_LIMITS.photoRoomLabel) || 'Room',
                    focusArea: patch.focusArea.trim().slice(0, FIELD_LIMITS.photoFocusArea),
                    sortOrder: patch.sortOrder,
                  }
                : p
            ),
          },
        }));
      },
      deletePhoto: async (jobId, photoId) => {
        setSandbox((prev) => {
          const nextList = (prev.photosByJobId[jobId] || []).filter((p) => p.id !== photoId);
          return {
            ...prev,
            photosByJobId: { ...prev.photosByJobId, [jobId]: nextList },
            jobs: prev.jobs.map((j) =>
              j.id === jobId ? { ...j, photoCount: nextList.length } : j
            ),
          };
        });
      },
      submitReview: async (submission) => {
        const newReview: CleanerReview = {
          id: job.id,
          jobId: job.id,
          cleanerId: job.assignedCleanerId,
          cleanerName: job.assignedCleanerName || 'Solo Cleaner',
          hostId: SANDBOX_UID,
          hostName: SANDBOX_USER_NAME,
          hostType,
          town: job.town,
          cleanType: job.cleanType,
          completedDate: job.scheduledDate,
          rating: submission.rating,
          thoroughnessRating: submission.thoroughnessRating,
          punctualityRating: submission.punctualityRating,
          communicationRating: submission.communicationRating,
          wouldRebook: submission.wouldRebook,
          comment: submission.comment.trim(),
          isPublished: true,
        };
        setSandbox((prev) => ({
          ...prev,
          reviews: [newReview, ...prev.reviews.filter((r) => r.jobId !== job.id)],
        }));
        return newReview;
      },
      updateAccessDetails: async (jobId, details) => {
        setSandbox((prev) => ({
          ...prev,
          accessByJobId: {
            ...prev.accessByJobId,
            [jobId]: {
              ...(prev.accessByJobId[jobId] || {
                hostId: SANDBOX_UID,
                streetAddress: '',
                gateCode: '',
                accessNotes: '',
              }),
              ...details,
              updatedAt: new Date().toISOString(),
            },
          },
        }));
      },
    };
  };

  const handleOpenRebook = (
    job: Job,
    access: JobAccessDetails | null,
    photos?: JobPhoto[]
  ) => {
    setPostPreset({
      propertyId: job.propertyId,
      propertyName: job.propertyName,
      town: job.town,
      beds: job.beds,
      baths: job.baths,
      sqft: job.sqft,
      cleanType: job.cleanType,
      postedPrice: job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice,
      notes: job.notes,
      invitedCleanerId: job.assignedCleanerId || '',
      access,
      photos: (photos || []).map((p) => ({
        roomLabel: p.roomLabel,
        focusArea: p.focusArea,
        imageDataUrl: p.imageDataUrl,
      })),
    });
    setShowPostModal(true);
  };

  const handleQuickBookProperty = (prop: Property) => {
    setPostPreset({
      propertyId: prop.id,
      propertyName: prop.name,
      town: prop.town,
      beds: prop.beds,
      baths: prop.baths,
      sqft: prop.sqft,
      cleanType: prop.propertyType === 'airbnb_str' ? 'turnover' : 'standard',
      postedPrice: prop.defaultPrice,
      notes: prop.accessNotes,
      invitedCleanerId: prop.defaultCleanerId || '',
      access: {
        hostId: prop.hostId,
        streetAddress: prop.streetAddress,
        gateCode: prop.gateCode,
        accessNotes: prop.accessNotes,
      },
    });
    setShowPostModal(true);
  };

  const handleCustomizeAutoSchedule = (preset: AutoScheduleCustomizePreset) => {
    const prop = preset.property;
    setPostPreset({
      propertyId: prop.id,
      propertyName: prop.name,
      town: prop.town,
      beds: prop.beds,
      baths: prop.baths,
      sqft: prop.sqft,
      cleanType: prop.propertyType === 'airbnb_str' ? 'turnover' : 'standard',
      scheduledDate: preset.scheduledDate,
      timeWindow: preset.timeWindow,
      urgency: preset.urgency,
      guestCheckoutNote: preset.guestCheckoutNote,
      postedPrice: preset.postedPrice,
      notes: prop.accessNotes,
      invitedCleanerId: prop.defaultCleanerId || '',
      access: {
        hostId: prop.hostId,
        streetAddress: prop.streetAddress,
        gateCode: prop.gateCode,
        accessNotes: prop.accessNotes,
      },
    });
    setShowPostModal(true);
  };

  const handleInviteCleaner = (cleaner: CleanerProfile) => {
    const defaultProp = propertiesForCurrentMode[0];
    setPostPreset({
      propertyId: defaultProp?.id,
      propertyName: defaultProp?.name,
      town: defaultProp?.town || cleaner.homeTown,
      beds: defaultProp?.beds,
      baths: defaultProp?.baths,
      sqft: defaultProp?.sqft,
      postedPrice: defaultProp?.defaultPrice,
      invitedCleanerId: cleaner.uid,
      access: defaultProp
        ? {
            hostId: defaultProp.hostId,
            streetAddress: defaultProp.streetAddress,
            gateCode: defaultProp.gateCode,
            accessNotes: defaultProp.accessNotes,
          }
        : undefined,
    });
    setShowPostModal(true);
  };

  const handlePostJobWithQuote = (quotePreset: {
    propertyId?: string;
    propertyName?: string;
    town?: string;
    beds: number;
    baths: number;
    sqft: number;
    cleanType: CleanType;
    postedPrice: number;
    urgency?: JobUrgency;
    notes?: string;
  }) => {
    const matchedProp = properties.find((p) => p.id === quotePreset.propertyId);
    setPostPreset({
      propertyId: quotePreset.propertyId,
      propertyName:
        quotePreset.propertyName ||
        matchedProp?.name ||
        `${quotePreset.beds} Bed / ${quotePreset.baths} Bath Clean`,
      town:
        quotePreset.town ||
        matchedProp?.town ||
        (isStrHost ? 'Kennebunkport, ME' : 'Boston, MA'),
      beds: quotePreset.beds,
      baths: quotePreset.baths,
      sqft: quotePreset.sqft,
      cleanType: quotePreset.cleanType,
      postedPrice: quotePreset.postedPrice,
      urgency: quotePreset.urgency || (isStrHost ? 'same_day' : 'standard'),
      notes: quotePreset.notes || '',
      access: matchedProp
        ? {
            hostId: matchedProp.hostId,
            streetAddress: matchedProp.streetAddress,
            gateCode: matchedProp.gateCode,
            accessNotes: matchedProp.accessNotes,
          }
        : undefined,
    });
    setShowPostModal(true);
  };

  const handleTwoClickBook = async (input: PostJobInput): Promise<string> => {
    const jobId = isSandbox
      ? await handleSandboxCreateJob(input)
      : await createJobWithAccess(uid, displayName, input);
    setHostStatusFilter('active');
    return jobId;
  };

  const openGoogleCalendarModal = (
    focusJobId: string | null = null,
    propertyId: string | null = null
  ) => {
    setGoogleCalendarFocusJobId(focusJobId);
    setGoogleCalendarPropId(propertyId);
    setShowGoogleCalendarModal(true);
  };

  const handleSaveGoogleSyncRule = useCallback(
    (rule: GoogleCalendarSyncRule) => {
      setGcalSyncRules((prev) => {
        const next = [...prev.filter((r) => r.propertyId !== rule.propertyId), rule];
        saveGoogleCalendarSyncRules(uid, next);
        return next;
      });
      if (!isSandbox && uid) {
        void upsertUserCalendarRule(uid, rule);
      }
      const propLabel =
        properties.find((p) => p.id === rule.propertyId)?.name || 'your rental';
      setGcalAutoSyncBanner(
        rule.autoSyncEnabled
          ? `Auto-sync saved for ${propLabel} (${rule.googleCalendarSummary}). New checkouts will import automatically.`
          : `Saved Google Calendar link for ${propLabel}.`
      );
    },
    [uid, isSandbox, properties]
  );

  const handleRemoveGoogleSyncRule = useCallback(
    (propertyId: string) => {
      setGcalSyncRules((prev) => {
        const next = prev.filter((r) => r.propertyId !== propertyId);
        saveGoogleCalendarSyncRules(uid, next);
        return next;
      });
      if (!isSandbox && uid) {
        void deleteUserCalendarRule(uid, propertyId);
      }
    },
    [uid, isSandbox]
  );

  const openIcalSyncModal = (prop?: Property | null) => {
    setIcalSyncPropId(prop?.id || null);
    setShowIcalSyncModal(true);
  };

  const handleSaveIcalSettings = async (
    prop: Property,
    icalUrl: string,
    icalConnected: boolean,
    rules: IcalSyncRuleConfig
  ) => {
    if (isSandbox) {
      setSandbox((prev) => ({
        ...prev,
        properties: prev.properties.map((p) =>
          p.id === prop.id
            ? {
                ...p,
                icalUrl,
                icalConnected,
                lastSyncedAt: todayIsoDate(0),
                defaultPrice: rules.turnoverRate,
                defaultCleanerId: rules.preferredCleanerId,
                defaultCleanerName: rules.preferredCleanerName,
              }
            : p
        ),
      }));
      return;
    }

    await updatePropertyIcal(prop.id, icalUrl, icalConnected);
    if (rules.preferredCleanerId !== prop.defaultCleanerId) {
      await updatePropertyDefaultCleaner(
        prop.id,
        rules.preferredCleanerId,
        rules.preferredCleanerName
      );
    }
    if (rules.turnoverRate !== prop.defaultPrice) {
      await updatePropertyDefaultPrice(prop.id, rules.turnoverRate);
    }
    await loadStaticCollections();
  };

  const handleImportIcalTurnovers = async (
    prop: Property,
    icalUrl: string,
    icalConnected: boolean,
    events: ParsedTurnoverEvent[],
    rules: IcalSyncRuleConfig
  ) => {
    if (isSandbox) {
      const newJobs: Job[] = [];
      const newAccess: Record<string, JobAccessDetails> = {};
      for (const evt of events) {
        const id = makeLocalId('sb_job_ical');
        const pay = evt.sameDayFlip
          ? rules.turnoverRate + rules.sameDayBonus
          : rules.turnoverRate;
        newJobs.push({
          id,
          hostId: SANDBOX_UID,
          hostName: SANDBOX_USER_NAME,
          propertyId: prop.id,
          propertyName: prop.name,
          town: prop.town,
          beds: prop.beds,
          baths: prop.baths,
          sqft: prop.sqft,
          cleanType: 'turnover',
          scheduledDate: evt.checkoutDate,
          timeWindow: evt.timeWindow || rules.defaultTimeWindow,
          urgency: evt.sameDayFlip ? 'same_day' : 'standard',
          postedPrice: pay,
          agreedPrice: 0,
          platformFeePct: FIELD_LIMITS.flatCleanerFeePct,
          allowBids: rules.allowBids,
          source: 'airbnb_ical',
          guestCheckoutNote: evt.note,
          notes: `Auto-imported from ${rules.platform.toUpperCase()} calendar (${evt.summary}).`,
          status: 'open',
          assignedCleanerId: '',
          assignedCleanerName: '',
          invitedCleanerId: rules.preferredCleanerId || '',
          onTheWayAt: '',
          arrivedAt: '',
          completedAt: '',
          paidAt: '',
          stateCode: prop.stateCode || getStateFromLocation(prop.town),
          externalBookingUid: evt.uid,
          feedChannel: rules.platform === 'other' ? 'airbnb' : rules.platform,
        });
        newAccess[id] = {
          hostId: SANDBOX_UID,
          streetAddress: prop.streetAddress,
          gateCode: prop.gateCode,
          accessNotes: prop.accessNotes,
        };
      }
      setSandbox((prev) => ({
        ...prev,
        properties: prev.properties.map((p) =>
          p.id === prop.id
            ? {
                ...p,
                icalUrl,
                icalConnected,
                lastSyncedAt: todayIsoDate(0),
                defaultCleanerId: rules.preferredCleanerId,
                defaultCleanerName: rules.preferredCleanerName,
              }
            : p
        ),
        jobs: [...newJobs, ...prev.jobs],
        accessByJobId: { ...prev.accessByJobId, ...newAccess },
      }));
      setHostTab('jobs');
      setHostStatusFilter('active');
      if (newJobs[0]) setSelectedJobId(newJobs[0].id);
      return;
    }

    await updatePropertyIcal(prop.id, icalUrl, icalConnected);
    if (rules.preferredCleanerId !== prop.defaultCleanerId) {
      await updatePropertyDefaultCleaner(
        prop.id,
        rules.preferredCleanerId,
        rules.preferredCleanerName
      );
    }
    let firstJobId: string | null = null;
    for (const evt of events) {
      const pay = evt.sameDayFlip
        ? rules.turnoverRate + rules.sameDayBonus
        : rules.turnoverRate;
      const createdId = await createJobWithAccess(uid, displayName, {
        propertyId: prop.id,
        propertyName: prop.name,
        town: prop.town,
        beds: prop.beds,
        baths: prop.baths,
        sqft: prop.sqft,
        cleanType: 'turnover',
        scheduledDate: evt.checkoutDate,
        timeWindow: evt.timeWindow || rules.defaultTimeWindow,
        urgency: evt.sameDayFlip ? 'same_day' : 'standard',
        postedPrice: pay,
        allowBids: rules.allowBids,
        source: 'airbnb_ical',
        guestCheckoutNote: evt.note,
        notes: `Auto-imported from ${rules.platform.toUpperCase()} calendar (${evt.summary}).`,
        invitedCleanerId: rules.preferredCleanerId || '',
        streetAddress: prop.streetAddress,
        gateCode: prop.gateCode,
        accessNotes: prop.accessNotes,
        stateCode: prop.stateCode,
        externalBookingUid: evt.uid,
        feedChannel: rules.platform === 'other' ? 'airbnb' : rules.platform,
      });
      if (!firstJobId) firstJobId = createdId;
    }
    await loadStaticCollections();
    setHostTab('jobs');
    setHostStatusFilter('active');
    if (firstJobId) setSelectedJobId(firstJobId);
  };

  const handleImportGoogleCalendarEvents = async (
    inputs: PostJobInput[]
  ): Promise<number> => {
    let firstJobId: string | null = null;
    for (const input of inputs) {
      const jobId = isSandbox
        ? await handleSandboxCreateJob(input)
        : await createJobWithAccess(uid, displayName, input);
      if (!firstJobId) firstJobId = jobId;
    }
    if (!isSandbox) {
      await loadStaticCollections();
    }
    setHostTab('jobs');
    setHostStatusFilter('active');
    if (firstJobId) setSelectedJobId(firstJobId);
    if (inputs.length > 0) {
      setGcalAutoSyncBanner(
        `Imported ${inputs.length} turnover ${inputs.length === 1 ? 'clean' : 'cleans'} from Google Calendar.`
      );
    }
    return inputs.length;
  };

  const runAutomaticGoogleCalendarSync = useCallback(
    async (options?: { force?: boolean }) => {
      if (!calendarAccessToken || autoSyncRunningRef.current || activeView !== 'host') return;
      const enabledRules = gcalSyncRules.filter((r) => {
        if (!r.autoSyncEnabled) return false;
        const prop = properties.find((p) => p.id === r.propertyId);
        return prop?.propertyType === 'airbnb_str';
      });
      if (enabledRules.length === 0) {
        if (options?.force) {
          setGcalAutoSyncBanner(
            'No rental properties have Google Calendar checkout auto-sync enabled yet.'
          );
        }
        return;
      }

      autoSyncRunningRef.current = true;
      setGcalAutoSyncing(true);
      try {
        const existingKeys = new Set<string>();
        for (const j of hostJobs) {
          if (j.status !== 'cancelled' && j.propertyId && j.scheduledDate) {
            existingKeys.add(`${j.propertyId}__${j.scheduledDate}`);
          }
        }

        let totalImported = 0;
        let firstImportedJobId: string | null = null;
        const ruleStats = new Map<string, { count: number; syncedAt: string }>();

        for (const rule of enabledRules) {
          const prop = properties.find(
            (p) => p.id === rule.propertyId && p.propertyType === 'airbnb_str'
          );
          if (!prop) continue;

          const calEvents = await listGoogleCalendarEvents(
            calendarAccessToken,
            rule.googleCalendarId,
            45
          );
          const detected = detectTurnoversFromGoogleEvents(
            calEvents,
            rule.matchMode,
            rule.defaultTimeWindow
          );
          const fresh = detected.filter(
            (t) => !existingKeys.has(`${prop.id}__${t.checkoutDate}`)
          );

          for (const t of fresh) {
            existingKeys.add(`${prop.id}__${t.checkoutDate}`);
            const pay = t.sameDayFlip
              ? rule.turnoverRate + rule.sameDayBonus
              : rule.turnoverRate;
            const input: PostJobInput = {
              propertyId: prop.id,
              propertyName: prop.name,
              town: prop.town,
              beds: prop.beds,
              baths: prop.baths,
              sqft: prop.sqft,
              cleanType: prop.propertyType === 'airbnb_str' ? 'turnover' : 'standard',
              scheduledDate: t.checkoutDate,
              timeWindow: t.timeWindow || rule.defaultTimeWindow,
              urgency: t.sameDayFlip ? 'same_day' : 'standard',
              postedPrice: pay,
              allowBids: rule.allowBids,
              source: 'airbnb_ical',
              guestCheckoutNote: t.sameDayFlip
                ? `Same-day turnover · ${t.summary}`
                : `Google Calendar checkout · ${t.summary}`,
              notes: `Auto-synced from Google Calendar (${rule.googleCalendarSummary}: ${t.summary}).`,
              invitedCleanerId: rule.preferredCleanerId || prop.defaultCleanerId || '',
              streetAddress: prop.streetAddress,
              gateCode: prop.gateCode,
              accessNotes: prop.accessNotes,
              stateCode: prop.stateCode,
              externalBookingUid: t.eventId,
              feedChannel: 'google_calendar',
            };

            const jobId = isSandbox
              ? await handleSandboxCreateJob(input)
              : await createJobWithAccess(uid, displayName, input);
            totalImported += 1;
            if (!firstImportedJobId) firstImportedJobId = jobId;
          }

          ruleStats.set(rule.propertyId, {
            count: fresh.length,
            syncedAt: todayIsoDate(0),
          });
        }

        if (ruleStats.size > 0) {
          setGcalSyncRules((prev) => {
            const next = prev.map((r) => {
              const stat = ruleStats.get(r.propertyId);
              if (!stat) return r;
              const updatedRule: GoogleCalendarSyncRule = {
                ...r,
                lastSyncedAt: stat.syncedAt,
                lastImportedCount: stat.count,
              };
              if (!isSandbox && uid) {
                void upsertUserCalendarRule(uid, updatedRule);
              }
              return updatedRule;
            });
            saveGoogleCalendarSyncRules(uid, next);
            return next;
          });
        }

        if (!isSandbox && totalImported > 0) {
          await loadStaticCollections();
        }

        if (totalImported > 0) {
          if (firstImportedJobId) setSelectedJobId(firstImportedJobId);
          setGcalAutoSyncBanner(
            `Automatically synced ${totalImported} new turnover ${
              totalImported === 1 ? 'clean' : 'cleans'
            } from Google Calendar.`
          );
        } else if (options?.force) {
          setGcalAutoSyncBanner(
            'Google Calendar checked — all upcoming turnovers are already scheduled in Linx.'
          );
        }
      } catch (err) {
        if (err instanceof GoogleCalendarAuthError) {
          disconnectGoogleCalendar();
          setGcalAutoSyncBanner(err.message);
        } else if (options?.force) {
          setGcalAutoSyncBanner(
            err instanceof Error
              ? err.message
              : 'Could not sync Google Calendar right now.'
          );
        }
      } finally {
        autoSyncRunningRef.current = false;
        setGcalAutoSyncing(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calendarAccessToken, activeView, hostType, gcalSyncRules, hostJobs, properties, isSandbox, uid, displayName]
  );

  useEffect(() => {
    if (!calendarAccessToken || activeView !== 'host' || loadingData) return;
    if (properties.length === 0) return;
    if (
      !gcalSyncRules.some(
        (r) =>
          r.autoSyncEnabled &&
          properties.some((p) => p.id === r.propertyId && p.propertyType === 'airbnb_str')
      )
    ) {
      return;
    }
    if (autoSyncedTokenRef.current === calendarAccessToken) return;
    autoSyncedTokenRef.current = calendarAccessToken;
    void runAutomaticGoogleCalendarSync();
  }, [
    calendarAccessToken,
    activeView,
    hostType,
    loadingData,
    properties,
    gcalSyncRules,
    runAutomaticGoogleCalendarSync,
  ]);

  const handleCustomizeQuickBook = (
    cleaner: CleanerProfile,
    prop?: Property,
    lastJob?: Job
  ) => {
    const targetProp = prop || propertiesForCurrentMode[0];
    setPostPreset({
      propertyId: targetProp?.id,
      propertyName: targetProp?.name || lastJob?.propertyName,
      town: targetProp?.town || lastJob?.town || cleaner.homeTown,
      beds: targetProp?.beds ?? lastJob?.beds,
      baths: targetProp?.baths ?? lastJob?.baths,
      sqft: targetProp?.sqft ?? lastJob?.sqft,
      cleanType:
        hostType === 'str_host' ? 'turnover' : lastJob?.cleanType || 'standard',
      postedPrice:
        lastJob && (lastJob.agreedPrice > 0 || lastJob.postedPrice > 0)
          ? lastJob.agreedPrice > 0
            ? lastJob.agreedPrice
            : lastJob.postedPrice
          : targetProp?.defaultPrice,
      notes: lastJob?.notes || targetProp?.accessNotes,
      invitedCleanerId: cleaner.uid,
      access: targetProp
        ? {
            hostId: targetProp.hostId,
            streetAddress: targetProp.streetAddress,
            gateCode: targetProp.gateCode,
            accessNotes: targetProp.accessNotes,
          }
        : undefined,
    });
    setShowPostModal(true);
  };

  const handleApplyBackgroundCheckVerification = async (patch: {
    backgroundCheckStatus: 'none' | 'pending';
  }) => {
    if (isSandbox) {
      setSandbox((prev) => ({
        ...prev,
        cleanerProfile: {
          ...prev.cleanerProfile,
          backgroundCheckStatus: patch.backgroundCheckStatus,
        },
      }));
      return;
    }

    await updateCleanerVerificationStatus(
      uid,
      Boolean(firestoreCleanerProfile),
      {
        displayName,
        homeTown: cleanerProfile?.homeTown || 'Portland, ME',
      },
      patch
    );
    await Promise.all([refreshCleanerProfile(), loadStaticCollections()]);
  };

  const handleApplyInsuranceVerification = async (patch: {
    insuranceStatus: 'none' | 'pending';
    insuranceCarrier: string;
    insurancePolicyNumber: string;
    insuranceCoverageLimit: string;
    insuranceBonded: boolean;
    insuranceBondAmount: string;
    insuranceExpiresAt: string;
    insuranceCertificateUrl: string;
    insuranceVerifiedAt: '';
  }) => {
    if (isSandbox) {
      setSandbox((prev) => ({
        ...prev,
        cleanerProfile: {
          ...prev.cleanerProfile,
          insuranceStatus: patch.insuranceStatus,
          insuranceCarrier: patch.insuranceCarrier,
          insurancePolicyNumber: patch.insurancePolicyNumber,
          insuranceCoverageLimit: patch.insuranceCoverageLimit,
          insuranceBonded: patch.insuranceBonded,
          insuranceBondAmount: patch.insuranceBondAmount,
          insuranceExpiresAt: patch.insuranceExpiresAt,
          insuranceCertificateUrl: patch.insuranceCertificateUrl,
          insuranceVerifiedAt: '',
        },
      }));
      return;
    }

    await updateCleanerInsuranceVerification(
      uid,
      Boolean(firestoreCleanerProfile),
      {
        displayName,
        homeTown: cleanerProfile?.homeTown || 'Portland, ME',
      },
      patch
    );
    await Promise.all([refreshCleanerProfile(), loadStaticCollections()]);
  };

  const openMessagingDrawer = useCallback((focusJobId: string | null = null) => {
    setMessagingFocusJobId(focusJobId);
    setShowMessagingDrawer(true);
  }, []);

  const handleMarkThreadRead = useCallback(
    (jobId: string) => {
      if (!uid || !jobId) return;
      const now = Date.now();
      setChatReadMap((prev) => {
        if ((prev[jobId] || 0) >= now - 500) return prev;
        const next = { ...prev, [jobId]: now };
        saveChatReadMap(uid, next);
        return next;
      });
    },
    [uid]
  );

  const handleSendDrawerMessage = useCallback(
    async (job: Job, senderRole: 'host' | 'cleaner', text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      if (isSandbox) {
        const msg: JobMessage = {
          id: makeLocalId('sb_msg'),
          jobId: job.id,
          senderId: SANDBOX_UID,
          senderName:
            senderRole === 'cleaner'
              ? sandbox.cleanerProfile.displayName
              : SANDBOX_USER_NAME,
          senderRole,
          text: trimmed,
          createdAt: new Date().toISOString(),
        };
        setSandbox((prev) => ({
          ...prev,
          messagesByJobId: {
            ...prev.messagesByJobId,
            [job.id]: [...(prev.messagesByJobId[job.id] || []), msg],
          },
        }));
      } else {
        const senderDisplay =
          senderRole === 'cleaner'
            ? cleanerProfile?.displayName || displayName
            : displayName;
        await sendJobMessage(job.id, uid, senderDisplay, senderRole, trimmed);
      }
      handleMarkThreadRead(job.id);
    },
    [
      isSandbox,
      sandbox.cleanerProfile.displayName,
      cleanerProfile?.displayName,
      displayName,
      uid,
      handleMarkThreadRead,
    ]
  );

  const handleDrawerAdvanceStatus = useCallback(
    async (job: Job, next: 'on_the_way' | 'arrived' | 'completed') => {
      if (isSandbox) {
        const nowLabel = new Date().toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
        });
        const stamp = `${todayIsoDate(0)} ${nowLabel}`;
        setSandbox((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  status: next,
                  onTheWayAt: next === 'on_the_way' ? stamp : j.onTheWayAt,
                  arrivedAt: next === 'arrived' ? stamp : j.arrivedAt,
                  completedAt: next === 'completed' ? stamp : j.completedAt,
                }
              : j
          ),
        }));
      } else {
        await updateJobExecutionStatus(job.id, next);
      }

      if (next === 'on_the_way' || next === 'arrived') {
        dispatchSimulatedSms({ ...job, status: next }, next);
      }
    },
    [isSandbox, dispatchSimulatedSms]
  );

  const handleOpenJobFromDrawer = useCallback(
    (job: Job) => {
      if (isSandbox && job.hostId === uid && job.assignedCleanerId !== uid) {
        setSandboxView('host');
        setHostTab('jobs');
        setHostStatusFilter('all');
      } else if (isSandbox && job.assignedCleanerId === uid && job.hostId !== uid) {
        setSandboxView('cleaner');
        setCleanerTab('my_jobs');
      } else if (activeView === 'host') {
        setHostTab('jobs');
        setHostStatusFilter('all');
      } else {
        setCleanerTab(job.status === 'open' ? 'board' : 'my_jobs');
      }
      setSelectedJobId(job.id);
      setShowMessagingDrawer(false);
    },
    [uid, isSandbox, activeView]
  );

  const hasStrProperties =
    properties.some((p) => p.propertyType === 'airbnb_str') || hostType === 'str_host';
  const isStrHost = activeView === 'host' && hasStrProperties;

  const selectPersonaAndClose = (next: WorkspacePersona) => {
    setHostDateFilter(null);
    setCleanerWeekdayFilter(null);
    handleSelectPersona(next);
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      {/* Modern No-Sidebar Floating Glass Top Bar */}
      <header className="sticky top-0 z-30 bg-glass backdrop-blur-2xl border-b border-line">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Left Zone: Brand Wordmark + Clean 2-Way Toggle (Only when account has both roles or previewing) */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={onReturnHome}
              className="inline-flex items-center gap-2 hover:opacity-85 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="w-8 h-8 rounded-xl bg-cta text-cta-ink linx-wordmark font-semibold text-sm flex items-center justify-center shadow-[0_2px_10px_-2px_rgba(37,99,235,0.4)]">
                L
              </span>
              <span className="linx-wordmark text-lg font-semibold text-ink">
                Linx
              </span>
            </button>

            {isSandbox && (
              <div
                role="group"
                aria-label="Switch preview workspace"
                className="inline-flex items-center gap-0.5 p-1 bg-surface-muted/85 border border-line rounded-full"
              >
                <button
                  type="button"
                  onClick={() => selectPersonaAndClose(hostType)}
                  className={`px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-full transition-all whitespace-nowrap cursor-pointer ${
                    activeView === 'host'
                      ? 'bg-surface-solid text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Customer
                </button>
                <button
                  type="button"
                  onClick={() => selectPersonaAndClose('cleaner')}
                  className={`px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-full transition-all whitespace-nowrap cursor-pointer ${
                    activeView === 'cleaner'
                      ? 'bg-surface-solid text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Cleaner
                </button>
              </div>
            )}
          </div>

          {/* Center Zone: Floating Glass Pill Workspace Navigation (Desktop) */}
          <nav
            aria-label="Workspace navigation"
            className="hidden lg:flex items-center gap-1 p-1 bg-surface-muted/80 backdrop-blur-md border border-line-soft rounded-full"
          >
            {activeView === 'cleaner' ? (
              <>
                <TopNavPill
                  active={cleanerTab === 'board'}
                  onClick={() => {
                    setCleanerTab('board');
                    setSelectedJobId(null);
                  }}
                  label="Open Board"
                  count={filteredOpenJobs.length}
                />
                <TopNavPill
                  active={cleanerTab === 'my_jobs'}
                  onClick={() => {
                    setCleanerTab('my_jobs');
                    setSelectedJobId(null);
                  }}
                  label="My Jobs"
                  count={myActiveCleanerJobs.length}
                />
                <TopNavPill
                  active={cleanerTab === 'profile'}
                  onClick={() => {
                    setCleanerTab('profile');
                    setSelectedJobId(null);
                  }}
                  label="Profile & Hours"
                />
                <TopNavPill
                  active={cleanerTab === 'ledger'}
                  onClick={() => {
                    setCleanerTab('ledger');
                    setSelectedJobId(null);
                  }}
                  label="Earnings"
                />
              </>
            ) : (
              <>
                <TopNavPill
                  active={hostTab === 'jobs'}
                  onClick={() => {
                    setHostTab('jobs');
                    setSelectedJobId(null);
                  }}
                  label="Dashboard"
                  count={hostActiveCount}
                />
                <TopNavPill
                  active={hostTab === 'properties'}
                  onClick={() => {
                    setHostTab('properties');
                    setSelectedJobId(null);
                  }}
                  label="Properties"
                  count={properties.length}
                />
                <TopNavPill
                  active={hostTab === 'cleaners'}
                  onClick={() => {
                    setHostTab('cleaners');
                    setSelectedJobId(null);
                  }}
                  label="Cleaners"
                  count={allCleaners.length}
                />
                <TopNavPill
                  active={hostTab === 'ledger'}
                  onClick={() => {
                    setHostTab('ledger');
                    setSelectedJobId(null);
                  }}
                  label="Payments"
                />
              </>
            )}
          </nav>

          {/* Right Zone: Clean Utilities + Primary CTA + Account */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openMessagingDrawer(null)}
              title="In-app Job Messages"
              aria-label="Open in-app messaging drawer"
              className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 xl:px-3 text-xs font-semibold text-ink bg-surface/85 backdrop-blur-md border border-line rounded-full hover:border-accent-line transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span className="hidden xl:inline">Chat</span>
              {totalUnreadMessages > 0 && (
                <span className="font-mono tabular-nums text-[#EA580C] dark:text-[#FB923C] font-bold">
                  {totalUnreadMessages}
                </span>
              )}
            </button>

            {activeView === 'cleaner' && !isSandbox && (
              <button
                type="button"
                onClick={() => setShowBgCheckModal(true)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-full active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  cleanerProfile?.backgroundCheckStatus === 'verified'
                    ? 'bg-[#ECFDF5]/90 dark:bg-emerald-950/50 border border-[#BBF7D0] dark:border-emerald-800/60 text-[#059669] dark:text-emerald-400 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50'
                    : cleanerProfile?.backgroundCheckStatus === 'pending' ||
                        bgCheckRecord?.status === 'pending'
                      ? 'bg-[#FFF7ED]/90 dark:bg-orange-950/50 border border-[#FED7AA] dark:border-orange-800/60 text-[#C26B12] dark:text-orange-300 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/50'
                      : 'text-ink bg-surface/85 border border-line hover:border-accent-line'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {cleanerProfile?.backgroundCheckStatus === 'verified'
                    ? 'Verified'
                    : cleanerProfile?.backgroundCheckStatus === 'pending' ||
                        bgCheckRecord?.status === 'pending'
                      ? 'Pending'
                      : 'Screening'}
                </span>
              </button>
            )}

            {activeView === 'host' && (
              <button
                type="button"
                onClick={() => {
                  setPostPreset(undefined);
                  setShowPostModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full active:scale-[0.98] shadow-[0_2px_12px_-2px_rgba(37,99,235,0.4)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Post Clean</span>
              </button>
            )}

            {isSandbox ? (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => onOpenAuthModal('signup', currentPersona)}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink bg-surface/85 backdrop-blur-md border border-line hover:border-accent-line rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                <span>Sign In</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 shrink-0">
                {isPlatformAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowAdminModal(true)}
                    title="Linx Operations Console"
                    className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-accent bg-accent-soft border border-accent-line rounded-full hover:bg-cta hover:text-cta-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Admin</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAccountModal(true)}
                  title={`${displayName} · Account Settings`}
                  aria-label="Account settings"
                  className="w-9 h-9 rounded-full bg-surface-solid border border-line hover:border-accent text-accent font-display font-bold text-xs flex items-center justify-center transition-colors cursor-pointer"
                >
                  {displayName.slice(0, 1).toUpperCase()}
                </button>
                <button
                  type="button"
                  onClick={() => void logout()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="hidden sm:inline-flex p-2 text-ink-secondary hover:text-[#DC2626] dark:hover:text-red-400 rounded-full hover:bg-[#FEF2F2] dark:hover:bg-red-950/50 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Demo Preview Strip (Only when exploring before sign-in) */}
      {isSandbox && (
        <div className="bg-amber-50/80 dark:bg-amber-950/30 backdrop-blur-md border-b border-amber-200/60 dark:border-amber-800/40">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 font-bold rounded-full text-[11px] uppercase tracking-wide shrink-0">
                Demo
              </span>
              <span className="text-ink-secondary">
                Sample data · Sign in to save real bookings
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const fresh = createInitialSandboxState();
                  setSandbox(fresh);
                  setSelectedJobId(null);
                  setHostDateFilter(null);
                  setCleanerWeekdayFilter(null);
                  firedSmsKeysRef.current.clear();
                  setActiveToastSms(null);
                  setSmsHistory(buildInitialSmsHistoryFromJobs(fresh.jobs, smsPrefs));
                  clearBackgroundCheckRecord(SANDBOX_UID);
                  setBgCheckRecord(null);
                }}
                className="text-ink-muted hover:text-ink font-medium whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                disabled={signingIn}
                onClick={() => onOpenAuthModal('signup', currentPersona)}
                className="font-semibold text-accent hover:underline whitespace-nowrap cursor-pointer"
              >
                Create account →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Full-Bleed Bento Workspace Canvas */}
      <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-28 lg:pb-12">
        {/* CLEANER: OPEN JOB BOARD COCKPIT */}
        {activeView === 'cleaner' && cleanerTab === 'board' && (
          <div className="space-y-6">
            <CleanerCockpitBento
              netYtd={cleanerNetYtd}
              matchingOpenCount={filteredOpenJobs.length}
              activeHiredCount={myActiveCleanerJobs.filter((j) => j.status !== 'paid').length}
              hoursStale={cleanerHoursStale}
              availability={cleanerProfile?.availability}
              openJobs={openJobs}
              selectedWeekdayFilter={cleanerWeekdayFilter}
              googleCalendarConnected={calendarConnected}
              unreadMessagesCount={totalUnreadMessages}
              unreadSmsCount={unreadSmsCount}
              onSelectWeekdayFilter={setCleanerWeekdayFilter}
              onOpenMyJobs={() => {
                setCleanerTab('my_jobs');
                setSelectedJobId(null);
              }}
              onOpenProfile={() => {
                setCleanerTab('profile');
                setSelectedJobId(null);
              }}
              onOpenGoogleCalendar={() => openGoogleCalendarModal(null)}
              onOpenSmsInbox={handleOpenSmsInbox}
              onOpenMessagingDrawer={() => openMessagingDrawer(null)}
              onOpenLedger={() => {
                setCleanerTab('ledger');
                setSelectedJobId(null);
              }}
              insuranceStatus={cleanerProfile?.insuranceStatus}
              onOpenInsurance={() => {
                setSelectedViewerCleaner(null);
                setShowInsuranceModal(true);
              }}
            />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-xl sm:text-2xl font-semibold text-ink">
                  Open Jobs
                </h1>

                <div className="flex flex-wrap items-center gap-2.5">
                  <label
                    className={`inline-flex items-center gap-2 text-xs font-semibold rounded-full px-3.5 py-2 border cursor-pointer whitespace-nowrap transition-colors ${
                      matchWeeklyHours
                        ? 'bg-accent-soft border-accent text-ink'
                        : 'glass-panel border-line text-ink-secondary hover:text-ink'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={matchWeeklyHours}
                      onChange={(e) => setMatchWeeklyHours(e.target.checked)}
                      className="accent-accent"
                    />
                    <span>Match my hours</span>
                  </label>

                  <div
                    role="group"
                    aria-label="Job board display mode"
                    className="inline-flex items-center gap-1 p-1 bg-surface-muted/80 backdrop-blur-md border border-line-soft rounded-full"
                  >
                    <button
                      type="button"
                      onClick={() => setBoardDisplayMode('list')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                        boardDisplayMode === 'list'
                          ? 'bg-surface-solid text-ink shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>List</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBoardDisplayMode('map')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                        boardDisplayMode === 'map'
                          ? 'bg-surface-solid text-ink shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Map</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Single-Row Interactive Filter Toolbar */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search town or home..."
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full w-full sm:w-48 focus:outline-none focus:border-accent"
                />
                <select
                  aria-label="Filter jobs by New England state"
                  value={stateFilter}
                  onChange={(e) =>
                    handleSelectStateFilter(e.target.value as NewEnglandStateCode, 'board')
                  }
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                >
                  {NEW_ENGLAND_STATES.map((st) => {
                    const count =
                      st.code === 'ALL'
                        ? openJobs.length
                        : openJobs.filter((j) => getStateFromLocation(j.town) === st.code).length;
                    return (
                      <option key={st.code} value={st.code}>
                        {st.code === 'ALL' ? `All States (${count})` : `${st.label} (${count})`}
                      </option>
                    );
                  })}
                </select>
                <select
                  aria-label="Filter by city or town"
                  value={townFilter}
                  onChange={(e) => {
                    const nextTown = e.target.value;
                    setTownFilter(nextTown);
                    if (nextTown !== 'All') {
                      setRadiusMiles(0);
                      const townState = getStateFromLocation(nextTown) as NewEnglandStateCode;
                      if (
                        stateFilter !== 'ALL' &&
                        townState !== stateFilter &&
                        NEW_ENGLAND_STATES.some((s) => s.code === townState)
                      ) {
                        setStateFilter(townState);
                      }
                    }
                  }}
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                >
                  <option value="All">
                    {stateFilter === 'ALL' ? 'All towns' : `${getStateLabel(stateFilter)} towns`}
                  </option>
                  <NewEnglandTownOptions
                    stateFilter={stateFilter}
                    extraLocations={openJobExtraLocations}
                  />
                </select>
                <select
                  aria-label="Filter by clean type"
                  value={cleanTypeFilter}
                  onChange={(e) => setCleanTypeFilter(e.target.value)}
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                >
                  <option value="all">All types</option>
                  <option value="turnover">Guest Turnover</option>
                  <option value="standard">Standard Clean</option>
                  <option value="deep">Deep Clean</option>
                  <option value="move_out">Move-Out Clean</option>
                </select>
                <select
                  aria-label="Base city or town for distance radius"
                  value={radiusOriginTown}
                  onChange={(e) => {
                    setRadiusOriginTouched(true);
                    setRadiusOriginTown(e.target.value);
                  }}
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                >
                  <NewEnglandTownOptions extraLocations={openJobExtraLocations} />
                </select>
                <select
                  aria-label="Maximum distance radius in miles"
                  value={radiusMiles}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setRadiusMiles(next);
                    if (next > 0) {
                      setTownFilter('All');
                      setStateFilter('ALL');
                    }
                  }}
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full font-mono tabular-nums focus:outline-none focus:border-accent"
                >
                  {RADIUS_OPTIONS_MILES.map((mi) => (
                    <option key={mi} value={mi}>
                      {mi === 0 ? 'Any distance' : `≤ ${mi} mi`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className={selectedJob ? 'xl:col-span-7' : 'xl:col-span-12'}>
                  {boardDisplayMode === 'map' ? (
                    <div className="space-y-4">
                      {!loadingData && filteredOpenJobs.length === 0 && (
                        <div className="glass-panel rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
                          <span>
                            No open jobs match your current filters
                            {stateFilter !== 'ALL' ? ` in ${getStateLabel(stateFilter)}` : ''}
                            {radiusMiles > 0
                              ? ` within ${radiusMiles} mi of ${radiusOriginTown}`
                              : ''}
                            .
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {(stateFilter !== 'ALL' || townFilter !== 'All') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStateFilter('ALL');
                                  setTownFilter('All');
                                }}
                                className="px-3 py-1.5 font-medium text-ink bg-surface-subtle border border-line-strong rounded-lg cursor-pointer"
                              >
                                Show all New England
                              </button>
                            )}
                            {radiusMiles > 0 && (
                              <button
                                type="button"
                                onClick={() => setRadiusMiles(0)}
                                className="px-3 py-1.5 font-medium text-ink bg-surface-subtle border border-line-strong rounded-lg cursor-pointer"
                              >
                                Clear radius
                              </button>
                            )}
                            {matchWeeklyHours && (
                              <button
                                type="button"
                                onClick={() => setMatchWeeklyHours(false)}
                                className="px-3 py-1.5 font-medium text-ink bg-surface-subtle border border-line-strong rounded-lg cursor-pointer"
                              >
                                Show All Days
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <SouthernMaineMap
                        mode="jobs"
                        jobs={filteredOpenJobs}
                        townLocations={townLocations}
                        loadingLocations={loadingLocations}
                        originTown={radiusOriginTown}
                        radiusMiles={radiusMiles}
                        selectedJobId={selectedJobId}
                        onSelectJob={(job) => setSelectedJobId(job.id)}
                        onSelectOriginTown={(t) => {
                          setRadiusOriginTouched(true);
                          setRadiusOriginTown(t);
                        }}
                      />
                    </div>
                  ) : loadingData ? (
                    <div className="glass-panel rounded-3xl p-8 text-sm text-ink-muted">
                      Loading open jobs...
                    </div>
                  ) : filteredOpenJobs.length === 0 ? (
                    <div className="glass-panel rounded-3xl p-10 text-center space-y-3">
                      <p className="text-base font-semibold text-ink">
                        No open jobs match your current filter
                      </p>
                      <p className="text-sm text-ink-muted max-w-md mx-auto">
                        Widen your state, city, or distance filters to see more jobs.
                      </p>
                      <div className="flex flex-wrap justify-center gap-3 pt-1">
                        {(stateFilter !== 'ALL' || townFilter !== 'All' || searchText.trim()) && (
                          <button
                            type="button"
                            onClick={() => {
                              setStateFilter('ALL');
                              setTownFilter('All');
                              setSearchText('');
                            }}
                            className="px-4 py-2 text-xs font-medium text-ink bg-surface-subtle border border-line-strong rounded-full cursor-pointer"
                          >
                            Show All New England
                          </button>
                        )}
                        {radiusMiles > 0 && (
                          <button
                            type="button"
                            onClick={() => setRadiusMiles(0)}
                            className="px-4 py-2 text-xs font-medium text-ink bg-surface-subtle border border-line-strong rounded-full cursor-pointer"
                          >
                            Any Distance
                          </button>
                        )}
                        {matchWeeklyHours && (
                          <button
                            type="button"
                            onClick={() => setMatchWeeklyHours(false)}
                            className="px-4 py-2 text-xs font-medium text-ink bg-surface-subtle border border-line-strong rounded-full cursor-pointer"
                          >
                            Show All Days
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="glass-panel rounded-3xl overflow-hidden divide-y divide-line-soft">
                      {filteredOpenJobs.map((job) => {
                        const distMiles =
                          cleanerOriginPoint && townLocations[job.town]
                            ? computeMilesBetween(
                                cleanerOriginPoint,
                                townLocations[job.town],
                                geometryLib
                              )
                            : null;
                        const estMinutes = estimateCleanMinutes(
                          job.beds,
                          job.baths,
                          job.sqft,
                          job.cleanType
                        );
                        const estDurationLabel = formatDurationMinutes(estMinutes);
                        const cleanerNetUsd =
                          Math.round(
                            job.postedPrice * (1 - job.platformFeePct / 100) * 100
                          ) / 100;
                        const estHourlyNetUsd = Math.round(
                          cleanerNetUsd / Math.max(1, estMinutes / 60)
                        );
                        const isRecurringOrTurnover =
                          job.cleanType === 'turnover' || job.source === 'airbnb_ical';
                        return (
                          <button
                            key={job.id}
                            type="button"
                            onClick={() => setSelectedJobId(job.id)}
                            className={`w-full text-left p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors cursor-pointer ${
                              selectedJobId === job.id ? 'bg-accent-soft' : 'hover:bg-surface-subtle'
                            }`}
                          >
                            <div className="space-y-1.5 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                                <span className="font-semibold text-ink">{job.town}</span>
                                {distMiles !== null && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums text-accent">
                                      {distMiles} mi from {radiusOriginTown}
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>{CLEAN_TYPE_LABELS[job.cleanType]}</span>
                                <span aria-hidden="true">·</span>
                                <span className="text-ink-secondary font-medium">
                                  {isRecurringOrTurnover ? 'Turnover / Recurring' : 'One-Time'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    job.urgency === 'rush'
                                      ? 'text-[#DC2626] dark:text-red-400 font-medium'
                                      : job.urgency === 'same_day'
                                        ? 'text-[#EA580C] dark:text-[#FB923C] font-medium'
                                        : 'text-ink-muted'
                                  }
                                >
                                  {URGENCY_LABELS[job.urgency]}
                                </span>
                                {job.invitedCleanerId === uid && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-accent font-semibold">
                                      Direct invite
                                    </span>
                                  </>
                                )}
                              </div>

                              <p className="text-base font-semibold text-ink truncate">
                                {job.propertyName}
                              </p>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-ink-muted">
                                <span className="text-ink">
                                  {job.beds} bd · {job.baths} ba · {job.sqft.toLocaleString()} sqft
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="text-accent font-medium">
                                  Est. ~{estDurationLabel}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {formatReadableDate(job.scheduledDate)} · {job.timeWindow}
                                </span>
                                {(job.photoCount || 0) > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-sans inline-flex items-center gap-1 text-accent font-medium">
                                      <Camera className="w-3 h-3 inline" aria-hidden="true" />
                                      {job.photoCount} {job.photoCount === 1 ? 'photo' : 'photos'}
                                    </span>
                                  </>
                                )}
                              </div>

                              {job.notes && (
                                <p className="text-xs text-ink-secondary line-clamp-1 pt-0.5">
                                  {job.notes}
                                </p>
                              )}
                            </div>

                            <div className="sm:text-right shrink-0 space-y-0.5 sm:pl-4 sm:border-l border-line-soft">
                              <p className="font-mono tabular-nums text-lg font-semibold text-ink leading-tight">
                                ${job.postedPrice}
                              </p>
                              <p className="font-mono tabular-nums text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                Net ${cleanerNetUsd.toFixed(2).replace(/\.00$/, '')}{' '}
                                <span className="font-normal text-ink-muted">
                                  (~${estHourlyNetUsd}/hr)
                                </span>
                              </p>
                              <p className="text-[11px] font-semibold text-accent pt-0.5">
                                {job.allowBids
                                  ? 'Open to quotes · Apply or Quote'
                                  : 'Fixed price · Claim Job'}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {selectedJob && (
                  <div className="xl:col-span-5">
                    <JobDetailPanel
                      job={selectedJob}
                      currentUid={uid}
                      currentUserName={displayName}
                      activeView={activeView}
                      hostType={hostType}
                      cleanerProfile={cleanerProfile}
                      availableCleaners={allCleaners}
                      existingReview={reviewByJobId.get(selectedJob.id) || null}
                      cleanerSummariesByUid={ratingSummaryByCleaner}
                      smsNotifications={smsByJobId[selectedJob.id] || []}
                      smsPrefs={smsPrefs}
                      isPendingServerSync={pendingJobIds.has(selectedJob.id)}
                      onStatusSmsTriggered={(targetJob, evt) =>
                        dispatchSimulatedSms(targetJob, evt)
                      }
                      onOpenSmsSettings={handleOpenSmsInbox}
                      onSimulateJobSms={(targetJob, evt) =>
                        dispatchSimulatedSms(targetJob, evt, { isPreviewTest: true })
                      }
                      onOpenGoogleCalendarForJob={(jobId) => openGoogleCalendarModal(jobId)}
                      onOpenMessagingDrawer={(jobId) => openMessagingDrawer(jobId)}
                      sandboxActions={makeSandboxJobActions(selectedJob)}
                      onClose={() => setSelectedJobId(null)}
                      onRebookJob={handleOpenRebook}
                      onJobUpdated={() => void loadStaticCollections()}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* CLEANER: MY HIRED & ACTIVE JOBS */}
          {activeView === 'cleaner' && cleanerTab === 'my_jobs' && (
            <div className="space-y-5">
              <h1 className="font-display text-xl sm:text-2xl font-semibold text-ink">
                My Jobs
              </h1>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className={selectedJob ? 'xl:col-span-7' : 'xl:col-span-12'}>
                  {myActiveCleanerJobs.length === 0 ? (
                    <div className="glass-panel rounded-3xl p-10 text-center space-y-3">
                      <p className="text-base font-semibold text-ink">
                        No hired jobs on your calendar yet
                      </p>
                      <div className="flex justify-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => setCleanerTab('board')}
                          className="px-4 py-2 text-xs font-medium text-ink bg-surface-subtle border border-line-strong rounded-full cursor-pointer"
                        >
                          Browse Job Board
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="glass-panel rounded-3xl overflow-hidden divide-y divide-line-soft">
                      {myActiveCleanerJobs.map((job) => {
                        const jobRev = reviewByJobId.get(job.id);
                        return (
                          <button
                            key={job.id}
                            type="button"
                            onClick={() => setSelectedJobId(job.id)}
                            className={`w-full text-left p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors cursor-pointer ${
                              selectedJobId === job.id ? 'bg-accent-soft' : 'hover:bg-surface-subtle'
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
                                <span className="font-semibold text-ink">{job.town}</span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    job.status === 'paid'
                                      ? 'text-[#059669] dark:text-emerald-400 font-semibold'
                                      : 'text-accent font-semibold'
                                  }
                                >
                                  {JOB_STATUS_LABELS[job.status]}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{CLEAN_TYPE_LABELS[job.cleanType]}</span>
                                {jobRev && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums text-[#EA580C] dark:text-[#FB923C] font-medium">
                                      {jobRev.rating.toFixed(1)} ★
                                    </span>
                                  </>
                                )}
                              </div>
                              <p className="text-base font-semibold text-ink">
                                {job.propertyName}
                              </p>
                              <p className="text-xs font-mono tabular-nums text-ink-muted">
                                {formatReadableDate(job.scheduledDate)} · {job.timeWindow}
                                {(job.photoCount || 0) > 0 && (
                                  <>
                                    {' · '}
                                    <span className="font-sans inline-flex items-center gap-1 text-accent font-medium">
                                      <Camera className="w-3 h-3 inline" aria-hidden="true" />
                                      {job.photoCount} {job.photoCount === 1 ? 'photo' : 'photos'}
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>

                            <div className="sm:text-right shrink-0">
                              <p className="font-mono tabular-nums text-lg font-semibold text-ink">
                                ${job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice}
                              </p>
                              {(job.tipAmount || 0) > 0 && (
                                <p className="font-mono tabular-nums text-xs font-semibold text-[#059669] dark:text-emerald-400">
                                  +${Number(job.tipAmount).toFixed(2).replace(/\.00$/, '')} tip
                                </p>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {selectedJob && (
                  <div className="xl:col-span-5">
                    <JobDetailPanel
                      job={selectedJob}
                      currentUid={uid}
                      currentUserName={displayName}
                      activeView={activeView}
                      hostType={hostType}
                      cleanerProfile={cleanerProfile}
                      availableCleaners={allCleaners}
                      existingReview={reviewByJobId.get(selectedJob.id) || null}
                      cleanerSummariesByUid={ratingSummaryByCleaner}
                      smsNotifications={smsByJobId[selectedJob.id] || []}
                      smsPrefs={smsPrefs}
                      isPendingServerSync={pendingJobIds.has(selectedJob.id)}
                      onStatusSmsTriggered={(targetJob, evt) =>
                        dispatchSimulatedSms(targetJob, evt)
                      }
                      onOpenSmsSettings={handleOpenSmsInbox}
                      onSimulateJobSms={(targetJob, evt) =>
                        dispatchSimulatedSms(targetJob, evt, { isPreviewTest: true })
                      }
                      onOpenGoogleCalendarForJob={(jobId) => openGoogleCalendarModal(jobId)}
                      onOpenMessagingDrawer={(jobId) => openMessagingDrawer(jobId)}
                      sandboxActions={makeSandboxJobActions(selectedJob)}
                      onClose={() => setSelectedJobId(null)}
                      onRebookJob={handleOpenRebook}
                      onJobUpdated={() => void loadStaticCollections()}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* CLEANER: PROFILE & WEEKLY HOURS */}
          {activeView === 'cleaner' && cleanerTab === 'profile' && (
            <CleanerProfileView
              uid={uid}
              defaultName={displayName}
              profile={cleanerProfile}
              completedJobsCount={completedCountForMe}
              reviews={reviewsByCleaner[uid] || []}
              onSandboxSaveProfile={
                isSandbox
                  ? async (updated) => {
                      setSandbox((prev) => ({
                        ...prev,
                        cleanerProfile: { ...prev.cleanerProfile, ...updated },
                      }));
                    }
                  : undefined
              }
              onSandboxConfirmHours={
                isSandbox
                  ? async (availability: WeeklyAvailability, updatedAt: string) => {
                      setSandbox((prev) => ({
                        ...prev,
                        cleanerProfile: {
                          ...prev.cleanerProfile,
                          availability,
                          availabilityUpdatedAt: updatedAt,
                        },
                      }));
                    }
                  : undefined
              }
              bgCheckPending={bgCheckRecord?.status === 'pending'}
              bgCheckReferenceId={bgCheckRecord?.referenceId}
              googleCalendarConnected={calendarConnected}
              onOpenBackgroundCheckModal={() => setShowBgCheckModal(true)}
              onOpenInsuranceModal={() => setShowInsuranceModal(true)}
              onOpenGoogleCalendar={() => openGoogleCalendarModal(null)}
              onSaved={async () => {
                await Promise.all([refreshCleanerProfile(), loadStaticCollections()]);
              }}
            />
          )}

          {/* CLEANER: INCOME & TAX RECORD */}
          {activeView === 'cleaner' && cleanerTab === 'ledger' && (
            <LedgerView
              activeView="cleaner"
              hostType={hostType}
              isSignedIn={!isSandbox}
              userAccount={userAccount}
              jobs={assignedJobs}
              properties={properties}
              onBrowseOpenJobs={() => {
                setCleanerTab('board');
                setSelectedJobId(null);
              }}
            />
          )}

          {/* HOST (AIRBNB / STR OR RESIDENTIAL): BENTO OPERATIONS COCKPIT */}
          {activeView === 'host' && hostTab === 'jobs' && (
            <div className="space-y-6">
              {isStrHost && (gcalAutoSyncing || gcalAutoSyncBanner) && (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-accent-soft border border-accent-line rounded-2xl px-4 py-3 text-xs text-ink">
                  <div className="flex items-center gap-2 min-w-0">
                    {gcalAutoSyncing ? (
                      <RefreshCw
                        className="w-4 h-4 text-accent shrink-0 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Calendar className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                    )}
                    <span className="font-medium">
                      {gcalAutoSyncing
                        ? 'Checking connected Google Calendars for new guest checkouts...'
                        : gcalAutoSyncBanner}
                    </span>
                  </div>
                  {!gcalAutoSyncing && (
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => openGoogleCalendarModal(null, null)}
                        className="font-semibold text-accent hover:underline cursor-pointer"
                      >
                        Manage Auto-Sync
                      </button>
                      <button
                        type="button"
                        onClick={() => setGcalAutoSyncBanner(null)}
                        aria-label="Dismiss Google Calendar sync notice"
                        className="text-ink-muted hover:text-ink cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              <HostCockpitBento
                hostType={hasStrProperties ? 'str_host' : 'residential'}
                activeCount={hostActiveCount}
                sameDayCount={hostSameDayCount}
                readyToPayCount={hostReadyToPayCount}
                syncedIcalCount={hostSyncedIcalCount}
                paidCount={hostJobsForCurrentMode.filter((j) => j.status === 'paid').length}
                savedCleanerName={primaryResidentialHome?.defaultCleanerName || ''}
                jobs={hostJobsForCurrentMode}
                selectedDateFilter={hostDateFilter}
                googleCalendarConnected={calendarConnected}
                googleAutoSyncCount={
                  isStrHost ? gcalSyncRules.filter((r) => r.autoSyncEnabled).length : 0
                }
                syncingGoogleNow={gcalAutoSyncing}
                calendarLastSyncedAt={
                  properties
                    .map((p) => p.lastSyncedAt)
                    .filter(Boolean)
                    .sort()
                    .reverse()[0] ||
                  gcalSyncRules
                    .map((r) => r.lastSyncedAt)
                    .filter(Boolean)
                    .sort()
                    .reverse()[0] ||
                  null
                }
                unreadMessagesCount={totalUnreadMessages}
                unreadSmsCount={unreadSmsCount}
                onSelectDateFilter={(iso) => {
                  setHostDateFilter(iso);
                  if (iso) setHostStatusFilter('all');
                }}
                onPrimaryAction={() => {
                  setPostPreset(undefined);
                  setShowPostModal(true);
                }}
                onOpenProperties={() => {
                  setHostTab('properties');
                  setSelectedJobId(null);
                }}
                onOpenIcalSync={() => openIcalSyncModal(null)}
                onOpenGoogleCalendar={() => openGoogleCalendarModal(null, null)}
                onSyncGoogleNow={() => void runAutomaticGoogleCalendarSync({ force: true })}
                onOpenAutoSchedule={() => {
                  const target =
                    propertiesForCurrentMode[0] || properties[0];
                  setAutoSchedulePropId(target?.id || '__first__');
                  setHostTab('properties');
                  setSelectedJobId(null);
                }}
                onOpenQuoteCalculator={() => {
                  setQuoteWidgetExpanded(true);
                  setTimeout(() => {
                    const el = document.getElementById('instant-quote-widget');
                    if (el) {
                      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  }, 50);
                }}
                onOpenSmsInbox={handleOpenSmsInbox}
                onOpenMessagingDrawer={() => openMessagingDrawer(null)}
              />

              {/* Instant Cleaning Cost Estimator Widget */}
              <InstantQuoteCalculatorWidget
                hostType={hasStrProperties ? 'str_host' : 'residential'}
                properties={
                  propertiesForCurrentMode.length > 0 ? propertiesForCurrentMode : properties
                }
                onPostJobWithQuote={handlePostJobWithQuote}
                onOpenAutoSchedule={(propertyId) => {
                  setAutoSchedulePropId(propertyId);
                  setHostTab('properties');
                  setSelectedJobId(null);
                }}
                expanded={quoteWidgetExpanded}
                onToggleExpanded={() => setQuoteWidgetExpanded((v) => !v)}
              />

              {/* Book Again in Two Clicks Quick Action Card */}
              <BookAgainQuickCard
                hostType={hostType}
                favoriteCleaners={favoriteCleaners}
                starredCleanerIds={starredCleanerIds}
                properties={
                  propertiesForCurrentMode.length > 0 ? propertiesForCurrentMode : properties
                }
                hostJobs={hostJobs}
                ratingSummaryByCleaner={ratingSummaryByCleaner}
                onToggleFavorite={handleToggleFavoriteCleaner}
                onQuickBook={handleTwoClickBook}
                onCustomizeBooking={handleCustomizeQuickBook}
                onBrowseCleaners={() => {
                  setHostTab('cleaners');
                  setSelectedJobId(null);
                }}
                onViewBookedJob={(jobId) => {
                  setHostStatusFilter('active');
                  setSelectedJobId(jobId);
                }}
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-xl sm:text-2xl font-semibold text-ink">
                  Scheduled Cleans
                </h1>

                <div className="flex items-center gap-1 p-1 bg-surface-muted/80 backdrop-blur-md border border-line-soft rounded-full">
                  {[
                    { key: 'active', label: 'Upcoming' },
                    { key: 'completed', label: 'Paid' },
                    { key: 'all', label: 'All' },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setHostStatusFilter(tab.key)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                        hostStatusFilter === tab.key
                          ? 'bg-surface-solid text-ink shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className={selectedJob ? 'xl:col-span-7' : 'xl:col-span-12'}>
                  {loadingData ? (
                    <div className="glass-panel rounded-3xl p-8 text-sm text-ink-muted">
                      Loading your scheduled cleans...
                    </div>
                  ) : filteredHostJobs.length === 0 ? (
                    <div className="glass-panel rounded-3xl p-10 text-center space-y-3">
                      <p className="text-base font-semibold text-ink">
                        No cleans in this view yet
                      </p>
                      <p className="text-sm text-ink-muted max-w-md mx-auto">
                        Post a home or rental clean, or connect your Airbnb iCal / Google Calendar.
                      </p>
                      <div className="flex flex-wrap justify-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setPostPreset(undefined);
                            setShowPostModal(true);
                          }}
                          className="px-4 py-2 text-xs font-medium text-cta-ink bg-cta rounded-full hover:bg-cta-hover cursor-pointer"
                        >
                          Post a Clean
                        </button>
                        {isStrHost && (
                          <button
                            type="button"
                            onClick={() => openIcalSyncModal(null)}
                            className="px-4 py-2 text-xs font-medium text-ink bg-surface-subtle border border-line-strong rounded-full cursor-pointer"
                          >
                            Sync Airbnb Calendar
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="glass-panel rounded-3xl overflow-hidden divide-y divide-line-soft">
                      {filteredHostJobs.map((job) => {
                        const jobRev = reviewByJobId.get(job.id);
                        const needsReview =
                          (job.status === 'completed' || job.status === 'paid') &&
                          Boolean(job.assignedCleanerId) &&
                          !jobRev;
                        return (
                          <button
                            key={job.id}
                            type="button"
                            onClick={() => setSelectedJobId(job.id)}
                            className={`w-full text-left p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors cursor-pointer ${
                              selectedJobId === job.id ? 'bg-accent-soft' : 'hover:bg-surface-subtle'
                            }`}
                          >
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                                <span className="font-semibold text-ink">{job.town}</span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    job.status === 'paid'
                                      ? 'text-[#059669] dark:text-emerald-400 font-semibold'
                                      : job.status === 'completed'
                                        ? 'text-[#EA580C] dark:text-[#FB923C] font-semibold'
                                        : job.status === 'cancelled'
                                          ? 'text-[#DC2626] dark:text-red-400 font-medium'
                                          : 'text-accent font-semibold'
                                  }
                                >
                                  {JOB_STATUS_LABELS[job.status]}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{CLEAN_TYPE_LABELS[job.cleanType]}</span>
                                {job.urgency === 'same_day' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-[#EA580C] dark:text-[#FB923C] font-medium">Same-Day Turnover</span>
                                  </>
                                )}
                                {job.source === 'airbnb_ical' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Calendar Sync</span>
                                  </>
                                )}
                                {jobRev && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums text-[#EA580C] dark:text-[#FB923C] font-medium">
                                      {jobRev.rating.toFixed(1)} ★ reviewed
                                    </span>
                                  </>
                                )}
                              </div>

                              <p className="text-base font-semibold text-ink truncate">
                                {job.propertyName}
                              </p>

                              <p className="text-xs text-ink-muted">
                                <span className="font-mono tabular-nums text-ink">
                                  {formatReadableDate(job.scheduledDate)} · {job.timeWindow}
                                </span>
                                {' · '}
                                {job.assignedCleanerName
                                  ? job.assignedCleanerName
                                  : isSandbox && (sandbox.bidsByJobId[job.id]?.length || 0) > 0
                                    ? `${sandbox.bidsByJobId[job.id].length} ${
                                        sandbox.bidsByJobId[job.id].length === 1 ? 'bid' : 'bids'
                                      }`
                                    : 'Open'}
                                {(job.photoCount || 0) > 0 && (
                                  <>
                                    {' · '}
                                    <span className="inline-flex items-center gap-1 text-accent font-medium">
                                      <Camera className="w-3 h-3 inline" aria-hidden="true" />
                                      {job.photoCount} {job.photoCount === 1 ? 'photo' : 'photos'}
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>

                            <div className="sm:text-right shrink-0">
                              <p className="font-mono tabular-nums text-lg font-semibold text-ink">
                                ${job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice}
                              </p>
                              {(job.tipAmount || 0) > 0 && (
                                <p className="font-mono tabular-nums text-xs font-semibold text-[#059669] dark:text-emerald-400">
                                  +${Number(job.tipAmount).toFixed(2).replace(/\.00$/, '')} tip
                                </p>
                              )}
                              {job.status === 'completed' ? (
                                <p className="text-xs font-semibold text-[#EA580C] dark:text-[#FB923C]">
                                  {needsReview ? 'Pay & review →' : 'Pay now →'}
                                </p>
                              ) : job.status === 'paid' && needsReview ? (
                                <p className="text-xs font-medium text-[#EA580C] dark:text-[#FB923C]">
                                  Leave review →
                                </p>
                              ) : job.status === 'paid' ? (
                                <p className="text-xs font-medium text-accent">Rebook →</p>
                              ) : null}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {selectedJob && (
                  <div className="xl:col-span-5">
                    <JobDetailPanel
                      job={selectedJob}
                      currentUid={uid}
                      currentUserName={displayName}
                      activeView={activeView}
                      hostType={hostType}
                      cleanerProfile={cleanerProfile}
                      availableCleaners={allCleaners}
                      existingReview={reviewByJobId.get(selectedJob.id) || null}
                      cleanerSummariesByUid={ratingSummaryByCleaner}
                      smsNotifications={smsByJobId[selectedJob.id] || []}
                      smsPrefs={smsPrefs}
                      isPendingServerSync={pendingJobIds.has(selectedJob.id)}
                      onStatusSmsTriggered={(targetJob, evt) =>
                        dispatchSimulatedSms(targetJob, evt)
                      }
                      onOpenSmsSettings={handleOpenSmsInbox}
                      onSimulateJobSms={(targetJob, evt) =>
                        dispatchSimulatedSms(targetJob, evt, { isPreviewTest: true })
                      }
                      onOpenGoogleCalendarForJob={(jobId) => openGoogleCalendarModal(jobId)}
                      onOpenMessagingDrawer={(jobId) => openMessagingDrawer(jobId)}
                      sandboxActions={makeSandboxJobActions(selectedJob)}
                      onClose={() => setSelectedJobId(null)}
                      onRebookJob={handleOpenRebook}
                      onJobUpdated={() => void loadStaticCollections()}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* HOST: PROPERTIES & AIRBNB ICAL SYNC OR RESIDENTIAL HOME VAULT */}
          {activeView === 'host' && hostTab === 'properties' && (
            <PropertiesCalendarView
              hostId={uid}
              hostName={displayName}
              hostType={hostType}
              properties={properties}
              cleaners={allCleaners}
              sandboxActions={sandboxPropertyActions}
              googleCalendarConnected={calendarConnected}
              googleSyncRules={isStrHost ? gcalSyncRules : []}
              syncingGoogleNow={isStrHost && gcalAutoSyncing}
              initialAutoSchedulePropId={autoSchedulePropId}
              onConsumeInitialAutoSchedule={() => setAutoSchedulePropId(null)}
              onRefresh={loadStaticCollections}
              onJobsCreated={(createdJobId) => {
                setHostTab('jobs');
                setHostStatusFilter('active');
                if (createdJobId) {
                  setSelectedJobId(createdJobId);
                }
              }}
              onAutoScheduleJob={handleTwoClickBook}
              onCustomizeTurnover={handleCustomizeAutoSchedule}
              onQuickBookProperty={handleQuickBookProperty}
              onOpenIcalSyncModal={(prop) => openIcalSyncModal(prop || null)}
              onOpenGoogleCalendarModal={(prop) =>
                openGoogleCalendarModal(null, prop?.id || null)
              }
              onPostJobWithQuote={handlePostJobWithQuote}
              onRunGoogleSyncNow={() => void runAutomaticGoogleCalendarSync({ force: true })}
            />
          )}

          {/* HOST: BROWSE SOLO CLEANERS */}
          {activeView === 'host' && hostTab === 'cleaners' && (
            <div className="space-y-5 max-w-5xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-xl sm:text-2xl font-semibold text-ink">
                  Local Cleaners
                </h1>

                <div
                  role="group"
                  aria-label="Cleaner directory display mode"
                  className="inline-flex items-center gap-1 p-1 bg-surface-muted/80 backdrop-blur-md border border-line-soft rounded-full"
                >
                  <button
                    type="button"
                    onClick={() => setCleanerDirectoryMode('list')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                      cleanerDirectoryMode === 'list'
                        ? 'bg-surface-solid text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>List</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCleanerDirectoryMode('map')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                      cleanerDirectoryMode === 'map'
                        ? 'bg-surface-solid text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Map</span>
                  </button>
                </div>
              </div>

              {/* Single-Row Cleaner Directory Filter Toolbar */}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter cleaners by New England state"
                  value={stateFilter}
                  onChange={(e) =>
                    handleSelectStateFilter(e.target.value as NewEnglandStateCode, 'cleaners')
                  }
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                >
                  {NEW_ENGLAND_STATES.map((st) => {
                    const count =
                      st.code === 'ALL'
                        ? allCleaners.length
                        : allCleaners.filter(
                            (c) =>
                              getStateFromLocation(c.homeTown) === st.code ||
                              c.serviceTowns.some((t) => getStateFromLocation(t) === st.code)
                          ).length;
                    return (
                      <option key={st.code} value={st.code}>
                        {st.code === 'ALL' ? `All States (${count})` : `${st.label} (${count})`}
                      </option>
                    );
                  })}
                </select>
                <select
                  aria-label="Filter cleaners by city or town"
                  value={townFilter}
                  onChange={(e) => {
                    const nextTown = e.target.value;
                    setTownFilter(nextTown);
                    if (nextTown !== 'All') {
                      setHostRadiusMiles(0);
                      const townState = getStateFromLocation(nextTown) as NewEnglandStateCode;
                      if (
                        stateFilter !== 'ALL' &&
                        townState !== stateFilter &&
                        NEW_ENGLAND_STATES.some((s) => s.code === townState)
                      ) {
                        setStateFilter(townState);
                      }
                    }
                  }}
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                >
                  <option value="All">
                    {stateFilter === 'ALL' ? 'All towns' : `${getStateLabel(stateFilter)} towns`}
                  </option>
                  <NewEnglandTownOptions
                    stateFilter={stateFilter}
                    extraLocations={cleanerDirectoryExtraLocations}
                  />
                </select>
                <select
                  aria-label="Property city or town for cleaner radius search"
                  value={hostRadiusOriginTown}
                  onChange={(e) => {
                    setHostRadiusOriginTouched(true);
                    setHostRadiusOriginTown(e.target.value);
                  }}
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                >
                  <NewEnglandTownOptions extraLocations={cleanerDirectoryExtraLocations} />
                </select>
                <select
                  aria-label="Maximum distance radius for cleaners"
                  value={hostRadiusMiles}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setHostRadiusMiles(next);
                    if (next > 0) {
                      setTownFilter('All');
                      setStateFilter('ALL');
                    }
                  }}
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full font-mono tabular-nums focus:outline-none focus:border-accent"
                >
                  {RADIUS_OPTIONS_MILES.map((mi) => (
                    <option key={mi} value={mi}>
                      {mi === 0 ? 'Any distance' : `≤ ${mi} mi`}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter cleaners by service offered"
                  value={cleanerServiceFilter}
                  onChange={(e) => setCleanerServiceFilter(e.target.value)}
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                >
                  <option value="all">All services</option>
                  {CLEANER_SERVICE_OPTIONS.map((svc) => (
                    <option key={svc.key} value={svc.key}>
                      {svc.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter cleaners by minimum rating"
                  value={minRatingFilter}
                  onChange={(e) => setMinRatingFilter(Number(e.target.value))}
                  className="px-3.5 py-2 text-xs sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full font-mono tabular-nums focus:outline-none focus:border-accent"
                >
                  <option value={0}>All ratings</option>
                  <option value={4.5}>4.5+ ★</option>
                  <option value={4.8}>4.8+ ★</option>
                </select>

                <button
                  type="button"
                  onClick={() => setInsuredOnlyFilter((v) => !v)}
                  className={`px-3.5 py-2 text-xs sm:text-sm rounded-full border transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                    insuredOnlyFilter
                      ? 'bg-emerald-500/15 text-[#059669] dark:text-emerald-400 border-emerald-500/50 font-semibold shadow-xs'
                      : 'bg-surface-solid/90 backdrop-blur-md border-line text-ink-secondary hover:text-ink hover:border-accent-line'
                  }`}
                  title="Show only cleaners with verified liability insurance and bonding"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Insured &amp; Bonded</span>
                </button>
              </div>

              {cleanerDirectoryMode === 'map' ? (
                <div className="space-y-4">
                  {filteredCleaners.length === 0 && (
                    <div className="glass-panel rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
                      <span>
                        No solo cleaners found matching your current filters.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setHostRadiusMiles(0);
                          setStateFilter('ALL');
                          setTownFilter('All');
                          setMinRatingFilter(0);
                          setCleanerServiceFilter('all');
                          setInsuredOnlyFilter(false);
                        }}
                        className="px-3 py-1.5 font-medium text-ink bg-surface-subtle border border-line-strong rounded-full cursor-pointer"
                      >
                        Show all cleaners
                      </button>
                    </div>
                  )}
                  <SouthernMaineMap
                    mode="cleaners"
                    cleaners={filteredCleaners}
                    townLocations={townLocations}
                    loadingLocations={loadingLocations}
                    originTown={hostRadiusOriginTown}
                    radiusMiles={hostRadiusMiles}
                    onInviteCleaner={handleInviteCleaner}
                    onInspectInsurance={(cleaner) => {
                      setSelectedViewerCleaner(cleaner);
                      setShowInsuranceModal(true);
                    }}
                    onSelectOriginTown={(t) => {
                      setHostRadiusOriginTouched(true);
                      setHostRadiusOriginTown(t);
                    }}
                  />
                </div>
              ) : filteredCleaners.length === 0 ? (
                <div className="glass-panel rounded-3xl p-10 text-center space-y-3">
                  <p className="text-base font-semibold text-ink">
                    No solo cleaners match that filter
                  </p>
                  <p className="text-sm text-ink-muted">
                    Try widening your distance radius, service type, state, or rating filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setHostRadiusMiles(0);
                      setStateFilter('ALL');
                      setTownFilter('All');
                      setMinRatingFilter(0);
                      setCleanerServiceFilter('all');
                      setInsuredOnlyFilter(false);
                    }}
                    className="px-4 py-2 text-xs font-medium text-ink bg-surface-subtle border border-line-strong rounded-full cursor-pointer"
                  >
                    Show All Cleaners
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                  {filteredCleaners.map((cleaner) => {
                    const distMiles =
                      hostOriginPoint && townLocations[cleaner.homeTown]
                        ? computeMilesBetween(
                            hostOriginPoint,
                            townLocations[cleaner.homeTown],
                            geometryLib
                          )
                        : null;
                    const cleanerReviews = reviewsByCleaner[cleaner.uid] || [];
                    const ratingSummary = ratingSummaryByCleaner[cleaner.uid];
                    const reviewsOpen = expandedCleanerReviewsUid === cleaner.uid;
                    const isFavoriteCleaner = starredCleanerIds.has(cleaner.uid);
                    return (
                      <article
                        key={cleaner.uid}
                        className="glass-panel-glow rounded-3xl p-6 flex flex-col justify-between gap-5"
                      >
                        <div className="space-y-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-4 min-w-0">
                              <SafeImage
                                src={cleaner.photoUrl}
                                alt={cleaner.displayName}
                                fallbackLabel={cleaner.displayName}
                                className="w-16 h-16 rounded-2xl object-cover border border-line shrink-0"
                              />
                              <div className="min-w-0">
                                <h2 className="text-base font-semibold text-ink truncate">
                                  {cleaner.displayName}{' '}
                                  {cleaner.uid === uid && (
                                    <span className="text-xs font-normal text-ink-muted">
                                      (Your cleaner profile)
                                    </span>
                                  )}
                                </h2>
                                <p className="text-xs text-ink-muted mt-0.5">
                                  {cleaner.homeTown}
                                  {distMiles !== null ? (
                                    <>
                                      {' · '}
                                      <span className="font-mono tabular-nums text-accent">
                                        {distMiles} mi from {hostRadiusOriginTown}
                                      </span>
                                    </>
                                  ) : null}{' '}
                                  · {cleaner.yearsExperience} yrs · Solo cleaner
                                </p>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums text-ink-muted mt-1">
                                  {ratingSummary && ratingSummary.reviewCount > 0 ? (
                                    <>
                                      <span className="inline-flex items-center gap-1 text-ink font-semibold">
                                        <StarRatingDisplay
                                          rating={ratingSummary.averageRating}
                                          size="xs"
                                        />
                                        {ratingSummary.averageRating.toFixed(1)}
                                      </span>
                                      <span className="font-sans">
                                        ({ratingSummary.reviewCount}{' '}
                                        {ratingSummary.reviewCount === 1 ? 'review' : 'reviews'})
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[#059669] dark:text-emerald-400">
                                        {ratingSummary.wouldRebookPct}% rebook
                                      </span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  ) : (
                                    <>
                                      <span className="font-sans">New on Linx</span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  )}
                                  <span>${cleaner.hourlyGuide}/hr</span>
                                </div>
                              </div>
                            </div>

                            {cleaner.uid !== uid && (
                              <button
                                type="button"
                                onClick={() => handleToggleFavoriteCleaner(cleaner.uid)}
                                aria-label={
                                  isFavoriteCleaner
                                    ? `Remove ${cleaner.displayName} from favorites`
                                    : `Save ${cleaner.displayName} to favorites`
                                }
                                title={
                                  isFavoriteCleaner
                                    ? 'Saved in Book Again favorites'
                                    : 'Save to Book Again favorites'
                                }
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                                  isFavoriteCleaner
                                    ? 'bg-[#FFF1F2] dark:bg-rose-950/45 border-[#FECDD3] dark:border-rose-800/60 text-[#E11D48] dark:text-rose-400'
                                    : 'bg-surface border-line text-ink-muted hover:text-[#E11D48] dark:hover:text-rose-400 hover:border-[#FECDD3] dark:hover:border-rose-800/60'
                                }`}
                              >
                                <Heart
                                  className={`w-3.5 h-3.5 ${isFavoriteCleaner ? 'fill-[#E11D48]' : ''}`}
                                  aria-hidden="true"
                                />
                                <span className="hidden sm:inline">
                                  {isFavoriteCleaner ? 'Favorite' : 'Save'}
                                </span>
                              </button>
                            )}
                          </div>

                          {cleaner.bio && (
                            <p className="text-xs text-ink-secondary leading-relaxed line-clamp-2">
                              {cleaner.bio}
                            </p>
                          )}

                          <div className="pt-3 border-t border-line-soft space-y-2 text-xs text-ink-muted">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              {cleaner.idVerified && (
                                <span className="inline-flex items-center gap-1 font-medium text-[#059669] dark:text-emerald-400">
                                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                  ID verified
                                </span>
                              )}
                              {cleaner.backgroundCheckStatus === 'verified' && (
                                <span className="inline-flex items-center gap-1 font-medium text-[#059669] dark:text-emerald-400">
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  Background checked
                                </span>
                              )}
                              {(cleaner.insuranceStatus === 'verified' ||
                                cleaner.insuranceStatus === 'pending') && (
                                <InsuranceBondingBadge
                                  profile={cleaner}
                                  size="xs"
                                  onClick={() => setSelectedViewerCleaner(cleaner)}
                                />
                              )}
                              <span>
                                {cleaner.bringsSupplies ? 'Brings supplies' : 'Uses home supplies'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{cleaner.languages.join(', ')}</span>
                            </div>

                            {cleaner.servicesOffered && cleaner.servicesOffered.length > 0 && (
                              <p className="text-xs text-ink-muted">
                                Services:{' '}
                                <span className="text-ink font-medium">
                                  {cleaner.servicesOffered
                                    .map(
                                      (key) =>
                                        CLEANER_SERVICE_OPTIONS.find((s) => s.key === key)
                                          ?.shortLabel || key
                                    )
                                    .join(' · ')}
                                </span>
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono tabular-nums text-[11px] text-ink-muted">
                              {cleaner.serviceRadiusMiles ? (
                                <span>Radius: up to {cleaner.serviceRadiusMiles} mi</span>
                              ) : null}
                              {cleaner.minBookingHours ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{cleaner.minBookingHours} hr min</span>
                                </>
                              ) : null}
                              <span aria-hidden="true">·</span>
                              <span>
                                Open{' '}
                                {
                                  Object.values(cleaner.availability || {}).filter(
                                    (h) => h && h.toLowerCase() !== 'off'
                                  ).length
                                }{' '}
                                days/wk
                              </span>
                            </div>

                            <p className="truncate">
                              Areas: <span className="text-ink">{cleaner.serviceTowns.join(', ')}</span>
                            </p>
                          </div>

                          {/* Expandable Verified Reviews Drawer */}
                          {cleanerReviews.length > 0 && ratingSummary && (
                            <div className="pt-2 border-t border-line-soft space-y-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedCleanerReviewsUid(reviewsOpen ? null : cleaner.uid)
                                }
                                className="w-full flex items-center justify-between gap-2 text-xs font-medium text-accent hover:text-ink transition-colors cursor-pointer"
                              >
                                <span>
                                  {reviewsOpen
                                    ? 'Hide reviews'
                                    : `Reviews (${cleanerReviews.length})`}
                                </span>
                                {reviewsOpen ? (
                                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>

                              {reviewsOpen && (
                                <div className="space-y-3 pt-1">
                                  <CleanerRatingBreakdown summary={ratingSummary} />
                                  <div className="divide-y divide-line-soft border-t border-line-soft">
                                    {cleanerReviews.slice(0, 5).map((rev) => (
                                      <ReviewCard key={rev.id} review={rev} compact />
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="pt-3 border-t border-line-soft flex items-center justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-[11px] font-semibold text-accent truncate">
                              {CLEANER_BOOKING_MODE_LABELS[getEffectiveCleanerBookingMode(cleaner)]}
                            </p>
                            <span className="text-[11px] font-mono tabular-nums text-ink-muted block">
                              Confirmed {cleaner.availabilityUpdatedAt}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleInviteCleaner(cleaner)}
                            className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Book or Request
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* HOST: PAYMENT HISTORY / RENTAL EXPENSES / HOUSEHOLD RECEIPTS */}
          {activeView === 'host' && hostTab === 'ledger' && (
            <LedgerView
              activeView="host"
              hostType={hasStrProperties ? 'str_host' : 'residential'}
              isSignedIn={!isSandbox}
              userAccount={userAccount}
              jobs={hostJobsForCurrentMode}
              properties={properties}
            />
          )}
        </main>

      {/* Post / Rebook Job Modal */}
      {showPostModal && (
        <PostJobModal
          hostId={uid}
          hostName={displayName}
          hostType={hostType}
          properties={properties}
          cleaners={allCleaners}
          existingJobs={Array.from(allKnownJobsMap.values())}
          initialPreset={postPreset}
          onSandboxCreateJob={isSandbox ? handleSandboxCreateJob : undefined}
          onClose={() => {
            setShowPostModal(false);
            setPostPreset(undefined);
          }}
          onCreated={(newJobId) => {
            setShowPostModal(false);
            setPostPreset(undefined);
            setHostTab('jobs');
            setHostStatusFilter('active');
            setSelectedJobId(newJobId);
          }}
        />
      )}

      {/* Simulated Homeowner SMS Live Notification Banner */}
      <SmsSimulationToast
        sms={activeToastSms}
        onDismiss={() => setActiveToastSms(null)}
        onOpenJob={handleInspectJobFromSms}
        onOpenInbox={handleOpenSmsInbox}
      />

      {/* Homeowner SMS Alerts Inbox & Settings Modal */}
      {showSmsInbox && (
        <SmsInboxModal
          isSignedIn={!isSandbox}
          prefs={smsPrefs}
          history={smsHistory}
          sampleJob={sampleSmsJob}
          onUpdatePrefs={handleUpdateSmsPrefs}
          onSendPreviewSms={(evt) => {
            if (!sampleSmsJob) return;
            dispatchSimulatedSms(sampleSmsJob, evt, { isPreviewTest: true });
          }}
          onInspectJob={handleInspectJobFromSms}
          onClose={() => setShowSmsInbox(false)}
        />
      )}

      {/* Role-Gated Platform Operations Admin Console */}
      {showAdminModal && isPlatformAdmin && (
        <AdminOperationsModal onClose={() => setShowAdminModal(false)} />
      )}

      {/* Signed-in Account & Role Settings Modal */}
      {showAccountModal && userAccount && (
        <AccountRoleModal
          account={userAccount}
          email={user?.email || ''}
          onSave={updateAccountSettings}
          onSignOut={logout}
          onClose={() => setShowAccountModal(false)}
        />
      )}

      {/* Optional Cleaner Background Check Verification Modal */}
      {showBgCheckModal && (
        <BackgroundCheckModal
          uid={uid}
          cleanerName={cleanerProfile?.displayName || displayName}
          homeTown={cleanerProfile?.homeTown || 'Portland, ME'}
          idVerified={cleanerProfile?.idVerified ?? false}
          backgroundCheckStatus={cleanerProfile?.backgroundCheckStatus || 'none'}
          existingRecord={bgCheckRecord}
          onRecordChanged={setBgCheckRecord}
          onApplyVerification={handleApplyBackgroundCheckVerification}
          onClose={() => setShowBgCheckModal(false)}
        />
      )}

      {/* Cleaner Liability Insurance & Bonding Upload & Verification Modal */}
      {showInsuranceModal && (
        <InsuranceBondingModal
          isOpen={showInsuranceModal}
          cleanerName={cleanerProfile?.displayName || displayName}
          cleanerUid={uid}
          isOwnerCleaner={true}
          profile={cleanerProfile}
          onSaveInsurance={handleApplyInsuranceVerification}
          onClose={() => setShowInsuranceModal(false)}
        />
      )}

      {/* Homeowner Proof of Coverage Viewer Modal */}
      {selectedViewerCleaner && (
        <InsuranceBondingModal
          isOpen={Boolean(selectedViewerCleaner)}
          cleanerName={selectedViewerCleaner.displayName || 'Solo Cleaner'}
          cleanerUid={selectedViewerCleaner.uid}
          isOwnerCleaner={false}
          profile={selectedViewerCleaner}
          onClose={() => setSelectedViewerCleaner(null)}
        />
      )}

      {/* Google Calendar Two-Way Sync Modal */}
      {showGoogleCalendarModal && (
        <GoogleCalendarModal
          uid={uid}
          isSandbox={isSandbox}
          activeView={activeView}
          hostType={hasStrProperties ? 'str_host' : 'residential'}
          calendarAccessToken={calendarAccessToken}
          connectingCalendar={connectingCalendar}
          calendarAuthError={calendarAuthError}
          jobs={activeView === 'cleaner' ? myActiveCleanerJobs : hostJobsForCurrentMode}
          properties={
            propertiesForCurrentMode.length > 0 ? propertiesForCurrentMode : properties
          }
          cleaners={allCleaners}
          syncRules={isStrHost ? gcalSyncRules : []}
          cleanerAvailability={cleanerProfile?.availability}
          initialFocusJobId={googleCalendarFocusJobId}
          initialPropertyId={googleCalendarPropId}
          onConnectCalendar={() =>
            connectGoogleCalendar({ activeView, hostType })
          }
          onDisconnectCalendar={disconnectGoogleCalendar}
          onSaveSyncRule={handleSaveGoogleSyncRule}
          onRemoveSyncRule={handleRemoveGoogleSyncRule}
          onImportEventsAsJobs={handleImportGoogleCalendarEvents}
          onOpenAirbnbIcalModal={
            activeView === 'host' && isStrHost
              ? () => openIcalSyncModal(null)
              : undefined
          }
          onClose={() => {
            setShowGoogleCalendarModal(false);
            setGoogleCalendarFocusJobId(null);
            setGoogleCalendarPropId(null);
          }}
        />
      )}

      {/* Dedicated Airbnb & iCal Turnover Sync Configuration Modal */}
      {showIcalSyncModal && (
        <AirbnbIcalSyncModal
          isSignedIn={!isSandbox}
          properties={properties}
          initialPropertyId={icalSyncPropId}
          cleaners={allCleaners}
          existingJobs={hostJobs}
          onSaveSettings={handleSaveIcalSettings}
          onImportTurnovers={handleImportIcalTurnovers}
          onAddRentalClick={() => {
            setHostTab('properties');
            setSelectedJobId(null);
          }}
          onOpenGoogleCalendarModal={() => openGoogleCalendarModal(null)}
          onClose={() => {
            setShowIcalSyncModal(false);
            setIcalSyncPropId(null);
          }}
        />
      )}

      {/* Real-Time In-App Job Coordination Messaging Drawer */}
      <MessagingDrawer
        open={showMessagingDrawer}
        uid={uid}
        userName={displayName}
        activeView={activeView}
        isSandbox={isSandbox}
        jobs={authorizedMessageJobs}
        initialJobId={messagingFocusJobId}
        messagesByJobId={drawerMessagesByJobId}
        readMap={chatReadMap}
        pendingJobIds={pendingJobIds}
        sandboxAccessByJobId={isSandbox ? sandbox.accessByJobId : undefined}
        onMarkThreadRead={handleMarkThreadRead}
        onSendMessage={handleSendDrawerMessage}
        onCleanerAdvanceStatus={handleDrawerAdvanceStatus}
        onOpenJobPanel={handleOpenJobFromDrawer}
        onClose={() => {
          setShowMessagingDrawer(false);
          setMessagingFocusJobId(null);
        }}
      />

      {/* Floating Glass Mobile App Bottom Dock */}
      <nav
        aria-label="Mobile workspace tabs"
        className="lg:hidden fixed bottom-3 inset-x-4 z-30 glass-focal backdrop-blur-2xl text-white rounded-2xl h-14 px-2 grid grid-cols-4 items-center"
      >
        {activeView === 'cleaner' ? (
          <>
            <MobileTabButton
              active={cleanerTab === 'board'}
              onClick={() => {
                setCleanerTab('board');
                setSelectedJobId(null);
              }}
              icon={<Search className="w-4 h-4" />}
              label="Board"
            />
            <MobileTabButton
              active={cleanerTab === 'my_jobs'}
              onClick={() => {
                setCleanerTab('my_jobs');
                setSelectedJobId(null);
              }}
              icon={<Briefcase className="w-4 h-4" />}
              label="My Jobs"
            />
            <MobileTabButton
              active={cleanerTab === 'profile'}
              onClick={() => {
                setCleanerTab('profile');
                setSelectedJobId(null);
              }}
              icon={<User className="w-4 h-4" />}
              label="Profile"
            />
            <MobileTabButton
              active={cleanerTab === 'ledger'}
              onClick={() => {
                setCleanerTab('ledger');
                setSelectedJobId(null);
              }}
              icon={<DollarSign className="w-4 h-4" />}
              label="Earnings"
            />
          </>
        ) : (
          <>
            <MobileTabButton
              active={hostTab === 'jobs'}
              onClick={() => {
                setHostTab('jobs');
                setSelectedJobId(null);
              }}
              icon={<Calendar className="w-4 h-4" />}
              label="Dashboard"
            />
            <MobileTabButton
              active={hostTab === 'properties'}
              onClick={() => {
                setHostTab('properties');
                setSelectedJobId(null);
              }}
              icon={<Home className="w-4 h-4" />}
              label="Properties"
            />
            <MobileTabButton
              active={hostTab === 'cleaners'}
              onClick={() => {
                setHostTab('cleaners');
                setSelectedJobId(null);
              }}
              icon={<Users className="w-4 h-4" />}
              label="Cleaners"
            />
            <MobileTabButton
              active={hostTab === 'ledger'}
              onClick={() => {
                setHostTab('ledger');
                setSelectedJobId(null);
              }}
              icon={<DollarSign className="w-4 h-4" />}
              label="Payments"
            />
          </>
        )}
      </nav>
    </div>
  );
}

function TopNavPill({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-xs rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer ${
        active
          ? 'bg-surface-solid text-ink font-semibold shadow-sm'
          : 'text-ink-secondary hover:text-ink font-medium'
      }`}
    >
      <span>{label}</span>
      {typeof count === 'number' && count > 0 && (
        <span
          className={`font-mono tabular-nums text-[11px] font-semibold ${
            active ? 'text-accent' : 'text-ink-muted'
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );
}

function MobileTabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors cursor-pointer ${
        active ? 'text-white font-semibold' : 'text-white/55 hover:text-white/85 font-medium'
      }`}
    >
      {icon}
      <span className="text-[10px] leading-none">{label}</span>
    </button>
  );
}
