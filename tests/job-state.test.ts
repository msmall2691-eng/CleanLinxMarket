import assert from 'node:assert/strict';
import test from 'node:test';
import { isActiveJob, isFinished, isSettled, needsPayment } from '../src/lib/jobState.ts';

test('work progress is independent from payment and legacy manual settlements', () => {
  assert.equal(isActiveJob('arrived'), true);
  assert.equal(isActiveJob('completed'), false);
  assert.equal(isFinished('completed'), true);
  assert.equal(isSettled({status:'paid'}), true);
  assert.equal(isSettled({status:'completed', paymentStatus:'captured'}), true);
  assert.equal(needsPayment({status:'completed', paymentStatus:'captured'}), false);
  assert.equal(needsPayment({status:'completed', paymentStatus:'authorized'}), true);
  assert.equal(isSettled({status:'paid', paymentStatus:'refunded'}), false);
  assert.equal(needsPayment({status:'completed', paymentStatus:'refunded'}), false);
});

import { ownerScope } from '../src/lib/ownerScope.ts';
import { matchQuickAsk, quickAskStarters } from '../src/lib/quickAsk.ts';
import type { Job, Property } from '../src/types/linx.ts';

test('mixed portfolio follows saved type and owner, with a separate draft and orphan fallback', () => {
  const properties = ['airbnb_str','residential','commercial'].map((propertyType,i) =>
    ({hostId:'me',id:String(i),propertyType} as Property));
  const jobs = properties.map(p => ({hostId:'me',propertyId:p.id,cleanType:'deep'} as Job));
  jobs.push({hostId:'other',propertyId:'0'} as Job, {hostId:'me',propertyId:'old',cleanType:'turnover'} as Job);
  const draft = JSON.stringify({propertyId:'0',cleanType:'deep'});
  const home = ownerScope('me','residential',properties,jobs,draft);
  const rental = ownerScope('me','str_host',properties,jobs,draft);
  assert.deepEqual(home.jobs.map(j=>j.propertyId),['1','2']);
  assert.deepEqual(rental.jobs.map(j=>j.propertyId),['0','old']);
  assert.equal(home.visibleDraft,false);
  assert.equal(rental.visibleDraft,true);
  assert.equal(ownerScope('other','residential',properties,[]).properties.length,0);
});

test('homeowner and cleaner searches omit rental imports', () => {
  const home = {role:'host',hostType:'residential',today:'2026-07-15',properties:[{id:'a',name:'Oak',town:'Portland, ME'}]} as const;
  const context = {...home,properties:[...home.properties]};
  assert.doesNotMatch(JSON.stringify(quickAskStarters(context)), /turnover/i);
  const sync = (s: ReturnType<typeof matchQuickAsk>) => s.some(v => v.action.type === 'calendar_sync');
  assert.equal(sync(matchQuickAsk('sync airbnb',context)),false);
  assert.equal(sync(matchQuickAsk('sync airbnb',{...context,role:'cleaner'})),false);
  assert.equal(sync(matchQuickAsk('sync airbnb',{...context,hostType:'str_host'})),true);
});
