const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { sendMessage } = require('../services/whatsappService');
const { sendToSarprasGroup, notifyUsersAndSarprasGroup } = require('../utils/sarprasGroupNotification');
const { createNotification } = require('./notificationController');
const {
    resolveOdometerDigits,
    validateOdometerValue,
    compareOdometerProgression
} = require('../utils/odometerUtils');

const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
require('dayjs/locale/id');
dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.locale('id');

// Helper for WA date formatting
const formatWAWaktu = (date) => {
    if (!date) return '-';
    return dayjs(date).tz('Asia/Jakarta').format('DD MMM YYYY HH.mm');
};

// Helper for formatting absolute media URL
const formatMediaUrl = (url) => {
    if (!url) return '-';
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    return `https://sarpras.dareliman.or.id${url.startsWith('/') ? '' : '/'}${url}`;
};

const isElectricVehicle = (vehicle) =>
    String(vehicle?.fuelType || '').trim().toLowerCase().includes('listrik');

const normalizeFuelCondition = (rawCondition, isElectric) => {
    if (rawCondition === undefined || rawCondition === null || String(rawCondition).trim() === '') {
        return { valid: true, value: null, percent: null };
    }
    const rawStr = String(rawCondition).trim();
    if (!isElectric) {
        return { valid: true, value: rawStr, percent: null };
    }
    const cleaned = rawStr.replace('%', '').trim();
    if (/^\d+$/.test(cleaned)) {
        const pct = parseInt(cleaned, 10);
        if (pct < 0 || pct > 100) {
            return { valid: false, error: 'Persentase Kondisi Daya Kendaraan harus antara 0% s.d. 100%.' };
        }
        return { valid: true, value: `${pct}%`, percent: pct };
    }
    const upper = rawStr.toUpperCase();
    if (['LOW', 'MEDIUM', 'HIGH'].includes(upper)) {
        const fallbackPct = upper === 'LOW' ? 20 : upper === 'MEDIUM' ? 40 : 80;
        return { valid: true, value: upper, percent: fallbackPct };
    }
    return { valid: false, error: 'Format persentase Kondisi Daya Kendaraan tidak valid.' };
};

// Helper for Overlap Detection
const findOverlappingBooking = async (vehicleId, start, end, excludeId = null) => {
    return await prisma.vehicleBooking.findFirst({
        where: {
            vehicleId: parseInt(vehicleId),
            id: excludeId ? { not: parseInt(excludeId) } : undefined,
            status: { in: ['APPROVED', 'BERLANGSUNG'] },
            OR: [
                // Standard overlapping logic: (Start1 < End2) AND (Start2 < End1)
                {
                    startDate: { lt: end },
                    endDate: { gt: start }
                }
            ]
        },
        include: { user: { select: { name: true } } }
    });
};

