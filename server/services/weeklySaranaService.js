const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const { PrismaClient } = require('@prisma/client');
const ExcelJS = require('exceljs');
const xlsx = require('xlsx');
const aiService = require('./aiService');
const { sendMessage } = require('./whatsappService');
const { isHolidayOrWeekend } = require('../utils/holidayHelper');

dayjs.extend(utc);
dayjs.extend(timezone);

const prisma = new PrismaClient();
const WIB_TZ = 'Asia/Jakarta';

let devClockOverride = null;

function isLocalDevClockAllowed() {
    if (process.env.NODE_ENV === 'production') return false;
    const dbUrl = (process.env.DATABASE_URL || '').toLowerCase();
    return (
        dbUrl.includes('127.0.0.1') ||
        dbUrl.includes('localhost') ||
        process.env.ENABLE_DEV_CLOCK === 'true'
    );
}

function getNowWIB() {
    if (isLocalDevClockAllowed() && devClockOverride?.date) {
        return dayjs.tz(
            `${devClockOverride.date} ${devClockOverride.time || '09:00'}:00`,
            WIB_TZ
        );
    }
    return dayjs().tz(WIB_TZ);
}

function getDevClockStatus() {
    const allowed = isLocalDevClockAllowed();
    const now = getNowWIB();
    const day = now.day();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = now.add(diffToMonday, 'day').startOf('day');
    const friday = monday.add(4, 'day').endOf('day');
    return {
        allowed,
        active: Boolean(allowed && devClockOverride?.date),
        date: allowed && devClockOverride?.date ? devClockOverride.date : null,
        time: allowed && devClockOverride?.date ? devClockOverride.time : null,
        effectiveDate: now.format('YYYY-MM-DD'),
        effectiveTime: now.format('HH:mm'),
        effectiveNowWib: now.format('YYYY-MM-DD HH:mm:ss'),
        periodStart: monday.format('YYYY-MM-DD'),
        periodEnd: friday.format('YYYY-MM-DD')
    };
}

function setDevClock({ date, time } = {}) {
    if (!isLocalDevClockAllowed()) {
        const err = new Error('Pengaturan tanggal simulasi hanya aktif di lingkungan localhost.');
        err.status = 403;
        throw err;
    }
    if (!date) {
        devClockOverride = null;
        return getDevClockStatus();
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date).trim())) {
        const err = new Error('Format tanggal harus YYYY-MM-DD');
        err.status = 400;
        throw err;
    }
    const cleanTime = time ? String(time).trim() : '09:00';
    if (!/^\d{2}:\d{2}$/.test(cleanTime)) {
        const err = new Error('Format jam harus HH:mm');
        err.status = 400;
        throw err;
    }
    devClockOverride = {
        date: String(date).trim(),
        time: cleanTime
    };
    return getDevClockStatus();
}

const SARPRAS_KEYWORDS = [
    'sarana dan prasarana',
    'manajemen aset',
    'gudang dan logistik',
    'gudang',
    'teknisi',
    'keuangan dan administrasi',
    'kendaraan',
    'infrastruktur it',
    'desainer',
    'staff it',
    'sarpras'
];

function isKabidSarana(user) {
    if (!user) return false;
    const role = user.role || '';
    const pos = (user.position || '').toLowerCase();
    return (
        role === 'SUPER_ADMIN' ||
        role === 'KABID_SARPRAS' ||
        pos.includes('kepala bidang sarana') ||
        pos.includes('kabid sarpras')
    );
}

function isAdminAset(user) {
    if (!user) return false;
    const role = user.role || '';
    const pos = (user.position || '').toLowerCase();
    return (
        role === 'ADMIN_ASET' ||
        pos.includes('admin aset') ||
        pos.includes('manajemen aset')
    );
}

function canCreateAnnualProject(user) {
    return isKabidSarana(user) || isAdminAset(user);
}

function isSarprasTeam(user) {
    if (!user) return false;
    if (isKabidSarana(user)) return true;
    return isAdminAset(user);
}

/**
 * Hitung rentang Senin - Jumat pekan berjalan (Asia/Jakarta).
 */
function getWeekRangeWIB(refDate = null) {
    const base = refDate ? dayjs(refDate).tz(WIB_TZ) : getNowWIB();
    const day = base.day(); // 0=Min, 1=Sen, ..., 6=Sab
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = base.add(diffToMonday, 'day').startOf('day');
    const friday = monday.add(4, 'day').endOf('day');
    return {
        periodStart: monday.format('YYYY-MM-DD'),
        periodEnd: friday.format('YYYY-MM-DD'),
        nowWib: base
    };
}

/**
 * Cek jendela pengisian Rencana Kerja Pekan Depan:
 * dibuka pada hari Jumat, atau hari Kamis apabila hari Jumat pada pekan tersebut libur nasional/kalender.
 */
async function getWeeklyReportingWindowInfo(refDate = null) {
    const range = getWeekRangeWIB(refDate);
    const nowWib = range.nowWib;
    const day = nowWib.day(); // 0=Min, 1=Sen, ..., 4=Kam, 5=Jum, 6=Sab
    const fridayDate = dayjs.tz(`${range.periodEnd} 09:00:00`, WIB_TZ);
    const fridayHolidayCheck = await isHolidayOrWeekend(fridayDate, prisma);
    const isFridayHoliday = Boolean(fridayHolidayCheck?.isHoliday);
    const fridayHolidayReason = isFridayHoliday ? (fridayHolidayCheck.reason || 'Libur Nasional') : null;
    const isFriday = day === 5;
    const isThursday = day === 4;
    const isNextWeekPlanOpen = isFriday || (isThursday && isFridayHoliday);
    return {
        ...range,
        day,
        isFriday,
        isThursday,
        isFridayHoliday,
        fridayHolidayReason,
        isNextWeekPlanOpen
    };
}

function computeProjectProgress(items = []) {
    if (!Array.isArray(items) || items.length === 0) return 0;
    const hasWeights = items.some((item) => (Number(item.weightPercent) || 0) > 0);
    if (hasWeights) {
        const weightedSum = items.reduce((acc, item) => {
            const pct = Math.min(100, Math.max(0, Number(item.progressPercent) || 0));
            const weight = Math.min(100, Math.max(0, Number(item.weightPercent) || 0));
            return acc + (pct / 100) * weight;
        }, 0);
        return Math.round(Math.min(100, Math.max(0, weightedSum)));
    }
    const total = items.reduce((acc, s) => acc + Math.min(100, Math.max(0, Number(s.progressPercent) || 0)), 0);
    return Math.round(total / items.length);
}

function resolveStepProgressStatus(progressPercent, explicitStatus) {
    const pct = Math.min(100, Math.max(0, parseInt(progressPercent, 10) || 0));
    if (explicitStatus === 'DITUNDA') return 'DITUNDA';
    if (pct >= 100) return 'SELESAI';
    if (pct > 0) return 'ON_PROGRESS';
    if (explicitStatus === 'ON_PROGRESS') return 'ON_PROGRESS';
    return 'BELUM_MULAI';
}

/**
 * Sinkronkan otomatis setiap input/update dari Proyek Tahunan & Non Proyek
 * ke Laporan Harian (PersonnelReport) milik user pada tanggal hari ini (atau entryDate)
 * sehingga staff tidak perlu mengisi dua form terpisah.
 */
async function syncActivityToDailyReport({
    user,
    sourceKey,
    pillar = 'IN_PROGRESS', // 'COMPLETED' | 'IN_PROGRESS' | 'OBSTACLE'
    title,
    progress = 0,
    photoUrl = null,
    photoUrls = null,
    targetDateStr = null
}) {
    if (!user?.id || !sourceKey || !title) return;
    try {
        const userId = parseInt(user.id, 10);
        const reportDate = targetDateStr
            ? dayjs.tz(targetDateStr, WIB_TZ)
            : getNowWIB();
        const dateStart = reportDate.startOf('day').toDate();
        const dateEnd = reportDate.endOf('day').toDate();

        const existing = await prisma.personnelReport.findFirst({
            where: {
                userId,
                type: 'DAILY',
                NOT: { content: 'SETORAN_HAFALAN' },
                date: { gte: dateStart, lte: dateEnd }
            },
            orderBy: { updatedAt: 'desc' }
        });

        const meta = (existing?.metadata && typeof existing.metadata === 'object') ? { ...existing.metadata } : {};
        const findByKey = (arr) => (Array.isArray(arr) ? arr.find((it) => it?.sourceKey === sourceKey) : null);
        const prevItem = findByKey(meta.completedItems) || findByKey(meta.inProgressItems) || findByKey(meta.obstacleItems);
        const filterOutKey = (arr) => (Array.isArray(arr) ? arr.filter((it) => it?.sourceKey !== sourceKey) : []);

        let completedItems = filterOutKey(meta.completedItems);
        let inProgressItems = filterOutKey(meta.inProgressItems);
        let obstacleItems = filterOutKey(meta.obstacleItems);
        const tomorrowPlans = Array.isArray(meta.tomorrowPlans) ? meta.tomorrowPlans : [];

        const clampedProgress = Math.min(100, Math.max(0, Number(progress) || 0));
        const incomingPhotos = Array.isArray(photoUrls)
            ? photoUrls.filter(Boolean).map(String)
            : (photoUrl ? [String(photoUrl)] : []);
        const prevPhotos = Array.isArray(prevItem?.photos)
            ? prevItem.photos
            : (prevItem?.photo ? [prevItem.photo] : []);
        const resolvedPhotos = incomingPhotos.length > 0 ? incomingPhotos : prevPhotos;
        const resolvedPhoto = resolvedPhotos[0] || null;

        const entry = {
            title,
            text: title,
            progress: clampedProgress,
            progressPercentage: clampedProgress,
            percentage: clampedProgress,
            sourceType: 'WEEKLY_SARANA',
            sourceKey,
            ...(resolvedPhoto ? { photo: resolvedPhoto } : {}),
            ...(resolvedPhotos.length > 0 ? { photos: resolvedPhotos } : {}),
            updatedAt: new Date().toISOString()
        };

        if (pillar === 'COMPLETED') {
            completedItems = [entry, ...completedItems];
        } else if (pillar === 'OBSTACLE') {
            obstacleItems = [entry, ...obstacleItems];
        } else {
            inProgressItems = [entry, ...inProgressItems];
        }

        const lines = [];
        if (completedItems.length > 0) {
            lines.push(`SELESAI (${completedItems.length}):\n${completedItems.map((i, idx) => `${idx + 1}. ${i.title || i.text}`).join('\n')}`);
        }
        if (inProgressItems.length > 0) {
            lines.push(`DALAM PROSES (${inProgressItems.length}):\n${inProgressItems.map((i, idx) => `${idx + 1}. ${i.title || i.text}`).join('\n')}`);
        }
        if (obstacleItems.length > 0) {
            lines.push(`KENDALA (${obstacleItems.length}):\n${obstacleItems.map((i, idx) => `${idx + 1}. ${i.title || i.text}`).join('\n')}`);
        }
        const summaryContent = lines.join('\n\n') || title;

        const nextMeta = {
            ...meta,
            autoSyncedFromWeeklySarana: true,
            completedItems,
            inProgressItems,
            obstacleItems,
            tomorrowPlans,
            hasObstacle: obstacleItems.length > 0
        };

        if (existing) {
            await prisma.personnelReport.update({
                where: { id: existing.id },
                data: {
                    content: summaryContent,
                    metadata: nextMeta
                }
            });
        } else {
            await prisma.personnelReport.create({
                data: {
                    userId,
                    type: 'DAILY',
                    category: 'UMUM',
                    content: summaryContent,
                    metadata: nextMeta,
                    date: reportDate.toDate()
                }
            });
        }
    } catch (err) {
        console.warn('[WeeklySarana] Auto-sync to daily PersonnelReport skipped:', err.message);
    }
}

// ==========================================
// 1. PROYEK TAHUNAN & LANGKAH PEKERJAAN
// ==========================================

async function reconcileLeafProgress(item, latestLog, modelDelegate) {
    const curPct = Number(item.progressPercent) || 0;
    const latestPct = latestLog ? Math.min(100, Math.max(0, Number(latestLog.progressPercent) || 0)) : 0;

    if (curPct === 0 && item.status === 'BELUM_MULAI' && latestPct > 0) {
        const restoredStatus = resolveStepProgressStatus(latestPct, latestLog.status);
        await modelDelegate.update({
            where: { id: item.id },
            data: { progressPercent: latestPct, status: restoredStatus }
        });
        item.progressPercent = latestPct;
        item.status = restoredStatus;
        return true;
    }

    if (curPct > 0 && item.status === 'BELUM_MULAI') {
        const fixedStatus = resolveStepProgressStatus(curPct, item.status);
        await modelDelegate.update({
            where: { id: item.id },
            data: { status: fixedStatus }
        });
        item.status = fixedStatus;
        return true;
    }

    return false;
}

/**
 * Pulihkan progress/status langkah atau sub-langkah yang sempat ter-reset ke 0% / BELUM_MULAI
 * akibat edit proyek, padahal riwayat log terakhir sudah mencatat progress > 0%.
 */
async function reconcileProjectProgressFromLogs(projects = []) {
    if (!Array.isArray(projects) || projects.length === 0) return;
    for (const p of projects) {
        let projectChanged = false;
        for (const s of (p.steps || [])) {
            const subs = Array.isArray(s.subSteps) ? s.subSteps : [];
            if (subs.length > 0) {
                let stepChanged = false;
                for (const sub of subs) {
                    const latestSubLog = Array.isArray(sub.logs) && sub.logs.length > 0 ? sub.logs[0] : null;
                    if (await reconcileLeafProgress(sub, latestSubLog, prisma.saranaProjectSubStep)) {
                        stepChanged = true;
                    }
                }
                const expectedStepAvg = computeProjectProgress(subs);
                const expectedStepStatus = resolveStepProgressStatus(expectedStepAvg);
                if (stepChanged || Number(s.progressPercent || 0) !== expectedStepAvg || s.status !== expectedStepStatus) {
                    await prisma.saranaProjectStep.update({
                        where: { id: s.id },
                        data: { progressPercent: expectedStepAvg, status: expectedStepStatus }
                    });
                    s.progressPercent = expectedStepAvg;
                    s.status = expectedStepStatus;
                    projectChanged = true;
                }
            } else {
                const directLogs = Array.isArray(s.logs) ? s.logs.filter((lg) => !lg.subStepId) : [];
                if (await reconcileLeafProgress(s, directLogs[0] || null, prisma.saranaProjectStep)) {
                    projectChanged = true;
                }
            }
        }
        if (projectChanged && p.status !== 'DRAFT' && p.status !== 'DITUNDA') {
            const acc = computeProjectProgress(p.steps || []);
            const expectedProjStatus = (p.steps || []).length > 0 && acc >= 100 ? 'SELESAI' : 'ON_PROGRESS';
            if (p.status !== expectedProjStatus) {
                await prisma.saranaAnnualProject.update({
                    where: { id: p.id },
                    data: { status: expectedProjStatus }
                });
                p.status = expectedProjStatus;
            }
        }
    }
}

async function listProjects(user) {
    const projects = await prisma.saranaAnnualProject.findMany({
        include: {
            steps: {
                orderBy: [{ stepOrder: 'asc' }, { id: 'asc' }],
                include: {
                    subSteps: {
                        orderBy: [{ subStepOrder: 'asc' }, { id: 'asc' }],
                        include: {
                            logs: {
                                orderBy: { createdAt: 'desc' },
                                take: 15
                            }
                        }
                    },
                    logs: {
                        orderBy: { createdAt: 'desc' },
                        take: 15
                    }
                }
            }
        },
        orderBy: [{ status: 'asc' }, { id: 'asc' }]
    });

    await reconcileProjectProgressFromLogs(projects);

    const kabid = isKabidSarana(user);
    const adminAset = isAdminAset(user);
    const uid = Number(user?.id);

    const mapped = projects.map((p) => {
        const accumulatedProgress = computeProjectProgress(p.steps);
        const isCreatorAdminAset = adminAset && uid > 0 && Number(p.createdById) === uid;
        if (kabid || adminAset) {
            const mySteps = p.steps.filter((s) =>
                Number(s.picUserId) === uid ||
                (Array.isArray(s.subSteps) && s.subSteps.some((sub) => Number(sub.picUserId) === uid))
            );
            return {
                ...p,
                accumulatedProgress,
                isAssignedPic: mySteps.length > 0,
                // canManage: hanya Kabid / Super Admin yang dapat mengupdate progress langkah/sub-langkah siapa pun.
                // Admin Aset hanya bisa update progress langkah/sub-langkah jika dirinya adalah PIC.
                canManage: kabid,
                canEditProject: kabid || isCreatorAdminAset
            };
        }

        // Bagi Staff non-Admin-Aset: hanya muncul proyek, langkah, & sub-langkah di mana user menjadi PIC
        const filteredSteps = p.steps
            .map((s) => {
                const subSteps = Array.isArray(s.subSteps) ? s.subSteps : [];
                if (subSteps.length > 0) {
                    const mySubSteps = subSteps.filter((sub) => Number(sub.picUserId) === uid);
                    if (mySubSteps.length === 0) return null;
                    return { ...s, subSteps: mySubSteps };
                }
                return Number(s.picUserId) === uid ? s : null;
            })
            .filter(Boolean);

        return {
            ...p,
            steps: filteredSteps,
            accumulatedProgress,
            isAssignedPic: filteredSteps.length > 0,
            canManage: false,
            canEditProject: false
        };
    });

    return mapped.filter((p) => kabid || (adminAset && (p.status !== 'DRAFT' || p.canEditProject)) || (p.status !== 'DRAFT' && p.isAssignedPic));
}

