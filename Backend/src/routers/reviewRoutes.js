const express = require('express');
const router = express.Router();
const reviewController = require('../controllers/reviewController');
const { authenticate, requireAdmin } = require('../middleware/auth');

router.get('/', reviewController.getReviews);
router.post('/', authenticate, reviewController.addReview);
router.put('/:id', authenticate, requireAdmin, reviewController.updateReview);
router.delete('/:id', authenticate, requireAdmin, reviewController.deleteReview);

module.exports = router;
