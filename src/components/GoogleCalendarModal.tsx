import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  AlertTriangle,
  Calendar,
  CalendarPlus,
  Check,
  Download,
  ExternalLink,
  FolderPlus,
  Lock,
  LogOut,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CLEAN_TYPE_LABELS,
  FIELD_LIMITS,
  JOB_STATUS_LABELS,
  type ActiveView,
  type CleanerProfile,
  type HostType,
  type Job,
  type Property,
  type WeeklyAvailability,
} from '../types/linx';
import {
  GoogleCalendarAuthError,
  buildJobCalendarSignature,
  createGoogleCalendarEventForJob,
  createSecondaryGoogleCalendar,
  deleteGoogleCalendarEvent,
  detectTurnoversFromGoogleEvents,
  downloadScheduleIcs,
  listGoogleCalendarEvents,
  listGoogleCalendars,
  loadSyncedCalendarMap,
  saveSyncedCalendarMap,
  shareGoogleCalendarWithEmail,
  updateGoogleCalendarEventForJob,
  type GoogleCalendarEventItem,
  type GoogleCalendarMatchMode,
  type GoogleCalendarSummary,
  type GoogleCalendarSyncRule,
  type SyncedCalendarMap,
} from '../lib/googleCalendar';
import { formatReadableDate, getDayKeyFromDate } from '../lib/ical';
import {
  deleteUserSyncedCalendarEvent,
  listUserSyncedCalendarEvents,
  upsertUserSyncedCalendarEvent,
} from '../services/linxFirestore';
import { GoogleSignInButton } from './GoogleSignInButton';
import type { PostJobInput } from './PostJobModal';
import { TownInput, isValidTownValue, TOWN_INPUT_HINT } from './TownInput';
import { suggestedPriceUsd, suggestedPropertyPriceUsd } from '../lib/turnoverPricing';

interface GoogleCalendarModalProps {
  uid: string;
  activeView: ActiveView;
  hostType: HostType;
  calendarAccessToken: string | null;
  connectingCalendar: boolean;
  calendarAuthError: string | null;
  jobs: Job[];
  properties: Property[];
  cleaners?: CleanerProfile[];
  syncRules?: GoogleCalendarSyncRule[];
  cleanerAvailability?: WeeklyAvailability;
  initialFocusJobId?: string | null;
  initialPropertyId?: string | null;
  onConnectCalendar: () => Promise<string | null>;
  onDisconnectCalendar: () => void;
  onSaveSyncRule?: (rule: GoogleCalendarSyncRule) => void;
  onRemoveSyncRule?: (propertyId: string) => void;
  onImportEventsAsJobs: (inputs: PostJobInput[]) => Promise<number>;
  onOpenAirbnbIcalModal?: () => void;
  onClose: () => void;
}

type ModalTab = 'push' | 'events';

type PendingMutation =
  | {
      type: 'push_jobs';
      calendarId: string;
      calendarName: string;
      jobs: Job[];
      attendeeEmails: string[];
    }
  | {
      type: 'delete_event';
      job: Job;
      calendarId: string;
      calendarName: string;
      eventId: string;
    }
  | {
      type: 'create_calendar';
      summary: string;
    }
  | {
      type: 'share_calendar';
      calendarId: string;
      calendarName: string;
      recipientEmail: string;
    };

const TIME_WINDOWS = [
  '10:30 AM – 3:30 PM',
  '11:00 AM – 4:00 PM',
  '10:00 AM – 2:30 PM',
  '9:00 AM – 1:00 PM',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseEmailList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => EMAIL_RE.test(s))
    )
  ).slice(0, 10);
}

