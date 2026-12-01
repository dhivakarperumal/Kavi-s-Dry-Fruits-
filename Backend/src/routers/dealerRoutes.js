const express = require('express');
const router = express.Router();
const dealerController = require('../controllers/dealerController');
const { authenticate, requireAdmin } = require('../middleware/auth');

router.get('/', authenticate, requireAdmin, dealerController.getDealers);
router.post('/', authenticate, requireAdmin, dealerController.addDealer);
router.put('/:id', authenticate, requireAdmin, dealerController.updateDealer);
router.delete('/:id', authenticate, requireAdmin, dealerController.deleteDealer);

module.exports = router;
