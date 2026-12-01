const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateShippingCharge, getShippingRatePerKg } = require('../src/utils/shippingPricing');

test('charges Tamil Nadu by each started 1000 g with no free-shipping threshold', () => {
  assert.deepEqual(calculateShippingCharge(1000, 'Tamil Nadu'), {
    chargePaise: 10000,
    ratePerKg: 100,
    weightUnits: 1,
  });
  assert.equal(calculateShippingCharge(1750, 'Tamil Nadu').chargePaise, 20000);
  assert.equal(calculateShippingCharge(1000, 'Tamil Nadu').chargePaise, 10000);
});

test('charges other Indian states at the distinct default rate', () => {
  assert.equal(getShippingRatePerKg('Karnataka'), 150);
  assert.equal(calculateShippingCharge(1750, 'Karnataka').chargePaise, 30000);
});

test('rejects orders without a valid shippable weight', () => {
  assert.throws(() => calculateShippingCharge(0, 'Tamil Nadu'), RangeError);
});