function toYmd(val) {
    if (!val) return null;
    if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
        return val.trim();
    }
    const d = dayjs(val);
    return d.isValid() ? d.tz(WIB_TZ).format('YYYY-MM-DD') : null;
}

function validateProjectHierarchy({ targetFinishDate, steps = [], isDraft = false }) {
    const projectYmd = toYmd(targetFinishDate);
    if (!isDraft && !projectYmd) {
        throw Object.assign(
            new Error('Target tanggal selesai proyek wajib diisi sebagai batas tanggal langkah.'),
            { statusCode: 400 }
        );
    }

    const validSteps = (Array.isArray(steps) ? steps : []).filter(
        (s) => s && String(s.title || '').trim()
    );
    if (!isDraft && validSteps.length === 0) {
        throw Object.assign(
            new Error('Minimal harus ada 1 langkah pekerjaan pada proyek.'),
            { statusCode: 400 }
        );
    }
    if (isDraft && validSteps.length === 0) {
        return;
    }

    let totalStepWeight = 0;
    for (let idx = 0; idx < validSteps.length; idx++) {
        const s = validSteps[idx];
        const stepLabel = String(s.title).trim();
        const stepWeight = Math.min(100, Math.max(0, parseInt(s.weightPercent || 0, 10) || 0));
        totalStepWeight += stepWeight;

        const stepStartYmd = toYmd(s.estimatedStartDate);
        const stepYmd = toYmd(s.estimatedFinishDate);
        if (!isDraft && !stepYmd) {
            throw Object.assign(
                new Error(`Tanggal target langkah "${stepLabel}" wajib diisi.`),
                { statusCode: 400 }
            );
        }
        if (stepStartYmd && stepYmd && stepStartYmd > stepYmd) {
            throw Object.assign(
                new Error(`Tanggal estimasi mulai langkah "${stepLabel}" (${stepStartYmd}) tidak boleh melebihi target selesai (${stepYmd}).`),
                { statusCode: 400 }
            );
        }
        if (stepYmd && projectYmd && stepYmd > projectYmd) {
            throw Object.assign(
                new Error(`Tanggal langkah "${stepLabel}" (${stepYmd}) tidak boleh melebihi target selesai proyek (${projectYmd}).`),
                { statusCode: 400 }
            );
        }

        const validSubs = (Array.isArray(s.subSteps) ? s.subSteps : []).filter(
            (sub) => sub && String(sub.title || '').trim()
        );
        if (validSubs.length > 0) {
            let totalSubWeight = 0;
            for (let sIdx = 0; sIdx < validSubs.length; sIdx++) {
                const sub = validSubs[sIdx];
                const subLabel = String(sub.title).trim();
                const subWeight = Math.min(100, Math.max(0, parseInt(sub.weightPercent || 0, 10) || 0));
                totalSubWeight += subWeight;

                const subStartYmd = toYmd(sub.estimatedStartDate);
                const subYmd = toYmd(sub.estimatedFinishDate);
                if (!isDraft && !subYmd) {
                    throw Object.assign(
                        new Error(`Tanggal target sub-langkah "${subLabel}" pada langkah "${stepLabel}" wajib diisi.`),
                        { statusCode: 400 }
                    );
                }
                if (subStartYmd && subYmd && subStartYmd > subYmd) {
                    throw Object.assign(
                        new Error(`Tanggal estimasi mulai sub-langkah "${subLabel}" (${subStartYmd}) tidak boleh melebihi target selesainya (${subYmd}).`),
                        { statusCode: 400 }
                    );
                }
                if (subYmd && stepYmd && subYmd > stepYmd) {
                    throw Object.assign(
                        new Error(`Tanggal sub-langkah "${subLabel}" (${subYmd}) tidak boleh melebihi target langkah induk "${stepLabel}" (${stepYmd}).`),
                        { statusCode: 400 }
                    );
                }
            }
            if (!isDraft && totalSubWeight !== 100) {
                throw Object.assign(
                    new Error(`Total bobot sub-langkah pada langkah "${stepLabel}" harus tepat 100% (saat ini ${totalSubWeight}%).`),
                    { statusCode: 400 }
                );
            }
        }
    }

    if (!isDraft && totalStepWeight !== 100) {
        throw Object.assign(
            new Error(`Total bobot seluruh langkah proyek harus tepat 100% (saat ini ${totalStepWeight}%).`),
            { statusCode: 400 }
        );
    }
}

async function createProjectWithDb(db, data, user) {
    const { name, target, targetFinishDate, status = 'ON_PROGRESS', steps = [] } = data;
    const isDraft = status === 'DRAFT';
    if (!name || !String(name).trim()) {
        throw Object.assign(new Error('Nama proyek wajib diisi.'), { statusCode: 400 });
    }
    if (!isDraft && (!target || !String(target).trim())) {
        throw Object.assign(new Error('Target proyek wajib diisi.'), { statusCode: 400 });
    }
    validateProjectHierarchy({ targetFinishDate, steps, isDraft });

    const kabid = isKabidSarana(user);
    const uid = Number(user?.id);

    const created = await db.saranaAnnualProject.create({
        data: {
            name: String(name).trim(),
            target: target ? String(target).trim() : '',
            targetFinishDate: targetFinishDate ? new Date(targetFinishDate) : null,
            status,
            createdById: user?.id || null,
            createdByName: user?.name || user?.username || null,
            steps: {
                create: (Array.isArray(steps) ? steps : [])
                    .filter((s) => s && String(s.title || '').trim())
                    .map((s, idx) => {
                        const validSubSteps = (Array.isArray(s.subSteps) ? s.subSteps : [])
                            .filter((sub) => sub && String(sub.title || '').trim());
                        const hasSubSteps = validSubSteps.length > 0;
                        const subStepsCreate = validSubSteps.map((sub, sIdx) => {
                            const subPicId = sub.picUserId ? parseInt(sub.picUserId, 10) : null;
                            const allowSubPct = kabid || (uid > 0 && subPicId === uid);
                            const pct = allowSubPct
                                ? Math.min(100, Math.max(0, parseInt(sub.progressPercent || 0, 10) || 0))
                                : 0;
                            return {
                                subStepOrder: sIdx + 1,
                                title: String(sub.title).trim(),
                                picUserId: subPicId,
                                picName: sub.picName ? String(sub.picName).trim() : null,
                                estimatedStartDate: sub.estimatedStartDate ? new Date(sub.estimatedStartDate) : null,
                                estimatedFinishDate: sub.estimatedFinishDate ? new Date(sub.estimatedFinishDate) : null,
                                weightPercent: Math.min(100, Math.max(0, parseInt(sub.weightPercent || 0, 10) || 0)),
                                progressPercent: pct,
                                lastActivityNote: allowSubPct ? (sub.lastActivityNote || null) : null,
                                status: allowSubPct
                                    ? (sub.status || (pct >= 100 ? 'SELESAI' : pct > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI'))
                                    : 'BELUM_MULAI'
                            };
                        });
                        const stepPicId = hasSubSteps ? null : (s.picUserId ? parseInt(s.picUserId, 10) : null);
                        const allowStepPct = !hasSubSteps && (kabid || (uid > 0 && stepPicId === uid));
                        const stepPct = hasSubSteps
                            ? computeProjectProgress(subStepsCreate)
                            : (allowStepPct ? Math.min(100, Math.max(0, parseInt(s.progressPercent || 0, 10) || 0)) : 0);

                        return {
                            stepOrder: idx + 1,
                            title: String(s.title).trim(),
                            // Jika ada sub langkah, PIC staff hanya untuk sub langkah saja
                            picUserId: stepPicId,
                            picName: hasSubSteps ? null : (s.picName ? String(s.picName).trim() : null),
                            estimatedStartDate: s.estimatedStartDate ? new Date(s.estimatedStartDate) : null,
                            estimatedFinishDate: s.estimatedFinishDate ? new Date(s.estimatedFinishDate) : null,
                            weightPercent: Math.min(100, Math.max(0, parseInt(s.weightPercent || 0, 10) || 0)),
                            progressPercent: stepPct,
                            lastActivityNote: allowStepPct ? (s.lastActivityNote || null) : null,
                            status: hasSubSteps
                                ? (stepPct >= 100 ? 'SELESAI' : stepPct > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI')
                                : (allowStepPct
                                    ? (s.status || (stepPct >= 100 ? 'SELESAI' : stepPct > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI'))
                                    : 'BELUM_MULAI'),
                            ...(hasSubSteps ? { subSteps: { create: subStepsCreate } } : {})
                        };
                    })
            }
        },
        include: {
            steps: {
                orderBy: [{ stepOrder: 'asc' }, { id: 'asc' }],
                include: { subSteps: { orderBy: [{ subStepOrder: 'asc' }, { id: 'asc' }] } }
            }
        }
    });

    return {
        ...created,
        accumulatedProgress: computeProjectProgress(created.steps)
    };
}

const createProject = (data, user) => createProjectWithDb(prisma, data, user);

async function listSarprasStaffCandidates() {
    if (process.env.USE_LOCAL_STORAGE === 'true') {
        const localData = require('./localDataStorage');
        return localData.getStaffUsers() || [];
    }
    const sarprasKeywords = [
        'manajemen aset',
        'gudang dan logistik',
        'kendaraan',
        'teknisi aset',
        'teknisi',
        'keuangan dan administrasi',
        'admin aset',
        'sarana dan prasarana',
        'kepala bidang sarana'
    ];
    return prisma.user.findMany({
        where: {
            OR: [
                { role: 'ADMIN_ASET' },
                { role: 'KABID_SARPRAS' },
                { position: { contains: 'Kepala Bidang Sarana' } },
                { position: { contains: 'Kabid Sarpras' } },
                ...sarprasKeywords.map((kw) => ({ position: { contains: kw } }))
            ],
            NOT: [
                { position: { contains: 'Kepala Bidang Pembangunan' } },
                { position: { contains: 'Kepala Bidang Pendidikan' } },
                { position: { equals: 'Staff Keuangan' } },
                { position: { equals: 'Staff Keuangan / Sopir' } }
            ]
        },
        select: {
            id: true,
            name: true,
            username: true,
            position: true,
            role: true
        },
        orderBy: { name: 'asc' }
    });
}

async function buildAnnualProjectTemplateBuffer() {
    const staffUsers = await listSarprasStaffCandidates();
    const cleanStaff = staffUsers
        .map((u) => ({
            name: String(u.name || u.username || '').trim(),
            position: String(u.position || '-').trim(),
            role: String(u.role || '-').trim()
        }))
        .filter((u) => u.name);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'SIMAS - Bidang Sarana';
    workbook.created = new Date();

    // Sheet 1: Template Input Proyek Tahunan
    const sheet = workbook.addWorksheet('Template_Proyek_Tahunan', {
        views: [{ state: 'frozen', ySplit: 1 }]
    });

    sheet.columns = [
        { header: 'Nama Proyek *', key: 'projectName', width: 32 },
        { header: 'Target Proyek', key: 'target', width: 36 },
        { header: 'Target Selesai Proyek (YYYY-MM-DD)', key: 'targetFinishDate', width: 24 },
        { header: 'Status Proyek (Dropdown)', key: 'status', width: 22 },
        { header: 'Judul Langkah *', key: 'stepTitle', width: 32 },
        { header: 'Bobot Langkah (%)', key: 'stepWeight', width: 17 },
        { header: 'Estimasi Mulai Langkah (YYYY-MM-DD)', key: 'stepStart', width: 24 },
        { header: 'Target Selesai Langkah (YYYY-MM-DD)', key: 'stepFinish', width: 24 },
        { header: 'Judul Sub-Langkah (Opsional)', key: 'subTitle', width: 32 },
        { header: 'Bobot Sub-Langkah (%)', key: 'subWeight', width: 19 },
        { header: 'PIC / Penanggung Jawab (Dropdown)', key: 'picName', width: 30 },
        { header: 'Estimasi Mulai Sub-Langkah (YYYY-MM-DD)', key: 'subStart', width: 25 },
        { header: 'Target Selesai Sub-Langkah (YYYY-MM-DD)', key: 'subFinish', width: 25 },
        { header: 'Progress (%)', key: 'progressPercent', width: 14 }
    ];

    const headerRow = sheet.getRow(1);
    headerRow.height = 36;
    headerRow.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
        cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1E40AF' }
        };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
            top: { style: 'thin', color: { argb: 'FF1E3A8A' } },
            bottom: { style: 'thin', color: { argb: 'FF1E3A8A' } },
            left: { style: 'thin', color: { argb: 'FF3B82F6' } },
            right: { style: 'thin', color: { argb: 'FF3B82F6' } }
        };
    });

    ['C', 'G', 'H', 'L', 'M'].forEach((colKey) => {
        sheet.getColumn(colKey).numFmt = 'yyyy-mm-dd';
    });

    // Sheet 2: Panduan & Langkah Pengisian
    const guideSheet = workbook.addWorksheet('Panduan_Cara_Mengisi');
    guideSheet.columns = [
        { header: 'Bagian / Kolom', key: 'col', width: 36 },
        { header: 'Keterangan & Aturan Pengisian', key: 'desc', width: 88 }
    ];

    const guideTitleRow = guideSheet.getRow(1);
    guideTitleRow.height = 30;
    guideTitleRow.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
    });

    const guideRows = [
        { col: 'LANGKAH 1 - Siapkan Baris Proyek', desc: 'Buka sheet "Template_Proyek_Tahunan". Hapus atau ubah baris [CONTOH] sesuai proyek nyata Anda.' },
        { col: 'LANGKAH 2 - Satu Proyek Banyak Langkah', desc: 'Jika 1 proyek memiliki beberapa langkah/sub-langkah, tulis "Nama Proyek" yang SAMA PERSIS pada setiap barisnya. Kolom Target Proyek, Target Selesai Proyek, dan Status cukup diisi di baris pertama proyek tersebut (atau boleh diulang).' },
        { col: 'LANGKAH 3 - Draft vs Aktif', desc: 'Pilih Status Proyek lewat dropdown Kolom D. Pilih "DRAFT" jika tanggal target, langkah, bobot, atau PIC belum lengkap (hanya Nama Proyek yang wajib). Pilih "ON_PROGRESS" jika proyek siap dijalankan.' },
        { col: 'LANGKAH 4 - Langkah & Bobot 100%', desc: 'Isi "Judul Langkah" dan "Bobot Langkah (%)". Jumlah bobot seluruh langkah berbeda dalam 1 proyek aktif harus tepat 100%. Format tanggal wajib YYYY-MM-DD (mis. 2027-06-25) atau gunakan format Date Excel.' },
        { col: 'LANGKAH 5 - Sub-Langkah (Jika Ada)', desc: 'Untuk memecah suatu langkah menjadi beberapa sub-langkah, ulangi "Nama Proyek" & "Judul Langkah" yang sama persis, lalu isi Kolom I (Judul Sub-Langkah) dan Kolom J (Bobot Sub-Langkah %). Total bobot sub-langkah per langkah induk harus tepat 100%.' },
        { col: 'LANGKAH 6 - Dropdown Nama PIC', desc: 'Pilih "PIC / Penanggung Jawab" dari dropdown Kolom K (sumber otomatis dari sheet Referensi_PIC). Jika langkah memiliki sub-langkah, PIC dipilih di setiap baris sub-langkah. Jika belum ada PIC, kosongkan dulu.' },
        { col: 'LANGKAH 7 - Batas Urutan Tanggal', desc: 'Estimasi Mulai tidak boleh melewati Target Selesai; Target Selesai Langkah tidak boleh melewati Target Selesai Proyek; Target Selesai Sub-Langkah tidak boleh melewati Target Selesai Langkah induk.' },
        { col: 'LANGKAH 8 - Upload & Pratinjau Import', desc: 'Simpan file (.xlsx), lalu klik tombol "Template & Import Excel" di menu Proyek Tahunan untuk meninjau hasil baca dan mengimpor ke sistem.' },
        { col: '', desc: '' },
        { col: 'DAFTAR REFERENSI KOLOM (A - N)', desc: 'Ringkasan kolom pada sheet Template_Proyek_Tahunan:' },
        { col: 'Kolom A: Nama Proyek *', desc: 'Wajib diisi. Nama yang sama persis akan digabungkan menjadi 1 proyek.' },
        { col: 'Kolom B: Target Proyek', desc: 'Wajib jika status bukan DRAFT. Uraian target capaian proyek.' },
        { col: 'Kolom C: Target Selesai Proyek', desc: 'Wajib jika status bukan DRAFT. Format YYYY-MM-DD.' },
        { col: 'Kolom D: Status Proyek (Dropdown)', desc: 'Pilihan dropdown: DRAFT, ON_PROGRESS, SELESAI, DITUNDA (default ON_PROGRESS).' },
        { col: 'Kolom E: Judul Langkah *', desc: 'Wajib jika status bukan DRAFT. Nama sama persis mengelompokkan sub-langkah di bawah langkah yang sama.' },
        { col: 'Kolom F: Bobot Langkah (%)', desc: 'Angka 0 - 100. Total semua langkah berbeda dalam 1 proyek aktif wajib = 100.' },
        { col: 'Kolom G - H: Estimasi Mulai & Target Langkah', desc: 'Format YYYY-MM-DD. Target Selesai Langkah wajib diisi jika proyek aktif.' },
        { col: 'Kolom I - J: Judul & Bobot Sub-Langkah', desc: 'Opsional. Jika diisi, total bobot sub-langkah per langkah induk wajib = 100.' },
        { col: 'Kolom K: PIC / Penanggung Jawab (Dropdown)', desc: 'Dropdown nama Staf Bidang Sarana dari sheet Referensi_PIC.' },
        { col: 'Kolom L - M: Estimasi Mulai & Target Sub-Langkah', desc: 'Format YYYY-MM-DD. Target Selesai Sub-Langkah wajib jika ada sub-langkah pada proyek aktif.' },
        { col: 'Kolom N: Progress (%)', desc: 'Angka 0 - 100 (opsional, default 0). Untuk non-Kabid, progress langkah/sub-langkah milik PIC lain otomatis diset 0.' }
    ];
    guideRows.forEach((gr, idx) => {
        const row = guideSheet.addRow(gr);
        row.height = idx === 8 ? 14 : 26;
        row.eachCell((cell) => {
            cell.alignment = { vertical: 'middle', wrapText: true };
            if (idx <= 7) {
                cell.font = { bold: cell.col === 1, size: 10, color: { argb: cell.col === 1 ? 'FF0F766E' : 'FF1E293B' } };
            } else if (idx === 9) {
                cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
            } else if (idx > 9) {
                cell.font = { bold: cell.col === 1, size: 10 };
            }
        });
    });

    // Sheet 3: Referensi_PIC (Sumber Dropdown Nama PIC)
    const refSheet = workbook.addWorksheet('Referensi_PIC');
    refSheet.columns = [
        { header: 'Nama PIC (Dipakai di Dropdown)', key: 'name', width: 34 },
        { header: 'Jabatan / Posisi', key: 'position', width: 34 },
        { header: 'Role Sistem', key: 'role', width: 20 }
    ];
    const refHeader = refSheet.getRow(1);
    refHeader.height = 26;
    refHeader.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
        cell.alignment = { vertical: 'middle' };
    });

    const picRows = cleanStaff.length > 0
        ? cleanStaff
        : [{ name: 'Admin Aset', position: 'Staff Aset / Admin Aset', role: 'ADMIN_ASET' }];
    picRows.forEach((p) => refSheet.addRow(p));

    // Data Validation Dropdowns on Sheet 1 (Rows 2..500)
    const totalPicRows = picRows.length;
    for (let r = 2; r <= 500; r++) {
        sheet.getCell(`D${r}`).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: ['"DRAFT,ON_PROGRESS,SELESAI,DITUNDA"'],
            showErrorMessage: true,
            errorTitle: 'Status Tidak Valid',
            error: 'Pilih status dari dropdown: DRAFT, ON_PROGRESS, SELESAI, atau DITUNDA.'
        };
        sheet.getCell(`K${r}`).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: [`Referensi_PIC!$A$2:$A$${totalPicRows + 1}`],
            showErrorMessage: true,
            errorTitle: 'Nama PIC Tidak Sesuai Daftar',
            error: 'Pilih nama PIC dari dropdown (lihat daftar pada sheet Referensi_PIC).'
        };
        ['F', 'J', 'N'].forEach((colLetter) => {
            sheet.getCell(`${colLetter}${r}`).dataValidation = {
                type: 'whole',
                operator: 'between',
                allowBlank: true,
                formulae: [0, 100],
                showErrorMessage: true,
                errorTitle: 'Angka Tidak Valid',
                error: 'Isi angka bulat antara 0 sampai 100.'
            };
        });
    }

    // Add realistic sample rows so structure & dropdowns are immediately clear
    const firstPic = picRows[0]?.name || '';
    const secondPic = picRows[1]?.name || firstPic;
    const sampleRows = [
        {
            projectName: '[CONTOH] Penataan & Digitalisasi Gudang Aset',
            target: 'Seluruh barang gudang terinventarisasi, berlabel QR, dan tertata per zona',
            targetFinishDate: '2027-06-25',
            status: 'ON_PROGRESS',
            stepTitle: 'Inventarisasi & Pelabelan Barang',
            stepWeight: 40,
            stepStart: '2027-01-10',
            stepFinish: '2027-02-28',
            subTitle: '',
            subWeight: '',
            picName: firstPic,
            subStart: '',
            subFinish: '',
            progressPercent: 0
        },
        {
            projectName: '[CONTOH] Penataan & Digitalisasi Gudang Aset',
            target: '',
            targetFinishDate: '',
            status: '',
            stepTitle: 'Renovasi Rak & Penataan Zona',
            stepWeight: 60,
            stepStart: '2027-03-01',
            stepFinish: '2027-06-25',
            subTitle: 'Pengadaan Rak Besi Heavy Duty',
            subWeight: 50,
            picName: firstPic,
            subStart: '2027-03-01',
            subFinish: '2027-04-15',
            progressPercent: 0
        },
        {
            projectName: '[CONTOH] Penataan & Digitalisasi Gudang Aset',
            target: '',
            targetFinishDate: '',
            status: '',
            stepTitle: 'Renovasi Rak & Penataan Zona',
            stepWeight: '',
            stepStart: '',
            stepFinish: '',
            subTitle: 'Pemasangan Rak & Klasifikasi Barang',
            subWeight: 50,
            picName: secondPic,
            subStart: '2027-04-16',
            subFinish: '2027-06-25',
            progressPercent: 0
        },
        {
            projectName: '[CONTOH DRAFT] Pengadaan CCTV Area Parkir',
            target: 'Menambah titik pantau CCTV di area parkir timur',
            targetFinishDate: '',
            status: 'DRAFT',
            stepTitle: 'Survey Titik Kamera (Tanggal & PIC menyusul)',
            stepWeight: '',
            stepStart: '',
            stepFinish: '',
            subTitle: '',
            subWeight: '',
            picName: '',
            subStart: '',
            subFinish: '',
            progressPercent: ''
        }
    ];
    sampleRows.forEach((sr) => {
        const added = sheet.addRow(sr);
        added.eachCell({ includeEmpty: true }, (c) => {
            c.font = { size: 10, color: { argb: 'FF475569' } };
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEFCE8' } };
        });
    });

    return workbook.xlsx.writeBuffer();
}

