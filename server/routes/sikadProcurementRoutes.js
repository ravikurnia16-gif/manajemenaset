const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/sikadProcurementController');
const { isSarprasAuthorized } = require('../services/sikadProcurementService');

// Middleware API Key khusus integrasi server-to-server dari SIKAD Keuangan
const verifySikadApiKey = (req, res, next) => {
    const expectedKey = process.env.SIKAD_API_KEY || (process.env.NODE_ENV !== 'production' ? 'sikad-simas-dev-key' : '');
    if (!expectedKey) {
        return res.status(503).json({ success: false, error: 'SIKAD_API_KEY belum dikonfigurasi di server.' });
    }
    const headerKey =
        req.headers['x-api-key'] ||
        (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
            ? req.headers.authorization.slice(7).trim()
            : '');
    if (!headerKey || headerKey !== expectedKey) {
        return res.status(401).json({ success: false, error: 'API Key SIKAD tidak valid.' });
    }
    next();
};

const authorizeSarpras = (req, res, next) => {
    if (!isSarprasAuthorized(req.user)) {
        return res.status(403).json({ error: 'Akses ditolak. Khusus Bidang Sarana / Admin Aset.' });
    }
    next();
};

// ==========================================
// ENDPOINT EKSTERNAL UNTUK SIKAD KEUANGAN
// ==========================================
router.post('/incoming', verifySikadApiKey, ctrl.incomingFromSikad);
router.post('/:sikadId/finance-approve', verifySikadApiKey, ctrl.financeApproveFromSikad);
router.get('/status/:sikadId', verifySikadApiKey, ctrl.getExternalStatus);

// ==========================================
// ENDPOINT INTERNAL UI SIMAS (SARPRAS)
// ==========================================
router.use(verifyToken, authorizeSarpras);

router.get('/', ctrl.list);
router.post('/dev/simulate-incoming', ctrl.simulateIncoming);
router.get('/:id', ctrl.getById);
router.put('/:id/vendor', ctrl.updateVendor);
router.post('/:id/mark-purchased', ctrl.markPurchased);
router.post('/:id/finalize', ctrl.finalize);
router.post('/:id/dev/simulate-finance-approve', ctrl.simulateFinanceApprove);
router.delete('/:id', ctrl.remove);

module.exports = router;
