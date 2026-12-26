import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutPreview } from '../src/components/checkoutPreview.ts';
import type { ParsedTurnoverEvent } from '../src/types/linx.ts';

const event = (uid: string, checkoutDate: string): ParsedTurnoverEvent => ({
  uid, checkoutDate, summary: 'Reserved', timeWindow: '10:30 AM – 3:30 PM', sameDayFlip: false, note: '',
});

const job = {
  propertyId: 'beach-house', scheduledDate: '2027-04-03', source: 'airbnb_ical',
  externalBookingUid: 'original', status: 'open',
} as const;

test('checkout preview excludes repeated UIDs and dates in the same file and malformed calendar dates', () => {
  const { rows } = checkoutPreview([
    event('a', '2027-04-01'), event('a', '2027-04-02'), event('b', '2027-04-01'),
    event('c', '2027-04-31'), event('d', '2027-04-03'),
  ], [], job.propertyId, '2027-04-01');
  assert.deepEqual(rows.map(row => row.event.uid), ['a', 'd']);
});

test('past dates and previously scheduled dates or booking IDs are never selectable', () => {
  const { rows, missing } = checkoutPreview([
    event('past', '2027-03-31'), event('today', '2027-04-01'), event('original', '2027-04-02'),
    event('overlap', '2027-04-03'),
  ], [job], job.propertyId, '2027-04-01');
  assert.deepEqual(rows.filter(row => !row.existing && !row.past).map(row => row.event.uid), ['today']);
  assert.deepEqual(missing, []);
});

test('cancelled and other-property jobs do not hide new checkouts or trigger cancellation notices', () => {
  const { rows, missing } = checkoutPreview([event('new', '2027-04-03')], [
    { ...job, propertyId: 'elsewhere' }, { ...job, status: 'cancelled' },
    { ...job, scheduledDate: '2027-04-04' }, { ...job, source: 'manual', scheduledDate: '2027-04-05' },
  ], job.propertyId, '2027-04-01');
  assert.equal(rows[0].existing, false);
  assert.deepEqual(missing.map(j => j.scheduledDate), ['2027-04-04']);
});
