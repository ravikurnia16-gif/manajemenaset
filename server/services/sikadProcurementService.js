const { PrismaClient } = require('@prisma/client');
const { sendMessage } = require('./whatsappService');
const { notifyUsersAndSarprasGroup } = require('../utils/sarprasGroupNotification');

const prisma = new PrismaClient();

const VALID_STATUSES = [
    'MASUK_DARI_SIKAD',
    'PENCARIAN_VENDOR',
    'MENUNGGU_ACC_NOTA_SIKAD',
    'SIAP_FINALISASI_ASET',
    'SELESAI_TERCATAT',
    'DIBATALKAN'
];

function isLocalSimAllowed() {
    if (process.env.NODE_ENV === 'production') return false;
    const dbUrl = (process.env.DATABASE_URL || '').toLowerCase();
    return (
        dbUrl.includes('127.0.0.1') ||
        dbUrl.includes('localhost') ||
        process.env.ENABLE_SIKAD_SIM === 'true'
    );
}

function isSarprasAuthorized(user) {
    if (!user) return false;
    const role = user.role || '';
    const pos = (user.position || '').toLowerCase();
    return (
        ['SUPER_ADMIN', 'KABID_SARPRAS', 'ADMIN_ASET', 'BIDANG_IT'].includes(role) ||
        pos.includes('kepala bidang sarana') ||
        pos.includes('kabid sarpras') ||
        pos.includes('admin aset') ||
        pos.includes('manajemen aset') ||
        pos.includes('sarpras')
    );
}

async function resolveRequesterByNiy(niy, fallbackName = null, fallbackUnitName = null, fallbackUnitCode = null) {
    const cleanNiy = String(niy || '').trim();
    let matchedUser = null;
    if (cleanNiy) {
        matchedUser = await prisma.user.findFirst({
            where: {
                OR: [
                    { nip: cleanNiy },
                    { username: cleanNiy }
                ]
            },
            include: { unit: true }
        });
    }

    let matchedUnit = matchedUser?.unit || null;
    if (!matchedUnit && (fallbackUnitCode || fallbackUnitName)) {
        const orConds = [];
        if (fallbackUnitCode) orConds.push({ code: String(fallbackUnitCode).trim() });
        if (fallbackUnitName) orConds.push({ name: { contains: String(fallbackUnitName).trim() } });
        if (orConds.length > 0) {
            matchedUnit = await prisma.unit.findFirst({ where: { OR: orConds } });
        }
    }

    return {
        requesterUserId: matchedUser?.id || null,
        requesterName: matchedUser?.name || fallbackName || matchedUser?.username || cleanNiy,
        requesterPhone: matchedUser?.phone || null,
        unitId: matchedUnit?.id || matchedUser?.unitId || null,
        unitName: matchedUnit?.name || fallbackUnitName || null
    };
}

async function notifySarprasTeam(message) {
    try {
        const targets = await prisma.user.findMany({
            where: {
                phone: { not: null },
                OR: [
                    { role: 'KABID_SARPRAS' },
                    { role: 'ADMIN_ASET' },
                    { position: { contains: 'Kepala Bidang Sarana' } },
                    { position: { contains: 'Manajemen Aset' } }
                ]
            },
            select: { phone: true }
        });
        const uniquePhones = [...new Set(targets.map((t) => t.phone).filter(Boolean))].slice(0, 5);
        await notifyUsersAndSarprasGroup(uniquePhones, message);
    } catch (err) {
        console.warn('[SikadProcurement] WA notify sarpras skipped:', err.message);
    }
}