export function GoogleCalendarModal({
  uid,
  activeView,
  hostType,
  calendarAccessToken,
  connectingCalendar,
  calendarAuthError,
  jobs,
  properties,
  cleaners = [],
  syncRules = [],
  cleanerAvailability,
  initialFocusJobId = null,
  initialPropertyId = null,
  onConnectCalendar,
  onDisconnectCalendar,
  onSaveSyncRule,
  onRemoveSyncRule,
  onImportEventsAsJobs,
  onOpenAirbnbIcalModal,
  onClose,
}: GoogleCalendarModalProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onClose);
  const isCleaner = activeView === 'cleaner';
  const isStr = hostType === 'str_host';

  // Homeowners & Cleaners always start on "Sync & Share Schedule" ('push').
  // STR Hosts only default to 'events' when launched directly from a rental card.
  const [tab, setTab] = useState<ModalTab>(
    !isCleaner && isStr && initialPropertyId && !initialFocusJobId ? 'events' : 'push'
  );

  useEffect(() => {
    if (initialFocusJobId || isCleaner || !isStr) {
      setTab('push');
    }
  }, [activeView, hostType, initialFocusJobId, isCleaner, isStr]);

  const [calendars, setCalendars] = useState<GoogleCalendarSummary[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState<string>('primary');
  const [events, setEvents] = useState<GoogleCalendarEventItem[]>([]);
  const [loadingCalendars, setLoadingCalendars] = useState(false);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [syncedMap, setSyncedMap] = useState<SyncedCalendarMap>(() =>
    loadSyncedCalendarMap(uid)
  );
  const [selectedPushIds, setSelectedPushIds] = useState<string[]>([]);
  const [inviteEmailsInput, setInviteEmailsInput] = useState<string>('');
  const [shareCalendarEmail, setShareCalendarEmail] = useState<string>('');
  const [selectedTurnoverIds, setSelectedTurnoverIds] = useState<string[]>([]);

  const strProperties = useMemo(() => {
    const filtered = properties.filter((p) => p.propertyType === 'airbnb_str');
    return filtered.length > 0 ? filtered : properties;
  }, [properties]);

  const [importPropertyId, setImportPropertyId] = useState<string>(() => {
    if (initialPropertyId && strProperties.some((p) => p.id === initialPropertyId)) {
      return initialPropertyId;
    }
    return strProperties[0]?.id || '';
  });

  const existingRuleForProp = useMemo(
    () => (isStr ? syncRules.find((r) => r.propertyId === importPropertyId) || null : null),
    [isStr, syncRules, importPropertyId]
  );

  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(
    existingRuleForProp?.autoSyncEnabled ?? true
  );
  const [matchMode, setMatchMode] = useState<GoogleCalendarMatchMode>(
    existingRuleForProp?.matchMode || 'bookings_only'
  );
  const [defaultTimeWindow, setDefaultTimeWindow] = useState<string>(
    existingRuleForProp?.defaultTimeWindow || '10:30 AM – 3:30 PM'
  );
  const [importTown, setImportTown] = useState<string>(
    strProperties.find((p) => p.id === importPropertyId)?.town || 'Kennebunkport, ME'
  );
  const [importPrice, setImportPrice] = useState<string>(
    String(
      existingRuleForProp?.turnoverRate ||
        strProperties.find((p) => p.id === importPropertyId)?.defaultPrice ||
        suggestedPriceUsd({ beds: 3, baths: 2, sqft: 1600, cleanType: 'turnover' })
    )
  );
  const [sameDayBonus, setSameDayBonus] = useState<string>(
    String(existingRuleForProp?.sameDayBonus ?? 25)
  );
  const [allowBids, setAllowBids] = useState<boolean>(
    existingRuleForProp?.allowBids ?? true
  );
  const [preferredCleanerId, setPreferredCleanerId] = useState<string>(
    existingRuleForProp?.preferredCleanerId ||
      strProperties.find((p) => p.id === importPropertyId)?.defaultCleanerId ||
      ''
  );
  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);

  useEffect(() => {
    const localMap = loadSyncedCalendarMap(uid);
    setSyncedMap(localMap);
    if (!uid) return;
    let cancelled = false;
    void listUserSyncedCalendarEvents(uid).then((remoteMap) => {
      if (cancelled || !remoteMap) return;
      const merged: SyncedCalendarMap = { ...localMap, ...remoteMap };
      setSyncedMap(merged);
      saveSyncedCalendarMap(uid, merged);
    });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  useEffect(() => {
    if (!isStr) return;
    const prop = strProperties.find((p) => p.id === importPropertyId);
    const rule = syncRules.find((r) => r.propertyId === importPropertyId);
    if (prop) {
      setImportTown(prop.town);
      setImportPrice(String(rule?.turnoverRate || prop.defaultPrice || suggestedPropertyPriceUsd(prop)));
      setPreferredCleanerId(rule?.preferredCleanerId ?? prop.defaultCleanerId ?? '');
    }
    if (rule) {
      setAutoSyncEnabled(rule.autoSyncEnabled);
      setMatchMode(rule.matchMode);
      setDefaultTimeWindow(rule.defaultTimeWindow);
      setSameDayBonus(String(rule.sameDayBonus));
      setAllowBids(rule.allowBids);
      if (rule.googleCalendarId && calendars.some((c) => c.id === rule.googleCalendarId)) {
        setSelectedCalendarId(rule.googleCalendarId);
      }
    }
  }, [isStr, importPropertyId, strProperties, syncRules, calendars]);

  const candidateJobs = useMemo(() => {
    const activeStatuses = isCleaner
      ? ['hired', 'on_the_way', 'arrived', 'completed']
      : ['open', 'hired', 'on_the_way', 'arrived'];
    return [...jobs]
      .filter((j) => activeStatuses.includes(j.status))
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  }, [jobs, isCleaner]);

  useEffect(() => {
    if (initialFocusJobId && candidateJobs.some((j) => j.id === initialFocusJobId)) {
      setSelectedPushIds([initialFocusJobId]);
      return;
    }
    const needsSync = candidateJobs
      .filter((j) => {
        const synced = syncedMap[j.id];
        if (!synced) return true;
        return Boolean(
          synced.lastSignature && synced.lastSignature !== buildJobCalendarSignature(j)
        );
      })
      .slice(0, 6)
      .map((j) => j.id);
    setSelectedPushIds(needsSync);
  }, [candidateJobs, initialFocusJobId, syncedMap]);

  const selectedCalendar = useMemo(
    () =>
      calendars.find((c) => c.id === selectedCalendarId) || {
        id: selectedCalendarId,
        summary: 'Primary Calendar',
        primary: selectedCalendarId === 'primary',
      },
    [calendars, selectedCalendarId]
  );

  const isSelectedCalendarPrimary =
    selectedCalendarId === 'primary' || Boolean(selectedCalendar.primary);

  const defaultDedicatedCalName = isCleaner
    ? 'Linx Cleaning Shifts'
    : isStr
      ? 'Linx Turnovers'
      : 'Linx Home Cleaning Schedule';

  const handleApiError = useCallback(
    (err: unknown) => {
      if (err instanceof GoogleCalendarAuthError) {
        onDisconnectCalendar();
        setErrorMsg(err.message);
        return;
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'Something went wrong with Google Calendar.'
      );
    },
    [onDisconnectCalendar]
  );

  const refreshCalendarData = useCallback(
    async (token: string, targetCalId?: string) => {
      setLoadingCalendars(true);
      setErrorMsg(null);
      try {
        const list = await listGoogleCalendars(token);
        setCalendars(list);
        const savedRuleCal = existingRuleForProp?.googleCalendarId;
        const resolvedId =
          targetCalId && list.some((c) => c.id === targetCalId)
            ? targetCalId
            : savedRuleCal && list.some((c) => c.id === savedRuleCal)
              ? savedRuleCal
              : list.find((c) => c.primary)?.id || list[0]?.id || 'primary';
        setSelectedCalendarId(resolvedId);

        setLoadingEvents(true);
        const evts = await listGoogleCalendarEvents(token, resolvedId, 45);
        setEvents(evts);
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingCalendars(false);
        setLoadingEvents(false);
      }
    },
    [handleApiError, existingRuleForProp?.googleCalendarId]
  );

  useEffect(() => {
    if (!calendarAccessToken) {
      setCalendars([]);
      setEvents([]);
      return;
    }
    void refreshCalendarData(calendarAccessToken);
  }, [calendarAccessToken, refreshCalendarData]);

  const handleChangeCalendar = async (nextCalId: string) => {
    setSelectedCalendarId(nextCalId);
    if (!calendarAccessToken) return;
    setLoadingEvents(true);
    setErrorMsg(null);
    setSelectedTurnoverIds([]);
    try {
      const evts = await listGoogleCalendarEvents(calendarAccessToken, nextCalId, 45);
      setEvents(evts);
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoadingEvents(false);
    }
  };

  const togglePushJob = (jobId: string) => {
    setSelectedPushIds((prev) =>
      prev.includes(jobId) ? prev.filter((id) => id !== jobId) : [...prev, jobId]
    );
  };

  const existingDatesForSelectedProp = useMemo(() => {
    const dates = new Set<string>();
    for (const j of jobs) {
      if (j.status === 'cancelled') continue;
      if (!importPropertyId || j.propertyId === importPropertyId) {
        dates.add(j.scheduledDate);
      }
    }
    return dates;
  }, [jobs, importPropertyId]);

  const detectedTurnovers = useMemo(
    () =>
      isStr
        ? detectTurnoversFromGoogleEvents(events, matchMode, defaultTimeWindow)
        : [],
    [isStr, events, matchMode, defaultTimeWindow]
  );

  useEffect(() => {
    if (!isStr) return;
    const selectable = detectedTurnovers
      .filter((t) => !existingDatesForSelectedProp.has(t.checkoutDate))
      .map((t) => t.eventId);
    setSelectedTurnoverIds(selectable);
  }, [isStr, detectedTurnovers, existingDatesForSelectedProp]);

  const toggleTurnoverEvent = (eventId: string) => {
    setSelectedTurnoverIds((prev) =>
      prev.includes(eventId) ? prev.filter((id) => id !== eventId) : [...prev, eventId]
    );
  };

  const jobsByDate = useMemo(() => {
    const map: Record<string, Job[]> = {};
    for (const j of candidateJobs) {
      if (!map[j.scheduledDate]) map[j.scheduledDate] = [];
      map[j.scheduledDate].push(j);
    }
    return map;
  }, [candidateJobs]);

  const parsedInviteEmails = useMemo(
    () => parseEmailList(inviteEmailsInput),
    [inviteEmailsInput]
  );

  const executeConfirmedMutation = async () => {
    if (!pendingMutation || !calendarAccessToken) return;
    setMutating(true);
    setErrorMsg(null);
    setNotice(null);

    try {
      if (pendingMutation.type === 'push_jobs') {
        const nextMap: SyncedCalendarMap = { ...syncedMap };
        let created = 0;
        let updated = 0;
        const roleLabel = isCleaner ? 'cleaner' : 'host';
        const attendees =
          pendingMutation.attendeeEmails.length > 0
            ? pendingMutation.attendeeEmails
            : undefined;

        for (const job of pendingMutation.jobs) {
          const existing = nextMap[job.id];
          const signature = buildJobCalendarSignature(job);
          if (existing && existing.calendarId === pendingMutation.calendarId) {
            const res = await updateGoogleCalendarEventForJob(
              calendarAccessToken,
              existing.calendarId,
              existing.eventId,
              job,
              roleLabel,
              attendees
            );
            nextMap[job.id] = {
              ...existing,
              htmlLink: res.htmlLink || existing.htmlLink,
              syncedAt: new Date().toISOString().slice(0, 10),
              lastSignature: signature,
            };
            updated += 1;
          } else {
            const res = await createGoogleCalendarEventForJob(
              calendarAccessToken,
              pendingMutation.calendarId,
              job,
              roleLabel,
              attendees
            );
            nextMap[job.id] = {
              eventId: res.eventId,
              calendarId: pendingMutation.calendarId,
              calendarSummary: pendingMutation.calendarName,
              htmlLink: res.htmlLink,
              syncedAt: new Date().toISOString().slice(0, 10),
              lastSignature: signature,
            };
            created += 1;
          }
        }

        setSyncedMap(nextMap);
        saveSyncedCalendarMap(uid, nextMap);
        if (uid) {
          await Promise.all(
            pendingMutation.jobs.map((job) =>
              nextMap[job.id]
                ? upsertUserSyncedCalendarEvent(uid, job.id, nextMap[job.id])
                : Promise.resolve()
            )
          );
        }
        setSelectedPushIds([]);
        const parts: string[] = [];
        if (created > 0) {
          parts.push(`added ${created} ${created === 1 ? 'event' : 'events'}`);
        }
        if (updated > 0) {
          parts.push(`updated ${updated} ${updated === 1 ? 'event' : 'events'}`);
        }
        const inviteSuffix = attendees
          ? ` and invited ${attendees.length} ${attendees.length === 1 ? 'recipient' : 'recipients'}`
          : '';
        setNotice(
          `Synced with "${pendingMutation.calendarName}" (${parts.join(', ')}${inviteSuffix}).`
        );
        const evts = await listGoogleCalendarEvents(
          calendarAccessToken,
          selectedCalendarId,
          45
        );
        setEvents(evts);
      } else if (pendingMutation.type === 'delete_event') {
        await deleteGoogleCalendarEvent(
          calendarAccessToken,
          pendingMutation.calendarId,
          pendingMutation.eventId
        );
        const nextMap = { ...syncedMap };
        delete nextMap[pendingMutation.job.id];
        setSyncedMap(nextMap);
        saveSyncedCalendarMap(uid, nextMap);
        if (uid) {
          await deleteUserSyncedCalendarEvent(uid, pendingMutation.job.id);
        }
        setNotice(
          `Removed "${pendingMutation.job.propertyName}" from "${pendingMutation.calendarName}".`
        );
        const evts = await listGoogleCalendarEvents(
          calendarAccessToken,
          selectedCalendarId,
          45
        );
        setEvents(evts);
      } else if (pendingMutation.type === 'create_calendar') {
        const createdCal = await createSecondaryGoogleCalendar(
          calendarAccessToken,
          pendingMutation.summary,
          isStr
            ? 'Rental turnover cleanings synced from Linx (addresses & door codes kept private in Linx).'
            : 'Cleaning schedule synced from Linx (addresses & door codes kept private in Linx).'
        );
        setNotice(`Created Google Calendar "${createdCal.summary}" and selected it.`);
        await refreshCalendarData(calendarAccessToken, createdCal.id);
      } else if (pendingMutation.type === 'share_calendar') {
        await shareGoogleCalendarWithEmail(
          calendarAccessToken,
          pendingMutation.calendarId,
          pendingMutation.recipientEmail,
          'reader'
        );
        setShareCalendarEmail('');
        setNotice(
          `Shared read-only view of "${pendingMutation.calendarName}" with ${pendingMutation.recipientEmail}.`
        );
      }
      setPendingMutation(null);
    } catch (err) {
      setPendingMutation(null);
      handleApiError(err);
    } finally {
      setMutating(false);
    }
  };

  const buildCurrentRule = (importedCount?: number): GoogleCalendarSyncRule | null => {
    if (!importPropertyId) return null;
    return {
      propertyId: importPropertyId,
      googleCalendarId: selectedCalendar.id,
      googleCalendarSummary: selectedCalendar.summary,
      autoSyncEnabled,
      matchMode,
      defaultTimeWindow: defaultTimeWindow.trim() || '10:30 AM – 3:30 PM',
      turnoverRate: Math.max(30, Math.min(5000, Number(importPrice) || 200)),
      sameDayBonus: Math.max(0, Math.min(500, Number(sameDayBonus) || 0)),
      allowBids,
      preferredCleanerId,
      lastSyncedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      lastImportedCount: importedCount,
    };
  };

  const handleSaveRuleOnly = () => {
    const rule = buildCurrentRule();
    if (!rule || !onSaveSyncRule) return;
    onSaveSyncRule(rule);
    setNotice(
      rule.autoSyncEnabled
        ? `Auto-sync saved for "${selectedCalendar.summary}". New guest checkouts import cleanly without duplicates.`
        : `Sync rule saved (auto-sync paused) for "${selectedCalendar.summary}".`
    );
  };

  const handleImportDetectedTurnovers = async () => {
    const picked = detectedTurnovers.filter(
      (t) =>
        selectedTurnoverIds.includes(t.eventId) &&
        !existingDatesForSelectedProp.has(t.checkoutDate)
    );
    if (picked.length === 0) return;
    if (!strProperties.some((p) => p.id === importPropertyId) && !isValidTownValue(importTown)) {
      setErrorMsg(TOWN_INPUT_HINT);
      return;
    }

    setMutating(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const prop = strProperties.find((p) => p.id === importPropertyId);
      const basePay = Math.max(
        30,
        Math.min(
          5000,
          Number(importPrice) || prop?.defaultPrice || (prop ? suggestedPropertyPriceUsd(prop) : 185)
        )
      );
      const bonus = Math.max(0, Math.min(500, Number(sameDayBonus) || 0));

      const inputs: PostJobInput[] = picked.map((t) => ({
        propertyId: prop?.id || undefined,
        propertyName:
          prop?.name || t.summary.slice(0, FIELD_LIMITS.propertyName) || 'Turnover Clean',
        town: prop?.town || importTown,
        beds: prop?.beds ?? 3,
        baths: prop?.baths ?? 2,
        sqft: prop?.sqft ?? 1600,
        cleanType: 'turnover',
        scheduledDate: t.checkoutDate,
        timeWindow: t.timeWindow || defaultTimeWindow,
        urgency: t.sameDayFlip ? 'same_day' : 'standard',
        postedPrice: t.sameDayFlip ? basePay + bonus : basePay,
        allowBids,
        source: 'airbnb_ical',
        guestCheckoutNote: t.note.slice(0, FIELD_LIMITS.guestCheckoutNote),
        notes: `Auto-synced from Google Calendar "${selectedCalendar.summary}" (${t.summary}).`.slice(
          0,
          FIELD_LIMITS.notes
        ),
        invitedCleanerId: preferredCleanerId || prop?.defaultCleanerId || '',
        streetAddress: prop?.streetAddress || 'Shared privately upon hire',
        gateCode: prop?.gateCode || '',
        accessNotes: prop?.accessNotes || '',
        stateCode: prop?.stateCode,
        externalBookingUid: t.eventId,
        feedChannel: 'google_calendar',
      }));

      const createdCount = await onImportEventsAsJobs(inputs);
      const rule = buildCurrentRule(createdCount);
      if (rule && onSaveSyncRule) {
        onSaveSyncRule(rule);
      }
      setSelectedTurnoverIds([]);
      setNotice(
        `Imported ${createdCount} ${
          createdCount === 1 ? 'turnover' : 'turnovers'
        } from "${selectedCalendar.summary}" into Linx.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not import turnovers from Google Calendar.'
      );
    } finally {
      setMutating(false);
    }
  };

  const importableTurnoversCount = detectedTurnovers.filter(
    (t) =>
      selectedTurnoverIds.includes(t.eventId) &&
      !existingDatesForSelectedProp.has(t.checkoutDate)
  ).length;

  const selectedSyncSummary = useMemo(() => {
    const chosen = candidateJobs.filter((j) => selectedPushIds.includes(j.id));
    let newCount = 0;
    let updateCount = 0;
    for (const j of chosen) {
      if (syncedMap[j.id]?.calendarId === selectedCalendar.id) {
        updateCount += 1;
      } else {
        newCount += 1;
      }
    }
    return { chosen, newCount, updateCount };
  }, [candidateJobs, selectedPushIds, syncedMap, selectedCalendar.id]);

  const handleDownloadIcs = () => {
    if (candidateJobs.length === 0) return;
    downloadScheduleIcs(
      candidateJobs,
      isCleaner ? 'cleaner' : 'host',
      isStr
        ? 'linx-turnover-schedule.ics'
        : isCleaner
          ? 'linx-cleaner-shifts.ics'
          : 'linx-home-cleaning-schedule.ics'
    );
    setNotice(
      `Downloaded ${candidateJobs.length} scheduled ${
        candidateJobs.length === 1 ? 'clean' : 'cleans'
      } (.ics) for easy calendar import or sharing.`
    );
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Google Calendar Sync & Share"
      className="fixed inset-0 z-50 linx-scrim flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !mutating) onClose();
      }}
    >
      <div className="glass-modal rounded-3xl w-full max-w-4xl max-h-[92vh] overflow-hidden flex flex-col relative">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-line-soft flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-accent-soft border border-accent-line text-accent flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-ink">
                {isCleaner
                  ? 'Google Calendar · Sync & Share Shifts'
                  : isStr
                    ? 'Google Calendar · Turnovers & Sharing'
                    : 'Google Calendar · Sync & Share Schedule'}
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                {isCleaner
                  ? 'Push hired cleanings to Google Calendar, keep times updated, and spot schedule overlaps.'
                  : isStr
                    ? 'Sync & share your turnover schedule across calendars, or import guest checkouts from a linked calendar.'
                    : 'Keep your home cleaning schedule synced, up to date, and shareable with family or your cleaner.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={mutating}
            onClick={onClose}
            aria-label="Close Google Calendar modal"
            className="p-2 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {(calendarAuthError || errorMsg) && (
            <div className="bg-danger-soft border border-danger-line rounded-2xl px-4 py-3 text-xs font-medium text-danger">
              {errorMsg || calendarAuthError}
            </div>
          )}

          {notice && (
            <div className="bg-success-soft border border-success-line rounded-2xl px-4 py-3 text-xs font-medium text-success flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {!calendarAccessToken ? (
            /* Disconnected State */
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-4 space-y-1.5">
                  <p className="text-xs font-bold text-ink">
                    1. Sync &amp; update schedule
                  </p>
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    {isCleaner
                      ? 'Send hired jobs straight to Google Calendar with town, time window, and net payout.'
                      : 'Add your cleaning schedule to a personal or dedicated Linx calendar and re-sync anytime dates or cleaners change.'}
                  </p>
                </div>
                <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-4 space-y-1.5">
                  <p className="text-xs font-bold text-ink">
                    2. Share cleanly, stay private
                  </p>
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    Invite household members, co-hosts, or cleaners via read-only calendar sharing. Street addresses and door codes stay locked inside Linx.
                  </p>
                </div>
                <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-4 space-y-1.5">
                  <p className="text-xs font-bold text-ink">
                    {isStr ? '3. Optional checkout import' : '3. Personal conflict check'}
                  </p>
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    {isStr
                      ? 'Short-term rental hosts can also scan a linked Google Calendar for guest checkouts—or use Airbnb/VRBO .ics sync separately.'
                      : 'View personal events side by side with upcoming home cleans so family plans never overlap.'}
                  </p>
                </div>
              </div>

              <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-ink">Connect your Google Calendar</p>
                  <p className="text-xs text-ink-muted max-w-md">
                    Authorize Google Calendar for this session to sync, share, and update your Linx schedule.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {candidateJobs.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadIcs}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-ink bg-surface-solid border border-line-strong rounded-full hover:bg-surface-muted cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                      <span>Download .ics ({candidateJobs.length})</span>
                    </button>
                  )}
                  <GoogleSignInButton
                    label={connectingCalendar ? 'Connecting...' : 'Sign in with Google'}
                    disabled={connectingCalendar}
                    onClick={() => void onConnectCalendar()}
                  />
                </div>
              </div>

              {!isCleaner && isStr && onOpenAirbnbIcalModal && (
                <div className="border-t border-line-soft pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
                  <span>
                    Setting up an Airbnb or VRBO `.ics` booking link? Keep property feeds in the dedicated iCal tool.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAirbnbIcalModal();
                    }}
                    className="font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Open Airbnb &amp; VRBO iCal Sync →
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* Connected State */
            <div className="space-y-5">
              {/* Calendar Selector & Actions Strip */}
              <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success">
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Connected
                  </span>
                  <select
                    aria-label="Selected Google Calendar"
                    disabled={loadingCalendars}
                    value={selectedCalendarId}
                    onChange={(e) => void handleChangeCalendar(e.target.value)}
                    className="px-3 py-1.5 text-xs font-medium bg-surface-solid border border-line-strong rounded-xl text-ink max-w-[260px]"
                  >
                    {calendars.length === 0 ? (
                      <option value="primary">Primary Calendar</option>
                    ) : (
                      calendars.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.summary}
                          {c.primary ? ' (Primary)' : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={loadingCalendars || mutating}
                    onClick={() =>
                      setPendingMutation({
                        type: 'create_calendar',
                        summary: defaultDedicatedCalName,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-ink bg-surface-solid border border-line-strong rounded-full hover:bg-surface-muted cursor-pointer whitespace-nowrap"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                    <span>New Dedicated Calendar</span>
                  </button>
                  <button
                    type="button"
                    disabled={loadingCalendars || loadingEvents}
                    onClick={() =>
                      void refreshCalendarData(calendarAccessToken, selectedCalendarId)
                    }
                    aria-label="Refresh Google Calendar"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink bg-surface-solid border border-line rounded-full cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${loadingEvents ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={onDisconnectCalendar}
                    title="Disconnect Google Calendar token"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:text-danger rounded-full hover:bg-surface-solid cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Disconnect</span>
                  </button>
                </div>
              </div>

              {/* Mode Tabs */}
              <div
                role="tablist"
                aria-label="Google Calendar mode"
                className="grid grid-cols-2 gap-1 p-1 bg-surface-muted/80 backdrop-blur-sm border border-line-soft rounded-xl"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'push'}
                  onClick={() => setTab('push')}
                  className={`py-2 px-3 text-xs font-semibold rounded-xl transition-all cursor-pointer ${
                    tab === 'push'
                      ? 'bg-surface-solid text-ink shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {isCleaner
                    ? `Sync & Share Shifts (${candidateJobs.length})`
                    : `Sync & Share Schedule (${candidateJobs.length})`}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'events'}
                  onClick={() => setTab('events')}
                  className={`py-2 px-3 text-xs font-semibold rounded-xl transition-all cursor-pointer ${
                    tab === 'events'
                      ? 'bg-surface-solid text-ink shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {!isCleaner && isStr
                    ? `Import Booking Checkouts (${detectedTurnovers.length})`
                    : `Personal Conflicts (${events.length})`}
                </button>
              </div>

              {/* TAB 1: SYNC & SHARE CLEANING SCHEDULE (ALL ROLES) */}
              {tab === 'push' && (
                <div className="space-y-4">
                  {/* Privacy & Nationwide Legal Safeguard */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-subtle/70 border border-line rounded-2xl px-4 py-2.5 text-xs text-ink-secondary">
                    <span className="inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-success shrink-0" aria-hidden="true" />
                      <span>
                        Privacy lock: Street addresses and door/keypad codes stay locked inside Linx and never appear in calendar invites.
                      </span>
                    </span>
                    {candidateJobs.length > 0 && (
                      <button
                        type="button"
                        onClick={handleDownloadIcs}
                        className="inline-flex items-center gap-1 font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3 h-3" aria-hidden="true" />
                        <span>Download .ics</span>
                      </button>
                    )}
                  </div>

                  {candidateJobs.length === 0 ? (
                    <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-8 text-center space-y-2">
                      <p className="text-sm font-semibold text-ink">
                        {isCleaner
                          ? 'No upcoming hired shifts yet'
                          : isStr
                            ? 'No upcoming turnovers scheduled yet'
                            : 'No upcoming home cleans scheduled yet'}
                      </p>
                      <p className="text-xs text-ink-muted max-w-md mx-auto">
                        {isCleaner
                          ? 'Once a host hires you for a job, it appears here so you can sync and share it with Google Calendar.'
                          : isStr
                            ? 'Post a turnover or import bookings first, then push & share the cleaning schedule here.'
                            : 'Book a home clean first, then sync it to Google Calendar or share the schedule here.'}
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="bg-surface-subtle/40 border border-line rounded-2xl divide-y divide-line-soft max-h-[270px] overflow-y-auto">
                        {candidateJobs.map((job) => {
                          const synced = syncedMap[job.id];
                          const isUpdated = Boolean(
                            synced?.lastSignature &&
                              synced.lastSignature !== buildJobCalendarSignature(job)
                          );
                          const checked = selectedPushIds.includes(job.id);
                          const price = job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice;
                          return (
                            <div
                              key={job.id}
                              className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-subtle transition-colors"
                            >
                              <label className="flex items-start gap-3 cursor-pointer min-w-0 flex-1">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePushJob(job.id)}
                                  className="mt-1 accent-accent rounded"
                                />
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
                                    <span className="font-mono tabular-nums font-semibold text-ink">
                                      {formatReadableDate(job.scheduledDate)} · {job.timeWindow}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>{JOB_STATUS_LABELS[job.status]}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">${price}</span>
                                    {job.assignedCleanerName && !isCleaner && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="text-ink-secondary">
                                          {job.assignedCleanerName}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                  <p className="text-sm font-semibold text-ink truncate">
                                    {job.propertyName}{' '}
                                    <span className="font-normal text-xs text-ink-muted">
                                      ({job.town} · {CLEAN_TYPE_LABELS[job.cleanType]})
                                    </span>
                                  </p>
                                </div>
                              </label>

                              {synced && (
                                <div className="flex items-center gap-2 shrink-0 pl-6 sm:pl-0">
                                  {isUpdated ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-warning">
                                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                                      Schedule changed · Re-sync
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                                      <Check className="w-3 h-3" aria-hidden="true" />
                                      Synced
                                    </span>
                                  )}
                                  {synced.htmlLink && (
                                    <a
                                      href={synced.htmlLink}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Open in Google Calendar"
                                      className="p-1.5 text-ink-muted hover:text-accent rounded-xl hover:bg-surface-muted"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    disabled={mutating}
                                    onClick={() =>
                                      setPendingMutation({
                                        type: 'delete_event',
                                        job,
                                        calendarId: synced.calendarId,
                                        calendarName: synced.calendarSummary,
                                        eventId: synced.eventId,
                                      })
                                    }
                                    title="Remove event from Google Calendar"
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-ink-muted hover:text-danger rounded-xl hover:bg-danger-soft cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                                    <span>Remove</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Optional Invitees + Sync Button */}
                      <div className="bg-surface-subtle/75 border border-line rounded-2xl p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <label
                              htmlFor="gcal-event-invitees"
                              className="block text-xs font-semibold text-ink-secondary mb-1"
                            >
                              Optional: Share these selected cleanings via email invite
                            </label>
                            <input
                              id="gcal-event-invitees"
                              type="text"
                              value={inviteEmailsInput}
                              onChange={(e) => setInviteEmailsInput(e.target.value)}
                              placeholder="partner@email.com, cleaner@email.com"
                              className="w-full px-3 py-2 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink"
                            />
                          </div>

                          <button
                            type="button"
                            disabled={selectedSyncSummary.chosen.length === 0 || mutating}
                            onClick={() => {
                              if (selectedSyncSummary.chosen.length === 0) return;
                              setPendingMutation({
                                type: 'push_jobs',
                                calendarId: selectedCalendar.id,
                                calendarName: selectedCalendar.summary,
                                jobs: selectedSyncSummary.chosen,
                                attendeeEmails: parsedInviteEmails,
                              });
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-50 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <CalendarPlus className="w-4 h-4" aria-hidden="true" />
                            <span>
                              {selectedSyncSummary.updateCount > 0 && selectedSyncSummary.newCount > 0
                                ? `Sync ${selectedSyncSummary.chosen.length} Cleanings`
                                : selectedSyncSummary.updateCount > 0
                                  ? `Update ${selectedSyncSummary.updateCount} Synced`
                                  : `Add ${selectedSyncSummary.newCount} ${
                                      selectedSyncSummary.newCount === 1 ? 'Cleaning' : 'Cleanings'
                                    } to Calendar`}
                            </span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                          <span>
                            Target calendar:{' '}
                            <strong className="text-ink">{selectedCalendar.summary}</strong>
                          </span>
                          {parsedInviteEmails.length > 0 && (
                            <span className="text-accent font-medium">
                              Inviting {parsedInviteEmails.length}{' '}
                              {parsedInviteEmails.length === 1 ? 'person' : 'people'} (no address/codes)
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Dedicated Calendar Read-Only Sharing */}
                      <div className="bg-surface-subtle/75 border border-line rounded-2xl p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <Share2 className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                            <p className="text-xs font-bold text-ink">
                              Share full Linx calendar (read-only)
                            </p>
                          </div>
                          {isSelectedCalendarPrimary && (
                            <button
                              type="button"
                              disabled={loadingCalendars || mutating}
                              onClick={() =>
                                setPendingMutation({
                                  type: 'create_calendar',
                                  summary: defaultDedicatedCalName,
                                })
                              }
                              className="text-xs font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
                            >
                              Create &ldquo;{defaultDedicatedCalName}&rdquo; first →
                            </button>
                          )}
                        </div>

                        {isSelectedCalendarPrimary ? (
                          <p className="text-xs text-ink-muted">
                            Your Primary personal calendar is never shared directly. Create or select a dedicated Linx calendar above to grant view-only access to family, co-hosts, or your cleaner.
                          </p>
                        ) : (
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                            <input
                              type="email"
                              aria-label="Recipient email for read-only calendar share"
                              value={shareCalendarEmail}
                              onChange={(e) => setShareCalendarEmail(e.target.value)}
                              placeholder="Share read-only access with email..."
                              className="flex-1 min-w-0 px-3 py-2 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink"
                            />
                            <button
                              type="button"
                              disabled={!EMAIL_RE.test(shareCalendarEmail.trim()) || mutating}
                              onClick={() =>
                                setPendingMutation({
                                  type: 'share_calendar',
                                  calendarId: selectedCalendar.id,
                                  calendarName: selectedCalendar.summary,
                                  recipientEmail: shareCalendarEmail.trim().toLowerCase(),
                                })
                              }
                              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-ink bg-surface-solid border border-line-strong rounded-full hover:bg-surface-muted disabled:opacity-50 cursor-pointer whitespace-nowrap"
                            >
                              <Share2 className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                              <span>Share Read-Only</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 2: STR BOOKING IMPORT OR HOMEOWNER/CLEANER PERSONAL CONFLICTS */}
              {tab === 'events' && (
                <div className="space-y-4">
                  {!isCleaner && isStr ? (
                    /* SHORT-TERM RENTAL ONLY: IMPORT BOOKING CHECKOUTS */
                    <>
                      <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-4 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="text-xs font-bold text-ink flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                              Rental Checkout Import Rules
                            </p>
                            <p className="text-xs text-ink-muted">
                              Pull guest checkouts from &ldquo;{selectedCalendar.summary}&rdquo; into a rental listing.
                            </p>
                          </div>

                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
                            <input
                              type="checkbox"
                              checked={autoSyncEnabled}
                              onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                              className="accent-accent rounded"
                            />
                            <span>Auto-sync when connected</span>
                          </label>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-ink-secondary mb-1">
                              Target rental
                            </label>
                            <select
                              value={importPropertyId}
                              onChange={(e) => setImportPropertyId(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink"
                            >
                              <option value="">Use Google event title &amp; city</option>
                              {strProperties.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.town})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-ink-secondary mb-1">
                              Event matching rule
                            </label>
                            <select
                              value={matchMode}
                              onChange={(e) =>
                                setMatchMode(e.target.value as GoogleCalendarMatchMode)
                              }
                              className="w-full px-3 py-1.5 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink"
                            >
                              <option value="bookings_only">
                                Guest stays &amp; turnovers (recommended)
                              </option>
                              <option value="all_events">All events on this calendar</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-ink-secondary mb-1">
                              Clean window
                            </label>
                            <select
                              value={
                                TIME_WINDOWS.includes(defaultTimeWindow)
                                  ? defaultTimeWindow
                                  : TIME_WINDOWS[0]
                              }
                              onChange={(e) => setDefaultTimeWindow(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink"
                            >
                              {TIME_WINDOWS.map((win) => (
                                <option key={win} value={win}>
                                  {win}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          {!importPropertyId && (
                            <div>
                              <label htmlFor="gcal-import-town" className="block text-xs font-semibold text-ink-secondary mb-1">
                                City
                              </label>
                              <TownInput
                                id="gcal-import-town"
                                value={importTown}
                                onChange={setImportTown}
                                extraLocations={strProperties.map((p) => p.town)}
                                placeholder="Saco, ME"
                                inputClassName="w-full px-3 py-1.5 text-base sm:text-xs bg-surface-solid border border-line-strong rounded-xl text-ink placeholder:text-ink-muted"
                              />
                            </div>
                          )}
                          <div>
                            <label className="block text-xs font-semibold text-ink-secondary mb-1">
                              Standard pay ($)
                            </label>
                            <input
                              type="number"
                              min={30}
                              max={5000}
                              value={importPrice}
                              onChange={(e) => setImportPrice(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-ink-secondary mb-1">
                              Same-day bonus (+$)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={500}
                              value={sameDayBonus}
                              onChange={(e) => setSameDayBonus(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                            />
                          </div>
                          <div className={importPropertyId ? 'col-span-2' : 'col-span-1'}>
                            <label className="block text-xs font-semibold text-ink-secondary mb-1">
                              Auto-invite cleaner
                            </label>
                            <select
                              value={preferredCleanerId}
                              onChange={(e) => setPreferredCleanerId(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink"
                            >
                              <option value="">Open board (all cleaners)</option>
                              {cleaners.map((c) => (
                                <option key={c.uid} value={c.uid}>
                                  {c.displayName} ({c.homeTown})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
                            <input
                              type="checkbox"
                              checked={allowBids}
                              onChange={(e) => setAllowBids(e.target.checked)}
                              className="accent-accent rounded"
                            />
                            <span>Allow cleaner quotes on synced turnovers</span>
                          </label>

                          {importPropertyId && onSaveSyncRule && (
                            <div className="flex items-center gap-2">
                              {existingRuleForProp && onRemoveSyncRule && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onRemoveSyncRule(importPropertyId);
                                    setNotice('Removed auto-sync rule for this rental.');
                                  }}
                                  className="px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-danger cursor-pointer"
                                >
                                  Clear rule
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={handleSaveRuleOnly}
                                className="px-3.5 py-1.5 text-xs font-semibold text-ink bg-surface-solid border border-line-strong rounded-full hover:bg-surface-muted cursor-pointer whitespace-nowrap"
                              >
                                {existingRuleForProp ? 'Update Rule' : 'Save Rule'}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {loadingEvents ? (
                        <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-8 text-center text-xs text-ink-muted">
                          Scanning "{selectedCalendar.summary}" for upcoming guest checkouts...
                        </div>
                      ) : detectedTurnovers.length === 0 ? (
                        <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-8 text-center space-y-2">
                          <p className="text-sm font-semibold text-ink">
                            No matching booking checkouts found in "{selectedCalendar.summary}"
                          </p>
                          <p className="text-xs text-ink-muted max-w-md mx-auto">
                            {matchMode === 'bookings_only'
                              ? 'Switch Event matching rule to "All events" or connect your Airbnb/VRBO .ics link directly.'
                              : 'No upcoming events were found in the next 45 days on this calendar.'}
                          </p>
                          {onOpenAirbnbIcalModal && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenAirbnbIcalModal();
                              }}
                              className="mt-1 inline-flex items-center text-xs font-semibold text-accent hover:underline cursor-pointer"
                            >
                              Use Airbnb &amp; VRBO .ics Sync instead →
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          <div className="bg-surface-subtle/40 border border-line rounded-2xl divide-y divide-line-soft max-h-[260px] overflow-y-auto">
                            {detectedTurnovers.map((t) => {
                              const duplicateHostJob = existingDatesForSelectedProp.has(
                                t.checkoutDate
                              );
                              const checked =
                                selectedTurnoverIds.includes(t.eventId) && !duplicateHostJob;
                              const basePay = Number(importPrice) || 200;
                              const effectivePay = t.sameDayFlip
                                ? basePay + (Number(sameDayBonus) || 0)
                                : basePay;

                              return (
                                <label
                                  key={t.eventId}
                                  className={`p-3.5 flex items-start justify-between gap-3 transition-colors ${
                                    duplicateHostJob
                                      ? 'opacity-65 bg-surface-subtle cursor-default'
                                      : 'hover:bg-surface-subtle cursor-pointer'
                                  }`}
                                >
                                  <div className="flex items-start gap-3 min-w-0 flex-1">
                                    <input
                                      type="checkbox"
                                      disabled={duplicateHostJob}
                                      checked={checked}
                                      onChange={() => toggleTurnoverEvent(t.eventId)}
                                      className="mt-1 accent-accent rounded disabled:opacity-40"
                                    />
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
                                        <span className="font-mono tabular-nums font-semibold text-ink">
                                          {formatReadableDate(t.checkoutDate)} · {t.timeWindow}
                                        </span>
                                        {t.sameDayFlip && !duplicateHostJob && (
                                          <span className="text-warning font-semibold">
                                            · Same-day turnover
                                          </span>
                                        )}
                                        {duplicateHostJob && (
                                          <span className="inline-flex items-center gap-1 text-success font-semibold">
                                            · <Check className="w-3 h-3" aria-hidden="true" /> Already
                                            scheduled
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-sm font-semibold text-ink truncate">
                                        {t.summary}
                                      </p>
                                      <p className="text-xs text-ink-muted">{t.note}</p>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="font-mono tabular-nums text-xs font-bold text-ink">
                                      ${effectivePay}
                                    </span>
                                    {t.htmlLink && (
                                      <a
                                        href={t.htmlLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        className="p-1.5 text-ink-muted hover:text-accent rounded-xl hover:bg-surface-muted"
                                        title="Open in Google Calendar"
                                      >
                                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                      </a>
                                    )}
                                  </div>
                                </label>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <span className="text-xs text-ink-muted">
                              {existingRuleForProp?.lastSyncedAt
                                ? `Last synced ${existingRuleForProp.lastSyncedAt} · Duplicates skipped automatically.`
                                : 'Already-scheduled dates are locked automatically.'}
                            </span>
                            <button
                              type="button"
                              disabled={importableTurnoversCount === 0 || mutating}
                              onClick={() => void handleImportDetectedTurnovers()}
                              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-50 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                            >
                              <Calendar className="w-4 h-4" aria-hidden="true" />
                              <span>
                                {mutating
                                  ? 'Syncing...'
                                  : `Import ${importableTurnoversCount} ${
                                      importableTurnoversCount === 1 ? 'Turnover' : 'Turnovers'
                                    }`}
                              </span>
                            </button>
                          </div>
                        </>
                      )}
                    </>
                  ) : loadingEvents ? (
                    <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-8 text-center text-xs text-ink-muted">
                      Checking "{selectedCalendar.summary}" for upcoming personal events...
                    </div>
                  ) : events.length === 0 ? (
                    <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-8 text-center space-y-1.5">
                      <p className="text-sm font-semibold text-ink">
                        No upcoming events in the next 45 days
                      </p>
                      <p className="text-xs text-ink-muted">
                        Your calendar &ldquo;{selectedCalendar.summary}&rdquo; is clear—no overlaps with scheduled Linx cleans.
                      </p>
                    </div>
                  ) : (
                    /* HOMEOWNER & CLEANER: PERSONAL CONFLICT RADAR (READ-ONLY) */
                    <div className="space-y-3">
                      <p className="text-xs text-ink-muted">
                        Comparing events on <strong className="text-ink">{selectedCalendar.summary}</strong> against your scheduled Linx {isCleaner ? 'shifts' : 'home cleans'} over the next 45 days.
                      </p>
                      <div className="bg-surface-subtle/40 border border-line rounded-2xl divide-y divide-line-soft max-h-[320px] overflow-y-auto">
                        {events.map((ev) => {
                          const targetDate = ev.isAllDay ? ev.endDate : ev.startDate;
                          const conflicts = jobsByDate[targetDate] || [];
                          const cleanerDayOff =
                            isCleaner &&
                            cleanerAvailability &&
                            cleanerAvailability[getDayKeyFromDate(targetDate)]?.toLowerCase() ===
                              'off';
                          return (
                            <div
                              key={ev.id}
                              className="p-3.5 flex items-start justify-between gap-3 hover:bg-surface-subtle transition-colors"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <p className="font-mono tabular-nums text-xs font-semibold text-ink">
                                  {formatReadableDate(targetDate)} · {ev.startTimeLabel}
                                </p>
                                <p className="text-sm font-semibold text-ink truncate">
                                  {ev.summary}
                                </p>
                                {conflicts.length > 0 && (
                                  <p className="inline-flex items-center gap-1 text-xs font-semibold text-warning">
                                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                    Same day as Linx clean: {conflicts[0].propertyName} ({conflicts[0].timeWindow})
                                  </p>
                                )}
                                {cleanerDayOff && (
                                  <p className="text-xs text-ink-muted">
                                    Note: You marked this weekday Off in Linx hours.
                                  </p>
                                )}
                              </div>
                              {ev.htmlLink && (
                                <a
                                  href={ev.htmlLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 text-ink-muted hover:text-accent rounded-xl hover:bg-surface-muted shrink-0"
                                  title="Open event in Google Calendar"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                </a>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Explicit User Confirmation Overlay for Any Mutating / Destructive Google Calendar Action */}
        {pendingMutation && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="Confirm Google Calendar change"
            className="absolute inset-0 z-10 linx-scrim flex items-center justify-center p-5"
          >
            <div className="glass-modal rounded-3xl w-full max-w-md p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    pendingMutation.type === 'delete_event'
                      ? 'bg-danger-soft text-danger'
                      : 'bg-accent-soft text-accent'
                  }`}
                >
                  {pendingMutation.type === 'delete_event' ? (
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  ) : pendingMutation.type === 'share_calendar' ? (
                    <Share2 className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <CalendarPlus className="w-4 h-4" aria-hidden="true" />
                  )}
                </div>
                <div className="space-y-1">
                  <h3 className="font-display text-base font-bold text-ink">
                    {pendingMutation.type === 'delete_event'
                      ? 'Remove event from Google Calendar?'
                      : pendingMutation.type === 'create_calendar'
                        ? 'Create a dedicated Linx calendar?'
                        : pendingMutation.type === 'share_calendar'
                          ? 'Share read-only calendar?'
                          : `Sync ${pendingMutation.jobs.length} ${
                              pendingMutation.jobs.length === 1 ? 'event' : 'events'
                            } to Google Calendar?`}
                  </h3>
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    {pendingMutation.type === 'delete_event' ? (
                      <>
                        This will delete the Google Calendar event for{' '}
                        <strong className="text-ink">{pendingMutation.job.propertyName}</strong> (
                        {formatReadableDate(pendingMutation.job.scheduledDate)}) from{' '}
                        <strong className="text-ink">{pendingMutation.calendarName}</strong>. Your
                        Linx job itself stays untouched.
                      </>
                    ) : pendingMutation.type === 'create_calendar' ? (
                      <>
                        Creates a dedicated secondary calendar named{' '}
                        <strong className="text-ink">"{pendingMutation.summary}"</strong> so you can
                        sync and share cleanings separately from your personal calendar.
                      </>
                    ) : pendingMutation.type === 'share_calendar' ? (
                      <>
                        Grants <strong className="text-ink">read-only</strong> viewing access for{' '}
                        <strong className="text-ink">"{pendingMutation.calendarName}"</strong> to{' '}
                        <strong className="text-ink">{pendingMutation.recipientEmail}</strong>. They
                        will not see street addresses or door codes (those remain locked in Linx).
                      </>
                    ) : (
                      <>
                        Syncs {pendingMutation.jobs.length}{' '}
                        {pendingMutation.jobs.length === 1 ? 'event' : 'events'} on{' '}
                        <strong className="text-ink">"{pendingMutation.calendarName}"</strong>
                        {pendingMutation.attendeeEmails.length > 0
                          ? ` and sends calendar invites to ${pendingMutation.attendeeEmails.join(', ')}`
                          : ''}
                        . Street addresses &amp; door codes stay locked inside Linx.
                      </>
                    )}
                  </p>
                </div>
              </div>

              {pendingMutation.type === 'push_jobs' && (
                <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-3 max-h-36 overflow-y-auto divide-y divide-line-soft text-xs">
                  {pendingMutation.jobs.map((j) => (
                    <div key={j.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="font-medium text-ink truncate">{j.propertyName}</span>
                      <span className="font-mono tabular-nums text-ink-muted shrink-0">
                        {formatReadableDate(j.scheduledDate)} · {j.timeWindow}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={mutating}
                  onClick={() => setPendingMutation(null)}
                  className="px-4 py-2 text-xs font-semibold text-ink-secondary hover:text-ink bg-surface-solid border border-line rounded-full cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={mutating}
                  onClick={() => void executeConfirmedMutation()}
                  className={`px-5 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                    pendingMutation.type === 'delete_event'
                      ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                      : 'bg-cta hover:bg-cta-hover text-cta-ink'
                  }`}
                >
                  {mutating
                    ? 'Updating...'
                    : pendingMutation.type === 'delete_event'
                      ? 'Confirm & Remove'
                      : pendingMutation.type === 'create_calendar'
                        ? 'Confirm & Create'
                        : pendingMutation.type === 'share_calendar'
                          ? 'Confirm & Share'
                          : 'Confirm & Sync'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
