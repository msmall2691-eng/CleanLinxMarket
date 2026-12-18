import { useState } from 'react';
import { OnboardingProgress } from './OnboardingProgress';
import { createProperty } from '../../services/linxFirestore';
import { NewEnglandTownOptions } from '../NewEnglandTownOptions';
import { FIELD_LIMITS } from '../../types/linx';
import type { PropertyType } from '../../types/linx';

interface HostSetupScreenProps {
  hostId: string;
  hostName: string;
  onDone: () => void;
  setHostType: (ht: 'str_host' | 'residential') => Promise<void>;
}

export function HostSetupScreen({ hostId, hostName, onDone, setHostType }: HostSetupScreenProps) {
  const [propertyType, setPropertyType] = useState<PropertyType>('airbnb_str');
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
    if (!town.trim() || !streetAddress.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await setHostType(isStr ? 'str_host' : 'residential');
      await createProperty(hostId, {
        name: name.trim() || (isStr ? 'My Rental' : 'My Home'),
        town: town.trim(),
        streetAddress: streetAddress.trim(),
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

  return (
    <div className="max-w-lg mx-auto px-4 py-12">
      <div className="mb-8">
        <OnboardingProgress persona="host" current={2} />
      </div>
      <h2 className="font-display text-2xl font-bold tracking-tight text-ink mb-2">Set up your first property</h2>
      <p className="text-sm text-ink-secondary mb-8">
        Tell us about the place you need cleaned. Only the cleaner you hire sees the street address. You can add a gate code and access notes later.
      </p>

      <form onSubmit={handleSave} className="soft-card rounded-3xl p-6 space-y-5">
        <div>
          <label className="block text-xs font-semibold text-ink-secondary mb-1">Property type</label>
          <select
            value={propertyType}
            onChange={(e) => setPropertyType(e.target.value as PropertyType)}
            className="w-full px-3.5 py-2.5 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
          >
            <option value="airbnb_str">Short-term rental (Airbnb, VRBO)</option>
            <option value="residential">Residential home</option>
            <option value="commercial">Commercial / Office</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink-secondary mb-1">Property name</label>
          <input
            type="text"
            maxLength={FIELD_LIMITS.propertyName}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={isStr ? 'Beach House on Harbor' : 'My Home'}
            className="w-full px-3.5 py-2.5 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink-secondary mb-1">Town *</label>
          <select
            required
            value={town}
            onChange={(e) => setTown(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
          >
            <option value="">Select a town</option>
            <NewEnglandTownOptions />
          </select>
        </div>

        <div>
          <label htmlFor="setup-street" className="block text-xs font-semibold text-ink-secondary mb-1">Street address *</label>
          <input
            id="setup-street"
            type="text"
            required
            autoComplete="street-address"
            maxLength={FIELD_LIMITS.streetAddress}
            value={streetAddress}
            onChange={(e) => setStreetAddress(e.target.value)}
            placeholder="12 Harbor Rd"
            className="w-full px-3.5 py-2.5 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
          />
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1">Beds</label>
            <input
              type="number"
              min={0}
              max={20}
              value={beds}
              onChange={(e) => setBeds(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1">Baths</label>
            <input
              type="number"
              min={0}
              max={20}
              value={baths}
              onChange={(e) => setBaths(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink-secondary mb-1">Sq ft</label>
            <input
              type="number"
              min={150}
              max={30000}
              value={sqft}
              onChange={(e) => setSqft(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
            />
          </div>
        </div>

        {error && (
          <p className="text-sm text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{error}</p>
        )}

        <button
          type="submit"
          disabled={saving || !town.trim()}
          className="w-full py-3 rounded-xl bg-cta text-cta-ink font-semibold text-sm shadow-sm hover:opacity-90 transition disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save & continue'}
        </button>
      </form>
    </div>
  );
}
