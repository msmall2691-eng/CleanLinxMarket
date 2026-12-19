import type { JobMessage } from '../types/linx';

/**
 * "Running low" supply notes ride on the normal job chat: the cleaner's note is
 * one message whose text starts with this exact prefix. No new Firestore fields.
 */
export const RUNNING_LOW_PREFIX = 'Running low: ';

export const SUPPLY_CHIP_OPTIONS = [
  'Toilet paper',
  'Paper towels',
  'Coffee',
  'Dish soap',
  'Trash bags',
  'Laundry detergent',
  'Hand soap',
] as const;

export const SUPPLY_OTHER_MAX = 40;

/** Cleans the free-text "Other" item: one short line, no commas (commas split the list). */
export function cleanOtherSupply(value: string): string {
  return value
    .replace(/[,\n\r]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SUPPLY_OTHER_MAX);
}

/** Returns the message text to send, or '' when nothing was picked. */
export function buildRunningLowText(items: string[], other: string): string {
  const list = [...items];
  const extra = cleanOtherSupply(other);
  if (extra) list.push(extra);
  if (list.length === 0) return '';
  return `${RUNNING_LOW_PREFIX}${list.join(', ')}`;
}

/**
 * Latest "Running low: " note from the assigned cleaner. Messages arrive ordered
 * by createdAt (a just-sent one sits last), so the last match wins.
 */
export function findLatestRunningLow(
  messages: JobMessage[],
  cleanerId: string
): { message: JobMessage; items: string[] } | null {
  if (!cleanerId) return null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (
      m.senderId === cleanerId &&
      typeof m.text === 'string' &&
      m.text.startsWith(RUNNING_LOW_PREFIX)
    ) {
      const items = m.text
        .slice(RUNNING_LOW_PREFIX.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (items.length === 0) continue;
      return { message: m, items };
    }
  }
  return null;
}
