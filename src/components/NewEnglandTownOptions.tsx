import {
  NEW_ENGLAND_LOCATIONS,
  NEW_ENGLAND_LOCATIONS_BY_STATE,
  getStateFromLocation,
  type NewEnglandStateCode,
} from '../types/linx';

interface NewEnglandTownOptionsProps {
  stateFilter?: NewEnglandStateCode;
  prefix?: string;
  extraLocations?: readonly string[];
}

const KNOWN_LOCATION_SET = new Set<string>(NEW_ENGLAND_LOCATIONS);

export function NewEnglandTownOptions({
  stateFilter = 'ALL',
  prefix = '',
  extraLocations = [],
}: NewEnglandTownOptionsProps) {
  const groups =
    stateFilter === 'ALL'
      ? NEW_ENGLAND_LOCATIONS_BY_STATE
      : NEW_ENGLAND_LOCATIONS_BY_STATE.filter((g) => g.code === stateFilter);

  // Include any non-standard town strings present in live Firestore data
  const customLocationsByState = new Map<string, string[]>();
  const otherCustomLocations: string[] = [];

  for (const raw of extraLocations) {
    const loc = raw.trim();
    if (!loc || KNOWN_LOCATION_SET.has(loc)) continue;
    const st = getStateFromLocation(loc);
    if (stateFilter !== 'ALL' && st !== stateFilter) continue;
    const matchesKnownState = NEW_ENGLAND_LOCATIONS_BY_STATE.some((g) => g.code === st);
    if (matchesKnownState) {
      const existing = customLocationsByState.get(st) || [];
      if (!existing.includes(loc)) existing.push(loc);
      customLocationsByState.set(st, existing);
    } else if (stateFilter === 'ALL' && !otherCustomLocations.includes(loc)) {
      otherCustomLocations.push(loc);
    }
  }

  return (
    <>
      {groups.map((group) => {
        const extras = customLocationsByState.get(group.code) || [];
        const allInState = [...group.locations, ...extras];
        return (
          <optgroup key={group.code} label={group.label}>
            {allInState.map((loc) => (
              <option key={loc} value={loc}>
                {prefix}
                {loc}
              </option>
            ))}
          </optgroup>
        );
      })}
      {otherCustomLocations.length > 0 && (
        <optgroup label="Other Cities">
          {otherCustomLocations.map((loc) => (
            <option key={loc} value={loc}>
              {prefix}
              {loc}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}