function extractExcelCellText(rawVal) {
    if (rawVal === null || rawVal === undefined) return '';
    if (rawVal instanceof Date) {
        return !isNaN(rawVal.getTime()) ? rawVal.toISOString().slice(0, 10) : '';
    }
    if (typeof rawVal === 'object') {
        if (rawVal.result !== undefined) return extractExcelCellText(rawVal.result);
        if (Array.isArray(rawVal.richText)) {
            return rawVal.richText.map((r) => r.text || '').join('').trim();
        }
        if (rawVal.text !== undefined) return String(rawVal.text).trim();
    }
    return String(rawVal).trim();
}

function parseExcelDateYmd(rawVal) {
    if (rawVal === null || rawVal === undefined || rawVal === '') return '';
    if (rawVal instanceof Date) {
        return !isNaN(rawVal.getTime()) ? rawVal.toISOString().slice(0, 10) : '';
    }
    if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 20000) {
        const d = new Date(Math.round((rawVal - 25569) * 86400 * 1000));
        return !isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : '';
    }
    const str = extractExcelCellText(rawVal);
    if (!str) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    if (/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(str)) {
        const [y, m, d] = str.split('/');
        return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) {
        const [, dd, mm, yyyy] = dmy;
        return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    }
    const parsed = new Date(str);
    return !isNaN(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : '';
}

