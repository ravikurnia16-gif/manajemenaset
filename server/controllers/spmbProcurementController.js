const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

function toUtcDayMs(dateVal) {
    if (!dateVal) return null;
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return null;
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

function evaluateTimeliness(item) {
    if (item.status === 'DIBATALKAN') {
        return {
            timeliness: 'CANCELLED',
            label: 'Dibatalkan',
            diffDays: 0
        };
    }

    const targetMs = toUtcDayMs(item.targetDate);
    const todayMs = toUtcDayMs(new Date());

    if (item.status === 'SELESAI') {
        const actualMs = toUtcDayMs(item.actualDate || item.updatedAt);
        if (targetMs !== null && actualMs !== null) {
            const diffDays = Math.round((actualMs - targetMs) / 86400000);
            if (diffDays <= 0) {
                return {
                    timeliness: 'ON_TIME',
                    label: diffDays === 0 ? 'Tepat Waktu' : `Lebih Cepat ${Math.abs(diffDays)} hr`,
                    diffDays
                };
            }
            return {
                timeliness: 'LATE',
                label: `Terlambat +${diffDays} hr`,
                diffDays
            };
        }
        return { timeliness: 'ON_TIME', label: 'Selesai', diffDays: 0 };
    }

    if (targetMs !== null && todayMs !== null) {
        const diffDays = Math.round((todayMs - targetMs) / 86400000);
        if (diffDays > 0) {
            return {
                timeliness: 'OVERDUE',
                label: `Lewat Target +${diffDays} hr`,
                diffDays
            };
        }
        return {
            timeliness: 'IN_PROGRESS',
            label: diffDays === 0 ? 'Jatuh Tempo Hari Ini' : `Sisa ${Math.abs(diffDays)} hr`,
            diffDays
        };
    }

    return { timeliness: 'IN_PROGRESS', label: 'Berjalan', diffDays: 0 };
}

exports.list = async (req, res) => {
    try {
        const { academicYear, category, timeliness, search } = req.query;

        const where = {};
        if (academicYear && academicYear !== 'ALL') {
            where.academicYear = String(academicYear).trim();
        }
        if (category && category !== 'ALL') {
            where.category = String(category).trim();
        }
        if (search && String(search).trim()) {
            const q = String(search).trim();
            where.OR = [
                { itemName: { contains: q } },
                { unitName: { contains: q } },
                { vendorName: { contains: q } },
                { picName: { contains: q } }
            ];
        }

        const [rows, allYearsRows] = await Promise.all([
            prisma.spmbProcurement.findMany({
                where,
                orderBy: [{ targetDate: 'asc' }, { id: 'desc' }]
            }),
            prisma.spmbProcurement.findMany({
                select: { academicYear: true },
                distinct: ['academicYear'],
                orderBy: { academicYear: 'desc' }
            })
        ]);

        const enrichedAll = rows.map((row) => ({
            ...row,
            ...evaluateTimeliness(row)
        }));

        // KPI computed across active (non-cancelled) records in the filtered year/category/search
        const activeItems = enrichedAll.filter((it) => it.timeliness !== 'CANCELLED');
        const completedItems = activeItems.filter((it) => it.status === 'SELESAI');
        const onTimeCount = activeItems.filter((it) => it.timeliness === 'ON_TIME').length;
        const lateCount = activeItems.filter((it) => it.timeliness === 'LATE').length;
        const overdueCount = activeItems.filter((it) => it.timeliness === 'OVERDUE').length;
        const inProgressCount = activeItems.filter((it) => it.timeliness === 'IN_PROGRESS').length;

        const totalActive = activeItems.length;
        const onTimePercent = totalActive > 0
            ? Number(((onTimeCount / totalActive) * 100).toFixed(1))
            : 0;
        const completedOnTimePercent = completedItems.length > 0
            ? Number(((onTimeCount / completedItems.length) * 100).toFixed(1))
            : 0;

        const items = timeliness && timeliness !== 'ALL'
            ? enrichedAll.filter((it) => it.timeliness === timeliness)
            : enrichedAll;

        const yearsSet = new Set(allYearsRows.map((r) => r.academicYear).filter(Boolean));
        const curYear = new Date().getFullYear();
        yearsSet.add(`${curYear}/${curYear + 1}`);
        yearsSet.add(`${curYear - 1}/${curYear}`);

        res.json({
            items,
            academicYears: Array.from(yearsSet).sort().reverse(),
            kpi: {
                totalAll: enrichedAll.length,
                totalActive,
                completedCount: completedItems.length,
                onTimeCount,
                lateCount,
                overdueCount,
                inProgressCount,
                onTimePercent,
                completedOnTimePercent
            }
        });
    } catch (error) {
        console.error('[SpmbProcurement] list error:', error);
        res.status(500).json({ error: error.message });
    }
};

function defaultTargetDateForAcademicYear(academicYear) {
    const parts = String(academicYear || '').split('/');
    const endYear = parseInt(parts[1], 10) || (parseInt(parts[0], 10) ? parseInt(parts[0], 10) + 1 : new Date().getFullYear() + 1);
    return new Date(endYear, 5, 25); // 25 Juni
}

exports.create = async (req, res) => {
    try {
        const {
            academicYear,
            unitName,
            category,
            itemName,
            vendorName,
            quantity,
            unitLabel,
            budgetAmount,
            orderDate,
            targetDate,
            actualDate,
            progressPercent,
            status,
            picName,
            notes
        } = req.body;

        if (!itemName || !String(itemName).trim()) {
            return res.status(400).json({ error: 'Nama pengadaan SPMB wajib diisi.' });
        }

        const cleanAcYear = String(academicYear || `${new Date().getFullYear()}/${new Date().getFullYear() + 1}`).trim();
        const parsedPct = Math.min(100, Math.max(0, parseInt(progressPercent, 10) || 0));
        const effectiveStatus = status === 'DIBATALKAN'
            ? 'DIBATALKAN'
            : ((actualDate || parsedPct >= 100 || status === 'SELESAI') ? 'SELESAI' : (status || 'PROSES'));
        const finalPct = effectiveStatus === 'SELESAI' ? 100 : parsedPct;

        const created = await prisma.spmbProcurement.create({
            data: {
                academicYear: cleanAcYear,
                unitName: String(unitName || 'Semua Unit Pendidikan').trim(),
                category: String(category || 'SPMB').trim(),
                itemName: String(itemName).trim(),
                vendorName: vendorName ? String(vendorName).trim() : null,
                quantity: Math.max(1, parseInt(quantity, 10) || 1),
                unitLabel: String(unitLabel || 'paket').trim(),
                budgetAmount: parseFloat(budgetAmount) || 0,
                orderDate: orderDate ? new Date(orderDate) : null,
                targetDate: targetDate ? new Date(targetDate) : defaultTargetDateForAcademicYear(cleanAcYear),
                actualDate: effectiveStatus === 'SELESAI'
                    ? (actualDate ? new Date(actualDate) : new Date())
                    : (actualDate ? new Date(actualDate) : null),
                progressPercent: finalPct,
                status: effectiveStatus,
                picName: picName ? String(picName).trim() : null,
                notes: notes ? String(notes).trim() : null,
                createdById: req.user?.id || null,
                createdByName: req.user?.name || req.user?.username || null
            }
        });

        res.status(201).json({ ...created, ...evaluateTimeliness(created) });
    } catch (error) {
        console.error('[SpmbProcurement] create error:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.update = async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const existing = await prisma.spmbProcurement.findUnique({ where: { id } });
        if (!existing) return res.status(404).json({ error: 'Data pengadaan SPMB tidak ditemukan.' });

        const {
            academicYear,
            unitName,
            category,
            itemName,
            vendorName,
            quantity,
            unitLabel,
            budgetAmount,
            orderDate,
            targetDate,
            actualDate,
            progressPercent,
            status,
            picName,
            notes
        } = req.body;

        const parsedPct = progressPercent !== undefined
            ? Math.min(100, Math.max(0, parseInt(progressPercent, 10) || 0))
            : existing.progressPercent;

        let nextStatus = status || existing.status;
        if (nextStatus !== 'DIBATALKAN') {
            if (actualDate || parsedPct >= 100 || nextStatus === 'SELESAI') {
                nextStatus = 'SELESAI';
            } else if (existing.status === 'SELESAI' && actualDate === '' && parsedPct < 100) {
                nextStatus = 'PROSES';
            }
        }
        const finalPct = nextStatus === 'SELESAI' ? 100 : parsedPct;

        const nextActual = actualDate !== undefined
            ? (actualDate ? new Date(actualDate) : null)
            : (nextStatus === 'SELESAI' && !existing.actualDate ? new Date() : existing.actualDate);

        const updated = await prisma.spmbProcurement.update({
            where: { id },
            data: {
                ...(academicYear !== undefined ? { academicYear: String(academicYear).trim() } : {}),
                ...(unitName !== undefined ? { unitName: String(unitName).trim() } : {}),
                ...(category !== undefined ? { category: String(category).trim() } : {}),
                ...(itemName !== undefined ? { itemName: String(itemName).trim() } : {}),
                ...(vendorName !== undefined ? { vendorName: vendorName ? String(vendorName).trim() : null } : {}),
                ...(quantity !== undefined ? { quantity: Math.max(1, parseInt(quantity, 10) || 1) } : {}),
                ...(unitLabel !== undefined ? { unitLabel: String(unitLabel || 'paket').trim() } : {}),
                ...(budgetAmount !== undefined ? { budgetAmount: parseFloat(budgetAmount) || 0 } : {}),
                ...(orderDate !== undefined ? { orderDate: orderDate ? new Date(orderDate) : null } : {}),
                ...(targetDate !== undefined ? { targetDate: new Date(targetDate) } : {}),
                actualDate: nextActual,
                progressPercent: finalPct,
                status: nextStatus,
                ...(picName !== undefined ? { picName: picName ? String(picName).trim() : null } : {}),
                ...(notes !== undefined ? { notes: notes ? String(notes).trim() : null } : {})
            }
        });

        res.json({ ...updated, ...evaluateTimeliness(updated) });
    } catch (error) {
        console.error('[SpmbProcurement] update error:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.markComplete = async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const existing = await prisma.spmbProcurement.findUnique({ where: { id } });
        if (!existing) return res.status(404).json({ error: 'Data pengadaan SPMB tidak ditemukan.' });

        const actualDate = req.body?.actualDate ? new Date(req.body.actualDate) : new Date();
        const updated = await prisma.spmbProcurement.update({
            where: { id },
            data: {
                status: 'SELESAI',
                progressPercent: 100,
                actualDate
            }
        });

        res.json({ ...updated, ...evaluateTimeliness(updated) });
    } catch (error) {
        console.error('[SpmbProcurement] markComplete error:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.remove = async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        await prisma.spmbProcurement.delete({ where: { id } });
        res.json({ deleted: true });
    } catch (error) {
        console.error('[SpmbProcurement] remove error:', error);
        res.status(500).json({ error: error.message });
    }
};
