import { LogOut } from 'lucide-react';
import { LinxMark } from '../brand/LinxMark';
import './setup.css';

export function SetupHeader({ onSignOut }: { onSignOut: () => void }) {
  return (
    <header className="join-bar flex items-center justify-between gap-3">
      <span className="inline-flex items-center gap-2">
        <LinxMark className="size-8" />
        <span className="linx-wordmark text-xl font-bold text-ink">LINX</span>
      </span>
      <button
        type="button"
        onClick={onSignOut}
        className="inline-flex items-center gap-2 h-11 px-3 text-sm font-medium text-ink-secondary hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer"
      >
        <LogOut className="size-4" aria-hidden="true" />
        Sign out
      </button>
    </header>
  );
}
