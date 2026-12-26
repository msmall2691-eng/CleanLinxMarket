import assert from 'node:assert/strict';
import test from 'node:test';
import { validateScheduleChange } from '../server/adminFollowUps.ts';
import { dueStatus, scheduledDay } from '../src/lib/adminFollowUps.ts';

test('staff reminders change urgency at the due date', () => {
  const today = '2031-02-02';
  assert.equal(dueStatus(undefined, today), 'Unscheduled');
  assert.equal(dueStatus('2031-02-01', today), 'Overdue');
  assert.equal(dueStatus(today, today), 'Due today');
  assert.equal(dueStatus('2031-02-03', today), 'Scheduled');
});

test('follow-up batches require a valid queue, unique records and a current calendar date', () => {
  const today = '2031-02-02';
  const row = { id: 'host_101', version: null };
  const valid = { queue: 'users', due: today, targets: [row] };
  assert.deepEqual(validateScheduleChange(valid, today), valid);
  for (const input of [
    { queue: 'jobs' },
    { queue: 'constructor' },
    { due: '2031-02-01' },
    { due: '2031-02-29' },
    { due: '2031-02-03 ' },
    { due: null },
    { targets: [] },
    { targets: [row, row] },
    { targets: [{ ...row, id: 'bad/path' }] },
    { targets: [{ ...row, version: 2 }] },
    { targets: Array.from({ length: 26 }, (_, i) => ({ ...row, id: 'row' + i })) },
  ])
    assert.throws(() => validateScheduleChange({ ...valid, ...input }, today));
});

test('active jobs are flagged on their service date independently from staff reminders', () => {
  const today = '2031-04-11';
  assert.equal(scheduledDay(null, today), 'Missing date');
  assert.equal(scheduledDay('2031-04-10', today), 'Overdue');
  assert.equal(scheduledDay(today, today), 'Today');
  assert.equal(scheduledDay('2031-04-12', today), 'Upcoming');
});
