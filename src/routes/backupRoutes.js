const express = require('express');
const router = express.Router();
const backupController = require('../controllers/backupController');
const { requireAuth } = require('../middlewares/authMiddleware');

router.get('/summary', requireAuth, backupController.getBackupSummary);
router.get('/export', requireAuth, backupController.exportDatabase);

module.exports = router;

