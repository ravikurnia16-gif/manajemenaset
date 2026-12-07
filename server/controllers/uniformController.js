const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { sendMessage } = require('../services/whatsappService');
const xlsx = require('xlsx');
const ExcelJS = require('exceljs');

// ========== HELPER: Generate Code ==========
const generateCode = async (prefix, model, dbClient = prisma) => {
    const year = new Date().getFullYear();
    const pattern = `${prefix}/${year}/`;

    const existingRows = await dbClient[model].findMany({
        where: { code: { startsWith: pattern } },
        select: { code: true }
    });

    let maxSeq = 0;
    const usedPrefixes = new Set();
    for (const row of existingRows) {
        if (!row?.code) continue;
        usedPrefixes.add(row.code);
        const parts = row.code.split('/');
        const tail = parts[parts.length - 1] || '';
        const basePart = tail.split('-')[0];
        const num = parseInt(basePart, 10);
        if (!isNaN(num) && num > maxSeq) {
            maxSeq = num;
        }
    }

    let seq = maxSeq + 1;
    let candidate = `${pattern}${seq.toString().padStart(3, '0')}`;
    while (usedPrefixes.has(candidate) || [...usedPrefixes].some((c) => c.startsWith(`${candidate}-`))) {
        seq++;
        candidate = `${pattern}${seq.toString().padStart(3, '0')}`;
    }
    return candidate;
};

// ========== WAREHOUSE ==========

