import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  NEW_JOB_ALERT_MAX_CLEANERS,
  buildHostAlertMessage,
  buildNewJobNearbyMessage,
  cleanerPayFor,
  pickCleanersForNewJob,
  type CleanerForNearbyAlert,
  type JobForNearbyAlert,
} from '../server/jobAlerts.ts';

const job: JobForNearbyAlert = {
  hostId: 'host_1',
  town: 'Portland, ME',
  scheduledDate: '2026-12-22',
  timeWindow: '10 AM - 2 PM',
  beds: 2,
  postedPrice: 200,
  platformFeePct: 10,
  allowBids: false,
  status: 'open',
  bookingType: 'open_job',
};

const ready = (uid: string, homeTown: string, extra: Partial<CleanerForNearbyAlert> = {}): CleanerForNearbyAlert => ({
  uid,
  homeTown,
  serviceTowns: [],
  idVerified: true,
  marketplaceActive: true,
  payoutsReady: true,
  ...extra,
});

describe('New job texts reach ready cleaners nearby', () => {
  test('only ready cleaners who cover the town hear about it, nearest first', () => {
    const picked = pickCleanersForNewJob(
      job,
      [
        ready('far', 'Bangor, ME'),
        ready('near', 'South Portland, ME'),
        ready('lists_town', 'Bangor, ME', { serviceTowns: ['Portland, ME'] }),
        ready('no_id', 'Portland, ME', { idVerified: false }),
        ready('no_payouts', 'Portland, ME', { payoutsReady: false }),
        ready('paused', 'Portland, ME', { marketplaceActive: false }),
        ready('host_1', 'Portland, ME'),
      ],
      '2026-12-18'
    );
    assert.deepEqual(picked, ['lists_town', 'near']);
  });

  test('past, far-off, taken or direct jobs text no one', () => {
    const c = [ready('a', 'Portland, ME')];
    assert.deepEqual(pickCleanersForNewJob({ ...job, scheduledDate: '2026-12-01' }, c, '2026-12-18'), []);
    assert.deepEqual(pickCleanersForNewJob({ ...job, scheduledDate: '2027-03-01' }, c, '2026-12-18'), []);
    assert.deepEqual(pickCleanersForNewJob({ ...job, status: 'hired' }, c, '2026-12-18'), []);
    assert.deepEqual(pickCleanersForNewJob({ ...job, bookingType: 'direct_request' }, c, '2026-12-18'), []);
  });

  test('a busy area is capped so no job texts a crowd', () => {
    const many = Array.from({ length: 40 }, (_, i) => ready(`c${i}`, 'Portland, ME'));
    assert.equal(pickCleanersForNewJob(job, many, '2026-12-18').length, NEW_JOB_ALERT_MAX_CLEANERS);
  });

  test('the text gives town, time and take-home pay, never a street', () => {
    const { smsBody } = buildNewJobNearbyMessage({ ...job, town: 'Portland, ME' });
    assert.match(smsBody, /Portland, ME/);
    assert.match(smsBody, /you earn \$180/);
    assert.match(smsBody, /Book it in LINX/);
    assert.equal(cleanerPayFor(job), 180);
    assert.match(buildNewJobNearbyMessage({ ...job, allowBids: true }).smsBody, /Apply in LINX/);
    assert.ok(smsBody.length <= 280);
  });
});

describe('Hosts hear when a cleaner applies or books', () => {
  test('an applicant text names the cleaner and the count', () => {
    const one = buildHostAlertMessage('applied', { propertyName: 'Harbor Loft', scheduledDate: '2026-12-22' }, 'Hana S.');
    assert.match(one.smsBody, /Hana S\. applied to clean Harbor Loft on 2026-12-22/);
    assert.doesNotMatch(one.smsBody, /have applied/);
    const three = buildHostAlertMessage('applied', { propertyName: 'Harbor Loft', scheduledDate: '2026-12-22' }, 'Hana S.', 3);
    assert.match(three.smsBody, /3 have applied so far/);
  });

  test('a booking text says the host is all set', () => {
    const msg = buildHostAlertMessage('booked', { propertyName: 'Harbor Loft', scheduledDate: '2026-12-22' }, 'Hana S.');
    assert.match(msg.smsBody, /Hana S\. booked your 2026-12-22 clean at Harbor Loft/);
  });
});
