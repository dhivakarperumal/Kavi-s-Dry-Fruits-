const express = require('express');
const router = express.Router();
const seoController = require('../controllers/seoController');
const { authenticate, requireAdmin } = require('../middleware/auth');

router.get('/', authenticate, requireAdmin, seoController.getSEOKeywords);
router.get('/:id', authenticate, requireAdmin, seoController.getSEOKeywordById);
router.post('/', authenticate, requireAdmin, seoController.addSEOKeywords);
router.put('/:id', authenticate, requireAdmin, seoController.updateSEOKeyword);
router.delete('/:id', authenticate, requireAdmin, seoController.deleteSEOKeyword);

module.exports = router;