function normalizeColHeader(h) {
    return String(h || '')
        .toLowerCase()
        .replace(/\(.*?\)/g, ' ')
        .replace(/\*/g, ' ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

async function parseAnnualProjectsExcelBuffer(fileBuffer, user) {
    if (!fileBuffer || fileBuffer.length === 0) {
        throw Object.assign(new Error('File Excel kosong atau tidak dapat dibaca.'), { statusCode: 400 });
    }

    let tableRows = [];
    try {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(fileBuffer);
        const ws =
            wb.getWorksheet('Template_Proyek_Tahunan') ||
            wb.worksheets.find((s) => !['Panduan_Cara_Mengisi', 'Referensi_PIC'].includes(s.name)) ||
            wb.worksheets[0];

        if (ws && ws.rowCount >= 2) {
            const headers = [];
            ws.getRow(1).eachCell({ includeEmpty: true }, (cell, colNum) => {
                headers[colNum] = extractExcelCellText(cell.value);
            });
            for (let r = 2; r <= ws.rowCount; r++) {
                const row = ws.getRow(r);
                const obj = {};
                let hasAny = false;
                for (let c = 1; c < headers.length; c++) {
                    const key = headers[c];
                    if (!key) continue;
                    const cellVal = row.getCell(c).value;
                    if (cellVal !== null && cellVal !== undefined && extractExcelCellText(cellVal) !== '') {
                        hasAny = true;
                    }
                    obj[key] = cellVal;
                }
                if (hasAny) tableRows.push({ rowNum: r, obj });
            }
        }
    } catch {
        const wb = xlsx.read(fileBuffer, { type: 'buffer', cellDates: false });
        const targetSheet =
            wb.SheetNames.find((n) => n === 'Template_Proyek_Tahunan') ||
            wb.SheetNames.find((n) => !['Panduan_Cara_Mengisi', 'Referensi_PIC'].includes(n)) ||
            wb.SheetNames[0];
        const rawList = targetSheet ? xlsx.utils.sheet_to_json(wb.Sheets[targetSheet], { defval: '' }) : [];
        tableRows = rawList.map((obj, idx) => ({ rowNum: idx + 2, obj }));
    }

    if (tableRows.length === 0) {
        throw Object.assign(new Error('File Excel tidak berisi baris data proyek pada sheet template.'), { statusCode: 400 });
    }

    const staffUsers = await listSarprasStaffCandidates();
    const staffMap = new Map();
    for (const u of staffUsers) {
        const displayName = String(u.name || u.username || '').trim();
        if (!displayName) continue;
        const record = { id: Number(u.id), name: displayName };
        staffMap.set(displayName.toLowerCase(), record);
        if (u.username) staffMap.set(String(u.username).trim().toLowerCase(), record);
    }

    const resolvePic = (rawPic) => {
        const txt = extractExcelCellText(rawPic);
        if (!txt) return { picUserId: null, picName: '', unresolved: false };
        const clean = txt.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();
        const hit = staffMap.get(txt.toLowerCase()) || staffMap.get(clean);
        if (hit) return { picUserId: hit.id, picName: hit.name, unresolved: false };
        return { picUserId: null, picName: txt, unresolved: true };
    };

    const getFieldVal = (obj, candidates) => {
        for (const [rawKey, val] of Object.entries(obj || {})) {
            const norm = normalizeColHeader(rawKey);
            if (candidates.includes(norm)) return val;
        }
        return '';
    };

    const VALID_PROJECT_STATUSES = new Set(['DRAFT', 'ON_PROGRESS', 'SELESAI', 'DITUNDA']);
    const projectMap = new Map();
    const globalWarnings = [];

    for (const { rowNum, obj } of tableRows) {
        const projectName = extractExcelCellText(getFieldVal(obj, ['nama proyek']));
        if (!projectName) {
            globalWarnings.push(`Baris ${rowNum}: Dilewati karena kolom "Nama Proyek" kosong.`);
            continue;
        }

        const targetRaw = extractExcelCellText(getFieldVal(obj, ['target proyek']));
        const targetFinishRaw = parseExcelDateYmd(getFieldVal(obj, ['target selesai proyek']));
        const statusRaw = extractExcelCellText(getFieldVal(obj, ['status proyek'])).toUpperCase().replace(/\s+/g, '_');

        const stepTitle = extractExcelCellText(getFieldVal(obj, ['judul langkah']));
        const stepWeightRaw = getFieldVal(obj, ['bobot langkah']);
        const stepStartRaw = parseExcelDateYmd(getFieldVal(obj, ['estimasi mulai langkah']));
        const stepFinishRaw = parseExcelDateYmd(getFieldVal(obj, ['target selesai langkah']));

        const subTitle = extractExcelCellText(getFieldVal(obj, ['judul sub langkah']));
        const subWeightRaw = getFieldVal(obj, ['bobot sub langkah']);
        const picRaw = getFieldVal(obj, ['pic penanggung jawab', 'pic', 'penanggung jawab']);
        const subStartRaw = parseExcelDateYmd(getFieldVal(obj, ['estimasi mulai sub langkah']));
        const subFinishRaw = parseExcelDateYmd(getFieldVal(obj, ['target selesai sub langkah']));
        const progressRaw = getFieldVal(obj, ['progress']);

        const projKey = projectName.toLowerCase();
        if (!projectMap.has(projKey)) {
            projectMap.set(projKey, {
                name: projectName,
                target: targetRaw || '',
                targetFinishDate: targetFinishRaw || '',
                status: VALID_PROJECT_STATUSES.has(statusRaw) ? statusRaw : 'ON_PROGRESS',
                steps: [],
                stepMap: new Map(),
                warnings: [],
                rowNumbers: []
            });
        }

        const proj = projectMap.get(projKey);
        proj.rowNumbers.push(rowNum);
        if (!proj.target && targetRaw) proj.target = targetRaw;
        if (!proj.targetFinishDate && targetFinishRaw) proj.targetFinishDate = targetFinishRaw;
        if (VALID_PROJECT_STATUSES.has(statusRaw) && proj.status === 'ON_PROGRESS' && statusRaw !== 'ON_PROGRESS') {
            proj.status = statusRaw;
        }

        if (!stepTitle) continue;

        const stepKey = stepTitle.toLowerCase();
        if (!proj.stepMap.has(stepKey)) {
            const picInfo = subTitle ? { picUserId: null, picName: '', unresolved: false } : resolvePic(picRaw);
            if (!subTitle && picInfo.unresolved) {
                proj.warnings.push(`Baris ${rowNum}: PIC "${picInfo.picName}" belum cocok dengan daftar Staf Sarpras (kosongkan/pilih ulang nanti).`);
            }
            const pctNum = subTitle ? 0 : Math.min(100, Math.max(0, parseInt(progressRaw || 0, 10) || 0));
            const stepObj = {
                title: stepTitle,
                picUserId: picInfo.picUserId ? String(picInfo.picUserId) : '',
                picName: picInfo.picName || '',
                estimatedStartDate: stepStartRaw || '',
                estimatedFinishDate: stepFinishRaw || '',
                weightPercent: Math.min(100, Math.max(0, parseInt(stepWeightRaw || 0, 10) || 0)),
                progressPercent: pctNum,
                status: pctNum >= 100 ? 'SELESAI' : pctNum > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI',
                subSteps: []
            };
            proj.stepMap.set(stepKey, stepObj);
            proj.steps.push(stepObj);
        } else {
            const stepObj = proj.stepMap.get(stepKey);
            if (!stepObj.weightPercent && stepWeightRaw !== '') {
                stepObj.weightPercent = Math.min(100, Math.max(0, parseInt(stepWeightRaw || 0, 10) || 0));
            }
            if (!stepObj.estimatedStartDate && stepStartRaw) stepObj.estimatedStartDate = stepStartRaw;
            if (!stepObj.estimatedFinishDate && stepFinishRaw) stepObj.estimatedFinishDate = stepFinishRaw;
        }

        if (subTitle) {
            const parentStep = proj.stepMap.get(stepKey);
            parentStep.picUserId = '';
            parentStep.picName = '';
            const picInfo = resolvePic(picRaw);
            if (picInfo.unresolved) {
                proj.warnings.push(`Baris ${rowNum}: PIC "${picInfo.picName}" belum cocok dengan daftar Staf Sarpras (kosongkan/pilih ulang nanti).`);
            }
            const pctNum = Math.min(100, Math.max(0, parseInt(progressRaw || 0, 10) || 0));
            parentStep.subSteps.push({
                title: subTitle,
                picUserId: picInfo.picUserId ? String(picInfo.picUserId) : '',
                picName: picInfo.picName || '',
                estimatedStartDate: subStartRaw || '',
                estimatedFinishDate: subFinishRaw || '',
                weightPercent: Math.min(100, Math.max(0, parseInt(subWeightRaw || 0, 10) || 0)),
                progressPercent: pctNum,
                status: pctNum >= 100 ? 'SELESAI' : pctNum > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI'
            });
        }
    }

    const kabid = isKabidSarana(user);
    const uid = Number(user?.id);

    const projects = Array.from(projectMap.values()).map(({ stepMap, ...proj }) => {
        const isDraft = proj.status === 'DRAFT';
        const isSample = /^\[contoh/i.test(proj.name);
        if (isSample) {
            proj.warnings.unshift('Terdeteksi sebagai baris [CONTOH] bawaan template.');
        }

        // Enforce progress=0 for non-Kabid on steps/sub-steps they are not PIC of
        const sanitizedSteps = proj.steps.map((s) => {
            const hasSub = Array.isArray(s.subSteps) && s.subSteps.length > 0;
            const cleanSubs = (s.subSteps || []).map((sub) => {
                const allowSub = kabid || (uid > 0 && Number(sub.picUserId) === uid);
                const pct = allowSub ? sub.progressPercent : 0;
                return {
                    ...sub,
                    progressPercent: pct,
                    status: pct >= 100 ? 'SELESAI' : pct > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI'
                };
            });
            const allowStep = !hasSub && (kabid || (uid > 0 && Number(s.picUserId) === uid));
            const stepPct = hasSub ? computeProjectProgress(cleanSubs) : (allowStep ? s.progressPercent : 0);
            return {
                ...s,
                progressPercent: stepPct,
                status: stepPct >= 100 ? 'SELESAI' : stepPct > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI',
                subSteps: cleanSubs
            };
        });

        const validationErrors = [];
        if (!isDraft && !String(proj.target || '').trim()) {
            validationErrors.push('Target proyek wajib diisi (atau ubah Status Proyek ke DRAFT).');
        }
        try {
            validateProjectHierarchy({
                targetFinishDate: proj.targetFinishDate,
                steps: sanitizedSteps,
                isDraft
            });
        } catch (valErr) {
            validationErrors.push(valErr.message);
        }

        return {
            name: proj.name,
            target: proj.target,
            targetFinishDate: proj.targetFinishDate,
            status: proj.status,
            steps: sanitizedSteps,
            isSample,
            valid: validationErrors.length === 0,
            errors: validationErrors,
            warnings: Array.from(new Set(proj.warnings)),
            rowNumbers: proj.rowNumbers
        };
    });

    if (projects.length === 0) {
        throw Object.assign(new Error('Tidak ada proyek valid yang ditemukan di dalam file Excel.'), { statusCode: 400 });
    }

    return {
        projects,
        globalWarnings,
        totalRows: tableRows.length,
        validCount: projects.filter((p) => p.valid).length,
        invalidCount: projects.filter((p) => !p.valid).length
    };
}

async function importAnnualProjectsBatch(projectsInput = [], user) {
    if (!Array.isArray(projectsInput) || projectsInput.length === 0) {
        throw Object.assign(new Error('Pilih minimal 1 proyek valid untuk diimpor.'), { statusCode: 400 });
    }

    const createdList = await prisma.$transaction(async (tx) => {
        const out = [];
        for (const proj of projectsInput) {
            const created = await createProjectWithDb(tx, proj, user);
            out.push(created);
        }
        return out;
    });

    return {
        createdCount: createdList.length,
        projects: createdList
    };
}

async function updateProject(projectId, data, user = null) {
    const id = parseInt(projectId, 10);
    const existing = await prisma.saranaAnnualProject.findUnique({
        where: { id },
        include: { steps: { include: { subSteps: true } } }
    });
    if (!existing) {
        throw Object.assign(new Error('Proyek tahunan tidak ditemukan.'), { statusCode: 404 });
    }
    if (user && !isKabidSarana(user)) {
        const isCreatorAdminAset = isAdminAset(user) && Number(existing.createdById) === Number(user?.id);
        if (!isCreatorAdminAset) {
            throw Object.assign(
                new Error('Hanya Kepala Bidang Sarana / Super Admin atau Admin Aset pembuat proyek yang dapat mengubah Proyek Tahunan ini.'),
                { statusCode: 403 }
            );
        }
    }

    const { name, target, targetFinishDate, status, steps } = data;
    const nextStatus = status !== undefined ? status : existing.status;
    const isDraft = nextStatus === 'DRAFT';
    const effectiveName = name !== undefined ? name : existing.name;
    const effectiveTarget = target !== undefined ? target : existing.target;
    if (!effectiveName || !String(effectiveName).trim()) {
        throw Object.assign(new Error('Nama proyek wajib diisi.'), { statusCode: 400 });
    }
    if (!isDraft && (!effectiveTarget || !String(effectiveTarget).trim())) {
        throw Object.assign(new Error('Target proyek wajib diisi.'), { statusCode: 400 });
    }
    const effectiveProjectDate = targetFinishDate !== undefined ? targetFinishDate : existing.targetFinishDate;
    const effectiveSteps = Array.isArray(steps) ? steps : existing.steps;
    if (Array.isArray(steps) || targetFinishDate !== undefined || status !== undefined) {
        validateProjectHierarchy({
            targetFinishDate: effectiveProjectDate,
            steps: effectiveSteps,
            isDraft
        });
    }

    const updated = await prisma.$transaction(async (tx) => {
        await tx.saranaAnnualProject.update({
            where: { id },
            data: {
                ...(name !== undefined ? { name: String(name).trim() } : {}),
                ...(target !== undefined ? { target: String(target || '').trim() } : {}),
                ...(targetFinishDate !== undefined
                    ? { targetFinishDate: targetFinishDate ? new Date(targetFinishDate) : null }
                    : {}),
                ...(status !== undefined ? { status } : {})
            }
        });

        if (Array.isArray(steps)) {
            const existingStepById = new Map((existing.steps || []).map((st) => [st.id, st]));
            const existingSubById = new Map(
                (existing.steps || []).flatMap((st) => st.subSteps || []).map((sb) => [sb.id, sb])
            );

            // 1. Delete sub-steps that are no longer present anywhere in the project
            const allIncomingSubIds = steps
                .flatMap((s) => (Array.isArray(s?.subSteps) ? s.subSteps : []))
                .filter((sub) => sub && sub.id && String(sub.title || '').trim())
                .map((sub) => parseInt(sub.id, 10));
            await tx.saranaProjectSubStep.deleteMany({
                where: {
                    step: { projectId: id },
                    ...(allIncomingSubIds.length > 0 ? { id: { notIn: allIncomingSubIds } } : {})
                }
            });

            // 2. Upsert incoming steps & reparent/upsert sub-steps BEFORE deleting removed steps
            for (let idx = 0; idx < steps.length; idx++) {
                const s = steps[idx];
                if (!s || !String(s.title || '').trim()) continue;
                const validSubSteps = (Array.isArray(s.subSteps) ? s.subSteps : [])
                    .filter((sub) => sub && String(sub.title || '').trim());
                const hasSubSteps = validSubSteps.length > 0;
                const targetStepIdParsed = s.id ? parseInt(s.id, 10) : null;
                const prevStep = targetStepIdParsed ? existingStepById.get(targetStepIdParsed) : null;
                const nextStepPicId = hasSubSteps ? null : (s.picUserId ? parseInt(s.picUserId, 10) : null);

                // Jangan pernah menimpa progressPercent/status langkah yang sudah ada saat Edit Proyek;
                // pembaruan progress dilakukan khusus lewat modal Update Progress agar riwayat log sinkron.
                const payload = {
                    stepOrder: idx + 1,
                    title: String(s.title).trim(),
                    picUserId: nextStepPicId,
                    picName: hasSubSteps ? null : (s.picName ? String(s.picName).trim() : null),
                    ...(s.estimatedStartDate !== undefined
                        ? { estimatedStartDate: s.estimatedStartDate ? new Date(s.estimatedStartDate) : null }
                        : {}),
                    estimatedFinishDate: s.estimatedFinishDate ? new Date(s.estimatedFinishDate) : null,
                    ...(s.weightPercent !== undefined
                        ? { weightPercent: Math.min(100, Math.max(0, parseInt(s.weightPercent, 10) || 0)) }
                        : {}),
                    ...(!prevStep && !hasSubSteps ? { progressPercent: 0, status: 'BELUM_MULAI' } : {})
                };

                let targetStepId = prevStep ? targetStepIdParsed : null;
                if (targetStepId) {
                    await tx.saranaProjectStep.update({
                        where: { id: targetStepId },
                        data: payload
                    });
                } else {
                    const createdStep = await tx.saranaProjectStep.create({
                        data: {
                            projectId: id,
                            ...payload
                        }
                    });
                    targetStepId = createdStep.id;
                }

                for (let sIdx = 0; sIdx < validSubSteps.length; sIdx++) {
                    const sub = validSubSteps[sIdx];
                    const subIdParsed = sub.id ? parseInt(sub.id, 10) : null;
                    const prevSub = subIdParsed ? existingSubById.get(subIdParsed) : null;
                    const nextSubPicId = sub.picUserId ? parseInt(sub.picUserId, 10) : null;

                    // Pertahankan progressPercent & status sub-langkah yang sudah ada
                    const subPayload = {
                        stepId: targetStepId,
                        subStepOrder: sIdx + 1,
                        title: String(sub.title).trim(),
                        picUserId: nextSubPicId,
                        picName: sub.picName ? String(sub.picName).trim() : null,
                        ...(sub.estimatedStartDate !== undefined
                            ? { estimatedStartDate: sub.estimatedStartDate ? new Date(sub.estimatedStartDate) : null }
                            : {}),
                        estimatedFinishDate: sub.estimatedFinishDate ? new Date(sub.estimatedFinishDate) : null,
                        ...(sub.weightPercent !== undefined
                            ? { weightPercent: Math.min(100, Math.max(0, parseInt(sub.weightPercent, 10) || 0)) }
                            : {}),
                        ...(!prevSub ? { progressPercent: 0, status: 'BELUM_MULAI' } : {})
                    };

                    if (subIdParsed && prevSub) {
                        await tx.saranaProjectSubStep.update({
                            where: { id: subIdParsed },
                            data: subPayload
                        });
                        if (Number(prevSub.stepId) !== Number(targetStepId)) {
                            await tx.saranaProjectStepLog.updateMany({
                                where: { subStepId: subIdParsed },
                                data: { stepId: targetStepId }
                            });
                        }
                    } else {
                        await tx.saranaProjectSubStep.create({
                            data: subPayload
                        });
                    }
                }

                // Recalculate parent step % if subSteps exist
                if (hasSubSteps) {
                    const currentSubs = await tx.saranaProjectSubStep.findMany({ where: { stepId: targetStepId } });
                    const stepAvg = computeProjectProgress(currentSubs);
                    await tx.saranaProjectStep.update({
                        where: { id: targetStepId },
                        data: {
                            progressPercent: stepAvg,
                            status: stepAvg >= 100 ? 'SELESAI' : stepAvg > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI'
                        }
                    });
                }
            }

            // 3. Delete removed steps last so reparented sub-steps are not cascade-deleted
            const incomingIds = steps
                .filter((s) => s && s.id && String(s.title || '').trim())
                .map((s) => parseInt(s.id, 10));
            await tx.saranaProjectStep.deleteMany({
                where: {
                    projectId: id,
                    ...(incomingIds.length > 0 ? { id: { notIn: incomingIds } } : {})
                }
            });
        }

        return tx.saranaAnnualProject.findUnique({
            where: { id },
            include: {
                steps: {
                    orderBy: [{ stepOrder: 'asc' }, { id: 'asc' }],
                    include: {
                        subSteps: {
                            orderBy: [{ subStepOrder: 'asc' }, { id: 'asc' }],
                            include: { logs: { orderBy: { createdAt: 'desc' }, take: 5 } }
                        },
                        logs: { orderBy: { createdAt: 'desc' }, take: 5 }
                    }
                }
            }
        });
    });

    return {
        ...updated,
        accumulatedProgress: computeProjectProgress(updated.steps)
    };
}

async function deleteProject(projectId, user = null) {
    const id = parseInt(projectId, 10);
    const existing = await prisma.saranaAnnualProject.findUnique({ where: { id } });
    if (!existing) {
        throw Object.assign(new Error('Proyek tahunan tidak ditemukan.'), { statusCode: 404 });
    }
    if (user && !isKabidSarana(user)) {
        const isCreatorAdminAset = isAdminAset(user) && Number(existing.createdById) === Number(user?.id);
        if (!isCreatorAdminAset) {
            throw Object.assign(
                new Error('Hanya Kepala Bidang Sarana / Super Admin atau Admin Aset pembuat proyek yang dapat menghapus Proyek Tahunan ini.'),
                { statusCode: 403 }
            );
        }
    }
    await prisma.saranaAnnualProject.delete({ where: { id } });
    return { deleted: true };
}

async function updateStepProgress(stepId, data, user) {
    const id = parseInt(stepId, 10);
    const step = await prisma.saranaProjectStep.findUnique({
        where: { id },
        include: { project: true, subSteps: true }
    });
    if (!step) {
        throw Object.assign(new Error('Langkah proyek tidak ditemukan.'), { statusCode: 404 });
    }
    if (Array.isArray(step.subSteps) && step.subSteps.length > 0) {
        throw Object.assign(new Error('Langkah ini memiliki sub-langkah. Update progress dilakukan melalui masing-masing sub-langkah.'), { statusCode: 400 });
    }

    const kabid = isKabidSarana(user);
    const isPic = Number(step.picUserId) === Number(user?.id);
    if (!kabid && !isPic) {
        throw Object.assign(new Error('Hanya PIC yang ditunjuk atau Kepala Bidang yang dapat mengupdate progress langkah ini.'), { statusCode: 403 });
    }

    const progressPercent = Math.min(100, Math.max(0, parseInt(data.progressPercent ?? step.progressPercent, 10) || 0));
    const activityNote = data.activityNote !== undefined ? String(data.activityNote || '').trim() : step.lastActivityNote;
    const status = resolveStepProgressStatus(progressPercent, data.status);
    const photoUrls = Array.isArray(data.photoUrls)
        ? data.photoUrls.filter(Boolean).map((u) => String(u).trim())
        : (data.photoUrl ? [String(data.photoUrl).trim()] : []);
    const photoUrl = photoUrls[0] || null;
    const week = getWeekRangeWIB();
    const periodStart = data.periodStart || week.periodStart;
    const periodEnd = data.periodEnd || week.periodEnd;

    const updatedStep = await prisma.$transaction(async (tx) => {
        const up = await tx.saranaProjectStep.update({
            where: { id },
            data: {
                progressPercent,
                lastActivityNote: activityNote,
                status
            }
        });

        await tx.saranaProjectStepLog.create({
            data: {
                stepId: id,
                userId: user?.id || null,
                userName: user?.name || user?.username || null,
                periodStart,
                periodEnd,
                progressPercent,
                activityNote,
                photoUrl,
                photoUrls: photoUrls.length > 0 ? photoUrls : null,
                status
            }
        });

        // Auto-sync parent project status if all steps are 100% (keep DRAFT as DRAFT)
        if (step.project?.status !== 'DRAFT') {
            const siblingSteps = await tx.saranaProjectStep.findMany({ where: { projectId: step.projectId } });
            const acc = computeProjectProgress(siblingSteps);
            if (siblingSteps.length > 0 && acc >= 100 && step.project?.status !== 'SELESAI') {
                await tx.saranaAnnualProject.update({
                    where: { id: step.projectId },
                    data: { status: 'SELESAI' }
                });
            } else if (acc < 100 && step.project?.status === 'SELESAI') {
                await tx.saranaAnnualProject.update({
                    where: { id: step.projectId },
                    data: { status: 'ON_PROGRESS' }
                });
            }
        }

        return up;
    });

    await syncActivityToDailyReport({
        user,
        sourceKey: `STEP:${id}`,
        pillar: progressPercent >= 100 || status === 'SELESAI' ? 'COMPLETED' : 'IN_PROGRESS',
        title: `[Proyek: ${step.project?.name || '-'}] ${step.title} (${progressPercent}%)${activityNote ? ` — ${activityNote}` : ''}`,
        progress: progressPercent,
        photoUrl,
        photoUrls
    });

    return updatedStep;
}

async function updateSubStepProgress(subStepId, data, user) {
    const id = parseInt(subStepId, 10);
    const subStep = await prisma.saranaProjectSubStep.findUnique({
        where: { id },
        include: { step: { include: { project: true } } }
    });
    if (!subStep) {
        throw Object.assign(new Error('Sub-langkah proyek tidak ditemukan.'), { statusCode: 404 });
    }

    const kabid = isKabidSarana(user);
    const isPic = Number(subStep.picUserId) === Number(user?.id);
    if (!kabid && !isPic) {
        throw Object.assign(new Error('Hanya PIC sub-langkah yang ditunjuk atau Kepala Bidang yang dapat mengupdate progress ini.'), { statusCode: 403 });
    }

    const progressPercent = Math.min(100, Math.max(0, parseInt(data.progressPercent ?? subStep.progressPercent, 10) || 0));
    const activityNote = data.activityNote !== undefined ? String(data.activityNote || '').trim() : subStep.lastActivityNote;
    const status = resolveStepProgressStatus(progressPercent, data.status);
    const photoUrls = Array.isArray(data.photoUrls)
        ? data.photoUrls.filter(Boolean).map((u) => String(u).trim())
        : (data.photoUrl ? [String(data.photoUrl).trim()] : []);
    const photoUrl = photoUrls[0] || null;
    const week = getWeekRangeWIB();
    const periodStart = data.periodStart || week.periodStart;
    const periodEnd = data.periodEnd || week.periodEnd;

    const updatedSubStep = await prisma.$transaction(async (tx) => {
        const up = await tx.saranaProjectSubStep.update({
            where: { id },
            data: {
                progressPercent,
                lastActivityNote: activityNote,
                status
            }
        });

        await tx.saranaProjectStepLog.create({
            data: {
                stepId: subStep.stepId,
                subStepId: id,
                userId: user?.id || null,
                userName: user?.name || user?.username || null,
                periodStart,
                periodEnd,
                progressPercent,
                activityNote,
                photoUrl,
                photoUrls: photoUrls.length > 0 ? photoUrls : null,
                status
            }
        });

        // Recalculate parent step progress from all sub-steps
        const siblingSubSteps = await tx.saranaProjectSubStep.findMany({ where: { stepId: subStep.stepId } });
        const stepAvg = computeProjectProgress(siblingSubSteps);
        await tx.saranaProjectStep.update({
            where: { id: subStep.stepId },
            data: {
                progressPercent: stepAvg,
                status: stepAvg >= 100 ? 'SELESAI' : stepAvg > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI',
                ...(activityNote ? { lastActivityNote: `${subStep.title}: ${activityNote}` } : {})
            }
        });

        // Recalculate parent project status (keep DRAFT as DRAFT)
        const projectId = subStep.step?.projectId;
        if (projectId && subStep.step?.project?.status !== 'DRAFT') {
            const allSteps = await tx.saranaProjectStep.findMany({ where: { projectId } });
            const acc = computeProjectProgress(allSteps);
            await tx.saranaAnnualProject.update({
                where: { id: projectId },
                data: { status: allSteps.length > 0 && acc >= 100 ? 'SELESAI' : 'ON_PROGRESS' }
            });
        }

        return up;
    });

    await syncActivityToDailyReport({
        user,
        sourceKey: `SUBSTEP:${id}`,
        pillar: progressPercent >= 100 || status === 'SELESAI' ? 'COMPLETED' : 'IN_PROGRESS',
        title: `[Proyek: ${subStep.step?.project?.name || '-'}] ${subStep.step?.title || ''} › ${subStep.title} (${progressPercent}%)${activityNote ? ` — ${activityNote}` : ''}`,
        progress: progressPercent,
        photoUrl,
        photoUrls
    });

    return updatedSubStep;
}

async function updateEstimatedStartDate(kind, targetId, estimatedStartDate, user) {
    const id = parseInt(targetId, 10);
    const isSub = kind === 'subStep';
    const item = isSub
        ? await prisma.saranaProjectSubStep.findUnique({ where: { id } })
        : await prisma.saranaProjectStep.findUnique({ where: { id } });
    if (!item) {
        throw Object.assign(new Error(isSub ? 'Sub-langkah proyek tidak ditemukan.' : 'Langkah proyek tidak ditemukan.'), { statusCode: 404 });
    }

    const kabid = isKabidSarana(user);
    const isPic = Number(item.picUserId) === Number(user?.id);
    if (!kabid && !isPic) {
        throw Object.assign(new Error('Hanya PIC yang ditunjuk atau Kepala Bidang yang dapat mengatur estimasi mulai kegiatan ini.'), { statusCode: 403 });
    }

    const startYmd = toYmd(estimatedStartDate);
    if (estimatedStartDate && !startYmd) {
        throw Object.assign(new Error('Format tanggal estimasi mulai tidak valid.'), { statusCode: 400 });
    }
    const finishYmd = toYmd(item.estimatedFinishDate);
    if (startYmd && finishYmd && startYmd > finishYmd) {
        throw Object.assign(new Error(`Estimasi mulai (${startYmd}) tidak boleh melebihi target selesai (${finishYmd}).`), { statusCode: 400 });
    }

    const nextDate = startYmd ? new Date(startYmd) : null;
    return isSub
        ? prisma.saranaProjectSubStep.update({ where: { id }, data: { estimatedStartDate: nextDate } })
        : prisma.saranaProjectStep.update({ where: { id }, data: { estimatedStartDate: nextDate } });
}

const updateStepStartDate = (stepId, estimatedStartDate, user) =>
    updateEstimatedStartDate('step', stepId, estimatedStartDate, user);

const updateSubStepStartDate = (subStepId, estimatedStartDate, user) =>
    updateEstimatedStartDate('subStep', subStepId, estimatedStartDate, user);

// ==========================================
// 2. NON PROYEK: RUTIN & INSIDENTIL
// ==========================================

function getCurrentPeriodBoundsWIB(refDate = null) {
    const now = refDate ? dayjs(refDate).tz(WIB_TZ) : getNowWIB();
    const monthStart = now.startOf('month').format('YYYY-MM-DD');
    const monthEnd = now.endOf('month').format('YYYY-MM-DD');
    const qMonth = Math.floor(now.month() / 3) * 3;
    const quarterStart = now.month(qMonth).startOf('month').format('YYYY-MM-DD');
    const quarterEnd = now.month(qMonth + 2).endOf('month').format('YYYY-MM-DD');
    const yearStart = now.startOf('year').format('YYYY-MM-DD');
    const yearEnd = now.endOf('year').format('YYYY-MM-DD');
    return { monthStart, monthEnd, quarterStart, quarterEnd, yearStart, yearEnd, todayWib: now.format('YYYY-MM-DD') };
}

async function listRoutineTemplates(user) {
    const kabid = isKabidSarana(user);
    const uid = Number(user?.id);
    const templates = await prisma.saranaRoutineTemplate.findMany({
        where: kabid
            ? {}
            : (uid > 0 ? { createdById: uid } : { id: -1 }),
        orderBy: [{ approvalStatus: 'asc' }, { frequency: 'asc' }, { id: 'desc' }]
    });

    const bounds = getCurrentPeriodBoundsWIB();
    const yearActivities = await prisma.saranaRoutineActivity.findMany({
        where: {
            templateId: { not: null },
            periodStart: { lte: bounds.yearEnd },
            periodEnd: { gte: bounds.yearStart },
            ...(!kabid ? (uid > 0 ? { createdById: uid } : { id: -1 }) : {})
        },
        select: { templateId: true, createdById: true, status: true, periodStart: true, periodEnd: true, metricValue: true }
    });

    return templates.map((t) => {
        const ownerActivities = yearActivities.filter(
            (a) => a.templateId === t.id && (!t.createdById || Number(a.createdById) === Number(t.createdById))
        );
        let periodStatus = null;
        if (t.frequency === 'BULANAN') {
            const matched = ownerActivities.filter((a) => a.periodStart <= bounds.monthEnd && a.periodEnd >= bounds.monthStart);
            periodStatus = matched.some((a) => a.status === 'SELESAI') ? 'SELESAI' : matched.length > 0 ? 'ON_PROGRESS' : 'BELUM';
        } else if (t.frequency === 'TRIWULAN') {
            const matched = ownerActivities.filter((a) => a.periodStart <= bounds.quarterEnd && a.periodEnd >= bounds.quarterStart);
            periodStatus = matched.some((a) => a.status === 'SELESAI') ? 'SELESAI' : matched.length > 0 ? 'ON_PROGRESS' : 'BELUM';
        } else if (t.frequency === 'TAHUNAN') {
            const matched = ownerActivities;
            periodStatus = matched.some((a) => a.status === 'SELESAI') ? 'SELESAI' : matched.length > 0 ? 'ON_PROGRESS' : 'BELUM';
        }
        return { ...t, periodStatus };
    });
}

function parseNumericMetric(val) {
    if (val === null || val === undefined) return NaN;
    const cleaned = String(val).replace(/[^\d.,-]/g, '').replace(',', '.');
    return cleaned ? parseFloat(cleaned) : NaN;
}

function resolveRoutineStatus(metricType, metricValue, metricTarget, explicitStatus, frequency = 'MINGGUAN') {
    if (frequency === 'SESUAI_KEBUTUHAN') {
        if (explicitStatus === 'BELUM' || explicitStatus === 'ON_PROGRESS') return explicitStatus;
        return 'SELESAI';
    }
    const type = metricType || 'JUMLAH';
    const valNum = parseNumericMetric(metricValue);
    const targetNum = parseNumericMetric(metricTarget);

    if (type === 'PERSENTASE') {
        const effectiveTarget = !Number.isNaN(targetNum) && targetNum > 0 ? targetNum : 100;
        if (!Number.isNaN(valNum)) {
            if (valNum >= effectiveTarget) return 'SELESAI';
            if (valNum > 0) return 'ON_PROGRESS';
        }
        return explicitStatus === 'SELESAI' ? 'ON_PROGRESS' : (explicitStatus || 'ON_PROGRESS');
    }

    if (type === 'JUMLAH') {
        if (!Number.isNaN(targetNum) && targetNum > 0 && !Number.isNaN(valNum)) {
            if (valNum >= targetNum) return 'SELESAI';
            if (valNum > 0) return 'ON_PROGRESS';
        }
        return explicitStatus || 'ON_PROGRESS';
    }

    if (type === 'SUDAH_BELUM') {
        if (/^(sudah|selesai|ya|done|ok)$/i.test(String(metricValue || '').trim())) {
            return 'SELESAI';
        }
        return explicitStatus || 'ON_PROGRESS';
    }

    return explicitStatus || 'ON_PROGRESS';
}

function normalizeRoutineTemplateFields(data, existing = null) {
    const title = data.title !== undefined ? String(data.title || '').trim() : existing?.title;
    if (!title) {
        throw Object.assign(new Error('Nama kegiatan template wajib diisi.'), { statusCode: 400 });
    }
    const frequency = data.frequency !== undefined ? (data.frequency || 'MINGGUAN') : (existing?.frequency || 'MINGGUAN');
    const metricType = data.metricType !== undefined ? (data.metricType || 'JUMLAH') : (existing?.metricType || 'JUMLAH');
    const targetDescription = data.targetDescription !== undefined
        ? (String(data.targetDescription || '').trim() || '-')
        : (existing?.targetDescription || '-');
    let metricTarget = data.metricTarget !== undefined
        ? String(data.metricTarget || '').trim()
        : String(existing?.metricTarget || '').trim();
    if (!metricTarget) {
        if (frequency === 'SESUAI_KEBUTUHAN') metricTarget = 'Sesuai Permintaan';
        else if (metricType === 'PERSENTASE') metricTarget = '100%';
        else if (metricType === 'SUDAH_BELUM') metricTarget = 'Sudah';
        else {
            throw Object.assign(new Error('Target ukuran template wajib diisi (mis. 100% atau 20 Warid).'), { statusCode: 400 });
        }
    }
    return { title, targetDescription, frequency, metricType, metricTarget };
}

async function createRoutineTemplate(data, user) {
    const fields = normalizeRoutineTemplateFields(data);
    const kabid = isKabidSarana(user);
    return prisma.saranaRoutineTemplate.create({
        data: {
            ...fields,
            approvalStatus: kabid ? 'APPROVED' : 'PENDING_ACC',
            createdById: user?.id || null,
            createdByName: user?.name || user?.username || null,
            ...(kabid ? {
                approvedById: user?.id || null,
                approvedByName: user?.name || user?.username || null,
                approvedAt: new Date()
            } : {})
        }
    });
}

async function updateRoutineTemplate(id, data, user) {
    const tplId = parseInt(id, 10);
    const existing = await prisma.saranaRoutineTemplate.findUnique({ where: { id: tplId } });
    if (!existing) throw Object.assign(new Error('Template tidak ditemukan.'), { statusCode: 404 });
    const kabid = isKabidSarana(user);
    if (!kabid && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat mengubah template milik Anda sendiri.'), { statusCode: 403 });
    }
    if (!kabid && existing.approvalStatus === 'APPROVED') {
        throw Object.assign(new Error('Template yang sudah di-ACC hanya dapat diubah oleh Kepala Bidang Sarana.'), { statusCode: 403 });
    }

    const fields = normalizeRoutineTemplateFields(data, existing);
    return prisma.saranaRoutineTemplate.update({
        where: { id: tplId },
        data: {
            ...fields,
            ...(!kabid && existing.approvalStatus === 'REJECTED' ? {
                approvalStatus: 'PENDING_ACC',
                rejectionNote: null,
                approvedById: null,
                approvedByName: null,
                approvedAt: null
            } : {})
        }
    });
}

async function reviewRoutineTemplate(id, data, user) {
    if (!isKabidSarana(user)) {
        throw Object.assign(new Error('Hanya Kepala Bidang Sarana yang dapat melakukan ACC atau menolak template.'), { statusCode: 403 });
    }
    const tplId = parseInt(id, 10);
    const existing = await prisma.saranaRoutineTemplate.findUnique({ where: { id: tplId } });
    if (!existing) throw Object.assign(new Error('Template tidak ditemukan.'), { statusCode: 404 });

    const fields = normalizeRoutineTemplateFields(data, existing);
    const decision = data.approvalStatus === 'REJECTED' ? 'REJECTED' : 'APPROVED';
    return prisma.saranaRoutineTemplate.update({
        where: { id: tplId },
        data: {
            ...fields,
            approvalStatus: decision,
            rejectionNote: decision === 'REJECTED'
                ? (String(data.rejectionNote || '').trim() || 'Perlu revisi sesuai arahan Kepala Bidang')
                : null,
            approvedById: user?.id || null,
            approvedByName: user?.name || user?.username || null,
            approvedAt: new Date()
        }
    });
}

async function deleteRoutineTemplate(id, user) {
    const tplId = parseInt(id, 10);
    const existing = await prisma.saranaRoutineTemplate.findUnique({ where: { id: tplId } });
    if (!existing) throw Object.assign(new Error('Template tidak ditemukan.'), { statusCode: 404 });
    const kabid = isKabidSarana(user);
    if (!kabid && (Number(existing.createdById) !== Number(user?.id) || existing.approvalStatus === 'APPROVED')) {
        throw Object.assign(new Error('Template yang sudah di-ACC hanya dapat dihapus oleh Kepala Bidang Sarana.'), { statusCode: 403 });
    }
    await prisma.saranaRoutineTemplate.delete({ where: { id: tplId } });
    return { deleted: true };
}

async function listNonProjectActivities({ periodStart, periodEnd, user }) {
    const range = getWeekRangeWIB();
    const pStart = periodStart || range.periodStart;
    const pEnd = periodEnd || range.periodEnd;
    const kabid = isKabidSarana(user);
    const uid = Number(user?.id);

    const where = {
        periodStart: { lte: pEnd },
        periodEnd: { gte: pStart }
    };
    const routineBaseWhere = {
        OR: [
            where,
            { status: { not: 'SELESAI' }, periodStart: { lte: pEnd } }
        ]
    };
    // Laporan kegiatan rutin hanya tampil untuk masing-masing staff; Kabid dapat memonitor semua staf
    const routineWhere = kabid
        ? routineBaseWhere
        : {
            AND: [
                routineBaseWhere,
                uid > 0 ? { createdById: uid } : { id: -1 }
            ]
        };
    const todayYmd = range.nowWib.format('YYYY-MM-DD');

    const [rawRoutines, incidentals, obstacles, routineTemplates, nextWeekPlans, decisionsNeeded, windowInfo] = await Promise.all([
        prisma.saranaRoutineActivity.findMany({
            where: routineWhere,
            include: { template: { select: { id: true, title: true, metricTarget: true, approvalStatus: true } } },
            orderBy: [{ createdAt: 'desc' }]
        }),
        prisma.saranaIncidentalActivity.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }]
        }),
        prisma.saranaWeeklyObstacle.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }]
        }),
        listRoutineTemplates(user),
        prisma.saranaNextWeekPlan.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }]
        }),
        prisma.saranaDecisionNeeded.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }]
        }),
        getWeeklyReportingWindowInfo()
    ]);

    const routines = rawRoutines.map((r) => ({
        ...r,
        isCarryOver: r.status !== 'SELESAI' && (
            r.periodEnd < pStart ||
            (r.entryDate && r.entryDate < todayYmd)
        )
    }));

    return {
        periodStart: pStart,
        periodEnd: pEnd,
        canViewAll: kabid,
        isNextWeekPlanOpen: windowInfo.isNextWeekPlanOpen,
        isFriday: windowInfo.isFriday,
        isThursday: windowInfo.isThursday,
        isFridayHoliday: windowInfo.isFridayHoliday,
        fridayHolidayReason: windowInfo.fridayHolidayReason,
        routines,
        incidentals,
        obstacles,
        routineTemplates,
        nextWeekPlans,
        decisionsNeeded
    };
}

