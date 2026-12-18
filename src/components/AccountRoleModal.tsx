import { useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { Briefcase, Home, Lock, LogOut, X } from 'lucide-react';
import {
  FIELD_LIMITS,
  isCleanerAccountRole,
  type HostType,
  type UserAccount,
  type WeeklyReminderDay,
} from '../types/linx';
import type { AccountSettingsPatch } from '../context/AuthContext';

interface AccountRoleModalProps {
  account: UserAccount;
  email: string;
  onSave: (patch: AccountSettingsPatch) => Promise<void>;
  onSignOut: () => Promise<void>;
  onClose: () => void;
}

export function AccountRoleModal({
  account,
  email,
  onSave,
  onSignOut,
  onClose,
}: AccountRoleModalProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onClose);
  const isCleaner = isCleanerAccountRole(account.role);
  const [displayName, setDisplayName] = useState(account.displayName);
  const [hostType, setHostType] = useState<HostType>(account.hostType);
  const [weeklyReminderDay, setWeeklyReminderDay] = useState<WeeklyReminderDay>(
    account.weeklyReminderDay || 'Sunday'
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        displayName: displayName.trim() || account.displayName,
        ...(isCleaner ? { weeklyReminderDay } : { hostType }),
      });
      setSavedNotice(true);
      window.setTimeout(() => {
        setSavedNotice(false);
        onClose();
      }, 600);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Account settings"
      className="fixed inset-0 z-50 bg-[#050912]/60 backdrop-blur-md flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="glass-modal rounded-3xl w-full max-w-md overflow-hidden">
        <div className="px-6 py-5 border-b border-line-soft flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">
              Account Settings
            </h2>
            <p className="text-xs text-ink-muted truncate">{email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account settings"
            className="p-2 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
              Display name
            </label>
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.displayName}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
            />
          </div>

          {/* Read-only locked Account Type */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-ink-secondary">
                Account type
              </label>
              <span className="inline-flex items-center gap-1 text-xs font-mono text-ink-muted">
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>Locked</span>
              </span>
            </div>
            <div className="px-3.5 py-3 rounded-xl border border-line bg-surface-subtle/80 flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0 mt-0.5">
                {isCleaner ? (
                  <Briefcase className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Home className="w-4 h-4" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">
                  {isCleaner ? 'Cleaner Account' : 'Customer Account'}
                </p>
                <p className="text-xs text-ink-muted mt-0.5 leading-snug">
                  {isCleaner
                    ? 'Independent cleaning professional & solo business workspace.'
                    : 'Homeowner, property manager, short-term rental host, or commercial property account.'}
                </p>
              </div>
            </div>
            <p className="text-xs text-ink-muted leading-snug">
              Account types cannot be switched in settings so Customer and Cleaner permissions stay
              strictly separated.
            </p>
          </div>

          {!isCleaner && (
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Primary booking focus
              </label>
              <select
                value={hostType}
                onChange={(e) => setHostType(e.target.value as HostType)}
                className="w-full px-3.5 py-2.5 text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
              >
                <option value="residential">Homeowner / Residential &amp; Commercial</option>
                <option value="str_host">Short-Term Rental / Airbnb Host</option>
              </select>
            </div>
          )}

          {isCleaner && (
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Weekly availability check-in day
              </label>
              <select
                value={weeklyReminderDay}
                onChange={(e) => setWeeklyReminderDay(e.target.value as WeeklyReminderDay)}
                className="w-full px-3.5 py-2.5 text-sm bg-surface-subtle border border-line-strong rounded-xl text-ink"
              >
                <option value="Sunday">Sunday evening</option>
                <option value="Monday">Monday morning</option>
                <option value="Saturday">Saturday evening</option>
              </select>
            </div>
          )}

          <div className="pt-2 flex items-center justify-between gap-3 border-t border-line-soft">
            <button
              type="button"
              onClick={() => {
                void onSignOut().then(() => onClose());
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#DC2626] dark:text-red-400 hover:bg-[#FEF2F2] dark:hover:bg-red-950/50 rounded-xl transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover active:scale-[0.98] disabled:opacity-60 transition-all cursor-pointer"
            >
              {savedNotice ? 'Saved!' : saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
