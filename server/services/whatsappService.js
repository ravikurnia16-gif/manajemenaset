const axios = require('axios');
const { Client, LocalAuth } = require('whatsapp-web.js');
const { formatPhoneForWA } = require('../utils/phoneFormatter');
const qrcode = require('qrcode');
const { PrismaClient } = require('@prisma/client');
const fs = require('fs');
const path = require('path');
const waOutboxService = require('./waOutboxService');
const prisma = new PrismaClient();

const WHATSAPP_API_URL = 'https://bidang-sarana-wawebjs.ltdh6w.easypanel.host/api/send-message';

// --- LOCAL WHATSAPP CLIENT STATE ---
let waClient = null;
let connectionStatus = 'DISCONNECTED'; // DISCONNECTED, SCAN_QR, CONNECTED
let qrCodeData = null;
let consecutiveErrors = 0;
const MAX_CONSECUTIVE_ERRORS = 5; // Auto-restart after this many failures

// Initialize WhatsApp Client
const initializeWhatsApp = () => {
    if (waClient) {
        waClient.destroy().catch(console.error);
    }
    
    // Hapus file lock sisa (jika browser sebelumnya crash)
    // Mencari secara rekursif karena SingletonLock mungkin ada di subfolder 'Default'
    const cleanLockFiles = (dir) => {
        try {
            if (!fs.existsSync(dir)) return;
            const items = fs.readdirSync(dir);
            for (const item of items) {
                const fullPath = path.join(dir, item);
                try {
                    const stat = fs.lstatSync(fullPath);
                    if (stat.isDirectory()) {
                        cleanLockFiles(fullPath);
                    } else if (item.startsWith('Singleton') || item === 'lockfile') {
                        fs.unlinkSync(fullPath);
                        console.log(`[WhatsApp Local] Menghapus sisa lockfile: ${fullPath}`);
                    }
                } catch (err) {
                    if (item.startsWith('Singleton') || item === 'lockfile') {
                        try { fs.unlinkSync(fullPath); } catch (e) {}
                    }
                }
            }
        } catch (error) {
            console.error('[WhatsApp Local] Error membersihkan lock files:', error.message);
        }
    };

    cleanLockFiles(path.join(process.cwd(), '.wwebjs_auth'));

    connectionStatus = 'INITIALIZING';
    qrCodeData = null;
    
    const puppeteerConfig = {
        headless: true,
        dumpio: false, // Diset false agar log Chromium (seperti dbus error) tidak memenuhi terminal
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-software-rasterizer',
            '--no-first-run',
            '--disable-extensions',
            '--disable-features=dbus',
            '--disable-breakpad',
            '--disable-crash-reporter',
            '--disable-background-networking',
            '--disable-background-timer-throttling',
            '--disable-backgrounding-occluded-windows',
            '--disable-ipc-flooding-protection',
            '--disable-renderer-backgrounding',
            '--no-zygote',
            '--disable-accelerated-2d-canvas'
        ]
    };

    // Gunakan Chromium sistem di Linux/Docker (wajib untuk server ARM)
    // ENV PUPPETEER_EXECUTABLE_PATH sudah di-set di Dockerfile
    if (process.env.PUPPETEER_EXECUTABLE_PATH) {
        puppeteerConfig.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
    } else if (process.platform === 'linux') {
        puppeteerConfig.executablePath = '/usr/bin/chromium';
    }

    console.log(`[WhatsApp Local] Chromium path: ${puppeteerConfig.executablePath || 'bundled'}`);
    console.log(`[WhatsApp Local] Platform: ${process.platform}, Arch: ${process.arch}`);

    waClient = new Client({
        authStrategy: new LocalAuth({
            dataPath: './.wwebjs_auth'
        }),
        puppeteer: puppeteerConfig,
        webVersionCache: {
            type: 'remote',
            remotePath: 'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.2412.54.html'
        }
    });

    waClient.on('qr', async (qr) => {
        if (connectionStatus !== 'SCAN_QR') {
            console.log('[WhatsApp Local] QR code ready to be scanned in settings/dashboard');
        }
        try {
            qrCodeData = await qrcode.toDataURL(qr); // Save base64 QR image
            connectionStatus = 'SCAN_QR';
        } catch (err) {
            console.error('Failed to generate QR data URL', err);
        }
    });

    waClient.on('ready', () => {
        console.log('[WhatsApp Local] Client is READY!');
        connectionStatus = 'CONNECTED';
        qrCodeData = null;
        // Otomatis kirim pesan yang tersimpan di Keranjang saat terhubung kembali!
        setTimeout(() => {
            flushOutboxBasket();
        }, 3000);
    });

    waClient.on('authenticated', () => {
        console.log('[WhatsApp Local] Authenticated');
    });

    waClient.on('auth_failure', msg => {
        console.error('[WhatsApp Local] Authentication failure', msg);
        connectionStatus = 'DISCONNECTED';
    });

    // Lightweight RAM-safe cache for recent chats & messages (max 80 chats, 40 msgs/chat)
    const recentChatCache = global.__waRecentChatCache || (global.__waRecentChatCache = new Map());
    const recentMsgCache = global.__waRecentMsgCache || (global.__waRecentMsgCache = new Map());

    const recordMessageToCache = (msg, fallbackName = null) => {
        try {
            const chatId = msg.fromMe ? (msg.to || msg.from) : msg.from;
            if (!chatId || chatId === 'status@broadcast') return;
            const isGroup = chatId.endsWith('@g.us');
            const ts = msg.timestamp || Math.floor(Date.now() / 1000);
            const body = msg.body || (msg.hasMedia ? `[Media: ${msg.type || 'file'}]` : '');
            const displayName = fallbackName || msg._data?.notifyName || msg.pushname || chatId.split('@')[0];

            const existing = recentChatCache.get(chatId);
            recentChatCache.set(chatId, {
                id: chatId,
                name: existing?.name && existing.name !== chatId.split('@')[0] ? existing.name : displayName,
                isGroup,
                unreadCount: msg.fromMe ? 0 : ((existing?.unreadCount || 0) + 1),
                timestamp: ts,
                lastMessage: String(body).slice(0, 120)
            });
            if (recentChatCache.size > 80) {
                const oldestKey = recentChatCache.keys().next().value;
                recentChatCache.delete(oldestKey);
            }

            const msgList = recentMsgCache.get(chatId) || [];
            const msgId = msg.id?._serialized || msg.id?.id || `${ts}_${Math.random().toString(36).slice(2, 7)}`;
            if (!msgList.some((m) => m.id === msgId)) {
                msgList.push({
                    id: msgId,
                    body,
                    fromMe: Boolean(msg.fromMe),
                    timestamp: ts,
                    author: msg._data?.notifyName || msg.author || '',
                    type: msg.type || 'chat',
                    hasMedia: Boolean(msg.hasMedia)
                });
                if (msgList.length > 40) msgList.shift();
                recentMsgCache.set(chatId, msgList);
            }
        } catch {}
    };

    waClient.on('message_create', (msg) => {
        recordMessageToCache(msg);
    });

    // AI BOT Message Listener
    waClient.on('message', async (msg) => {
        try {
            // Utility to get group ID easily
            if (msg.body.trim() === '/idgrup') {
                if (msg.from.endsWith('@g.us')) {
                    try {
                        const chat = await msg.getChat();
                        await msg.reply(`ID Grup "${chat.name}" adalah:\n*${msg.from}*\n\nMasukkan ID ini ke dalam pengaturan AI_ALLOWED_GROUPS (dipisahkan dengan koma jika lebih dari satu) agar Bot aktif di grup ini.`);
                    } catch (chatErr) {
                        console.warn('[WhatsApp Local] getChat() gagal untuk /idgrup:', chatErr.message || chatErr);
                        await msg.reply(`ID Grup ini adalah:\n*${msg.from}*`);
                    }
                }
                return;
            }

            let isAllowed = false;
            let groupName = null;
            let isPrivate = false;

            if (msg.from.endsWith('@g.us')) {
                // Group logic
                const settings = await prisma.setting.findUnique({ where: { id: 1 } });
                const allowedGroupsRaw = settings?.aiAllowedGroups || process.env.AI_ALLOWED_GROUPS || "";
                const allowedGroups = allowedGroupsRaw.split(',').map(g => g.trim());
                if (allowedGroups.includes(msg.from)) {
                    isAllowed = true;
                    // Safely get group name with fallback
                    try {
                        const chat = await msg.getChat();
                        groupName = chat.name || "Grup";
                    } catch (chatErr) {
                        console.warn('[WhatsApp Local] getChat() gagal saat ambil nama grup:', chatErr.message || chatErr);
                        groupName = "Grup"; // Fallback name
                    }
                }
            } else {
                // Private logic (Only check DB Phone)
                isPrivate = true;
                const allowedPrivateNames = ["Ravi Kurnia", "Ringgo Afriwansyah Putra", "Syafriyan", "Rian Yulianto", "Jeri Saputra", "Eldo Darjumeianto Putra"];
                
                const phone1 = msg.from.split('@')[0];
                const phone2 = phone1.replace(/^62/, '0');
                
                const dbUser = await prisma.user.findFirst({
                    where: { OR: [{ phone: phone1 }, { phone: phone2 }] }
                });
                
                if (dbUser && allowedPrivateNames.some(name => (dbUser.name || "").toLowerCase().includes(name.toLowerCase()))) {
                    isAllowed = true;
                }
            }

            if (!isAllowed) return; // Not an allowed group or person

            // 1. Dapatkan nama tampilan pengirim
            let senderDisplayName = "User";
            try {
                const contact = await msg.getContact();
                senderDisplayName = contact.name || contact.pushname || contact.shortName || msg._data?.notifyName || msg.pushname || "User";
            } catch (cErr) {
                senderDisplayName = msg._data?.notifyName || msg.pushname || "User";
            }

            // 2. Deteksi pesan yang di-reply / dirujuk oleh user
            let quotedInfo = null;
            let isReplyingToBot = false;
            if (msg.hasQuotedMsg) {
                try {
                    const qMsg = await msg.getQuotedMessage();
                    if (qMsg) {
                        let qSender = "User";
                        if (qMsg.fromMe) {
                            qSender = "Admin Sarpras (Bot)";
                            isReplyingToBot = true;
                        } else {
                            try {
                                const qContact = await qMsg.getContact();
                                qSender = qContact.name || qContact.pushname || qMsg._data?.notifyName || "User";
                            } catch (e) {
                                qSender = qMsg._data?.notifyName || "User";
                            }
                        }
                        // Deteksi jika pesan yang di-reply adalah Voice Note / Audio
                        let quotedAudio = null;
                        const isAudioVN = qMsg.hasMedia && (qMsg.type === 'ptt' || qMsg.type === 'audio');
                        if (isAudioVN) {
                            try {
                                console.log('[WhatsApp Local] Pesan yang di-reply adalah Voice Note/Audio. Mengunduh audio...');
                                const media = await qMsg.downloadMedia();
                                if (media && media.data) {
                                    quotedAudio = {
                                        mimetype: media.mimetype || 'audio/ogg',
                                        data: media.data
                                    };
                                    console.log(`[WhatsApp Local] Berhasil mengunduh media VN quoted (${quotedAudio.mimetype}, ${Math.round(quotedAudio.data.length / 1024)} KB).`);
                                }
                            } catch (mErr) {
                                console.warn('[WhatsApp Local] Gagal download media VN quoted:', mErr.message);
                            }
                        }

                        const rawQId = typeof qMsg.id === 'string'
                            ? qMsg.id
                            : (qMsg.id?._serialized || qMsg.id?.id || qMsg._data?.id?._serialized || qMsg._data?.id?.id);

                        quotedInfo = {
                            messageId: rawQId || null,
                            senderName: qSender,
                            body: qMsg.body || (isAudioVN ? "[Voice Note]" : (qMsg.hasMedia ? "[Media/Lampiran]" : "")),
                            isVoiceNote: isAudioVN,
                            audio: quotedAudio
                        };
                    }
                } catch (qErr) {
                    console.warn('[WhatsApp Local] Gagal mengambil quoted message via WA-Web:', qErr.message || qErr);
                }
            }

            // 3. Simpan setiap pesan grup WhatsApp yang aktif ke database (Retensi 90 hari)
            if (msg.from.endsWith('@g.us')) {
                const rawMsgId = typeof msg.id === 'string' 
                    ? msg.id 
                    : (msg.id?._serialized || msg.id?.id || msg._data?.id?._serialized || msg._data?.id?.id);
                const resolvedMessageId = rawMsgId || `${msg.from}_${msg.timestamp || Math.floor(Date.now() / 1000)}_${Math.random().toString(36).substring(2, 8)}`;

                try {
                    await prisma.groupChatMessage.upsert({
                        where: { messageId: resolvedMessageId },
                        update: {},
                        create: {
                            messageId: resolvedMessageId,
                            groupId: msg.from,
                            groupName: groupName,
                            senderJid: msg.author || msg.from,
                            senderName: senderDisplayName,
                            message: msg.body || (msg.hasMedia ? "[Media/Lampiran]" : ""),
                            isBot: false,
                            hasQuotedMsg: !!quotedInfo,
                            quotedMessageId: quotedInfo?.messageId || null,
                            quotedSenderName: quotedInfo?.senderName || null,
                            quotedBody: quotedInfo?.body || null,
                            createdAt: msg.timestamp ? new Date(msg.timestamp * 1000) : new Date()
                        }
                    });
                } catch (saveErr) {
                    // Abaikan jika tabel belum termigrasi di database remote
                    if (saveErr.code !== 'P2021') {
                        console.error('[WhatsApp Local] Error menyimpan pesan grup ke DB:', saveErr.message);
                    }
                }
            }

            // 4. Check trigger AI
            let shouldTrigger = false;
            let cleanMessage = msg.body;

            const triggerRegex = /\b(admin|min|\@admin)\b/i;
            const isMentioned = msg.mentionedIds && msg.mentionedIds.includes(waClient.info.wid._serialized);
            const isCodeCommand = msg.body && (msg.body.startsWith('/') || msg.body.startsWith('#'));
            
            // Trigger aktif jika: obrolan pribadi dengan staf berizin, memanggil admin/min, ditag @, format kode # / /, atau membalas pesan bot
            if (isPrivate || triggerRegex.test(msg.body) || isMentioned || isCodeCommand || isReplyingToBot) {
                shouldTrigger = true;
                if (!isCodeCommand && msg.body) {
                     cleanMessage = msg.body.replace(triggerRegex, '').trim();
                }
            }
            
            // Penanganan khusus jika me-reply Voice Note (VN)
            if (shouldTrigger && quotedInfo && quotedInfo.isVoiceNote) {
                if (!cleanMessage || cleanMessage.trim() === '') {
                    cleanMessage = "Tolong dengarkan dan proses pesan suara (Voice Note) yang saya reply ini.";
                }
            }
            
            if (shouldTrigger) {
                console.log(`[WhatsApp Local AI] Trigger matched for ${msg.from}. Generating response...`);
                
                // Safely send typing indicator (non-critical)
                try {
                    const chat = await msg.getChat();
                    await chat.sendStateTyping();
                } catch (typingErr) {
                    console.warn('[WhatsApp Local] sendStateTyping gagal (non-critical):', typingErr.message || typingErr);
                }

                // 5. Ambil riwayat chat grup dari database (dalam rentang 90 hari)
                let chatHistory = [];
                if (msg.from.endsWith('@g.us')) {
                    try {
                        const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
                        const dbMsgs = await prisma.groupChatMessage.findMany({
                            where: {
                                groupId: msg.from,
                                createdAt: { gte: ninetyDaysAgo }
                            },
                            orderBy: { createdAt: 'desc' },
                            take: 30
                        });

                        if (dbMsgs && dbMsgs.length > 0) {
                            // Urutkan kronologis dari yang terlama ke terbaru
                            chatHistory = dbMsgs.reverse().map(m => {
                                const timeStr = m.createdAt 
                                    ? new Date(m.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
                                    : "";
                                return {
                                    id: m.messageId,
                                    sender: m.isBot ? "Admin Sarpras (Bot)" : (m.senderName || "User"),
                                    body: m.message,
                                    isBot: m.isBot,
                                    timestamp: timeStr,
                                    quoted: m.hasQuotedMsg ? { sender: m.quotedSenderName, body: m.quotedBody } : null
                                };
                            });
                        }
                    } catch (histDbErr) {
                        console.warn('[WhatsApp Local] Fallback DB chat history:', histDbErr.message);
                    }
                }

                // Fallback ke WhatsApp Web jika riwayat DB belum ada
                if (chatHistory.length === 0) {
                    try {
                        const chat = await msg.getChat();
                        const fetchedMsgs = await chat.fetchMessages({ limit: 15 });
                        
                        if (fetchedMsgs && fetchedMsgs.length > 0) {
                            chatHistory = await Promise.all(fetchedMsgs.map(async (m) => {
                                let sName = "User";
                                if (m.fromMe) {
                                    sName = "Admin Sarpras (Bot)";
                                } else {
                                    sName = m._data?.notifyName || m.pushname || "";
                                    if (!sName) {
                                        try {
                                            const c = await m.getContact();
                                            sName = c.name || c.pushname || c.shortName || c.number || "User";
                                        } catch (e) {
                                            sName = "User";
                                        }
                                    }
                                }
                                
                                const timeStr = m.timestamp 
                                    ? new Date(m.timestamp * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
                                    : "";

                                return {
                                    id: m.id?._serialized || null,
                                    sender: sName,
                                    body: m.body ? m.body.trim() : "",
                                    isBot: m.fromMe,
                                    timestamp: timeStr
                                };
                            }));

                            // Filter out empty messages, commands like /idgrup
                            chatHistory = chatHistory.filter(h => h.body && h.body !== '/idgrup');
                        }
                    } catch (histErr) {
                        console.warn('[WhatsApp Local] Warning fetching chat history from WA-Web:', histErr.message || histErr);
                    }
                }

                const senderJid = msg.author || msg.from;
                const aiService = require('./aiService');
                const response = await aiService.generateChatResponse(
                    cleanMessage || msg.body, 
                    isPrivate ? null : groupName, 
                    senderJid,
                    chatHistory,
                    senderDisplayName,
                    quotedInfo
                );

                if (response && typeof response === 'object' && response.media) {
                    const { MessageMedia } = require('whatsapp-web.js');
                    const media = new MessageMedia(response.media.mimetype, response.media.buffer, response.media.filename);
                    exports.sendMessage(msg.from, response.text, { media: media, quotedMessageId: msg.id._serialized });
                    console.log(`[WhatsApp Local AI] Queued AI reply (with Document) to ${msg.from}`);
                } else {
                    exports.sendMessage(msg.from, response, { quotedMessageId: msg.id._serialized });
                    console.log(`[WhatsApp Local AI] Queued AI reply to ${msg.from}`);
                }

                // 6. Simpan respons balasan Bot ke database agar alur percakapan tersambung
                if (msg.from.endsWith('@g.us')) {
                    try {
                        const botReplyText = typeof response === 'object' && response?.text ? response.text : (typeof response === 'string' ? response : '');
                        if (botReplyText) {
                            await prisma.groupChatMessage.create({
                                data: {
                                    messageId: `bot_${Date.now()}_${Math.random().toString(36).substr(2, 7)}`,
                                    groupId: msg.from,
                                    groupName: groupName,
                                    senderJid: waClient?.info?.wid?._serialized || 'bot@c.us',
                                    senderName: 'Admin Sarpras (Bot)',
                                    message: botReplyText,
                                    isBot: true,
                                    hasQuotedMsg: true,
                                    quotedMessageId: (typeof msg.id === 'string' ? msg.id : (msg.id?._serialized || msg.id?.id || null)),
                                    quotedSenderName: senderDisplayName,
                                    quotedBody: msg.body || '',
                                    createdAt: new Date()
                                }
                            });
                        }
                    } catch (botSaveErr) {
                        if (botSaveErr.code !== 'P2021') {
                            console.warn('[WhatsApp Local] Gagal menyimpan pesan bot ke DB:', botSaveErr.message);
                        }
                    }
                }
                
                // Reset error counter on success
                consecutiveErrors = 0;
            }
        } catch (error) {
            consecutiveErrors++;
            console.error(`[WhatsApp Local AI] Error handling message (${consecutiveErrors}/${MAX_CONSECUTIVE_ERRORS}):`, error.message || error);
            
            // Auto-restart WhatsApp client if too many consecutive errors
            if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
                console.warn('[WhatsApp Local] Terlalu banyak error berturut-turut. Auto-restart dalam 10 detik...');
                consecutiveErrors = 0;
                setTimeout(() => {
                    console.log('[WhatsApp Local] Menjalankan auto-restart...');
                    initializeWhatsApp();
                }, 10000);
            }
        }
    });

    waClient.on('disconnected', (reason) => {
        console.log('[WhatsApp Local] Client was disconnected', reason);
        connectionStatus = 'DISCONNECTED';
        qrCodeData = null;
    });

    console.log('[WhatsApp Local] Initializing client...');
    waClient.initialize().catch(err => {
        console.error('[WhatsApp Local] Failed to initialize:', err.message || err);
        connectionStatus = 'DISCONNECTED';
        
        // If it's a Target closed error or similar severe protocol error, it might be corrupted session
        if (err.message && err.message.includes('Target closed')) {
            console.warn('[WhatsApp Local] Target closed error detected. Auth session might be corrupted. Deleting .wwebjs_auth...');
            try {
                fs.rmSync(path.join(process.cwd(), '.wwebjs_auth'), { recursive: true, force: true });
                console.log('[WhatsApp Local] .wwebjs_auth folder deleted. Will try to reinitialize in 10 seconds...');
                setTimeout(initializeWhatsApp, 10000);
            } catch (rmErr) {
                console.error('[WhatsApp Local] Failed to delete .wwebjs_auth:', rmErr.message);
            }
        }
    });
};

