const express = require('express');
const rateLimit = require('express-rate-limit');
const { authenticate } = require('../middleware/auth');
const { createPaymentOrder, verifyPayment } = require('../controllers/paymentController');

const router = express.Router();
const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post('/order', authenticate, paymentLimiter, createPaymentOrder);
router.post('/verify', authenticate, paymentLimiter, verifyPayment);

module.exports = router;
