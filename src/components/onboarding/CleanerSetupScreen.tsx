import { useState } from 'react';
import { OnboardingProgress } from './OnboardingProgress';
import { SetupHeader } from './SetupHeader';
import { saveCleanerProfile } from '../../services/linxFirestore';
import { NewEnglandTownOptions } from '../NewEnglandTownOptions';
import { DEFAULT_WEEKLY_AVAILABILITY } from '../../data/availability';

interface CleanerSetupScreenProps {
  uid: string;
  displayName: string;
  photoUrl: string;
  existsAlready: boolean;
  onDone: () => void;
  onSignOut: () => void;
}

export function CleanerSetupScreen({
  uid,
  displayName,
  photoUrl,
  existsAlready,
  onDone,
  onSignOut,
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
    <div className="min-h-screen bg-canvas text-ink">
      <SetupHeader onSignOut={onSignOut} />
      <div className="max-w-lg mx-auto px-4 py-8 sm:py-12">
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
              className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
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
                className="w-full px-2 py-1.5 text-base sm:text-sm bg-transparent border-none text-ink-secondary"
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
                      className="inline-flex items-center gap-0.5 pl-3 pr-0.5 py-0.5 rounded-full bg-cta/10 text-cta text-xs font-medium"
                    >
                      {t}
                      <button
                        type="button"
                        onClick={() => toggleServiceTown(t)}
                        aria-label={`Remove ${t}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-full text-base leading-none hover:text-danger hover:bg-danger-soft transition-colors cursor-pointer"
                      >
                        <span aria-hidden="true">&times;</span>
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
              className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-danger bg-danger-soft border border-danger-line rounded-xl px-4 py-2">{error}</p>
          )}

          <button
            type="submit"
            disabled={saving || !canSubmit}
            className="w-full py-3 rounded-full bg-cta hover:bg-cta-hover text-cta-ink font-semibold text-sm shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            {saving ? 'Saving...' : 'Save & go live'}
          </button>
        </form>
      </div>
    </div>
  );
}
