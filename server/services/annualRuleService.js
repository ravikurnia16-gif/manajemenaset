const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const SETTING_ID = 1;
const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

async function getAnnualRuleConfig() {
    let settings = await prisma.setting.findUnique({ where: { id: SETTING_ID } });
    if (!settings) {
        settings = await prisma.setting.create({
            data: {
                id: SETTING_ID,
                orgName: 'Manajemen Aset',
                assetCodePrefix: 'AST'
            }
        });
    }
    return {
        annualTrainingTarget: Number(settings.annualTrainingTarget) || 8,
        annualKajianTarget: Number(settings.annualKajianTarget) || 48,
        annualPeriodStartMonth: Number(settings.annualPeriodStartMonth) || 6,
        annualPeriodStartDay: Number(settings.annualPeriodStartDay) || 26,
        annualPeriodEndMonth: Number(settings.annualPeriodEndMonth) || 6,
        annualPeriodEndDay: Number(settings.annualPeriodEndDay) || 25
    };
}

function resolveAnnualPeriodWindow(config, refDate = new Date()) {
    const startMonth = Math.min(12, Math.max(1, Number(config.annualPeriodStartMonth) || 6));
    const startDay = Math.min(31, Math.max(1, Number(config.annualPeriodStartDay) || 26));
    const endMonth = Math.min(12, Math.max(1, Number(config.annualPeriodEndMonth) || 6));
    const endDay = Math.min(31, Math.max(1, Number(config.annualPeriodEndDay) || 25));

    const refYear = refDate.getFullYear();
    const sameYearCycle = (endMonth > startMonth) || (endMonth === startMonth && endDay >= startDay);

    let startDate;
    let endDate;

    if (sameYearCycle) {
        startDate = new Date(refYear, startMonth - 1, startDay, 0, 0, 0, 0);
        endDate = new Date(refYear, endMonth - 1, endDay, 23, 59, 59, 999);
    } else {
        // Cross-year cycle (e.g. 26 Juni Y s/d 25 Juni Y+1)
        const candidateStartThisYear = new Date(refYear, startMonth - 1, startDay, 0, 0, 0, 0);
        if (refDate >= candidateStartThisYear) {
            startDate = candidateStartThisYear;
            endDate = new Date(refYear + 1, endMonth - 1, endDay, 23, 59, 59, 999);
        } else {
            startDate = new Date(refYear - 1, startMonth - 1, startDay, 0, 0, 0, 0);
            endDate = new Date(refYear, endMonth - 1, endDay, 23, 59, 59, 999);
        }
    }

    const fmtDate = (d) => `${d.getDate()} ${MONTH_SHORT_ID[d.getMonth()]} ${d.getFullYear()}`;
    const toYmd = (d) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    };

    return {
        startDate,
        endDate,
        startDateStr: toYmd(startDate),
        endDateStr: toYmd(endDate),
        label: `${fmtDate(startDate)} – ${fmtDate(endDate)}`
    };
}

async function updateAnnualRuleConfig(payload = {}) {
    const annualTrainingTarget = Math.max(1, parseInt(payload.annualTrainingTarget, 10) || 8);
    const annualKajianTarget = Math.max(1, parseInt(payload.annualKajianTarget, 10) || 48);
    const annualPeriodStartMonth = Math.min(12, Math.max(1, parseInt(payload.annualPeriodStartMonth, 10) || 6));
    const annualPeriodStartDay = Math.min(31, Math.max(1, parseInt(payload.annualPeriodStartDay, 10) || 26));
    const annualPeriodEndMonth = Math.min(12, Math.max(1, parseInt(payload.annualPeriodEndMonth, 10) || 6));
    const annualPeriodEndDay = Math.min(31, Math.max(1, parseInt(payload.annualPeriodEndDay, 10) || 25));

    const updated = await prisma.setting.upsert({
        where: { id: SETTING_ID },
        update: {
            annualTrainingTarget,
            annualKajianTarget,
            annualPeriodStartMonth,
            annualPeriodStartDay,
            annualPeriodEndMonth,
            annualPeriodEndDay
        },
        create: {
            id: SETTING_ID,
            orgName: 'Manajemen Aset',
            assetCodePrefix: 'AST',
            annualTrainingTarget,
            annualKajianTarget,
            annualPeriodStartMonth,
            annualPeriodStartDay,
            annualPeriodEndMonth,
            annualPeriodEndDay
        }
    });

    return {
        annualTrainingTarget: updated.annualTrainingTarget,
        annualKajianTarget: updated.annualKajianTarget,
        annualPeriodStartMonth: updated.annualPeriodStartMonth,
        annualPeriodStartDay: updated.annualPeriodStartDay,
        annualPeriodEndMonth: updated.annualPeriodEndMonth,
        annualPeriodEndDay: updated.annualPeriodEndDay
    };
}

