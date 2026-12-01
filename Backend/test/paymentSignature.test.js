const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { verifyRazorpaySignature } = require('../src/utils/paymentSignature');

test('accepts a valid Razorpay order payment signature', () => {
  const orderId = 'order_test_123';
  const paymentId = 'pay_test_456';
  const secret = 'test-secret';
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  assert.equal(verifyRazorpaySignature(orderId, paymentId, signature, secret), true);
});

test('rejects altered and malformed Razorpay signatures', () => {
  assert.equal(verifyRazorpaySignature('order_test_123', 'pay_test_456', '0'.repeat(64), 'test-secret'), false);
  assert.equal(verifyRazorpaySignature('order_test_123', 'pay_test_456', 'not-a-signature', 'test-secret'), false);
});
