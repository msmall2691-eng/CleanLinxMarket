import { useState } from 'react';
import { ArrowRight, CalendarSync, ChevronDown } from 'lucide-react';
import { ownerFeedback } from '../../lib/setupFeedback';
import { postPreview, previewSize, rememberPreview } from '../../lib/postPreview';
import { MarketGuide, useMarket } from '../MarketGuide';
import { OnboardingProgress } from './OnboardingProgress';
import { SetupHeader } from './SetupHeader';
import { createProperty } from '../../services/linxFirestore';
import { TownInput, isValidTownValue, formatTownValue } from '../TownInput';
import { FIELD_LIMITS, type PropertyType } from '../../types/linx';
import { hostTypeForPropertyType } from '../../lib/onboarding';
import { splitSetupAddress } from './address';

interface HostSetupScreenProps {
  initialHostType: 'str_host' | 'residential';
  hostId: string;
  hostName: string;
  startWithSync?: boolean;
  onDone: (sync: boolean) => void;
  setHostType: (ht: 'str_host' | 'residential') => Promise<void>;
  onSignOut: () => void;
}

export function HostSetupScreen({
  initialHostType,
  hostId,
  onDone,
  startWithSync,
  setHostType,
  onSignOut,
}: HostSetupScreenProps) {
  const [preview] = useState(() => (startWithSync || postPreview()?.rental !== (initialHostType === 'str_host') ? undefined : postPreview()));
  const [zip, setZip] = useState(preview?.zip || '');
  const [useSync, setUseSync] = useState(!!startWithSync);
  const [propertyType, setPropertyType] = useState<PropertyType>(
    (startWithSync || (preview?.rental ?? initialHostType === 'str_host')) ? 'airbnb_str' : 'residential',
  );
  const [name, setName] = useState('');
  const [manualTown, setManualTown] = useState<string>();
  const [streetAddress, setStreetAddress] = useState('');
  const [beds, setBeds] = useState(preview?.beds ?? 2);
  const [baths, setBaths] = useState(preview?.baths ?? 1);
  const [sqft, setSqft] = useState(preview ? previewSize(preview.beds) : 1200);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isStr = propertyType === 'airbnb_str';
  const isOffice = propertyType === 'commercial';
  const sync = isStr && useSync;
  const defaultName = isStr ? 'My Rental' : isOffice ? 'My Office' : 'My Home';

  // A pasted full address or postal autofill can supply multiple fields at once.
  // Never request a lookup on a private street or save the ZIP twice.
  const pasted = splitSetupAddress(streetAddress);
  const postal = pasted.zip ? pasted.zip + pasted.extension : zip;
  const address = [pasted.street.trim(), postal].filter(Boolean).join(' ');
  const guide = useMarket(
    postal,
    pasted.town ?? manualTown ?? '',
    beds,
    baths,
    sqft,
    isStr ? 'turnover' : isOffice ? 'commercial' : 'standard',
  );
  const town = pasted.town ?? manualTown ?? guide.area?.town ?? '';
  const zipValid = !postal || /^\d{5}(-\d{4})?$/.test(postal);
  const hint = !zipValid
    ? 'Enter a five-digit ZIP or ZIP+4, or leave it blank.'
    : ownerFeedback(pasted.street, isValidTownValue(town), postal.slice(0, 5), address, sqft);
  const progress = hint ? (streetAddress.trim() || isValidTownValue(town) ? 0.5 : 0) : 1;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hint || saving) return;
    setSaving(true);
    setError(null);
    try {
      const hostType = hostTypeForPropertyType(propertyType);
      await createProperty(hostId, {
        name: name.trim() || defaultName,
        town: formatTownValue(town),
        streetAddress: address,
        gateCode: '',
        accessNotes: '',
        beds,
        baths,
        sqft,
        propertyType,
        defaultPrice: guide.price,
      });
      if (sync) rememberPreview(null);
      if (hostType !== initialHostType) await setHostType(hostType);
      else onDone(sync);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save property. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const sizes = (
    <div className="grid grid-cols-[1fr_1fr_1.3fr] gap-2">
      <div>
        <label htmlFor="setup-beds">Beds</label>
        <input
          id="setup-beds"
          inputMode="numeric"
          type="number"
          min={0}
          max={20}
          value={beds}
          onChange={(e) => setBeds(Number(e.target.value))}
        />
      </div>
      <div>
        <label htmlFor="setup-baths">Baths</label>
        <input
          id="setup-baths"
          inputMode="numeric"
          type="number"
          min={0}
          max={20}
          value={baths}
          onChange={(e) => setBaths(Number(e.target.value))}
        />
      </div>
      <div>
        <label htmlFor="setup-sq-ft">Sq ft</label>
        <input
          id="setup-sq-ft"
          inputMode="numeric"
          type="number"
          required
          min={150}
          max={30000}
          value={sqft || ''}
          onChange={(e) => setSqft(Number(e.target.value))}
        />
      </div>
    </div>
  );

  return (
    <div className="join-page" data-path={isStr ? 'rental' : 'home'}>
      <SetupHeader onSignOut={onSignOut} />
      <main className="join-area">
        <div className="join-sheet">
          <OnboardingProgress persona="host" current={2} stepProgress={progress} sync={sync} />
          <h1>{isStr ? 'Add your rental' : isOffice ? 'Add your office' : 'Add your home'}</h1>
          <p className="text-sm text-ink-secondary mt-2">
            Save these details once. Only a hired cleaner sees your street address.
          </p>
          <form onSubmit={handleSave}>
            <div>
              <label htmlFor="setup-street">Street address</label>
              <input
                id="setup-street"
                required
                type="text"
                autoComplete="street-address"
                maxLength={FIELD_LIMITS.streetAddress}
                value={streetAddress}
                onChange={(e) => setStreetAddress(e.target.value)}
                onBlur={() => {
                  if (!pasted.zip) return;
                  setStreetAddress(pasted.street);
                  setZip(postal);
                  if (pasted.town) setManualTown(pasted.town);
                }}
                placeholder="12 Harbor Rd"
              />
            </div>
            <div className="grid items-start gap-3 grid-cols-[minmax(6.7rem,0.48fr)_1fr]">
              <div>
                <label htmlFor="setup-zip">ZIP (optional)</label>
                <input
                  id="setup-zip"
                  value={postal}
                  autoComplete="postal-code"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="04101"
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 9);
                    setZip(digits.length > 5 ? digits.slice(0, 5) + '-' + digits.slice(5) : digits);
                  }}
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="setup-town">Town and state</label>
                <TownInput
                  id="setup-town"
                  required
                  placeholder="Portland, ME"
                  value={town}
                  onChange={setManualTown}
                />
              </div>
            </div>
            {!preview && sizes}
            <details className="join-more space-y-3">
              <summary className="flex justify-between items-center gap-2 text-sm">
                <span className="min-w-0 break-words">
                  <span className="block font-semibold text-ink">
                    {preview ? 'Property details' : 'Type and nickname'}
                  </span>
                  <span className="text-xs text-ink-secondary">
                    {preview
                      ? `${beds} bed · ${baths} bath · ${sqft.toLocaleString('en-US')} sq ft`
                      : name.trim() || defaultName}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-accent">
                  Edit <ChevronDown className="size-4" aria-hidden="true" />
                </span>
              </summary>
              <div>
                <label htmlFor="setup-property-type">Property type</label>
                <select
                  id="setup-property-type"
                  value={propertyType}
                  onChange={(e) => setPropertyType(e.target.value as PropertyType)}
                >
                  <option value="airbnb_str">Vacation rental</option>
                  <option value="residential">Home</option>
                  <option value="commercial">Commercial / Office</option>
                </select>
              </div>
              {preview && sizes}
              <div>
                <label htmlFor="setup-property-name">Property nickname (optional)</label>
                <input
                  id="setup-property-name"
                  type="text"
                  maxLength={FIELD_LIMITS.propertyName}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={defaultName}
                />
              </div>
            </details>
            {!hint && !sync && <MarketGuide guide={guide} />}
            {isStr && (
              <label className="flex items-start gap-2.5 text-sm cursor-pointer">
                <input type="checkbox" checked={useSync} onChange={(e) => setUseSync(e.target.checked)} />
                <span>
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    Sync checkouts with iCal
                    <CalendarSync aria-hidden="true" className="size-4 text-accent" />
                  </span>
                  <span className="block text-xs text-ink-secondary">
                    {sync
                      ? 'Next, connect your Airbnb or Vrbo calendar. You can review the plan before subscribing.'
                      : 'Leave off to post a single or repeating job.'}
                  </span>
                </span>
              </label>
            )}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <p id="setup-hint" role="status" className="text-sm text-ink-secondary">
              {saving ? 'Saving…' : hint}
            </p>
            <button
              className="join-next"
              aria-describedby="setup-hint"
              type="submit"
              disabled={saving || !!hint}
            >
              {saving ? 'Saving…' : sync ? 'Save & connect calendar' : 'Save & review first job'}
              {!saving && <ArrowRight className="size-4" aria-hidden="true" />}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
