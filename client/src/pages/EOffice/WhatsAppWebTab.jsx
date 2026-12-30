import { useState, useEffect, useCallback, useRef } from 'react';
import {
    MessageSquare, RefreshCw, Send, Search, Users, User,
    Loader2, Wifi, WifiOff, QrCode as QrIcon, Plus, X
} from 'lucide-react';
import QRCode from 'react-qr-code';
import dayjs from 'dayjs';
import api from '../../lib/axios';

export default function WhatsAppWebTab() {
    const [waStatus, setWaStatus] = useState({ status: 'INITIALIZING', qr: null });
    const [loadingStatus, setLoadingStatus] = useState(true);
    const [chats, setChats] = useState([]);
    const [loadingChats, setLoadingChats] = useState(false);
    const [chatError, setChatError] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedChat, setSelectedChat] = useState(null);
    const [messages, setMessages] = useState([]);
    const [loadingMessages, setLoadingMessages] = useState(false);
    const [msgError, setMsgError] = useState('');
    const [replyText, setReplyText] = useState('');
    const [sending, setSending] = useState(false);
    const [showNewMsg, setShowNewMsg] = useState(false);
    const [newPhone, setNewPhone] = useState('');
    const [newMessage, setNewMessage] = useState('');
    const [sendingNew, setSendingNew] = useState(false);
    const messagesEndRef = useRef(null);
    const activeMsgReqSeqRef = useRef(0);
    const msgAbortRef = useRef(null);

    const fetchChats = useCallback(async () => {
        setLoadingChats(true);
        setChatError('');
        try {
            const res = await api.get('/whatsapp/web/chats', { params: { limit: 30 }, timeout: 15000 });
            setChats(res.data?.chats || []);
        } catch (err) {
            console.error('Failed to fetch WA chats:', err);
            setChatError(err.response?.data?.error || 'Gagal memuat daftar chat WhatsApp.');
        } finally {
            setLoadingChats(false);
        }
    }, []);

    const fetchStatus = useCallback(async () => {
        setLoadingStatus(true);
        try {
            const res = await api.get('/whatsapp/web/status');
            const st = res.data || { status: 'DISCONNECTED', qr: null };
            setWaStatus(st);
            if (st.status === 'CONNECTED') {
                await fetchChats();
            }
        } catch (err) {
            console.error('Failed to fetch WA status:', err);
        } finally {
            setLoadingStatus(false);
        }
    }, [fetchChats]);

    useEffect(() => {
        fetchStatus();
    }, [fetchStatus]);

    const fetchMessages = useCallback(async (chatId) => {
        if (!chatId) return;
        if (msgAbortRef.current) {
            msgAbortRef.current.abort();
        }
        const controller = new AbortController();
        msgAbortRef.current = controller;
        const seq = ++activeMsgReqSeqRef.current;

        setLoadingMessages(true);
        setMsgError('');
        try {
            const res = await api.get(`/whatsapp/web/chats/${encodeURIComponent(chatId)}/messages`, {
                params: { limit: 30 },
                timeout: 20000,
                signal: controller.signal
            });
            if (activeMsgReqSeqRef.current !== seq) return;
            setMessages(res.data?.messages || []);
            setTimeout(() => {
                messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            }, 60);
        } catch (err) {
            if (activeMsgReqSeqRef.current !== seq) return;
            if (err.code === 'ERR_CANCELED' || err.name === 'CanceledError') return;
            console.error('Failed to fetch messages:', err);
            setMsgError(err.response?.data?.error || (err.code === 'ECONNABORTED' ? 'Waktu muat pesan habis. Klik Muat Ulang.' : 'Gagal memuat pesan WhatsApp.'));
        } finally {
            if (activeMsgReqSeqRef.current === seq) {
                setLoadingMessages(false);
            }
        }
    }, []);

    const handleSelectChat = (chat) => {
        setSelectedChat(chat);
        setMessages([]);
        setMsgError('');
        fetchMessages(chat.id);
    };

    const handleSendMessage = async (e) => {
        e.preventDefault();
        if (!selectedChat || !replyText.trim() || sending) return;
        setSending(true);
        try {
            const res = await api.post(
                `/whatsapp/web/chats/${encodeURIComponent(selectedChat.id)}/send`,
                { message: replyText.trim() }
            );
            if (res.data?.message) {
                const sentMsg = res.data.message;
                setMessages((prev) => [...prev, sentMsg]);
                setChats((prev) => prev.map((c) => (
                    c.id === selectedChat.id
                        ? { ...c, lastMessage: String(sentMsg.body || '').slice(0, 120), timestamp: sentMsg.timestamp || c.timestamp }
                        : c
                )));
            }
            setReplyText('');
            setTimeout(() => {
                messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            }, 60);
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal mengirim pesan WhatsApp.');
        } finally {
            setSending(false);
        }
    };

    const handleSendNewMessage = async (e) => {
        e.preventDefault();
        if (!newPhone.trim() || !newMessage.trim() || sendingNew) return;
        setSendingNew(true);
        try {
            const res = await api.post('/whatsapp/web/send-new', {
                phone: newPhone.trim(),
                message: newMessage.trim()
            });
            setShowNewMsg(false);
            setNewPhone('');
            setNewMessage('');
            await fetchChats();
            if (res.data?.message?.chatId) {
                const targetChat = {
                    id: res.data.message.chatId,
                    name: newPhone.trim(),
                    isGroup: false
                };
                setSelectedChat(targetChat);
                fetchMessages(targetChat.id);
            }
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal mengirim pesan baru.');
        } finally {
            setSendingNew(false);
        }
    };

    const filteredChats = chats.filter((c) =>
        String(c.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(c.lastMessage || '').toLowerCase().includes(searchQuery.toLowerCase())
    );

    const isConnected = waStatus?.status === 'CONNECTED';

    return (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            {/* Top Bar */}
            <div className="px-4 sm:px-5 py-3.5 bg-emerald-700 text-white flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                        <MessageSquare size={18} />
                    </div>
                    <div>
                        <h3 className="text-sm sm:text-base font-black leading-tight">
                            WhatsApp Web Terhubung
                        </h3>
                        <p className="text-[11px] text-emerald-100">
                            Akses langsung chat WhatsApp dari E-Office (Kepala Bidang Sarana &amp; Admin Aset)
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1.5 ${
                        isConnected ? 'bg-emerald-500/30 text-white border border-emerald-300/40' : 'bg-amber-500/30 text-amber-100 border border-amber-300/40'
                    }`}>
                        {isConnected ? <Wifi size={13} /> : <WifiOff size={13} />}
                        {waStatus?.status || 'UNKNOWN'}
                    </span>
                    {isConnected && (
                        <button
                            type="button"
                            onClick={() => setShowNewMsg((v) => !v)}
                            className="px-3 py-1.5 rounded-xl bg-white text-emerald-800 hover:bg-emerald-50 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                            {showNewMsg ? <X size={13} /> : <Plus size={13} />}
                            {showNewMsg ? 'Tutup' : 'Pesan Baru'}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={fetchStatus}
                        disabled={loadingStatus || loadingChats}
                        className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                        <RefreshCw size={13} className={(loadingStatus || loadingChats) ? 'animate-spin' : ''} />
                        Refresh
                    </button>
                </div>
            </div>

            {showNewMsg && isConnected && (
                <form onSubmit={handleSendNewMessage} className="p-3.5 bg-emerald-50 border-b border-emerald-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                        type="text"
                        required
                        value={newPhone}
                        onChange={(e) => setNewPhone(e.target.value)}
                        placeholder="Nomor WA tujuan (mis. 08123456789)..."
                        className="sm:w-56 px-3 py-2 bg-white border border-emerald-200 rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <input
                        type="text"
                        required
                        value={newMessage}
                        onChange={(e) => setNewMessage(e.target.value)}
                        placeholder="Tulis pesan WhatsApp baru..."
                        className="flex-1 px-3 py-2 bg-white border border-emerald-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                        type="submit"
                        disabled={sendingNew || !newPhone.trim() || !newMessage.trim()}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                        {sendingNew ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                        Kirim Baru
                    </button>
                </form>
            )}

            {loadingStatus ? (
                <div className="p-12 flex flex-col items-center justify-center gap-2 text-slate-400">
                    <Loader2 size={28} className="animate-spin text-emerald-600" />
                    <span className="text-xs font-semibold">Memeriksa koneksi WhatsApp Web...</span>
                </div>
            ) : !isConnected ? (
                <div className="p-8 sm:p-12 flex flex-col items-center justify-center text-center space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
                        <QrIcon size={28} />
                    </div>
                    <div className="space-y-1 max-w-md">
                        <h4 className="text-base font-black text-slate-800">
                            WhatsApp Web Belum Terhubung ({waStatus?.status})
                        </h4>
                        <p className="text-xs text-slate-500">
                            Scan QR code di bawah melalui aplikasi WhatsApp di HP (Perangkat Tertaut), lalu klik tombol <b>Refresh</b>.
                        </p>
                    </div>
                    {waStatus?.qr ? (
                        <div className="p-4 bg-white rounded-2xl border-2 border-slate-200 shadow-sm">
                            <QRCode value={waStatus.qr} size={200} />
                        </div>
                    ) : (
                        <p className="text-xs text-slate-400 italic">
                            QR Code sedang disiapkan oleh server... klik Refresh beberapa detik lagi.
                        </p>
                    )}
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 h-[600px]">
                    {/* Left Pane: Chat List */}
                    <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col min-h-0 bg-slate-50/40">
                        <div className="p-3 border-b border-slate-200 bg-white">
                            <div className="relative">
                                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Cari kontak atau grup..."
                                    className="w-full pl-8 pr-3 py-2 bg-slate-100 border border-transparent focus:bg-white focus:border-emerald-400 rounded-xl text-xs outline-none"
                                />
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                            {chatError && (
                                <div className="p-3 m-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                                    {chatError}
                                </div>
                            )}
                            {loadingChats && chats.length === 0 ? (
                                <div className="p-8 text-center text-xs text-slate-400">Memuat daftar chat...</div>
                            ) : filteredChats.length === 0 ? (
                                <div className="p-8 text-center text-xs text-slate-400">Tidak ada chat ditemukan.</div>
                            ) : (
                                filteredChats.map((chat) => {
                                    const isSelected = selectedChat?.id === chat.id;
                                    return (
                                        <button
                                            key={chat.id}
                                            type="button"
                                            onClick={() => handleSelectChat(chat)}
                                            className={`w-full p-3 text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                                                isSelected ? 'bg-emerald-50/90 border-l-4 border-l-emerald-600' : 'hover:bg-white'
                                            }`}
                                        >
                                            <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                                                chat.isGroup ? 'bg-indigo-100 text-indigo-700' : 'bg-emerald-100 text-emerald-700'
                                            }`}>
                                                {chat.isGroup ? <Users size={16} /> : <User size={16} />}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between gap-1">
                                                    <span className="text-xs font-black text-slate-800 truncate">
                                                        {chat.name}
                                                    </span>
                                                    {chat.timestamp > 0 && (
                                                        <span className="text-[10px] text-slate-400 shrink-0">
                                                            {dayjs.unix(chat.timestamp).format('HH:mm')}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center justify-between gap-1 mt-0.5">
                                                    <p className="text-[11px] text-slate-500 truncate">
                                                        {chat.lastMessage || '-'}
                                                    </p>
                                                    {chat.unreadCount > 0 && (
                                                        <span className="px-1.5 py-0.2 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                                                            {chat.unreadCount}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    </div>

                    {/* Right Pane: Conversation */}
                    <div className="lg:col-span-8 flex flex-col min-h-0 bg-[#efeae2]">
                        {!selectedChat ? (
                            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-slate-500 space-y-2">
                                <MessageSquare size={36} className="text-emerald-600/50" />
                                <p className="text-sm font-bold text-slate-700">Pilih chat di sebelah kiri</p>
                                <p className="text-xs text-slate-500 max-w-xs">
                                    Riwayat pesan dan kotak balas akan muncul di sini tanpa membebani RAM tambahan.
                                </p>
                            </div>
                        ) : (
                            <>
                                {/* Chat Header */}
                                <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                                            selectedChat.isGroup ? 'bg-indigo-100 text-indigo-700' : 'bg-emerald-100 text-emerald-700'
                                        }`}>
                                            {selectedChat.isGroup ? <Users size={15} /> : <User size={15} />}
                                        </div>
                                        <div className="min-w-0">
                                            <h4 className="text-xs sm:text-sm font-black text-slate-800 truncate">
                                                {selectedChat.name}
                                            </h4>
                                            <p className="text-[10px] text-slate-400 truncate">
                                                {selectedChat.isGroup ? 'Grup WhatsApp' : 'Chat Personal'}
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => fetchMessages(selectedChat.id)}
                                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                        <RefreshCw size={12} className={loadingMessages ? 'animate-spin' : ''} />
                                        Muat Ulang
                                    </button>
                                </div>

                                {/* Messages List */}
                                <div className="flex-1 overflow-y-auto p-4 space-y-2">
                                    {loadingMessages ? (
                                        <div className="flex items-center justify-center py-8 text-xs font-semibold text-slate-600 gap-2">
                                            <Loader2 size={16} className="animate-spin text-emerald-700" />
                                            Memuat pesan...
                                        </div>
                                    ) : msgError ? (
                                        <div className="flex flex-col items-center justify-center py-8 gap-2 text-center">
                                            <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl">
                                                {msgError}
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() => fetchMessages(selectedChat.id)}
                                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                                            >
                                                Coba Muat Ulang
                                            </button>
                                        </div>
                                    ) : messages.length === 0 ? (
                                        <div className="text-center py-8 text-xs text-slate-500">
                                            Belum ada pesan yang ditampilkan.
                                        </div>
                                    ) : (
                                        messages.map((m) => (
                                            <div
                                                key={m.id}
                                                className={`flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}
                                            >
                                                <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 shadow-2xs text-xs ${
                                                    m.fromMe
                                                        ? 'bg-[#d9fdd3] text-slate-900 rounded-tr-xs'
                                                        : 'bg-white text-slate-800 rounded-tl-xs'
                                                }`}>
                                                    {!m.fromMe && selectedChat.isGroup && m.author && (
                                                        <div className="text-[10px] font-black text-emerald-700 mb-0.5">
                                                            {m.author}
                                                        </div>
                                                    )}
                                                    <p className="whitespace-pre-wrap break-words leading-relaxed">
                                                        {m.body || '-'}
                                                    </p>
                                                    <div className="text-[9px] text-slate-400 text-right mt-1">
                                                        {m.timestamp ? dayjs.unix(m.timestamp).format('DD/MM HH:mm') : ''}
                                                    </div>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                    <div ref={messagesEndRef} />
                                </div>

                                {/* Reply Input */}
                                <form onSubmit={handleSendMessage} className="p-3 bg-white border-t border-slate-200 flex items-center gap-2">
                                    <input
                                        type="text"
                                        value={replyText}
                                        onChange={(e) => setReplyText(e.target.value)}
                                        placeholder="Ketik pesan balasan WhatsApp..."
                                        className="flex-1 px-3.5 py-2.5 bg-slate-100 rounded-xl text-xs outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                                    />
                                    <button
                                        type="submit"
                                        disabled={sending || !replyText.trim()}
                                        className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                    >
                                        {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                                        Kirim
                                    </button>
                                </form>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
