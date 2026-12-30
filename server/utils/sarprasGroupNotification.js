const whatsappService = require('../services/whatsappService');

const SARPRAS_ADMIN_GROUP_JID = process.env.SARPRAS_ADMIN_GROUP_WA_ID || '120363430180910684@g.us';

/**
 * Send a WhatsApp notification once to the central Sarpras Admin / Kepala Bidang Sarana group.
 * @param {string} message
 * @param {object} [options]
 */
async function sendToSarprasGroup(message, options = {}) {
    if (!SARPRAS_ADMIN_GROUP_JID || !message) return null;
    try {
        return await whatsappService.sendMessage(SARPRAS_ADMIN_GROUP_JID, message, options);
    } catch (err) {
        console.error(`[Sarpras Group WA] Gagal mengirim pesan ke grup ${SARPRAS_ADMIN_GROUP_JID}:`, err.message);
        return null;
    }
}

/**
 * Deliver the same WhatsApp notification to personal recipient phones (deduplicated)
 * AND exactly once to the central Sarpras Admin group.
 * Always sends to the group even if no personal recipient phone is available.
 * @param {Array<string|{phone?: string}>|string|{phone?: string}|null} recipients
 * @param {string} message
 * @param {object} [options]
 */
async function notifyUsersAndSarprasGroup(recipients, message, options = {}) {
    if (!message) return;

    const sentPhones = new Set();
    const list = Array.isArray(recipients) ? recipients : (recipients ? [recipients] : []);
    const minDigits = typeof options.minPhoneLength === 'number' ? options.minPhoneLength : 7;

    for (const item of list) {
        const rawPhone = typeof item === 'string' ? item : item?.phone;
        const phone = String(rawPhone || '').trim();
        if (!phone || phone === '-' || phone === '08' || sentPhones.has(phone)) continue;
        if (!phone.includes('@') && phone.length < minDigits) continue;

        sentPhones.add(phone);
        try {
            await whatsappService.sendMessage(phone, message, options);
        } catch (err) {
            console.error(`[Sarpras WA] Gagal kirim ke ${phone}:`, err.message);
        }
    }

    if (!sentPhones.has(SARPRAS_ADMIN_GROUP_JID)) {
        await sendToSarprasGroup(message, options);
    }
}

module.exports = {
    SARPRAS_ADMIN_GROUP_JID,
    sendToSarprasGroup,
    notifyUsersAndSarprasGroup
};
