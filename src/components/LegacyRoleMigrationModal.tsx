import { useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { Briefcase, Check, Home, LogOut } from 'lucide-react';
import type { AccountRole, UserAccount } from '../types/linx';
import './onboarding/setup.css';

interface LegacyRoleMigrationModalProps {
  account: UserAccount;
  email: string;
  onConfirmRole: (targetRole: AccountRole) => Promise<void>;
  onSignOut: () => Promise<void>;
}

const options = [
  { key: 'customer', title: 'Property owner', detail: 'Post jobs for homes or rentals and hire cleaners.', icon: Home },
  { key: 'cleaner', title: 'Cleaner', detail: 'Find jobs, make offers and manage your earnings.', icon: Briefcase },
] as const;

export function LegacyRoleMigrationModal({
  account,
  email,
  onConfirmRole,
  onSignOut,
}: LegacyRoleMigrationModalProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>();
  const suggestedRole: AccountRole =
    account.activeView === 'cleaner' ? 'cleaner' : 'customer';
  const [selectedRole, setSelectedRole] = useState<AccountRole>(suggestedRole);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConfirm = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await onConfirmRole(selectedRole);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update your account type. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="legacy-role-migration-title"
      className="fixed inset-0 z-[70] identity-overlay linx-scrim flex items-center justify-center p-4"
    >
      <div className="identity-panel space-y-4">
        <p className="text-sm font-semibold text-ink-secondary">One-time account update</p>
        <h2 id="legacy-role-migration-title">Choose your account type</h2>
        <p className="text-sm text-ink-secondary">
          Your account at <strong>{email}</strong> previously used both roles.
          Your history stays saved, but this choice is permanent. Use another account for the other role.
        </p>
        <div role="group" aria-label="Account type" className="space-y-2">
          {options.map(({ key, title, detail, icon: Icon }) => {
            const selected = selectedRole === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={selected}
                disabled={saving}
                onClick={() => setSelectedRole(key)}
                className={`w-full text-left p-3 rounded-xl border flex items-start gap-2.5 ${
                  selected ? 'bg-accent-soft border-accent' : 'bg-surface-solid border-line'
                }`}
              >
                <Icon className="size-5 shrink-0 text-accent" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-sm text-ink-secondary mt-1">{detail}</span>
                </span>
                {selected && <Check className="size-5 shrink-0 text-accent" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        {errorMsg && <p role="alert" className="text-sm text-danger">{errorMsg}</p>}
        <div className="flex flex-col items-center gap-1 pt-3 border-t border-line">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleConfirm()}
            className="w-full min-h-11 px-4 py-2 text-sm font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover"
          >
            {saving ? 'Saving…' : `Confirm ${selectedRole === 'cleaner' ? 'cleaner' : 'owner'} account`}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-2 px-3 min-h-11 text-sm font-medium text-ink-secondary hover:text-ink"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