// Start initialization automatically
initializeWhatsApp();

// --- EXPOSED METHODS FOR API ---
const getWhatsAppStatus = () => {
    return {
        status: connectionStatus,
        qr: qrCodeData
    };
};

const getWhatsAppGroups = async () => {
    if (!waClient || connectionStatus !== 'CONNECTED') return [];
    try {
        let groups = [];
        try {
            const chats = await waClient.getChats();
            groups = chats
                .filter(c => c.isGroup)
                .map(g => ({ id: g.id._serialized, name: g.name }));
        } catch (err) {
            console.warn('[WhatsApp Local] getChats() failed, falling back to getContacts():', err.message || err);
            try {
                const contacts = await waClient.getContacts();
                groups = contacts
                    .filter(c => c.isGroup || (c.id && c.id.server === 'g.us'))
                    .map(g => ({ id: g.id._serialized, name: g.name || g.pushname || g.number || 'Unnamed Group' }));
            } catch (contactErr) {
                console.warn('[WhatsApp Local] getContacts() juga gagal:', contactErr.message || contactErr);
                // Return empty rather than crash
            }
        }
        return groups;
    } catch (error) {
        console.error('[WhatsApp Local] Error getting groups:', error.message || error);
        return [];
    }
}

exports.getWhatsAppStatus = getWhatsAppStatus;
exports.getWhatsAppGroups = getWhatsAppGroups;

