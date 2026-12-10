const express = require('express');
const router = express.Router();
const officialResidenceController = require('../controllers/officialResidenceController');
const { verifyToken, authorizeRole } = require('../middleware/authMiddleware');

const manageRoles = authorizeRole(['SUPER_ADMIN', 'ADMIN_ASET', 'KEPALA_BIDANG', 'KABID_SARPRAS']);

// Middleware to protect all routes
router.use(verifyToken);

// Dashboard
router.get('/dashboard', officialResidenceController.getDashboardStats);

// Units
router.get('/units', officialResidenceController.getAllUnits);
router.post('/units', manageRoles, officialResidenceController.createUnit);
router.put('/units/:id', manageRoles, officialResidenceController.updateUnit);
router.delete('/units/:id', manageRoles, officialResidenceController.deleteUnit);

// Residents
router.get('/residents', officialResidenceController.getAllResidents);
router.post('/residents', manageRoles, officialResidenceController.createResident);
router.put('/residents/:id', manageRoles, officialResidenceController.updateResident);
router.delete('/residents/:id', manageRoles, officialResidenceController.deleteResident);

// Maintenance
router.get('/maintenance', officialResidenceController.getAllMaintenance);
router.post('/maintenance', officialResidenceController.reportMaintenance);
router.put('/maintenance/:id', manageRoles, officialResidenceController.updateMaintenance);
router.delete('/maintenance/:id', manageRoles, officialResidenceController.deleteMaintenance);

// MOU
router.get('/mou', officialResidenceController.getAllMOUs);
router.post('/mou', manageRoles, officialResidenceController.createMOU);
router.post('/mou/:id/renew', manageRoles, officialResidenceController.renewMOU);
router.put('/mou/:id', manageRoles, officialResidenceController.updateMOU);
router.delete('/mou/:id', manageRoles, officialResidenceController.deleteMOU);

module.exports = router;
