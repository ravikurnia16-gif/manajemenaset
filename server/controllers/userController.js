const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { getUserCctvAccessMeta } = require('../utils/cctvAccessHelper');
const prisma = new PrismaClient();

function extractDriverInfo(position = '') {
    const raw = String(position || '').trim();
    const lower = raw.toLowerCase();
    const hasSopir = /\bsopir\b/i.test(lower);
    const hasDriver = /\bdriver\b/i.test(lower);
    const isDriver = hasSopir || hasDriver;
    const suffix = hasDriver && !hasSopir ? 'Driver' : 'Sopir';
    const basePosition = raw
        .replace(/\s*\/\s*Sopir/gi, '')
        .replace(/Sopir\s*\/\s*/gi, '')
        .replace(/\s*\/\s*Driver/gi, '')
        .replace(/Driver\s*\/\s*/gi, '')
        .replace(/^Sopir$/gi, '')
        .replace(/^Driver$/gi, '')
        .trim();
    return { isDriver, suffix, basePosition };
}

function resolvePositionWithDriver(incomingPosition, existingPosition = null, explicitIsDriver = undefined) {
    const incoming = extractDriverInfo(incomingPosition);
    const existing = extractDriverInfo(existingPosition);
    let shouldBeDriver;
    if (explicitIsDriver !== undefined) {
        shouldBeDriver = explicitIsDriver === true || explicitIsDriver === 'true' || explicitIsDriver === 1 || explicitIsDriver === '1';
    } else {
        // Pertahankan status driver lama jika pengubah jabatan tidak secara eksplisit menonaktifkannya
        shouldBeDriver = incoming.isDriver || existing.isDriver;
    }
    const suffix = incoming.isDriver ? incoming.suffix : existing.suffix;
    if (!shouldBeDriver) return incoming.basePosition || null;
    return incoming.basePosition ? `${incoming.basePosition} / ${suffix}` : suffix;
}

