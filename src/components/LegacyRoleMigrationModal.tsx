import { useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { ArrowRight, Briefcase, Check, Home, LogOut, ShieldCheck } from 'lucide-react';
import type { AccountRole, UserAccount } from '../types/linx';

interface LegacyRoleMigrationModalProps {
  account: UserAccount;
  email: string;
  onConfirmRole: (targetRole: AccountRole) => Promise<void>;
  onSignOut: () => Promise<void>;
}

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
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not update your account type right now. Please try again.'
      );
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
      className="fixed inset-0 z-[70] bg-[#050912]/70 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="glass-modal rounded-3xl w-full max-w-lg overflow-hidden my-auto">
        <div className="px-6 pt-6 pb-4 border-b border-line-soft space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-mono font-semibold uppercase tracking-wider text-accent">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>One-Time Account Update</span>
          </div>
          <h2
            id="legacy-role-migration-title"
            className="font-display text-xl font-semibold tracking-tight text-ink"
          >
            Choose your primary Linx account type
          </h2>
          <p className="text-xs text-ink-secondary leading-relaxed">
            Linx now separates <strong className="font-semibold text-ink">Customer</strong> and{' '}
            <strong className="font-semibold text-ink">Cleaner</strong> accounts to keep
            permissions, job applications, and private property access strictly separated.
          </p>
        </div>

        <div className="p-6 space-y-5">
          <div className="bg-accent-soft/60 border border-accent-line rounded-2xl px-4 py-3 text-xs text-ink-secondary leading-relaxed">
            Signed in as <strong className="font-semibold text-ink">{email}</strong>. All of your
            historical jobs, properties, cleaner profile details, reviews, and payout records will
            remain preserved and will never be deleted or overwritten.
          </div>

          {errorMsg && (
            <div className="bg-[#FEF2F2] dark:bg-red-950/45 border border-[#FECACA] dark:border-red-800/60 rounded-xl px-4 py-3 text-xs font-medium text-[#B91C1C] dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2.5">
            {(
              [
                {
                  key: 'customer' as AccountRole,
                  title: 'Customer',
                  subtitle:
                    'Homeowners, property managers, short-term rental hosts, and commercial property representatives.',
                  meta: 'Manage multiple properties, book cleaners, and post cleaning jobs',
                  icon: Home,
                },
                {
                  key: 'cleaner' as AccountRole,
                  title: 'Cleaner',
                  subtitle:
                    'Independent cleaning professionals and solo cleaning businesses.',
                  meta: 'Browse open jobs, submit quotes, manage your schedule & payouts',
                  icon: Briefcase,
                },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = selectedRole === opt.key;
              const isSuggested = suggestedRole === opt.key;

              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={saving}
                  onClick={() => setSelectedRole(opt.key)}
                  className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                    active
                      ? 'bg-accent-soft border-accent shadow-[0_0_0_1px_var(--linx-accent-line)]'
                      : 'bg-surface-subtle border-line hover:border-accent-line'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        active ? 'bg-cta text-cta-ink' : 'bg-surface-muted text-ink-secondary'
                      }`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-ink">{opt.title}</p>
                        {isSuggested && (
                          <span className="text-xs font-mono font-semibold text-accent uppercase tracking-wide">
                            Suggested from your last view
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-secondary leading-snug">{opt.subtitle}</p>
                      <p className="text-xs font-mono text-ink-muted">{opt.meta}</p>
                    </div>
                  </div>
                  {active && (
                    <span className="w-5 h-5 rounded-full bg-cta text-cta-ink flex items-center justify-center shrink-0 mt-0.5">
                      <Check className="w-3 h-3" aria-hidden="true" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <p className="text-xs text-ink-muted leading-relaxed">
            Once confirmed, your account type is locked to keep Customer and Cleaner permissions
            separate. If you ever need the other role, sign up with a separate account.
          </p>

          <div className="pt-3 border-t border-line-soft flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink-secondary hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover active:scale-[0.98] disabled:opacity-60 transition-all shadow-sm cursor-pointer"
            >
              <span>
                {saving
                  ? 'Saving account type...'
                  : `Continue as ${selectedRole === 'cleaner' ? 'Cleaner' : 'Customer'}`}
              </span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
