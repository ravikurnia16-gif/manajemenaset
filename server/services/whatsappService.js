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
            if (!chatId || chatId === 'status@broadcast' || chatId.endsWith('@newsletter')) return;
            const isGroup = chatId.endsWith('@g.us');
            const ts = msg.timestamp || Math.floor(Date.now() / 1000);
            const hasMedia = Boolean(msg.hasMedia || msg._data?.directPath);
            const mType = msg.type || 'chat';
            const body = hasMedia
                ? (msg.caption || msg._data?.caption || `[Media: ${mType}]`)
                : (msg.body || msg.caption || msg._data?.pollName || msg._data?.eventName || (mType === 'revoked' ? 'Pesan ini dihapus' : ''));
            const peerHint = msg.fromMe ? null : (msg._data?.notifyName || msg.pushname);

            const existing = recentChatCache.get(chatId);
            const rawUser = chatId.split('@')[0];
            const bestName = fallbackName
                || (existing?.name && existing.name !== rawUser ? existing.name : null)
                || peerHint
                || rawUser;

            recentChatCache.set(chatId, {
                id: chatId,
                name: bestName,
                isGroup,
                unreadCount: msg.fromMe ? 0 : ((existing?.unreadCount || 0) + 1),
                timestamp: ts,
                lastMessage: String(body || '').slice(0, 120)
            });
            if (recentChatCache.size > 80) {
                const oldestKey = recentChatCache.keys().next().value;
                recentChatCache.delete(oldestKey);
            }

            const msgList = recentMsgCache.get(chatId) || [];
            const msgId = msg.id?._serialized || msg.id?.id || `${ts}_${Math.random().toString(36).slice(2, 7)}`;
            const rawAuthor = msg._data?.notifyName || (typeof msg.author === 'string' ? msg.author : msg.author?.user) || '';
            if (!msgList.some((m) => m.id === msgId)) {
                msgList.push({
                    id: msgId,
                    body: String(body || ''),
                    fromMe: Boolean(msg.fromMe),
                    timestamp: ts,
                    author: msg.fromMe ? '' : String(rawAuthor),
                    type: mType,
                    hasMedia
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

// Helpers for bounded & race-free Puppeteer / WA Web operations
const getDomWidMap = () => global.__waDomWidMap || (global.__waDomWidMap = new Map());

const withTimeout = (promise, ms, label = 'operation') => {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms);
        })
    ]).finally(() => clearTimeout(timer));
};

let domOpQueue = Promise.resolve();
const runDomSerialized = (fn) => {
    const next = domOpQueue.then(fn, fn);
    domOpQueue = next.catch(() => {});
    return next;
};

async function clickPaneSideChat(pupPage, candidateNames) {
    const targets = (Array.isArray(candidateNames) ? candidateNames : [candidateNames])
        .map((s) => String(s || '').trim())
        .filter(Boolean);
    if (targets.length === 0 || !pupPage) return { clicked: false, matchedTitle: '', alreadyOpen: false };

    const evalRes = await withTimeout(pupPage.evaluate((names) => {
        const cleanDigits = (v) => String(v || '').replace(/\D/g, '');
        const lowerNames = names.map((n) => n.toLowerCase());
        const targetDigits = names
            .map((n) => cleanDigits(n))
            .filter((d) => d.length >= 8)
            .map((d) => d.slice(-9));

        const headerText = String(
            document.querySelector('#main header span[title]')?.getAttribute('title') ||
            document.querySelector('#main header')?.innerText ||
            ''
        ).toLowerCase();

        const isMatch = (title, exactOnly) => {
            const tl = title.toLowerCase().trim();
            if (!tl) return false;
            if (lowerNames.includes(tl)) return true;
            if (!exactOnly && lowerNames.some((n) => tl.includes(n) || (n.length >= 4 && n.includes(tl)))) {
                return true;
            }
            const td = cleanDigits(title);
            if (td.length >= 8 && targetDigits.some((d) => td.endsWith(d))) return true;
            return false;
        };

        const alreadyOpen = Boolean(headerText && isMatch(headerText.split('\n')[0], false));

        document.querySelectorAll('[data-wa-chat-target]').forEach((n) => n.removeAttribute('data-wa-chat-target'));
        const items = Array.from(document.querySelectorAll('#pane-side [role="listitem"], #pane-side [data-testid="cell-frame-container"], #pane-side [role="row"]'));

        let matchedEl = null;
        let matchedTitle = '';
        for (const exactOnly of [true, false]) {
            for (const el of items) {
                const titleEl = el.querySelector('span[title]') || el.querySelector('[dir="auto"]');
                const title = String(titleEl?.getAttribute?.('title') || titleEl?.textContent || '').trim();
                if (title && isMatch(title, exactOnly)) {
                    matchedEl = el;
                    matchedTitle = title;
                    break;
                }
            }
            if (matchedEl) break;
        }

        if (!matchedEl) {
            return { clicked: false, matchedTitle: '', alreadyOpen };
        }

        matchedEl.scrollIntoView({ block: 'center' });
        const clickTarget = matchedEl.querySelector('[data-testid="cell-frame-container"], span[title], [role="gridcell"]') || matchedEl;
        clickTarget.setAttribute('data-wa-chat-target', '1');
        if (!alreadyOpen) {
            matchedEl.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
            matchedEl.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
            matchedEl.click();
            if (clickTarget !== matchedEl) clickTarget.click();
        }
        return { clicked: true, matchedTitle, alreadyOpen };
    }, targets), 2000, 'DOM click target');

    if (evalRes.clicked && !evalRes.alreadyOpen) {
        try {
            await withTimeout(pupPage.click('[data-wa-chat-target="1"]'), 800, 'pupPage click');
        } catch {}
    }

    return evalRes;
}