async function createNextWeekPlan(data, user) {
    const windowInfo = await getWeeklyReportingWindowInfo();
    if (!windowInfo.isNextWeekPlanOpen) {
        const msg = windowInfo.isFridayHoliday
            ? `Penyusunan Rencana Kerja Pekan Depan dibuka pada hari Kamis (karena Jumat libur nasional: ${windowInfo.fridayHolidayReason}) atau hari Jumat.`
            : 'Penyusunan Rencana Kerja Pekan Depan hanya dibuka pada hari Jumat (atau hari Kamis jika Jumat libur nasional).';
        throw Object.assign(new Error(msg), { statusCode: 400 });
    }
    if (!data.activityName || !String(data.activityName).trim()) {
        throw Object.assign(new Error('Nama kegiatan rencana pekan depan wajib diisi.'), { statusCode: 400 });
    }
    if (!data.target || !String(data.target).trim()) {
        throw Object.assign(new Error('Target rencana pekan depan wajib diisi.'), { statusCode: 400 });
    }
    return prisma.saranaNextWeekPlan.create({
        data: {
            category: data.category === 'Proyek' ? 'Proyek' : 'Non Proyek',
            activityName: String(data.activityName).trim(),
            target: String(data.target).trim(),
            estimatedFinish: data.estimatedFinish ? String(data.estimatedFinish).trim() : 'Pekan depan',
            periodStart: data.periodStart || windowInfo.periodStart,
            periodEnd: data.periodEnd || windowInfo.periodEnd,
            createdById: user?.id || null,
            createdByName: user?.name || user?.username || null
        }
    });
}

