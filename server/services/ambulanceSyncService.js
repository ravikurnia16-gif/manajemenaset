const { PrismaClient } = require('@prisma/client');
const ExcelJS = require('exceljs');

const defaultPrisma = new PrismaClient();
const DEFAULT_TIMEOUT_MS = 15000;
const TRIP_SYNC_STATE_KEY = 'deiped_ambulance_trips';

let isSyncInProgress = false;
let runtimeLastSync = {
    lastSyncAt: null,
    lastSyncTrigger: null,
    lastSyncSummary: null,
    lastSyncError: null
};

/**
 * Normalize vehicle license plate for reliable comparison between Manajemen Aset and external DEIPED API.
 * Strips spaces, hyphens, and non-alphanumeric characters, converting to uppercase.
 */
function normalizePlateNumber(plate) {
    if (!plate || typeof plate !== 'string') return '';
    return plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Resolve host/base URL or full endpoint URL into the concrete `/ambulance/vehicles` GET endpoint.
 */
function resolveAmbulanceEndpoint(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
        return null;
    }

    const candidate = rawUrl.trim().replace(/\/+$/, '');
    let parsed;
    try {
        parsed = new URL(candidate);
    } catch {
        throw new Error('AMBULANCE_API_URL tidak valid. Gunakan format URL lengkap seperti https://domain.anda');
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('AMBULANCE_API_URL harus menggunakan protokol http atau https.');
    }

    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (!cleanPath.toLowerCase().endsWith('/ambulance/vehicles')) {
        parsed.pathname = `${cleanPath}/ambulance/vehicles`.replace(/\/{2,}/g, '/');
    } else {
        parsed.pathname = cleanPath;
    }

    return parsed.toString();
}

/**
 * Mask a Bearer token so raw credentials never leave the backend.
 */
function maskToken(token) {
    if (!token || typeof token !== 'string') return null;
    const trimmed = token.trim();
    if (!trimmed) return null;
    if (trimmed.length <= 8) return '********';
    return `****${trimmed.slice(-4)}`;
}

/**
 * Read DEIPED Ambulance API credentials exclusively from backend environment variables.
 */
function getEnvConfig(envSource = process.env) {
    const apiUrl = (envSource.AMBULANCE_API_URL || '').trim();
    const apiToken = (envSource.AMBULANCE_API_TOKEN || '').trim();
    return {
        apiUrl,
        apiToken,
        timeoutMs: parseInt(envSource.AMBULANCE_API_TIMEOUT_MS || String(DEFAULT_TIMEOUT_MS), 10) || DEFAULT_TIMEOUT_MS
    };
}

/**
 * Return safe status metadata for frontend without exposing any Bearer token.
 */
function getPublicSyncStatus(envSource = process.env) {
    const cfg = getEnvConfig(envSource);
    let resolvedEndpoint = null;
    try {
        resolvedEndpoint = cfg.apiUrl ? resolveAmbulanceEndpoint(cfg.apiUrl) : null;
    } catch {
        resolvedEndpoint = cfg.apiUrl || null;
    }

    return {
        configured: Boolean(cfg.apiUrl && cfg.apiToken),
        hasUrl: Boolean(cfg.apiUrl),
        hasToken: Boolean(cfg.apiToken),
        resolvedEndpoint,
        tokenMasked: maskToken(cfg.apiToken),
        isSyncInProgress,
        ...runtimeLastSync
    };
}

/**
 * Fetch ambulance list from external DEIPED API (`/ambulance/vehicles`) with server-side Bearer auth.
 */
