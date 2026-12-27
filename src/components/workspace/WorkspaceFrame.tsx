import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useViewPreferences, ViewPreferences } from './ViewPreferences';
import { PanelsTopLeft, ChevronRight, LogOut, Menu, PanelLeft, Search, Settings2, X } from 'lucide-react';
import { LinxMark } from '../brand/LinxMark';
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
  items: Destination[];
  tools?: Destination[];
  home: () => void;
  search?: () => void;
  shortcut?: string;
  settings?: () => void;
  signOut?: () => void;
  toolbar?: ReactNode;
  children: ReactNode;
}
const roles = {home: 'Homeowner', rental: 'Rental host', cleaner: 'Cleaner', admin: 'Admin'};
const preference = 'linx.sidebar.compact';

export function WorkspaceFrame({
  role, active, name, items, tools, home, search, shortcut, settings, signOut, toolbar, children,
}: FrameProps) {
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem(preference) === 'true'; } catch { return false; }
  });
  const preferences = useViewPreferences();
  const viewPanel = useRef<HTMLDialogElement>(null);
  const menu = useRef<HTMLDialogElement>(null);
  const current = items.find(item => item.id === active) ?? items[0];
  const label = roles[role];
  useEffect(() => {
    document.title = current.label + ' · ' + label + ' · LINX';
    return () => {
      document.title = 'LINX · Cleaning, connected';
    };
  }, [current.label, label]);
  useEffect(() => {
    window.scrollTo(0, 0);
    menu.current?.close();
  }, [active, role]);

  function act(action: () => void) {
    menu.current?.close();
    action();
  }
  const navButton = (item: Destination, mobile = false) => (
    <button key={item.id} type="button" title={item.label}
      aria-label={item.badge ? item.label + ' (' + item.badge + ')' : item.label}
      aria-current={item.id === active ? 'page' : undefined}
      onClick={() => act(item.open)}>
      {item.icon}
      <span>{mobile ? item.compact || item.label : item.label}</span>
      {!!item.badge && <b>{item.badge}</b>}
    </button>
  );
  const panel = (mobile: boolean) => (
    <>
      <div className="rail-head">
        <button type="button" className="rail-logo" aria-label="LINX home" onClick={() => act(home)}>
          <LinxMark className="size-8" /><span>LINX</span>
        </button>
        {mobile && <button type="button" className="ws-icon" aria-label="Close menu" onClick={() => menu.current?.close()}><X /></button>}
      </div>
      {search && <button type="button" className="rail-search" title="Quick search" aria-label="Quick ask: type where you want to go"
        aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" onClick={() => act(search)}>
        <Search /><span>Search</span>{!mobile && <kbd>{shortcut}</kbd>}
      </button>}
      <nav className="rail-list" aria-label="Workspace navigation">
        <p>{label}</p>
        {items.map(item => navButton(item))}
      </nav>
      {!!tools?.length && <nav className="rail-list" aria-label="Tools">
        <p>Tools</p>
        {tools.map(item => navButton(item))}
      </nav>}
      <div className="rail-account">
        <button type="button" title="Customize view" aria-label="Customize view" aria-haspopup="dialog"
          onClick={() => act(() => viewPanel.current?.showModal())}>
          <PanelsTopLeft/><span>Customize view</span>
        </button>
        {settings ? <button type="button" title="Account settings" aria-label="Account settings" onClick={() => act(settings)}>
          <b>{name.slice(0, 1).toUpperCase()}</b><span>{name}</span><Settings2 />
        </button> : <span title={name}>{name}</span>}
        {signOut && <button type="button" aria-label="Sign out" title="Sign out" onClick={() => act(signOut)}><LogOut /><span>Sign out</span></button>}
      </div>
    </>
  );

  return (
    <div className="workspace" data-workspace={role} data-compact={compact} data-density={preferences.view.dense ? 'compact' : 'comfortable'}
      data-motion={preferences.view.motion} data-fields={preferences.view.fields.join(' ')}>
      <ViewPreferences panel={viewPanel} role={role} {...preferences} />
      <a className="skip-link" href="#workspace-content">Skip to content</a>
      <aside className="ws-rail" onPointerMove={e => {
        if (e.pointerType !== 'mouse' || !preferences.view.motion ||
            matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const rect = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--light-x', ((e.clientX - rect.left)/rect.width - .5)*24 + 'px');
        e.currentTarget.style.setProperty('--light-y', ((e.clientY - rect.top)/rect.height - .5)*36 + 'px');
      }} onPointerLeave={e => {
        e.currentTarget.style.removeProperty('--light-x');
        e.currentTarget.style.removeProperty('--light-y');
      }}>{panel(false)}</aside>
      <dialog ref={menu} className="ws-menu" aria-label="Workspace menu" onClick={e => {
        if (e.target === menu.current) menu.current?.close();
      }}>
        <div>{panel(true)}</div>
      </dialog>
      <div className="ws-canvas">
        <header className="ws-bar">
          <button type="button" className="ws-icon ws-desktop" aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!compact}
            onClick={() => {
              setCompact(!compact);
              try { localStorage.setItem(preference, String(!compact)); } catch { /* Session only */ }
            }}><PanelLeft /></button>
          <button type="button" className="ws-icon ws-phone" aria-label="Open menu" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}><Menu /></button>
          <span className="ws-crumb">{label}<ChevronRight /></span>
          <span className="ws-title">{current.compact ? <><span className="ws-desktop">{current.label}</span><span className="ws-phone">{current.compact}</span></> : current.label}</span>
          <div className="ws-actions">
            {search && <button type="button" className="ws-icon ws-phone" aria-label="Quick search" onClick={search}><Search /></button>}
            {toolbar}
          </div>
        </header>
        <main data-page={active} id="workspace-content" tabIndex={-1}>{children}</main>
      </div>
      <nav className="ws-dock" aria-label="Mobile workspace tabs">
        {items.map(item => navButton(item, true))}
      </nav>
    </div>
  );
}
