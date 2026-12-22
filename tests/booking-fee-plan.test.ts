/**
 * The $6 per-booking fee is waived only by the plan that covers the job type.
 *
 * Run with:
 *   npx tsx --test tests/booking-fee-plan.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeServerJobCheckoutAmounts,
  hostBookingFeeWaived,
  isStrJob,
} from '../server/stripeService.ts';
import { FIELD_LIMITS, type Job, type UserAccount } from '../src/types/linx.ts';

const FEE_CENTS = FIELD_LIMITS.residentialPerJobFee * 100;

function account(
  plan: UserAccount['strSubscriptionPlan'],
  status: UserAccount['strSubscriptionStatus']
): UserAccount {
  return {
    uid: 'host_1',
    displayName: 'Host',
    email: 'host@example.com',
    role: 'customer',
    activeView: 'host',
    hostType: 'str_host',
    weeklyReminderDay: 'Sunday',
    strSubscriptionPlan: plan,
    strSubscriptionStatus: status,
  } as UserAccount;
}

function feeFor(acct: UserAccount | null, str: boolean): number {
  return computeServerJobCheckoutAmounts({
    agreedPriceUsd: 180,
    hostBookingFeeWaived: hostBookingFeeWaived(acct, str),
  }).hostBookingFeeCents;
}

test('Home Pass + STR job: fee charged', () => {
  assert.equal(feeFor(account('home_pass', 'active'), true), FEE_CENTS);
});

test('Home Pass + residential job: fee waived', () => {
  assert.equal(feeFor(account('home_pass', 'active'), false), 0);
  assert.equal(feeFor(account('home_pass', 'trialing'), false), 0);
});

test('STR Pro + residential job: fee charged', () => {
  assert.equal(feeFor(account('str_pro', 'active'), false), FEE_CENTS);
});

test('STR Pro + STR job: fee waived', () => {
  assert.equal(feeFor(account('str_pro', 'active'), true), 0);
});

test('no subscription: fee charged on both job kinds', () => {
  assert.equal(feeFor(null, true), FEE_CENTS);
  assert.equal(feeFor(null, false), FEE_CENTS);
  assert.equal(feeFor(account(undefined, undefined), false), FEE_CENTS);
  assert.equal(feeFor(account('none', 'none'), false), FEE_CENTS);
});

test('cancelled or lapsed subscription: fee charged', () => {
  assert.equal(feeFor(account('none', 'canceled'), false), FEE_CENTS);
  assert.equal(feeFor(account('home_pass', 'canceled'), false), FEE_CENTS);
  assert.equal(feeFor(account('home_pass', 'past_due'), false), FEE_CENTS);
  assert.equal(feeFor(account('str_pro', 'unpaid'), true), FEE_CENTS);
});

test('isStrJob reads the property type, falling back to the job itself', () => {
  const turnover = { cleanType: 'turnover', source: 'airbnb_ical' } as Pick<Job, 'cleanType' | 'source'>;
  const standard = { cleanType: 'standard', source: 'manual' } as Pick<Job, 'cleanType' | 'source'>;
  assert.equal(isStrJob(standard, { propertyType: 'airbnb_str' }), true);
  assert.equal(isStrJob(turnover, { propertyType: 'residential' }), false);
  assert.equal(isStrJob(turnover, null), true);
  assert.equal(isStrJob(standard, null), false);
  assert.equal(isStrJob({ cleanType: 'standard', source: 'airbnb_ical' } as Job, null), true);
});
