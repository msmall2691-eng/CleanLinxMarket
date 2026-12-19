import { useMemo } from 'react';
import {
  Calculator,
  Calendar,
  Clock,
  MessageSquare,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  type CleanerInsuranceStatus,
  DAY_LABELS,
  FIELD_LIMITS,
  type DayKey,
  type HostType,
  type Job,
  type WeeklyAvailability,
} from '../types/linx';
import { getDayKeyFromDate, todayIsoDate } from '../lib/ical';

interface HostCockpitBentoProps {
  hostType: HostType;
  activeCount: number;
  sameDayCount: number;
  readyToPayCount: number;
  syncedIcalCount: number;
  paidCount: number;
  savedCleanerName: string;
  jobs: Job[];
  selectedDateFilter: string | null;
  googleCalendarConnected?: boolean;
  googleAutoSyncCount?: number;
  syncingGoogleNow?: boolean;
  calendarLastSyncedAt?: string | null;
  calendarSyncError?: string | null;
  unreadMessagesCount?: number;
  unreadSmsCount?: number;
  onSelectDateFilter: (isoDate: string | null) => void;
  onPrimaryAction: () => void;
  onOpenProperties: () => void;
  onOpenIcalSync?: () => void;
  onOpenGoogleCalendar?: () => void;
  onSyncGoogleNow?: () => void;
  onOpenAutoSchedule?: () => void;
  onOpenQuoteCalculator?: () => void;
  onOpenMessagingDrawer?: () => void;
  onOpenSmsInbox?: () => void;
}

interface CleanerCockpitBentoProps {
  netYtd: number;
  matchingOpenCount: number;
  activeHiredCount: number;
  hoursStale: boolean;
  availability?: WeeklyAvailability;
  openJobs: Job[];
  selectedWeekdayFilter: DayKey | null;
  googleCalendarConnected?: boolean;
  unreadMessagesCount?: number;
  unreadSmsCount?: number;
  onSelectWeekdayFilter: (day: DayKey | null) => void;
  onOpenMyJobs: () => void;
  onOpenProfile: () => void;
  onOpenGoogleCalendar?: () => void;
  onOpenMessagingDrawer?: () => void;
  onOpenSmsInbox?: () => void;
  onOpenLedger: () => void;
  insuranceStatus?: CleanerInsuranceStatus;
  onOpenInsurance?: () => void;
}

function getNextSevenDays(): { iso: string; dayShort: string; dayNum: string; isToday: boolean }[] {
  const days = [];
  for (let i = 0; i < 7; i++) {
    const iso = todayIsoDate(i);
    const d = new Date(iso + 'T12:00:00');
    days.push({
      iso,
      dayShort: d.toLocaleDateString('en-US', { weekday: 'short' }),
      dayNum: String(d.getDate()),
      isToday: i === 0,
    });
  }
  return days;
}