exports.getWarehouses = async (req, res) => {
    try {
        const data = await prisma.uniformWarehouse.findMany({
            orderBy: { name: 'asc' },
            include: { _count: { select: { stocks: true } } }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createWarehouse = async (req, res) => {
    try {
        const data = await prisma.uniformWarehouse.create({ data: req.body });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateWarehouse = async (req, res) => {
    try {
        const { name, location } = req.body;
        const data = await prisma.uniformWarehouse.update({
            where: { id: parseInt(req.params.id) },
            data: { name, location }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteWarehouse = async (req, res) => {
    try {
        await prisma.uniformWarehouse.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Gudang berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== CATEGORY ==========

exports.getCategories = async (req, res) => {
    try {
        const data = await prisma.uniformCategory.findMany({
            orderBy: { name: 'asc' },
            include: { _count: { select: { items: true } } }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createCategory = async (req, res) => {
    try {
        const data = await prisma.uniformCategory.create({ data: req.body });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateCategory = async (req, res) => {
    try {
        const data = await prisma.uniformCategory.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteCategory = async (req, res) => {
    try {
        await prisma.uniformCategory.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Kategori berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== JENIS PAKAIAN (CLOTHING TYPE) ==========

exports.getClothingTypes = async (req, res) => {
    try {
        const data = await prisma.uniformClothingType.findMany({
            orderBy: { name: 'asc' },
            include: { _count: { select: { items: true } } }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createClothingType = async (req, res) => {
    try {
        const data = await prisma.uniformClothingType.create({ data: { name: req.body.name } });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateClothingType = async (req, res) => {
    try {
        const data = await prisma.uniformClothingType.update({
            where: { id: parseInt(req.params.id) },
            data: { name: req.body.name }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteClothingType = async (req, res) => {
    try {
        await prisma.uniformClothingType.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Jenis pakaian berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== UKURAN (SIZE) ==========

exports.getSizes = async (req, res) => {
    try {
        const data = await prisma.uniformSize.findMany({
            orderBy: { sortOrder: 'asc' }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getVariants = async (req, res) => {
    try {
        const data = await prisma.uniformVariant.findMany({
            where: { isActive: true },
            include: {
                item: { include: { category: true, clothingType: true, unit: true, vendor: true } },
                size: true,
                stocks: { include: { warehouse: true } }
            },
            orderBy: { sku: 'asc' }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.downloadItemImportTemplate = async (req, res) => {
    try {
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Template_Barang');

        sheet.columns = [
            { header: 'Kategori', key: 'cat', width: 20 },
            { header: 'Jenis Pakaian', key: 'type', width: 20 },
            { header: 'Unit', key: 'unit', width: 15 },
            { header: 'Gender', key: 'gender', width: 15 },
            { header: 'Ukuran', key: 'size', width: 15 },
            { header: 'Vendor (Opsional)', key: 'vendor', width: 20 }
        ];

        // Sample Data
        sheet.addRow(['Seragam Nasional', 'Kemeja Panjang', 'SMP', 'IKHWAN', 'M', '']);

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Template_Import_Barang.xlsx"');
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.importItems = async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'File Excel tidak ditemukan' });
        const wb = xlsx.read(req.file.buffer, { type: 'buffer' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = xlsx.utils.sheet_to_json(ws, { header: 1 });
        if (rows.length < 2) return res.status(400).json({ error: 'File kosong atau tidak valid' });

        const dataRows = rows.slice(1).filter(r => r.length > 0 && r[0]);
        let successCount = 0;

        // Pre-fetch master data
        const cats = await prisma.uniformCategory.findMany();
        const cTypes = await prisma.uniformClothingType.findMany();
        const units = await prisma.uniformUnit.findMany();
        const sizes = await prisma.uniformSize.findMany();
        const vendors = await prisma.uniformVendor.findMany();

        for (let i = 0; i < dataRows.length; i++) {
            const [catIn, clothIn, unitInRaw, genderIn, sizeIn, vendorIn] = dataRows[i];

            if (!catIn || !clothIn || !genderIn || !sizeIn) {
                return res.status(400).json({ error: `Baris ${i + 2} ditolak: Kategori, Jenis, Gender, dan Ukuran wajib diisi.` });
            }

            const cat = cats.find(c => c.name.toLowerCase() === String(catIn).trim().toLowerCase());
            if (!cat) return res.status(400).json({ error: `Baris ${i + 2} ditolak: Kategori '${catIn}' tidak ditemukan di Master Data.` });

            const cloth = cTypes.find(c => c.name.toLowerCase() === String(clothIn).trim().toLowerCase());
            if (!cloth) return res.status(400).json({ error: `Baris ${i + 2} ditolak: Jenis Pakaian '${clothIn}' tidak ditemukan di Master Data.` });

            const sizeNameInput = String(sizeIn).trim().toUpperCase();
            const size = sizes.find(s => s.name.toUpperCase() === sizeNameInput);
            if (!size) return res.status(400).json({ error: `Baris ${i + 2} ditolak: Ukuran '${sizeIn}' tidak ditemukan di Master Data.` });

            let vendor = null;
            if (vendorIn) {
                vendor = vendors.find(v => v.name.toLowerCase() === String(vendorIn).trim().toLowerCase());
                if (!vendor) return res.status(400).json({ error: `Baris ${i + 2} ditolak: Vendor '${vendorIn}' tidak ditemukan di Master Data.` });
            }

            const gender = String(genderIn).trim().toUpperCase();
            if (gender !== 'IKHWAN' && gender !== 'AKHWAT') {
                return res.status(400).json({ error: `Baris ${i + 2} ditolak: Gender harus IKHWAN atau AKHWAT.` });
            }

            let rawUnit = String(unitInRaw || '').trim();
            let unitList = [null];
            if (rawUnit && rawUnit.toUpperCase() !== 'UMUM' && rawUnit !== '-') {
                unitList = rawUnit.split(',').map(u => u.trim()).filter(Boolean);
            }

            for (const singleUnit of unitList) {
                let unit = null;
                if (singleUnit) {
                    unit = units.find(u => u.name.toLowerCase() === singleUnit.toLowerCase());
                    if (!unit) return res.status(400).json({ error: `Baris ${i + 2} ditolak: Unit '${singleUnit}' tidak ditemukan di Master Data.` });
                }

                const itemName = `${cloth.name} ${cat.name} ${gender === 'IKHWAN' ? 'Ikhwan' : 'Akhwat'} ${unit ? unit.name : 'Umum'}`.trim();

                let item = await prisma.uniformItem.findFirst({
                    where: {
                        categoryId: cat.id,
                        clothingTypeId: cloth.id,
                        unitId: unit ? unit.id : null,
                        gender: gender,
                        vendorId: vendor ? vendor.id : null
                    }
                });

                if (!item) {
                    const prefix = `SRG/${unit ? unit.name.toUpperCase() : 'ALL'}/${gender}/`;
                    const lastItem = await prisma.uniformItem.findFirst({
                        where: { code: { startsWith: prefix } },
                        orderBy: { code: 'desc' }
                    });
                    let seq = 1;
                    if (lastItem) {
                        const lastSeq = parseInt(lastItem.code.replace(prefix, ''), 10);
                        if (!isNaN(lastSeq)) seq = lastSeq + 1;
                    }
                    const code = `${prefix}${String(seq).padStart(3, '0')}`;

                    item = await prisma.uniformItem.create({
                        data: {
                            name: itemName,
                            code: code,
                            categoryId: cat.id,
                            clothingTypeId: cloth.id,
                            unitId: unit ? unit.id : null,
                            gender: gender,
                            vendorId: vendor ? vendor.id : null,
                            sellPrice: 0,
                        }
                    });
                }

                let variant = await prisma.uniformVariant.findUnique({
                    where: { itemId_sizeName: { itemId: item.id, sizeName: size.name } }
                });

                if (!variant) {
                    const sku = `${item.code}-${size.name}`;
                    variant = await prisma.uniformVariant.create({
                        data: { itemId: item.id, sizeName: size.name, sku: sku }
                    });
                }
                successCount++;
            }
        }

        res.json({ message: `Berhasil mengimpor ${successCount} data barang master.` });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};


exports.createSize = async (req, res) => {
    try {
        const { name, sortOrder } = req.body;
        const data = await prisma.uniformSize.create({ data: { name, sortOrder: parseInt(sortOrder || 0) } });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateSize = async (req, res) => {
    try {
        const { name, sortOrder } = req.body;
        const data = await prisma.uniformSize.update({
            where: { id: parseInt(req.params.id) },
            data: { name, sortOrder: sortOrder !== undefined ? parseInt(sortOrder) : undefined }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteSize = async (req, res) => {
    try {
        await prisma.uniformSize.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Ukuran berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== UNIT (JENJANG SEKOLAH) ==========

exports.getUnits = async (req, res) => {
    try {
        const data = await prisma.uniformUnit.findMany({
            orderBy: { id: 'asc' },
            include: { _count: { select: { items: true } } }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createUnit = async (req, res) => {
    try {
        const data = await prisma.uniformUnit.create({ data: { name: req.body.name } });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateUnit = async (req, res) => {
    try {
        const data = await prisma.uniformUnit.update({
            where: { id: parseInt(req.params.id) },
            data: { name: req.body.name }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteUnit = async (req, res) => {
    try {
        await prisma.uniformUnit.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Unit berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== PRICING RULES ==========

exports.downloadPricingRuleImportTemplate = async (req, res) => {
    try {
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Template_Aturan_Harga');

        sheet.columns = [
            { header: 'Kategori', key: 'category', width: 22 },
            { header: 'Jenis Pakaian', key: 'clothingType', width: 22 },
            { header: 'Unit / Jenjang', key: 'unit', width: 16 },
            { header: 'Gender', key: 'gender', width: 14 },
            { header: 'Ukuran', key: 'sizeNames', width: 22 },
            { header: 'Harga Jual (Rp) *Wajib', key: 'price', width: 24 }
        ];

        // Format header row
        sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        sheet.getRow(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF2563EB' }
        };
        sheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' };

        // Sample Data Rows
        sheet.addRow(['Seragam Nasional', 'Kemeja Panjang', 'SMP', 'IKHWAN', 'S;M;L;XL', 120000]);
        sheet.addRow(['Seragam Muslim', 'Gamis', 'SMA', 'AKHWAT', '', 150000]);
        sheet.addRow(['Seragam Olahraga', '', 'SD', '', '', 95000]);

        // Add Notes sheet
        const infoSheet = workbook.addWorksheet('Petunjuk_Pengisian');
        infoSheet.columns = [
            { header: 'Kolom', key: 'col', width: 20 },
            { header: 'Keterangan / Aturan Pengisian', key: 'desc', width: 65 }
        ];
        infoSheet.getRow(1).font = { bold: true };
        infoSheet.addRow(['Kategori', 'Opsional. Isi dengan nama Kategori di Master Data, atau kosongkan jika berlaku untuk semua kategori.']);
        infoSheet.addRow(['Jenis Pakaian', 'Opsional. Isi dengan nama Jenis Pakaian (misal: Kemeja Panjang, Celana), atau kosongkan jika berlaku untuk semua.']);
        infoSheet.addRow(['Unit / Jenjang', 'Opsional. Isi dengan nama Unit (misal: TK, SD, SMP, SMA, Pondok), atau kosongkan jika berlaku untuk semua.']);
        infoSheet.addRow(['Gender', 'Opsional. Isi dengan IKHWAN atau AKHWAT, atau kosongkan jika berlaku untuk semua.']);
        infoSheet.addRow(['Ukuran', 'Opsional. Jika beberapa ukuran, pisahkan dengan titik koma (;), contoh: S;M;L;XL atau 38;40;42. Kosongkan jika berlaku untuk semua ukuran.']);
        infoSheet.addRow(['Harga Jual (Rp)', 'Wajib. Hanya angka tanpa titik/koma (misal: 125000).']);

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Template_Import_Aturan_Harga.xlsx"');
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error('Download Template Error:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.importPricingRules = async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'File Excel tidak ditemukan' });
        const wb = xlsx.read(req.file.buffer, { type: 'buffer' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = xlsx.utils.sheet_to_json(ws, { header: 1 });
        if (rows.length < 2) return res.status(400).json({ error: 'File kosong atau format tidak sesuai' });

        const dataRows = rows.slice(1).filter(r => r.length > 0 && r.some(val => val !== undefined && val !== null && String(val).trim() !== ''));
        if (dataRows.length === 0) return res.status(400).json({ error: 'Tidak ada baris data valid untuk diimpor' });

        // Pre-fetch master data
        const cats = await prisma.uniformCategory.findMany();
        const cTypes = await prisma.uniformClothingType.findMany();
        const units = await prisma.uniformUnit.findMany();
        const sizes = await prisma.uniformSize.findMany();
        const existingRules = await prisma.uniformPricingRule.findMany({ where: { isActive: true } });

        let createdCount = 0;
        let updatedCount = 0;
        const errors = [];

        await prisma.$transaction(async (tx) => {
            for (let i = 0; i < dataRows.length; i++) {
                const rowNum = i + 2;
                const [catIn, clothIn, unitIn, genderIn, sizeNamesIn, priceIn] = dataRows[i];

                // Validate Price
                const rawPrice = String(priceIn || '').replace(/[^\d.]/g, '');
                const price = parseFloat(rawPrice);
                if (isNaN(price) || price <= 0) {
                    errors.push(`Baris ${rowNum}: Harga Jual '${priceIn}' tidak valid (wajib berupa angka > 0)`);
                    continue;
                }

                // Match Category
                let categoryId = null;
                if (catIn && String(catIn).trim()) {
                    const catStr = String(catIn).trim().toLowerCase();
                    const foundCat = cats.find(c => c.name.trim().toLowerCase() === catStr);
                    if (!foundCat) {
                        errors.push(`Baris ${rowNum}: Kategori '${catIn}' tidak ditemukan di Master Data`);
                        continue;
                    }
                    categoryId = foundCat.id;
                }

                // Match Clothing Type
                let clothingTypeId = null;
                if (clothIn && String(clothIn).trim()) {
                    const clothStr = String(clothIn).trim().toLowerCase();
                    const foundCloth = cTypes.find(c => c.name.trim().toLowerCase() === clothStr);
                    if (!foundCloth) {
                        errors.push(`Baris ${rowNum}: Jenis Pakaian '${clothIn}' tidak ditemukan di Master Data`);
                        continue;
                    }
                    clothingTypeId = foundCloth.id;
                }

                // Match Unit
                let unitId = null;
                if (unitIn && String(unitIn).trim()) {
                    const unitStr = String(unitIn).trim().toLowerCase();
                    const foundUnit = units.find(u => u.name.trim().toLowerCase() === unitStr);
                    if (!foundUnit) {
                        errors.push(`Baris ${rowNum}: Unit '${unitIn}' tidak ditemukan di Master Data`);
                        continue;
                    }
                    unitId = foundUnit.id;
                }

                // Match Gender
                let gender = null;
                if (genderIn && String(genderIn).trim()) {
                    const gUpper = String(genderIn).trim().toUpperCase();
                    if (gUpper.includes('IKHWAN') || gUpper === 'L' || gUpper === 'LAKI-LAKI') {
                        gender = 'IKHWAN';
                    } else if (gUpper.includes('AKHWAT') || gUpper === 'P' || gUpper === 'PEREMPUAN') {
                        gender = 'AKHWAT';
                    } else {
                        errors.push(`Baris ${rowNum}: Gender '${genderIn}' tidak valid (harus IKHWAN / AKHWAT atau kosong)`);
                        continue;
                    }
                }

                // Normalize & Validate Size Names against Master Data
                let sizeNames = null;
                if (sizeNamesIn && String(sizeNamesIn).trim()) {
                    const separator = String(sizeNamesIn).includes(';') ? ';' : ',';
                    const list = String(sizeNamesIn).split(separator).map(s => s.trim().toUpperCase()).filter(Boolean);

                    const invalidSizes = list.filter(sz => !sizes.some(s => s.name.toUpperCase() === sz));
                    if (invalidSizes.length > 0) {
                        errors.push(`Baris ${rowNum}: Ukuran '${invalidSizes.join(', ')}' tidak ditemukan di Master Data Ukuran`);
                        continue;
                    }

                    if (list.length > 0) {
                        sizeNames = list.join(';');
                    }
                }

                // Check for existing active rule with identical conditions
                const matchedOldRule = existingRules.find(r =>
                    (r.categoryId ?? null) === categoryId &&
                    (r.clothingTypeId ?? null) === clothingTypeId &&
                    (r.unitId ?? null) === unitId &&
                    (r.gender ?? null) === gender &&
                    (r.sizeNames ?? null) === sizeNames
                );

                if (matchedOldRule) {
                    // Deactivate old rule to keep history
                    await tx.uniformPricingRule.update({
                        where: { id: matchedOldRule.id },
                        data: { isActive: false }
                    });
                    updatedCount++;
                } else {
                    createdCount++;
                }

                // Create new active rule
                await tx.uniformPricingRule.create({
                    data: {
                        categoryId,
                        clothingTypeId,
                        unitId,
                        gender,
                        sizeNames,
                        price,
                        isActive: true
                    }
                });
            }

            if (errors.length > 0 && createdCount === 0 && updatedCount === 0) {
                throw new Error(errors.slice(0, 5).join('\n'));
            }
        });

        res.json({
            message: `Import berhasil! ${createdCount} aturan baru dibuat, ${updatedCount} aturan diperbarui.`,
            createdCount,
            updatedCount,
            warnings: errors
        });
    } catch (error) {
        console.error('Import Pricing Rules Error:', error);
        res.status(400).json({ error: error.message || 'Gagal mengimpor aturan harga' });
    }
};

exports.getPricingRules = async (req, res) => {
    try {
        const rules = await prisma.uniformPricingRule.findMany({
            include: { category: true, clothingType: true, unit: true },
            orderBy: { id: 'desc' }
        });
        res.json(rules);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createPricingRule = async (req, res) => {
    try {
        const { categoryId, clothingTypeId, unitId, gender, sizeNames, price } = req.body;
        if (!price) return res.status(400).json({ error: 'Harga harus diisi' });

        const data = await prisma.uniformPricingRule.create({
            data: {
                categoryId: categoryId ? parseInt(categoryId) : null,
                clothingTypeId: clothingTypeId ? parseInt(clothingTypeId) : null,
                unitId: unitId ? parseInt(unitId) : null,
                gender: gender || null,
                sizeNames: sizeNames || null,
                price: parseFloat(price) || 0
            },
            include: { category: true, clothingType: true, unit: true }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deletePricingRule = async (req, res) => {
    try {
        await prisma.uniformPricingRule.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Aturan berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updatePricingRule = async (req, res) => {
    try {
        const { categoryId, clothingTypeId, unitId, gender, sizeNames, price } = req.body;
        if (!price) return res.status(400).json({ error: 'Harga baru harus diisi' });

        const oldRule = await prisma.uniformPricingRule.findUnique({ where: { id: parseInt(req.params.id) } });
        if (!oldRule) return res.status(404).json({ error: 'Aturan lama tidak ditemukan' });

        const newCatId = categoryId !== undefined ? (categoryId ? parseInt(categoryId) : null) : oldRule.categoryId;
        const newClothingTypeId = clothingTypeId !== undefined ? (clothingTypeId ? parseInt(clothingTypeId) : null) : oldRule.clothingTypeId;
        const newUnitId = unitId !== undefined ? (unitId ? parseInt(unitId) : null) : oldRule.unitId;
        const newGender = gender !== undefined ? (gender || null) : oldRule.gender;
        const newSizeNames = sizeNames !== undefined ? (Array.isArray(sizeNames) ? sizeNames.join(';') : (sizeNames || null)) : oldRule.sizeNames;

        await prisma.$transaction(async (tx) => {
            // 1. Nonaktifkan aturan lama (untuk arsip riwayat)
            await tx.uniformPricingRule.update({
                where: { id: oldRule.id },
                data: { isActive: false }
            });

            // 2. Buat aturan baru dengan data yang telah diperbarui
            await tx.uniformPricingRule.create({
                data: {
                    categoryId: newCatId,
                    clothingTypeId: newClothingTypeId,
                    unitId: newUnitId,
                    gender: newGender,
                    sizeNames: newSizeNames,
                    price: parseFloat(price),
                    isActive: true
                }
            });
        });

        res.json({ message: 'Aturan harga berhasil diperbarui dan riwayat disimpan' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
exports.getNamaDadaPrice = async (req, res) => {
    try {
        const rule = await prisma.uniformPricingRule.findFirst({
            where: { gender: 'NAMADADA', isActive: true }
        });
        res.json({ price: rule ? rule.price : 15000 });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateNamaDadaPrice = async (req, res) => {
    try {
        const { price } = req.body;
        if (!price) return res.status(400).json({ error: 'Harga harus diisi' });

        await prisma.$transaction(async (tx) => {
            await tx.uniformPricingRule.updateMany({
                where: { gender: 'NAMADADA', isActive: true },
                data: { isActive: false }
            });
            await tx.uniformPricingRule.create({
                data: {
                    gender: 'NAMADADA',
                    price: parseFloat(price),
                    isActive: true
                }
            });
        });
        res.json({ message: 'Harga Nama Dada berhasil diperbarui' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.applyPricingRules = async (req, res) => {
    try {
        const rules = await prisma.uniformPricingRule.findMany({ where: { isActive: true } });
        if (!rules.length) return res.json({ message: 'Tidak ada aturan harga aktif yang ditemukan.' });

        // Sort rules by specificity (most specific first)
        const sortedRules = rules.sort((a, b) => {
            const scoreA = (a.categoryId ? 1 : 0) + (a.clothingTypeId ? 1 : 0) + (a.unitId ? 1 : 0) + (a.gender ? 1 : 0) + (a.sizeNames ? 1 : 0);
            const scoreB = (b.categoryId ? 1 : 0) + (b.clothingTypeId ? 1 : 0) + (b.unitId ? 1 : 0) + (b.gender ? 1 : 0) + (b.sizeNames ? 1 : 0);
            return scoreB - scoreA;
        });

        const variants = await prisma.uniformVariant.findMany({
            include: { item: true }
        });

        let updateCount = 0;

        for (const variant of variants) {
            let matchedPrice = null;

            for (const rule of sortedRules) {
                let match = true;

                if (rule.categoryId && variant.item.categoryId !== rule.categoryId) match = false;
                if (rule.clothingTypeId && variant.item.clothingTypeId !== rule.clothingTypeId) match = false;
                if (rule.unitId && variant.item.unitId !== rule.unitId) match = false;
                if (rule.gender && variant.item.gender !== rule.gender) match = false;

                if (rule.sizeNames) {
                    const sizes = rule.sizeNames.split(',').map(s => s.trim().toLowerCase());
                    const vSize = variant.sizeName || (variant.size ? variant.size.name : '');
                    if (!vSize || !sizes.includes(vSize.toLowerCase())) match = false;
                }

                if (match) {
                    matchedPrice = rule.price;
                    break;
                }
            }

            if (matchedPrice !== null && variant.sellPrice !== matchedPrice) {
                await prisma.uniformVariant.update({
                    where: { id: variant.id },
                    data: { sellPrice: matchedPrice }
                });
                updateCount++;
            }
        }

        res.json({ message: `Berhasil menerapkan harga ke ${updateCount} varian barang.` });
    } catch (error) {
        console.error('Apply Pricing Error:', error);
        res.status(500).json({ error: error.message });
    }
};



// ========== ITEM & VARIANT ==========

exports.getItems = async (req, res) => {
    try {
        const items = await prisma.uniformItem.findMany({
            orderBy: { name: 'asc' },
            include: { category: true, clothingType: true, unit: true }
        });
        res.json(items);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getVariants = async (req, res) => {
    try {
        const variants = await prisma.uniformVariant.findMany({
            where: { isActive: true },
            include: { 
                item: { include: { category: true, clothingType: true, unit: true, vendor: true } }, 
                size: true,
                stocks: { include: { warehouse: true } }
            },
            orderBy: { sku: 'asc' }
        });
        res.json(variants);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.addManualStock = async (req, res) => {
    try {
        const {
            variantId,
            kategori, jenisPakaian, unit, gender, ukuran,
            gudang, vendor, hargaModal, stok, stokMinimal
        } = req.body;

        if (!gudang || !stok) {
            return res.status(400).json({ error: 'Gudang dan Stok wajib diisi.' });
        }
        if (!variantId && (!kategori || !jenisPakaian || !gender || !ukuran)) {
            return res.status(400).json({ error: 'Pilih Barang atau isi atribut lengkap jika barang baru.' });
        }

        const qty = parseInt(stok) || 0;
        const minStock = parseInt(stokMinimal) || 0;
        const cost = parseFloat(hargaModal) || 0;

        await prisma.$transaction(async (tx) => {
            let whObj = await tx.uniformWarehouse.findFirst({ where: { name: gudang } });
            if (!whObj) whObj = await tx.uniformWarehouse.create({ data: { name: gudang, location: '' } });

            let vendorObj = null;
            if (vendor && vendor.trim()) {
                vendorObj = await tx.uniformVendor.findFirst({ where: { name: vendor } });
                if (!vendorObj) vendorObj = await tx.uniformVendor.create({ data: { name: vendor } });
            }

            let variant;
            if (variantId) {
                variant = await tx.uniformVariant.findUnique({ where: { id: parseInt(variantId) }, include: { item: true } });
                if (!variant) throw new Error('Variant tidak ditemukan');
            } else {
                // Master Data (Upsert)
                const catObj = await tx.uniformCategory.findFirst({ where: { name: kategori } }) || await tx.uniformCategory.create({ data: { name: kategori } });
                const typeObj = await tx.uniformClothingType.findFirst({ where: { name: jenisPakaian } }) || await tx.uniformClothingType.create({ data: { name: jenisPakaian } });
                const sizeObj = await tx.uniformSize.findFirst({ where: { name: ukuran } }) || await tx.uniformSize.create({ data: { name: ukuran } });

                let unitObj = null;
                if (unit && unit.trim() !== '') {
                    unitObj = await tx.uniformUnit.findFirst({ where: { name: unit } }) || await tx.uniformUnit.create({ data: { name: unit } });
                }

                const genderCode = gender.toUpperCase() === 'IKHWAN' ? 'IK' : gender.toUpperCase() === 'AKHWAT' ? 'AK' : 'UN';
                const unitName = unitObj ? unitObj.name : 'ALL';
                const genderName = gender.toUpperCase() === 'IKHWAN' ? 'Ikhwan' : gender.toUpperCase() === 'AKHWAT' ? 'Akhwat' : '';

                let item = await tx.uniformItem.findFirst({
                    where: { categoryId: catObj.id, clothingTypeId: typeObj.id, gender: gender.toUpperCase(), unitId: unitObj ? unitObj.id : null }
                });

                if (!item) {
                    const prefix = `SRG/${unitName.toUpperCase()}/${genderCode}/`;
                    const count = await tx.uniformItem.count({ where: { code: { startsWith: prefix } } });
                    const code = `${prefix}${String(count + 1).padStart(3, '0')}`;
                    const itemName = `${typeObj.name} ${catObj.name} ${genderName} ${unitName === 'ALL' ? 'Umum' : unitName}`.trim();

                    item = await tx.uniformItem.create({
                        data: {
                            code, name: itemName, categoryId: catObj.id, clothingTypeId: typeObj.id,
                            gender: gender.toUpperCase(), unitId: unitObj ? unitObj.id : null,
                            vendorId: vendorObj ? vendorObj.id : null, sellPrice: 0, minStock
                        }
                    });
                } else if (minStock > 0 && item.minStock !== minStock) {
                    await tx.uniformItem.update({ where: { id: item.id }, data: { minStock } });
                }

                const sku = `${item.code}-${sizeObj.name}`;
                variant = await tx.uniformVariant.upsert({
                    where: { sku }, update: {},
                    create: { itemId: item.id, sku, sizeId: sizeObj.id, sizeName: sizeObj.name }
                });

                // Terapkan Aturan Harga Otomatis jika ada
                const rules = await tx.uniformPricingRule.findMany({ where: { isActive: true } });
                if (rules.length > 0) {
                    const sortedRules = rules.sort((a, b) => {
                        const scoreA = (a.categoryId ? 1 : 0) + (a.clothingTypeId ? 1 : 0) + (a.unitId ? 1 : 0) + (a.gender ? 1 : 0) + (a.sizeNames ? 1 : 0);
                        const scoreB = (b.categoryId ? 1 : 0) + (b.clothingTypeId ? 1 : 0) + (b.unitId ? 1 : 0) + (b.gender ? 1 : 0) + (b.sizeNames ? 1 : 0);
                        return scoreB - scoreA;
                    });
                    for (const rule of sortedRules) {
                        let match = true;
                        if (rule.categoryId && item.categoryId !== rule.categoryId) match = false;
                        if (rule.clothingTypeId && item.clothingTypeId !== rule.clothingTypeId) match = false;
                        if (rule.unitId && item.unitId !== rule.unitId) match = false;
                        if (rule.gender && item.gender !== rule.gender) match = false;
                        if (rule.sizeNames) {
                            const sizeList = rule.sizeNames.split(',').map(s => s.trim().toLowerCase());
                            if (!sizeList.includes(variant.sizeName.toLowerCase())) match = false;
                        }
                        if (match) {
                            await tx.uniformVariant.update({ where: { id: variant.id }, data: { sellPrice: rule.price } });
                            break;
                        }
                    }
                }
            }

            // Stock
            if (qty > 0) {
                const existingStock = await tx.uniformStock.findUnique({
                    where: { variantId_warehouseId: { variantId: variant.id, warehouseId: whObj.id } }
                });

                let newAvgCost = cost;
                if (existingStock && existingStock.quantity > 0) {
                    const totalValue = (existingStock.quantity * existingStock.avgCost) + (qty * cost);
                    newAvgCost = totalValue / (existingStock.quantity + qty);
                }

                await tx.uniformStock.upsert({
                    where: { variantId_warehouseId: { variantId: variant.id, warehouseId: whObj.id } },
                    create: {
                        variantId: variant.id, warehouseId: whObj.id,
                        quantity: qty, minStock, avgCost: cost
                    },
                    update: {
                        quantity: { increment: qty },
                        minStock: minStock > 0 ? minStock : undefined,
                        avgCost: newAvgCost
                    }
                });

                const trxCode = await generateCode('TRX/SRG', 'uniformStockTransaction');
                await tx.uniformStockTransaction.create({
                    data: {
                        code: trxCode,
                        variantId: variant.id, warehouseId: whObj.id,
                        type: 'IN', quantity: qty,
                        costPerUnit: cost, vendorId: vendorObj ? vendorObj.id : null,
                        note: 'Manual Entry'
                    }
                });
            }
        });

        res.json({ message: 'Stok berhasil ditambahkan!' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== STOCK (Multi-Warehouse) ==========

exports.getStocks = async (req, res) => {
    try {
        const { warehouseId, search } = req.query;
        const where = {};
        if (warehouseId) where.warehouseId = parseInt(warehouseId);

        const data = await prisma.uniformStock.findMany({
            where,
            include: {
                variant: {
                    include: {
                        item: { include: { category: true, clothingType: true, vendor: true, unit: true } },
                        size: true
                    }
                },
                warehouse: true
            },
            orderBy: { variant: { item: { name: 'asc' } } }
        });

        // Client-side search filter (on item name or SKU)
        let filtered = data;
        if (search) {
            const q = search.toLowerCase();
            filtered = data.filter(s =>
                s.variant.item.name.toLowerCase().includes(q) ||
                s.variant.sku.toLowerCase().includes(q) ||
                s.variant.sizeName.toLowerCase().includes(q)
            );
        }

        res.json(filtered);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ExcelJS is required at the top of the file

exports.downloadStockImportTemplate = async (req, res) => {
    try {
        const categories = await prisma.uniformCategory.findMany();
        const types = await prisma.uniformClothingType.findMany();
        const units = await prisma.uniformUnit.findMany();
        const sizes = await prisma.uniformSize.findMany();
        const warehouses = await prisma.uniformWarehouse.findMany();
        const vendors = await prisma.uniformVendor.findMany();

        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Template_Stok');

        sheet.columns = [
            { header: 'Kategori', key: 'cat', width: 20 },
            { header: 'Jenis Pakaian', key: 'type', width: 20 },
            { header: 'Unit', key: 'unit', width: 15 },
            { header: 'Gender', key: 'gender', width: 15 },
            { header: 'Ukuran', key: 'size', width: 15 },
            { header: 'Lokasi Gudang', key: 'wh', width: 20 },
            { header: 'Stok', key: 'stock', width: 15 },
            { header: 'Stok minimal', key: 'min', width: 15 }
        ];

        // Sample Data
        sheet.addRow(['Seragam Nasional', 'Kemeja Panjang', 'SMP', 'IKHWAN', 'M', 'Gudang Pusat', 50, 5]);

        // Helper to format arrays as comma-separated string for excel validation formulas
        const formatValidation = (arr, maxLen = 250) => {
            let str = `"${arr.join(',')}"`;
            if (str.length > maxLen) {
                // If the list is too long for direct validation formula, we will just use the first few elements and allow custom inputs.
                // Or better, we could create a hidden sheet. For now, limit the string length to prevent corrupted excel files.
                return `"${arr.slice(0, 15).join(',')}"`;
            }
            return str;
        };

        const catList = categories.map(c => c.name);
        const typeList = types.map(t => t.name);
        const unitList = units.map(u => u.name);
        const sizeList = sizes.map(s => s.name);
        const whList = warehouses.map(w => w.name);
        const vendorList = vendors.map(v => v.name);

        for (let i = 2; i <= 100; i++) {
            if (catList.length) sheet.getCell(`A${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formatValidation(catList)] };
            if (typeList.length) sheet.getCell(`B${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formatValidation(typeList)] };
            if (unitList.length) sheet.getCell(`C${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formatValidation(unitList)] };
            sheet.getCell(`D${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"IKHWAN,AKHWAT"'] };
            if (sizeList.length) sheet.getCell(`E${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formatValidation(sizeList)] };
            if (whList.length) sheet.getCell(`F${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formatValidation(whList)] };

            sheet.getCell(`G${i}`).dataValidation = { type: 'whole', operator: 'greaterThanOrEqual', formulae: [0] };
            sheet.getCell(`H${i}`).dataValidation = { type: 'whole', operator: 'greaterThanOrEqual', formulae: [0] };
            sheet.getCell(`I${i}`).dataValidation = { type: 'whole', operator: 'greaterThanOrEqual', formulae: [0] };
        }

        res.setHeader('Content-Disposition', 'attachment; filename="Template_Import_Stok.xlsx"');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.importStocks = async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'File Excel tidak ditemukan' });
        const xlsx = require('xlsx');
        const wb = xlsx.read(req.file.buffer, { type: 'buffer' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = xlsx.utils.sheet_to_json(ws, { header: 1 });
        if (rows.length < 2) return res.status(400).json({ error: 'File kosong atau tidak valid' });

        const header = rows[0];
        const hasVendor = header.includes('Vendor');
        const dataRows = rows.slice(1).filter(r => r.length > 0 && r[0]);
        let successCount = 0;
        let errors = [];

        for (let i = 0; i < dataRows.length; i++) {
            try {
                const row = dataRows[i];
                const catIn = row[0];
                const clothIn = row[1];
                const unitIn = row[2];
                const genderIn = row[3];
                const sizeIn = row[4];
                const whIn = row[5];
                const vendorIn = hasVendor ? row[6] : null;
                const qtyIn = hasVendor ? row[7] : row[6];

                if (!catIn || !clothIn || !genderIn || !sizeIn || !whIn || !qtyIn) {
                    errors.push(`Baris ${i + 2}: Kolom wajib tidak lengkap.`);
                    continue;
                }

                const cat = await prisma.uniformCategory.findFirst({ where: { name: String(catIn).trim() } });
                if (!cat) { errors.push(`Baris ${i + 2}: Kategori '${catIn}' tidak ditemukan.`); continue; }

                const cloth = await prisma.uniformClothingType.findFirst({ where: { name: String(clothIn).trim() } });
                if (!cloth) { errors.push(`Baris ${i + 2}: Jenis Pakaian '${clothIn}' tidak ditemukan.`); continue; }

                let unit = null;
                if (unitIn && String(unitIn).trim() !== '' && String(unitIn).trim().toUpperCase() !== 'UMUM' && String(unitIn).trim() !== '-') {
                    unit = await prisma.uniformUnit.findFirst({ where: { name: String(unitIn).trim() } });
                    if (!unit) { errors.push(`Baris ${i + 2}: Unit '${unitIn}' tidak ditemukan.`); continue; }
                }

                const size = await prisma.uniformSize.findFirst({ where: { name: String(sizeIn).trim().toUpperCase() } });
                if (!size) { errors.push(`Baris ${i + 2}: Ukuran '${sizeIn}' tidak ditemukan.`); continue; }

                const wh = await prisma.uniformWarehouse.findFirst({ where: { name: String(whIn).trim() } });
                if (!wh) { errors.push(`Baris ${i + 2}: Gudang '${whIn}' tidak ditemukan.`); continue; }

                const gender = String(genderIn).trim().toUpperCase();
                const itemName = `${cloth.name} ${cat.name} ${gender === 'IKHWAN' ? 'Ikhwan' : 'Akhwat'} ${unit ? unit.name : 'Umum'}`.trim();

                let item = await prisma.uniformItem.findFirst({
                    where: {
                        categoryId: cat.id,
                        clothingTypeId: cloth.id,
                        unitId: unit ? unit.id : null,
                        gender: gender
                    }
                });

                if (!item) {
                    errors.push(`Baris ${i + 2}: Barang '${itemName}' tidak ditemukan (hanya menambah stok).`);
                    continue;
                }

                let variant = await prisma.uniformVariant.findUnique({
                    where: {
                        itemId_sizeName: { itemId: item.id, sizeName: size.name }
                    }
                });

                if (!variant) {
                    errors.push(`Baris ${i + 2}: Varian ukuran '${size.name}' untuk barang '${itemName}' tidak ditemukan.`);
                    continue;
                }

                const qty = parseInt(qtyIn) || 0;
                const cost = 0; // Default cost

                if (qty > 0) {
                    const trcCode = await generateCode('TRX/SRG', 'uniformStockTransaction');
                    await prisma.$transaction(async (tx) => {
                        await tx.uniformStockTransaction.create({
                            data: {
                                code: trcCode, type: 'IN',
                                variantId: variant.id,
                                warehouseId: wh.id,
                                quantity: qty,
                                costPerUnit: cost,
                                totalCost: cost * qty,
                                reason: 'Import Excel',
                                createdById: req.user?.id || null
                            }
                        });

                        const existingStock = await tx.uniformStock.findUnique({
                            where: { variantId_warehouseId: { variantId: variant.id, warehouseId: wh.id } }
                        });

                        let newAvgCost = cost;
                        if (existingStock && existingStock.quantity > 0) {
                            const totalValue = (existingStock.quantity * existingStock.avgCost) + (qty * cost);
                            newAvgCost = totalValue / (existingStock.quantity + qty);
                        }

                        await tx.uniformStock.upsert({
                            where: { variantId_warehouseId: { variantId: variant.id, warehouseId: wh.id } },
                            create: {
                                variantId: variant.id, warehouseId: wh.id,
                                quantity: qty, avgCost: cost, minStock: item.minStock || 5
                            },
                            update: {
                                quantity: { increment: qty },
                                avgCost: newAvgCost,
                                minStock: item.minStock || 5
                            }
                        });
                    });
                    successCount++;
                }
            } catch (err) {
                errors.push(`Baris ${i + 2}: Error - ${err.message}`);
            }
        }

        if (errors.length > 0 && successCount === 0) {
            return res.status(400).json({ error: 'Import gagal.', details: errors });
        } else if (errors.length > 0) {
            return res.status(200).json({ message: `Berhasil import ${successCount} data, namun ada beberapa error.`, details: errors });
        }

        res.status(200).json({ message: `Berhasil mengimport ${successCount} data stok.` });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};


exports.createCategory = async (req, res) => {
    try {
        const data = await prisma.uniformCategory.create({ data: req.body });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateCategory = async (req, res) => {
    try {
        const data = await prisma.uniformCategory.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteCategory = async (req, res) => {
    try {
        await prisma.uniformCategory.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Kategori berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== JENIS PAKAIAN (CLOTHING TYPE) ==========

exports.getClothingTypes = async (req, res) => {
    try {
        const data = await prisma.uniformClothingType.findMany({
            orderBy: { name: 'asc' },
            include: { _count: { select: { items: true } } }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createClothingType = async (req, res) => {
    try {
        const data = await prisma.uniformClothingType.create({ data: { name: req.body.name } });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateClothingType = async (req, res) => {
    try {
        const data = await prisma.uniformClothingType.update({
            where: { id: parseInt(req.params.id) },
            data: { name: req.body.name }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteClothingType = async (req, res) => {
    try {
        await prisma.uniformClothingType.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Jenis pakaian berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== UKURAN (SIZE) ==========

exports.getSizes = async (req, res) => {
    try {
        const data = await prisma.uniformSize.findMany({
            orderBy: { sortOrder: 'asc' }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getVariants = async (req, res) => {
    try {
        const data = await prisma.uniformVariant.findMany({
            where: { isActive: true },
            include: {
                item: { include: { category: true, clothingType: true, unit: true, vendor: true } },
                size: true,
                stocks: { include: { warehouse: true } }
            },
            orderBy: { sku: 'asc' }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.downloadItemImportTemplate = async (req, res) => {
    try {
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Template_Barang');

        sheet.columns = [
            { header: 'Kategori', key: 'cat', width: 20 },
            { header: 'Jenis Pakaian', key: 'type', width: 20 },
            { header: 'Unit', key: 'unit', width: 15 },
            { header: 'Gender', key: 'gender', width: 15 },
            { header: 'Ukuran', key: 'size', width: 15 },
            { header: 'Vendor (Opsional)', key: 'vendor', width: 20 }
        ];

        // Sample Data
        sheet.addRow(['Seragam Nasional', 'Kemeja Panjang', 'SMP', 'IKHWAN', 'M', '']);

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Template_Import_Barang.xlsx"');
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.importItems = async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'File Excel tidak ditemukan' });
        const wb = xlsx.read(req.file.buffer, { type: 'buffer' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = xlsx.utils.sheet_to_json(ws, { header: 1 });
        if (rows.length < 2) return res.status(400).json({ error: 'File kosong atau tidak valid' });

        const dataRows = rows.slice(1).filter(r => r.length > 0 && r[0]);
        let successCount = 0;

        // Pre-fetch master data
        const cats = await prisma.uniformCategory.findMany();
        const cTypes = await prisma.uniformClothingType.findMany();
        const units = await prisma.uniformUnit.findMany();
        const sizes = await prisma.uniformSize.findMany();
        const vendors = await prisma.uniformVendor.findMany();

        for (let i = 0; i < dataRows.length; i++) {
            const [catIn, clothIn, unitIn, genderIn, sizeIn, vendorIn] = dataRows[i];

            if (!catIn || !clothIn || !genderIn || !sizeIn) {
                return res.status(400).json({ error: `Baris ${i + 2} ditolak: Kategori, Jenis, Gender, dan Ukuran wajib diisi.` });
            }

            // Validate Master Data (Case-insensitive matching)
            const cat = cats.find(c => c.name.toLowerCase() === String(catIn).trim().toLowerCase());
            if (!cat) return res.status(400).json({ error: `Baris ${i + 2} ditolak: Kategori '${catIn}' tidak ditemukan di Master Data.` });

            const cloth = cTypes.find(c => c.name.toLowerCase() === String(clothIn).trim().toLowerCase());
            if (!cloth) return res.status(400).json({ error: `Baris ${i + 2} ditolak: Jenis Pakaian '${clothIn}' tidak ditemukan di Master Data.` });

            let unit = null;
            if (unitIn && String(unitIn).trim() !== '' && String(unitIn).trim().toUpperCase() !== 'UMUM' && String(unitIn).trim() !== '-') {
                unit = units.find(u => u.name.toLowerCase() === String(unitIn).trim().toLowerCase());
                if (!unit) return res.status(400).json({ error: `Baris ${i + 2} ditolak: Unit '${unitIn}' tidak ditemukan di Master Data.` });
            }

            const sizeNameInput = String(sizeIn).trim().toUpperCase();
            const size = sizes.find(s => s.name.toUpperCase() === sizeNameInput);
            if (!size) return res.status(400).json({ error: `Baris ${i + 2} ditolak: Ukuran '${sizeIn}' tidak ditemukan di Master Data.` });

            let vendor = null;
            if (vendorIn) {
                vendor = vendors.find(v => v.name.toLowerCase() === String(vendorIn).trim().toLowerCase());
                if (!vendor) return res.status(400).json({ error: `Baris ${i + 2} ditolak: Vendor '${vendorIn}' tidak ditemukan di Master Data.` });
            }

            const gender = String(genderIn).trim().toUpperCase();
            if (gender !== 'IKHWAN' && gender !== 'AKHWAT') {
                return res.status(400).json({ error: `Baris ${i + 2} ditolak: Gender harus IKHWAN atau AKHWAT.` });
            }

            const itemName = `${cloth.name} ${cat.name} ${gender === 'IKHWAN' ? 'Ikhwan' : 'Akhwat'} ${unit ? unit.name : 'Umum'}`.trim();

            // Find or Create Item
            let item = await prisma.uniformItem.findFirst({
                where: {
                    categoryId: cat.id,
                    clothingTypeId: cloth.id,
                    unitId: unit ? unit.id : null,
                    gender: gender,
                    vendorId: vendor ? vendor.id : null
                }
            });

            if (!item) {
                const prefix = `SRG/${unit ? unit.name.toUpperCase() : 'ALL'}/${gender}/`;
                const lastItem = await prisma.uniformItem.findFirst({
                    where: { code: { startsWith: prefix } },
                    orderBy: { code: 'desc' }
                });
                let seq = 1;
                if (lastItem) {
                    const lastSeq = parseInt(lastItem.code.replace(prefix, ''), 10);
                    if (!isNaN(lastSeq)) seq = lastSeq + 1;
                }
                const code = `${prefix}${String(seq).padStart(3, '0')}`;

                item = await prisma.uniformItem.create({
                    data: {
                        name: itemName,
                        code: code,
                        categoryId: cat.id,
                        clothingTypeId: cloth.id,
                        unitId: unit ? unit.id : null,
                        gender: gender,
                        vendorId: vendor ? vendor.id : null,
                        sellPrice: 0,
                    }
                });
            }

            // Find or Create Variant
            let variant = await prisma.uniformVariant.findUnique({
                where: {
                    itemId_sizeName: { itemId: item.id, sizeName: size.name }
                }
            });

            if (!variant) {
                const sku = `${item.code}-${size.name}`;
                variant = await prisma.uniformVariant.create({
                    data: { itemId: item.id, sizeName: size.name, sku: sku }
                });
            }
            successCount++;
        }

        res.json({ message: `Berhasil mengimpor ${successCount} data barang master.` });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createSize = async (req, res) => {
    try {
        const { name, sortOrder } = req.body;
        const data = await prisma.uniformSize.create({ data: { name, sortOrder: parseInt(sortOrder || 0) } });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateSize = async (req, res) => {
    try {
        const { name, sortOrder } = req.body;
        const data = await prisma.uniformSize.update({
            where: { id: parseInt(req.params.id) },
            data: { name, sortOrder: sortOrder !== undefined ? parseInt(sortOrder) : undefined }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteSize = async (req, res) => {
    try {
        await prisma.uniformSize.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Ukuran berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== UNIT (JENJANG SEKOLAH) ==========

exports.getUnits = async (req, res) => {
    try {
        const data = await prisma.uniformUnit.findMany({
            orderBy: { id: 'asc' },
            include: { _count: { select: { items: true } } }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createUnit = async (req, res) => {
    try {
        const data = await prisma.uniformUnit.create({ data: { name: req.body.name } });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateUnit = async (req, res) => {
    try {
        const data = await prisma.uniformUnit.update({
            where: { id: parseInt(req.params.id) },
            data: { name: req.body.name }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteUnit = async (req, res) => {
    try {
        await prisma.uniformUnit.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Unit berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};



exports.applyPricingRules = async (req, res) => {
    try {
        const rules = await prisma.uniformPricingRule.findMany({ where: { isActive: true } });
        if (!rules.length) return res.json({ message: 'Tidak ada aturan harga aktif yang ditemukan.' });

        // Sort rules by specificity (most specific first)
        const sortedRules = rules.sort((a, b) => {
            const scoreA = (a.categoryId ? 1 : 0) + (a.clothingTypeId ? 1 : 0) + (a.unitId ? 1 : 0) + (a.gender ? 1 : 0) + (a.sizeNames ? 1 : 0);
            const scoreB = (b.categoryId ? 1 : 0) + (b.clothingTypeId ? 1 : 0) + (b.unitId ? 1 : 0) + (b.gender ? 1 : 0) + (b.sizeNames ? 1 : 0);
            return scoreB - scoreA;
        });

        const variants = await prisma.uniformVariant.findMany({
            include: { item: true }
        });

        let updateCount = 0;

        for (const variant of variants) {
            let matchedPrice = null;

            for (const rule of sortedRules) {
                let match = true;

                if (rule.categoryId && variant.item.categoryId !== rule.categoryId) match = false;
                if (rule.clothingTypeId && variant.item.clothingTypeId !== rule.clothingTypeId) match = false;
                if (rule.unitId && variant.item.unitId !== rule.unitId) match = false;
                if (rule.gender && variant.item.gender !== rule.gender) match = false;

                if (rule.sizeNames) {
                    const separator = rule.sizeNames.includes(';') ? ';' : ',';
                    const sizes = rule.sizeNames.split(separator).map(s => s.trim().toLowerCase());
                    const vSize = variant.sizeName || (variant.size ? variant.size.name : '');
                    if (!vSize || !sizes.includes(vSize.toLowerCase())) match = false;
                }

                if (match) {
                    matchedPrice = rule.price;
                    break;
                }
            }

            if (matchedPrice !== null && variant.sellPrice !== matchedPrice) {
                await prisma.uniformVariant.update({
                    where: { id: variant.id },
                    data: { sellPrice: matchedPrice }
                });
                updateCount++;
            }
        }

        res.json({ message: `Berhasil menerapkan harga ke ${updateCount} varian barang.` });
    } catch (error) {
        console.error('Apply Pricing Error:', error);
        res.status(500).json({ error: error.message });
    }
};



// ========== ITEM & VARIANT ==========

exports.getItems = async (req, res) => {
    try {
        const items = await prisma.uniformItem.findMany({
            orderBy: { name: 'asc' },
            include: { category: true, clothingType: true, unit: true }
        });
        res.json(items);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// Helper: Menghitung stok tersedia setelah dikurangi order yang belum keluar dari gudang
const enrichVariantsWithAvailableStock = async (variants) => {
    try {
        const pendingSaleItems = await prisma.uniformSaleItem.findMany({
            where: {
                status: { in: ['PENDING', 'SEDIA'] },
                sale: {
                    status: { notIn: ['CANCELLED', 'BATAL'] }
                }
            },
            select: {
                variantId: true,
                qty: true,
                qtyDelivered: true
            }
        });

        const reservedMap = {};
        for (const it of pendingSaleItems) {
            const unfulfilled = Math.max(0, it.qty - (it.qtyDelivered || 0));
            reservedMap[it.variantId] = (reservedMap[it.variantId] || 0) + unfulfilled;
        }

        return variants.map(v => {
            const totalPhysicalStock = (v.stocks || []).reduce((acc, s) => acc + (s.quantity || 0), 0);
            const reservedQty = reservedMap[v.id] || 0;
            const availableStock = Math.max(0, totalPhysicalStock - reservedQty);
            return {
                ...v,
                totalPhysicalStock,
                reservedQty,
                availableStock
            };
        });
    } catch (err) {
        console.error('Error enriching variants with available stock:', err);
        return variants.map(v => {
            const totalPhysicalStock = (v.stocks || []).reduce((acc, s) => acc + (s.quantity || 0), 0);
            return {
                ...v,
                totalPhysicalStock,
                reservedQty: 0,
                availableStock: totalPhysicalStock
            };
        });
    }
};

exports.getVariants = async (req, res) => {
    try {
        const variants = await prisma.uniformVariant.findMany({
            where: { isActive: true },
            include: { 
                item: { include: { category: true, clothingType: true, unit: true, vendor: true } }, 
                size: true,
                stocks: { include: { warehouse: true } }
            },
            orderBy: { sku: 'asc' }
        });
        const enriched = await enrichVariantsWithAvailableStock(variants);
        res.json(enriched);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.addManualStock = async (req, res) => {
    try {
        const {
            variantId,
            kategori, jenisPakaian, unit, gender, ukuran,
            gudang, vendor, hargaModal, stok, stokMinimal
        } = req.body;

        if (!gudang || !stok) {
            return res.status(400).json({ error: 'Gudang dan Stok wajib diisi.' });
        }
        if (!variantId && (!kategori || !jenisPakaian || !gender || !ukuran)) {
            return res.status(400).json({ error: 'Pilih Barang atau isi atribut lengkap jika barang baru.' });
        }

        const qty = parseInt(stok) || 0;
        const minStock = parseInt(stokMinimal) || 0;
        const cost = parseFloat(hargaModal) || 0;

        await prisma.$transaction(async (tx) => {
            let whObj = await tx.uniformWarehouse.findFirst({ where: { name: gudang } });
            if (!whObj) whObj = await tx.uniformWarehouse.create({ data: { name: gudang, location: '' } });

            let vendorObj = null;
            if (vendor && vendor.trim()) {
                vendorObj = await tx.uniformVendor.findFirst({ where: { name: vendor } });
                if (!vendorObj) vendorObj = await tx.uniformVendor.create({ data: { name: vendor } });
            }

            let variant;
            if (variantId) {
                variant = await tx.uniformVariant.findUnique({ where: { id: parseInt(variantId) }, include: { item: true } });
                if (!variant) throw new Error('Variant tidak ditemukan');
            } else {
                // Master Data (Upsert)
                const catObj = await tx.uniformCategory.findFirst({ where: { name: kategori } }) || await tx.uniformCategory.create({ data: { name: kategori } });
                const typeObj = await tx.uniformClothingType.findFirst({ where: { name: jenisPakaian } }) || await tx.uniformClothingType.create({ data: { name: jenisPakaian } });
                const sizeObj = await tx.uniformSize.findFirst({ where: { name: ukuran } }) || await tx.uniformSize.create({ data: { name: ukuran } });

                let unitObj = null;
                if (unit && unit.trim() !== '') {
                    unitObj = await tx.uniformUnit.findFirst({ where: { name: unit } }) || await tx.uniformUnit.create({ data: { name: unit } });
                }

                const genderCode = gender.toUpperCase() === 'IKHWAN' ? 'IK' : gender.toUpperCase() === 'AKHWAT' ? 'AK' : 'UN';
                const unitName = unitObj ? unitObj.name : 'ALL';
                const genderName = gender.toUpperCase() === 'IKHWAN' ? 'Ikhwan' : gender.toUpperCase() === 'AKHWAT' ? 'Akhwat' : '';

                let item = await tx.uniformItem.findFirst({
                    where: { categoryId: catObj.id, clothingTypeId: typeObj.id, gender: gender.toUpperCase(), unitId: unitObj ? unitObj.id : null }
                });

                if (!item) {
                    const prefix = `SRG/${unitName.toUpperCase()}/${genderCode}/`;
                    const count = await tx.uniformItem.count({ where: { code: { startsWith: prefix } } });
                    const code = `${prefix}${String(count + 1).padStart(3, '0')}`;
                    const itemName = `${typeObj.name} ${catObj.name} ${genderName} ${unitName === 'ALL' ? 'Umum' : unitName}`.trim();

                    item = await tx.uniformItem.create({
                        data: {
                            code, name: itemName, categoryId: catObj.id, clothingTypeId: typeObj.id,
                            gender: gender.toUpperCase(), unitId: unitObj ? unitObj.id : null,
                            vendorId: vendorObj ? vendorObj.id : null, sellPrice: 0, minStock
                        }
                    });
                } else if (minStock > 0 && item.minStock !== minStock) {
                    await tx.uniformItem.update({ where: { id: item.id }, data: { minStock } });
                }

                const sku = `${item.code}-${sizeObj.name}`;
                variant = await tx.uniformVariant.upsert({
                    where: { sku }, update: {},
                    create: { itemId: item.id, sku, sizeId: sizeObj.id, sizeName: sizeObj.name }
                });

                // Terapkan Aturan Harga Otomatis jika ada
                const rules = await tx.uniformPricingRule.findMany({ where: { isActive: true } });
                if (rules.length > 0) {
                    const sortedRules = rules.sort((a, b) => {
                        const scoreA = (a.categoryId ? 1 : 0) + (a.clothingTypeId ? 1 : 0) + (a.unitId ? 1 : 0) + (a.gender ? 1 : 0) + (a.sizeNames ? 1 : 0);
                        const scoreB = (b.categoryId ? 1 : 0) + (b.clothingTypeId ? 1 : 0) + (b.unitId ? 1 : 0) + (b.gender ? 1 : 0) + (b.sizeNames ? 1 : 0);
                        return scoreB - scoreA;
                    });
                    for (const rule of sortedRules) {
                        let match = true;
                        if (rule.categoryId && item.categoryId !== rule.categoryId) match = false;
                        if (rule.clothingTypeId && item.clothingTypeId !== rule.clothingTypeId) match = false;
                        if (rule.unitId && item.unitId !== rule.unitId) match = false;
                        if (rule.gender && item.gender !== rule.gender) match = false;
                        if (rule.sizeNames) {
                            const sizeList = rule.sizeNames.split(',').map(s => s.trim().toLowerCase());
                            if (!sizeList.includes(variant.sizeName.toLowerCase())) match = false;
                        }
                        if (match) {
                            await tx.uniformVariant.update({ where: { id: variant.id }, data: { sellPrice: rule.price } });
                            break;
                        }
                    }
                }
            }

            // Stock
            if (qty > 0) {
                const existingStock = await tx.uniformStock.findUnique({
                    where: { variantId_warehouseId: { variantId: variant.id, warehouseId: whObj.id } }
                });

                let newAvgCost = cost;
                if (existingStock && existingStock.quantity > 0) {
                    const totalValue = (existingStock.quantity * existingStock.avgCost) + (qty * cost);
                    newAvgCost = totalValue / (existingStock.quantity + qty);
                }

                await tx.uniformStock.upsert({
                    where: { variantId_warehouseId: { variantId: variant.id, warehouseId: whObj.id } },
                    create: {
                        variantId: variant.id, warehouseId: whObj.id,
                        quantity: qty, minStock, avgCost: cost
                    },
                    update: {
                        quantity: { increment: qty },
                        minStock: minStock > 0 ? minStock : undefined,
                        avgCost: newAvgCost
                    }
                });

                const trxCode = await generateCode('TRX/SRG', 'uniformStockTransaction');
                await tx.uniformStockTransaction.create({
                    data: {
                        code: trxCode,
                        variantId: variant.id, warehouseId: whObj.id,
                        type: 'IN', quantity: qty,
                        costPerUnit: cost, vendorId: vendorObj ? vendorObj.id : null,
                        note: 'Manual Entry'
                    }
                });
            }
        });

        res.json({ message: 'Stok berhasil ditambahkan!' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== STOCK (Multi-Warehouse) ==========

exports.getStocks = async (req, res) => {
    try {
        const { warehouseId, search } = req.query;
        const where = {};
        if (warehouseId) where.warehouseId = parseInt(warehouseId);

        const data = await prisma.uniformStock.findMany({
            where,
            include: {
                variant: {
                    include: {
                        item: { include: { category: true, clothingType: true, vendor: true, unit: true } },
                        size: true
                    }
                },
                warehouse: true
            },
            orderBy: { variant: { item: { name: 'asc' } } }
        });

        // Client-side search filter (on item name or SKU)
        let filtered = data;
        if (search) {
            const q = search.toLowerCase();
            filtered = data.filter(s =>
                s.variant.item.name.toLowerCase().includes(q) ||
                s.variant.sku.toLowerCase().includes(q) ||
                s.variant.sizeName.toLowerCase().includes(q)
            );
        }

        res.json(filtered);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ExcelJS is required at the top of the file

exports.downloadStockImportTemplate = async (req, res) => {
    try {
        const categories = await prisma.uniformCategory.findMany();
        const types = await prisma.uniformClothingType.findMany();
        const units = await prisma.uniformUnit.findMany();
        const sizes = await prisma.uniformSize.findMany();
        const warehouses = await prisma.uniformWarehouse.findMany();
        const vendors = await prisma.uniformVendor.findMany();

        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Template_Stok');

        sheet.columns = [
            { header: 'Kategori', key: 'cat', width: 20 },
            { header: 'Jenis Pakaian', key: 'type', width: 20 },
            { header: 'Unit', key: 'unit', width: 15 },
            { header: 'Gender', key: 'gender', width: 15 },
            { header: 'Ukuran', key: 'size', width: 15 },
            { header: 'Lokasi Gudang', key: 'wh', width: 20 },
            { header: 'Stok', key: 'stock', width: 15 },
            { header: 'Stok minimal', key: 'min', width: 15 }
        ];

        // Sample Data
        sheet.addRow(['Seragam Nasional', 'Kemeja Panjang', 'SMP', 'IKHWAN', 'M', 'Gudang Pusat', 50, 5]);

        // Helper to format arrays as comma-separated string for excel validation formulas
        const formatValidation = (arr, maxLen = 250) => {
            let str = `"${arr.join(',')}"`;
            if (str.length > maxLen) {
                // If the list is too long for direct validation formula, we will just use the first few elements and allow custom inputs.
                // Or better, we could create a hidden sheet. For now, limit the string length to prevent corrupted excel files.
                return `"${arr.slice(0, 15).join(',')}"`;
            }
            return str;
        };

        const catList = categories.map(c => c.name);
        const typeList = types.map(t => t.name);
        const unitList = units.map(u => u.name);
        const sizeList = sizes.map(s => s.name);
        const whList = warehouses.map(w => w.name);
        const vendorList = vendors.map(v => v.name);

        for (let i = 2; i <= 100; i++) {
            if (catList.length) sheet.getCell(`A${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formatValidation(catList)] };
            if (typeList.length) sheet.getCell(`B${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formatValidation(typeList)] };
            if (unitList.length) sheet.getCell(`C${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formatValidation(unitList)] };
            sheet.getCell(`D${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"IKHWAN,AKHWAT"'] };
            if (sizeList.length) sheet.getCell(`E${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formatValidation(sizeList)] };
            if (whList.length) sheet.getCell(`F${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formatValidation(whList)] };

            sheet.getCell(`G${i}`).dataValidation = { type: 'whole', operator: 'greaterThanOrEqual', formulae: [0] };
            sheet.getCell(`H${i}`).dataValidation = { type: 'whole', operator: 'greaterThanOrEqual', formulae: [0] };
            sheet.getCell(`I${i}`).dataValidation = { type: 'whole', operator: 'greaterThanOrEqual', formulae: [0] };
        }

        res.setHeader('Content-Disposition', 'attachment; filename="Template_Import_Stok.xlsx"');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.importStocks = async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'File Excel tidak ditemukan' });
        const xlsx = require('xlsx');
        const wb = xlsx.read(req.file.buffer, { type: 'buffer' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = xlsx.utils.sheet_to_json(ws, { header: 1 });
        if (rows.length < 2) return res.status(400).json({ error: 'File kosong atau tidak valid' });

        const header = rows[0];
        const hasVendor = header.includes('Vendor');
        const dataRows = rows.slice(1).filter(r => r.length > 0 && r[0]);
        let successCount = 0;
        let errors = [];

        // Generate a single base code for this entire import session
        const baseCode = await generateCode('TRX/SRG', 'uniformStockTransaction');

        try {
            await prisma.$transaction(async (tx) => {
                for (let i = 0; i < dataRows.length; i++) {
                    try {
                        const row = dataRows[i];
                        const catIn = row[0];
                        const clothIn = row[1];
                        const unitIn = row[2];
                        const genderIn = row[3];
                        const sizeIn = row[4];
                        const whIn = row[5];
                        const vendorIn = hasVendor ? row[6] : null;
                        const qtyIn = hasVendor ? row[7] : row[6];

                        const qty = parseInt(qtyIn) || 0;
                        if (qty <= 0) {
                            continue; // Silently skip rows with empty or zero quantity
                        }

                        if (!catIn || !clothIn || !genderIn || !sizeIn || !whIn) {
                            errors.push(`Baris ${i + 2}: Kolom identitas wajib tidak lengkap.`);
                            continue;
                        }

                        const cat = await tx.uniformCategory.findFirst({ where: { name: String(catIn).trim() } });
                        if (!cat) { errors.push(`Baris ${i + 2}: Kategori '${catIn}' tidak ditemukan.`); continue; }

                        const cloth = await tx.uniformClothingType.findFirst({ where: { name: String(clothIn).trim() } });
                        if (!cloth) { errors.push(`Baris ${i + 2}: Jenis Pakaian '${clothIn}' tidak ditemukan.`); continue; }

                        let unit = null;
                        if (unitIn && String(unitIn).trim() !== '' && String(unitIn).trim().toUpperCase() !== 'UMUM' && String(unitIn).trim() !== '-') {
                            unit = await tx.uniformUnit.findFirst({ where: { name: String(unitIn).trim() } });
                            if (!unit) { errors.push(`Baris ${i + 2}: Unit '${unitIn}' tidak ditemukan.`); continue; }
                        }

                        const size = await tx.uniformSize.findFirst({ where: { name: String(sizeIn).trim().toUpperCase() } });
                        if (!size) { errors.push(`Baris ${i + 2}: Ukuran '${sizeIn}' tidak ditemukan.`); continue; }

                        const wh = await tx.uniformWarehouse.findFirst({ where: { name: String(whIn).trim() } });
                        if (!wh) { errors.push(`Baris ${i + 2}: Gudang '${whIn}' tidak ditemukan.`); continue; }

                        const gender = String(genderIn).trim().toUpperCase();
                        const itemName = `${cloth.name} ${cat.name} ${gender === 'IKHWAN' ? 'Ikhwan' : 'Akhwat'} ${unit ? unit.name : 'Umum'}`.trim();

                        let item = await tx.uniformItem.findFirst({
                            where: {
                                categoryId: cat.id,
                                clothingTypeId: cloth.id,
                                unitId: unit ? unit.id : null,
                                gender: gender
                            }
                        });

                        if (!item) {
                            errors.push(`Baris ${i + 2}: Barang '${itemName}' tidak ditemukan (hanya menambah stok).`);
                            continue;
                        }

                        let variant = await tx.uniformVariant.findUnique({
                            where: {
                                itemId_sizeName: { itemId: item.id, sizeName: size.name }
                            }
                        });

                        if (!variant) {
                            errors.push(`Baris ${i + 2}: Varian ukuran '${size.name}' untuk barang '${itemName}' tidak ditemukan.`);
                            continue;
                        }

                        const cost = 0; // Default cost

                        // Append an index to make the code unique across all rows in the Excel file
                        const trcCode = dataRows.length > 1 ? `${baseCode}-${i + 1}` : baseCode;

                        await tx.uniformStockTransaction.create({
                            data: {
                                code: trcCode, type: 'IN',
                                variantId: variant.id,
                                warehouseId: wh.id,
                                quantity: qty,
                                costPerUnit: cost,
                                note: 'Import Excel'
                            }
                        });

                        const existingStock = await tx.uniformStock.findUnique({
                            where: { variantId_warehouseId: { variantId: variant.id, warehouseId: wh.id } }
                        });

                        let newAvgCost = cost;
                        if (existingStock && existingStock.quantity > 0) {
                            const totalValue = (existingStock.quantity * existingStock.avgCost) + (qty * cost);
                            newAvgCost = totalValue / (existingStock.quantity + qty);
                        }

                        await tx.uniformStock.upsert({
                            where: { variantId_warehouseId: { variantId: variant.id, warehouseId: wh.id } },
                            create: {
                                variantId: variant.id, warehouseId: wh.id,
                                quantity: qty, avgCost: cost, minStock: item.minStock || 5
                            },
                            update: {
                                quantity: { increment: qty },
                                avgCost: newAvgCost,
                                minStock: item.minStock || 5
                            }
                        });

                        successCount++;
                    } catch (err) {
                        const fullError = err.message ? err.message.replace(/\n/g, ' | ') : String(err);
                        errors.push(`Baris ${i + 2}: Error - ${fullError}`);
                    }
                }

                if (errors.length > 0) {
                    throw new Error("ROLLBACK_DUE_TO_ERRORS");
                }
            });
        } catch (error) {
            if (error.message !== "ROLLBACK_DUE_TO_ERRORS") {
                throw error;
            }
        }

        if (errors.length > 0) {
            return res.status(400).json({ error: 'Import dibatalkan secara keseluruhan karena ada error.', details: errors });
        }

        res.status(200).json({ message: `Berhasil mengimport ${successCount} data stok.` });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== STOCK TRANSACTION (IN/OUT/MUTATION/ADJUSTMENT) ==========

exports.getStockTransactions = async (req, res) => {
    try {
        const { type, warehouseId, startDate, endDate } = req.query;
        const where = {};
        if (type) where.type = type;
        if (warehouseId) where.warehouseId = parseInt(warehouseId);
        if (startDate || endDate) {
            where.createdAt = {};
            if (startDate) where.createdAt.gte = new Date(startDate);
            if (endDate) {
                const eDate = new Date(endDate);
                eDate.setHours(23, 59, 59, 999);
                where.createdAt.lte = eDate;
            }
        }

        const data = await prisma.uniformStockTransaction.findMany({
            where,
            include: {
                variant: { include: { item: true } },
                warehouse: { select: { id: true, name: true } },
                toWarehouse: { select: { id: true, name: true } },
                vendor: { select: { id: true, name: true } }
            },
            orderBy: { createdAt: 'desc' },
            take: 200
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createStockTransaction = async (req, res) => {
    const { type, variantId, warehouseId, toWarehouseId, quantity, reason, note, batch } = req.body;
    try {
        // Build list of items to process
        const itemsList = batch && Array.isArray(batch)
            ? batch.map(b => ({ variantId: parseInt(b.variantId), quantity: parseInt(b.quantity) }))
            : [{ variantId: parseInt(variantId), quantity: parseInt(quantity) }];

        const results = await prisma.$transaction(async (tx) => {
            const created = [];

            // Generate a single base code for the whole transaction batch
            const baseCode = await generateCode('TRX/SRG', 'uniformStockTransaction', tx);

            for (let i = 0; i < itemsList.length; i++) {
                const item = itemsList[i];
                // Append an index to make the code unique if there are multiple items
                const code = itemsList.length > 1 ? `${baseCode}-${i + 1}` : baseCode;
                const qty = item.quantity;

                let finalNote = note;
                if (!finalNote) {
                    if (type === 'IN') finalNote = 'Penambahan Stok Manual';
                    else if (type === 'OUT') finalNote = 'Pengurangan Stok Manual';
                    else if (type === 'ADJUSTMENT') finalNote = `Penyesuaian Stok: ${reason || ''}`;
                    else if (type === 'MUTATION') {
                        const fromWh = await tx.uniformWarehouse.findUnique({ where: { id: parseInt(warehouseId) } });
                        const toWh = await tx.uniformWarehouse.findUnique({ where: { id: parseInt(toWarehouseId) } });
                        finalNote = `Pindah Gudang dari ${fromWh?.name || 'Gudang'} ke ${toWh?.name || 'Gudang'}`;
                    }
                }

                // 1. Create transaction record
                const trx = await tx.uniformStockTransaction.create({
                    data: {
                        code, type,
                        variantId: item.variantId,
                        warehouseId: parseInt(warehouseId),
                        toWarehouseId: toWarehouseId ? parseInt(toWarehouseId) : null,
                        quantity: type === 'OUT' || type === 'ADJUSTMENT' ? -Math.abs(qty) : qty,
                        costPerUnit: 0,
                        totalCost: 0,
                        vendorId: null,
                        reason, note: finalNote,
                        createdById: req.user?.id || null
                    }
                });

                // 2. Update stock (upsert)
                if (type === 'IN') {
                    await tx.uniformStock.upsert({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: parseInt(warehouseId) } },
                        create: {
                            variantId: item.variantId,
                            warehouseId: parseInt(warehouseId),
                            quantity: qty,
                            avgCost: 0
                        },
                        update: {
                            quantity: { increment: qty }
                        }
                    });
                } else if (type === 'OUT' || type === 'ADJUSTMENT') {
                    const stock = await tx.uniformStock.findUnique({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: parseInt(warehouseId) } }
                    });
                    if (!stock || stock.quantity < Math.abs(qty)) {
                        const variant = await tx.uniformVariant.findUnique({ where: { id: item.variantId }, include: { item: true } });
                        throw new Error(`Stok tidak mencukupi untuk ${variant?.item?.name || 'barang'} (${variant?.sizeName || '-'})`);
                    }

                    await tx.uniformStock.update({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: parseInt(warehouseId) } },
                        data: { quantity: { decrement: Math.abs(qty) } }
                    });
                } else if (type === 'MUTATION') {
                    const stock = await tx.uniformStock.findUnique({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: parseInt(warehouseId) } }
                    });
                    if (!stock || stock.quantity < qty) {
                        const variant = await tx.uniformVariant.findUnique({ where: { id: item.variantId }, include: { item: true } });
                        throw new Error(`Stok tidak mencukupi untuk ${variant?.item?.name || 'barang'} (${variant?.sizeName || '-'})`);
                    }

                    await tx.uniformStock.update({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: parseInt(warehouseId) } },
                        data: { quantity: { decrement: qty } }
                    });

                    await tx.uniformStock.upsert({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: parseInt(toWarehouseId) } },
                        create: {
                            variantId: item.variantId,
                            warehouseId: parseInt(toWarehouseId),
                            quantity: qty,
                            avgCost: stock.avgCost
                        },
                        update: {
                            quantity: { increment: qty }
                        }
                    });
                }

                created.push(trx);
            }

            return created;
        });

        res.json(results.length === 1 ? results[0] : { message: `${results.length} transaksi berhasil disimpan`, transactions: results });
    } catch (error) {
        console.error('Stock Transaction Error:', error);
        res.status(500).json({ error: error.message });
    }
};

// ========== PACKAGES (SPMB) ==========

exports.getPackages = async (req, res) => {
    try {
        const data = await prisma.uniformPackage.findMany({
            where: { isActive: true },
            include: {
                items: {
                    include: { item: { include: { category: true, clothingType: true, unit: true } } }
                }
            },
            orderBy: { name: 'asc' }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createPackage = async (req, res) => {
    const { name, targetUnit, gender, price, isFixedPrice, items } = req.body;
    try {
        const pkg = await prisma.uniformPackage.create({
            data: {
                name, targetUnit, gender,
                price: parseFloat(price || 0),
                isFixedPrice: isFixedPrice !== false,
                items: {
                    create: (items || []).map(i => ({
                        itemId: parseInt(i.itemId),
                        qty: parseInt(i.qty || 1)
                    }))
                }
            },
            include: { items: { include: { item: true } } }
        });
        res.json(pkg);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updatePackage = async (req, res) => {
    const { name, targetUnit, gender, price, isFixedPrice, items, isActive } = req.body;
    const id = parseInt(req.params.id);
    try {
        // Delete existing items and recreate
        if (items) {
            await prisma.uniformPackageItem.deleteMany({ where: { packageId: id } });
        }
        const pkg = await prisma.uniformPackage.update({
            where: { id },
            data: {
                name, targetUnit, gender,
                price: price !== undefined ? parseFloat(price) : undefined,
                isFixedPrice,
                isActive,
                ...(items ? {
                    items: {
                        create: items.map(i => ({
                            itemId: parseInt(i.itemId),
                            qty: parseInt(i.qty || 1)
                        }))
                    }
                } : {})
            },
            include: { items: { include: { item: true } } }
        });
        res.json(pkg);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deletePackage = async (req, res) => {
    try {
        await prisma.uniformPackage.update({
            where: { id: parseInt(req.params.id) },
            data: { isActive: false }
        });
        res.json({ message: 'Paket berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== VENDOR ==========

exports.getVendors = async (req, res) => {
    try {
        const data = await prisma.uniformVendor.findMany({
            where: { isActive: true },
            orderBy: { name: 'asc' },
            include: {
                selections: { include: { project: true } },
                mous: { include: { project: true } },
                evaluations: { include: { project: true } }
            }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createVendor = async (req, res) => {
    try {
        const data = await prisma.uniformVendor.create({ data: req.body });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateVendor = async (req, res) => {
    try {
        const data = await prisma.uniformVendor.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteVendor = async (req, res) => {
    try {
        await prisma.uniformVendor.update({
            where: { id: parseInt(req.params.id) },
            data: { isActive: false }
        });
        res.json({ message: 'Vendor berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// Helper: Ekstrak jenjang pendidikan (SD, SMP, SMA, PONPES, TK, TAUD, MIT) dari teks unit/pesanan
const EDUCATION_LEVEL_MATCHERS = [
    { key: 'SD', label: 'SD / SDIT', regex: /\b(sd|sdit|sekolah\s+dasar)\b/i },
    { key: 'SMP', label: 'SMP / SMPIT', regex: /\b(smp|smpit|sekolah\s+menengah\s+pertama)\b/i },
    { key: 'SMA', label: 'SMA / SMAIT', regex: /\b(sma|smait|sekolah\s+menengah\s+atas)\b/i },
    { key: 'PONPES', label: 'Pondok Pesantren', regex: /\b(ponpes|pondok\s*pesantren|pesantren)\b/i },
    { key: 'TK', label: 'TK / TKIT', regex: /\b(tk|tkit|taman\s+kanak)\b/i },
    { key: 'TAUD', label: 'TAUD', regex: /\b(taud)\b/i },
    { key: 'MIT', label: 'MIT', regex: /\b(mit|madrasah\s+ibtidaiyah)\b/i }
];

const extractEducationLevels = (text) => {
    if (!text || typeof text !== 'string') return [];
    return EDUCATION_LEVEL_MATCHERS
        .filter(m => m.regex.test(text))
        .map(m => m.key);
};

const extractSaleEducationLevels = (sale) => {
    if (!sale) return [];
    const explicitSources = [
        sale.targetUnit,
        sale.package?.targetUnit,
        ...(sale.salePackages || []).map(sp => sp.package?.targetUnit),
        ...(sale.items || []).map(i => i.variant?.item?.unit?.name)
    ].filter(Boolean);

    const explicitLevels = [...new Set(explicitSources.flatMap(extractEducationLevels))];
    if (explicitLevels.length > 0) return explicitLevels;

    const fallbackSources = [
        sale.package?.name,
        ...(sale.salePackages || []).map(sp => sp.package?.name),
        ...(sale.items || []).map(i => i.itemName),
        sale.studentClass,
        sale.customerName
    ].filter(Boolean);

    return [...new Set(fallbackSources.flatMap(extractEducationLevels))];
};

const getUserUnitFilterInfo = async (reqUser) => {
    if (!reqUser) return { isGlobalOrSarpras: false, userLevels: [], unitName: '' };
    const globalRoles = ['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS', 'BIDANG_IT', 'AUDITOR'];
    const pos = (reqUser.position || '').toLowerCase();
    const sarprasKeywords = ['sarana dan prasarana', 'manajemen aset', 'gudang', 'logistik'];

    let unitName = reqUser.unit?.name || '';
    if (!unitName && reqUser.unitId) {
        const u = await prisma.unit.findUnique({ where: { id: parseInt(reqUser.unitId) }, select: { name: true } });
        unitName = u?.name || '';
    }
    const unitLower = unitName.toLowerCase();
    const isGlobalOrSarpras = globalRoles.includes(reqUser.role) ||
        sarprasKeywords.some(kw => pos.includes(kw) || unitLower.includes(kw));

    const combinedText = `${unitName} ${reqUser.position || ''} ${reqUser.name || ''}`;
    const userLevels = extractEducationLevels(combinedText);
    return { isGlobalOrSarpras, userLevels, unitName };
};

// ========== SALES (POS / SPMB / UNIT ORDER) ==========

exports.getSales = async (req, res) => {
    try {
        const { type, status, paymentStatus, search, startDate, endDate } = req.query;
        const where = {};
        if (type) where.type = type;
        if (status) where.status = status;
        if (paymentStatus) where.paymentStatus = paymentStatus;
        if (startDate || endDate) {
            where.createdAt = {};
            if (startDate) where.createdAt.gte = new Date(startDate);
            if (endDate) {
                const eDate = new Date(endDate);
                eDate.setHours(23, 59, 59, 999);
                where.createdAt.lte = eDate;
            }
        }
        if (search) {
            where.OR = [
                { code: { contains: search } },
                { customerName: { contains: search } },
                { studentName: { contains: search } }
            ];
        }

        let orderBy = [{ createdAt: 'desc' }];
        if (status === 'COMPLETED' || status === 'SELESAI') {
            orderBy = [{ completedAt: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }];
        }

        const { isGlobalOrSarpras, userLevels, unitName } = await getUserUnitFilterInfo(req.user);

        let data = await prisma.uniformSale.findMany({
            where,
            include: {
                warehouse: { select: { id: true, name: true } },
                package: { select: { id: true, name: true, targetUnit: true } }, // Legacy
                salePackages: { include: { package: { select: { id: true, name: true, targetUnit: true } } } },
                items: { include: { variant: { include: { item: { include: { unit: true } }, stocks: true } } } },
                schedule: { select: { id: true, title: true, date: true } }
            },
            orderBy,
            take: isGlobalOrSarpras ? 200 : 500
        });

        if (!isGlobalOrSarpras && userLevels.length > 0) {
            data = data.filter(sale => {
                const saleLevels = extractSaleEducationLevels(sale);
                if (saleLevels.some(lvl => userLevels.includes(lvl))) return true;
                if (unitName && sale.targetUnit && sale.targetUnit.toLowerCase() === unitName.toLowerCase()) return true;
                return false;
            });
        }

        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.exportSalesToExcel = async (req, res) => {
    try {
        const { type, status, paymentStatus, search, isOverdue30Days, startDate, endDate } = req.query;
        const where = {};
        if (type) {
            if (type === 'SPMB') {
                where.type = 'SPMB';
            } else if (type === 'RETAIL') {
                where.type = { not: 'SPMB' };
            } else {
                where.type = type;
            }
        }
        if (status) where.status = status;
        if (paymentStatus) where.paymentStatus = paymentStatus;
        if (startDate || endDate) {
            where.createdAt = {};
            if (startDate) where.createdAt.gte = new Date(startDate);
            if (endDate) {
                const eDate = new Date(endDate);
                eDate.setHours(23, 59, 59, 999);
                where.createdAt.lte = eDate;
            }
        }
        if (search) {
            where.OR = [
                { code: { contains: search } },
                { customerName: { contains: search } },
                { studentName: { contains: search } }
            ];
        }

        const now = new Date();
        const thirtyDaysAgo = new Date(now.getTime() - (30 * 24 * 60 * 60 * 1000));

        const { isGlobalOrSarpras, userLevels, unitName } = await getUserUnitFilterInfo(req.user);

        let data = await prisma.uniformSale.findMany({
            where,
            include: {
                warehouse: { select: { id: true, name: true } },
                package: { select: { id: true, name: true, targetUnit: true } },
                salePackages: { include: { package: { select: { id: true, name: true, targetUnit: true } } } },
                items: { include: { variant: { include: { item: { include: { unit: true } } } } } }
            },
            orderBy: { createdAt: 'desc' }
        });

        if (!isGlobalOrSarpras && userLevels.length > 0) {
            data = data.filter(sale => {
                const saleLevels = extractSaleEducationLevels(sale);
                if (saleLevels.some(lvl => userLevels.includes(lvl))) return true;
                if (unitName && sale.targetUnit && sale.targetUnit.toLowerCase() === unitName.toLowerCase()) return true;
                return false;
            });
        }

        if (isOverdue30Days === 'true') {
            data = data.filter(s => getReadyOverdueInfo(s).isOverdue30);
        }

        const workbook = new ExcelJS.Workbook();
        const sheetName = type === 'SPMB' ? 'Pesanan_SPMB' : (type === 'RETAIL' ? 'Pesanan_Warid' : 'Daftar_Pesanan');
        const sheet = workbook.addWorksheet(sheetName);

        sheet.columns = [
            { header: 'No', key: 'no', width: 6 },
            { header: 'Kode Invoice', key: 'code', width: 22 },
            { header: 'Tanggal Pesan', key: 'date', width: 15 },
            { header: 'Tipe', key: 'type', width: 12 },
            { header: 'Nama Pemesan / Siswa', key: 'name', width: 28 },
            { header: 'No HP / WA', key: 'phone', width: 18 },
            { header: 'Unit / Jenjang', key: 'unit', width: 16 },
            { header: 'Status Pesanan', key: 'status', width: 18 },
            { header: 'Status Bayar', key: 'paymentStatus', width: 16 },
            { header: 'Rincian Seragam & Ukuran', key: 'items', width: 45 },
            { header: 'Total Tagihan (Rp)', key: 'totalAmount', width: 20 },
            { header: 'Terbayar (Rp)', key: 'paidAmount', width: 18 },
            { header: 'Sisa Piutang (Rp)', key: 'unpaidAmount', width: 18 },
            { header: 'Catatan / Gudang', key: 'notes', width: 30 }
        ];

        // Style header row
        const headerRow = sheet.getRow(1);
        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        headerRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1E40AF' }
        };
        headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
        headerRow.height = 28;

        let totalTagihan = 0;
        let totalTerbayar = 0;
        let totalPiutang = 0;

        data.forEach((s, idx) => {
            const rowNo = idx + 1;
            const orderDate = new Date(s.createdAt).toLocaleDateString('id-ID');
            const customer = s.customerName || s.studentName || '-';
            const phone = s.customerPhone || '-';
            const unit = s.targetUnit || '-';
            const tagihan = s.totalAmount || 0;
            const terbayar = s.paidAmount || 0;
            const piutang = Math.max(0, tagihan - terbayar);

            totalTagihan += tagihan;
            totalTerbayar += terbayar;
            totalPiutang += piutang;

            let itemsStr = (s.items || []).map(i => `${i.itemName} (${i.size}) x${i.qty} [${i.status}]`).join('; ');
            if (!itemsStr && s.salePackages && s.salePackages.length > 0) {
                itemsStr = s.salePackages.map(sp => `${sp.package?.name || 'Paket'} (x${sp.qty})`).join('; ');
            } else if (!itemsStr && s.package) {
                itemsStr = `${s.package.name || 'Paket'}`;
            }

            if (s.note && s.note.includes('[NAMADADA')) {
                const matches = [...s.note.matchAll(/\[(NAMADADA(?:_PUTIH|_COKLAT)?):(\d+):/g)];
                matches.forEach(m => {
                    const ndType = m[1].includes('PUTIH') ? 'Nama Dada Putih' : 'Nama Dada Coklat';
                    itemsStr += `${itemsStr ? '; ' : ''}${ndType} x${m[2]}`;
                });
            }

            const row = sheet.addRow({
                no: rowNo,
                code: s.code,
                date: orderDate,
                type: s.type,
                name: customer,
                phone: phone,
                unit: unit,
                status: s.status,
                paymentStatus: s.paymentStatus === 'PAID' ? 'LUNAS' : s.paymentStatus === 'PARTIAL' ? 'SEBAGIAN' : 'BELUM BAYAR',
                items: itemsStr,
                totalAmount: tagihan,
                paidAmount: terbayar,
                unpaidAmount: piutang,
                notes: s.note || ''
            });

            row.alignment = { vertical: 'middle' };
            row.getCell('no').alignment = { horizontal: 'center', vertical: 'middle' };
            row.getCell('code').alignment = { horizontal: 'center', vertical: 'middle' };
            row.getCell('date').alignment = { horizontal: 'center', vertical: 'middle' };
            row.getCell('type').alignment = { horizontal: 'center', vertical: 'middle' };
            row.getCell('phone').alignment = { horizontal: 'center', vertical: 'middle' };
            row.getCell('unit').alignment = { horizontal: 'center', vertical: 'middle' };
            row.getCell('status').alignment = { horizontal: 'center', vertical: 'middle' };
            row.getCell('paymentStatus').alignment = { horizontal: 'center', vertical: 'middle' };
            row.getCell('totalAmount').numFmt = '#,##0';
            row.getCell('paidAmount').numFmt = '#,##0';
            row.getCell('unpaidAmount').numFmt = '#,##0';
        });

        // Add Summary Total Row
        const totalRow = sheet.addRow({
            no: '',
            code: 'TOTAL KESELURUHAN',
            date: '',
            type: '',
            name: '',
            phone: '',
            unit: '',
            status: '',
            paymentStatus: '',
            items: `${data.length} Pesanan`,
            totalAmount: totalTagihan,
            paidAmount: totalTerbayar,
            unpaidAmount: totalPiutang,
            notes: ''
        });

        totalRow.font = { bold: true };
        totalRow.getCell('totalAmount').numFmt = '#,##0';
        totalRow.getCell('paidAmount').numFmt = '#,##0';
        totalRow.getCell('unpaidAmount').numFmt = '#,##0';
        totalRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF1F5F9' }
        };

        const filePrefix = type === 'SPMB' ? 'Laporan_Pesanan_SPMB' : (type === 'RETAIL' ? 'Laporan_Pesanan_Warid' : 'Laporan_Pesanan_Seragam');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename=${filePrefix}_${Date.now()}.xlsx`);

        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error('Export Sales Error:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.getBatchInvoices = async (req, res) => {
    try {
        const { ids } = req.query;
        if (!ids) return res.status(400).json({ error: 'Parameter ids wajib diisi' });
        const idList = ids.split(',').map(id => parseInt(id.trim())).filter(id => !isNaN(id));
        if (idList.length === 0) return res.status(400).json({ error: 'Daftar ID tidak valid' });

        const sales = await prisma.uniformSale.findMany({
            where: { id: { in: idList } },
            include: {
                warehouse: true,
                package: { include: { items: { include: { item: true } } } },
                salePackages: { include: { package: { include: { items: { include: { item: true } } } } } },
                items: {
                    include: {
                        variant: { include: { item: true } }
                    },
                    orderBy: { id: 'asc' }
                },
                schedule: true
            },
            orderBy: { id: 'asc' }
        });

        res.json(sales);
    } catch (error) {
        console.error('getBatchInvoices Error:', error);
        res.status(500).json({ error: error.message });
    }
};

const parseDeadlineInfo = (rawDeadline, saleNote, salePaymentStatus) => {
    let deadlineStr = rawDeadline;
    if (!deadlineStr && saleNote && saleNote.includes('[DEADLINE:')) {
        const match = saleNote.match(/\[DEADLINE:(.*?)\]/);
        if (match && match[1]) deadlineStr = match[1].trim();
    }

    if (!deadlineStr) {
        return {
            raw: null,
            displayText: 'Sesuai Ketentuan SPMB / Sebelum Pengambilan Seragam',
            isOverdue: false
        };
    }

    let deadlineDate = null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(deadlineStr)) {
        deadlineDate = new Date(deadlineStr + 'T23:59:59');
    } else {
        const parsed = new Date(deadlineStr);
        if (!isNaN(parsed.getTime())) deadlineDate = parsed;
    }

    let isOverdue = false;
    let displayText = deadlineStr;

    if (deadlineDate && !isNaN(deadlineDate.getTime())) {
        const options = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
        displayText = deadlineDate.toLocaleDateString('id-ID', options);
        
        const now = new Date();
        if (now > deadlineDate && salePaymentStatus !== 'PAID') {
            isOverdue = true;
        }
    }

    return {
        raw: deadlineStr,
        displayText,
        isOverdue
    };
};

exports.sendSpmbBillingWhatsApp = async (req, res) => {
    try {
        const { id } = req.params;
        const { deadline, customNote, phone } = req.body || {};

        const sale = await prisma.uniformSale.findUnique({
            where: { id: parseInt(id) },
            include: {
                package: true,
                salePackages: { include: { package: true } },
                items: { include: { variant: { include: { item: true } } } }
            }
        });

        if (!sale) return res.status(404).json({ error: 'Pesanan tidak ditemukan' });
        
        const targetPhone = phone || sale.customerPhone;
        if (!targetPhone) return res.status(400).json({ error: 'Nomor WhatsApp pemesan tidak tersedia' });

        // Update phone / note deadline if provided
        const updateData = {};
        if (phone && phone !== sale.customerPhone) updateData.customerPhone = phone;
        if (deadline) {
            let cleanNote = (sale.note || '').replace(/\[DEADLINE:[^\]]*\]/g, '').trim();
            cleanNote = (cleanNote ? cleanNote + '\n' : '') + `[DEADLINE:${deadline}]`;
            updateData.note = cleanNote;
        }

        if (Object.keys(updateData).length > 0) {
            await prisma.uniformSale.update({
                where: { id: parseInt(id) },
                data: updateData
            });
        }

        const clientUrl = process.env.CLIENT_URL || 'https://aset.dareliman.sch.id';
        const invoiceLink = `${clientUrl}/public/invoice-seragam/${sale.id}`;
        const unitName = sale.targetUnit || 'Sekolah Dar el-Iman';

        // 3. Rincian Pembayaran
        const totalTagihan = (sale.totalAmount || 0).toLocaleString('id-ID');
        const sudahBayar = (sale.paidAmount || 0).toLocaleString('id-ID');
        const sisaTagihan = Math.max(0, (sale.totalAmount || 0) - (sale.paidAmount || 0)).toLocaleString('id-ID');
        const statusBayar = sale.paymentStatus === 'PAID' ? 'LUNAS' : (sale.paymentStatus === 'PARTIAL' ? 'SEBAGIAN (PARSIAL)' : 'BELUM LUNAS');

        // 4. Batas Pembayaran & Deteksi Jatuh Tempo
        const deadlineInfo = parseDeadlineInfo(deadline, sale.note, sale.paymentStatus);

        let message = '';
        if (deadlineInfo.isOverdue) {
            message = `*⚠️ PENGINGAT JATUH TEMPO PEMESANAN SERAGAM SPMB*\n*YAYASAN DAR EL-IMAN PADANG*\n\n` +
                `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
                `Yth. *Admin Unit ${unitName}*\n` +
                `Yayasan Dar El-Iman Padang\n\n` +
                `⚠️ *PERINGATAN JATUH TEMPO:*\n` +
                `Batas waktu pembayaran tagihan pemesanan seragam sekolah (SPMB) untuk unit *${unitName}* telah *MELEWATI BATAS WAKTU (${deadlineInfo.displayText})*.\n\n` +
                `Mohon bantuan untuk segera melakukan penyelesaian pembayaran:\n` +
                `• Kode Invoice: *${sale.code}*\n\n` +
                `💰 *RINCIAN PEMBAYARAN:*\n` +
                `• Total Tagihan: *Rp ${totalTagihan}*\n` +
                `• Sudah Dibayar: Rp ${sudahBayar}\n` +
                `• Sisa Pembayaran: *Rp ${sisaTagihan}*\n` +
                `• Status: *${statusBayar}*\n\n` +
                `⏳ *BATAS PEMBAYARAN:*\n` +
                `• Batas Waktu: *${deadlineInfo.displayText} (JATUH TEMPO)*\n\n` +
                `📄 *INVOICE DIGITAL & DETAIL PESANAN:*\n` +
                `${invoiceLink}\n\n` +
                (customNote ? `📌 *Catatan:* ${customNote}\n\n` : '') +
                `Mohon konfirmasi jika telah melakukan pembayaran.\n` +
                `Jazakumullahu Khairan Katsiran.\n\n` +
                `*Admin Bidang Sarana Yayasan Dar El-Iman*`;
        } else {
            message = `*TAGIHAN PEMESANAN SERAGAM SPMB*\n*YAYASAN DAR EL-IMAN PADANG*\n\n` +
                `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
                `Yth. *Admin Unit ${unitName}*\n` +
                `Yayasan Dar El-Iman Padang\n\n` +
                `Berikut kami sampaikan rincian tagihan pemesanan seragam sekolah (SPMB) untuk unit *${unitName}*:\n` +
                `• Kode Invoice: *${sale.code}*\n\n` +
                `💰 *RINCIAN PEMBAYARAN:*\n` +
                `• Total Tagihan: *Rp ${totalTagihan}*\n` +
                `• Sudah Dibayar: Rp ${sudahBayar}\n` +
                `• Sisa Pembayaran: *Rp ${sisaTagihan}*\n` +
                `• Status: *${statusBayar}*\n\n` +
                `⏳ *BATAS PEMBAYARAN:*\n` +
                `• Batas Waktu: *${deadlineInfo.displayText}*\n\n` +
                `📄 *INVOICE DIGITAL & DETAIL PESANAN:*\n` +
                `${invoiceLink}\n\n` +
                (customNote ? `📌 *Catatan:* ${customNote}\n\n` : '') +
                `Mohon konfirmasi jika telah melakukan pembayaran.\n` +
                `Jazakumullahu Khairan Katsiran.\n\n` +
                `*Admin Bidang Sarana Yayasan Dar El-Iman*`;
        }

        await sendMessage(targetPhone, message);

        res.json({ 
            message: deadlineInfo.isOverdue ? 'Pengingat jatuh tempo berhasil dikirim ke Admin Unit' : 'Tagihan WhatsApp berhasil dikirim ke Admin Unit', 
            phone: targetPhone,
            isOverdue: deadlineInfo.isOverdue
        });
    } catch (error) {
        console.error('sendSpmbBillingWhatsApp Error:', error);
        res.status(500).json({ error: error.message });
    }
};

// Helper: cek apakah seluruh item aktif pesanan sudah SEDIA (tanpa PENDING/INDENT/TIDAK_TERSEDIA/BACKORDER) dan > 30 hari
const getReadyOverdueInfo = (sale) => {
    if (!sale) return { isOverdue30: false, daysReady: 0 };
    const isDone = ['SELESAI', 'COMPLETED', 'CANCELLED', 'BATAL'].includes(sale.status);
    if (isDone) return { isOverdue30: false, daysReady: 0 };

    const items = Array.isArray(sale.items) ? sale.items : [];
    const ndStatuses = [];
    if (sale.note && typeof sale.note === 'string' && sale.note.includes('[NAMADADA')) {
        const matches = [...sale.note.matchAll(/\[(NAMADADA(?:_PUTIH|_COKLAT)?):(\d+):(\d+)(?::([A-Z_]+))?\]/g)];
        for (const m of matches) {
            ndStatuses.push(m[4] || 'PENDING');
        }
    }

    const allStatuses = [...items.map(i => i.status || 'PENDING'), ...ndStatuses];
    if (allStatuses.length === 0) return { isOverdue30: false, daysReady: 0 };

    const hasBlockingStatus = allStatuses.some(st => ['PENDING', 'INDENT', 'TIDAK_TERSEDIA', 'BACKORDER'].includes(st));
    const hasSedia = allStatuses.some(st => st === 'SEDIA');
    if (hasBlockingStatus || !hasSedia) return { isOverdue30: false, daysReady: 0 };

    const refDate = new Date(sale.updatedAt || sale.createdAt || 0);
    if (isNaN(refDate.getTime())) return { isOverdue30: false, daysReady: 0 };

    const daysReady = Math.floor((Date.now() - refDate.getTime()) / (24 * 60 * 60 * 1000));
    return { isOverdue30: daysReady > 30, daysReady };
};

exports.sendPickupReminderWhatsApp = async (req, res) => {
    try {
        const { id } = req.params;
        const { phone } = req.body || {};

        const sale = await prisma.uniformSale.findUnique({
            where: { id: parseInt(id) },
            include: {
                warehouse: { select: { id: true, name: true } },
                items: {
                    include: {
                        pickupWarehouse: { select: { id: true, name: true } },
                        variant: { include: { item: true } }
                    }
                }
            }
        });

        if (!sale) return res.status(404).json({ error: 'Pesanan tidak ditemukan' });
        if (sale.type !== 'RETAIL') {
            return res.status(400).json({ error: 'Pengingat pengambilan hanya berlaku untuk pesanan Warid (Wali Murid).' });
        }

        const { isOverdue30, daysReady } = getReadyOverdueInfo(sale);
        if (!isOverdue30) {
            return res.status(400).json({
                error: 'Pesanan belum memenuhi syarat pengingat (harus semua item berstatus SEDIA tanpa indent/pending dan lebih dari 30 hari).'
            });
        }

        const targetPhone = phone || sale.customerPhone;
        if (!targetPhone) return res.status(400).json({ error: 'Nomor WhatsApp pemesan tidak tersedia' });

        // Susun daftar item yang siap diambil
        const readyLines = [];
        const warehouseNames = new Set();
        for (const item of (sale.items || [])) {
            if (item.status === 'SEDIA') {
                const label = `${item.itemName || item.variant?.item?.name || 'Seragam'}${item.size && item.size !== '-' ? ` (${item.size})` : ''}`;
                readyLines.push(`• ${label} x${item.qty}`);
                if (item.pickupWarehouse?.name) warehouseNames.add(item.pickupWarehouse.name);
            }
        }
        if (sale.note && sale.note.includes('[NAMADADA')) {
            const matches = [...sale.note.matchAll(/\[(NAMADADA(?:_PUTIH|_COKLAT)?):(\d+):(\d+)(?::([A-Z_]+))?\]/g)];
            for (const m of matches) {
                if ((m[4] || 'PENDING') === 'SEDIA') {
                    const ndLabel = m[1] === 'NAMADADA_PUTIH' ? 'Nama Dada (Bordir) - Putih' : m[1] === 'NAMADADA_COKLAT' ? 'Nama Dada (Bordir) - Coklat' : 'Nama Dada (Bordir)';
                    readyLines.push(`• ${ndLabel} x${m[2]}`);
                }
            }
        }

        const pickupLocationText = warehouseNames.size > 0
            ? Array.from(warehouseNames).join(', ')
            : (sale.warehouse?.name || 'Gudang Seragam Yayasan Dar El-Iman');

        const sisaTagihan = Math.max(0, (sale.totalAmount || 0) - (sale.paidAmount || 0));
        const paymentLine = sale.paymentStatus === 'PAID'
            ? `• Status Pembayaran: *LUNAS*`
            : `• Sisa Tagihan: *Rp ${sisaTagihan.toLocaleString('id-ID')}* (${sale.paymentStatus === 'PARTIAL' ? 'PARSIAL' : 'BELUM LUNAS'})`;

        const clientUrl = process.env.CLIENT_URL || 'https://sarpras.dareliman.or.id';
        const invoiceLink = `${clientUrl}/public/invoice-seragam/${sale.id}`;
        const recipientName = sale.customerName || sale.studentName || 'Bapak/Ibu Wali Murid';
        const studentInfo = sale.studentName && sale.studentName !== sale.customerName
            ? `\n• Nama Siswa: *${sale.studentName}*${sale.targetUnit ? ` (${sale.targetUnit})` : ''}`
            : (sale.targetUnit ? `\n• Unit: *${sale.targetUnit}*` : '');

        const message = `*PENGINGAT PENGAMBILAN PESANAN SERAGAM*\n*YAYASAN DAR EL-IMAN PADANG*\n\n` +
            `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
            `Yth. *${recipientName}*\n\n` +
            `Kami informasikan bahwa seluruh pesanan seragam Anda dengan nomor invoice *${sale.code}* telah berstatus *SIAP DIAMBIL (SEDIA)* selama *${daysReady} hari* dan hingga saat ini belum diambil.${studentInfo}\n\n` +
            `📦 *RINCIAN SERAGAM SIAP DIAMBIL:*\n` +
            `${readyLines.join('\n')}\n\n` +
            `📍 *Lokasi Pengambilan:* ${pickupLocationText}\n` +
            `${paymentLine}\n\n` +
            `📄 *Detail Invoice:*\n${invoiceLink}\n\n` +
            `Mohon kesediaannya untuk segera mengambil pesanan tersebut di lokasi pengambilan. Apabila sudah mengambil atau ada kendala, silakan konfirmasi ke admin.\n\n` +
            `Syukron, Jazakumullahu Khairan Katsiran.\n\n` +
            `*Admin Seragam Bidang Sarana Yayasan Dar El-Iman*`;

        await sendMessage(targetPhone, message);

        // Simpan jejak tanggal pengingat terakhir di note & update nomor WA jika baru diisi
        const todayStr = new Date().toISOString().split('T')[0];
        const cleanNote = (sale.note || '').replace(/\[PICKUP_REMINDER:[^\]]*\]/g, '').trim();
        const updatedNote = (cleanNote ? cleanNote + '\n' : '') + `[PICKUP_REMINDER:${todayStr}]`;
        await prisma.uniformSale.update({
            where: { id: parseInt(id) },
            data: {
                ...(phone && phone !== sale.customerPhone ? { customerPhone: phone } : {}),
                note: updatedNote
            }
        });

        res.json({
            message: `Pengingat pengambilan berhasil dikirim ke ${recipientName} (${targetPhone})!`,
            phone: targetPhone,
            daysReady,
            remindedAt: todayStr
        });
    } catch (error) {
        console.error('sendPickupReminderWhatsApp Error:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.batchSendSpmbBillingWhatsApp = async (req, res) => {
    try {
        const { ids, deadline, customNote } = req.body;
        if (!ids || !Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ error: 'Daftar ID pesanan wajib disertakan' });
        }

        const sales = await prisma.uniformSale.findMany({
            where: { id: { in: ids.map(id => parseInt(id)) } },
            include: {
                package: true,
                salePackages: { include: { package: true } },
                items: { include: { variant: { include: { item: true } } } }
            }
        });

        const clientUrl = process.env.CLIENT_URL || 'https://aset.dareliman.sch.id';
        let successCount = 0;
        let failedCount = 0;
        const failedRecipients = [];

        for (const sale of sales) {
            if (!sale.customerPhone) {
                failedCount++;
                failedRecipients.push({ code: sale.code, name: sale.customerName, reason: 'Nomor HP kosong' });
                continue;
            }

            try {
                if (deadline) {
                    let cleanNote = (sale.note || '').replace(/\[DEADLINE:[^\]]*\]/g, '').trim();
                    cleanNote = (cleanNote ? cleanNote + '\n' : '') + `[DEADLINE:${deadline}]`;
                    await prisma.uniformSale.update({
                        where: { id: sale.id },
                        data: { note: cleanNote }
                    });
                }

                const invoiceLink = `${clientUrl}/public/invoice-seragam/${sale.id}`;
                const unitName = sale.targetUnit || 'Sekolah Dar el-Iman';

                const totalTagihan = (sale.totalAmount || 0).toLocaleString('id-ID');
                const sudahBayar = (sale.paidAmount || 0).toLocaleString('id-ID');
                const sisaTagihan = Math.max(0, (sale.totalAmount || 0) - (sale.paidAmount || 0)).toLocaleString('id-ID');
                const statusBayar = sale.paymentStatus === 'PAID' ? 'LUNAS' : (sale.paymentStatus === 'PARTIAL' ? 'SEBAGIAN (PARSIAL)' : 'BELUM LUNAS');

                const deadlineInfo = parseDeadlineInfo(deadline, sale.note, sale.paymentStatus);

                let message = '';
                if (deadlineInfo.isOverdue) {
                    message = `*⚠️ PENGINGAT JATUH TEMPO PEMESANAN SERAGAM SPMB*\n*YAYASAN DAR EL-IMAN PADANG*\n\n` +
                        `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
                        `Yth. *Admin Unit ${unitName}*\n` +
                        `Yayasan Dar El-Iman Padang\n\n` +
                        `⚠️ *PERINGATAN JATUH TEMPO:*\n` +
                        `Batas waktu pembayaran tagihan pemesanan seragam sekolah (SPMB) untuk unit *${unitName}* telah *MELEWATI BATAS WAKTU (${deadlineInfo.displayText})*.\n\n` +
                        `Mohon bantuan untuk segera melakukan penyelesaian pembayaran:\n` +
                        `• Kode Invoice: *${sale.code}*\n\n` +
                        `💰 *RINCIAN PEMBAYARAN:*\n` +
                        `• Total Tagihan: *Rp ${totalTagihan}*\n` +
                        `• Sudah Dibayar: Rp ${sudahBayar}\n` +
                        `• Sisa Pembayaran: *Rp ${sisaTagihan}*\n` +
                        `• Status: *${statusBayar}*\n\n` +
                        `⏳ *BATAS PEMBAYARAN:*\n` +
                        `• Batas Waktu: *${deadlineInfo.displayText} (JATUH TEMPO)*\n\n` +
                        `📄 *INVOICE DIGITAL & DETAIL PESANAN:*\n` +
                        `${invoiceLink}\n\n` +
                        (customNote ? `📌 *Catatan:* ${customNote}\n\n` : '') +
                        `Mohon konfirmasi jika telah melakukan pembayaran.\n` +
                        `Jazakumullahu Khairan Katsiran.\n\n` +
                        `*Admin Bidang Sarana Yayasan Dar El-Iman*`;
                } else {
                    message = `*TAGIHAN PEMESANAN SERAGAM SPMB*\n*YAYASAN DAR EL-IMAN PADANG*\n\n` +
                        `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n` +
                        `Yth. *Admin Unit ${unitName}*\n` +
                        `Yayasan Dar El-Iman Padang\n\n` +
                        `Berikut kami sampaikan rincian tagihan pemesanan seragam sekolah (SPMB) untuk unit *${unitName}*:\n` +
                        `• Kode Invoice: *${sale.code}*\n\n` +
                        `💰 *RINCIAN PEMBAYARAN:*\n` +
                        `• Total Tagihan: *Rp ${totalTagihan}*\n` +
                        `• Sudah Dibayar: Rp ${sudahBayar}\n` +
                        `• Sisa Pembayaran: *Rp ${sisaTagihan}*\n` +
                        `• Status: *${statusBayar}*\n\n` +
                        `⏳ *BATAS PEMBAYARAN:*\n` +
                        `• Batas Waktu: *${deadlineInfo.displayText}*\n\n` +
                        `📄 *INVOICE DIGITAL & DETAIL PESANAN:*\n` +
                        `${invoiceLink}\n\n` +
                        (customNote ? `📌 *Catatan:* ${customNote}\n\n` : '') +
                        `Mohon konfirmasi jika telah melakukan pembayaran.\n` +
                        `Jazakumullahu Khairan Katsiran.\n\n` +
                        `*Admin Bidang Sarana Yayasan Dar El-Iman*`;
                }

                await sendMessage(sale.customerPhone, message);
                successCount++;

                // Jeda 500ms agar pengiriman aman
                await new Promise(resolve => setTimeout(resolve, 500));
            } catch (err) {
                console.error(`Gagal kirim WA ke ${sale.customerPhone}:`, err.message);
                failedCount++;
                failedRecipients.push({ code: sale.code, name: sale.customerName, reason: err.message });
            }
        }

        res.json({
            message: `Proses kirim tagihan selesai. Berhasil: ${successCount}, Gagal: ${failedCount}`,
            successCount,
            failedCount,
            failedRecipients
        });
    } catch (error) {
        console.error('batchSendSpmbBillingWhatsApp Error:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.updateSaleDeadline = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const { deadline } = req.body || {};
        if (isNaN(id)) return res.status(400).json({ error: 'ID pesanan tidak valid' });

        const sale = await prisma.uniformSale.findUnique({ where: { id } });
        if (!sale) return res.status(404).json({ error: 'Pesanan tidak ditemukan' });

        let cleanNote = (sale.note || '').replace(/\[DEADLINE:[^\]]*\]/g, '').trim();
        if (deadline) {
            cleanNote = (cleanNote ? cleanNote + '\n' : '') + `[DEADLINE:${deadline.trim()}]`;
        }

        const updated = await prisma.uniformSale.update({
            where: { id },
            data: { note: cleanNote }
        });

        res.json({ message: 'Batas tanggal pembayaran berhasil diperbarui', sale: updated });
    } catch (error) {
        console.error('updateSaleDeadline Error:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.getSaleById = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        if (isNaN(id)) {
            return res.status(400).json({ error: 'ID penjualan tidak valid' });
        }
        const data = await prisma.uniformSale.findUnique({
            where: { id },
            include: {
                warehouse: true,
                package: { include: { items: { include: { item: true } } } }, // Legacy
                salePackages: { include: { package: { include: { items: { include: { item: true } } } } } },
                items: { include: { variant: { include: { item: true, stocks: true } } } },
                schedule: true
            }
        });
        if (!data) return res.status(404).json({ error: 'Penjualan tidak ditemukan' });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.trackOrderPublic = async (req, res) => {
    try {
        const { code, phone } = req.query;
        if (!code || !phone) {
            return res.status(400).json({ error: 'Kode referensi dan Nomor HP wajib diisi' });
        }

        const data = await prisma.uniformSale.findFirst({
            where: {
                code: code.trim(),
                customerPhone: phone.trim()
            },
            include: {
                items: true,
                package: true
            }
        });

        if (!data) return res.status(404).json({ error: 'Pesanan tidak ditemukan dengan kombinasi kode dan nomor HP tersebut' });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.confirmIndentPublic = async (req, res) => {
    try {
        const saleId = parseInt(req.params.id);
        const { confirmations } = req.body; // array of { itemId, action: 'INDENT' | 'BATAL' }

        if (!confirmations || !Array.isArray(confirmations)) {
            return res.status(400).json({ error: 'Data konfirmasi tidak valid' });
        }

        const result = await prisma.$transaction(async (tx) => {
            const sale = await tx.uniformSale.findUnique({
                where: { id: saleId },
                include: { items: true }
            });

            if (!sale) throw new Error('Pesanan tidak ditemukan');

            const itemsMap = new Map(sale.items.map(i => [i.id, i]));
            let subtotalAdjustment = 0;
            let updatedCount = 0;
            const actualChanges = [];

            for (const conf of confirmations) {
                const item = itemsMap.get(parseInt(conf.itemId));
                if (!item) continue;

                // Hanya bisa konfirmasi jika statusnya TIDAK_TERSEDIA
                if (item.status !== 'TIDAK_TERSEDIA') continue;

                if (conf.action === 'INDENT') {
                    await tx.uniformSaleItem.update({
                        where: { id: item.id },
                        data: { status: 'INDENT' }
                    });
                    item.status = 'INDENT';
                    updatedCount++;
                    actualChanges.push({ itemName: item.itemName, size: item.size, qty: item.qty, action: 'INDENT' });
                } else if (conf.action === 'BATAL') {
                    await tx.uniformSaleItem.update({
                        where: { id: item.id },
                        data: { status: 'BATAL' }
                    });
                    item.status = 'BATAL';
                    subtotalAdjustment -= item.totalPrice;
                    updatedCount++;
                    actualChanges.push({ itemName: item.itemName, size: item.size, qty: item.qty, action: 'BATAL' });
                }
            }

            if (updatedCount === 0) {
                return sale; // Tidak ada yang diupdate
            }

            // Update Sale Totals & Status
            let newStatus = sale.status;
            let allFinal = true;
            let anyPending = false;
            let anySedia = false;

            for (const item of itemsMap.values()) {
                if (item.status !== 'DIAMBIL' && item.status !== 'BATAL') {
                    allFinal = false;
                }
                if (['PENDING', 'INDENT', 'TIDAK_TERSEDIA'].includes(item.status)) {
                    anyPending = true;
                }
                if (item.status === 'SEDIA') {
                    anySedia = true;
                }
            }

            if (allFinal && itemsMap.size > 0) {
                newStatus = 'SELESAI';
            } else if (anySedia || Array.from(itemsMap.values()).some(i => i.status === 'DIAMBIL')) {
                newStatus = 'PROSES';
            } else {
                newStatus = 'PENDING';
            }

            const newSubtotal = Math.max(0, sale.subtotal + subtotalAdjustment);
            const newTotalAmount = Math.max(0, newSubtotal - sale.discount);
            let paymentStatus = sale.paymentStatus;

            if (newTotalAmount === 0) {
                paymentStatus = 'PAID';
            } else if (sale.paidAmount >= newTotalAmount) {
                paymentStatus = 'PAID';
            } else if (sale.paidAmount > 0) {
                paymentStatus = 'PARTIAL';
            } else {
                paymentStatus = 'UNPAID';
            }

            const updatedPaidAmount = Math.min(sale.paidAmount, newTotalAmount);

            const updatedSale = await tx.uniformSale.update({
                where: { id: saleId },
                data: {
                    status: newStatus,
                    subtotal: newSubtotal,
                    totalAmount: newTotalAmount,
                    paidAmount: updatedPaidAmount,
                    paymentStatus
                },
                include: { items: true }
            });

            return { updatedSale, actualChanges };
        });

        // ================= KIRIIM NOTIFIKASI WA KE STAFF GUDANG =================
        try {
            const { updatedSale, actualChanges } = result;

            if (actualChanges && actualChanges.length > 0) {
                const staffList = await prisma.user.findMany({
                    where: {
                        OR: [
                            { position: { contains: 'Gudang' } },
                            { position: { contains: 'Logistik' } }
                        ]
                    }
                });

                if (staffList.length > 0) {
                    let msg = `*KONFIRMASI BARANG KOSONG*\n\nHalo Tim Gudang & Logistik,\nAda konfirmasi terbaru dari wali murid terkait barang seragam yang *Tidak Tersedia*:\n\n*No Invoice:* ${updatedSale.code}\n*Nama Pemesan:* ${updatedSale.customerName || updatedSale.studentName || '-'}\n\n*Keputusan Wali Murid:*\n`;

                    for (const change of actualChanges) {
                        const icon = change.action === 'INDENT' ? '⏳' : '🚫';
                        msg += `- ${change.itemName} (${change.size}) x${change.qty} pcs ➡️ ${icon} *${change.action}*\n`;
                    }

                    msg += `\nSilakan kelola pesanan ini di Dashboard Admin:\nhttps://sarpras.dareliman.or.id/uniform-sales`;

                    for (const staff of staffList) {
                        if (staff.phone) {
                            try {
                                sendMessage(staff.phone, msg);
                            } catch (e) {
                                console.error('Gagal kirim WA ke Staff Gudang:', staff.phone, e);
                            }
                        }
                    }
                }
            }
        } catch (waErr) {
            console.error('Error saat kirim WA ke Staff Gudang:', waErr);
        }

        res.json({ message: 'Konfirmasi berhasil disimpan', data: result.updatedSale });
    } catch (error) {
        console.error('Confirm Indent Error:', error);
        res.status(500).json({ error: error.message });
    }
};

const { generateDocumentNumber } = require('../services/documentNumberingService');

exports.createSale = async (req, res) => {
    let { type, warehouseId, customerName, customerPhone, studentName, studentClass, targetUnit, packageId, discount, paidAmount, paymentMethod, scheduleId, items, packages, note, status } = req.body;
    try {
        if (!warehouseId) {
            const firstWh = await prisma.uniformWarehouse.findFirst();
            if (firstWh) warehouseId = firstWh.id;
        }

        let code;
        if (type === 'SPMB' || type === 'UNIT_ORDER') {
            code = await generateDocumentNumber('Invoice', 'INVOICE');
        } else {
            code = await generateCode('INV/SRG', 'uniformSale');
        }

        const result = await prisma.$transaction(async (tx) => {
            let subtotal = 0;
            const saleItems = [];
            const salePackagesData = [];
            const isPending = status === 'PENDING';

            const processItem = async (item, unitPriceOverride, salePackageIndex) => {
                const variant = await tx.uniformVariant.findUnique({
                    where: { id: parseInt(item.variantId) },
                    include: { item: true }
                });
                if (!variant) throw new Error(`Variant ID ${item.variantId} tidak ditemukan`);

                let unitPrice = unitPriceOverride !== undefined ? unitPriceOverride : (variant.sellPrice || variant.item.sellPrice || 0);

                const qty = parseInt(item.qty);

                // Validasi stok untuk pesanan publik (RETAIL): jika sisa stok kosong atau tidak mencukupi, tolak pemesanan
                if (type === 'RETAIL') {
                    const allStockAgg = await tx.uniformStock.aggregate({
                        where: { variantId: parseInt(item.variantId) },
                        _sum: { quantity: true }
                    });
                    const totalAllWarehouses = allStockAgg._sum.quantity || 0;

                    // Hitung pesanan aktif lain yang belum keluar dari gudang
                    const pendingItemsAgg = await tx.uniformSaleItem.findMany({
                        where: {
                            variantId: parseInt(item.variantId),
                            status: { in: ['PENDING', 'SEDIA'] },
                            sale: { status: { notIn: ['CANCELLED', 'BATAL'] } }
                        },
                        select: { qty: true, qtyDelivered: true }
                    });
                    const totalReserved = pendingItemsAgg.reduce((acc, pi) => acc + Math.max(0, pi.qty - (pi.qtyDelivered || 0)), 0);
                    const availableStock = Math.max(0, totalAllWarehouses - totalReserved);

                    const szName = variant.sizeName || variant.size?.name || '';
                    const fullItemName = `${variant.item.name}${szName ? ' (' + szName + ')' : ''}`;

                    if (availableStock <= 0) {
                        throw new Error(`Mohon maaf, stok untuk "${fullItemName}" saat ini tidak tersedia (stok habis atau sudah terpesan oleh antrean lain) dan belum dapat dipesan.`);
                    }
                    if (qty > availableStock) {
                        throw new Error(`Jumlah pesanan untuk "${fullItemName}" (${qty} pcs) melebihi sisa stok yang tersedia (${availableStock} pcs).`);
                    }
                }
                const totalPrice = unitPrice * qty;
                if (unitPriceOverride === undefined) { // Not SPMB/Unit Packages
                    subtotal += totalPrice;
                }

                const stock = await tx.uniformStock.findUnique({
                    where: { variantId_warehouseId: { variantId: parseInt(item.variantId), warehouseId: parseInt(warehouseId) } }
                });

                const available = stock ? stock.quantity : 0;
                const canDeliver = isPending ? 0 : Math.min(qty, available);

                let itemStatus = 'PENDING';
                if (!isPending) {
                    itemStatus = canDeliver >= qty ? 'DELIVERED' : 'BACKORDER';
                } else {
                    itemStatus = available >= qty ? 'PENDING' : 'BACKORDER';
                }

                saleItems.push({
                    variantId: parseInt(item.variantId),
                    itemName: variant.item.name,
                    size: variant.sizeName || variant.size?.name,
                    qty,
                    qtyDelivered: canDeliver,
                    unitPrice,
                    totalPrice,
                    status: itemStatus,
                    _packageIndex: salePackageIndex // Temporary internal field to link back
                });

                if (canDeliver > 0 && stock) {
                    await tx.uniformStock.update({
                        where: { variantId_warehouseId: { variantId: parseInt(item.variantId), warehouseId: parseInt(warehouseId) } },
                        data: { quantity: { decrement: canDeliver } }
                    });

                    const totalCostValue = (stock.avgCost || 0) * canDeliver;

                    const trxCode = await generateCode('TRX/SRG', 'uniformStockTransaction');
                    await tx.uniformStockTransaction.create({
                        data: {
                            code: trxCode + '-' + Date.now() + Math.floor(Math.random() * 1000),
                            type: 'OUT',
                            variantId: parseInt(item.variantId),
                            warehouseId: parseInt(warehouseId),
                            quantity: -canDeliver,
                            costPerUnit: totalCostValue / canDeliver,
                            totalCost: totalCostValue,
                            referenceType: 'SALE',
                            note: type === 'SPMB' ? 'Pembelian Paket SPMB' : `Pembelian dari ${customerName || studentName || 'Pelanggan'}`,
                            createdById: req.user?.id || null
                        }
                    });
                }
            };

            // Process New Multi-Package Format
            if (packages && packages.length > 0) {
                for (let i = 0; i < packages.length; i++) {
                    const p = packages[i];
                    subtotal += p.qty * p.price;
                    salePackagesData.push({
                        packageId: parseInt(p.packageId),
                        qty: p.qty,
                        price: p.price
                    });
                    for (const item of p.items) {
                        await processItem(item, 0, i); // Price is 0 for items inside packages
                    }
                }
            } else if (items && items.length > 0) {
                // Legacy / Retail format
                let pkg = null;
                if ((type === 'SPMB' || type === 'UNIT_ORDER') && packageId) {
                    pkg = await tx.uniformPackage.findUnique({ where: { id: parseInt(packageId) } });
                    const uniqueSizes = [...new Set(items.map(i => i.size))];
                    const totalPackages = uniqueSizes.reduce((sum, size) => {
                        const sample = items.find(i => i.size === size);
                        return sum + (sample ? parseInt(sample.qty) : 0);
                    }, 0);
                    subtotal = totalPackages * pkg.price;
                    salePackagesData.push({
                        packageId: parseInt(packageId),
                        qty: totalPackages,
                        price: pkg.price
                    });
                }

                for (const item of items) {
                    await processItem(item, pkg ? 0 : undefined, pkg ? 0 : undefined);
                }
            }

            // Parse Nama Dada from note if exists
            if (note && note.includes('[NAMADADA')) {
                const matches = [...note.matchAll(/\[(NAMADADA(?:_PUTIH|_COKLAT)?):(\d+):(\d+)(?::([A-Z_]+))?\]/g)];
                let replacementNotes = [];
                for (const match of matches) {
                    const ndType = match[1];
                    const ndQty = parseInt(match[2]);
                    const ndPrice = parseInt(match[3]);
                    const ndStatus = match[4] || 'PENDING';
                    subtotal += ndQty * ndPrice;
                    replacementNotes.push(`[${ndType}:${ndQty}:${ndPrice}:${ndStatus}]`);
                }

                if (matches.length > 0) {
                    note = note.replace(/\[NAMADADA[^\]]*\]/g, '').trim();
                    note = (note + '\n' + replacementNotes.join('\n')).trim();
                }
            }

            const disc = parseFloat(discount || 0);
            const totalAmount = subtotal - disc;
            const paid = parseFloat(paidAmount || 0);
            const allDelivered = saleItems.length > 0 && saleItems.every(i => i.qtyDelivered >= i.qty);

            const finalCustomerPhone = customerPhone || req.body.phone || req.body.noHp || req.body.whatsapp || req.body.noTelepon || null;
            const finalCustomerName = customerName || studentName || (targetUnit ? `Admin Unit ${targetUnit}` : 'Pemesan');

            // Create sale first to get ID, then we will attach items with their specific package ID if needed
            const sale = await tx.uniformSale.create({
                data: {
                    code, type: type || 'RETAIL',
                    warehouseId: parseInt(warehouseId),
                    customerName: finalCustomerName,
                    customerPhone: finalCustomerPhone,
                    studentName: studentName || (type === 'SPMB' ? null : finalCustomerName),
                    studentClass, targetUnit,
                    packageId: packageId ? parseInt(packageId) : null,
                    subtotal, discount: disc, totalAmount,
                    paidAmount: paid,
                    paymentStatus: paid >= totalAmount ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID',
                    paymentMethod,
                    status: isPending ? 'PENDING' : (allDelivered ? 'COMPLETED' : 'PARTIAL_DELIVERED'),
                    scheduleId: scheduleId ? parseInt(scheduleId) : null,
                    note,
                    salePackages: {
                        create: salePackagesData
                    }
                },
                include: { salePackages: true }
            });

            // Now create items linking to the created salePackages if applicable
            const itemsToCreate = saleItems.map(si => {
                const pkgIdx = si._packageIndex;
                delete si._packageIndex;

                let salePackageId = null;
                if (pkgIdx !== undefined && sale.salePackages && sale.salePackages[pkgIdx]) {
                    salePackageId = sale.salePackages[pkgIdx].id;
                }

                return {
                    ...si,
                    saleId: sale.id,
                    salePackageId
                };
            });

            if (itemsToCreate.length > 0) {
                await tx.uniformSaleItem.createMany({ data: itemsToCreate });
            }

            return await tx.uniformSale.findUnique({
                where: { id: sale.id },
                include: { items: true, salePackages: true, warehouse: true }
            });
        });

        if (result.customerPhone) {
            let itemDetails = '';
            if (result.items && result.items.length > 0) {
                itemDetails = result.items.map(i => `- ${i.itemName} (${i.size || '-'}) x${i.qty}`).join('\n');
            }

            const message = `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n\nAlhamdulillah! Pesanan seragam atas nama *${result.customerName || result.studentName || '-'}* telah kami terima dengan rincian sebagai berikut:\n\nKode Referensi: *${result.code}*\n\n${itemDetails}\n\nTotal tagihan: Rp${result.totalAmount.toLocaleString('id-ID')}\n\nMohon ditunggu konfirmasi ketersediaan barang dari Admin kami ya.\n\nAbu/Ummu dapat mengecek status pesanan menggunakan Kode Referensi di link berikut:\nhttps://sarpras.dareliman.or.id/public/lacak-pesanan\n\n_Catatan: Invoice resmi dan nomor rekening transfer akan kami kirimkan via WhatsApp setelah pesanan siap/tersedia._\n\nSyukron, Jazakumullah khairan.`;

            try {
                sendMessage(result.customerPhone, message);
            } catch (e) {
                console.error('Gagal kirim WA ke customer:', e);
            }
        }

        // Notifikasi ke Staff Gudang & Logistik
        try {
            const staffUsers = await prisma.user.findMany({
                where: {
                    position: { contains: 'Gudang dan Logistik' },
                    phone: { not: null, not: '' }
                }
            });

            if (staffUsers.length > 0) {
                let itemsString = '';
                if (result.items && result.items.length > 0) {
                    itemsString = result.items.map(i => `- ${i.itemName} (${i.size || '-'}): ${i.qty} pcs`).join('\n');
                }
                const staffMsg = `🔔 *INFO PESANAN SERAGAM BARU*\n\nDari: ${result.customerName || result.studentName || '-'}\nNo. HP: ${result.customerPhone || '-'}\nKode: ${result.code}\n\n*Rincian Pesanan:*\n${itemsString}\n\nTotal Tagihan: Rp${result.totalAmount.toLocaleString('id-ID')}\n\nSilakan cek aplikasi untuk detailnya.`;

                for (const staff of staffUsers) {
                    if (staff.phone) {
                        try {
                            sendMessage(staff.phone, staffMsg);
                        } catch (e) {
                            console.error(`Gagal kirim WA ke Staff Gudang (${staff.phone}):`, e);
                        }
                    }
                }
            } else {
                console.log('Tidak ada user Staff Gudang dan Logistik untuk notifikasi pesanan baru.');
            }
        } catch (e) {
            console.error('Gagal memproses WA ke Staff Gudang:', e);
        }

        res.json(result);
    } catch (error) {
        console.error('Create Sale Error:', error);
        res.status(500).json({ error: error.message });
    }
};


// Fulfill Pending Sale
exports.manageSaleItems = async (req, res) => {
    const { itemUpdates } = req.body;
    try {
        const saleId = parseInt(req.params.id);

        if (!itemUpdates || !Array.isArray(itemUpdates)) {
            return res.status(400).json({ error: 'Data update tidak valid' });
        }

        const result = await prisma.$transaction(async (tx) => {
            const sale = await tx.uniformSale.findUnique({
                where: { id: saleId },
                include: { items: true }
            });

            if (!sale) throw new Error('Pesanan tidak ditemukan');

            const itemsMap = new Map(sale.items.map(i => [i.id, i]));
            let subtotalAdjustment = 0;
            const notifications = { updates: [], hasTidakTersedia: false };

            for (const update of itemUpdates) {
                if (String(update.saleItemId).startsWith('NAMADADA')) {
                    if (sale.note && sale.note.includes('[NAMADADA')) {
                        const regex = new RegExp(`\\[(${update.saleItemId}):(\\d+):(\\d+)(?::([A-Z_]+))?\\]`);
                        const match = sale.note.match(regex);
                        if (match) {
                            const ndQty = parseInt(match[2]) || 0;
                            const ndPrice = parseInt(match[3]) || 0;
                            const ndTotalPrice = ndQty * ndPrice;
                            const ndStatus = match[4] || 'PENDING';
                            const newStatus = update.status;

                            if (ndStatus !== newStatus) {
                                if (ndStatus !== 'BATAL' && newStatus === 'BATAL') {
                                    subtotalAdjustment -= ndTotalPrice;
                                } else if (ndStatus === 'BATAL' && newStatus !== 'BATAL') {
                                    subtotalAdjustment += ndTotalPrice;
                                }

                                let locText = '';
                                if (newStatus === 'SEDIA') {
                                    const transitWhId = parseInt(update.transitWarehouseId);
                                    if (transitWhId) {
                                        const transitWh = await tx.uniformWarehouse.findUnique({ where: { id: transitWhId } });
                                        locText = transitWh?.name || 'Gudang';
                                    }
                                }

                                let itemName = 'Nama Dada (Bordir)';
                                if (update.saleItemId === 'NAMADADA_PUTIH') itemName += ' - Putih';
                                if (update.saleItemId === 'NAMADADA_COKLAT') itemName += ' - Coklat';

                                notifications.updates.push({
                                    itemName: itemName,
                                    size: '-',
                                    qty: ndQty,
                                    oldStatus: ndStatus,
                                    newStatus: newStatus,
                                    location: locText
                                });
                                if (newStatus === 'TIDAK_TERSEDIA') notifications.hasTidakTersedia = true;
                            }

                            const newNoteStr = `[${match[1]}:${match[2]}:${match[3]}:${newStatus}]`;
                            sale.note = sale.note.replace(regex, newNoteStr);
                            await tx.uniformSale.update({
                                where: { id: saleId },
                                data: { note: sale.note }
                            });
                        }
                    }
                    continue; // Skip the rest of stock logic for Nama Dada
                }

                const item = itemsMap.get(parseInt(update.saleItemId));
                if (!item) continue;

                let oldStatus = item.status;
                const newStatus = update.status;
                let isVariantChanged = false;
                const originalVariantId = item.variantId;
                const originalSizeName = item.size;

                // 1. Tangani jika ada perubahan ukuran (variantId) untuk item yang belum diambil
                if (update.variantId && parseInt(update.variantId) !== item.variantId) {
                    const newVariant = await tx.uniformVariant.findUnique({
                        where: { id: parseInt(update.variantId) },
                        include: { item: true }
                    });

                    if (newVariant) {
                        const oldSizeName = item.size;
                        const newUnitPrice = newVariant.sellPrice || newVariant.item?.basePrice || item.unitPrice;
                        const oldTotalPrice = item.totalPrice;
                        const newTotalPrice = newUnitPrice * item.qty;

                        subtotalAdjustment += (newTotalPrice - oldTotalPrice);

                        item.variantId = newVariant.id;
                        item.size = newVariant.sizeName;
                        item.itemName = newVariant.item.name;
                        item.unitPrice = newUnitPrice;
                        item.totalPrice = newTotalPrice;

                        await tx.uniformSaleItem.update({
                            where: { id: item.id },
                            data: {
                                variantId: newVariant.id,
                                size: newVariant.sizeName,
                                itemName: newVariant.item.name,
                                unitPrice: newUnitPrice,
                                totalPrice: newTotalPrice
                            }
                        });

                        notifications.updates.push({
                            itemName: item.itemName,
                            size: `${oldSizeName} ➔ ${newVariant.sizeName}`,
                            qty: item.qty,
                            oldStatus: oldStatus,
                            newStatus: newStatus,
                            location: 'Ganti Ukuran'
                        });

                        isVariantChanged = true;
                    }
                }

                if (oldStatus === newStatus && !isVariantChanged) continue;

                const qty = item.qty;
                const generateTrxCode = async (prefix) => {
                    const latest = await tx.uniformStockTransaction.findFirst({
                        where: { code: { startsWith: prefix } },
                        orderBy: { id: 'desc' }
                    });
                    const now = new Date();
                    const year = now.getFullYear();
                    let nextNum = 1;
                    if (latest) {
                        const parts = latest.code.split('/');
                        if (parts.length === 4 && parts[2] === year.toString()) {
                            nextNum = parseInt(parts[3]) + 1;
                        }
                    }
                    return `${prefix}/${year}/${nextNum.toString().padStart(3, '0')}`;
                };

                // KASUS KHUSUS: Ganti ukuran (tukar seragam) saat status awal adalah SEDIA
                if (isVariantChanged && oldStatus === 'SEDIA') {
                    // 1. Cari mutasi asal saat varian lama dialokasikan ke gudang transit
                    const oldMutTrx = await tx.uniformStockTransaction.findFirst({
                        where: {
                            referenceType: 'SALE',
                            referenceId: sale.id,
                            variantId: originalVariantId,
                            type: 'MUTATION'
                        },
                        orderBy: { id: 'desc' }
                    });

                    // Kembalikan alokasi varian lama dari transit kembali ke gudang asal
                    if (oldMutTrx && oldMutTrx.toWarehouseId) {
                        const transitOldWhId = oldMutTrx.toWarehouseId;
                        const returnOldWhId = oldMutTrx.warehouseId || oldMutTrx.toWarehouseId;

                        const stockTransitOld = await tx.uniformStock.findUnique({
                            where: { variantId_warehouseId: { variantId: originalVariantId, warehouseId: transitOldWhId } }
                        });

                        if (stockTransitOld && stockTransitOld.quantity >= qty) {
                            await tx.uniformStock.update({
                                where: { variantId_warehouseId: { variantId: originalVariantId, warehouseId: transitOldWhId } },
                                data: { quantity: { decrement: qty } }
                            });

                            await tx.uniformStock.upsert({
                                where: { variantId_warehouseId: { variantId: originalVariantId, warehouseId: returnOldWhId } },
                                create: { variantId: originalVariantId, warehouseId: returnOldWhId, quantity: qty, avgCost: stockTransitOld.avgCost || 0 },
                                update: { quantity: { increment: qty } }
                            });

                            const trxRevertCode = await generateTrxCode('TRX/SRG');
                            await tx.uniformStockTransaction.create({
                                data: {
                                    code: trxRevertCode + '-MUT-' + Math.floor(Math.random() * 1000),
                                    type: 'MUTATION',
                                    variantId: originalVariantId,
                                    warehouseId: transitOldWhId,
                                    toWarehouseId: returnOldWhId,
                                    quantity: qty,
                                    costPerUnit: stockTransitOld.avgCost || 0,
                                    totalCost: (stockTransitOld.avgCost || 0) * qty,
                                    referenceType: 'SALE',
                                    referenceId: sale.id,
                                    reason: `Tukar Ukuran: Pengembalian ukuran lama (${originalSizeName}) ke gudang asal karena ditukar ke (${item.size})`,
                                    note: `Tukar Ukuran untuk Pesanan ${sale.code}`,
                                    createdById: req.user?.id || null
                                }
                            });
                        }
                    }

                    // 2. Proses varian baru sesuai status tujuan
                    if (newStatus === 'DIAMBIL') {
                        let whId = parseInt(update.sourceWarehouseId) || parseInt(update.transitWarehouseId);
                        if (!whId && oldMutTrx) whId = oldMutTrx.toWarehouseId;

                        let stock = null;
                        if (whId) {
                            stock = await tx.uniformStock.findUnique({
                                where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: whId } }
                            });
                        }
                        if (!stock || stock.quantity < qty) {
                            const altStock = await tx.uniformStock.findFirst({
                                where: { variantId: item.variantId, quantity: { gte: qty } }
                            });
                            if (altStock) {
                                whId = altStock.warehouseId;
                                stock = altStock;
                            }
                        }
                        if (!stock || stock.quantity < qty) {
                            throw new Error(`Stok ukuran baru ${item.itemName} (${item.size}) tidak mencukupi untuk DIAMBIL (Sisa stok: ${stock?.quantity || 0} pcs)`);
                        }

                        await tx.uniformStock.update({
                            where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: whId } },
                            data: { quantity: { decrement: qty } }
                        });

                        const trxCode = await generateTrxCode('TRX/SRG');
                        await tx.uniformStockTransaction.create({
                            data: {
                                code: trxCode + '-OUT-' + Math.floor(Math.random() * 1000),
                                type: 'OUT',
                                variantId: item.variantId,
                                warehouseId: whId,
                                quantity: -qty,
                                costPerUnit: stock.avgCost || 0,
                                totalCost: (stock.avgCost || 0) * qty,
                                referenceType: 'SALE',
                                referenceId: sale.id,
                                note: `Barang DIAMBIL (Tukar Ukuran dari ${originalSizeName} ke ${item.size}) untuk Pesanan ${sale.code}`,
                                createdById: req.user?.id || null
                            }
                        });

                        await tx.uniformSaleItem.update({
                            where: { id: item.id },
                            data: { qtyDelivered: qty }
                        });
                    } else if (newStatus === 'SEDIA') {
                        let sourceWhId = parseInt(update.sourceWarehouseId);
                        let transitWhId = parseInt(update.transitWarehouseId) || oldMutTrx?.toWarehouseId;
                        if (!sourceWhId) {
                            const altStock = await tx.uniformStock.findFirst({
                                where: { variantId: item.variantId, quantity: { gte: qty } }
                            });
                            sourceWhId = altStock?.warehouseId;
                        }
                        if (!transitWhId) transitWhId = sourceWhId;
                        if (!sourceWhId || !transitWhId) {
                            throw new Error(`Pilih gudang asal dan tujuan untuk ukuran baru ${item.itemName} (${item.size})`);
                        }
                        const stockSource = await tx.uniformStock.findUnique({
                            where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: sourceWhId } }
                        });
                        if (!stockSource || stockSource.quantity < qty) {
                            throw new Error(`Stok ukuran baru ${item.itemName} (${item.size}) di gudang asal tidak mencukupi (Sisa: ${stockSource?.quantity || 0} pcs)`);
                        }
                        await tx.uniformStock.update({
                            where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: sourceWhId } },
                            data: { quantity: { decrement: qty } }
                        });
                        await tx.uniformStock.upsert({
                            where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: transitWhId } },
                            create: { variantId: item.variantId, warehouseId: transitWhId, quantity: qty, avgCost: stockSource.avgCost || 0 },
                            update: { quantity: { increment: qty } }
                        });
                        const trxCode = await generateTrxCode('TRX/SRG');
                        await tx.uniformStockTransaction.create({
                            data: {
                                code: trxCode + '-MUT-' + Math.floor(Math.random() * 1000),
                                type: 'MUTATION',
                                variantId: item.variantId,
                                warehouseId: sourceWhId,
                                toWarehouseId: transitWhId,
                                quantity: qty,
                                costPerUnit: stockSource.avgCost || 0,
                                totalCost: (stockSource.avgCost || 0) * qty,
                                referenceType: 'SALE',
                                referenceId: sale.id,
                                note: `Pemindahan ke Gudang Transit (Tukar Ukuran dari ${originalSizeName} ke ${item.size}) untuk Pesanan ${sale.code}`,
                                createdById: req.user?.id || null
                            }
                        });
                    } else if (newStatus === 'BATAL') {
                        subtotalAdjustment -= item.totalPrice;
                    }
                }

                // PENDING/INDENT/BACKORDER/TIDAK_TERSEDIA/BATAL -> SEDIA (Mutation: Source -> Transit)
                else if (['PENDING', 'INDENT', 'BACKORDER', 'TIDAK_TERSEDIA', 'BATAL'].includes(oldStatus) && newStatus === 'SEDIA') {
                    let sourceWhId = parseInt(update.sourceWarehouseId);
                    let transitWhId = parseInt(update.transitWarehouseId);
                    if (!sourceWhId) {
                        const altStock = await tx.uniformStock.findFirst({
                            where: { variantId: item.variantId, quantity: { gte: qty } }
                        });
                        sourceWhId = altStock?.warehouseId;
                    }
                    if (!transitWhId) transitWhId = sourceWhId;
                    if (!sourceWhId || !transitWhId) throw new Error(`Pilih gudang asal dan gudang transit untuk item ${item.itemName}`);

                    const stockSource = await tx.uniformStock.findUnique({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: sourceWhId } }
                    });
                    if (!stockSource || stockSource.quantity < qty) throw new Error(`Stok ${item.itemName} di gudang asal tidak mencukupi (Sisa: ${stockSource?.quantity || 0} pcs)`);

                    await tx.uniformStock.update({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: sourceWhId } },
                        data: { quantity: { decrement: qty } }
                    });

                    await tx.uniformStock.upsert({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: transitWhId } },
                        create: { variantId: item.variantId, warehouseId: transitWhId, quantity: qty, avgCost: stockSource.avgCost },
                        update: { quantity: { increment: qty } }
                    });

                    const trxCode = await generateTrxCode('TRX/SRG');
                    await tx.uniformStockTransaction.create({
                        data: {
                            code: trxCode + '-MUT-' + Math.floor(Math.random() * 1000),
                            type: 'MUTATION',
                            variantId: item.variantId,
                            warehouseId: sourceWhId,
                            toWarehouseId: transitWhId,
                            quantity: qty,
                            costPerUnit: stockSource.avgCost,
                            totalCost: stockSource.avgCost * qty,
                            referenceType: 'SALE',
                            referenceId: sale.id,
                            note: `Pemindahan ke Gudang Transit untuk Pesanan ${sale.code}`,
                            createdById: req.user?.id || null
                        }
                    });
                }

                else if (['PENDING', 'INDENT', 'BACKORDER', 'TIDAK_TERSEDIA', 'SEDIA', 'BATAL'].includes(oldStatus) && newStatus === 'DIAMBIL') {
                    let whId;
                    if (oldStatus === 'SEDIA') {
                        // Cari mutasi terakhir saat item diset SEDIA
                        const lastMutTrx = await tx.uniformStockTransaction.findFirst({
                            where: {
                                referenceType: 'SALE',
                                referenceId: sale.id,
                                variantId: item.variantId,
                                type: 'MUTATION'
                            },
                            orderBy: { id: 'desc' }
                        });
                        
                        if (lastMutTrx) {
                            whId = lastMutTrx.toWarehouseId;
                        } else if (update.transitWarehouseId || update.sourceWarehouseId) {
                            whId = parseInt(update.transitWarehouseId || update.sourceWarehouseId);
                        } else if (item.pickupWarehouseId) {
                            whId = item.pickupWarehouseId;
                        } else {
                            const availableStock = await tx.uniformStock.findFirst({
                                where: { variantId: item.variantId, quantity: { gte: qty } }
                            });
                            if (availableStock) {
                                whId = availableStock.warehouseId;
                            } else {
                                const firstWh = await tx.uniformWarehouse.findFirst();
                                whId = firstWh?.id;
                            }
                        }
                    } else {
                        whId = parseInt(update.sourceWarehouseId);
                        if (!whId) {
                            const availableStock = await tx.uniformStock.findFirst({
                                where: { variantId: item.variantId, quantity: { gte: qty } }
                            });
                            if (availableStock) {
                                whId = availableStock.warehouseId;
                            } else {
                                const firstWh = await tx.uniformWarehouse.findFirst();
                                whId = firstWh?.id;
                            }
                        }
                    }

                    let stock = null;
                    if (whId) {
                        stock = await tx.uniformStock.findUnique({
                            where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: whId } }
                        });
                    }

                    // Fallback jika stok di whId tidak cukup, cari di gudang lain yang memiliki stok cukup
                    if (!stock || stock.quantity < qty) {
                        const altStock = await tx.uniformStock.findFirst({
                            where: { variantId: item.variantId, quantity: { gte: qty } }
                        });
                        if (altStock) {
                            whId = altStock.warehouseId;
                            stock = altStock;
                        }
                    }

                    if (!stock || stock.quantity < qty) {
                        throw new Error(`Stok ${item.itemName} (${item.size}) tidak mencukupi untuk DIAMBIL (Sisa stok: ${stock?.quantity || 0} pcs)`);
                    }

                    await tx.uniformStock.update({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: whId } },
                        data: { quantity: { decrement: qty } }
                    });

                    const trxCode = await generateTrxCode('TRX/SRG');
                    await tx.uniformStockTransaction.create({
                        data: {
                            code: trxCode + '-OUT-' + Math.floor(Math.random() * 1000),
                            type: 'OUT',
                            variantId: item.variantId,
                            warehouseId: whId,
                            quantity: -qty,
                            costPerUnit: stock.avgCost || 0,
                            totalCost: (stock.avgCost || 0) * qty,
                            referenceType: 'SALE',
                            referenceId: sale.id,
                            note: `Barang DIAMBIL untuk Pesanan ${sale.code}`,
                            createdById: req.user?.id || null
                        }
                    });

                    // Increment delivered qty
                    await tx.uniformSaleItem.update({
                        where: { id: item.id },
                        data: { qtyDelivered: qty } // fully delivered
                    });
                }

                // SEDIA -> BATAL
                else if (oldStatus === 'SEDIA' && newStatus === 'BATAL') {
                    let transitWhId = parseInt(update.transitWarehouseId);
                    let returnWhId = parseInt(update.returnWarehouseId);
                    if (!transitWhId || !returnWhId) {
                        const lastMutTrx = await tx.uniformStockTransaction.findFirst({
                            where: { referenceType: 'SALE', referenceId: sale.id, variantId: item.variantId, type: 'MUTATION' },
                            orderBy: { id: 'desc' }
                        });
                        if (lastMutTrx) {
                            if (!transitWhId) transitWhId = lastMutTrx.toWarehouseId;
                            if (!returnWhId) returnWhId = lastMutTrx.warehouseId;
                        }
                    }
                    if (!transitWhId) {
                        const st = await tx.uniformStock.findFirst({ where: { variantId: item.variantId, quantity: { gte: qty } } });
                        transitWhId = st?.warehouseId || (await tx.uniformWarehouse.findFirst())?.id;
                    }
                    if (!returnWhId) returnWhId = transitWhId;

                    let stockTransit = await tx.uniformStock.findUnique({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: transitWhId } }
                    });
                    if (!stockTransit || stockTransit.quantity < qty) {
                        const anySt = await tx.uniformStock.findFirst({ where: { variantId: item.variantId, quantity: { gte: qty } } });
                        if (anySt) {
                            transitWhId = anySt.warehouseId;
                            stockTransit = anySt;
                        }
                    }

                    await tx.uniformStock.update({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: transitWhId } },
                        data: { quantity: { decrement: qty } }
                    });

                    await tx.uniformStock.upsert({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: returnWhId } },
                        create: { variantId: item.variantId, warehouseId: returnWhId, quantity: qty, avgCost: stockTransit.avgCost },
                        update: { quantity: { increment: qty } }
                    });

                    const trxCode = await generateTrxCode('TRX/SRG');
                    await tx.uniformStockTransaction.create({
                        data: {
                            code: trxCode + '-MUT-' + Math.floor(Math.random() * 1000),
                            type: 'MUTATION',
                            variantId: item.variantId,
                            warehouseId: transitWhId,
                            toWarehouseId: returnWhId,
                            quantity: qty,
                            costPerUnit: stockTransit.avgCost,
                            totalCost: stockTransit.avgCost * qty,
                            referenceType: 'SALE',
                            referenceId: sale.id,
                            note: `Pengembalian barang batal dari Gudang Transit untuk Pesanan ${sale.code}`,
                            createdById: req.user?.id || null
                        }
                    });

                    subtotalAdjustment -= item.totalPrice;
                }

                // PENDING/INDENT/BACKORDER/TIDAK_TERSEDIA -> BATAL
                else if (['PENDING', 'INDENT', 'BACKORDER', 'TIDAK_TERSEDIA'].includes(oldStatus) && newStatus === 'BATAL') {
                    subtotalAdjustment -= item.totalPrice;
                }

                // BATAL -> PENDING/INDENT/BACKORDER/TIDAK_TERSEDIA (Undo batal)
                else if (oldStatus === 'BATAL' && ['PENDING', 'INDENT', 'BACKORDER', 'TIDAK_TERSEDIA'].includes(newStatus)) {
                    subtotalAdjustment += item.totalPrice;
                }

                // DIAMBIL -> BATAL
                else if (oldStatus === 'DIAMBIL' && newStatus === 'BATAL') {
                    const returnWhId = parseInt(update.returnWarehouseId);
                    if (!returnWhId) throw new Error(`Pilih gudang pengembalian untuk item ${item.itemName}`);

                    await tx.uniformStock.upsert({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: returnWhId } },
                        create: { variantId: item.variantId, warehouseId: returnWhId, quantity: qty, avgCost: 0 },
                        update: { quantity: { increment: qty } }
                    });

                    const trxCode = await generateTrxCode('TRX/SRG');
                    await tx.uniformStockTransaction.create({
                        data: {
                            code: trxCode + '-IN-' + Math.floor(Math.random() * 1000),
                            type: 'IN',
                            variantId: item.variantId,
                            warehouseId: returnWhId,
                            quantity: qty,
                            costPerUnit: 0,
                            totalCost: 0,
                            referenceType: 'SALE',
                            referenceId: sale.id,
                            note: `Pengembalian barang batal (sudah diambil) untuk Pesanan ${sale.code}`,
                            createdById: req.user?.id || null
                        }
                    });

                    subtotalAdjustment -= item.totalPrice;
                    await tx.uniformSaleItem.update({
                        where: { id: item.id },
                        data: { qtyDelivered: 0 }
                    });
                }

                // DIAMBIL -> SEDIA (Undo pickup)
                else if (oldStatus === 'DIAMBIL' && newStatus === 'SEDIA') {
                    const returnWhId = parseInt(update.returnWarehouseId); // Should be transit warehouse
                    if (!returnWhId) throw new Error(`Pilih gudang transit pengembalian untuk item ${item.itemName}`);

                    await tx.uniformStock.upsert({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: returnWhId } },
                        create: { variantId: item.variantId, warehouseId: returnWhId, quantity: qty, avgCost: 0 },
                        update: { quantity: { increment: qty } }
                    });

                    const trxCode = await generateTrxCode('TRX/SRG');
                    await tx.uniformStockTransaction.create({
                        data: {
                            code: trxCode + '-IN-' + Math.floor(Math.random() * 1000),
                            type: 'IN',
                            variantId: item.variantId,
                            warehouseId: returnWhId,
                            quantity: qty,
                            costPerUnit: 0,
                            totalCost: 0,
                            referenceType: 'SALE',
                            referenceId: sale.id,
                            note: `Pembatalan pengambilan, kembali ke Gudang Transit untuk Pesanan ${sale.code}`,
                            createdById: req.user?.id || null
                        }
                    });

                    await tx.uniformSaleItem.update({
                        where: { id: item.id },
                        data: { qtyDelivered: 0 }
                    });
                }

                // PENDING/SEDIA/DIAMBIL/dll -> BATAL (Subtotal adj untuk SEDIA dan DIAMBIL sudah ditangani di atas)
                // BATAL -> SEDIA / DIAMBIL
                if (oldStatus === 'BATAL' && ['SEDIA', 'DIAMBIL'].includes(newStatus)) {
                    subtotalAdjustment += item.totalPrice;
                }
                // Tambahkan ke list notifikasi update status
                let locText = '';
                if (newStatus === 'SEDIA') {
                    const transitWhId = parseInt(update.transitWarehouseId);
                    if (transitWhId) {
                        const transitWh = await tx.uniformWarehouse.findUnique({ where: { id: transitWhId } });
                        locText = (transitWh?.location && transitWh.location.trim()) ? transitWh.location.trim() : (transitWh?.name || '');
                    }
                }

                if (!isVariantChanged || oldStatus !== newStatus) {
                    notifications.updates.push({
                        itemName: item.itemName,
                        size: item.size,
                        qty: qty,
                        oldStatus: oldStatus,
                        newStatus: newStatus,
                        location: locText
                    });
                }

                if (newStatus === 'TIDAK_TERSEDIA') notifications.hasTidakTersedia = true;

                // Save item status
                await tx.uniformSaleItem.update({
                    where: { id: item.id },
                    data: { status: newStatus }
                });

                // update local map
                item.status = newStatus;
            }

            // Update Sale Status and Totals based on ALL items of the sale in DB + Nama Dada
            const allDbItems = await tx.uniformSaleItem.findMany({
                where: { saleId }
            });

            const allStatuses = allDbItems.map(i => i.status);
            let activeDbItemsTotal = 0;
            allDbItems.forEach(i => {
                if (i.status !== 'BATAL') {
                    activeDbItemsTotal += i.totalPrice;
                }
            });

            let activeNdTotal = 0;
            if (sale.note && sale.note.includes('[NAMADADA')) {
                const matches = [...sale.note.matchAll(/\[(NAMADADA(?:_PUTIH|_COKLAT)?):(\d+):(\d+)(?::([A-Z_]+))?\]/g)];
                for (const match of matches) {
                    const ndStatus = match[4] || 'PENDING';
                    allStatuses.push(ndStatus);
                    if (ndStatus !== 'BATAL') {
                        activeNdTotal += (parseInt(match[2]) || 0) * (parseInt(match[3]) || 0);
                    }
                }
            }

            const nonBatalItems = allStatuses.filter(s => s !== 'BATAL');
            const allFinal = nonBatalItems.length > 0 && nonBatalItems.every(s => s === 'DIAMBIL');
            const allCancelled = allStatuses.length > 0 && allStatuses.every(s => s === 'BATAL');
            const anyDiambil = allStatuses.some(s => s === 'DIAMBIL');
            const anySedia = allStatuses.some(s => s === 'SEDIA');
            const anyIndent = allStatuses.some(s => s === 'INDENT' || s === 'TIDAK_TERSEDIA' || s === 'BACKORDER');

            let newStatus = 'PENDING';
            if (allCancelled) {
                newStatus = 'CANCELLED';
            } else if (allFinal) {
                newStatus = 'SELESAI';
            } else if (anyDiambil || anySedia || anyIndent) {
                newStatus = 'PROSES';
            } else {
                newStatus = 'PENDING';
            }

            // Record or clear completedAt timestamp
            let completedAt = sale.completedAt;
            if (newStatus === 'SELESAI') {
                if (!completedAt || sale.status !== 'SELESAI') {
                    completedAt = new Date();
                }
            } else {
                completedAt = null;
            }

            // Adjust subtotal dynamically
            let newSubtotal;
            if (sale.type === 'SPMB' || sale.type === 'UNIT_ORDER') {
                newSubtotal = Math.max(0, sale.subtotal + subtotalAdjustment);
            } else {
                newSubtotal = Math.max(0, activeDbItemsTotal + activeNdTotal);
            }
            const newTotalAmount = Math.max(0, newSubtotal - sale.discount);
            let paymentStatus = sale.paymentStatus;

            // Adjust paidAmount to not exceed newTotalAmount
            const updatedPaidAmount = Math.min(sale.paidAmount, newTotalAmount);

            if (newTotalAmount === 0) {
                paymentStatus = 'PAID';
            } else if (updatedPaidAmount >= newTotalAmount) {
                paymentStatus = 'PAID';
            } else if (updatedPaidAmount > 0) {
                paymentStatus = 'PARTIAL';
            } else {
                paymentStatus = 'UNPAID';
            }

            const updatedSale = await tx.uniformSale.update({
                where: { id: saleId },
                data: {
                    status: newStatus,
                    completedAt,
                    subtotal: newSubtotal,
                    totalAmount: newTotalAmount,
                    paidAmount: updatedPaidAmount,
                    paymentStatus
                },
                include: { items: true }
            });

            // Prepare summary of all items for WA notification
            const allItemsSummary = [];
            for (const update of itemUpdates) {
                let itemName = '';
                let size = '';
                let qty = 0;

                if (String(update.saleItemId).startsWith('NAMADADA')) {
                    itemName = 'Nama Dada (Bordir)';
                    if (update.saleItemId === 'NAMADADA_PUTIH') itemName += ' - Putih';
                    if (update.saleItemId === 'NAMADADA_COKLAT') itemName += ' - Coklat';
                    size = '-';
                    qty = update.qty || 1;
                    if (sale.note && sale.note.includes(`[${update.saleItemId}:`)) {
                        const regex = new RegExp(`\\[${update.saleItemId}:(\\d+):`);
                        const match = sale.note.match(regex);
                        if (match) qty = parseInt(match[1]);
                    }
                } else {
                    const item = itemsMap.get(parseInt(update.saleItemId));
                    if (item) {
                        itemName = item.itemName;
                        size = item.size;
                        qty = update.qty || item.qty;
                    }
                }

                const updateLog = notifications.updates.find(u => u.itemName === itemName && (u.size === size || (u.size && u.size.includes(size))));
                let loc = updateLog ? updateLog.location : '';

                if (update.status === 'SEDIA' && !loc) {
                    const item = itemsMap.get(parseInt(update.saleItemId));
                    if (item) {
                        const lastMutTrx = await tx.uniformStockTransaction.findFirst({
                            where: {
                                referenceType: 'SALE',
                                referenceId: sale.id,
                                variantId: item.variantId,
                                type: 'MUTATION'
                            },
                            include: { toWarehouse: true },
                            orderBy: { id: 'desc' }
                        });
                        if (lastMutTrx && lastMutTrx.toWarehouse) {
                            loc = (lastMutTrx.toWarehouse.location && lastMutTrx.toWarehouse.location.trim())
                                ? lastMutTrx.toWarehouse.location.trim()
                                : (lastMutTrx.toWarehouse.name || '');
                        }
                    }
                }

                allItemsSummary.push({
                    itemName,
                    size,
                    qty,
                    status: update.status,
                    changed: !!updateLog,
                    oldStatus: updateLog ? updateLog.oldStatus : '',
                    location: loc
                });
            }
            notifications.allItemsSummary = allItemsSummary;

            return { updatedSale, notifications };
        });

        // ================= KIRIIM NOTIFIKASI WA =================
        const { updatedSale, notifications } = result;

        if (updatedSale.customerPhone && notifications.updates.length > 0) {
            let msg = `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n\nHalo Abu/Ummu ${updatedSale.customerName || updatedSale.studentName || ''},\n\nBerikut adalah update status terbaru untuk pesanan seragam Abu/Ummu (Kode: *${updatedSale.code}*):\n\n`;

            const sedia = notifications.allItemsSummary.filter(i => i.status === 'SEDIA');
            const diambil = notifications.allItemsSummary.filter(i => i.status === 'DIAMBIL');
            const indent = notifications.allItemsSummary.filter(i => ['INDENT', 'BACKORDER', 'PENDING'].includes(i.status));
            const kosong = notifications.allItemsSummary.filter(i => i.status === 'TIDAK_TERSEDIA');
            const batal = notifications.allItemsSummary.filter(i => i.status === 'BATAL');

            if (sedia.length > 0) {
                msg += `✅ *BARANG TERSEDIA (Siap Diambil)*\n`;

                // Group items by location
                const locationMap = new Map();
                sedia.forEach(i => {
                    const loc = (i.location && i.location.trim()) ? i.location.trim() : '';
                    if (!locationMap.has(loc)) {
                        locationMap.set(loc, []);
                    }
                    locationMap.get(loc).push(i);
                });

                const uniqueLocations = Array.from(locationMap.keys());

                if (uniqueLocations.length === 1) {
                    const locName = uniqueLocations[0];
                    if (locName) {
                        msg += `📍 *Lokasi:* ${locName}\n`;
                    }
                    locationMap.get(locName).forEach(i => {
                        msg += `- ${i.itemName} (${i.size}) x${i.qty} pcs\n`;
                    });
                } else {
                    uniqueLocations.forEach(locName => {
                        if (locName) {
                            msg += `📍 *Lokasi: ${locName}*\n`;
                        } else {
                            msg += `📍 *Lokasi: Pengambilan Utama*\n`;
                        }
                        locationMap.get(locName).forEach(i => {
                            msg += `- ${i.itemName} (${i.size}) x${i.qty} pcs\n`;
                        });
                        msg += '\n';
                    });
                }

                msg += `⏰ *Jadwal Pengambilan:* Hari Kerja (07.30 - 16.00 WIB)\n`;
                msg += `📌 *Waktu Pengambilan:* Sudah boleh diambil mulai besok.\n`;
                msg += `⚠️ *Batas Waktu Pengambilan:* Mohon seragam diambil maksimal dalam waktu *30 hari*. Pesanan yang belum diambil setelah 30 hari akan dibatalkan otomatis dan stok dialihkan kepada pemesan lain.\n\n`;
            }

            if (diambil.length > 0) {
                msg += `📦 *BARANG TELAH DIAMBIL (Diserahkan)*\n`;
                diambil.forEach(i => {
                    msg += `- ${i.itemName} (${i.size}) x${i.qty} pcs\n`;
                });
                msg += '\n';
            }

            if (indent.length > 0) {
                msg += `⏳ *BARANG INDENT (Menunggu Produksi/Stok)*\n`;
                indent.forEach(i => {
                    msg += `- ${i.itemName} (${i.size}) x${i.qty} pcs\n`;
                });
                msg += '\n';
            }

            if (kosong.length > 0) {
                msg += `❌ *BARANG TIDAK TERSEDIA (Kosong)*\n`;
                kosong.forEach(i => {
                    msg += `- ${i.itemName} (${i.size}) x${i.qty} pcs\n`;
                });
                msg += '\n';
            }

            if (batal.length > 0) {
                msg += `🚫 *BATAL*\n`;
                batal.forEach(i => {
                    msg += `- ${i.itemName} (${i.size}) x${i.qty} pcs\n`;
                });
                msg += '\n';
            }

            if (notifications.hasTidakTersedia) {
                msg += `Untuk barang yang KOSONG, mohon konfirmasi Abu/Ummu apakah bersedia menunggu (INDENT) atau membatalkannya melalui link berikut:\nhttps://sarpras.dareliman.or.id/public/konfirmasi-indent/${updatedSale.id}\n\n`;
            }

            if (sedia.length > 0) {
                msg += `💳 *Informasi Pembayaran / Transfer:*\n`;
                msg += `Bank: *BSI (Bank Syariah Indonesia)*\n`;
                msg += `No. Rekening: *7311412188*\n`;
                msg += `Atas Nama: *Syafriyan*\n\n`;
                msg += `Lihat invoice rincian & total tagihan pesanan Abu/Ummu di link berikut:\nhttps://sarpras.dareliman.or.id/public/invoice-seragam/${updatedSale.id}\n\n`;
            } else {
                msg += `Cek status dan rincian pesanan Abu/Ummu di link berikut:\nhttps://sarpras.dareliman.or.id/public/lacak-pesanan\n\n`;
            }

            msg += `Syukron, Jazakumullah khairan.`;

            try {
                sendMessage(updatedSale.customerPhone, msg);
            } catch (e) {
                console.error('Gagal kirim WA update status:', e);
            }
        }

        res.json(updatedSale);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: error.message });
    }
};

exports.updateSalePayment = async (req, res) => {
    const { paidAmount, additionalPayment, paymentMethod, paymentStatus: explicitStatus } = req.body;
    try {
        const saleId = parseInt(req.params.id);
        const sale = await prisma.uniformSale.findUnique({ where: { id: saleId } });
        if (!sale) return res.status(404).json({ error: 'Penjualan tidak ditemukan' });

        let newPaid = sale.paidAmount || 0;
        if (paidAmount !== undefined && paidAmount !== null && paidAmount !== '') {
            newPaid = Math.max(0, parseFloat(paidAmount));
        } else if (additionalPayment !== undefined && additionalPayment !== null && additionalPayment !== '') {
            newPaid = Math.max(0, (sale.paidAmount || 0) + parseFloat(additionalPayment));
        } else if (explicitStatus === 'PAID') {
            newPaid = sale.totalAmount;
        } else if (explicitStatus === 'UNPAID') {
            newPaid = 0;
        }

        // Cap at totalAmount
        newPaid = Math.min(newPaid, sale.totalAmount);

        let newPaymentStatus = 'UNPAID';
        if (newPaid >= sale.totalAmount && sale.totalAmount > 0) {
            newPaymentStatus = 'PAID';
        } else if (newPaid > 0) {
            newPaymentStatus = 'PARTIAL';
        } else {
            newPaymentStatus = 'UNPAID';
        }

        let cleanNote = (sale.note || '');
        if (newPaymentStatus === 'PAID') {
            if (!cleanNote.includes('[PAID_AT:')) {
                cleanNote = (cleanNote ? cleanNote + '\n' : '') + `[PAID_AT:${new Date().toISOString()}]`;
            }
        } else {
            cleanNote = cleanNote.replace(/\[PAID_AT:[^\]]*\]/g, '').trim();
        }

        const data = await prisma.uniformSale.update({
            where: { id: saleId },
            data: {
                paidAmount: newPaid,
                paymentMethod: paymentMethod || sale.paymentMethod,
                paymentStatus: newPaymentStatus,
                note: cleanNote
            }
        });

        // Kirim Notifikasi WA jika status berubah menjadi PAID (Lunas) atau PARTIAL
        if (newPaymentStatus === 'PAID' && sale.paymentStatus !== 'PAID' && data.customerPhone) {
            let msg = `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n\nHalo Abu/Ummu ${data.customerName || data.studentName || ''},\n\nAlhamdulillah, pembayaran untuk pesanan seragam Abu/Ummu (Kode: *${data.code}*) telah kami terima dan berstatus *LUNAS* (Rp ${newPaid.toLocaleString('id-ID')}).\n\n`;
            msg += `Berikut adalah link invoice pesanan Abu/Ummu:\nhttps://sarpras.dareliman.or.id/public/invoice-seragam/${data.id}\n\n`;
            msg += `Syukron, Jazakumullah khairan.`;

            try {
                sendMessage(data.customerPhone, msg);
            } catch (e) {
                console.error('Gagal kirim WA lunas:', e);
            }
        } else if (newPaymentStatus === 'PARTIAL' && newPaid > (sale.paidAmount || 0) && data.customerPhone) {
            const sisa = Math.max(0, sale.totalAmount - newPaid);
            let msg = `Assalamu'alaikum Warahmatullahi Wabarakatuh,\n\nHalo Abu/Ummu ${data.customerName || data.studentName || ''},\n\nAlhamdulillah, pembayaran parsial pesanan seragam Abu/Ummu (Kode: *${data.code}*) sebesar *Rp ${newPaid.toLocaleString('id-ID')}* telah tercatat.\nSisa tagihan yang belum dibayar: *Rp ${sisa.toLocaleString('id-ID')}*.\n\n`;
            msg += `Berikut adalah link invoice pesanan Abu/Ummu:\nhttps://sarpras.dareliman.or.id/public/invoice-seragam/${data.id}\n\n`;
            msg += `Syukron, Jazakumullah khairan.`;

            try {
                sendMessage(data.customerPhone, msg);
            } catch (e) {
                console.error('Gagal kirim WA parsial:', e);
            }
        }

        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteSale = async (req, res) => {
    try {
        const saleId = parseInt(req.params.id);

        const sale = await prisma.uniformSale.findUnique({
            where: { id: saleId },
            include: { items: true }
        });

        if (!sale) {
            return res.status(404).json({ error: 'Pesanan tidak ditemukan' });
        }

        if (sale.status !== 'PENDING') {
            return res.status(400).json({ error: 'Pesanan yang sudah diproses (sebagian/seluruhnya) tidak dapat dihapus. Harap kembalikan stok secara manual jika ingin membatalkan.' });
        }

        await prisma.uniformSale.delete({
            where: { id: saleId }
        });

        res.json({ message: 'Pesanan berhasil dihapus' });
    } catch (error) {
        console.error('Delete Sale Error:', error);
        res.status(500).json({ error: error.message });
    }
};

// Fulfill Pending Sale
exports.fulfillSale = async (req, res) => {
    const { warehouseId, fulfillments } = req.body;
    try {
        const saleId = parseInt(req.params.id);

        if (!warehouseId && (!fulfillments || !Array.isArray(fulfillments))) {
            return res.status(400).json({ error: 'Data fulfillment tidak valid' });
        }

        const result = await prisma.$transaction(async (tx) => {
            const sale = await tx.uniformSale.findUnique({
                where: { id: saleId },
                include: { items: true }
            });

            if (!sale) throw new Error('Pesanan tidak ditemukan');
            if (sale.status !== 'PENDING' && sale.status !== 'PARTIAL_DELIVERED') {
                throw new Error('Pesanan sudah selesai diproses');
            }

            // Map current items so we can track updates
            const itemsMap = new Map(sale.items.map(i => [i.id, i]));

            const processFulfillment = async (item, whId, requestQty) => {
                const needed = item.qty - item.qtyDelivered;
                if (needed <= 0 || requestQty <= 0) return;

                const actualReqQty = Math.min(requestQty, needed);

                const stock = await tx.uniformStock.findUnique({
                    where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: whId } }
                });

                const available = stock ? stock.quantity : 0;

                if (available < actualReqQty) {
                    throw new Error(`Stok tidak mencukupi untuk ${item.itemName} (Ukuran: ${item.size}). Tersedia: ${available}, Dibutuhkan: ${actualReqQty}`);
                }

                const canDeliver = actualReqQty;

                if (canDeliver > 0) {
                    await tx.uniformStock.update({
                        where: { variantId_warehouseId: { variantId: item.variantId, warehouseId: whId } },
                        data: { quantity: { decrement: canDeliver } }
                    });

                    const totalCostValue = (stock.avgCost || 0) * canDeliver;
                    const trxCode = await generateCode('TRX/SRG', 'uniformStockTransaction');

                    await tx.uniformStockTransaction.create({
                        data: {
                            code: trxCode + '-' + Date.now() + Math.floor(Math.random() * 1000),
                            type: 'OUT',
                            variantId: item.variantId,
                            warehouseId: whId,
                            quantity: -canDeliver,
                            costPerUnit: totalCostValue / canDeliver,
                            totalCost: totalCostValue,
                            referenceType: 'SALE',
                            note: sale.type === 'SPMB' ? 'Pembelian Paket SPMB' : `Pembelian dari ${sale.customerName || sale.studentName || 'Pelanggan'}`,
                            createdById: req.user?.id || null
                        }
                    });

                    await tx.uniformSaleItem.update({
                        where: { id: item.id },
                        data: {
                            qtyDelivered: { increment: canDeliver },
                            status: (item.qtyDelivered + canDeliver) >= item.qty ? 'DELIVERED' : 'BACKORDER'
                        }
                    });

                    item.qtyDelivered += canDeliver;
                }
            };

            if (fulfillments && Array.isArray(fulfillments)) {
                for (const reqF of fulfillments) {
                    const item = itemsMap.get(parseInt(reqF.saleItemId));
                    if (!item) continue;
                    await processFulfillment(item, parseInt(reqF.warehouseId), parseInt(reqF.qty));
                }
            } else if (warehouseId) {
                const whId = parseInt(warehouseId);
                for (const item of sale.items) {
                    await processFulfillment(item, whId, item.qty - item.qtyDelivered);
                }
            }

            const allItemsDelivered = Array.from(itemsMap.values()).every(i => i.qtyDelivered >= i.qty);

            const updatedSale = await tx.uniformSale.update({
                where: { id: saleId },
                data: {
                    status: allItemsDelivered ? 'COMPLETED' : 'PARTIAL_DELIVERED'
                }
            });

            return updatedSale;
        });

        res.json(result);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateSalePayment = async (req, res) => {
    try {
        const saleId = parseInt(req.params.id);
        const { paymentStatus, paidAmount, paymentMethod } = req.body;

        const sale = await prisma.uniformSale.findUnique({ where: { id: saleId } });
        if (!sale) return res.status(404).json({ error: 'Pesanan tidak ditemukan' });

        let finalStatus = paymentStatus;
        let finalPaidAmount = sale.paidAmount;

        if (paidAmount !== undefined && paidAmount !== null) {
            finalPaidAmount = Math.max(0, parseFloat(paidAmount) || 0);
            if (finalPaidAmount > (sale.totalAmount || 0) && (sale.totalAmount || 0) > 0) {
                finalStatus = 'OVERPAID';
            } else if (finalPaidAmount >= (sale.totalAmount || 0) && (sale.totalAmount || 0) > 0) {
                finalStatus = 'PAID';
            } else if (finalPaidAmount > 0) {
                finalStatus = 'PARTIAL';
            } else {
                finalStatus = 'UNPAID';
            }
        } else if (paymentStatus) {
            if (!['PAID', 'UNPAID', 'PARTIAL', 'OVERPAID'].includes(paymentStatus)) {
                return res.status(400).json({ error: 'Status pembayaran tidak valid' });
            }
            if (paymentStatus === 'PAID') {
                finalPaidAmount = sale.totalAmount;
            } else if (paymentStatus === 'UNPAID') {
                finalPaidAmount = 0;
            }
        } else {
            return res.status(400).json({ error: 'Data pembayaran tidak lengkap' });
        }

        let cleanNote = (sale.note || '');
        if (finalStatus === 'PAID') {
            if (!cleanNote.includes('[PAID_AT:')) {
                cleanNote = (cleanNote ? cleanNote + '\n' : '') + `[PAID_AT:${new Date().toISOString()}]`;
            }
        } else {
            cleanNote = cleanNote.replace(/\[PAID_AT:[^\]]*\]/g, '').trim();
        }

        const updateData = {
            paymentStatus: finalStatus,
            paidAmount: finalPaidAmount,
            note: cleanNote
        };

        if (paymentMethod) {
            updateData.paymentMethod = paymentMethod;
        }

        const updatedSale = await prisma.uniformSale.update({
            where: { id: saleId },
            data: updateData
        });

        res.json(updatedSale);
    } catch (error) {
        console.error('updateSalePayment error:', error);
        res.status(500).json({ error: error.message });
    }
};

// ========== EXCHANGE (TUKAR UKURAN) ==========

exports.getExchanges = async (req, res) => {
    try {
        const data = await prisma.uniformExchange.findMany({
            include: {
                fromVariant: { include: { item: true } },
                toVariant: { include: { item: true } }
            },
            orderBy: { createdAt: 'desc' }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createExchange = async (req, res) => {
    const { 
        saleId, reason, note, warehouseId, fromWarehouseId, toWarehouseId, 
        exchanges, fromVariantId, toVariantId, qty, studentName, customerName,
        isPaidDiff = false, isRefunded = false, paymentMethod = 'CASH'
    } = req.body;

    try {
        const year = new Date().getFullYear();
        
        // Prepare Exchange sequence
        const lastExc = await prisma.uniformExchange.findFirst({
            where: { code: { startsWith: `EXC/SRG/${year}/` } },
            orderBy: { code: 'desc' }
        });
        let nextExcSeq = 1;
        if (lastExc) {
            const parts = lastExc.code.split('/');
            const lastSeq = parseInt(parts[parts.length - 1]);
            if (!isNaN(lastSeq)) nextExcSeq = lastSeq + 1;
        }

        // Prepare Stock Transaction sequence
        const lastTrx = await prisma.uniformStockTransaction.findFirst({
            where: { code: { startsWith: `TRX/SRG/${year}/` } },
            orderBy: { code: 'desc' }
        });
        let nextTrxSeq = 1;
        if (lastTrx) {
            const parts = lastTrx.code.split('/');
            const lastSeq = parseInt(parts[parts.length - 1]);
            if (!isNaN(lastSeq)) nextTrxSeq = lastSeq + 1;
        }
        const defaultWhId = parseInt(warehouseId || fromWarehouseId || toWarehouseId || 0);

        let itemsToExchange = exchanges || [];
        if (itemsToExchange.length === 0 && fromVariantId && toVariantId) {
            itemsToExchange = [{ 
                fromVariantId, 
                toVariantId, 
                qty: qty || 1,
                fromWarehouseId: fromWarehouseId || defaultWhId,
                toWarehouseId: toWarehouseId || defaultWhId
            }];
        }

        if (itemsToExchange.length === 0) throw new Error('Tidak ada barang yang ditukar');

        const result = await prisma.$transaction(async (tx) => {
            const exchangeRecords = [];
            let targetSale = null;

            if (saleId) {
                targetSale = await tx.uniformSale.findUnique({
                    where: { id: parseInt(saleId) },
                    include: { items: { include: { variant: { include: { item: true } } } } }
                });
            }

            let totalPriceDiff = 0;

            for (const item of itemsToExchange) {
                const quantity = parseInt(item.qty || 1);
                const fVId = parseInt(item.fromVariantId);
                const tVId = parseInt(item.toVariantId);
                const itemFromWhId = parseInt(item.fromWarehouseId || fromWarehouseId || defaultWhId);
                const itemToWhId = parseInt(item.toWarehouseId || toWarehouseId || defaultWhId);

                if (!itemFromWhId || !itemToWhId) {
                    throw new Error('Pilih gudang masuk (barang lama) dan gudang keluar (barang baru)');
                }

                let targetItem = null;
                if (item.saleItemId && targetSale) {
                    targetItem = targetSale.items?.find(si => si.id === parseInt(item.saleItemId));
                }

                // Ambil info varian baru
                const toVariant = await tx.uniformVariant.findUnique({
                    where: { id: tVId },
                    include: { item: true }
                });
                if (!toVariant) throw new Error('Varian barang pengganti tidak ditemukan');

                // Ambil info varian lama
                const fromVariant = await tx.uniformVariant.findUnique({
                    where: { id: fVId },
                    include: { item: true }
                });

                // Hitung selisih harga per unit
                const oldUnitPrice = item.oldUnitPrice !== undefined ? parseFloat(item.oldUnitPrice) : (fromVariant?.sellPrice || fromVariant?.item?.basePrice || 0);
                const newUnitPrice = toVariant.sellPrice || toVariant.item?.basePrice || 0;
                const itemPriceDiff = (newUnitPrice - oldUnitPrice) * quantity;
                totalPriceDiff += itemPriceDiff;

                const isAlreadyTaken = targetItem ? (targetItem.status === 'DIAMBIL' || targetItem.status === 'DELIVERED') : true;
                const isReadyInWarehouse = targetItem ? targetItem.status === 'SEDIA' : false;
                const isIndentOrPending = targetItem ? (targetItem.status === 'PENDING' || targetItem.status === 'INDENT' || targetItem.status === 'TIDAK_TERSEDIA') : false;

                // Tentukan status akhir item di pesanan
                let finalStatus = targetItem ? (item.newStatus || targetItem.status) : 'COMPLETED';

                const itemTransitWhId = parseInt(item.transitWarehouseId || itemToWhId);
                let transitWhName = '';
                if (itemTransitWhId) {
                    const tWh = await tx.uniformWarehouse.findUnique({ where: { id: itemTransitWhId } });
                    transitWhName = tWh?.name || '';
                }

                // 1. Catat record tukar ukuran
                const code = `EXC/SRG/${year}/${nextExcSeq.toString().padStart(3, '0')}`;
                nextExcSeq++;
                
                const exchange = await tx.uniformExchange.create({
                    data: {
                        code,
                        customerName: customerName || targetSale?.customerName || '-',
                        studentName: studentName || targetSale?.studentName || '-',
                        fromVariantId: fVId,
                        toVariantId: tVId,
                        qty: quantity,
                        reason: reason || 'SIZE_MISMATCH',
                        note: `${note || ''}${targetSale ? ` [Ref: ${targetSale.code}]` : ''}${!isAlreadyTaken ? ` [Tukar Saat ${targetItem?.status || 'Belum Diambil'}]` : ''}${transitWhName ? ` [Jemput: ${transitWhName}]` : ''}${itemPriceDiff !== 0 ? ` (Selisih: ${itemPriceDiff > 0 ? '+' : ''}Rp ${itemPriceDiff.toLocaleString('id-ID')})` : ''}`.trim(),
                        status: 'COMPLETED',
                        createdById: req.user?.id || null
                    }
                });
                exchangeRecords.push(exchange);

                // 2. Stok Masuk (+qty) untuk barang lama:
                // Jika barang sudah diambil (DIAMBIL) atau sudah dialokasikan ke gudang (SEDIA), barang lama dikembalikan ke stok gudang masuk.
                if (isAlreadyTaken || isReadyInWarehouse || !targetItem) {
                    await tx.uniformStock.upsert({
                        where: { variantId_warehouseId: { variantId: fVId, warehouseId: itemFromWhId } },
                        create: { variantId: fVId, warehouseId: itemFromWhId, quantity },
                        update: { quantity: { increment: quantity } }
                    });

                    const trxInCode = `TRX/SRG/${year}/${nextTrxSeq.toString().padStart(3, '0')}`;
                    nextTrxSeq++;
                    
                    const personName = studentName || targetSale?.studentName || customerName || targetSale?.customerName || 'Pelanggan';
                    const autoNoteIn = `Tukar Ukuran (${code}): Terima kembali ${fromVariant.item?.name || 'Seragam'} (${fromVariant.sizeName}) ditukar ke (${toVariant.sizeName}) [${personName}]${targetSale ? ` [Invoice: ${targetSale.code}]` : ''}${note ? ` - Catatan: ${note}` : ''}`;

                    await tx.uniformStockTransaction.create({
                        data: {
                            code: trxInCode,
                            type: 'IN',
                            variantId: fVId,
                            warehouseId: itemFromWhId,
                            quantity: quantity,
                            referenceType: 'EXCHANGE',
                            referenceId: exchange.id,
                            reason: `Pengembalian/Tukar Ukuran (${code}) [Status Lama: ${targetItem?.status || 'DIAMBIL'}] dari ${personName}`,
                            note: autoNoteIn,
                            createdById: req.user?.id || null
                        }
                    });
                }

                // 3. Stok Keluar (-qty) untuk barang baru:
                const shouldDeductNewStock = isAlreadyTaken || isReadyInWarehouse || finalStatus === 'SEDIA' || finalStatus === 'DIAMBIL' || !targetItem;

                if (shouldDeductNewStock) {
                    const stockOut = await tx.uniformStock.findUnique({
                        where: { variantId_warehouseId: { variantId: tVId, warehouseId: itemToWhId } }
                    });

                    if (!stockOut || stockOut.quantity < quantity) {
                        if (isIndentOrPending) {
                            finalStatus = 'INDENT';
                        } else {
                            throw new Error(`Stok pengganti (${toVariant.item?.name} - ${toVariant.sizeName}) tidak mencukupi di gudang yang dipilih (Sisa: ${stockOut?.quantity || 0} pcs)`);
                        }
                    } else {
                        await tx.uniformStock.update({
                            where: { variantId_warehouseId: { variantId: tVId, warehouseId: itemToWhId } },
                            data: { quantity: { decrement: quantity } }
                        });

                        const trxOutCode = `TRX/SRG/${year}/${nextTrxSeq.toString().padStart(3, '0')}`;
                        nextTrxSeq++;
                        
                        const personName = studentName || targetSale?.studentName || customerName || targetSale?.customerName || 'Pelanggan';
                        const autoNoteOut = `Tukar Ukuran (${code}): Penyerahan pengganti ${toVariant.item?.name || 'Seragam'} (${toVariant.sizeName}) ganti dari (${fromVariant.sizeName}) [${personName}]${targetSale ? ` [Invoice: ${targetSale.code}]` : ''}${note ? ` - Catatan: ${note}` : ''}`;

                        await tx.uniformStockTransaction.create({
                            data: {
                                code: trxOutCode,
                                type: 'OUT',
                                variantId: tVId,
                                warehouseId: itemToWhId,
                                quantity: -quantity,
                                referenceType: 'EXCHANGE',
                                referenceId: exchange.id,
                                reason: `Penyerahan/Alokasi Tukar Ukuran (${code}) [Status Baru: ${finalStatus}] untuk ${personName}`,
                                note: autoNoteOut,
                                createdById: req.user?.id || null
                            }
                        });
                    }
                }

                // 4. Update UniformSaleItem jika terhubung dengan pesanan
                if (item.saleItemId && targetSale) {
                    const resolvedPickupWhId = (itemTransitWhId && itemTransitWhId > 0) 
                        ? itemTransitWhId 
                        : ((itemToWhId && itemToWhId > 0) ? itemToWhId : undefined);

                    await tx.uniformSaleItem.update({
                        where: { id: parseInt(item.saleItemId) },
                        data: {
                            variantId: tVId,
                            itemName: toVariant.item?.name || 'Seragam',
                            size: toVariant.sizeName,
                            unitPrice: newUnitPrice,
                            totalPrice: newUnitPrice * quantity,
                            status: finalStatus,
                            qtyDelivered: finalStatus === 'DIAMBIL' ? quantity : 0,
                            ...(resolvedPickupWhId ? { pickupWarehouseId: resolvedPickupWhId } : {})
                        }
                    });
                }
            }

            // 5. Update Keuangan UniformSale jika terhubung ke invoice
            if (targetSale) {
                // Ambil semua item terbaru untuk hitung subtotal baru
                const updatedItems = await tx.uniformSaleItem.findMany({
                    where: { saleId: targetSale.id }
                });

                const newSubtotal = (targetSale.type === 'SPMB' || targetSale.type === 'UNIT_ORDER')
                    ? targetSale.subtotal + totalPriceDiff
                    : updatedItems.filter(i => i.status !== 'BATAL').reduce((acc, it) => acc + it.totalPrice, 0);

                const newTotalAmount = Math.max(0, newSubtotal - (targetSale.discount || 0));
                let newPaidAmount = targetSale.paidAmount || 0;

                if (totalPriceDiff > 0) {
                    // Ada tambahan biaya / kurang bayar
                    if (isPaidDiff === true || isPaidDiff === 'true') {
                        newPaidAmount += totalPriceDiff;
                    }
                } else if (totalPriceDiff < 0) {
                    // Ada kembalian / kelebihan bayar
                    if (isRefunded === true || isRefunded === 'true') {
                        newPaidAmount = Math.min(newPaidAmount, newTotalAmount);
                    }
                    // Jika belum diserahkan refund tunai, newPaidAmount tetap nilai aslinya sehingga newPaidAmount > newTotalAmount
                }

                let newPaymentStatus = 'UNPAID';
                if (newPaidAmount > newTotalAmount) {
                    newPaymentStatus = 'OVERPAID';
                } else if (newPaidAmount === newTotalAmount && newTotalAmount > 0) {
                    newPaymentStatus = 'PAID';
                } else if (newPaidAmount > 0) {
                    newPaymentStatus = 'PARTIAL';
                } else {
                    newPaymentStatus = 'UNPAID';
                }

                const exchangeCodes = exchangeRecords.map(e => e.code).join(', ');
                const diffFormatted = totalPriceDiff > 0 
                    ? `+Rp ${totalPriceDiff.toLocaleString('id-ID')} (Kurang Bayar - Status: ${newPaymentStatus})` 
                    : (totalPriceDiff < 0 ? `-Rp ${Math.abs(totalPriceDiff).toLocaleString('id-ID')} (Kelebihan Bayar - Status: ${newPaymentStatus})` : 'Rp 0');
                const exchangeNote = `[TUKAR_UKURAN: ${exchangeCodes} - Selisih: ${diffFormatted}]`;
                const updatedNote = targetSale.note ? `${targetSale.note}\n${exchangeNote}` : exchangeNote;

                const validItems = updatedItems.filter(i => i.status !== 'BATAL');
                const allDelivered = validItems.length > 0 && validItems.every(i => (i.qtyDelivered >= i.qty) || i.status === 'DIAMBIL');
                const anyDelivered = validItems.some(i => (i.qtyDelivered > 0) || i.status === 'DIAMBIL');
                const newSaleStatus = allDelivered ? 'COMPLETED' : (anyDelivered ? 'PARTIAL_DELIVERED' : 'PENDING');

                await tx.uniformSale.update({
                    where: { id: targetSale.id },
                    data: {
                        subtotal: newSubtotal,
                        totalAmount: newTotalAmount,
                        paidAmount: newPaidAmount,
                        paymentStatus: newPaymentStatus,
                        paymentMethod: isPaidDiff && totalPriceDiff > 0 ? paymentMethod : targetSale.paymentMethod,
                        status: newSaleStatus,
                        completedAt: allDelivered ? (targetSale.completedAt || new Date()) : null,
                        note: updatedNote
                    }
                });
            }

            return {
                code: exchangeRecords[0]?.code || '',
                codes: exchangeRecords.map(e => e.code),
                exchangeRecords,
                totalPriceDiff,
                saleId: targetSale?.id || null
            };
        });

        res.json(result);
    } catch (error) {
        console.error('Exchange Error:', error);
        res.status(500).json({ error: error.message });
    }
};

// ========== SCHEDULE ==========

exports.getSchedules = async (req, res) => {
    try {
        const data = await prisma.uniformSchedule.findMany({
            include: { _count: { select: { sales: true } } },
            orderBy: { date: 'asc' }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createSchedule = async (req, res) => {
    try {
        const data = await prisma.uniformSchedule.create({ data: req.body });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateSchedule = async (req, res) => {
    try {
        const data = await prisma.uniformSchedule.update({
            where: { id: parseInt(req.params.id) },
            data: req.body
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.deleteSchedule = async (req, res) => {
    try {
        await prisma.uniformSchedule.delete({ where: { id: parseInt(req.params.id) } });
        res.json({ message: 'Jadwal berhasil dihapus' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// ========== DASHBOARD STATS ==========

exports.getDashboardStats = async (req, res) => {
    try {
        const { warehouseId, startDate, endDate } = req.query;
        const whId = warehouseId ? parseInt(warehouseId) : null;
        const stockWhere = whId ? { warehouseId: whId } : {};

        const salesWhere = {};
        const trxWhere = whId ? { warehouseId: whId } : {};
        const excWhere = {};

        if (startDate || endDate) {
            salesWhere.createdAt = {};
            trxWhere.createdAt = {};
            excWhere.createdAt = {};
            if (startDate) {
                const sDate = new Date(startDate);
                salesWhere.createdAt.gte = sDate;
                trxWhere.createdAt.gte = sDate;
                excWhere.createdAt.gte = sDate;
            }
            if (endDate) {
                const eDate = new Date(endDate);
                eDate.setHours(23, 59, 59, 999);
                salesWhere.createdAt.lte = eDate;
                trxWhere.createdAt.lte = eDate;
                excWhere.createdAt.lte = eDate;
            }
        }

        // 1. Basic Counts & Stock Aggregation
        const [
            totalItems, 
            totalVariants, 
            totalStockAgg, 
            allWarehouses,
            allSales,
            saleItems,
            lowStockItems,
            recentStockTrx,
            recentExchanges
        ] = await Promise.all([
            prisma.uniformItem.count({ where: { isActive: true } }),
            prisma.uniformVariant.count({ where: { isActive: true } }),
            prisma.uniformStock.aggregate({ where: stockWhere, _sum: { quantity: true } }),
            prisma.uniformWarehouse.findMany({
                where: { isActive: true },
                include: {
                    stocks: {
                        include: {
                            variant: { include: { item: true } }
                        }
                    }
                }
            }),
            prisma.uniformSale.findMany({
                where: salesWhere,
                select: {
                    id: true, code: true, type: true, status: true, 
                    subtotal: true, discount: true, totalAmount: true, 
                    paidAmount: true, paymentStatus: true, createdAt: true,
                    customerName: true, studentName: true, studentClass: true, targetUnit: true
                },
                orderBy: { createdAt: 'desc' }
            }),
            prisma.uniformSaleItem.findMany({
                where: (startDate || endDate) ? { sale: salesWhere } : undefined,
                select: {
                    id: true, itemName: true, size: true, qty: true, 
                    unitPrice: true, totalPrice: true, status: true,
                    variantId: true, saleId: true,
                    variant: {
                        select: {
                            sellPrice: true,
                            item: {
                                select: {
                                    id: true,
                                    name: true,
                                    sellPrice: true
                                }
                            }
                        }
                    }
                }
            }),
            prisma.$queryRaw`
                SELECT us.id, us.quantity, us.minStock, us.avgCost, uv.sizeName, uv.sku, ui.name as itemName, uw.name as warehouseName
                FROM seragam_stok us
                JOIN seragam_varian uv ON us.variantId = uv.id
                JOIN seragam_barang ui ON uv.itemId = ui.id
                JOIN seragam_gudang uw ON us.warehouseId = uw.id
                WHERE us.quantity <= us.minStock
                ORDER BY us.quantity ASC
                LIMIT 20
            `.catch(() => []),
            prisma.uniformStockTransaction.findMany({
                where: trxWhere,
                take: 30,
                orderBy: { createdAt: 'desc' },
                include: {
                    variant: { include: { item: true } },
                    warehouse: true,
                    toWarehouse: true
                }
            }),
            prisma.uniformExchange.findMany({
                where: excWhere,
                take: 20,
                orderBy: { createdAt: 'desc' },
                include: {
                    fromVariant: { include: { item: true } },
                    toVariant: { include: { item: true } }
                }
            })
        ]);

        // 2. Calculate Warehouse Stock Breakdown & Total Asset Value
        let totalAssetValue = 0;
        const warehouseBreakdown = allWarehouses.map(w => {
            let whStock = 0;
            let whValue = 0;
            w.stocks.forEach(st => {
                const q = st.quantity || 0;
                const p = st.variant?.sellPrice || st.variant?.item?.basePrice || 0;
                whStock += q;
                whValue += q * p;
            });
            if (!whId || whId === w.id) {
                totalAssetValue += whValue;
            }
            return {
                id: w.id,
                name: w.name,
                location: w.location,
                totalStock: whStock,
                totalValue: whValue
            };
        });

        // 3. Sales Analysis
        const totalSalesCount = allSales.length;
        const spmbSalesCount = allSales.filter(s => s.type === 'SPMB' || s.type === 'UNIT_ORDER').length;
        const retailSalesCount = totalSalesCount - spmbSalesCount;

        const completedSalesCount = allSales.filter(s => s.status === 'COMPLETED' || s.status === 'SELESAI').length;
        const pendingSalesCount = allSales.filter(s => s.status === 'PENDING').length;
        const processSalesCount = allSales.filter(s => s.status === 'PROSES' || s.status === 'PARTIAL_DELIVERED' || s.status === 'SEDIA').length;

        const totalRevenue = allSales.reduce((sum, s) => sum + (s.totalAmount || 0), 0);
        const totalPaid = allSales.reduce((sum, s) => sum + (s.paidAmount || 0), 0);
        const totalUnpaid = Math.max(0, totalRevenue - totalPaid);

        // Khusus Pesanan Warid (Retail Santri / Pelanggan Non-SPMB)
        const waridSales = allSales.filter(s => s.type === 'RETAIL');
        const waridTotalCount = waridSales.length;
        const waridCompletedCount = waridSales.filter(s => s.status === 'COMPLETED' || s.status === 'SELESAI').length;
        const waridProcessCount = waridSales.filter(s => s.status === 'PROSES' || s.status === 'PARTIAL_DELIVERED' || s.status === 'SEDIA').length;
        const waridPendingCount = waridSales.filter(s => s.status === 'PENDING').length;
        const waridCancelledCount = waridSales.filter(s => s.status === 'CANCELLED' || s.status === 'BATAL').length;

        const waridTotalRevenue = waridSales.reduce((sum, s) => sum + (s.totalAmount || 0), 0);
        const waridTotalPaid = waridSales.reduce((sum, s) => sum + (s.paidAmount || 0), 0);
        const waridTotalUnpaid = Math.max(0, waridTotalRevenue - waridTotalPaid);

        const waridOrdersList = waridSales.map(s => ({
            id: s.id,
            code: s.code,
            date: s.createdAt,
            customerName: s.customerName || '-',
            studentName: s.studentName || '-',
            studentClass: s.studentClass || '-',
            targetUnit: s.targetUnit || '-',
            status: s.status,
            paymentStatus: s.paymentStatus || 'UNPAID',
            totalAmount: s.totalAmount || 0,
            paidAmount: s.paidAmount || 0,
            remainingAmount: Math.max(0, (s.totalAmount || 0) - (s.paidAmount || 0))
        }));

        // 4. Fulfillment & Indent Analysis
        const indentItemsList = saleItems.filter(i => ['INDENT', 'TIDAK_TERSEDIA', 'BACKORDER'].includes(i.status));
        const sediaItemsCount = saleItems.filter(i => i.status === 'SEDIA').length;
        const diambilItemsCount = saleItems.filter(i => ['DIAMBIL', 'DELIVERED', 'COMPLETED'].includes(i.status)).length;
        const batalItemsCount = saleItems.filter(i => i.status === 'BATAL').length;

        // Group Indent by itemName and size to see highest demand
        const indentMap = new Map();
        indentItemsList.forEach(item => {
            const key = `${item.itemName}___${item.size}`;
            if (!indentMap.has(key)) {
                indentMap.set(key, { itemName: item.itemName, size: item.size, count: 0 });
            }
            indentMap.get(key).count += item.qty;
        });
        const topIndentItems = Array.from(indentMap.values())
            .sort((a, b) => b.count - a.count)
            .slice(0, 8);

        // 5. Top Selling Items
        // Pre-build price reference map from catalog and any retail sale items that have positive price
        const knownPriceMap = new Map();
        saleItems.forEach(item => {
            const key = item.itemName;
            if (item.unitPrice && item.unitPrice > 0 && !knownPriceMap.has(key)) {
                knownPriceMap.set(key, item.unitPrice);
            } else if (item.totalPrice && item.totalPrice > 0 && item.qty > 0 && !knownPriceMap.has(key)) {
                knownPriceMap.set(key, item.totalPrice / item.qty);
            } else if (item.variant?.sellPrice && item.variant.sellPrice > 0 && !knownPriceMap.has(key)) {
                knownPriceMap.set(key, item.variant.sellPrice);
            } else if (item.variant?.item?.sellPrice && item.variant.item.sellPrice > 0 && !knownPriceMap.has(key)) {
                knownPriceMap.set(key, item.variant.item.sellPrice);
            }
        });

        const sellingMap = new Map();
        saleItems.forEach(item => {
            if (item.status !== 'BATAL') {
                const key = item.itemName;
                if (!sellingMap.has(key)) {
                    sellingMap.set(key, { itemName: key, qty: 0, revenue: 0 });
                }
                const rec = sellingMap.get(key);
                rec.qty += item.qty;

                // Priority for unit price determination:
                // 1. Explicit unitPrice if > 0
                // 2. Average price from totalPrice / qty if > 0
                // 3. Variant sellPrice (size override)
                // 4. Item sellPrice (catalog default)
                // 5. Known price from other sales of this same item name
                let resolvedUnitPrice = 0;
                if (item.unitPrice && item.unitPrice > 0) {
                    resolvedUnitPrice = item.unitPrice;
                } else if (item.totalPrice && item.totalPrice > 0 && item.qty > 0) {
                    resolvedUnitPrice = item.totalPrice / item.qty;
                } else if (item.variant?.sellPrice && item.variant.sellPrice > 0) {
                    resolvedUnitPrice = item.variant.sellPrice;
                } else if (item.variant?.item?.sellPrice && item.variant.item.sellPrice > 0) {
                    resolvedUnitPrice = item.variant.item.sellPrice;
                } else if (knownPriceMap.has(key)) {
                    resolvedUnitPrice = knownPriceMap.get(key);
                }

                const lineRevenue = (item.totalPrice && item.totalPrice > 0)
                    ? item.totalPrice
                    : (resolvedUnitPrice * (item.qty || 1));

                rec.revenue += lineRevenue;
            }
        });
        const topSellingItems = Array.from(sellingMap.values())
            .sort((a, b) => b.qty - a.qty)
            .slice(0, 8);

        // 6. Format Activity Feed
        const combinedActivity = [
            ...recentStockTrx.map(trx => ({
                id: `trx-${trx.id}`,
                type: trx.type, // 'IN', 'OUT', 'MUTATION'
                title: trx.type === 'IN' ? 'Stok Masuk' : trx.type === 'OUT' ? 'Stok Keluar' : 'Mutasi Antar Gudang',
                itemName: trx.variant?.item?.name || 'Seragam',
                size: trx.variant?.sizeName || '-',
                qty: Math.abs(trx.quantity),
                warehouse: trx.warehouse?.name || '-',
                toWarehouse: trx.toWarehouse?.name || null,
                note: trx.note || trx.reason || '',
                date: trx.createdAt
            })),
            ...recentExchanges.map(exc => ({
                id: `exc-${exc.id}`,
                type: 'EXCHANGE',
                title: 'Tukar Ukuran',
                itemName: exc.fromVariant?.item?.name || 'Seragam',
                size: `${exc.fromVariant?.sizeName || '-'} ➔ ${exc.toVariant?.sizeName || '-'}`,
                qty: exc.qty,
                warehouse: exc.customerName || exc.studentName || '-',
                note: exc.note || exc.reason || '',
                date: exc.createdAt
            }))
        ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 50);

        // 6. Comprehensive Urgent Restock Calculation
        const allActiveVariants = await prisma.uniformVariant.findMany({
            where: { isActive: true },
            include: {
                item: {
                    select: {
                        id: true,
                        name: true,
                        gender: true,
                        unit: { select: { name: true } },
                        category: { select: { name: true } },
                        clothingType: { select: { name: true } },
                        sellPrice: true
                    }
                },
                stocks: {
                    include: {
                        warehouse: { select: { id: true, name: true } }
                    }
                }
            }
        });

        // Group active indent/pending demands from saleItems
        const demandMap = new Map();
        saleItems.forEach(si => {
            if (['PENDING', 'INDENT', 'TIDAK_TERSEDIA', 'BACKORDER'].includes(si.status)) {
                const key = si.variantId ? `v-${si.variantId}` : `name-${si.itemName}___${si.size}`;
                demandMap.set(key, (demandMap.get(key) || 0) + (si.qty || 0));
            }
        });

        // Calculate urgent restock items
        let urgentRestockItems = [];
        allActiveVariants.forEach(v => {
            const applicableStocks = whId ? v.stocks.filter(st => st.warehouseId === whId) : v.stocks;
            const currentStock = applicableStocks.reduce((sum, st) => sum + (st.quantity || 0), 0);
            const minStock = applicableStocks.reduce((sum, st) => sum + (st.minStock || 0), 0) || 5;
            
            const demandByVid = demandMap.get(`v-${v.id}`) || 0;
            const demandByName = demandMap.get(`name-${v.item?.name}___${v.sizeName}`) || 0;
            const totalIndentDemand = demandByVid + demandByName;

            const isDeficit = currentStock < totalIndentDemand;
            const isBelowMin = currentStock <= minStock;
            const isOutOfStock = currentStock <= 0;

            if (isDeficit || isBelowMin || isOutOfStock) {
                const deficitFromIndent = Math.max(0, totalIndentDemand - currentStock);
                const bufferTarget = Math.max(0, minStock - Math.max(0, currentStock - totalIndentDemand));
                const recommendedQty = Math.max(1, deficitFromIndent + bufferTarget);

                let urgency = 'LOW_STOCK';
                let urgencyLabel = 'Stok Menipis';
                if (totalIndentDemand > 0 && currentStock <= 0) {
                    urgency = 'CRITICAL';
                    urgencyLabel = 'DARURAT (Inden & Kosong)';
                } else if (totalIndentDemand > currentStock) {
                    urgency = 'URGENT';
                    urgencyLabel = 'Mendesak (Kurang Stok)';
                } else if (currentStock <= 0) {
                    urgency = 'OUT_OF_STOCK';
                    urgencyLabel = 'Stok Habis (0)';
                }

                urgentRestockItems.push({
                    variantId: v.id,
                    itemId: v.itemId,
                    itemName: v.item?.name || 'Seragam',
                    unitName: v.item?.unit?.name || '-',
                    categoryName: v.item?.category?.name || '-',
                    clothingTypeName: v.item?.clothingType?.name || '-',
                    gender: v.item?.gender || '-',
                    sizeName: v.sizeName || '-',
                    sku: v.sku || '-',
                    currentStock,
                    totalIndentDemand,
                    minStock,
                    recommendedQty,
                    urgency,
                    urgencyLabel,
                    estBudget: recommendedQty * (v.sellPrice || v.item?.sellPrice || 0),
                    warehouseBreakdown: applicableStocks.map(st => `${st.warehouse?.name || 'Gudang'}: ${st.quantity} pcs`).join(', ')
                });
            }
        });

        // Sort: CRITICAL first, then URGENT, then OUT_OF_STOCK, then LOW_STOCK, then by recommendedQty desc
        const urgencyWeight = { 'CRITICAL': 1, 'URGENT': 2, 'OUT_OF_STOCK': 3, 'LOW_STOCK': 4 };
        urgentRestockItems.sort((a, b) => {
            const wA = urgencyWeight[a.urgency] || 5;
            const wB = urgencyWeight[b.urgency] || 5;
            if (wA !== wB) return wA - wB;
            return b.recommendedQty - a.recommendedQty;
        });

        res.json({
            period: {
                startDate: startDate || null,
                endDate: endDate || null
            },
            totalItems,
            totalVariants,
            totalStock: totalStockAgg._sum.quantity || 0,
            totalAssetValue,
            warehouses: allWarehouses.length,
            warehouseBreakdown,
            sales: {
                total: totalSalesCount,
                spmb: spmbSalesCount,
                retail: retailSalesCount,
                completed: completedSalesCount,
                proses: processSalesCount,
                pending: pendingSalesCount,
                totalRevenue,
                totalPaid,
                totalUnpaid,
                warid: {
                    total: waridTotalCount,
                    completed: waridCompletedCount,
                    proses: waridProcessCount,
                    pending: waridPendingCount,
                    cancelled: waridCancelledCount,
                    totalRevenue: waridTotalRevenue,
                    totalPaid: waridTotalPaid,
                    totalUnpaid: waridTotalUnpaid,
                    orders: waridOrdersList
                }
            },
            fulfillment: {
                totalItemRows: saleItems.length,
                sedia: sediaItemsCount,
                diambil: diambilItemsCount,
                indent: indentItemsList.length,
                batal: batalItemsCount
            },
            topIndentItems,
            topSellingItems,
            lowStockCount: lowStockItems.length,
            lowStockItems,
            urgentRestockCount: urgentRestockItems.length,
            urgentRestockItems,
            recentActivity: combinedActivity
        });
    } catch (error) {
        console.error('Dashboard Error:', error);
        res.status(500).json({ error: error.message });
    }
};

// ========== VENDOR LIFECYCLE (PROJECT, SELECTION, MOU, EVALUATION) ==========

function parseUniformProjectMetadata(note) {
    if (!note) return { text: '', meta: {} };
    if (typeof note === 'string' && note.trim().startsWith('__META__::')) {
        try {
            const jsonPart = note.trim().substring('__META__::'.length);
            const parsed = JSON.parse(jsonPart);
            return { text: parsed.noteText || '', meta: parsed };
        } catch (e) {
            return { text: note, meta: {} };
        }
    }
    if (typeof note === 'string' && note.trim().startsWith('{') && note.trim().endsWith('}')) {
        try {
            const parsed = JSON.parse(note);
            return { text: parsed.text || parsed.noteText || '', meta: parsed };
        } catch (e) {}
    }
    return { text: note, meta: {} };
}

function serializeUniformProjectMetadata(noteText, metaObj) {
    const payload = {
        noteText: noteText || '',
        ...metaObj
    };
    return '__META__::' + JSON.stringify(payload);
}

exports.getProjects = async (req, res) => {
    try {
        const projects = await prisma.uniformProject.findMany({
            orderBy: [{ year: 'desc' }, { createdAt: 'desc' }],
            include: {
                selections: {
                    include: { vendor: true }
                },
                mous: {
                    include: { vendor: true }
                },
                evaluations: {
                    include: { vendor: true }
                },
                projectItems: {
                    include: { variant: { include: { item: true } } }
                }
            }
        });

        const mapped = projects.map(p => {
            const { text, meta } = parseUniformProjectMetadata(p.note);
            const approvalStatus = meta.approvalStatus || (p.status === 'MENUNGGU_PERSETUJUAN' ? 'PENDING' : 'APPROVED');

            return {
                ...p,
                note: text,
                approvalStatus,
                approvedById: meta.approvedById || null,
                approvedByName: meta.approvedByName || null,
                approvedAt: meta.approvedAt || null,
                approvalNote: meta.approvalNote || null,
                approvalSignature: meta.approvalSignature || null,
                requestedByName: meta.requestedByName || null,
                justification: meta.justification || '',
                targetDate: meta.targetDate || null,
                budget: meta.budget || 0,
                projectType: meta.projectType || 'SELEKSI',
                poNumber: meta.poNumber || null,
                poDate: meta.poDate || null,
                poOfficeDocId: meta.poOfficeDocId || null,
                poVendorName: meta.poVendorName || null,
                bastNumber: meta.bastNumber || null,
                bastDate: meta.bastDate || null,
                bastOfficeDocId: meta.bastOfficeDocId || null,
                itemAdjustments: meta.itemAdjustments || [],
                originalTargetQuantity: meta.originalTargetQuantity || p.targetQuantity
            };
        });

        res.json(mapped);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createProject = async (req, res) => {
    try {
        const { year, title, targetQuantity, status, note, items, projectType, directVendorId, budget, justification, targetDate, requestedByName } = req.body;

        const parsedYear = parseInt(year, 10) || new Date().getFullYear();
        const selectedType = projectType || 'SELEKSI';

        const itemMap = new Map();
        if (items) {
            items.forEach(i => {
                const vId = parseInt(i.variantId, 10);
                const qty = parseInt(i.quantity, 10);
                if (vId && qty > 0) {
                    itemMap.set(vId, (itemMap.get(vId) || 0) + qty);
                }
            });
        }
        const projectItemsData = Array.from(itemMap.entries()).map(([variantId, quantity]) => ({ variantId, quantity }));

        const totalQty = projectItemsData.reduce((acc, curr) => acc + curr.quantity, 0) || parseInt(targetQuantity || 0, 10);

        const initialStatus = status || 'MENUNGGU_PERSETUJUAN';
        const initialApprovalStatus = initialStatus === 'MENUNGGU_PERSETUJUAN' ? 'PENDING' : 'APPROVED';

        const meta = {
            approvalStatus: initialApprovalStatus,
            requestedByName: requestedByName || req.user?.name || 'Staff Seragam / Admin',
            justification: justification || '',
            targetDate: targetDate || null,
            budget: parseFloat(budget) || 0,
            projectType: selectedType
        };

        const serializedNote = serializeUniformProjectMetadata(note, meta);

        const data = await prisma.$transaction(async (tx) => {
            const proj = await tx.uniformProject.create({
                data: {
                    year: parsedYear,
                    title,
                    targetQuantity: totalQty,
                    status: initialStatus,
                    note: serializedNote,
                    projectItems: {
                        create: projectItemsData
                    }
                },
                include: {
                    projectItems: {
                        include: { variant: { include: { item: true } } }
                    }
                }
            });

            if (selectedType === 'PENUNJUKAN_LANGSUNG' && directVendorId) {
                await tx.uniformVendorSelection.create({
                    data: {
                        projectId: proj.id,
                        vendorId: parseInt(directVendorId, 10),
                        status: 'DIPILIH',
                        reason: 'Penunjukan Langsung'
                    }
                });
            }

            return proj;
        });

        res.json({
            ...data,
            ...meta,
            note: note || ''
        });
    } catch (error) {
        console.error('Create Project Error:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.updateProject = async (req, res) => {
    try {
        const { year, title, targetQuantity, status, note, items, projectType, directVendorId, budget, justification, targetDate, requestedByName } = req.body;
        const projectId = parseInt(req.params.id, 10);
        const parsedYear = year ? parseInt(year, 10) : undefined;
        const selectedType = projectType;

        const existingProj = await prisma.uniformProject.findUnique({ where: { id: projectId } });
        if (!existingProj) return res.status(404).json({ error: 'Proyek tidak ditemukan' });

        const { text, meta } = parseUniformProjectMetadata(existingProj.note);

        const updatedMeta = {
            ...meta,
            ...(justification !== undefined ? { justification } : {}),
            ...(targetDate !== undefined ? { targetDate } : {}),
            ...(requestedByName !== undefined ? { requestedByName } : {}),
            ...(budget !== undefined ? { budget: parseFloat(budget) } : {}),
            ...(selectedType !== undefined ? { projectType: selectedType } : {})
        };

        const noteTextToSave = note !== undefined ? note : text;
        const serializedNote = serializeUniformProjectMetadata(noteTextToSave, updatedMeta);

        const data = await prisma.$transaction(async (tx) => {
            if (items) {
                const itemMap = new Map();
                items.forEach(i => {
                    const vId = parseInt(i.variantId, 10);
                    const qty = parseInt(i.quantity, 10);
                    if (vId && qty > 0) {
                        itemMap.set(vId, (itemMap.get(vId) || 0) + qty);
                    }
                });
                const projectItemsData = Array.from(itemMap.entries()).map(([variantId, quantity]) => ({ variantId, quantity }));

                await tx.uniformProjectItem.deleteMany({ where: { projectId } });
                if (projectItemsData.length > 0) {
                    await tx.uniformProjectItem.createMany({
                        data: projectItemsData.map(pi => ({ ...pi, projectId }))
                    });
                }
            }

            if (selectedType === 'PENUNJUKAN_LANGSUNG' && directVendorId) {
                const existingSelection = await tx.uniformVendorSelection.findFirst({
                    where: { projectId, vendorId: parseInt(directVendorId, 10) }
                });

                if (!existingSelection) {
                    await tx.uniformVendorSelection.create({
                        data: {
                            projectId,
                            vendorId: parseInt(directVendorId, 10),
                            status: 'DIPILIH',
                            reason: 'Penunjukan Langsung'
                        }
                    });
                }
            }

            const dataToUpdate = {};
            if (parsedYear) dataToUpdate.year = parsedYear;
            if (title) dataToUpdate.title = title;
            if (targetQuantity !== undefined) dataToUpdate.targetQuantity = parseInt(targetQuantity || 0, 10);
            if (status) dataToUpdate.status = status;
            dataToUpdate.note = serializedNote;

            return tx.uniformProject.update({
                where: { id: projectId },
                data: dataToUpdate,
                include: {
                    projectItems: {
                        include: { variant: { include: { item: true } } }
                    }
                }
            });
        });

        res.json({
            ...data,
            ...updatedMeta,
            note: noteTextToSave
        });
    } catch (error) {
        console.error('Update Project Error:', error);
        res.status(500).json({ error: error.message });
    }
};

// --- PERSETUJUAN KEPALA BIDANG SARANA (SERAGAM) ---
exports.approveUniformProject = async (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const { action, notes, signature, adjustedItems } = req.body; // action: 'APPROVE' | 'REJECT'

        const role = req.user?.role || '';
        const position = (req.user?.position || '').toLowerCase();
        const isAuthorized = role === 'SUPER_ADMIN' || 
                             role === 'KABID_SARPRAS' || 
                             role === 'KEPALA_BIDANG' || 
                             position.includes('kepala bidang sarana') || 
                             position.includes('kabid sarpras');

        if (!isAuthorized) {
            return res.status(403).json({ error: 'Akses Ditolak: Hanya Kepala Bidang Sarana atau Super Admin yang berhak menyetujui proyek ini.' });
        }

        const project = await prisma.uniformProject.findUnique({
            where: { id: projectId },
            include: { projectItems: { include: { variant: { include: { item: true } } } } }
        });
        if (!project) return res.status(404).json({ error: 'Proyek tidak ditemukan' });

        const { text, meta } = parseUniformProjectMetadata(project.note);

        const isApprove = action === 'APPROVE';
        const newStatus = isApprove ? 'DISETUJUI' : 'DITOLAK';
        const newApprovalStatus = isApprove ? 'APPROVED' : 'REJECTED';

        const updatedMeta = {
            ...meta,
            approvalStatus: newApprovalStatus,
            approvedById: req.user?.id || null,
            approvedByName: req.user?.name || 'Ravi Kurnia, S.Pd.I',
            approvedAt: new Date().toISOString(),
            approvalNote: notes || '',
            approvalSignature: signature || meta.approvalSignature || null
        };

        // Jika disetujui dan ada penyesuaian/pengurangan jumlah item oleh Kepala Bidang
        let newTargetQty = project.targetQuantity;
        if (isApprove && Array.isArray(adjustedItems) && adjustedItems.length > 0) {
            const itemAdjustments = [];
            newTargetQty = 0;

            for (const pi of (project.projectItems || [])) {
                const adj = adjustedItems.find(a => (a.id && a.id === pi.id) || (a.variantId && a.variantId === pi.variantId) || (a.itemId && a.itemId === pi.variantId));
                let qtyToSet = pi.quantity;
                if (adj && adj.quantity !== undefined) {
                    qtyToSet = Math.max(0, parseInt(adj.quantity, 10) || 0);
                }

                if (qtyToSet !== pi.quantity) {
                    itemAdjustments.push({
                        variantId: pi.variantId,
                        itemName: pi.variant?.item?.name || 'Seragam',
                        sizeName: pi.variant?.sizeName || '',
                        originalQuantity: pi.quantity,
                        approvedQuantity: qtyToSet
                    });
                    await prisma.uniformProjectItem.update({
                        where: { id: pi.id },
                        data: { quantity: qtyToSet }
                    });
                }
                newTargetQty += qtyToSet;
            }

            if (itemAdjustments.length > 0) {
                updatedMeta.itemAdjustments = itemAdjustments;
                updatedMeta.originalTargetQuantity = meta.originalTargetQuantity || project.targetQuantity;
            }
        }

        const updated = await prisma.uniformProject.update({
            where: { id: projectId },
            data: {
                status: newStatus,
                targetQuantity: newTargetQty,
                note: serializeUniformProjectMetadata(text, updatedMeta)
            },
            include: {
                projectItems: { include: { variant: { include: { item: true } } } },
                selections: { include: { vendor: true } }
            }
        });

        res.json({
            message: isApprove ? 'Proyek seragam berhasil disetujui (ACC) oleh Kepala Bidang Sarana' : 'Pengajuan proyek seragam telah ditolak / dikembalikan dengan catatan',
            project: {
                ...updated,
                note: text,
                ...updatedMeta
            }
        });
    } catch (error) {
        console.error('Approve Uniform Project Error:', error);
        res.status(500).json({ error: error.message || 'Gagal memproses persetujuan proyek seragam' });
    }
};

// --- TEMPLATE & IMPORT PROYEK SERAGAM (EXCEL) ---
exports.downloadUniformProjectTemplate = async (req, res) => {
    try {
        const workbook = new ExcelJS.Workbook();
        
        // Sheet 1: Daftar Pesanan Seragam (Hanya daftar barang pesanan sesuai master data)
        const sheet = workbook.addWorksheet('Daftar_Pesanan_Seragam');

        sheet.columns = [
            { header: 'Kategori *', key: 'category', width: 25 },
            { header: 'Jenis Pakaian *', key: 'clothingType', width: 28 },
            { header: 'Unit *', key: 'unit', width: 18 },
            { header: 'Gender *', key: 'gender', width: 18 },
            { header: 'Ukuran (Sesuai Master Data) *', key: 'sizeName', width: 26 },
            { header: 'Jumlah Pesanan *', key: 'quantity', width: 20 }
        ];

        // Style header Sheet 1
        sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        sheet.getRow(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF4338CA' } // Indigo-700
        };
        sheet.getRow(1).height = 28;
        sheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' };

        // Sheet 2: Master Referensi Seragam
        const refSheet = workbook.addWorksheet('Referensi_Master');
        refSheet.columns = [
            { header: 'Kategori', key: 'cat', width: 25 },
            { header: 'Jenis Pakaian', key: 'cloth', width: 25 },
            { header: 'Unit', key: 'unit', width: 16 },
            { header: 'Gender', key: 'gender', width: 16 },
            { header: 'Ukuran', key: 'size', width: 16 },
            { header: 'Pemisah', key: 'sep', width: 4 },
            { header: 'Kombinasi Master Barang Tersedia', key: 'combination', width: 45 }
        ];

        refSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        refSheet.getRow(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF334155' } // Slate-700
        };

        // Ambil data master seragam dari database
        const [categories, clothingTypes, units, sizes, allVariants] = await Promise.all([
            prisma.uniformCategory.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
            prisma.uniformClothingType.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
            prisma.uniformUnit.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
            prisma.uniformSize.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
            prisma.uniformVariant.findMany({
                where: { isActive: true },
                include: {
                    item: {
                        include: {
                            category: true,
                            clothingType: true,
                            unit: true
                        }
                    },
                    size: true
                },
                take: 150
            })
        ]);

        const maxRefRows = Math.max(
            categories.length,
            clothingTypes.length,
            units.length,
            sizes.length,
            2
        );

        const genders = ['IKHWAN', 'AKHWAT'];

        for (let i = 0; i < maxRefRows; i++) {
            const rowData = {
                cat: categories[i]?.name || '',
                cloth: clothingTypes[i]?.name || '',
                unit: units[i]?.name || '',
                gender: genders[i] || '',
                size: sizes[i]?.name || '',
                sep: '',
                combination: ''
            };

            if (allVariants[i]?.item) {
                const itm = allVariants[i].item;
                const catName = itm.category?.name || '';
                const clothName = itm.clothingType?.name || '';
                const unitName = itm.unit?.name || '';
                const gnd = itm.gender || '';
                const sz = allVariants[i].sizeName || '';
                rowData.combination = `${catName} | ${clothName} | ${unitName} | ${gnd} | Uk. ${sz}`;
            }

            refSheet.addRow(rowData);
        }

        const totalSizeRows = Math.max(sizes.length, 1);

        // Data Validation pada Sheet 1
        for (let r = 2; r <= 500; r++) {
            // Col D: Gender Dropdown (IKHWAN, AKHWAT)
            sheet.getCell(`D${r}`).dataValidation = {
                type: 'list',
                allowBlank: true,
                formulae: ['"IKHWAN,AKHWAT"'],
                showErrorMessage: true,
                errorTitle: 'Gender Tidak Valid',
                error: 'Pilih IKHWAN atau AKHWAT.'
            };

            // Col E: Ukuran Dropdown dari Referensi Master
            if (sizes.length > 0) {
                sheet.getCell(`E${r}`).dataValidation = {
                    type: 'list',
                    allowBlank: true,
                    formulae: [`Referensi_Master!$E$2:$E$${totalSizeRows + 1}`],
                    showErrorMessage: true,
                    errorTitle: 'Ukuran Tidak Valid',
                    error: 'Harap pilih ukuran yang sesuai dengan Master Data.'
                };
            }

            // Col F: Jumlah Pesanan > 0
            sheet.getCell(`F${r}`).dataValidation = {
                type: 'whole',
                operator: 'greaterThan',
                allowBlank: true,
                formulae: [0],
                showErrorMessage: true,
                errorTitle: 'Jumlah Pesanan Tidak Valid',
                error: 'Jumlah pesanan harus berupa bilangan bulat lebih dari 0.'
            };
        }

        // Sample Data pada Sheet 1
        if (allVariants.length >= 2 && allVariants[0].item && allVariants[1].item) {
            const v1 = allVariants[0];
            const v2 = allVariants[1];
            sheet.addRow({
                category: v1.item.category?.name || 'Seragam Sekolah',
                clothingType: v1.item.clothingType?.name || 'Kemeja Putih',
                unit: v1.item.unit?.name || 'SMP',
                gender: v1.item.gender || 'IKHWAN',
                sizeName: v1.sizeName || 'M',
                quantity: 50
            });
            sheet.addRow({
                category: v2.item.category?.name || 'Seragam Sekolah',
                clothingType: v2.item.clothingType?.name || 'Kemeja Putih',
                unit: v2.item.unit?.name || 'SMP',
                gender: v2.item.gender || 'IKHWAN',
                sizeName: v2.sizeName || 'L',
                quantity: 50
            });
        } else {
            sheet.addRow({
                category: 'Seragam Nasional',
                clothingType: 'Kemeja Putih Pendek',
                unit: 'SMP',
                gender: 'IKHWAN',
                sizeName: 'M',
                quantity: 50
            });
            sheet.addRow({
                category: 'Seragam Nasional',
                clothingType: 'Kemeja Putih Pendek',
                unit: 'SMP',
                gender: 'IKHWAN',
                sizeName: 'L',
                quantity: 50
            });
        }

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Template_Daftar_Pesanan_Seragam.xlsx"');
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error('Download Uniform Project Template Error:', error);
        res.status(500).json({ error: error.message || 'Gagal mendownload template daftar pesanan seragam' });
    }
};

exports.importUniformProjects = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'File Excel belum dipilih' });
        }

        const workbook = xlsx.read(req.file.buffer, { type: 'buffer', cellDates: true });
        const sheetName = workbook.SheetNames[0];
        const rawData = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });

        if (!rawData || rawData.length === 0) {
            return res.status(400).json({ error: 'File Excel tidak memuat baris pesanan yang dapat dibaca' });
        }

        const allVariants = await prisma.uniformVariant.findMany({
            where: { isActive: true },
            include: { 
                item: {
                    include: {
                        category: true,
                        clothingType: true,
                        unit: true
                    }
                },
                size: true
            }
        });

        const normalize = (str) => (str || '').toString().trim().toLowerCase().replace(/\s+/g, ' ');

        // Buat map pencarian varian berdasarkan kombinasi master data
        // Kunci: [kategori]__[jenis_pakaian]__[unit]__[gender]__[ukuran]
        const makeKey = (cat, cloth, unit, gender, size) => {
            return `${normalize(cat)}__${normalize(cloth)}__${normalize(unit)}__${normalize(gender)}__${normalize(size)}`;
        };

        const variantMap = new Map();
        for (const v of allVariants) {
            if (!v.item) continue;
            const cat = v.item.category?.name || '';
            const cloth = v.item.clothingType?.name || '';
            const unit = v.item.unit?.name || '';
            const gender = v.item.gender || '';
            const size = v.sizeName || v.size?.name || '';

            // Key lengkap: Kategori + Jenis + Unit + Gender + Ukuran
            variantMap.set(makeKey(cat, cloth, unit, gender, size), v);

            // Key tanpa unit jika unit di database null / kosong
            if (!unit) {
                variantMap.set(makeKey(cat, cloth, '', gender, size), v);
            }

            // Key nama barang + ukuran sebagai alternatif
            if (v.item.name && size) {
                variantMap.set(`${normalize(v.item.name)}__${normalize(size)}`, v);
            }

            // SKU langsung
            if (v.sku) {
                variantMap.set(normalize(v.sku), v);
            }
        }

        const parseDate = (val) => {
            if (!val) return null;
            if (val instanceof Date) return val.toISOString();
            if (typeof val === 'number') {
                const d = new Date(Math.round((val - 25569) * 86400 * 1000));
                return !isNaN(d.getTime()) ? d.toISOString() : null;
            }
            const d = new Date(val);
            return !isNaN(d.getTime()) ? d.toISOString() : null;
        };

        const errors = [];
        const parsedItems = [];

        rawData.forEach((row, idx) => {
            const rowNum = idx + 2;

            // Ekstrak Kolom: Kategori, Jenis pakaian, Unit, Gender, Ukuran, Jumlah Pesanan
            const catRaw = (
                row['Kategori *'] || 
                row['Kategori'] || 
                row['kategori'] || 
                row['category'] || ''
            ).toString().trim();

            const clothRaw = (
                row['Jenis Pakaian *'] || 
                row['Jenis Pakaian'] || 
                row['Jenis pakaian'] || 
                row['jenis_pakaian'] || 
                row['clothingType'] || ''
            ).toString().trim();

            const unitRaw = (
                row['Unit *'] || 
                row['Unit'] || 
                row['unit'] || ''
            ).toString().trim();

            let genderRaw = (
                row['Gender *'] || 
                row['Gender'] || 
                row['gender'] || ''
            ).toString().trim().toUpperCase();

            // Normalisasi singkatan gender jika ada
            if (genderRaw === 'L' || genderRaw === 'PUTRA' || genderRaw === 'PRIA') genderRaw = 'IKHWAN';
            if (genderRaw === 'P' || genderRaw === 'PUTRI' || genderRaw === 'WANITA') genderRaw = 'AKHWAT';

            const sizeRaw = (
                row['Ukuran (Sesuai Master Data) *'] || 
                row['Ukuran *'] || 
                row['Ukuran'] || 
                row['ukuran'] || 
                row['size'] || 
                row['sizeName'] || ''
            ).toString().trim();

            const qtyRaw = parseInt(
                row['Jumlah Pesanan *'] || 
                row['Jumlah Pesanan'] || 
                row['jumlah_pesanan'] || 
                row['Jumlah Target *'] || 
                row['Jumlah Target'] || 
                row['Jumlah'] || 
                row['quantity'] || 
                row['qty'], 
                10
            );

            // Kolom alternatif jika format lama (Nama Seragam + Ukuran)
            const legacyItemName = (
                row['Nama Seragam *'] || 
                row['Nama Seragam'] || 
                row['Nama Barang'] || 
                row['itemName'] || ''
            ).toString().trim();

            // Jika baris kosong sama sekali, lewati
            if (!catRaw && !clothRaw && !sizeRaw && !legacyItemName) {
                return;
            }

            if (isNaN(qtyRaw) || qtyRaw <= 0) {
                errors.push(`Baris ${rowNum}: Jumlah Pesanan untuk seragam "${clothRaw || legacyItemName} (${sizeRaw})" tidak valid atau kurang dari 1.`);
                return;
            }

            // Pencarian varian di master data
            let matchedVariant = null;

            if (catRaw && clothRaw && genderRaw && sizeRaw) {
                const searchKeyWithUnit = makeKey(catRaw, clothRaw, unitRaw, genderRaw, sizeRaw);
                const searchKeyNoUnit = makeKey(catRaw, clothRaw, '', genderRaw, sizeRaw);
                matchedVariant = variantMap.get(searchKeyWithUnit) || variantMap.get(searchKeyNoUnit);
            }

            // Fallback dengan nama seragam / SKU
            if (!matchedVariant && legacyItemName) {
                matchedVariant = variantMap.get(`${normalize(legacyItemName)}__${normalize(sizeRaw)}`) || variantMap.get(normalize(legacyItemName));
            }

            if (!matchedVariant) {
                errors.push(`Baris ${rowNum}: Seragam [Kategori: "${catRaw}", Jenis: "${clothRaw}", Unit: "${unitRaw}", Gender: "${genderRaw}", Ukuran: "${sizeRaw}"] tidak cocok dengan Master Data.`);
                return;
            }

            parsedItems.push({
                variantId: matchedVariant.id,
                name: matchedVariant.item?.name || `${clothRaw} ${genderRaw}`,
                sizeName: matchedVariant.sizeName || sizeRaw,
                quantity: qtyRaw
            });
        });

        if (parsedItems.length === 0) {
            return res.status(400).json({ 
                error: 'Tidak ada daftar barang pesanan seragam valid yang dapat diproses.', 
                errors 
            });
        }

        // Gabungkan varian yang sama (sum quantities)
        const aggregatedVariantMap = new Map();
        parsedItems.forEach(it => {
            const current = aggregatedVariantMap.get(it.variantId) || { variantId: it.variantId, quantity: 0, name: it.name, sizeName: it.sizeName };
            current.quantity += it.quantity;
            aggregatedVariantMap.set(it.variantId, current);
        });

        const finalItems = Array.from(aggregatedVariantMap.values());
        const totalQty = finalItems.reduce((sum, it) => sum + it.quantity, 0);

        // Cek apakah import ini untuk Proyek yang sudah ada (projectId) atau Proyek Baru
        const targetProjectId = parseInt(req.body.projectId || req.query.projectId, 10);

        if (targetProjectId) {
            const existingProject = await prisma.uniformProject.findUnique({
                where: { id: targetProjectId },
                include: { projectItems: true }
            });

            if (!existingProject) {
                return res.status(404).json({ error: 'Proyek seragam tujuan tidak ditemukan.' });
            }

            await prisma.$transaction(async (tx) => {
                for (const it of finalItems) {
                    const existingPI = existingProject.projectItems.find(pi => pi.variantId === it.variantId);
                    if (existingPI) {
                        await tx.uniformProjectItem.update({
                            where: { id: existingPI.id },
                            data: { quantity: existingPI.quantity + it.quantity }
                        });
                    } else {
                        await tx.uniformProjectItem.create({
                            data: {
                                projectId: targetProjectId,
                                variantId: it.variantId,
                                quantity: it.quantity
                            }
                        });
                    }
                }

                // Update total targetQuantity pada proyek seragam
                const allCurrentItems = await tx.uniformProjectItem.findMany({
                    where: { projectId: targetProjectId }
                });
                const newTotal = allCurrentItems.reduce((acc, curr) => acc + curr.quantity, 0);
                await tx.uniformProject.update({
                    where: { id: targetProjectId },
                    data: { targetQuantity: newTotal }
                });
            });

            return res.json({
                message: `Berhasil menambahkan ${finalItems.length} varian seragam pesanan ke Proyek "${existingProject.title}".`,
                successCount: 1,
                totalItemsCount: finalItems.length,
                totalQuantity: totalQty,
                errorCount: errors.length,
                errors,
                project: existingProject
            });
        }

        // BUAT PROYEK SERAGAM BARU
        const title = (req.body.title || `Pengadaan Seragam - ${new Date().toLocaleDateString('id-ID')}`).trim();
        const year = parseInt(req.body.year, 10) || new Date().getFullYear();
        const budget = parseFloat(req.body.budget) || 0;
        const requestedByName = (req.body.requestedByName || req.user?.name || 'Staff Divisi Seragam').trim();
        const targetDate = parseDate(req.body.targetDate);
        const justification = (req.body.justification || 'Usulan pengadaan seragam santri / siswa melalui import Excel').trim();
        const directVendorId = parseInt(req.body.directVendorId, 10) || null;

        const meta = {
            approvalStatus: 'PENDING',
            requestedByName,
            justification,
            targetDate,
            budget,
            projectType: 'SELEKSI'
        };

        const serializedNote = serializeUniformProjectMetadata(justification, meta);

        let createdProject;
        await prisma.$transaction(async (tx) => {
            createdProject = await tx.uniformProject.create({
                data: {
                    title,
                    year,
                    targetQuantity: totalQty,
                    status: 'MENUNGGU_PERSETUJUAN',
                    note: serializedNote,
                    projectItems: {
                        create: finalItems.map(it => ({
                            variantId: it.variantId,
                            quantity: it.quantity
                        }))
                    }
                }
            });

            if (directVendorId) {
                await tx.uniformVendorSelection.create({
                    data: {
                        projectId: createdProject.id,
                        vendorId: directVendorId,
                        status: 'DIPILIH',
                        reason: 'Penunjukan Vendor Rekanan (Import Proyek)'
                    }
                });
            }
        });

        res.json({
            message: `Berhasil membuat proyek pengadaan seragam baru "${createdProject.title}" dengan ${finalItems.length} varian ukuran (${totalQty} total pcs). Status: Menunggu Persetujuan Kabid Sarana.`,
            successCount: 1,
            totalItemsCount: finalItems.length,
            totalQuantity: totalQty,
            errorCount: errors.length,
            errors,
            project: createdProject
        });
    } catch (error) {
        console.error('Import Uniform Projects Error:', error);
        res.status(500).json({ error: error.message || 'Gagal memproses import daftar pesanan seragam' });
    }
};

// --- PENERBITAN SURAT PESANAN (PO) SERAGAM KE VENDOR ---
exports.createUniformPurchaseOrder = async (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const { vendorId, vendorName, vendorAddress, vendorPhone, deadline, items, notes } = req.body;

        const project = await prisma.uniformProject.findUnique({
            where: { id: projectId },
            include: {
                projectItems: { include: { variant: { include: { item: true } } } },
                selections: { include: { vendor: true } }
            }
        });
        if (!project) return res.status(404).json({ error: 'Proyek tidak ditemukan' });

        const { text, meta } = parseUniformProjectMetadata(project.note);

        if (project.status === 'MENUNGGU_PERSETUJUAN' || meta.approvalStatus === 'PENDING') {
            return res.status(400).json({ error: 'Surat Pesanan belum dapat diterbitkan karena proyek belum disetujui oleh Kepala Bidang Sarana.' });
        }

        let poNumber = meta.poNumber;
        if (!poNumber) {
            try {
                poNumber = await generateDocumentNumber('Pesanan', 'SURAT_PESANAN');
            } catch (numErr) {
                console.error('Failed to generate document number:', numErr);
                poNumber = `001/PO/SRN/${new Date().getFullYear()}`;
            }
        }

        let resolvedVendorName = vendorName;
        let resolvedVendorAddress = vendorAddress || '';
        let resolvedVendorPhone = vendorPhone || '';

        if (!resolvedVendorName && vendorId) {
            const v = await prisma.uniformVendor.findUnique({ where: { id: parseInt(vendorId, 10) } });
            if (v) {
                resolvedVendorName = v.name;
                resolvedVendorAddress = v.address || '';
                resolvedVendorPhone = v.phone || '';
            }
        }
        if (!resolvedVendorName && project.selections?.length > 0) {
            const chosen = project.selections.find(s => s.status === 'DIPILIH') || project.selections[0];
            resolvedVendorName = chosen.vendor?.name;
            resolvedVendorAddress = chosen.vendor?.address || '';
            resolvedVendorPhone = chosen.vendor?.phone || '';
        }

        // Format items for PO (hanya item dengan kuantitas > 0 yang dipesan)
        const allItems = items && items.length > 0 ? items : project.projectItems;
        const rawItems = (allItems || []).filter(pi => {
            const q = parseInt(pi.quantity || pi.qty || 0, 10);
            return q > 0;
        });
        const poItems = rawItems.map((pi, idx) => ({
            no: idx + 1,
            name: pi.name || pi.variant?.item?.name || 'Seragam',
            spec: pi.spec || (pi.variant?.sizeName ? `Ukuran: ${pi.variant.sizeName} (${pi.variant?.sku || '-'})` : '-'),
            qty: parseInt(pi.quantity || pi.qty || 0, 10),
            unit: pi.unit || 'Stel / Pcs',
            price: parseFloat(pi.price || pi.unitPrice || 0)
        }));

        const grandTotal = poItems.reduce((acc, curr) => acc + (curr.qty * curr.price), 0);

        const contentObj = {
            subCategory: 'SURAT PESANAN',
            items: poItems,
            deadline: deadline || meta.targetDate || '',
            totalAmount: grandTotal,
            priceDetermined: grandTotal > 0,
            note: notes || meta.justification || '',
            projectId: project.id,
            poNumber,
            orderDate: new Date().toISOString()
        };

        let officeDocId = meta.poOfficeDocId;
        try {
            if (officeDocId) {
                await prisma.officeDocument.update({
                    where: { id: officeDocId },
                    data: {
                        subject: `Surat Pesanan (PO) - ${project.title} (${resolvedVendorName || 'Vendor Seragam'})`,
                        number: poNumber,
                        party2Name: resolvedVendorName || 'Vendor Rekanan',
                        party2Address: resolvedVendorAddress,
                        content: JSON.stringify(contentObj)
                    }
                });
            } else {
                const newOfficeDoc = await prisma.officeDocument.create({
                    data: {
                        type: 'SURAT_KELUAR',
                        category: 'Pesanan',
                        subject: `Surat Pesanan (PO) - ${project.title} (${resolvedVendorName || 'Vendor Seragam'})`,
                        number: poNumber,
                        date: new Date(),
                        referenceNumber: `PRJ-SRG-${project.id}`,
                        authorId: req.user?.id || 1,
                        signedById: meta.approvedById || req.user?.id || 1,
                        status: 'SIGNED',
                        signedAt: meta.approvedAt ? new Date(meta.approvedAt) : new Date(),
                        party1Name: meta.approvedByName || 'Ravi Kurnia, S.Pd.I',
                        party1Title: 'Kepala Bidang Sarana',
                        party1Org: 'Bidang Sarana dan Prasarana',
                        party2Name: resolvedVendorName || 'Vendor Rekanan',
                        party2Title: 'Pihak Penjahit / Supplier Seragam',
                        party2Address: resolvedVendorAddress,
                        party2Org: resolvedVendorName || '',
                        content: JSON.stringify(contentObj)
                    }
                });

                if (newOfficeDoc.uuid) {
                    await prisma.officeDocument.update({
                        where: { id: newOfficeDoc.id },
                        data: { qrCodeData: newOfficeDoc.uuid }
                    });
                }
                officeDocId = newOfficeDoc.id;
            }
        } catch (docErr) {
            console.error('Failed to create/update office document for PO seragam:', docErr);
        }

        const updatedMeta = {
            ...meta,
            poNumber,
            poDate: new Date().toISOString(),
            poOfficeDocId: officeDocId,
            poVendorName: resolvedVendorName || 'Vendor Seragam',
            poVendorAddress: resolvedVendorAddress,
            poVendorPhone: resolvedVendorPhone,
            poGrandTotal: grandTotal,
            poDeadline: deadline || meta.targetDate || ''
        };

        const updatedProj = await prisma.uniformProject.update({
            where: { id: projectId },
            data: {
                status: 'BERJALAN',
                note: serializeUniformProjectMetadata(text, updatedMeta)
            }
        });

        res.json({
            message: 'Surat Pesanan (PO) seragam resmi berhasil diterbitkan dan tersinkron ke E-Office',
            poNumber,
            officeDocId,
            project: {
                ...updatedProj,
                note: text,
                ...updatedMeta
            }
        });
    } catch (error) {
        console.error('Create Uniform PO Error:', error);
        res.status(500).json({ error: error.message || 'Gagal menerbitkan Surat Pesanan seragam' });
    }
};

exports.createVendorSelection = async (req, res) => {
    try {
        const { projectId, vendorId, proposedPrice, status, reason } = req.body;
        let proposalFileUrl = null;
        if (req.file) {
            proposalFileUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
        }

        const data = await prisma.uniformVendorSelection.create({
            data: {
                projectId: parseInt(projectId),
                vendorId: parseInt(vendorId),
                proposedPrice: parseFloat(proposedPrice || 0),
                status: status || 'MENUNGGU',
                reason,
                proposalFileUrl
            }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateVendorSelection = async (req, res) => {
    try {
        const { proposedPrice, status, reason } = req.body;

        let updateData = {
            proposedPrice: parseFloat(proposedPrice || 0),
            status,
            reason
        };

        if (req.file) {
            updateData.proposalFileUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
        }

        const data = await prisma.uniformVendorSelection.update({
            where: { id: parseInt(req.params.id) },
            data: updateData
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createVendorMoU = async (req, res) => {
    try {
        const { projectId, vendorId, mouNumber, startDate, endDate, status } = req.body;
        let fileUrl = null;
        if (req.file) {
            fileUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
        }

        const data = await prisma.uniformVendorMoU.create({
            data: {
                projectId: parseInt(projectId),
                vendorId: parseInt(vendorId),
                mouNumber,
                startDate: new Date(startDate),
                endDate: new Date(endDate),
                status: status || 'DRAFT',
                fileUrl
            }
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateVendorMoU = async (req, res) => {
    try {
        const { mouNumber, startDate, endDate, status } = req.body;

        let updateData = {
            mouNumber,
            startDate: new Date(startDate),
            endDate: new Date(endDate),
            status
        };

        if (req.file) {
            updateData.fileUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
        }

        const data = await prisma.uniformVendorMoU.update({
            where: { id: parseInt(req.params.id) },
            data: updateData
        });
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

const updateVendorRating = async (vendorId) => {
    try {
        console.log('[VendorRating] Calculating for vendorId:', vendorId);
        const evaluations = await prisma.uniformVendorEvaluation.findMany({
            where: { vendorId: parseInt(vendorId) }
        });

        let totalOrders = evaluations.length;
        console.log('[VendorRating] Found evaluations:', totalOrders);
        let avgRating = 0;
        let avgOnTime = 0;
        let avgReject = 0;

        if (totalOrders > 0) {
            avgRating = evaluations.reduce((sum, ev) => sum + (parseFloat(ev.rating) || 0), 0) / totalOrders;
            avgOnTime = evaluations.reduce((sum, ev) => sum + (parseFloat(ev.onTimeRate) || 0), 0) / totalOrders;
            avgReject = evaluations.reduce((sum, ev) => sum + (parseFloat(ev.rejectRate) || 0), 0) / totalOrders;
        }

        console.log('[VendorRating] Averages - Rating:', avgRating, 'OnTime:', avgOnTime, 'Reject:', avgReject);

        await prisma.uniformVendor.update({
            where: { id: parseInt(vendorId) },
            data: {
                rating: avgRating || 0,
                onTimeRate: avgOnTime || 0,
                rejectRate: avgReject || 0,
                totalOrders: totalOrders || 0
            }
        });
        console.log('[VendorRating] Successfully updated vendor:', vendorId);
    } catch (err) {
        console.error('[VendorRating] Error:', err.message);
    }
};

exports.syncAllVendorRatings = async (req, res) => {
    try {
        const vendors = await prisma.uniformVendor.findMany();
        for (const v of vendors) {
            await updateVendorRating(v.id);
        }
        res.json({ message: 'Sync complete' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createVendorEvaluation = async (req, res) => {
    try {
        const { projectId, vendorId, rating, onTimeRate, rejectRate, notes } = req.body;
        const data = await prisma.uniformVendorEvaluation.create({
            data: {
                projectId: parseInt(projectId),
                vendorId: parseInt(vendorId),
                rating: parseFloat(rating || 0),
                onTimeRate: parseFloat(onTimeRate || 0),
                rejectRate: parseFloat(rejectRate || 0),
                notes
            }
        });
        await updateVendorRating(vendorId);
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateVendorEvaluation = async (req, res) => {
    try {
        const { rating, onTimeRate, rejectRate, notes } = req.body;
        const data = await prisma.uniformVendorEvaluation.update({
            where: { id: parseInt(req.params.id) },
            data: {
                rating: parseFloat(rating || 0),
                onTimeRate: parseFloat(onTimeRate || 0),
                rejectRate: parseFloat(rejectRate || 0),
                notes
            }
        });
        await updateVendorRating(data.vendorId);
        res.json(data);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.receiveProjectGoods = async (req, res) => {
    try {
        const projectId = parseInt(req.params.id);
        const { warehouseId, items, isFinal, conditionNotes, vendorName, receiverName } = req.body; // items: [{ variantId, quantity, condition, note }]

        if (!warehouseId || !items || items.length === 0) {
            return res.status(400).json({ error: 'Data penerimaan tidak valid. Pastikan gudang dan rincian barang diisi.' });
        }

        const project = await prisma.uniformProject.findUnique({
            where: { id: projectId },
            include: { 
                selections: { include: { vendor: true } }, 
                projectItems: { include: { variant: { include: { item: true } } } } 
            }
        });

        if (!project) return res.status(404).json({ error: 'Proyek tidak ditemukan' });

        const selectedVendor = project.selections.find(s => s.status === 'DIPILIH');
        const vendorId = selectedVendor ? selectedVendor.vendorId : null;
        const resolvedVendor = vendorName || selectedVendor?.vendor?.name || 'Vendor Rekanan Seragam';
        const resolvedReceiver = receiverName || req.user?.name || 'Staff Pengelola Seragam';

        const { text, meta } = parseUniformProjectMetadata(project.note);

        const data = await prisma.$transaction(async (tx) => {
            // Track the updated quantities to check completion later
            const updatedProjectItems = [...project.projectItems];

            // Iterate over received items
            for (const item of items) {
                const qty = parseInt(item.quantity) || 0;

                // Update receivedQuantity in projectItem
                const projectItemIndex = updatedProjectItems.findIndex(pi => pi.variantId === parseInt(item.variantId));
                if (projectItemIndex !== -1) {
                    const pi = updatedProjectItems[projectItemIndex];
                    const newReceived = pi.receivedQuantity + qty;
                    updatedProjectItems[projectItemIndex] = { ...pi, receivedQuantity: newReceived };

                    await tx.uniformProjectItem.update({
                        where: { id: pi.id },
                        data: { receivedQuantity: newReceived }
                    });
                }

                if (qty <= 0) continue;

                // Record transaction
                await tx.uniformStockTransaction.create({
                    data: {
                        code: `TRX/PRJ/${projectId}/${item.variantId}/${Date.now()}`,
                        type: 'IN',
                        variantId: parseInt(item.variantId),
                        warehouseId: parseInt(warehouseId),
                        quantity: qty,
                        referenceType: 'PROJECT',
                        referenceId: projectId,
                        vendorId: vendorId,
                        note: `Penerimaan barang dari Proyek ${project.title} (${item.condition || 'Baik'})`
                    }
                });

                // Upsert stock
                const existingStock = await tx.uniformStock.findFirst({
                    where: { variantId: parseInt(item.variantId), warehouseId: parseInt(warehouseId) }
                });

                if (existingStock) {
                    await tx.uniformStock.update({
                        where: { id: existingStock.id },
                        data: { quantity: existingStock.quantity + qty }
                    });
                } else {
                    await tx.uniformStock.create({
                        data: {
                            variantId: parseInt(item.variantId),
                            warehouseId: parseInt(warehouseId),
                            quantity: qty,
                            minStock: 3
                        }
                    });
                }
            }

            // Check if all items are fully received
            const allCompleted = updatedProjectItems.every(pi => pi.receivedQuantity >= pi.quantity);

            // Update project status based on completion or isFinal flag
            const finalStatus = (isFinal || allCompleted) ? 'SELESAI' : 'BERJALAN';

            // Generate BAST number & sync to OfficeDocument
            let bastNumber = meta.bastNumber;
            let bastDocId = meta.bastOfficeDocId;

            try {
                if (!bastNumber) {
                    bastNumber = await generateDocumentNumber('BAST', 'BAST');
                }

                const bastItems = (items || []).map(it => {
                    const foundPi = project.projectItems.find(p => p.variantId === parseInt(it.variantId));
                    return {
                        name: foundPi?.variant?.item?.name || it.name || 'Seragam',
                        spec: foundPi?.variant?.sizeName ? `Ukuran ${foundPi.variant.sizeName} (${foundPi.variant?.sku || '-'})` : '-',
                        qty: it.quantity,
                        unit: 'Stel / Pcs',
                        condition: it.condition || 'Baik & Sesuai Spesifikasi',
                        note: it.note || ''
                    };
                });

                const contentObj = {
                    location: 'Gudang Seragam Yayasan Dar el-Iman',
                    items: bastItems,
                    projectTitle: project.title,
                    projectId: project.id,
                    conditionSummary: conditionNotes || 'Barang telah diperiksa fisik, jahitan, dan ukuran dalam kondisi baik serta lengkap sesuai Surat Pesanan.',
                    pembukaan: `Pada hari ini, bertempat di Gudang Pengadaan Seragam Yayasan Dar el-Iman, telah dilaksanakan serah terima hasil pengadaan seragam antara pihak penjahit/rekanan dan pengelola sarana.`,
                    penutup: 'Demikian Berita Acara Serah Terima (BAST) ini dibuat dan disahkan oleh para pihak dengan penuh tanggung jawab.'
                };

                if (bastDocId) {
                    await tx.officeDocument.update({
                        where: { id: bastDocId },
                        data: {
                            party1Name: resolvedVendor,
                            party2Name: resolvedReceiver,
                            content: JSON.stringify(contentObj)
                        }
                    });
                } else {
                    const officeDoc = await tx.officeDocument.create({
                        data: {
                            type: 'SURAT_KELUAR',
                            category: 'BAST',
                            subject: `Berita Acara Serah Terima (BAST) - ${project.title} (${resolvedVendor})`,
                            number: bastNumber,
                            date: new Date(),
                            referenceNumber: `BAST-SRG-${project.id}`,
                            authorId: req.user?.id || 1,
                            signedById: meta.approvedById || req.user?.id || 1,
                            status: 'SIGNED',
                            signedAt: new Date(),
                            party1Name: resolvedVendor,
                            party1Title: 'Penyedia / Penjahit Seragam',
                            party2Name: resolvedReceiver,
                            party2Title: 'Staff Pengelola Seragam & Logistik',
                            party2Org: 'Bidang Sarana',
                            content: JSON.stringify(contentObj)
                        }
                    });

                    if (officeDoc.uuid) {
                        await tx.officeDocument.update({
                            where: { id: officeDoc.id },
                            data: { qrCodeData: officeDoc.uuid }
                        });
                    }
                    bastDocId = officeDoc.id;
                }
            } catch (bastErr) {
                console.error('Failed to generate uniform BAST office document:', bastErr);
            }

            const updatedMeta = {
                ...meta,
                bastNumber,
                bastDate: new Date().toISOString(),
                bastOfficeDocId: bastDocId
            };

            const updatedProj = await tx.uniformProject.update({
                where: { id: projectId },
                data: { 
                    status: finalStatus,
                    note: serializeUniformProjectMetadata(text, updatedMeta)
                }
            });

            return {
                project: {
                    ...updatedProj,
                    note: text,
                    ...updatedMeta
                },
                bastNumber,
                bastDocId
            };
        });

        res.json({ 
            message: 'Barang seragam berhasil diterima, stok gudang terupdate, dan BAST resmi berhasil diterbitkan.', 
            data: data.project,
            bastNumber: data.bastNumber,
            bastDocId: data.bastDocId
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: error.message });
    }
};

exports.getFinanceReport = async (req, res) => {
    try {
        const { startDate, endDate } = req.query;
        const salesWhere = { status: { not: 'CANCELLED' } };
        const projectWhere = { status: 'SELESAI' };

        if (startDate || endDate) {
            salesWhere.createdAt = {};
            projectWhere.updatedAt = {};
            if (startDate) {
                const sDate = new Date(startDate);
                salesWhere.createdAt.gte = sDate;
                projectWhere.updatedAt.gte = sDate;
            }
            if (endDate) {
                const eDate = new Date(endDate);
                eDate.setHours(23, 59, 59, 999);
                salesWhere.createdAt.lte = eDate;
                projectWhere.updatedAt.lte = eDate;
            }
        }

        // 1. Total Pendapatan (Revenue)
        // Penjualan yang statusnya bukan CANCELLED
        const sales = await prisma.uniformSale.findMany({
            where: salesWhere,
            include: { items: true }
        });

        let totalRevenue = 0;
        const cashFlow = [];

        sales.forEach(s => {
            if (s.paidAmount > 0) {
                // Dynamically compute active subtotal to ensure cancelled items are not counted in revenue
                let activeSubtotal = s.subtotal;
                if (s.type === 'RETAIL' && s.items) {
                    const validItems = s.items.filter(item => item.status !== 'BATAL');
                    if (validItems.length > 0 || (s.note && s.note.includes('[NAMADADA:'))) {
                        // If it's a retail order with items (or just Nama Dada), we only count the valid items' total price.
                        // This naturally excludes Nama Dada from the financial report.
                        activeSubtotal = validItems.reduce((acc, item) => acc + item.totalPrice, 0);
                    }
                }

                const activeTotalAmount = Math.max(0, activeSubtotal - (s.discount || 0));
                const cappedPaidAmount = Math.min(s.paidAmount, activeTotalAmount);

                if (cappedPaidAmount > 0) {
                    totalRevenue += cappedPaidAmount;
                    cashFlow.push({
                        type: 'IN',
                        date: s.updatedAt,
                        amount: cappedPaidAmount,
                        description: `Pembayaran Pesanan: ${s.code} (${s.customerName || s.studentName || 'Pelanggan'})`,
                        reference: s.code
                    });
                }
            }
        });

        // 2. Total Pengeluaran (Expenses)
        // Proyek yang sudah SELESAI
        const completedProjects = await prisma.uniformProject.findMany({
            where: projectWhere,
            include: { selections: { where: { status: 'DIPILIH' } } }
        });

        let totalExpenses = 0;
        const projectExpenses = [];
        for (const proj of completedProjects) {
            if (proj.selections.length > 0) {
                const cost = proj.selections[0].proposedPrice || 0;
                totalExpenses += cost;
                projectExpenses.push({
                    id: proj.id,
                    title: proj.title,
                    cost: cost,
                    updatedAt: proj.updatedAt
                });
            }
        }

        // 3. Nilai Stok (Asset Value)
        const stocks = await prisma.uniformStock.findMany({
            include: { variant: { include: { item: true } } }
        });

        const totalAssetValue = stocks.reduce((sum, stock) => {
            const price = stock.variant.sellPrice || stock.variant.item.sellPrice || 0;
            return sum + (stock.quantity * price);
        }, 0);

        // 4. Laba / Rugi
        const netProfit = totalRevenue - totalExpenses;

        // Pengeluaran dari Proyek
        projectExpenses.forEach(p => {
            if (p.cost > 0) {
                cashFlow.push({
                    type: 'OUT',
                    date: p.updatedAt,
                    amount: p.cost,
                    description: `Pembayaran Proyek: ${p.title}`,
                    reference: `PRJ-${p.id}`
                });
            }
        });

        // Urutkan berdasarkan tanggal terbaru
        cashFlow.sort((a, b) => new Date(b.date) - new Date(a.date));

        res.json({
            period: {
                startDate: startDate || null,
                endDate: endDate || null
            },
            summary: {
                totalRevenue,
                totalExpenses,
                netProfit,
                totalAssetValue
            },
            cashFlow: cashFlow.slice(0, 50) // Batasi 50 transaksi terbaru
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: error.message });
    }
};
