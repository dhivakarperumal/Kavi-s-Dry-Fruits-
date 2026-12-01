const express = require('express');
const { getInvoices, createInvoice } = require('../controllers/invoiceController');
const { authenticate, requireAdmin } = require('../middleware/auth');
const router = express.Router();

router.get('/', authenticate, requireAdmin, getInvoices);
router.post('/', authenticate, requireAdmin, createInvoice);

module.exports = router;
