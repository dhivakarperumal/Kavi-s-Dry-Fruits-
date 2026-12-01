const express = require('express');
const router = express.Router();
const contactFormController = require('../controllers/contactFormController');
const { authenticate, requireAdmin } = require('../middleware/auth');

router.get('/', authenticate, requireAdmin, contactFormController.getContactSubmissions);
router.post('/', contactFormController.createContactSubmission);

module.exports = router;
