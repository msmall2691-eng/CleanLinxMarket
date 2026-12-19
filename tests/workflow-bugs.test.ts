/**
 * Workflow bug fixes: cleaner setup gate and merge, payout return, host filters,
 * host type at setup, first-clean property pick, honest checklist copy.
 *
 * Run with:
 *   npx tsx --test tests/workflow-bugs.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import {
  getOnboardingStep,
  hasFinishedCleanerSetup,
  hostTypeForPropertyType,
} from '../src/lib/onboarding.ts';
import { buildCleanerSetupPatch } from '../src/lib/cleanerSetup.ts';
import { HOST_STATUS_FILTER_TABS, matchesHostStatusFilter } from '../src/lib/hostJobFilters.ts';
import { pickPropertyForFirstClean } from '../src/lib/firstClean.ts';
import {
  isStripeOnboardingUrl,
  readPayoutReturnFlag,
  stripPayoutReturnFlag,
} from '../src/lib/payoutReturn.ts';
import type { JobStatus, Property } from '../src/types/linx.ts';

const WORKSPACE_SRC = fs.readFileSync('src/components/WorkspaceShell.tsx', 'utf8');
const CLEANER_SETUP_SRC = fs.readFileSync('src/components/onboarding/CleanerSetupScreen.tsx', 'utf8');
const APP_SRC = fs.readFileSync('src/App.tsx', 'utf8');
const BILLING_SRC = fs.readFileSync('src/components/StripeBillingPanel.tsx', 'utf8');

describe('Bug 1 – hiding the profile keeps a cleaner in the app', () => {
  it('a hidden cleaner with towns and a rate has finished setup', () => {
    assert.equal(
      getOnboardingStep({
        role: 'cleaner',
        propertyCount: 0,
        jobCount: 0,
        cleanerActive: false,
        cleanerHasRate: true,
        cleanerHasServiceTowns: true,
      }),
      'checklist'
    );
    assert.equal(
      getOnboardingStep({
        role: 'cleaner',
        propertyCount: 0,
        jobCount: 4,
        cleanerActive: false,
        cleanerHasRate: true,
        cleanerHasServiceTowns: true,
      }),
      'ready'
    );
  });

  it('a brand-new cleaner (no towns, not live) still sees setup', () => {
    assert.equal(
      hasFinishedCleanerSetup({ cleanerActive: false, cleanerHasRate: true, cleanerHasServiceTowns: false }),
      false
    );
    assert.equal(
      hasFinishedCleanerSetup({ cleanerActive: true, cleanerHasRate: false, cleanerHasServiceTowns: true }),
      false
    );
  });

  it('older live profiles without towns stay set up', () => {
    assert.equal(hasFinishedCleanerSetup({ cleanerActive: true, cleanerHasRate: true }), true);
  });

  it('setup save on an existing profile only sends the fields it edits', () => {
    const patch = buildCleanerSetupPatch({
      existsAlready: true,
      displayName: 'Sam',
      photoUrl: 'https://example.com/a.png',
      homeTown: ' Biddeford, ME ',
      serviceTowns: ['Saco, ME', 'Biddeford, ME'],
      hourlyGuide: 52,
      marketplaceActive: true,
    });
    assert.deepEqual(Object.keys(patch).sort(), [
      'homeTown',
      'hourlyGuide',
      'marketplaceActive',
      'serviceTowns',
    ]);
    assert.equal(patch.homeTown, 'Biddeford, ME');
    assert.equal(patch.hourlyGuide, 52);
    for (const kept of [
      'bio',
      'references',
      'availability',
      'yearsExperience',
      'bookingMode',
      'ecoCertified',
      'deepCertified',
      'oshaCertified',
      'displayName',
      'photoUrl',
    ]) {
      assert.ok(!(kept in patch), `${kept} must not be overwritten`);
    }
  });

  it('setup save on a new profile clears the server sample text', () => {
    const patch = buildCleanerSetupPatch({
      existsAlready: false,
      displayName: 'Sam',
      photoUrl: '',
      homeTown: 'Saco, ME',
      serviceTowns: ['Saco, ME'],
      hourlyGuide: 10,
      marketplaceActive: true,
    });
    assert.equal(patch.bio, '');
    assert.equal(patch.supplyNotes, '');
    assert.equal(patch.bringsSupplies, false);
    assert.equal(patch.bookingMode, 'manual');
    assert.equal(patch.hourlyGuide, 15, 'rate is clamped to the minimum');
  });

  it('workspace passes service towns into the onboarding gate', () => {
    assert.match(WORKSPACE_SRC, /cleanerHasServiceTowns:/);
  });
});

describe('Bug 2 – payout return from Stripe', () => {
  it('reads and strips the stripe_connect flag', () => {
    assert.equal(readPayoutReturnFlag('?stripe_connect=return'), 'return');
    assert.equal(readPayoutReturnFlag('?a=1&stripe_connect=refresh'), 'refresh');
    assert.equal(readPayoutReturnFlag('?stripe_connect=other'), null);
    assert.equal(readPayoutReturnFlag(''), null);
    assert.equal(stripPayoutReturnFlag('?stripe_connect=return'), '');
    assert.equal(stripPayoutReturnFlag('?a=1&stripe_connect=return'), '?a=1');
  });

  it('only follows https Stripe links', () => {
    assert.equal(isStripeOnboardingUrl('https://connect.stripe.com/setup/e/acct_1/abc'), true);
    assert.equal(isStripeOnboardingUrl('http://connect.stripe.com/setup'), false);
    assert.equal(isStripeOnboardingUrl('https://stripe.com.evil.example/'), false);
    assert.equal(isStripeOnboardingUrl('not a url'), false);
  });

  it('App reopens the workspace on Earnings after payout setup', () => {
    assert.match(APP_SRC, /payment\|tip\|billing\|stripe_connect/);
    assert.match(APP_SRC, /payoutReturnRef\.current \? 'ledger' : 'default'/);
  });

  it('payout setup goes to Stripe in the same tab', () => {
    assert.match(BILLING_SRC, /window\.location\.assign\(res\.onboardingUrl\)/);
    assert.ok(!BILLING_SRC.includes('Open it in a new tab to complete setup'));
    assert.match(BILLING_SRC, /Continue payout setup/);
  });
});

describe('Bug 4 – host status filters match their labels', () => {
  const all: JobStatus[] = [
    'open',
    'pending_acceptance',
    'hired',
    'on_the_way',
    'arrived',
    'completed',
    'paid',
    'cancelled',
    'expired',
  ];
  const pick = (filter: string) => all.filter((s) => matchesHostStatusFilter(s, filter));

  it('labels', () => {
    assert.deepEqual(
      HOST_STATUS_FILTER_TABS.map((t) => t.label),
      ['Active', 'Done', 'All']
    );
  });

  it('Done covers finished cleans, paid or waiting to be paid', () => {
    assert.deepEqual(pick('done'), ['completed', 'paid']);
  });

  it('Active keeps a finished clean that still needs paying', () => {
    assert.deepEqual(pick('active'), [
      'open',
      'pending_acceptance',
      'hired',
      'on_the_way',
      'arrived',
      'completed',
    ]);
  });

  it('All shows everything', () => {
    assert.deepEqual(pick('all'), all);
  });
});

describe('Bug 5 – host type at setup', () => {
  it('maps the picked property type', () => {
    assert.equal(hostTypeForPropertyType('airbnb_str'), 'str_host');
    assert.equal(hostTypeForPropertyType('residential'), 'residential');
    // Commercial keeps per-clean billing; the property itself stays 'commercial'.
    assert.equal(hostTypeForPropertyType('commercial'), 'residential');
  });
});

describe('Bug 6 – honest getting-started steps', () => {
  const prop = (id: string, seconds?: number): Property =>
    ({ id, ...(seconds !== undefined ? { createdAt: { seconds } } : {}) }) as unknown as Property;

  it('preselects the only or newest property for the first clean', () => {
    assert.equal(pickPropertyForFirstClean([]), undefined);
    assert.equal(pickPropertyForFirstClean([prop('a')])?.id, 'a');
    assert.equal(pickPropertyForFirstClean([prop('a', 10), prop('b', 30), prop('c', 20)])?.id, 'b');
    assert.equal(pickPropertyForFirstClean([prop('a', 10), prop('b')]), undefined);
  });

  it('setup copy no longer promises hosts can find you right away', () => {
    assert.ok(!CLEANER_SETUP_SRC.includes('Hosts can find you once you save'));
    assert.match(CLEANER_SETUP_SRC, /Next: ID check and payouts, then you can claim jobs\./);
  });

  it('checklists drop always-ticked steps and the bid wording', () => {
    assert.ok(!WORKSPACE_SRC.includes("label: 'Finish your profile'"));
    assert.ok(!WORKSPACE_SRC.includes("label: 'Add a property'"));
    assert.ok(!WORKSPACE_SRC.includes('Bid on local cleans'));
    assert.match(WORKSPACE_SRC, /pickPropertyForFirstClean\(properties\)/);
  });

  it('ID upload updates the checklist hint', () => {
    assert.match(WORKSPACE_SRC, /idSubmittedThisSession/);
    assert.match(WORKSPACE_SRC, /onIdSubmitted=/);
  });
});
