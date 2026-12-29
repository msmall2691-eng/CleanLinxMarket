import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Map,
  MapPin,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { NearbyCleaner, NearbyJob, NearbyResult } from '../../../server/publicNearbyService';
import { CLEAN_TYPE_LABELS, type CleanType } from '../../types/linx';
import { buildApiUrl } from '../../lib/apiClient';
import { formatReadableDate } from '../../lib/ical';
import { AreaMap, pinsFor } from '../AreaMap';
import { cardBackdropFor } from '../marketplace/cardMedia';
import type { WorkspaceLaunchAction, WorkspacePersona } from '../WorkspaceShell';

interface CleanLinxPublicDirectoryProps {
  mode: 'cleaners' | 'jobs';
  town: string;
  service: string;
  date: string;
  account: WorkspacePersona | null;
  path: WorkspacePersona | null;
  onTownChange: (town: string) => void;
  onClearFilters: () => void;
  onStart: (role: WorkspacePersona, sync?: boolean) => void;
  onOpenWorkspace: (action?: WorkspaceLaunchAction) => void;
}

const FEATURED_TOWNS = ['Portland, ME', 'Portsmouth, NH', 'Boston, MA', 'Burlington, VT'] as const;

function usePublicNearby(kind: 'jobs' | 'cleaners', town: string) {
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
        if (!response.ok) throw new Error('Nearby request failed');
        const data = await response.json();
        if (!abort.signal.aborted) {
          setResult({
            key,
            data: data?.unavailable || !Array.isArray(data?.items) ? null : data,
          });
        }
      } catch {
        if (!abort.signal.aborted) {
          setResult({ key, data: null });
        }
      }
    }, 180);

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

