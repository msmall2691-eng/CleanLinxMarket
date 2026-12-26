import test from 'node:test';
import assert from 'node:assert/strict';
import { jobLink } from '../server/jobLinks.ts';
import { leadFit } from '../src/lib/leadFit.ts';
import type { CleanerProfile, Job } from '../src/types/linx.ts';

test('email links land on the correct job list with an encoded identifier', () => {
  const origin = 'https://cleanlinx.pro';
  assert.equal(jobLink('cleaner','job1',origin), origin+'/cleaner/jobs?job=job1');
  assert.equal(jobLink('host','job 2&extra=3','bad URL'), origin+'/host?job=job%202%26extra%3D3');
  assert.equal(jobLink('cleaner','one','https://example.test/start'), 'https://example.test/cleaner/jobs?job=one');
});

test('a high-paying job on a blocked day or outside working hours is not a full match', () => {
  const job = {town:'Portland, ME',scheduledDate:'2030-01-07',postedPrice:300,cleanType:'standard',
    beds:1,baths:1,sqft:850,timeWindow:'10:00 AM – 1:00 PM'} as Job;
  const cleaner = {serviceTowns:[job.town],availability:{mon:'09:00 – 17:00'},hourlyGuide:20} as CleanerProfile;
  assert.equal(leadFit(cleaner,job).score,7);
  assert.equal(leadFit({...cleaner,blockedDates:[job.scheduledDate]},job).available,false);
  assert.equal(leadFit(cleaner,{...job,timeWindow:'8:00 AM – 1:00 PM'}).available,false);
  assert.equal(leadFit(cleaner,job,[{...job,id:'busy',timeWindow:'9:00 AM – 11:00 AM'}]).available,false);
  assert.equal(leadFit({...cleaner,hourlyGuide:999},job).score,6);
});
