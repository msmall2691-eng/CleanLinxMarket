import { ownerFeedback } from '../../lib/setupFeedback';
import { postPreview, previewSize } from '../../lib/postPreview';
import { MarketGuide, useMarket } from '../MarketGuide';
import { useEffect, useState } from 'react';
import { OnboardingProgress } from './OnboardingProgress';
import { SetupHeader } from './SetupHeader';
import { createProperty } from '../../services/linxFirestore';
import { TownInput, isValidTownValue } from '../TownInput';
import { FIELD_LIMITS } from '../../types/linx';
import { hostTypeForPropertyType } from '../../lib/onboarding';
import type { PropertyType } from '../../types/linx';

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
  hostName,
  onDone,
  startWithSync,
  setHostType,
  onSignOut,
}: HostSetupScreenProps) {
  const [preview] = useState(() => (startWithSync ? undefined : postPreview()));
  const [zip, setZip] = useState(preview?.zip || '');
  const [useSync, setUseSync] = useState(!!startWithSync);
  const [propertyType, setPropertyType] = useState<PropertyType>(
    initialHostType === 'str_host' ? 'airbnb_str' : 'residential',
  );
  const [name, setName] = useState('');
  const [town, setTown] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [beds, setBeds] = useState(preview?.beds ?? 2);
  const [baths, setBaths] = useState(preview?.baths ?? 1);
  const [sqft, setSqft] = useState(preview ? previewSize(preview.beds) : 1200);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isStr = propertyType === 'airbnb_str';

  const address =
    streetAddress.trim() +
    (zip && !/\b\d{5}(-\d{4})?$/.test(streetAddress.trim()) ? ' ' + zip : '');
  const guide = useMarket(
    address,
    town,
    beds,
    baths,
    sqft,
    isStr ? 'turnover' : propertyType === 'commercial' ? 'commercial' : 'standard',
  );
  const [manualTown, editTown] = useState(false);
  useEffect(() => {
    if (!manualTown) setTown(guide.area?.town || '');
  }, [manualTown, guide.area]);
  const hint = ownerFeedback(streetAddress, isValidTownValue(town), zip, address, sqft);
  const progress = hint ? (streetAddress.trim() || isValidTownValue(town) ? 0.5 : 0) : 1;
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hint || saving) return;
    setSaving(true);
    setError(null);
    try {
      await setHostType(hostTypeForPropertyType(propertyType));
      await createProperty(hostId, {
        name:
          name.trim() ||
          (isStr ? 'My Rental' : propertyType === 'commercial' ? 'My Office' : 'My Home'),
        town: town.trim(),
        streetAddress: address,
        gateCode: '',
        accessNotes: '',
        beds,
        baths,
        sqft,
        propertyType,
        defaultPrice: guide.price,
      });
      onDone(isStr && useSync);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save property. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <SetupHeader onSignOut={onSignOut} />
      <div className="max-w-lg mx-auto px-4 py-5 sm:py-10">
        <div className="mb-8">
          <OnboardingProgress persona="host" current={2} stepProgress={progress} />
        </div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-ink mb-2">
          Where is the cleaning?
        </h2>
        <p className="text-sm text-ink-secondary mb-6">
          We’ll save this property for next time. Only your hired cleaner sees the address.
        </p>

        <form onSubmit={handleSave} className="soft-card rounded-3xl p-5 sm:p-6 space-y-4">
          <div>
            <label
              htmlFor="setup-street"
              className="block text-xs font-semibold text-ink-secondary mb-1"
            >
              Street address *
            </label>
            <input
              id="setup-street"
              required
              type="text"
              autoComplete="street-address"
              maxLength={FIELD_LIMITS.streetAddress - (zip ? 6 : 0)}
              value={streetAddress}
              onChange={(e) => {
                setStreetAddress(e.target.value);
                const pasted = e.target.value.trim().match(/\b(\d{5})(?:-\d{4})?$/);
                if (preview && pasted && e.target.value.includes(' ')) setZip(pasted[1]);
              }}
              placeholder={preview ? '12 Harbor Rd' : '12 Harbor Rd, Portland, ME 04101'}
              className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
            />
            <p className="text-xs text-ink-muted mt-1">
              {preview
                ? 'Check the town and size from your estimate.'
                : 'Include your ZIP to look up the town and local pricing.'}
            </p>
          </div>

          {preview && (
            <label className="block text-sm">
              ZIP code (optional)
              <input
                className="block w-full rounded-xl bg-surface-solid border border-line p-3"
                value={zip}
                readOnly={/\s\d{5}(-\d{4})?$/.test(streetAddress.trim())}
                pattern="[0-9]{5}"
                inputMode="numeric"
                autoComplete="postal-code"
                onChange={(e) => setZip(e.target.value.replace(/\D/g, '').slice(0, 5))}
              />
            </label>
          )}
          <div>
            <label
              htmlFor="setup-town"
              className="block text-xs font-semibold text-ink-secondary mb-1"
            >
              Town *
            </label>
            <TownInput
              id="setup-town"
              required
              value={town}
              onChange={(x) => {
                editTown(true);
                setTown(x);
              }}
            />
          </div>

          <details className="space-y-3" open={!preview || undefined}>
            <summary className="cursor-pointer text-sm font-semibold text-accent">
              {isStr ? 'Vacation rental' : propertyType === 'commercial' ? 'Office' : 'Home'} ·{' '}
              {beds} bed · {baths} bath · {sqft} sq ft · Edit
            </summary>
            <div>
              <label
                htmlFor="setup-property-type"
                className="block text-xs font-semibold text-ink-secondary mb-1"
              >
                Property type
              </label>
              <select
                id="setup-property-type"
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value as PropertyType)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              >
                <option value="airbnb_str">Short-term rental (Airbnb, VRBO)</option>
                <option value="residential">Residential home</option>
                <option value="commercial">Commercial / Office</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="setup-beds"
                  className="block text-xs font-semibold text-ink-secondary mb-1"
                >
                  Beds
                </label>
                <input
                  id="setup-beds"
                  type="number"
                  min={0}
                  max={20}
                  value={beds}
                  onChange={(e) => setBeds(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
                />
              </div>
              <div>
                <label
                  htmlFor="setup-baths"
                  className="block text-xs font-semibold text-ink-secondary mb-1"
                >
                  Baths
                </label>
                <input
                  id="setup-baths"
                  type="number"
                  min={0}
                  max={20}
                  value={baths}
                  onChange={(e) => setBaths(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
                />
              </div>
              <div>
                <label
                  htmlFor="setup-sq-ft"
                  className="block text-xs font-semibold text-ink-secondary mb-1"
                >
                  Sq ft
                </label>
                <input
                  id="setup-sq-ft"
                  type="number"
                  min={150}
                  max={30000}
                  value={sqft}
                  onChange={(e) => setSqft(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="setup-property-name"
                className="block text-xs font-semibold text-ink-secondary mb-1"
              >
                Property nickname (optional)
              </label>
              <input
                id="setup-property-name"
                type="text"
                maxLength={FIELD_LIMITS.propertyName}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  isStr
                    ? 'Beach House on Harbor'
                    : propertyType === 'commercial'
                      ? 'Main Street Office'
                      : 'My Home'
                }
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
          </details>
          {!hint && <MarketGuide guide={guide} />}

          {isStr && (
            <fieldset className="space-y-2 text-sm">
              <legend className="font-semibold">How would you like to start?</legend>
              <label className="flex gap-2">
                <input
                  type="radio"
                  checked={!useSync}
                  onChange={() => setUseSync(false)}
                  name="firstJob"
                />
                Post one cleaning or a repeating plan
              </label>
              <label className="flex gap-2">
                <input
                  type="radio"
                  checked={useSync}
                  onChange={() => setUseSync(true)}
                  name="firstJob"
                />
                Sync Airbnb or Vrbo checkouts with iCal
              </label>
            </fieldset>
          )}
          {error && (
            <p
              role="alert"
              className="text-sm text-danger bg-danger-soft border border-danger-line rounded-xl px-4 py-2"
            >
              {error}
            </p>
          )}

          <p id="setup-hint" role="status" className="text-sm text-ink-secondary">
            {saving ? 'Saving…' : hint}
          </p>
          <button
            aria-describedby="setup-hint"
            type="submit"
            disabled={saving || !!hint}
            className="w-full py-3 rounded-full bg-cta hover:bg-cta-hover text-cta-ink font-semibold text-sm shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            {saving
              ? 'Saving...'
              : isStr && useSync
                ? 'Save & connect calendar'
                : 'Save & review first job'}
          </button>
        </form>
      </div>
    </div>
  );
}