const mergeUniqueMessages = (primaryMsgs = [], extraMsgs = [], limit = 60) => {
    const merged = [];
    const seenIds = new Set();

    const pushSafe = (m) => {
        if (!m) return;
        const body = String(m.body || '').trim();
        if (!body) return;
        const id = m.id ? String(m.id) : '';
        if (id && seenIds.has(id)) return;
        const ts = Number(m.timestamp) || 0;
        const dupRecent = merged.some((existing) =>
            Boolean(existing.fromMe) === Boolean(m.fromMe) &&
            String(existing.body || '').trim() === body &&
            Math.abs((Number(existing.timestamp) || 0) - ts) <= 2
        );
        if (dupRecent) return;
        if (id) seenIds.add(id);
        merged.push({
            id: id || `msg_${merged.length}_${ts}`,
            body,
            fromMe: Boolean(m.fromMe),
            timestamp: ts,
            author: typeof m.author === 'string' ? m.author : String(m.author?.user || ''),
            type: m.type || 'chat',
            hasMedia: Boolean(m.hasMedia)
        });
    };

    for (const m of primaryMsgs) pushSafe(m);
    for (const m of extraMsgs) pushSafe(m);

    merged.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    return merged.slice(-limit);
};

exports.listRecentChats = async (limit = 30) => {
    if (connectionStatus !== 'CONNECTED' || !waClient) {
        return { connected: false, status: connectionStatus, chats: [] };
    }
    const maxItems = Math.min(50, Math.max(1, parseInt(limit, 10) || 30));
    const domWidMap = getDomWidMap();
    let chatList = [];

    // 1. Baca langsung dari WAWebCollections.Chat (v1.34+) atau Store.Chat (legacy) di RAM browser (<30ms, tanpa network hang)
    if (waClient.pupPage) {
        try {
            const storeChats = await withTimeout(waClient.pupPage.evaluate((lim) => {
                const collections = typeof window.require === 'function' ? window.require('WAWebCollections') : null;
                const chatCol = collections?.Chat || window.Store?.Chat || null;
                if (!chatCol) return [];

                let models = [];
                if (typeof chatCol.getModelsArray === 'function') {
                    models = chatCol.getModelsArray();
                } else if (chatCol._models) {
                    const raw = chatCol._models;
                    if (Array.isArray(raw)) models = raw;
                    else if (typeof raw.values === 'function') models = Array.from(raw.values());
                    else models = Object.values(raw);
                }

                const mediaTypes = new Set(['image', 'video', 'document', 'sticker', 'ptt', 'audio']);
                const out = [];
                for (const c of models) {
                    try {
                        const cid = c?.id?._serialized;
                        if (!cid || cid === 'status@broadcast' || cid.endsWith('@newsletter') || cid.endsWith('@broadcast')) continue;

                        const contact = (!c.formattedTitle && !c.name && collections?.Contact?.get)
                            ? collections.Contact.get(c.id)
                            : c.contact;

                        const name =
                            c.formattedTitle ||
                            c.name ||
                            contact?.name ||
                            contact?.verifiedName ||
                            contact?.pushname ||
                            contact?.shortName ||
                            c.contact?.phoneNumber?.user ||
                            c.id?.user ||
                            'Chat';

                        const msgs = c.msgs?.getModelsArray ? c.msgs.getModelsArray() : [];
                        let last = null;
                        if (c.lastReceivedKey?._serialized && collections?.Msg?.get) {
                            last = collections.Msg.get(c.lastReceivedKey._serialized) || null;
                        }
                        if (!last && msgs.length > 0) {
                            for (let i = msgs.length - 1; i >= 0; i--) {
                                const m = msgs[i];
                                if (m && !m.isNotification) {
                                    last = m;
                                    break;
                                }
                            }
                            if (!last) last = msgs[msgs.length - 1];
                        }

                        const mType = last?.type || 'chat';
                        const isMediaMsg = Boolean(last?.directPath || mediaTypes.has(mType));
                        let lastMsgText = isMediaMsg
                            ? (last?.caption || '')
                            : (last?.body || last?.pollName || last?.eventName || last?.caption || '');
                        if (!lastMsgText && last) {
                            if (mType === 'revoked') lastMsgText = 'Pesan ini dihapus';
                            else if (mType !== 'chat') lastMsgText = `[${mType}]`;
                        }

                        out.push({
                            id: cid,
                            name: String(name || 'Chat'),
                            isGroup: Boolean(c.isGroup || c.id?.server === 'g.us'),
                            unreadCount: Number(c.unreadCount || 0),
                            timestamp: Number(c.t || last?.t || 0),
                            lastMessage: String(lastMsgText || '').slice(0, 120)
                        });
                    } catch {}
                }
                return out.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, lim);
            }, maxItems), 3000, 'WAWebCollections.Chat list');

            if (Array.isArray(storeChats) && storeChats.length > 0) {
                chatList = storeChats;
                for (const c of chatList) {
                    if (c.id && c.name) domWidMap.set(String(c.name).toLowerCase().trim(), c.id);
                }
            }
        } catch (storeErr) {
            console.warn('[WA Web] WAWebCollections.Chat list failed:', storeErr.message || storeErr);
        }
    }

    // 2. Fallback waClient.getChats() hanya jika pembacaan koleksi RAM kosong
    if (chatList.length === 0) {
        try {
            const allChats = await withTimeout(waClient.getChats(), 4500, 'getChats');
            if (Array.isArray(allChats) && allChats.length > 0) {
                chatList = allChats
                    .slice()
                    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
                    .slice(0, maxItems)
                    .map((c) => {
                        const cid = c.id?._serialized || '';
                        const name = c.name || c.id?.user || 'Chat';
                        if (cid && name) domWidMap.set(String(name).toLowerCase().trim(), cid);
                        return {
                            id: cid,
                            name,
                            isGroup: Boolean(c.isGroup),
                            unreadCount: c.unreadCount || 0,
                            timestamp: c.timestamp || 0,
                            lastMessage: c.lastMessage?.body
                                ? String(c.lastMessage.body).slice(0, 120)
                                : (c.lastMessage?.hasMedia ? '[Media]' : '')
                        };
                    });
            }
        } catch (err) {
            console.warn('[WA Web] getChats() failed:', err.message || err);
        }
    }

    // 2b. Fallback DOM #pane-side jika koleksi RAM & getChats() kosong
    if (chatList.length === 0 && waClient.pupPage) {
        try {
            const domChats = await withTimeout(waClient.pupPage.evaluate((lim) => {
                const items = Array.from(document.querySelectorAll('#pane-side [role="listitem"], #pane-side [data-testid="cell-frame-container"]'));
                const out = [];
                for (const el of items.slice(0, lim)) {
                    try {
                        const titleEl = el.querySelector('span[title]');
                        const name = titleEl?.getAttribute('title') || '';
                        if (!name) continue;
                        const spans = Array.from(el.querySelectorAll('span[title]'));
                        const lastMsg = spans.length > 1 ? (spans[spans.length - 1].getAttribute('title') || '') : '';
                        const isGroup = Boolean(el.querySelector('[data-icon*="group"], [data-testid*="group"]'));
                        out.push({
                            id: `dom:${name}`,
                            name,
                            isGroup,
                            unreadCount: 0,
                            timestamp: Math.floor(Date.now() / 1000) - out.length,
                            lastMessage: lastMsg.slice(0, 120)
                        });
                    } catch {}
                }
                return out;
            }, maxItems), 2500, 'DOM list');
            if (Array.isArray(domChats) && domChats.length > 0) {
                chatList = domChats;
            }
        } catch {}
    }

    // 3. Fallback ke getContacts() jika DOM & koleksi juga kosong
    if (chatList.length === 0) {
        try {
            const contacts = await withTimeout(waClient.getContacts(), 4500, 'getContacts list');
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
            const rawUser = cid.split('@')[0];
            const bestName = (prev?.name && prev.name !== rawUser)
                ? prev.name
                : (c.name && c.name !== rawUser ? c.name : (prev?.name || c.name || rawUser));
            if (cid && bestName) domWidMap.set(String(bestName).toLowerCase().trim(), cid);

            // Hapus placeholder dom:<name> jika JID aslinya sudah tersedia
            if (bestName && mergedMap.has(`dom:${bestName}`)) {
                mergedMap.delete(`dom:${bestName}`);
            }

            if (!prev || (c.timestamp || 0) >= (prev.timestamp || 0)) {
                mergedMap.set(cid, {
                    ...(prev || {}),
                    ...c,
                    name: bestName,
                    lastMessage: c.lastMessage || prev?.lastMessage || ''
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
                if (g.groupId && g.groupName) {
                    domWidMap.set(String(g.groupName).toLowerCase().trim(), g.groupId);
                    if (mergedMap.has(`dom:${g.groupName}`)) {
                        mergedMap.delete(`dom:${g.groupName}`);
                    }
                }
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

    const lower = chatName.toLowerCase();
    const domWidMap = getDomWidMap();

    // 1. Cek cache pemetaan nama -> WID terlebih dahulu (<1ms)
    if (domWidMap.has(lower)) {
        return domWidMap.get(lower);
    }

    // 2. Jika nama berupa nomor telepon (mis. "+62 813-7420-0666")
    const digitsOnly = chatName.replace(/\D/g, '');
    if (digitsOnly.length >= 9 && /^[+\d\s-]+$/.test(chatName)) {
        const normalized = digitsOnly.startsWith('0')
            ? `62${digitsOnly.slice(1)}`
            : digitsOnly.startsWith('8')
                ? `62${digitsOnly}`
                : digitsOnly;
        const wid = `${normalized}@c.us`;
        domWidMap.set(lower, wid);
        return wid;
    }

    // 3. Cek cache pesan terbaru di RAM (<1ms)
    const cacheMap = global.__waRecentChatCache;
    if (cacheMap) {
        for (const [cid, c] of cacheMap.entries()) {
            if (String(c?.name || '').toLowerCase().trim() === lower) {
                domWidMap.set(lower, cid);
                return cid;
            }
        }
    }

    // 4. Cari cepat lewat WAWebCollections.Chat / Store.Chat di browser
    if (waClient.pupPage) {
        try {
            const widFromStore = await withTimeout(waClient.pupPage.evaluate((targetName) => {
                const collections = typeof window.require === 'function' ? window.require('WAWebCollections') : null;
                const chatCol = collections?.Chat || window.Store?.Chat || null;
                if (!chatCol) return null;

                let arr = [];
                if (typeof chatCol.getModelsArray === 'function') {
                    arr = chatCol.getModelsArray();
                } else if (chatCol._models) {
                    const raw = chatCol._models;
                    arr = Array.isArray(raw) ? raw : (typeof raw.values === 'function' ? Array.from(raw.values()) : Object.values(raw));
                }
                const targetLower = targetName.toLowerCase();
                const hit = arr.find((c) => {
                    const contact = collections?.Contact?.get ? collections.Contact.get(c?.id) : c?.contact;
                    const candidates = [
                        c?.formattedTitle,
                        c?.name,
                        contact?.name,
                        contact?.verifiedName,
                        contact?.pushname,
                        contact?.shortName,
                        c?.contact?.name,
                        c?.contact?.pushname
                    ];
                    return candidates.some((v) => v && String(v).toLowerCase().trim() === targetLower);
                });
                return hit?.id?._serialized || null;
            }, chatName), 1800, 'WAWebCollections resolve');
            if (widFromStore) {
                domWidMap.set(lower, widFromStore);
                return widFromStore;
            }
        } catch {}
    }

    // 5. Cek riwayat grup di database (~2ms)
    try {
        const dbGroup = await withTimeout(prisma.groupChatMessage.findFirst({
            where: { groupName: chatName },
            select: { groupId: true }
        }), 1000, 'DB group resolve');
        if (dbGroup?.groupId) {
            domWidMap.set(lower, dbGroup.groupId);
            return dbGroup.groupId;
        }
    } catch {}

    return idStr;
}

exports.getChatMessages = async (chatId, limit = 30) => {
    if (connectionStatus !== 'CONNECTED' || !waClient) {
        throw Object.assign(new Error('WhatsApp Web belum terhubung.'), { statusCode: 400 });
    }
    const maxMsgs = Math.min(60, Math.max(1, parseInt(limit, 10) || 30));
    const resolvedId = await resolveRealChatId(chatId);
    const domWidMap = getDomWidMap();
    const msgCacheMap = global.__waRecentMsgCache;
    const cachedMsgs = [
        ...(msgCacheMap?.get(resolvedId) || []),
        ...(resolvedId !== chatId ? (msgCacheMap?.get(chatId) || []) : [])
    ];
    let hasStore = true;

    // 1. Jika sudah ada WID, baca langsung dari WAWebCollections.Chat / WWebJS / Store.Chat di RAM browser
    if (!resolvedId.startsWith('dom:') && waClient.pupPage) {
        try {
            const storeRes = await withTimeout(waClient.pupPage.evaluate(async (cid, lim) => {
                const collections = typeof window.require === 'function' ? window.require('WAWebCollections') : null;
                const widFactory = (typeof window.require === 'function' && window.require('WAWebWidFactory')) || window.Store?.WidFactory || null;
                const chatCol = collections?.Chat || window.Store?.Chat || null;
                const loadMsgMod = (typeof window.require === 'function' && window.require('WAWebChatLoadMessages')) || null;

                if (!chatCol && !window.WWebJS?.getChat) {
                    return { hasStore: false, messages: [] };
                }

                let c = null;
                if (chatCol) {
                    try {
                        const wid = widFactory?.createWid ? widFactory.createWid(cid) : cid;
                        if (typeof chatCol.get === 'function') {
                            c = chatCol.get(wid) || chatCol.get(cid) || null;
                        }
                    } catch {}

                    if (!c) {
                        const raw = typeof chatCol.getModelsArray === 'function'
                            ? chatCol.getModelsArray()
                            : (chatCol._models
                                ? (Array.isArray(chatCol._models) ? chatCol._models : (typeof chatCol._models.values === 'function' ? Array.from(chatCol._models.values()) : Object.values(chatCol._models)))
                                : []);
                        const targetDigits = cid.replace(/@.*/, '').replace(/\D/g, '');
                        c = raw.find((item) => {
                            if (item?.id?._serialized === cid) return true;
                            const pnUser = item?.contact?.phoneNumber?.user;
                            return Boolean(targetDigits.length >= 9 && pnUser && pnUser === targetDigits);
                        }) || null;
                    }
                }

                if (!c && typeof window.WWebJS?.getChat === 'function') {
                    try {
                        c = await Promise.race([
                            window.WWebJS.getChat(cid, { getAsModel: false }),
                            new Promise((r) => setTimeout(() => r(null), 1500))
                        ]);
                    } catch {}
                }

                if (!c && widFactory?.createWid) {
                    try {
                        const findChat = (typeof window.require === 'function' && window.require('WAWebFindChatAction')) || window.Store?.FindChat || null;
                        if (findChat?.findOrCreateLatestChat) {
                            const wid = widFactory.createWid(cid);
                            const found = await Promise.race([
                                findChat.findOrCreateLatestChat(wid),
                                new Promise((r) => setTimeout(() => r(null), 1500))
                            ]);
                            c = found?.chat || found || null;
                        }
                    } catch {}
                }

                if (!c) return { hasStore: true, messages: [] };

                let arr = c.msgs?.getModelsArray ? c.msgs.getModelsArray().slice() : [];
                const countMeaningful = (list) => list.filter((m) => m && !m.isNotification).length;

                // Jika chat belum membuka history atau di RAM hanya ada < 8 pesan, tarik batch dari server WA
                if (countMeaningful(arr) < Math.min(8, lim)) {
                    const loader = loadMsgMod?.loadEarlierMsgs
                        ? () => loadMsgMod.loadEarlierMsgs({ chat: c })
                        : (window.Store?.ConversationMsgs?.loadEarlierMsgs
                            ? () => window.Store.ConversationMsgs.loadEarlierMsgs(c)
                            : null);

                    if (loader) {
                        const loadDeadline = Date.now() + 2400;
                        while (countMeaningful(arr) < lim && Date.now() < loadDeadline) {
                            try {
                                const remaining = Math.max(300, loadDeadline - Date.now());
                                const loaded = await Promise.race([
                                    loader(),
                                    new Promise((r) => setTimeout(() => r(null), remaining))
                                ]);
                                const storeArr = c.msgs?.getModelsArray ? c.msgs.getModelsArray() : [];
                                const combined = [...(Array.isArray(loaded) ? loaded : []), ...storeArr, ...arr];
                                const uniq = [];
                                const seenKeys = new Set();
                                for (const item of combined) {
                                    if (!item) continue;
                                    const key = item.id?._serialized || item.id?.id || `${item.t}_${item.body?.slice(0, 20)}`;
                                    if (seenKeys.has(key)) continue;
                                    seenKeys.add(key);
                                    uniq.push(item);
                                }
                                arr = uniq;
                                if (!loaded || (Array.isArray(loaded) && loaded.length === 0)) break;
                            } catch {
                                break;
                            }
                        }
                    }
                }

                if (c.lastReceivedKey?._serialized && collections?.Msg?.get) {
                    const lastModel = collections.Msg.get(c.lastReceivedKey._serialized);
                    if (lastModel && !arr.some((m) => m?.id?._serialized === lastModel?.id?._serialized)) {
                        arr = [...arr, lastModel];
                    }
                }

                const mediaTypes = new Set(['image', 'video', 'document', 'sticker', 'ptt', 'audio']);
                const out = [];
                for (const m of arr.slice(-lim)) {
                    try {
                        if (!m) continue;
                        const mType = m.type || 'chat';
                        const hasMedia = Boolean(m.directPath || mediaTypes.has(mType));
                        let body = hasMedia
                            ? (m.caption || '')
                            : (m.body || m.pollName || m.eventName || m.caption || '');
                        if (m.isNotification && !body) continue;
                        if (!body) {
                            if (mType === 'revoked') body = 'Pesan ini dihapus';
                            else if (mType === 'ciphertext') body = '[Pesan sedang disinkronisasi...]';
                            else if (mType !== 'chat') body = `[${mType}]`;
                        }
                        if (!body) continue;

                        const rawAuthor = m.id?.fromMe
                            ? ''
                            : (m.notifyName || m.senderObj?.pushname || m.senderObj?.name || (typeof m.author === 'string' ? m.author : m.author?.user) || '');

                        out.push({
                            id: String(m.id?._serialized || m.id?.id || `${m.t || Date.now()}_${out.length}`),
                            body: String(body),
                            fromMe: Boolean(m.id?.fromMe),
                            timestamp: Number(m.t || 0),
                            author: String(rawAuthor || ''),
                            type: String(mType),
                            hasMedia
                        });
                    } catch {}
                }
                out.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
                return { hasStore: true, messages: out };
            }, resolvedId, maxMsgs), 4500, 'WAWebCollections messages');

            hasStore = Boolean(storeRes?.hasStore);
            if (Array.isArray(storeRes?.messages) && storeRes.messages.length > 0) {
                return mergeUniqueMessages(storeRes.messages, cachedMsgs, maxMsgs);
            }
        } catch (storeErr) {
            console.warn('[WA Web] WAWebCollections messages check failed:', storeErr.message || storeErr);
        }
    }

    // 2. Fallback waClient.getChatById + fetchMessages
    if (!resolvedId.startsWith('dom:')) {
        try {
            const chat = await withTimeout(waClient.getChatById(resolvedId), 2500, 'getChatById');
            if (chat) {
                const msgs = await withTimeout(chat.fetchMessages({ limit: maxMsgs }), 4500, 'fetchMessages');
                if (Array.isArray(msgs) && msgs.length > 0) {
                    const mapped = msgs.map((m) => ({
                        id: m.id?._serialized || m.id?.id || String(m.timestamp),
                        body: m.body || (m.type === 'revoked' ? 'Pesan ini dihapus' : (m.hasMedia ? `[Media: ${m.type || 'file'}]` : '')),
                        fromMe: Boolean(m.fromMe),
                        timestamp: m.timestamp || 0,
                        author: m.fromMe ? '' : String(m._data?.notifyName || (typeof m.author === 'string' ? m.author : m.author?.user) || ''),
                        type: m.type || 'chat',
                        hasMedia: Boolean(m.hasMedia)
                    }));
                    const normalized = mergeUniqueMessages(mapped, cachedMsgs, maxMsgs);
                    if (normalized.length > 0) return normalized;
                }
            }
        } catch (err) {
            console.warn('[WA Web] getChatById/fetchMessages failed, trying DOM fallback:', err.message || err);
        }
    }

    // 3. Fallback DOM (diserialisasi agar klik antar chat tidak saling bertabrakan)
    if (waClient.pupPage) {
        try {
            const cacheEntry = global.__waRecentChatCache?.get(resolvedId) || global.__waRecentChatCache?.get(chatId);
            const rawDomName = String(chatId || '').startsWith('dom:') ? String(chatId).slice(4).trim() : '';
            const candidateNames = [rawDomName, cacheEntry?.name, resolvedId.split('@')[0]].filter(Boolean);

            const domResult = await runDomSerialized(async () => {
                const clickRes = await clickPaneSideChat(waClient.pupPage, candidateNames);
                if (!clickRes.clicked && !clickRes.alreadyOpen) {
                    return { messages: [], realWid: null, targetLabel: '' };
                }

                const deadline = Date.now() + 1800;
                const lowerTargets = candidateNames.map((n) => n.toLowerCase());
                while (Date.now() < deadline) {
                    const readyState = await withTimeout(waClient.pupPage.evaluate((targets) => {
                        const main = document.querySelector('#main');
                        if (!main) return { hasMain: false, headerMatch: false, msgCount: 0 };
                        const hdr = String(
                            main.querySelector('header span[title]')?.getAttribute('title') ||
                            main.querySelector('header')?.innerText ||
                            ''
                        ).toLowerCase();
                        const headerMatch = targets.some((t) => hdr.includes(t) || (t.length >= 8 && hdr.replace(/\D/g, '').includes(t.replace(/\D/g, '').slice(-9))));
                        const msgCount = main.querySelectorAll('[data-id], .message-in, .message-out').length;
                        return { hasMain: true, headerMatch, msgCount };
                    }, lowerTargets), 1000, 'DOM poll').catch(() => ({ hasMain: false, headerMatch: false, msgCount: 0 }));

                    if (readyState.hasMain && readyState.headerMatch && readyState.msgCount > 0) {
                        break;
                    }
                    if (readyState.hasMain && readyState.headerMatch && (deadline - Date.now()) < 900) {
                        break;
                    }
                    await new Promise((r) => setTimeout(r, 120));
                }

                return await withTimeout(waClient.pupPage.evaluate((lim) => {
                    let nodes = Array.from(document.querySelectorAll('#main [data-id]'));
                    if (nodes.length === 0) {
                        nodes = Array.from(document.querySelectorAll('#main .message-in, #main .message-out'));
                    }
                    const seen = new Set();
                    const out = [];
                    let realWid = null;
                    let lastSeenTs = 0;

                    for (const node of nodes.slice(-lim * 2)) {
                        try {
                            const dataId = node.getAttribute('data-id') || node.closest('[data-id]')?.getAttribute('data-id') || '';
                            if (dataId && seen.has(dataId)) continue;

                            if (!realWid && dataId) {
                                const widMatch = dataId.match(/^(?:true|false)_([^_]+@(?:c\.us|g\.us|lid))_/);
                                if (widMatch) realWid = widMatch[1];
                            }

                            const isOut = node.classList.contains('message-out') || Boolean(node.querySelector('.message-out')) || Boolean(node.closest('.message-out')) || dataId.startsWith('true_');
                            const isIn = node.classList.contains('message-in') || Boolean(node.querySelector('.message-in')) || Boolean(node.closest('.message-in')) || dataId.startsWith('false_');
                            if (!isOut && !isIn) continue;

                            const allTextEls = Array.from(node.querySelectorAll('span.selectable-text, div.selectable-text, .copyable-text span[dir]'));
                            const topTextEls = allTextEls.filter((t) => {
                                if (t.closest('[data-testid="quoted-message"]')) return false;
                                const parentSel = t.parentElement?.closest('span.selectable-text, div.selectable-text');
                                return !parentSel || !node.contains(parentSel);
                            });
                            let body = topTextEls.map((n) => n.innerText || n.textContent || '').join('\n').trim();
                            let msgType = 'chat';
                            let hasMedia = false;

                            if (!body) {
                                if (node.querySelector('[data-testid*="audio"], [aria-label*="Voice"], [aria-label*="Pesan suara"]')) {
                                    body = '[Pesan Suara]'; msgType = 'ptt'; hasMedia = true;
                                } else if (node.querySelector('[data-testid*="document"]')) {
                                    body = '[Dokumen]'; msgType = 'document'; hasMedia = true;
                                } else if (node.querySelector('video, [data-testid*="video"]')) {
                                    body = '[Video]'; msgType = 'video'; hasMedia = true;
                                } else if (node.querySelector('img[src^="blob:"], [data-testid*="image"], [data-testid*="media"]')) {
                                    body = '[Media]'; msgType = 'image'; hasMedia = true;
                                } else if (node.innerText && /dihapus|deleted/i.test(node.innerText)) {
                                    body = 'Pesan ini dihapus'; msgType = 'revoked';
                                }
                            }
                            if (!body) continue;

                            if (dataId) seen.add(dataId);

                            let ts = 0;
                            let author = '';
                            const pre = node.querySelector('[data-pre-plain-text]')?.getAttribute('data-pre-plain-text') || '';
                            const mPre = pre.match(/^\[(\d{1,2})[:.](\d{2}),?\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})\]\s*(.*?):\s*$/);
                            if (mPre) {
                                const yr = mPre[5].length === 2 ? `20${mPre[5]}` : mPre[5];
                                let day = parseInt(mPre[3], 10);
                                let month = parseInt(mPre[4], 10);
                                if (month > 12 && day <= 12) {
                                    const tmp = day; day = month; month = tmp;
                                }
                                const parsed = new Date(`${yr}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${mPre[1].padStart(2, '0')}:${mPre[2]}:00`);
                                if (!isNaN(parsed.getTime())) {
                                    ts = Math.floor(parsed.getTime() / 1000);
                                    lastSeenTs = ts;
                                }
                                author = isOut ? '' : (mPre[6] || '').trim();
                            } else if (lastSeenTs > 0) {
                                ts = lastSeenTs;
                            }

                            out.push({
                                id: dataId || `dom_${out.length}_${ts}`,
                                body,
                                fromMe: isOut,
                                timestamp: ts,
                                author,
                                type: msgType,
                                hasMedia
                            });
                        } catch {}
                    }
                    return { messages: out.slice(-lim), realWid };
                }, maxMsgs), 2000, 'DOM scrape');
            });

            if (domResult?.realWid && rawDomName) {
                domWidMap.set(rawDomName.toLowerCase(), domResult.realWid);
            }
            if (Array.isArray(domResult?.messages) && domResult.messages.length > 0) {
                return mergeUniqueMessages(domResult.messages, cachedMsgs, maxMsgs);
            }
        } catch (domErr) {
            console.warn('[WA Web] DOM messages fallback failed:', domErr.message || domErr);
        }
    }

    if (cachedMsgs.length > 0) {
        return mergeUniqueMessages([], cachedMsgs, maxMsgs);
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
    const textBody = String(message).trim();
    const rawStr = String(chatId || '').trim();
    let targetId = await resolveRealChatId(chatId);

    const recordSent = (sentId, resolvedTarget) => {
        const ts = Math.floor(Date.now() / 1000);
        const item = {
            id: sentId || `sent_${ts}`,
            chatId: resolvedTarget,
            body: textBody,
            fromMe: true,
            timestamp: ts
        };
        const msgCache = global.__waRecentMsgCache || (global.__waRecentMsgCache = new Map());
        const list = msgCache.get(resolvedTarget) || [];
        if (!list.some((m) => m.id === item.id)) {
            list.push({ ...item, author: '', type: 'chat', hasMedia: false });
            if (list.length > 40) list.shift();
            msgCache.set(resolvedTarget, list);
        }
        return item;
    };

    const sendViaDom = async (candidateName) => {
        if (!waClient.pupPage || !candidateName) return null;
        return await runDomSerialized(async () => {
            const clickRes = await clickPaneSideChat(waClient.pupPage, [candidateName]);
            if (!clickRes.clicked && !clickRes.alreadyOpen) {
                throw Object.assign(new Error(`Chat "${candidateName}" tidak ditemukan di WhatsApp Web.`), { statusCode: 404 });
            }
            if (!clickRes.alreadyOpen) {
                await new Promise((r) => setTimeout(r, 350));
            }
            const inputBox = await waClient.pupPage.$('#main footer div[contenteditable="true"]');
            if (!inputBox) {
                throw Object.assign(new Error('Kolom input pesan WhatsApp Web tidak ditemukan.'), { statusCode: 500 });
            }
            await inputBox.focus();
            const lines = textBody.split(/\r?\n/);
            for (let i = 0; i < lines.length; i++) {
                if (lines[i]) await waClient.pupPage.keyboard.type(lines[i]);
                if (i < lines.length - 1) {
                    await waClient.pupPage.keyboard.down('Shift');
                    await waClient.pupPage.keyboard.press('Enter');
                    await waClient.pupPage.keyboard.up('Shift');
                }
            }
            await waClient.pupPage.keyboard.press('Enter');
            return recordSent(`dom_sent_${Date.now()}`, targetId);
        });
    };

    if (targetId.startsWith('dom:') && waClient.pupPage) {
        return await sendViaDom(targetId.slice(4).trim());
    }

    if (!targetId.includes('@')) {
        let digits = targetId.replace(/\D/g, '');
        if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
        else if (digits.startsWith('8')) digits = `62${digits}`;
        targetId = `${digits}@c.us`;
    }

    try {
        const sent = await withTimeout(waClient.sendMessage(targetId, textBody), 10000, 'sendMessage');
        return recordSent(sent?.id?._serialized || String(Date.now()), targetId);
    } catch (sendErr) {
        const fallbackName = rawStr.startsWith('dom:')
            ? rawStr.slice(4).trim()
            : (global.__waRecentChatCache?.get(targetId)?.name || '');
        if (fallbackName && waClient.pupPage) {
            console.warn('[WA Web] sendMessage failed, trying DOM fallback:', sendErr.message || sendErr);
            return await sendViaDom(fallbackName);
        }
        throw sendErr;
    }
};
