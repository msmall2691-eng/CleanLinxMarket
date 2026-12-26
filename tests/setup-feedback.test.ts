import { splitSetupAddress } from '../src/components/onboarding/address.ts';
import { cleanerPreviewTown, rememberCleanerTown } from '../src/lib/cleanerPreview.ts';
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

test('a complete US address pre-fills the town and ZIP without publishing the street', () => {
  assert.deepEqual(splitSetupAddress('12 Harbor Rd, Unit 4, Portland, me 04101-1234'), {
    street: '12 Harbor Rd, Unit 4',
    town: 'Portland, ME',
    zip: '04101',
    extension: '-1234',
  });
  assert.deepEqual(splitSetupAddress('12 Harbor Rd, Unit 4 04101'), {
    street: '12 Harbor Rd, Unit 4', town: undefined, zip: '04101', extension: '',
  });
  assert.deepEqual(splitSetupAddress('04101'), { street: '04101' });
  assert.deepEqual(splitSetupAddress('12 Harbor Rd'), { street: '12 Harbor Rd' });
});

test('cleaner town suggestions survive a redirect, expire and reject street details', (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key),
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  });
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  rememberCleanerTown('South Portland, ME');
  assert.equal(cleanerPreviewTown(), 'South Portland, ME');
  rememberCleanerTown('12 Harbor St, ME');
  assert.equal(values.size, 0);
  rememberCleanerTown('Portland, ME');
  rememberCleanerTown(null);
  assert.equal(cleanerPreviewTown(), '');
  rememberCleanerTown('Portland, ME');
  t.mock.method(Date, 'now', () => now + 16 * 60_000);
  assert.equal(cleanerPreviewTown(), '');
  assert.equal(values.size, 0);
});
