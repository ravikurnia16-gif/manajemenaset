const { sendCalendarReminders, sendWeeklyCalendarSummary } = require('../controllers/calendarController');
const { checkMaintenanceNotifications, checkKmServiceNotifications } = require('../controllers/vehicleMaintenanceController');
const { checkTaxNotifications, checkKirNotifications } = require('../controllers/vehicleController');
const { checkOverdueLoans } = require('../controllers/loanController');
const { checkOverdueVehicleBookings, checkUpcomingVehicleBookings } = require('../controllers/vehicleBookingController');
const { checkMissingWeeklyReports } = require('../controllers/vehicleReportController');
const {
    checkAssignmentDeadlines,
    generateRoutineTasks,
    sendDailyPersonnelSummary,
    checkPlanDeadlines,
    checkMissingReportsWeekly
} = require('../controllers/personnelController');
const { sendWeeklyAssetSummary } = require('./summaryNotification');
const { sendWeeklyBusTripSummary } = require('./tripSummaryNotification');
const { sendMaintenanceConditionSummary } = require('./maintenanceSummaryNotification');
const { sendUniformOrderSummary } = require('./uniformSummaryNotification');
const {
    checkAssetMaintenanceReminders,
    checkUnrespondedReports,
    sendDailyTechnicianMaintenanceNotification
} = require('../controllers/maintenanceController');
const { checkBusBookingNotifications, checkUnpaidBusInvoices, checkUnassignedBusDriverReminders } = require('../controllers/busBookingController');
const { checkInvoiceDueDates } = require('../controllers/officeDocumentController');
const { sendWeeklySaranaReminders, notifyKabidWeeklyRecap } = require('../services/weeklySaranaService');
const { checkPendingWorkshopOrders } = require('../controllers/workshopController');
const checklistController = require('../controllers/vehicleChecklistController');
const { runScheduledAmbulanceSync } = require('../services/ambulanceSyncService');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const { runDailyOfficeRoutine, getOrCreateConfig } = require('../services/aiOfficeService');
const { isWeekend } = require('./holidayHelper');

dayjs.extend(utc);
dayjs.extend(timezone);

let schedulerInterval = null;
let ambulanceStartupTimer = null;
let aiOfficeStartupTimer = null;
let lastAiOfficeAutoRunMinute = '';
let lastAiOfficeCatchupAt = 0;

