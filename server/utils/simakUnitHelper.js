/**
 * Utilitas pemetaan & resolusi Unit asal SIMAK ke daftar Unit di database Manajemen Aset.
 * Tahan terhadap perbedaan kapitalisasi, spasi ("SMAIT" vs "SMA IT"), tanda hubung, maupun awalan "Unit ".
 */

const compactUnitKey = (value) =>
    String(value || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

const RAW_SIMAK_UNIT_ALIASES = [
    [['Unit TKIT-1', 'TKIT-1', 'TKIT 1'], ['TKIT 1 Dar el-Iman']],
    [['Unit TKIT-2', 'TKIT-2', 'TKIT 2'], ['TKIT 2 Dar el-Iman']],
    [['Unit TKIT-3', 'TKIT-3', 'TKIT 3'], ['TKIT 3 Dar el-Iman']],
    [['Unit MIT', 'MIT', 'MIT SAQU'], ['MIT SAQU Dar el-Iman']],
    [['Unit SDIT-1', 'SDIT-1', 'SDIT 1'], ['SDIT 1 Dar el-Iman']],
    [['Unit SDIT-2', 'SDIT-2', 'SDIT 2'], ['SDIT 2 Dar el-Iman']],
    [['Unit SDIT-3', 'SDIT-3', 'SDIT 3'], ['SDIT 3 Dar el-Iman']],
    [['SMPIT 50 Kota', 'Unit SMPIT 50 Kota', 'SMP 50 Kota', 'Unit SMP 50 Kota'], ['SMP IT Dar el Iman 50 Kota', 'SMPIT Dar el-Iman 50 Kota']],
    [['Unit SMPIT', 'SMPIT', 'Unit SMP', 'SMP', 'SMP IT', 'Unit SMP IT'], ['SMP IT Dar el-Iman Padang', 'SMPIT Dar el-Iman Padang', 'SMP IT Dar el-Iman', 'SMPIT Dar el-Iman']],
    [
        ['Unit SMAIT', 'SMAIT', 'Unit SMA', 'SMA', 'SMA IT', 'Unit SMA IT', 'SMA Dar el-Iman', 'SMAIT Dar el-Iman', 'SMA IT Dar el-Iman', 'SMAIT Dar el-Iman Padang', 'SMA IT Dar el-Iman Padang'],
        ['SMAIT Dar el-Iman', 'SMA IT Dar el-Iman', 'SMAIT Dar el-Iman Padang', 'SMA IT Dar el-Iman Padang', 'SMAIT', 'SMA IT', 'SMA']
    ],
    [['Bidang SDM', 'SDM'], ['Kantor Yayasan - Bidang SDM']],
    [['Bidang Keuangan', 'Keuangan'], ['Kantor Yayasan - Bidang Keuangan']],
    [['Bidang Pembangunan', 'Pembangunan'], ['Kantor Yayasan - Bidang Pembangunan']],
    [['Bidang IT', 'IT'], ['Kantor Yayasan - Bidang IT']],
    [['Bidang Sarana', 'Sarana', 'Bidang Sarpras', 'Sarpras'], ['Kantor Yayasan - Bidang Sarana']],
    [['K3'], ['Kantor Yayasan - K3']],
    [['Deiped', 'Dar el-Iman Peduli'], ['Dar el-Iman Peduli']],
    [['Unit Taud-Saqu', 'Taud-Saqu', 'TAUD SaQu'], ['TAUD SaQu Dar el-Iman']],
    [['Unit Pondok Pesantren Putra', 'Pondok Pesantren Putra', 'Ponpes Putra'], ['Pondok Pesantren Putra Dar el-Iman']],
    [['Unit Pondok Pesantren Putri', 'Pondok Pesantren Putri', 'Ponpes Putri'], ['Pondok Pesantren Putri Dar el-Iman']],
    [['Yayasan', 'Divisi Pendidikan', 'Kantor Yayasan'], ['Kantor Yayasan']]
];

const SIMAK_ALIAS_MAP = (() => {
    const map = new Map();
    for (const [keys, targets] of RAW_SIMAK_UNIT_ALIASES) {
        for (const k of keys) {
            map.set(compactUnitKey(k), targets);
        }
    }
    return map;
})();

const UNIT_FIELDS = ['unit', 'unit_name', 'unitName', 'nama_unit', 'unit_kerja', 'namaUnit', 'unitKerja', 'unitCode', 'unit_code'];

/**
 * Ekstrak string nama/kode unit dari payload API eksternal SIMAK.
 */
function extractRawSimakUnit(externalData = {}) {
    if (!externalData || typeof externalData !== 'object') return '';
    for (const key of UNIT_FIELDS) {
        const val = externalData[key];
        if (!val) continue;
        if (typeof val === 'string') {
            const cleaned = val.trim().replace(/\s+/g, ' ');
            if (cleaned) return cleaned;
        } else if (typeof val === 'object') {
            const nested = val.name || val.nama || val.unit || val.unit_name || val.title || val.label || val.code;
            if (typeof nested === 'string' && nested.trim()) {
                return nested.trim().replace(/\s+/g, ' ');
            }
        }
    }
    return '';
}

function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWordMatch(haystack, needle) {
    const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(needle.toLowerCase())}([^a-z0-9]|$)`, 'i');
    return pattern.test(String(haystack || ''));
}

/**
 * Cocokkan raw unit string dari SIMAK terhadap daftar unit di database.
 * @param {string} rawUnitName
 * @param {Array<{id: number, name: string, code?: string | null}>} units
 */
function matchUnitFromList(rawUnitName, units = []) {
    const list = Array.isArray(units) ? units : [];
    const raw = String(rawUnitName || '').trim().replace(/\s+/g, ' ');
    const stripped = raw.replace(/^Unit\s+/i, '').trim();

    if (raw) {
        const rawKey = compactUnitKey(raw);
        const strippedKey = compactUnitKey(stripped);

        // 1. Cek kecocokan persis pada kode unit atau nama yang dinormalisasi langsung dari input SIMAK
        for (const u of list) {
            if (u.code && (compactUnitKey(u.code) === rawKey || compactUnitKey(u.code) === strippedKey)) {
                return { unit: u, isFallback: false, rawUnitName: raw, matchedBy: 'exact-code' };
            }
            const dbKey = compactUnitKey(u.name);
            if (dbKey === rawKey || dbKey === strippedKey) {
                return { unit: u, isFallback: false, rawUnitName: raw, matchedBy: 'exact-name' };
            }
        }

        // 2. Bangun daftar kandidat kanonik berdasarkan alias mapping SIMAK
        const aliasTargets = SIMAK_ALIAS_MAP.get(rawKey) || SIMAK_ALIAS_MAP.get(strippedKey) || [];
        const fallbackClean = stripped.replace(/-/g, ' ').trim();
        const candidates = [...aliasTargets];
        if (fallbackClean && !candidates.some((c) => compactUnitKey(c) === compactUnitKey(fallbackClean))) {
            candidates.push(fallbackClean);
        }

        // 2a. Prioritaskan exact normalized name atau exact code terhadap tiap kandidat
        for (const cand of candidates) {
            const candKey = compactUnitKey(cand);
            if (!candKey) continue;
            const exact = list.find(
                (u) => compactUnitKey(u.name) === candKey || (u.code && compactUnitKey(u.code) === candKey)
            );
            if (exact) {
                return { unit: exact, isFallback: false, rawUnitName: raw, matchedBy: `alias-exact:${cand}` };
            }
        }

        // 2b. Lanjut ke word-boundary / compact substring matching sesuai urutan prioritas kandidat
        for (const cand of candidates) {
            const candKey = compactUnitKey(cand);
            if (!candKey) continue;

            // Untuk singkatan pendek (<= 4 huruf seperti "SMA", "MIT", "K3"), cek batas kata terlebih dahulu
            if (candKey.length <= 4) {
                const wordHit = list.find((u) => hasWordMatch(u.name, cand));
                if (wordHit) {
                    return { unit: wordHit, isFallback: false, rawUnitName: raw, matchedBy: `alias-word:${cand}` };
                }
            }

            const partialHit = list.find((u) => compactUnitKey(u.name).includes(candKey));
            if (partialHit) {
                return { unit: partialHit, isFallback: false, rawUnitName: raw, matchedBy: `alias-partial:${cand}` };
            }
        }
    }

    // 3. Fallback ke Kantor Yayasan (utamakan exact "Kantor Yayasan" sebelum sub-bidang)
    const fallbackUnit =
        list.find((u) => compactUnitKey(u.name) === 'kantoryayasan') ||
        list.find((u) => compactUnitKey(u.name).includes('kantoryayasan')) ||
        null;

    return {
        unit: fallbackUnit,
        isFallback: true,
        rawUnitName: raw,
        matchedBy: fallbackUnit ? 'fallback-yayasan' : 'none'
    };
}

/**
 * Resolusi unit user SIMAK langsung menggunakan PrismaClient.
 */
async function resolveSimakUnit(externalData, prismaClient) {
    const rawUnitName = extractRawSimakUnit(externalData);
    const units = await prismaClient.unit.findMany({
        select: { id: true, name: true, code: true },
        orderBy: { id: 'asc' }
    });
    return matchUnitFromList(rawUnitName, units);
}

module.exports = {
    compactUnitKey,
    extractRawSimakUnit,
    matchUnitFromList,
    resolveSimakUnit
};