async function receiveIncomingFromSikad(payload = {}) {
    const {
        sikadId,
        sikadCode,
        requesterNiy,
        requesterName,
        unitName,
        unitCode,
        title,
        type = 'ASSET',
        notes,
        approvedBy,
        approvedAt,
        items = []
    } = payload;

    if (!sikadId || !String(sikadId).trim()) {
        throw Object.assign(new Error('Field sikadId wajib diisi.'), { statusCode: 400 });
    }
    if (!requesterNiy || !String(requesterNiy).trim()) {
        throw Object.assign(new Error('Field requesterNiy (NIY pemohon) wajib diisi.'), { statusCode: 400 });
    }
    if (!Array.isArray(items) || items.length === 0) {
        throw Object.assign(new Error('Daftar barang (items) tidak boleh kosong.'), { statusCode: 400 });
    }

    const cleanSikadId = String(sikadId).trim();
    const existing = await prisma.sikadProcurement.findUnique({
        where: { sikadId: cleanSikadId },
        include: { items: true, logs: { orderBy: { createdAt: 'desc' } } }
    });
    if (existing) {
        return { duplicated: true, procurement: existing };
    }

    const resolved = await resolveRequesterByNiy(requesterNiy, requesterName, unitName, unitCode);
    const effectiveTitle = (title && String(title).trim()) || items[0]?.name || `Pengadaan SIKAD ${cleanSikadId}`;

    const created = await prisma.sikadProcurement.create({
        data: {
            sikadId: cleanSikadId,
            sikadCode: sikadCode ? String(sikadCode).trim() : cleanSikadId,
            title: effectiveTitle,
            type: type === 'NON_ASSET' ? 'NON_ASSET' : 'ASSET',
            status: 'MASUK_DARI_SIKAD',
            requesterNiy: String(requesterNiy).trim(),
            requesterUserId: resolved.requesterUserId,
            requesterName: resolved.requesterName,
            requesterPhone: resolved.requesterPhone,
            unitId: resolved.unitId,
            unitName: resolved.unitName,
            notes: notes ? String(notes).trim() : null,
            sikadApprovedBy: approvedBy ? String(approvedBy).trim() : 'SIKAD Keuangan',
            sikadApprovedAt: approvedAt ? new Date(approvedAt) : new Date(),
            rawPayload: payload,
            items: {
                create: items
                    .filter((it) => it && String(it.name || '').trim())
                    .map((it, idx) => ({
                        sikadItemId: it.sikadItemId ? String(it.sikadItemId) : `ITEM-${idx + 1}`,
                        name: String(it.name).trim(),
                        spec: it.spec ? String(it.spec).trim() : null,
                        qty: Math.max(1, parseInt(it.qty, 10) || 1),
                        unit: it.unit ? String(it.unit).trim() : 'unit',
                        estPrice: parseFloat(it.estPrice ?? it.price ?? 0) || 0,
                        fundingSource: it.fundingSource ? String(it.fundingSource).trim() : 'Yayasan',
                        notes: it.notes ? String(it.notes).trim() : null
                    }))
            },
            logs: {
                create: {
                    stage: 'MASUK_DARI_SIKAD',
                    actorName: approvedBy ? String(approvedBy).trim() : 'SIKAD Keuangan',
                    source: 'SIKAD',
                    message: `Pengajuan di-ACC di SIKAD dan diteruskan ke Bidang Sarana (NIY Pemohon: ${String(requesterNiy).trim()} — ${resolved.requesterName || '-'}).`
                }
            }
        },
        include: {
            items: true,
            logs: { orderBy: { createdAt: 'desc' } }
        }
    });

    const totalEst = created.items.reduce((sum, it) => sum + (it.estPrice * it.qty), 0);
    notifySarprasTeam(
        `📥 *PENGADAAN BARU DARI SIKAD*\n` +
        `Kode: *${created.sikadId}*\n` +
        `Judul: ${created.title}\n` +
        `Pemohon: ${created.requesterName} (NIY: ${created.requesterNiy})\n` +
        `Unit: ${created.unitName || '-'}\n` +
        `Item: ${created.items.length} jenis (Est. Rp ${totalEst.toLocaleString('id-ID')})\n\n` +
        `_Silakan proses pencarian vendor di menu Manajemen Aset → Pengadaan (SIKAD)._`
    );

    return { duplicated: false, procurement: created };
}

async function listSikadProcurements({ status, search } = {}) {
    const where = {};
    if (status && status !== 'ALL' && VALID_STATUSES.includes(status)) {
        where.status = status;
    }
    if (search && String(search).trim()) {
        const q = String(search).trim();
        where.OR = [
            { sikadId: { contains: q } },
            { title: { contains: q } },
            { requesterNiy: { contains: q } },
            { requesterName: { contains: q } },
            { unitName: { contains: q } }
        ];
    }

    const [procurements, grouped] = await Promise.all([
        prisma.sikadProcurement.findMany({
            where,
            include: {
                items: { orderBy: { id: 'asc' } },
                logs: { orderBy: { createdAt: 'desc' }, take: 5 }
            },
            orderBy: { updatedAt: 'desc' }
        }),
        prisma.sikadProcurement.groupBy({
            by: ['status'],
            _count: { _all: true }
        })
    ]);

    const counts = { ALL: 0 };
    for (const s of VALID_STATUSES) counts[s] = 0;
    for (const g of grouped) {
        counts[g.status] = g._count._all;
        counts.ALL += g._count._all;
    }

    return {
        procurements,
        counts,
        localSimAllowed: isLocalSimAllowed()
    };
}