exports.logoutWhatsApp = async () => {
    if (waClient && connectionStatus === 'CONNECTED') {
        await waClient.logout();
        connectionStatus = 'DISCONNECTED';
        qrCodeData = null;
        // Re-initialize to get a new QR code after logging out
        setTimeout(initializeWhatsApp, 2000); 
    }
    return { status: 'DISCONNECTED' };
};

exports.reinitializeWhatsApp = () => {
    initializeWhatsApp();
    return { status: 'INITIALIZING' };
};


// --- STAGGERED QUEUE SYSTEM ---
let messageQueue = [];
let isProcessing = false;
let lastSentTime = 0;
const MIN_INTERVAL = 1500; // Minimum 1.5 seconds global interval

/**
 * Worker that processes the queue one by one with mandatory delays
 */
const processQueue = async () => {
    if (isProcessing || messageQueue.length === 0) return;

    isProcessing = true;
    console.log(`[WhatsApp Queue] Starting output worker. ${messageQueue.length} message(s) pending.`);

    while (messageQueue.length > 0) {
        // Enforce Global Minimum Interval
        const now = Date.now();
        const timeSinceLast = now - lastSentTime;
        if (timeSinceLast < MIN_INTERVAL) {
            const waitTime = MIN_INTERVAL - timeSinceLast;
            await new Promise(r => setTimeout(r, waitTime));
        }

        const { phoneNumber, message, options, resolve, reject } = messageQueue.shift();

        try {
            let formattedPhone = phoneNumber;
            if (!phoneNumber.includes('@')) {
                formattedPhone = formatPhoneForWA(phoneNumber);
            }
            
            // MAIN LANE (Local whatsapp-web.js)
            let sentLocally = false;
            if (connectionStatus === 'CONNECTED' && waClient) {
                try {
                    // wa-web.js format uses @c.us for numbers, but group uses @g.us
                    let waWebJsPhone = formattedPhone.includes('@') ? formattedPhone : `${formattedPhone}@c.us`;
                    
                    // Jika pesan ke nomor pribadi (bukan grup), validasi dan ambil ID WhatsApp resmi (LID / JID)
                    if (!waWebJsPhone.includes('@g.us')) {
                        try {
                            const numberId = await waClient.getNumberId(formattedPhone);
                            if (numberId && numberId._serialized) {
                                waWebJsPhone = numberId._serialized;
                            } else {
                                console.warn(`[WhatsApp Local] Nomor ${formattedPhone} tidak ditemukan di database WhatsApp.`);
                            }
                        } catch (nidErr) {
                            console.warn(`[WhatsApp Local] Gagal getNumberId untuk ${formattedPhone}:`, nidErr.message);
                        }
                    }

                    // JIKA pesan kosong dari AI, ganti dengan fallback
                    const finalMessage = (!message || message.trim() === '') 
                        ? "Maaf, tidak ada data spesifik yang bisa dirangkum atau AI mengembalikan respon kosong."
                        : message;

                    await waClient.sendMessage(waWebJsPhone, finalMessage, options || {});
                    console.log(`[WhatsApp Local] Sent success to ${waWebJsPhone}`);
                    sentLocally = true;
                } catch (localErr) {
                    console.error(`[WhatsApp Local Error] Failed to send to ${formattedPhone}, falling back to Backup Lane. Error:`, localErr.message);
                }
            }

            // BACKUP LANE (External API)
            if (!sentLocally) {
                console.log(`[WhatsApp Backup] Using external API for ${formattedPhone}...`);
                await axios.post(WHATSAPP_API_URL, {
                    number: formattedPhone,
                    message: message || "Data kosong."
                }, {
                    headers: { 'Content-Type': 'application/json' }
                });
            }

            lastSentTime = Date.now(); // Update last success time
            resolve({ status: 'sent', lane: sentLocally ? 'local' : 'backup' });
        } catch (error) {
            const errorMsg = error.response?.data?.message || error.message;
            console.error(`[WhatsApp Error] Target: ${phoneNumber} | Msg: ${errorMsg}`);
            lastSentTime = Date.now(); // Also update on failure to avoid spamming the API
            // Simpan ke Keranjang Outbox agar pesan tidak hilang dan otomatis terkirim kembali saat WA terhubung
            waOutboxService.addToOutbox(phoneNumber, message, options, `Gagal pengiriman: ${errorMsg}`);
            resolve(null);
        }

        // 3. Stagger: Add a small delay (2s to 4s) if more items exist
        if (messageQueue.length > 0) {
            const staggerMs = Math.floor(Math.random() * (4000 - 2000 + 1)) + 2000;
            await new Promise(r => setTimeout(r, staggerMs));
        }
    }

    isProcessing = false;
    console.log('[WhatsApp Queue] Worker finished. Queue empty.');
};