const initScheduler = () => {
    if (schedulerInterval) {
        clearInterval(schedulerInterval);
    }
    if (ambulanceStartupTimer) {
        clearTimeout(ambulanceStartupTimer);
    }
    if (aiOfficeStartupTimer) {
        clearTimeout(aiOfficeStartupTimer);
    }

    console.log(`[${new Date().toLocaleString()}] [Scheduler] Initialized. Checking tasks every 60 seconds...`);

    // Initial Ambulance KM sync 15s after startup
    ambulanceStartupTimer = setTimeout(() => {
        if (process.env.USE_LOCAL_STORAGE === 'true') return;
        runScheduledAmbulanceSync().catch((e) => {
            console.error('[Scheduler] Initial runScheduledAmbulanceSync failed:', e.message);
        });
    }, 15000);

    // Initial Kantor AI daily output catch-up 25s after startup
    aiOfficeStartupTimer = setTimeout(() => {
        if (process.env.USE_LOCAL_STORAGE === 'true') return;
        runDailyOfficeRoutine({ trigger: 'STARTUP', force: false }).catch((e) => {
            console.error('[Scheduler] Initial Kantor AI routine failed:', e.message);
        });
    }, 25000);

    schedulerInterval = setInterval(async () => {
        const now = new Date();
        const timeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
        const day = now.getDay(); // 0 = Sunday, 1 = Monday, ..., 5 = Friday, 6 = Saturday
        const hour = now.getHours();
        const minute = now.getMinutes();
        const isWeekendDay = isWeekend(now); // Nonaktifkan notifikasi rutin pada hari Sabtu (6) & Ahad (0) WIB

        // Di mode local storage (offline localhost), lewati background scheduler DB
        if (process.env.USE_LOCAL_STORAGE === 'true') {
            return;
        }

        // ----------------------------------------------------
        // 0. ROUTINE TASK GENERATION (DISABLED)
        // Routine tasks are now handled directly via 1-Click Templates in Laporan Staff
        // ----------------------------------------------------
        /*
        if (hour === 0 && minute === 1) {
            console.log('[Scheduler] Executing Daily Routine Task Generation...');
            try {
                await generateRoutineTasks();
            } catch (err) {
                console.error('[Scheduler] Error in Routine Task Generation:', err);
            }
        }
        */

        // ----------------------------------------------------
        // 0.5 WEEKLY SARANA REPORT REMINDERS (Jumat pukul 10:00 WIB - Diisi sebelum 11:00 WIB)
        // Mengingatkan staf/PIC yang belum memiliki update pekanan sama sekali di pekan berjalan.
        // Laporan harian tidak lagi diwajibkan (opsional).
        // ----------------------------------------------------
        if (day === 5 && hour === 10 && minute === 0) {
            console.log('[Scheduler] Executing Weekly Sarana Report Reminders (Friday 10:00 WIB)...');
            try {
                await sendWeeklySaranaReminders();
            } catch (err) {
                console.error('[Scheduler] Error in Weekly Sarana Reminders:', err);
            }
        }

        // ----------------------------------------------------
        // 0.6 KABID WEEKLY RECAP (Jumat pukul 11:05 WIB)
        // Mengirim ringkasan staf yang sudah & belum mengisi sebelum deadline 11:00 WIB.
        // ----------------------------------------------------
        if (day === 5 && hour === 11 && minute === 5) {
            console.log('[Scheduler] Executing Kabid Weekly Recap (Friday 11:05 WIB)...');
            try {
                await notifyKabidWeeklyRecap();
            } catch (err) {
                console.error('[Scheduler] Error in Kabid Weekly Recap:', err);
            }
        }

        // ----------------------------------------------------
        // 1. DAILY CALENDAR REMINDER (Senin - Jumat at 10:00 WIB — Nonaktif Sabtu & Ahad)
        // ----------------------------------------------------
        if (!isWeekendDay && hour === 10 && minute === 0) {
            console.log('[Scheduler] Executing Daily Calendar Reminder...');
            try {
                await sendCalendarReminders();
            } catch (err) {
                console.error('[Scheduler] Error in Daily Reminder:', err);
            }
        }

        // ----------------------------------------------------
        // 2. WEEKLY CALENDAR SUMMARY (Monday at 07:30 AM)
        // ----------------------------------------------------
        if (day === 1 && hour === 7 && minute === 30) {
            console.log('[Scheduler] Executing Weekly Calendar Summary...');
            try {
                await sendWeeklyCalendarSummary();
            } catch (err) {
                console.error('[Scheduler] Error in Weekly Summary:', err);
            }
        }

        // ----------------------------------------------------
        // 2b. WEEKLY BUS TRIP SUMMARY (Monday at 07:35 AM)
        // ----------------------------------------------------
        if (day === 1 && hour === 7 && minute === 35) {
            console.log('[Scheduler] Executing Weekly Bus Trip Summary...');
            try {
                await sendWeeklyBusTripSummary();
            } catch (err) {
                console.error('[Scheduler] Error in Weekly Bus Trip Summary:', err);
            }
        }

        // ----------------------------------------------------
        // 2c. MAINTENANCE CONDITION SUMMARY (Monday, Wednesday & Friday at 07:35 AM)
        // ----------------------------------------------------
        if ([1, 3, 5].includes(day) && hour === 7 && minute === 35) {
            console.log('[Scheduler] Executing Maintenance Condition Summary...');
            try {
                await sendMaintenanceConditionSummary();
            } catch (err) {
                console.error('[Scheduler] Error in Maintenance Condition Summary:', err);
            }
        }

        // ----------------------------------------------------
        // 2d. UNIFORM ORDER SUMMARY (Senin - Jumat at 07:25 WIB to Kepala Bidang Sarana)
        // ----------------------------------------------------
        if (!isWeekendDay && hour === 7 && minute === 25) {
            console.log('[Scheduler] Executing Daily Uniform Order Summary...');
            try {
                await sendUniformOrderSummary();
            } catch (err) {
                console.error('[Scheduler] Error in Uniform Order Summary:', err);
            }
        }

        // ----------------------------------------------------
        // 2e. TECHNICIAN DAILY MAINTENANCE REMINDER (Senin - Jumat at 07:45 WIB)
        // ----------------------------------------------------
        if (!isWeekendDay && hour === 7 && minute === 45) {
            console.log('[Scheduler] Executing Technician Daily Maintenance Notification at 07:45...');
            try {
                await sendDailyTechnicianMaintenanceNotification();
            } catch (err) {
                console.error('[Scheduler] Error in Technician Daily Maintenance Notification:', err);
            }
        }

        // ----------------------------------------------------
        // 2f. WORK PLAN SCHEDULE & STEP REMINDER (Senin - Jumat at 07:50 WIB)
        // Pengingat target rencana kerja staf & batas waktu langkah sebelum jam operasional
        // ----------------------------------------------------
        if (!isWeekendDay && hour === 7 && minute === 50) {
            console.log('[Scheduler] Executing Work Plan Schedule & Step Reminders at 07:50 WIB...');
            try {
                await checkPlanDeadlines();
            } catch (err) {
                console.error('[Scheduler] Error in Work Plan Reminders:', err);
            }
        }

        // ----------------------------------------------------
        // 3. VEHICLE & ADMIN CHECKS (Senin - Jumat at 09:00 WIB; Operasional Bus tetap aktif setiap hari)
        // ----------------------------------------------------
        if (hour === 9 && minute === 0) {
            if (!isWeekendDay) {
                console.log('[Scheduler] Executing Vehicle Maintenance, Tax, Loan & Invoice Checks (Senin - Jumat)...');
                try {
                    await checkMaintenanceNotifications();
                    await checkKmServiceNotifications();
                    await checkTaxNotifications();
                    await checkKirNotifications();
                    await checkOverdueLoans();
                    await checkUnpaidBusInvoices();
                    await checkInvoiceDueDates();
                } catch (err) {
                    console.error('[Scheduler] Error in Vehicle Checks:', err);
                }
            }

            // Cek jadwal bus operasional (konfirmasi H-2 & supir belum ditugaskan) tetap aktif termasuk akhir pekan
            try {
                await checkBusBookingNotifications();
                await checkUnassignedBusDriverReminders();
            } catch (err) {
                console.error('[Scheduler] Error in Bus Booking Checks:', err);
            }
        }

        // ----------------------------------------------------
        // 3b. ASSET MAINTENANCE REMINDER (Senin - Jumat at 08:30 WIB)
        // ----------------------------------------------------
        if (!isWeekendDay && hour === 8 && minute === 30) {
            console.log('[Scheduler] Executing Asset Maintenance Reminders & Unresponded Report Check...');
            try {
                await checkAssetMaintenanceReminders();
            } catch (err) {
                console.error('[Scheduler] Error in Asset Reminders:', err);
            }
            try {
                await checkUnrespondedReports();
            } catch (err) {
                console.error('[Scheduler] Error in Unresponded Reports Check:', err);
            }

            // 3c. WORKSHOP PENDING ORDERS REMINDER (Daily at 08:30 AM, Senin - Jumat, >2 Hari Kerja)
            if (day >= 1 && day <= 5) {
                try {
                    await checkPendingWorkshopOrders();
                } catch (err) {
                    console.error('[Scheduler] Error in Workshop Pending Orders Reminder:', err);
                }
            }
        }

        // ----------------------------------------------------
        // 4. VEHICLE BOOKING REMINDERS (Every 1 hour, between 05:00 and 23:00)
        // ----------------------------------------------------
        if (hour >= 5 && hour < 23 && minute === 0) {
            console.log(`[Scheduler] Checking Vehicle Booking Reminders at ${hour}:00...`);
            try { await checkOverdueVehicleBookings(); } catch (e) { console.error('checkOverdueVehicleBookings failed:', e.message); }
            try { await checkUpcomingVehicleBookings(); } catch (e) { console.error('checkUpcomingVehicleBookings failed:', e.message); }
            try { await checkUnassignedBusDriverReminders(); } catch (e) { console.error('checkUnassignedBusDriverReminders failed:', e.message); }
        }

        // ----------------------------------------------------
        // 4b. AMBULANCE KM SYNC VIA DEIPED API (Every 10 minutes)
        // ----------------------------------------------------
        if (minute % 10 === 0) {
            try {
                await runScheduledAmbulanceSync();
            } catch (e) {
                console.error('[Scheduler] runScheduledAmbulanceSync failed:', e.message);
            }
        }

        // ----------------------------------------------------
        // 5. PERIODIC TASKS (Senin - Jumat, Every 3 hours)
        // 5:00, 8:00, 11:00, 14:00, 17:00, 20:00, 23:00 — Nonaktif Sabtu & Ahad
        // ----------------------------------------------------
        if (!isWeekendDay && [5, 8, 11, 14, 17, 20, 23].includes(hour) && minute === 0) {
            console.log(`[Scheduler] Executing Periodic Jobs at ${hour}:00...`);
            try {
                await checkAssignmentDeadlines();

                // Specific Personnel Reminders
                if (hour === 8) await checkPlanDeadlines();
                // Daily report notification disabled — weekly reminder runs Friday 10:00 WIB via sendWeeklySaranaReminders()
            } catch (err) {
                console.error('[Scheduler] Error in Overdue Reminders:', err);
            }
        }

        // ----------------------------------------------------
        // 5. VEHICLE CHECKLIST SCHEDULER
        // ----------------------------------------------------
        // A. Unified Checklist Audit (Mon-Fri 18:00) - Audits Daily, Weekly & Monthly in one consolidated summary
        if ([1, 2, 3, 4, 5].includes(day) && hour === 18 && minute === 0) {
            checklistController.auditDailyChecklists();
        }

        // B. Weekly Checklist Reminder (Mon 07:15)
        if (day === 1 && hour === 7 && minute === 15) {
            checklistController.sendWeeklyChecklistReminder();
        }

        // ----------------------------------------------------
        // 6. WEEKLY ASSET SUMMARY (Friday at 15:30)
        // ----------------------------------------------------
        if (day === 5 && hour === 15 && minute === 30) {
            console.log('[Scheduler] Executing Weekly Asset Summary...');
            try {
                await sendWeeklyAssetSummary();
            } catch (err) {
                console.error('[Scheduler] Error in Weekly Asset Summary:', err);
            }
        }

        // ----------------------------------------------------
        // 7. CLEANUP RIWAYAT CHAT GRUP WHATSAPP & AUDIT LOG CCTV (> 90 HARI)
        // Dijalankan setiap 7 hari sekali (Hari Minggu pukul 03:00 WIB)
        // ----------------------------------------------------
        if (day === 0 && hour === 3 && minute === 0) {
            console.log('[Scheduler] Executing Weekly Pruning of WhatsApp Group Chat Messages & CCTV Audit Logs (> 90 days)...');
            try {
                const { pruneOldGroupChatMessages } = require('../services/whatsappService');
                await pruneOldGroupChatMessages(90);
            } catch (err) {
                console.error('[Scheduler] Error in WhatsApp Group Chat Pruning:', err);
            }

            try {
                const { pruneOldCctvAuditLogs } = require('../utils/cctvAuditHelper');
                const res = await pruneOldCctvAuditLogs(90);
                console.log(`[Scheduler] CCTV Audit Log pruning completed: ${res.deletedCount} rows removed.`);
            } catch (err) {
                console.error('[Scheduler] Error in CCTV Audit Log Pruning:', err);
            }
        }

        // ----------------------------------------------------
        // 8. KANTOR AI DAILY STAFF SHIFTS (Pagi, Sore & Catch-up 30 menit WIB)
        // ----------------------------------------------------
        try {
            const aiConfig = await getOrCreateConfig();
            if (aiConfig?.isEnabled) {
                const wibNow = dayjs().tz('Asia/Jakarta');
                const wibHour = wibNow.hour();
                const wibMinute = wibNow.minute();
                const wibMinuteKey = wibNow.format('YYYY-MM-DD HH:mm');
                const morningH = aiConfig.dailyScheduleHour ?? 7;
                const morningM = aiConfig.dailyScheduleMinute ?? 30;
                const eveningH = aiConfig.eveningScheduleHour ?? 16;

                const isMorningShift = wibHour === morningH && wibMinute === morningM;
                const isEveningShift = wibHour === eveningH && wibMinute === 0;
                const pastMorningTime = wibHour > morningH || (wibHour === morningH && wibMinute >= morningM);
                const catchupDue = pastMorningTime && (Date.now() - lastAiOfficeCatchupAt >= 30 * 60 * 1000);

                if (lastAiOfficeAutoRunMinute !== wibMinuteKey && (isMorningShift || isEveningShift || catchupDue)) {
                    lastAiOfficeAutoRunMinute = wibMinuteKey;
                    lastAiOfficeCatchupAt = Date.now();
                    console.log(`[Scheduler] Triggering Kantor AI staff shift at ${wibMinuteKey} WIB (morning=${isMorningShift}, evening=${isEveningShift}, catchup=${catchupDue})...`);
                    runDailyOfficeRoutine({ trigger: 'SCHEDULER', force: false }).catch((err) => {
                        console.error('[Scheduler] Error in Kantor AI staff shift:', err.message);
                    });
                }
            }
        } catch (err) {
            console.error('[Scheduler] Error in Kantor AI staff shift:', err.message);
        }

    }, 60000); // Check every 60 seconds
};

module.exports = { initScheduler };