export function CleanLinxPublicDirectory({
  mode,
  town,
  service,
  date,
  account,
  path,
  onTownChange,
  onClearFilters,
  onStart,
  onOpenWorkspace,
}: CleanLinxPublicDirectoryProps) {
  const [queryText, setQueryText] = useState('');
  const [sortBy, setSortBy] = useState<'recommended' | 'nearest' | 'top'>('recommended');
  const [showMap, setShowMap] = useState(false);

  const { data, retry } = usePublicNearby(mode, town);
  const shortTown = town.split(',')[0] || town;

  const filteredItems = useMemo(() => {
    const raw = data?.items ?? [];
    const needle = queryText.trim().toLowerCase();

    const filtered = raw.filter((item) => {
      if ('cleanType' in item) {
        if (service !== 'all') {
          const ct = item.cleanType === 'checkout' ? 'turnover' : item.cleanType;
          if (ct !== service) return false;
        }
        if (date && item.date !== date) return false;
        if (needle) {
          const label = (CLEAN_TYPE_LABELS[item.cleanType as CleanType] || item.cleanType).toLowerCase();
          if (!item.town.toLowerCase().includes(needle) && !label.includes(needle)) {
            return false;
          }
        }
        return true;
      }

      if (needle) {
        if (
          !item.town.toLowerCase().includes(needle) &&
          !item.initials.toLowerCase().includes(needle)
        ) {
          return false;
        }
      }
      return true;
    });

    const sorted = [...filtered];
    if (sortBy === 'nearest') {
      sorted.sort((a, b) => a.distanceMiles - b.distanceMiles);
    } else if (sortBy === 'top') {
      sorted.sort((a, b) => {
        if ('payUsd' in a && 'payUsd' in b) return b.payUsd - a.payUsd;
        if ('cleans' in a && 'cleans' in b) return b.cleans - a.cleans;
        return 0;
      });
    }
    return sorted;
  }, [data, queryText, service, date, sortBy]);

  const pins = useMemo(
    () =>
      showMap
        ? pinsFor(filteredItems, data?.radiusMiles ?? 25, (label, count) => `${label} · ${count}`)
        : [],
    [showMap, filteredItems, data?.radiusMiles]
  );

  const hasActiveChips = service !== 'all' || Boolean(date) || Boolean(queryText.trim());
  const customerRole: WorkspacePersona = path === 'str_host' ? 'str_host' : 'residential';

  function handleAction() {
    if (account) {
      onOpenWorkspace(mode === 'cleaners' && account !== 'cleaner' ? 'cleaners' : 'default');
    } else {
      onStart(mode === 'jobs' ? 'cleaner' : customerRole);
    }
  }

  return (
    <section id="near" aria-label="Local marketplace directory">
      <div className="cl-toolbar">
        <div className="cl-toolbar-title">
          <h2>
            {mode === 'cleaners' ? `Cleaners near ${shortTown}` : `Jobs near ${shortTown}`}
          </h2>
          <span className="cl-count-pill" aria-live="polite">
            {data === undefined ? '…' : filteredItems.length}
          </span>
        </div>

        <div className="cl-toolbar-actions">
          <div className="cl-quickfind-wrap">
            <Search className="w-4 h-4" aria-hidden="true" />
            <input
              type="search"
              className="cl-quickfind"
              placeholder={mode === 'cleaners' ? 'Filter by town' : 'Search jobs'}
              aria-label={mode === 'cleaners' ? 'Filter cleaners by town' : 'Filter jobs'}
              value={queryText}
              onChange={(event) => setQueryText(event.target.value)}
            />
          </div>

          <button
            type="button"
            className="cl-outline-btn"
            aria-pressed={showMap}
            onClick={() => setShowMap((v) => !v)}
          >
            <Map className="w-4 h-4" aria-hidden="true" />
            <span>{showMap ? 'Hide map' : 'Map'}</span>
          </button>

          <select
            className="cl-sort"
            aria-label="Sort results"
            value={sortBy}
            onChange={(event) =>
              setSortBy(event.target.value as 'recommended' | 'nearest' | 'top')
            }
          >
            <option value="recommended">Recommended</option>
            <option value="nearest">Nearest first</option>
            <option value="top">
              {mode === 'cleaners' ? 'Most completed cleans' : 'Highest net pay'}
            </option>
          </select>
        </div>
      </div>

      {hasActiveChips && (
        <div className="cl-chips" aria-label="Active filters">
          {service !== 'all' && (
            <button
              type="button"
              className="cl-chip"
              onClick={onClearFilters}
            >
              <span>{CLEAN_TYPE_LABELS[service as CleanType] || service}</span>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {date && (
            <button
              type="button"
              className="cl-chip"
              onClick={onClearFilters}
            >
              <span>{formatReadableDate(date)}</span>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {queryText.trim() && (
            <button
              type="button"
              className="cl-chip"
              onClick={() => setQueryText('')}
            >
              <span>“{queryText.trim()}”</span>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="cl-clear-link"
            onClick={() => {
              setQueryText('');
              onClearFilters();
            }}
          >
            Clear all
          </button>
        </div>
      )}

      {showMap && data?.known && filteredItems.length > 0 && (
        <div className="mb-6 rounded-2xl overflow-hidden border border-line bg-surface-solid p-3">
          <AreaMap
            compact
            town={town}
            side={mode === 'jobs' ? 'cleaner' : 'host'}
            pins={pins}
          />
        </div>
      )}

      <div aria-live="polite">
        {data === undefined ? (
          <div className="cl-grid">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="cl-card animate-pulse">
                <div className="cl-card-media bg-surface-muted" />
                <div className="cl-card-body no-portrait space-y-3">
                  <div className="h-5 w-2/3 rounded bg-surface-muted" />
                  <div className="h-4 w-1/2 rounded bg-surface-muted" />
                  <div className="h-9 w-full rounded-xl bg-surface-muted mt-4" />
                </div>
              </div>
            ))}
          </div>
        ) : !data ? (
          <div className="cl-empty">
            <div className="cl-empty-icon">
              <Search className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3>Unable to load local listings</h3>
            <p>
              We couldn’t reach the live marketplace right now. Check your connection and try again.
            </p>
            <button type="button" className="cl-btn cl-btn-soft" onClick={retry}>
              Try again
            </button>
          </div>
        ) : !data.known ? (
          <div className="cl-empty">
            <div className="cl-empty-icon">
              <MapPin className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3>We haven’t mapped {town} yet</h3>
            <p>Choose a nearby New England town to check live availability.</p>
            <div className="flex flex-wrap justify-center gap-2 mt-2">
              {FEATURED_TOWNS.map((suggested) => (
                <button
                  key={suggested}
                  type="button"
                  className="cl-outline-btn"
                  onClick={() => onTownChange(suggested)}
                >
                  {suggested}
                </button>
              ))}
            </div>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="cl-empty">
            <div className="cl-empty-icon">
              {mode === 'cleaners' ? (
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              ) : (
                <CalendarDays className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <h3>
              {mode === 'cleaners'
                ? `No verified cleaners listed near ${shortTown} yet`
                : `No open cleaning jobs near ${shortTown} right now`}
            </h3>
            <p>
              {mode === 'cleaners'
                ? 'Post your job anyway — verified independent cleaners across New England receive instant alerts when new jobs open nearby.'
                : 'Join as a cleaner to get notified the moment a homeowner or rental host posts a clean in your service area.'}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5 mt-2">
              <button
                type="button"
                className="cl-btn cl-btn-primary"
                onClick={handleAction}
              >
                <span>
                  {account
                    ? mode === 'cleaners'
                      ? 'Post a cleaning job'
                      : 'Open job board'
                    : mode === 'cleaners'
                      ? `Post a job in ${shortTown}`
                      : 'Join as a cleaner'}
                </span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              {hasActiveChips && (
                <button
                  type="button"
                  className="cl-btn cl-btn-outline"
                  onClick={() => {
                    setQueryText('');
                    onClearFilters();
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-3">
              <span className="text-xs text-ink-muted">Explore other hubs:</span>
              {FEATURED_TOWNS.filter((item) => item !== town).map((suggested) => (
                <button
                  key={suggested}
                  type="button"
                  className="cl-chip"
                  onClick={() => onTownChange(suggested)}
                >
                  {suggested}
                </button>
              ))}
            </div>
          </div>
        ) : mode === 'cleaners' ? (
          <div className="cl-grid">
            {(filteredItems as NearbyCleaner[]).map((cleaner, idx) => {
              const coverSrc = cardBackdropFor(`${cleaner.initials}-${cleaner.town}-${idx}`);
              return (
                <article key={`${cleaner.initials}-${cleaner.town}-${idx}`} className="cl-card">
                  <div className="cl-card-media">
                    <img
                      src={coverSrc}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="cl-card-photo"
                    />
                    <span className="cl-instant-pill">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      ID verified
                    </span>
                    <div className="cl-portrait" aria-hidden="true">
                      {cleaner.initials}
                    </div>
                  </div>
                  <div className="cl-card-body">
                    <div className="cl-card-head">
                      <h3 className="cl-card-title">
                        <span>Cleaner {cleaner.initials}</span>
                        <BadgeCheck
                          className="cl-verified-icon w-5 h-5"
                          aria-label="Verified cleaner"
                        />
                      </h3>
                      <span className="cl-tag green">Bookable</span>
                    </div>
                    <p className="cl-meta">
                      <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {cleaner.town} · {cleaner.distanceMiles} mi
                      </span>
                    </p>
                    <div className="cl-tags">
                      <span className="cl-tag">
                        {cleaner.cleans}{' '}
                        {cleaner.cleans === 1 ? 'completed clean' : 'completed cleans'}
                      </span>
                      <span className="cl-tag">Stripe payouts ready</span>
                    </div>
                    <div className="cl-card-foot">
                      <div className="cl-price">
                        <span>Sign in for full profile</span>
                      </div>
                      <button
                        type="button"
                        className="cl-btn cl-btn-soft"
                        onClick={handleAction}
                      >
                        {account ? 'View directory' : 'Sign in to view'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="cl-grid">
            {(filteredItems as NearbyJob[]).map((job, idx) => {
              const serviceLabel = CLEAN_TYPE_LABELS[job.cleanType as CleanType] || 'Standard Clean';
              const coverSrc = cardBackdropFor(`${job.town}-${job.date}-${idx}`);
              return (
                <article key={`${job.town}-${job.date}-${idx}`} className="cl-card">
                  <div className="cl-card-media job">
                    <img
                      src={coverSrc}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="cl-card-photo"
                    />
                    <span className="cl-photo-tag">{serviceLabel}</span>
                  </div>
                  <div className="cl-card-body no-portrait">
                    <div className="cl-card-head">
                      <h3 className="cl-card-title">{job.town}</h3>
                      <span className="cl-tag green">Open</span>
                    </div>
                    <p className="cl-meta">
                      <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {formatReadableDate(job.date)}
                        {job.timeWindow ? ` · ${job.timeWindow}` : ''}
                      </span>
                    </p>
                    <p className="cl-meta">
                      <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{job.distanceMiles} mi from {shortTown}</span>
                    </p>
                    <div className="cl-tags">
                      <span className="cl-tag">Take-home after fees</span>
                    </div>
                    <div className="cl-card-foot">
                      <div className="cl-price">
                        <strong>${job.payUsd}</strong> net
                      </div>
                      <button
                        type="button"
                        className="cl-btn cl-btn-soft"
                        onClick={handleAction}
                      >
                        {account ? 'Open job board' : 'Sign up to bid'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
