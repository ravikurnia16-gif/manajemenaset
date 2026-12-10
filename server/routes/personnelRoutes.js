const express = require('express');
const router = express.Router();
const personnelController = require('../controllers/personnelController');
const { verifyToken } = require('../middleware/authMiddleware');

router.use(verifyToken); // All personnel routes require authentication

// Reports
router.post('/reports', personnelController.createReport);
router.get('/reports', personnelController.getReports);
router.put('/reports/:id', personnelController.updateReport);
router.delete('/reports/:id', personnelController.deleteReport);
router.post('/reports/:id/review', personnelController.reviewReport);
// AI Summary route removed

// Assignments
router.post('/assignments', personnelController.createAssignment);
router.get('/assignments', personnelController.getAssignments);
router.delete('/assignments/purge-routine', personnelController.purgeRoutineAssignments);
router.put('/assignments/:id/status', personnelController.updateAssignmentStatus);
router.post('/assignments/:id/request-extension', personnelController.requestExtension);
router.post('/assignments/:id/handle-extension', personnelController.handleExtension);

// AI Summary & Daily WA Summary
router.get('/ai-summary', personnelController.getPersonnelAISummary);
router.post('/send-daily-summary', personnelController.sendDailyPersonnelSummary);

// Dashboard
router.get('/dashboard', verifyToken, personnelController.getPersonnelDashboard);
router.get('/kpi-leaderboard', personnelController.getKPILeaderboard);

// Routines
router.get('/routines', personnelController.getRoutines);
router.post('/routines', personnelController.createRoutine);
router.put('/routines/:id', personnelController.updateRoutine);
router.delete('/routines/:id', personnelController.deleteRoutine);

// Drivers
// Drivers
router.get('/drivers', personnelController.getDrivers);
router.post('/drivers/toggle', personnelController.toggleDriverDesignation);
router.put('/drivers/:id', personnelController.updateDriverInfo);
router.get('/drivers/:id/history', personnelController.getDriverHistory);

// Driver Violations
const { handleUpload, handleMultipleUploads } = require('../middleware/uploadMiddleware');
router.get('/violations', personnelController.getDriverViolations);
router.post('/violations', handleUpload('photo', 'violations'), personnelController.createDriverViolation);
router.delete('/violations/:id', personnelController.deleteDriverViolation);

// Staff List (Sarpras)
router.get('/staff', personnelController.getStaffSarpras);

// All Users for Selection
router.get('/all-users', personnelController.getAllUsersForSelection);

// Sanctions
router.get('/sanctions', personnelController.getSanctionedUsers);
router.post('/sanctions/propose', personnelController.proposeSanctionLift);
router.post('/sanctions/review', personnelController.reviewSanctionLift);
// Staff Trainings (Pelatihan Karyawan)
const staffTrainingController = require('../controllers/staffTrainingController');
router.get('/trainings', staffTrainingController.getTrainings);
router.get('/trainings/stats', staffTrainingController.getTrainingStats);
router.post('/trainings', handleMultipleUploads(['file', 'moduleFile'], 'trainings'), staffTrainingController.createTraining);
router.put('/trainings/:id', handleMultipleUploads(['file', 'moduleFile'], 'trainings'), staffTrainingController.updateTraining);
router.delete('/trainings/:id', staffTrainingController.deleteTraining);

// Kehadiran Kajian
const staffKajianController = require('../controllers/staffKajianController');
router.get('/kajian', staffKajianController.getKajianList);
router.get('/kajian/stats', staffKajianController.getKajianStats);
router.get('/kajian/suggestions', staffKajianController.getKajianSuggestions);
router.post('/kajian', handleUpload('photo', 'kajian'), staffKajianController.createKajian);
router.put('/kajian/:id', handleUpload('photo', 'kajian'), staffKajianController.updateKajian);
router.delete('/kajian/:id', staffKajianController.deleteKajian);

// Aturan Standar Tahunan Pelatihan & Kajian
const { getAnnualRuleConfig, resolveAnnualPeriodWindow, updateAnnualRuleConfig } = require('../services/annualRuleService');
router.get('/annual-rules', async (req, res) => {
    try {
        const config = await getAnnualRuleConfig();
        const period = resolveAnnualPeriodWindow(config, new Date());
        res.json({ success: true, config, period });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});
router.put('/annual-rules', async (req, res) => {
    try {
        const role = req.user?.role || '';
        const pos = (req.user?.position || '').toLowerCase();
        const allowed = ['SUPER_ADMIN', 'KABID_SARPRAS', 'ADMIN_ASET', 'BIDANG_IT', 'KEPALA_BIDANG'].includes(role) || pos.includes('kepala bidang');
        if (!allowed) {
            return res.status(403).json({ error: 'Hanya Super Admin / Kabid / Admin Aset yang dapat mengubah standar aturan tahunan.' });
        }
        const config = await updateAnnualRuleConfig(req.body);
        const period = resolveAnnualPeriodWindow(config, new Date());
        res.json({ success: true, config, period, message: 'Aturan standar tahunan berhasil diperbarui.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