async function updateNextWeekPlan(id, data, user) {
    const itemId = parseInt(id, 10);
    const existing = await prisma.saranaNextWeekPlan.findUnique({ where: { id: itemId } });
    if (!existing) throw Object.assign(new Error('Rencana pekan depan tidak ditemukan.'), { statusCode: 404 });
    if (!isKabidSarana(user) && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat mengubah rencana yang Anda input sendiri.'), { statusCode: 403 });
    }
    return prisma.saranaNextWeekPlan.update({
        where: { id: itemId },
        data: {
            ...(data.category !== undefined ? { category: data.category === 'Proyek' ? 'Proyek' : 'Non Proyek' } : {}),
            ...(data.activityName !== undefined ? { activityName: String(data.activityName).trim() } : {}),
            ...(data.target !== undefined ? { target: String(data.target).trim() } : {}),
            ...(data.estimatedFinish !== undefined ? { estimatedFinish: String(data.estimatedFinish || '').trim() || 'Pekan depan' } : {})
        }
    });
}

async function deleteNextWeekPlan(id, user) {
    const itemId = parseInt(id, 10);
    const existing = await prisma.saranaNextWeekPlan.findUnique({ where: { id: itemId } });
    if (!existing) throw Object.assign(new Error('Rencana pekan depan tidak ditemukan.'), { statusCode: 404 });
    if (!isKabidSarana(user) && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat menghapus rencana yang Anda input sendiri.'), { statusCode: 403 });
    }
    await prisma.saranaNextWeekPlan.delete({ where: { id: itemId } });
    return { deleted: true };
}