async function getSikadProcurementById(idOrSikadId) {
    const numericId = /^\d+$/.test(String(idOrSikadId)) ? parseInt(idOrSikadId, 10) : null;
    const found = await prisma.sikadProcurement.findFirst({
        where: numericId ? { OR: [{ id: numericId }, { sikadId: String(idOrSikadId) }] } : { sikadId: String(idOrSikadId) },
        include: {
            items: { orderBy: { id: 'asc' } },
            logs: { orderBy: { createdAt: 'desc' } }
        }
    });
    if (!found) {
        throw Object.assign(new Error('Data pengadaan SIKAD tidak ditemukan.'), { statusCode: 404 });
    }
    return found;
}

async function updateVendorSearch(id, data = {}, user) {
    const procId = parseInt(id, 10);
    const existing = await prisma.sikadProcurement.findUnique({
        where: { id: procId },
        include: { items: true }
    });
    if (!existing) throw Object.assign(new Error('Pengadaan SIKAD tidak ditemukan.'), { statusCode: 404 });
    if (!['MASUK_DARI_SIKAD', 'PENCARIAN_VENDOR'].includes(existing.status)) {
        throw Object.assign(new Error('Pencarian vendor hanya dapat diubah sebelum status Sudah Dibeli.'), { statusCode: 400 });
    }

    const incomingItems = Array.isArray(data.items) ? data.items : [];
    const actorName = user?.name || user?.username || 'Staff Sarpras';

    const updated = await prisma.$transaction(async (tx) => {
        for (const it of incomingItems) {
            if (!it?.id) continue;
            await tx.sikadProcurementItem.update({
                where: { id: parseInt(it.id, 10) },
                data: {
                    ...(it.comparisonVendors !== undefined ? { comparisonVendors: it.comparisonVendors } : {}),
                    ...(it.vendorId !== undefined ? { vendorId: it.vendorId ? parseInt(it.vendorId, 10) : null } : {}),
                    ...(it.vendorName !== undefined ? { vendorName: it.vendorName ? String(it.vendorName).trim() : null } : {}),
                    ...(it.brand !== undefined ? { brand: it.brand ? String(it.brand).trim() : null } : {}),
                    ...(it.finalPrice !== undefined ? { finalPrice: it.finalPrice !== '' && it.finalPrice !== null ? parseFloat(it.finalPrice) : null } : {})
                }
            });
        }

        await tx.sikadProcurementLog.create({
            data: {
                procurementId: procId,
                stage: 'PENCARIAN_VENDOR',
                actorName,
                source: 'SIMAS',
                message: data.logNote
                    ? String(data.logNote).trim()
                    : 'Bidang Sarana memperbarui data pencarian & pemilihan vendor.'
            }
        });

        return tx.sikadProcurement.update({
            where: { id: procId },
            data: { status: 'PENCARIAN_VENDOR' },
            include: { items: { orderBy: { id: 'asc' } }, logs: { orderBy: { createdAt: 'desc' } } }
        });
    });

    return updated;
}