// --- OUTBOX BASKET FLUSH WORKER ---
let isFlushingOutbox = false;

/**
 * Mengirimkan ulang seluruh pesan yang tertampung di Keranjang saat WhatsApp terhubung kembali
 */
const flushOutboxBasket = async () => {
    if (isFlushingOutbox) {
        console.log('[WhatsApp Outbox] flushOutboxBasket sedang berjalan, abaikan panggilan ganda.');
        return { success: false, reason: 'ALREADY_RUNNING' };
    }
    if (connectionStatus !== 'CONNECTED' || !waClient) {
        console.log(`[WhatsApp Outbox] flushOutboxBasket ditunda. Status koneksi WhatsApp: ${connectionStatus}`);
        return { success: false, reason: 'NOT_CONNECTED' };
    }

    const pending = waOutboxService.getPendingMessages();
    if (!pending || pending.length === 0) {
        return { success: true, processed: 0 };
    }

    isFlushingOutbox = true;
    console.log(`[WhatsApp Outbox] WhatsApp terhubung! Mulai mengirim ${pending.length} pesan tertunda dari Keranjang...`);

    let successCount = 0;
    try {
        for (const item of pending) {
            // Pastikan koneksi WA masih aktif di tengah proses loop
            if (connectionStatus !== 'CONNECTED' || !waClient) {
                console.warn('[WhatsApp Outbox] Koneksi WA terputus kembali di tengah pemrosesan keranjang. Menunda sisa pesan.');
                break;
            }

            waOutboxService.markAsSending(item.id);

            try {
                let formattedPhone = item.phoneNumber;
                if (!item.phoneNumber.includes('@')) {
                    formattedPhone = formatPhoneForWA(item.phoneNumber);
                }
                let waWebJsPhone = formattedPhone.includes('@') ? formattedPhone : `${formattedPhone}@c.us`;

                if (!waWebJsPhone.includes('@g.us')) {
                    try {
                        const numberId = await waClient.getNumberId(formattedPhone);
                        if (numberId && numberId._serialized) {
                            waWebJsPhone = numberId._serialized;
                        }
                    } catch (nidErr) {
                        console.warn(`[WhatsApp Outbox] getNumberId warning for ${formattedPhone}:`, nidErr.message);
                    }
                }

                const finalMessage = (!item.message || item.message.trim() === '') 
                    ? "Data kosong."
                    : item.message;

                await waClient.sendMessage(waWebJsPhone, finalMessage, item.options || {});
                waOutboxService.markAsSent(item.id, 'LOCAL');
                successCount++;
                console.log(`[WhatsApp Outbox] [BERHASIL] Pesan keranjang ID: ${item.id} terkirim ke ${waWebJsPhone}`);
            } catch (err) {
                console.error(`[WhatsApp Outbox] [GAGAL] Pesan keranjang ID: ${item.id} ke ${item.phoneNumber}:`, err.message);
                waOutboxService.markAsFailed(item.id, err.message);
            }

            // Jeda aman acak antar pesan keranjang (2.5 - 4.5 detik) agar tidak diblokir WhatsApp
            const delayMs = Math.floor(Math.random() * 2000) + 2500;
            await new Promise(r => setTimeout(r, delayMs));
        }
    } finally {
        isFlushingOutbox = false;
        console.log(`[WhatsApp Outbox] Selesai memproses keranjang. Berhasil: ${successCount} dari ${pending.length}`);
    }

    return { success: true, processed: successCount, total: pending.length };
};

