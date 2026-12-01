const express = require('express');
const router = express.Router();
const stickerController = require('../controllers/stickerController');
const { authenticate, requireAdmin } = require('../middleware/auth');

router.get('/products', authenticate, requireAdmin, stickerController.getProducts);
router.post('/', authenticate, requireAdmin, stickerController.saveStickerRecord);
router.get('/', authenticate, requireAdmin, stickerController.getStickerRecords);
router.delete('/:id', authenticate, requireAdmin, stickerController.deleteStickerRecord);

module.exports = router;
