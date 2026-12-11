const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/spmbProcurementController');
const { verifyToken } = require('../middleware/authMiddleware');

const authorizeSpmbEditor = (req, res, next) => {
    const role = req.user?.role || '';
    const pos = (req.user?.position || '').toLowerCase();
    const allowed =
        ['SUPER_ADMIN', 'ADMIN_ASET'].includes(role) ||
        pos.includes('kepala bidang sarana');
    if (!allowed) {
        return res.status(403).json({
            error: 'Akses ditolak. Hanya Admin Aset dan Kepala Bidang Sarana yang dapat mengubah/update progres Pengadaan SPMB.'
        });
    }
    next();
};

router.use(verifyToken);

// Seluruh pengguna terautentikasi dapat melihat pemantauan Pengadaan SPMB
router.get('/', ctrl.list);

// Hanya Admin Aset & posisi Kepala Bidang Sarana yang dapat membuat/mengubah/update progres
router.post('/', authorizeSpmbEditor, ctrl.create);
router.put('/:id', authorizeSpmbEditor, ctrl.update);
router.post('/:id/complete', authorizeSpmbEditor, ctrl.markComplete);
router.delete('/:id', authorizeSpmbEditor, ctrl.remove);

module.exports = router;