async function markAsPurchased(id, data = {}, user) {
    const procId = parseInt(id, 10);
    const existing = await prisma.sikadProcurement.findUnique({
        where: { id: procId },
        include: { items: true }
    });
    if (!existing) throw Object.assign(new Error('Pengadaan SIKAD tidak ditemukan.'), { statusCode: 404 });
    if (!['MASUK_DARI_SIKAD', 'PENCARIAN_VENDOR'].includes(existing.status)) {
        throw Object.assign(new Error('Pengadaan tidak berada pada tahap pencarian vendor / pembelian.'), { statusCode: 400 });
    }

    const incomingItems = Array.isArray(data.items) ? data.items : [];
    const actorName = user?.name || user?.username || 'Staff Sarpras';

    const updated = await prisma.$transaction(async (tx) => {
        for (const it of incomingItems) {
            if (!it?.id) continue;
            await tx.sikadProcurementItem.update({
                where: { id: parseInt(it.id, 10) },
                data: {
                    ...(it.vendorId !== undefined ? { vendorId: it.vendorId ? parseInt(it.vendorId, 10) : null } : {}),
                    ...(it.vendorName !== undefined ? { vendorName: it.vendorName ? String(it.vendorName).trim() : null } : {}),
                    ...(it.brand !== undefined ? { brand: it.brand ? String(it.brand).trim() : null } : {}),
                    ...(it.finalPrice !== undefined ? { finalPrice: it.finalPrice !== '' && it.finalPrice !== null ? parseFloat(it.finalPrice) : null } : {}),
                    ...(it.comparisonVendors !== undefined ? { comparisonVendors: it.comparisonVendors } : {})
                }
            });
        }

        await tx.sikadProcurementLog.create({
            data: {
                procurementId: procId,
                stage: 'MENUNGGU_ACC_NOTA_SIKAD',
                actorName,
                source: 'SIMAS',
                message: `Barang sudah dibeli oleh Bidang Sarana${data.purchaseNote ? ` (${String(data.purchaseNote).trim()})` : ''}. Menunggu Unit mengunggah bukti nota & ACC dari SIKAD Keuangan.`
            }
        });

        return tx.sikadProcurement.update({
            where: { id: procId },
            data: {
                status: 'MENUNGGU_ACC_NOTA_SIKAD',
                purchasedAt: new Date(),
                purchasedByName: actorName,
                purchaseDate: data.purchaseDate ? new Date(data.purchaseDate) : new Date(),
                purchaseNote: data.purchaseNote ? String(data.purchaseNote).trim() : null
            },
            include: { items: { orderBy: { id: 'asc' } }, logs: { orderBy: { createdAt: 'desc' } } }
        });
    });

    if (updated.requesterPhone) {
        sendMessage(
            updated.requesterPhone,
            `🛍️ *PENGADAAN SUDAH DIBELI BIDANG SARANA*\n` +
            `Kode SIKAD: *${updated.sikadId}*\n` +
            `Judul: ${updated.title}\n\n` +
            `Silakan *Unit mengunggah bukti nota / LPJ di aplikasi SIKAD Keuangan* agar dapat di-ACC Bagian Keuangan dan dilanjutkan ke pencatatan Aset.`
        ).catch(() => {});
    }

    return updated;
}

async function receiveFinanceApprovalFromSikad(sikadIdOrId, payload = {}) {
    const existing = await getSikadProcurementById(sikadIdOrId);
    if (existing.status === 'SELESAI_TERCATAT') {
        throw Object.assign(new Error('Pengadaan ini sudah selesai difinalisasi menjadi Aset.'), { statusCode: 400 });
    }

    const {
        financeApprovedBy = 'SIKAD Keuangan',
        financeApprovedAt,
        purchaseDate,
        invoiceUrl,
        items = []
    } = payload;

    const updated = await prisma.$transaction(async (tx) => {
        if (Array.isArray(items) && items.length > 0) {
            for (let idx = 0; idx < items.length; idx++) {
                const inc = items[idx];
                const matched = existing.items.find(
                    (it) =>
                        (inc.sikadItemId && String(it.sikadItemId) === String(inc.sikadItemId)) ||
                        (inc.id && Number(it.id) === Number(inc.id))
                ) || existing.items[idx];
                if (matched && inc.finalPrice !== undefined && inc.finalPrice !== null) {
                    await tx.sikadProcurementItem.update({
                        where: { id: matched.id },
                        data: { finalPrice: parseFloat(inc.finalPrice) || matched.estPrice }
                    });
                }
            }
        }

        await tx.sikadProcurementLog.create({
            data: {
                procurementId: existing.id,
                stage: 'SIAP_FINALISASI_ASET',
                actorName: String(financeApprovedBy).trim(),
                source: 'SIKAD',
                message: `Bukti nota dari Unit telah di-ACC oleh SIKAD Keuangan${invoiceUrl ? ' (Bukti nota terlampir)' : ''}. Siap difinalisasi ke daftar Aset oleh Sarpras.`
            }
        });

        return tx.sikadProcurement.update({
            where: { id: existing.id },
            data: {
                status: 'SIAP_FINALISASI_ASET',
                financeApprovedBy: String(financeApprovedBy).trim(),
                financeApprovedAt: financeApprovedAt ? new Date(financeApprovedAt) : new Date(),
                ...(purchaseDate ? { purchaseDate: new Date(purchaseDate) } : {}),
                ...(invoiceUrl ? { invoiceUrl: String(invoiceUrl).trim() } : {})
            },
            include: { items: { orderBy: { id: 'asc' } }, logs: { orderBy: { createdAt: 'desc' } } }
        });
    });

    notifySarprasTeam(
        `✅ *ACC NOTA SIKAD KEUANGAN — SIAP FINALISASI ASET*\n` +
        `Kode: *${updated.sikadId}*\n` +
        `Judul: ${updated.title}\n` +
        `Unit: ${updated.unitName || '-'}\n\n` +
        `_Bukti nota sudah di-ACC SIKAD Keuangan. Silakan finalisasi ruangan, status pinjam, dan perawatan aset di menu Pengadaan (SIKAD)._`
    );

    return updated;
}

