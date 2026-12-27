import { useState, useEffect, type RefObject } from 'react';
import { AlignJustify, Check, Rows3, X } from 'lucide-react';

const options = {
  photos: 'Job photos, ratings and source',
  notes: 'Notes in local job previews',
  breakdown: 'Base price and tip columns',
  scope: 'Service type in earnings',
  source: 'Calendar source in payments',
  contacts: 'Account contact summary',
  picked: 'Path selections in signup analytics',
};
type Field = keyof typeof options;
type View = { dense: boolean; motion: boolean; fields: Field[] };
const defaults: View = {dense:false, motion:true, fields:[]};
const storage = 'linx.view.v1';

function readView(): View {
  try {
    const value = JSON.parse(localStorage.getItem(storage) || '{}');
    return {
      dense: value.dense === true,
      motion: value.motion !== false,
      fields: (Object.keys(options) as Field[]).filter(key => Array.isArray(value.fields) && value.fields.includes(key)),
    };
  } catch { return defaults; }
}

export function useViewPreferences() {
  const [view, set] = useState(readView);
  useEffect(() => {
    const sync = (e: StorageEvent) => { if (!e.key || e.key === storage) set(readView()); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  function update(next: View) {
    set(next);
    try { localStorage.setItem(storage, JSON.stringify(next)); } catch { /* Private browsing */ }
  }
  return {view, update};
}

export function ViewPreferences({panel, role, view, update}: ReturnType<typeof useViewPreferences> & {
  panel: RefObject<HTMLDialogElement | null>;
  role: string;
}) {
  const choices: Field[] = role === 'admin' ? ['contacts','picked'] :
    role === 'cleaner' ? ['photos','notes','scope','breakdown'] : role === 'rental' ? ['photos','source','breakdown'] : ['photos','breakdown'];
  return (
    <dialog className="view-settings" aria-labelledby="view-heading" ref={panel}
      onClick={e => { if(e.target === panel.current) panel.current?.close(); }}>
      <div>
        <header><h2 id="view-heading">Customize view</h2>
          <button type="button" className="ws-icon" aria-label="Close view settings" onClick={() => panel.current?.close()}><X/></button>
        </header>
        <fieldset>
          <legend>View density</legend>
          <div className="view-choices">
            {[false,true].map(dense => <button key={String(dense)} type="button" aria-pressed={view.dense === dense}
              onClick={() => update({...view,dense})}>
              {view.dense === dense ? <Check/> : dense ? <AlignJustify/> : <Rows3/>}{dense ? 'Compact' : 'Comfortable'}
            </button>)}
          </div>
          <p>Applies to all workspaces on this browser.</p>
        </fieldset>
        <fieldset>
          <legend>Optional details</legend>
          {choices.map(key => <label key={key}>
            <input type="checkbox" checked={view.fields.includes(key)} onChange={e =>
              update({...view,fields:e.target.checked ? [...view.fields,key] : view.fields.filter(x => x !== key)})}/>
            {options[key]}
          </label>)}
        </fieldset>
        <label><input type="checkbox" checked={view.motion} onChange={e => update({...view,motion:e.target.checked})}/>Workspace motion</label>
        <footer><button type="button" className="ws-small" onClick={() => update({...defaults, fields:view.fields.filter(x=>!choices.includes(x))})}>Reset view</button>
          <button className="ws-primary" type="button" onClick={() => panel.current?.close()}>Done</button></footer>
      </div>
    </dialog>
  );
}
