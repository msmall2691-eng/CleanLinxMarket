import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  cleanerTabPath,
  hostTabPath,
  parseWorkspacePath,
  type CleanerTab as WorkspaceCleanerTab,
  type HostTab as WorkspaceHostTab,
} from '../lib/workspaceRoutes';
import {
  Briefcase,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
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
  SlidersHorizontal,
  User,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import {
  claimJob,
  submitJobBid,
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
  getEffectiveJobPaymentStatus,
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
import { formatReadableDate, getDayKeyFromDate, todayIsoDate } from '../lib/ical';
import { describeCleanerDayOff } from '../lib/bookingEligibility';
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
import { JobDetailPanel } from './JobDetailPanel';
import { PostJobModal, type PostJobInput } from './PostJobModal';
import { CleanerProfileView } from './CleanerProfileView';
import {
  PropertiesCalendarView,
  type AutoScheduleCustomizePreset,
} from './PropertiesCalendarView';
import { LedgerView } from './LedgerView';
import { AdminOperationsModal } from './AdminOperationsModal';
import { confirmCheckoutSession, fetchPlatformStatus, requestStrProQuantityReconcile } from '../services/linxSaaS';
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
  SMS_SIMULATION_ENABLED,
  type SimulatedSmsNotification,
  type SmsPreferences,
  type SmsTriggerEvent,
} from '../lib/smsSimulation';
import { SmsInboxModal, SmsSimulationToast } from './SmsNotificationCenter';
import { AccountRoleModal } from './AccountRoleModal';
import { BookAgainQuickCard } from './BookAgainQuickCard';
import { ReadyBoard } from './host/ReadyBoard';
import {
  CleanerCockpitBento,
  HostCockpitBento,
} from './CockpitBentoStrip';
import { JobHouseThumb } from './cleaner/JobHouseThumb';
import { OpenJobRow } from './cleaner/OpenJobRow';
import { UpcomingJobsCard } from './cleaner/UpcomingJobsCard';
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
import { CommittedTownInput } from './TownInput';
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
import { getOnboardingStep } from '../lib/onboarding';
import { HOST_STATUS_FILTER_TABS, matchesHostStatusFilter } from '../lib/hostJobFilters';
import { pickPropertyForFirstClean } from '../lib/firstClean';
import { HostSetupScreen } from './onboarding/HostSetupScreen';
import { CleanerSetupScreen } from './onboarding/CleanerSetupScreen';
import { SetupStrip, type SetupStripStep } from './onboarding/SetupStrip';
import { CleanerAreaMap } from './AreaMap';
import { LinxMark } from './brand/LinxMark';
import { LinxBuddy } from './brand/LinxBuddy';
import { QuickAskBar, isMacLike } from './QuickAskBar';
import type { QuickAskAction, QuickAskContext } from '../lib/quickAsk';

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

type CleanerTab = WorkspaceCleanerTab;
type HostTab = WorkspaceHostTab;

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

  const [showAccountModal, setShowAccountModal] = useState(false);

  // Coming back from a Stripe card page (?payment=… or ?tip=…): confirm it
  // with the server so the job shows paid right away, then tidy the address.
  const [paymentReturn, setPaymentReturn] = useState<{
    tone: 'success' | 'info' | 'error';
    text: string;
    jobId?: string;
  } | null>(null);
  const paymentReturnHandledRef = useRef(false);
  useEffect(() => {
    if (paymentReturnHandledRef.current || !authReady || !userAccount?.uid) return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paymentFlag = params.get('payment');
    const tipFlag = params.get('tip');
    if (!paymentFlag && !tipFlag) return;
    paymentReturnHandledRef.current = true;
    const isTip = !paymentFlag && Boolean(tipFlag);
    const flag = paymentFlag || tipFlag;
    const sessionId = params.get('session_id') || '';
    const jobId = params.get('jobId') || undefined;
    for (const key of ['payment', 'tip', 'session_id', 'jobId']) params.delete(key);
    const rest = params.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`
    );

    if (flag === 'cancelled') {
      setPaymentReturn({
        tone: 'info',
        text: isTip ? 'Tip cancelled. Nothing was charged.' : 'Payment cancelled. Nothing was charged.',
        jobId,
      });
      return;
    }
    if (flag !== 'success') return;
    if (!sessionId) {
      setPaymentReturn({
        tone: 'success',
        text: isTip ? 'Thanks! Your tip is on its way.' : 'Thanks! Your payment is being recorded.',
        jobId,
      });
      return;
    }
    setPaymentReturn({ tone: 'info', text: 'Confirming your payment...', jobId });
    confirmCheckoutSession(sessionId)
      .then((res) => {
        if (res.status === 'paid') {
          setPaymentReturn({
            tone: 'success',
            text:
              res.kind === 'job_tip'
                ? 'Tip sent. 100% goes to your cleaner.'
                : 'Payment received. Your cleaner is paid through Stripe.',
            jobId: res.jobId,
          });
        } else if (res.status === 'processing') {
          setPaymentReturn({
            tone: 'info',
            text: 'Your bank payment is processing. We will mark it paid when it clears.',
            jobId: res.jobId,
          });
        } else {
          setPaymentReturn({
            tone: 'error',
            text: 'Stripe has not received this payment yet. You can try again from the job.',
            jobId: res.jobId,
          });
        }
      })
      .catch(() => {
        setPaymentReturn({
          tone: 'info',
          text: 'We could not confirm the payment yet. If you were charged, it will show on the job shortly.',
          jobId,
        });
      });
  }, [authReady, userAccount?.uid]);

  const accountRole = userAccount?.role;
  const activeView: ActiveView = isCleanerAccountRole(accountRole)
    ? 'cleaner'
    : 'host';
  const hostType: HostType = userAccount?.hostType || 'str_host';
  const currentPersona: WorkspacePersona =
    activeView === 'cleaner' ? 'cleaner' : hostType;

  // The tab lives in the address bar (`/host/ledger`, `/cleaner/profile`…) so tabs are
  // shareable and the back button works. Stripe return flags in the query string are
  // kept while switching tabs because the Earnings panel reads them when it mounts.
  const location = useLocation();
  const navigate = useNavigate();
  const route = parseWorkspacePath(location.pathname);
  const cleanerTab: CleanerTab = route?.cleanerTab ?? 'board';
  const hostTab: HostTab = route?.hostTab ?? 'jobs';
  const goToTabPath = useCallback(
    (pathname: string) => {
      if (window.location.pathname === pathname) return;
      navigate({ pathname, search: window.location.search });
    },
    [navigate]
  );
  const setCleanerTab = useCallback(
    (tab: CleanerTab) => goToTabPath(cleanerTabPath(tab)),
    [goToTabPath]
  );
  const setHostTab = useCallback((tab: HostTab) => goToTabPath(hostTabPath(tab)), [goToTabPath]);

  // Give the sticky header the landing page's scroll shadow and slimmer height.
  const [headerScrolled, setHeaderScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setHeaderScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Firestore synced datasets (used when signed in)
  const [fsOpenJobs, setFsOpenJobs] = useState<Job[]>([]);
  const [fsHostJobs, setFsHostJobs] = useState<Job[]>([]);
  const [fsAssignedJobs, setFsAssignedJobs] = useState<Job[]>([]);
  const [fsInvitedJobs, setFsInvitedJobs] = useState<Job[]>([]);
  const [fsProperties, setFsProperties] = useState<Property[]>([]);
  const [firestoreCleaners, setFirestoreCleaners] = useState<CleanerProfile[]>([]);
  const [fsReviews, setFsReviews] = useState<CleanerReview[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Selection & modals
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [claimingJobId, setClaimingJobId] = useState<string | null>(null);
  const [claimNotice, setClaimNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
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
  // On phones the filter selects fold away behind one "Filters" button.
  const [showBoardFilters, setShowBoardFilters] = useState(false);
  const [showCleanerFilters, setShowCleanerFilters] = useState(false);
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
  const [smsHistory, setSmsHistory] = useState<SimulatedSmsNotification[]>([]);
  const [activeToastSms, setActiveToastSms] = useState<SimulatedSmsNotification | null>(null);
  const [showSmsInbox, setShowSmsInbox] = useState<boolean>(false);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState<boolean>(false);
  const [showAdminModal, setShowAdminModal] = useState<boolean>(false);

  // Quick ask bar (header button or Ctrl/Cmd+K)
  const [showQuickAsk, setShowQuickAsk] = useState<boolean>(false);
  const [ledgerMonthPreset, setLedgerMonthPreset] = useState<string | null>(null);
  const consumeLedgerMonthPreset = useCallback(() => setLedgerMonthPreset(null), []);
  const quickAskShortcutLabel = useMemo(() => (isMacLike() ? '⌘K' : 'Ctrl K'), []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'k') return;
      if (event.isComposing) return;
      // Leave another open pop-up alone; the shortcut only opens the bar from the workspace itself.
      const otherDialogOpen = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
      ).some((el) => !el.hasAttribute('data-linx-quick-ask'));
      if (otherDialogOpen) return;
      event.preventDefault();
      setShowQuickAsk((open) => !open);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const firedSmsKeysRef = useRef<Set<string>>(new Set());
  const prevHostStatusesRef = useRef<Record<string, Job['status']>>({});
  const seededFsSmsRef = useRef<boolean>(false);

  useEffect(() => {
    if (!user) {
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
  }, [user]);

  useEffect(() => {
    // 'default' leaves the tab to the address bar, so a deep link such as
    // /host/ledger opens on that tab.
    if (!launchAction || launchAction === 'default') return;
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

  const uid = user?.uid || '';

  // The getting-started checklist shows as a card on the main screen; a user can hide it.
  const [checklistHidden, setChecklistHidden] = useState<boolean>(false);
  // Set when the cleaner uploads an ID here, so the getting-started hint updates at once
  // (the profile's idReviewPending flag only arrives on the next profile load).
  const [idSubmittedThisSession, setIdSubmittedThisSession] = useState<boolean>(false);
  useEffect(() => {
    if (!uid) {
      setChecklistHidden(false);
      return;
    }
    try {
      setChecklistHidden(window.localStorage.getItem(`linx_checklist_hidden_${uid}`) === '1');
    } catch {
      setChecklistHidden(false);
    }
  }, [uid]);
  const hideChecklist = useCallback(() => {
    setChecklistHidden(true);
    try {
      if (uid) window.localStorage.setItem(`linx_checklist_hidden_${uid}`, '1');
    } catch {
      /* storage unavailable: hide for this visit only */
    }
  }, [uid]);
  const displayName = userAccount?.displayName || user?.displayName || 'LINX Member';
  const cleanerProfile = firestoreCleanerProfile;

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

    if (!uid) return;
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
  }, [uid]);

  useEffect(() => {
    if (!calendarAccessToken) {
      autoSyncedTokenRef.current = null;
    }
  }, [calendarAccessToken]);

  useEffect(() => {
    const storageKey = `linx_favorites_${uid || 'anon'}`;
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
      const storageKey = `linx_favorites_${uid || 'anon'}`;
      try {
        window.localStorage.setItem(storageKey, JSON.stringify({ pinned, dismissed }));
      } catch {
        // ignore storage quota errors
      }
    },
    [uid]
  );

  const openJobs = useMemo(() => fsOpenJobs, [fsOpenJobs]);
  const hostJobs = useMemo(() => fsHostJobs, [fsHostJobs]);
  const assignedJobs = useMemo(() => fsAssignedJobs, [fsAssignedJobs]);
  const invitedJobs = useMemo(
    () =>
      fsInvitedJobs.filter(
        (j) =>
          j.assignedCleanerId !== uid &&
          (j.status === 'pending_acceptance' ||
            (j.status === 'open' && Boolean(j.selectedBidId)))
      ),
    [fsInvitedJobs, uid]
  );
  const properties = useMemo(() => fsProperties, [fsProperties]);

  const loadStaticCollections = async () => {
    if (!uid) return;
    const isCleaner = isCleanerAccountRole(accountRole);
    // The cleaner directory is a host feature; cleaners never render it, so skip the
    // 50-document read that was slowing down their first paint.
    const [propsList, cleanersList] = await Promise.all([
      isCleaner ? Promise.resolve<Property[]>([]) : listHostProperties(uid),
      isCleaner ? Promise.resolve<CleanerProfile[]>([]) : listCleanerProfiles(),
    ]);
    setFsProperties(propsList);
    setFirestoreCleaners(cleanersList);
  };

  useEffect(() => {
    if (!authReady || !uid) return;
    setLoadingData(true);
    loadStaticCollections().finally(() => setLoadingData(false));

    // Only the account's own role subscribes. A host never renders the open board
    // or the assigned/invited lists; a cleaner never renders `hostId == uid`. There is
    // no admin role in AccountRole (see types/linx.ts), so the split is two-way: an
    // account without a role yet is treated as a host, matching `activeView`.
    const isCleaner = isCleanerAccountRole(accountRole);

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

    const unsubs: Array<() => void> = [];

    if (isCleaner) {
      // Lists the cleaner never sees must not linger from a previous role.
      setFsHostJobs([]);
      updatePendingFromSnap('host', []);

      unsubs.push(
        onSnapshot(
          openQuery,
          (snap) => {
            updatePendingFromSnap('open', snap.docs);
            setFsOpenJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'jobs(open)')
        ),
        onSnapshot(
          assignedQuery,
          (snap) => {
            updatePendingFromSnap('assigned', snap.docs);
            setFsAssignedJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'jobs(assigned)')
        ),
        onSnapshot(
          invitedQuery,
          (snap) => {
            updatePendingFromSnap('invited', snap.docs);
            setFsInvitedJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'jobs(invited)')
        )
      );
    } else {
      setFsOpenJobs([]);
      setFsAssignedJobs([]);
      setFsInvitedJobs([]);
      updatePendingFromSnap('open', []);
      updatePendingFromSnap('assigned', []);
      updatePendingFromSnap('invited', []);

      unsubs.push(
        onSnapshot(
          hostQuery,
          (snap) => {
            updatePendingFromSnap('host', snap.docs);
            setFsHostJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'jobs(host)')
        )
      );
    }

    const unsubReviews = onSnapshot(
      reviewsQuery,
      (snap) => {
        setFsReviews(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CleanerReview, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'reviews')
    );

    // Reviews back both the host's cleaner directory and the cleaner's own profile.
    unsubs.push(unsubReviews);

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [authReady, uid, accountRole]);

  const handleUpdateSmsPrefs = useCallback((next: SmsPreferences) => {
    setSmsPrefs(next);
    saveSmsPreferences(next);
  }, []);

  const dispatchSimulatedSms = useCallback(
    (job: Job, event: SmsTriggerEvent, options?: { isPreviewTest?: boolean }) => {
      // Real users get real texts from the server; the simulation is a local preview only.
      if (!SMS_SIMULATION_ENABLED) return;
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
    if (!seededFsSmsRef.current) {
      if (fsHostJobs.length > 0) {
        seededFsSmsRef.current = true;
        setSmsHistory(
          SMS_SIMULATION_ENABLED ? buildInitialSmsHistoryFromJobs(fsHostJobs, smsPrefs) : []
        );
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
  }, [fsHostJobs, smsPrefs, dispatchSimulatedSms]);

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

  const handleSelectPersona = (next: WorkspacePersona) => {
    setSelectedJobId(null);
    if (!isCleanerAccountRole(accountRole) && next !== 'cleaner') {
      void setHostType(next);
      setHostRadiusOriginTouched(false);
    }
  };

  const allCleaners = useMemo(() => {
    const map = new Map<string, CleanerProfile>();
    for (const fc of firestoreCleaners) {
      if (isCleanerActiveInMarketplace(fc)) {
        map.set(fc.uid, fc);
      }
    }
    return Array.from(map.values());
  }, [firestoreCleaners]);

  const allReviews = useMemo(() => {
    const map = new Map<string, CleanerReview>();
    for (const r of fsReviews) map.set(r.id, r);
    return Array.from(map.values());
  }, [fsReviews]);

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
    if (!authReady || !uid || !activeMessageJobIdsKey) {
      if (!uid) {
        setFsActiveMessagesByJobId({});
      }
      return;
    }

    const ids = activeMessageJobIdsKey.split('|').filter(Boolean);
    const unsubs = ids.map((jobId) => {
      const path = `jobs/${jobId}/messages`;
      // Newest 60, shown oldest first, so the panel (which now reuses this stream) keeps the latest notes.
      const q = query(
        collection(db, 'jobs', jobId, 'messages'),
        orderBy('createdAt', 'desc'),
        limit(60)
      );
      return onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<JobMessage, 'id'>),
            }))
            .reverse();
          setFsActiveMessagesByJobId((prev) => ({ ...prev, [jobId]: rows }));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, path)
      );
    });

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [authReady, uid, activeMessageJobIdsKey]);

  const drawerMessagesByJobId = fsActiveMessagesByJobId;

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
  const openJobBoard = useMemo(() => {
    let hiddenByHoursCount = 0;
    const visible = openJobs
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
        if (radiusMiles > 0 && cleanerOriginPoint) {
          const jobPoint = townLocations[job.town];
          if (jobPoint) {
            const dist = computeMilesBetween(cleanerOriginPoint, jobPoint, geometryLib);
            if (dist !== null && dist > radiusMiles) return false;
          }
        }
        // Hours last, so the count only covers jobs the other filters would show.
        if (matchWeeklyHours && cleanerProfile?.availability) {
          const dayKey = getDayKeyFromDate(job.scheduledDate);
          const hours = (cleanerProfile.availability[dayKey] || '').trim().toLowerCase();
          if (hours === 'off' || hours === '') {
            hiddenByHoursCount += 1;
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
    return { visible, hiddenByHoursCount };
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
  const filteredOpenJobs = openJobBoard.visible;
  const openJobsHiddenByHours = openJobBoard.hiddenByHoursCount;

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
        return matchesHostStatusFilter(j.status, hostStatusFilter);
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
      cleanType:
        prop.propertyType === 'airbnb_str'
          ? 'turnover'
          : prop.propertyType === 'commercial'
            ? 'commercial'
            : 'standard',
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
    const jobId = await createJobWithAccess(uid, displayName, input);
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
      if (uid) {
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
    [uid, properties]
  );

  const handleRemoveGoogleSyncRule = useCallback(
    (propertyId: string) => {
      setGcalSyncRules((prev) => {
        const next = prev.filter((r) => r.propertyId !== propertyId);
        saveGoogleCalendarSyncRules(uid, next);
        return next;
      });
      if (uid) {
        void deleteUserCalendarRule(uid, propertyId);
      }
    },
    [uid]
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
    await updatePropertyIcal(prop.id, icalUrl, icalConnected);
    requestStrProQuantityReconcile();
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
    await updatePropertyIcal(prop.id, icalUrl, icalConnected);
    requestStrProQuantityReconcile();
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
      const jobId = await createJobWithAccess(uid, displayName, input);
      if (!firstJobId) firstJobId = jobId;
    }
    await loadStaticCollections();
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

            const jobId = await createJobWithAccess(uid, displayName, input);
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
              if (uid) {
                void upsertUserCalendarRule(uid, updatedRule);
              }
              return updatedRule;
            });
            saveGoogleCalendarSyncRules(uid, next);
            return next;
          });
        }

        if (totalImported > 0) {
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
            'Google Calendar checked — all upcoming turnovers are already scheduled in LINX.'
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
    [calendarAccessToken, activeView, hostType, gcalSyncRules, hostJobs, properties, uid, displayName]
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
      const senderDisplay =
        senderRole === 'cleaner'
          ? cleanerProfile?.displayName || displayName
          : displayName;
      await sendJobMessage(job.id, uid, senderDisplay, senderRole, trimmed);
      handleMarkThreadRead(job.id);
    },
    [
      cleanerProfile?.displayName,
      displayName,
      uid,
      handleMarkThreadRead,
    ]
  );

  const handleDrawerAdvanceStatus = useCallback(
    async (job: Job, next: 'on_the_way' | 'arrived' | 'completed') => {
      await updateJobExecutionStatus(job.id, next);

      if (next === 'on_the_way' || next === 'arrived') {
        dispatchSimulatedSms({ ...job, status: next }, next);
      }
    },
    [dispatchSimulatedSms]
  );

  const handleOpenJobFromDrawer = useCallback(
    (job: Job) => {
      if (activeView === 'host') {
        setHostTab('jobs');
        setHostStatusFilter('all');
      } else {
        setCleanerTab(job.status === 'open' ? 'board' : 'my_jobs');
      }
      setSelectedJobId(job.id);
      setShowMessagingDrawer(false);
    },
    [uid, activeView]
  );

  const hasStrProperties =
    properties.some((p) => p.propertyType === 'airbnb_str') || hostType === 'str_host';
  const isStrHost = activeView === 'host' && hasStrProperties;

  const quickAskContext = useMemo<QuickAskContext>(() => {
    if (activeView === 'cleaner') {
      return {
        role: 'cleaner',
        today: todayIsoDate(0),
        jobs: myActiveCleanerJobs.map((j) => ({
          id: j.id,
          date: j.scheduledDate,
          propertyName: j.propertyName,
          propertyId: j.propertyId,
          counterpartId: j.hostId,
          counterpartName: j.hostName,
        })),
      };
    }
    return {
      role: 'host',
      today: todayIsoDate(0),
      properties: properties.map((p) => ({ id: p.id, name: p.name, town: p.town })),
      cleaners: allCleaners
        .filter((c) => c.uid !== uid)
        .map((c) => ({ id: c.uid, name: c.displayName || '' })),
      jobs: hostJobs
        .filter((j) => !['cancelled', 'expired'].includes(j.status))
        .map((j) => ({
          id: j.id,
          date: j.scheduledDate,
          propertyName: j.propertyName,
          propertyId: j.propertyId,
          counterpartId: j.assignedCleanerId || undefined,
          counterpartName: j.assignedCleanerName || undefined,
        })),
    };
    // showQuickAsk keeps "today" fresh each time the bar opens.
  }, [activeView, myActiveCleanerJobs, properties, allCleaners, hostJobs, uid, showQuickAsk]);

  const selectPersonaAndClose = (next: WorkspacePersona) => {
    setHostDateFilter(null);
    setCleanerWeekdayFilter(null);
    handleSelectPersona(next);
  };

  const onboardingStep = useMemo(() => {
    if (!userAccount || loadingData) return null;
    return getOnboardingStep({
      role: isCleanerAccountRole(accountRole) ? 'cleaner' : 'customer',
      propertyCount: properties.length,
      jobCount: activeView === 'cleaner' ? assignedJobs.length : hostJobs.length,
      cleanerActive: Boolean(cleanerProfile?.marketplaceActive),
      cleanerHasRate: Boolean(cleanerProfile?.hourlyGuide && cleanerProfile.hourlyGuide > 0),
      cleanerHasServiceTowns: Boolean(cleanerProfile?.serviceTowns?.length),
    });
  }, [userAccount, loadingData, accountRole, properties.length, activeView, assignedJobs.length, hostJobs.length, cleanerProfile]);

  // Getting-started steps. These render as a card inside the workspace (not a separate
  // screen) so every step's button can open the tab or pop-up it points at.
  const checklistIsCleaner = isCleanerAccountRole(accountRole);
  const cleanerIdReady = Boolean(cleanerProfile?.idVerified);
  const cleanerPayoutReady = Boolean(
    userAccount?.stripeConnectChargesEnabled && userAccount?.stripeConnectPayoutsEnabled
  );
  const bookLockHint = !cleanerIdReady
    ? cleanerProfile?.idReviewPending || idSubmittedThisSession
      ? 'Books once your ID is approved'
      : 'Finish your ID check to book'
    : !cleanerPayoutReady
      ? 'Set up payouts to book'
      : '';
  const handleClaimJob = async (job: Job) => {
    if (claimingJobId) return;
    setClaimingJobId(job.id);
    setClaimNotice(null);
    try {
      await claimJob(job.id);
      setClaimNotice({
        kind: 'ok',
        text: `Booked: ${job.propertyName}, ${formatReadableDate(job.scheduledDate)}. It's in your schedule.`,
      });
    } catch (err) {
      setClaimNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not book this clean. Please try again.',
      });
    } finally {
      setClaimingJobId(null);
    }
  };
  // Short lock hint for the job card when the cleaner's own hours block the day.
  // The detail panel shows the same rule with a link to edit hours.
  const cardDayOffHint = (job: Job): string => {
    const dayOff = describeCleanerDayOff(cleanerProfile, job.scheduledDate);
    if (!dayOff) return '';
    return dayOff.reason === 'weekly_off'
      ? `You're Off on ${dayOff.dayName}s. Edit hours in Profile to apply.`
      : 'You blocked this date. Edit your calendar in Profile to apply.';
  };
  // Card "Apply" on an open-to-applicants job: the same posted-price application the
  // detail panel sends, so the button does what its label says.
  const handleApplyAtPostedPrice = async (job: Job) => {
    if (claimingJobId) return;
    setClaimingJobId(job.id);
    setClaimNotice(null);
    try {
      await submitJobBid(
        job,
        {
          uid,
          displayName: cleanerProfile?.displayName || displayName,
          idVerified: cleanerProfile?.idVerified ?? false,
          backgroundChecked: cleanerProfile?.backgroundCheckStatus === 'verified',
          isInsured: cleanerProfile?.insuranceStatus === 'verified',
          insuranceBonded: Boolean(cleanerProfile?.insuranceBonded),
          insuranceCarrier: cleanerProfile?.insuranceCarrier,
          insuranceCoverageLimit: cleanerProfile?.insuranceCoverageLimit,
          yearsExperience: cleanerProfile?.yearsExperience ?? 1,
          bringsSupplies: cleanerProfile?.bringsSupplies ?? true,
        },
        job.postedPrice,
        'take_posted',
        'Available during your posted window at the posted price.'
      );
      setSelectedJobId(job.id);
      setClaimNotice({
        kind: 'ok',
        text: `Application sent for ${job.propertyName}, ${formatReadableDate(job.scheduledDate)} at $${job.postedPrice}. The host will pick from applicants.`,
      });
    } catch (err) {
      setClaimNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : "We couldn't send your application. Please try again.",
      });
    } finally {
      setClaimingJobId(null);
    }
  };
  const openIdVerification = () => {
    setCleanerTab('profile');
    window.setTimeout(() => {
      document
        .getElementById('linx-id-verification')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  };
  const firstCleanAction = () => {
    const prop = pickPropertyForFirstClean(properties);
    if (prop) {
      handleQuickBookProperty(prop);
    } else {
      setPostPreset(undefined);
      setShowPostModal(true);
    }
  };
  const openHostJobs = () => {
    setSelectedJobId(null);
    setHostDateFilter(null);
    setHostTab('jobs');
  };
  const setupSteps: SetupStripStep[] = checklistIsCleaner
    ? [
        {
          id: 'profile',
          label: 'Profile',
          done: true,
          hint: '',
          actionLabel: '',
          action: () => setCleanerTab('profile'),
        },
        {
          id: 'id',
          label: 'ID',
          done: cleanerIdReady,
          waiting: Boolean(cleanerProfile?.idReviewPending || idSubmittedThisSession),
          hint:
            cleanerProfile?.idReviewPending || idSubmittedThisSession
              ? 'LINX is checking your ID. You can set up payouts meanwhile.'
              : 'Upload a photo ID so hosts can book you.',
          actionLabel: cleanerProfile?.idReviewPending || idSubmittedThisSession ? 'View' : 'Upload ID',
          action: openIdVerification,
        },
        {
          id: 'payouts',
          label: 'Payouts',
          done: cleanerPayoutReady,
          hint: 'Connect your bank with Stripe so you get paid after each clean.',
          actionLabel: 'Set up',
          action: () => setCleanerTab('ledger'),
        },
        {
          id: 'jobs',
          label: 'Jobs',
          done: assignedJobs.length > 0,
          hint:
            cleanerIdReady && cleanerPayoutReady
              ? 'Tap Book now on a fixed-price job, or apply to one open to quotes.'
              : 'Look at jobs near you now. Booking opens once setup is done.',
          actionLabel: 'See jobs',
          action: () => setCleanerTab('board'),
        },
      ]
    : [
        {
          id: 'place',
          label: 'Place',
          done: properties.length > 0,
          hint: 'Add your place once: address and size. Paste your Airbnb calendar link if you have one.',
          actionLabel: 'Add place',
          action: () => setHostTab('properties'),
        },
        {
          id: 'post',
          label: 'Post',
          done: hostJobs.length > 0,
          hint: 'Your place is filled in. Pick a date, a time and a price.',
          actionLabel: 'Post a clean',
          action: firstCleanAction,
        },
        {
          id: 'pick',
          label: 'Pick',
          done: hostJobs.some((j) => Boolean(j.assignedCleanerId)),
          hint: 'You get a text when a cleaner applies. Open the clean and tap Hire.',
          actionLabel: 'See cleans',
          action: openHostJobs,
        },
        {
          id: 'track',
          label: 'Track',
          done: hostJobs.some((j) => ['on_the_way', 'arrived', 'completed', 'paid'].includes(j.status)),
          hint: 'Your cleaner taps On my way, Arrived and Done. You see each step here.',
          actionLabel: 'See cleans',
          action: openHostJobs,
        },
        {
          id: 'pay',
          label: 'Pay',
          done: hostJobs.some(
            (j) => j.status === 'paid' || getEffectiveJobPaymentStatus(j) === 'captured'
          ),
          hint: 'When the clean is done, tap Pay on its row.',
          actionLabel: 'See cleans',
          action: openHostJobs,
        },
      ];
  const allStepsDone = setupSteps.length > 0 && setupSteps.every((step) => step.done);
  useEffect(() => {
    if (allStepsDone && !checklistHidden) hideChecklist();
  }, [allStepsDone, checklistHidden, hideChecklist]);

  // Rendered after every hook above so the setup screens never change the hook count.
  if (onboardingStep === 'host_setup' && user && userAccount) {
    return (
      <HostSetupScreen
        hostId={user.uid}
        hostName={userAccount.displayName || user.displayName || 'Host'}
        setHostType={setHostType}
        onSignOut={() => { void logout().then(() => onReturnHome()); }}
        onDone={() => {
          setLoadingData(true);
          listHostProperties(user.uid).then((props) => {
            setFsProperties(props);
            setLoadingData(false);
          });
        }}
      />
    );
  }

  if (onboardingStep === 'cleaner_setup' && user && userAccount) {
    return (
      <CleanerSetupScreen
        uid={user.uid}
        displayName={userAccount.displayName || user.displayName || 'Cleaner'}
        photoUrl={user.photoURL || ''}
        existsAlready={Boolean(cleanerProfile)}
        onSignOut={() => { void logout().then(() => onReturnHome()); }}
        onDone={() => {
          refreshCleanerProfile();
        }}
      />
    );
  }

  const showSetupStrip =
    Boolean(user && userAccount) && !checklistHidden && setupSteps.some((step) => !step.done);
  // Quick ask only moves around the app or opens an existing form prefilled. Anything that
  // posts, books, pays or sends still waits for the person to press its own button.
  const runQuickAsk = (action: QuickAskAction) => {
    setShowQuickAsk(false);
    switch (action.type) {
      case 'host_tab':
        setSelectedJobId(null);
        if (action.tab === 'jobs') setHostDateFilter(null);
        setHostTab(action.tab);
        break;
      case 'host_day':
        setSelectedJobId(null);
        setHostTab('jobs');
        setHostDateFilter(action.date);
        setHostStatusFilter('all');
        break;
      case 'post_job': {
        const prop = properties.find((p) => p.id === action.propertyId);
        const cleanType: CleanType | undefined =
          action.cleanType ||
          (prop ? (prop.propertyType === 'airbnb_str' ? 'turnover' : 'standard') : undefined);
        setPostPreset({
          ...(prop
            ? {
                propertyId: prop.id,
                propertyName: prop.name,
                town: prop.town,
                beds: prop.beds,
                baths: prop.baths,
                sqft: prop.sqft,
                postedPrice: prop.defaultPrice,
                notes: prop.accessNotes,
                invitedCleanerId: prop.defaultCleanerId || '',
                access: {
                  hostId: prop.hostId,
                  streetAddress: prop.streetAddress,
                  gateCode: prop.gateCode,
                  accessNotes: prop.accessNotes,
                },
              }
            : {}),
          ...(cleanType ? { cleanType } : {}),
          ...(action.date ? { scheduledDate: action.date } : {}),
          ...(action.cleanerId ? { invitedCleanerId: action.cleanerId } : {}),
        });
        setShowPostModal(true);
        break;
      }
      case 'open_property': {
        setSelectedJobId(null);
        setHostTab('properties');
        window.setTimeout(() => {
          const card = document.getElementById(`linx-property-${action.propertyId}`);
          if (!card) return;
          card.scrollIntoView({ behavior: 'smooth', block: 'start' });
          card.focus({ preventScroll: true });
          card.setAttribute('data-linx-arrived', '');
          window.setTimeout(() => card.removeAttribute('data-linx-arrived'), 1800);
        }, 120);
        break;
      }
      case 'view_cleaner': {
        const cleaner = allCleaners.find((c) => c.uid === action.cleanerId);
        if (cleaner) {
          setSelectedViewerCleaner(cleaner);
        } else {
          setHostTab('cleaners');
        }
        break;
      }
      case 'messages':
        openMessagingDrawer(action.jobId ?? null);
        break;
      case 'calendar_sync':
        setHostTab('properties');
        openIcalSyncModal(null);
        break;
      case 'google_calendar':
        openGoogleCalendarModal(null, null);
        break;
      case 'sms_inbox':
        handleOpenSmsInbox();
        break;
      case 'open_jobs':
        setSelectedJobId(null);
        setCleanerTab('board');
        setCleanerWeekdayFilter(action.weekday ?? null);
        if (action.near) {
          setRadiusMiles(25);
          setBoardDisplayMode('list');
        }
        break;
      case 'my_jobs':
        setCleanerTab('my_jobs');
        setSelectedJobId(action.jobId ?? null);
        break;
      case 'earnings':
        setSelectedJobId(null);
        if (action.monthKey) setLedgerMonthPreset(action.monthKey);
        setCleanerTab('ledger');
        break;
      case 'profile':
        setSelectedJobId(null);
        setCleanerTab('profile');
        break;
      case 'insurance':
        setSelectedViewerCleaner(null);
        setShowInsuranceModal(true);
        break;
      case 'background_check':
        setShowBgCheckModal(true);
        break;
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      {/* Modern No-Sidebar Floating Glass Top Bar */}
      <header
        className={`landing-header sticky top-0 z-30 bg-glass backdrop-blur-2xl border-b ${
          headerScrolled
            ? 'border-line shadow-[0_8px_24px_-18px_rgba(15,23,42,0.45)]'
            : 'border-line-soft'
        }`}
      >
        <div
          className={`landing-header-inner max-w-[1320px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-4 ${
            headerScrolled ? 'h-14' : 'h-16'
          }`}
        >
          {/* Left Zone: Brand Wordmark + Clean 2-Way Toggle (Only when account has both roles or previewing) */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={onReturnHome}
              aria-label="LINX home"
              className="inline-flex items-center gap-2 hover:opacity-85 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LinxMark
                className={`shadow-xs rounded-xl transition-[width,height] duration-200 motion-reduce:transition-none ${
                  headerScrolled ? 'w-8 h-8' : 'w-9 h-9'
                }`}
              />
              <span className="linx-wordmark hidden sm:inline text-xl font-semibold text-ink">
                LINX
              </span>
            </button>
            <span className="hidden sm:inline text-xs text-ink-muted/70 hover:text-accent transition-colors cursor-pointer select-none" onClick={onReturnHome}>
              View site
            </span>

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
                  label="Open board"
                  count={filteredOpenJobs.length}
                />
                <TopNavPill
                  active={cleanerTab === 'my_jobs'}
                  onClick={() => {
                    setCleanerTab('my_jobs');
                    setSelectedJobId(null);
                  }}
                  label="My jobs"
                  count={myActiveCleanerJobs.length}
                  dimmed={myActiveCleanerJobs.length === 0}
                />
                <TopNavPill
                  active={cleanerTab === 'profile'}
                  onClick={() => {
                    setCleanerTab('profile');
                    setSelectedJobId(null);
                  }}
                  label="Profile & hours"
                />
                <TopNavPill
                  active={cleanerTab === 'ledger'}
                  onClick={() => {
                    setCleanerTab('ledger');
                    setSelectedJobId(null);
                  }}
                  label="Earnings"
                  dimmed={myActiveCleanerJobs.length === 0}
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
                  dimmed={hostActiveCount === 0}
                />
              </>
            )}
          </nav>

          {/* Right Zone: Clean Utilities + Primary CTA + Account */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowQuickAsk(true)}
              aria-haspopup="dialog"
              aria-keyshortcuts="Control+K Meta+K"
              aria-label="Quick ask: type where you want to go"
              title={`Quick ask (${quickAskShortcutLabel})`}
              className="inline-flex items-center justify-center gap-2 h-10 min-w-10 px-2.5 xl:pl-3 xl:pr-2 text-xs font-medium text-ink-muted bg-surface/85 backdrop-blur-md border border-line rounded-full hover:border-accent-line hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span className="hidden xl:inline">Ask LINX</span>
              <kbd className="linx-kbd hidden xl:inline-flex" aria-hidden="true">
                {quickAskShortcutLabel}
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => openMessagingDrawer(null)}
              title="In-app Job Messages"
              aria-label={totalUnreadMessages > 0 ? `Chat ${totalUnreadMessages} unread messages` : 'Chat'}
              className="inline-flex items-center justify-center gap-1.5 h-10 min-w-10 px-2.5 xl:px-3 text-xs font-semibold text-ink bg-surface/85 backdrop-blur-md border border-line rounded-full hover:border-accent-line transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span className="hidden xl:inline">Chat</span>
              {totalUnreadMessages > 0 && (
                <span className="font-mono tabular-nums text-warning font-bold">
                  {totalUnreadMessages}
                </span>
              )}
            </button>

            {activeView === 'cleaner' && (
              <button
                type="button"
                onClick={() => setShowBgCheckModal(true)}
                aria-label={`Background check ${
                  cleanerProfile?.backgroundCheckStatus === 'verified'
                    ? 'Verified'
                    : cleanerProfile?.backgroundCheckStatus === 'pending' ||
                        bgCheckRecord?.status === 'pending'
                      ? 'Pending'
                      : 'Screening'
                }`}
                className={`inline-flex items-center justify-center gap-1.5 h-10 min-w-10 px-3 sm:px-3.5 text-xs font-semibold rounded-full active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  cleanerProfile?.backgroundCheckStatus === 'verified'
                    ? 'bg-success-soft border border-success-line text-success hover:border-success'
                    : cleanerProfile?.backgroundCheckStatus === 'pending' ||
                        bgCheckRecord?.status === 'pending'
                      ? 'bg-warning-soft border border-warning-line text-warning hover:border-warning'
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
                aria-label="Post a clean"
                className="inline-flex items-center justify-center gap-1.5 h-10 w-10 sm:w-auto sm:h-auto sm:px-4 sm:py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full active:scale-[0.98] shadow-[0_2px_12px_-2px_rgba(37,99,235,0.4)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Post clean</span>
              </button>
            )}

              <div className="flex items-center gap-1.5 shrink-0">
                {isPlatformAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowAdminModal(true)}
                    title="LINX Operations Console"
                    className="inline-flex items-center justify-center gap-1.5 h-10 min-w-10 px-3 text-xs font-semibold text-accent bg-accent-soft border border-accent-line rounded-full hover:bg-cta hover:text-cta-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                  className="w-10 h-10 rounded-full bg-surface-solid border border-line hover:border-accent text-accent font-display font-bold text-xs flex items-center justify-center transition-colors cursor-pointer"
                >
                  {displayName.slice(0, 1).toUpperCase()}
                </button>
                <button
                  type="button"
                  onClick={() => { void logout().then(() => onReturnHome()); }}
                  title="Sign out"
                  aria-label="Sign out"
                  className="hidden sm:inline-flex items-center justify-center w-10 h-10 text-ink-secondary hover:text-danger rounded-full hover:bg-danger-soft cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
          </div>
        </div>
      </header>


      {/* Centered Full-Bleed Bento Workspace Canvas */}
      <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-[calc(7.5rem+env(safe-area-inset-bottom))] lg:pb-12">
        {showSetupStrip && (
          <div className="mb-6">
            <SetupStrip steps={setupSteps} onDismiss={hideChecklist} />
          </div>
        )}
        {/* CLEANER: OPEN JOB BOARD COCKPIT */}
        {activeView === 'cleaner' && cleanerTab === 'board' && (
          // Open jobs come first, then the cleaner's own schedule, then the overview tiles.
          <div className="flex flex-col gap-6">
            <div className="order-last empty:hidden">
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
            </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-2xl sm:text-3xl leading-tight font-semibold text-ink">
                  Open jobs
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
                      className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-10 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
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
                      className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-10 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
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
                  aria-label="Search open jobs by town or home"
                  className="px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full flex-1 min-w-0 sm:flex-none sm:w-48 focus:outline-none focus:border-accent"
                />
                <MobileFiltersButton
                  expanded={showBoardFilters}
                  controls="open-job-filters"
                  activeCount={
                    (stateFilter !== 'ALL' ? 1 : 0) +
                    (townFilter !== 'All' ? 1 : 0) +
                    (cleanTypeFilter !== 'all' ? 1 : 0) +
                    (radiusMiles > 0 ? 1 : 0)
                  }
                  onToggle={() => setShowBoardFilters((v) => !v)}
                />
                <div
                  id="open-job-filters"
                  className={`${showBoardFilters ? 'grid' : 'hidden'} grid-cols-2 gap-2 w-full sm:contents`}
                >
                  <select
                    aria-label="Filter jobs by New England state"
                    value={stateFilter}
                    onChange={(e) =>
                      handleSelectStateFilter(e.target.value as NewEnglandStateCode, 'board')
                    }
                    className="min-w-0 w-full sm:w-auto px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                  >
                    {NEW_ENGLAND_STATES.map((st) => {
                      const count =
                        st.code === 'ALL'
                          ? openJobs.length
                          : openJobs.filter((j) => getStateFromLocation(j.town) === st.code).length;
                      if (st.code !== 'ALL' && count === 0) return null;
                      return (
                        <option key={st.code} value={st.code}>
                          {st.code === 'ALL' ? `All states (${count})` : `${st.label} (${count})`}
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
                    className="min-w-0 w-full sm:w-auto px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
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
                    className="min-w-0 w-full sm:w-auto px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                  >
                    <option value="all">All types</option>
                    <option value="turnover">Guest turnover</option>
                    <option value="standard">Standard clean</option>
                    <option value="deep">Deep clean</option>
                    <option value="move_out">Move-out clean</option>
                  </select>
                  <CommittedTownInput
                    aria-label="Base city or town for distance radius"
                    value={radiusOriginTown}
                    onCommit={(town) => {
                      setRadiusOriginTouched(true);
                      setRadiusOriginTown(town);
                    }}
                    extraLocations={openJobExtraLocations}
                    placeholder="Base town, like Saco, ME"
                    className="min-w-0 w-full sm:w-48"
                    inputClassName="w-full px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                  />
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
                    className="min-w-0 w-full sm:w-auto px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full font-mono tabular-nums focus:outline-none focus:border-accent"
                  >
                    {RADIUS_OPTIONS_MILES.map((mi) => (
                      <option key={mi} value={mi}>
                        {mi === 0 ? 'Any distance' : `≤ ${mi} mi`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className={selectedJob ? 'xl:col-span-7' : 'xl:col-span-12'}>
                  {boardDisplayMode === 'list' && (cleanerProfile?.homeTown || radiusOriginTown) && (
                    <div className="mb-4">
                      <CleanerAreaMap
                        town={cleanerProfile?.homeTown || radiusOriginTown}
                        onOpenMap={() => setBoardDisplayMode('map')}
                      />
                    </div>
                  )}
                  {boardDisplayMode === 'map' ? (
                    <div className="space-y-4">
                      {!loadingData && filteredOpenJobs.length === 0 && (
                        <div className="glass-panel rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
                          <span>
                            {openJobsHiddenByHours > 0 ? (
                              <>
                                {openJobsHiddenByHours === 1
                                  ? '1 job is hidden because it falls on a day you\u2019re Off.'
                                  : `${openJobsHiddenByHours} jobs are hidden because they fall on days you\u2019re Off.`}
                              </>
                            ) : (
                              <>
                                No open jobs near you yet
                                {stateFilter !== 'ALL' ? ` in ${getStateLabel(stateFilter)}` : ''}
                                {radiusMiles > 0
                                  ? ` within ${radiusMiles} mi of ${radiusOriginTown}`
                                  : ''}
                                .
                              </>
                            )}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {(stateFilter !== 'ALL' || townFilter !== 'All') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStateFilter('ALL');
                                  setTownFilter('All');
                                }}
                                className="px-3.5 py-2 font-medium text-ink bg-surface-subtle border border-line-strong rounded-full hover:border-accent-line transition-colors cursor-pointer"
                              >
                                Show all New England
                              </button>
                            )}
                            {radiusMiles > 0 && (
                              <button
                                type="button"
                                onClick={() => setRadiusMiles(0)}
                                className="px-3.5 py-2 font-medium text-ink bg-surface-subtle border border-line-strong rounded-full hover:border-accent-line transition-colors cursor-pointer"
                              >
                                Clear radius
                              </button>
                            )}
                            {matchWeeklyHours && (
                              <button
                                type="button"
                                onClick={() => setMatchWeeklyHours(false)}
                                className="px-3.5 py-2 font-medium text-ink bg-surface-subtle border border-line-strong rounded-full hover:border-accent-line transition-colors cursor-pointer"
                              >
                                Show all days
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
                    <div className="glass-panel rounded-3xl p-8 text-center space-y-3">
                      <LinxBuddy className="w-20 h-auto mx-auto text-ink" />
                      <p className="text-base font-semibold text-ink">
                        {openJobsHiddenByHours > 0
                          ? openJobsHiddenByHours === 1
                            ? '1 job is hidden by your hours'
                            : `${openJobsHiddenByHours} jobs are hidden by your hours`
                          : 'No open jobs near you yet'}
                      </p>
                      <p className="text-sm text-ink-muted max-w-md mx-auto">
                        {openJobsHiddenByHours > 0
                          ? openJobsHiddenByHours === 1
                            ? 'It falls on a day you\u2019re marked Off. Show all days to see it, or update your hours in your profile.'
                            : 'They fall on days you\u2019re marked Off. Show all days to see them, or update your hours in your profile.'
                          : 'Widen your state, city, or distance filters to see more jobs.'}
                      </p>
                      <div className="flex flex-wrap justify-center gap-3 pt-1">
                        {openJobsHiddenByHours > 0 && matchWeeklyHours && (
                          <button
                            type="button"
                            onClick={() => setMatchWeeklyHours(false)}
                            className="px-5 py-2.5 text-sm font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] transition-all shadow-sm cursor-pointer"
                          >
                            Show all days
                          </button>
                        )}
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
                            Show all New England
                          </button>
                        )}
                        {radiusMiles > 0 && (
                          <button
                            type="button"
                            onClick={() => setRadiusMiles(0)}
                            className="px-4 py-2 text-xs font-medium text-ink bg-surface-subtle border border-line-strong rounded-full cursor-pointer"
                          >
                            Any distance
                          </button>
                        )}
                        {matchWeeklyHours && openJobsHiddenByHours === 0 && (
                          <button
                            type="button"
                            onClick={() => setMatchWeeklyHours(false)}
                            className="px-4 py-2 text-xs font-medium text-ink bg-surface-subtle border border-line-strong rounded-full cursor-pointer"
                          >
                            Show all days
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setStateFilter('ALL');
                          setTownFilter('All');
                          setSearchText('');
                          setRadiusMiles(0);
                          setMatchWeeklyHours(false);
                        }}
                        className={`mt-1 px-5 py-2.5 text-sm font-semibold rounded-full active:scale-[0.98] transition-all cursor-pointer ${
                          openJobsHiddenByHours > 0
                            ? 'text-ink bg-surface-subtle border border-line-strong hover:border-accent-line'
                            : 'text-cta-ink bg-cta hover:bg-cta-hover shadow-sm'
                        }`}
                      >
                        Browse all jobs
                      </button>
                    </div>
                  ) : (
                    <>
                    {claimNotice && (
                      <div
                        role={claimNotice.kind === 'error' ? 'alert' : 'status'}
                        className={`mb-3 flex items-start justify-between gap-3 rounded-2xl px-4 py-3 text-sm ${
                          claimNotice.kind === 'error'
                            ? 'bg-danger-soft text-danger border border-danger-line'
                            : 'bg-success-soft text-success border border-success-line'
                        }`}
                      >
                        <span>{claimNotice.text}</span>
                        <button
                          type="button"
                          onClick={() => setClaimNotice(null)}
                          aria-label="Dismiss"
                          className="shrink-0 cursor-pointer opacity-70 hover:opacity-100"
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                    <div className="glass-panel rounded-3xl overflow-hidden divide-y divide-line-soft">
                      {filteredOpenJobs.map((job) => (
                        <OpenJobRow
                          key={job.id}
                          job={job}
                          distanceMiles={
                            cleanerOriginPoint && townLocations[job.town]
                              ? computeMilesBetween(cleanerOriginPoint, townLocations[job.town], geometryLib)
                              : null
                          }
                          originTown={radiusOriginTown}
                          selected={selectedJobId === job.id}
                          invited={job.invitedCleanerId === uid}
                          onSelect={() => setSelectedJobId(job.id)}
                          bookAction={
                            job.invitedCleanerId
                              ? undefined
                              : {
                                  locked: Boolean(bookLockHint || cardDayOffHint(job)),
                                  hint: bookLockHint || cardDayOffHint(job),
                                  busy: claimingJobId === job.id,
                                  onClick: () =>
                                    job.allowBids
                                      ? handleApplyAtPostedPrice(job)
                                      : handleClaimJob(job),
                                }
                          }
                        />
                      ))}
                    </div>
                    </>
                  )}
                </div>

                {selectedJob && (
                  <JobDetailSlot
                    label={`Job details: ${selectedJob.propertyName}`}
                    onClose={() => setSelectedJobId(null)}
                  >
                    <JobDetailPanel
                      job={selectedJob}
                      liveMessages={fsActiveMessagesByJobId[selectedJob.id]}
                      currentUid={uid}
                      currentUserName={displayName}
                      activeView={activeView}
                      hostType={hostType}
                      cleanerProfile={cleanerProfile}
                      availableCleaners={allCleaners}
                      existingReview={reviewByJobId.get(selectedJob.id) || null}
                      cleanerSummariesByUid={ratingSummaryByCleaner}
                      smsNotifications={smsByJobId[selectedJob.id] || []}
                      smsPrefs={SMS_SIMULATION_ENABLED ? smsPrefs : undefined}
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

                      bookLockHint={bookLockHint}
                      onClose={() => setSelectedJobId(null)}
                      onRebookJob={handleOpenRebook}
                      onJobUpdated={() => void loadStaticCollections()}
                    />
                  </JobDetailSlot>
                )}
              </div>

              <UpcomingJobsCard
                jobs={assignedJobs}
                onSelectJob={(job) => {
                  setCleanerTab('my_jobs');
                  setSelectedJobId(job.id);
                }}
                onOpenAll={() => {
                  setCleanerTab('my_jobs');
                  setSelectedJobId(null);
                }}
              />
            </div>
          )}

          {/* CLEANER: MY HIRED & ACTIVE JOBS */}
          {activeView === 'cleaner' && cleanerTab === 'my_jobs' && (
            <div className="space-y-5">
              <h1 className="font-display text-2xl sm:text-3xl leading-tight font-semibold text-ink">
                My jobs
              </h1>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className={selectedJob ? 'xl:col-span-7' : 'xl:col-span-12'}>
                  {myActiveCleanerJobs.length === 0 ? (
                    <div className="glass-panel rounded-3xl p-8 text-center space-y-3">
                      <LinxBuddy className="w-20 h-auto mx-auto text-ink" />
                      <p className="text-base font-semibold text-ink">
                        No hired jobs on your calendar yet
                      </p>
                      <div className="flex justify-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => setCleanerTab('board')}
                          className="px-4 py-2 text-xs font-medium text-ink bg-surface-subtle border border-line-strong rounded-full cursor-pointer"
                        >
                          Browse job board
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
                                      ? 'text-success font-semibold'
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
                                    <span className="font-mono tabular-nums text-warning font-medium">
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
                                <p className="font-mono tabular-nums text-xs font-semibold text-success">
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
                  <JobDetailSlot
                    label={`Job details: ${selectedJob.propertyName}`}
                    onClose={() => setSelectedJobId(null)}
                  >
                    <JobDetailPanel
                      job={selectedJob}
                      liveMessages={fsActiveMessagesByJobId[selectedJob.id]}
                      currentUid={uid}
                      currentUserName={displayName}
                      activeView={activeView}
                      hostType={hostType}
                      cleanerProfile={cleanerProfile}
                      availableCleaners={allCleaners}
                      existingReview={reviewByJobId.get(selectedJob.id) || null}
                      cleanerSummariesByUid={ratingSummaryByCleaner}
                      smsNotifications={smsByJobId[selectedJob.id] || []}
                      smsPrefs={SMS_SIMULATION_ENABLED ? smsPrefs : undefined}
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

                      bookLockHint={bookLockHint}
                      onClose={() => setSelectedJobId(null)}
                      onRebookJob={handleOpenRebook}
                      onJobUpdated={() => void loadStaticCollections()}
                    />
                  </JobDetailSlot>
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
              bgCheckPending={bgCheckRecord?.status === 'pending'}
              bgCheckReferenceId={bgCheckRecord?.referenceId}
              googleCalendarConnected={calendarConnected}
              onOpenBackgroundCheckModal={() => setShowBgCheckModal(true)}
              onOpenInsuranceModal={() => setShowInsuranceModal(true)}
              onOpenGoogleCalendar={() => openGoogleCalendarModal(null)}
              onSaved={async () => {
                await Promise.all([refreshCleanerProfile(), loadStaticCollections()]);
              }}
              onIdSubmitted={() => setIdSubmittedThisSession(true)}
            />
          )}

          {/* CLEANER: INCOME & TAX RECORD */}
          {activeView === 'cleaner' && cleanerTab === 'ledger' && (
            <LedgerView
              activeView="cleaner"
              hostType={hostType}
              isSignedIn={true}
              userAccount={userAccount}
              jobs={assignedJobs}
              properties={properties}
              onBrowseOpenJobs={() => {
                setCleanerTab('board');
                setSelectedJobId(null);
              }}
              initialMonthKey={ledgerMonthPreset}
              onConsumeInitialMonth={consumeLedgerMonthPreset}
            />
          )}

          {/* HOST (AIRBNB / STR OR RESIDENTIAL): BENTO OPERATIONS COCKPIT */}
          {activeView === 'host' && hostTab === 'jobs' && (
            // Flex column so phones can show the scheduled cleans before the overview tiles.
            <div className="flex flex-col gap-6">
              {paymentReturn && (
                <div
                  role="status"
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs text-ink border ${
                    paymentReturn.tone === 'success'
                      ? 'bg-success-soft border-success/30'
                      : paymentReturn.tone === 'error'
                        ? 'bg-warning-soft border-warning/30'
                        : 'bg-accent-soft border-accent-line'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {paymentReturn.tone === 'success' ? (
                      <Check className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                    ) : (
                      <DollarSign className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                    )}
                    <span className="font-medium">{paymentReturn.text}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {paymentReturn.jobId && (
                      <button
                        type="button"
                        onClick={() => setSelectedJobId(paymentReturn.jobId || null)}
                        className="font-semibold text-accent hover:underline cursor-pointer"
                      >
                        View job
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPaymentReturn(null)}
                      aria-label="Dismiss payment notice"
                      className="inline-flex items-center justify-center w-10 h-10 -my-2 -mr-2 rounded-full text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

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
                        Manage auto-sync
                      </button>
                      <button
                        type="button"
                        onClick={() => setGcalAutoSyncBanner(null)}
                        aria-label="Dismiss Google Calendar sync notice"
                        className="inline-flex items-center justify-center w-10 h-10 -my-2 -mr-2 rounded-full text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              <ReadyBoard
                properties={
                  propertiesForCurrentMode.length > 0 ? propertiesForCurrentMode : properties
                }
                jobs={hostJobs}
                onOpenJob={(jobId) => {
                  setHostTab('jobs');
                  setHostDateFilter(null);
                  setHostStatusFilter('all');
                  setSelectedJobId(jobId);
                }}
                onOpenProperties={() => {
                  setHostTab('properties');
                  setSelectedJobId(null);
                }}
              />

              <div className="order-last md:order-none empty:hidden">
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
                    if (!target) return;
                    setAutoSchedulePropId(target.id);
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
              </div>

              <div className="order-last md:order-none empty:hidden">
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
              </div>

              <div className="order-last md:order-none empty:hidden">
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
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-2xl sm:text-3xl leading-tight font-semibold text-ink">
                  Scheduled cleans
                </h1>

                <div className="flex items-center gap-1 p-1 bg-surface-muted/80 backdrop-blur-md border border-line-soft rounded-full">
                  {HOST_STATUS_FILTER_TABS.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setHostStatusFilter(tab.key)}
                      aria-pressed={hostStatusFilter === tab.key}
                      className={`px-3.5 py-2 min-h-10 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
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
                    <div className="glass-panel rounded-3xl p-8 text-center space-y-3">
                      <LinxBuddy className="w-20 h-auto mx-auto text-ink" />
                      <p className="text-base font-semibold text-ink">
                        No cleans in this view yet
                      </p>
                      <p className="text-sm text-ink-muted max-w-md mx-auto">
                        Post a clean, or connect your Airbnb or Google calendar.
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
                            Sync Airbnb calendar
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
                                      ? 'text-success font-semibold'
                                      : job.status === 'completed'
                                        ? 'text-warning font-semibold'
                                        : job.status === 'cancelled'
                                          ? 'text-danger font-medium'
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
                                    <span className="text-warning font-medium">Same-day turnover</span>
                                  </>
                                )}
                                {job.source === 'airbnb_ical' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Calendar sync</span>
                                  </>
                                )}
                                {jobRev && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums text-warning font-medium">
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
                                <p className="font-mono tabular-nums text-xs font-semibold text-success">
                                  +${Number(job.tipAmount).toFixed(2).replace(/\.00$/, '')} tip
                                </p>
                              )}
                              {job.status === 'completed' ? (
                                <span className="inline-block mt-1 px-3 py-1 rounded-full bg-cta text-cta-ink text-xs font-semibold">
                                  {needsReview ? 'Pay & review' : 'Pay'}
                                </span>
                              ) : job.status === 'open' && (job.applicantCount || 0) > 0 ? (
                                <span className="inline-block mt-1 px-3 py-1 rounded-full bg-cta text-cta-ink text-xs font-semibold">
                                  {job.applicantCount} applied · Hire
                                </span>
                              ) : job.status === 'paid' && needsReview ? (
                                <p className="text-xs font-medium text-warning">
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
                  <JobDetailSlot
                    label={`Job details: ${selectedJob.propertyName}`}
                    onClose={() => setSelectedJobId(null)}
                  >
                    <JobDetailPanel
                      job={selectedJob}
                      liveMessages={fsActiveMessagesByJobId[selectedJob.id]}
                      currentUid={uid}
                      currentUserName={displayName}
                      activeView={activeView}
                      hostType={hostType}
                      cleanerProfile={cleanerProfile}
                      availableCleaners={allCleaners}
                      existingReview={reviewByJobId.get(selectedJob.id) || null}
                      cleanerSummariesByUid={ratingSummaryByCleaner}
                      smsNotifications={smsByJobId[selectedJob.id] || []}
                      smsPrefs={SMS_SIMULATION_ENABLED ? smsPrefs : undefined}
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

                      bookLockHint={bookLockHint}
                      onClose={() => setSelectedJobId(null)}
                      onRebookJob={handleOpenRebook}
                      onJobUpdated={() => void loadStaticCollections()}
                    />
                  </JobDetailSlot>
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
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-2xl sm:text-3xl leading-tight font-semibold text-ink">
                  Local cleaners
                </h1>

                <div
                  role="group"
                  aria-label="Cleaner directory display mode"
                  className="inline-flex items-center gap-1 p-1 bg-surface-muted/80 backdrop-blur-md border border-line-soft rounded-full"
                >
                  <button
                    type="button"
                    onClick={() => setCleanerDirectoryMode('list')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-10 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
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
                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-10 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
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
                <MobileFiltersButton
                  expanded={showCleanerFilters}
                  controls="cleaner-directory-filters"
                  activeCount={
                    (stateFilter !== 'ALL' ? 1 : 0) +
                    (townFilter !== 'All' ? 1 : 0) +
                    (hostRadiusMiles > 0 ? 1 : 0) +
                    (cleanerServiceFilter !== 'all' ? 1 : 0) +
                    (minRatingFilter > 0 ? 1 : 0) +
                    (insuredOnlyFilter ? 1 : 0)
                  }
                  onToggle={() => setShowCleanerFilters((v) => !v)}
                />
                <div
                  id="cleaner-directory-filters"
                  className={`${showCleanerFilters ? 'grid' : 'hidden'} grid-cols-2 gap-2 w-full sm:contents`}
                >
                  <select
                    aria-label="Filter cleaners by New England state"
                    value={stateFilter}
                    onChange={(e) =>
                      handleSelectStateFilter(e.target.value as NewEnglandStateCode, 'cleaners')
                    }
                    className="min-w-0 w-full sm:w-auto px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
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
                      if (st.code !== 'ALL' && count === 0) return null;
                      return (
                        <option key={st.code} value={st.code}>
                          {st.code === 'ALL' ? `All states (${count})` : `${st.label} (${count})`}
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
                    className="min-w-0 w-full sm:w-auto px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
                  >
                    <option value="All">
                      {stateFilter === 'ALL' ? 'All towns' : `${getStateLabel(stateFilter)} towns`}
                    </option>
                    <NewEnglandTownOptions
                      stateFilter={stateFilter}
                      extraLocations={cleanerDirectoryExtraLocations}
                    />
                  </select>
                  <CommittedTownInput
                    aria-label="Property city or town for cleaner radius search"
                    value={hostRadiusOriginTown}
                    onCommit={(town) => {
                      setHostRadiusOriginTouched(true);
                      setHostRadiusOriginTown(town);
                    }}
                    extraLocations={[
                      ...propertiesForCurrentMode.map((p) => p.town),
                      ...cleanerDirectoryExtraLocations,
                    ]}
                    placeholder="Property town, like Saco, ME"
                    className="min-w-0 w-full sm:w-48"
                    inputClassName="w-full px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                  />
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
                    className="min-w-0 w-full sm:w-auto px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full font-mono tabular-nums focus:outline-none focus:border-accent"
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
                    className="min-w-0 w-full sm:w-auto px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full focus:outline-none focus:border-accent"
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
                    className="min-w-0 w-full sm:w-auto px-3.5 py-2 text-base sm:text-sm bg-surface-solid/90 backdrop-blur-md border border-line rounded-full font-mono tabular-nums focus:outline-none focus:border-accent"
                  >
                    <option value={0}>All ratings</option>
                    <option value={4.5}>4.5+ ★</option>
                    <option value={4.8}>4.8+ ★</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => setInsuredOnlyFilter((v) => !v)}
                    aria-pressed={insuredOnlyFilter}
                    className={`min-w-0 justify-center sm:justify-start px-3.5 py-2 text-sm rounded-full border transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                      insuredOnlyFilter
                        ? 'bg-success-soft text-success border-success-line font-semibold shadow-xs'
                        : 'bg-surface-solid/90 backdrop-blur-md border-line text-ink-secondary hover:text-ink hover:border-accent-line'
                    }`}
                    title="Show only cleaners with verified liability insurance and bonding"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-success shrink-0" />
                    <span>Insured &amp; bonded</span>
                  </button>
                </div>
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
                <div className="glass-panel rounded-3xl p-8 text-center space-y-3">
                  <p className="text-base font-semibold text-ink">
                    No solo cleaners match that filter
                  </p>
                  <p className="text-sm text-ink-muted">
                    Try a wider distance or fewer filters.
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
                    Show all cleaners
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 items-start">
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
                        className="glass-panel-glow soft-card-hover rounded-3xl p-6 flex flex-col justify-between gap-5"
                      >
                        <div className="space-y-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-4 min-w-0">
                              <SafeImage
                                src={cleaner.photoUrl}
                                alt={cleaner.displayName}
                                fallbackLabel={cleaner.displayName}
                                variant="avatar"
                                initialsClassName="text-lg"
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
                                      <span className="text-success">
                                        {ratingSummary.wouldRebookPct}% rebook
                                      </span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  ) : (
                                    <>
                                      <span className="font-sans">New on LINX</span>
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
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                                  isFavoriteCleaner
                                    ? 'bg-danger-soft border-danger-line text-danger'
                                    : 'bg-surface border-line text-ink-muted hover:text-danger hover:border-danger-line'
                                }`}
                              >
                                <Heart
                                  className={`w-3.5 h-3.5 ${isFavoriteCleaner ? 'fill-danger' : ''}`}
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
                                <span className="inline-flex items-center gap-1 font-medium text-success">
                                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                  ID verified
                                </span>
                              )}
                              {cleaner.backgroundCheckStatus === 'verified' && (
                                <span className="inline-flex items-center gap-1 font-medium text-success">
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  Background checked
                                </span>
                              )}
                              {cleaner.payoutsReady === false && (
                                <span className="inline-flex items-center gap-1 font-medium text-warning">
                                  Payouts not set up yet · can't be booked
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

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono tabular-nums text-xs text-ink-muted">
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
                            <p className="text-xs font-semibold text-accent truncate">
                              {CLEANER_BOOKING_MODE_LABELS[getEffectiveCleanerBookingMode(cleaner)]}
                            </p>
                            <span className="text-xs font-mono tabular-nums text-ink-muted block">
                              Confirmed {new Date(cleaner.availabilityUpdatedAt + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleInviteCleaner(cleaner)}
                            disabled={cleaner.payoutsReady === false}
                            className={`px-4 py-2 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
                              cleaner.payoutsReady === false
                                ? 'bg-surface-raised text-ink-muted border border-line cursor-not-allowed'
                                : 'text-cta-ink bg-cta hover:bg-cta-hover cursor-pointer'
                            }`}
                          >
                            {cleaner.payoutsReady === false ? 'Not yet available' : 'Book or Request'}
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
              isSignedIn={true}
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

      {/* Simulated SMS toast – local preview only; production texting is via Twilio */}
      {SMS_SIMULATION_ENABLED && (
        <SmsSimulationToast
          sms={activeToastSms}
          onDismiss={() => setActiveToastSms(null)}
          onOpenJob={handleInspectJobFromSms}
          onOpenInbox={handleOpenSmsInbox}
        />
      )}
      {/* Alert settings: real users see only their live text and email settings */}
      {showSmsInbox && (
            <SmsInboxModal
              isSignedIn={true}
              showSimulation={SMS_SIMULATION_ENABLED}
              audience={activeView === 'cleaner' ? 'cleaner' : 'host'}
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
          onSignOut={() => logout().then(() => onReturnHome())}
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

      {showQuickAsk && (
        <QuickAskBar
          context={quickAskContext}
          onPick={runQuickAsk}
          onClose={() => setShowQuickAsk(false)}
        />
      )}

      {/* Google Calendar Two-Way Sync Modal */}
      {showGoogleCalendarModal && (
        <GoogleCalendarModal
          uid={uid}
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
          isSignedIn={true}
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
        jobs={authorizedMessageJobs}
        initialJobId={messagingFocusJobId}
        messagesByJobId={drawerMessagesByJobId}
        readMap={chatReadMap}
        pendingJobIds={pendingJobIds}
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
        className="lg:hidden fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] inset-x-4 z-30 glass-focal text-ink rounded-2xl h-16 px-2 grid grid-cols-4 items-center gap-1"
      >
        {activeView === 'cleaner' ? (
          <>
            <MobileTabButton
              active={cleanerTab === 'board'}
              onClick={() => {
                setCleanerTab('board');
                setSelectedJobId(null);
              }}
              icon={<Search className="w-5 h-5" aria-hidden="true" />}
              label="Board"
            />
            <MobileTabButton
              active={cleanerTab === 'my_jobs'}
              onClick={() => {
                setCleanerTab('my_jobs');
                setSelectedJobId(null);
              }}
              icon={<Briefcase className="w-5 h-5" aria-hidden="true" />}
              label="My jobs"
            />
            <MobileTabButton
              active={cleanerTab === 'profile'}
              onClick={() => {
                setCleanerTab('profile');
                setSelectedJobId(null);
              }}
              icon={<User className="w-5 h-5" aria-hidden="true" />}
              label="Profile"
            />
            <MobileTabButton
              active={cleanerTab === 'ledger'}
              onClick={() => {
                setCleanerTab('ledger');
                setSelectedJobId(null);
              }}
              icon={<DollarSign className="w-5 h-5" aria-hidden="true" />}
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
              icon={<Calendar className="w-5 h-5" aria-hidden="true" />}
              label="Dashboard"
            />
            <MobileTabButton
              active={hostTab === 'properties'}
              onClick={() => {
                setHostTab('properties');
                setSelectedJobId(null);
              }}
              icon={<Home className="w-5 h-5" aria-hidden="true" />}
              label="Properties"
            />
            <MobileTabButton
              active={hostTab === 'cleaners'}
              onClick={() => {
                setHostTab('cleaners');
                setSelectedJobId(null);
              }}
              icon={<Users className="w-5 h-5" aria-hidden="true" />}
              label="Cleaners"
            />
            <MobileTabButton
              active={hostTab === 'ledger'}
              onClick={() => {
                setHostTab('ledger');
                setSelectedJobId(null);
              }}
              icon={<DollarSign className="w-5 h-5" aria-hidden="true" />}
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
  dimmed,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count?: number;
  dimmed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-xs rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer ${
        active
          ? 'bg-surface-solid text-ink font-semibold shadow-sm'
          : dimmed
            ? 'text-ink-muted/50 hover:text-ink-muted font-medium'
            : 'text-ink-secondary hover:text-ink font-medium'
      }`}
    >
      <span>{label}</span>
      {typeof count === 'number' && count > 0 && (
        <span
          className={`font-mono tabular-nums text-xs font-semibold ${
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
      aria-current={active ? 'page' : undefined}
      className={`flex flex-col items-center justify-center gap-1 h-12 rounded-full transition-colors cursor-pointer ${
        active ? 'bg-accent-soft text-accent font-semibold' : 'text-ink-muted hover:text-ink font-medium'
      }`}
    >
      {icon}
      <span className="text-xs leading-none">{label}</span>
    </button>
  );
}

// Tailwind's xl breakpoint. From here up the job details sit beside the list;
// below it they open as a full-screen sheet so they are easy to find on phones.
const XL_QUERY = '(min-width: 1280px)';

function subscribeToXl(onChange: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const media = window.matchMedia(XL_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function getIsXlScreen() {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(XL_QUERY).matches;
}

function useIsXlScreen() {
  return useSyncExternalStore(subscribeToXl, getIsXlScreen, () => true);
}

function JobDetailSlot({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const isXl = useIsXlScreen();
  if (isXl) {
    return <div className="xl:col-span-5 xl:sticky xl:top-20 xl:self-start">{children}</div>;
  }
  return (
    <JobDetailSheet label={label} onClose={onClose}>
      {children}
    </JobDetailSheet>
  );
}

function JobDetailSheet({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    backRef.current?.focus({ preventScroll: true });

    // Escape closes the sheet only while focus is inside it, so a chat drawer or
    // pop-up opened from the job keeps its own Escape handling.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const sheet = sheetRef.current;
      if (!sheet?.contains(document.activeElement)) return;
      // A pop-up opened from the job (key handover, insurance) handles its own
      // Escape, including its unsaved-changes guard, so leave the sheet open.
      if (sheet.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      event.stopPropagation();
      closeRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      ref={sheetRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 z-50 bg-canvas overflow-y-auto overscroll-contain"
    >
      <div className="sticky top-0 z-10 bg-glass backdrop-blur-2xl border-b border-line-soft">
        <div className="max-w-2xl mx-auto px-3 h-14 flex items-center">
          <button
            ref={backRef}
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 h-11 pl-2 pr-4 text-sm font-semibold text-ink rounded-full hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            Back
          </button>
        </div>
      </div>
      <div className="max-w-2xl mx-auto px-3 sm:px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        {children}
      </div>
    </div>
  );
}

function MobileFiltersButton({
  expanded,
  controls,
  activeCount,
  onToggle,
}: {
  expanded: boolean;
  controls: string;
  activeCount: number;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-controls={controls}
      className={`sm:hidden inline-flex items-center justify-center gap-1.5 h-10 px-4 text-sm font-semibold rounded-full border transition-colors cursor-pointer shrink-0 ${
        expanded || activeCount > 0
          ? 'bg-accent-soft border-accent-line text-ink'
          : 'bg-surface-solid/90 border-line text-ink-secondary hover:text-ink hover:border-accent-line'
      }`}
    >
      <SlidersHorizontal className="w-4 h-4 text-accent" aria-hidden="true" />
      {activeCount > 0 ? `Filters (${activeCount})` : 'Filters'}
    </button>
  );
}
