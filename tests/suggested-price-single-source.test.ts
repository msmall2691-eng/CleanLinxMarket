import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInstantQuote,
  defaultCleanTypeForProperty,
  suggestPropertyRateUsd,
  suggestedPriceUsd,
  suggestedPropertyPriceUsd,
} from '../src/lib/turnoverPricing.ts';

// One 3 bd / 2 ba / 1,600 sq ft residential home, as the walkthrough used.
const home = { beds: 3, baths: 2, sqft: 1600, propertyType: 'residential' as const };

test('post-modal prefill, add-form "Est." value and estimator agree for one home', () => {
  // PostJobModal prefill (no host-set rate) and HostSetupScreen default:
  const prefill = suggestedPropertyPriceUsd(home);
  // PropertiesCalendarView add-form "Instant Cleaning Cost Estimate" / "Use $X" button:
  const addFormEst = calculateInstantQuote({
    beds: home.beds,
    baths: home.baths,
    sqft: home.sqft,
    cleanType: defaultCleanTypeForProperty(home.propertyType),
  }).recommendedUsd;
  // Dashboard estimator widget with the same home selected, no surcharges:
  const estimator = calculateInstantQuote({
    beds: home.beds,
    baths: home.baths,
    sqft: home.sqft,
    cleanType: 'standard',
    frequency: 'one_time',
  }).recommendedUsd;
  // Low-price warning threshold source:
  const warningBase = suggestPropertyRateUsd(home.beds, home.baths, home.sqft, 'standard');

  assert.equal(prefill, addFormEst);
  assert.equal(addFormEst, estimator);
  assert.equal(estimator, warningBase);
  assert.ok(prefill > 0);
});

test('STR properties default to a turnover clean and still share one number', () => {
  const str = { ...home, propertyType: 'airbnb_str' as const };
  assert.equal(defaultCleanTypeForProperty('airbnb_str'), 'turnover');
  assert.equal(
    suggestedPropertyPriceUsd(str),
    suggestedPriceUsd({ beds: 3, baths: 2, sqft: 1600, cleanType: 'turnover' })
  );
  assert.equal(
    suggestedPropertyPriceUsd(str),
    suggestPropertyRateUsd(3, 2, 1600, 'turnover')
  );
});

test('a host-set defaultPrice is never below its own warning threshold when it equals the suggestion', () => {
  const suggested = suggestedPropertyPriceUsd(home);
  // PostJobModal / LowRateWarning flag prices under 75% of the suggestion.
  assert.ok(suggested >= suggested * 0.75);
  // The old hardcoded residential setup default ($120) would have tripped it for this home.
  assert.ok(120 < suggested * 0.75, `expected $120 to be under 75% of $${suggested}`);
});
