import { cleanerFeedback } from '../../lib/setupFeedback';
import { useState } from 'react';
import { OnboardingProgress } from './OnboardingProgress';
import { SetupHeader } from './SetupHeader';
import { saveCleanerSetup } from '../../services/linxFirestore';
import { TownInput, isValidTownValue, formatTownValue } from '../TownInput';

interface CleanerSetupScreenProps {
  uid?: string;
  initialProfile?: { homeTown: string; serviceTowns: string[]; hourlyGuide: number } | null;
  displayName: string;
  photoUrl: string;
  existsAlready: boolean;
  onDone: () => void;
  onSignOut: () => void;
}

export function CleanerSetupScreen({
  initialProfile,
  displayName,
  photoUrl,
  existsAlready,
  onDone,
  onSignOut,
}: CleanerSetupScreenProps) {
  const [homeTown, setHomeTown] = useState(initialProfile?.homeTown || '');
  const [serviceTowns, setServiceTowns] = useState<string[]>(
    () => initialProfile?.serviceTowns?.filter((t) => t !== initialProfile.homeTown) || [],
  );
  const [serviceTownDraft, setServiceTownDraft] = useState('');
  const [hourlyRate, setHourlyRate] = useState<number>(initialProfile?.hourlyGuide || 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleServiceTown = (town: string) => {
    setServiceTowns((prev) =>
      prev.includes(town) ? prev.filter((t) => t !== town) : [...prev, town],
    );
  };

  const draft = serviceTownDraft.trim();
  const towns = [
    ...new Set([homeTown, ...serviceTowns, draft].filter((t) => t.trim()).map(formatTownValue)),
  ];
  const hint = cleanerFeedback(
    isValidTownValue(homeTown),
    !draft || isValidTownValue(draft),
    towns.length,
    hourlyRate,
  );
  const progress = hint ? (isValidTownValue(homeTown) || hourlyRate >= 15 ? 0.5 : 0) : 1;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hint || saving) return;
    setSaving(true);
    setError(null);
    try {
      // Only the fields on this screen are saved, so an existing profile keeps its
      // bio, references, hours, experience, certifications and booking mode.
      await saveCleanerSetup({
        existsAlready,
        displayName,
        photoUrl,
        homeTown: formatTownValue(homeTown),
        serviceTowns: towns,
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
      <div className="max-w-lg mx-auto px-4 py-5 sm:py-10">
        <div className="mb-8">
          <OnboardingProgress persona="cleaner" current={2} stepProgress={progress} />
        </div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-ink mb-2">
          Where do you clean?
        </h2>
        <p className="text-sm text-ink-secondary mb-6">
          Add your town and rate. Next: ID check and payouts, then you can claim jobs.
        </p>

        <form onSubmit={handleSave} className="soft-card rounded-3xl p-5 sm:p-6 space-y-4">
          <div>
            <label
              htmlFor="cleaner-setup-home-town"
              className="block text-xs font-semibold text-ink-secondary mb-1"
            >
              Where are you based?
            </label>
            <TownInput
              id="cleaner-setup-home-town"
              required
              value={homeTown}
              onChange={setHomeTown}
            />
          </div>

          <div>
            <label
              htmlFor="cleaner-setup-service-town"
              className="block text-xs font-semibold text-ink-secondary mb-1"
            >
              Other towns you serve (optional)
            </label>
            <p className="text-sm text-ink-secondary mb-2">
              Your home town is included automatically.
            </p>
            <div className="border border-line-strong rounded-xl p-3 bg-surface-solid/90 space-y-1">
              <TownInput
                id="cleaner-setup-service-town"
                value={serviceTownDraft}
                onChange={setServiceTownDraft}
                onPick={(town) => {
                  setServiceTowns((prev) => (prev.includes(town) ? prev : [...prev, town]));
                }}
                placeholder="Add a town, like Biddeford, ME"
                inputClassName="w-full px-2 py-1.5 text-base sm:text-sm bg-transparent border-none text-ink placeholder:text-ink-muted"
              />
              {draft && !isValidTownValue(draft) && (
                <p className="text-sm text-ink-muted">
                  Enter a town and state, like Saco, ME, or leave this blank.
                </p>
              )}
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
            <label
              htmlFor="setup-hourly-rate"
              className="block text-xs font-semibold text-ink-secondary mb-1"
            >
              Hourly rate * ($/hr)
            </label>
            <input
              id="setup-hourly-rate"
              type="number"
              required
              min={15}
              max={300}
              value={hourlyRate || ''}
              onChange={(e) => {
                const v = Number(e.target.value);
                setHourlyRate(v);
              }}
              placeholder="Enter your rate"
              className={`w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border rounded-xl text-ink ${
                hourlyRate > 0 && (hourlyRate < 15 || hourlyRate > 300)
                  ? 'border-danger'
                  : 'border-line-strong'
              }`}
            />
            <p className="text-xs text-ink-muted mt-1">You can change this rate later.</p>
          </div>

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
            {saving ? 'Saving...' : 'Save & continue'}
          </button>
        </form>
      </div>
    </div>
  );
}