async function fetchExternalAmbulances({
    apiUrl,
    apiToken,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fetchImpl = globalThis.fetch,
    verifiedSince = null,
    verifiedAfterId = null,
    limit = null
}) {
    if (!apiUrl || !apiToken) {
        const err = new Error('Variabel environment AMBULANCE_API_URL dan AMBULANCE_API_TOKEN belum diatur di server/.env.');
        err.statusCode = 400;
        throw err;
    }

    if (typeof fetchImpl !== 'function') {
        throw new Error('Runtime Node.js tidak menyediakan fetch API.');
    }

    const baseEndpoint = resolveAmbulanceEndpoint(apiUrl);
    const endpointUrl = new URL(baseEndpoint);
    if (verifiedSince) {
        endpointUrl.searchParams.set('verified_since', verifiedSince);
    }
    if (verifiedAfterId) {
        endpointUrl.searchParams.set('verified_after_id', verifiedAfterId);
    }
    if (limit !== null && limit !== undefined) {
        endpointUrl.searchParams.set('limit', String(limit));
    }
    const endpoint = endpointUrl.toString();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetchImpl(endpoint, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${apiToken}`,
                Accept: 'application/json'
            },
            signal: controller.signal
        });

        let payload = null;
        try {
            payload = await response.json();
        } catch {
            payload = null;
        }

        if (!response.ok) {
            const apiMsg = payload?.message || payload?.error || `HTTP ${response.status}`;
            let friendlyMsg = `Gagal mengambil data API Ambulance (${response.status}): ${apiMsg}`;
            if (response.status === 401) {
                friendlyMsg = `Autentikasi API DEIPED ditolak (401): ${apiMsg}. Periksa AMBULANCE_API_TOKEN di server/.env.`;
            } else if (response.status === 429) {
                friendlyMsg = `Batas permintaan API DEIPED tercapai (429): ${apiMsg}. Silakan tunggu beberapa saat.`;
            } else if (response.status === 500 || response.status === 503) {
                friendlyMsg = `Server API DEIPED belum siap atau gangguan (${response.status}): ${apiMsg}`;
            }
            const err = new Error(friendlyMsg);
            err.statusCode = response.status >= 400 && response.status < 600 ? 502 : 500;
            err.upstreamStatus = response.status;
            throw err;
        }

        if (!payload || payload.status !== 'success' || !Array.isArray(payload?.data?.vehicles)) {
            const err = new Error('Format respons API DEIPED tidak sesuai dokumentasi (status/data.vehicles tidak valid).');
            err.statusCode = 502;
            throw err;
        }

        return {
            endpoint,
            vehicles: payload.data.vehicles,
            hasMore: Boolean(payload.data.has_more),
            nextCursor: payload.data.next_cursor || null
        };
    } catch (error) {
        if (error.name === 'AbortError') {
            const err = new Error(`Koneksi ke API Ambulance DEIPED timeout setelah ${timeoutMs} ms.`);
            err.statusCode = 504;
            throw err;
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Deduplicate external vehicles by normalized plate number, keeping the highest valid `last_km`.
 */
function indexExternalVehiclesByPlate(apiVehicles) {
    const byPlate = new Map();
    const invalidEntries = [];

    for (const item of apiVehicles) {
        const normalizedPlate = normalizePlateNumber(item?.plate_number);
        const parsedKm = Number(item?.last_km);

        if (!normalizedPlate) {
            invalidEntries.push({
                externalId: item?.id ?? null,
                name: item?.name || '-',
                plateNumber: item?.plate_number || '',
                lastKm: item?.last_km ?? null,
                reason: 'Plat nomor kosong di data API'
            });
            continue;
        }

        if (!Number.isFinite(parsedKm) || parsedKm < 0) {
            invalidEntries.push({
                externalId: item?.id ?? null,
                name: item?.name || '-',
                plateNumber: item?.plate_number || '',
                lastKm: item?.last_km ?? null,
                reason: 'Nilai last_km tidak valid'
            });
            continue;
        }

        const cleanKm = Math.round(parsedKm);
        const existing = byPlate.get(normalizedPlate);
        if (!existing || cleanKm > existing.lastKm) {
            byPlate.set(normalizedPlate, {
                externalId: item.id,
                name: item.name || '-',
                plateNumber: item.plate_number,
                normalizedPlate,
                lastKm: cleanKm
            });
        }
    }

    return { byPlate, invalidEntries };
}

/**
 * Synchronize Ambulance last KM from external DEIPED `/ambulance/vehicles` API
 * into local Manajemen Aset `Vehicle.odometer` records, matching by normalized license plate.
 *
 * By default (`forceOverwrite = false`), odometer is only updated when API `last_km` is strictly greater
 * than Manajemen Aset's current odometer (`Math.max(vehicle.odometer, latestCompletedBooking.endKm)`),
 * respecting DEIPED's behavior where unverified trips can cause `last_km` to lag slightly behind actual KM.
 */
async function syncAmbulanceOdometers({
    dryRun = false,
    forceOverwrite = false,
    triggeredBy = 'manual',
    prismaClient = defaultPrisma,
    fetchImpl = globalThis.fetch,
    envSource = process.env
} = {}) {
    if (!dryRun && isSyncInProgress) {
        const err = new Error('Sinkronisasi KM Ambulance sedang berjalan. Tunggu beberapa detik lalu coba lagi.');
        err.statusCode = 409;
        throw err;
    }

    const cfg = getEnvConfig(envSource);
    if (!dryRun) isSyncInProgress = true;

    const startedAt = new Date().toISOString();

    try {
        const { endpoint, vehicles: apiVehicles } = await fetchExternalAmbulances({
            apiUrl: cfg.apiUrl,
            apiToken: cfg.apiToken,
            timeoutMs: cfg.timeoutMs,
            fetchImpl
        });

        const { byPlate: apiByPlate, invalidEntries } = indexExternalVehiclesByPlate(apiVehicles);

        const localVehicles = await prismaClient.vehicle.findMany({
            include: {
                bookings: {
                    where: { status: 'COMPLETED', endKm: { not: null } },
                    orderBy: { tripEndTime: 'desc' },
                    take: 1,
                    select: { endKm: true }
                }
            }
        });

        const localByPlate = new Map();
        for (const vehicle of localVehicles) {
            const norm = normalizePlateNumber(vehicle.plateNumber);
            if (!norm) continue;
            if (!localByPlate.has(norm)) localByPlate.set(norm, []);
            localByPlate.get(norm).push(vehicle);
        }

        const matchedResults = [];
        const unmatchedApiVehicles = [...invalidEntries];
        const matchedLocalIds = new Set();

        let updatedCount = 0;
        let upToDateCount = 0;
        let localAheadCount = 0;

        for (const [normPlate, apiItem] of apiByPlate.entries()) {
            const localMatches = localByPlate.get(normPlate);
            if (!localMatches || localMatches.length === 0) {
                unmatchedApiVehicles.push({
                    externalId: apiItem.externalId,
                    name: apiItem.name,
                    plateNumber: apiItem.plateNumber,
                    lastKm: apiItem.lastKm,
                    reason: 'Plat nomor belum terdaftar di Manajemen Aset'
                });
                continue;
            }

            for (const localVehicle of localMatches) {
                matchedLocalIds.add(localVehicle.id);
                const dbOdometer = localVehicle.odometer || 0;
                const bookingEndKm = localVehicle.bookings?.[0]?.endKm || 0;
                const currentOdometer = Math.max(dbOdometer, bookingEndKm);

                let action = 'up_to_date';
                let targetOdometer = currentOdometer;
                let willUpdate = false;

                if (apiItem.lastKm > currentOdometer) {
                    willUpdate = true;
                    targetOdometer = apiItem.lastKm;
                    action = dryRun ? 'will_update' : 'updated';
                    updatedCount += 1;
                } else if (forceOverwrite && apiItem.lastKm !== dbOdometer) {
                    willUpdate = true;
                    targetOdometer = apiItem.lastKm;
                    action = dryRun ? 'will_force_overwrite' : 'forced_overwrite';
                    updatedCount += 1;
                } else if (apiItem.lastKm === currentOdometer) {
                    action = 'up_to_date';
                    upToDateCount += 1;
                } else {
                    action = 'local_ahead';
                    localAheadCount += 1;
                }

                if (!dryRun && willUpdate) {
                    await prismaClient.vehicle.update({
                        where: { id: localVehicle.id },
                        data: { odometer: targetOdometer }
                    });
                }

                matchedResults.push({
                    vehicleId: localVehicle.id,
                    localName: localVehicle.name,
                    localType: localVehicle.type,
                    localPlateNumber: localVehicle.plateNumber,
                    externalId: apiItem.externalId,
                    externalName: apiItem.name,
                    externalPlateNumber: apiItem.plateNumber,
                    previousOdometer: currentOdometer,
                    apiLastKm: apiItem.lastKm,
                    newOdometer: willUpdate ? targetOdometer : currentOdometer,
                    deltaKm: apiItem.lastKm - currentOdometer,
                    action
                });
            }
        }

        const unmatchedLocalAmbulances = localVehicles
            .filter((v) => {
                const t = (v.type || '').toLowerCase();
                return (t.includes('ambulance') || t.includes('ambulans')) && !matchedLocalIds.has(v.id);
            })
            .map((v) => ({
                vehicleId: v.id,
                name: v.name,
                plateNumber: v.plateNumber,
                odometer: Math.max(v.odometer || 0, v.bookings?.[0]?.endKm || 0)
            }));

        const summary = {
            dryRun,
            forceOverwrite,
            endpoint,
            syncedAt: startedAt,
            triggeredBy,
            totalApiVehicles: apiVehicles.length,
            matchedCount: matchedResults.length,
            updatedCount,
            upToDateCount,
            localAheadCount,
            unmatchedApiCount: unmatchedApiVehicles.length,
            unmatchedLocalAmbulanceCount: unmatchedLocalAmbulances.length
        };

        if (!dryRun) {
            runtimeLastSync = {
                lastSyncAt: startedAt,
                lastSyncTrigger: triggeredBy,
                lastSyncSummary: summary,
                lastSyncError: null
            };
        }

        return {
            summary,
            matched: matchedResults,
            unmatchedApiVehicles,
            unmatchedLocalAmbulances
        };
    } catch (error) {
        if (!dryRun) {
            runtimeLastSync = {
                ...runtimeLastSync,
                lastSyncAt: startedAt,
                lastSyncTrigger: triggeredBy,
                lastSyncError: error.message
            };
        }
        throw error;
    } finally {
        if (!dryRun) isSyncInProgress = false;
    }
}

function isAmbulanceSyncConfigured(envSource = process.env) {
    const cfg = getEnvConfig(envSource);
    if (!cfg.apiUrl || !cfg.apiToken) return false;
    if (cfg.apiUrl.includes('domain-deiped-anda')) return false;
    return true;
}

/**
 * Scheduled job entry point: silently skips when DEIPED credentials are not configured in `.env`.
 */
async function runScheduledAmbulanceSync() {
    if (!isAmbulanceSyncConfigured()) return null;
    try {
        const result = await syncAmbulanceOdometers({ triggeredBy: 'scheduler' });
        console.log(
            `[AmbulanceSync] Scheduled KM sync done: matched=${result.summary.matchedCount}, updated=${result.summary.updatedCount}, unmatchedApi=${result.summary.unmatchedApiCount}`
        );
        const tripResult = await syncAmbulanceTrips({ triggeredBy: 'scheduler' });
        console.log(
            `[AmbulanceSync] Scheduled trips sync done: syncedTrips=${tripResult.syncedTrips}, mode=${tripResult.mode}`
        );
        return result;
    } catch (error) {
        console.error('[AmbulanceSync] Scheduled sync error:', error.message);
        return null;
    }
}

function parseOptionalDate(val) {
    if (!val) return null;
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
}

/**
 * Synchronize verified ambulance trips from DEIPED `/ambulance/vehicles` API
 * using incremental cursor pagination (`verified_since`, `verified_after_id`, `limit`).
 */
async function syncAmbulanceTrips({
    fullSync = false,
    triggeredBy = 'manual',
    prismaClient = defaultPrisma,
    fetchImpl = globalThis.fetch,
    envSource = process.env
} = {}) {
    const cfg = getEnvConfig(envSource);
    const syncState = await prismaClient.ambulanceSyncState.findUnique({
        where: { key: TRIP_SYNC_STATE_KEY }
    });

    const useIncremental = !fullSync && Boolean(syncState?.lastVerifiedSince);
    const localVehicles = await prismaClient.vehicle.findMany({
        select: { id: true, name: true, plateNumber: true, type: true }
    });
    const localByPlate = new Map();
    for (const v of localVehicles) {
        const norm = normalizePlateNumber(v.plateNumber);
        if (norm && !localByPlate.has(norm)) {
            localByPlate.set(norm, v);
        }
    }

    let cursorSince = useIncremental ? syncState.lastVerifiedSince.toISOString() : null;
    let cursorAfterId = null;
    let hasMore = true;
    let pagesFetched = 0;
    let syncedTrips = 0;
    let maxVerifiedAt = syncState?.lastVerifiedSince ? new Date(syncState.lastVerifiedSince) : null;
    const seenVehicles = new Set();

    while (hasMore) {
        const pageData = await fetchExternalAmbulances({
            apiUrl: cfg.apiUrl,
            apiToken: cfg.apiToken,
            timeoutMs: cfg.timeoutMs,
            fetchImpl,
            verifiedSince: useIncremental ? cursorSince : null,
            verifiedAfterId: useIncremental ? cursorAfterId : null,
            limit: useIncremental ? 200 : null
        });

        pagesFetched += 1;

        for (const extVeh of pageData.vehicles) {
            seenVehicles.add(extVeh.id || extVeh.plate_number || extVeh.name);
            const normPlate = normalizePlateNumber(extVeh.plate_number);
            const matchedLocal = normPlate ? localByPlate.get(normPlate) : null;
            const trips = Array.isArray(extVeh.trips) ? extVeh.trips : [];

            for (const trip of trips) {
                if (!trip?.id) continue;
                const startedAt = parseOptionalDate(trip.started_at);
                if (!startedAt) continue;

                const finishedAt = parseOptionalDate(trip.finished_at);
                const verifiedAt = parseOptionalDate(trip.verified_at);

                if (verifiedAt && (!maxVerifiedAt || verifiedAt.getTime() > maxVerifiedAt.getTime())) {
                    maxVerifiedAt = verifiedAt;
                }

                const startKmNum = Number.isFinite(Number(trip.start_km)) ? Math.round(Number(trip.start_km)) : 0;
                const endKmNum = trip.end_km !== null && trip.end_km !== undefined && Number.isFinite(Number(trip.end_km))
                    ? Math.round(Number(trip.end_km))
                    : null;
                const distanceKmNum = trip.distance_km !== null && trip.distance_km !== undefined && Number.isFinite(Number(trip.distance_km))
                    ? Math.round(Number(trip.distance_km))
                    : (endKmNum !== null ? Math.max(0, endKmNum - startKmNum) : null);

                const payload = {
                    externalVehicleId: extVeh.id ? String(extVeh.id) : null,
                    externalVehicleName: extVeh.name || null,
                    plateNumber: extVeh.plate_number || '-',
                    normalizedPlate: normPlate || '-',
                    vehicleId: matchedLocal ? matchedLocal.id : null,
                    driverName: trip.driver_name ? String(trip.driver_name).trim() : null,
                    serviceType: trip.service_type || 'lainnya',
                    startedAt,
                    finishedAt,
                    startKm: startKmNum,
                    endKm: endKmNum,
                    distanceKm: distanceKmNum,
                    pickupArea: trip.pickup_area || '',
                    destinationLabel: trip.destination_label || '',
                    destinationArea: trip.destination_area || '',
                    verifiedAt
                };

                await prismaClient.ambulanceTrip.upsert({
                    where: { externalTripId: String(trip.id) },
                    create: {
                        externalTripId: String(trip.id),
                        ...payload
                    },
                    update: payload
                });

                syncedTrips += 1;
            }
        }

        if (useIncremental && pageData.hasMore && pageData.nextCursor?.verified_since) {
            cursorSince = pageData.nextCursor.verified_since;
            cursorAfterId = pageData.nextCursor.verified_after_id || null;
            // Safety guard against infinite cursor loops
            if (pagesFetched >= 50) break;
        } else {
            hasMore = false;
        }
    }

    const totalCount = await prismaClient.ambulanceTrip.count();
    const now = new Date();

    await prismaClient.ambulanceSyncState.upsert({
        where: { key: TRIP_SYNC_STATE_KEY },
        create: {
            key: TRIP_SYNC_STATE_KEY,
            lastVerifiedSince: maxVerifiedAt,
            lastSyncedAt: now,
            totalTripsSynced: totalCount
        },
        update: {
            lastVerifiedSince: maxVerifiedAt || undefined,
            lastSyncedAt: now,
            totalTripsSynced: totalCount
        }
    });

    return {
        mode: useIncremental ? 'incremental' : 'full',
        triggeredBy,
        pagesFetched,
        vehiclesCount: seenVehicles.size,
        syncedTrips,
        totalStoredTrips: totalCount,
        lastVerifiedSince: maxVerifiedAt ? maxVerifiedAt.toISOString() : null,
        syncedAt: now.toISOString()
    };
}

function buildAmbulanceTripWhere({ vehicleId, normalizedPlate, serviceType, startDate, endDate, search } = {}) {
    const where = {};

    if (vehicleId) {
        const parsedId = parseInt(vehicleId, 10);
        if (!isNaN(parsedId)) {
            where.vehicleId = parsedId;
        }
    }
    if (normalizedPlate) {
        where.normalizedPlate = normalizePlateNumber(normalizedPlate);
    }
    if (serviceType && serviceType !== 'ALL') {
        where.serviceType = serviceType;
    }
    if (startDate || endDate) {
        where.startedAt = {};
        if (startDate) {
            const sd = new Date(startDate);
            if (!isNaN(sd.getTime())) where.startedAt.gte = sd;
        }
        if (endDate) {
            const ed = new Date(endDate);
            if (!isNaN(ed.getTime())) {
                ed.setHours(23, 59, 59, 999);
                where.startedAt.lte = ed;
            }
        }
    }
    if (search && String(search).trim()) {
        const q = String(search).trim();
        where.OR = [
            { externalVehicleName: { contains: q } },
            { plateNumber: { contains: q } },
            { driverName: { contains: q } },
            { pickupArea: { contains: q } },
            { destinationLabel: { contains: q } },
            { destinationArea: { contains: q } }
        ];
    }

    return where;
}

async function getAmbulanceTrips({
    vehicleId,
    normalizedPlate,
    serviceType,
    startDate,
    endDate,
    search,
    page = 1,
    limit = 25,
    prismaClient = defaultPrisma
} = {}) {
    const where = buildAmbulanceTripWhere({ vehicleId, normalizedPlate, serviceType, startDate, endDate, search });
    const safePage = Math.max(1, parseInt(page, 10) || 1);
    const safeLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 25));

    const [trips, total, aggregate, groupedTypes, distinctVehicles, syncState] = await Promise.all([
        prismaClient.ambulanceTrip.findMany({
            where,
            include: {
                vehicle: { select: { id: true, name: true, plateNumber: true } }
            },
            orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
            skip: (safePage - 1) * safeLimit,
            take: safeLimit
        }),
        prismaClient.ambulanceTrip.count({ where }),
        prismaClient.ambulanceTrip.aggregate({
            where,
            _sum: { distanceKm: true }
        }),
        prismaClient.ambulanceTrip.groupBy({
            by: ['serviceType'],
            where,
            _count: { _all: true }
        }),
        prismaClient.ambulanceTrip.findMany({
            distinct: ['normalizedPlate'],
            select: {
                vehicleId: true,
                externalVehicleName: true,
                plateNumber: true,
                normalizedPlate: true,
                vehicle: { select: { id: true, name: true, plateNumber: true } }
            },
            orderBy: { plateNumber: 'asc' }
        }),
        prismaClient.ambulanceSyncState.findUnique({
            where: { key: TRIP_SYNC_STATE_KEY }
        })
    ]);

    const byServiceType = {
        antar_pasien: 0,
        rujukan: 0,
        pulang_rawat: 0,
        jenazah: 0,
        lainnya: 0
    };
    for (const g of groupedTypes) {
        if (Object.prototype.hasOwnProperty.call(byServiceType, g.serviceType)) {
            byServiceType[g.serviceType] = g._count._all;
        } else {
            byServiceType.lainnya += g._count._all;
        }
    }

    return {
        trips,
        pagination: {
            total,
            page: safePage,
            limit: safeLimit,
            totalPages: Math.max(1, Math.ceil(total / safeLimit))
        },
        summary: {
            totalTrips: total,
            totalDistanceKm: aggregate._sum.distanceKm || 0,
            byServiceType
        },
        vehicles: distinctVehicles.map(v => ({
            normalizedPlate: v.normalizedPlate,
            plateNumber: v.vehicle?.plateNumber || v.plateNumber,
            name: v.vehicle?.name || v.externalVehicleName || 'Ambulance',
            vehicleId: v.vehicleId
        })),
        syncState: syncState ? {
            lastVerifiedSince: syncState.lastVerifiedSince,
            lastSyncedAt: syncState.lastSyncedAt,
            totalTripsSynced: syncState.totalTripsSynced
        } : null,
        configured: isAmbulanceSyncConfigured()
    };
}

const SERVICE_TYPE_LABELS = {
    antar_pasien: 'Antar Pasien',
    rujukan: 'Rujukan',
    pulang_rawat: 'Pulang Rawat',
    jenazah: 'Jenazah',
    lainnya: 'Lainnya'
};

async function exportAmbulanceTripsExcel({
    vehicleId,
    normalizedPlate,
    serviceType,
    startDate,
    endDate,
    search,
    prismaClient = defaultPrisma
} = {}) {
    const where = buildAmbulanceTripWhere({ vehicleId, normalizedPlate, serviceType, startDate, endDate, search });
    const trips = await prismaClient.ambulanceTrip.findMany({
        where,
        include: {
            vehicle: { select: { id: true, name: true, plateNumber: true } }
        },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }]
    });

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Riwayat Ambulance');

    sheet.columns = [
        { header: 'No', key: 'no', width: 6 },
        { header: 'Ambulance', key: 'vehicleName', width: 24 },
        { header: 'Plat Nomor', key: 'plateNumber', width: 15 },
        { header: 'Driver / Sopir', key: 'driverName', width: 22 },
        { header: 'Jenis Layanan', key: 'serviceType', width: 16 },
        { header: 'Waktu Berangkat', key: 'startedAt', width: 20 },
        { header: 'Waktu Kembali', key: 'finishedAt', width: 20 },
        { header: 'Area Jemput', key: 'pickupArea', width: 28 },
        { header: 'Tujuan', key: 'destinationLabel', width: 26 },
        { header: 'Area Tujuan', key: 'destinationArea', width: 28 },
        { header: 'KM Awal', key: 'startKm', width: 12 },
        { header: 'KM Akhir', key: 'endKm', width: 12 },
        { header: 'Jarak (KM)', key: 'distanceKm', width: 12 },
        { header: 'Diverifikasi', key: 'verifiedAt', width: 20 }
    ];

    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E40AF' }
    };

    const fmtDateTime = (d) => {
        if (!d) return '-';
        return new Date(d).toLocaleString('id-ID', {
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit'
        });
    };

    trips.forEach((t, idx) => {
        sheet.addRow({
            no: idx + 1,
            vehicleName: t.vehicle?.name || t.externalVehicleName || 'Ambulance',
            plateNumber: t.vehicle?.plateNumber || t.plateNumber,
            driverName: t.driverName || '-',
            serviceType: SERVICE_TYPE_LABELS[t.serviceType] || t.serviceType,
            startedAt: fmtDateTime(t.startedAt),
            finishedAt: fmtDateTime(t.finishedAt),
            pickupArea: t.pickupArea || '-',
            destinationLabel: t.destinationLabel || '-',
            destinationArea: t.destinationArea || '-',
            startKm: t.startKm,
            endKm: t.endKm ?? '-',
            distanceKm: t.distanceKm ?? '-',
            verifiedAt: fmtDateTime(t.verifiedAt)
        });
    });

    return workbook;
}

module.exports = {
    normalizePlateNumber,
    resolveAmbulanceEndpoint,
    maskToken,
    getPublicSyncStatus,
    fetchExternalAmbulances,
    indexExternalVehiclesByPlate,
    syncAmbulanceOdometers,
    syncAmbulanceTrips,
    getAmbulanceTrips,
    exportAmbulanceTripsExcel,
    isAmbulanceSyncConfigured,
    runScheduledAmbulanceSync
};
