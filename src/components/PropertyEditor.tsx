import { useState, type FormEvent } from 'react';
import { Lock, X } from 'lucide-react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { calculatePropertyPricing } from '../lib/turnoverPricing';
import { createProperty, updatePropertyDetails } from '../services/linxFirestore';
import { FIELD_LIMITS, PROPERTY_TYPE_LABELS, type Property, type PropertyType } from '../types/linx';
import { MarketGuide, useMarket } from './MarketGuide';
import { TownInput, isValidTownValue, TOWN_INPUT_HINT } from './TownInput';
import { splitSetupAddress } from './onboarding/address';

interface EditorProps {
  initial: Property | null;
  defaultType: PropertyType;
  hostId: string;
  properties: Property[];
  onClose: () => void;
  onSave: (property: Property, post: boolean) => Promise<void>;
}

export function PropertyEditor({ initial, defaultType, hostId, properties, onClose, onSave }: EditorProps) {
  const [propertyType, setType] = useState(initial?.propertyType || defaultType);
  const [address, setAddress] = useState(initial?.streetAddress || '');
  const [cityOverride, setCity] = useState(initial?.town);
  const [name, setName] = useState(initial?.name || '');
  const [gateCode, setCode] = useState(initial?.gateCode || '');
  const [accessNotes, setNotes] = useState(initial?.accessNotes || '');
  const [beds, setBeds] = useState(String(initial?.beds ?? 2));
  const [baths, setBaths] = useState(String(initial?.baths ?? 1));
  const [sqft, setSize] = useState(String(initial?.sqft ?? 1200));
  const [customRate, setRate] = useState(initial && String(initial.defaultPrice));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const close = () => {
    if (!busy && (!dirty || window.confirm('Discard property changes?'))) onClose();
  };
  const dialog = useDialogA11y<HTMLDivElement>(close);
  const rental = propertyType === 'airbnb_str';
  const type = rental ? 'turnover' : propertyType === 'commercial' ? 'commercial' : 'standard';
  const dimensions = { beds: Number(beds), baths: Number(baths), sqft: Number(sqft) };
  const parsed = splitSetupAddress(address);
  const guide = useMarket(
    address === initial?.streetAddress ? initial.postalCode || address : address,
    cityOverride ?? parsed.town ?? '', dimensions.beds, dimensions.baths, dimensions.sqft, type
  );
  const town = cityOverride ?? parsed.town ?? guide.area?.town ?? '';
  const defaultPrice = customRate === null ? guide.price : Number(customRate);
  const pricing = calculatePropertyPricing({ ...dimensions, propertyType, defaultPrice });
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!address.trim() || !name.trim()) return setError('Add the private address and a public nickname.');
    if (!isValidTownValue(town)) return setError(TOWN_INPUT_HINT);
    const post = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'post';
    const fields = { ...dimensions, name, town, streetAddress: address, gateCode, accessNotes, defaultPrice };
    setError('');
    setBusy(true);
    try {
      const result = initial
        ? await updatePropertyDetails(initial, fields)
        : await createProperty(hostId, { ...fields, propertyType });
      await onSave(result, post);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save this property. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="property-title"
      className="fixed inset-0 z-50 linx-scrim flex items-end sm:items-center justify-center sm:p-4">
      <form className="glass-modal rounded-t-2xl sm:rounded-2xl flex flex-col w-full max-w-xl max-h-[95dvh] overflow-hidden"
        onSubmit={save} onChangeCapture={() => { setDirty(true); setError(''); }}>
        <header className="flex items-center justify-between px-5 py-3 border-b border-line">
          <h2 id="property-title" className="font-display font-semibold text-xl">
            {initial ? 'Edit property' : 'Add property'}
          </h2>
          <button type="button" aria-label="Close property editor" className="grid place-items-center size-10 cursor-pointer" onClick={close}>
            <X className="size-4" />
          </button>
        </header>
        <fieldset disabled={busy} className="min-w-0 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3">
          <label className="owner-label">
            Private street address with ZIP
            <input type="text" required maxLength={FIELD_LIMITS.streetAddress} value={address}
              onChange={e => {
                setAddress(e.target.value);
                if (splitSetupAddress(e.target.value).town) setCity(undefined);
              }} placeholder="Street, city, state and ZIP" />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="add-property-town" className="owner-label mb-1.5">City</label>
              <TownInput id="add-property-town" required value={town} onChange={setCity}
                extraLocations={properties.map(p => p.town)} inputClassName="w-full" />
            </div>
            <label className="owner-label">
              Property type
              <select disabled={!!initial} value={propertyType} onChange={e => setType(e.target.value as PropertyType)}>
                {Object.entries(PROPERTY_TYPE_LABELS).filter(([id]) => (id === 'airbnb_str') === (defaultType === 'airbnb_str')).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
          </div>
          <label className="owner-label">
            Public nickname
            <input type="text" required maxLength={FIELD_LIMITS.propertyName} value={name}
              onChange={e => setName(e.target.value)} placeholder={rental ? 'Harbor View Cottage' : 'Maple Street Home'} />
          </label>
          <div className="grid grid-cols-3 gap-2.5">
            <label className="owner-label">Beds
              <input type="number" min={0} max={20} required value={beds} onChange={e => setBeds(e.target.value)} />
            </label>
            <label className="owner-label">Baths
              <input type="number" min={0} max={20} step="0.5" required value={baths} onChange={e => setBaths(e.target.value)} />
            </label>
            <label className="owner-label">Sq ft
              <input type="number" min={150} max={30000} required value={sqft} onChange={e => setSize(e.target.value)} />
            </label>
          </div>
          <div>
            <label className="owner-label" htmlFor="base-pay">Default price per visit ($)</label>
            <div className="mt-1.5 flex items-center gap-3">
              <input id="base-pay" type="number" min={initial?.icalConnected ? 40 : 30} max={5000} required
                value={customRate ?? guide.price} onChange={e => setRate(e.target.value)} />
              <button type="button" className="owner-button shrink-0" onClick={() => { setDirty(true); setRate(null); }}>
                Use estimate · ${guide.price}
              </button>
            </div>
          </div>
          <MarketGuide guide={guide} offer={defaultPrice} />
          <details className="owner-fold">
            <summary>Fees and payout</summary>
            <p className="pb-3 text-sm text-ink-secondary">
              {rental ? `Automatic calendar sync costs $${FIELD_LIMITS.strMonthlyFeePerProperty} per rental per month.` : pricing.hostPlanSubtext}
              {' '}At ${pricing.baseRate}, the cleaner earns ${pricing.cleanerNetUsd} after the {pricing.cleanerFeePct}% cleaner fee
              (~${pricing.estimatedHourlyNetUsd}/hour), plus all tips.
            </p>
          </details>
          <details className="owner-fold">
            <summary><Lock className="size-4" aria-hidden="true" /> Private access and instructions</summary>
            <div className="space-y-2">
              <p className="text-xs text-ink-secondary">Only confirmed cleaners get the address and access details. Edits apply to future posts.</p>
              <label className="owner-label">Door or gate code
                <input autoComplete="off" value={gateCode} maxLength={FIELD_LIMITS.gateCode} onChange={e => setCode(e.target.value)} />
              </label>
              <label className="owner-label">Entry, parking and supplies
                <textarea rows={2} value={accessNotes} maxLength={FIELD_LIMITS.accessNotes} onChange={e => setNotes(e.target.value)} />
              </label>
            </div>
          </details>
        </fieldset>
        <footer className="owner-footer shrink-0 bg-surface-solid border-t border-line">
          {error && <p role="alert" className="text-xs text-danger mb-2">{error}</p>}
          <div className="flex items-center justify-end gap-2">
            <button type="submit" value="save" disabled={busy} className={initial ? 'owner-button primary' : 'owner-button'}>
              {busy ? 'Saving…' : initial ? 'Save changes' : 'Save'}
            </button>
            {!initial && <button type="submit" value="post" disabled={busy} className="owner-button primary">Save and start a job</button>}
          </div>
        </footer>
      </form>
    </div>
  );
}