// Auto-check outbox basket every 60 seconds if connected
setInterval(() => {
    if (connectionStatus === 'CONNECTED' && waClient && !isFlushingOutbox) {
        const pending = waOutboxService.getPendingMessages();
        if (pending.length > 0) {
            console.log(`[WhatsApp Outbox] Auto-check: ${pending.length} pesan tertunda ditemukan di Keranjang. Menjalankan pengiriman...`);
            flushOutboxBasket();
        }
    }
}, 60000);

/**
 * Public sendMessage function:
 * Jika WA Web sedang tidak terhubung, pesan otomatis disimpan ke Keranjang Outbox.
 * Ketika WA Web terhubung kembali, pesan otomatis terkirim.
 */
exports.sendMessage = (phoneNumber, message, options = {}) => {
    if (!phoneNumber) return Promise.resolve(null);

    // JIKA WHATSAPP WEB SEDANG TIDAK TERHUBUNG:
    // Simpan pesan ke Keranjang Outbox agar tidak hilang dan dikirim saat terhubung kembali
    if (connectionStatus !== 'CONNECTED' || !waClient) {
        console.log(`[WhatsApp Outbox] WhatsApp Web sedang tidak terhubung (${connectionStatus}). Pesan ke ${phoneNumber} disimpan ke Keranjang Outbox.`);
        const outboxItem = waOutboxService.addToOutbox(
            phoneNumber,
            message,
            options,
            `WhatsApp Web tidak terhubung (Status: ${connectionStatus})`
        );
        return Promise.resolve({ status: 'queued_in_basket', outboxId: outboxItem.id });
    }

    // JIKA CONNECTED: Antrekan ke in-memory queue normal untuk pengiriman langsung
    messageQueue.push({ 
        phoneNumber, 
        message, 
        options,
        resolve: (data) => { /* Background resolve */ }, 
        reject: (err) => { /* Background reject */ } 
    });

    // Fire and forget processing
    processQueue();
    
    // Resolve immediately for caller
    return Promise.resolve({ status: 'queued' });
};

exports.flushOutboxBasket = flushOutboxBasket;
exports.getOutboxMessages = (limit) => waOutboxService.getAllMessages(limit);
exports.getOutboxStats = () => waOutboxService.getOutboxStats();
exports.deleteOutboxMessage = (id) => waOutboxService.deleteFromOutbox(id);
exports.clearOutbox = (filter) => waOutboxService.clearOutbox(filter);
/**
 * Trigger a dynamic WA Notification based on rules
 */
