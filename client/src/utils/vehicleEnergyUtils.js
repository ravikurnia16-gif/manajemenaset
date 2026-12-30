export const VEHICLE_FUEL_OPTIONS = [
    { value: 'Pertalite', label: 'Pertalite' },
    { value: 'Pertamax', label: 'Pertamax' },
    { value: 'Solar', label: 'Solar' },
    { value: 'Dexlite', label: 'Dexlite' },
    { value: 'Listrik', label: 'Listrik (EV / Baterai)' }
];

/**
 * Check whether a vehicle or fuelType string uses electric power ("Listrik").
 * @param {object|string|null|undefined} vehicleOrFuelType
 * @returns {boolean}
 */
export function isElectricVehicle(vehicleOrFuelType) {
    const raw = typeof vehicleOrFuelType === 'object' && vehicleOrFuelType !== null
        ? vehicleOrFuelType.fuelType
        : vehicleOrFuelType;
    return String(raw || '').trim().toLowerCase().includes('listrik');
}

/**
 * Extract an integer percentage (0..100) from values like "85%", "85", or 85.
 * @param {string|number|null|undefined} value
 * @returns {number|null}
 */
export function parseBatteryPercent(value) {
    if (value === null || value === undefined || value === '') return null;
    const cleaned = String(value).replace('%', '').trim();
    if (!/^\d+$/.test(cleaned)) return null;
    const pct = parseInt(cleaned, 10);
    if (Number.isNaN(pct) || pct < 0 || pct > 100) return null;
    return pct;
}

/**
 * Sanitize user input for battery percentage (0..100 integer string).
 * @param {string|number} rawValue
 * @returns {string}
 */
export function sanitizeBatteryPercentInput(rawValue) {
    const digits = String(rawValue ?? '').replace(/\D/g, '');
    if (digits === '') return '';
    const clamped = Math.min(100, Math.max(0, parseInt(digits, 10)));
    return String(clamped);
}

/**
 * Normalize display metadata for BBM level or EV battery percentage.
 * @param {string|number|null|undefined} rawCondition
 * @param {object|string|boolean} vehicleOrElectric
 */
export function getEnergyConditionMeta(rawCondition, vehicleOrElectric = false) {
    const isElectric = typeof vehicleOrElectric === 'boolean'
        ? vehicleOrElectric
        : isElectricVehicle(vehicleOrElectric);

    if (rawCondition === null || rawCondition === undefined || rawCondition === '') {
        return null;
    }

    const pct = parseBatteryPercent(rawCondition);
    if (isElectric || pct !== null) {
        if (pct !== null) {
            const tier = pct < 25 ? 'LOW' : pct <= 50 ? 'MEDIUM' : 'HIGH';
            return {
                isElectric: true,
                percent: pct,
                tier,
                label: `${pct}%`,
                statusLabel: tier === 'LOW' ? 'Rendah' : tier === 'MEDIUM' ? 'Sedang' : 'Cukup',
                badgeClass: tier === 'LOW'
                    ? 'bg-red-100 text-red-600'
                    : tier === 'MEDIUM'
                        ? 'bg-amber-100 text-amber-600'
                        : 'bg-green-100 text-green-600'
            };
        }

        const upper = String(rawCondition).trim().toUpperCase();
        const label = upper === 'LOW' ? '< 25%' : upper === 'MEDIUM' ? '25% - 50%' : '> 50%';
        return {
            isElectric: true,
            percent: null,
            tier: upper,
            label,
            statusLabel: upper === 'LOW' ? 'Rendah' : upper === 'MEDIUM' ? 'Sedang' : 'Cukup',
            badgeClass: upper === 'LOW'
                ? 'bg-red-100 text-red-600'
                : upper === 'MEDIUM'
                    ? 'bg-amber-100 text-amber-600'
                    : 'bg-green-100 text-green-600'
        };
    }

    const upper = String(rawCondition).trim().toUpperCase();
    const label = upper === 'LOW' ? '< 1/4' : upper === 'MEDIUM' ? '1/4 - 1/2' : '> 1/2';
    return {
        isElectric: false,
        percent: null,
        tier: upper,
        label,
        statusLabel: upper === 'LOW' ? 'Rendah' : upper === 'MEDIUM' ? 'Sedang' : 'Cukup',
        badgeClass: upper === 'LOW'
            ? 'bg-red-100 text-red-600'
            : upper === 'MEDIUM'
                ? 'bg-amber-100 text-amber-600'
                : 'bg-green-100 text-green-600'
    };
}
