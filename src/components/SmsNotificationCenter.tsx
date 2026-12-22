import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, MessageSquare, Smartphone, X } from 'lucide-react';
import type { Job, UserNotificationPreferences } from '../types/linx';
import {
  formatSmsEventLabel,
  type SimulatedSmsNotification,
  type SmsPreferences,
  type SmsTriggerEvent,
} from '../lib/smsSimulation';
import {
  fetchNotificationPreferences,
  updateNotificationPreferences,
} from '../services/linxSaaS';
import { LinxMark } from './brand/LinxMark';

interface SmsSimulationToastProps {
  sms: SimulatedSmsNotification | null;
  onDismiss: () => void;
  onOpenJob: (jobId: string) => void;
  onOpenInbox: () => void;
}

export function SmsSimulationToast({
  sms,
  onDismiss,
  onOpenJob,
  onOpenInbox,
}: SmsSimulationToastProps) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!sms || paused) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, 9000);
    return () => window.clearTimeout(timer);
  }, [sms, paused, onDismiss]);

  return (
    <AnimatePresence>
      {sms && (
        <motion.aside
          key={sms.id}
          role="status"
          aria-live="polite"
          aria-label="Simulated homeowner SMS notification"
          initial={{ opacity: 0, y: 18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          className="fixed bottom-20 lg:bottom-5 right-5 z-50 w-[calc(100vw-2.5rem)] max-w-sm glass-focal text-ink rounded-2xl overflow-hidden"
        >
          {/* Phone Notification Header */}
          <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold tracking-wide text-ink truncate">
                  Messages · LINX Alerts
                </p>
                <p className="text-xs text-ink-muted truncate font-mono tabular-nums">
                  Simulated SMS to {sms.recipientPhone} · {sms.sentAtLabel}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss SMS preview"
              className="p-1.5 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Text Message Bubble */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
              <span>
                {formatSmsEventLabel(sms.event)} · {sms.town}
              </span>
              <span className="inline-flex items-center gap-1 text-success font-medium">
                <Check className="w-3 h-3" aria-hidden="true" />
                Delivered
              </span>
            </div>

            <div className="bg-surface-solid/80 border border-line rounded-xl px-3.5 py-2.5 text-xs text-ink leading-relaxed">
              {sms.body}
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  onOpenJob(sms.jobId);
                  onDismiss();
                }}
                className="text-xs font-semibold text-accent hover:text-accent-hover transition-colors cursor-pointer whitespace-nowrap"
              >
                Inspect job
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenInbox();
                  onDismiss();
                }}
                className="text-xs text-ink-muted hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
              >
                Open SMS log &amp; settings
              </button>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

interface SmsInboxModalProps {
  isSignedIn?: boolean;
  /** Show the local SMS preview tools. Off for real users, who only see live alert settings. */
  showSimulation?: boolean;
  /** Who is reading: cleaners get alerts about new requests and offers. */
  audience?: 'host' | 'cleaner';
  prefs: SmsPreferences;
  history: SimulatedSmsNotification[];
  sampleJob: Job | null;
  onUpdatePrefs: (next: SmsPreferences) => void;
  onSendPreviewSms: (event: SmsTriggerEvent) => void;
  onInspectJob: (jobId: string) => void;
  onClose: () => void;
}

export function SmsInboxModal({
  isSignedIn = false,
  showSimulation = true,
  audience = 'host',
  prefs,
  history,
  sampleJob,
  onUpdatePrefs,
  onSendPreviewSms,
  onInspectJob,
  onClose,
}: SmsInboxModalProps) {
  const [phoneInput, setPhoneInput] = useState(prefs.phoneNumber);
  const [savedNotice, setSavedNotice] = useState(false);

  // Live backend notification preferences (Twilio SMS + Resend Email)
  const [livePrefs, setLivePrefs] = useState<UserNotificationPreferences | null>(null);
  const [liveProviders, setLiveProviders] = useState<{
    smsConfigured: boolean;
    emailConfigured: boolean;
  } | null>(null);
  const [livePhone, setLivePhone] = useState('');
  const [liveSmsOptIn, setLiveSmsOptIn] = useState(false);
  const [liveEmailOptIn, setLiveEmailOptIn] = useState(true);
  const [savingLive, setSavingLive] = useState(false);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSignedIn) return;
    let active = true;
    fetchNotificationPreferences()
      .then((res) => {
        if (!active) return;
        setLivePrefs(res.preferences);
        setLiveProviders(res.readiness);
        setLivePhone(res.preferences.phoneE164 || '');
        setLiveSmsOptIn(Boolean(res.preferences.smsOptIn));
        setLiveEmailOptIn(res.preferences.emailEnabled !== false);
      })
      .catch(() => {
        // Keep preview controls usable even if backend is offline
      });
    return () => {
      active = false;
    };
  }, [isSignedIn]);

  const handleSaveLivePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLive(true);
    setLiveNotice(null);
    setLiveError(null);
    try {
      const res = await updateNotificationPreferences({
        phoneE164: livePhone.trim(),
        smsOptIn: liveSmsOptIn,
        emailEnabled: liveEmailOptIn,
        notifyOnTheWay: prefs.notifyOnTheWay,
        notifyArrived: prefs.notifyArrived,
        notifyCompleted: true,
        notifyBookingConfirmed: true,
      });
      setLivePrefs(res.preferences);
      setLiveProviders(res.readiness);
      setLivePhone(res.preferences.phoneE164 || '');
      setLiveNotice('Alert settings saved.');
    } catch (err) {
      setLiveError(
        err instanceof Error ? err.message : 'Unable to save live notification preferences.'
      );
    } finally {
      setSavingLive(false);
    }
  };

  const handleSavePhone = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = phoneInput.trim() || '(207) 555-0148';
    setPhoneInput(cleaned);
    onUpdatePrefs({ ...prefs, phoneNumber: cleaned });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={showSimulation ? 'Homeowner SMS notifications and simulation settings' : 'Text and email alerts'}
      className="fixed inset-0 z-50 linx-scrim flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-modal rounded-3xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-line-soft flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-ink">
              {showSimulation ? 'Homeowner SMS Alerts' : 'Text and email alerts'}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {showSimulation
                ? 'Automatic texts when your cleaner taps On My Way or Arrived'
                : audience === 'cleaner'
                  ? 'Get a text or email when a host books you, sends a request or offer, or a backup request reaches you'
                  : 'Get a text or email when your cleaner is on the way, arrives and finishes'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SMS alerts modal"
            className="p-2 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          {/* Live Account SMS & Email Delivery (Twilio + Resend) */}
          {isSignedIn && (
            <form
              onSubmit={handleSaveLivePrefs}
              className="bg-accent-soft/60 border border-accent-line rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-center gap-2.5">
                <LinxMark className="w-7 h-7 rounded-lg shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink">LINX text alerts</p>
                  <p className="text-xs text-ink-muted">
                    {audience === 'cleaner'
                      ? 'New jobs, booking requests, offers and backup requests'
                      : 'Cleaner booked, on the way, arrived and finished'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label
                    htmlFor="linx-sms-phone"
                    className="block text-xs font-medium text-ink-secondary mb-1"
                  >
                    Mobile phone number
                  </label>
                  <input
                    id="linx-sms-phone"
                    type="tel"
                    autoComplete="tel"
                    maxLength={24}
                    value={livePhone}
                    onChange={(e) => setLivePhone(e.target.value)}
                    placeholder="(207) 555-0148"
                    className="w-full px-3 py-2 text-sm tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingLive}
                  className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {savingLive ? 'Saving...' : 'Save alert settings'}
                </button>
              </div>

              <label className="flex items-start gap-2 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={liveSmsOptIn}
                  onChange={(e) => setLiveSmsOptIn(e.target.checked)}
                  className="accent-accent cursor-pointer mt-0.5"
                />
                <span>
                  <strong>Yes, text me LINX alerts at this number.</strong> I agree to receive
                  automated text messages from LINX about{' '}
                  {audience === 'cleaner'
                    ? 'new jobs near me, booking requests, offers and backup requests'
                    : 'my bookings: when a cleaner applies or books, is on the way, arrives and finishes'}
                  . Message frequency varies. Msg &amp; data rates may apply. Reply{' '}
                  <strong>STOP</strong> to opt out, <strong>HELP</strong> for help. Consent is not
                  a condition of booking or using LINX.{' '}
                  <a
                    href="/legal/sms.html"
                    target="_blank"
                    rel="noopener"
                    className="underline hover:text-accent"
                  >
                    SMS terms
                  </a>{' '}
                  ·{' '}
                  <a
                    href="/legal/privacy.html"
                    target="_blank"
                    rel="noopener"
                    className="underline hover:text-accent"
                  >
                    Privacy policy
                  </a>
                </span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={liveEmailOptIn}
                  onChange={(e) => setLiveEmailOptIn(e.target.checked)}
                  className="accent-accent cursor-pointer"
                />
                <span>Email me the same alerts</span>
              </label>

              {livePrefs?.smsOptedOutViaStop && (
                <p className="text-xs text-ink-muted">
                  You replied STOP, so texts are off. Tick the box and save to turn them back on.
                </p>
              )}
              {liveProviders && !liveProviders.smsConfigured && (
                <p className="text-xs text-ink-muted">Texts are not switched on for LINX yet.</p>
              )}

              {liveNotice && (
                <p className="text-xs font-medium text-success">
                  {liveNotice}
                </p>
              )}
              {liveError && (
                <p className="text-xs font-medium text-danger">
                  {liveError}
                </p>
              )}
            </form>
          )}

          {showSimulation && (
          <>
          {/* Homeowner SMS Preferences */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-ink">
                  Peace-of-mind arrival texts
                </p>
                <p className="text-xs text-ink-muted">
                  Simulated SMS delivery — triggers live whenever a cleaner updates day-of status
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={prefs.enabled}
                  onChange={(e) => onUpdatePrefs({ ...prefs, enabled: e.target.checked })}
                  className="accent-accent w-4 h-4 cursor-pointer"
                />
                <span>{prefs.enabled ? 'Enabled' : 'Paused'}</span>
              </label>
            </div>

            <form onSubmit={handleSavePhone} className="flex flex-wrap items-end gap-2.5">
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Homeowner mobile number (simulated recipient)
                </label>
                <input
                  type="tel"
                  maxLength={32}
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="(207) 555-0148"
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
              >
                {savedNotice ? 'Saved' : 'Save Number'}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-ink">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!prefs.enabled}
                  checked={prefs.notifyOnTheWay}
                  onChange={(e) =>
                    onUpdatePrefs({ ...prefs, notifyOnTheWay: e.target.checked })
                  }
                  className="accent-accent cursor-pointer disabled:opacity-50"
                />
                <span>Send when cleaner taps &ldquo;On My Way&rdquo;</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!prefs.enabled}
                  checked={prefs.notifyArrived}
                  onChange={(e) => onUpdatePrefs({ ...prefs, notifyArrived: e.target.checked })}
                  className="accent-accent cursor-pointer disabled:opacity-50"
                />
                <span>Send when cleaner taps &ldquo;Arrived&rdquo;</span>
              </label>
            </div>
          </div>

          {/* Interactive Test Triggers */}
          <div className="pt-4 border-t border-line-soft space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-ink">
                Test live SMS simulation
              </p>
              {sampleJob && (
                <span className="text-xs text-ink-muted truncate max-w-[260px]">
                  Using {sampleJob.propertyName} ({sampleJob.town})
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={!prefs.enabled}
                onClick={() => onSendPreviewSms('on_the_way')}
                className="px-3.5 py-2 text-xs font-semibold text-ink bg-surface-subtle border border-line-strong rounded-xl hover:border-accent hover:text-accent disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                Simulate &ldquo;On My Way&rdquo; SMS
              </button>
              <button
                type="button"
                disabled={!prefs.enabled}
                onClick={() => onSendPreviewSms('arrived')}
                className="px-3.5 py-2 text-xs font-semibold text-ink bg-surface-subtle border border-line-strong rounded-xl hover:border-accent hover:text-accent disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                Simulate &ldquo;Arrived&rdquo; SMS
              </button>
            </div>
          </div>

          {/* Simulated SMS Message Log */}
          <div className="pt-4 border-t border-line-soft space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-ink inline-flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                Recent Homeowner SMS Thread ({history.length})
              </p>
              <span className="text-xs font-mono tabular-nums text-ink-muted">
                To {prefs.phoneNumber}
              </span>
            </div>

            {history.length === 0 ? (
              <div className="bg-surface-subtle border border-line rounded-2xl p-5 text-center space-y-1">
                <p className="text-xs font-semibold text-ink">No SMS alerts sent yet</p>
                <p className="text-xs text-ink-muted">
                  Tap &ldquo;On My Way&rdquo; or &ldquo;Check In (Arrived)&rdquo; on a hired job, or
                  use a simulation button above.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="bg-surface-subtle/80 border border-line rounded-2xl p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-semibold text-ink">
                          {formatSmsEventLabel(item.event)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.propertyName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.town}</span>
                        {item.isPreviewTest && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Test preview</span>
                          </>
                        )}
                      </div>
                      <span className="font-mono tabular-nums">{item.sentAtLabel}</span>
                    </div>

                    <p className="text-xs text-ink bg-surface-solid border border-line rounded-xl px-3.5 py-2 leading-relaxed">
                      {item.body}
                    </p>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 text-success font-semibold">
                        <Check className="w-3 h-3" aria-hidden="true" />
                        Delivered to {item.recipientPhone}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onInspectJob(item.jobId);
                          onClose();
                        }}
                        className="font-semibold text-accent hover:underline cursor-pointer"
                      >
                        View job
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          </>
          )}
        </div>
      </div>
    </div>
  );
}