exports.triggerWaNotification = async (eventType, data = {}) => {
    try {
        const { PrismaClient } = require('@prisma/client');
        const prisma = new PrismaClient();
        
        // Cek tabel apakah ada
        const rules = await prisma.notificationRule.findMany({
            where: { eventName: eventType, isActive: true }
        });

        for (const rule of rules) {
            if (!rule.targetGroup) continue;

            let finalMessage = rule.messageTpl;
            // Replace templates, e.g. [NAMA] -> data.nama
            for (const key in data) {
                const regex = new RegExp(`\\[${key}\\]`, 'g');
                finalMessage = finalMessage.replace(regex, data[key] || '');
            }

            console.log(`[WA Rule Engine] Firing event ${eventType} to ${rule.targetGroup}`);
            // Menggunakan queue untuk menghindari spamming
            exports.sendMessage(rule.targetGroup, finalMessage);
        }
    } catch (error) {
        // Abaikan jika tabel belum ada (saat migrasi belum push)
        if (error.code === 'P2021' || error.message.includes('does not exist')) {
            console.log(`[WA Rule Engine] Tabel belum ada, abaikan event ${eventType}`);
        } else {
            console.error('[WA Rule Engine] Error:', error.message);
        }
    }
};

/**
 * Membersihkan riwayat chat grup WhatsApp yang berumur lebih dari batas retensi (default 90 hari).
 * Menjalankan rolling window: saat memasuki hari ke-91, pesan hari ke-1 akan terhapus.
 * @param {number} retentionDays - Jumlah hari retensi (default: 90)
 * @returns {Promise<number>} - Jumlah pesan yang dibersihkan
 */
exports.pruneOldGroupChatMessages = async (retentionDays = 90) => {
    try {
        const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
        const result = await prisma.groupChatMessage.deleteMany({
            where: {
                createdAt: { lt: cutoffDate }
            }
        });
        console.log(`[WhatsApp Prune] Berhasil membersihkan ${result.count} pesan grup yang berumur > ${retentionDays} hari (sebelum ${cutoffDate.toISOString()}).`);
        return result.count;
    } catch (err) {
        if (err.code === 'P2021' || (err.message && err.message.includes('does not exist'))) {
            console.log('[WhatsApp Prune] Tabel GroupChatMessage belum tersedia di database.');
            return 0;
        }
        console.error('[WhatsApp Prune] Gagal membersihkan pesan chat lama:', err.message);
        return 0;
    }
};

exports.listRecentChats = async (limit = 30) => {
    if (connectionStatus !== 'CONNECTED' || !waClient) {
        return { connected: false, status: connectionStatus, chats: [] };
    }
    const maxItems = Math.min(50, Math.max(1, parseInt(limit, 10) || 30));
    let chatList = [];

    // 1. Coba waClient.getChats()
    try {
        const allChats = await waClient.getChats();
        if (Array.isArray(allChats) && allChats.length > 0) {
            chatList = allChats
                .slice()
                .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
                .slice(0, maxItems)
                .map((c) => ({
                    id: c.id?._serialized || '',
                    name: c.name || c.id?.user || 'Chat',
                    isGroup: Boolean(c.isGroup),
                    unreadCount: c.unreadCount || 0,
                    timestamp: c.timestamp || 0,
                    lastMessage: c.lastMessage?.body
                        ? String(c.lastMessage.body).slice(0, 120)
                        : (c.lastMessage?.hasMedia ? '[Media]' : '')
                }));
        }
    } catch (err) {
        console.warn('[WA Web] getChats() failed, trying Store.Chat fallback:', err.message || err);
    }

    // 2. Fallback langsung ke Store.Chat di pupPage (per-item try/catch agar Meta AI / newsletter tidak menggagalkan semua)
    if (chatList.length === 0 && waClient.pupPage) {
        try {
            const storeChats = await waClient.pupPage.evaluate((lim) => {
                let models = [];
                if (window.Store?.Chat?.getModelsArray) {
                    models = window.Store.Chat.getModelsArray();
                } else if (window.Store?.Chat?._models) {
                    const raw = window.Store.Chat._models;
                    if (Array.isArray(raw)) models = raw;
                    else if (typeof raw.values === 'function') models = Array.from(raw.values());
                    else models = Object.values(raw);
                }
                const out = [];
                for (const c of models) {
                    try {
                        const cid = c?.id?._serialized;
                        if (!cid || cid === 'status@broadcast' || cid.endsWith('@newsletter')) continue;
                        const msgs = c.msgs?.getModelsArray ? c.msgs.getModelsArray() : [];
                        const last = msgs.length > 0 ? msgs[msgs.length - 1] : null;
                        out.push({
                            id: cid,
                            name: c.formattedTitle || c.name || c.contact?.pushname || c.id?.user || 'Chat',
                            isGroup: Boolean(c.isGroup || c.id?.server === 'g.us'),
                            unreadCount: c.unreadCount || 0,
                            timestamp: c.t || 0,
                            lastMessage: last?.body ? String(last.body).slice(0, 120) : (last?.type && last.type !== 'chat' ? `[${last.type}]` : '')
                        });
                    } catch {}
                }
                return out.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, lim);
            }, maxItems);
            if (Array.isArray(storeChats) && storeChats.length > 0) {
                chatList = storeChats;
            }
        } catch (storeErr) {
            console.warn('[WA Web] Store.Chat fallback failed:', storeErr.message || storeErr);
        }
    }

    // 2b. Fallback DOM #pane-side jika Store.Chat tidak terekspose
    if (chatList.length === 0 && waClient.pupPage) {
        try {
            const domChats = await waClient.pupPage.evaluate((lim) => {
                const items = Array.from(document.querySelectorAll('#pane-side [role="listitem"], #pane-side [data-testid="cell-frame-container"]'));
                const out = [];
                for (const el of items.slice(0, lim)) {
                    try {
                        const titleEl = el.querySelector('span[title]');
                        const name = titleEl?.getAttribute('title') || '';
                        if (!name) continue;
                        const spans = Array.from(el.querySelectorAll('span[title]'));
                        const lastMsg = spans.length > 1 ? (spans[spans.length - 1].getAttribute('title') || '') : '';
                        out.push({
                            id: `dom:${name}`,
                            name,
                            isGroup: false,
                            unreadCount: 0,
                            timestamp: Math.floor(Date.now() / 1000) - out.length,
                            lastMessage: lastMsg.slice(0, 120)
                        });
                    } catch {}
                }
                return out;
            }, maxItems);
            if (Array.isArray(domChats) && domChats.length > 0) {
                chatList = domChats;
            }
        } catch {}
    }

    // 3. Fallback ke getContacts() jika Store.Chat juga kosong
    if (chatList.length === 0) {
        try {
            const contacts = await waClient.getContacts();
            chatList = (contacts || [])
                .filter((c) => c && c.id?._serialized && c.id._serialized !== 'status@broadcast' && (c.isGroup || c.isMyContact || c.id.server === 'g.us'))
                .slice(0, maxItems)
                .map((c) => ({
                    id: c.id._serialized,
                    name: c.name || c.pushname || c.number || c.id.user || 'Kontak',
                    isGroup: Boolean(c.isGroup || c.id.server === 'g.us'),
                    unreadCount: 0,
                    timestamp: 0,
                    lastMessage: ''
                }));
        } catch (contactErr) {
            console.warn('[WA Web] getContacts() fallback failed:', contactErr.message || contactErr);
        }
    }

    // 4. Gabungkan dengan cache pesan masuk/keluar & riwayat GroupChatMessage di DB
    const mergedMap = new Map();
    for (const c of chatList) {
        if (c.id) mergedMap.set(c.id, c);
    }
    const cacheMap = global.__waRecentChatCache;
    if (cacheMap) {
        for (const [cid, c] of cacheMap.entries()) {
            const prev = mergedMap.get(cid);
            if (!prev || (c.timestamp || 0) >= (prev.timestamp || 0)) {
                mergedMap.set(cid, {
                    ...(prev || {}),
                    ...c,
                    name: (prev?.name && prev.name !== cid.split('@')[0]) ? prev.name : c.name
                });
            }
        }
    }
    if (mergedMap.size < maxItems) {
        try {
            const dbGroups = await prisma.groupChatMessage.findMany({
                distinct: ['groupId'],
                orderBy: { createdAt: 'desc' },
                take: 20,
                select: { groupId: true, groupName: true, message: true, createdAt: true }
            });
            for (const g of dbGroups) {
                if (g.groupId && !mergedMap.has(g.groupId)) {
                    mergedMap.set(g.groupId, {
                        id: g.groupId,
                        name: g.groupName || g.groupId.split('@')[0],
                        isGroup: true,
                        unreadCount: 0,
                        timestamp: Math.floor(new Date(g.createdAt).getTime() / 1000),
                        lastMessage: String(g.message || '').slice(0, 120)
                    });
                }
            }
        } catch {}
    }

    const finalChats = Array.from(mergedMap.values())
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
        .slice(0, maxItems);

    console.log(`[WA Web] listRecentChats returned ${finalChats.length} chats`);
    return {
        connected: true,
        status: connectionStatus,
        chats: finalChats
    };
};

