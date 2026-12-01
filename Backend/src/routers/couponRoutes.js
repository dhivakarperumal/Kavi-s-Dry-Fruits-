const express = require('express');
const { getCoupons, createCoupon, deleteCoupon, validateCoupon } = require('../controllers/couponController');
const { authenticate, requireAdmin } = require('../middleware/auth');
const router = express.Router();

router.get('/', authenticate, requireAdmin, getCoupons);
router.post('/', authenticate, requireAdmin, createCoupon);
router.post('/validate', validateCoupon);
router.delete('/:id', authenticate, requireAdmin, deleteCoupon);

module.exports = router;
