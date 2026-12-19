import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { MapPin } from 'lucide-react';
import { NEW_ENGLAND_LOCATIONS } from '../types/linx';
import { buildApiUrl } from '../lib/apiClient';

const MAX_SUGGESTIONS = 8;
const FETCH_DEBOUNCE_MS = 200;
const NEW_ENGLAND_STATE_CODES = new Set(['ME', 'NH', 'VT', 'MA', 'RI', 'CT']);
export const TOWN_INPUT_HINT = 'Pick a town from the list, like Saco, ME';

const TOWN_VALUE_PATTERN = /^[^,]{1,55},\s?[A-Za-z]{2}$/;

/** True when the text looks like "Town, ST" (a town name, a comma and a two-letter state). */
export function isValidTownValue(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length <= 60 && TOWN_VALUE_PATTERN.test(trimmed) && /[A-Za-z]/.test(trimmed.split(',')[0]);
}

/** Tidies free text into "Town, ST": single spaces, capitalised state, title case if typed all lower case. */
export function formatTownValue(value: string): string {
  const collapsed = value.trim().replace(/\s+/g, ' ');
  const comma = collapsed.lastIndexOf(',');
  if (comma < 0) return collapsed;
  let town = collapsed.slice(0, comma).trim();
  const state = collapsed.slice(comma + 1).trim().toUpperCase();
  if (town === town.toLowerCase()) {
    town = town.replace(/(^|[\s-])([a-z])/g, (_m, pre: string, ch: string) => pre + ch.toUpperCase());
  }
  return state ? `${town}, ${state}` : town;
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function localMatches(query: string, extra: readonly string[]): string[] {
  const q = normalize(query);
  if (!q) return [];
  const hasComma = q.includes(',');
  const cityPart = normalize(q.split(',')[0]);
  const seen = new Set<string>();
  const hits: string[] = [];
  for (const town of [...NEW_ENGLAND_LOCATIONS, ...extra]) {
    const label = town.trim();
    const key = normalize(label);
    if (!label || seen.has(key)) continue;
    seen.add(key);
    const city = normalize(label.split(',')[0]);
    if (hasComma ? key.startsWith(q) : city.startsWith(q)) hits.push(label);
  }
  const rank = (label: string) => {
    const city = normalize(label.split(',')[0]);
    const state = label.split(',').pop()?.trim().toUpperCase() || '';
    const exact = hasComma ? normalize(label) === q || city === cityPart : city === q;
    return (exact ? 0 : 2) + (NEW_ENGLAND_STATE_CODES.has(state) ? 0 : 1);
  };
  const cityOf = (label: string) => normalize(label.split(',')[0]);
  return hits.sort(
    (a, b) => rank(a) - rank(b) || cityOf(a).localeCompare(cityOf(b)) || a.localeCompare(b)
  );
}

// Shared across every town field on the page so repeat queries don't refetch.
const remoteCache = new Map<string, string[]>();

interface TownInputProps {
  /** Current text in the box. */
  value: string;
  /** Called with the text as the person types or picks a town. */
  onChange: (value: string) => void;
  /**
   * Multi-town fields: called when a town is picked (click, or Enter on a valid
   * "Town, ST"). The box then clears, ready for the next town.
   */
  onPick?: (town: string) => void;
  /** With onPick: keep the picked town in the box instead of clearing it. */
  keepOnPick?: boolean;
  /** Towns already in use (e.g. from saved data) to suggest alongside the built-in list. */
  extraLocations?: readonly string[];
  id?: string;
  name?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  'aria-label'?: string;
  /** Classes for the text box; defaults to the app's standard field style. */
  inputClassName?: string;
  className?: string;
}

const DEFAULT_INPUT_CLASS =
  'w-full px-3.5 py-2.5 text-base sm:text-sm bg-surface-solid/90 border border-line-strong rounded-xl text-ink placeholder:text-ink-muted';

export function TownInput({
  value,
  onChange,
  onPick,
  keepOnPick = false,
  extraLocations = [],
  id,
  name,
  placeholder = 'Start typing a town, like Saco, ME',
  required,
  disabled,
  autoFocus,
  'aria-label': ariaLabel,
  inputClassName = DEFAULT_INPUT_CLASS,
  className = '',
}: TownInputProps) {
  const autoId = useId();
  const inputId = id || `town-${autoId}`;
  const listId = `${inputId}-list`;
  const hintId = `${inputId}-hint`;
  const inputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [remote, setRemote] = useState<{ query: string; towns: string[] } | null>(null);
  const [touched, setTouched] = useState(false);

  const query = value;
  const trimmedQuery = query.trim();

  // Debounced server lookup for towns anywhere in the US.
  useEffect(() => {
    const q = trimmedQuery.slice(0, 60);
    if (q.length < 2) return;
    const key = normalize(q);
    const cached = remoteCache.get(key);
    if (cached) {
      setRemote({ query: key, towns: cached });
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(buildApiUrl(`/api/public/towns?q=${encodeURIComponent(q)}`), {
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: unknown) => {
          const towns =
            data && typeof data === 'object' && Array.isArray((data as { towns?: unknown }).towns)
              ? ((data as { towns: unknown[] }).towns.filter((t) => typeof t === 'string') as string[])
              : null;
          if (!towns) return;
          remoteCache.set(key, towns);
          setRemote({ query: key, towns });
        })
        .catch(() => {
          // Offline or rate limited: the built-in list still works.
        });
    }, FETCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery]);

  const suggestions = useMemo(() => {
    const local = localMatches(trimmedQuery, extraLocations);
    const remoteTowns = remote && remote.query === normalize(trimmedQuery) ? remote.towns : [];
    const merged: string[] = [];
    const seen = new Set<string>();
    // Server results are already ranked; local ones fill in instantly before they arrive.
    for (const town of remoteTowns.length > 0 ? [...remoteTowns, ...local] : local) {
      const key = normalize(town);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(town);
      if (merged.length >= MAX_SUGGESTIONS) break;
    }
    // Hide the list when the box already holds exactly the only suggestion.
    if (merged.length === 1 && normalize(merged[0]) === normalize(trimmedQuery)) return [];
    return merged;
  }, [trimmedQuery, extraLocations, remote]);

  const showList = open && !disabled && suggestions.length > 0;
  const invalid = trimmedQuery.length > 0 && !isValidTownValue(trimmedQuery);
  const showHint = invalid && touched && !showList;

  // Block native form submit while the text isn't "Town, ST".
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.setCustomValidity(invalid && !onPick ? TOWN_INPUT_HINT : '');
  }, [invalid, onPick]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [trimmedQuery]);

  const pick = (town: string) => {
    const formatted = formatTownValue(town);
    if (onPick) {
      onPick(formatted);
      if (keepOnPick) {
        onChange(formatted);
      } else {
        onChange('');
      }
      setTouched(false);
    } else {
      onChange(formatted);
      setTouched(true);
    }
    setOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      if (suggestions.length > 0) setActiveIndex((i) => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      if (suggestions.length > 0)
        setActiveIndex((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === 'Enter') {
      if (showList && activeIndex >= 0 && activeIndex < suggestions.length) {
        e.preventDefault();
        pick(suggestions[activeIndex]);
      } else if (onPick) {
        // In a multi-town field Enter adds the town instead of submitting the form.
        e.preventDefault();
        setTouched(true);
        if (isValidTownValue(trimmedQuery)) pick(trimmedQuery);
      } else if (trimmedQuery) {
        setTouched(true);
        if (isValidTownValue(trimmedQuery)) onChange(formatTownValue(trimmedQuery));
      }
    } else if (e.key === 'Escape') {
      if (showList) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setActiveIndex(-1);
      }
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const activeId = showList && activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined;

  return (
    <div className={`relative ${className}`}>
      <input
        ref={inputRef}
        id={inputId}
        name={name}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={activeId}
        aria-invalid={showHint || undefined}
        aria-describedby={showHint ? hintId : undefined}
        aria-label={ariaLabel}
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        maxLength={60}
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          if (!trimmedQuery) return;
          setTouched(true);
          if (!onPick && isValidTownValue(trimmedQuery)) {
            const formatted = formatTownValue(trimmedQuery);
            if (formatted !== value) onChange(formatted);
          }
        }}
        onKeyDown={handleKeyDown}
        className={inputClassName}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Town suggestions"
        hidden={!showList}
        className="absolute z-50 left-0 right-0 mt-1 max-h-72 overflow-y-auto rounded-xl border border-line-strong bg-surface-solid/95 backdrop-blur-md shadow-lg py-1"
      >
        {showList &&
          suggestions.map((town, i) => (
            <li
              key={town}
              id={`${listId}-opt-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActiveIndex(i)}
              onClick={() => pick(town)}
              className={`flex items-center gap-2 px-3.5 py-2.5 text-base sm:text-sm cursor-pointer ${
                i === activeIndex ? 'bg-cta/10 text-cta' : 'text-ink'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
              {town}
            </li>
          ))}
      </ul>
      {showHint && (
        <p id={hintId} className="mt-1 text-xs text-warning">
          {TOWN_INPUT_HINT}
        </p>
      )}
    </div>
  );
}

interface CommittedTownInputProps
  extends Omit<TownInputProps, 'value' | 'onChange' | 'onPick' | 'required'> {
  /** The town currently in use. */
  value: string;
  /** Called only with a complete "Town, ST" (picked, or typed then Enter / leaving the box). */
  onCommit: (town: string) => void;
}

/**
 * A town box for settings that act right away (e.g. a distance base town): typing
 * stays local, and only a complete town is passed on. Half-typed text goes back to
 * the town in use when the box loses focus.
 */
export function CommittedTownInput({ value, onCommit, className, ...rest }: CommittedTownInputProps) {
  const [draft, setDraftState] = useState(value);
  const draftRef = useRef(value);
  const committedRef = useRef(value);

  const setDraft = (next: string) => {
    draftRef.current = next;
    setDraftState(next);
  };

  useEffect(() => {
    committedRef.current = value;
    draftRef.current = value;
    setDraftState(value);
  }, [value]);

  const commit = (town: string) => {
    if (normalize(town) === normalize(committedRef.current)) return;
    committedRef.current = town;
    onCommit(town);
  };

  return (
    <div
      className={className}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        const current = draftRef.current;
        if (isValidTownValue(current)) {
          const formatted = formatTownValue(current);
          setDraft(formatted);
          commit(formatted);
        } else {
          setDraft(committedRef.current);
        }
      }}
    >
      <TownInput {...rest} value={draft} onChange={setDraft} onPick={commit} keepOnPick />
    </div>
  );
}
