import { useState } from 'react';
import { OnboardingProgress } from './OnboardingProgress';
import { saveCleanerProfile } from '../../services/linxFirestore';
import { NewEnglandTownOptions } from '../NewEnglandTownOptions';
import { DEFAULT_WEEKLY_AVAILABILITY } from '../../data/availability';

interface CleanerSetupScreenProps {
  uid: string;
  displayName: string;
  photoUrl: string;
  existsAlready: boolean;
  onDone: () => void;
}

export function CleanerSetupScreen({
  uid,
  displayName,
  photoUrl,
  existsAlready,
  onDone,
}: CleanerSetupScreenProps) {
  const [homeTown, setHomeTown] = useState('');
  const [serviceTowns, setServiceTowns] = useState<string[]>([]);
  const [hourlyRate, setHourlyRate] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleServiceTown = (town: string) => {
    setServiceTowns((prev) =>
      prev.includes(town) ? prev.filter((t) => t !== town) : [...prev, town]
    );
  };

  const canSubmit = homeTown.trim() && serviceTowns.length >= 1 && hourlyRate > 0;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    try {
      await saveCleanerProfile(uid, existsAlready, {
        displayName,
        photoUrl,
        homeTown: homeTown.trim(),
        serviceTowns,
        yearsExperience: 0,
        languages: ['English'],
        bringsSupplies: false,
        supplyNotes: '',
        bio: '',
        references: [],
        availability: DEFAULT_WEEKLY_AVAILABILITY,
        availabilityUpdatedAt: new Date().toISOString().slice(0, 10),
        hourlyGuide: hourlyRate,
        marketplaceActive: true,
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 py-12">
      <div className="mb-8">
        <OnboardingProgress persona="cleaner" current={2} />
      </div>
      <h2 className="font-display text-2xl font-bold tracking-tight text-ink mb-2">Set up your cleaner profile</h2>
      <p className="text-sm text-ink-secondary mb-8">
        Tell us where you work and your rate. You'll appear in search results once you save.
      </p>

      <form onSubmit={handleSave} className="soft-card rounded-3xl p-6 space-y-5">
        <div>
          <label className="block text-xs font-semibold text-ink-secondary mb-1">Home town *</label>
          <select
            required
            value={homeTown}
            onChange={(e) => setHomeTown(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
          >
            <option value="">Select your town</option>
            <NewEnglandTownOptions />
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink-secondary mb-1">
            Service towns * (select at least 1)
          </label>
          <div className="max-h-48 overflow-y-auto border border-line-strong rounded-xl p-3 bg-surface-solid/90 space-y-1">
            <select
              className="w-full px-2 py-1.5 text-sm bg-transparent border-none text-ink-secondary"
              value=""
              onChange={(e) => {
                if (e.target.value && !serviceTowns.includes(e.target.value)) {
                  setServiceTowns((prev) => [...prev, e.target.value]);
                }
              }}
            >
              <option value="">Add a town...</option>
              <NewEnglandTownOptions />
            </select>
            {serviceTowns.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {serviceTowns.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cta/10 text-cta text-xs font-medium"
                  >
                    {t}
                    <button
                      type="button"
                      onClick={() => toggleServiceTown(t)}
                      className="hover:text-red-500 cursor-pointer"
                    >
                      &times;
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink-secondary mb-1">
            Hourly rate * ($/hr)
          </label>
          <input
            type="number"
            required
            min={15}
            max={300}
            value={hourlyRate || ''}
            onChange={(e) => setHourlyRate(Number(e.target.value))}
            placeholder="45"
            className="w-full px-3.5 py-2.5 text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
          />
        </div>

        {error && (
          <p className="text-sm text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{error}</p>
        )}

        <button
          type="submit"
          disabled={saving || !canSubmit}
          className="w-full py-3 rounded-xl bg-cta text-cta-ink font-semibold text-sm shadow-sm hover:opacity-90 transition disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save & go live'}
        </button>
      </form>
    </div>
  );
}
