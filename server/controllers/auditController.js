const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { uploadFile } = require('../services/minioService');

// Get all audit sessions with status counts
exports.getAllSessions = async (req, res) => {
    try {
        const sessions = await prisma.auditSession.findMany({
            include: { 
                creator: { select: { name: true } },
                items: { select: { status: true } },
                _count: { select: { items: true } }
            },
            orderBy: { createdAt: 'desc' }
        });

        // Compute detailed status stats for each session
        const sessionsWithStats = sessions.map(s => {
            const total = s.items.length;
            const found = s.items.filter(i => i.status === 'FOUND').length;
            const missing = s.items.filter(i => i.status === 'MISSING').length;
            const pending = s.items.filter(i => i.status === 'PENDING').length;
            const { items, ...rest } = s;
            return {
                ...rest,
                stats: { total, found, missing, pending }
            };
        });

        res.json(sessionsWithStats);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// Create new audit session
exports.createSession = async (req, res) => {
    const { title, description, roomIds } = req.body;
    try {
        // Fetch all assets in the selected rooms
        const assets = await prisma.asset.findMany({
            where: { roomId: { in: roomIds.map(id => parseInt(id)) } },
            include: { room: true }
        });

        if (assets.length === 0) {
            return res.status(400).json({ error: 'Tidak ada aset ditemukan di ruangan yang dipilih' });
        }

        const session = await prisma.auditSession.create({
            data: {
                title,
                description,
                createdBy: req.user.id,
                items: {
                    create: assets.map(asset => ({
                        assetId: asset.id,
                        originalLocation: asset.room?.name || 'Unknown'
                    }))
                }
            },
            include: { _count: { select: { items: true } } }
        });

        res.status(201).json(session);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// Get session detail with items
exports.getSessionById = async (req, res) => {
    try {
        const session = await prisma.auditSession.findUnique({
            where: { id: parseInt(req.params.id) },
            include: {
                creator: { select: { name: true } },
                items: {
                    include: {
                        asset: { include: { room: true, category: true } },
                        auditor: { select: { name: true } }
                    }
                }
            }
        });
        if (!session) return res.status(404).json({ error: 'Sesi audit tidak ditemukan' });
        res.json(session);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// Dedicated Photo Upload for Audit (handled by handleUpload middleware & MinIO compression)
exports.uploadPhoto = async (req, res) => {
    try {
        if (!req.fileUrl) {
            return res.status(400).json({ error: 'Tidak ada foto yang diunggah' });
        }
        res.json({ url: req.fileUrl });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
};

// Verify/Scan item (supports saving photo to MinIO with Sharp compression)
exports.verifyItem = async (req, res) => {
    const { sessionId, assetCode, status, condition, note, foundLocationId, image } = req.body;
    try {
        // Find the asset first
        const asset = await prisma.asset.findUnique({ where: { code: assetCode } });
        if (!asset) return res.status(404).json({ error: 'Aset tidak ditemukan' });

        // Find the audit item in this session
        const auditItem = await prisma.auditItem.findFirst({
            where: { sessionId: parseInt(sessionId), assetId: asset.id }
        });

        if (!auditItem) {
            return res.status(400).json({ error: 'Aset ini tidak termasuk dalam cakupan audit sesi ini' });
        }

        // Handle Image: If base64 is sent directly, upload it to MinIO with Sharp compression
        let processedImageUrl = image || undefined;
        if (image && typeof image === 'string' && image.startsWith('data:image/')) {
            try {
                const matches = image.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
                if (matches && matches.length === 3) {
                    const mimeType = matches[1];
                    const buffer = Buffer.from(matches[2], 'base64');
                    processedImageUrl = await uploadFile(buffer, `audit-${asset.code}-${Date.now()}.jpg`, mimeType, 'audit');
                }
            } catch (err) {
                console.error('[AUDIT] Base64 upload to MinIO error:', err);
            }
        }

        const updatedItem = await prisma.auditItem.update({
            where: { id: auditItem.id },
            data: {
                status: status || 'FOUND',
                foundCondition: condition,
                foundLocationId: foundLocationId ? parseInt(foundLocationId) : undefined,
                notes: note,
                image: processedImageUrl,
                auditorId: req.user.id,
                verifiedAt: new Date()
            },
            include: { asset: true }
        });

        res.json(updatedItem);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// Bulk Verify Items
exports.bulkVerify = async (req, res) => {
    const { sessionId, itemIds, status, condition } = req.body;
    try {
        await prisma.auditItem.updateMany({
            where: { 
                id: { in: itemIds.map(id => parseInt(id)) },
                sessionId: parseInt(sessionId)
            },
            data: {
                status: status || 'FOUND',
                foundCondition: condition || 'BAIK',
                auditorId: req.user.id,
                verifiedAt: new Date()
            }
        });
        res.json({ message: 'Item berhasil diperbarui secara masal' });
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// Approve item for reconciliation
exports.approveItem = async (req, res) => {
    const { id, approved } = req.body;
    try {
        const item = await prisma.auditItem.update({
            where: { id: parseInt(id) },
            data: { reconcileApproved: approved }
        });
        res.json(item);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// Bulk Approve Reconcile for all FOUND items or selected items
exports.bulkApproveReconcile = async (req, res) => {
    const { sessionId, approved = true, itemIds } = req.body;
    try {
        const whereClause = {
            sessionId: parseInt(sessionId),
            status: 'FOUND'
        };
        if (itemIds && Array.isArray(itemIds) && itemIds.length > 0) {
            whereClause.id = { in: itemIds.map(id => parseInt(id)) };
        }
        const result = await prisma.auditItem.updateMany({
            where: whereClause,
            data: { reconcileApproved: approved }
        });
        res.json({ 
            message: `Berhasil memperbarui persetujuan ${result.count} aset`, 
            count: result.count 
        });
    } catch (e) { 
        res.status(500).json({ error: e.message }); 
    }
};

// Finalize/Reconcile Session
exports.finalizeSession = async (req, res) => {
    const sessionId = parseInt(req.params.id);
    const { autoMarkMissing } = req.body;
    try {
        const session = await prisma.auditSession.findUnique({
            where: { id: sessionId },
            include: { items: true }
        });

        if (!session || session.status !== 'OPEN') {
            return res.status(400).json({ error: 'Sesi audit tidak valid atau sudah ditutup' });
        }

        // If autoMarkMissing is requested, update any remaining PENDING items to MISSING
        if (autoMarkMissing) {
            await prisma.auditItem.updateMany({
                where: { sessionId: sessionId, status: 'PENDING' },
                data: {
                    status: 'MISSING',
                    notes: 'Tidak ditemukan saat finalisasi stock opname',
                    auditorId: req.user.id,
                    verifiedAt: new Date()
                }
            });
        }

        // Re-fetch all items for reconciliation
        const allItems = await prisma.auditItem.findMany({
            where: { sessionId: sessionId }
        });

        // Perform Reconciliation ONLY for Approved FOUND Items
        const approvedItems = allItems.filter(item => item.status === 'FOUND' && item.reconcileApproved);
        
        await prisma.$transaction(async (tx) => {
            for (const item of approvedItems) {
                await tx.asset.update({
                    where: { id: item.assetId },
                    data: {
                        condition: item.foundCondition || undefined,
                        roomId: item.foundLocationId || undefined
                    }
                });
            }

            // Mark session as CLOSED
            await tx.auditSession.update({
                where: { id: sessionId },
                data: { status: 'CLOSED', endDate: new Date() }
            });
        });

        res.json({ 
            message: `Audit difinalisasi. ${approvedItems.length} aset telah disinkronkan ke database utama.`,
            updatedCount: approvedItems.length
        });
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// Delete session
exports.deleteSession = async (req, res) => {
    try {
        await prisma.auditSession.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Sesi audit dihapus' });
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// Add unexpected finding
exports.addUnexpectedItem = async (req, res) => {
    try {
        const { id } = req.params;
        const { itemName, note } = req.body;

        const session = await prisma.auditSession.findUnique({
            where: { id: parseInt(id) }
        });

        if (!session) return res.status(404).json({ error: 'Sesi tidak ditemukan' });

        // Get current unexpected items (parse JSON if needed)
        let currentUnexpected = [];
        if (session.unexpectedItems) {
            try {
                currentUnexpected = typeof session.unexpectedItems === 'string' 
                    ? JSON.parse(session.unexpectedItems) 
                    : session.unexpectedItems;
            } catch (e) {
                currentUnexpected = [];
            }
        }

        // Add new item
        currentUnexpected.push({
            name: itemName,
            note: note || '',
            date: new Date().toISOString()
        });

        // Update session
        const updatedSession = await prisma.auditSession.update({
            where: { id: parseInt(id) },
            data: { unexpectedItems: currentUnexpected }
        });

        res.json(updatedSession);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
};

// =========================================================================
// AUDIT SOP PENGADAAN (BULANAN YDEI)
// =========================================================================

const computeAutoSopFlags = (proc) => {
    const flags = [];
    if (proc.isDirectOrder) {
        flags.push('Pengajuan langsung (Direct Order)');
    }
    const items = proc.items || [];
    const missingComparison = items.some((it) => {
        if (!it.needComparison) return false;
        if (!it.comparisonVendors) return true;
        try {
            const parsed = typeof it.comparisonVendors === 'string'
                ? JSON.parse(it.comparisonVendors)
                : it.comparisonVendors;
            return !Array.isArray(parsed) || parsed.length === 0;
        } catch {
            return true;
        }
    });
    if (missingComparison) {
        flags.push('Item wajib pembanding belum memiliki data pembanding');
    }

    const totalEst = items.reduce((s, it) => s + (Number(it.estPrice) || 0) * (it.qty || 1), 0);
    const totalReal = items.reduce((s, it) => s + (Number(it.finalPrice ?? it.estPrice) || 0) * (it.qty || 1), 0);
    if (totalEst > 0 && totalReal > totalEst * 1.1) {
        flags.push('Realisasi melebihi >10% dari estimasi awal');
    }

    if (proc.status === 'COMPLETED' && !proc.bastFile) {
        flags.push('Status selesai namun file BAST belum terunggah');
    }

    return flags;
};

exports.getProcurementSopAudits = async (req, res) => {
    try {
        const now = new Date();
        const month = req.query.month ? parseInt(req.query.month, 10) : (now.getMonth() + 1);
        const year = req.query.year ? parseInt(req.query.year, 10) : now.getFullYear();
        const filterUnitId = req.query.unitId ? parseInt(req.query.unitId, 10) : null;

        const startOfPeriod = new Date(year, month - 1, 1, 0, 0, 0, 0);
        const endOfPeriod = new Date(year, month, 0, 23, 59, 59, 999);

        const baseWhere = {
            status: { not: 'DRAFT' },
            createdAt: { gte: startOfPeriod, lte: endOfPeriod }
        };

        const allInPeriod = await prisma.procurement.findMany({
            where: baseWhere,
            include: {
                unit: { select: { id: true, name: true, code: true } },
                user: { select: { id: true, name: true, username: true } },
                items: {
                    select: {
                        id: true,
                        name: true,
                        qty: true,
                        unit: true,
                        estPrice: true,
                        finalPrice: true,
                        needComparison: true,
                        comparisonVendors: true,
                        vendorName: true
                    }
                },
                sopAudit: true
            },
            orderBy: { createdAt: 'desc' }
        });

        // Build per-unit breakdown across all units in this period
        const unitMap = new Map();
        for (const p of allInPeriod) {
            const uId = p.unitId;
            if (!unitMap.has(uId)) {
                unitMap.set(uId, {
                    unitId: uId,
                    unitName: p.unit?.name || `Unit #${uId}`,
                    unitCode: p.unit?.code || '',
                    totalProcurements: 0,
                    nonCompliantCount: 0,
                    compliantCount: 0,
                    pendingCount: 0
                });
            }
            const bucket = unitMap.get(uId);
            bucket.totalProcurements += 1;
            const st = p.sopAudit?.status || 'PENDING';
            if (st === 'NON_COMPLIANT') bucket.nonCompliantCount += 1;
            else if (st === 'COMPLIANT') bucket.compliantCount += 1;
            else bucket.pendingCount += 1;
        }

        const unitBreakdown = Array.from(unitMap.values())
            .map((u) => {
                const pct = u.totalProcurements > 0
                    ? (u.nonCompliantCount / u.totalProcurements) * 100
                    : 0;
                return {
                    ...u,
                    nonCompliancePercent: Number(pct.toFixed(1)),
                    isTargetMet: pct < 20
                };
            })
            .sort((a, b) => b.nonCompliancePercent - a.nonCompliancePercent || b.totalProcurements - a.totalProcurements);

        const scopedProcurements = filterUnitId
            ? allInPeriod.filter((p) => p.unitId === filterUnitId)
            : allInPeriod;

        let nonCompliantCount = 0;
        let compliantCount = 0;
        let pendingCount = 0;

        const procurements = scopedProcurements.map((p) => {
            const auditStatus = p.sopAudit?.status || 'PENDING';
            if (auditStatus === 'NON_COMPLIANT') nonCompliantCount += 1;
            else if (auditStatus === 'COMPLIANT') compliantCount += 1;
            else pendingCount += 1;

            const totalEst = (p.items || []).reduce((s, it) => s + (Number(it.estPrice) || 0) * (it.qty || 1), 0);
            const totalReal = (p.items || []).reduce((s, it) => s + (Number(it.finalPrice ?? it.estPrice) || 0) * (it.qty || 1), 0);

            return {
                id: p.id,
                code: p.code,
                title: p.title || (p.items?.[0]?.name ? `Pengadaan ${p.items[0].name}` : p.code),
                type: p.type,
                procurementStatus: p.status,
                isDirectOrder: p.isDirectOrder,
                createdAt: p.createdAt,
                unit: p.unit,
                requesterName: p.user?.name || p.user?.username || '-',
                itemCount: p.items?.length || 0,
                totalEst,
                totalReal,
                hasBast: Boolean(p.bastFile),
                autoFlags: computeAutoSopFlags(p),
                sopAudit: p.sopAudit || {
                    status: 'PENDING',
                    violations: [],
                    notes: '',
                    auditedByName: null,
                    auditedAt: null
                }
            };
        });

        const totalProcurements = procurements.length;
        const nonCompliancePercent = totalProcurements > 0
            ? Number(((nonCompliantCount / totalProcurements) * 100).toFixed(1))
            : 0;

        res.json({
            period: { month, year },
            summary: {
                totalProcurements,
                nonCompliantCount,
                compliantCount,
                pendingCount,
                nonCompliancePercent,
                isTargetMet: nonCompliancePercent < 20
            },
            unitBreakdown,
            procurements
        });
    } catch (e) {
        console.error('Get Procurement SOP Audits Error:', e);
        res.status(500).json({ error: e.message });
    }
};

exports.saveProcurementSopAudit = async (req, res) => {
    try {
        const procurementId = parseInt(req.params.procurementId, 10);
        const { status, violations = [], notes = '' } = req.body;

        if (!['PENDING', 'COMPLIANT', 'NON_COMPLIANT'].includes(status)) {
            return res.status(400).json({ error: 'Status audit SOP tidak valid.' });
        }

        const existingProc = await prisma.procurement.findUnique({ where: { id: procurementId } });
        if (!existingProc) {
            return res.status(404).json({ error: 'Data pengadaan tidak ditemukan.' });
        }

        const cleanViolations = status === 'NON_COMPLIANT' && Array.isArray(violations)
            ? violations.filter((v) => String(v || '').trim())
            : [];

        const auditorName = req.user?.name || req.user?.username || 'Auditor';
        const saved = await prisma.procurementSopAudit.upsert({
            where: { procurementId },
            create: {
                procurementId,
                status,
                violations: cleanViolations,
                notes: status === 'PENDING' ? null : (notes ? String(notes).trim() : null),
                auditedById: status === 'PENDING' ? null : req.user.id,
                auditedByName: status === 'PENDING' ? null : auditorName,
                auditedAt: status === 'PENDING' ? null : new Date()
            },
            update: {
                status,
                violations: cleanViolations,
                notes: status === 'PENDING' ? null : (notes ? String(notes).trim() : null),
                auditedById: status === 'PENDING' ? null : req.user.id,
                auditedByName: status === 'PENDING' ? null : auditorName,
                auditedAt: status === 'PENDING' ? null : new Date()
            }
        });

        res.json(saved);
    } catch (e) {
        console.error('Save Procurement SOP Audit Error:', e);
        res.status(500).json({ error: e.message });
    }
};

exports.bulkMarkProcurementSopAudits = async (req, res) => {
    try {
        const { procurementIds = [], status, violations = [], notes = '' } = req.body;
        if (!Array.isArray(procurementIds) || procurementIds.length === 0) {
            return res.status(400).json({ error: 'Pilih minimal 1 pengadaan.' });
        }
        if (!['PENDING', 'COMPLIANT', 'NON_COMPLIANT'].includes(status)) {
            return res.status(400).json({ error: 'Status audit SOP tidak valid.' });
        }

        const auditorName = req.user?.name || req.user?.username || 'Auditor';
        const now = new Date();
        const cleanViolations = status === 'NON_COMPLIANT' && Array.isArray(violations) ? violations : [];

        const parsedIds = procurementIds.map((id) => parseInt(id, 10)).filter((n) => !isNaN(n));
        await prisma.$transaction(
            parsedIds.map((procurementId) =>
                prisma.procurementSopAudit.upsert({
                    where: { procurementId },
                    create: {
                        procurementId,
                        status,
                        violations: cleanViolations,
                        notes: status === 'PENDING' ? null : (notes || null),
                        auditedById: status === 'PENDING' ? null : req.user.id,
                        auditedByName: status === 'PENDING' ? null : auditorName,
                        auditedAt: status === 'PENDING' ? null : now
                    },
                    update: {
                        status,
                        violations: cleanViolations,
                        notes: status === 'PENDING' ? null : (notes || null),
                        auditedById: status === 'PENDING' ? null : req.user.id,
                        auditedByName: status === 'PENDING' ? null : auditorName,
                        auditedAt: status === 'PENDING' ? null : now
                    }
                })
            )
        );

        res.json({ count: parsedIds.length, message: `${parsedIds.length} pengadaan diperbarui.` });
    } catch (e) {
        console.error('Bulk Mark Procurement SOP Audit Error:', e);
        res.status(500).json({ error: e.message });
    }
};