exports.getAllUsers = async (req, res) => {
    try {
        const users = await prisma.user.findMany({
            select: {
                id: true,
                username: true,
                name: true, // Add name
                email: true,
                nip: true,
                phone: true,
                position: true,
                role: true,
                unitId: true,
                unit: { select: { name: true } },
                createdAt: true
            },
            orderBy: { createdAt: 'desc' }
        });
        res.json(users);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.createUser = async (req, res) => {
    const { username, name, email, password, role, nip, unitId, phone, position, isDriver } = req.body;
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const resolvedPosition = resolvePositionWithDriver(position, null, isDriver);
        const user = await prisma.user.create({
            data: {
                username,
                name,
                email: email || null,
                nip: username, // Sync with username (NIY)
                phone,
                position: resolvedPosition,
                password: hashedPassword,
                role: role || 'USER',
                unitId: unitId ? parseInt(unitId) : null
            }
        });
        res.json({ message: 'User created successfully', user: { id: user.id, username: user.username, role: user.role } });
    } catch (error) {
        if (error.code === 'P2002') {
            return res.status(400).json({ error: 'Username, Email, atau NIY sudah terdaftar' });
        }
        res.status(500).json({ error: error.message });
    }
};


exports.updateUser = async (req, res) => {
    const { id } = req.params;
    const { username, name, email, password, role, nip, unitId, phone, position, isDriver } = req.body;
    try {
        const existingUser = await prisma.user.findUnique({
            where: { id: parseInt(id) },
            select: { id: true, position: true }
        });
        if (!existingUser) {
            return res.status(404).json({ error: 'User tidak ditemukan' });
        }

        const resolvedPosition = position !== undefined
            ? resolvePositionWithDriver(position, existingUser.position, isDriver)
            : (isDriver !== undefined
                ? resolvePositionWithDriver(existingUser.position, existingUser.position, isDriver)
                : existingUser.position);

        const data = {
            username,
            name,
            email: email || null,
            nip: username, // Sync with username (NIY)
            phone,
            position: resolvedPosition,
            role: role || 'USER',
            unitId: unitId ? parseInt(unitId) : null
        };

        if (password) {
            data.password = await bcrypt.hash(password, 10);
        }

        const user = await prisma.user.update({
            where: { id: parseInt(id) },
            data,
            select: {
                id: true,
                username: true,
                name: true,
                email: true,
                nip: true,
                phone: true,
                position: true,
                role: true,
                unitId: true,
                unit: { select: { name: true } }
            }
        });

        // Terbitkan token baru jika akun yang diperbarui adalah pengguna yang sedang login
        let token = null;
        if (req.user && req.user.id === user.id) {
            token = jwt.sign(
                { id: user.id, role: user.role, unitId: user.unitId, position: user.position, name: user.name },
                process.env.JWT_SECRET || 'secret_fallback',
                { expiresIn: '365d' }
            );
        }

        res.json({ message: 'User updated successfully', user, token });
    } catch (error) {
        if (error.code === 'P2002') {
            return res.status(400).json({ error: 'Username, Email, atau NIP sudah terdaftar' });
        }
        res.status(500).json({ error: error.message });
    }
};

exports.deleteUser = async (req, res) => {
    const { id } = req.params;
    try {
        // Prevent deleting self (optional but good)
        if (req.user && req.user.id === parseInt(id)) {
            return res.status(400).json({ error: 'Tidak bisa menghapus akun sendiri' });
        }

        await prisma.user.delete({
            where: { id: parseInt(id) }
        });
        res.json({ message: 'User deleted successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getProfile = async (req, res) => {
    try {
        const userId = req.user.id;
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                username: true,
                name: true,
                email: true,
                phone: true,
                position: true,
                role: true,
                unitId: true,
                unit: { select: { id: true, name: true, code: true } },
                isSanctioned: true,
                sanctionProposedLift: true,
                sanctionLiftReason: true
            }
        });
        if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });

        // Selalu sertakan token segar dengan role dan unit terbaru dari database
        const token = jwt.sign(
            { id: user.id, role: user.role, unitId: user.unitId, position: user.position, name: user.name },
            process.env.JWT_SECRET || 'secret_fallback',
            { expiresIn: '365d' }
        );

        const cctvMeta = await getUserCctvAccessMeta(user, prisma);

        res.json({ ...user, ...cctvMeta, token });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateProfile = async (req, res) => {
    try {
        const userId = req.user.id;
        const { name, email, phone } = req.body;

        const user = await prisma.user.update({
            where: { id: userId },
            data: {
                name,
                email: email || null,
                phone
            },
            select: {
                id: true,
                username: true,
                name: true,
                email: true,
                phone: true,
                position: true,
                role: true,
                unitId: true,
                unit: { select: { id: true, name: true, code: true } }
            }
        });

        const token = jwt.sign(
            { id: user.id, role: user.role, unitId: user.unitId, position: user.position, name: user.name },
            process.env.JWT_SECRET || 'secret_fallback',
            { expiresIn: '365d' }
        );

        res.json({ message: 'Profil berhasil diperbarui', user, token });
    } catch (error) {
        if (error.code === 'P2002') {
            return res.status(400).json({ error: 'Email sudah digunakan pengguna lain' });
        }
        res.status(500).json({ error: error.message });
    }
};

exports.getUnitAdmins = async (req, res) => {
    try {
        const staff = await prisma.user.findMany({
            where: {
                role: 'ADMIN_UNIT'
            },
            select: { 
                id: true, 
                name: true, 
                username: true, 
                position: true,
                phone: true,
                unit: { select: { name: true, address: true } }
            },
            orderBy: { name: 'asc' }
        });
        res.json(staff);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getSarprasStaff = async (req, res) => {
    try {
        const staff = await prisma.user.findMany({
            where: {
                OR: [
                    { position: { contains: 'Manajemen Aset' } },
                    { position: { contains: 'Keuangan dan Administrasi' } },
                    { position: { contains: 'Gudang dan Logistik' } },
                    { position: { contains: 'Kendaraan' } },
                    { position: { contains: 'Teknisi Aset' } }
                ]
            },
            select: { id: true, name: true, username: true, position: true },
            orderBy: { position: 'asc' }
        });
        res.json(staff);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