async function resolveRealChatId(rawChatId) {
    const idStr = String(rawChatId || '').trim();
    if (!idStr.startsWith('dom:')) return idStr;
    const chatName = idStr.slice(4).trim();
    if (!chatName) return idStr;

    // 1. Jika nama berupa nomor telepon (mis. "+62 813-7420-0666")
    const digitsOnly = chatName.replace(/\D/g, '');
    if (digitsOnly.length >= 9 && /^[+\d\s-]+$/.test(chatName)) {
        const normalized = digitsOnly.startsWith('0')
            ? `62${digitsOnly.slice(1)}`
            : digitsOnly.startsWith('8')
                ? `62${digitsOnly}`
                : digitsOnly;
        return `${normalized}@c.us`;
    }

    // 2. Cari lewat waClient.getContacts()
    try {
        const contacts = await waClient.getContacts();
        const lower = chatName.toLowerCase();
        const found = (contacts || []).find((c) => {
            if (!c?.id?._serialized) return false;
            const candidates = [c.name, c.pushname, c.shortName].filter(Boolean).map((s) => String(s).toLowerCase().trim());
            return candidates.includes(lower);
        });
        if (found) return found.id._serialized;
    } catch {}

    // 3. Cari lewat Store.Chat jika tersedia
    if (waClient.pupPage) {
        try {
            const widFromStore = await waClient.pupPage.evaluate((targetName) => {
                const arr = window.Store?.Chat?.getModelsArray ? window.Store.Chat.getModelsArray() : [];
                const lower = targetName.toLowerCase();
                const hit = arr.find((c) => {
                    const n = String(c?.formattedTitle || c?.name || c?.contact?.name || c?.contact?.pushname || '').toLowerCase().trim();
                    return n === lower;
                });
                return hit?.id?._serialized || null;
            }, chatName);
            if (widFromStore) return widFromStore;
        } catch {}
    }

    return idStr;
}

