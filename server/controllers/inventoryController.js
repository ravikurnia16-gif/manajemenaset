const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const xlsx = require('xlsx');
const fs = require('fs');
const { uploadFile, deleteFile } = require('../services/minioService');
const { createNotification } = require('./notificationController');
const { sendPushToUser } = require('../services/pushService');
const whatsappService = require('../services/whatsappService');
const { sendToSarprasGroup } = require('../utils/sarprasGroupNotification');
const {
    syncInvItemToVendorProduct,
    removeVendorProductForInvItem,
    syncAllInventoryItemsToVendor
} = require('../services/gudangVendorSyncService');
const { generateDocumentNumber } = require('../services/documentNumberingService');

const uploadBase64 = async (base64String, folder = 'inventory/items') => {
    if (!base64String || typeof base64String !== 'string' || !base64String.startsWith('data:')) return base64String;
    try {
        const matches = base64String.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (!matches || matches.length !== 3) return null;
        const type = matches[1];
        const buffer = Buffer.from(matches[2], 'base64');
        const extension = type.split('/')[1] || 'jpg';
        const fileName = `item_${Date.now()}.${extension}`;
        return await uploadFile(buffer, fileName, type, folder);
    } catch (e) {
        console.error('Base64 Upload to MinIO Error:', e);
        return null;
    }
};

