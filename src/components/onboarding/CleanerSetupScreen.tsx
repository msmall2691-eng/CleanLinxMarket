import { useState } from 'react';
import { OnboardingProgress } from './OnboardingProgress';
import { SetupHeader } from './SetupHeader';
import { saveCleanerSetup } from '../../services/linxFirestore';
import { TownInput, isValidTownValue } from '../TownInput';

interface CleanerSetupScreenProps {
  uid?: string;
  displayName: string;
  photoUrl: string;
  existsAlready: boolean;
  onDone: () => void;
  onSignOut: () => void;
}

export function CleanerSetupScreen({
  displayName,
  photoUrl,
  existsAlready,
  onDone,
  onSignOut,
}: CleanerSetupScreenProps) {
  const [showWelcome, setShowWelcome] = useState(true);
  const [homeTown, setHomeTown] = useState('');
  const [serviceTowns, setServiceTowns] = useState<string[]>([]);
  const [serviceTownDraft, setServiceTownDraft] = useState('');
  const [hourlyRate, setHourlyRate] = useState<number>(35);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleServiceTown = (town: string) => {
    setServiceTowns((prev) =>
      prev.includes(town) ? prev.filter((t) => t !== town) : [...prev, town]
    );
  };

  const canSubmit = isValidTownValue(homeTown) && serviceTowns.length >= 1 && hourlyRate >= 15 && hourlyRate <= 300;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    try {
      // Only the fields on this screen are saved, so an existing profile keeps its
      // bio, references, hours, experience, certifications and booking mode.
      await saveCleanerSetup({
        existsAlready,
        displayName,
        photoUrl,
        homeTown: homeTown.trim(),
        serviceTowns,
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

  if (showWelcome) {
    return (
      <div className="min-h-screen bg-canvas text-ink">
        <SetupHeader onSignOut={onSignOut} />
        <div className="max-w-lg mx-auto px-4 py-8 sm:py-12 text-center">
          <div className="mb-6">
            <OnboardingProgress persona="cleaner" current={1} />
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink mb-3">
            Welcome, {displayName.split(' ')[0]}!
          </h1>
          <p className="text-base text-ink-secondary mb-8 max-w-sm mx-auto">
            Let's set up your profile so hosts can find you. Takes about 2 minutes.
          </p>
          <div className="soft-card rounded-3xl p-6 text-left space-y-4 mb-8">
            <h3 className="text-sm font-semibold text-ink-secondary uppercase tracking-wider">What's next</h3>
            <ol className="space-y-3 text-sm text-ink">
              <li className="flex items-start gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-cta/10 text-cta text-xs font-bold flex items-center justify-center">1</span>
                <span>Add your home town, service area, and rate</span>
              </li>
              <li className="flex items-start gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-surface-muted text-ink-muted text-xs font-bold flex items-center justify-center">2</span>
                <span>Verify your ID (keeps everyone safe)</span>
              </li>
              <li className="flex items-start gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-surface-muted text-ink-muted text-xs font-bold flex items-center justify-center">3</span>
                <span>Set up payouts and start claiming jobs</span>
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
          <OnboardingProgress persona="cleaner" current={2} />
        </div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-ink mb-2">Set up your cleaner profile</h2>
        <p className="text-sm text-ink-secondary mb-6">
          Add where you work and your rate. Next: ID check and payouts, then you can claim jobs.
        </p>

        <form onSubmit={handleSave} className="soft-card rounded-3xl p-6 space-y-5">
          <div>
            <label htmlFor="cleaner-setup-home-town" className="block text-xs font-semibold text-ink-secondary mb-1">Home town *</label>
            <TownInput
              id="cleaner-setup-home-town"
              required
              value={homeTown}
              onChange={setHomeTown}
            />
          </div>

          <div>
            <label htmlFor="cleaner-setup-service-town" className="block text-xs font-semibold text-ink-secondary mb-1">
              Service towns * (add at least 1)
            </label>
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
              {isValidTownValue(homeTown) && !serviceTowns.includes(homeTown.trim()) && (
                <button type="button" className="text-sm font-semibold text-accent py-2"
                  onClick={() => toggleServiceTown(homeTown.trim())}>
                  + Add {homeTown.trim()} as a service town
                </button>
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
            <label htmlFor="setup-hourly-rate" className="block text-xs font-semibold text-ink-secondary mb-1">
              Hourly rate * ($/hr)
            </label>
            <input id="setup-hourly-rate"
              type="number"
              required
              min={15}
              max={300}
              value={hourlyRate || ''}
              onChange={(e) => {
                const v = Number(e.target.value);
                setHourlyRate(v);
              }}
              placeholder="35"
              className={`w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border rounded-xl text-ink ${
                hourlyRate > 0 && (hourlyRate < 15 || hourlyRate > 300) ? 'border-danger' : 'border-line-strong'
              }`}
            />
            {hourlyRate > 0 && (hourlyRate < 15 || hourlyRate > 300) && (
              <p className="text-xs text-danger mt-1">Enter a rate between $15 and $300 per hour.</p>
            )}
            <p className="text-xs text-ink-muted mt-1">Most New England cleaners charge $30–$50/hr. You can change this anytime.</p>
          </div>

          {error && (
            <p role="alert" className="text-sm text-danger bg-danger-soft border border-danger-line rounded-xl px-4 py-2">{error}</p>
          )}

          <button
            type="submit"
            disabled={saving || !canSubmit}
            className="w-full py-3 rounded-full bg-cta hover:bg-cta-hover text-cta-ink font-semibold text-sm shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            {saving ? 'Saving...' : 'Save & continue'}
          </button>
        </form>
      </div>
    </div>
  );
}