export function HostCockpitBento({
  hostType,
  activeCount,
  sameDayCount,
  readyToPayCount,
  syncedIcalCount,
  paidCount,
  savedCleanerName,
  jobs,
  selectedDateFilter,
  googleCalendarConnected = false,
  googleAutoSyncCount = 0,
  syncingGoogleNow = false,
  calendarLastSyncedAt = null,
  calendarSyncError = null,
  unreadMessagesCount = 0,
  unreadSmsCount = 0,
  onSelectDateFilter,
  onPrimaryAction,
  onOpenProperties,
  onOpenIcalSync,
  onOpenGoogleCalendar,
  onSyncGoogleNow,
  onOpenAutoSchedule,
  onOpenQuoteCalculator,
  onOpenMessagingDrawer,
  onOpenSmsInbox,
}: HostCockpitBentoProps) {
  const isStr = hostType === 'str_host';
  const hasCalendarSync = syncedIcalCount > 0 || googleCalendarConnected || googleAutoSyncCount > 0;
  const nextDays = useMemo(() => getNextSevenDays(), []);

  const dayCounts = useMemo(() => {
    const map: Record<string, { total: number; hasSameDay: boolean }> = {};
    for (const j of jobs) {
      if (j.status === 'cancelled') continue;
      if (!map[j.scheduledDate]) {
        map[j.scheduledDate] = { total: 0, hasSameDay: false };
      }
      map[j.scheduledDate].total += 1;
      if (j.urgency === 'same_day' || j.urgency === 'rush') {
        map[j.scheduledDate].hasSameDay = true;
      }
    }
    return map;
  }, [jobs]);

  return (
    <section
      aria-label="Host Operations"
      className="linx-rise grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
    >
      {/* Left Focal Action Card */}
      <div className="lg:col-span-5 relative overflow-hidden glass-focal text-ink rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full blur-3xl"
          style={{ backgroundColor: 'var(--linx-focal-glow)' }}
        />

        <div className="relative space-y-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-ink-muted">
              Scheduled Cleans
            </span>
            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-ink-secondary">
              <span>{paidCount} paid</span>
              {readyToPayCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-warning font-semibold">
                    {readyToPayCount} ready to pay
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-baseline justify-between gap-4">
            <div className="flex items-baseline gap-2.5">
              <span className="linx-kpi font-semibold text-3xl leading-none">
                {activeCount}
              </span>
              <span className="font-sans text-sm font-normal text-ink-secondary">
                upcoming
              </span>
            </div>

            <button
              type="button"
              onClick={onPrimaryAction}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Post Clean</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
            {isStr ? (
              <>
                <span className="font-mono tabular-nums text-warning font-medium">
                  {sameDayCount} same-day
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-ink-secondary">
                  {syncedIcalCount} iCal synced
                </span>
              </>
            ) : (
              <span className="text-ink-secondary truncate">
                {savedCleanerName
                  ? `Saved: ${savedCleanerName}`
                  : `$0/mo · $${FIELD_LIMITS.residentialPerJobFee}/clean`}
              </span>
            )}
          </div>
        </div>

        {/* Direct Action Toolbar */}
        <div className="relative pt-3.5 border-t border-line flex flex-wrap items-center gap-2">
          {isStr && onOpenAutoSchedule && (
            <button
              type="button"
              onClick={onOpenAutoSchedule}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-accent bg-accent-soft hover:border-accent border border-accent-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>Auto-Schedule Turnover</span>
            </button>
          )}
          {onOpenIcalSync && (
            <button
              type="button"
              onClick={onOpenIcalSync}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-surface-solid/80 hover:bg-surface-solid border border-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>Airbnb &amp; iCal</span>
            </button>
          )}
          {!isStr && (
            <button
              type="button"
              onClick={onOpenProperties}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-surface-solid/80 hover:bg-surface-solid border border-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Properties &amp; Codes</span>
            </button>
          )}
          {onOpenQuoteCalculator && (
            <button
              type="button"
              onClick={onOpenQuoteCalculator}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-accent bg-accent-soft hover:border-accent border border-accent-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Quote Calculator</span>
            </button>
          )}
          {onOpenGoogleCalendar && (
            <button
              type="button"
              onClick={onOpenGoogleCalendar}
              title={
                isStr
                  ? 'Sync turnovers or share cleaning schedule with Google Calendar'
                  : 'Sync and share your home cleaning schedule with Google Calendar'
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-surface-solid/80 hover:bg-surface-solid border border-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <Calendar
                className={`w-3.5 h-3.5 ${
                  googleCalendarConnected ? 'text-success' : 'text-accent'
                }`}
                aria-hidden="true"
              />
              <span>
                {isStr && googleAutoSyncCount > 0
                  ? `Google Cal (${googleAutoSyncCount})`
                  : 'Google Cal'}
              </span>
            </button>
          )}
          {isStr && googleCalendarConnected && googleAutoSyncCount > 0 && onSyncGoogleNow && (
            <button
              type="button"
              disabled={syncingGoogleNow}
              onClick={onSyncGoogleNow}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-success bg-success-soft border border-success-line rounded-full disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`w-3 h-3 ${syncingGoogleNow ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{syncingGoogleNow ? 'Syncing' : 'Sync'}</span>
            </button>
          )}
          {onOpenSmsInbox && (
            <button
              type="button"
              onClick={onOpenSmsInbox}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-surface-solid/80 hover:bg-surface-solid border border-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>SMS</span>
              {unreadSmsCount > 0 && (
                <span className="font-mono tabular-nums text-warning font-bold">
                  {unreadSmsCount}
                </span>
              )}
            </button>
          )}
          {onOpenMessagingDrawer && (
            <button
              type="button"
              onClick={onOpenMessagingDrawer}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-surface-solid/80 hover:bg-surface-solid border border-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>Chat</span>
              {unreadMessagesCount > 0 && (
                <span className="font-mono tabular-nums text-warning font-bold">
                  {unreadMessagesCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Right 7-Day Interactive Filter */}
      <div className="lg:col-span-7 glass-panel rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-accent" aria-hidden="true" />
            <h2 className="font-display text-sm font-bold text-ink">
              Next 7 days
            </h2>
          </div>

          {selectedDateFilter && (
            <button
              type="button"
              onClick={() => onSelectDateFilter(null)}
              className="text-xs font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
            >
              Show all dates
            </button>
          )}
        </div>

        <div className="grid grid-cols-7 gap-1.5 sm:gap-2 flex-1">
          {nextDays.map((day) => {
            const info = dayCounts[day.iso];
            const active = selectedDateFilter === day.iso;
            const hasJobs = Boolean(info && info.total > 0);
            return (
              <button
                key={day.iso}
                type="button"
                onClick={() => onSelectDateFilter(active ? null : day.iso)}
                className={`rounded-2xl py-3 px-0.5 sm:px-1.5 min-w-0 flex flex-col items-center justify-between gap-2 border transition-all cursor-pointer ${
                  active
                    ? 'bg-cta border-cta text-cta-ink shadow-[0_0_20px_-4px_rgba(37,99,235,0.45)]'
                    : hasJobs
                      ? 'bg-accent-soft/75 border-accent-line hover:border-accent text-ink'
                      : 'bg-surface-subtle/70 border-line hover:border-line-strong text-ink-muted'
                }`}
              >
                <span
                  className={`text-xs font-medium tracking-tight sm:tracking-normal ${
                    active
                      ? 'opacity-80'
                      : day.isToday
                        ? 'text-accent font-semibold'
                        : 'text-ink-muted'
                  }`}
                >
                  {day.isToday ? 'Today' : day.dayShort}
                </span>
                <span className="linx-kpi text-lg font-semibold leading-none">
                  {day.dayNum}
                </span>
                <span
                  className={`font-mono tabular-nums text-xs font-semibold ${
                    active
                      ? 'text-cta-ink'
                      : info?.hasSameDay
                        ? 'text-warning'
                        : hasJobs
                          ? 'text-accent'
                          : 'text-ink-muted opacity-50'
                  }`}
                >
                  {hasJobs ? `${info.total}` : '—'}
                </span>
              </button>
            );
          })}
        </div>

        {/* Visible Calendar Synchronization Status Bar */}
        <div className="pt-3 border-t border-line-soft flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-secondary">
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full ${
                  calendarSyncError
                    ? 'bg-danger'
                    : syncingGoogleNow
                      ? 'bg-warning motion-safe:animate-pulse'
                      : hasCalendarSync
                        ? 'bg-success'
                        : 'bg-ink-muted/50'
                }`}
              />
              <span>
                {calendarSyncError
                  ? 'Calendar sync error'
                  : syncingGoogleNow
                    ? 'Syncing calendars...'
                    : hasCalendarSync
                      ? 'Calendar sync connected'
                      : 'Calendar sync not connected'}
              </span>
            </span>

            {calendarSyncError ? (
              <span className="text-danger font-medium">
                {calendarSyncError}
              </span>
            ) : hasCalendarSync ? (
              <>
                <span aria-hidden="true" className="text-ink-muted">·</span>
                <span className="font-mono tabular-nums text-xs text-ink-muted">
                  Last synced: <strong className="text-ink font-medium">{calendarLastSyncedAt || 'Today'}</strong>
                </span>
                <span aria-hidden="true" className="text-ink-muted">·</span>
                <span className="font-mono tabular-nums text-xs text-ink-muted">
                  Next sync: <strong className="text-ink font-medium">Auto (every 30m)</strong>
                </span>
              </>
            ) : (
              <span className="text-ink-muted">
                Connect Airbnb iCal or Google Calendar to auto-schedule turnovers.
              </span>
            )}
          </div>

          {(onOpenIcalSync || onOpenGoogleCalendar) && (
            <button
              type="button"
              onClick={() => (onOpenIcalSync ? onOpenIcalSync() : onOpenGoogleCalendar?.())}
              className="font-semibold text-accent hover:underline whitespace-nowrap cursor-pointer"
            >
              {hasCalendarSync ? 'Manage sync →' : 'Connect calendar →'}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function CleanerCockpitBento({
  netYtd,
  matchingOpenCount,
  activeHiredCount,
  hoursStale,
  availability,
  openJobs,
  selectedWeekdayFilter,
  googleCalendarConnected = false,
  unreadMessagesCount = 0,
  unreadSmsCount = 0,
  onSelectWeekdayFilter,
  onOpenMyJobs,
  onOpenProfile,
  onOpenGoogleCalendar,
  onOpenMessagingDrawer,
  onOpenSmsInbox,
  onOpenLedger,
  insuranceStatus = 'none',
  onOpenInsurance,
}: CleanerCockpitBentoProps) {
  const openCountByDay = useMemo(() => {
    const map: Record<DayKey, number> = {
      mon: 0,
      tue: 0,
      wed: 0,
      thu: 0,
      fri: 0,
      sat: 0,
      sun: 0,
    };
    for (const j of openJobs) {
      const key = getDayKeyFromDate(j.scheduledDate);
      map[key] += 1;
    }
    return map;
  }, [openJobs]);

  return (
    <section
      aria-label="Cleaner Operations"
      className="linx-rise grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
    >
      {/* Left Focal Action Card */}
      <div className="lg:col-span-5 relative overflow-hidden glass-focal text-ink rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full blur-3xl"
          style={{ backgroundColor: 'var(--linx-focal-glow)' }}
        />

        <div className="relative space-y-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-ink-muted">
              Net payouts YTD
            </span>
            <span className="font-mono tabular-nums text-xs text-ink-secondary">
              {matchingOpenCount} open · {activeHiredCount} hired · {FIELD_LIMITS.flatCleanerFeePct}% fee
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-4">
            <p className="linx-kpi font-semibold text-3xl leading-none">
              ${netYtd.toFixed(2)}
            </p>
            <button
              type="button"
              onClick={hoursStale ? onOpenProfile : onOpenMyJobs}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-cta text-cta-ink hover:bg-cta-hover rounded-full active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>
                {hoursStale ? 'Confirm Hours' : `My Jobs (${activeHiredCount})`}
              </span>
            </button>
          </div>
        </div>

        {/* Direct Action Toolbar */}
        <div className="relative pt-3.5 border-t border-line flex flex-wrap items-center gap-2">
          {onOpenGoogleCalendar && (
            <button
              type="button"
              onClick={onOpenGoogleCalendar}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-surface-solid/80 hover:bg-surface-solid border border-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <Calendar
                className={`w-3.5 h-3.5 ${
                  googleCalendarConnected ? 'text-success' : 'text-accent'
                }`}
                aria-hidden="true"
              />
              <span>Google Cal</span>
            </button>
          )}
          {onOpenSmsInbox && (
            <button
              type="button"
              onClick={onOpenSmsInbox}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-surface-solid/80 hover:bg-surface-solid border border-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>SMS</span>
              {unreadSmsCount > 0 && (
                <span className="font-mono tabular-nums text-warning font-bold">
                  {unreadSmsCount}
                </span>
              )}
            </button>
          )}
          {onOpenInsurance && (
            <button
              type="button"
              onClick={onOpenInsurance}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-surface-solid/80 hover:bg-surface-solid border border-line rounded-full transition-colors whitespace-nowrap cursor-pointer"
              title="Manage liability insurance & bonding badge"
            >
              <ShieldCheck
                className={`w-3.5 h-3.5 ${
                  insuranceStatus === 'verified'
                    ? 'text-success'
                    : insuranceStatus === 'pending'
                      ? 'text-warning'
                      : 'text-accent'
                }`}
                aria-hidden="true"
              />
              <span>
                {insuranceStatus === 'verified'
                  ? 'Insured & Bonded'
                  : insuranceStatus === 'pending'
                    ? 'COI Pending'
                    : 'Add Insurance'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Right Weekly Filter Grid */}
      <div className="lg:col-span-7 glass-panel rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-ink">
            This week
          </h2>

          <div className="flex items-center gap-3">
            {selectedWeekdayFilter && (
              <button
                type="button"
                onClick={() => onSelectWeekdayFilter(null)}
                className="text-xs font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
              >
                All days
              </button>
            )}
            <button
              type="button"
              onClick={onOpenProfile}
              className="text-xs font-semibold text-accent hover:underline transition-colors whitespace-nowrap cursor-pointer"
            >
              {hoursStale ? 'Check-in due →' : 'Edit hours →'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 sm:gap-2 flex-1">
          {DAY_LABELS.map(({ key, short }) => {
            const hoursStr = availability?.[key] || '08:00 – 16:00';
            const isOff = hoursStr.toLowerCase() === 'off';
            const count = openCountByDay[key];
            const active = selectedWeekdayFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSelectWeekdayFilter(active ? null : key)}
                className={`rounded-2xl py-3 px-0.5 sm:px-1.5 min-w-0 flex flex-col items-center justify-between gap-2 border transition-all cursor-pointer ${
                  active
                    ? 'bg-cta border-cta text-cta-ink shadow-[0_0_20px_-4px_rgba(37,99,235,0.45)]'
                    : isOff
                      ? 'bg-surface-subtle/65 border-line-soft text-ink-muted hover:border-line'
                      : 'bg-accent-soft/55 border-line hover:border-accent-line hover:bg-accent-soft text-ink'
                }`}
              >
                <span
                  className={`text-xs font-medium ${
                    active ? 'opacity-80' : 'text-ink-muted'
                  }`}
                >
                  {short}
                </span>
                <span className="linx-kpi text-lg font-semibold leading-none">
                  {count}
                </span>
                <span
                  className={`text-xs font-semibold ${
                    active
                      ? 'text-cta-ink'
                      : isOff
                        ? 'text-ink-muted'
                        : 'text-success'
                  }`}
                >
                  {isOff ? 'Off' : 'Open'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