async function generateNextAssetCodes(tx, { unitId, categoryId, purchaseDate, count }) {
    const category = await tx.category.findUnique({ where: { id: parseInt(categoryId, 10) } });
    if (!category) throw Object.assign(new Error('Kategori aset tidak ditemukan.'), { statusCode: 400 });
    const unit = await tx.unit.findUnique({ where: { id: parseInt(unitId, 10) } });
    if (!unit) throw Object.assign(new Error('Unit aset tidak ditemukan.'), { statusCode: 400 });

    const settings = await tx.setting.findUnique({ where: { id: 1 } });
    const prefix = settings?.assetCodePrefix || 'AST';
    const year = purchaseDate ? new Date(purchaseDate).getFullYear() : new Date().getFullYear();
    const patternPrefix = `${prefix}.${unit.code}.${category.code}.${year}.`;

    const existingCodes = await tx.asset.findMany({
        where: { code: { startsWith: patternPrefix } },
        select: { code: true }
    });

    let maxSeq = 0;
    for (const row of existingCodes) {
        const parts = String(row.code || '').split('.');
        const seqNum = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(seqNum) && seqNum > maxSeq) maxSeq = seqNum;
    }

    const codes = [];
    for (let i = 1; i <= count; i++) {
        codes.push(`${patternPrefix}${(maxSeq + i).toString().padStart(4, '0')}`);
    }
    return codes;
}

