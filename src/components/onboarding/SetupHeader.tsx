import { LogOut } from 'lucide-react';
import { LinxMark } from '../brand/LinxMark';

interface SetupHeaderProps {
  onSignOut: () => void;
}

/** Slim top bar for the first-run setup screens: the LINX mark and a way to sign out. */
export function SetupHeader({ onSignOut }: SetupHeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-glass backdrop-blur-2xl border-b border-line-soft">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-2">
          <LinxMark className="w-8 h-8 rounded-xl shadow-xs" />
          <span className="linx-wordmark text-lg font-semibold text-ink">LINX</span>
        </span>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-1.5 h-10 px-4 text-sm font-medium text-ink-secondary hover:text-ink rounded-full hover:bg-surface-muted transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          Sign out
        </button>
      </div>
    </header>
  );
}
