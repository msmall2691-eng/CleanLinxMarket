/**
 * STR Pro quantity follows the host's billable listing count.
 *
 * Run with:
 *   npx tsx --test tests/str-pro-quantity.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import type { Firestore } from 'firebase-admin/firestore';
import {
  clampStrProQuantity,
  countBillableStrProperties,
  pickStrProSubscription,
  reconcileAllStrProSubscriptions,
  reconcileStrProSubscriptionQuantity,
} from '../server/stripeService.ts';

// ---------------------------------------------------------------------------
// Minimal in-memory Firestore: doc get/set(merge), where-chains with ==, size.
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;

class FakeDoc {
  constructor(readonly id: string, private readonly store: Map<string, Row>) {}
  async get() {
    const data = this.store.get(this.id);
    return { id: this.id, exists: Boolean(data), data: () => data, ref: this };
  }
  async set(patch: Row, opts?: { merge?: boolean }) {
    const prev = opts?.merge ? this.store.get(this.id) || {} : {};
    this.store.set(this.id, { ...prev, ...patch });
  }
}

class FakeQuery {
  private readonly filters: Array<[string, unknown]> = [];
  constructor(private readonly store: Map<string, Row>) {}
  where(field: string, op: string, value: unknown) {
    assert.equal(op, '==');
    this.filters.push([field, value]);
    return this;
  }
  async get() {
    const docs = Array.from(this.store.entries())
      .filter(([, row]) => this.filters.every(([f, v]) => row[f] === v))
      .map(([id, row]) => ({ id, data: () => row }));
    return { docs, size: docs.length };
  }
}

class FakeFirestore {
  readonly stores = new Map<string, Map<string, Row>>();
  collection(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, new Map());
    const store = this.stores.get(name)!;
    return {
      doc: (id: string) => new FakeDoc(id, store),
      where: (f: string, op: string, v: unknown) => new FakeQuery(store).where(f, op, v),
    };
  }
  seed(collection: string, id: string, row: Row) {
    this.collection(collection);
    this.stores.get(collection)!.set(id, row);
  }
  asDb(): Firestore {
    return this as unknown as Firestore;
  }
}

// ---------------------------------------------------------------------------
// Mocked Stripe: records update() calls.
// ---------------------------------------------------------------------------
function fakeStripe(subs: Array<Partial<Stripe.Subscription>>) {
  const updates: Array<{ id: string; params: Stripe.SubscriptionUpdateParams; options?: Stripe.RequestOptions }> = [];
  const client = {
    subscriptions: {
      list: async (params: Stripe.SubscriptionListParams) => ({
        data: subs.filter((s) => !params.customer || (s.customer as string) === params.customer),
      }),
      update: async (id: string, params: Stripe.SubscriptionUpdateParams, options?: Stripe.RequestOptions) => {
        updates.push({ id, params, options });
        return { id } as Stripe.Subscription;
      },
    },
  } as unknown as Pick<Stripe, 'subscriptions'>;
  return { client, updates };
}

function strSub(quantity: number, overrides: Partial<Stripe.Subscription> = {}): Stripe.Subscription {
  return {
    id: 'sub_str',
    customer: 'cus_1',
    status: 'active',
    metadata: { plan: 'str_pro', linxUid: 'host_1' },
    items: { data: [{ id: 'si_1', quantity, price: { id: 'price_str' } }] },
    ...overrides,
  } as unknown as Stripe.Subscription;
}

function hostDb(opts: { plan?: string; status?: string; customer?: string | null; connected: number; unconnected?: number; residential?: number }) {
  const db = new FakeFirestore();
  db.seed('users', 'host_1', {
    role: 'customer',
    strSubscriptionPlan: opts.plan ?? 'str_pro',
    strSubscriptionStatus: opts.status ?? 'active',
    ...(opts.customer === null ? {} : { stripeCustomerId: opts.customer ?? 'cus_1' }),
  });
  for (let i = 0; i < opts.connected; i++) {
    db.seed('properties', `str_c_${i}`, { hostId: 'host_1', propertyType: 'airbnb_str', icalConnected: true });
  }
  for (let i = 0; i < (opts.unconnected ?? 0); i++) {
    db.seed('properties', `str_u_${i}`, { hostId: 'host_1', propertyType: 'airbnb_str', icalConnected: false });
  }
  for (let i = 0; i < (opts.residential ?? 0); i++) {
    db.seed('properties', `res_${i}`, { hostId: 'host_1', propertyType: 'residential', icalConnected: true });
  }
  // Another host's listings must never count.
  db.seed('properties', 'other', { hostId: 'host_2', propertyType: 'airbnb_str', icalConnected: true });
  return db;
}

const quiet = { log: () => undefined, warn: () => undefined };

test('billable count = this host\'s STR properties with a connected calendar', async () => {
  const db = hostDb({ connected: 3, unconnected: 2, residential: 1 });
  assert.equal(await countBillableStrProperties(db.asDb(), 'host_1'), 3);
});

test('quantity is clamped to 1..50', () => {
  assert.equal(clampStrProQuantity(0), 1);
  assert.equal(clampStrProQuantity(-4), 1);
  assert.equal(clampStrProQuantity(7), 7);
  assert.equal(clampStrProQuantity(99), 50);
  assert.equal(clampStrProQuantity(Number.NaN), 1);
});

test('raises the Stripe quantity with prorations when listings were added', async () => {
  const db = hostDb({ connected: 4 });
  const { client, updates } = fakeStripe([strSub(2)]);
  const result = await reconcileStrProSubscriptionQuantity({ db: db.asDb(), uid: 'host_1', stripe: client, logger: quiet });
  assert.deepEqual(result, { outcome: 'updated', subscriptionId: 'sub_str', previousQuantity: 2, quantity: 4, billableCount: 4 });
  assert.equal(updates.length, 1);
  assert.equal(updates[0].id, 'sub_str');
  assert.deepEqual(updates[0].params.items, [{ id: 'si_1', quantity: 4 }]);
  assert.equal(updates[0].params.proration_behavior, 'create_prorations');
  assert.match(String(updates[0].options?.idempotencyKey), /^linx:subqty:[0-9a-f]{32}$/);
  const user = await db.collection('users').doc('host_1').get();
  assert.equal(user.data()?.strSubscriptionQuantity, 4);
});

test('lowers the quantity when listings were removed, never below 1', async () => {
  const db = hostDb({ connected: 0 });
  const { client, updates } = fakeStripe([strSub(3)]);
  const result = await reconcileStrProSubscriptionQuantity({ db: db.asDb(), uid: 'host_1', stripe: client, logger: quiet });
  assert.equal(result.outcome, 'updated');
  assert.deepEqual(updates[0].params.items, [{ id: 'si_1', quantity: 1 }]);
});

test('is idempotent: a matching quantity makes no Stripe call', async () => {
  const db = hostDb({ connected: 2 });
  const { client, updates } = fakeStripe([strSub(2)]);
  const first = await reconcileStrProSubscriptionQuantity({ db: db.asDb(), uid: 'host_1', stripe: client, logger: quiet });
  const second = await reconcileStrProSubscriptionQuantity({ db: db.asDb(), uid: 'host_1', stripe: client, logger: quiet });
  assert.equal(first.outcome, 'unchanged');
  assert.equal(second.outcome, 'unchanged');
  assert.equal(updates.length, 0);
});

test('never touches Stripe for hosts without a live STR Pro subscription', async () => {
  for (const opts of [
    { plan: 'home_pass', status: 'active', connected: 5 },
    { plan: 'str_pro', status: 'canceled', connected: 5 },
    { plan: 'str_pro', status: 'past_due', connected: 5 },
    { plan: 'none', status: 'none', connected: 5 },
  ]) {
    const db = hostDb(opts);
    const { client, updates } = fakeStripe([strSub(1)]);
    const result = await reconcileStrProSubscriptionQuantity({ db: db.asDb(), uid: 'host_1', stripe: client, logger: quiet });
    assert.deepEqual(result, { outcome: 'skipped', reason: 'no_str_pro_subscription' }, JSON.stringify(opts));
    assert.equal(updates.length, 0);
  }
  const noCustomer = hostDb({ connected: 5, customer: null });
  const { client, updates } = fakeStripe([strSub(1)]);
  assert.deepEqual(
    await reconcileStrProSubscriptionQuantity({ db: noCustomer.asDb(), uid: 'host_1', stripe: client, logger: quiet }),
    { outcome: 'skipped', reason: 'no_stripe_customer' }
  );
  assert.equal(updates.length, 0);
});

test('ignores Home Pass and cancelled subscriptions when picking the STR Pro one', () => {
  const homePass = strSub(1, { id: 'sub_hp', metadata: { plan: 'home_pass' } });
  const cancelled = strSub(5, { id: 'sub_old', status: 'canceled' });
  const byPrice = strSub(2, { id: 'sub_price', metadata: {} });
  assert.equal(pickStrProSubscription([homePass, cancelled], 'price_str'), null);
  assert.equal(pickStrProSubscription([homePass, cancelled, byPrice], 'price_str')?.id, 'sub_price');
  assert.equal(pickStrProSubscription([homePass, byPrice], 'price_other'), null);
  assert.equal(pickStrProSubscription([homePass, strSub(3)], '')?.id, 'sub_str');
});

test('the hourly sweep visits every STR Pro host and reports what changed', async () => {
  const db = hostDb({ connected: 3 });
  db.seed('users', 'host_hp', { strSubscriptionPlan: 'home_pass', strSubscriptionStatus: 'active', stripeCustomerId: 'cus_hp' });
  db.seed('users', 'host_ok', { strSubscriptionPlan: 'str_pro', strSubscriptionStatus: 'active', stripeCustomerId: 'cus_ok' });
  db.seed('properties', 'ok_1', { hostId: 'host_ok', propertyType: 'airbnb_str', icalConnected: true });
  const { client, updates } = fakeStripe([
    strSub(1), // host_1: 1 -> 3
    strSub(1, { id: 'sub_ok', customer: 'cus_ok' }), // host_ok: already 1
  ]);
  const summary = await reconcileAllStrProSubscriptions(db.asDb(), { stripe: client, logger: quiet });
  assert.deepEqual(summary, { hosts: 2, updated: 1, failed: 0 });
  assert.equal(updates.length, 1);
  assert.equal(updates[0].id, 'sub_str');
});