async function createRoutineActivity(data, user) {
    const range = getWeekRangeWIB();
    const templateId = data.templateId ? parseInt(data.templateId, 10) : null;
    if (!templateId || Number.isNaN(templateId)) {
        throw Object.assign(
            new Error('Kegiatan rutin wajib diambil dari Template Kegiatan Rutin yang sudah di-ACC.'),
            { statusCode: 400 }
        );
    }

    const templateRecord = await prisma.saranaRoutineTemplate.findUnique({ where: { id: templateId } });
    if (!templateRecord) {
        throw Object.assign(new Error('Template kegiatan rutin tidak ditemukan.'), { statusCode: 404 });
    }
    if (templateRecord.approvalStatus !== 'APPROVED') {
        throw Object.assign(new Error('Template belum disetujui (ACC) oleh Kepala Bidang Sarana.'), { statusCode: 400 });
    }
    if (templateRecord.createdById && Number(templateRecord.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat mengisi kegiatan rutin menggunakan template milik Anda sendiri.'), { statusCode: 403 });
    }

    const frequency = templateRecord.frequency || 'MINGGUAN';
    const metricType = templateRecord.metricType || 'JUMLAH';
    const metricValue = data.metricValue ? String(data.metricValue).trim() : '';
    const notesText = String(data.notes || '').trim();
    if (!notesText) {
        throw Object.assign(
            new Error('Keterangan / catatan kegiatan rutin wajib diisi.'),
            { statusCode: 400 }
        );
    }
    let metricTarget = templateRecord.metricTarget ? String(templateRecord.metricTarget).trim() : '';
    if (!metricTarget && frequency === 'SESUAI_KEBUTUHAN') metricTarget = 'Sesuai Permintaan';
    else if (!metricTarget && metricType === 'PERSENTASE') metricTarget = '100%';
    else if (!metricTarget && metricType === 'SUDAH_BELUM') metricTarget = 'Sudah';

    const defaultStatus = frequency === 'SESUAI_KEBUTUHAN' ? 'SELESAI' : 'ON_PROGRESS';
    const resolvedStatus = resolveRoutineStatus(metricType, metricValue, metricTarget, data.status || defaultStatus, frequency);
    const entryDate = data.entryDate || range.nowWib.format('YYYY-MM-DD');
    const actorName = user?.name || user?.username || 'Staff';
    const initialLog = {
        entryDate,
        metricValue: metricValue || '-',
        metricTarget: metricTarget || '',
        status: resolvedStatus,
        notes: notesText,
        photoUrl: data.photoUrl || null,
        actorName,
        loggedAt: new Date().toISOString()
    };

    const created = await prisma.saranaRoutineActivity.create({
        data: {
            templateId,
            title: String(templateRecord.title).trim(),
            targetDescription: String(templateRecord.targetDescription || '-').trim(),
            frequency,
            metricType,
            metricValue,
            metricTarget,
            status: resolvedStatus,
            notes: notesText,
            photoUrl: data.photoUrl || null,
            entryDate,
            entryLogs: [initialLog],
            periodStart: data.periodStart || range.periodStart,
            periodEnd: data.periodEnd || range.periodEnd,
            createdById: user?.id || null,
            createdByName: actorName
        }
    });

    await syncActivityToDailyReport({
        user,
        sourceKey: `ROUTINE:${created.id}`,
        pillar: created.status === 'SELESAI' ? 'COMPLETED' : 'IN_PROGRESS',
        title: `[Rutin - ${created.frequency}] ${created.title}${created.metricValue ? ` (${created.metricValue}${created.metricTarget ? ` / ${created.metricTarget}` : ''})` : ''}${created.notes ? ` — Catatan: ${created.notes}` : ''}`,
        progress: created.status === 'SELESAI' ? 100 : 50,
        photoUrl: created.photoUrl,
        targetDateStr: created.entryDate || null
    });

    return created;
}

async function updateRoutineActivity(id, data, user) {
    const itemId = parseInt(id, 10);
    const existing = await prisma.saranaRoutineActivity.findUnique({ where: { id: itemId } });
    if (!existing) throw Object.assign(new Error('Kegiatan rutin tidak ditemukan.'), { statusCode: 404 });
    if (!isKabidSarana(user) && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat mengubah kegiatan yang Anda input sendiri.'), { statusCode: 403 });
    }

    const kabid = isKabidSarana(user);
    const allowDefinitionEdit = !existing.templateId && kabid;
    const nextMetricType = allowDefinitionEdit && data.metricType !== undefined ? data.metricType : existing.metricType;
    const nextMetricValue = data.metricValue !== undefined ? String(data.metricValue || '').trim() : existing.metricValue;
    let nextMetricTarget = allowDefinitionEdit && data.metricTarget !== undefined ? String(data.metricTarget || '').trim() : existing.metricTarget;
    if (!nextMetricTarget && nextMetricType === 'PERSENTASE') nextMetricTarget = '100%';
    const nextFrequency = allowDefinitionEdit && data.frequency !== undefined ? data.frequency : existing.frequency;
    const nextStatus = resolveRoutineStatus(
        nextMetricType,
        nextMetricValue,
        nextMetricTarget,
        data.status !== undefined ? data.status : existing.status,
        nextFrequency
    );
    const todayYmd = getNowWIB().format('YYYY-MM-DD');
    const nextEntryDate = data.entryDate !== undefined ? data.entryDate : todayYmd;
    const incomingNotes = data.notes !== undefined
        ? String(data.notes || '').trim()
        : String(existing.notes || '').trim();
    if (!incomingNotes) {
        throw Object.assign(
            new Error('Keterangan / catatan kegiatan rutin wajib diisi.'),
            { statusCode: 400 }
        );
    }
    const prevLogs = Array.isArray(existing.entryLogs) ? existing.entryLogs : [];
    const newLog = {
        entryDate: nextEntryDate,
        metricValue: nextMetricValue || '-',
        metricTarget: nextMetricTarget || '',
        status: nextStatus,
        notes: incomingNotes,
        photoUrl: data.photoUrl !== undefined ? data.photoUrl : (existing.photoUrl || null),
        actorName: user?.name || user?.username || 'Staff',
        loggedAt: new Date().toISOString()
    };
    const nextLogs = [newLog, ...prevLogs];

    const updated = await prisma.saranaRoutineActivity.update({
        where: { id: itemId },
        data: {
            ...(allowDefinitionEdit && data.title !== undefined ? { title: String(data.title).trim() } : {}),
            ...(allowDefinitionEdit && data.targetDescription !== undefined ? { targetDescription: String(data.targetDescription).trim() } : {}),
            ...(allowDefinitionEdit && data.frequency !== undefined ? { frequency: data.frequency } : {}),
            metricType: nextMetricType,
            metricValue: nextMetricValue,
            metricTarget: nextMetricTarget,
            status: nextStatus,
            entryDate: nextEntryDate,
            entryLogs: nextLogs,
            ...(data.notes !== undefined ? { notes: incomingNotes } : {}),
            ...(data.photoUrl !== undefined ? { photoUrl: data.photoUrl } : {})
        }
    });

    await syncActivityToDailyReport({
        user,
        sourceKey: `ROUTINE:${updated.id}`,
        pillar: updated.status === 'SELESAI' ? 'COMPLETED' : 'IN_PROGRESS',
        title: `[Rutin - ${updated.frequency}] ${updated.title}${updated.metricValue ? ` (${updated.metricValue}${updated.metricTarget ? ` / ${updated.metricTarget}` : ''})` : ''}${updated.notes ? ` — Catatan: ${updated.notes}` : ''}`,
        progress: updated.status === 'SELESAI' ? 100 : 50,
        photoUrl: updated.photoUrl,
        targetDateStr: nextEntryDate
    });

    return updated;
}

async function deleteRoutineActivity(id, user) {
    const itemId = parseInt(id, 10);
    const existing = await prisma.saranaRoutineActivity.findUnique({ where: { id: itemId } });
    if (!existing) throw Object.assign(new Error('Kegiatan rutin tidak ditemukan.'), { statusCode: 404 });
    if (!isKabidSarana(user) && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat menghapus kegiatan yang Anda input sendiri.'), { statusCode: 403 });
    }
    await prisma.saranaRoutineActivity.delete({ where: { id: itemId } });
    return { deleted: true };
}

async function createIncidentalActivity(data, user) {
    const range = getWeekRangeWIB();
    if (!data.summary || !String(data.summary).trim()) {
        throw Object.assign(new Error('Uraian singkat kegiatan insidentil wajib diisi.'), { statusCode: 400 });
    }
    const status = data.status || 'BARU';
    const progressPercent = status === 'SELESAI'
        ? 100
        : status === 'BARU'
            ? 0
            : Math.min(100, Math.max(0, parseInt(data.progressPercent || 0, 10) || 0));

    const created = await prisma.saranaIncidentalActivity.create({
        data: {
            requestSource: data.requestSource || 'KEJADIAN_LAPANGAN',
            summary: String(data.summary).trim(),
            priority: data.priority || 'PENTING',
            status,
            progressPercent,
            notes: data.notes ? String(data.notes).trim() : null,
            photoUrl: data.photoUrl || null,
            periodStart: data.periodStart || range.periodStart,
            periodEnd: data.periodEnd || range.periodEnd,
            createdById: user?.id || null,
            createdByName: user?.name || user?.username || null
        }
    });

    await syncActivityToDailyReport({
        user,
        sourceKey: `INCIDENTAL:${created.id}`,
        pillar: created.status === 'SELESAI'
            ? 'COMPLETED'
            : created.status === 'MENUNGGU_KEPUTUSAN'
                ? 'OBSTACLE'
                : 'IN_PROGRESS',
        title: `[Insidentil - ${SOURCE_LABELS[created.requestSource] || created.requestSource}] ${created.summary}${created.status === 'DIPROSES' ? ` (${created.progressPercent}%)` : ''}${created.notes ? ` — Catatan: ${created.notes}` : ''}`,
        progress: created.progressPercent,
        photoUrl: created.photoUrl
    });

    return created;
}

async function updateIncidentalActivity(id, data, user) {
    const itemId = parseInt(id, 10);
    const existing = await prisma.saranaIncidentalActivity.findUnique({ where: { id: itemId } });
    if (!existing) throw Object.assign(new Error('Kegiatan insidentil tidak ditemukan.'), { statusCode: 404 });
    if (!isKabidSarana(user) && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat mengubah kegiatan yang Anda input sendiri.'), { statusCode: 403 });
    }

    const nextStatus = data.status !== undefined ? data.status : existing.status;
    let nextProgress = data.progressPercent !== undefined
        ? Math.min(100, Math.max(0, parseInt(data.progressPercent, 10) || 0))
        : existing.progressPercent;
    if (nextStatus === 'SELESAI') nextProgress = 100;
    if (nextStatus === 'BARU' && data.progressPercent === undefined) nextProgress = 0;

    const updated = await prisma.saranaIncidentalActivity.update({
        where: { id: itemId },
        data: {
            ...(data.requestSource !== undefined ? { requestSource: data.requestSource } : {}),
            ...(data.summary !== undefined ? { summary: String(data.summary).trim() } : {}),
            ...(data.priority !== undefined ? { priority: data.priority } : {}),
            ...(data.status !== undefined ? { status: nextStatus } : {}),
            progressPercent: nextProgress,
            ...(data.notes !== undefined ? { notes: data.notes ? String(data.notes).trim() : null } : {}),
            ...(data.photoUrl !== undefined ? { photoUrl: data.photoUrl } : {})
        }
    });

    await syncActivityToDailyReport({
        user,
        sourceKey: `INCIDENTAL:${updated.id}`,
        pillar: updated.status === 'SELESAI'
            ? 'COMPLETED'
            : updated.status === 'MENUNGGU_KEPUTUSAN'
                ? 'OBSTACLE'
                : 'IN_PROGRESS',
        title: `[Insidentil - ${SOURCE_LABELS[updated.requestSource] || updated.requestSource}] ${updated.summary}${updated.status === 'DIPROSES' ? ` (${updated.progressPercent}%)` : ''}${updated.notes ? ` — Catatan: ${updated.notes}` : ''}`,
        progress: updated.progressPercent,
        photoUrl: updated.photoUrl
    });

    return updated;
}

async function deleteIncidentalActivity(id, user) {
    const itemId = parseInt(id, 10);
    const existing = await prisma.saranaIncidentalActivity.findUnique({ where: { id: itemId } });
    if (!existing) throw Object.assign(new Error('Kegiatan insidentil tidak ditemukan.'), { statusCode: 404 });
    if (!isKabidSarana(user) && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat menghapus kegiatan yang Anda input sendiri.'), { statusCode: 403 });
    }
    await prisma.saranaIncidentalActivity.delete({ where: { id: itemId } });
    return { deleted: true };
}

async function createObstacle(data, user) {
    const range = getWeekRangeWIB();
    if (!data.obstacle || !String(data.obstacle).trim()) {
        throw Object.assign(new Error('Uraian kendala wajib diisi.'), { statusCode: 400 });
    }
    const created = await prisma.saranaWeeklyObstacle.create({
        data: {
            obstacle: String(data.obstacle).trim(),
            impact: data.impact ? String(data.impact).trim() : '',
            actionTaken: data.actionTaken ? String(data.actionTaken).trim() : '',
            supportNeeded: data.supportNeeded ? String(data.supportNeeded).trim() : '',
            status: data.status || 'OPEN',
            periodStart: data.periodStart || range.periodStart,
            periodEnd: data.periodEnd || range.periodEnd,
            createdById: user?.id || null,
            createdByName: user?.name || user?.username || null
        }
    });

    await syncActivityToDailyReport({
        user,
        sourceKey: `OBSTACLE:${created.id}`,
        pillar: created.status === 'RESOLVED' ? 'COMPLETED' : 'OBSTACLE',
        title: `[Kendala] ${created.obstacle}${created.supportNeeded ? ` (Butuh dukungan: ${created.supportNeeded})` : ''}`,
        progress: created.status === 'RESOLVED' ? 100 : 0
    });

    return created;
}

async function updateObstacle(id, data, user) {
    const obsId = parseInt(id, 10);
    const existing = await prisma.saranaWeeklyObstacle.findUnique({ where: { id: obsId } });
    if (!existing) throw Object.assign(new Error('Kendala tidak ditemukan.'), { statusCode: 404 });
    if (!isKabidSarana(user) && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat mengubah kendala yang Anda input sendiri.'), { statusCode: 403 });
    }
    const updated = await prisma.saranaWeeklyObstacle.update({
        where: { id: obsId },
        data: {
            ...(data.obstacle !== undefined ? { obstacle: String(data.obstacle).trim() } : {}),
            ...(data.impact !== undefined ? { impact: String(data.impact || '').trim() } : {}),
            ...(data.actionTaken !== undefined ? { actionTaken: String(data.actionTaken || '').trim() } : {}),
            ...(data.supportNeeded !== undefined ? { supportNeeded: String(data.supportNeeded || '').trim() } : {}),
            ...(data.status !== undefined ? { status: data.status } : {})
        }
    });

    await syncActivityToDailyReport({
        user,
        sourceKey: `OBSTACLE:${updated.id}`,
        pillar: updated.status === 'RESOLVED' ? 'COMPLETED' : 'OBSTACLE',
        title: `[Kendala] ${updated.obstacle}${updated.supportNeeded ? ` (Butuh dukungan: ${updated.supportNeeded})` : ''}`,
        progress: updated.status === 'RESOLVED' ? 100 : 0
    });

    return updated;
}

async function deleteObstacle(id, user) {
    const obsId = parseInt(id, 10);
    const existing = await prisma.saranaWeeklyObstacle.findUnique({ where: { id: obsId } });
    if (!existing) throw Object.assign(new Error('Kendala tidak ditemukan.'), { statusCode: 404 });
    if (!isKabidSarana(user) && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat menghapus kendala yang Anda input sendiri.'), { statusCode: 403 });
    }
    await prisma.saranaWeeklyObstacle.delete({ where: { id: obsId } });
    return { deleted: true };
}

async function createDecisionNeeded(data, user) {
    const range = getWeekRangeWIB();
    if (!data.decisionTopic || !String(data.decisionTopic).trim()) {
        throw Object.assign(new Error('Hal yang perlu diputuskan wajib diisi.'), { statusCode: 400 });
    }
    return prisma.saranaDecisionNeeded.create({
        data: {
            decisionTopic: String(data.decisionTopic).trim(),
            reason: data.reason ? String(data.reason).trim() : '',
            recommendation: data.recommendation ? String(data.recommendation).trim() : '',
            impactIfUndecided: data.impactIfUndecided ? String(data.impactIfUndecided).trim() : '',
            status: data.status || 'OPEN',
            periodStart: data.periodStart || range.periodStart,
            periodEnd: data.periodEnd || range.periodEnd,
            createdById: user?.id || null,
            createdByName: user?.name || user?.username || null
        }
    });
}

async function updateDecisionNeeded(id, data, user) {
    const decId = parseInt(id, 10);
    const existing = await prisma.saranaDecisionNeeded.findUnique({ where: { id: decId } });
    if (!existing) throw Object.assign(new Error('Data keputusan tidak ditemukan.'), { statusCode: 404 });
    if (!isKabidSarana(user) && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat mengubah data yang Anda input sendiri.'), { statusCode: 403 });
    }
    return prisma.saranaDecisionNeeded.update({
        where: { id: decId },
        data: {
            ...(data.decisionTopic !== undefined ? { decisionTopic: String(data.decisionTopic).trim() } : {}),
            ...(data.reason !== undefined ? { reason: String(data.reason || '').trim() } : {}),
            ...(data.recommendation !== undefined ? { recommendation: String(data.recommendation || '').trim() } : {}),
            ...(data.impactIfUndecided !== undefined ? { impactIfUndecided: String(data.impactIfUndecided || '').trim() } : {}),
            ...(data.status !== undefined ? { status: data.status } : {})
        }
    });
}

async function deleteDecisionNeeded(id, user) {
    const decId = parseInt(id, 10);
    const existing = await prisma.saranaDecisionNeeded.findUnique({ where: { id: decId } });
    if (!existing) throw Object.assign(new Error('Data keputusan tidak ditemukan.'), { statusCode: 404 });
    if (!isKabidSarana(user) && Number(existing.createdById) !== Number(user?.id)) {
        throw Object.assign(new Error('Anda hanya dapat menghapus data yang Anda input sendiri.'), { statusCode: 403 });
    }
    await prisma.saranaDecisionNeeded.delete({ where: { id: decId } });
    return { deleted: true };
}

// ==========================================
// 3. STATUS PEKANAN USER (BANNER JUMAT 10:00)
// ==========================================

async function hasUserSubmittedWeeklyUpdate(userId, periodStart, periodEnd) {
    const [routineCount, incidentalCount, obstacleCount, decisionCount, stepLogCount] = await Promise.all([
        prisma.saranaRoutineActivity.count({
            where: { createdById: userId, periodStart: { lte: periodEnd }, periodEnd: { gte: periodStart } }
        }),
        prisma.saranaIncidentalActivity.count({
            where: { createdById: userId, periodStart: { lte: periodEnd }, periodEnd: { gte: periodStart } }
        }),
        prisma.saranaWeeklyObstacle.count({
            where: { createdById: userId, periodStart: { lte: periodEnd }, periodEnd: { gte: periodStart } }
        }),
        prisma.saranaDecisionNeeded.count({
            where: { createdById: userId, periodStart: { lte: periodEnd }, periodEnd: { gte: periodStart } }
        }),
        prisma.saranaProjectStepLog.count({
            where: { userId, periodStart: { lte: periodEnd }, periodEnd: { gte: periodStart } }
        })
    ]);
    return (routineCount + incidentalCount + obstacleCount + decisionCount + stepLogCount) > 0;
}

async function getMyWeeklyStatus(user) {
    const { periodStart, periodEnd, nowWib } = getWeekRangeWIB();
    const isKabid = isKabidSarana(user);
    const isAdminAsetRole = user?.role === 'ADMIN_ASET';

    const shouldReportWeekly = !isKabid && isAdminAsetRole;
    const hasSubmitted = user?.id
        ? await hasUserSubmittedWeeklyUpdate(user.id, periodStart, periodEnd)
        : true;

    const day = nowWib.day(); // 5 = Friday
    const hour = nowWib.hour();
    const isFriday = day === 5;
    const shouldShowReminderBanner = shouldReportWeekly && !hasSubmitted && isFriday && hour >= 10;
    const isPastDeadline11 = isFriday && hour >= 11;

    return {
        periodStart,
        periodEnd,
        shouldReportWeekly,
        hasSubmitted,
        isFriday,
        shouldShowReminderBanner,
        isPastDeadline11
    };
}

// ==========================================
// 4. LAPORAN PEKANAN KABID (6 TABEL)
// ==========================================

const SOURCE_LABELS = {
    TIKET_UNIT: 'Tiket Unit',
    KEPALA_BIDANG: 'Kepala Bidang',
    PENGURUS: 'Pengurus Yayasan',
    KEJADIAN_LAPANGAN: 'Kejadian Lapangan',
    PERBAIKAN_DARURAT: 'Perbaikan Darurat',
    PERMINTAAN_UNIT: 'Permintaan Unit',
    LAINNYA: 'Lainnya'
};

const FREQ_LABELS = {
    HARIAN: 'Harian',
    MINGGUAN: 'Mingguan',
    SESUAI_KEBUTUHAN: 'Sesuai Kebutuhan',
    BULANAN: 'Bulanan',
    TRIWULAN: 'Triwulan',
    TAHUNAN: 'Tahunan'
};

function formatRoutineDescription(r) {
    const parts = [];
    if (r.targetDescription && r.targetDescription !== '-') parts.push(`Target: ${r.targetDescription}`);
    if (r.metricValue) {
        const targetPart = r.metricTarget ? ` / ${r.metricTarget}` : '';
        parts.push(`Capaian: ${r.metricValue}${targetPart}`);
    }
    if (r.frequency) parts.push(`(${FREQ_LABELS[r.frequency] || r.frequency})`);
    if (r.notes) parts.push(`Catatan: ${r.notes}`);
    return parts.join(' • ') || '-';
}

async function autoDraftWeeklyReport({ periodStart, periodEnd, useAi = false }) {
    const range = getWeekRangeWIB();
    const pStart = periodStart || range.periodStart;
    const pEnd = periodEnd || range.periodEnd;

    const startDt = dayjs.tz(`${pStart} 00:00:00`, WIB_TZ).toDate();
    const endDt = dayjs.tz(`${pEnd} 23:59:59`, WIB_TZ).toDate();

    const [projects, prevReport, routines, incidentals, weeklyObstacles, waridCount, unitOrderCount] = await Promise.all([
        prisma.saranaAnnualProject.findMany({
            where: { status: { not: 'DRAFT' } },
            include: {
                steps: {
                    orderBy: [{ stepOrder: 'asc' }, { id: 'asc' }],
                    include: {
                        subSteps: {
                            orderBy: [{ subStepOrder: 'asc' }, { id: 'asc' }]
                        },
                        logs: {
                            where: { periodStart: { lte: pEnd }, periodEnd: { gte: pStart } },
                            orderBy: { createdAt: 'desc' }
                        }
                    }
                }
            },
            orderBy: { id: 'asc' }
        }),
        prisma.saranaWeeklyReport.findFirst({
            where: { periodEnd: { lt: pStart } },
            orderBy: { periodEnd: 'desc' }
        }),
        prisma.saranaRoutineActivity.findMany({
            where: { periodStart: { lte: pEnd }, periodEnd: { gte: pStart } },
            orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }]
        }),
        prisma.saranaIncidentalActivity.findMany({
            where: { periodStart: { lte: pEnd }, periodEnd: { gte: pStart } },
            orderBy: { createdAt: 'asc' }
        }),
        prisma.saranaWeeklyObstacle.findMany({
            where: { periodStart: { lte: pEnd }, periodEnd: { gte: pStart } },
            orderBy: { createdAt: 'asc' }
        }),
        prisma.uniformSale.count({
            where: {
                type: 'RETAIL',
                status: { in: ['SELESAI', 'COMPLETED'] },
                completedAt: { gte: startDt, lte: endDt }
            }
        }),
        prisma.uniformSale.count({
            where: {
                type: { in: ['SPMB', 'UNIT_ORDER'] },
                status: { in: ['SELESAI', 'COMPLETED'] },
                completedAt: { gte: startDt, lte: endDt }
            }
        })
    ]);

    const prevProjectsArr = Array.isArray(prevReport?.annualProjectsJson) ? prevReport.annualProjectsJson : [];
    const prevByProjectId = new Map();
    const prevByName = new Map();
    for (const pp of prevProjectsArr) {
        if (pp.projectId) prevByProjectId.set(Number(pp.projectId), pp);
        if (pp.projectName) prevByName.set(String(pp.projectName).toLowerCase().trim(), pp);
    }

    // Hanya tarik proyek yang memiliki update/log progress pada periode pekan ini (periodStart..periodEnd)
    const projectsWithWeeklyProgress = projects.filter((proj) =>
        (proj.steps || []).some((st) => Array.isArray(st.logs) && st.logs.length > 0)
    );

    const annualProjectsJson = projectsWithWeeklyProgress.map((proj) => {
        const acc = computeProjectProgress(proj.steps);
        const prev = prevByProjectId.get(proj.id) || prevByName.get(proj.name.toLowerCase().trim());
        const prevActivity = prev?.thisWeekActivity && prev.thisWeekActivity !== '-'
            ? String(prev.thisWeekActivity).trim()
            : '';
        const prevProgress = prev?.thisWeekProgress && prev.thisWeekProgress !== '-'
            ? String(prev.thisWeekProgress).trim()
            : '';
        const lastWeekProgress = prevActivity
            ? prevActivity.replace(/(\(\d+%\));\s+/g, '$1\n')
            : (prevProgress || '-');

        // Kumpulkan progress pekan ini per langkah / sub-langkah (dipisah Enter)
        const stepNotes = [];
        const stepPhotos = [];
        for (const st of proj.steps) {
            if (st.logs && st.logs.length > 0) {
                const seenTargets = new Set();
                const orderedSubIds = (st.subSteps || []).map((sub) => sub.id);
                const subTitleById = new Map((st.subSteps || []).map((sub) => [sub.id, sub.title]));

                for (const subId of orderedSubIds) {
                    const latestSubLog = st.logs.find((lg) => Number(lg.subStepId) === Number(subId));
                    if (latestSubLog) {
                        seenTargets.add(`sub:${subId}`);
                        const label = `${st.title} / ${subTitleById.get(subId)}`;
                        const note = latestSubLog.activityNote ? String(latestSubLog.activityNote).trim() : '';
                        stepNotes.push(
                            note
                                ? `${label} : ${note} (${latestSubLog.progressPercent}%)`
                                : `${label} (${latestSubLog.progressPercent}%)`
                        );
                    }
                }

                for (const lg of st.logs) {
                    const targetKey = lg.subStepId ? `sub:${lg.subStepId}` : `step:${st.id}`;
                    if (seenTargets.has(targetKey)) continue;
                    seenTargets.add(targetKey);
                    const subTitle = lg.subStepId ? subTitleById.get(lg.subStepId) : '';
                    const label = subTitle ? `${st.title} / ${subTitle}` : st.title;
                    const note = lg.activityNote ? String(lg.activityNote).trim() : '';
                    stepNotes.push(
                        note
                            ? `${label} : ${note} (${lg.progressPercent}%)`
                            : `${label} (${lg.progressPercent}%)`
                    );
                }

                for (const lg of st.logs) {
                    const urls = (Array.isArray(lg.photoUrls) && lg.photoUrls.length > 0)
                        ? lg.photoUrls.filter(Boolean)
                        : (lg.photoUrl ? [lg.photoUrl] : []);
                    if (urls.length > 0) {
                        const subTitle = lg.subStepId
                            ? (st.subSteps || []).find((sub) => sub.id === lg.subStepId)?.title
                            : '';
                        for (const pUrl of urls) {
                            stepPhotos.push({
                                title: subTitle ? `${proj.name} — ${st.title} (${subTitle})` : `${proj.name} — ${st.title}`,
                                description: lg.activityNote ? `${lg.progressPercent}% • ${lg.activityNote}` : `Progress ${lg.progressPercent}%`,
                                by: lg.userName || '-',
                                photoUrl: pUrl
                            });
                        }
                    }
                }
            }
        }
        const firstUnfinished = proj.steps.find((s) => (s.progressPercent || 0) < 100);
        const thisWeekProgress = '';
        const thisWeekActivity = stepNotes.length > 0
            ? stepNotes.join('\n')
            : (firstUnfinished?.lastActivityNote || firstUnfinished?.title || '-');

        return {
            projectId: proj.id,
            projectName: proj.name,
            overallProgress: acc,
            target: proj.target,
            lastWeekProgress,
            thisWeekProgress,
            thisWeekActivity,
            photos: stepPhotos,
            status: proj.status === 'SELESAI' || acc >= 100 ? 'Selesai' : 'On Progress'
        };
    });

    // Akumulasi harian untuk kegiatan rutin bertipe HARIAN pada template/nama yang sama
    const routineActivitiesJson = [];
    const dailyGroups = new Map();
    const nonDailyRoutines = [];

    for (const r of routines) {
        if (r.frequency === 'HARIAN' || r.frequency === 'SESUAI_KEBUTUHAN') {
            const gKey = r.templateId
                ? `tpl:${r.templateId}`
                : `${r.createdById || 'anon'}:title:${String(r.title || '').toLowerCase().trim()}`;
            if (!dailyGroups.has(gKey)) dailyGroups.set(gKey, []);
            dailyGroups.get(gKey).push(r);
        } else {
            nonDailyRoutines.push(r);
        }
    }

    for (const groupItems of dailyGroups.values()) {
        const first = groupItems[0];
        const latest = groupItems[groupItems.length - 1];
        let desc = '';

        if (first.metricType === 'JUMLAH') {
            const sumVal = groupItems.reduce((acc, it) => {
                const n = parseFloat(String(it.metricValue || '').replace(/[^\d.-]/g, ''));
                return acc + (Number.isFinite(n) ? n : 0);
            }, 0);
            const dailyBreakdown = groupItems
                .map((it) => {
                    const dayStr = it.entryDate ? dayjs(it.entryDate).locale('id').format('ddd') : '';
                    return `${dayStr ? `${dayStr}: ` : ''}${it.metricValue || 0}`;
                })
                .join(', ');
            const targetPart = first.metricTarget ? ` / Target ${first.metricTarget}` : '';
            const freqTag = FREQ_LABELS[first.frequency] || 'Harian';
            desc = `Total Pekan Ini: ${sumVal}${targetPart} (${dailyBreakdown}) • ${freqTag}`;
        } else if (first.metricType === 'SUDAH_BELUM' || first.metricType === 'SLA_WAKTU') {
            const doneDays = groupItems.filter((it) => it.status === 'SELESAI' || String(it.metricValue || '').toLowerCase().includes('sudah')).length;
            desc = `Terlaksana ${doneDays} dari ${groupItems.length} entri harian (Target: ${first.targetDescription || '-'})`;
        } else {
            desc = formatRoutineDescription(latest);
        }

        const allDone = groupItems.every((it) => it.status === 'SELESAI');
        routineActivitiesJson.push({
            routineId: first.id,
            jobName: first.title,
            description: desc,
            status: allDone ? 'Selesai' : 'On Progress',
            photoUrl: latest.photoUrl || null,
            by: [...new Set(groupItems.map((it) => it.createdByName).filter(Boolean))].join(', ') || '-'
        });
    }

    for (const r of nonDailyRoutines) {
        routineActivitiesJson.push({
            routineId: r.id,
            jobName: r.title,
            description: formatRoutineDescription(r),
            status: r.status === 'SELESAI' ? 'Selesai' : r.status === 'BELUM' ? 'Belum' : 'On Progress',
            photoUrl: r.photoUrl || null,
            by: r.createdByName || '-'
        });
    }

    // Auto-append real system uniform summary if not already manually added
    if (waridCount > 0 && !routineActivitiesJson.some((r) => r.jobName.toLowerCase().includes('warid'))) {
        routineActivitiesJson.push({
            jobName: 'Menyediakan pesanan seragam (Warid)',
            description: `${waridCount} Warid selesai terlayani`,
            by: 'Sistem',
            status: 'Selesai'
        });
    }
    if (unitOrderCount > 0 && !routineActivitiesJson.some((r) => r.jobName.toLowerCase().includes('pesanan unit'))) {
        routineActivitiesJson.push({
            jobName: 'Menyediakan Pesanan Unit',
            description: `${unitOrderCount} Unit terlayani pesanannya`,
            by: 'Sistem',
            status: 'Selesai'
        });
    }

    const incidentalActivitiesJson = incidentals.map((inc) => {
        const categoryLabel = SOURCE_LABELS[inc.requestSource] || inc.requestSource || 'Kejadian Lapangan';
        const baseSummary = inc.notes ? `${inc.summary} (Catatan: ${inc.notes})` : inc.summary;
        return {
            incidentalId: inc.id,
            jobName: categoryLabel,
            description: inc.priority ? `[${inc.priority}] ${baseSummary}` : baseSummary,
            status: inc.status === 'SELESAI'
                ? 'Selesai'
                : inc.status === 'MENUNGGU_KEPUTUSAN'
                    ? 'Menunggu Keputusan'
                    : inc.status === 'DIPROSES'
                        ? `On Progress (${inc.progressPercent || 0}%)`
                        : 'Baru',
            photoUrl: inc.photoUrl || null,
            by: inc.createdByName || '-'
        };
    });

    // Rencana Kerja Pekan Depan:
    // Hanya diambil dari target pekan depan yang dibuat langsung oleh staff terkait (SaranaNextWeekPlan),
    // tidak di-generate otomatis dari daftar Proyek maupun Non Proyek.
    const customNextWeekPlans = await prisma.saranaNextWeekPlan.findMany({
        where: {
            periodStart: { lte: pEnd },
            periodEnd: { gte: pStart }
        },
        orderBy: [{ createdAt: 'asc' }]
    });
    const nextWeekTargetsJson = customNextWeekPlans.map((nwp) => ({
        planId: nwp.id,
        category: nwp.category || 'Non Proyek',
        activityName: nwp.activityName,
        target: nwp.target,
        estimatedFinish: nwp.estimatedFinish || 'Pekan depan',
        createdByName: nwp.createdByName || '-'
    }));

    // Hal yang Perlu Keputusan -> tarik dari SaranaDecisionNeeded + insidentil berstatus MENUNGGU_KEPUTUSAN
    const customDecisions = await prisma.saranaDecisionNeeded.findMany({
        where: { periodStart: { lte: pEnd }, periodEnd: { gte: pStart } },
        orderBy: [{ createdAt: 'asc' }]
    });
    const decisionsNeededJson = customDecisions.map((d) => ({
        decisionId: d.id,
        decisionTopic: d.decisionTopic,
        reason: d.reason || '-',
        recommendation: d.recommendation || '-',
        impactIfUndecided: d.impactIfUndecided || '-'
    }));
    const existingTopics = new Set(decisionsNeededJson.map((d) => String(d.decisionTopic).toLowerCase().trim()));
    for (const inc of incidentals.filter((i) => i.status === 'MENUNGGU_KEPUTUSAN')) {
        if (!existingTopics.has(String(inc.summary).toLowerCase().trim())) {
            decisionsNeededJson.push({
                decisionTopic: inc.summary,
                reason: `Permintaan dari ${SOURCE_LABELS[inc.requestSource] || inc.requestSource} (Prioritas: ${inc.priority})`,
                recommendation: '-',
                impactIfUndecided: '-'
            });
        }
    }

    let obstaclesJson = weeklyObstacles.map((o) => ({
        obstacleId: o.id,
        obstacle: o.obstacle,
        impact: o.impact || '-',
        actionTaken: o.actionTaken || '-',
        supportNeeded: o.supportNeeded || '-'
    }));

    // Optional AI enrichment for recommendations & obstacles
    if (useAi && (decisionsNeededJson.length > 0 || incidentals.length > 0)) {
        try {
            const prompt = `Anda adalah asisten Kepala Bidang Sarana Yayasan Dar El-Iman.
Berdasarkan data pekan ${pStart} s/d ${pEnd}:
- Insidentil Menunggu Keputusan: ${JSON.stringify(decisionsNeededJson)}
- Insidentil Prioritas Mendesak/Penting: ${JSON.stringify(incidentals.filter(i => i.priority !== 'BIASA').map(i => i.summary))}

Berikan JSON valid SAJA (tanpa markdown) dengan struktur:
{
  "decisions": [{ "decisionTopic": "...", "reason": "...", "recommendation": "...", "impactIfUndecided": "..." }],
  "obstacles": [{ "obstacle": "...", "impact": "...", "actionTaken": "...", "supportNeeded": "..." }]
}
Jika tidak ada kendala nyata, isi "obstacles": []. Buat bahasa Indonesia yang formal, singkat, dan praktis.`;
            const aiResp = await aiService.generateContentWithFallback(prompt);
            const rawText = aiResp?.response?.text ? aiResp.response.text() : String(aiResp || '');
            const jsonMatch = rawText.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                const parsed = JSON.parse(jsonMatch[0]);
                if (Array.isArray(parsed.decisions) && parsed.decisions.length > 0 && decisionsNeededJson.length > 0) {
                    parsed.decisions.forEach((d, idx) => {
                        if (decisionsNeededJson[idx]) {
                            decisionsNeededJson[idx].recommendation = d.recommendation || decisionsNeededJson[idx].recommendation;
                            decisionsNeededJson[idx].impactIfUndecided = d.impactIfUndecided || decisionsNeededJson[idx].impactIfUndecided;
                        }
                    });
                }
                if (Array.isArray(parsed.obstacles)) {
                    obstaclesJson = parsed.obstacles;
                }
            }
        } catch (aiErr) {
            console.warn('[WeeklySarana] AI enrichment skipped:', aiErr.message);
        }
    }

    return {
        title: 'LAPORAN PEKANAN BIDANG SARANA',
        periodStart: pStart,
        periodEnd: pEnd,
        status: 'DRAFT',
        annualProjectsJson,
        routineActivitiesJson,
        incidentalActivitiesJson,
        obstaclesJson,
        nextWeekTargetsJson,
        decisionsNeededJson
    };
}