async function getRequiredSarprasStaff() {
    return prisma.user.findMany({
        where: {
            OR: [
                { role: 'ADMIN_ASET' },
                { position: { contains: 'Kepala Bidang Sarana' } }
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

function buildStaffProgress(records, dateField, targetPerStaff, periodWindow, currentUserId, filterUserId, isManager, baseStaffList = []) {
    const countsByUser = new Map();
    const userMeta = new Map();

    // Seed all required staff (all ADMIN_ASET & Kepala Bidang Sarana) with 0 so they always show up (0/8 or 0/48)
    for (const u of baseStaffList) {
        if (!u || !u.id) continue;
        countsByUser.set(u.id, 0);
        userMeta.set(u.id, {
            userId: u.id,
            name: u.name || u.username || `User #${u.id}`,
            position: u.position || '-'
        });
    }

    for (const r of records) {
        const d = new Date(r[dateField]);
        if (d < periodWindow.startDate || d > periodWindow.endDate) continue;
        if (!r.userId) continue;

        countsByUser.set(r.userId, (countsByUser.get(r.userId) || 0) + 1);
        if (r.user && !userMeta.has(r.userId)) {
            userMeta.set(r.userId, {
                userId: r.userId,
                name: r.user.name || r.user.username || `User #${r.userId}`,
                position: r.user.position || '-'
            });
        }
    }

    const focusUserId = (isManager && filterUserId && filterUserId !== 'ALL')
        ? parseInt(filterUserId, 10)
        : currentUserId;
    const myCount = countsByUser.get(focusUserId) || 0;
    const myPercent = targetPerStaff > 0 ? Math.min(100, Math.round((myCount / targetPerStaff) * 100)) : 100;

    const staffProgress = Array.from(countsByUser.entries())
        .map(([uid, count]) => {
            const meta = userMeta.get(uid) || { userId: uid, name: `Staff #${uid}`, position: '-' };
            const percent = targetPerStaff > 0 ? Math.min(100, Math.round((count / targetPerStaff) * 100)) : 100;
            return {
                ...meta,
                count,
                target: targetPerStaff,
                percent,
                achieved: count >= targetPerStaff
            };
        })
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'id'));

    const totalStaff = staffProgress.length;
    const overallCount = staffProgress.reduce((sum, s) => sum + s.count, 0);
    const overallCappedCount = staffProgress.reduce((sum, s) => sum + Math.min(s.count, targetPerStaff), 0);
    const overallTarget = totalStaff * targetPerStaff;
    const overallPercent = overallTarget > 0 ? Math.round((overallCappedCount / overallTarget) * 100) : 0;
    const achievedStaffCount = staffProgress.filter((s) => s.achieved).length;

    return {
        targetPerStaff,
        period: {
            startDate: periodWindow.startDateStr,
            endDate: periodWindow.endDateStr,
            label: periodWindow.label
        },
        focusUserId,
        focusCount: myCount,
        focusPercent: myPercent,
        focusAchieved: myCount >= targetPerStaff,
        overall: {
            totalStaff,
            achievedStaffCount,
            overallCount,
            overallCappedCount,
            overallTarget,
            overallPercent
        },
        staffProgress
    };
}

module.exports = {
    getAnnualRuleConfig,
    resolveAnnualPeriodWindow,
    updateAnnualRuleConfig,
    getRequiredSarprasStaff,
    buildStaffProgress
};
