import test from 'node:test';
import assert from 'node:assert/strict';
import type { Job, JobAccessDetails, JobPhoto } from '../src/types/linx.ts';
import { directionsUrl, nextVisit, proofStage, visitTasks } from '../src/components/cleaner/visitPlan.ts';

const job = {
  id: 'one', cleanType: 'turnover', baths: 1, town: 'Saco, ME', status: 'completed',
  assignedCleanerId: 'a', hostId: 'h', scheduledDate: '2026-09-04', timeWindow: '09:00 - 10:00',
} as Job;
const upcoming: Job = { ...job, id: 'two', status: 'hired', timeWindow: '11:00 - 13:00' };

test('directions only send an assigned and active booking’s address to Maps', () => {
  const access = { hostId: 'h', streetAddress: '12 Mill Rd #4 04072', gateCode: 'secret' } as JobAccessDetails;
  const url = new URL(directionsUrl(upcoming, 'a', access)!);
  assert.equal(url.searchParams.get('destination'), '12 Mill Rd #4, Saco, ME, 04072');
  assert.ok(!url.href.includes('secret'));
  assert.equal(directionsUrl(job, 'a', access), undefined);
  assert.equal(directionsUrl(upcoming, 'b', access), undefined);
  assert.equal(directionsUrl(upcoming, 'a', { ...access, hostId: 'other' }), undefined);
  assert.equal(directionsUrl(upcoming, 'a', null), undefined);
});

test('next stop skips unassigned, expired and unscheduled work, comparing actual times across zones', () => {
  const now = Date.parse('2026-09-04T15:00:00Z');
  const later = { ...upcoming, id: 'later', timeWindow: '10:00 - 11:00', ianaTimezone: 'America/Denver' };
  const ignored: Job[] = [
    { ...upcoming, id: 'x', assignedCleanerId: 'b' },
    { ...upcoming, id: 'y', status: 'pending_acceptance' },
    { ...upcoming, id: 'z', timeWindow: 'Morning' },
    { ...upcoming, id: 'old', timeWindow: '10:00 - 10:30' },
  ];
  assert.equal(nextVisit(job, [...ignored, later, upcoming], 'a', now)?.id, 'two');
  assert.equal(nextVisit(job, ignored, 'a', now), undefined);
  assert.equal(nextVisit(job, [upcoming], 'b', now), undefined);
});

test('checklist uses focus areas for this job, never private proof photos', () => {
  const photo = { id: 'p', jobId: 'one', photoRole: 'focus_area', roomLabel: 'Kitchen', focusArea: 'Sink' } as JobPhoto;
  const proof = { ...photo, photoRole: 'completion_proof', roomLabel: 'Before cleaning' } as JobPhoto;
  const tasks = visitTasks(job, [photo, proof, { ...photo, jobId: 'wrong' }]);
  assert.deepEqual(tasks.filter(t => !!t.photo).map(t => t.label), ['Kitchen · Sink']);
  assert.equal(proofStage(photo), undefined);
  assert.equal(proofStage(proof), 'Before');
  assert.equal(proofStage({ ...proof, roomLabel: 'After cleaning' }), 'After');
});
