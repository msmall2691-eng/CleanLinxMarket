import { useEffect, useId, useMemo, useRef, useState, type ComponentType, type KeyboardEvent } from 'react';
import {
  Bell,
  Briefcase,
  CalendarDays,
  CornerDownLeft,
  Home,
  MapPin,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  matchQuickAsk,
  quickAskStarters,
  type QuickAskAction,
  type QuickAskContext,
  type QuickAskSuggestion,
} from '../lib/quickAsk';

interface QuickAskBarProps {
  context: QuickAskContext;
  onPick: (action: QuickAskAction) => void;
  onClose: () => void;
}

type IconType = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

function iconFor(action: QuickAskAction): IconType {
  switch (action.type) {
    case 'post_job':
      return Plus;
    case 'host_day':
    case 'google_calendar':
      return CalendarDays;
    case 'host_tab':
      return action.tab === 'properties'
        ? Home
        : action.tab === 'cleaners'
          ? Users
          : action.tab === 'ledger'
            ? Wallet
            : Briefcase;
    case 'open_property':
      return Home;
    case 'view_cleaner':
    case 'profile':
      return UserRound;
    case 'messages':
      return MessageSquare;
    case 'calendar_sync':
      return RefreshCw;
    case 'sms_inbox':
      return Bell;
    case 'open_jobs':
      return action.near ? MapPin : Search;
    case 'my_jobs':
      return Briefcase;
    case 'earnings':
      return Wallet;
    case 'insurance':
    case 'background_check':
      return ShieldCheck;
    default:
      return Search;
  }
}

export function isMacLike(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}

/**
 * One box where a host or cleaner types what they want in plain words and LINX jumps
 * there. It only navigates or opens forms prefilled; nothing is posted, booked, paid
 * or sent from here.
 */
export function QuickAskBar({ context, onPick, onClose }: QuickAskBarProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onClose);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const trimmed = query.trim();
  const matches = useMemo(() => matchQuickAsk(query, context), [query, context]);
  const starters = useMemo(() => quickAskStarters(context), [context]);
  const noMatch = trimmed.length > 0 && matches.length === 0;
  const items: QuickAskSuggestion[] = matches.length > 0 ? matches : starters;

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  // Keep the highlighted row in view as arrows move through the list.
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const optionId = (index: number) => `${baseId}-opt-${index}`;
  const pick = (s: QuickAskSuggestion | undefined) => {
    if (s) onPick(s.action);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((i) => (items.length === 0 ? 0 : (i + 1) % items.length));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((i) => (items.length === 0 ? 0 : (i - 1 + items.length) % items.length));
    } else if (event.key === 'Home' && !query) {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End' && !query) {
      event.preventDefault();
      setActiveIndex(Math.max(0, items.length - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (event.nativeEvent.isComposing) return;
      pick(items[activeIndex]);
    }
  };

  const heading = trimmed.length === 0 ? 'Try one of these' : noMatch ? 'Places to start' : 'Jump to';
  const isHost = context.role === 'host';
  const placeholder = isHost
    ? context.properties?.[0]
      ? `Try “${context.hostType === 'residential' ? 'clean' : 'turnover'} at ${context.properties[0].name} saturday”`
      : 'Try “deep clean tomorrow” or “payments”'
    : 'Try “my jobs tomorrow” or “earnings this month”';

  return (
    <div
      className="fixed inset-0 z-50 linx-scrim flex items-start justify-center px-4 pt-[10vh] sm:pt-[14vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Quick ask"
        data-linx-quick-ask=""
        className="glass-modal rounded-3xl w-full max-w-xl overflow-hidden flex flex-col max-h-[76vh]"
      >
        <div className="p-3 sm:p-4 border-b border-line-soft">
          <div className="linx-ask-field flex items-center gap-2.5 rounded-2xl border border-line bg-surface-solid px-3.5 h-12">
            <Search className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded={items.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={items.length > 0 ? optionId(activeIndex) : undefined}
              aria-label="Ask LINX where to go"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={placeholder}
              className="flex-1 min-w-0 bg-transparent text-base text-ink placeholder:text-ink-muted outline-none"
            />
            <kbd className="linx-kbd hidden sm:inline-flex" aria-hidden="true">
              Esc
            </kbd>
          </div>
        </div>

        <div className="overflow-y-auto overscroll-contain p-2 sm:p-3">
          {noMatch && (
            <p className="px-3 pt-1 pb-3 text-sm text-ink-secondary">
              Nothing matched “{trimmed}”. Here are a few places to start.
            </p>
          )}
          <p
            id={`${baseId}-heading`}
            className="px-3 pb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted"
          >
            {heading}
          </p>
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-labelledby={`${baseId}-heading`}
            className="space-y-0.5"
          >
            {items.map((item, index) => {
              const Icon = iconFor(item.action);
              const active = index === activeIndex;
              return (
                <li
                  key={item.id}
                  id={optionId(index)}
                  data-index={index}
                  role="option"
                  aria-selected={active}
                  onMouseMove={() => {
                    if (!active) setActiveIndex(index);
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(item)}
                  className={`relative flex items-center gap-3 rounded-2xl px-3 py-2.5 cursor-pointer transition-colors duration-100 motion-reduce:transition-none ${
                    active ? 'bg-accent-soft' : 'hover:bg-surface-subtle'
                  }`}
                >
                  {active && (
                    <span
                      className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-full bg-accent"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center border ${
                      active
                        ? 'bg-surface-solid border-accent-line text-accent'
                        : 'bg-surface-subtle border-line-soft text-ink-secondary'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink truncate">{item.title}</span>
                    {item.detail && (
                      <span className="block text-xs text-ink-muted truncate">{item.detail}</span>
                    )}
                  </span>
                  {active && (
                    <CornerDownLeft className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                  )}
                </li>
              );
            })}
          </ul>
          <p className="sr-only" aria-live="polite">
            {noMatch
              ? `Nothing matched. ${items.length} places to start.`
              : trimmed
                ? `${items.length} ${items.length === 1 ? 'suggestion' : 'suggestions'}`
                : ''}
          </p>
        </div>

        <div className="hidden sm:flex items-center gap-4 px-5 py-2.5 border-t border-line-soft text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <kbd className="linx-kbd">↑</kbd>
            <kbd className="linx-kbd">↓</kbd>
            to move
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="linx-kbd">Enter</kbd>
            to go
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="linx-kbd">Esc</kbd>
            to close
          </span>
          <span className="ml-auto">Nothing is sent or booked from here</span>
        </div>
      </div>
    </div>
  );
}
