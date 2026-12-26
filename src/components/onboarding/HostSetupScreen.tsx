import { useState } from 'react';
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
  onDone: () => void;
  setHostType: (ht: 'str_host' | 'residential') => Promise<void>;
  onSignOut: () => void;
}

export function HostSetupScreen({
  initialHostType,
  hostId,
  hostName,
  onDone,
  setHostType,
  onSignOut,
}: HostSetupScreenProps) {
  const [showWelcome, setShowWelcome] = useState(true);
  const [propertyType, setPropertyType] = useState<PropertyType>(initialHostType === 'str_host' ? 'airbnb_str' : 'residential');
  const [name, setName] = useState('');
  const [town, setTown] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [beds, setBeds] = useState(2);
  const [baths, setBaths] = useState(1);
  const [sqft, setSqft] = useState(1200);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isStr = propertyType === 'airbnb_str';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidTownValue(town)) return;
    setSaving(true);
    setError(null);
    try {
      await setHostType(hostTypeForPropertyType(propertyType));
      await createProperty(hostId, {
        name: name.trim() || (isStr ? 'My Rental' : propertyType === 'commercial' ? 'My Office' : 'My Home'),
        town: town.trim(),
        streetAddress: streetAddress.trim() || '',
        gateCode: '',
        accessNotes: '',
        beds,
        baths,
        sqft,
        propertyType,
        defaultPrice: isStr ? 180 : 120,
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save property. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (showWelcome) {
    return (
      <div className="min-h-screen bg-canvas text-ink">
        <SetupHeader onSignOut={onSignOut} />
        <div className="max-w-lg mx-auto px-4 py-8 sm:py-12 text-center">
          <div className="mb-6">
            <OnboardingProgress persona="host" current={1} />
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink mb-3">
            Welcome, {hostName.split(' ')[0]}!
          </h1>
          <p className="text-base text-ink-secondary mb-8 max-w-sm mx-auto">
            Let's get your first property set up so cleaners can find you. It takes about 2 minutes.
          </p>
          <div className="soft-card rounded-3xl p-6 text-left space-y-4 mb-8">
            <h3 className="text-sm font-semibold text-ink-secondary uppercase tracking-wider">What's next</h3>
            <ol className="space-y-3 text-sm text-ink">
              <li className="flex items-start gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-cta/10 text-cta text-xs font-bold flex items-center justify-center">1</span>
                <span>Add your first property (name, town, size)</span>
              </li>
              <li className="flex items-start gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-surface-muted text-ink-muted text-xs font-bold flex items-center justify-center">2</span>
                <span>Post a cleaning job</span>
              </li>
              <li className="flex items-start gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-surface-muted text-ink-muted text-xs font-bold flex items-center justify-center">3</span>
                <span>Review cleaner bids and hire</span>
              </li>
            </ol>
          </div>
          <button
            type="button"
            onClick={() => setShowWelcome(false)}
            className="w-full max-w-xs py-3 rounded-full bg-cta hover:bg-cta-hover text-cta-ink font-semibold text-sm shadow-sm active:scale-[0.98] transition-all cursor-pointer"
          >
            Let's go
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <SetupHeader onSignOut={onSignOut} />
      <div className="max-w-lg mx-auto px-4 py-8 sm:py-12">
        <div className="mb-8">
          <OnboardingProgress persona="host" current={2} />
        </div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-ink mb-2">Set up your first property</h2>
        <p className="text-sm text-ink-secondary mb-6">
          Only the cleaner you hire sees the street address. You can add a gate code later.
        </p>

        <form onSubmit={handleSave} className="soft-card rounded-3xl p-6 space-y-5">
          <div>
            <label htmlFor="setup-property-type" className="block text-xs font-semibold text-ink-secondary mb-1">Property type</label>
            <select id="setup-property-type"
              value={propertyType}
              onChange={(e) => setPropertyType(e.target.value as PropertyType)}
              className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
            >
              <option value="airbnb_str">Short-term rental (Airbnb, VRBO)</option>
              <option value="residential">Residential home</option>
              <option value="commercial">Commercial / Office</option>
            </select>
          </div>

          <div>
            <label htmlFor="setup-property-name" className="block text-xs font-semibold text-ink-secondary mb-1">Property name</label>
            <input id="setup-property-name"
              type="text"
              maxLength={FIELD_LIMITS.propertyName}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isStr ? 'Beach House on Harbor' : propertyType === 'commercial' ? 'Main Street Office' : 'My Home'}
              className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
            />
          </div>

          <div>
            <label htmlFor="setup-town" className="block text-xs font-semibold text-ink-secondary mb-1">Town *</label>
            <TownInput id="setup-town" required value={town} onChange={setTown} />
          </div>

          <div>
            <label htmlFor="setup-street" className="block text-xs font-semibold text-ink-secondary mb-1">Street address</label>
            <input
              id="setup-street"
              type="text"
              autoComplete="street-address"
              maxLength={FIELD_LIMITS.streetAddress}
              value={streetAddress}
              onChange={(e) => setStreetAddress(e.target.value)}
              placeholder="12 Harbor Rd"
              className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
            />
            <p className="text-xs text-ink-muted mt-1">Optional now — you can add it when you post a job.</p>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label htmlFor="setup-beds" className="block text-xs font-semibold text-ink-secondary mb-1">Beds</label>
              <input id="setup-beds"
                type="number"
                min={0}
                max={20}
                value={beds}
                onChange={(e) => setBeds(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
            <div>
              <label htmlFor="setup-baths" className="block text-xs font-semibold text-ink-secondary mb-1">Baths</label>
              <input id="setup-baths"
                type="number"
                min={0}
                max={20}
                value={baths}
                onChange={(e) => setBaths(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
            <div>
              <label htmlFor="setup-sq-ft" className="block text-xs font-semibold text-ink-secondary mb-1">Sq ft</label>
              <input id="setup-sq-ft"
                type="number"
                min={150}
                max={30000}
                value={sqft}
                onChange={(e) => setSqft(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-sm text-danger bg-danger-soft border border-danger-line rounded-xl px-4 py-2">{error}</p>
          )}

          <button
            type="submit"
            disabled={saving || !isValidTownValue(town)}
            className="w-full py-3 rounded-full bg-cta hover:bg-cta-hover text-cta-ink font-semibold text-sm shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            {saving ? 'Saving...' : 'Save & continue'}
          </button>
        </form>
      </div>
    </div>
  );
}
