const express = require('express');
const rateLimit = require('express-rate-limit');
const { getSettings, getPublicSettings, updateSettings, getDistance } = require('../controllers/settingsController');
const { authenticate, requireAdmin } = require('../middleware/auth');
const router = express.Router();
const distanceLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

router.get('/public', getPublicSettings);
router.get('/', authenticate, requireAdmin, getSettings);
router.post('/', authenticate, requireAdmin, updateSettings);
router.get('/distance', distanceLimiter, getDistance);

module.exports = router;