async function finalizeToAssets(id, payload = {}, user) {
    const procId = parseInt(id, 10);
    const existing = await prisma.sikadProcurement.findUnique({
        where: { id: procId },
        include: { items: { orderBy: { id: 'asc' } } }
    });
    if (!existing) throw Object.assign(new Error('Pengadaan SIKAD tidak ditemukan.'), { statusCode: 404 });
    if (existing.status !== 'SIAP_FINALISASI_ASET') {
        throw Object.assign(new Error('Finalisasi aset hanya dapat dilakukan setelah nota di-ACC oleh SIKAD Keuangan.'), { statusCode: 400 });
    }

    const allocations = Array.isArray(payload.allocations) ? payload.allocations : [];
    if (allocations.length === 0) {
        throw Object.assign(new Error('Minimal harus ada 1 alokasi aset untuk difinalisasi.'), { statusCode: 400 });
    }

    const actorName = user?.name || user?.username || 'Admin Aset';

    const result = await prisma.$transaction(async (tx) => {
        const createdAssetsAll = [];
        const itemAssetMap = new Map();

        for (const alloc of allocations) {
            const qty = Math.max(1, parseInt(alloc.qty, 10) || 1);
            if (!alloc.categoryId) {
                throw Object.assign(new Error(`Kategori aset wajib dipilih untuk "${alloc.name || 'barang'}".`), { statusCode: 400 });
            }
            if (!alloc.unitId) {
                throw Object.assign(new Error(`Unit penempatan wajib dipilih untuk "${alloc.name || 'barang'}".`), { statusCode: 400 });
            }
            if (!alloc.roomId) {
                throw Object.assign(new Error(`Ruangan penempatan wajib dipilih untuk "${alloc.name || 'barang'}".`), { statusCode: 400 });
            }

            const linkedItem = existing.items.find((it) => Number(it.id) === Number(alloc.itemId));
            const pDate = alloc.purchaseDate
                ? new Date(alloc.purchaseDate)
                : (existing.purchaseDate ? new Date(existing.purchaseDate) : new Date());
            const needsMaint = Boolean(alloc.needsRoutineMaintenance);
            const maintInterval = parseInt(alloc.maintenanceInterval, 10) || 180;
            const nextMaintEst = needsMaint
                ? new Date(pDate.getTime() + maintInterval * 24 * 60 * 60 * 1000)
                : null;

            const codes = await generateNextAssetCodes(tx, {
                unitId: alloc.unitId,
                categoryId: alloc.categoryId,
                purchaseDate: pDate,
                count: qty
            });

            for (const code of codes) {
                const asset = await tx.asset.create({
                    data: {
                        code,
                        name: String(alloc.name || linkedItem?.name || existing.title).trim(),
                        categoryId: parseInt(alloc.categoryId, 10),
                        unitId: parseInt(alloc.unitId, 10),
                        roomId: parseInt(alloc.roomId, 10),
                        vendorName: alloc.vendorName || linkedItem?.vendorName || null,
                        brand: alloc.brand || linkedItem?.brand || null,
                        specification: alloc.specification || linkedItem?.spec || null,
                        purchaseDate: pDate,
                        price: parseFloat(alloc.price ?? linkedItem?.finalPrice ?? linkedItem?.estPrice ?? 0) || 0,
                        quantity: 1,
                        usefulLife: parseInt(alloc.usefulLife, 10) || 5,
                        condition: alloc.condition || 'BAIK',
                        sourceOfFunds: alloc.sourceOfFunds || linkedItem?.fundingSource || 'Yayasan',
                        acquisitionStatus: 'Pembelian',
                        isLendable: Boolean(alloc.isLendable),
                        rentalFee: alloc.isLendable && alloc.rentalFee ? parseFloat(alloc.rentalFee) : null,
                        needsRoutineMaintenance: needsMaint,
                        maintenanceInterval: maintInterval,
                        nextMaintenanceEst: nextMaintEst,
                        picId: alloc.picId ? parseInt(alloc.picId, 10) : (existing.requesterUserId || null),
                        picName: alloc.picName || existing.requesterName || null,
                        invoice: existing.invoiceUrl || null,
                        image: alloc.image || null,
                        validationStatus: 'VALIDATED',
                        validatedAt: new Date(),
                        validatedById: user?.id || null,
                        validationNote: `Finalisasi otomatis dari Pengadaan SIKAD ${existing.sikadId}`
                    }
                });
                createdAssetsAll.push(asset);

                if (linkedItem) {
                    const prevList = itemAssetMap.get(linkedItem.id) || [];
                    prevList.push(asset.id);
                    itemAssetMap.set(linkedItem.id, prevList);
                }
            }
        }

        for (const [itemId, assetIds] of itemAssetMap.entries()) {
            await tx.sikadProcurementItem.update({
                where: { id: itemId },
                data: {
                    finalizedQty: assetIds.length,
                    createdAssetIds: assetIds
                }
            });
        }

        await tx.sikadProcurementLog.create({
            data: {
                procurementId: procId,
                stage: 'SELESAI_TERCATAT',
                actorName,
                source: 'SIMAS',
                message: `Finalisasi selesai: ${createdAssetsAll.length} aset resmi tercatat ke inventaris (${createdAssetsAll.map((a) => a.code).slice(0, 5).join(', ')}${createdAssetsAll.length > 5 ? ', ...' : ''}).`
            }
        });

        const updatedProc = await tx.sikadProcurement.update({
            where: { id: procId },
            data: {
                status: 'SELESAI_TERCATAT',
                finalizedAt: new Date(),
                finalizedByName: actorName
            },
            include: { items: { orderBy: { id: 'asc' } }, logs: { orderBy: { createdAt: 'desc' } } }
        });

        return { procurement: updatedProc, createdAssets: createdAssetsAll };
    });

    if (existing.requesterPhone) {
        const codesPreview = result.createdAssets.map((a) => `• ${a.code} — ${a.name}`).slice(0, 8).join('\n');
        sendMessage(
            existing.requesterPhone,
            `🎉 *ASET PENGADAAN SIKAD RESMI TERCATAT*\n` +
            `Kode SIKAD: *${existing.sikadId}*\n` +
            `Judul: ${existing.title}\n` +
            `Total Aset: ${result.createdAssets.length} unit\n\n` +
            `${codesPreview}\n\n` +
            `_Barang telah difinalisasi oleh Bidang Sarana dan masuk daftar Aset resmi._`
        ).catch(() => {});
    }

    return result;
}

