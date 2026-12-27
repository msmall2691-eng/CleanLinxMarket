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
import './onboarding/setup.css';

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
  const isCleaner = isCleanerAccountRole(account.role);
  const [displayName, setDisplayName] = useState(account.displayName);
  const [hostType, setHostType] = useState<HostType>(account.hostType);
  const [weeklyReminderDay, setWeeklyReminderDay] = useState<WeeklyReminderDay>(
    account.weeklyReminderDay || 'Sunday',
  );
  const [pending, setPending] = useState<'save' | 'logout' | null>(null);
  const [error, setError] = useState('');
  const dialogRef = useDialogA11y<HTMLDivElement>(pending ? undefined : onClose);

  const handleAction = async (action: 'save' | 'logout') => {
    if (pending) return;
    setPending(action);
    setError('');
    try {
      if (action === 'logout') {
        await onSignOut();
      } else {
        if (!displayName.trim()) {
          setError('Enter your display name.');
          return;
        }
        await onSave({
          displayName: displayName.trim(),
          ...(isCleaner ? { weeklyReminderDay } : { hostType }),
        });
      }
      onClose();
    } catch {
      setError(action === 'logout'
        ? 'Could not sign out. Check your connection and try again.'
        : 'Changes could not be saved. Check your connection and try again.');
    } finally {
      setPending(null);
    }
  };

  const RoleIcon = isCleaner ? Briefcase : Home;
  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Account settings"
      className="fixed inset-0 z-50 linx-scrim identity-overlay flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div className="identity-panel">
        <div className="flex items-center justify-between gap-3">
          <h2>Account settings</h2>
          <button
            type="button"
            disabled={!!pending}
            onClick={onClose}
            aria-label="Close account settings"
            className="identity-close"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="flex items-center gap-3 py-4 border-b border-line">
          <RoleIcon className="size-5 text-accent shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {isCleaner ? 'Cleaner' : 'Property owner'} account
              <Lock className="size-3 text-ink-secondary" aria-label="Account type is locked" />
            </div>
            <p className="text-sm text-ink-secondary mt-1">{email}</p>
          </div>
        </div>
        <form className="pt-5 space-y-4" onSubmit={(e) => {
          e.preventDefault();
          void handleAction('save');
        }}>
          <div>
            <label htmlFor="account-name">Display name</label>
            <input
              type="text"
              id="account-name"
              required
              autoComplete="name"
              disabled={!!pending}
              maxLength={FIELD_LIMITS.displayName}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          {isCleaner ? (
            <div>
              <label htmlFor="account-reminder">Weekly availability reminder</label>
              <select
                id="account-reminder"
                value={weeklyReminderDay}
                disabled={!!pending}
                onChange={(e) => setWeeklyReminderDay(e.target.value as WeeklyReminderDay)}
              >
                <option value="Sunday">Sunday evening</option>
                <option value="Monday">Monday morning</option>
                <option value="Saturday">Saturday evening</option>
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor="account-focus">Active workspace</label>
              <select
                id="account-focus"
                value={hostType}
                disabled={!!pending}
                onChange={(e) => setHostType(e.target.value as HostType)}
              >
                <option value="residential">Homeowner · Home or office</option>
                <option value="str_host">Rental host · Vacation rentals</option>
              </select>
              <p className="mt-2 text-sm text-ink-muted">Switching changes which properties, jobs and payments you see. Your saved records stay in place.</p>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="pt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line">
            <button
              type="button"
              disabled={!!pending}
              onClick={() => void handleAction('logout')}
              className="inline-flex items-center gap-2 min-h-11 px-2 text-sm font-semibold text-danger hover:bg-danger-soft rounded-xl"
            >
              <LogOut className="size-4" aria-hidden="true" />
              {pending === 'logout' ? 'Signing out…' : 'Sign out'}
            </button>
            <button
              type="submit"
              disabled={!!pending}
              className="px-4 min-h-11 text-sm font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover"
            >
              {pending === 'save' ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
