import assert from 'node:assert/strict';
import test from 'node:test';
import { ownerFeedback, cleanerFeedback } from '../src/lib/setupFeedback.ts';
import { FIELD_LIMITS } from '../src/types/linx.ts';

test('a ZIP alone cannot be saved as a property and a partial ZIP gets guidance', () => {
  assert.match(ownerFeedback('04101',true,'04101','04101',1200), /street name/);
  assert.match(ownerFeedback('1 Main',true,'041','1 Main 041',1200), /five/);
  assert.match(ownerFeedback('1 Main',false,'','1 Main',1200), /town/);
  assert.match(ownerFeedback('1 Main',true,'','1 Main',0), /sq ft/);
  assert.equal(ownerFeedback('1 Main',true,'','1 Main',1200), '');
});

test('cleaner setup explains invalid entries and prevents dropping extra towns', () => {
  assert.match(cleanerFeedback(false,true,0,0), /town/);
  assert.match(cleanerFeedback(true,false,2,40), /extra town/);
  assert.match(cleanerFeedback(true,true,FIELD_LIMITS.serviceTownsMax+1,40), /up to/);
  assert.match(cleanerFeedback(true,true,1,0), /hourly/);
  assert.equal(cleanerFeedback(true,true,1,15), '');
  assert.equal(cleanerFeedback(true,true,1,300), '');
});