exports.getChatMessages = async (chatId, limit = 30) => {
    if (connectionStatus !== 'CONNECTED' || !waClient) {
        throw Object.assign(new Error('WhatsApp Web belum terhubung.'), { statusCode: 400 });
    }
    const maxMsgs = Math.min(60, Math.max(1, parseInt(limit, 10) || 30));
    const resolvedId = await resolveRealChatId(chatId);

    if (!resolvedId.startsWith('dom:')) {
        try {
            const chat = await waClient.getChatById(resolvedId);
            if (chat) {
                const msgs = await chat.fetchMessages({ limit: maxMsgs });
                return (msgs || []).map((m) => ({
                    id: m.id?._serialized || m.id?.id || String(m.timestamp),
                    body: m.body || (m.hasMedia ? `[Media: ${m.type || 'file'}]` : ''),
                    fromMe: Boolean(m.fromMe),
                    timestamp: m.timestamp || 0,
                    author: m._data?.notifyName || m.author || '',
                    type: m.type || 'chat',
                    hasMedia: Boolean(m.hasMedia)
                }));
            }
        } catch (err) {
            console.warn('[WA Web] getChatById/fetchMessages failed, trying Store.Chat fallback:', err.message || err);
        }

        if (waClient.pupPage) {
            try {
                const storeMsgs = await waClient.pupPage.evaluate(async (cid, lim) => {
                    let c = window.Store?.Chat?.get ? window.Store.Chat.get(cid) : null;
                    if (!c && window.Store?.WidFactory?.createWid && window.Store?.FindChat?.findOrCreateLatestChat) {
                        try {
                            const wid = window.Store.WidFactory.createWid(cid);
                            const found = await window.Store.FindChat.findOrCreateLatestChat(wid);
                            c = found?.chat || found || null;
                        } catch {}
                    }
                    if (!c) return [];
                    let arr = c.msgs?.getModelsArray ? c.msgs.getModelsArray() : [];
                    if (arr.length < lim && window.Store?.ConversationMsgs?.loadEarlierMsgs) {
                        try {
                            await window.Store.ConversationMsgs.loadEarlierMsgs(c);
                            arr = c.msgs?.getModelsArray ? c.msgs.getModelsArray() : arr;
                        } catch {}
                    }
                    const out = [];
                    for (const m of arr.slice(-lim)) {
                        try {
                            out.push({
                                id: m.id?._serialized || m.id?.id || String(m.t || Date.now()),
                                body: m.body || (m.type && m.type !== 'chat' ? `[${m.type}]` : ''),
                                fromMe: Boolean(m.id?.fromMe),
                                timestamp: m.t || 0,
                                author: m.notifyName || m.author?.user || '',
                                type: m.type || 'chat',
                                hasMedia: Boolean(m.type && m.type !== 'chat')
                            });
                        } catch {}
                    }
                    return out;
                }, resolvedId, maxMsgs);
                if (Array.isArray(storeMsgs) && storeMsgs.length > 0) {
                    return storeMsgs;
                }
            } catch (storeErr) {
                console.warn('[WA Web] Store.Chat messages fallback failed:', storeErr.message || storeErr);
            }
        }
    }

    // Fallback DOM: klik chat di #pane-side lalu baca isi pesan dari #main
    if (waClient.pupPage) {
        try {
            const targetName = String(chatId || '').startsWith('dom:')
                ? String(chatId).slice(4).trim()
                : resolvedId.split('@')[0];

            const clicked = await waClient.pupPage.evaluate((nameToFind) => {
                const items = Array.from(document.querySelectorAll('#pane-side [role="listitem"], #pane-side [data-testid="cell-frame-container"]'));
                const lower = nameToFind.toLowerCase();
                for (const el of items) {
                    const titleEl = el.querySelector('span[title]');
                    const title = String(titleEl?.getAttribute('title') || '').trim();
                    if (title && (title.toLowerCase() === lower || title.toLowerCase().includes(lower))) {
                        el.scrollIntoView({ block: 'nearest' });
                        el.click();
                        return true;
                    }
                }
                return false;
            }, targetName);

            if (clicked) {
                await new Promise((r) => setTimeout(r, 650));
                const domMsgs = await waClient.pupPage.evaluate((lim) => {
                    const nodes = Array.from(document.querySelectorAll('#main div[data-id], #main .message-in, #main .message-out'));
                    const seen = new Set();
                    const out = [];
                    for (const node of nodes.slice(-lim * 2)) {
                        try {
                            const dataId = node.getAttribute('data-id') || '';
                            if (dataId && seen.has(dataId)) continue;
                            const isOut = node.classList.contains('message-out') || Boolean(node.querySelector('.message-out')) || dataId.startsWith('true_');
                            const isIn = node.classList.contains('message-in') || Boolean(node.querySelector('.message-in')) || dataId.startsWith('false_');
                            if (!isOut && !isIn) continue;

                            const textNodes = Array.from(node.querySelectorAll('span.selectable-text, div.selectable-text'));
                            const body = textNodes.map((n) => n.innerText || n.textContent || '').join('\n').trim();
                            if (!body) continue;

                            if (dataId) seen.add(dataId);
                            let ts = Math.floor(Date.now() / 1000);
                            const pre = node.querySelector('[data-pre-plain-text]')?.getAttribute('data-pre-plain-text') || '';
                            const mDate = pre.match(/\[(\d{1,2})[:.](\d{2}),?\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})\]/);
                            if (mDate) {
                                const yr = mDate[5].length === 2 ? `20${mDate[5]}` : mDate[5];
                                const parsed = new Date(`${yr}-${mDate[4].padStart(2, '0')}-${mDate[3].padStart(2, '0')}T${mDate[1].padStart(2, '0')}:${mDate[2]}:00`);
                                if (!isNaN(parsed.getTime())) ts = Math.floor(parsed.getTime() / 1000);
                            }

                            out.push({
                                id: dataId || `dom_${out.length}_${ts}`,
                                body,
                                fromMe: isOut,
                                timestamp: ts,
                                author: '',
                                type: 'chat',
                                hasMedia: false
                            });
                        } catch {}
                    }
                    return out.slice(-lim);
                }, maxMsgs);

                if (Array.isArray(domMsgs) && domMsgs.length > 0) {
                    return domMsgs;
                }
            }
        } catch (domErr) {
            console.warn('[WA Web] DOM messages fallback failed:', domErr.message || domErr);
        }
    }

    const msgCacheMap = global.__waRecentMsgCache;
    if (msgCacheMap && (msgCacheMap.has(resolvedId) || msgCacheMap.has(chatId))) {
        return (msgCacheMap.get(resolvedId) || msgCacheMap.get(chatId)).slice(-maxMsgs);
    }

    if (String(resolvedId).endsWith('@g.us')) {
        try {
            const dbMsgs = await prisma.groupChatMessage.findMany({
                where: { groupId: resolvedId },
                orderBy: { createdAt: 'desc' },
                take: maxMsgs
            });
            return dbMsgs.reverse().map((m) => ({
                id: m.messageId || String(m.id),
                body: m.message || '',
                fromMe: Boolean(m.isBot),
                timestamp: Math.floor(new Date(m.createdAt).getTime() / 1000),
                author: m.senderName || '',
                type: 'chat',
                hasMedia: false
            }));
        } catch {}
    }

    return [];
};

exports.sendChatMessageDirect = async (chatId, message) => {
    if (connectionStatus !== 'CONNECTED' || !waClient) {
        throw Object.assign(new Error('WhatsApp Web belum terhubung.'), { statusCode: 400 });
    }
    if (!chatId || !message || !String(message).trim()) {
        throw Object.assign(new Error('Pesan tidak boleh kosong.'), { statusCode: 400 });
    }
    let targetId = await resolveRealChatId(chatId);

    if (targetId.startsWith('dom:') && waClient.pupPage) {
        const targetName = targetId.slice(4).trim();
        const clicked = await waClient.pupPage.evaluate((nameToFind) => {
            const items = Array.from(document.querySelectorAll('#pane-side [role="listitem"], #pane-side [data-testid="cell-frame-container"]'));
            const lower = nameToFind.toLowerCase();
            for (const el of items) {
                const titleEl = el.querySelector('span[title]');
                const title = String(titleEl?.getAttribute('title') || '').trim();
                if (title && (title.toLowerCase() === lower || title.toLowerCase().includes(lower))) {
                    el.click();
                    return true;
                }
            }
            return false;
        }, targetName);

        if (!clicked) {
            throw Object.assign(new Error(`Chat "${targetName}" tidak ditemukan di WhatsApp Web.`), { statusCode: 404 });
        }
        await new Promise((r) => setTimeout(r, 400));
        const inputBox = await waClient.pupPage.$('#main footer div[contenteditable="true"]');
        if (!inputBox) {
            throw Object.assign(new Error('Kolom input pesan WhatsApp Web tidak ditemukan.'), { statusCode: 500 });
        }
        await inputBox.focus();
        await waClient.pupPage.keyboard.type(String(message).trim());
        await waClient.pupPage.keyboard.press('Enter');
        return {
            id: `dom_sent_${Date.now()}`,
            chatId: targetId,
            body: String(message).trim(),
            fromMe: true,
            timestamp: Math.floor(Date.now() / 1000)
        };
    }

    if (!targetId.includes('@')) {
        let digits = targetId.replace(/\D/g, '');
        if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
        else if (digits.startsWith('8')) digits = `62${digits}`;
        targetId = `${digits}@c.us`;
    }
    const sent = await waClient.sendMessage(targetId, String(message).trim());
    return {
        id: sent?.id?._serialized || String(Date.now()),
        chatId: targetId,
        body: String(message).trim(),
        fromMe: true,
        timestamp: Math.floor(Date.now() / 1000)
    };
};