async function deleteSikadProcurement(id, user) {
    const procId = parseInt(id, 10);
    const existing = await prisma.sikadProcurement.findUnique({ where: { id: procId } });
    if (!existing) throw Object.assign(new Error('Pengadaan SIKAD tidak ditemukan.'), { statusCode: 404 });
    if (existing.status === 'SELESAI_TERCATAT') {
        throw Object.assign(new Error('Pengadaan yang sudah difinalisasi menjadi Aset tidak dapat dihapus.'), { statusCode: 400 });
    }
    await prisma.sikadProcurement.delete({ where: { id: procId } });
    return { deleted: true };
}

async function simulateIncomingFromSikad(customPayload = {}, user) {
    if (!isLocalSimAllowed()) {
        throw Object.assign(new Error('Simulasi SIKAD hanya diizinkan di lingkungan localhost.'), { statusCode: 403 });
    }
    const sampleUser = await prisma.user.findFirst({
        where: { nip: { not: null } },
        include: { unit: true }
    }) || await prisma.user.findFirst({ include: { unit: true } });

    const randNum = Math.floor(1000 + Math.random() * 9000);
    const payload = {
        sikadId: customPayload.sikadId || `SIKAD-${new Date().getFullYear()}-${randNum}`,
        requesterNiy: customPayload.requesterNiy || sampleUser?.nip || sampleUser?.username || '2024001',
        requesterName: customPayload.requesterName || sampleUser?.name || user?.name || 'Pemohon Unit',
        unitName: customPayload.unitName || sampleUser?.unit?.name || 'SD IT 1 Dar el-Iman',
        title: customPayload.title || `Pengadaan AC & Proyektor Kelas (${randNum})`,
        type: 'ASSET',
        notes: customPayload.notes || 'Simulasi pengajuan disetujui dari SIKAD Keuangan (Localhost)',
        approvedBy: 'SIKAD Keuangan (Simulasi)',
        approvedAt: new Date().toISOString(),
        items: Array.isArray(customPayload.items) && customPayload.items.length > 0
            ? customPayload.items
            : [
                {
                    sikadItemId: `ITEM-${randNum}-1`,
                    name: 'AC Split 1 PK Inverter',
                    spec: 'Low Watt, lengkap pipa & instalasi',
                    qty: 2,
                    unit: 'unit',
                    estPrice: 4500000,
                    fundingSource: 'Yayasan',
                    notes: 'Untuk ruang kelas'
                }
            ]
    };

    return receiveIncomingFromSikad(payload);
}

async function simulateFinanceApprove(id, customPayload = {}) {
    if (!isLocalSimAllowed()) {
        throw Object.assign(new Error('Simulasi ACC Keuangan SIKAD hanya diizinkan di lingkungan localhost.'), { statusCode: 403 });
    }
    const existing = await getSikadProcurementById(id);
    return receiveFinanceApprovalFromSikad(existing.sikadId, {
        financeApprovedBy: customPayload.financeApprovedBy || 'Bagian Keuangan SIKAD (Simulasi)',
        financeApprovedAt: new Date().toISOString(),
        purchaseDate: customPayload.purchaseDate || new Date().toISOString().slice(0, 10),
        invoiceUrl: customPayload.invoiceUrl || 'https://sikad.local/uploads/bukti-nota-simulasi.pdf',
        items: existing.items.map((it) => ({
            sikadItemId: it.sikadItemId,
            finalPrice: it.finalPrice || it.estPrice
        }))
    });
}

module.exports = {
    VALID_STATUSES,
    isLocalSimAllowed,
    isSarprasAuthorized,
    receiveIncomingFromSikad,
    listSikadProcurements,
    getSikadProcurementById,
    updateVendorSearch,
    markAsPurchased,
    receiveFinanceApprovalFromSikad,
    finalizeToAssets,
    deleteSikadProcurement,
    simulateIncomingFromSikad,
    simulateFinanceApprove
};
