import { useState } from 'react';
import { ArrowRight, ChevronDown, X } from 'lucide-react';
import { cleanerFeedback } from '../../lib/setupFeedback';
import { cleanerPreviewTown, rememberCleanerTown } from '../../lib/cleanerPreview';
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
  const [suggestion] = useState(() => initialProfile?.homeTown ? '' : cleanerPreviewTown());
  const [homeTown, setHomeTown] = useState(initialProfile?.homeTown || suggestion);
  const [serviceTowns, setServiceTowns] = useState<string[]>(
    () => initialProfile?.serviceTowns?.filter((t) => t !== initialProfile.homeTown) || [],
  );
  const [serviceTownDraft, setServiceTownDraft] = useState('');
  const [hourlyRate, setHourlyRate] = useState<number>(initialProfile?.hourlyGuide || 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draft = serviceTownDraft.trim();
  const towns = [...new Set(
    [homeTown, ...serviceTowns, draft].filter((t) => t.trim()).map(formatTownValue),
  )];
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
      // A setup edit must leave any saved bio, hours and booking mode intact.
      await saveCleanerSetup({
        existsAlready,
        displayName,
        photoUrl,
        homeTown: formatTownValue(homeTown),
        serviceTowns: towns,
        hourlyGuide: hourlyRate,
        marketplaceActive: true,
      });
      rememberCleanerTown(null);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="join-page" data-path="cleaner">
      <SetupHeader onSignOut={onSignOut} />
      <main className="join-area">
        <div className="join-sheet">
          <OnboardingProgress persona="cleaner" current={2} stepProgress={progress} />
          <h1>Where do you clean?</h1>
          <p className="text-sm text-ink-secondary mt-2">
            Set your area and rate to browse jobs. Next: ID check and payouts, then you can claim jobs.
          </p>
          <form onSubmit={handleSave}>
            <div>
              <label htmlFor="cleaner-setup-home-town">Home town and state</label>
              <TownInput
                id="cleaner-setup-home-town"
                required
                value={homeTown}
                onChange={setHomeTown}
                placeholder="Portland, ME"
              />
              {suggestion && homeTown === suggestion && (
                <p className="text-xs text-ink-secondary mt-1.5">From your search. You can change it here.</p>
              )}
            </div>
            <div>
              <label htmlFor="setup-hourly-rate">Hourly rate ($)</label>
              <input
                id="setup-hourly-rate"
                type="number"
                inputMode="numeric"
                required
                min={15}
                max={300}
                value={hourlyRate || ''}
                onChange={(e) => setHourlyRate(Number(e.target.value))}
                placeholder="Enter your rate"
              />
            </div>
            <details className="join-more">
              <summary className="flex justify-between items-center gap-2 text-sm font-semibold">
                <span>Other towns you serve {towns.length > 1 ? '(' + (towns.length - 1) + ')' : '(optional)'}</span>
                <ChevronDown className="size-4 text-ink-secondary" aria-hidden="true" />
              </summary>
              <p className="text-sm text-ink-secondary mt-2 mb-2.5">
                Your home town is included. Select another town or type it and press Enter.
              </p>
              <TownInput
                id="cleaner-setup-service-town"
                aria-label="Add a service town"
                value={serviceTownDraft}
                onChange={setServiceTownDraft}
                onPick={(town) => {
                  if (town === formatTownValue(homeTown)) return;
                  setServiceTowns((prev) => (prev.includes(town) ? prev : [...prev, town]));
                }}
                placeholder="Biddeford, ME"
              />
              {serviceTowns.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {serviceTowns.map((t) => (
                    <button
                      type="button"
                      key={t}
                      onClick={() => setServiceTowns((prev) => prev.filter((item) => item !== t))}
                      aria-label={`Remove ${t}`}
                      className="inline-flex items-center gap-1.5 min-h-9 px-2.5 rounded-lg bg-accent-soft text-ink text-xs font-medium hover:bg-danger-soft"
                    >
                      {t} <X className="size-3.5 shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </details>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <p id="setup-hint" role="status" className="text-sm text-ink-secondary">
              {saving ? 'Saving…' : hint}
            </p>
            <button
              aria-describedby="setup-hint"
              type="submit"
              disabled={saving || !!hint}
              className="join-next"
            >
              {saving ? 'Saving…' : 'Save & browse jobs'}
              {!saving && <ArrowRight className="size-4" aria-hidden="true" />}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
