const express = require('express');
const router = express.Router();
const vehicleController = require('../controllers/vehicleController');
const { verifyToken } = require('../middleware/authMiddleware');
const { handleUpload } = require('../middleware/uploadMiddleware');

const authorizeVehicleSyncAccess = (req, res, next) => {
    if (req.user.role === 'AUDITOR' && req.method === 'GET') return next();
    const role = req.user.role;
    const pos = (req.user.position || '').toLowerCase();
    const isAllowedRole = ['SUPER_ADMIN', 'BIDANG_IT', 'ADMIN_ASET', 'KEPALA_BIDANG', 'KABID_SARPRAS', 'ADMIN_UNIT'].includes(role);
    const isSarprasStaff = pos.includes('sarana') || pos.includes('sarpras') || pos.includes('manajemen aset') || pos.includes('gudang');
    if (!isAllowedRole && !isSarprasStaff) {
        return res.status(403).json({ error: 'Forbidden: Akses khusus pengelola kendaraan/Sarpras' });
    }
    next();
};

const authorizeAmbulanceHistoryAccess = (req, res, next) => {
    if (!['SUPER_ADMIN', 'ADMIN_ASET'].includes(req.user?.role)) {
        return res.status(403).json({ error: 'Forbidden: Hanya Super Admin dan Admin Aset yang dapat mengakses riwayat ambulance' });
    }
    next();
};

// Public Routes
router.get('/public', vehicleController.getAllVehicles);

// Protected Routes
router.get('/', verifyToken, vehicleController.getAllVehicles);
router.get('/dashboard', verifyToken, vehicleController.getVehicleDashboard);
router.get('/reports/sanctions', verifyToken, vehicleController.getVehicleSanctionsReport);
router.get('/reports/fuel', verifyToken, vehicleController.getVehicleFuelReport);
router.post('/', verifyToken, handleUpload('photo', 'vehicles'), vehicleController.createVehicle);
router.put('/:id', verifyToken, handleUpload('photo', 'vehicles'), vehicleController.updateVehicle);
router.put('/:id/mark-paid', verifyToken, vehicleController.markVehicleAsPaid);
router.delete('/:id', verifyToken, vehicleController.deleteVehicle);
router.post('/ai/analyze', verifyToken, vehicleController.analyzeFleetWithAI);
// Sanction Routes
router.post('/sanctions/propose', verifyToken, vehicleController.proposeSanctionLift);
router.post('/sanctions/review', verifyToken, vehicleController.reviewSanctionLift);

// Test Routes (Tanpa Token untuk kemudahan testing di browser)
router.get('/test/pajak', vehicleController.triggerTaxCheck);
router.get('/test/wa', vehicleController.sendTestWA);
router.get('/test/wa-pure', vehicleController.sendPureTestWA);
router.get('/test/debug-maintenance', async (req, res) => {
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    try {
        const logs = await prisma.vehicleService.findMany({ where: { cost: 170000 } });
        res.json(logs);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// Maintenance Routes
const maintenanceCtrl = require('../controllers/vehicleMaintenanceController');
router.get('/maintenance/all', verifyToken, maintenanceCtrl.getAllMaintenanceLogs);
router.get('/incidents', verifyToken, maintenanceCtrl.getVehicleTripIncidents);
router.get('/maintenance/:id', verifyToken, maintenanceCtrl.getMaintenanceLogById);
router.post('/maintenance', verifyToken, maintenanceCtrl.createMaintenanceLog);
router.post('/maintenance/request', verifyToken, handleUpload('complaintPhoto', 'vehicles'), maintenanceCtrl.createMaintenanceRequest);
router.put('/maintenance/:id/approve', verifyToken, maintenanceCtrl.approveMaintenanceRequest);
router.put('/maintenance/:id/reject', verifyToken, maintenanceCtrl.rejectMaintenanceRequest);
router.put('/maintenance/:id/start-progress', verifyToken, maintenanceCtrl.startMaintenanceProgress);
router.put('/maintenance/:id/complete', verifyToken, handleUpload('proofFile', 'vehicles'), maintenanceCtrl.completeMaintenanceService);
router.get('/maintenance/:id/spk', verifyToken, maintenanceCtrl.getVehicleServiceSPK);
router.put('/maintenance/:id', verifyToken, maintenanceCtrl.updateMaintenanceLog);
router.delete('/maintenance/:id', verifyToken, maintenanceCtrl.deleteMaintenanceLog);

// Maintenance Reminder Routes (Hybrid KM + Date)
const reminderCtrl = require('../controllers/vehicleReminderController');
router.get('/reminders/components', verifyToken, reminderCtrl.getRoutineComponents);
router.get('/reminders/all', verifyToken, reminderCtrl.getAllReminders);
router.get('/reminders/:vehicleId', verifyToken, reminderCtrl.getVehicleReminders);
router.post('/reminders', verifyToken, reminderCtrl.upsertReminder);
router.delete('/reminders/:id', verifyToken, reminderCtrl.deleteReminder);

// Weekly Report Routes
const reportCtrl = require('../controllers/vehicleReportController');
router.get('/:id/reports/weekly/draft', verifyToken, reportCtrl.getWeeklyDraft);
router.post('/reports/weekly', verifyToken, reportCtrl.createWeeklyReport);
router.get('/:id/reports/weekly', verifyToken, reportCtrl.getVehicleReports);

// Booking / Peminjaman Routes
const bookingCtrl = require('../controllers/vehicleBookingController');
router.get('/active-tracking', verifyToken, bookingCtrl.getActiveTracking);
router.get('/booking/all', verifyToken, bookingCtrl.getBookings);
router.post('/booking/request', verifyToken, bookingCtrl.requestBooking);
router.post('/booking/:id/review', verifyToken, bookingCtrl.reviewBooking);
router.post('/booking/:id/start', verifyToken, handleUpload('photo', 'vehicles'), bookingCtrl.startTrip);
router.post('/booking/:id/end', verifyToken, handleUpload('photo', 'vehicles'), bookingCtrl.endTrip);
router.put('/booking/:id/extend', verifyToken, bookingCtrl.extendTrip);
router.post('/booking/:id/cancel', verifyToken, bookingCtrl.cancelBooking);
router.put('/booking/:id/history', verifyToken, bookingCtrl.updateBookingHistory);
router.post('/booking/:id/location', verifyToken, bookingCtrl.updateBookingLocation);
router.get('/booking/:id/route', verifyToken, bookingCtrl.getBookingRoute);
router.get('/discrepancies/analytics', verifyToken, bookingCtrl.getDiscrepancyAnalytics);
router.get('/history', verifyToken, bookingCtrl.getVehicleRouteHistory);

// Fallback route with parameter MUST be at the very bottom
router.get('/ambulance-sync/status', verifyToken, authorizeVehicleSyncAccess, vehicleController.getAmbulanceSyncStatus);
router.post('/ambulance-sync/run', verifyToken, authorizeVehicleSyncAccess, vehicleController.syncAmbulanceKm);
router.get('/ambulance-trips', verifyToken, authorizeAmbulanceHistoryAccess, vehicleController.getAmbulanceTrips);
router.post('/ambulance-trips/sync', verifyToken, authorizeAmbulanceHistoryAccess, vehicleController.syncAmbulanceTrips);
router.get('/ambulance-trips/export', verifyToken, authorizeAmbulanceHistoryAccess, vehicleController.exportAmbulanceTripsExcel);

router.get('/:id', verifyToken, vehicleController.getVehicleById);

module.exports = router;