// 1. Request Booking
exports.requestBooking = async (req, res) => {
    try {
        const { vehicleId, startDate, endDate, destination, purpose, passengerCount, driverId, isRented, rentalPrice, renterPhone, startKm } = req.body;
        const userId = req.user.id;

        // Fetch User to check phone
        const currentUser = await prisma.user.findUnique({ where: { id: userId } });
        if (renterPhone && (!currentUser.phone || currentUser.phone.trim() === '')) {
            await prisma.user.update({
                where: { id: userId },
                data: { phone: renterPhone }
            });
        }

        if (currentUser.isSanctioned) {
            return res.status(403).json({ error: 'Akun Anda sedang disanksi dan tidak dapat melakukan peminjaman. Silakan ajukan pencabutan sanksi pada menu Pelanggaran User.' });
        }

        const vehicle = await prisma.vehicle.findUnique({
            where: { id: parseInt(vehicleId) },
            include: { pics: true }
        });

        if (!vehicle) return res.status(404).json({ error: 'Kendaraan tidak ditemukan' });

        const start = new Date(startDate);
        const end = new Date(endDate);
        const now = new Date();

        // 1. Check for strict overlaps with APPROVED or BERLANGSUNG bookings
        const conflict = await findOverlappingBooking(vehicleId, start, end);
        if (conflict) {
            return res.status(400).json({
                error: `Jadwal bentrok! Kendaraan sudah dipesan oleh ${conflict.user.name} pada: ${formatWAWaktu(conflict.startDate)} - ${formatWAWaktu(conflict.endDate)}.`
            });
        }

        // 2. Fallback check for any active trip in progress (status BERLANGSUNG)
        const activeTrip = await prisma.vehicleBooking.findFirst({
            where: {
                vehicleId: parseInt(vehicleId),
                status: 'BERLANGSUNG'
            }
        });

        if (activeTrip && activeTrip.id !== conflict?.id) {
            return res.status(400).json({ error: 'Kendaraan sedang digunakan dalam perjalanan. Silakan pilih armada lain atau tunggu hingga selesai.' });
        }

        if (!destination) {
            return res.status(400).json({ error: 'Tujuan wajib diisi.' });
        }

        if (start < now && !vehicle.type?.toLowerCase().includes('motor')) {
            // For general vehicles, we don't allow past starts
            // For motors, we might allow it if they start immediately
            return res.status(400).json({ error: 'Waktu mulai peminjaman tidak boleh di masa lampau.' });
        }

        if (end <= start) {
            return res.status(400).json({ error: 'Waktu selesai harus setelah waktu mulai.' });
        }

        const isPIC = vehicle.pics.some(p => p.id === userId);
        const currentUserPosition = (currentUser?.position || '').toLowerCase();
        const isKabidSarpras = currentUser.role === 'KABID_SARPRAS' || currentUserPosition.includes('kepala bidang sarana') || currentUserPosition.includes('kabid sarpras');

        // Special Roles: Yayasan Leadership (Auto-Approval)
        const yayasanPositions = ['Ketua Yayasan', 'Bendahara Yayasan', 'Sekretaris Yayasan'];
        const isYayasan = yayasanPositions.includes(currentUser.position);

        // Logic for Motorcycle Auto-Approval and Optional immediate Start
        let initialStatus = (isPIC || isYayasan || isKabidSarpras) ? 'APPROVED' : 'PENDING';
        let tripStartTime = null;
        let finalStartKm = null;

        const isMotor = vehicle.type?.toLowerCase().includes('motor');
        if (isMotor) {
            if (startKm) {
                const motorDigits = resolveOdometerDigits(vehicle);
                const startCheck = validateOdometerValue(startKm, motorDigits, 'KM Awal');
                if (!startCheck.valid) return res.status(400).json({ error: startCheck.error });
                const inputKm = startCheck.value;
                const currentOdometer = vehicle.odometer || 0;
                const motorProgression = compareOdometerProgression(currentOdometer, inputKm, motorDigits);
                if (!motorProgression.valid) {
                    return res.status(400).json({ error: `KM Awal (${inputKm}) tidak boleh lebih kecil dari odometer (${currentOdometer}).` });
                }

                // Discrepancy Notification for Motorcycle Auto-Start (> 1 km)
                const diff = motorProgression.discrepancy;
                if (diff > 1) {
                    const discMsg = `⚠️ *PERINGATAN DISKREPANSI ODOMETER (MOTOR)*\n\n` +
                        `Terdapat selisih kilometer saat peminjaman motor dimulai:\n` +
                        `Armada: *${vehicle.name} (${vehicle.plateNumber})*\n` +
                        `Pengguna: ${currentUser.name}\n` +
                        `KM Terakhir Sistem: ${currentOdometer}\n` +
                        `KM Awal Input: ${inputKm}\n` +
                        `Selisih: *${diff} KM*\n\n` +
                        `_Mohon tindak lanjuti jika terdapat indikasi penggunaan motor di luar sistem._`;

                    const recipients = await prisma.user.findMany({
                        where: {
                            OR: [
                                { position: { contains: 'Kepala Bidang Sarana' } },
                                { position: { contains: 'Staff Kendaraan' } }
                            ],
                            AND: [{ phone: { not: null } }, { NOT: { phone: '' } }, { NOT: { phone: '08' } }]
                        }
                    });

                    const recipientIds = new Set(recipients.map(r => r.id));
                    const picRecipients = (vehicle.pics || []).filter(p => !recipientIds.has(p.id) && p.phone);
                    const allRecipients = [...recipients, ...picRecipients];

                    for (const person of allRecipients) {
                        try {
                            if (person.phone) await sendMessage(person.phone, discMsg);
                            await createNotification(
                                person.id,
                                'Peringatan Diskrepansi Odometer',
                                `Selisih ${diff} KM pada motor ${vehicle.name} (${vehicle.plateNumber}) oleh ${currentUser.name}.`,
                                'WARNING',
                                '/kendaraan/laporan'
                            );
                        } catch (err) {
                            console.error(`Failed to notify ${person.name || 'PIC'}:`, err.message);
                        }
                    }
                    await sendToSarprasGroup(discMsg);
                }

                initialStatus = 'BERLANGSUNG';
                tripStartTime = new Date();
                finalStartKm = inputKm;
            } else {
                initialStatus = 'APPROVED';
            }
        }

        // Driver Validation according to vehicle type
        const vType = (vehicle.type || '').toLowerCase();
        const isRental = isRented === true || isRented === 'true';
        let assignedDriverId = driverId ? parseInt(driverId) : null;

        if (vType.includes('motor')) {
            // Untuk jenis motor, otomatis bawa sendiri (userId)
            assignedDriverId = userId;
        } else if (!isRental && (vType.includes('mobil') || (!vType.includes('bus') && !vType.includes('motor')))) {
            // Untuk jenis mobil peminjaman operasional (bukan sewa)
            if (!assignedDriverId) {
                return res.status(400).json({ error: 'Peminjaman kendaraan jenis Mobil wajib memilih driver resmi yang terdaftar.' });
            }
            const validDriver = await prisma.user.findFirst({
                where: {
                    id: assignedDriverId,
                    OR: [
                        { position: { contains: 'Sopir' } },
                        { position: { contains: 'Driver' } }
                    ]
                }
            });
            if (!validDriver) {
                return res.status(400).json({ error: 'Driver yang dipilih bukan merupakan driver resmi yang terdaftar dalam sistem.' });
            }
        } else if (vType.includes('bus')) {
            // Untuk jenis bus, wajib memilih driver yang memiliki kualifikasi/wewenang bus
            if (!assignedDriverId) {
                return res.status(400).json({ error: 'Peminjaman kendaraan jenis Bus wajib memilih driver resmi.' });
            }
            const validDriver = await prisma.user.findFirst({
                where: {
                    id: assignedDriverId,
                    OR: [
                        { position: { contains: 'Sopir' } },
                        { position: { contains: 'Driver' } }
                    ]
                }
            });
            if (!validDriver) {
                return res.status(400).json({ error: 'Driver yang dipilih bukan merupakan driver resmi yang terdaftar dalam sistem.' });
            }
            if (!validDriver.canDriveBus) {
                return res.status(400).json({ error: 'Driver yang dipilih hanya berwenang membawa Mobil dan belum memiliki wewenang mengemudikan Bus.' });
            }
        }

        const booking = await prisma.vehicleBooking.create({
            data: {
                vehicleId: parseInt(vehicleId),
                userId,
                destination,
                purpose,
                startDate: new Date(startDate),
                endDate: new Date(endDate),
                passengerCount: parseInt(passengerCount) || 0,
                driverId: assignedDriverId,
                status: initialStatus,
                startKm: finalStartKm,
                tripStartTime,
                isRented: isRental,
                rentalPrice: rentalPrice ? parseFloat(rentalPrice) : null
            },
            include: {
                user: { select: { name: true, phone: true, position: true } },
                vehicle: { select: { id: true, name: true, plateNumber: true, type: true, pics: true } },
                driver: { select: { name: true, phone: true } }
            }
        });

        // isRental sudah dideklarasikan di atas (validasi driver) dan nilainya sama dengan booking.isRented
        const termHeader = isRental ? 'SEWA' : 'PINJAM';
        const termAction = isRental ? 'penyewaan' : 'peminjaman';
        const termTitle = isRental ? 'Sewa' : 'Pinjam';

        // Notify ALL PICs via WhatsApp
        if (vehicle.pics && vehicle.pics.length > 0) {
            const startStr = formatWAWaktu(startDate);
            const endStr = formatWAWaktu(endDate);
            const driverName = booking.driver?.name || (booking.driverId ? 'Driver Terpilih' : 'Tanpa Driver / Lepas Kunci');

            let msgHeader = `🚗 *PERMINTAAN ${termHeader} KENDARAAN*`;
            if (isMotor) {
                msgHeader = `🏍️ *PENGGUNAAN MOTOR (AUTO-APPROVED)*`;
            } else if (isYayasan) {
                msgHeader = `👑 *PEMBERITAHUAN PENGGUNAAN KENDARAAN (PIMPINAN)*`;
            } else if (isPIC) {
                msgHeader = `🚗 *LAPORAN PENGGUNAAN KENDARAAN (PIC)*`;
            }

            let statusText = `Mohon tinjau di sistem untuk persetujuan.`;
            if (initialStatus === 'APPROVED') statusText = `*Status*: Otomatis Disetujui (${isMotor ? 'Sistem' : (isYayasan ? 'Yayasan' : 'PIC')})`;
            if (initialStatus === 'BERLANGSUNG') statusText = `*Status*: BERLANGSUNG (Perjalanan sudah dimulai)`;

            let msg = `${msgHeader}\n\n` +
                `Pemohon: ${booking.user.name} (${booking.user.phone || '-'})\n` +
                `Armada: ${vehicle.name} (${vehicle.plateNumber})\n` +
                `Driver: ${driverName}\n` +
                `Jadwal: ${startStr} - ${endStr}\n` +
                `Tujuan: ${destination}\n` +
                `Keperluan: ${purpose}\n\n` +
                statusText;

            if (initialStatus === 'PENDING') {
                const domainUrl = process.env.VITE_API_URL ? process.env.VITE_API_URL.replace('/api', '') : 'https://sarpras.dareliman.or.id';
                const routeStr = isRental ? 'sewa' : 'peminjaman';
                msg += `\n\n🔗 *Tinjau & Setujui di sini:*\n${domainUrl}/kendaraan/${routeStr}`;
            }

            for (const pic of vehicle.pics) {
                if (pic.phone) {
                    await sendMessage(pic.phone, msg);
                }
                // Add System Notification for PICs
                await createNotification(
                    pic.id,
                    (isMotor || isYayasan) ? 'Penggunaan Kendaraan' : `Permintaan ${termTitle} Kendaraan`,
                    (isMotor || isYayasan)
                        ? `${booking.user.name} menggunakan ${vehicle.name}.`
                        : `${booking.user.name} mengajukan ${termAction} ${vehicle.name}.`,
                    (isMotor || isYayasan) ? 'URGENT' : 'INFO',
                    isRental ? '/kendaraan/sewa' : '/kendaraan/peminjaman'
                );
            }
        }

        // Notify WA Rule Engine
        const { triggerWaNotification } = require('../services/whatsappService');
        await triggerWaNotification('NEW_VEHICLE_BOOKING', {
            NAMA_PEMINJAM: booking.user.name,
            KENDARAAN: vehicle.name,
            PLAT: vehicle.plateNumber,
            TUJUAN: destination,
            KEPERLUAN: purpose,
            START: formatWAWaktu(startDate),
            END: formatWAWaktu(endDate)
        });

        // Special Notification to Head of Sarpras + Sarpras Group for Yayasan usage
        if (isYayasan) {
            const headSarpras = await prisma.user.findFirst({
                where: { position: 'Kepala Bidang Sarana' }
            });

            const startStr = formatWAWaktu(startDate);
            const endStr = formatWAWaktu(endDate);
            const msgHead = `📢 *INFO PRIORITAS PIMPINAN YAYASAN*\n\n` +
                `Ustadz *${booking.user.name}* (${booking.user.phone || '-'}) akan menggunakan kendaraan:\n\n` +
                `Armada: ${vehicle.name} (${vehicle.plateNumber})\n` +
                `Jadwal: ${startStr} - ${endStr}\n` +
                `Tujuan: ${destination}\n\n` +
                `*Status*: Sistem telah memberikan Persetujuan Otomatis.`;

            await notifyUsersAndSarprasGroup(headSarpras?.phone ? [headSarpras] : [], msgHead);

            if (headSarpras) {
                await createNotification(
                    headSarpras.id,
                    'Prioritas Pimpinan Yayasan',
                    `${booking.user.name} menggunakan ${vehicle.name}.`,
                    'URGENT',
                    '/kendaraan/peminjaman'
                );
            }
        }

        // If Auto-Approved or Started, notify the requester too
        if ((initialStatus === 'APPROVED' || initialStatus === 'BERLANGSUNG') && booking.user.phone) {
            let msg = `📢 *KONFIRMASI ${isRental ? 'PENYEWAAN' : 'PEMINJAMAN'}*\n\n` +
                `Permintaan Anda untuk kendaraan *${vehicle.name}* telah *DISETUJUI OTOMATIS*\n\n`;

            if (initialStatus === 'BERLANGSUNG') {
                msg += `✅ Perjalanan Anda telah dimulai dengan KM Awal: ${finalStartKm}.\n\nJangan lupa selesaikan (End Trip) saat kembali.`;
            } else {
                msg += (isMotor ? `Silakan mulai perjalanan saat Anda berangkat.` : (isYayasan ? `Sistem mendeteksi posisi Anda sebagai ${booking.user.position}.` : `Sistem mendeteksi Anda sebagai PIC armada ini.`));
            }

            msg += `\n\nSelamat bertugas!`;
            await sendMessage(booking.user.phone, msg);
        }

        // Notify Driver if Auto-Approved/Started and driver is different from requester
        if ((initialStatus === 'APPROVED' || initialStatus === 'BERLANGSUNG') && booking.driverId && booking.driverId !== booking.userId && booking.driver?.phone) {
            const startStr = formatWAWaktu(startDate);
            const endStr = formatWAWaktu(endDate);
            const driverMsg = `📢 *TUGAS PERJALANAN (DISETUJUI OTOMATIS)*\n\n` +
                `Halo *${booking.driver.name}*, Anda telah ditunjuk sebagai pengemudi untuk perjalanan berikut:\n` +
                `Pemohon: ${booking.user.name}\n` +
                `Armada: ${vehicle.name} (${vehicle.plateNumber})\n` +
                `Waktu: ${startStr} - ${endStr}\n` +
                `Tujuan: ${destination}\n\n` +
                `*Pesan ini berlaku sebagai bukti sah untuk pengambilan kunci armada kepada PIC/Admin Sarpras.*\nSelamat bertugas dan hati-hati di jalan!`;
            
            await sendMessage(booking.driver.phone, driverMsg);

            await createNotification(
                booking.driverId,
                'Tugas Perjalanan Baru',
                `Anda ditugaskan sebagai pengemudi untuk perjalanan ${booking.user.name} menggunakan ${vehicle.name}.`,
                'INFO',
                isRental ? '/kendaraan/sewa' : '/kendaraan/peminjaman'
            );
        }

        if (req.io) req.io.emit('booking_update');
        res.status(201).json(booking);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// 2. Review Booking (Approve/Reject)
exports.reviewBooking = async (req, res) => {
    try {
        const { id } = req.params;
        const { status, adminNote } = req.body; // status: APPROVED or REJECTED

        const booking = await prisma.vehicleBooking.findUnique({
            where: { id: parseInt(id) },
            include: {
                vehicle: { include: { pics: true } },
                user: true,
                driver: true
            }
        });

        if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan' });

        const admin = await prisma.user.findUnique({ where: { id: req.user.id } });
        const adminName = admin?.name || req.user.username || 'Admin';

        const isSuperAdmin = ['SUPER_ADMIN', 'BIDANG_IT'].includes(req.user.role);
        const isPIC = booking.vehicle.pics.some(p => p.id === req.user.id);
        const adminPosition = (admin?.position || '').toLowerCase();
        const isKabidSarpras = req.user.role === 'KABID_SARPRAS' || adminPosition.includes('kepala bidang sarana') || adminPosition.includes('kabid sarpras');
        const isAdminAset = req.user.role === 'ADMIN_ASET';

        if (!isSuperAdmin && !isPIC && !isKabidSarpras && !isAdminAset) {
            return res.status(403).json({ error: 'Akses ditolak. Anda bukan PIC resmi kendaraan ini.' });
        }

        // Check for overlaps before approving
        if (status === 'APPROVED') {
            const conflict = await findOverlappingBooking(booking.vehicleId, booking.startDate, booking.endDate, id);
            if (conflict) {
                return res.status(400).json({
                    error: `Gagal menyetujui! Sudah ada jadwal yang disetujui untuk ${conflict.user.name} pada jam tersebut.`
                });
            }
        }

        const updated = await prisma.vehicleBooking.update({
            where: { id: parseInt(id) },
            data: {
                status,
                adminNote
            }
        });

        // Notify User
        const isRental = booking.isRented;
        const termHeader = isRental ? 'PENYEWAAN' : 'PEMINJAMAN';
        const termAction = isRental ? 'Penyewaan' : 'Peminjaman';
        const termSmall = isRental ? 'sewa' : 'peminjaman';

        if (booking.user.phone) {
            let msg = '';
            if (status === 'APPROVED') {
                const startStr = formatWAWaktu(booking.startDate);
                const endStr = formatWAWaktu(booking.endDate);

                msg = `✅ *REQUEST ${termHeader} DISETUJUI*\n\n` +
                    `Armada: ${booking.vehicle.name} (${booking.vehicle.plateNumber})\n` +
                    `Waktu: ${startStr} - ${endStr}\n` +
                    `Tujuan: ${booking.destination}\n` +
                    `Disetujui oleh: ${adminName}\n\n` +
                    `Silakan mulai perjalanan melalui aplikasi SARPRAS saat akan memulai Perjalanan:\n` +
                    `🔗 ${process.env.VITE_API_URL ? process.env.VITE_API_URL.replace('/api', '') : 'https://sarpras.dareliman.or.id'}/kendaraan/${termSmall}`;

                if (adminNote) msg += `\n\nCatatan: ${adminNote}`;
            } else {
                msg = `📢 *UPDATE STATUS ${termHeader}*\n\n` +
                    `Permintaan Anda untuk kendaraan *${booking.vehicle.name}* telah *DITOLAK ❌*.\n` +
                    (adminNote ? `Catatan: ${adminNote}` : '');
            }
            await sendMessage(booking.user.phone, msg);
        }

        // Notify Driver if status is APPROVED and driver is different from user
        if (status === 'APPROVED' && booking.driverId && booking.driverId !== booking.userId && booking.driver?.phone) {
            const startStr = formatWAWaktu(booking.startDate);
            const endStr = formatWAWaktu(booking.endDate);
            const driverMsg = `📢 *TUGAS PERJALANAN (DISETUJUI)*\n\n` +
                `Halo *${booking.driver.name}*, Anda telah ditunjuk sebagai pengemudi untuk perjalanan berikut:\n` +
                `Pemohon: ${booking.user.name}\n` +
                `Armada: ${booking.vehicle.name} (${booking.vehicle.plateNumber})\n` +
                `Waktu: ${startStr} - ${endStr}\n` +
                `Tujuan: ${booking.destination}\n\n` +
                `*Pesan ini berlaku sebagai bukti sah untuk pengambilan kunci armada kepada PIC/Admin Sarpras.*\nSelamat bertugas dan hati-hati di jalan!`;
            
            await sendMessage(booking.driver.phone, driverMsg);

            await createNotification(
                booking.driverId,
                'Tugas Perjalanan Baru',
                `Anda ditugaskan sebagai pengemudi untuk perjalanan ${booking.user.name} menggunakan ${booking.vehicle.name}.`,
                'INFO',
                isRental ? '/kendaraan/sewa' : '/kendaraan/peminjaman'
            );
        }

        // Add System Notification for User
        await createNotification(
            booking.userId,
            `${termAction} ${status === 'APPROVED' ? 'Disetujui' : 'Ditolak'}`,
            `Permintaan ${termSmall} kendaraan ${booking.vehicle.name} Anda telah ${status === 'APPROVED' ? 'disetujui' : 'ditolak'}.`,
            status === 'APPROVED' ? 'SUCCESS' : 'WARNING',
            isRental ? '/kendaraan/sewa' : '/kendaraan/peminjaman'
        );

        // Notify WA Rule Engine
        const { triggerWaNotification } = require('../services/whatsappService');
        await triggerWaNotification('VEHICLE_BOOKING_STATUS_CHANGED', {
            NAMA_PEMINJAM: booking.user.name,
            KENDARAAN: booking.vehicle.name,
            STATUS: status === 'APPROVED' ? 'Disetujui' : 'Ditolak',
            CATATAN: adminNote || '-'
        });

        res.json(updated);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// 3. Start Trip
exports.startTrip = async (req, res) => {
    try {
        const { id } = req.params;
        const { startKm, preTripChecklist, preTripNotes } = req.body;
        const startPhotoUrl = req.fileUrl || null;

        const booking = await prisma.vehicleBooking.findUnique({
            where: { id: parseInt(id) },
            include: { vehicle: true, user: true }
        });

        if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan' });
        if (booking.userId !== req.user.id && booking.driverId !== req.user.id) return res.status(403).json({ error: 'Akses ditolak' });

        const isElectric = isElectricVehicle(booking.vehicle);
        const effectiveFuelRefill = isElectric ? false : isFuelRefill;
        const fuelCondCheck = normalizeFuelCondition(fuelCondition, isElectric);
        if (!fuelCondCheck.valid) {
            return res.status(400).json({ error: fuelCondCheck.error });
        }
        const normalizedFuelCondition = fuelCondCheck.value;

        const currentOdometer = booking.vehicle.odometer || 0;
        const odoDigits = resolveOdometerDigits(booking.vehicle);
        const inputKmCheck = validateOdometerValue(startKm, odoDigits, 'Kilometer awal');

        if (!inputKmCheck.valid) {
            return res.status(400).json({ error: inputKmCheck.error });
        }
        const inputKm = inputKmCheck.value;

        const progression = compareOdometerProgression(currentOdometer, inputKm, odoDigits);
        // 1. Strict Validation: Cannot be lower than current odometer unless within rollover zone (e.g. 99999 -> 1)
        if (!progression.valid) {
            return res.status(400).json({
                error: `KM Awal (${inputKm}) tidak boleh lebih kecil dari odometer kendaraan saat ini (${currentOdometer}).`
            });
        }

        // 2. Discrepancy Validation & Mandatory Photo Check (> 1 km)
        const diff = progression.discrepancy;
        if (diff > 1) {
            // Check if photo was uploaded for discrepancy
            if (!startPhotoUrl) {
                return res.status(400).json({
                    error: `Terdeteksi selisih Odometer sebesar ${diff} KM dari posisi terakhir (${currentOdometer} KM). Anda WAJIB mengambil/mengunggah foto Odometer awal sebagai bukti sebelum memulai perjalanan.`
                });
            }

            const discMsg = `⚠️ *PERINGATAN DISKREPANSI ODOMETER*\n\n` +
                `Terdapat selisih kilometer saat mulai perjalanan:\n` +
                `Armada: *${booking.vehicle.name} (${booking.vehicle.plateNumber})*\n` +
                `Pengguna: ${booking.user.name}\n` +
                `KM Terakhir Sistem: ${currentOdometer}\n` +
                `KM Awal Input: ${inputKm}\n` +
                `Selisih: *${diff} KM*\n` +
                `Foto Odometer Awal: ${formatMediaUrl(startPhotoUrl)}\n\n` +
                `_Mohon tindak lanjuti jika terdapat indikasi penggunaan armada di luar sistem._`;

            // A. Notify Kepala Bidang Sarpras & Staff Kendaraan & Vehicle PICs
            const recipients = await prisma.user.findMany({
                where: {
                    OR: [
                        { position: { contains: 'Kepala Bidang Sarana' } },
                        { position: { contains: 'Staff Kendaraan' } }
                    ],
                    AND: [
                        { phone: { not: null } },
                        { NOT: { phone: '' } },
                        { NOT: { phone: '08' } }
                    ]
                }
            });

            // Also include Vehicle PICs that are not already in recipients
            const vehicleWithPics = await prisma.vehicle.findUnique({
                where: { id: booking.vehicleId },
                include: { pics: true }
            });
            const recipientIds = new Set(recipients.map(r => r.id));
            const picRecipients = (vehicleWithPics?.pics || []).filter(p => !recipientIds.has(p.id) && p.phone);
            const allRecipients = [...recipients, ...picRecipients];

            for (const person of allRecipients) {
                try {
                    if (person.phone) await sendMessage(person.phone, discMsg);
                    await createNotification(
                        person.id,
                        'Peringatan Diskrepansi Odometer',
                        `Selisih ${diff} KM pada ${booking.vehicle.name} (${booking.vehicle.plateNumber}) oleh ${booking.user.name}. Foto bukti telah dilampirkan.`,
                        'WARNING',
                        '/kendaraan/laporan'
                    );
                } catch (err) {
                    console.error(`Failed to notify ${person.position || 'PIC'}:`, err.message);
                }
            }
            await sendToSarprasGroup(discMsg);
        }

        // Parse Pre-Trip Checklist
        let parsedPreTripChecklist = null;
        if (preTripChecklist) {
            try {
                parsedPreTripChecklist = typeof preTripChecklist === 'string' ? JSON.parse(preTripChecklist) : preTripChecklist;
            } catch (e) {
                parsedPreTripChecklist = preTripChecklist;
            }
        }

        const updated = await prisma.vehicleBooking.update({
            where: { id: parseInt(id) },
            data: {
                startKm: inputKm,
                startPhoto: startPhotoUrl,
                preTripChecklist: parsedPreTripChecklist,
                preTripNotes: preTripNotes || null,
                tripStartTime: new Date(),
                status: 'BERLANGSUNG'
            }
        });

        res.json(updated);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// 4. End Trip
exports.endTrip = async (req, res) => {
    try {
        const { id } = req.params;
        const { endKm, tripNotes, fuelRefill, fuelPrice, fuelLiters, fuelCondition, notifyLowFuelPicId, returnLocation, hasIncident, incidentNotes } = req.body;
        const photoUrl = req.fileUrl || null;
        const isIncident = hasIncident === true || hasIncident === 'true';
        const isFuelRefill = fuelRefill === true || fuelRefill === 'true';

        const booking = await prisma.vehicleBooking.findUnique({
            where: { id: parseInt(id) },
            include: { vehicle: true, user: true }
        });

        if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan' });
        if (booking.userId !== req.user.id && booking.driverId !== req.user.id) return res.status(403).json({ error: 'Akses ditolak' });

        const isElectric = isElectricVehicle(booking.vehicle);
        const effectiveFuelRefill = isElectric ? false : isFuelRefill;
        const fuelCondCheck = normalizeFuelCondition(fuelCondition, isElectric);
        if (!fuelCondCheck.valid) {
            return res.status(400).json({ error: fuelCondCheck.error });
        }
        const normalizedFuelCondition = fuelCondCheck.value;

        const startKmValue = booking.startKm || 0;
        const odoDigits = resolveOdometerDigits(booking.vehicle);
        const endKmCheck = validateOdometerValue(endKm, odoDigits, 'KM Akhir');

        if (!endKmCheck.valid) {
            return res.status(400).json({ error: endKmCheck.error });
        }
        const endKmValue = endKmCheck.value;

        const endProgression = compareOdometerProgression(startKmValue, endKmValue, odoDigits);
        if (!endProgression.valid) {
            return res.status(400).json({
                error: `KM Akhir (${endKmValue}) tidak boleh lebih kecil dari KM Awal (${startKmValue}).`
            });
        }

        // Incident Validation: If incident reported, photo is mandatory!
        if (isIncident && !photoUrl) {
            return res.status(400).json({
                error: 'Wajib mengunggah foto bukti kejadian/kerusakan bila Anda melaporkan adanya insiden saat perjalanan.'
            });
        }

        if (isIncident) {
            // Ambil penerima khusus posisi Kepala Bidang Sarana dan Staff Kendaraan
            const staffRecipients = await prisma.user.findMany({
                where: {
                    OR: [
                        { position: { contains: 'Kepala Bidang Sarana' } },
                        { position: { contains: 'Staff Kendaraan' } }
                    ]
                }
            });

            const incidentMsg = `🚨 *LAPORAN KERUSAKAN / INSIDEN PERJALANAN*\n\n` +
                `Pemberitahuan kepada Staff Kendaraan & Kepala Bidang Sarana:\n` +
                `Armada: *${booking.vehicle.name} (${booking.vehicle.plateNumber})*\n` +
                `Pengemudi / Peminjam: *${booking.user.name}*\n` +
                `Pengguna: *${req.user.name}*\n` +
                `Waktu: *${formatWAWaktu(new Date())}*\n\n` +
                `*Rincian Kerusakan/Insiden:*\n"${incidentNotes || '-'}"\n\n` +
                (photoUrl ? `*Foto Bukti Kejadian:* ${formatMediaUrl(photoUrl)}\n\n` : '') +
                `_Laporan ini otomatis masuk ke menu Pemeliharaan Kendaraan (Tab Laporan Kerusakan) & antrean tiket perbaikan servis._`;

            for (const person of staffRecipients) {
                try {
                    if (person.phone && person.phone !== '08' && person.phone.length > 8) {
                        await sendMessage(person.phone, incidentMsg);
                    }
                    await createNotification(
                        person.id,
                        `Laporan Kerusakan Kendaraan ${booking.vehicle.plateNumber}`,
                        `Dilaporkan insiden/kerusakan pada ${booking.vehicle.name} oleh ${booking.user.name}. Cek detail di menu Pemeliharaan (Tab Laporan Kerusakan).`,
                        'URGENT',
                        '/kendaraan/pemeliharaan?tab=damage'
                    );
                } catch (err) {
                    console.error('Failed to notify incident to staff kendaraan/kabid:', err.message);
                }
            }
            await sendToSarprasGroup(incidentMsg);
        }

        let createdMaintenanceId = null;
        if (isIncident) {
            try {
                const incCode = `PK/INS/${Date.now().toString().slice(-6)}`;
                const newService = await prisma.vehicleService.create({
                    data: {
                        code: incCode,
                        vehicleId: booking.vehicleId,
                        date: new Date(),
                        category: 'NON_ROUTINE',
                        type: 'PERBAIKAN',
                        description: `[LAPORAN INSIDEN JALAN] ${incidentNotes || 'Kerusakan kendaraan saat perjalanan dinas'}`,
                        cost: 0,
                        odometer: parseInt(endKm) || null,
                        status: 'PENDING',
                        urgency: 'URGENT',
                        complaintPhoto: photoUrl || null,
                        proofFile: photoUrl || null,
                        requesterId: booking.driverId || booking.userId || req.user.id
                    }
                });
                createdMaintenanceId = newService.id;
            } catch (errInc) {
                console.error('[EndTrip Incident Service Create Error]:', errInc.message);
            }
        }

        const updated = await prisma.vehicleBooking.update({
            where: { id: parseInt(id) },
            data: {
                endKm: parseInt(endKm),
                tripEndTime: new Date(),
                tripNotes,
                fuelRefill: effectiveFuelRefill,
                fuelPrice: effectiveFuelRefill ? (parseFloat(fuelPrice) || 0) : 0,
                fuelLiters: effectiveFuelRefill && fuelLiters ? parseFloat(fuelLiters) : null,
                fuelCondition: normalizedFuelCondition,
                returnLocation: returnLocation || null,
                hasIncident: isIncident,
                incidentPhoto: isIncident ? photoUrl : null,
                incidentNotes: isIncident ? incidentNotes : null,
                maintenanceId: createdMaintenanceId,
                status: 'COMPLETED'
            }
        });

        // Sync odometer, last fuel condition & last position to vehicle
        await prisma.vehicle.update({
            where: { id: booking.vehicleId },
            data: {
                odometer: parseInt(endKm),
                ...(normalizedFuelCondition ? { lastFuelCondition: normalizedFuelCondition } : {}),
                ...(returnLocation ? { lastPosition: returnLocation } : {})
            }
        });

        // Notify chosen PIC in-app when driver reports low fuel / low battery at End Trip
        const isLowEnergyReport = isElectric
            ? (fuelCondCheck.percent !== null && fuelCondCheck.percent <= 50)
            : ['LOW', 'MEDIUM'].includes(normalizedFuelCondition);
        if (notifyLowFuelPicId && isLowEnergyReport) {
            try {
                const targetPicId = parseInt(notifyLowFuelPicId);
                if (!Number.isNaN(targetPicId)) {
                    const plateOrName = booking.vehicle?.plateNumber || booking.vehicle?.name || 'Armada';
                    const driverName = req.user?.name || booking.user?.name || 'Peminjam';
                    if (isElectric) {
                        await createNotification(
                            targetPicId,
                            `Permintaan Isi Daya Kendaraan ${plateOrName}`,
                            `${driverName} menyelesaikan perjalanan dengan daya baterai ${normalizedFuelCondition} dan menyampaikan ke Anda untuk pengisian daya.`,
                            'URGENT',
                            '/kendaraan/peminjaman'
                        );
                    } else {
                        const condText = normalizedFuelCondition === 'LOW' ? '< 1/4 tangki' : '1/4 - 1/2 tangki';
                        await createNotification(
                            targetPicId,
                            `Permintaan Isi BBM ${plateOrName}`,
                            `${driverName} menyelesaikan perjalanan dengan BBM ${condText} dan menyampaikan ke Anda untuk pengisian BBM.`,
                            'URGENT',
                            '/kendaraan/peminjaman'
                        );
                    }
                }
            } catch (fuelNotifErr) {
                console.error('[EndTrip Low Fuel PIC Notif Error]:', fuelNotifErr.message);
            }
        }

        if (req.io) req.io.emit('booking_update');

        res.json(updated);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};


// 4. Perpanjang Jadwal (Extend Trip)
exports.extendTrip = async (req, res) => {
    try {
        const { id } = req.params;
        const { newEndDate, extendReason } = req.body;

        if (!newEndDate || !extendReason) {
            return res.status(400).json({ error: 'Batas Waktu Baru dan Alasan Kendala wajib diisi.' });
        }

        const booking = await prisma.vehicleBooking.findUnique({
            where: { id: parseInt(id) },
            include: { vehicle: true, user: true }
        });

        if (!booking) return res.status(404).json({ error: 'Peminjaman tidak ditemukan.' });

        if (booking.status !== 'BERLANGSUNG') {
            return res.status(400).json({ error: 'Hanya perjalanan yang sedang BERLANGSUNG yang dapat diperpanjang.' });
        }

        // Only the requester, driver, or admins can extend
        const isAdmin = ['ADMIN_ASET', 'SUPER_ADMIN', 'BIDANG_IT'].includes(req.user.role) || req.user.position?.includes('Sarana');
        if (booking.userId !== req.user.id && booking.driverId !== req.user.id && !isAdmin) {
            return res.status(403).json({ error: 'Anda tidak memiliki akses untuk memperpanjang perjalanan ini.' });
        }

        const newEnd = new Date(newEndDate);
        if (newEnd <= new Date(booking.endDate)) {
            return res.status(400).json({ error: 'Waktu selesai baru harus lebih lama dari batas waktu sebelumnya.' });
        }

        // Tambah jeda 30 menit (Buffer Time) agar tidak dempet
        const bufferEnd = new Date(newEnd.getTime() + 30 * 60 * 1000); 

        const conflict = await prisma.vehicleBooking.findFirst({
            where: {
                vehicleId: booking.vehicleId,
                id: { not: booking.id },
                status: { in: ['APPROVED', 'PENDING', 'BERLANGSUNG'] },
                startDate: { lt: bufferEnd },
                endDate: { gt: booking.startDate } 
            },
            include: { user: { select: { name: true } } }
        });

        if (conflict) {
            return res.status(400).json({
                error: `Gagal memperpanjang. Jadwal bentrok/dempet dengan peminjaman oleh ${conflict.user.name} pada ${formatWAWaktu(conflict.startDate)}. Harus ada jeda minimal 30 menit.`
            });
        }

        // Update the booking
        const updated = await prisma.vehicleBooking.update({
            where: { id: booking.id },
            data: {
                endDate: newEnd,
                purpose: booking.purpose ? `${booking.purpose}\n\n[PERPANJANGAN: Problem di jalan]: ${extendReason}` : `[PERPANJANGAN: Problem di jalan]: ${extendReason}`
            }
        });

        // Notify Staff if necessary? Not required, just update.
        // We can send WA to user to confirm extension.
        if (booking.user.phone) {
            const msg = `✅ *PERPANJANGAN WAKTU BERHASIL*\n\n` +
                `Jadwal pengembalian armada ${booking.vehicle.name} telah berhasil diperpanjang.\n` +
                `Batas Waktu Baru: *${formatWAWaktu(newEnd)}*\n\n` +
                `Semoga kendala Anda segera teratasi. Hati-hati di jalan!`;
            
            try {
                await sendMessage(booking.user.phone, msg);
            } catch(e) {}
        }

        res.json(updated);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// 5. Get Bookings (Dynamic based on tabs)
exports.getBookings = async (req, res) => {
    try {
        const { tab, vehicleId, startDate, endDate, isRented } = req.query;
        const where = {};

        if (isRented === 'true') where.isRented = true;
        if (isRented === 'false') where.isRented = false;

        if (vehicleId) where.vehicleId = parseInt(vehicleId);

        const currentUser = await prisma.user.findUnique({
            where: { id: req.user.id }
        });

        const isSuperAdmin = ['SUPER_ADMIN', 'BIDANG_IT'].includes(req.user.role);
        const isAdminAset = req.user.role === 'ADMIN_ASET';
        const currentUserPosition = (currentUser?.position || '').toLowerCase();
        const isKabidSarpras = req.user.role === 'KABID_SARPRAS' || currentUserPosition.includes('kepala bidang sarana') || currentUserPosition.includes('kabid sarpras');
        const isNormalOrPIC = !isSuperAdmin && !isAdminAset && !isKabidSarpras;

        if (tab === 'PENDING' || tab === 'APPROVAL') {
            where.status = 'PENDING';
            if (isNormalOrPIC && tab === 'APPROVAL') {
                where.vehicle = { pics: { some: { id: req.user.id } } };
            }
        } else if (tab === 'APPROVED') {
            where.status = 'APPROVED';
        } else if (tab === 'CALENDAR') {
            where.status = { in: ['APPROVED', 'BERLANGSUNG', 'COMPLETED'] };
            // Add Date Range Filters for CALENDAR
            if (startDate || endDate) {
                // If it's for month calendar, we want any booking that intersects the month
                // Usually startDate is start of month, endDate is end of month
                // So: booking.startDate <= endDate AND booking.endDate >= startDate
                const conditions = [];
                if (startDate) {
                    const viewStart = dayjs.tz(startDate, 'Asia/Jakarta').startOf('day').toDate();
                    where.endDate = { ...where.endDate, gte: viewStart };
                }
                if (endDate) {
                    const viewEnd = dayjs.tz(endDate, 'Asia/Jakarta').endOf('day').toDate();
                    where.startDate = { ...where.startDate, lte: viewEnd };
                }
            }
        } else if (tab === 'MY_REQUESTS') {
            where.OR = [
                { userId: req.user.id },
                { driverId: req.user.id }
            ];
            // No status filter = get all user request history
        } else if (tab === 'MY_HISTORY') {
            where.OR = [
                { userId: req.user.id },
                { driverId: req.user.id }
            ];
            where.status = { in: ['COMPLETED', 'REJECTED', 'CANCELLED'] };
        } else if (tab === 'HISTORY') {
            if (isNormalOrPIC) {
                where.vehicle = { pics: { some: { id: req.user.id } } };
            }
            // Add Date Range Filters for History
            if (startDate || endDate) {
                where.startDate = {};
                if (startDate) {
                    const start = dayjs.tz(startDate, 'Asia/Jakarta').startOf('day').toDate();
                    where.startDate.gte = start;
                }
                if (endDate) {
                    const end = dayjs.tz(endDate, 'Asia/Jakarta').endOf('day').toDate();
                    where.startDate.lte = end;
                }
            }
        }

        let orderBy = { createdAt: 'desc' }; // Default: Newest request first
        if (tab === 'HISTORY' || tab === 'MY_REQUESTS' || tab === 'MY_HISTORY') {
            orderBy = { startDate: 'desc' }; // User wants newest event first
        }

        const bookings = await prisma.vehicleBooking.findMany({
            where,
            include: {
                user: { select: { name: true, unitId: true, unit: { select: { name: true } } } },
                vehicle: { select: { id: true, name: true, plateNumber: true, type: true, fuelType: true, odometer: true, odometerDigits: true } },
                driver: { select: { name: true } }
            },
            orderBy: [orderBy, { id: 'desc' }]
        });

        res.json(bookings);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// 6. Cancel Booking
exports.cancelBooking = async (req, res) => {
    try {
        const { id } = req.params;
        const { reason } = req.body;
        const booking = await prisma.vehicleBooking.findUnique({ 
            where: { id: parseInt(id) },
            include: { user: true }
        });

        if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan' });
        
        // Allow cancel if user is the requester or super admin
        if (booking.userId !== req.user.id && req.user.role !== 'SUPER_ADMIN') {
            return res.status(403).json({ error: 'Akses ditolak' });
        }

        const updated = await prisma.vehicleBooking.update({
            where: { id: parseInt(id) },
            data: { 
                status: 'CANCELLED',
                adminNote: reason ? `Dibatalkan User: ${reason}` : 'Dibatalkan oleh User'
            },
            include: { vehicle: { include: { pics: true } } }
        });

        // Notify PICs about cancellation
        for (const pic of updated.vehicle.pics || []) {
            await createNotification(
                pic.id,
                'Peminjaman Kendaraan Dibatalkan',
                `User ${booking.user.name} membatalkan peminjaman ${updated.vehicle.name}${reason ? ' dengan alasan: ' + reason : ''}.`,
                'INFO',
                '/kendaraan/peminjaman'
            );
        }

        if (req.io) req.io.emit('booking_update');
        res.json(updated);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// 7. Automated Check for Overdue Trips (Used by Scheduler)
exports.checkOverdueVehicleBookings = async () => {
    console.log(`[${new Date().toLocaleString()}] [Job] Checking for overdue vehicle trips...`);
    try {
        const now = new Date();

        // Find bookings that are BERLANGSUNG but passed endDate
        // status BERLANGSUNG means it's currently in progress
        // We check if tripEndTime is null and endDate is in the past
        const overdueBookings = await prisma.vehicleBooking.findMany({
            where: {
                status: { in: ['BERLANGSUNG'] },
                endDate: { lt: now },
                tripEndTime: null
            },
            include: {
                user: true,
                vehicle: true
            }
        });

        if (overdueBookings.length === 0) {
            console.log('[Job] No overdue vehicle trips found.');
            return;
        }

        console.log(`[Job] Found ${overdueBookings.length} overdue trips. Sending reminders...`);

        // Ambil daftar Staff Kendaraan untuk notifikasi jika ada pembekuan akun
        const staffRecipients = await prisma.user.findMany({
            where: {
                position: { contains: 'Staff Kendaraan' },
                AND: [{ phone: { not: null } }, { NOT: { phone: '' } }, { NOT: { phone: '08' } }]
            }
        });

        for (const booking of overdueBookings) {
            const diffMs = now - new Date(booking.endDate);
            const diffHours = Math.floor(diffMs / (1000 * 60 * 60));

            // Increment warning count
            const updatedBooking = await prisma.vehicleBooking.update({
                where: { id: booking.id },
                data: { endWarningCount: { increment: 1 } }
            });

            if (updatedBooking.endWarningCount >= 10) {
                // Auto-complete trip and apply sanction
                await prisma.vehicleBooking.update({
                    where: { id: booking.id },
                    data: {
                        status: 'COMPLETED',
                        endKm: booking.startKm,
                        tripEndTime: new Date(),
                        tripNotes: 'Diselesaikan Otomatis Sistem: Tidak mengakhiri perjalanan setelah 10 kali peringatan',
                    }
                });

                await prisma.user.update({
                    where: { id: booking.userId },
                    data: { isSanctioned: true }
                });

                await prisma.driverViolation.create({
                    data: {
                        driverId: booking.userId,
                        date: new Date(),
                        category: "Sanksi Peminjaman",
                        description: `Diselesaikan otomatis karena tidak mengakhiri perjalanan setelah 10 kali peringatan (Armada: ${booking.vehicle.name}, Plat: ${booking.vehicle.plateNumber}).`,
                        sanction: "Akun Dibekukan"
                    }
                });

                await createNotification(
                    booking.userId,
                    'Sanksi Pelanggaran: Peminjaman Kendaraan',
                    `Akun Anda disanksi karena tidak mengakhiri perjalanan ${booking.vehicle.name} setelah 10 kali peringatan.`,
                    'URGENT',
                    '/kendaraan/peminjaman'
                );

                if (booking.user.phone) {
                    const sanctionMsg = `🚨 *PEMBERITAHUAN SANKSI PELANGGARAN* 🚨\n\n` +
                        `Bismillah Ustadz ${booking.user.name},\n\n` +
                        `Perjalanan Anda dengan armada *${booking.vehicle.name}* telah diselesaikan secara otomatis oleh sistem karena Anda mengabaikan 10 kali peringatan pengakhiran perjalanan.\n\n` +
                        `Sebagai sanksi, hak akses peminjaman kendaraan Anda *DIBEKUKAN*.\n\n` +
                        `Silakan ajukan pencabutan sanksi melalui menu *Pelanggaran User* di aplikasi SARPRAS.\n\n` +
                        `_Sistem Manajemen Aset_`;
                    await sendMessage(booking.user.phone, sanctionMsg);
                }

                // Notifikasi ke Staff Kendaraan + Grup Sarpras tentang Pembekuan
                const waStaffMsg = `🚨 *LAPORAN SANKSI PEMBEKUAN AKUN* 🚨\n\n` +
                    `Terdapat pengguna yang baru saja *DIBEKUKAN* hak akses peminjaman kendaraannya oleh sistem karena mengabaikan 10 kali peringatan pengakhiran perjalanan.\n\n` +
                    `Peminjam: *${booking.user.name}*\n` +
                    `Armada: ${booking.vehicle.name} (${booking.vehicle.plateNumber})\n` +
                    `Tujuan: ${booking.destination}\n\n` +
                    `Mohon Tim Staff Kendaraan menindaklanjuti secara langsung kepada pengguna terkait untuk memastikan armada telah dikembalikan.`;

                await notifyUsersAndSarprasGroup(staffRecipients, waStaffMsg, { minPhoneLength: 9 });
                continue;
            }

            // 1. Notifikasi Sistem (Lonceng) ke Peminjam
            await createNotification(
                booking.userId,
                'Perjalanan Kendaraan Melewati Batas Waktu',
                `Perjalanan dengan ${booking.vehicle.name} ke ${booking.destination} seharusnya selesai pada ${formatWAWaktu(booking.endDate)}. (Peringatan ke-${updatedBooking.endWarningCount})`,
                'WARNING',
                '/kendaraan/peminjaman'
            );

            // 2. Notifikasi WhatsApp ke Peminjam
            if (booking.user.phone) {
                const waMsg = `⏰ *PENGINGAT PENYELESAIAN PERJALANAN*\n\n` +
                    `Kendaraan: ${booking.vehicle.name}\n` +
                    `Tujuan: ${booking.destination}\n` +
                    `Waktu Seharusnya Selesai: ${formatWAWaktu(booking.endDate)}\n` +
                    `Sudah Lewat: *${diffHours} jam*\n\n` +
                    `Apakah perjalanan Anda sudah selesai?\n\n` +
                    `⚠️ Mohon segera selesaikan perjalanan melalui aplikasi Sarpras dengan menginputkan Kilometer Akhir agar armada dapat digunakan oleh pengguna lain.\n\n` +
                    `💡 _Tips: Jika Anda mengalami kendala di perjalanan (contoh: macet), Anda dapat menekan tombol *Perpanjang* di aplikasi agar jadwal Anda diperbarui._\n\n` +
                    `🔗 Akses menu peminjaman di sini:\n${process.env.VITE_API_URL ? process.env.VITE_API_URL.replace('/api', '') : 'https://sarpras.dareliman.or.id'}/kendaraan/peminjaman\n\n` +
                    `Terima kasih.`;

                await sendMessage(booking.user.phone, waMsg);
            }

            // 3. Notifikasi WhatsApp ke Staff Kendaraan (DIHAPUS SESUAI PERMINTAAN)
        }
    } catch (error) {
        console.error('[Job Error] checkOverdueVehicleBookings failed:', error);
    }
};

// 8. Pengecekan Otomatis untuk Pengingat Mulai Perjalanan (Dijalankan oleh Penjadwal)
exports.checkUpcomingVehicleBookings = async () => {
    console.log(`[${new Date().toLocaleString()}] [Job] Memeriksa Peminjaman Kendaraan (Pengingat Terus-Menerus)...`);
    try {
        const now = new Date();
        const thirtyMinsLater = new Date(now.getTime() + 30 * 60 * 1000);
        const fifteenMinsLater = new Date(now.getTime() + 15 * 60 * 1000);

        // 1. PENGINGAT DINI (ADVANCE): Perjalanan yang akan dimulai dalam ~30 menit
        // Ini akan memicu ketika waktu saat ini adalah 30 menit sebelum jadwal keberangkatan
        const advanceBookings = await prisma.vehicleBooking.findMany({
            where: {
                status: 'APPROVED',
                startDate: { gte: now, lte: thirtyMinsLater },
                tripStartTime: null
            },
            include: { user: true, vehicle: true }
        });

        for (const booking of advanceBookings) {
            const diffMs = new Date(booking.startDate) - now;
            const diffMins = Math.round(diffMs / (1000 * 60));

            // Hanya kirim notifikasi jika berada dalam rentang waktu agar hanya dikirim sekali pada H-30 menit
            if (diffMins >= 15 && diffMins <= 30) {
                await createNotification(
                    booking.userId,
                    '📢 Pengingat: Perjalanan Segera Dimulai',
                    `Armada ${booking.vehicle.name} Anda dijadwalkan berangkat dalam ${diffMins} menit lagi.`,
                    'INFO',
                    '/kendaraan/peminjaman'
                );

                if (booking.user.phone) {
                    const msg = `🔔 *PENGINGAT KEBERANGKATAN KENDARAAN*\n\n` +
                        `Bismillah Ustadz ${booking.user.name},\n\n` +
                        `🚗 *Armada*: ${booking.vehicle.name} (${booking.vehicle.plateNumber})\n` +
                        `📍 *Tujuan*: ${booking.destination}\n` +
                        `📅 *Jadwal*: ${formatWAWaktu(booking.startDate)}\n\n` +
                        `Keberangkatan dijadwalkan dalam *${diffMins} menit lagi*. Mohon bersiap.\n\n` +
                        `🔗 Akses menu peminjaman di sini:\n${process.env.VITE_API_URL ? process.env.VITE_API_URL.replace('/api', '') : 'https://sarpras.dareliman.or.id'}/kendaraan/peminjaman\n\n` +
                        `_Syukron Jazakumullah Khairan._`;
                    await sendMessage(booking.user.phone, msg);
                }
            }
        }

        // 2. PENGINGAT LUPA MEMULAI (TERUS-MENERUS): Perjalanan yang jadwalnya sudah lewat
        // Tidak ada batasan jendela waktu di sini (akan dikirim setiap jam selama status masih APPROVED)
        const lateBookings = await prisma.vehicleBooking.findMany({
            where: {
                status: 'APPROVED',
                startDate: { lte: now },
                tripStartTime: null
            },
            include: { user: true, vehicle: true }
        });

        // Ambil daftar Staff Kendaraan untuk notifikasi pembekuan
        const staffRecipients = await prisma.user.findMany({
            where: {
                position: { contains: 'Staff Kendaraan' },
                AND: [{ phone: { not: null } }, { NOT: { phone: '' } }, { NOT: { phone: '08' } }]
            }
        });

        for (const booking of lateBookings) {
            const diffMs = now - new Date(booking.startDate);
            const diffMins = Math.floor(diffMs / (1000 * 60));

            // Increment warning count
            const updatedBooking = await prisma.vehicleBooking.update({
                where: { id: booking.id },
                data: { startWarningCount: { increment: 1 } }
            });

            if (updatedBooking.startWarningCount >= 10) {
                // Auto-cancel trip and apply sanction
                await prisma.vehicleBooking.update({
                    where: { id: booking.id },
                    data: {
                        status: 'CANCELLED',
                        adminNote: 'Dibatalkan Otomatis Sistem: Tidak memulai perjalanan setelah 10 kali peringatan'
                    }
                });

                await prisma.user.update({
                    where: { id: booking.userId },
                    data: { isSanctioned: true }
                });

                await prisma.driverViolation.create({
                    data: {
                        driverId: booking.userId,
                        date: new Date(),
                        category: "Sanksi Peminjaman",
                        description: `Dibatalkan otomatis karena tidak memulai perjalanan setelah 10 kali peringatan (Armada: ${booking.vehicle.name}, Plat: ${booking.vehicle.plateNumber}).`,
                        sanction: "Akun Dibekukan"
                    }
                });

                await createNotification(
                    booking.userId,
                    'Sanksi Pelanggaran: Peminjaman Kendaraan',
                    `Akun Anda disanksi karena tidak memulai perjalanan ${booking.vehicle.name} setelah 10 kali peringatan.`,
                    'URGENT',
                    '/kendaraan/peminjaman'
                );

                if (booking.user.phone) {
                    const sanctionMsg = `🚨 *PEMBERITAHUAN SANKSI PELANGGARAN* 🚨\n\n` +
                        `Bismillah Ustadz ${booking.user.name},\n\n` +
                        `Peminjaman armada *${booking.vehicle.name}* Anda telah dibatalkan secara otomatis oleh sistem karena Anda mengabaikan 10 kali peringatan memulai perjalanan.\n\n` +
                        `Sebagai sanksi, hak akses peminjaman kendaraan Anda *DIBEKUKAN*.\n\n` +
                        `Silakan ajukan pencabutan sanksi melalui menu *Pelanggaran User* di aplikasi SARPRAS.\n\n` +
                        `_Sistem Manajemen Aset_`;
                    await sendMessage(booking.user.phone, sanctionMsg);
                }

                // Notifikasi ke Staff Kendaraan + Grup Sarpras tentang Pembekuan
                const waStaffMsg = `🚨 *LAPORAN SANKSI PEMBEKUAN AKUN* 🚨\n\n` +
                    `Terdapat pengguna yang baru saja *DIBEKUKAN* hak akses peminjaman kendaraannya oleh sistem karena mengabaikan 10 kali peringatan untuk memulai perjalanan.\n\n` +
                    `Peminjam: *${booking.user.name}*\n` +
                    `Armada: ${booking.vehicle.name} (${booking.vehicle.plateNumber})\n` +
                    `Tujuan: ${booking.destination}\n\n` +
                    `Tiket telah dibatalkan otomatis. Mohon Tim Staff Kendaraan memastikan armada siap digunakan oleh pengguna lain.`;

                await notifyUsersAndSarprasGroup(staffRecipients, waStaffMsg, { minPhoneLength: 9 });
                continue;
            }

            // Notifikasi Sistem (Lonceng)
            await createNotification(
                booking.userId,
                '⚠️ Pengingat: Segera Mulai Perjalanan',
                `Jadwal armada ${booking.vehicle.name} Anda sudah dimulai pada ${formatWAWaktu(booking.startDate)}. Mohon segera klik 'Mulai Perjalanan'. (Peringatan ke-${updatedBooking.startWarningCount})`,
                'WARNING',
                '/kendaraan/peminjaman'
            );

            // Notifikasi WhatsApp ke Peminjam
            if (booking.user.phone) {
                const msg = `🚗 *PENGINGAT MEMULAI PERJALANAN*\n\n` +
                    `📦 *Status*: TELAT MEMULAI\n` +
                    `Armada: ${booking.vehicle.name} (${booking.vehicle.plateNumber})\n` +
                    `Jadwal Keberangkatan: ${formatWAWaktu(booking.startDate)}\n` +
                    `Keterlambatan: *${diffMins} menit*\n\n` +
                    `⚠️ Mohon segera input *KM AWAL* di aplikasi SARPRAS (pada *Sub menu Permohonan saya*) jika Anda sudah mulai menggunakan armada.\n\n` +
                    `🔗 Akses menu peminjaman di sini:\n${process.env.VITE_API_URL ? process.env.VITE_API_URL.replace('/api', '') : 'https://sarpras.dareliman.or.id'}/kendaraan/peminjaman\n\n` +
                    `_Notifikasi ini akan dikirim setiap 1 jam sampai perjalanan dimulai._`;
                await sendMessage(booking.user.phone, msg);
            }

            // Notifikasi WhatsApp ke Staff Kendaraan (DIHAPUS SESUAI PERMINTAAN)
        }
    } catch (error) {
        console.error('[Job Error] checkUpcomingVehicleBookings failed:', error);
    }
};

// 9. Update Booking History (Admin/Staff Only)
exports.updateBookingHistory = async (req, res) => {
    try {
        const { id } = req.params;
        const { startKm, endKm, fuelRefill, fuelLiters, fuelPrice, fuelCondition, tripNotes, returnLocation } = req.body;

        const booking = await prisma.vehicleBooking.findUnique({
            where: { id: parseInt(id) },
            include: { vehicle: true }
        });

        if (!booking) return res.status(404).json({ error: 'Peminjaman tidak ditemukan' });

        // Check if user is Admin / SuperAdmin / KabidSarpras / Staff Kendaraan
        const isSuperAdmin = ['SUPER_ADMIN', 'BIDANG_IT'].includes(req.user.role);
        const isAdminAset = req.user.role === 'ADMIN_ASET';
        const isKabidSarpras = req.user.position === 'Kepala Bidang Sarana';
        const isStaffKendaraan = req.user.position?.toLowerCase().includes('staff kendaraan') || req.user.position === 'Staff Kendaraan';

        if (!isSuperAdmin && !isAdminAset && !isKabidSarpras && !isStaffKendaraan) {
            return res.status(403).json({ error: 'Akses ditolak. Anda tidak memiliki izin untuk mengedit riwayat.' });
        }

        const odoDigits = resolveOdometerDigits(booking.vehicle);
        const parsedStartKm = startKm !== undefined && startKm !== '' ? parseInt(startKm, 10) : booking.startKm;
        const parsedEndKm = endKm !== undefined && endKm !== '' ? parseInt(endKm, 10) : booking.endKm;

        if (parsedStartKm !== null && parsedStartKm !== undefined) {
            const startCheck = validateOdometerValue(parsedStartKm, odoDigits, 'KM Awal');
            if (!startCheck.valid) return res.status(400).json({ error: startCheck.error });
        }
        if (parsedEndKm !== null && parsedEndKm !== undefined) {
            const endCheck = validateOdometerValue(parsedEndKm, odoDigits, 'KM Akhir');
            if (!endCheck.valid) return res.status(400).json({ error: endCheck.error });
        }
        if (parsedEndKm !== null && parsedEndKm !== undefined && parsedStartKm !== null && parsedStartKm !== undefined) {
            const histProg = compareOdometerProgression(parsedStartKm, parsedEndKm, odoDigits);
            if (!histProg.valid) {
                return res.status(400).json({ error: 'KM Akhir tidak boleh lebih kecil dari KM Awal.' });
            }
        }

        const isElectric = isElectricVehicle(booking.vehicle);
        let isFuelRefill = undefined;
        if (isElectric) {
            isFuelRefill = false;
        } else if (fuelRefill !== undefined) {
            isFuelRefill = fuelRefill === true || fuelRefill === 'true';
        }

        const updatedData = {
            startKm: parsedStartKm,
            endKm: parsedEndKm,
            tripNotes: tripNotes !== undefined ? tripNotes : booking.tripNotes,
            returnLocation: returnLocation !== undefined ? returnLocation : booking.returnLocation
        };

        if (fuelCondition !== undefined) {
            const condCheck = normalizeFuelCondition(fuelCondition, isElectric);
            if (!condCheck.valid) {
                return res.status(400).json({ error: condCheck.error });
            }
            updatedData.fuelCondition = condCheck.value;
        }

        if (isFuelRefill !== undefined) {
            updatedData.fuelRefill = isFuelRefill;
            updatedData.fuelPrice = isFuelRefill ? (fuelPrice !== undefined && fuelPrice !== '' ? parseFloat(fuelPrice) : 0) : 0;
            updatedData.fuelLiters = isFuelRefill ? (fuelLiters !== undefined && fuelLiters !== '' ? parseFloat(fuelLiters) : null) : null;
        } else {
            if (fuelPrice !== undefined && fuelPrice !== '') {
                const parsedPrice = parseFloat(fuelPrice) || 0;
                updatedData.fuelPrice = parsedPrice;
                updatedData.fuelRefill = parsedPrice > 0;
            }
            if (fuelLiters !== undefined) {
                updatedData.fuelLiters = fuelLiters !== '' ? parseFloat(fuelLiters) : null;
            }
        }

        const updated = await prisma.vehicleBooking.update({
            where: { id: parseInt(id) },
            data: updatedData
        });

        // Sync vehicle odometer and last location based on the latest completed booking
        const latestCompleted = await prisma.vehicleBooking.findFirst({
            where: {
                vehicleId: booking.vehicleId,
                status: 'COMPLETED',
                endKm: { not: null }
            },
            orderBy: [
                { tripEndTime: 'desc' },
                { id: 'desc' }
            ]
        });

        if (latestCompleted && latestCompleted.endKm !== null) {
            await prisma.vehicle.update({
                where: { id: booking.vehicleId },
                data: {
                    odometer: latestCompleted.endKm,
                    ...(latestCompleted.fuelCondition ? { lastFuelCondition: latestCompleted.fuelCondition } : {}),
                    ...(latestCompleted.returnLocation ? { lastPosition: latestCompleted.returnLocation } : {})
                }
            });
        } else if (parsedEndKm) {
            await prisma.vehicle.update({
                where: { id: booking.vehicleId },
                data: {
                    odometer: parsedEndKm,
                    ...(returnLocation ? { lastPosition: returnLocation } : {})
                }
            });
        }

        if (req.io) req.io.emit('booking_update');

        res.json(updated);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};


// --- GPS Tracking ---
exports.updateBookingLocation = async (req, res) => {
    try {
        const { id } = req.params;
        const { latitude, longitude, speed } = req.body;
        
        const bookingId = parseInt(id);
        const booking = await prisma.vehicleBooking.findUnique({
            where: { id: bookingId }
        });

        if (!booking) return res.status(404).json({ error: 'Peminjaman tidak ditemukan' });

        const history = await prisma.vehicleLocationHistory.create({
            data: {
                bookingId,
                latitude: parseFloat(latitude),
                longitude: parseFloat(longitude),
                speed: speed ? parseFloat(speed) : null
            }
        });

        await prisma.vehicle.update({
            where: { id: booking.vehicleId },
            data: {
                currentLat: parseFloat(latitude),
                currentLng: parseFloat(longitude),
                lastLocationUpdate: new Date()
            }
        });

        res.json(history);
    } catch (error) {
        console.error('Error updating location:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.getBookingRoute = async (req, res) => {
    try {
        const { id } = req.params;
        const route = await prisma.vehicleLocationHistory.findMany({
            where: { bookingId: parseInt(id) },
            orderBy: { createdAt: 'asc' }
        });
        res.json(route);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getActiveTracking = async (req, res) => {
    try {
        const vehicles = await prisma.vehicle.findMany({
            where: { currentLat: { not: null }, currentLng: { not: null } },
            include: {
                bookings: {
                    where: { status: 'BERLANGSUNG' },
                    take: 1,
                    include: {
                        user: { select: { name: true, phone: true } },
                        driver: { select: { name: true, phone: true } }
                    }
                }
            }
        });

        const activeTrackingData = vehicles.map(v => {
            const activeBooking = v.bookings[0] || null;
            return {
                id: activeBooking ? activeBooking.id : `v-${v.id}`,
                status: activeBooking ? 'BERLANGSUNG' : 'IDLE',
                destination: activeBooking ? activeBooking.destination : 'Parkir/Standby',
                user: activeBooking ? activeBooking.user : null,
                driver: activeBooking ? activeBooking.driver : null,
                vehicle: {
                    id: v.id,
                    name: v.name,
                    plateNumber: v.plateNumber,
                    type: v.type,
                    currentLat: v.currentLat,
                    currentLng: v.currentLng,
                    lastLocationUpdate: v.lastLocationUpdate
                }
            };
        });

        res.json(activeTrackingData);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getVehicleRouteHistory = async (req, res) => {
    try {
        const { date, bookingId, vehicleId } = req.query;

        // Base query
        const whereClause = {};

        if (bookingId) {
            whereClause.bookingId = parseInt(bookingId);
        } else if (vehicleId) {
            whereClause.booking = { vehicleId: parseInt(vehicleId) };
            
            // If date is provided, filter by that date
            if (date) {
                const startOfDay = dayjs.tz(date, 'Asia/Jakarta').startOf('day').toDate();
                const endOfDay = dayjs.tz(date, 'Asia/Jakarta').endOf('day').toDate();
                
                whereClause.createdAt = {
                    gte: startOfDay,
                    lte: endOfDay
                };
            } else {
                // Default to today if no date and no booking id specified
                const startOfDay = dayjs().tz('Asia/Jakarta').startOf('day').toDate();
                whereClause.createdAt = { gte: startOfDay };
            }
        } else {
            return res.status(400).json({ error: "Please provide bookingId or vehicleId" });
        }

        const history = await prisma.vehicleLocationHistory.findMany({
            where: whereClause,
            orderBy: { createdAt: 'asc' }
        });

        res.json(history);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

/**
 * Discrepancy & Fleet System Usage Audit Analytics
 * Compares trips conducted WITH system vs WITHOUT system (discrepancy incidents).
 * Example: 8 system trips + 2 discrepancy incidents = 10 total trips (80% system, 20% off-system).
 */
exports.getDiscrepancyAnalytics = async (req, res) => {
    try {
        const { month, year, startDate, endDate, vehicleType } = req.query;

        // Date range filter
        let dateFilter = null;
        if (startDate && endDate) {
            const start = dayjs.tz(startDate, 'Asia/Jakarta').startOf('day').toDate();
            const end = dayjs.tz(endDate, 'Asia/Jakarta').endOf('day').toDate();
            dateFilter = { gte: start, lte: end };
        } else if (month && year) {
            const start = dayjs.tz(`${year}-${String(month).padStart(2, '0')}-01`, 'Asia/Jakarta').startOf('month').toDate();
            const end = dayjs.tz(`${year}-${String(month).padStart(2, '0')}-01`, 'Asia/Jakarta').endOf('month').toDate();
            dateFilter = { gte: start, lt: end };
        }

        // Get all vehicles
        const vehicles = await prisma.vehicle.findMany({
            where: vehicleType && vehicleType !== 'ALL' ? { type: vehicleType } : {},
            orderBy: { name: 'asc' }
        });

        // Get bookings sorted chronologically by tripStartTime / startDate
        const allBookings = await prisma.vehicleBooking.findMany({
            where: {
                status: { in: ['COMPLETED', 'BERLANGSUNG'] },
                startKm: { not: null }
            },
            include: {
                vehicle: true,
                user: {
                    select: {
                        id: true,
                        name: true,
                        phone: true,
                        position: true,
                        unit: { select: { id: true, name: true } }
                    }
                },
                driver: {
                    select: {
                        id: true,
                        name: true,
                        phone: true
                    }
                }
            },
            orderBy: [
                { tripStartTime: 'asc' },
                { startDate: 'asc' },
                { id: 'asc' }
            ]
        });

        // Group bookings by vehicleId
        const vehicleBookingsMap = {};
        for (const b of allBookings) {
            if (!vehicleBookingsMap[b.vehicleId]) {
                vehicleBookingsMap[b.vehicleId] = [];
            }
            vehicleBookingsMap[b.vehicleId].push(b);
        }

        const discrepancyLogs = [];
        const vehicleStatsMap = {};

        // Initialize vehicle stats
        for (const v of vehicles) {
            vehicleStatsMap[v.id] = {
                vehicleId: v.id,
                name: v.name,
                plateNumber: v.plateNumber,
                type: v.type || 'Mobil',
                systemTripsCount: 0,
                discrepancyCount: 0,
                systemKm: 0,
                discrepancyKm: 0,
                lastOdometer: v.odometer || 0
            };
        }

        // Process each vehicle's chronological booking chain
        for (const [vehicleIdStr, vBookings] of Object.entries(vehicleBookingsMap)) {
            const vId = parseInt(vehicleIdStr);
            const vStat = vehicleStatsMap[vId];

            for (let i = 0; i < vBookings.length; i++) {
                const b = vBookings[i];
                const bookingDate = b.tripStartTime || b.startDate;

                // Check if this booking falls within filtered period
                let inPeriod = true;
                if (dateFilter) {
                    const bTime = new Date(bookingDate).getTime();
                    if (dateFilter.gte && bTime < new Date(dateFilter.gte).getTime()) inPeriod = false;
                    if (dateFilter.lte && bTime > new Date(dateFilter.lte).getTime()) inPeriod = false;
                    if (dateFilter.lt && bTime >= new Date(dateFilter.lt).getTime()) inPeriod = false;
                }

                const odoDigits = resolveOdometerDigits(b.vehicle);

                // Check discrepancy against previous booking
                if (i > 0) {
                    const prevB = vBookings[i - 1];
                    if (prevB.endKm !== null && prevB.endKm !== undefined) {
                        const discProg = compareOdometerProgression(prevB.endKm, b.startKm || 0, odoDigits);
                        const diff = discProg.valid ? discProg.discrepancy : 0;
                        if (diff > 1) {
                            if (inPeriod) {
                                discrepancyLogs.push({
                                    id: `${b.id}-disc`,
                                    bookingId: b.id,
                                    date: bookingDate,
                                    vehicleId: b.vehicleId,
                                    vehicleName: b.vehicle?.name,
                                    plateNumber: b.vehicle?.plateNumber,
                                    vehicleType: b.vehicle?.type || 'Mobil',
                                    userName: b.user?.name || 'Sistem',
                                    userUnit: b.user?.unit?.name || '-',
                                    userPhone: b.user?.phone,
                                    driverName: b.driver?.name || b.driverName || b.user?.name,
                                    prevEndKm: prevB.endKm,
                                    currentStartKm: b.startKm,
                                    discrepancyKm: diff,
                                    startPhoto: b.startPhoto,
                                    preTripNotes: b.preTripNotes,
                                    destination: b.destination,
                                    isRented: b.isRented
                                });

                                if (vStat) {
                                    vStat.discrepancyCount += 1;
                                    vStat.discrepancyKm += diff;
                                }
                            }
                        }
                    }
                }

                // Record system trip
                if (inPeriod) {
                    let tripKm = 0;
                    if (b.endKm !== null && b.endKm !== undefined && b.startKm !== null && b.startKm !== undefined) {
                        const tripProg = compareOdometerProgression(b.startKm, b.endKm, odoDigits);
                        tripKm = tripProg.valid ? tripProg.distance : 0;
                    }
                    if (vStat) {
                        vStat.systemTripsCount += 1;
                        vStat.systemKm += tripKm;
                    }
                }
            }
        }

        // Aggregate by category (Mobil, Bus, Ambulance, Motor, Lainnya)
        const categoryStats = {
            Mobil: { category: 'Mobil', systemTrips: 0, discrepancyTrips: 0, systemKm: 0, discrepancyKm: 0 },
            Bus: { category: 'Bus', systemTrips: 0, discrepancyTrips: 0, systemKm: 0, discrepancyKm: 0 },
            Ambulance: { category: 'Ambulance', systemTrips: 0, discrepancyTrips: 0, systemKm: 0, discrepancyKm: 0 },
            Motor: { category: 'Motor', systemTrips: 0, discrepancyTrips: 0, systemKm: 0, discrepancyKm: 0 },
            Lainnya: { category: 'Lainnya', systemTrips: 0, discrepancyTrips: 0, systemKm: 0, discrepancyKm: 0 }
        };

        let overallSystemTrips = 0;
        let overallDiscrepancyTrips = 0;
        let overallSystemKm = 0;
        let overallDiscrepancyKm = 0;

        for (const stat of Object.values(vehicleStatsMap)) {
            const rawType = (stat.type || 'Mobil').toLowerCase();
            let catKey = 'Lainnya';
            if (rawType.includes('mobil')) catKey = 'Mobil';
            else if (rawType.includes('bus') || rawType.includes('microbus') || rawType.includes('minibus')) catKey = 'Bus';
            else if (rawType.includes('ambulance') || rawType.includes('ambulans')) catKey = 'Ambulance';
            else if (rawType.includes('motor') || rawType.includes('sepeda motor')) catKey = 'Motor';

            categoryStats[catKey].systemTrips += stat.systemTripsCount;
            categoryStats[catKey].discrepancyTrips += stat.discrepancyCount;
            categoryStats[catKey].systemKm += stat.systemKm;
            categoryStats[catKey].discrepancyKm += stat.discrepancyKm;

            const isMotor = catKey === 'Motor' || rawType.includes('motor');
            stat.isMotor = isMotor;
            const isExplicitMotorFilter = vehicleType && vehicleType.toLowerCase().includes('motor');
            if (!isMotor || isExplicitMotorFilter) {
                overallSystemTrips += stat.systemTripsCount;
                overallDiscrepancyTrips += stat.discrepancyCount;
                overallSystemKm += stat.systemKm;
                overallDiscrepancyKm += stat.discrepancyKm;
            }

            // Calculate percentage per vehicle
            const vTotalTrips = stat.systemTripsCount + stat.discrepancyCount;
            stat.totalTrips = vTotalTrips;
            stat.systemPercent = vTotalTrips > 0 ? ((stat.systemTripsCount / vTotalTrips) * 100) : 100;
            stat.discrepancyPercent = vTotalTrips > 0 ? ((stat.discrepancyCount / vTotalTrips) * 100) : 0;
        }

        // Calculate percentage for each category
        const byCategoryFormatted = Object.values(categoryStats).map(c => {
            const total = c.systemTrips + c.discrepancyTrips;
            return {
                ...c,
                totalTrips: total,
                systemPercent: total > 0 ? ((c.systemTrips / total) * 100) : 100,
                discrepancyPercent: total > 0 ? ((c.discrepancyTrips / total) * 100) : 0
            };
        });

        const overallTotalTrips = overallSystemTrips + overallDiscrepancyTrips;
        const overallSystemPercent = overallTotalTrips > 0 ? ((overallSystemTrips / overallTotalTrips) * 100) : 100;
        const overallDiscrepancyPercent = overallTotalTrips > 0 ? ((overallDiscrepancyTrips / overallTotalTrips) * 100) : 0;

        // Sort discrepancy logs descending (newest first)
        discrepancyLogs.sort((a, b) => new Date(b.date) - new Date(a.date));

        res.json({
            summary: {
                systemTripsCount: overallSystemTrips,
                discrepancyTripsCount: overallDiscrepancyTrips,
                totalTrips: overallTotalTrips,
                systemPercent: overallSystemPercent,
                discrepancyPercent: overallDiscrepancyPercent,
                systemKm: overallSystemKm,
                discrepancyKm: overallDiscrepancyKm,
                totalKm: overallSystemKm + overallDiscrepancyKm
            },
            byCategory: byCategoryFormatted,
            byVehicle: Object.values(vehicleStatsMap),
            discrepancyLogs
        });
    } catch (error) {
        console.error('getDiscrepancyAnalytics error:', error);
        res.status(500).json({ error: error.message });
    }
};
