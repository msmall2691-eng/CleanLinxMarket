// Only split an unambiguous full address. Never promote an apartment or an
// unrecognised street line into the public town field.
export function splitSetupAddress(input: string) {
  const match = input.trim().match(/^(.+?)\s+(\d{5})(-\d{4})?$/);
  if (!match) return { street: input };
  const [, line, zip, extension] = match;
  const parts = line.match(/^(.+),\s*([\p{L}][\p{L} .’'\-]*),\s*([A-Za-z]{2})$/u);
  return {
    street: parts ? parts[1].trim() : line,
    town: parts ? parts[2].trim() + ', ' + parts[3].toUpperCase() : undefined,
    zip,
    extension: extension || '',
  };
}
