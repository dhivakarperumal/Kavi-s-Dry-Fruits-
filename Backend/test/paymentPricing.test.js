const test = require('node:test');
const assert = require('node:assert/strict');
const { getComboPrice } = require('../src/utils/paymentPricing');

test('uses the same combo price priority as the public catalog', () => {
  assert.equal(
    getComboPrice(
      { offerPrice: 299, price: 350 },
      { offerPrice: 120, mrp: 499 }
    ),
    299
  );
  assert.equal(
    getComboPrice(
      {},
      { offerPrice: 120, mrp: 499 }
    ),
    120
  );
});