async function listWeeklyReports() {
    return prisma.saranaWeeklyReport.findMany({
        orderBy: [{ periodStart: 'desc' }]
    });
}

async function getWeeklyReportByPeriod(periodStart, periodEnd) {
    const report = await prisma.saranaWeeklyReport.findUnique({
        where: { periodStart_periodEnd: { periodStart, periodEnd } }
    });
    if (!report) return report;

    const annualRows = Array.isArray(report.annualProjectsJson) ? report.annualProjectsJson : [];
    const routineRows = Array.isArray(report.routineActivitiesJson) ? report.routineActivitiesJson : [];
    const incidentalRows = Array.isArray(report.incidentalActivitiesJson) ? report.incidentalActivitiesJson : [];

    const missingProjectIds = annualRows
        .filter((r) => (r.overallProgress === undefined || r.overallProgress === null) && r.projectId)
        .map((r) => parseInt(r.projectId, 10))
        .filter((id) => Number.isFinite(id) && id > 0);
    const missingRoutineIds = routineRows
        .filter((r) => (!r.by || r.by === '-') && r.routineId)
        .map((r) => parseInt(r.routineId, 10))
        .filter((id) => Number.isFinite(id) && id > 0);
    const missingIncidentalIds = incidentalRows
        .filter((r) => (!r.by || r.by === '-') && r.incidentalId)
        .map((r) => parseInt(r.incidentalId, 10))
        .filter((id) => Number.isFinite(id) && id > 0);

    if (missingProjectIds.length === 0 && missingRoutineIds.length === 0 && missingIncidentalIds.length === 0) {
        return report;
    }

    const [liveProjects, liveRoutines, liveIncidentals] = await Promise.all([
        missingProjectIds.length > 0
            ? prisma.saranaAnnualProject.findMany({
                where: { id: { in: [...new Set(missingProjectIds)] } },
                include: { steps: { select: { progressPercent: true, weightPercent: true } } }
            })
            : Promise.resolve([]),
        missingRoutineIds.length > 0
            ? prisma.saranaRoutineActivity.findMany({
                where: { id: { in: [...new Set(missingRoutineIds)] } },
                select: { id: true, createdByName: true }
            })
            : Promise.resolve([]),
        missingIncidentalIds.length > 0
            ? prisma.saranaIncidentalActivity.findMany({
                where: { id: { in: [...new Set(missingIncidentalIds)] } },
                select: { id: true, createdByName: true }
            })
            : Promise.resolve([])
    ]);

    const pctMap = new Map(liveProjects.map((p) => [p.id, computeProjectProgress(p.steps)]));
    const routineByMap = new Map(liveRoutines.map((r) => [r.id, r.createdByName || '-']));
    const incByMap = new Map(liveIncidentals.map((i) => [i.id, i.createdByName || '-']));

    return {
        ...report,
        annualProjectsJson: annualRows.map((r) => {
            if (r.overallProgress !== undefined && r.overallProgress !== null) return r;
            const livePct = r.projectId ? pctMap.get(parseInt(r.projectId, 10)) : undefined;
            return livePct !== undefined ? { ...r, overallProgress: livePct } : r;
        }),
        routineActivitiesJson: routineRows.map((r) => {
            if (r.by && r.by !== '-') return r;
            const byName = r.routineId ? routineByMap.get(parseInt(r.routineId, 10)) : undefined;
            return byName ? { ...r, by: byName } : r;
        }),
        incidentalActivitiesJson: incidentalRows.map((r) => {
            if (r.by && r.by !== '-') return r;
            const byName = r.incidentalId ? incByMap.get(parseInt(r.incidentalId, 10)) : undefined;
            return byName ? { ...r, by: byName } : r;
        })
    };
}

async function saveWeeklyReport(data, user) {
    const range = getWeekRangeWIB();
    const pStart = data.periodStart || range.periodStart;
    const pEnd = data.periodEnd || range.periodEnd;
    const nextStatus = data.status === 'FINAL' ? 'FINAL' : 'DRAFT';

    return prisma.saranaWeeklyReport.upsert({
        where: { periodStart_periodEnd: { periodStart: pStart, periodEnd: pEnd } },
        create: {
            title: data.title || 'LAPORAN PEKANAN BIDANG SARANA',
            periodStart: pStart,
            periodEnd: pEnd,
            status: nextStatus,
            annualProjectsJson: data.annualProjectsJson || [],
            routineActivitiesJson: data.routineActivitiesJson || [],
            incidentalActivitiesJson: data.incidentalActivitiesJson || [],
            obstaclesJson: data.obstaclesJson || [],
            nextWeekTargetsJson: data.nextWeekTargetsJson || [],
            decisionsNeededJson: data.decisionsNeededJson || [],
            createdById: user?.id || null,
            createdByName: user?.name || user?.username || null,
            finalizedAt: nextStatus === 'FINAL' ? new Date() : null
        },
        update: {
            title: data.title || 'LAPORAN PEKANAN BIDANG SARANA',
            status: nextStatus,
            annualProjectsJson: data.annualProjectsJson || [],
            routineActivitiesJson: data.routineActivitiesJson || [],
            incidentalActivitiesJson: data.incidentalActivitiesJson || [],
            obstaclesJson: data.obstaclesJson || [],
            nextWeekTargetsJson: data.nextWeekTargetsJson || [],
            decisionsNeededJson: data.decisionsNeededJson || [],
            finalizedAt: nextStatus === 'FINAL' ? new Date() : null
        }
    });
}

// ==========================================
// 5. PENGINGAT PEKANAN JUMAT 10:00 & 11:05 WIB
// ==========================================

async function getTargetSarprasStaffUsers() {
    const users = await prisma.user.findMany({
        where: { role: 'ADMIN_ASET' },
        select: { id: true, name: true, username: true, role: true, position: true, phone: true }
    });
    return users;
}

async function sendWeeklySaranaReminders() {
    const { periodStart, periodEnd } = getWeekRangeWIB();
    const staffUsers = await getTargetSarprasStaffUsers();
    let sentCount = 0;

    for (const staff of staffUsers) {
        if (!staff.phone) continue;
        const hasSubmitted = await hasUserSubmittedWeeklyUpdate(staff.id, periodStart, periodEnd);
        if (hasSubmitted) continue; // Smart skip: sudah mencicil input pekan ini

        const msg = `*PENGINGAT LAPORAN PEKANAN SARPRAS*\n\n` +
            `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
            `Yth. *${staff.name || staff.username}*\n\n` +
            `Mohon melengkapi *Laporan Pekanan Bidang Sarana* (Tab *Proyek Tahunan* / *Non Proyek: Rutin & Insidentil*) untuk pekan *${periodStart} s/d ${periodEnd}*.\n\n` +
            `⏳ *Batas Pengisian:* Sebelum pukul *11:00 WIB* hari ini.\n\n` +
            `Syukron, Jazakumullahu Khairan.`;

        try {
            await sendMessage(staff.phone, msg);
            sentCount++;
        } catch (err) {
            console.error(`[WeeklySarana] Gagal kirim WA ke ${staff.name}:`, err.message);
        }
    }

    console.log(`[WeeklySarana] Friday 10:00 reminder sent to ${sentCount} staff.`);
    return { sentCount };
}

async function notifyKabidWeeklyRecap() {
    const { periodStart, periodEnd } = getWeekRangeWIB();
    const allUsers = await prisma.user.findMany({
        select: { id: true, name: true, username: true, role: true, position: true, phone: true }
    });

    const kabidUsers = allUsers.filter(
        (u) => (u.position || '').toLowerCase().includes('kepala bidang sarana') && u.phone
    );
    if (kabidUsers.length === 0) return null;

    const staffUsers = allUsers.filter((u) => u.role === 'ADMIN_ASET');
    const submittedNames = [];
    const missingNames = [];

    for (const s of staffUsers) {
        const ok = await hasUserSubmittedWeeklyUpdate(s.id, periodStart, periodEnd);
        if (ok) submittedNames.push(s.name || s.username);
        else missingNames.push(s.name || s.username);
    }

    const msg = `*REKAP PENGISIAN LAPORAN PEKANAN (11:05 WIB)*\n` +
        `Periode: *${periodStart} s/d ${periodEnd}*\n\n` +
        `✅ *Sudah Mengisi (${submittedNames.length}):*\n${submittedNames.length > 0 ? submittedNames.map(n => `• ${n}`).join('\n') : '-'}\n\n` +
        `⚠️ *Belum Mengisi (${missingNames.length}):*\n${missingNames.length > 0 ? missingNames.map(n => `• ${n}`).join('\n') : 'Semua staf sudah mengisi!'}\n\n` +
        `Silakan buka *Kantor AI → Tab Laporan Pekanan* untuk menarik data otomatis & menyusun laporan resmi.`;

    for (const kabid of kabidUsers) {
        try {
            await sendMessage(kabid.phone, msg);
        } catch (err) {
            console.error(`[WeeklySarana] Gagal kirim rekap Kabid ke ${kabid.name}:`, err.message);
        }
    }
    return { submitted: submittedNames.length, missing: missingNames.length };
}

module.exports = {
    isKabidSarana,
    isAdminAset,
    canCreateAnnualProject,
    isSarprasTeam,
    getNowWIB,
    getDevClockStatus,
    setDevClock,
    getWeekRangeWIB,
    listProjects,
    createProject,
    updateProject,
    deleteProject,
    buildAnnualProjectTemplateBuffer,
    parseAnnualProjectsExcelBuffer,
    importAnnualProjectsBatch,
    updateStepProgress,
    updateSubStepProgress,
    updateStepStartDate,
    updateSubStepStartDate,
    listRoutineTemplates,
    createRoutineTemplate,
    updateRoutineTemplate,
    reviewRoutineTemplate,
    deleteRoutineTemplate,
    listNonProjectActivities,
    createRoutineActivity,
    updateRoutineActivity,
    deleteRoutineActivity,
    createIncidentalActivity,
    updateIncidentalActivity,
    deleteIncidentalActivity,
    createObstacle,
    updateObstacle,
    deleteObstacle,
    createDecisionNeeded,
    updateDecisionNeeded,
    deleteDecisionNeeded,
    createNextWeekPlan,
    updateNextWeekPlan,
    deleteNextWeekPlan,
    getMyWeeklyStatus,
    autoDraftWeeklyReport,
    listWeeklyReports,
    getWeeklyReportByPeriod,
    saveWeeklyReport,
    sendWeeklySaranaReminders,
    notifyKabidWeeklyRecap
};
