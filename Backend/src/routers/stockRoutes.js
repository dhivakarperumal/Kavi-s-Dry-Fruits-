const express = require('express');
const { logStockHistory, getStockHistory, bulkStockUpdate } = require('../controllers/stockController');
const { authenticate, requireAdmin } = require('../middleware/auth');
const router = express.Router();

router.get('/', authenticate, requireAdmin, getStockHistory);
router.post('/', authenticate, requireAdmin, logStockHistory);
router.post('/bulk', authenticate, requireAdmin, bulkStockUpdate);

module.exports = router;