// ==========================================
// MASTER WAREHOUSE
// ==========================================
exports.getWarehouses = async (req, res) => {
    try {
        const data = await prisma.uniformWarehouse.findMany({ orderBy: { name: 'asc' } });
        res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.createWarehouse = async (req, res) => {
    try {
        const data = await prisma.uniformWarehouse.create({ data: req.body });
        res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.updateWarehouse = async (req, res) => {
    try {
        const data = await prisma.uniformWarehouse.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.deleteWarehouse = async (req, res) => {
    try {
        await prisma.uniformWarehouse.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Warehouse deleted' });
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// ==========================================
// MASTER CATEGORY
// ==========================================
exports.getCategories = async (req, res) => {
    try {
        const data = await prisma.invCategory.findMany({ 
            include: { _count: { select: { items: true } } },
            orderBy: { name: 'asc' } 
        });
        res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.createCategory = async (req, res) => {
    try {
        const data = await prisma.invCategory.create({ data: { name: req.body.name } });
        res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.updateCategory = async (req, res) => {
    try {
        const data = await prisma.invCategory.update({
            where: { id: parseInt(req.params.id) },
            data: { name: req.body.name }
        });
        res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.deleteCategory = async (req, res) => {
    try {
        const categoryId = parseInt(req.params.id);
        const itemCount = await prisma.invItem.count({ where: { categoryId } });
        if (itemCount > 0) {
            return res.status(400).json({ error: `Kategori tidak dapat dihapus karena masih digunakan oleh ${itemCount} barang.` });
        }
        await prisma.invCategory.delete({ where: { id: categoryId } });
        res.json({ message: 'Category deleted' });
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// ==========================================
// MASTER ITEM
// ==========================================
const generateItemCode = async (prefix = 'INV/BRG') => {
    const items = await prisma.invItem.findMany({
        where: { code: { startsWith: `${prefix}/` } },
        select: { code: true }
    });
    let maxSeq = 0;
    for (const it of items) {
        const parts = it.code.split('/');
        if (parts.length === 3) {
            const seq = parseInt(parts[2], 10);
            if (!isNaN(seq) && seq > maxSeq) {
                maxSeq = seq;
            }
        }
    }
    return `${prefix}/${(maxSeq + 1).toString().padStart(4, '0')}`;
};

exports.getItems = async (req, res) => {
    const { categoryId, search, isAsset } = req.query;
    try {
        const where = {};
        if (categoryId) where.categoryId = parseInt(categoryId);
        if (isAsset !== undefined && isAsset !== '') {
            where.isAsset = isAsset === 'true' || isAsset === true;
        }
        if (search) {
            where.OR = [
                { name: { contains: search } },
                { code: { contains: search } }
            ];
        }
        
        const items = await prisma.invItem.findMany({
            where,
            include: { 
                category: true,
                stocks: { include: { warehouse: true } }
            },
            orderBy: { name: 'asc' }
        });
        
        // Add totalStock virtual field
        const result = items.map(item => {
            const totalStock = item.stocks.reduce((acc, stock) => acc + stock.quantity, 0);
            return { ...item, totalStock };
        });
        
        res.json(result);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.createItem = async (req, res) => {
    try {
        const { id, category, stocks, totalStock, image, isAsset, ...rest } = req.body;
        const code = await generateItemCode();

        let imageUrl = null;
        if (image && image.startsWith('data:')) {
            imageUrl = await uploadBase64(image, 'inventory/items');
        } else if (image) {
            imageUrl = image;
        }

        const data = await prisma.invItem.create({
            data: {
                ...rest,
                code,
                categoryId: parseInt(req.body.categoryId),
                minStock: req.body.minStock ? parseInt(req.body.minStock) : 5,
                price: req.body.price ? parseFloat(req.body.price) : null,
                sellingPrice: req.body.sellingPrice ? parseFloat(req.body.sellingPrice) : null,
                isAsset: isAsset === true || isAsset === 'true',
                image: imageUrl
            }
        });

        // Auto sync to Vendor Product (Bidang Sarana)
        syncInvItemToVendorProduct(data).catch(err => console.error('[GudangVendorSync] createItem error:', err));

        res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// Helper to lock prices on existing orders for specified items before their prices change
const lockExistingOrderPricesForItems = async (itemIds) => {
    if (!itemIds || !Array.isArray(itemIds) || itemIds.length === 0) return;
    try {
        const parsedItemIds = itemIds.map(id => parseInt(id)).filter(id => !isNaN(id) && id > 0);
        if (parsedItemIds.length === 0) return;

        // Find all orders containing these items
        const orderItems = await prisma.invOrderItem.findMany({
            where: { itemId: { in: parsedItemIds } },
            select: { orderId: true },
            distinct: ['orderId']
        });

        const orderIds = orderItems.map(oi => oi.orderId);
        if (orderIds.length === 0) return;

        const orders = await prisma.invOrder.findMany({
            where: { id: { in: orderIds } },
            include: {
                items: {
                    include: {
                        item: {
                            select: { id: true, price: true, sellingPrice: true }
                        }
                    }
                }
            }
        });

        for (const order of orders) {
            let noteObj = {};
            if (order.note && typeof order.note === 'string' && order.note.trim().startsWith('{')) {
                try {
                    noteObj = JSON.parse(order.note);
                } catch (e) {}
            } else if (order.note) {
                noteObj.note = order.note;
            }

            let existingItemPrices = { ...(noteObj.itemPrices || {}) };
            let needsUpdate = false;

            for (const ordItem of (order.items || [])) {
                const iId = ordItem.itemId;
                if (existingItemPrices[iId] === undefined || existingItemPrices[iId] === null) {
                    const price = (ordItem.item?.sellingPrice !== null && ordItem.item?.sellingPrice !== undefined && Number(ordItem.item.sellingPrice) > 0)
                        ? Number(ordItem.item.sellingPrice)
                        : Number(ordItem.item?.price || 0);
                    existingItemPrices[iId] = price;
                    needsUpdate = true;
                }
            }

            if (needsUpdate || !noteObj.itemPrices) {
                noteObj.itemPrices = existingItemPrices;
                if (noteObj.totalAmount === undefined || noteObj.totalAmount === null) {
                    const grandTotal = (order.items || []).reduce((acc, it) => {
                        const p = existingItemPrices[it.itemId] || 0;
                        const q = it.qtyDelivered ?? (it.qtyApproved || it.qtyRequested || 0);
                        return acc + (p * q);
                    }, 0);
                    noteObj.totalAmount = grandTotal;
                }

                await prisma.invOrder.update({
                    where: { id: order.id },
                    data: { note: JSON.stringify(noteObj) }
                });
            }
        }
    } catch (err) {
        console.error('[Inventory Orders] lockExistingOrderPricesForItems error:', err.message);
    }
};

exports.updateItem = async (req, res) => {
    try {
        const { id, category, stocks, totalStock, image, isAsset, ...rest } = req.body;
        const itemId = parseInt(req.params.id);
        const existingItem = await prisma.invItem.findUnique({ where: { id: itemId } });

        // Kunci / snapshot harga pada pesanan yang sudah ada sebelum harga master barang diupdate
        if (req.body.sellingPrice !== undefined || req.body.price !== undefined) {
            await lockExistingOrderPricesForItems([itemId]);
        }

        let imageUrl = undefined;
        if (image !== undefined) {
            if (image && image.startsWith('data:')) {
                imageUrl = await uploadBase64(image, 'inventory/items');
                if (existingItem?.image && existingItem.image.startsWith('/api/media/')) {
                    deleteFile(existingItem.image).catch(console.error);
                }
            } else if (image === null) {
                imageUrl = null;
                if (existingItem?.image && existingItem.image.startsWith('/api/media/')) {
                    deleteFile(existingItem.image).catch(console.error);
                }
            } else {
                imageUrl = image;
            }
        }

        const data = await prisma.invItem.update({
            where: { id: itemId },
            data: {
                ...rest,
                categoryId: req.body.categoryId ? parseInt(req.body.categoryId) : undefined,
                minStock: req.body.minStock !== undefined ? parseInt(req.body.minStock) : undefined,
                price: req.body.price !== undefined ? (req.body.price === '' || req.body.price === null || isNaN(parseFloat(req.body.price)) ? null : parseFloat(req.body.price)) : undefined,
                sellingPrice: req.body.sellingPrice !== undefined ? (req.body.sellingPrice === '' || req.body.sellingPrice === null || isNaN(parseFloat(req.body.sellingPrice)) ? null : parseFloat(req.body.sellingPrice)) : undefined,
                isAsset: isAsset !== undefined ? (isAsset === true || isAsset === 'true') : undefined,
                image: imageUrl
            }
        });

        // Auto sync to Vendor Product (Bidang Sarana)
        syncInvItemToVendorProduct(data).catch(err => console.error('[GudangVendorSync] updateItem error:', err));

        res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.updateBulkPrice = async (req, res) => {
    try {
        const { items, itemIds, adjustmentType, percentage } = req.body;

        // Kunci / snapshot harga pada pesanan yang sudah ada sebelum update harga massal dijalankan
        const targetIds = (Array.isArray(items) && items.length > 0)
            ? items.map(i => i.id)
            : (Array.isArray(itemIds) ? itemIds : []);
        if (targetIds.length > 0) {
            await lockExistingOrderPricesForItems(targetIds);
        }

        // Case 1: Specific items array with individual prices [{ id, price, sellingPrice }]
        if (Array.isArray(items) && items.length > 0) {
            const updates = items.map(item => {
                const updateData = {};
                if (item.price !== undefined) {
                    updateData.price = (item.price === '' || item.price === null || isNaN(parseFloat(item.price))) ? null : parseFloat(item.price);
                }
                if (item.sellingPrice !== undefined) {
                    updateData.sellingPrice = (item.sellingPrice === '' || item.sellingPrice === null || isNaN(parseFloat(item.sellingPrice))) ? null : parseFloat(item.sellingPrice);
                }
                return prisma.invItem.update({
                    where: { id: parseInt(item.id) },
                    data: updateData
                });
            });
            await prisma.$transaction(updates);

            // Auto sync to Vendor Product (Bidang Sarana)
            targetIds.forEach(id => {
                syncInvItemToVendorProduct(parseInt(id)).catch(err => console.error('[GudangVendorSync] bulkPrice error:', err));
            });

            return res.json({ success: true, count: updates.length });
        }

        // Case 2: Percentage adjustment on selected itemIds
        if (Array.isArray(itemIds) && itemIds.length > 0) {
            const targetItems = await prisma.invItem.findMany({
                where: { id: { in: itemIds.map(id => parseInt(id)) } }
            });

            const updates = [];
            const pct = parseFloat(percentage) || 0;

            for (const item of targetItems) {
                let newSellingPrice = item.sellingPrice;
                let newCostPrice = item.price;

                if (adjustmentType === 'INCREASE_SELLING_PERCENT') {
                    if (item.sellingPrice !== null && item.sellingPrice !== undefined) {
                        newSellingPrice = Math.round(item.sellingPrice * (1 + pct / 100));
                    }
                } else if (adjustmentType === 'DECREASE_SELLING_PERCENT') {
                    if (item.sellingPrice !== null && item.sellingPrice !== undefined) {
                        newSellingPrice = Math.max(0, Math.round(item.sellingPrice * (1 - pct / 100)));
                    }
                } else if (adjustmentType === 'MARGIN_FROM_COST') {
                    if (item.price !== null && item.price !== undefined) {
                        newSellingPrice = Math.round(item.price * (1 + pct / 100));
                    }
                } else if (adjustmentType === 'INCREASE_COST_PERCENT') {
                    if (item.price !== null && item.price !== undefined) {
                        newCostPrice = Math.round(item.price * (1 + pct / 100));
                    }
                }

                updates.push(
                    prisma.invItem.update({
                        where: { id: item.id },
                        data: {
                            price: newCostPrice,
                            sellingPrice: newSellingPrice
                        }
                    })
                );
            }

            await prisma.$transaction(updates);

            // Auto sync to Vendor Product (Bidang Sarana)
            targetItems.forEach(item => {
                syncInvItemToVendorProduct(item.id).catch(err => console.error('[GudangVendorSync] bulkPrice error:', err));
            });

            return res.json({ success: true, count: updates.length });
        }

        return res.status(400).json({ error: 'Parameter update harga tidak valid' });
    } catch (e) {
        console.error('updateBulkPrice error:', e);
        res.status(500).json({ error: e.message });
    }
};

exports.deleteItem = async (req, res) => {
    try {
        const itemId = parseInt(req.params.id);
        const item = await prisma.invItem.findUnique({ where: { id: itemId } });
        if (item?.image && item.image.startsWith('/api/media/')) {
            deleteFile(item.image).catch(console.error);
        }

        // Auto remove from Vendor Product (Bidang Sarana)
        await removeVendorProductForInvItem(itemId).catch(err => console.error('[GudangVendorSync] deleteItem sync error:', err));

        await prisma.invItem.delete({ where: { id: itemId } });
        res.json({ message: 'Item deleted' });
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.syncInventoryToVendor = async (req, res) => {
    try {
        const result = await syncAllInventoryItemsToVendor();
        if (result?.error) {
            return res.status(500).json({ error: result.error });
        }
        const synced = result.synced ?? 0;
        const total = result.total ?? 0;
        res.json({ success: true, count: synced, total, message: `Berhasil sinkronisasi ${synced} dari ${total} barang gudang ke Data Vendor Bidang Sarana` });
    } catch (e) {
        console.error('syncInventoryToVendor error:', e);
        res.status(500).json({ error: e.message });
    }
};

// ==========================================
// STOCK TRANSACTIONS (LEDGER)
// ==========================================
const generateTxCode = async () => {
    const year = new Date().getFullYear();
    const prefix = `TRX/INV/${year}/`;
    const txs = await prisma.invStockTransaction.findMany({
        where: { code: { startsWith: prefix } },
        select: { code: true }
    });
    let maxSeq = 0;
    for (const tx of txs) {
        const parts = tx.code.split('/');
        if (parts.length === 4) {
            const seq = parseInt(parts[3], 10);
            if (!isNaN(seq) && seq > maxSeq) {
                maxSeq = seq;
            }
        }
    }
    return `${prefix}${(maxSeq + 1).toString().padStart(4, '0')}`;
};

exports.getTransactions = async (req, res) => {
    const { type, warehouseId, itemId, startDate, endDate } = req.query;
    try {
        const where = {};
        if (type) where.type = type;
        if (warehouseId) where.warehouseId = parseInt(warehouseId);
        if (itemId) where.itemId = parseInt(itemId);
        if (startDate || endDate) {
            where.date = {};
            if (startDate) where.date.gte = new Date(startDate);
            if (endDate) {
                const eDate = new Date(endDate);
                eDate.setHours(23, 59, 59, 999);
                where.date.lte = eDate;
            }
        }
        
        const txs = await prisma.invStockTransaction.findMany({
            where,
            include: {
                item: true,
                warehouse: true,
                toWarehouse: true,
                createdBy: { select: { name: true, username: true } }
            },
            orderBy: { date: 'desc' }
        });
        res.json(txs);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.getTransactionById = async (req, res) => {
    const { id } = req.params;
    try {
        const tx = await prisma.invStockTransaction.findFirst({
            where: {
                OR: [
                    { id: isNaN(parseInt(id)) ? -1 : parseInt(id) },
                    { code: id }
                ]
            },
            include: {
                item: { include: { category: true } },
                warehouse: true,
                toWarehouse: true,
                createdBy: { select: { name: true, username: true } }
            }
        });
        if (!tx) return res.status(404).json({ error: 'Bukti transaksi tidak ditemukan' });
        res.json(tx);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.createTransaction = async (req, res) => {
    const { type, date, note, itemId, warehouseId, toWarehouseId, quantity, items } = req.body;
    try {
        if (!type || !['IN', 'OUT', 'MUTATION'].includes(type)) {
            return res.status(400).json({ error: 'Tipe transaksi harus IN, OUT, atau MUTATION' });
        }
        if (!warehouseId) {
            return res.status(400).json({ error: 'Gudang sumber wajib dipilih' });
        }

        const sourceWhId = parseInt(warehouseId);
        let destWhId = null;
        if (type === 'MUTATION') {
            if (!toWarehouseId) return res.status(400).json({ error: 'Gudang tujuan wajib dipilih untuk mutasi' });
            destWhId = parseInt(toWarehouseId);
            if (sourceWhId === destWhId) return res.status(400).json({ error: 'Gudang sumber dan tujuan tidak boleh sama' });
        }

        // Format items list (supports multi-item or single item)
        let transactionItems = [];
        if (Array.isArray(items) && items.length > 0) {
            transactionItems = items.map(it => ({
                itemId: parseInt(it.itemId),
                quantity: parseInt(it.quantity, 10),
                note: (it.note || note || '').toString().trim()
            }));
        } else if (itemId && quantity) {
            transactionItems = [{
                itemId: parseInt(itemId),
                quantity: parseInt(quantity, 10),
                note: (note || '').toString().trim()
            }];
        } else {
            return res.status(400).json({ error: 'Minimal harus memilih 1 barang untuk ditransaksikan' });
        }

        // Validation for each item
        for (const it of transactionItems) {
            if (isNaN(it.itemId) || !it.itemId) {
                return res.status(400).json({ error: 'Ada barang yang belum dipilih dengan benar' });
            }
            if (isNaN(it.quantity) || it.quantity <= 0) {
                return res.status(400).json({ error: 'Jumlah / kuantitas barang harus lebih dari 0' });
            }
        }

        // Generate base sequence for TxCode
        const year = new Date().getFullYear();
        const prefix = `TRX/INV/${year}/`;
        const existingTxs = await prisma.invStockTransaction.findMany({
            where: { code: { startsWith: prefix } },
            select: { code: true }
        });
        let maxSeq = 0;
        for (const tx of existingTxs) {
            const parts = tx.code.split('/');
            if (parts.length === 4) {
                const seq = parseInt(parts[3], 10);
                if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
            }
        }

        const txDate = date ? new Date(date) : new Date();

        const result = await prisma.$transaction(async (tx) => {
            const createdRecords = [];

            for (const item of transactionItems) {
                // Check stock if OUT or MUTATION
                if (type === 'OUT' || type === 'MUTATION') {
                    const stock = await tx.invStock.findUnique({
                        where: { itemId_warehouseId: { itemId: item.itemId, warehouseId: sourceWhId } }
                    });
                    const available = stock?.quantity || 0;
                    if (available < item.quantity) {
                        const itInfo = await tx.invItem.findUnique({
                            where: { id: item.itemId },
                            select: { name: true, unit: true }
                        });
                        throw new Error(`Stok "${itInfo?.name || 'Barang'}" tidak mencukupi di gudang ini (Tersedia: ${available} ${itInfo?.unit || ''}, Diminta: ${item.quantity})`);
                    }
                }

                maxSeq++;
                const code = `${prefix}${maxSeq.toString().padStart(4, '0')}`;

                const createdTx = await tx.invStockTransaction.create({
                    data: {
                        code,
                        type,
                        note: item.note || `Transaksi ${type}`,
                        date: txDate,
                        itemId: item.itemId,
                        warehouseId: sourceWhId,
                        toWarehouseId: destWhId,
                        quantity: item.quantity,
                        createdById: req.user.id
                    },
                    include: {
                        item: true,
                        warehouse: true,
                        toWarehouse: true
                    }
                });

                // Update source warehouse stock
                const delta = type === 'IN' ? item.quantity : -item.quantity;
                await tx.invStock.upsert({
                    where: { itemId_warehouseId: { itemId: item.itemId, warehouseId: sourceWhId } },
                    create: { itemId: item.itemId, warehouseId: sourceWhId, quantity: delta },
                    update: { quantity: { increment: delta } }
                });

                // Update destination warehouse stock if MUTATION
                if (type === 'MUTATION' && destWhId) {
                    await tx.invStock.upsert({
                        where: { itemId_warehouseId: { itemId: item.itemId, warehouseId: destWhId } },
                        create: { itemId: item.itemId, warehouseId: destWhId, quantity: item.quantity },
                        update: { quantity: { increment: item.quantity } }
                    });
                }

                createdRecords.push(createdTx);
            }

            return createdRecords;
        });

        res.json({
            message: `Berhasil mencatat ${result.length} transaksi barang`,
            data: result
        });
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
};

const parseExcelDate = (val) => {
    if (!val) return new Date();
    if (val instanceof Date && !isNaN(val.getTime())) return val;
    if (typeof val === 'number') {
        // Excel serial date conversion
        return new Date(Math.round((val - 25569) * 86400 * 1000));
    }
    const d = new Date(val);
    return !isNaN(d.getTime()) ? d : new Date();
};

exports.importTransactions = async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'Tidak ada file yang diunggah' });

        const workbook = xlsx.readFile(req.file.path, { cellDates: true });
        const sheetName = workbook.SheetNames[0];
        const data = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });

        if (data.length === 0) {
            if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            return res.status(400).json({ error: 'Data file import kosong' });
        }

        // Ambil data referensi Master Data
        const items = await prisma.invItem.findMany({ select: { id: true, code: true, name: true, unit: true } });
        const warehouses = await prisma.uniformWarehouse.findMany({ select: { id: true, name: true } });

        const normalize = (str) => (str || '').toString().trim().toLowerCase().replace(/\s+/g, ' ');

        const itemNameMap = new Map();
        const itemCodeMap = new Map();
        for (const item of items) {
            if (item.name) itemNameMap.set(normalize(item.name), item);
            if (item.code) itemCodeMap.set(normalize(item.code), item);
        }

        const whMap = new Map();
        for (const wh of warehouses) {
            if (wh.name) whMap.set(normalize(wh.name), wh);
        }

        let successCount = 0;
        let errors = [];

        // Generate base sequence for TxCode
        const year = new Date().getFullYear();
        const prefix = `TRX/INV/${year}/`;
        const existingTxs = await prisma.invStockTransaction.findMany({
            where: { code: { startsWith: prefix } },
            select: { code: true }
        });
        let maxSeq = 0;
        for (const tx of existingTxs) {
            const parts = tx.code.split('/');
            if (parts.length === 4) {
                const seq = parseInt(parts[3], 10);
                if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
            }
        }

        for (const [index, row] of data.entries()) {
            try {
                // Normalisasi Tipe Transaksi
                let type = (row['Tipe'] || row['Type'] || row['Jenis'] || '').toString().trim().toUpperCase();
                if (type === 'MASUK' || type === 'STOK MASUK') type = 'IN';
                if (type === 'KELUAR' || type === 'STOK KELUAR') type = 'OUT';
                if (type === 'MUTASI' || type === 'MUTASI GUDANG' || type === 'PINDAH') type = 'MUTATION';

                if (!['IN', 'OUT', 'MUTATION'].includes(type)) {
                    throw new Error(`Tipe "${row['Tipe'] || row['Type'] || ''}" tidak valid. Harus IN (Masuk), OUT (Keluar), atau MUTATION (Mutasi)`);
                }

                // Pencarian Nama Barang (harus sesuai master data barang)
                const rawItemName = (row['Nama Barang'] || row['Nama'] || row['Item Name'] || row['Barang'] || row['Item'] || '').toString().trim();
                const rawItemCode = (row['Kode Barang'] || row['Kode'] || row['Item Code'] || '').toString().trim();

                let item = null;
                if (rawItemName && itemNameMap.has(normalize(rawItemName))) {
                    item = itemNameMap.get(normalize(rawItemName));
                } else if (rawItemCode && itemCodeMap.has(normalize(rawItemCode))) {
                    item = itemCodeMap.get(normalize(rawItemCode));
                } else if (rawItemName && itemCodeMap.has(normalize(rawItemName))) {
                    item = itemCodeMap.get(normalize(rawItemName));
                }

                if (!item) {
                    throw new Error(`Barang "${rawItemName || rawItemCode || 'Tidak Disebutkan'}" tidak ditemukan di Master Data Barang`);
                }

                // Kuantitas
                const qtyVal = row['Kuantitas'] ?? row['Jumlah'] ?? row['Qty'] ?? row['Quantity'];
                const parsedQty = parseInt(qtyVal, 10);
                if (isNaN(parsedQty) || parsedQty <= 0) {
                    throw new Error(`Kuantitas tidak valid: "${qtyVal || ''}" (harus bilangan bulat lebih dari 0)`);
                }

                // Gudang Sumber (harus sesuai nama gudang yang ada)
                const rawWhSource = (row['Gudang Sumber'] || row['Gudang Asal'] || row['Gudang'] || row['Warehouse'] || row['Source Warehouse'] || '').toString().trim();
                if (!rawWhSource) throw new Error('Gudang Sumber wajib diisi');

                const whSource = whMap.get(normalize(rawWhSource));
                if (!whSource) {
                    throw new Error(`Gudang sumber "${rawWhSource}" tidak ditemukan di Master Gudang`);
                }
                const warehouseId = whSource.id;

                // Gudang Tujuan (wajib jika MUTATION, harus sesuai nama gudang yang ada)
                let toWarehouseId = null;
                let whTargetName = '';
                if (type === 'MUTATION') {
                    const rawWhTarget = (row['Gudang Tujuan'] || row['Gudang Ke'] || row['Target Warehouse'] || row['Destination Warehouse'] || '').toString().trim();
                    if (!rawWhTarget) throw new Error('Gudang Tujuan wajib diisi untuk transaksi MUTATION');

                    const whTarget = whMap.get(normalize(rawWhTarget));
                    if (!whTarget) {
                        throw new Error(`Gudang tujuan "${rawWhTarget}" tidak ditemukan di Master Gudang`);
                    }
                    toWarehouseId = whTarget.id;
                    whTargetName = whTarget.name;
                    if (warehouseId === toWarehouseId) {
                        throw new Error('Gudang sumber dan gudang tujuan tidak boleh sama');
                    }
                }

                // Tanggal: Terisi otomatis waktu sekarang jika tidak ada / kosong
                const rawDate = row['Tanggal'] || row['Date'] || row['Tgl'];
                const date = parseExcelDate(rawDate);

                // Catatan
                const rawNote = (row['Catatan'] || row['Keterangan'] || row['Note'] || row['Notes'] || '').toString().trim();
                const note = rawNote || (type === 'MUTATION' ? `Mutasi dari ${whSource.name} ke ${whTargetName}` : `Import Transaksi ${type}`);

                await prisma.$transaction(async (tx) => {
                    // Check stock for OUT / MUTATION
                    if (type === 'OUT' || type === 'MUTATION') {
                        const stock = await tx.invStock.findUnique({
                            where: { itemId_warehouseId: { itemId: item.id, warehouseId } }
                        });
                        const currentQty = stock?.quantity || 0;
                        if (currentQty < parsedQty) {
                            throw new Error(`Stok "${item.name}" di ${whSource.name} tidak mencukupi (Tersedia: ${currentQty}, Diminta: ${parsedQty})`);
                        }
                    }

                    maxSeq++;
                    const code = `${prefix}${maxSeq.toString().padStart(4, '0')}`;

                    await tx.invStockTransaction.create({
                        data: {
                            code,
                            type,
                            note,
                            date,
                            itemId: item.id,
                            warehouseId,
                            toWarehouseId,
                            quantity: parsedQty,
                            createdById: req.user.id
                        }
                    });

                    const delta = type === 'IN' ? parsedQty : -parsedQty;
                    await tx.invStock.upsert({
                        where: { itemId_warehouseId: { itemId: item.id, warehouseId } },
                        create: { itemId: item.id, warehouseId, quantity: delta },
                        update: { quantity: { increment: delta } }
                    });

                    if (type === 'MUTATION' && toWarehouseId) {
                        await tx.invStock.upsert({
                            where: { itemId_warehouseId: { itemId: item.id, warehouseId: toWarehouseId } },
                            create: { itemId: item.id, warehouseId: toWarehouseId, quantity: parsedQty },
                            update: { quantity: { increment: parsedQty } }
                        });
                    }
                });

                successCount++;
            } catch (err) {
                errors.push(`Baris ${index + 2}: ${err.message}`);
            }
        }

        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);

        res.json({
            message: 'Import selesai',
            successCount,
            errorCount: errors.length,
            errors
        });

    } catch (e) {
        if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        res.status(500).json({ error: e.message });
    }
};

// ==========================================
// ORDERS
// ==========================================
const generateOrderCode = async () => {
    const year = new Date().getFullYear();
    const prefix = `ORD/INV/${year}/`;
    const orders = await prisma.invOrder.findMany({
        where: { code: { startsWith: prefix } },
        select: { code: true }
    });
    let maxSeq = 0;
    for (const order of orders) {
        const parts = order.code.split('/');
        if (parts.length === 4) {
            const seq = parseInt(parts[3], 10);
            if (!isNaN(seq) && seq > maxSeq) {
                maxSeq = seq;
            }
        }
    }
    return `${prefix}${(maxSeq + 1).toString().padStart(4, '0')}`;
};

// ==========================================
// NOTIFIKASI PESANAN BARANG GUDANG & LOGISTIK
// ==========================================

// Helper: Cari staff yang posisinya mengandung frasa tepat 'Staff Gudang dan Logistik' (case-insensitive)
const getStaffGudangDanLogistikUsers = async () => {
    try {
        const users = await prisma.user.findMany({
            select: { id: true, name: true, username: true, phone: true, position: true }
        });
        return users.filter(u => {
            if (!u.position) return false;
            const pos = u.position.trim().toLowerCase();
            const normalized = pos.replace(/&/g, 'dan').replace(/\bstaf\b/g, 'staff').replace(/\s+/g, ' ');
            return pos.includes('staff gudang dan logistik') || 
                   normalized.includes('staff gudang dan logistik');
        });
    } catch (e) {
        console.error('[Inventory Notif Error] getStaffGudangDanLogistikUsers:', e.message);
        return [];
    }
};

// Helper: Cari user dengan posisi 'Kepala Bidang Sarana' (case-insensitive)
const getKabidSaranaUser = async () => {
    try {
        const users = await prisma.user.findMany({
            select: { id: true, name: true, username: true, phone: true, position: true, role: true }
        });
        return users.find(u => {
            if (!u.position) return false;
            const pos = u.position.trim().toLowerCase();
            return pos.includes('kepala bidang sarana');
        }) || users.find(u => {
            if (!u.position) return false;
            const pos = u.position.trim().toLowerCase();
            return pos.includes('kabid sarana') || pos.includes('kabid sarpras');
        }) || null;
    } catch (e) {
        console.error('[Inventory Error] getKabidSaranaUser:', e.message);
        return null;
    }
};

// 1. Notifikasi saat pesanan barang baru dilakukan oleh user
const notifyStaffGudangNewOrder = async (order, items = [], requesterUser = null) => {
    try {
        const staffUsers = await getStaffGudangDanLogistikUsers();
        const itemCount = (order.items && order.items.length) ? order.items.length : items.length;
        const link = `/inventory/pesanan`;

        let itemsSummary = '';
        if (order.items && order.items.length > 0) {
            itemsSummary = order.items.map(it => `- ${it.item?.name || 'Item #' + it.itemId} (${it.qtyRequested || 0} ${it.item?.unit || 'unit'})`).join('\n');
        }

        const staffTitle = `Pesanan Baru: ${order.code}`;
        const staffMessage = `Pesanan baru masuk dari ${order.requesterName} (${order.requesterUnit || 'Umum'}) sebanyak ${itemCount} jenis barang.`;

        const waMsg = `📦 *PESANAN BARANG GUDANG & LOGISTIK BARU*\n\nKode: *${order.code}*\nPemohon: *${order.requesterName}*\nUnit: *${order.requesterUnit || 'Umum'}*\nJumlah Barang: *${itemCount} macam*\nTanggal: ${new Date(order.date || Date.now()).toLocaleDateString('id-ID')}\n\n*Rincian Barang:*\n${itemsSummary || `${itemCount} macam barang`}\n\nSilakan buka sistem Manajemen Aset untuk menindaklanjuti:\n${process.env.CLIENT_URL || 'https://sarpras.dareliman.or.id'}/inventory/pesanan`;

        for (const staff of staffUsers) {
            // In-app notification
            createNotification(staff.id, staffTitle, staffMessage, 'INFO', link).catch(err =>
                console.warn(`[Inventory Notif] Gagal in-app ke staff ${staff.id}:`, err.message)
            );
            // Web Push notification
            sendPushToUser(staff.id, staffTitle, staffMessage, link).catch(err =>
                console.warn(`[Inventory Push] Gagal push ke staff ${staff.id}:`, err.message)
            );
            // WhatsApp message
            if (staff.phone) {
                whatsappService.sendMessage(staff.phone, waMsg).catch(err =>
                    console.warn(`[Inventory WA] Gagal WA ke staff ${staff.phone}:`, err.message)
                );
            }
        }
        sendToSarprasGroup(waMsg).catch(() => {});

        // Konfirmasi notifikasi kepada user pemohon
        if (order.createdById) {
            const userTitle = `Pesanan Berhasil Diajukan: ${order.code}`;
            const userMsg = `Pesanan barang ${order.code} berhasil diajukan dan sedang menunggu proses dari Staff Gudang dan Logistik.`;
            createNotification(order.createdById, userTitle, userMsg, 'SUCCESS', link).catch(() => {});
            sendPushToUser(order.createdById, userTitle, userMsg, link).catch(() => {});

            const userPhone = requesterUser?.phone || order.createdBy?.phone;
            if (userPhone) {
                const waUserMsg = `Halo *${order.requesterName}*,\n\nPesanan barang Anda *${order.code}* berhasil diajukan ke Staff Gudang dan Logistik. Anda akan menerima notifikasi setiap ada pembaruan detail pesanan.`;
                whatsappService.sendMessage(userPhone, waUserMsg).catch(() => {});
            }
        }
    } catch (e) {
        console.error('[Inventory Notif Error] notifyStaffGudangNewOrder:', e.message);
    }
};

// 2. Notifikasi ketika user mengklik / meninjau pesanan
const notifyOrderClick = async (order, viewerUser) => {
    if (!order || !viewerUser) return;
    try {
        const orderCode = order.code;
        const requesterId = order.createdById;
        const viewerId = viewerUser.id;
        const viewerName = viewerUser.name || viewerUser.username || 'Pengguna';
        const link = `/inventory/pesanan`;
        const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);

        // Jika viewer adalah pemohon sendiri
        if (viewerId === requesterId) {
            const recentNotif = await prisma.notification.findFirst({
                where: {
                    userId: viewerId,
                    createdAt: { gte: tenMinutesAgo },
                    title: { contains: 'Meninjau Pesanan' },
                    message: { contains: orderCode }
                }
            });

            if (!recentNotif) {
                const title = `Meninjau Pesanan: ${orderCode}`;
                const body = `Anda sedang membuka rincian pesanan ${orderCode}. Status saat ini: ${order.status || 'PENDING'}.`;
                await createNotification(viewerId, title, body, 'INFO', link);
                await sendPushToUser(viewerId, title, body, link);
            }
        } else {
            // Jika viewer adalah staff / admin -> beri tahu pemohon bahwa pesanannya sedang dibuka & ditinjau
            if (requesterId) {
                const recentReqNotif = await prisma.notification.findFirst({
                    where: {
                        userId: requesterId,
                        createdAt: { gte: tenMinutesAgo },
                        title: { contains: 'Pesanan Sedang Ditinjau' },
                        message: { contains: orderCode }
                    }
                });

                if (!recentReqNotif) {
                    const title = `Pesanan Sedang Ditinjau: ${orderCode}`;
                    const body = `Pesanan barang Anda (${orderCode}) sedang dibuka dan ditinjau oleh ${viewerName}.`;
                    await createNotification(requesterId, title, body, 'INFO', link);
                    await sendPushToUser(requesterId, title, body, link);
                }
            }

            // Notifikasi konfirmasi kepada viewer
            const recentViewerNotif = await prisma.notification.findFirst({
                where: {
                    userId: viewerId,
                    createdAt: { gte: tenMinutesAgo },
                    title: { contains: 'Membuka Pesanan' },
                    message: { contains: orderCode }
                }
            });

            if (!recentViewerNotif) {
                const title = `Membuka Pesanan: ${orderCode}`;
                const body = `Anda membuka rincian pesanan ${orderCode} milik ${order.requesterName} (${order.requesterUnit || 'Umum'}).`;
                await createNotification(viewerId, title, body, 'INFO', link);
            }
        }
    } catch (e) {
        console.error('[Inventory Notif Error] notifyOrderClick:', e.message);
    }
};

// 3. Notifikasi setiap ada update detail pesanan kepada user
const notifyOrderUpdate = async (orderId, updateType, details = {}) => {
    try {
        const order = await prisma.invOrder.findUnique({
            where: { id: orderId },
            include: {
                createdBy: { select: { id: true, name: true, phone: true } },
                items: { include: { item: true } }
            }
        });

        if (!order || !order.createdById) return;

        const link = `/inventory/pesanan`;
        const requesterId = order.createdById;
        const requesterPhone = order.createdBy?.phone;
        const orderCode = order.code;

        let title = `Pembaruan Pesanan: ${orderCode}`;
        let message = `Rincian pesanan barang Anda (${orderCode}) telah diperbarui.`;
        let notifType = 'INFO';
        let waText = '';

        if (updateType === 'STATUS') {
            const statusLabels = {
                'PENDING': 'Menunggu Persetujuan',
                'APPROVED': 'Disetujui',
                'PROCESS': 'Sedang Diproses di Gudang',
                'COMPLETED': 'Selesai / Barang Diterima',
                'REJECTED': 'Ditolak'
            };
            const label = statusLabels[details.status] || details.status;
            notifType = details.status === 'COMPLETED' || details.status === 'APPROVED' ? 'SUCCESS' : (details.status === 'REJECTED' ? 'WARNING' : 'INFO');
            title = `Status Pesanan Diperbarui: ${orderCode}`;
            message = `Pesanan barang ${orderCode} telah diperbarui ke status "${label}".`;
            if (details.note) {
                message += ` Catatan: ${details.note}`;
            }

            waText = `📢 *UPDATE STATUS PESANAN GUDANG*\n\nHalo *${order.requesterName}*,\n\nPesanan barang Anda *${orderCode}* telah diperbarui:\nStatus: *${label}*\n${details.note ? `Catatan: ${details.note}\n` : ''}\nSilakan periksa detail pesanan di sistem Manajemen Aset:\n${process.env.CLIENT_URL || 'https://sarpras.dareliman.or.id'}/inventory/pesanan`;
        } else if (updateType === 'PAYMENT') {
            const isPaid = details.paymentStatus === 'PAID';
            const isPartial = details.paymentStatus === 'PARTIAL';
            notifType = isPaid ? 'SUCCESS' : 'INFO';
            title = isPaid 
                ? `Pembayaran Lunas: ${orderCode}` 
                : (isPartial ? `Pembayaran Sebagian: ${orderCode}` : `Update Pembayaran: ${orderCode}`);
            message = isPaid 
                ? `Faktur pesanan ${orderCode} telah ditandai LUNAS via ${details.paymentMethod || 'Tunai/Kasir'}. Terima kasih!`
                : (isPartial 
                    ? `Faktur pesanan ${orderCode} telah dibayar sebagian sebesar Rp ${Number(details.paidAmount || 0).toLocaleString('id-ID')}.${details.dueDate ? ` Batas pelunasan (jatuh tempo): ${new Date(details.dueDate).toLocaleDateString('id-ID')}.` : ''}`
                    : `Faktur pesanan ${orderCode} berstatus BELUM LUNAS.${details.dueDate ? ` Jatuh tempo: ${new Date(details.dueDate).toLocaleDateString('id-ID')}.` : ''}`);
            if (details.paymentNote) {
                message += ` Catatan: ${details.paymentNote}`;
            }

            waText = `💳 *UPDATE PEMBAYARAN PESANAN GUDANG*\n\nHalo *${order.requesterName}*,\n\nKode Pesanan: *${orderCode}*\nStatus Pembayaran: *${isPaid ? '✓ LUNAS' : (isPartial ? '⚡ SEBAGIAN (PARSIAL)' : '⏳ BELUM LUNAS')}*\n${isPartial && details.paidAmount ? `Jumlah Dibayar: Rp ${Number(details.paidAmount).toLocaleString('id-ID')}\n` : ''}${isPaid || isPartial ? `Metode: ${details.paymentMethod || 'Tunai/Kasir'}\n` : ''}${details.dueDate ? `Jatuh Tempo: ${new Date(details.dueDate).toLocaleDateString('id-ID')}\n` : ''}${details.paymentNote ? `Catatan: ${details.paymentNote}\n` : ''}\nTerima kasih atas kerja samanya.`;
        } else if (updateType === 'SIGNATURE') {
            const sigType = details.type;
            const action = details.action;
            const signerName = details.signerName;

            if (sigType === 'kabid') {
                if (action === 'RESET') {
                    title = `ACC Dibatalkan: ${orderCode}`;
                    message = `Pengesahan ACC Kepala Bidang Sarana untuk pesanan ${orderCode} telah dibatalkan.`;
                    notifType = 'WARNING';
                } else {
                    title = `Dokumen Di-ACC Resmi: ${orderCode}`;
                    message = `Faktur pesanan ${orderCode} telah resmi di-ACC & disahkan oleh Kepala Bidang Sarana. Dokumen siap dicetak.`;
                    notifType = 'SUCCESS';
                    waText = `✍️ *ACC RESMI KEPALA BIDANG SARANA*\n\nHalo *${order.requesterName}*,\n\nFaktur pesanan barang Anda *${orderCode}* telah *di-ACC & Disahkan* oleh Kepala Bidang Sarana.\nDokumen resmi nota & BAST sudah siap dicetak atau diunduh di sistem Manajemen Aset.`;
                }
            } else if (sigType === 'deliverer') {
                if (action === 'RESET') {
                    title = `Tanda Tangan Penyerah Dihapus: ${orderCode}`;
                    message = `Tanda tangan petugas penyerah barang pada pesanan ${orderCode} telah dihapus.`;
                } else {
                    title = `Serah Terima Ditandatangani: ${orderCode}`;
                    message = `Petugas Gudang (${signerName || 'Petugas Logistik'}) telah menandatangani penyerahan barang ${orderCode}.`;
                    notifType = 'INFO';
                }
            } else if (sigType === 'requester') {
                if (action === 'RESET') {
                    title = `Tanda Tangan Pemohon Dihapus: ${orderCode}`;
                    message = `Tanda tangan pemohon barang pada pesanan ${orderCode} telah dihapus.`;
                } else {
                    title = `Tanda Tangan Pemohon Tersimpan: ${orderCode}`;
                    message = `Tanda tangan pemohon barang pada pesanan ${orderCode} berhasil disimpan.`;
                    notifType = 'SUCCESS';
                }
            }
        }

        // Send in-app notification
        createNotification(requesterId, title, message, notifType, link).catch(err =>
            console.warn(`[Inventory Notif] Gagal in-app ke user ${requesterId}:`, err.message)
        );

        // Send web push notification
        sendPushToUser(requesterId, title, message, link).catch(err =>
            console.warn(`[Inventory Push] Gagal push ke user ${requesterId}:`, err.message)
        );

        // Send WhatsApp if applicable
        if (waText && requesterPhone) {
            whatsappService.sendMessage(requesterPhone, waText).catch(err =>
                console.warn(`[Inventory WA] Gagal WA ke user ${requesterPhone}:`, err.message)
            );
        }
    } catch (e) {
        console.error('[Inventory Notif Error] notifyOrderUpdate:', e.message);
    }
};

// Helper to parse order note, metadata, payment, and signatures
const parseOrderSignatures = (order) => {
    if (!order) return order;
    let displayNote = order.note || '';
    let dueDate = null;
    let paymentStatus = 'UNPAID';
    let paidAmount = 0;
    let paidAt = null;
    let paymentMethod = null;
    let paymentNote = null;
    let paymentUpdatedBy = null;
    let paymentHistory = [];
    let receiverName = null;
    let receiverPosition = null;
    let itemPrices = null;
    let totalAmount = null;
    let signatures = {
        requester: null,
        deliverer: null,
        kabid: null
    };

    let bastNumber = null;
    let bastUuid = null;
    let bastDocId = null;
    let bastDate = null;
    let warehouseAllocations = null;

    if (order.note) {
        try {
            if (typeof order.note === 'string' && order.note.trim().startsWith('{')) {
                const parsed = JSON.parse(order.note);
                displayNote = parsed.note !== undefined ? parsed.note : (parsed.text || '');
                dueDate = parsed.dueDate || null;
                paymentStatus = parsed.paymentStatus || 'UNPAID';
                totalAmount = parsed.totalAmount !== undefined && parsed.totalAmount !== null ? Number(parsed.totalAmount) : null;
                paidAmount = parsed.paidAmount !== undefined 
                    ? Number(parsed.paidAmount) 
                    : (paymentStatus === 'PAID' ? (totalAmount || 0) : 0);
                paidAt = parsed.paidAt || null;
                paymentMethod = parsed.paymentMethod || null;
                paymentNote = parsed.paymentNote || null;
                paymentUpdatedBy = parsed.paymentUpdatedBy || null;
                paymentHistory = Array.isArray(parsed.paymentHistory) ? parsed.paymentHistory : [];
                receiverName = parsed.receiverName || null;
                receiverPosition = parsed.receiverPosition || null;
                itemPrices = parsed.itemPrices || null;
                signatures = {
                    requester: parsed.signatures?.requester || null,
                    deliverer: parsed.signatures?.deliverer || null,
                    kabid: parsed.signatures?.kabid || null
                };
                bastNumber = parsed.bastNumber || parsed.signatures?.kabid?.bastNumber || null;
                bastUuid = parsed.bastUuid || parsed.signatures?.kabid?.bastUuid || null;
                bastDocId = parsed.bastDocId || parsed.signatures?.kabid?.bastDocId || null;
                bastDate = parsed.bastDate || parsed.signatures?.requester?.signedAt || null;
                warehouseAllocations = parsed.warehouseAllocations || null;
            }
        } catch (e) {
            displayNote = order.note;
        }
    }

    let items = order.items;
    if (items && Array.isArray(items)) {
        items = items.map(it => {
            const snapPrice = (itemPrices && (itemPrices[it.itemId] !== undefined || itemPrices[it.id] !== undefined))
                ? Number(itemPrices[it.itemId] !== undefined ? itemPrices[it.itemId] : itemPrices[it.id])
                : null;
            return {
                ...it,
                priceSnapshot: snapPrice,
                sellingPriceSnapshot: snapPrice
            };
        });
    }

    return {
        ...order,
        displayNote,
        dueDate,
        paymentStatus,
        paidAmount,
        paidAt,
        paymentMethod,
        paymentNote,
        paymentUpdatedBy,
        paymentHistory,
        receiverName,
        receiverPosition,
        signatures,
        itemPrices,
        totalAmount,
        bastNumber,
        bastUuid,
        bastDocId,
        bastDate,
        warehouseAllocations,
        items
    };
};

exports.getOrders = async (req, res) => {
    const { status, paymentStatus } = req.query;
    try {
        const user = req.user;
        const isAdmin = user && ['SUPER_ADMIN', 'ADMIN_ASET'].includes(user.role);

        const where = status ? { status } : {};

        // 3. User selain admin aset dan super admin, hanya bisa melihat semua pesanan dari unit nya
        if (!isAdmin && user) {
            const userProfile = await prisma.user.findUnique({
                where: { id: user.id },
                select: { id: true, unitId: true, unit: { select: { id: true, name: true } } }
            });

            const unitId = userProfile?.unitId || user.unitId;
            const unitName = userProfile?.unit?.name;

            const unitConditions = [
                { createdById: user.id }
            ];

            if (unitId) {
                unitConditions.push({ createdBy: { unitId: unitId } });
            }

            if (unitName) {
                unitConditions.push({ requesterUnit: { contains: unitName } });
            }

            where.AND = [
                ...(where.AND || []),
                { OR: unitConditions }
            ];
        }

        const orders = await prisma.invOrder.findMany({
            where,
            include: {
                items: { include: { item: { include: { category: true } } } },
                createdBy: { select: { id: true, name: true, username: true, unitId: true } }
            },
            orderBy: { date: 'desc' }
        });

        const staffGudangList = await getStaffGudangDanLogistikUsers();
        const staffGudangUser = staffGudangList[0] || null;
        const kabidUser = await getKabidSaranaUser();
        let parsedOrders = orders.map(ord => {
            const p = parseOrderSignatures(ord);
            p.defaultDelivererName = staffGudangUser?.name || null;
            p.defaultDelivererPosition = staffGudangUser?.position || null;
            p.defaultKabidName = kabidUser?.name || null;
            p.defaultKabidPosition = kabidUser?.position || 'Kepala Bidang Sarana';
            return p;
        });
        if (paymentStatus) {
            if (paymentStatus === 'OVERDUE') {
                const now = new Date();
                parsedOrders = parsedOrders.filter(o => o.paymentStatus !== 'PAID' && o.dueDate && new Date(o.dueDate) < now);
            } else if (paymentStatus === 'PARTIAL') {
                parsedOrders = parsedOrders.filter(o => o.paymentStatus === 'PARTIAL');
            } else if (paymentStatus === 'UNPAID') {
                parsedOrders = parsedOrders.filter(o => o.paymentStatus === 'UNPAID');
            } else {
                parsedOrders = parsedOrders.filter(o => o.paymentStatus === paymentStatus);
            }
        }
        res.json(parsedOrders);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.getStaffGudang = async (req, res) => {
    try {
        const staffUsers = await getStaffGudangDanLogistikUsers();
        const kabidUser = await getKabidSaranaUser();
        res.json({
            staff: staffUsers,
            defaultStaff: staffUsers[0] || null,
            kabid: kabidUser,
            defaultKabid: kabidUser || null
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
};

exports.getOrderById = async (req, res) => {
    const { id } = req.params;
    try {
        const order = await prisma.invOrder.findFirst({
            where: {
                OR: [
                    { id: isNaN(parseInt(id)) ? -1 : parseInt(id) },
                    { code: id }
                ]
            },
            include: {
                items: {
                    include: {
                        item: {
                            include: { category: true }
                        }
                    }
                },
                createdBy: { select: { id: true, name: true, username: true, phone: true, unitId: true } }
            }
        });
        if (!order) return res.status(404).json({ error: 'Invoice pesanan gudang tidak ditemukan' });

        // Pemeriksaan hak akses pesanan untuk user non-admin
        if (req.user) {
            const user = req.user;
            const isAdmin = ['SUPER_ADMIN', 'ADMIN_ASET'].includes(user.role);

            if (!isAdmin) {
                const userProfile = await prisma.user.findUnique({
                    where: { id: user.id },
                    select: { id: true, unitId: true, unit: { select: { id: true, name: true } } }
                });

                const unitId = userProfile?.unitId || user.unitId;
                const unitName = (userProfile?.unit?.name || '').toLowerCase();
                const reqUnit = (order.requesterUnit || '').toLowerCase();

                const isCreator = order.createdById === user.id;
                const isSameUnitId = unitId && order.createdBy?.unitId === unitId;
                const isSameUnitName = unitName && reqUnit && reqUnit.includes(unitName);

                if (!isCreator && !isSameUnitId && !isSameUnitName) {
                    return res.status(403).json({ error: 'Akses Ditolak: Anda hanya dapat mengakses pesanan dari unit kerja Anda.' });
                }
            }

            // 2. Notifikasi saat pesanan diklik / ditinjau oleh user
            notifyOrderClick(order, req.user);
        }

        const staffGudangList = await getStaffGudangDanLogistikUsers();
        const staffGudangUser = staffGudangList[0] || null;
        const kabidUser = await getKabidSaranaUser();
        const parsed = parseOrderSignatures(order);
        parsed.defaultDelivererName = staffGudangUser?.name || null;
        parsed.defaultDelivererPosition = staffGudangUser?.position || null;
        parsed.defaultKabidName = kabidUser?.name || null;
        parsed.defaultKabidPosition = kabidUser?.position || 'Kepala Bidang Sarana';

        // Auto-sync backfill for orders already approved by Kabid
        if (parsed.signatures?.kabid?.approved && (!parsed.bastNumber || !parsed.signatures.kabid.bastUuid)) {
            try {
                let officeDoc = await prisma.officeDocument.findFirst({
                    where: { referenceNumber: order.code }
                });

                let bastNumber = officeDoc?.number || parsed.bastNumber;
                if (!bastNumber) {
                    bastNumber = await generateDocumentNumber('BAST', 'BAST');
                }

                const signedDate = parsed.signatures.kabid.signedAt ? new Date(parsed.signatures.kabid.signedAt) : new Date();
                const bastDocDate = parsed.signatures.requester?.signedAt ? new Date(parsed.signatures.requester.signedAt) : signedDate;

                const bastItems = (order.items || []).map(it => ({
                    name: it.item?.name || 'Barang Logistik',
                    spec: it.item?.code ? `${it.item.code} (${it.item?.category?.name || 'Logistik'})` : (it.item?.category?.name || '-'),
                    qty: it.qtyDelivered ?? (it.qtyApproved ?? it.qtyRequested),
                    condition: 'Baik & Lengkap'
                }));

                const contentObj = {
                    location: 'Kantor Bagian Gudang dan Logistik Yayasan Dar el-Iman Padang',
                    items: bastItems,
                    orderCode: order.code,
                    orderId: order.id,
                    pembukaan: `Pada hari ini, bertempat di Kantor Bagian Gudang dan Logistik Yayasan Dar el-Iman Padang, telah dilaksanakan serah terima barang permohonan logistik antara pihak-pihak terkait.`,
                    penutup: 'Demikian Berita Acara Serah Terima (BAST) ini dibuat dan ditandatangani oleh para pihak dengan sadar dan tanpa paksaan dari pihak manapun.'
                };

                if (officeDoc) {
                    officeDoc = await prisma.officeDocument.update({
                        where: { id: officeDoc.id },
                        data: {
                            type: 'SURAT_KELUAR',
                            category: 'BAST',
                            status: 'SIGNED',
                            number: bastNumber,
                            date: bastDocDate,
                            signedById: kabidUser?.id || order.createdById,
                            signedAt: signedDate,
                            party1Name: parsed.signatures.deliverer?.name || 'Staff Gudang dan Logistik',
                            party1Title: 'Staff Gudang dan Logistik',
                            party1Org: 'Bidang Sarana',
                            party1SignedAt: parsed.signatures.deliverer?.signedAt ? new Date(parsed.signatures.deliverer.signedAt) : signedDate,
                            party2Name: parsed.signatures.requester?.name || order.requesterName || 'Pemohon',
                            party2Title: 'Pemohon Barang Logistik',
                            party2Org: order.requesterUnit || 'Unit Pemohon',
                            party2SignedAt: parsed.signatures.requester?.signedAt ? new Date(parsed.signatures.requester.signedAt) : null,
                            content: JSON.stringify(contentObj),
                            qrCodeData: officeDoc.uuid
                        }
                    });
                } else {
                    officeDoc = await prisma.officeDocument.create({
                        data: {
                            type: 'SURAT_KELUAR',
                            category: 'BAST',
                            subject: `Berita Acara Serah Terima Barang (BAST) - ${order.code} (${order.requesterUnit || order.requesterName})`,
                            number: bastNumber,
                            date: bastDocDate,
                            referenceNumber: order.code,
                            authorId: order.createdById || kabidUser?.id,
                            status: 'SIGNED',
                            signedById: kabidUser?.id,
                            signedAt: signedDate,
                            party1Name: parsed.signatures.deliverer?.name || 'Staff Gudang dan Logistik',
                            party1Title: 'Staff Gudang dan Logistik',
                            party1Org: 'Bidang Sarana',
                            party1SignedAt: parsed.signatures.deliverer?.signedAt ? new Date(parsed.signatures.deliverer.signedAt) : signedDate,
                            party2Name: parsed.signatures.requester?.name || order.requesterName || 'Pemohon',
                            party2Title: 'Pemohon Barang Logistik',
                            party2Org: order.requesterUnit || 'Unit Pemohon',
                            party2SignedAt: parsed.signatures.requester?.signedAt ? new Date(parsed.signatures.requester.signedAt) : null,
                            content: JSON.stringify(contentObj),
                        }
                    });
                    officeDoc = await prisma.officeDocument.update({
                        where: { id: officeDoc.id },
                        data: { qrCodeData: officeDoc.uuid }
                    });
                }

                parsed.signatures.kabid.bastNumber = officeDoc.number;
                parsed.signatures.kabid.bastUuid = officeDoc.uuid;
                parsed.signatures.kabid.bastDocId = officeDoc.id;
                parsed.bastNumber = officeDoc.number;
                parsed.bastUuid = officeDoc.uuid;
                parsed.bastDocId = officeDoc.id;

                let noteObj = {};
                try {
                    if (order.note && order.note.trim().startsWith('{')) {
                        noteObj = JSON.parse(order.note);
                    }
                } catch(e) {}
                noteObj.bastNumber = officeDoc.number;
                noteObj.bastUuid = officeDoc.uuid;
                noteObj.bastDocId = officeDoc.id;
                if (!noteObj.signatures) noteObj.signatures = {};
                noteObj.signatures.kabid = parsed.signatures.kabid;

                await prisma.invOrder.update({
                    where: { id: order.id },
                    data: { note: JSON.stringify(noteObj) }
                });
            } catch (syncErr) {
                console.error('Error auto-syncing BAST to OfficeDocument in getOrderById:', syncErr);
            }
        }

        res.json(parsed);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.createOrder = async (req, res) => {
    const { requesterName, requesterUnit, date, note, items, dueDate } = req.body;
    try {
        if (!items || items.length === 0) return res.status(400).json({ error: 'Pilih minimal satu barang.' });
        
        const code = await generateOrderCode();

        // Build snapshot of item prices at the time of order creation
        const itemPricesMap = {};
        if (req.body.itemPrices && typeof req.body.itemPrices === 'object') {
            Object.assign(itemPricesMap, req.body.itemPrices);
        }
        for (const it of items) {
            const itId = parseInt(it.itemId);
            if (it.price !== undefined && it.price !== null && !isNaN(Number(it.price))) {
                itemPricesMap[itId] = Number(it.price);
            }
        }
        const missingIds = items.map(i => parseInt(i.itemId)).filter(id => itemPricesMap[id] === undefined);
        if (missingIds.length > 0) {
            const dbItems = await prisma.invItem.findMany({
                where: { id: { in: missingIds } },
                select: { id: true, price: true, sellingPrice: true }
            });
            for (const d of dbItems) {
                itemPricesMap[d.id] = (d.sellingPrice !== null && d.sellingPrice !== undefined && Number(d.sellingPrice) > 0)
                    ? Number(d.sellingPrice)
                    : Number(d.price || 0);
            }
        }

        const calculatedTotal = (req.body.totalAmount !== undefined && !isNaN(Number(req.body.totalAmount)))
            ? Number(req.body.totalAmount)
            : items.reduce((acc, it) => {
                const p = itemPricesMap[parseInt(it.itemId)] || 0;
                const q = parseInt(it.qtyRequested) || 0;
                return acc + (p * q);
            }, 0);
        
        const notePayload = JSON.stringify({
            note: typeof note === 'string' ? note : '',
            dueDate: dueDate || null,
            paymentStatus: 'UNPAID',
            paidAt: null,
            paymentMethod: null,
            paymentNote: null,
            signatures: { requester: null, deliverer: null, kabid: null },
            itemPrices: itemPricesMap,
            totalAmount: calculatedTotal
        });

        const order = await prisma.invOrder.create({
            data: {
                code, requesterName, requesterUnit,
                note: notePayload,
                date: date ? new Date(date) : new Date(),
                createdById: req.user.id,
                items: {
                    create: items.map(item => ({
                        itemId: parseInt(item.itemId),
                        qtyRequested: parseInt(item.qtyRequested),
                        note: item.note
                    }))
                }
            },
            include: {
                items: { include: { item: true } },
                createdBy: { select: { id: true, name: true, username: true, phone: true } }
            }
        });
        
        // 1. Notifikasi pesanan baru dikirim ke Staff Gudang dan Logistik & konfirmasi ke user pemohon
        notifyStaffGudangNewOrder(order, items, req.user);

        res.json(parseOrderSignatures(order));
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.updateOrderStatus = async (req, res) => {
    const { id } = req.params;
    const { status, note, approvedItems, warehouseId, warehouseAllocations } = req.body; // approvedItems: array of { orderItemId, qtyApproved, allocations }
    
    try {
        const order = await prisma.invOrder.findUnique({ 
            where: { id: parseInt(id) }, 
            include: { 
                items: { 
                    include: { item: true } 
                } 
            } 
        });
        if (!order) return res.status(404).json({ error: 'Order tidak ditemukan' });
        
        const result = await prisma.$transaction(async (tx) => {
            const finalAllocationsRecord = {};

            // Jika memproses menjadi COMPLETED, kita harus memotong stok di warehouse(s) yang dipilih
            if (status === 'COMPLETED' && order.status !== 'COMPLETED') {
                const txCode = await generateTxCode();

                // Ambil info nama gudang untuk deskripsi transaksi
                const allWhs = await tx.uniformWarehouse.findMany({ select: { id: true, name: true } });
                const whMap = {};
                allWhs.forEach(w => { whMap[w.id] = w.name; });
                
                // Lakukan pemotongan stok & catat transaksi untuk setiap item yang di-approve
                for (const item of order.items) {
                    const approvedQty = approvedItems?.find(ai => ai.orderItemId === item.id)?.qtyApproved ?? item.qtyApproved;
                    
                    if (approvedQty > 0) {
                        // Cari alokasi untuk item ini (dari approvedItems[x].allocations atau warehouseAllocations[itemId])
                        let rawAllocations = null;
                        const aiObj = approvedItems?.find(ai => ai.orderItemId === item.id);
                        if (aiObj && Array.isArray(aiObj.allocations) && aiObj.allocations.length > 0) {
                            rawAllocations = aiObj.allocations;
                        } else if (warehouseAllocations && Array.isArray(warehouseAllocations[item.id]) && warehouseAllocations[item.id].length > 0) {
                            rawAllocations = warehouseAllocations[item.id];
                        }

                        // Filter dan normalisasi alokasi
                        let validAllocations = [];
                        if (rawAllocations && Array.isArray(rawAllocations)) {
                            validAllocations = rawAllocations
                                .map(a => ({
                                    warehouseId: parseInt(a.warehouseId),
                                    quantity: parseInt(a.quantity) || 0
                                }))
                                .filter(a => !isNaN(a.warehouseId) && a.warehouseId > 0 && a.quantity > 0);
                        }

                        // Fallback ke warehouseId tunggal jika tidak ada multi-alokasi
                        if (validAllocations.length === 0) {
                            if (!warehouseId) {
                                throw new Error(`Pilih gudang sumber pengeluaran untuk barang "${item.item?.name || 'Item #' + item.itemId}".`);
                            }
                            validAllocations = [{
                                warehouseId: parseInt(warehouseId),
                                quantity: approvedQty
                            }];
                        }

                        // Validasi total kuantitas alokasi harus sesuai dengan approvedQty
                        const totalAllocated = validAllocations.reduce((sum, a) => sum + a.quantity, 0);
                        if (totalAllocated !== approvedQty) {
                            throw new Error(`Total alokasi gudang untuk barang "${item.item?.name || 'Item #' + item.itemId}" (${totalAllocated}) belum sesuai dengan jumlah yang disetujui (${approvedQty}).`);
                        }

                        // Simpan rincian alokasi untuk dicatat di metadata order
                        finalAllocationsRecord[item.id] = validAllocations.map(a => ({
                            warehouseId: a.warehouseId,
                            warehouseName: whMap[a.warehouseId] || `Gudang ID ${a.warehouseId}`,
                            quantity: a.quantity
                        }));

                        // Proses pemotongan stok dan catat transaksi OUT per gudang
                        for (let aIdx = 0; aIdx < validAllocations.length; aIdx++) {
                            const alloc = validAllocations[aIdx];
                            const whName = whMap[alloc.warehouseId] || `Gudang ID ${alloc.warehouseId}`;

                            // Cek stok di gudang ini
                            const stock = await tx.invStock.findUnique({
                                where: { itemId_warehouseId: { itemId: item.itemId, warehouseId: alloc.warehouseId } }
                            });
                            
                            if (!stock || stock.quantity < alloc.quantity) {
                                const currentStock = stock ? stock.quantity : 0;
                                throw new Error(`Stok barang "${item.item?.name || 'Item #' + item.itemId}" tidak mencukupi di ${whName}. Tersedia: ${currentStock}, Dibutuhkan: ${alloc.quantity}.`);
                            }

                            // Potong stok
                            await tx.invStock.update({
                                where: { itemId_warehouseId: { itemId: item.itemId, warehouseId: alloc.warehouseId } },
                                data: { quantity: { decrement: alloc.quantity } }
                            });

                            // Catat transaksi OUT
                            const uniqueCode = validAllocations.length > 1
                                ? `${txCode}-${item.id}-${alloc.warehouseId}`
                                : `${txCode}-${item.id}`;

                            await tx.invStockTransaction.create({
                                data: {
                                    code: uniqueCode,
                                    type: 'OUT',
                                    date: new Date(),
                                    itemId: item.itemId,
                                    warehouseId: alloc.warehouseId,
                                    quantity: alloc.quantity,
                                    note: `Pengeluaran pesanan ${order.code} (${whName})`,
                                    createdById: req.user.id
                                }
                            });
                        }

                        // Update OrderItem qtyDelivered
                        await tx.invOrderItem.update({
                            where: { id: item.id },
                            data: { qtyDelivered: approvedQty }
                        });
                    }
                }
            }
            
            // Update items qtyApproved jika ada (saat status = APPROVED atau lainnya)
            if (approvedItems && Array.isArray(approvedItems)) {
                for (const ai of approvedItems) {
                    await tx.invOrderItem.update({
                        where: { id: parseInt(ai.orderItemId) },
                        data: { qtyApproved: parseInt(ai.qtyApproved) }
                    });
                }
            }
            
            // Preserve signatures, payment metadata, itemPrices, totalAmount, and warehouseAllocations in note if exists
            let currentSignatures = {};
            let noteText = note;
            let dueDate = null;
            let paymentStatus = 'UNPAID';
            let paidAt = null;
            let paymentMethod = null;
            let paymentNote = null;
            let paymentUpdatedBy = null;
            let itemPrices = null;
            let totalAmount = null;
            let existingWarehouseAllocations = null;

            if (order.note && typeof order.note === 'string' && order.note.trim().startsWith('{')) {
                try {
                    const parsed = JSON.parse(order.note);
                    currentSignatures = parsed.signatures || {};
                    dueDate = parsed.dueDate || null;
                    paymentStatus = parsed.paymentStatus || 'UNPAID';
                    paidAt = parsed.paidAt || null;
                    paymentMethod = parsed.paymentMethod || null;
                    paymentNote = parsed.paymentNote || null;
                    paymentUpdatedBy = parsed.paymentUpdatedBy || null;
                    itemPrices = parsed.itemPrices || null;
                    totalAmount = parsed.totalAmount || null;
                    existingWarehouseAllocations = parsed.warehouseAllocations || null;
                    if (note === undefined || note === null) {
                        noteText = parsed.note;
                    }
                } catch (e) {}
            }

            const savedAllocations = Object.keys(finalAllocationsRecord).length > 0
                ? finalAllocationsRecord
                : existingWarehouseAllocations;

            let finalNote = noteText !== undefined ? noteText : order.note;
            if (Object.keys(currentSignatures).length > 0 || dueDate || paymentStatus || paidAt || paymentMethod || paymentNote || itemPrices || totalAmount || savedAllocations) {
                finalNote = JSON.stringify({
                    note: noteText !== undefined ? noteText : (order.displayNote || ''),
                    dueDate,
                    paymentStatus,
                    paidAt,
                    paymentMethod,
                    paymentNote,
                    paymentUpdatedBy,
                    signatures: currentSignatures,
                    itemPrices,
                    totalAmount,
                    warehouseAllocations: savedAllocations
                });
            }

            // Update status & note
            const updatedOrder = await tx.invOrder.update({
                where: { id: parseInt(id) },
                data: { status, note: finalNote }
            });
            
            return updatedOrder;
        });
        
        // 3. Notifikasi update status pesanan kepada user pemohon
        notifyOrderUpdate(parseInt(id), 'STATUS', { status, note, approvedItems });

        res.json(parseOrderSignatures(result));
    } catch (e) { res.status(500).json({ error: e.message }); }
};

// ==========================================
// TANDA TANGAN & ACC RESMI INVOICE GUDANG
// ==========================================
exports.updateOrderSignatures = async (req, res) => {
    const { id } = req.params;
    const { type, signatureData, signerName, action } = req.body;
    // type: 'requester' | 'deliverer' | 'kabid'
    // action: 'SIGN' | 'RESET'

    try {
        const order = await prisma.invOrder.findFirst({
            where: {
                OR: [
                    { id: isNaN(parseInt(id)) ? -1 : parseInt(id) },
                    { code: id }
                ]
            }
        });

        if (!order) return res.status(404).json({ error: 'Order tidak ditemukan' });

        let currentNoteText = '';
        let currentSignatures = { requester: null, deliverer: null, kabid: null };
        let dueDate = null;
        let paymentStatus = 'UNPAID';
        let paidAt = null;
        let paymentMethod = null;
        let paymentNote = null;
        let paymentUpdatedBy = null;
        let parsedMeta = {};

        if (order.note) {
            try {
                if (typeof order.note === 'string' && order.note.trim().startsWith('{')) {
                    const parsed = JSON.parse(order.note);
                    parsedMeta = parsed;
                    currentNoteText = parsed.note !== undefined ? parsed.note : (parsed.text || '');
                    currentSignatures = { ...currentSignatures, ...(parsed.signatures || {}) };
                    dueDate = parsed.dueDate || null;
                    paymentStatus = parsed.paymentStatus || 'UNPAID';
                    paidAt = parsed.paidAt || null;
                    paymentMethod = parsed.paymentMethod || null;
                    paymentNote = parsed.paymentNote || null;
                    paymentUpdatedBy = parsed.paymentUpdatedBy || null;
                } else {
                    currentNoteText = order.note;
                }
            } catch (e) {
                currentNoteText = order.note;
            }
        }

        // KHUSUS KEPALA BIDANG SARANA: Harus diverifikasi dari akun resmi dengan Position Kepala Bidang Sarana
        if (type === 'kabid') {
            const user = await prisma.user.findUnique({
                where: { id: req.user.id },
                select: { id: true, name: true, position: true, role: true, nip: true, username: true }
            });

            const pos = (user?.position || '').toLowerCase();
            const role = user?.role || '';
            const isAuthorizedKabid = pos.includes('kepala bidang sarana') || 
                                      pos.includes('kabid sarpras') || 
                                      (pos.includes('sarana') && (role === 'SUPER_ADMIN' || role === 'KABID_SARPRAS' || role === 'KEPALA_BIDANG')) ||
                                      role === 'KABID_SARPRAS';

            if (!isAuthorizedKabid) {
                return res.status(403).json({
                    error: 'Akses Ditolak: Hanya akun resmi dengan jabatan Kepala Bidang Sarana yang dapat memberikan ACC tanda tangan dokumen ini.'
                });
            }

            if (action === 'RESET') {
                currentSignatures.kabid = null;
                delete parsedMeta.bastNumber;
                delete parsedMeta.bastUuid;
                delete parsedMeta.bastDocId;
                try {
                    const existingDoc = await prisma.officeDocument.findFirst({
                        where: { referenceNumber: order.code }
                    });
                    if (existingDoc) {
                        await prisma.officeDocument.update({
                            where: { id: existingDoc.id },
                            data: { status: 'DRAFT' }
                        });
                    }
                } catch (docErr) {
                    console.error('Failed to reset office document status to DRAFT:', docErr);
                }
            } else {
                let officeDoc = await prisma.officeDocument.findFirst({
                    where: { referenceNumber: order.code }
                });

                let bastNumber = officeDoc?.number || parsedMeta.bastNumber;
                if (!bastNumber) {
                    bastNumber = await generateDocumentNumber('BAST', 'BAST');
                }

                const orderItemsWithDetails = await prisma.invOrderItem.findMany({
                    where: { orderId: order.id },
                    include: { item: { include: { category: true } } }
                });

                const bastItems = (orderItemsWithDetails || []).map(it => ({
                    name: it.item?.name || 'Barang Logistik',
                    spec: it.item?.code ? `${it.item.code} (${it.item?.category?.name || 'Logistik'})` : (it.item?.category?.name || '-'),
                    qty: it.qtyDelivered ?? (it.qtyApproved ?? it.qtyRequested),
                    condition: 'Baik & Lengkap'
                }));

                const contentObj = {
                    location: 'Kantor Bagian Gudang dan Logistik Yayasan Dar el-Iman Padang',
                    items: bastItems,
                    orderCode: order.code,
                    orderId: order.id,
                    pembukaan: `Pada hari ini, bertempat di Kantor Bagian Gudang dan Logistik Yayasan Dar el-Iman Padang, telah dilaksanakan serah terima barang permohonan logistik antara pihak-pihak terkait.`,
                    penutup: 'Demikian Berita Acara Serah Terima (BAST) ini dibuat dan ditandatangani oleh para pihak dengan sadar dan tanpa paksaan dari pihak manapun.'
                };

                const signedDate = new Date();
                const bastDocDate = currentSignatures.requester?.signedAt ? new Date(currentSignatures.requester.signedAt) : signedDate;

                if (officeDoc) {
                    officeDoc = await prisma.officeDocument.update({
                        where: { id: officeDoc.id },
                        data: {
                            type: 'SURAT_KELUAR',
                            category: 'BAST',
                            status: 'SIGNED',
                            number: bastNumber,
                            date: bastDocDate,
                            signedById: req.user.id,
                            signedAt: signedDate,
                            party1Name: currentSignatures.deliverer?.name || 'Staff Gudang dan Logistik',
                            party1Title: 'Staff Gudang dan Logistik',
                            party1Org: 'Bidang Sarana',
                            party1SignedAt: currentSignatures.deliverer?.signedAt ? new Date(currentSignatures.deliverer.signedAt) : signedDate,
                            party2Name: currentSignatures.requester?.name || order.requesterName || 'Pemohon',
                            party2Title: 'Pemohon Barang Logistik',
                            party2Org: order.requesterUnit || 'Unit Pemohon',
                            party2SignedAt: currentSignatures.requester?.signedAt ? new Date(currentSignatures.requester.signedAt) : null,
                            content: JSON.stringify(contentObj),
                            qrCodeData: officeDoc.uuid
                        }
                    });
                } else {
                    officeDoc = await prisma.officeDocument.create({
                        data: {
                            type: 'SURAT_KELUAR',
                            category: 'BAST',
                            subject: `Berita Acara Serah Terima Barang (BAST) - ${order.code} (${order.requesterUnit || order.requesterName})`,
                            number: bastNumber,
                            date: bastDocDate,
                            referenceNumber: order.code,
                            authorId: order.createdById || req.user.id,
                            status: 'SIGNED',
                            signedById: req.user.id,
                            signedAt: signedDate,
                            party1Name: currentSignatures.deliverer?.name || 'Staff Gudang dan Logistik',
                            party1Title: 'Staff Gudang dan Logistik',
                            party1Org: 'Bidang Sarana',
                            party1SignedAt: currentSignatures.deliverer?.signedAt ? new Date(currentSignatures.deliverer.signedAt) : signedDate,
                            party2Name: currentSignatures.requester?.name || order.requesterName || 'Pemohon',
                            party2Title: 'Pemohon Barang Logistik',
                            party2Org: order.requesterUnit || 'Unit Pemohon',
                            party2SignedAt: currentSignatures.requester?.signedAt ? new Date(currentSignatures.requester.signedAt) : null,
                            content: JSON.stringify(contentObj),
                        }
                    });
                    officeDoc = await prisma.officeDocument.update({
                        where: { id: officeDoc.id },
                        data: { qrCodeData: officeDoc.uuid }
                    });
                }

                currentSignatures.kabid = {
                    approved: true,
                    name: user.name || user.username || 'Kepala Bidang Sarana',
                    position: user.position || 'Kepala Bidang Sarana',
                    nip: user.nip || '-',
                    signedAt: signedDate.toISOString(),
                    signatureData: signatureData || null,
                    bastNumber: officeDoc.number,
                    bastDocId: officeDoc.id,
                    bastUuid: officeDoc.uuid,
                    authHash: `ACC-KABID-SARPRAS-${order.code}-${Date.now().toString(36).toUpperCase()}`
                };

                parsedMeta.bastNumber = officeDoc.number;
                parsedMeta.bastDocId = officeDoc.id;
                parsedMeta.bastUuid = officeDoc.uuid;
            }
        } else if (type === 'requester') {
            const isAdmin = req.user && ['SUPER_ADMIN', 'ADMIN_ASET'].includes(req.user.role);
            if (!isAdmin) {
                const isCreator = order.createdById === req.user.id;
                const userProfile = await prisma.user.findUnique({
                    where: { id: req.user.id },
                    select: { id: true, unitId: true, unit: { select: { id: true, name: true } } }
                });
                const unitId = userProfile?.unitId || req.user.unitId;
                const unitName = (userProfile?.unit?.name || '').toLowerCase();
                const reqUnit = (order.requesterUnit || '').toLowerCase();
                const isSameUnit = (unitId && order.createdBy?.unitId === unitId) || (unitName && reqUnit && reqUnit.includes(unitName));

                if (!isCreator && !isSameUnit) {
                    return res.status(403).json({
                        error: 'Akses Ditolak: Hanya pemohon barang atau perwakilan dari unit bersangkutan yang dapat menandatangani sebagai penerima.'
                    });
                }
            }

            if (action === 'RESET') {
                currentSignatures.requester = null;
                delete parsedMeta.bastDate;
            } else {
                const reqSignedAt = new Date().toISOString();
                currentSignatures.requester = {
                    name: signerName || order.requesterName,
                    signedAt: reqSignedAt,
                    signatureData: signatureData
                };
                parsedMeta.bastDate = reqSignedAt;

                // If OfficeDocument already exists, sync date and party2
                try {
                    const existingDoc = await prisma.officeDocument.findFirst({
                        where: { referenceNumber: order.code }
                    });
                    if (existingDoc) {
                        await prisma.officeDocument.update({
                            where: { id: existingDoc.id },
                            data: {
                                date: new Date(reqSignedAt),
                                party2Name: currentSignatures.requester.name,
                                party2SignedAt: new Date(reqSignedAt)
                            }
                        });
                    }
                } catch (docErr) {
                    console.error('Failed to sync office doc with requester signature:', docErr);
                }
            }
        } else if (type === 'deliverer') {
            const isAdmin = req.user && ['SUPER_ADMIN', 'ADMIN_ASET'].includes(req.user.role);
            const pos = (req.user?.position || '').toLowerCase();
            const isStaffGudang = pos.includes('staff gudang dan logistik') || pos.includes('gudang') || pos.includes('logistik');

            if (!isAdmin && !isStaffGudang) {
                return res.status(403).json({
                    error: 'Akses Ditolak: Hanya Admin Aset, Super Admin, atau Staff Gudang dan Logistik yang dapat menandatangani penyerahan barang.'
                });
            }

            if (action === 'RESET') {
                currentSignatures.deliverer = null;
            } else {
                const delivSignedAt = new Date().toISOString();
                currentSignatures.deliverer = {
                    name: signerName || req.user?.name || req.user?.username || 'Petugas Logistik DEI',
                    signedAt: delivSignedAt,
                    signatureData: signatureData
                };

                try {
                    const existingDoc = await prisma.officeDocument.findFirst({
                        where: { referenceNumber: order.code }
                    });
                    if (existingDoc) {
                        await prisma.officeDocument.update({
                            where: { id: existingDoc.id },
                            data: {
                                party1Name: currentSignatures.deliverer.name,
                                party1SignedAt: new Date(delivSignedAt)
                            }
                        });
                    }
                } catch (docErr) {
                    console.error('Failed to sync office doc with deliverer signature:', docErr);
                }
            }
        } else {
            return res.status(400).json({ error: 'Tipe tanda tangan tidak valid.' });
        }

        const updatedNote = JSON.stringify({
            ...parsedMeta,
            note: currentNoteText,
            dueDate,
            paymentStatus,
            paidAt,
            paymentMethod,
            paymentNote,
            paymentUpdatedBy,
            signatures: currentSignatures
        });

        const updatedOrder = await prisma.invOrder.update({
            where: { id: order.id },
            data: { note: updatedNote },
            include: {
                items: { include: { item: { include: { category: true } } } },
                createdBy: { select: { name: true, username: true } }
            }
        });

        // 3. Notifikasi update tanda tangan/ACC kepada user pemohon
        notifyOrderUpdate(order.id, 'SIGNATURE', { type, action, signerName });

        const staffGudangList = await getStaffGudangDanLogistikUsers();
        const staffGudangUser = staffGudangList[0] || null;
        const kabidUser = await getKabidSaranaUser();
        const parsed = parseOrderSignatures(updatedOrder);
        parsed.defaultDelivererName = staffGudangUser?.name || null;
        parsed.defaultDelivererPosition = staffGudangUser?.position || null;
        parsed.defaultKabidName = kabidUser?.name || null;
        parsed.defaultKabidPosition = kabidUser?.position || 'Kepala Bidang Sarana';

        res.json(parsed);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: e.message });
    }
};

exports.updateOrderSignaturesPublic = async (req, res) => {
    const { id } = req.params;
    const { type, signatureData, signerName, action } = req.body;

    try {
        if (type !== 'requester' && type !== 'deliverer') {
            return res.status(403).json({
                error: 'Akses hanya diizinkan untuk Pihak Penerima atau Petugas Gudang (Penyerah Barang).'
            });
        }

        const order = await prisma.invOrder.findFirst({
            where: {
                OR: [
                    { id: isNaN(parseInt(id)) ? -1 : parseInt(id) },
                    { code: id }
                ]
            }
        });

        if (!order) return res.status(404).json({ error: 'Order tidak ditemukan' });

        let currentNoteText = '';
        let currentSignatures = { requester: null, deliverer: null, kabid: null };
        let dueDate = null;
        let paymentStatus = 'UNPAID';
        let paidAt = null;
        let paymentMethod = null;
        let paymentNote = null;
        let paymentUpdatedBy = null;
        let parsedMeta = {};

        if (order.note) {
            try {
                if (typeof order.note === 'string' && order.note.trim().startsWith('{')) {
                    const parsed = JSON.parse(order.note);
                    parsedMeta = parsed;
                    currentNoteText = parsed.note !== undefined ? parsed.note : (parsed.text || '');
                    currentSignatures = { ...currentSignatures, ...(parsed.signatures || {}) };
                    dueDate = parsed.dueDate || null;
                    paymentStatus = parsed.paymentStatus || 'UNPAID';
                    paidAt = parsed.paidAt || null;
                    paymentMethod = parsed.paymentMethod || null;
                    paymentNote = parsed.paymentNote || null;
                    paymentUpdatedBy = parsed.paymentUpdatedBy || null;
                } else {
                    currentNoteText = order.note;
                }
            } catch (e) {
                currentNoteText = order.note;
            }
        }

        if (type === 'requester') {
            if (action === 'RESET') {
                currentSignatures.requester = null;
                delete parsedMeta.bastDate;
            } else {
                const reqSignedAt = new Date().toISOString();
                currentSignatures.requester = {
                    name: signerName || order.requesterName,
                    signedAt: reqSignedAt,
                    signatureData: signatureData
                };
                parsedMeta.bastDate = reqSignedAt;

                try {
                    const existingDoc = await prisma.officeDocument.findFirst({
                        where: { referenceNumber: order.code }
                    });
                    if (existingDoc) {
                        await prisma.officeDocument.update({
                            where: { id: existingDoc.id },
                            data: {
                                date: new Date(reqSignedAt),
                                party2Name: currentSignatures.requester.name,
                                party2SignedAt: new Date(reqSignedAt)
                            }
                        });
                    }
                } catch (docErr) {
                    console.error('Failed to sync office doc with requester public signature:', docErr);
                }
            }
        } else if (type === 'deliverer') {
            if (action === 'RESET') {
                currentSignatures.deliverer = null;
            } else {
                const delivSignedAt = new Date().toISOString();
                currentSignatures.deliverer = {
                    name: signerName || 'Petugas Logistik DEI',
                    signedAt: delivSignedAt,
                    signatureData: signatureData
                };

                try {
                    const existingDoc = await prisma.officeDocument.findFirst({
                        where: { referenceNumber: order.code }
                    });
                    if (existingDoc) {
                        await prisma.officeDocument.update({
                            where: { id: existingDoc.id },
                            data: {
                                party1Name: currentSignatures.deliverer.name,
                                party1SignedAt: new Date(delivSignedAt)
                            }
                        });
                    }
                } catch (docErr) {
                    console.error('Failed to sync office doc with deliverer public signature:', docErr);
                }
            }
        } else {
            return res.status(400).json({ error: 'Tipe tanda tangan tidak valid.' });
        }

        const updatedNote = JSON.stringify({
            ...parsedMeta,
            note: currentNoteText,
            dueDate,
            paymentStatus,
            paidAt,
            paymentMethod,
            paymentNote,
            paymentUpdatedBy,
            signatures: currentSignatures
        });

        const updatedOrder = await prisma.invOrder.update({
            where: { id: order.id },
            data: { note: updatedNote },
            include: {
                items: { include: { item: { include: { category: true } } } },
                createdBy: { select: { name: true, username: true } }
            }
        });

        // 3. Notifikasi update tanda tangan publik kepada user pemohon
        notifyOrderUpdate(order.id, 'SIGNATURE', { type, action, signerName });

        const staffGudangList = await getStaffGudangDanLogistikUsers();
        const staffGudangUser = staffGudangList[0] || null;
        const kabidUser = await getKabidSaranaUser();
        const parsed = parseOrderSignatures(updatedOrder);
        parsed.defaultDelivererName = staffGudangUser?.name || null;
        parsed.defaultDelivererPosition = staffGudangUser?.position || null;
        parsed.defaultKabidName = kabidUser?.name || null;
        parsed.defaultKabidPosition = kabidUser?.position || 'Kepala Bidang Sarana';

        res.json(parsed);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: e.message });
    }
};

// ==========================================
// STATUS PEMBAYARAN & JATUH TEMPO
// ==========================================
exports.updateOrderPayment = async (req, res) => {
    const { id } = req.params;
    const { paymentStatus, dueDate, paidAt, paymentMethod, paymentNote, paidAmount, newPayment } = req.body;
    // paymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID'

    // 2. User selain admin aset dan super admin tidak diizinkan mengubah status pembayaran (Hanya lihat)
    const isAdmin = req.user && ['SUPER_ADMIN', 'ADMIN_ASET'].includes(req.user.role);
    if (!isAdmin) {
        return res.status(403).json({
            error: 'Akses Ditolak: Hanya Admin Aset dan Super Admin yang memiliki hak mengubah status pembayaran faktur/nota.'
        });
    }

    try {
        const order = await prisma.invOrder.findFirst({
            where: {
                OR: [
                    { id: isNaN(parseInt(id)) ? -1 : parseInt(id) },
                    { code: id }
                ]
            }
        });

        if (!order) return res.status(404).json({ error: 'Order tidak ditemukan' });

        let currentNoteText = '';
        let currentSignatures = { requester: null, deliverer: null, kabid: null };
        let currentDueDate = null;
        let currentPaymentStatus = 'UNPAID';
        let currentPaidAmount = 0;
        let currentPaidAt = null;
        let currentPaymentMethod = null;
        let currentPaymentNote = null;
        let currentPaymentUpdatedBy = null;
        let currentPaymentHistory = [];
        let parsedMeta = {};

        if (order.note) {
            try {
                if (typeof order.note === 'string' && order.note.trim().startsWith('{')) {
                    const parsed = JSON.parse(order.note);
                    parsedMeta = parsed;
                    currentNoteText = parsed.note !== undefined ? parsed.note : (parsed.text || '');
                    currentSignatures = { ...currentSignatures, ...(parsed.signatures || {}) };
                    currentDueDate = parsed.dueDate || null;
                    currentPaymentStatus = parsed.paymentStatus || 'UNPAID';
                    currentPaidAmount = parsed.paidAmount !== undefined 
                        ? Number(parsed.paidAmount) 
                        : (currentPaymentStatus === 'PAID' ? (Number(parsed.totalAmount) || 0) : 0);
                    currentPaidAt = parsed.paidAt || null;
                    currentPaymentMethod = parsed.paymentMethod || null;
                    currentPaymentNote = parsed.paymentNote || null;
                    currentPaymentUpdatedBy = parsed.paymentUpdatedBy || null;
                    currentPaymentHistory = Array.isArray(parsed.paymentHistory) ? parsed.paymentHistory : [];
                } else {
                    currentNoteText = order.note;
                }
            } catch (e) {
                currentNoteText = order.note;
            }
        }

        const newPaymentStatus = paymentStatus !== undefined ? paymentStatus : currentPaymentStatus;
        const newDueDate = dueDate !== undefined ? (dueDate || null) : currentDueDate;
        const newPaymentUpdatedBy = req.user ? (req.user.name || req.user.username) : (currentPaymentUpdatedBy || 'Petugas');

        let newPaidAmount = currentPaidAmount;
        if (paidAmount !== undefined) {
            newPaidAmount = Number(paidAmount);
        } else if (newPaymentStatus === 'PAID') {
            newPaidAmount = currentPaidAmount > 0 ? currentPaidAmount : (Number(parsedMeta.totalAmount) || 0);
        } else if (newPaymentStatus === 'UNPAID') {
            newPaidAmount = 0;
        }

        // Simpan riwayat cicilan baru bila ada
        if (newPayment && typeof newPayment === 'object' && Number(newPayment.amount) > 0) {
            currentPaymentHistory.push({
                amount: Number(newPayment.amount),
                paidAt: newPayment.paidAt || new Date().toISOString(),
                paymentMethod: newPayment.paymentMethod || 'Tunai / Kasir',
                paymentNote: newPayment.paymentNote || '',
                updatedBy: newPaymentUpdatedBy,
                createdAt: new Date().toISOString()
            });
            if (paidAmount === undefined) {
                newPaidAmount = currentPaymentHistory.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
            }
        }

        const isPaidOrPartial = newPaymentStatus === 'PAID' || newPaymentStatus === 'PARTIAL';
        const newPaidAt = isPaidOrPartial ? (paidAt || currentPaidAt || new Date().toISOString()) : null;
        const newPaymentMethod = isPaidOrPartial ? (paymentMethod !== undefined ? paymentMethod : (currentPaymentMethod || 'Tunai / Kasir')) : null;
        const newPaymentNote = paymentNote !== undefined ? paymentNote : currentPaymentNote;

        const updatedNote = JSON.stringify({
            ...parsedMeta,
            note: currentNoteText,
            dueDate: newDueDate,
            paymentStatus: newPaymentStatus,
            paidAmount: newPaidAmount,
            paidAt: newPaidAt,
            paymentMethod: newPaymentMethod,
            paymentNote: newPaymentNote,
            paymentUpdatedBy: newPaymentUpdatedBy,
            paymentHistory: currentPaymentHistory,
            signatures: currentSignatures
        });

        const updatedOrder = await prisma.invOrder.update({
            where: { id: order.id },
            data: { note: updatedNote },
            include: {
                items: { include: { item: { include: { category: true } } } },
                createdBy: { select: { name: true, username: true } }
            }
        });

        // 3. Notifikasi update pembayaran & jatuh tempo kepada user pemohon
        notifyOrderUpdate(order.id, 'PAYMENT', { 
            paymentStatus: newPaymentStatus, 
            paidAmount: newPaidAmount,
            dueDate: newDueDate, 
            paymentMethod: newPaymentMethod, 
            paymentNote: newPaymentNote 
        });

        res.json(parseOrderSignatures(updatedOrder));
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: e.message });
    }
};

// ==========================================
// VENDORS
// ==========================================
exports.getVendors = async (req, res) => {
    try {
        const data = await prisma.invVendor.findMany({ 
            where: { isActive: true },
            orderBy: { name: 'asc' } 
        });
        res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
};

exports.createVendor = async (req, res) => {
    try {
        const { name, phone, contactPerson, email, address, description, mapsUrl, isActive } = req.body;
        if (!name || !String(name).trim()) {
            return res.status(400).json({ error: 'Nama vendor wajib diisi' });
        }
        const data = await prisma.invVendor.create({
            data: {
                name: String(name).trim(),
                phone: phone ? String(phone).trim() : null,
                contactPerson: contactPerson ? String(contactPerson).trim() : null,
                email: email ? String(email).trim() : null,
                address: address ? String(address).trim() : null,
                description: description || mapsUrl || null,
                isActive: isActive !== undefined ? Boolean(isActive) : true
            }
        });
        res.json(data);
    } catch (e) {
        console.error('createVendor error:', e);
        res.status(500).json({ error: e.message });
    }
};

exports.updateVendor = async (req, res) => {
    try {
        const { name, phone, contactPerson, email, address, description, mapsUrl, isActive } = req.body;
        const updateData = {};
        if (name !== undefined) updateData.name = String(name).trim();
        if (phone !== undefined) updateData.phone = phone ? String(phone).trim() : null;
        if (contactPerson !== undefined) updateData.contactPerson = contactPerson ? String(contactPerson).trim() : null;
        if (email !== undefined) updateData.email = email ? String(email).trim() : null;
        if (address !== undefined) updateData.address = address ? String(address).trim() : null;
        if (description !== undefined) updateData.description = description || null;
        else if (mapsUrl !== undefined) updateData.description = mapsUrl || null;
        if (isActive !== undefined) updateData.isActive = Boolean(isActive);

        const data = await prisma.invVendor.update({
            where: { id: parseInt(req.params.id) },
            data: updateData
        });
        res.json(data);
    } catch (e) {
        console.error('updateVendor error:', e);
        res.status(500).json({ error: e.message });
    }
};

exports.deleteVendor = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        try {
            await prisma.invVendor.delete({ where: { id } });
        } catch (delErr) {
            // Soft delete jika terdapat relasi proyek / pesanan
            await prisma.invVendor.update({
                where: { id },
                data: { isActive: false }
            });
        }
        res.json({ message: 'Vendor berhasil dihapus' });
    } catch (e) {
        console.error('deleteVendor error:', e);
        res.status(500).json({ error: e.message });
    }
};

exports.syncAllVendorRatings = async (req, res) => {
    try {
        const vendors = await prisma.invVendor.findMany();
        for (const v of vendors) {
            const evals = await prisma.invVendorEvaluation.findMany({ where: { vendorId: v.id } });
            if (evals.length === 0) {
                await prisma.invVendor.update({
                    where: { id: v.id },
                    data: { rating: 0, onTimeRate: 0, rejectRate: 0, totalOrders: 0 }
                });
            } else {
                const avgRating = evals.reduce((sum, e) => sum + (parseFloat(e.rating) || 0), 0) / evals.length;
                const avgOnTime = evals.reduce((sum, e) => sum + (parseFloat(e.onTimeRate) || 0), 0) / evals.length;
                const avgReject = evals.reduce((sum, e) => sum + (parseFloat(e.rejectRate) || 0), 0) / evals.length;
                await prisma.invVendor.update({
                    where: { id: v.id },
                    data: {
                        rating: avgRating,
                        onTimeRate: avgOnTime,
                        rejectRate: avgReject,
                        totalOrders: evals.length
                    }
                });
            }
        }
        res.json({ message: 'Sync complete' });
    } catch (error) {
        console.error('syncAllVendorRatings error:', error);
        res.status(500).json({ error: error.message });
    }
};

// ==========================================
// DASHBOARD SUMMARY
// ==========================================
exports.getDashboardSummary = async (req, res) => {
    try {
        const { warehouseId, startDate, endDate } = req.query;
        const whId = warehouseId ? parseInt(warehouseId) : null;

        const txWhere = {};
        const orderWhere = {};
        if (whId) {
            txWhere.warehouseId = whId;
        }
        if (startDate || endDate) {
            txWhere.date = {};
            orderWhere.date = {};
            if (startDate) {
                const sDate = new Date(startDate);
                txWhere.date.gte = sDate;
                orderWhere.date.gte = sDate;
            }
            if (endDate) {
                const eDate = new Date(endDate);
                eDate.setHours(23, 59, 59, 999);
                txWhere.date.lte = eDate;
                orderWhere.date.lte = eDate;
            }
        }

        const [items, warehouses, allPeriodTransactions, orders, categories] = await Promise.all([
            prisma.invItem.findMany({
                include: {
                    category: true,
                    stocks: { include: { warehouse: true } }
                }
            }),
            prisma.uniformWarehouse.findMany({ orderBy: { name: 'asc' } }),
            prisma.invStockTransaction.findMany({
                where: txWhere,
                orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
                include: { item: { include: { category: true } }, warehouse: true, toWarehouse: true, createdBy: { select: { id: true, name: true, username: true } } }
            }),
            prisma.invOrder.findMany({
                where: orderWhere,
                orderBy: { date: 'desc' },
                include: {
                    items: {
                        include: {
                            item: {
                                include: { category: true }
                            }
                        }
                    },
                    createdBy: { select: { id: true, name: true, username: true, unitId: true } },
                    vendor: true,
                    project: true
                }
            }),
            prisma.invCategory.findMany({
                include: { _count: { select: { items: true } } }
            })
        ]);

        let totalItems = items.length;
        let totalCategories = categories.length;
        let totalWarehouses = warehouses.length;

        let totalStockVolume = 0;
        let totalAssetValue = 0;
        let lowStockCount = 0;
        let outOfStockCount = 0;

        const alertItems = [];

        items.forEach(item => {
            const applicableStocks = whId ? item.stocks.filter(s => s.warehouseId === whId) : item.stocks;
            const currentStock = applicableStocks.reduce((acc, s) => acc + s.quantity, 0);
            totalStockVolume += currentStock;
            const price = item.sellingPrice || item.price || 0;
            totalAssetValue += (currentStock * price);

            const isOut = currentStock === 0;
            const isLow = currentStock > 0 && currentStock <= (item.minStock || 5);

            if (isOut) outOfStockCount++;
            else if (isLow) lowStockCount++;

            if (isOut || isLow) {
                alertItems.push({
                    id: item.id,
                    code: item.code,
                    name: item.name,
                    unit: item.unit,
                    image: item.image,
                    minStock: item.minStock || 5,
                    categoryName: item.category?.name || '-',
                    currentStock,
                    isOut,
                    isLow
                });
            }
        });

        // Period Metrics Calculation
        let periodInCount = 0;
        let periodInQty = 0;
        let periodOutCount = 0;
        let periodOutQty = 0;
        let periodMutationCount = 0;
        let periodMutationQty = 0;

        const outItemMap = new Map();

        allPeriodTransactions.forEach(tx => {
            const qty = Math.abs(tx.quantity || 0);
            if (tx.type === 'IN') {
                periodInCount++;
                periodInQty += qty;
            } else if (tx.type === 'OUT') {
                periodOutCount++;
                periodOutQty += qty;
                if (tx.item) {
                    const key = tx.item.id;
                    if (!outItemMap.has(key)) {
                        outItemMap.set(key, {
                            id: tx.item.id,
                            name: tx.item.name,
                            code: tx.item.code,
                            unit: tx.item.unit,
                            category: tx.item.category?.name || '-',
                            qty: 0
                        });
                    }
                    outItemMap.get(key).qty += qty;
                }
            } else if (tx.type === 'MUTATION') {
                periodMutationCount++;
                periodMutationQty += qty;
            }
        });

        const topOutItems = Array.from(outItemMap.values())
            .sort((a, b) => b.qty - a.qty)
            .slice(0, 8);

        // Parse orders for detailed reporting
        const parsedAllPeriodOrders = orders.map(ord => {
            const parsed = parseOrderSignatures(ord);
            const totalQtyRequested = (ord.items || []).reduce((acc, it) => acc + (it.qtyRequested || 0), 0);
            const totalQtyDelivered = (ord.items || []).reduce((acc, it) => acc + (it.qtyDelivered || 0), 0);
            const itemsSummary = (ord.items || []).map(it => `${it.item?.name || 'Item'} (${it.qtyDelivered || it.qtyRequested} ${it.item?.unit || 'Unit'})`).join(', ');
            return {
                ...parsed,
                totalQtyRequested,
                totalQtyDelivered,
                itemsSummary,
                itemsCount: ord.items?.length || 0,
                itemNames: (ord.items || []).map(it => it.item?.name).filter(Boolean).join(', ')
            };
        });

        const completedPeriodOrders = parsedAllPeriodOrders.filter(o => o.status === 'COMPLETED');
        const pendingOrdersCount = orders.filter(o => o.status === 'PENDING').length;
        const approvedOrdersCount = orders.filter(o => o.status === 'APPROVED').length;
        const processOrdersCount = orders.filter(o => o.status === 'PROCESS').length;
        const completedOrdersCount = completedPeriodOrders.length;
        const rejectedOrdersCount = orders.filter(o => o.status === 'REJECTED').length;

        const recentPendingOrders = parsedAllPeriodOrders.filter(o => o.status === 'PENDING').slice(0, 5);

        const categoryChartData = categories.map(cat => ({
            name: cat.name,
            totalItems: cat._count?.items || 0
        })).filter(c => c.totalItems > 0);

        const orderStatusData = [
            { name: 'Menunggu', value: pendingOrdersCount, color: '#f59e0b' },
            { name: 'Disetujui', value: approvedOrdersCount, color: '#3b82f6' },
            { name: 'Diproses', value: processOrdersCount, color: '#6366f1' },
            { name: 'Selesai', value: completedOrdersCount, color: '#10b981' },
            { name: 'Ditolak', value: rejectedOrdersCount, color: '#ef4444' },
        ].filter(d => d.value > 0);

        res.json({
            period: {
                startDate: startDate || null,
                endDate: endDate || null
            },
            periodMetrics: {
                totalTransactions: allPeriodTransactions.length,
                inCount: periodInCount,
                inQty: periodInQty,
                outCount: periodOutCount,
                outQty: periodOutQty,
                mutationCount: periodMutationCount,
                mutationQty: periodMutationQty,
                totalOrders: orders.length,
                completedOrders: completedOrdersCount,
                pendingOrders: pendingOrdersCount,
                approvedOrders: approvedOrdersCount,
                processOrders: processOrdersCount,
                rejectedOrders: rejectedOrdersCount,
                topOutItems
            },
            metrics: {
                totalItems,
                totalCategories,
                totalWarehouses,
                totalStockVolume,
                totalAssetValue,
                lowStockCount,
                outOfStockCount,
                pendingOrders: pendingOrdersCount,
                completedOrders: completedOrdersCount,
                approvedOrders: approvedOrdersCount,
                processOrders: processOrdersCount,
                rejectedOrders: rejectedOrdersCount,
                totalOrders: orders.length
            },
            recentTransactions: allPeriodTransactions.slice(0, 20),
            allPeriodTransactions: allPeriodTransactions.slice(0, 100),
            allPeriodOrders: parsedAllPeriodOrders,
            completedPeriodOrders,
            recentPendingOrders,
            alertItems: alertItems.slice(0, 10),
            categoryChartData,
            orderStatusData,
            warehouses
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
};

// ==========================================
// UBAH NAMA PENERIMA PESANAN (JIKA BERBEDA DARI PEMESAN)
// ==========================================
exports.updateOrderReceiver = async (req, res) => {
    const { id } = req.params;
    const { receiverName, receiverPosition } = req.body;
    try {
        if (!receiverName || !receiverName.trim()) {
            return res.status(400).json({ error: 'Nama penerima barang wajib diisi.' });
        }

        const order = await prisma.invOrder.findFirst({
            where: {
                OR: [
                    { id: isNaN(parseInt(id)) ? -1 : parseInt(id) },
                    { code: id }
                ]
            },
            include: {
                items: { include: { item: { include: { category: true } } } },
                createdBy: { select: { id: true, name: true, username: true, unitId: true } }
            }
        });
        if (!order) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });

        // Hak akses jika request terautentikasi
        if (req.user) {
            const isAdmin = ['SUPER_ADMIN', 'ADMIN_ASET'].includes(req.user.role);
            const userPos = (req.user.position || '').toLowerCase();
            const isStaffGudang = userPos.includes('staff gudang dan logistik') || 
                                  userPos.replace(/&/g, 'dan').replace(/\bstaf\b/g, 'staff').includes('staff gudang dan logistik');
            const isCreator = order.createdById === req.user.id;
            const isSameUnit = req.user.unitId && order.createdBy?.unitId === req.user.unitId;

            if (!isAdmin && !isStaffGudang && !isCreator && !isSameUnit) {
                return res.status(403).json({ error: 'Akses Ditolak: Anda tidak memiliki izin untuk mengubah nama penerima pesanan ini.' });
            }
        }

        let currentNoteText = order.note || '';
        let dueDate = null;
        let paymentStatus = 'UNPAID';
        let paidAt = null;
        let paymentMethod = null;
        let paymentNote = null;
        let paymentUpdatedBy = null;
        let currentSignatures = { requester: null, deliverer: null, kabid: null };
        let parsedMeta = {};

        if (order.note && typeof order.note === 'string' && order.note.trim().startsWith('{')) {
            try {
                const parsed = JSON.parse(order.note);
                parsedMeta = parsed;
                currentNoteText = parsed.note !== undefined ? parsed.note : (parsed.text || '');
                dueDate = parsed.dueDate || null;
                paymentStatus = parsed.paymentStatus || 'UNPAID';
                paidAt = parsed.paidAt || null;
                paymentMethod = parsed.paymentMethod || null;
                paymentNote = parsed.paymentNote || null;
                paymentUpdatedBy = parsed.paymentUpdatedBy || null;
                currentSignatures = parsed.signatures || currentSignatures;
            } catch (e) {
                currentNoteText = order.note;
            }
        }

        // Jika tanda tangan pemohon/penerima sudah ada, sinkronkan nama penandatangan dengan receiverName baru
        if (currentSignatures.requester) {
            currentSignatures.requester.name = receiverName.trim();
        }

        const updatedNote = JSON.stringify({
            ...parsedMeta,
            note: currentNoteText,
            dueDate,
            paymentStatus,
            paidAt,
            paymentMethod,
            paymentNote,
            paymentUpdatedBy,
            receiverName: receiverName.trim(),
            receiverPosition: (receiverPosition || '').trim() || null,
            signatures: currentSignatures
        });

        const updatedOrder = await prisma.invOrder.update({
            where: { id: order.id },
            data: { note: updatedNote },
            include: {
                items: { include: { item: { include: { category: true } } } },
                createdBy: { select: { id: true, name: true, username: true, unitId: true } }
            }
        });

        const staffGudangList = await getStaffGudangDanLogistikUsers();
        const staffGudangUser = staffGudangList[0] || null;
        const kabidUser = await getKabidSaranaUser();
        const parsed = parseOrderSignatures(updatedOrder);
        parsed.defaultDelivererName = staffGudangUser?.name || null;
        parsed.defaultDelivererPosition = staffGudangUser?.position || null;
        parsed.defaultKabidName = kabidUser?.name || null;
        parsed.defaultKabidPosition = kabidUser?.position || 'Kepala Bidang Sarana';

        res.json(parsed);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: e.message });
    }
};

