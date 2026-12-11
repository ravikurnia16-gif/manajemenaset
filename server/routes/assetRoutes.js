const express = require('express');
const {
    createAsset, getAllAssets, getAssetById, updateAsset, deleteAsset,
    batchImportAssets, deleteMultipleAssets, getFundingSources,
    validateAsset, validateMultipleAssets, getAssetPublic, getMediaAssets,
    getAssetSummary, getRoomValidationOverview, getAssetsGroupedByRoom,
    quickUpdateAssetsInValidation, reconcileGroupValidation, saveRoomValidationFinding
} = require('../controllers/assetController');
const {
    requestMutation, approveMutation, rejectMutation,
    getAllMovements, getMovementById, deleteMultipleMovements
} = require('../controllers/movementController');
const { verifyToken, authorizeRole } = require('../middleware/authMiddleware');
const { handleUpload } = require('../middleware/uploadMiddleware');
const router = express.Router();

const authorizeAssetValidation = (req, res, next) => {
    if (!['SUPER_ADMIN', 'ADMIN_ASET'].includes(req.user?.role)) {
        return res.status(403).json({ error: 'Akses ditolak. Fitur validasi aset hanya untuk Super Admin dan Admin Aset.' });
    }
    next();
};

router.get('/public/media', getMediaAssets);
router.get('/public/:id', getAssetPublic);
router.get('/funding-sources', verifyToken, getFundingSources);
router.get('/summary', verifyToken, getAssetSummary);
router.get('/validation/room-overview', verifyToken, authorizeAssetValidation, getRoomValidationOverview);
router.get('/validation/by-room', verifyToken, authorizeAssetValidation, getAssetsGroupedByRoom);
router.patch('/validation/quick-update', verifyToken, authorizeAssetValidation, quickUpdateAssetsInValidation);
router.patch('/validation/room-finding', verifyToken, authorizeAssetValidation, saveRoomValidationFinding);
router.post('/validation/group-reconcile', verifyToken, authorizeAssetValidation, reconcileGroupValidation);
router.post('/', verifyToken, handleUpload('image', 'assets'), createAsset);
router.get('/', verifyToken, getAllAssets);

// Mutation Routes
router.get('/movements/all', verifyToken, getAllMovements);
router.post('/movements/request', verifyToken, requestMutation);
router.post('/movements/approve', verifyToken, authorizeRole(['SUPER_ADMIN', 'ADMIN_ASET']), approveMutation);
router.post('/movements/reject', verifyToken, authorizeRole(['SUPER_ADMIN', 'ADMIN_ASET']), rejectMutation);
router.delete('/movements/bulk', verifyToken, authorizeRole(['SUPER_ADMIN', 'ADMIN_ASET']), deleteMultipleMovements);
router.get('/movements/:id', verifyToken, getMovementById);
router.post('/movements/:id/approve', verifyToken, authorizeRole(['SUPER_ADMIN', 'ADMIN_ASET']), approveMutation);
router.post('/movements/:id/reject', verifyToken, authorizeRole(['SUPER_ADMIN', 'ADMIN_ASET']), rejectMutation);

router.get('/:id', verifyToken, getAssetById);
router.post('/:id/validate', verifyToken, authorizeAssetValidation, validateAsset);
router.post('/validate/bulk', verifyToken, authorizeAssetValidation, validateMultipleAssets);
router.put('/:id', verifyToken, handleUpload('image', 'assets'), updateAsset);
router.delete('/bulk', verifyToken, authorizeRole(['SUPER_ADMIN', 'ADMIN_ASET']), deleteMultipleAssets);
router.delete('/:id', verifyToken, authorizeRole(['SUPER_ADMIN', 'ADMIN_ASET']), deleteAsset);
router.post('/import', verifyToken, batchImportAssets);

module.exports = router;
