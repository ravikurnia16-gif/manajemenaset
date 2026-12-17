const express = require('express');
const router = express.Router();
const multer = require('multer');
const { verifyToken } = require('../middleware/authMiddleware');
const { handleUpload, handleBulkUpload } = require('../middleware/uploadMiddleware');
const ctrl = require('../controllers/weeklySaranaController');

const uploadMemory = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 }
});

router.use(verifyToken);

// Localhost / dev date simulator
router.get('/dev-clock', ctrl.getDevClock);
router.post('/dev-clock', ctrl.setDevClock);

// Weekly reminder status for Layout banner
router.get('/my-weekly-status', ctrl.getMyWeeklyStatus);

// Proyek Tahunan & Langkah (Kabid & Admin Aset create; PIC updates step progress)
router.get('/projects', ctrl.listProjects);
router.get('/projects/template', ctrl.downloadProjectTemplate);
router.post('/projects/import-preview', uploadMemory.single('file'), ctrl.previewProjectImport);
router.post('/projects/import', uploadMemory.single('file'), ctrl.importProjects);
router.post('/projects', ctrl.createProject);
router.put('/projects/:id', ctrl.updateProject);
router.delete('/projects/:id', ctrl.deleteProject);
router.put('/steps/:stepId/progress', handleBulkUpload('photos', 10, 'laporan'), ctrl.updateStepProgress);
router.put('/sub-steps/:subStepId/progress', handleBulkUpload('photos', 10, 'laporan'), ctrl.updateSubStepProgress);
router.put('/steps/:stepId/start-date', ctrl.updateStepStartDate);
router.put('/sub-steps/:subStepId/start-date', ctrl.updateSubStepStartDate);

// Non Proyek (Rutin, Template Rutin ACC, Insidentil, Kendala)
router.get('/routine-templates', ctrl.listRoutineTemplates);
router.post('/routine-templates', ctrl.createRoutineTemplate);
router.put('/routine-templates/:id', ctrl.updateRoutineTemplate);
router.post('/routine-templates/:id/review', ctrl.reviewRoutineTemplate);
router.delete('/routine-templates/:id', ctrl.deleteRoutineTemplate);

router.get('/non-project', ctrl.listNonProject);
router.post('/routines', handleUpload('photo', 'laporan'), ctrl.createRoutine);
router.put('/routines/:id', handleUpload('photo', 'laporan'), ctrl.updateRoutine);
router.delete('/routines/:id', ctrl.deleteRoutine);

router.post('/incidentals', handleUpload('photo', 'laporan'), ctrl.createIncidental);
router.put('/incidentals/:id', handleUpload('photo', 'laporan'), ctrl.updateIncidental);
router.delete('/incidentals/:id', ctrl.deleteIncidental);

router.post('/obstacles', ctrl.createObstacle);
router.put('/obstacles/:id', ctrl.updateObstacle);
router.delete('/obstacles/:id', ctrl.deleteObstacle);

router.post('/decisions-needed', ctrl.createDecisionNeeded);
router.put('/decisions-needed/:id', ctrl.updateDecisionNeeded);
router.delete('/decisions-needed/:id', ctrl.deleteDecisionNeeded);

router.post('/next-week-plans', ctrl.createNextWeekPlan);
router.put('/next-week-plans/:id', ctrl.updateNextWeekPlan);
router.delete('/next-week-plans/:id', ctrl.deleteNextWeekPlan);

// Laporan Pekanan Kabid (Kantor AI)
router.get('/reports', ctrl.listReports);
router.get('/reports/by-period', ctrl.getReportByPeriod);
router.post('/reports/auto-draft', ctrl.autoDraftReport);
router.post('/reports', ctrl.saveReport);

module.exports = router;
