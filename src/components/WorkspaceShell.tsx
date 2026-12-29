import { WorkspaceSkeleton } from './WorkspaceSkeleton';
import { WorkspaceAlerts } from './workspace/WorkspaceAlerts';
import { OwnerOverview } from './workspace/OwnerOverview';
import { WorkspaceFrame, type Destination } from './workspace/WorkspaceFrame';
import { JobSchedule } from './workspace/JobSchedule';
import { rememberCleanerTown } from '../lib/cleanerPreview';
import {QuickMarket} from './QuickMarket';
import { parseTimeWindowStrict } from '../lib/slotReservation';
import {leadFit} from '../lib/leadFit';
import { RepeatVisits } from './host/RepeatVisits';
import {ownerWorkflow, type OwnerWorkflow} from '../services/ownerWorkflow';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  collection,
  limit,
  limitToLast,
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
  Bell, CalendarSync, CalendarPlus, ClipboardList, Wallet, LayoutList,
  Briefcase,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  DollarSign,
  Heart,
  Home,
  List,
  LogIn,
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
  createJobWithAccess,
  deleteUserCalendarRule,
  listCleanerProfiles,
  listHostProperties,
  listUserCalendarRules,
  sendJobMessage,
  updateCleanerInsuranceVerification,
  updateCleanerVerificationStatus,
  updateJobExecutionStatus,
  upsertUserCalendarRule,
} from '../services/linxFirestore';
import {
  CLEANER_BOOKING_MODE_LABELS,
  CLEANER_SERVICE_OPTIONS,
  FIELD_LIMITS,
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
import type { PostJobInput } from './PostJobModal';
import type { AutoScheduleCustomizePreset } from './PropertiesCalendarView';
import { confirmCheckoutSession, fetchPlatformStatus } from '../services/linxSaaS';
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
import { ArrowLeftRight } from 'lucide-react';
import { ownerScope } from '../lib/ownerScope';
import { needsPayment } from '../lib/jobState';
import { AccountRoleModal } from './AccountRoleModal';
import { BookAgainQuickCard } from './BookAgainQuickCard';
import { ReadyBoard } from './host/ReadyBoard';
import {
  CleanerCockpitBento,
  HostCockpitBento,
} from './CockpitBentoStrip';
import { JobList } from './workspace/JobList';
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
import {
  GoogleCalendarAuthError,
  detectTurnoversFromGoogleEvents,
  listGoogleCalendarEvents,
  loadGoogleCalendarSyncRules,
  saveGoogleCalendarSyncRules,
  type GoogleCalendarSyncRule,
} from '../lib/googleCalendar';
import type { IcalSyncRuleConfig } from './AirbnbIcalSyncModal';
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
import { QuickAskBar, isMacLike } from './QuickAskBar';
import type { QuickAskAction, QuickAskContext } from '../lib/quickAsk';
import { getTodayIsoDateInTimezone } from '../lib/timezone';
import { MarketplaceHero } from './marketplace/MarketplaceHero';
import { CleanerMarketplaceCard } from './marketplace/CleanerMarketplaceCard';
import { CleanerProfileModal } from './marketplace/CleanerProfileModal';
import { JobMarketplaceCard } from './marketplace/JobMarketplaceCard';
import { BookingListRow } from './marketplace/BookingListRow';
import { MarketplaceToast } from './marketplace/MarketplaceToast';

// Charts, job details and account-specific tools load only on the views that use them.
const LedgerView = lazy(() => import('./LedgerView').then(m => ({default:m.LedgerView})));
const CleanerProfileView = lazy(() => import('./CleanerProfileView').then(m => ({default:m.CleanerProfileView})));
const PropertiesCalendarView = lazy(() => import('./PropertiesCalendarView').then(m => ({default:m.PropertiesCalendarView})));
const JobDetailPanel = lazy(() => import('./JobDetailPanel').then(m => ({default:m.JobDetailPanel})));
const PostJobModal = lazy(() => import('./PostJobModal').then(m => ({default:m.PostJobModal})));
const AirbnbIcalSyncModal = lazy(() => import('./AirbnbIcalSyncModal').then(m => ({default:m.AirbnbIcalSyncModal})));
const GoogleCalendarModal = lazy(() => import('./GoogleCalendarModal').then(m => ({default:m.GoogleCalendarModal})));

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
  const hostType: HostType = userAccount?.hostType || 'residential';
  const isStrHost = activeView === 'host' && hostType === 'str_host';
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState('');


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

  // Firestore synced datasets (used when signed in)
  const [fsOpenJobs, setFsOpenJobs] = useState<Job[]>([]);
  const [fsHostJobs, setFsHostJobs] = useState<Job[]>([]);
  const [fsAssignedJobs, setFsAssignedJobs] = useState<Job[]>([]);
  const [fsInvitedJobs, setFsInvitedJobs] = useState<Job[]>([]);
  const [fsProperties, setFsProperties] = useState<Property[]>([]);
  const [firestoreCleaners, setFirestoreCleaners] = useState<CleanerProfile[]>([]);
  const [fsReviews, setFsReviews] = useState<CleanerReview[]>([]);
  const [dataError, setDataError] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [jobsReady, setJobsReady] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [reviewsError, setReviewsError] = useState(false);

  // Selection & modals
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [claimingJobId, setClaimingJobId] = useState<string | null>(null);
  const [claimNotice, setClaimNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [showPostModal, setShowPostModal] = useState(false);
  const [postPreset, setPostPreset] = useState<{
    propertyId?: string;
    propertyName?: string;
    recurrence?: Job['recurrence'];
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
  const [matchWeeklyHours, setMatchWeeklyHours] = useState(false);
  const [searchText, setSearchText] = useState<string>('');
  const [hostSearch, setHostSearch] = useState('');
  const [cleanerSearch, setCleanerSearch] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [hostStatusFilter, setHostStatusFilter] = useState<string>('active');

  const [boardDisplayMode, setBoardDisplayMode] = useState<'list' | 'map'>('list');
  // Keep the filters reachable from the same control on every screen.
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
  const [hostViewSection, setHostViewSection] = useState<'jobs' | 'bookings'>('jobs');
  const [hostBookingFilter, setHostBookingFilter] = useState<'all' | 'confirmed' | 'requested' | 'past'>('all');
  const [cleanerBookingFilter, setCleanerBookingFilter] = useState<'all' | 'confirmed' | 'requested' | 'past'>('all');
  const [cleanerSavedOnly, setCleanerSavedOnly] = useState<boolean>(false);
  const [savedJobIds, setSavedJobIds] = useState<string[]>([]);
  const [boardDateFilter, setBoardDateFilter] = useState<string>('');
  const [hostHeroDate, setHostHeroDate] = useState<string>('');
  const [instantBookOnlyFilter, setInstantBookOnlyFilter] = useState<boolean>(false);
  const [cleanerSortBy, setCleanerSortBy] = useState<'recommended' | 'rating' | 'price_asc' | 'price_desc' | 'nearest'>('recommended');
  const [boardSortBy, setBoardSortBy] = useState<'recommended' | 'soonest' | 'highest' | 'nearest'>('recommended');
  const [profileModalCleaner, setProfileModalCleaner] = useState<CleanerProfile | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);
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

  // Date and weekday filters
  const [hostDateFilter, setHostDateFilter] = useState<string | null>(null);
  const [cleanerWeekdayFilter, setCleanerWeekdayFilter] = useState<DayKey | null>(null);

  // Homeowner peace-of-mind SMS notification simulation state
  const [smsPrefs, setSmsPrefs] = useState<SmsPreferences>(() => loadSmsPreferences());
  const [smsHistory, setSmsHistory] = useState<SimulatedSmsNotification[]>([]);
  const [activeToastSms, setActiveToastSms] = useState<SimulatedSmsNotification | null>(null);
  const [showSmsInbox, setShowSmsInbox] = useState<boolean>(false);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState<boolean>(false);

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
    if (!launchAction || launchAction === 'default' || (activeView === 'host' && initialPersona !== hostType)) return;
    setSelectedJobId(null);
    if (launchAction === 'post_job' && activeView === 'host') {
      setHostTab('jobs');
      setPostPreset(undefined);
      setShowPostModal(false);
    } else if (isStrHost && launchAction === 'ical_sync') {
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
      if (activeView === 'cleaner') {
        setCleanerTab('profile');
      } else {
        setHostTab('properties');
      }
    } else if (launchAction === 'ledger') {
      if (activeView === 'cleaner') {
        setCleanerTab('ledger');
      } else {
        setHostTab('ledger');
      }
    } else if (launchAction === 'cleaners') {
      if (activeView === 'cleaner') {
        setCleanerTab('board');
      } else {
        setHostTab('cleaners');
      }
    }
  }, [launchAction, launchNonce, initialPersona]);

  const geometryLib = useMapsLibrary('geometry');

  const uid = user?.uid || '';
  const [workflow, setWorkflow] = useState<OwnerWorkflow>({});
  const [workflowError, setWorkflowError] = useState('');
  const [workflowVersion, setWorkflowVersion] = useState(0);
  useEffect(() => {setWorkflow({}); setWorkflowError('');}, [uid, activeView]);
  useEffect(() => {
    let active = true;
    if (uid && activeView === 'host') {
      ownerWorkflow().then(data => {
        if (active) {
          const draft = data.drafts && hostType in data.drafts ? data.drafts[hostType] : data.draft;
          setWorkflow({...data, draft});
          setWorkflowError('');
        }
      }).catch(() => { if (active) setWorkflowError('Saved drafts and preferences are unavailable.'); });
    }
    return () => { active = false; };
  }, [uid, activeView, hostType, workflowVersion]);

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

  useEffect(() => {
    const storageKey = `cleanlinx_saved_jobs_${uid || 'anon'}`;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setSavedJobIds(parsed.filter((item): item is string => typeof item === 'string'));
          return;
        }
      }
    } catch {
      // ignore storage errors
    }
    setSavedJobIds([]);
  }, [uid]);

  const savedJobIdSet = useMemo(() => new Set(savedJobIds), [savedJobIds]);

  const handleToggleSavedJob = useCallback(
    (jobId: string) => {
      const exists = savedJobIdSet.has(jobId);
      const next = exists
        ? savedJobIds.filter((id) => id !== jobId)
        : [jobId, ...savedJobIds];
      setSavedJobIds(next);
      try {
        window.localStorage.setItem(`cleanlinx_saved_jobs_${uid || 'anon'}`, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      showToast(exists ? 'Removed from Saved' : 'Added to Saved');
    },
    [savedJobIdSet, savedJobIds, showToast, uid]
  );

  const openJobs = useMemo(() => {
    const today = todayIsoDate();
    return fsOpenJobs.filter(job => job.hostId !== uid && job.scheduledDate >= today && (!job.invitedCleanerId || job.invitedCleanerId === uid));
  }, [fsOpenJobs, uid]);
  const {jobs: hostJobs, properties, visibleDraft} = useMemo(
    () => ownerScope(uid, hostType, fsProperties, fsHostJobs, workflow.draft),
    [uid, hostType, fsProperties, fsHostJobs, workflow.draft]
  );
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
    let active = true;
    setDataError(false);
    loadStaticCollections().catch(() => { if (active) setDataError(true); })
      .finally(() => { if (active) setLoadingData(false); });

    const openQuery = query(
      collection(db, 'jobs'),
      where('status', '==', 'open'),
      where('scheduledDate', '>=', todayIsoDate()),
      orderBy('scheduledDate', 'asc'),
      limit(200)
    );
    const hostQuery = query(
      collection(db, 'jobs'),
      where('hostId', '==', uid)
    );
    const assignedQuery = query(
      collection(db, 'jobs'),
      where('assignedCleanerId', '==', uid)
    );
    const invitedQuery = query(
      collection(db, 'jobs'),
      where('invitedCleanerId', '==', uid)
    );
    const reviewsQuery = query(
      collection(db, 'reviews'),
      where('isPublished', '==', true),
      limit(100)
    );

    const awaiting = new Set(isCleanerAccountRole(accountRole) ? ['assigned','invited','open'] : ['host']);
    const updatePendingFromSnap = (
      source: 'open' | 'host' | 'assigned' | 'invited',
      docs: Array<{ id: string; metadata: { hasPendingWrites: boolean } }>
    ) => {
      awaiting.delete(source);
      if (!awaiting.size) setJobsReady(true);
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

    const isCleaner = isCleanerAccountRole(accountRole);
    // Older installations can keep serving the feed while the date index is built.
    const watchOpen = (indexed: boolean): (() => void) => onSnapshot(
      indexed ? openQuery : query(collection(db, 'jobs'), where('status', '==', 'open')),
      (snap) => {
        updatePendingFromSnap('open', snap.docs);
        setFsOpenJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
      },
      (err) => {
        if (indexed && err.code === 'failed-precondition') {
          unsubOpen = watchOpen(false);
        } else {
          setDataError(true);
        }
      }
    );
    let unsubOpen = isCleaner ? watchOpen(true) : null;

    const unsubHost = isCleaner ? null : onSnapshot(
      hostQuery,
      (snap) => {
        updatePendingFromSnap('host', snap.docs);
        setFsHostJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
      },
      () => setDataError(true)
    );

    const unsubAssigned = !isCleaner ? null : onSnapshot(
      assignedQuery,
      (snap) => {
        updatePendingFromSnap('assigned', snap.docs);
        setFsAssignedJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
      },
      () => setDataError(true)
    );

    const unsubInvited = !isCleaner ? null : onSnapshot(
      invitedQuery,
      (snap) => {
        updatePendingFromSnap('invited', snap.docs);
        setFsInvitedJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Job, 'id'>) })));
      },
      () => setDataError(true)
    );

    const unsubReviews = onSnapshot(
      reviewsQuery,
      (snap) => {
        setFsReviews(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CleanerReview, 'id'>) }))
        );
      },
      () => setReviewsError(true)
    );

    return () => {
      active = false;
      unsubOpen?.();
      unsubHost?.();
      unsubAssigned?.();
      unsubInvited?.();
      unsubReviews();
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
      if (hostJobs.length > 0) {
        seededFsSmsRef.current = true;
        setSmsHistory(
          SMS_SIMULATION_ENABLED ? buildInitialSmsHistoryFromJobs(hostJobs, smsPrefs) : []
        );
      } else {
        setSmsHistory([]);
      }
    }

    const prev = prevHostStatusesRef.current;
    const isInitialLoad = Object.keys(prev).length === 0;
    const nextMap: Record<string, Job['status']> = {};

    for (const job of hostJobs) {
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
  }, [hostJobs, smsPrefs, dispatchSimulatedSms]);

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

  // Resolve email links only against the signed-in account's live job feed.
  const inspectUpdate = useCallback((job: Job) => {
    setSelectedJobId(job.id);
    if (activeView === 'cleaner') {
      setCleanerTab(job.assignedCleanerId === uid || job.invitedCleanerId === uid ? 'my_jobs' : 'board');
    } else {
      setHostTab('jobs');
      setHostStatusFilter('all');
      setHostDateFilter(null);
      setHostSearch('');
    }
    requestAnimationFrame(() => document.getElementById('linx-detail')?.scrollIntoView({block:'nearest'}));
  }, [activeView, uid, setCleanerTab, setHostTab]);
  useEffect(() => {
    if (!jobsReady || loadingData || dataError) return;
    const params = new URLSearchParams(location.search);
    const id = params.get('job');
    if (!id) return;
    params.delete('job');
    navigate({pathname:location.pathname, search:params.toString()}, {replace:true});
    const job = allKnownJobsMap.get(id);
    if (job) inspectUpdate(job);
    else setLinkError('This job is no longer available to this account.');
  }, [location.search, location.pathname, allKnownJobsMap, jobsReady, loadingData, dataError, inspectUpdate, navigate]);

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
      setFsActiveMessagesByJobId({});
      return;
    }

    // Drop old cache entries so a thread that leaves the active group can subscribe on demand.
    setFsActiveMessagesByJobId({});
    const ids = activeMessageJobIdsKey.split('|').filter(Boolean);
    const unsubs = ids.map((jobId) => {
      const path = `jobs/${jobId}/messages`;
      const q = query(
        collection(db, 'jobs', jobId, 'messages'),
        orderBy('createdAt', 'asc'),
        limitToLast(60)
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
  const [bestOnly,setBestOnly]=useState(false);
  const fits = useMemo(() => {
    const busy = new Map<string, Job[]>();
    assignedJobs.filter(job => ['hired', 'on_the_way', 'arrived'].includes(job.status))
      .forEach(job => busy.set(job.scheduledDate, [...busy.get(job.scheduledDate) || [], job]));
    return new Map(openJobs.map(job => [
      job.id, cleanerProfile ? leadFit(cleanerProfile, job, busy.get(job.scheduledDate)) : undefined,
    ]));
  }, [openJobs, cleanerProfile, assignedJobs]);
  const filteredOpenJobs = useMemo(() => {
    const matched = openJobs
      .filter((job) => {
        if (cleanerSavedOnly && !savedJobIdSet.has(job.id)) return false;
        if (stateFilter !== 'ALL' && getStateFromLocation(job.town) !== stateFilter) return false;
        if (townFilter !== 'All' && job.town !== townFilter) return false;
        if (cleanTypeFilter !== 'all' && job.cleanType !== cleanTypeFilter) return false;
        if (boardDateFilter && job.scheduledDate !== boardDateFilter) return false;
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
        if (matchWeeklyHours && !fits.get(job.id)?.available) return false;
        if (radiusMiles > 0 && cleanerOriginPoint) {
          const jobPoint = townLocations[job.town];
          if (jobPoint) {
            const dist = computeMilesBetween(cleanerOriginPoint, jobPoint, geometryLib);
            if (dist !== null && dist > radiusMiles) return false;
          }
        }
        return true;
      })
      .filter(j => !bestOnly || fits.get(j.id)?.score === 7);

    return matched.sort((a, b) => {
      if (boardSortBy === 'soonest') {
        return a.scheduledDate.localeCompare(b.scheduledDate);
      }
      if (boardSortBy === 'highest') {
        return (b.postedPrice || 0) - (a.postedPrice || 0);
      }
      if (boardSortBy === 'nearest' && cleanerOriginPoint) {
        const da = townLocations[a.town]
          ? computeMilesBetween(cleanerOriginPoint, townLocations[a.town], geometryLib) ?? 9999
          : 9999;
        const db = townLocations[b.town]
          ? computeMilesBetween(cleanerOriginPoint, townLocations[b.town], geometryLib) ?? 9999
          : 9999;
        if (da !== db) return da - db;
      }
      return (
        (fits.get(b.id)?.score || 0) - (fits.get(a.id)?.score || 0) ||
        a.scheduledDate.localeCompare(b.scheduledDate)
      );
    });
  }, [
    openJobs, bestOnly, fits,
    cleanerSavedOnly, savedJobIdSet, boardDateFilter, boardSortBy,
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
    const search = hostSearch.trim().toLowerCase();
    return hostJobsForCurrentMode
      .filter((j) => {
        if (search && ![j.town, j.propertyName, j.assignedCleanerName, j.scheduledDate].some(value => value?.toLowerCase().includes(search))) return false;
        if (hostDateFilter && j.scheduledDate !== hostDateFilter) return false;
        return matchesHostStatusFilter(j.status, hostStatusFilter);
      })
      .sort((a, b) => (hostStatusFilter === 'done' ? -1 : 1) * a.scheduledDate.localeCompare(b.scheduledDate));
  }, [hostJobsForCurrentMode, hostStatusFilter, hostDateFilter, hostSearch]);

  const myActiveCleanerJobs = useMemo(() => {
    const merged = new Map<string, Job>();
    for (const j of invitedJobs) merged.set(j.id, j);
    for (const j of assignedJobs) merged.set(j.id, j);
    const rank = (job: Job) => {
      if (job.status === 'arrived' || job.status === 'on_the_way') return 0;
      if (job.status === 'pending_acceptance' || job.selectedBidId && job.status === 'open') return 1;
      if (job.status === 'hired') return 2;
      return 3;
    };
    return Array.from(merged.values()).sort((a, b) => rank(a) - rank(b) ||
      (rank(a) === 3 ? -1 : 1) * a.scheduledDate.localeCompare(b.scheduledDate) ||
      (parseTimeWindowStrict(a.timeWindow)?.startMinutes ?? 1440) - (parseTimeWindowStrict(b.timeWindow)?.startMinutes ?? 1440));
  }, [assignedJobs, invitedJobs]);

  const priorityVisit = myActiveCleanerJobs.find(job =>
    ['arrived','on_the_way','pending_acceptance'].includes(job.status) ||
    job.status === 'open' && job.invitedCleanerId === uid ||
    job.status === 'hired' && job.scheduledDate === todayIsoDate()
  );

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
    (j) => matchesHostStatusFilter(j.status, 'active')
  ).length;
  const hostSameDayCount = hostJobsForCurrentMode.filter(
    (j) => matchesHostStatusFilter(j.status, 'active') && j.urgency === 'same_day'
  ).length;
  const hostReadyToPayCount = hostJobsForCurrentMode.filter(
    needsPayment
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

  const filteredCleaners = useMemo(() => {
    const search = cleanerSearch.trim().toLowerCase();
    const heroDayKey = hostHeroDate ? getDayKeyFromDate(hostHeroDate) : null;
    const matched = allCleaners.filter((c) => {
      if (favoritesOnly && !starredCleanerIds.has(c.uid)) return false;
      if (search && ![c.displayName, c.homeTown, ...c.serviceTowns].some(value => value?.toLowerCase().includes(search))) return false;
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
      if (instantBookOnlyFilter) {
        const mode = getEffectiveCleanerBookingMode(c);
        if (mode !== 'instant' && mode !== 'both') return false;
      }
      if (heroDayKey) {
        const slot = c.availability?.[heroDayKey];
        if (!slot || slot.toLowerCase() === 'off') return false;
      }
      if (cleanerServiceFilter !== 'all') {
        const offered = c.servicesOffered || [];
        if (!offered.includes(cleanerServiceFilter)) return false;
      }
      return true;
    });

    return [...matched].sort((a, b) => {
      if (cleanerSortBy === 'rating') {
        const ra = ratingSummaryByCleaner[a.uid]?.averageRating ?? 0;
        const rb = ratingSummaryByCleaner[b.uid]?.averageRating ?? 0;
        return rb - ra || (b.completedJobsCount || 0) - (a.completedJobsCount || 0);
      }
      if (cleanerSortBy === 'price_asc') {
        return (a.hourlyGuide || 0) - (b.hourlyGuide || 0);
      }
      if (cleanerSortBy === 'price_desc') {
        return (b.hourlyGuide || 0) - (a.hourlyGuide || 0);
      }
      if (cleanerSortBy === 'nearest' && hostOriginPoint) {
        const da = townLocations[a.homeTown]
          ? computeMilesBetween(hostOriginPoint, townLocations[a.homeTown], geometryLib) ?? 9999
          : 9999;
        const db = townLocations[b.homeTown]
          ? computeMilesBetween(hostOriginPoint, townLocations[b.homeTown], geometryLib) ?? 9999
          : 9999;
        if (da !== db) return da - db;
      }
      return 0;
    });
  }, [
    allCleaners, cleanerSearch, favoritesOnly, starredCleanerIds,
    instantBookOnlyFilter, hostHeroDate, cleanerSortBy,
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

  const handleToggleFavoriteCleaner = useCallback(
    (cleanerUid: string) => {
      const isCurrentlyFav = starredCleanerIds.has(cleanerUid);
      if (isCurrentlyFav) {
        const nextPinned = pinnedFavoriteIds.filter((id) => id !== cleanerUid);
        const nextDismissed = Array.from(new Set([...dismissedFavoriteIds, cleanerUid]));
        setPinnedFavoriteIds(nextPinned);
        setDismissedFavoriteIds(nextDismissed);
        persistFavorites(nextPinned, nextDismissed);
        showToast('Removed from Saved');
      } else {
        const nextPinned = [cleanerUid, ...pinnedFavoriteIds.filter((id) => id !== cleanerUid)];
        const nextDismissed = dismissedFavoriteIds.filter((id) => id !== cleanerUid);
        setPinnedFavoriteIds(nextPinned);
        setDismissedFavoriteIds(nextDismissed);
        persistFavorites(nextPinned, nextDismissed);
        showToast('Added to Saved');
      }
    },
    [dismissedFavoriteIds, persistFavorites, pinnedFavoriteIds, showToast, starredCleanerIds]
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
      photos: (photos || []).filter(photo => photo.photoRole !== 'completion_proof').map((p) => ({
        roomLabel: p.roomLabel,
        focusArea: p.focusArea,
        imageDataUrl: p.imageDataUrl,
      })),
    });
    setShowPostModal(true);
  };

  const handleQuickBookProperty = (prop: Property, date?:string, price?:number, routine?: Job) => {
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
      postedPrice: price || prop.defaultPrice,
      scheduledDate: date || undefined,
      ...(routine && { recurrence:'weekly' as const, timeWindow:routine.timeWindow, cleanType:routine.cleanType }),
      notes: '',
      invitedCleanerId: '',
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
      notes: '',
      invitedCleanerId: '',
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
    recurrence?: Job['recurrence'];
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
    if (!isStrHost || (prop && prop.propertyType !== 'airbnb_str')) return;
    setIcalSyncPropId(prop?.id || null);
    setShowIcalSyncModal(true);
  };

  const handleSaveIcalSettings = async (
    prop: Property,
    icalUrl: string,
    icalConnected: boolean,
    rules: IcalSyncRuleConfig
  ) => {
    if (icalConnected && !icalUrl.startsWith('https://')) {
      throw new Error('Paste an HTTPS calendar link or turn off automatic posting.');
    }
    await ownerWorkflow({...rules, action:'sync', propertyId:prop.id, icalUrl, icalConnected});
    setWorkflowVersion(v => v + 1);
    await loadStaticCollections();
  };

  const handleImportIcalTurnovers = async (
    prop: Property,
    icalUrl: string,
    icalConnected: boolean,
    events: ParsedTurnoverEvent[],
    rules: IcalSyncRuleConfig
  ) => {

    await handleSaveIcalSettings(prop, icalUrl, icalConnected, rules);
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
        postedPrice: Math.min(5000, pay),
        allowBids: rules.allowBids,
        source: 'airbnb_ical',
        guestCheckoutNote: evt.note,
        notes: 'Checkout cleaning',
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
    setHostDateFilter(null);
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
    setHostDateFilter(null);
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
      if (!calendarAccessToken || autoSyncRunningRef.current || !isStrHost) return;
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
              guestCheckoutNote: t.sameDayFlip ? 'Same-day turnover' : 'Checkout cleaning',
              notes: '',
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
    if (!calendarAccessToken || !isStrHost || loadingData) return;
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
      notes: lastJob?.notes || '',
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
      hostType,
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
  }, [activeView, myActiveCleanerJobs, properties, allCleaners, hostJobs, uid, showQuickAsk, hostType]);

  const onboardingStep = useMemo(() => {
    if (!userAccount || loadingData || dataError) return null;
    return getOnboardingStep({
      role: isCleanerAccountRole(accountRole) ? 'cleaner' : 'customer',
      propertyCount: fsProperties.length,
      jobCount: activeView === 'cleaner' ? assignedJobs.length : hostJobs.length,
      cleanerActive: Boolean(cleanerProfile?.marketplaceActive),
      cleanerHasRate: Boolean(cleanerProfile?.hourlyGuide && cleanerProfile.hourlyGuide > 0),
      cleanerHasServiceTowns: Boolean(cleanerProfile?.serviceTowns?.length),
    });
  }, [userAccount, loadingData, dataError, accountRole, fsProperties.length, activeView, assignedJobs.length, hostJobs.length, cleanerProfile]);

  useEffect(() => {
    if (userAccount && !loadingData && onboardingStep !== 'cleaner_setup') rememberCleanerTown(null);
  }, [userAccount, loadingData, onboardingStep]);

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
  const openIdVerification = () => {
    setCleanerTab('profile');
    window.setTimeout(() => {
      document
        .getElementById('linx-id-verification')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  };
  const firstCleanAction = () => {
    if (!properties.length) { setHostTab('properties'); return; }
    const prop = pickPropertyForFirstClean(properties);
    if (prop) {
      handleQuickBookProperty(prop);
    } else {
      setPostPreset(undefined);
      setShowPostModal(true);
    }
  };
  const openHostJobs = () => {
    setHostSearch('');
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
          hint: isStrHost ? 'Save your rental and optionally connect its calendar.' : 'Save the address and size of your home or office once.',
          actionLabel: 'Add place',
          action: () => setHostTab('properties'),
        },
        {
          id: 'post',
          label: 'Post',
          done: hostJobs.length > 0,
          hint: 'Your place is filled in. Pick a date, a time and a price.',
          actionLabel: 'Post New Cleaning Job',
          action: firstCleanAction,
        },
        {
          id: 'pick',
          label: 'Pick',
          done: hostJobs.some((j) => Boolean(j.assignedCleanerId)),
          hint: 'Open your job to review applicants and choose a cleaner.',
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
  if (dataError) {
    return <div className="grid min-h-screen place-items-center p-5 bg-canvas">
      <div role="alert" className="glass-panel rounded-2xl p-6 space-y-4">
        <h1 className="text-xl font-semibold">Workspace unavailable</h1>
        <p>We couldn’t load your saved details. Try again before adding anything.</p>
        <button className="bg-cta text-cta-ink rounded-xl px-5 py-3" onClick={() => window.location.reload()}>Try again</button>
        <button className="ml-4" onClick={onReturnHome}>Home</button>
      </div>
    </div>;
  }
  if (loadingData || !jobsReady) return <WorkspaceSkeleton />;
  if (onboardingStep === 'host_setup' && user && userAccount) {
    return (
      <HostSetupScreen
        initialHostType={hostType}
        startWithSync={isStrHost && initialPersona === hostType && launchAction === 'ical_sync'}
        hostId={user.uid}
        hostName={userAccount.displayName || user.displayName || 'Host'}
        setHostType={setHostType}
        onSignOut={() => { void logout().then(() => onReturnHome()); }}
        onDone={(sync) => {
          setLoadingData(true);
          listHostProperties(user.uid).then((props) => {
            setFsProperties(props);
            setHostTab('jobs');
            setShowPostModal(false);
            setShowIcalSyncModal(false);
            if (sync && isStrHost) openIcalSyncModal(props.find(p => p.propertyType === 'airbnb_str'));
          }).catch(() => setDataError(true))
            .finally(() => setLoadingData(false));
        }}
      />
    );
  }

  if (onboardingStep === 'cleaner_setup' && user && userAccount) {
    return (
      <CleanerSetupScreen
        initialProfile={cleanerProfile}
        uid={user.uid}
        displayName={userAccount.displayName || user.displayName || 'Cleaner'}
        photoUrl={user.photoURL || ''}
        existsAlready={Boolean(cleanerProfile)}
        onSignOut={() => { void logout().then(() => onReturnHome()); }}
        onDone={() => {
          setLoadingData(true);
          void refreshCleanerProfile().catch(() => setDataError(true)).finally(() => setLoadingData(false));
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
                notes: '',
                invitedCleanerId: '',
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
          directoryProfile(cleaner);
        } else {
          setHostTab('cleaners');
        }
        break;
      }
      case 'messages':
        openMessagingDrawer(action.jobId ?? null);
        break;
      case 'calendar_sync':
        if (!isStrHost) break;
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

  const hostPage = (tab: HostTab) => () => {
    setSelectedJobId(null);
    setHostTab(tab);
  };
  const cleanerPage = (tab: CleanerTab) => () => {
    setSelectedJobId(null);
    setCleanerTab(tab);
  };
  const showHostJob = (jobId: string) => {
    openHostJobs();
    setHostStatusFilter('all');
    setSelectedJobId(jobId);
    requestAnimationFrame(() => document.getElementById('linx-job-list')?.scrollIntoView({block:'start'}));
  };
  const newJob = () => {
    if (hostTab === 'jobs' && properties.length) {
      setSelectedJobId(null);
      const date = document.getElementById('quick-post-date');
      date?.scrollIntoView({block:'center'});
      date?.focus({preventScroll:true});
    } else firstCleanAction();
  };
  const directoryProfile = (person: CleanerProfile) => {
    clearDirectory();
    setCleanerSearch(person.displayName);
    setCleanerDirectoryMode('list');
    hostPage('cleaners')();
  };
  function clearDirectory() {
    setCleanerSearch('');
    setFavoritesOnly(false);
    setStateFilter('ALL');
    setTownFilter('All');
    setHostRadiusMiles(0);
    setMinRatingFilter(0);
    setInsuredOnlyFilter(false);
    setInstantBookOnlyFilter(false);
    setHostHeroDate('');
    setCleanerServiceFilter('all');
  }
  function clearBoard() {
    setBestOnly(false);
    setMatchWeeklyHours(false);
    setCleanerSavedOnly(false);
    setStateFilter('ALL');
    setTownFilter('All');
    setSearchText('');
    setCleanTypeFilter('all');
    setBoardDateFilter('');
    setRadiusMiles(0);
    setCleanerWeekdayFilter(null);
  }
  const hostBookedCount = hostJobsForCurrentMode.filter((j) =>
    ['pending_acceptance', 'hired', 'on_the_way', 'arrived'].includes(j.status)
  ).length;
  const hostOpenJobsCount = hostJobsForCurrentMode.filter((j) => j.status === 'open').length;

  const items: Destination[] = activeView === 'host' ? [
    {
      id: 'cleaners',
      label: 'Find cleaners',
      compact: 'Cleaners',
      icon: <Users />,
      open: () => {
        setFavoritesOnly(false);
        hostPage('cleaners')();
      },
    },
    {
      id: 'jobs',
      label: 'My jobs',
      compact: 'Jobs',
      icon: <ClipboardList />,
      badge: hostOpenJobsCount,
      open: () => {
        setHostViewSection('jobs');
        hostPage('jobs')();
      },
    },
    {
      id: 'bookings',
      label: 'Bookings',
      compact: 'Bookings',
      icon: <Calendar />,
      badge: hostBookedCount,
      open: () => {
        setHostViewSection('bookings');
        hostPage('jobs')();
      },
    },
    {
      id: 'saved',
      label: 'Saved',
      compact: 'Saved',
      icon: <Heart />,
      badge: starredCleanerIds.size,
      open: () => {
        setFavoritesOnly(true);
        hostPage('cleaners')();
      },
    },
  ] : [
    {
      id: 'board',
      label: 'Find jobs',
      compact: 'Jobs',
      icon: <Search />,
      badge: openJobs.length,
      open: () => {
        setCleanerSavedOnly(false);
        cleanerPage('board')();
      },
    },
    {
      id: 'my_jobs',
      label: 'Bookings',
      compact: 'Bookings',
      icon: <Briefcase />,
      badge: invitedJobs.length,
      open: cleanerPage('my_jobs'),
    },
    {
      id: 'saved',
      label: 'Saved',
      compact: 'Saved',
      icon: <Heart />,
      badge: openJobs.filter((j) => savedJobIdSet.has(j.id)).length,
      open: () => {
        setCleanerSavedOnly(true);
        cleanerPage('board')();
      },
    },
    {
      id: 'profile',
      label: 'Profile & hours',
      compact: 'Profile',
      icon: <User />,
      open: cleanerPage('profile'),
    },
  ];

  const secondaryItems: Destination[] = activeView === 'host' ? [
    {
      id: 'properties',
      label: isStrHost ? 'Properties & Airbnb iCal' : 'Properties & schedule',
      icon: <Home />,
      open: hostPage('properties'),
    },
    {
      id: 'ledger',
      label: 'Payments & Stripe',
      icon: <Wallet />,
      open: hostPage('ledger'),
    },
    {
      id: 'messages',
      label: 'Messages',
      icon: <MessageSquare />,
      badge: totalUnreadMessages,
      open: () => openMessagingDrawer(null),
    },
  ] : [
    {
      id: 'ledger',
      label: 'Earnings & Stripe payouts',
      icon: <Wallet />,
      open: cleanerPage('ledger'),
    },
    {
      id: 'messages',
      label: 'Messages',
      icon: <MessageSquare />,
      badge: totalUnreadMessages,
      open: () => openMessagingDrawer(null),
    },
  ];

  const tools: Destination[] = [];
  if (activeView === 'host') tools.push({
    id: 'switch',
    label: switching ? 'Switching…' : isStrHost ? 'Switch to homeowner' : 'Switch to rental host',
    icon: <ArrowLeftRight />,
    open: async () => {
      if (switching) return;
      setSwitching(true);
      try {
        await setHostType(isStrHost ? 'residential' : 'str_host');
      } catch {
        setSwitchError('Could not switch workspaces. Check your connection and try again.');
      } finally { setSwitching(false); }
    },
  });
  if (isStrHost) tools.push({id:'sync', label:'Airbnb & iCal', icon:<CalendarSync />, open:() => openIcalSyncModal(null)});
  tools.push({id:'google', label:'Google Calendar', icon:<CalendarPlus />, open:() => openGoogleCalendarModal(null)});
  if (activeView === 'cleaner') tools.push({id:'screen', label:'Background check',icon:<ShieldCheck />, open:() => setShowBgCheckModal(true)});
  tools.push({id:'notifications', label:'Alert settings', icon:<Bell />, open:handleOpenSmsInbox});
  if (isPlatformAdmin) tools.push({id:'admin',label:'Admin dashboard',icon:<ShieldCheck />,open:() => navigate('/admin')});

  const activeNavId =
    activeView === 'cleaner'
      ? cleanerTab === 'board' && cleanerSavedOnly
        ? 'saved'
        : cleanerTab
      : hostTab === 'cleaners' && favoritesOnly
        ? 'saved'
        : hostTab === 'jobs' && hostViewSection === 'bookings'
          ? 'bookings'
          : hostTab;

  return (
    <div className="linx-app">
      <WorkspaceFrame role={activeView === 'cleaner' ? 'cleaner' : isStrHost ? 'rental' : 'home'}
        active={activeNavId} name={displayName}
        avatarUrl={cleanerProfile?.photoUrl || user?.photoURL || undefined}
        items={items} secondaryItems={secondaryItems} tools={tools} home={onReturnHome}
        search={() => setShowQuickAsk(true)} shortcut={quickAskShortcutLabel}
        settings={() => setShowAccountModal(true)} signOut={() => { void logout().then(() => onReturnHome()); }}
        toolbar={<>
          <WorkspaceAlerts uid={uid} cleaner={activeView === 'cleaner'} jobs={allKnownJobsMap}
            inspect={inspectUpdate} preferences={handleOpenSmsInbox} />
          {activeView === 'host' ?
          <button type="button" onClick={newJob} aria-label="Post New Cleaning Job" className="ws-primary"><Plus /> Post job</button> :
          cleanerTab === 'board' ?
          <button type="button" className="ws-small" onClick={() => {
            cleanerPage('profile')();
            requestAnimationFrame(() => document.getElementById('linx-hours')?.scrollIntoView({block:'start'}));
          }}>Edit hours</button> : null}
        </>}>
        {linkError && <p role="alert" className="mb-4">{linkError} <button type="button" className="text-accent" onClick={()=>setLinkError('')}>Dismiss</button></p>}
        {switchError && <p role="alert">{switchError}</p>}
        {reviewsError && <p role="status" className="mb-4 text-ink-muted">Reviews couldn’t load. Refresh to see recent ratings.</p>}
        {activeView === 'host' && (
          <section aria-label="Owner shortcuts" className="ws-shortcuts">
            {hostTab === 'jobs' && hostViewSection === 'jobs' && properties.length > 0 && <QuickMarket properties={properties} jobs={hostJobs} cleaners={allCleaners}
              publish={async input => {
                const id = await handleTwoClickBook(input);
                openHostJobs();
                return id;
              }}
              openJob={showHostJob} advanced={handleQuickBookProperty} profile={directoryProfile}/>}
            {hostTab === 'jobs' && hostViewSection === 'jobs' && <OwnerOverview uid={uid} jobs={hostJobs} properties={properties} isRental={isStrHost}
              reviewed={reviewByJobId} onOpen={showHostJob} onSchedule={hostPage('properties')} onLedger={hostPage('ledger')}
              onRepeat={(job,date) => {
                const property = properties.find(p => p.id === job.propertyId);
                if (property) handleQuickBookProperty(property, date, job.agreedPrice || job.postedPrice, job);
              }} />}
            {hostTab === 'properties' &&
              <JobSchedule jobs={hostJobs} open={showHostJob} chatJobs={authorizedMessageJobs} message={openMessagingDrawer}
                create={date => {
                  if (properties.length) handleQuickBookProperty(properties[0], date);
                  else {setPostPreset({scheduledDate:date});setShowPostModal(true);}
                }} />}
            {workflowError && <p role="alert" className="text-xs text-danger">{workflowError} <button onClick={() => setWorkflowVersion(v=>v+1)}>Retry</button></p>}
            {visibleDraft && workflow.draft && <div className="flex items-center justify-between text-sm">
              <button className="font-semibold text-accent py-2" onClick={()=>{
                try {setPostPreset({...JSON.parse(workflow.draft!), fromDraft:true}); setShowPostModal(true);}
                catch {setWorkflowError('This draft cannot be opened.');}
              }}>Resume saved draft →</button>
              <button onClick={async ()=>{
                if(!window.confirm('Discard your saved job draft?')) return;
                try {await ownerWorkflow({action:'discard', hostType}); setWorkflowVersion(v=>v+1);}
                catch {setWorkflowError('Could not discard draft.');}
              }}>Discard</button>
            </div>}
          </section>
        )}
        {activeView === 'host' && hostTab === 'properties' &&
          <RepeatVisits uid={uid} name={displayName} properties={properties} onCreated={id=>{
            openHostJobs();
            setHostStatusFilter('active');
            setSelectedJobId(id);
          }}/>}
        {showSetupStrip && activeView === 'cleaner' && cleanerTab === 'board' && (
          <div className="mb-6">
            <SetupStrip steps={setupSteps} onDismiss={hideChecklist} />
          </div>
        )}
        {/* CLEANER: OPEN JOB BOARD COCKPIT */}
        {activeView === 'cleaner' && cleanerTab === 'board' && (
          // Open jobs come first, then the cleaner's own schedule, then the overview tiles.
          <div className="flex flex-col gap-6">
            {priorityVisit && <button type="button" className="ws-priority" onClick={() => inspectUpdate(priorityVisit)}>
              <Calendar aria-hidden="true" />
              <span><strong>{priorityVisit.propertyName}</strong> · {formatReadableDate(priorityVisit.scheduledDate)} · {priorityVisit.timeWindow}</span>
              <b>{priorityVisit.status === 'arrived' ? 'Continue cleaning' :
                priorityVisit.status === 'on_the_way' ? 'Check in' :
                priorityVisit.status === 'hired' ? 'View next stop' : 'Review request'} →</b>
            </button>}
            <details className="order-last ws-tools"><summary>Availability, insurance &amp; calendar</summary>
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
            </details>

              {!cleanerSavedOnly ? (
                <MarketplaceHero
                  title="Find a job"
                  subtitlePrefix="Browse local jobs across New England and place your bids."
                  location={townFilter}
                  onLocationChange={(nextTown) => {
                    setTownFilter(nextTown);
                    if (nextTown !== 'All') {
                      setRadiusMiles(0);
                      setRadiusOriginTown(nextTown);
                    }
                  }}
                  allowAllLocations
                  service={cleanTypeFilter}
                  onServiceChange={setCleanTypeFilter}
                  date={boardDateFilter}
                  onDateChange={setBoardDateFilter}
                  minDate={getTodayIsoDateInTimezone()}
                  onSearch={() => {
                    document.getElementById('cl-job-board-results')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                />
              ) : (
                <div className="cl-ws-head">
                  <div>
                    <h1>Saved jobs</h1>
                    <p>Open jobs you bookmarked to review or bid on later.</p>
                  </div>
                  <button
                    type="button"
                    className="cl-btn cl-btn-outline"
                    onClick={() => setCleanerSavedOnly(false)}
                  >
                    Browse all jobs
                  </button>
                </div>
              )}

              <div id="cl-job-board-results" className="cl-toolbar">
                <div className="cl-toolbar-title">
                  <h2>
                    {cleanerSavedOnly
                      ? 'Bookmarked openings'
                      : townFilter === 'All'
                        ? 'Jobs across New England'
                        : `Jobs near ${townFilter.split(',')[0]}`}
                  </h2>
                  <span className="cl-count-pill">{filteredOpenJobs.length}</span>
                </div>

                <div className="cl-toolbar-actions">
                  <div className="cl-quickfind-wrap">
                    <Search className="w-4 h-4" aria-hidden="true" />
                    <input
                      type="search"
                      className="cl-quickfind"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="Search jobs"
                      aria-label="Search open jobs by town or home"
                    />
                  </div>

                  <button
                    type="button"
                    className="cl-outline-btn"
                    aria-expanded={showBoardFilters}
                    aria-controls="open-job-filters"
                    onClick={() => setShowBoardFilters((v) => !v)}
                  >
                    <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                    <span>
                      Filters
                      {(stateFilter !== 'ALL' ? 1 : 0) +
                        (townFilter !== 'All' ? 1 : 0) +
                        (cleanTypeFilter !== 'all' ? 1 : 0) +
                        (radiusMiles > 0 ? 1 : 0) +
                        (boardDateFilter ? 1 : 0) >
                      0
                        ? ` (${
                            (stateFilter !== 'ALL' ? 1 : 0) +
                            (townFilter !== 'All' ? 1 : 0) +
                            (cleanTypeFilter !== 'all' ? 1 : 0) +
                            (radiusMiles > 0 ? 1 : 0) +
                            (boardDateFilter ? 1 : 0)
                          })`
                        : ''}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="cl-outline-btn"
                    aria-pressed={boardDisplayMode === 'map'}
                    onClick={() =>
                      setBoardDisplayMode((m) => (m === 'map' ? 'list' : 'map'))
                    }
                  >
                    {boardDisplayMode === 'map' ? (
                      <>
                        <List className="w-4 h-4" aria-hidden="true" />
                        <span>Cards</span>
                      </>
                    ) : (
                      <>
                        <MapIcon className="w-4 h-4" aria-hidden="true" />
                        <span>Map</span>
                      </>
                    )}
                  </button>

                  <select
                    className="cl-sort"
                    aria-label="Sort jobs"
                    value={boardSortBy}
                    onChange={(e) =>
                      setBoardSortBy(
                        e.target.value as 'recommended' | 'soonest' | 'highest' | 'nearest'
                      )
                    }
                  >
                    <option value="recommended">Recommended</option>
                    <option value="soonest">Soonest first</option>
                    <option value="highest">Highest budget</option>
                    <option value="nearest">Nearest first</option>
                  </select>
                </div>
              </div>

              <div className="ws-options">
                {cleanerProfile && (
                  <label title="Matches your service area, hours and estimated net rate">
                    <input
                      type="checkbox"
                      checked={bestOnly}
                      onChange={(e) => setBestOnly(e.target.checked)}
                    />
                    Best matches · ${cleanerProfile.hourlyGuide}/hr
                  </label>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={matchWeeklyHours}
                    onChange={(e) => setMatchWeeklyHours(e.target.checked)}
                  />
                  Only jobs that fit my schedule
                </label>
                {cleanerWeekdayFilter && (
                  <button
                    type="button"
                    className="cl-chip"
                    onClick={() => setCleanerWeekdayFilter(null)}
                  >
                    <span>{cleanerWeekdayFilter}</span>
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
                {boardDateFilter && (
                  <button
                    type="button"
                    className="cl-chip"
                    onClick={() => setBoardDateFilter('')}
                  >
                    <span>{formatReadableDate(boardDateFilter)}</span>
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
                {(bestOnly ||
                  matchWeeklyHours ||
                  searchText ||
                  cleanerWeekdayFilter ||
                  boardDateFilter ||
                  radiusMiles > 0 ||
                  stateFilter !== 'ALL' ||
                  townFilter !== 'All' ||
                  cleanTypeFilter !== 'all') && (
                  <button type="button" className="cl-clear-link" onClick={clearBoard}>
                    Clear all
                  </button>
                )}
              </div>

              <div
                id="open-job-filters"
                className={`${showBoardFilters ? 'grid' : 'hidden'} ws-filters gap-3`}
              >
                <select
                  aria-label="Filter jobs by New England state"
                  value={stateFilter}
                  onChange={(e) =>
                    handleSelectStateFilter(e.target.value as NewEnglandStateCode, 'board')
                  }
                  className="ws-input mt-0"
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
                  className="ws-input mt-0"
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
                  className="ws-input mt-0"
                >
                  <option value="all">All types</option>
                  <option value="turnover">Guest turnover</option>
                  <option value="standard">Standard clean</option>
                  <option value="deep">Deep clean</option>
                  <option value="move_out">Move-out clean</option>
                  <option value="commercial">Office / commercial</option>
                </select>
                <CommittedTownInput
                  aria-label="Base city or town for distance radius"
                  value={radiusOriginTown}
                  onCommit={(town) => {
                    setRadiusOriginTouched(true);
                    setRadiusOriginTown(town);
                  }}
                  extraLocations={openJobExtraLocations}
                  placeholder="Base town, e.g. Portland, ME"
                  className="min-w-0 w-full"
                  inputClassName="ws-input mt-0"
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
                  className="ws-input mt-0"
                >
                  {RADIUS_OPTIONS_MILES.map((mi) => (
                    <option key={mi} value={mi}>
                      {mi === 0 ? 'Any distance' : `Within ${mi} mi`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className={selectedJob ? 'xl:col-span-7' : 'xl:col-span-12'}>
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
                  {boardDisplayMode === 'map' ? (
                    <div className="space-y-4">
                      {!loadingData && filteredOpenJobs.length === 0 && (
                        <div className="cl-empty">
                          <h3>
                            No open jobs near you yet
                            {stateFilter !== 'ALL' ? ` in ${getStateLabel(stateFilter)}` : ''}
                            {radiusMiles > 0
                              ? ` within ${radiusMiles} mi of ${radiusOriginTown}`
                              : ''}
                          </h3>
                          <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                            {(stateFilter !== 'ALL' || townFilter !== 'All') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStateFilter('ALL');
                                  setTownFilter('All');
                                }}
                                className="cl-btn cl-btn-outline"
                              >
                                Show all New England
                              </button>
                            )}
                            {radiusMiles > 0 && (
                              <button
                                type="button"
                                onClick={() => setRadiusMiles(0)}
                                className="cl-btn cl-btn-outline"
                              >
                                Clear radius
                              </button>
                            )}
                            {matchWeeklyHours && (
                              <button
                                type="button"
                                onClick={() => setMatchWeeklyHours(false)}
                                className="cl-btn cl-btn-outline"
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
                    <div className="cl-empty">
                      <p>Loading open jobs…</p>
                    </div>
                  ) : filteredOpenJobs.length === 0 ? (
                    <div className="cl-empty">
                      <div className="cl-empty-icon">
                        {cleanerSavedOnly ? (
                          <Heart className="w-5 h-5" aria-hidden="true" />
                        ) : (
                          <Search className="w-5 h-5" aria-hidden="true" />
                        )}
                      </div>
                      <h3>
                        {cleanerSavedOnly ? 'No saved jobs yet' : 'No open jobs near you yet'}
                      </h3>
                      <p>
                        {cleanerSavedOnly
                          ? 'Tap the heart on any job card to bookmark it for quick bidding later.'
                          : openJobs.length
                            ? 'Try a different town or reset your filters.'
                            : 'New jobs will appear here when an owner posts.'}
                      </p>
                      {(cleanerSavedOnly || openJobs.length > 0) && (
                        <button
                          type="button"
                          className="cl-btn cl-btn-soft"
                          onClick={clearBoard}
                        >
                          {cleanerSavedOnly ? 'Find jobs' : 'Browse all jobs'}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className={selectedJob ? 'grid grid-cols-1 md:grid-cols-2 gap-5' : 'cl-grid'}>
                      {filteredOpenJobs.map((job) => {
                        const financials = computeJobFinancials(job);
                        const distMiles =
                          cleanerOriginPoint && townLocations[job.town]
                            ? computeMilesBetween(
                                cleanerOriginPoint,
                                townLocations[job.town],
                                geometryLib
                              )
                            : null;
                        return (
                          <JobMarketplaceCard
                            key={job.id}
                            job={job}
                            mode="cleaner"
                            priceUsd={financials.net}
                            priceSuffix="est. net"
                            distanceMiles={distMiles}
                            bestMatch={fits.get(job.id)?.score === 7}
                            invited={job.invitedCleanerId === uid}
                            isSaved={savedJobIdSet.has(job.id)}
                            onToggleSave={() => handleToggleSavedJob(job.id)}
                            actionLabel={job.allowBids ? 'View & bid' : 'View job'}
                            onOpen={() => setSelectedJobId(job.id)}
                          />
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
                    <Suspense fallback={<div role="status" className="p-6 text-sm text-ink-muted">Loading…</div>}>
                      <JobDetailPanel
                        key={selectedJob.id}
                        assignedJobs={assignedJobs}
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
                    </Suspense>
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

          {/* CLEANER: BOOKINGS & SCHEDULED VISITS */}
          {activeView === 'cleaner' && cleanerTab === 'my_jobs' && (
            <div className="space-y-5">
              <div className="cl-ws-head">
                <div>
                  <h1>Bookings</h1>
                  <p>View requests and manage scheduled visits. All times are Eastern.</p>
                </div>
                <button
                  type="button"
                  className="cl-btn cl-btn-outline"
                  onClick={() => {
                    setCleanerSavedOnly(false);
                    cleanerPage('board')();
                  }}
                >
                  Find jobs
                </button>
              </div>

              <div className="cl-pills" role="group" aria-label="Filter bookings by status">
                {(
                  [
                    ['all', 'All'],
                    ['confirmed', 'Confirmed'],
                    ['requested', 'Requested'],
                    ['past', 'Past'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className="cl-pill-tab"
                    aria-pressed={cleanerBookingFilter === key}
                    onClick={() => setCleanerBookingFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <JobSchedule jobs={myActiveCleanerJobs} chatJobs={authorizedMessageJobs} message={openMessagingDrawer} open={setSelectedJobId} />

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className={selectedJob ? 'xl:col-span-7' : 'xl:col-span-12'}>
                  {(() => {
                    const filteredBookings = myActiveCleanerJobs.filter((job) => {
                      if (cleanerBookingFilter === 'confirmed') {
                        return ['hired', 'on_the_way', 'arrived'].includes(job.status);
                      }
                      if (cleanerBookingFilter === 'requested') {
                        return job.status === 'pending_acceptance' || job.invitedCleanerId === uid;
                      }
                      if (cleanerBookingFilter === 'past') {
                        return ['completed', 'paid', 'cancelled', 'expired'].includes(job.status);
                      }
                      return true;
                    });

                    if (filteredBookings.length === 0) {
                      return (
                        <div className="cl-empty">
                          <div className="cl-empty-icon">
                            <Calendar className="w-5 h-5" aria-hidden="true" />
                          </div>
                          <h3>No bookings in this view yet</h3>
                          <p>
                            Browse open jobs near you or check your availability hours so local customers can book you directly.
                          </p>
                          <div className="flex flex-wrap justify-center gap-2 mt-1">
                            {cleanerBookingFilter !== 'all' && (
                              <button
                                type="button"
                                className="cl-btn cl-btn-outline"
                                onClick={() => setCleanerBookingFilter('all')}
                              >
                                View all
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setCleanerSavedOnly(false);
                                setCleanerTab('board');
                              }}
                              className="cl-btn cl-btn-soft"
                            >
                              Find jobs
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div className="cl-bookinglist">
                        {filteredBookings.map((job) => {
                          const financials = computeJobFinancials(job);
                          return (
                            <BookingListRow
                              key={job.id}
                              job={job}
                              role="cleaner"
                              counterpartName={job.hostName || 'Customer'}
                              priceUsd={financials.net}
                              canMessage={canUserMessageJob(job, uid)}
                              onMessage={() => openMessagingDrawer(job.id)}
                              onDetails={() => setSelectedJobId(job.id)}
                            />
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                {selectedJob && (
                  <JobDetailSlot
                    label={`Job details: ${selectedJob.propertyName}`}
                    onClose={() => setSelectedJobId(null)}
                  >
                    <Suspense fallback={<div role="status" className="p-6 text-sm text-ink-muted">Loading…</div>}>
                      <JobDetailPanel
                        key={selectedJob.id}
                        assignedJobs={assignedJobs}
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
                    </Suspense>
                  </JobDetailSlot>
                )}
              </div>
            </div>
          )}

          {/* CLEANER: PROFILE & WEEKLY HOURS */}
          {activeView === 'cleaner' && cleanerTab === 'profile' && (
            <Suspense fallback={<div role="status" className="p-6 text-sm text-ink-muted">Loading…</div>}>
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
            </Suspense>
          )}

          {/* CLEANER: INCOME & TAX RECORD */}
          {activeView === 'cleaner' && cleanerTab === 'ledger' && (
            <Suspense fallback={<div role="status" className="p-6 text-sm text-ink-muted">Loading…</div>}>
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
            </Suspense>
          )}

          {/* HOST (AIRBNB / STR OR RESIDENTIAL): BENTO OPERATIONS COCKPIT */}
          {activeView === 'host' && hostTab === 'jobs' && (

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

              <details className="ws-tools order-last" open={quoteWidgetExpanded || undefined}>
                <summary>Property status, estimates &amp; rebooking</summary>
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

              <div>
                <HostCockpitBento
                  hostType={hostType}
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
                  hostType={hostType}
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

              </details>
              {hostViewSection === 'bookings' ? (
                <>
                  <div className="cl-ws-head">
                    <div>
                      <h1 id="linx-job-list" className="scroll-mt-20">
                        Bookings
                      </h1>
                      <p>View requests and manage scheduled visits. All times are Eastern.</p>
                    </div>
                    <button
                      type="button"
                      className="cl-btn cl-btn-outline"
                      onClick={() => {
                        setFavoritesOnly(false);
                        hostPage('cleaners')();
                      }}
                    >
                      Find a cleaner
                    </button>
                  </div>

                  <div className="cl-pills" role="group" aria-label="Filter bookings by status">
                    {(
                      [
                        ['all', 'All'],
                        ['confirmed', 'Confirmed'],
                        ['requested', 'Requested'],
                        ['past', 'Past'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className="cl-pill-tab"
                        aria-pressed={hostBookingFilter === key}
                        onClick={() => setHostBookingFilter(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div className="cl-ws-head">
                    <div>
                      <h1 id="linx-job-list" className="scroll-mt-20">
                        My jobs
                      </h1>
                      <p>Compare offers from local cleaners and choose who to book.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isStrHost && (
                        <button
                          className="cl-outline-btn"
                          type="button"
                          onClick={() => openIcalSyncModal(null)}
                        >
                          <CalendarSync className="w-4 h-4" aria-hidden="true" />
                          <span>{hostSyncedIcalCount ? 'Manage iCal' : 'Sync Airbnb'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="cl-btn cl-btn-primary"
                        onClick={newJob}
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        <span>Post a job</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="cl-pills mb-0" role="group" aria-label="Filter jobs by status">
                      {HOST_STATUS_FILTER_TABS.map((tab) => (
                        <button
                          key={tab.key}
                          type="button"
                          className="cl-pill-tab"
                          onClick={() => setHostStatusFilter(tab.key)}
                          aria-pressed={hostStatusFilter === tab.key}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="cl-quickfind-wrap">
                        <Search className="w-4 h-4" aria-hidden="true" />
                        <input
                          type="search"
                          className="cl-quickfind"
                          aria-label="Search my jobs"
                          placeholder="Search jobs"
                          value={hostSearch}
                          onChange={(e) => setHostSearch(e.target.value)}
                        />
                      </div>
                      {hostDateFilter && (
                        <button
                          type="button"
                          className="cl-chip"
                          onClick={() => setHostDateFilter(null)}
                        >
                          <span>{formatReadableDate(hostDateFilter)}</span>
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className={selectedJob ? 'xl:col-span-7' : 'xl:col-span-12'}>
                  {loadingData ? (
                    <div className="cl-empty">
                      <p>Loading your scheduled cleans…</p>
                    </div>
                  ) : hostViewSection === 'bookings' ? (
                    (() => {
                      const bookingJobs = hostJobsForCurrentMode.filter((job) => {
                        if (job.status === 'open') return false;
                        if (hostBookingFilter === 'confirmed') {
                          return ['hired', 'on_the_way', 'arrived'].includes(job.status);
                        }
                        if (hostBookingFilter === 'requested') {
                          return job.status === 'pending_acceptance';
                        }
                        if (hostBookingFilter === 'past') {
                          return ['completed', 'paid', 'cancelled', 'expired'].includes(job.status);
                        }
                        return true;
                      });

                      if (bookingJobs.length === 0) {
                        return (
                          <div className="cl-empty">
                            <div className="cl-empty-icon">
                              <Calendar className="w-5 h-5" aria-hidden="true" />
                            </div>
                            <h3>No bookings in this view yet</h3>
                            <p>
                              Book a cleaner directly or accept a bid on one of your posted jobs to see scheduled visits here.
                            </p>
                            <div className="flex flex-wrap justify-center gap-2 mt-1">
                              {hostBookingFilter !== 'all' && (
                                <button
                                  type="button"
                                  className="cl-btn cl-btn-outline"
                                  onClick={() => setHostBookingFilter('all')}
                                >
                                  View all
                                </button>
                              )}
                              <button
                                type="button"
                                className="cl-btn cl-btn-soft"
                                onClick={() => {
                                  setFavoritesOnly(false);
                                  hostPage('cleaners')();
                                }}
                              >
                                Find cleaners
                              </button>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div className="cl-bookinglist">
                          {bookingJobs.map((job) => {
                            const matchedCleaner = allCleaners.find(
                              (c) => c.uid === (job.assignedCleanerId || job.invitedCleanerId)
                            );
                            return (
                              <BookingListRow
                                key={job.id}
                                job={job}
                                role="customer"
                                counterpartName={
                                  job.assignedCleanerName ||
                                  matchedCleaner?.displayName ||
                                  'Assigned cleaner'
                                }
                                counterpartPhotoUrl={matchedCleaner?.photoUrl}
                                priceUsd={job.agreedPrice || job.postedPrice || 0}
                                canMessage={canUserMessageJob(job, uid)}
                                onMessage={() => openMessagingDrawer(job.id)}
                                onDetails={() => setSelectedJobId(job.id)}
                              />
                            );
                          })}
                        </div>
                      );
                    })()
                  ) : filteredHostJobs.length === 0 ? (
                    <div className="cl-empty">
                      <div className="cl-empty-icon">
                        <Calendar className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <h3>
                        {hostJobs.length ? 'No jobs match this view' : 'Your first job will appear here'}
                      </h3>
                      <p>
                        {hostJobs.length
                          ? 'Switch tabs or clear your search to see your other jobs.'
                          : properties.length
                            ? 'Post a job to start receiving bids from verified local cleaners.'
                            : 'Add a home or rental property first, then post your first clean.'}
                      </p>
                      <div className="flex flex-wrap justify-center gap-2 mt-1">
                        {hostJobs.length ? (
                          <button
                            type="button"
                            className="cl-btn cl-btn-soft"
                            onClick={() => {
                              openHostJobs();
                              setHostStatusFilter('all');
                            }}
                          >
                            Show all jobs
                          </button>
                        ) : properties.length ? (
                          <button
                            type="button"
                            className="cl-btn cl-btn-primary"
                            onClick={newJob}
                          >
                            Post a job
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="cl-btn cl-btn-primary"
                            onClick={hostPage('properties')}
                          >
                            {isStrHost ? 'Add a rental' : 'Add a home or office'}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className={selectedJob ? 'grid grid-cols-1 md:grid-cols-2 gap-5' : 'cl-grid'}>
                      {filteredHostJobs.map((job) => (
                        <JobMarketplaceCard
                          key={job.id}
                          job={job}
                          mode="customer"
                          priceUsd={job.agreedPrice || job.postedPrice || 0}
                          priceSuffix={job.agreedPrice ? 'agreed' : 'budget'}
                          actionLabel={
                            job.status === 'open' && (job.applicantCount || 0) > 0
                              ? 'Review bids'
                              : 'View details'
                          }
                          onOpen={() => setSelectedJobId(job.id)}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {selectedJob && (
                  <JobDetailSlot
                    label={`Job details: ${selectedJob.propertyName}`}
                    onClose={() => setSelectedJobId(null)}
                  >
                    <Suspense fallback={<div role="status" className="p-6 text-sm text-ink-muted">Loading…</div>}>
                      <JobDetailPanel
                        key={selectedJob.id}
                        assignedJobs={assignedJobs}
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
                    </Suspense>
                  </JobDetailSlot>
                )}
              </div>
            </div>
          )}

          {/* HOST: PROPERTIES & AIRBNB ICAL SYNC OR RESIDENTIAL HOME VAULT */}
          {activeView === 'host' && hostTab === 'properties' && (
            <Suspense fallback={<div role="status" className="p-6 text-sm text-ink-muted">Loading…</div>}>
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
            </Suspense>
          )}

          {/* HOST: FIND CLEANERS & SAVED CLEANERS */}
          {activeView === 'host' && hostTab === 'cleaners' && (
            <div className="space-y-4">
              {!favoritesOnly ? (
                <MarketplaceHero
                  title="Find a cleaner"
                  subtitlePrefix="Book directly or"
                  inlineActionLabel="post a job"
                  subtitleSuffix="to compare bids."
                  onInlineAction={newJob}
                  location={townFilter}
                  onLocationChange={(nextTown) => {
                    setTownFilter(nextTown);
                    if (nextTown !== 'All') {
                      setHostRadiusMiles(0);
                      setHostRadiusOriginTown(nextTown);
                    }
                  }}
                  allowAllLocations
                  service={cleanerServiceFilter}
                  onServiceChange={setCleanerServiceFilter}
                  serviceOptions={[
                    { value: 'all', label: 'All services' },
                    ...CLEANER_SERVICE_OPTIONS.map((svc) => ({
                      value: svc.key,
                      label: svc.label,
                    })),
                  ]}
                  date={hostHeroDate}
                  onDateChange={setHostHeroDate}
                  minDate={getTodayIsoDateInTimezone()}
                  onSearch={() => {
                    document.getElementById('cl-cleaner-results')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                />
              ) : (
                <div className="cl-ws-head">
                  <div>
                    <h1>Saved cleaners</h1>
                    <p>Cleaners you saved for quick rebooking and direct requests.</p>
                  </div>
                  <button
                    type="button"
                    className="cl-btn cl-btn-outline"
                    onClick={() => setFavoritesOnly(false)}
                  >
                    Browse all cleaners
                  </button>
                </div>
              )}

              <div id="cl-cleaner-results" className="cl-toolbar">
                <div className="cl-toolbar-title">
                  <h2>
                    {favoritesOnly
                      ? 'Saved profiles'
                      : townFilter === 'All'
                        ? 'Cleaners across New England'
                        : `Cleaners near ${townFilter.split(',')[0]}`}
                  </h2>
                  <span className="cl-count-pill">{filteredCleaners.length}</span>
                </div>

                <div className="cl-toolbar-actions">
                  <div className="cl-quickfind-wrap">
                    <Search className="w-4 h-4" aria-hidden="true" />
                    <input
                      type="search"
                      className="cl-quickfind"
                      aria-label="Search cleaners by name or town"
                      placeholder="Search by name"
                      value={cleanerSearch}
                      onChange={(e) => setCleanerSearch(e.target.value)}
                    />
                  </div>

                  <button
                    type="button"
                    className="cl-outline-btn"
                    aria-expanded={showCleanerFilters}
                    aria-controls="cleaner-directory-filters"
                    onClick={() => setShowCleanerFilters((v) => !v)}
                  >
                    <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                    <span>
                      Filters
                      {(stateFilter !== 'ALL' ? 1 : 0) +
                        (townFilter !== 'All' ? 1 : 0) +
                        (hostRadiusMiles > 0 ? 1 : 0) +
                        (cleanerServiceFilter !== 'all' ? 1 : 0) +
                        (minRatingFilter > 0 ? 1 : 0) +
                        (insuredOnlyFilter ? 1 : 0) +
                        (instantBookOnlyFilter ? 1 : 0) >
                      0
                        ? ` (${
                            (stateFilter !== 'ALL' ? 1 : 0) +
                            (townFilter !== 'All' ? 1 : 0) +
                            (hostRadiusMiles > 0 ? 1 : 0) +
                            (cleanerServiceFilter !== 'all' ? 1 : 0) +
                            (minRatingFilter > 0 ? 1 : 0) +
                            (insuredOnlyFilter ? 1 : 0) +
                            (instantBookOnlyFilter ? 1 : 0)
                          })`
                        : ''}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="cl-outline-btn"
                    aria-pressed={cleanerDirectoryMode === 'map'}
                    onClick={() =>
                      setCleanerDirectoryMode((m) => (m === 'map' ? 'list' : 'map'))
                    }
                  >
                    {cleanerDirectoryMode === 'map' ? (
                      <>
                        <List className="w-4 h-4" aria-hidden="true" />
                        <span>Cards</span>
                      </>
                    ) : (
                      <>
                        <MapIcon className="w-4 h-4" aria-hidden="true" />
                        <span>Map</span>
                      </>
                    )}
                  </button>

                  <select
                    className="cl-sort"
                    aria-label="Sort cleaners"
                    value={cleanerSortBy}
                    onChange={(e) =>
                      setCleanerSortBy(
                        e.target.value as
                          | 'recommended'
                          | 'rating'
                          | 'price_asc'
                          | 'price_desc'
                          | 'nearest'
                      )
                    }
                  >
                    <option value="recommended">Recommended</option>
                    <option value="rating">Top rated</option>
                    <option value="price_asc">Price: low to high</option>
                    <option value="price_desc">Price: high to low</option>
                    <option value="nearest">Nearest first</option>
                  </select>
                </div>
              </div>

              {(stateFilter !== 'ALL' ||
                townFilter !== 'All' ||
                hostRadiusMiles > 0 ||
                cleanerServiceFilter !== 'all' ||
                minRatingFilter > 0 ||
                insuredOnlyFilter ||
                instantBookOnlyFilter ||
                hostHeroDate ||
                cleanerSearch.trim()) && (
                <div className="cl-chips" aria-label="Active cleaner filters">
                  {townFilter !== 'All' && (
                    <button
                      type="button"
                      className="cl-chip"
                      onClick={() => setTownFilter('All')}
                    >
                      <span>{townFilter}</span>
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {cleanerServiceFilter !== 'all' && (
                    <button
                      type="button"
                      className="cl-chip"
                      onClick={() => setCleanerServiceFilter('all')}
                    >
                      <span>
                        {CLEANER_SERVICE_OPTIONS.find((s) => s.key === cleanerServiceFilter)?.label ||
                          cleanerServiceFilter}
                      </span>
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {hostHeroDate && (
                    <button
                      type="button"
                      className="cl-chip"
                      onClick={() => setHostHeroDate('')}
                    >
                      <span>Open {formatReadableDate(hostHeroDate)}</span>
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {instantBookOnlyFilter && (
                    <button
                      type="button"
                      className="cl-chip"
                      onClick={() => setInstantBookOnlyFilter(false)}
                    >
                      <span>Instant book</span>
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {insuredOnlyFilter && (
                    <button
                      type="button"
                      className="cl-chip"
                      onClick={() => setInsuredOnlyFilter(false)}
                    >
                      <span>Insured &amp; bonded</span>
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {minRatingFilter > 0 && (
                    <button
                      type="button"
                      className="cl-chip"
                      onClick={() => setMinRatingFilter(0)}
                    >
                      <span>{minRatingFilter}+ stars</span>
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" className="cl-clear-link" onClick={clearDirectory}>
                    Clear all
                  </button>
                </div>
              )}

              <div
                id="cleaner-directory-filters"
                className={`${showCleanerFilters ? 'grid' : 'hidden'} ws-filters gap-3`}
              >
                <select
                  aria-label="Filter cleaners by New England state"
                  value={stateFilter}
                  onChange={(e) =>
                    handleSelectStateFilter(e.target.value as NewEnglandStateCode, 'cleaners')
                  }
                  className="ws-input mt-0"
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
                  className="ws-input mt-0"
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
                  placeholder="Base town, e.g. Portland, ME"
                  className="min-w-0 w-full"
                  inputClassName="ws-input mt-0"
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
                  className="ws-input mt-0"
                >
                  {RADIUS_OPTIONS_MILES.map((mi) => (
                    <option key={mi} value={mi}>
                      {mi === 0 ? 'Any distance' : `Within ${mi} mi`}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter cleaners by minimum rating"
                  value={minRatingFilter}
                  onChange={(e) => setMinRatingFilter(Number(e.target.value))}
                  className="ws-input mt-0"
                >
                  <option value={0}>Any rating</option>
                  <option value={4.5}>4.5+ stars</option>
                  <option value={4.8}>4.8+ stars</option>
                </select>
                <button
                  type="button"
                  onClick={() => setInstantBookOnlyFilter((v) => !v)}
                  aria-pressed={instantBookOnlyFilter}
                  className="cl-outline-btn"
                >
                  <span>Instant book only</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInsuredOnlyFilter((v) => !v)}
                  aria-pressed={insuredOnlyFilter}
                  className="cl-outline-btn"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Insured &amp; bonded</span>
                </button>
              </div>

              {cleanerDirectoryMode === 'map' ? (
                <div className="space-y-4">
                  {filteredCleaners.length === 0 && (
                    <div className="cl-empty">
                      <h3>No cleaners match these filters</h3>
                      <p>Try widening your town or distance filter to see more local cleaners.</p>
                      <button
                        type="button"
                        onClick={clearDirectory}
                        className="cl-btn cl-btn-soft"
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
                <div className="cl-empty">
                  <div className="cl-empty-icon">
                    {favoritesOnly ? (
                      <Heart className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Users className="w-5 h-5" aria-hidden="true" />
                    )}
                  </div>
                  <h3>
                    {favoritesOnly
                      ? 'No saved cleaners yet'
                      : 'No cleaners match that filter'}
                  </h3>
                  <p>
                    {favoritesOnly
                      ? 'Tap the heart on any cleaner profile to keep them handy for quick rebooking.'
                      : 'Try clearing a filter, choosing another town, or posting a job so nearby cleaners can bid.'}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2.5 mt-1">
                    <button
                      type="button"
                      onClick={clearDirectory}
                      className="cl-btn cl-btn-soft"
                    >
                      {favoritesOnly ? 'Find cleaners' : 'Show all cleaners'}
                    </button>
                    {!favoritesOnly && (
                      <button
                        type="button"
                        onClick={newJob}
                        className="cl-btn cl-btn-primary"
                      >
                        Post a job
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="cl-grid">
                  {filteredCleaners.map((cleaner) => {
                    const distMiles =
                      hostOriginPoint && townLocations[cleaner.homeTown]
                        ? computeMilesBetween(
                            hostOriginPoint,
                            townLocations[cleaner.homeTown],
                            geometryLib
                          )
                        : null;
                    const ratingSummary = ratingSummaryByCleaner[cleaner.uid];
                    const isFavoriteCleaner = starredCleanerIds.has(cleaner.uid);
                    return (
                      <CleanerMarketplaceCard
                        key={cleaner.uid}
                        cleaner={cleaner}
                        isOwnProfile={cleaner.uid === uid}
                        distanceMiles={distMiles}
                        ratingSummary={ratingSummary}
                        isSaved={isFavoriteCleaner}
                        onToggleSave={
                          cleaner.uid !== uid
                            ? () => handleToggleFavoriteCleaner(cleaner.uid)
                            : undefined
                        }
                        onViewProfile={() => setProfileModalCleaner(cleaner)}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* HOST: PAYMENT HISTORY / RENTAL EXPENSES / HOUSEHOLD RECEIPTS */}
          {activeView === 'host' && hostTab === 'ledger' && (
            <Suspense fallback={<div role="status" className="p-6 text-sm text-ink-muted">Loading…</div>}>
              <LedgerView
                activeView="host"
                hostType={hostType}
                isSignedIn={true}
                userAccount={userAccount}
                jobs={hostJobsForCurrentMode}
                properties={properties}
              />
            </Suspense>
          )}
      </WorkspaceFrame>

      {/* Post / Rebook Job Modal */}
      {activeView === 'host' && showPostModal && (
        <Suspense fallback={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-glass backdrop-blur-sm text-ink">Loading…</div>}>
          <PostJobModal
            hostId={uid}
            hostName={displayName}
            hostType={hostType}
            properties={properties}
            cleaners={allCleaners}
            existingJobs={Array.from(allKnownJobsMap.values())}
            cadences={workflow.cadences}
            hasDraft={visibleDraft}
            onDraftSaved={() => {setShowPostModal(false); setPostPreset(undefined); setWorkflowVersion(v=>v+1);}}
            initialPreset={postPreset}
            onClose={() => {
              setShowPostModal(false);
              setPostPreset(undefined);
            }}
            onCreated={(newJobId) => {
              setWorkflowVersion(v=>v+1);
              setShowPostModal(false);
              setPostPreset(undefined);
              openHostJobs();
              setHostStatusFilter('active');
              setSelectedJobId(newJobId);
            }}
          />
        </Suspense>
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
        <Suspense fallback={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-glass backdrop-blur-sm text-ink">Loading…</div>}>
          <GoogleCalendarModal
            uid={uid}
            activeView={activeView}
            hostType={hostType}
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
        </Suspense>
      )}

      {/* Dedicated Airbnb & iCal Turnover Sync Configuration Modal */}
      {isStrHost && showIcalSyncModal && (
        <Suspense fallback={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-glass backdrop-blur-sm text-ink">Loading…</div>}>
          <AirbnbIcalSyncModal
            isSignedIn={true}
            properties={properties}
            savedSync={workflow.sync}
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
        </Suspense>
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

      {/* CleanLinx Native Cleaner Profile Modal */}
      {activeView === 'host' && (
        <CleanerProfileModal
          cleaner={profileModalCleaner}
          isOwnProfile={profileModalCleaner?.uid === uid}
          distanceMiles={
            profileModalCleaner && hostOriginPoint && townLocations[profileModalCleaner.homeTown]
              ? computeMilesBetween(
                  hostOriginPoint,
                  townLocations[profileModalCleaner.homeTown],
                  geometryLib
                )
              : null
          }
          ratingSummary={
            profileModalCleaner ? ratingSummaryByCleaner[profileModalCleaner.uid] : undefined
          }
          reviews={profileModalCleaner ? reviewsByCleaner[profileModalCleaner.uid] || [] : []}
          isSaved={
            profileModalCleaner ? starredCleanerIds.has(profileModalCleaner.uid) : false
          }
          onToggleSave={
            profileModalCleaner && profileModalCleaner.uid !== uid
              ? () => handleToggleFavoriteCleaner(profileModalCleaner.uid)
              : undefined
          }
          onBook={(cleaner) => handleInviteCleaner(cleaner)}
          onInspectInsurance={(cleaner) => {
            setSelectedViewerCleaner(cleaner);
            setShowInsuranceModal(true);
          }}
          onClose={() => setProfileModalCleaner(null)}
        />
      )}

      <MarketplaceToast message={toastMessage} />

    </div>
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
    return <div id="linx-detail" className="xl:col-span-5 xl:sticky xl:top-20 xl:self-start scroll-mt-20">{children}</div>;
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

function FiltersButton({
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
      className={`inline-flex items-center justify-center gap-1.5 h-10 px-4 text-sm font-semibold rounded-full border transition-colors cursor-pointer shrink-0 ${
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
