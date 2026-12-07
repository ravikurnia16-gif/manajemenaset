const express = require('express');
const router = express.Router();
const { 
    getWhatsAppStatus, 
    logoutWhatsApp, 
    reinitializeWhatsApp,
    flushOutboxBasket,
    getOutboxMessages,
    getOutboxStats,
    deleteOutboxMessage,
    clearOutbox,
    listRecentChats,
    getChatMessages,
    sendChatMessageDirect
} = require('../services/whatsappService');
const { verifyToken } = require('../middleware/authMiddleware');

const { getRules, createRule, updateRule, deleteRule } = require('../controllers/whatsappRuleController');

// Custom middleware to check position
const authorizeKabidSarpras = (req, res, next) => {
    const pos = (req.user.position || '').toLowerCase();
    
    if (!pos.includes('kepala bidang sarana')) {
        return res.status(403).json({ error: 'Akses ditolak. Khusus Kepala Bidang Sarana.' });
    }
    next();
};

// Middleware untuk E-Office WhatsApp Web: Kepala Bidang Sarana & Admin Aset
const authorizeEOfficeWa = (req, res, next) => {
    const role = req.user.role || '';
    const pos = (req.user.position || '').toLowerCase();
    const allowed =
        role === 'SUPER_ADMIN' ||
        role === 'KABID_SARPRAS' ||
        role === 'ADMIN_ASET' ||
        pos.includes('kepala bidang sarana') ||
        pos.includes('manajemen aset') ||
        pos.includes('admin aset');
    if (!allowed) {
        return res.status(403).json({ error: 'Akses ditolak. Khusus Kepala Bidang Sarana dan Admin Aset.' });
    }
    next();
};

// --- E-OFFICE WHATSAPP WEB VIEW (KEPALA BIDANG SARANA & ADMIN ASET) ---
router.get('/web/status', verifyToken, authorizeEOfficeWa, (req, res) => {
    res.json(getWhatsAppStatus());
});

router.get('/web/chats', verifyToken, authorizeEOfficeWa, async (req, res) => {
    try {
        const result = await listRecentChats(req.query.limit || 30);
        res.json(result);
    } catch (error) {
        console.error('[WA Web] List chats error:', error.message);
        res.status(error.statusCode || 500).json({ error: error.message || 'Gagal memuat daftar chat WhatsApp' });
    }
});

router.get('/web/chats/:chatId/messages', verifyToken, authorizeEOfficeWa, async (req, res) => {
    try {
        const messages = await getChatMessages(req.params.chatId, req.query.limit || 30);
        res.json({ messages });
    } catch (error) {
        console.error('[WA Web] Get messages error:', error.message);
        res.status(error.statusCode || 500).json({ error: error.message || 'Gagal memuat pesan WhatsApp' });
    }
});

router.post('/web/chats/:chatId/send', verifyToken, authorizeEOfficeWa, async (req, res) => {
    try {
        const sent = await sendChatMessageDirect(req.params.chatId, req.body?.message);
        res.json({ success: true, message: sent });
    } catch (error) {
        console.error('[WA Web] Send message error:', error.message);
        res.status(error.statusCode || 500).json({ error: error.message || 'Gagal mengirim pesan WhatsApp' });
    }
});

router.post('/web/send-new', verifyToken, authorizeEOfficeWa, async (req, res) => {
    try {
        const { phone, message } = req.body || {};
        if (!phone || !String(phone).trim()) {
            return res.status(400).json({ error: 'Nomor WhatsApp tujuan wajib diisi.' });
        }
        const sent = await sendChatMessageDirect(phone, message);
        res.json({ success: true, message: sent });
    } catch (error) {
        console.error('[WA Web] Send new message error:', error.message);
        res.status(error.statusCode || 500).json({ error: error.message || 'Gagal mengirim pesan WhatsApp' });
    }
});

// --- OUTBOX / KERANJANG PESAN TERTUNDA ---
router.get('/outbox', verifyToken, authorizeKabidSarpras, (req, res) => {
    try {
        const stats = getOutboxStats();
        const limit = parseInt(req.query.limit) || 100;
        const messages = getOutboxMessages(limit);
        res.json({ stats, messages });
    } catch (error) {
        console.error('[WA Route] Get outbox error:', error);
        res.status(500).json({ error: 'Gagal mengambil data keranjang outbox' });
    }
});

router.post('/outbox/flush', verifyToken, authorizeKabidSarpras, async (req, res) => {
    try {
        const result = await flushOutboxBasket();
        res.json(result);
    } catch (error) {
        console.error('[WA Route] Flush outbox error:', error);
        res.status(500).json({ error: error.message || 'Gagal mengirim ulang pesan keranjang' });
    }
});

router.delete('/outbox/:id', verifyToken, authorizeKabidSarpras, (req, res) => {
    try {
        const success = deleteOutboxMessage(req.params.id);
        res.json({ success });
    } catch (error) {
        console.error('[WA Route] Delete outbox item error:', error);
        res.status(500).json({ error: 'Gagal menghapus pesan dari keranjang' });
    }
});

router.delete('/outbox', verifyToken, authorizeKabidSarpras, (req, res) => {
    try {
        const filter = req.query.filter || 'ALL';
        const success = clearOutbox(filter);
        res.json({ success });
    } catch (error) {
        console.error('[WA Route] Clear outbox error:', error);
        res.status(500).json({ error: 'Gagal membersihkan keranjang outbox' });
    }
});


// ... existing routes ...
router.get('/status', verifyToken, authorizeKabidSarpras, (req, res) => {
    const status = getWhatsAppStatus();
    res.json(status);
});

router.post('/logout', verifyToken, authorizeKabidSarpras, async (req, res) => {
    try {
        const result = await logoutWhatsApp();
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: 'Gagal logout' });
    }
});

router.post('/init', verifyToken, authorizeKabidSarpras, (req, res) => {
    const result = reinitializeWhatsApp();
    res.json(result);
});

router.get('/groups', verifyToken, authorizeKabidSarpras, async (req, res) => {
    try {
        const { getWhatsAppGroups } = require('../services/whatsappService');
        const groups = await getWhatsAppGroups();
        res.json(groups);
    } catch (error) {
        res.status(500).json({ error: 'Gagal mengambil daftar grup' });
    }
});

// Notification Rule Engine Routes
router.get('/rules', verifyToken, authorizeKabidSarpras, getRules);
router.post('/rules', verifyToken, authorizeKabidSarpras, createRule);
router.put('/rules/:id', verifyToken, authorizeKabidSarpras, updateRule);
router.delete('/rules/:id', verifyToken, authorizeKabidSarpras, deleteRule);

module.exports = router;
