const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/spmbProcurementController');
const { verifyToken, authorizeRole } = require('../middleware/authMiddleware');

router.use(verifyToken);
router.use(authorizeRole(['SUPER_ADMIN', 'ADMIN_ASET']));

router.get('/', ctrl.list);
router.post('/', ctrl.create);
router.put('/:id', ctrl.update);
router.post('/:id/complete', ctrl.markComplete);
router.delete('/:id', ctrl.remove);

module.exports = router;
