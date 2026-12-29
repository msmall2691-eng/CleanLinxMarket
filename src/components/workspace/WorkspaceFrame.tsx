import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useViewPreferences, ViewPreferences } from './ViewPreferences';
import {
  ChevronDown,
  LogOut,
  Menu,
  PanelsTopLeft,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { LinxMark } from '../brand/LinxMark';
import { SafeImage } from '../SafeImage';
import './workspace.css';
import './view.css';

export interface Destination {
  id: string;
  label: string;
  compact?: string;
  badge?: number;
  icon: ReactNode;
  open: () => void;
}

interface FrameProps {
  role: 'home' | 'rental' | 'cleaner' | 'admin';
  active: string;
  name: string;
  avatarUrl?: string;
  items: Destination[];
  secondaryItems?: Destination[];
  tools?: Destination[];
  home: () => void;
  search?: () => void;
  shortcut?: string;
  settings?: () => void;
  signOut?: () => void;
  toolbar?: ReactNode;
  children: ReactNode;
}

const roles = {
  home: 'Customer',
  rental: 'Rental host',
  cleaner: 'Cleaner',
  admin: 'Admin',
};

export function WorkspaceFrame({
  role,
  active,
  name,
  avatarUrl,
  items,
  secondaryItems = [],
  tools = [],
  home,
  search,
  shortcut,
  settings,
  signOut,
  toolbar,
  children,
}: FrameProps) {
  const preferences = useViewPreferences();
  const viewPanel = useRef<HTMLDialogElement>(null);
  const mobileMenu = useRef<HTMLDialogElement>(null);
  const accountWrapRef = useRef<HTMLDivElement>(null);
  const [accountOpen, setAccountOpen] = useState(false);

  const allDestinations = [...items, ...secondaryItems];
  const current = allDestinations.find((item) => item.id === active) ?? items[0];
  const label = roles[role];

  useEffect(() => {
    document.title = `${current?.label || 'Workspace'} · ${label} · CleanLinx`;
    return () => {
      document.title = 'CleanLinx · Find local cleaners & cleaning jobs';
    };
  }, [current?.label, label]);

  useEffect(() => {
    window.scrollTo(0, 0);
    mobileMenu.current?.close();
    setAccountOpen(false);
  }, [active, role]);

  // Close account dropdown on outside pointer or Escape key
  useEffect(() => {
    if (!accountOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (accountWrapRef.current && !accountWrapRef.current.contains(event.target as Node)) {
        setAccountOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccountOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountOpen]);

  function act(action: () => void) {
    mobileMenu.current?.close();
    setAccountOpen(false);
    action();
  }

  const secondaryUnread = secondaryItems.reduce((sum, item) => sum + (item.badge || 0), 0);

  return (
    <div
      className="workspace cl-page"
      data-workspace={role}
      data-density={preferences.view.dense ? 'compact' : 'comfortable'}
      data-motion={preferences.view.motion}
      data-fields={preferences.view.fields.join(' ')}
    >
      <ViewPreferences panel={viewPanel} role={role} {...preferences} />
      <a className="skip-link" href="#workspace-content">
        Skip to content
      </a>

      <header className="cl-header">
        <div className="cl-shell cl-bar">
          <div className="cl-bar-left">
            <button
              type="button"
              className="cl-brand"
              aria-label="CleanLinx home"
              onClick={() => act(home)}
            >
              <LinxMark className="w-8 h-8" />
              <span>
                Clean<span className="cl-brand-accent">Linx</span>
              </span>
            </button>
            <span className="cl-role-pill hidden sm:inline-flex">{label}</span>
          </div>

          <nav className="cl-nav" aria-label="Workspace navigation">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="cl-nav-item"
                aria-current={item.id === active ? 'page' : undefined}
                aria-label={item.badge ? `${item.label} (${item.badge})` : item.label}
                onClick={() => act(item.open)}
              >
                <span>{item.label}</span>
                {!!item.badge && <span className="cl-nav-badge">{item.badge}</span>}
              </button>
            ))}
          </nav>

          <div className="cl-bar-right">
            {toolbar}

            <div className="cl-account-wrap" ref={accountWrapRef}>
              <button
                type="button"
                className="cl-avatar-btn"
                aria-label={`${name} account menu`}
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                onClick={() => setAccountOpen((open) => !open)}
              >
                <span className="relative">
                  <span className="cl-avatar-circle">
                    <SafeImage
                      src={avatarUrl || ''}
                      alt={name}
                      fallbackLabel={name}
                      variant="avatar"
                      initialsClassName="text-sm font-bold"
                      className="w-full h-full object-cover"
                    />
                  </span>
                  {secondaryUnread > 0 && (
                    <span
                      className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-cta text-cta-ink text-micro font-bold grid place-items-center"
                      aria-label={`${secondaryUnread} unread`}
                    >
                      {secondaryUnread}
                    </span>
                  )}
                </span>
                <ChevronDown className="w-4 h-4 hidden sm:block" aria-hidden="true" />
              </button>

              {accountOpen && (
                <div className="cl-menu-panel" role="menu" aria-label="Account and workspace menu">
                  <div className="cl-menu-head">
                    <strong>{name}</strong>
                    <span>{label} workspace</span>
                  </div>

                  {secondaryItems.length > 0 && (
                    <>
                      <div className="cl-menu-section">More views</div>
                      {secondaryItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          className="cl-menu-item"
                          aria-current={item.id === active ? 'page' : undefined}
                          onClick={() => act(item.open)}
                        >
                          <span className="w-4 h-4 shrink-0 [&>svg]:w-4 [&>svg]:h-4" aria-hidden="true">
                            {item.icon}
                          </span>
                          <span className="flex-1 truncate">{item.label}</span>
                          {!!item.badge && <span className="cl-nav-badge">{item.badge}</span>}
                        </button>
                      ))}
                      <hr className="cl-menu-sep" aria-hidden="true" />
                    </>
                  )}

                  {(search || tools.length > 0) && (
                    <>
                      <div className="cl-menu-section">Tools</div>
                      {search && (
                        <button
                          type="button"
                          role="menuitem"
                          className="cl-menu-item"
                          onClick={() => act(search)}
                        >
                          <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span className="flex-1">Quick search</span>
                          {shortcut && (
                            <kbd className="text-xs px-1.5 py-0.5 rounded border border-line bg-surface-subtle text-ink-muted">
                              {shortcut}
                            </kbd>
                          )}
                        </button>
                      )}
                      {tools.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          className="cl-menu-item"
                          onClick={() => act(item.open)}
                        >
                          <span className="w-4 h-4 shrink-0 [&>svg]:w-4 [&>svg]:h-4" aria-hidden="true">
                            {item.icon}
                          </span>
                          <span className="flex-1 truncate">{item.label}</span>
                        </button>
                      ))}
                      <hr className="cl-menu-sep" aria-hidden="true" />
                    </>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    className="cl-menu-item"
                    onClick={() => act(() => viewPanel.current?.showModal())}
                  >
                    <PanelsTopLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Customize view</span>
                  </button>

                  {settings && (
                    <button
                      type="button"
                      role="menuitem"
                      className="cl-menu-item"
                      onClick={() => act(settings)}
                    >
                      <Settings2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Account settings</span>
                    </button>
                  )}

                  {signOut && (
                    <button
                      type="button"
                      role="menuitem"
                      className="cl-menu-item danger"
                      onClick={() => act(signOut)}
                    >
                      <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main
        id="workspace-content"
        data-page={active}
        tabIndex={-1}
        className="flex-1 pb-12"
      >
        <div className="cl-shell pt-2">{children}</div>
      </main>

      <footer className="cl-footer">
        <div className="cl-shell cl-footer-inner">
          <div className="flex items-center gap-2">
            <LinxMark className="w-5 h-5" />
            <span className="font-bold text-ink">CleanLinx</span>
            <span aria-hidden="true">·</span>
            <span>{label} workspace</span>
          </div>
          <div className="cl-footer-links">
            {secondaryItems.map((item) => (
              <button key={item.id} type="button" onClick={() => act(item.open)}>
                {item.label}
              </button>
            ))}
            <button type="button" onClick={() => act(home)}>
              Marketplace home
            </button>
          </div>
        </div>
      </footer>

      <nav className="cl-mobile-dock" aria-label="Mobile workspace tabs">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={item.id === active ? 'page' : undefined}
            aria-label={item.badge ? `${item.label} (${item.badge})` : item.label}
            onClick={() => act(item.open)}
          >
            <span className="w-5 h-5 [&>svg]:w-5 [&>svg]:h-5" aria-hidden="true">
              {item.icon}
            </span>
            <span>{item.compact || item.label}</span>
            {!!item.badge && <span className="cl-dock-badge">{item.badge}</span>}
          </button>
        ))}
        <button
          type="button"
          aria-label="More workspace options"
          onClick={() => mobileMenu.current?.showModal()}
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
          <span>More</span>
          {secondaryUnread > 0 && <span className="cl-dock-badge">{secondaryUnread}</span>}
        </button>
      </nav>

      <dialog
        ref={mobileMenu}
        className="cl-dialog compact"
        aria-label="Workspace menu"
        onClick={(event) => {
          if (event.target === mobileMenu.current) mobileMenu.current?.close();
        }}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="cl-dialog-head">
          <h2>{name}</h2>
          <button
            type="button"
            className="cl-dialog-close"
            aria-label="Close menu"
            onClick={() => mobileMenu.current?.close()}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="cl-dialog-body space-y-1">
          {secondaryItems.length > 0 && (
            <>
              <div className="cl-menu-section">More views</div>
              {secondaryItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="cl-menu-item"
                  aria-current={item.id === active ? 'page' : undefined}
                  onClick={() => act(item.open)}
                >
                  <span className="w-4 h-4 shrink-0 [&>svg]:w-4 [&>svg]:h-4" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className="flex-1">{item.label}</span>
                  {!!item.badge && <span className="cl-nav-badge">{item.badge}</span>}
                </button>
              ))}
              <hr className="cl-menu-sep" aria-hidden="true" />
            </>
          )}
          {search && (
            <button
              type="button"
              className="cl-menu-item"
              onClick={() => act(search)}
            >
              <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Quick search</span>
            </button>
          )}
          {tools.map((item) => (
            <button
              key={item.id}
              type="button"
              className="cl-menu-item"
              onClick={() => act(item.open)}
            >
              <span className="w-4 h-4 shrink-0 [&>svg]:w-4 [&>svg]:h-4" aria-hidden="true">
                {item.icon}
              </span>
              <span>{item.label}</span>
            </button>
          ))}
          <hr className="cl-menu-sep" aria-hidden="true" />
          <button
            type="button"
            className="cl-menu-item"
            onClick={() => act(() => viewPanel.current?.showModal())}
          >
            <PanelsTopLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Customize view</span>
          </button>
          {settings && (
            <button
              type="button"
              className="cl-menu-item"
              onClick={() => act(settings)}
            >
              <Settings2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Account settings</span>
            </button>
          )}
          {signOut && (
            <button
              type="button"
              className="cl-menu-item danger"
              onClick={() => act(signOut)}
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          )}
        </div>
      </dialog>
    </div>
  );
}
