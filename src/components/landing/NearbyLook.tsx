import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, Map, MapPin, ShieldCheck } from 'lucide-react';
import type { NearbyResult } from '../../../server/publicNearbyService';
import { CLEAN_TYPE_LABELS, type CleanType } from '../../types/linx';
import { buildApiUrl } from '../../lib/apiClient';
import { formatReadableDate } from '../../lib/ical';
import { AreaMap, pinsFor } from '../AreaMap';
import { TownInput, formatTownValue, isValidTownValue } from '../TownInput';
import type { WorkspacePersona } from '../WorkspaceShell';
import type { Start } from './PostGateway';

interface NearbyLookProps {
  account: WorkspacePersona | null;
  path: WorkspacePersona | null;
  town: string;
  onTown: (town: string) => void;
  start: Start;
}

type Filter = 'all' | 'turnovers' | 'homes' | 'cleaners';

// Public results never include a street address, user ID or private job link.
// Key the response by query to prevent a previous town or filter flashing through.
function useNearby(kind: 'jobs' | 'cleaners', town: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data: NearbyResult | null }>();
  const key = JSON.stringify([kind, town, attempt]);
  useEffect(() => {
    if (!town) return;
    const abort = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const query = new URLSearchParams({ kind, town });
        const response = await fetch(buildApiUrl('/api/public/nearby?' + query), {
          signal: abort.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!abort.signal.aborted)
          setResult({ key, data: data?.unavailable || !Array.isArray(data?.items) ? null : data });
      } catch {
        if (!abort.signal.aborted) setResult({ key, data: null });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [key, kind, town]);
  return {
    data: result?.key === key ? result.data : undefined,
    retry: () => setAttempt((a) => a + 1),
  };
}

export function NearbyLook({ path, account, town, onTown, start }: NearbyLookProps) {
  const compact = path === 'cleaner';
  const [draft, setDraft] = useState(town);
  const [filter, setFilter] = useState<Filter>(compact ? 'all' : 'cleaners');
  const [showMap, setShowMap] = useState(false);
  const kind = filter === 'cleaners' ? 'cleaners' : 'jobs';
  const { data, retry } = useNearby(kind, town);
  const items = (data?.items ?? []).filter((item) => {
    if (!('cleanType' in item) || filter === 'all') return true;
    const turnover = item.cleanType === 'turnover' || item.cleanType === 'checkout';
    return filter === 'turnovers' ? turnover : !turnover;
  });
  const noun = kind === 'jobs' ? 'jobs' : 'cleaners';
  const cleaner = account ? account === 'cleaner' : kind === 'jobs';
  const pins = showMap
    ? pinsFor(items, data?.radiusMiles ?? 25, (label, n) => label + ' · ' + n)
    : [];
  const option = (id: Filter, label: string) => (
    <button type="button" aria-pressed={id === filter} onClick={() => setFilter(id)}>
      {label}
    </button>
  );

  return (
    <section
      id="near"
      className={compact ? 'linx-near' : 'linx-near linx-section'}
      aria-label="Local marketplace"
    >
      {!compact && <h2>Look near you</h2>}
      <div className="linx-near-tools">
        <div className="linx-town">
          <MapPin size={18} aria-hidden />
          <TownInput
            aria-label="Search by town and state"
            placeholder="Town and state, e.g. Saco, ME"
            value={draft}
            onChange={(value) => {
              setDraft(value);
              onTown(isValidTownValue(value) && !/\d/.test(value) ? formatTownValue(value) : '');
            }}
            inputClassName="linx-town-field"
          />
        </div>
        <div className="linx-filters" role="group" aria-label="Local results">
          {!compact && option('cleaners', 'Cleaners')}
          {option('all', 'All jobs')}
          {option('turnovers', 'Turnovers')}
          {option('homes', 'Homes')}
        </div>
      </div>
      <div className="linx-results" aria-live="polite">
        {!town ? (
          <p>
            Choose a town to see{' '}
            {kind === 'jobs' ? 'work within 25 miles.' : 'cleaners who serve your area.'}
          </p>
        ) : data === undefined ? (
          <p>Checking {town}…</p>
        ) : !data ? (
          <p>
            We couldn’t load {noun}.{' '}
            <button className="underline" onClick={retry}>
              Try again
            </button>
          </p>
        ) : !data.known ? (
          <p>We can’t map {town} yet. Try a nearby town.</p>
        ) : !items.length ? (
          <p>
            No {noun} to show near {town} with this filter.
          </p>
        ) : (
          <>
            <div className="linx-result-tools">
              <span>{kind === 'jobs' ? 'Pay after LINX fees' : 'ID-verified cleaners'}</span>
              <button type="button" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>
                <Map size={15} aria-hidden /> {showMap ? 'Hide map' : 'Show map'}
              </button>
            </div>
            {showMap && (
              <AreaMap
                compact
                town={town}
                side={kind === 'jobs' ? 'cleaner' : 'host'}
                pins={pins}
              />
            )}
            <ul tabIndex={0} aria-label={kind === 'jobs' ? 'Open jobs' : 'Available cleaners'}>
              {items.map((item, index) => (
                <li key={index}>
                  {'cleanType' in item ? (
                    <>
                      <CalendarDays size={18} aria-hidden />
                      <span>
                        <b>
                          {CLEAN_TYPE_LABELS[item.cleanType as CleanType] || 'Cleaning'} ·{' '}
                          {item.town}
                        </b>
                        <small>
                          {formatReadableDate(item.date)}
                          {item.timeWindow && ' · ' + item.timeWindow} · {item.distanceMiles} mi
                        </small>
                      </span>
                      <strong>${item.payUsd}</strong>
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={18} aria-hidden />
                      <span>
                        <b>
                          {item.initials} · {item.town}
                        </b>
                        <small>
                          {item.cleans} completed {item.cleans === 1 ? 'clean' : 'cleans'}
                        </small>
                      </span>
                      <strong>{item.distanceMiles} mi</strong>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <button
        className="linx-primary"
        type="button"
        onClick={() =>
          start(cleaner ? 'cleaner' : path === 'str_host' ? 'str_host' : 'residential')
        }
      >
        {cleaner ? 'Join as a cleaner' : account ? 'Post a cleaning job' : 'Sign up to post'}{' '}
        <ArrowRight size={17} aria-hidden />
      </button>
    </section>
  );
}
