/**
 * Duplicate-charge protection for tips and subscriptions.
 *
 * Run with:
 *   npx tsx --test tests/payments-duplicate-protection.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import { createLinxApp } from '../server.ts';
import {
  buildSubscriptionCheckoutIdempotencyKey,
  buildTipCheckoutIdempotencyKey,
  hasLiveSubscriptionForPlan,
} from '../server/stripeService.ts';

test('tip idempotency key is stable for a retry and distinct for a different tip', () => {
  const t0 = 1_700_000_000_000;
  const a = buildTipCheckoutIdempotencyKey('job_1', 'host_1', 2000, 'thanks', t0);
  const retry = buildTipCheckoutIdempotencyKey('job_1', 'host_1', 2000, 'thanks', t0 + 30_000);
  assert.equal(a, retry);
  assert.notEqual(a, buildTipCheckoutIdempotencyKey('job_1', 'host_1', 2500, 'thanks', t0));
  assert.notEqual(a, buildTipCheckoutIdempotencyKey('job_1', 'host_2', 2000, 'thanks', t0));
  assert.notEqual(a, buildTipCheckoutIdempotencyKey('job_1', 'host_1', 2000, 'thanks', t0 + 6 * 60_000));
  assert.match(a, /^linx:tip:[0-9a-f]{32}$/);
});

test('subscription idempotency key is stable per uid+plan+quantity within the window', () => {
  const t0 = 1_700_000_000_000;
  const a = buildSubscriptionCheckoutIdempotencyKey('host_1', 'str_pro', 3, t0);
  assert.equal(a, buildSubscriptionCheckoutIdempotencyKey('host_1', 'str_pro', 3, t0 + 10_000));
  assert.notEqual(a, buildSubscriptionCheckoutIdempotencyKey('host_1', 'home_pass', 1, t0));
  assert.notEqual(a, buildSubscriptionCheckoutIdempotencyKey('host_1', 'str_pro', 4, t0));
});

function fakeStripe(subs: Array<Partial<Stripe.Subscription>>) {
  return {
    subscriptions: {
      list: async () => ({ data: subs }),
    },
  } as unknown as Pick<Stripe, 'subscriptions'>;
}

test('an active subscription for the same plan blocks a second checkout', async () => {
  const stripe = fakeStripe([
    { status: 'active', metadata: { plan: 'str_pro' }, items: { data: [] } } as unknown as Stripe.Subscription,
  ]);
  assert.equal(await hasLiveSubscriptionForPlan(stripe, 'cus_1', 'str_pro', 'price_str'), true);
  assert.equal(await hasLiveSubscriptionForPlan(stripe, 'cus_1', 'home_pass', 'price_hp'), false);
});

test('a subscription is matched by price id when plan metadata is missing', async () => {
  const stripe = fakeStripe([
    {
      status: 'trialing',
      metadata: {},
      items: { data: [{ price: { id: 'price_hp' } }] },
    } as unknown as Stripe.Subscription,
  ]);
  assert.equal(await hasLiveSubscriptionForPlan(stripe, 'cus_1', 'home_pass', 'price_hp'), true);
});

test('a canceled subscription does not block a new checkout', async () => {
  const stripe = fakeStripe([
    { status: 'canceled', metadata: { plan: 'home_pass' }, items: { data: [] } } as unknown as Stripe.Subscription,
  ]);
  assert.equal(await hasLiveSubscriptionForPlan(stripe, 'cus_1', 'home_pass', 'price_hp'), false);
});

test('the legacy non-Stripe tip route is gone', async () => {
  const app = createLinxApp();
  const server = app.listen(0);
  try {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const res = await fetch(`http://127.0.0.1:${port}/api/jobs/job_1/tip`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer x' },
      body: JSON.stringify({ tipAmount: 20 }),
    });
    assert.equal(res.status, 404);
  } finally {
    server.close();
  }
});

test('getStripeReadiness reports the subscription prices under the names the admin console reads', async () => {
  const { getStripeReadiness } = await import('../server/stripeService.ts');
  const prevStr = process.env.STRIPE_STR_PRICE_ID;
  const prevHome = process.env.STRIPE_HOME_PASS_PRICE_ID;
  process.env.STRIPE_STR_PRICE_ID = 'price_str_test';
  process.env.STRIPE_HOME_PASS_PRICE_ID = 'price_home_test';
  try {
    const readiness = getStripeReadiness();
    assert.equal(readiness.strPriceConfigured, true);
    assert.equal(readiness.homePassPriceConfigured, true);
  } finally {
    if (prevStr === undefined) delete process.env.STRIPE_STR_PRICE_ID; else process.env.STRIPE_STR_PRICE_ID = prevStr;
    if (prevHome === undefined) delete process.env.STRIPE_HOME_PASS_PRICE_ID; else process.env.STRIPE_HOME_PASS_PRICE_ID = prevHome;
  }
});
