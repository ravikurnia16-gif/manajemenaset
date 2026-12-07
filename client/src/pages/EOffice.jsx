import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import api from '../lib/axios';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import dayjs from 'dayjs';
import { ArrowLeft, CheckCircle, XCircle, UserPlus, PlayCircle, Wrench, Sparkles, AlertTriangle, Info, Plus, Loader2, ClipboardList, UserCheck, HardHat, Cog, CheckCircle2, Trash2, LayoutDashboard, Inbox, Send, FileText, Tag, Archive, X, ArrowRight, ShieldCheck, Search, ChevronRight, Download, FileSignature, Filter, MoreVertical, Eye, Printer, Trash, Clock, QrCode, AlertCircle, Paperclip, Edit2, Calendar, Save, MessageSquare, Phone, Users, ListOrdered } from 'lucide-react';
import SignaturePad from '../components/SignaturePad';
import ProcurementAssignmentOrderModal from '../components/ProcurementAssignmentOrderModal';
import WhatsAppWebTab from './EOffice/WhatsAppWebTab';
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const BULAN_FULL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const CATEGORY_CODES_PREVIEW = {
    'Undangan': 'UN',
    'Tugas': 'ST',
    'Keputusan': 'SK',
    'Keterangan': 'SKet',
    'Pemberitahuan': 'PB',
    'Permohonan': 'PM',
    'Pengantar': 'SP',
    'Perintah': 'SPr',
    'Edaran': 'SE',
    'Rekomendasi': 'RK',
    'Pengumuman': 'PGM',
    'BAST': 'BA',
    'MOU': 'MoU',
    'MoU': 'MoU',
    'Pesanan': 'PO',
    'Umum': 'UMM',
    'Surat Teguran': 'STg',
    'Surat Peringatan': 'SPt',
    'SOP': 'SOP',
    'SPK': 'SPK',
    'Perjanjian Kerja': 'SPK',
    'Berita Acara Kerusakan': 'BAK',
    'Lainnya': 'UM',
};
const formatDate = (dateStr, type = 'short') => {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    if (isNaN(d)) return '-';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = d.getMonth();
    const yyyy = d.getFullYear();
    if (type === 'full') return `${dd} ${BULAN_FULL[mm]} ${yyyy}`;
    if (type === 'datetime') return `${dd} ${BULAN[mm]} ${yyyy} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (type === 'input') return `${yyyy}-${String(mm + 1).padStart(2, '0')}-${dd}`;
    return `${dd} ${BULAN[mm]} ${yyyy}`;
};

const StatCard = ({ title, value, icon, color }) => (
    <div className="bg-white p-3 sm:p-5 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3 sm:gap-4">
        <div className={`p-2 sm:p-3 rounded-xl bg-${color}-50`}>{icon}</div>
        <div>
            <div className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider">{title}</div>
            <div className="text-lg sm:text-2xl font-black text-slate-800">{value}</div>
        </div>
    </div>
);

const StatusBadge = ({ status }) => {
    const configs = {
        'DRAFT': { bg: 'bg-slate-100', text: 'text-slate-600', label: 'Draft' },
        'PENDING_APPROVAL': { bg: 'bg-amber-100', text: 'text-amber-700', label: 'Menunggu TTE' },
        'SIGNED': { bg: 'bg-emerald-100', text: 'text-emerald-700', label: 'Ditandatangani' },
        'APPROVED': { bg: 'bg-blue-100', text: 'text-blue-700', label: 'Disetujui' },
        'REJECTED': { bg: 'bg-red-100', text: 'text-red-700', label: 'Ditolak' },
    };
    const c = configs[status] || configs['DRAFT'];
    return <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${c.bg} ${c.text}`}>{c.label}</span>;
};

const getPaymentStatus = (doc) => {
    if (doc.type !== 'INVOICE') return null;
    try {
        const parsed = JSON.parse(doc.content || '{}');
        return parsed.paymentStatus || 'UNPAID';
    } catch (e) {
        return 'UNPAID';
    }
};

let openAssignmentOrderModal = null;

const handleOpenDocument = (doc, onOpenAssignmentOrder = null) => {
    if (!doc) return;
    const isAssignmentOrder = doc.category === 'Perintah' ||
        doc.category === 'Surat Perintah' ||
        doc.category === 'Surat Tugas' ||
        (doc.subject && doc.subject.toLowerCase().includes('perintah')) ||
        (typeof doc.content === 'string' && (doc.content.includes('"orderId"') || doc.content.includes('SPO-') || doc.content.includes('SURAT_PERINTAH'))) ||
        (typeof doc.content === 'object' && doc.content !== null && (doc.content.orderId || (doc.content.items && doc.content.assigner)));

    if (isAssignmentOrder) {
        try {
            let parsed = typeof doc.content === 'string' ? JSON.parse(doc.content) : doc.content;
            if (typeof parsed === 'string') {
                try { parsed = JSON.parse(parsed); } catch (e) {}
            }
            if (parsed && typeof parsed === 'object') {
                parsed.orderNumber = parsed.orderNumber || doc.number;
                parsed.uuid = parsed.uuid || doc.uuid;
                parsed.verifyUrl = parsed.verifyUrl || `https://sarpras.dareliman.or.id/verify/${doc.uuid}`;
                parsed.assignerTte = true;
                parsed.officeDocumentId = parsed.officeDocumentId || doc.id;
                if (!parsed.qrCodeData && doc.qrCodeData) {
                    parsed.qrCodeData = doc.qrCodeData;
                }
                // Two-way synchronization of signature between doc and parsed order
                if (!parsed.assigneeSignature && doc.party2Signature) {
                    parsed.assigneeSignature = doc.party2Signature;
                    parsed.assigneeSignedAt = doc.party2SignedAt;
                } else if (parsed.assigneeSignature && !doc.party2Signature) {
                    doc.party2Signature = parsed.assigneeSignature;
                    doc.party2SignedAt = parsed.assigneeSignedAt;
                }
                parsed.party2Signature = parsed.party2Signature || doc.party2Signature || parsed.assigneeSignature;
                parsed.party2SignedAt = parsed.party2SignedAt || doc.party2SignedAt || parsed.assigneeSignedAt;

                if (onOpenAssignmentOrder) {
                    onOpenAssignmentOrder(parsed);
                    return;
                }
                if (openAssignmentOrderModal) {
                    openAssignmentOrderModal(parsed);
                    return;
                }
                window.dispatchEvent(new CustomEvent('open-assignment-order-modal', { detail: parsed }));
                return;
            }
        } catch (e) {
            console.error('Failed to parse assignment order:', e);
        }
    }

    const isManual = doc.category === 'Lainnya' || (typeof doc.content === 'string' && doc.content.includes('"isManual":true'));
    const hasPdfUrl = doc.fileUrl && doc.fileUrl.toLowerCase().includes('.pdf');
    if ((isManual && doc.fileUrl) || hasPdfUrl) {
        const fileList = doc.fileUrl.split(',');
        const firstFile = fileList.find(u => u.toLowerCase().endsWith('.pdf')) || fileList[0];
        window.open(firstFile.startsWith('http') || firstFile.startsWith('/') ? firstFile : `/api/media/${firstFile}`, '_blank');
    } else {
        window.open(`/api/office-documents/${doc.id}/pdf?token=${localStorage.getItem('token')}`, '_blank');
    }
};

const DashboardView = ({ stats, navigate, setViewingDoc }) => (
    <div className="space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-4">
            <StatCard title="Surat Masuk" value={stats?.totalIncoming || 0} icon={<Inbox className="text-blue-500" size={22} />} color="blue" />
            <StatCard title="Surat Keluar" value={stats?.totalOutgoing || 0} icon={<Send className="text-emerald-500" size={22} />} color="emerald" />
            <StatCard title="Invoice" value={stats?.totalInvoices || 0} icon={<FileText className="text-amber-500" size={22} />} color="amber" />
            <StatCard title="Menunggu TTE" value={stats?.pendingApproval || 0} icon={<Clock className="text-rose-500" size={22} />} color="rose" />
            <StatCard title="Signed Bulan Ini" value={stats?.signedThisMonth || 0} icon={<CheckCircle2 className="text-indigo-500" size={22} />} color="indigo" />
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="font-bold text-slate-800 flex items-center gap-2"><Clock size={18} className="text-blue-500" /> Dokumen Terbaru</h3>
                <button onClick={() => navigate('/e-office/surat-keluar')} className="text-xs font-semibold text-blue-600 hover:underline">Lihat Semua</button>
            </div>
            <div className="divide-y divide-slate-100">
                {stats?.recentDocuments?.length > 0 ? stats.recentDocuments.map(doc => (
                    <div key={doc.id} className="p-4 hover:bg-slate-50 transition-colors flex items-center justify-between cursor-pointer" onClick={() => setViewingDoc(doc)}>
                        <div className="flex items-center gap-3">
                            <div className={`p-2 rounded-lg ${doc.type === 'SURAT_MASUK' ? 'bg-blue-100 text-blue-600' : 'bg-emerald-100 text-emerald-600'}`}>
                                {doc.type === 'SURAT_MASUK' ? <Inbox size={18} /> : <Send size={18} />}
                            </div>
                            <div>
                                <div className="font-semibold text-slate-800 text-sm">{doc.subject}</div>
                                <div className="text-[11px] text-slate-500 flex items-center gap-2">
                                    <span>{doc.number || 'Draft'}</span><span>•</span><span>{formatDate(doc.date)}</span>
                                </div>
                            </div>
                        </div>
                        <StatusBadge status={doc.status} />
                    </div>
                )) : (
                    <div className="p-8 text-center text-slate-400 text-sm italic">Belum ada dokumen</div>
                )}
            </div>
        </div>
    </div>
);

const LampiranPreview = ({ doc }) => {
    let content = {};
    try { content = JSON.parse(doc.content || '{}'); } catch (e) { }
    const hasText = content.lampiranText && content.lampiranText.trim();

    const photoUrls = (doc.fileUrl || '').split(',').filter(url => url.trim());
    const hasPhoto = photoUrls.some(url =>
        url.toLowerCase().endsWith('.jpg') ||
        url.toLowerCase().endsWith('.jpeg') ||
        url.toLowerCase().endsWith('.png') ||
        url.toLowerCase().endsWith('.webp')
    );

    if (!hasText && !hasPhoto) return null;

    return (
        <div className="mt-8 pt-6 border-t border-slate-100">
            <div className="text-[11px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                <Paperclip size={14} /> Lampiran Dokumen
            </div>
            {hasText && (
                <div className="bg-slate-50 p-4 rounded-xl mb-4">
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Teks Lampiran</div>
                    <div className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">{content.lampiranText}</div>
                </div>
            )}
            {hasPhoto && (
                <div className="space-y-4">
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Foto / Gambar Lampiran</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {photoUrls.map((url, idx) => {
                            const isImage = url.toLowerCase().endsWith('.jpg') ||
                                url.toLowerCase().endsWith('.jpeg') ||
                                url.toLowerCase().endsWith('.png') ||
                                url.toLowerCase().endsWith('.webp');
                            if (!isImage) return null;
                            return (
                                <div key={idx} className="rounded-xl overflow-hidden border border-slate-100 shadow-sm bg-white p-2">
                                    <img
                                        src={url.startsWith('http') || url.startsWith('/') ? url : `/api/media/${url}`}
                                        alt={`Lampiran ${idx + 1}`}
                                        className="w-full h-auto max-h-[400px] object-contain rounded-lg cursor-pointer hover:opacity-90 transition-opacity"
                                        onClick={() => window.open(url.startsWith('http') || url.startsWith('/') ? url : `/api/media/${url}`, '_blank')}
                                    />
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

/**
 * FormattedContentRenderer: Renders structured or plain text letter bodies with beautiful hanging indents,
 * aligned biodata fields (Nama :, Jabatan :, etc.), and multi-level points (1., 2., a., b.).
 */
const FormattedContentRenderer = ({ content, fallbackText = '' }) => {
    // 1. Recursive / robust unpack of content
    let target = null;
    if (typeof content === 'object' && content !== null) {
        target = content;
    } else if (typeof content === 'string' && content.trim()) {
        try {
            target = JSON.parse(content);
        } catch (e) {
            target = content;
        }
    }

    // If target has a .body property that is itself a JSON string or object, merge it
    if (target && typeof target === 'object' && target.body) {
        if (typeof target.body === 'object' && target.body !== null) {
            target = { ...target, ...target.body };
        } else if (typeof target.body === 'string') {
            try {
                const pb = JSON.parse(target.body);
                if (pb && typeof pb === 'object') {
                    target = { ...target, ...pb };
                }
            } catch (e) {}
        }
    }

    // Helper: render paragraphs that might contain biodata lines ("Nama : ...", "Jabatan : ...")
    const renderTextWithBiodata = (text) => {
        if (!text) return null;
        const lines = String(text).split('\n');
        return (
            <div className="space-y-1.5 leading-relaxed text-slate-700">
                {lines.map((line, idx) => {
                    const trimmed = line.trim();
                    if (!trimmed) return <div key={idx} className="h-2" />;

                    // Biodata check: Label : Value (Label length 2-25 chars, no http or sentences)
                    const bioMatch = trimmed.match(/^([A-Za-z0-9\s\/\.\-]{2,25})\s*:\s*(.+)$/);
                    if (bioMatch && !trimmed.toLowerCase().startsWith('http') && !trimmed.toLowerCase().startsWith('catatan') && !trimmed.toLowerCase().startsWith('yth') && !trimmed.toLowerCase().startsWith('di ')) {
                        return (
                            <div key={idx} className="grid grid-cols-[120px_16px_1fr] sm:grid-cols-[150px_20px_1fr] items-baseline text-xs sm:text-sm pl-2 sm:pl-4 py-0.5">
                                <span className="text-slate-600 font-semibold">{bioMatch[1].trim()}</span>
                                <span className="text-slate-400 font-bold text-center">:</span>
                                <span className="text-slate-800 font-medium">{bioMatch[2].trim()}</span>
                            </div>
                        );
                    }

                    return (
                        <div key={idx} className="text-xs sm:text-sm text-slate-700 text-justify leading-relaxed">
                            {line}
                        </div>
                    );
                })}
            </div>
        );
    };

    // Helper: render point text highlighting title prefix if present (e.g. "Kesesuaian Titik Lokasi: Penempatan...")
    const renderPointText = (text) => {
        if (!text) return '';
        const colonIdx = text.indexOf(':');
        if (colonIdx > 2 && colonIdx <= 45) {
            const label = text.substring(0, colonIdx + 1);
            const rest = text.substring(colonIdx + 1);
            return (
                <span>
                    <strong className="text-slate-800 font-bold">{label}</strong>
                    {rest}
                </span>
            );
        }
        return text;
    };

    // Case 1: Structured Object with points, pembukaan, or penutup
    if (target && typeof target === 'object' && (target.points || target.pembukaan || target.penutup)) {
        const points = Array.isArray(target.points) ? target.points : [];
        return (
            <div className="space-y-3.5 text-slate-700 leading-relaxed text-xs sm:text-sm">
                {target.pembukaan && renderTextWithBiodata(target.pembukaan)}

                {points.length > 0 && (
                    <div className="space-y-2.5 my-2">
                        {points.map((p, idx) => {
                            const pt = typeof p === 'string' ? { text: p, subs: [] } : (p || { text: '', subs: [] });
                            if (!pt.text && (!pt.subs || pt.subs.length === 0)) return null;
                            return (
                                <div key={idx} className="space-y-1.5">
                                    <div className="flex items-start gap-2.5">
                                        <span className="font-bold text-slate-800 min-w-[24px] shrink-0 text-right">{idx + 1}.</span>
                                        <div className="flex-1 text-slate-700 text-justify leading-relaxed">
                                            {renderPointText(pt.text)}
                                        </div>
                                    </div>
                                    {pt.subs && pt.subs.length > 0 && (
                                        <div className="pl-8 sm:pl-10 space-y-1">
                                            {pt.subs.filter(s => s && String(s).trim()).map((sub, sIdx) => (
                                                <div key={sIdx} className="flex items-start gap-2">
                                                    <span className="font-semibold text-slate-600 min-w-[20px] shrink-0 text-right">
                                                        {String.fromCharCode(97 + sIdx)}.
                                                    </span>
                                                    <div className="flex-1 text-slate-600 text-justify leading-relaxed">
                                                        {sub}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}

                {target.penutup && renderTextWithBiodata(target.penutup)}
            </div>
        );
    }

    // Case 2: Plain text (or string extracted from target.body / target.text)
    let rawText = '';
    if (typeof target === 'string') {
        rawText = target;
    } else if (target && typeof target === 'object') {
        rawText = target.body || target.text || '';
    } else if (typeof fallbackText === 'string') {
        rawText = fallbackText;
    }

    // If rawText is itself a JSON string of points / pembukaan, try once more
    if (typeof rawText === 'string' && rawText.trim().startsWith('{') && rawText.trim().endsWith('}')) {
        try {
            const nested = JSON.parse(rawText);
            if (nested && (nested.points || nested.pembukaan || nested.penutup)) {
                return <FormattedContentRenderer content={nested} fallbackText={fallbackText} />;
            }
        } catch (e) {}
    }

    if (!rawText || !String(rawText).trim()) return <span className="text-slate-400 italic">(Tanpa isi)</span>;

    const lines = String(rawText).split('\n');
    return (
        <div className="space-y-1.5 text-slate-700 leading-relaxed text-xs sm:text-sm">
            {lines.map((line, idx) => {
                const trimmed = line.trim();
                if (!trimmed) return <div key={idx} className="h-2" />;

                const subMatch = line.match(/^(\s*)([a-zA-Z][\.\)]|[ivxLCDM]+[\.\)])\s+(.*)/i);
                const mainMatch = line.match(/^(\s*)(\d+[\.\)]|[•\-\*])\s+(.*)/);
                const bioMatch = trimmed.match(/^([A-Za-z0-9\s\/\.\-]{2,25})\s*:\s*(.+)$/);

                if (subMatch && (line.startsWith(' ') || line.startsWith('\t') || subMatch[1].length > 0 || subMatch[2].length <= 3)) {
                    return (
                        <div key={idx} className="flex items-start gap-2 pl-6 sm:pl-8">
                            <span className="font-semibold text-slate-600 min-w-[20px] shrink-0 text-right">{subMatch[2]}</span>
                            <span className="flex-1 text-slate-600 text-justify">{subMatch[3]}</span>
                        </div>
                    );
                }
                if (mainMatch) {
                    return (
                        <div key={idx} className="flex items-start gap-2.5 pl-1">
                            <span className="font-bold text-slate-800 min-w-[24px] shrink-0 text-right">{mainMatch[2]}</span>
                            <span className="flex-1 text-slate-700 text-justify leading-relaxed">{renderPointText(mainMatch[3])}</span>
                        </div>
                    );
                }
                if (bioMatch && !trimmed.toLowerCase().startsWith('http') && !trimmed.toLowerCase().startsWith('catatan') && !trimmed.toLowerCase().startsWith('yth') && !trimmed.toLowerCase().startsWith('di ')) {
                    return (
                        <div key={idx} className="grid grid-cols-[120px_16px_1fr] sm:grid-cols-[150px_20px_1fr] items-baseline text-xs sm:text-sm pl-2 sm:pl-4 py-0.5">
                            <span className="text-slate-600 font-semibold">{bioMatch[1].trim()}</span>
                            <span className="text-slate-400 font-bold text-center">:</span>
                            <span className="text-slate-800 font-medium">{bioMatch[2].trim()}</span>
                        </div>
                    );
                }
                return <div key={idx} className="text-slate-700 text-justify leading-relaxed">{line}</div>;
            })}
        </div>
    );
};

/**
 * PointListEditor: Interactive builder for multi-level points (1., 2., 3. and a., b., c.)
 * With quick toolbars & toggle between structured mode and smart plain text mode
 */
const PointListEditor = ({ value, onChange, label = "Isi Dokumen & Butir Poin" }) => {
    const [editorMode, setEditorMode] = useState('structured'); // 'structured' or 'raw'

    const unpackEditorValue = (val) => {
        if (!val) return null;
        let v = val;
        if (typeof v === 'string') {
            try { v = JSON.parse(v); } catch (e) {}
        }
        if (v && typeof v === 'object' && v.body) {
            if (typeof v.body === 'object' && v.body !== null) return { ...v, ...v.body };
            if (typeof v.body === 'string') {
                try {
                    const pb = JSON.parse(v.body);
                    if (pb && typeof pb === 'object') return { ...v, ...pb };
                } catch (e) {}
            }
        }
        return v;
    };
    
    // Parse initial value
    const [pembukaan, setPembukaan] = useState(() => {
        const unpacked = unpackEditorValue(value);
        if (typeof unpacked === 'object' && unpacked !== null) return unpacked.pembukaan || '';
        return '';
    });

    const [points, setPoints] = useState(() => {
        const unpacked = unpackEditorValue(value);
        if (typeof unpacked === 'object' && unpacked !== null && Array.isArray(unpacked.points)) {
            return unpacked.points.map(p => typeof p === 'string' ? { text: p, subs: [] } : { text: p.text || '', subs: p.subs || [] });
        }
        return [{ text: '', subs: [] }];
    });

    const [penutup, setPenutup] = useState(() => {
        const unpacked = unpackEditorValue(value);
        if (typeof unpacked === 'object' && unpacked !== null) return unpacked.penutup || '';
        return '';
    });

    const [rawText, setRawText] = useState(() => {
        if (typeof value === 'string') return value;
        if (typeof value === 'object' && value !== null) {
            let str = '';
            if (value.pembukaan) str += value.pembukaan + '\n\n';
            if (value.points && Array.isArray(value.points)) {
                value.points.forEach((p, idx) => {
                    const txt = typeof p === 'string' ? p : p.text;
                    str += `${idx + 1}. ${txt}\n`;
                    if (p.subs && Array.isArray(p.subs)) {
                        p.subs.forEach((s, sIdx) => {
                            str += `   ${String.fromCharCode(97 + sIdx)}. ${s}\n`;
                        });
                    }
                });
            }
            if (value.penutup) str += '\n' + value.penutup;
            return str.trim();
        }
        return '';
    });

    const notifyStructuredChange = (newPem, newPts, newPen) => {
        const obj = { pembukaan: newPem, points: newPts, penutup: newPen };
        onChange(obj);
    };

    const handleAddPoint = () => {
        const newPts = [...points, { text: '', subs: [] }];
        setPoints(newPts);
        notifyStructuredChange(pembukaan, newPts, penutup);
    };

    const handleRemovePoint = (idx) => {
        const newPts = points.filter((_, i) => i !== idx);
        setPoints(newPts);
        notifyStructuredChange(pembukaan, newPts, penutup);
    };

    const handlePointTextChange = (idx, text) => {
        const newPts = [...points];
        newPts[idx] = { ...newPts[idx], text };
        setPoints(newPts);
        notifyStructuredChange(pembukaan, newPts, penutup);
    };

    const handleAddSub = (idx) => {
        const newPts = [...points];
        newPts[idx] = { ...newPts[idx], subs: [...(newPts[idx].subs || []), ''] };
        setPoints(newPts);
        notifyStructuredChange(pembukaan, newPts, penutup);
    };

    const handleRemoveSub = (pIdx, sIdx) => {
        const newPts = [...points];
        newPts[pIdx] = { ...newPts[pIdx], subs: newPts[pIdx].subs.filter((_, i) => i !== sIdx) };
        setPoints(newPts);
        notifyStructuredChange(pembukaan, newPts, penutup);
    };

    const handleSubTextChange = (pIdx, sIdx, text) => {
        const newPts = [...points];
        const newSubs = [...(newPts[pIdx].subs || [])];
        newSubs[sIdx] = text;
        newPts[pIdx] = { ...newPts[pIdx], subs: newSubs };
        setPoints(newPts);
        notifyStructuredChange(pembukaan, newPts, penutup);
    };

    const insertRawHelper = (prefix) => {
        setRawText(prev => {
            const trimmed = prev.trimEnd();
            const next = trimmed ? `${trimmed}\n${prefix}` : prefix;
            onChange(next);
            return next;
        });
    };

    return (
        <div className="col-span-full space-y-4 bg-slate-50/80 p-5 rounded-2xl border border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <label className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-2">
                    <ListOrdered size={16} className="text-blue-600" />
                    <span>{label}</span>
                </label>
                <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs self-start sm:self-auto">
                    <button
                        type="button"
                        onClick={() => {
                            setEditorMode('structured');
                            notifyStructuredChange(pembukaan, points, penutup);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                            editorMode === 'structured' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                        <ListOrdered size={13} />
                        <span>Mode Poin Berstruktur (1, 2, 3 → a, b, c)</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setEditorMode('raw');
                            onChange(rawText);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                            editorMode === 'raw' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                        <FileText size={13} />
                        <span>Mode Teks Bebas</span>
                    </button>
                </div>
            </div>

            {editorMode === 'structured' ? (
                <div className="space-y-4 animate-in fade-in duration-200">
                    <div>
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5 block">
                            Paragraf Pengantar / Pembuka (Opsional)
                        </label>
                        <textarea
                            rows={2}
                            value={pembukaan}
                            onChange={(e) => {
                                setPembukaan(e.target.value);
                                notifyStructuredChange(e.target.value, points, penutup);
                            }}
                            placeholder="Contoh: Sehubungan dengan agenda kegiatan sarana yayasan, bersama ini kami sampaikan ketentuan sebagai berikut:"
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white outline-none text-xs font-medium focus:ring-2 focus:ring-blue-500"
                        />
                    </div>

                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <label className="text-[10px] font-black text-slate-700 uppercase tracking-widest flex items-center gap-1.5">
                                <span>Butir Poin Surat (1, 2, 3...) & Sub-Poin (a, b, c...)</span>
                            </label>
                            <button
                                type="button"
                                onClick={handleAddPoint}
                                className="px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                            >
                                <Plus size={14} /> + Tambah Poin Utama (1, 2, 3...)
                            </button>
                        </div>

                        <div className="space-y-3">
                            {points.map((point, pIdx) => (
                                <div key={pIdx} className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-2.5">
                                    <div className="flex items-start gap-2.5">
                                        <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 shadow-2xs">
                                            {pIdx + 1}
                                        </div>
                                        <textarea
                                            rows={2}
                                            value={point.text}
                                            onChange={(e) => handlePointTextChange(pIdx, e.target.value)}
                                            placeholder={`Isi Poin ${pIdx + 1}...`}
                                            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 outline-none text-xs font-medium focus:ring-2 focus:ring-blue-500"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => handleAddSub(pIdx)}
                                            className="px-2.5 py-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-lg text-[11px] font-bold shrink-0 flex items-center gap-1 cursor-pointer"
                                            title="Tambah Sub-Poin Huruf (a, b, c)"
                                        >
                                            <Plus size={12} /> + Sub (a, b, c)
                                        </button>
                                        {points.length > 1 && (
                                            <button
                                                type="button"
                                                onClick={() => handleRemovePoint(pIdx)}
                                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg shrink-0 transition"
                                                title="Hapus Poin Ini"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        )}
                                    </div>

                                    {point.subs && point.subs.length > 0 && (
                                        <div className="ml-9 pl-3 border-l-2 border-emerald-200 space-y-2 pt-1">
                                            {point.subs.map((sub, sIdx) => (
                                                <div key={sIdx} className="flex items-center gap-2">
                                                    <div className="w-6 h-6 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center text-[11px] font-bold shrink-0">
                                                        {String.fromCharCode(97 + sIdx)}
                                                    </div>
                                                    <input
                                                        type="text"
                                                        value={sub}
                                                        onChange={(e) => handleSubTextChange(pIdx, sIdx, e.target.value)}
                                                        placeholder={`Sub-poin ${String.fromCharCode(97 + sIdx)}...`}
                                                        className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 outline-none text-xs font-medium bg-slate-50/50 focus:bg-white focus:ring-2 focus:ring-emerald-500"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemoveSub(pIdx, sIdx)}
                                                        className="p-1 text-slate-300 hover:text-rose-500 hover:bg-rose-50 rounded"
                                                        title="Hapus Sub-Poin"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    <div>
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5 block">
                            Paragraf Penutup (Opsional)
                        </label>
                        <textarea
                            rows={2}
                            value={penutup}
                            onChange={(e) => {
                                setPenutup(e.target.value);
                                notifyStructuredChange(pembukaan, points, e.target.value);
                            }}
                            placeholder="Contoh: Demikian surat ini kami sampaikan, atas perhatian dan kerjasamanya kami ucapkan terima kasih."
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white outline-none text-xs font-medium focus:ring-2 focus:ring-blue-500"
                        />
                    </div>
                </div>
            ) : (
                <div className="space-y-2 animate-in fade-in duration-200">
                    <div className="flex flex-wrap items-center gap-1.5 bg-white p-2 rounded-xl border border-slate-200">
                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider mr-1 flex items-center gap-1">
                            Toolbar Sisip:
                        </span>
                        <button
                            type="button"
                            onClick={() => insertRawHelper('1. ')}
                            className="px-2.5 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-xs font-bold transition cursor-pointer"
                        >
                            + 1. Poin Utama
                        </button>
                        <button
                            type="button"
                            onClick={() => insertRawHelper('   a. ')}
                            className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg text-xs font-bold transition cursor-pointer"
                        >
                            + a. Sub-Poin
                        </button>
                        <button
                            type="button"
                            onClick={() => insertRawHelper('• ')}
                            className="px-2.5 py-1 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-bold transition cursor-pointer"
                        >
                            + • Simbol Bullet
                        </button>
                    </div>

                    <textarea
                        rows={8}
                        value={rawText}
                        onChange={(e) => {
                            setRawText(e.target.value);
                            onChange(e.target.value);
                        }}
                        placeholder="Tuliskan isi surat Anda secara bebas di sini... (Gunakan tombol di atas untuk menyisipkan penomoran rapi)"
                        className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-white outline-none text-xs sm:text-sm font-medium leading-relaxed focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-[11px] text-slate-500 italic">
                        💡 Sistem otomatis memformat nomor poin (1., 2.) dan sub-poin (a., b.) agar rata dan rapi dengan indentasi gantung saat dicetak ke PDF.
                    </p>
                </div>
            )}
        </div>
    );
};

const ListView = ({
    loading,
    filteredDocs,
    searchQuery,
    setSearchQuery,
    categoryFilter,
    setCategoryFilter,
    showCategoryFilter,
    setViewingDoc,
    setEditingDoc,
    setIsFormOpen,
    isSuperAdmin,
    handleDelete,
    handleSendWA,
    sendingWA,
    handleTogglePaymentStatus,
    setSendDocWATarget,
    limitFilter,
    setLimitFilter,
    startDateFilter,
    setStartDateFilter,
    endDateFilter,
    setEndDateFilter,
    statusFilter = 'ALL',
    setStatusFilter,
    onOpenAgenda,
    onOpenDisposition,
    activeTab
}) => {
    const slicedDocs = limitFilter === 'all' ? filteredDocs : filteredDocs.slice(0, Number(limitFilter));

    return (
        <div className="space-y-4">
            {/* Filter and Limit Controls */}
            <div className="flex flex-col gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1 flex-wrap">
                        {/* Search */}
                        <div className="relative flex-1 min-w-[240px]">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                            <input
                                type="text"
                                placeholder="Cari subjek, nomor, pengirim..."
                                className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all text-sm font-semibold text-slate-800"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                        </div>

                        {/* Category Filter */}
                        {showCategoryFilter && (
                            <div className="relative shrink-0 min-w-[160px]">
                                <select
                                    className="pl-3 pr-8 py-2 w-full rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none bg-white text-sm font-bold text-slate-700 appearance-none cursor-pointer hover:border-slate-300 transition-all"
                                    value={categoryFilter}
                                    onChange={(e) => setCategoryFilter(e.target.value)}
                                >
                                    <option value="">📁 Semua Kategori</option>
                                    <option value="Undangan">✉️ Undangan</option>
                                    <option value="Tugas">📋 Tugas</option>
                                    <option value="Keputusan">⚖️ Keputusan</option>
                                    <option value="Keterangan">📝 Keterangan</option>
                                    <option value="Pemberitahuan">📢 Pemberitahuan</option>
                                    <option value="Rekomendasi">🏅 Rekomendasi</option>
                                    <option value="SOP">📖 SOP</option>
                                    <option value="Surat Teguran">⚠️ Surat Teguran</option>
                                    <option value="Surat Peringatan">🚫 Surat Peringatan</option>
                                    <option value="SPK">📜 SPK / Kontrak</option>
                                    <option value="Berita Acara Kerusakan">🚨 Berita Acara Kerusakan</option>
                                    <option value="BAST">📦 BAST</option>
                                    <option value="MOU">🤝 MOU / MoU</option>
                                    <option value="Pesanan">🛒 Pesanan</option>
                                    <option value="Edaran">📄 Edaran</option>
                                    <option value="Umum">🏢 Umum</option>
                                    <option value="Berita Acara Kunjungan">🚗 Kunjungan</option>
                                    <option value="Lainnya">📎 Lainnya</option>
                                </select>
                                <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                                    <Filter size={14} />
                                </div>
                            </div>
                        )}

                        {/* Date Range Filter */}
                        <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-xl border border-slate-200 shrink-0">
                            <Calendar className="text-slate-400 ml-1.5 shrink-0" size={16} />
                            <input
                                type="date"
                                className="bg-transparent border-none text-xs font-bold text-slate-700 outline-none cursor-pointer w-[115px]"
                                value={startDateFilter}
                                onChange={(e) => setStartDateFilter(e.target.value)}
                                title="Tanggal Mulai"
                            />
                            <span className="text-slate-400 text-xs font-bold shrink-0">s/d</span>
                            <input
                                type="date"
                                className="bg-transparent border-none text-xs font-bold text-slate-700 outline-none cursor-pointer w-[115px]"
                                value={endDateFilter}
                                onChange={(e) => setEndDateFilter(e.target.value)}
                                title="Tanggal Akhir"
                            />
                            {(startDateFilter || endDateFilter) && (
                                <button
                                    onClick={() => { setStartDateFilter(''); setEndDateFilter(''); }}
                                    className="p-1 hover:bg-slate-200 rounded-full text-slate-400 hover:text-slate-600 shrink-0"
                                    title="Hapus filter tanggal"
                                >
                                    <X size={12} />
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Right Controls: Agenda Button & Limit */}
                    <div className="flex items-center gap-2 shrink-0 lg:ml-auto">
                        {onOpenAgenda && (
                            <button
                                type="button"
                                onClick={onOpenAgenda}
                                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
                                title="Buka Buku Register & Agenda Surat"
                            >
                                <ClipboardList size={15} />
                                <span>Buku Agenda</span>
                            </button>
                        )}
                        <span className="text-xs font-bold text-slate-500 ml-1">Limit:</span>
                        <div className="relative">
                            <select
                                className="pl-3 pr-8 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none bg-white text-sm font-bold text-slate-700 appearance-none cursor-pointer hover:border-slate-300 transition-all min-w-[85px]"
                                value={limitFilter}
                                onChange={(e) => setLimitFilter(e.target.value)}
                            >
                                <option value="10">10</option>
                                <option value="25">25</option>
                                <option value="all">Semua</option>
                            </select>
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                                <ChevronRight className="rotate-90" size={14} />
                            </div>
                        </div>
                    </div>
                </div>

                {/* Status Filter Pills */}
                {setStatusFilter && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pt-2 border-t border-slate-100" style={{ scrollbarWidth: 'none' }}>
                        <span className="text-xs font-black text-slate-400 mr-1 flex items-center gap-1 shrink-0 uppercase tracking-wider">
                            <Filter size={12} /> Status:
                        </span>
                        {activeTab === 'surat-masuk' ? (
                            [
                                { id: 'ALL', label: 'Semua Masuk' },
                                { id: 'HAS_DISPOSITION', label: '📋 Ada Disposisi' },
                                { id: 'NO_DISPOSITION', label: '⏳ Belum Disposisi' }
                            ].map(p => (
                                <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => setStatusFilter(p.id)}
                                    className={`px-3 py-1 rounded-full text-xs font-bold transition cursor-pointer shrink-0 ${
                                        statusFilter === p.id ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                    }`}
                                >
                                    {p.label}
                                </button>
                            ))
                        ) : (
                            [
                                { id: 'ALL', label: 'Semua Status' },
                                { id: 'DRAFT', label: '📝 Draft' },
                                { id: 'PENDING_APPROVAL', label: '⏳ Menunggu TTE' },
                                { id: 'SIGNED', label: '✓ Ditandatangani' },
                                { id: 'REJECTED', label: '✗ Ditolak' }
                            ].map(p => (
                                <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => setStatusFilter(p.id)}
                                    className={`px-3 py-1 rounded-full text-xs font-bold transition cursor-pointer shrink-0 ${
                                        statusFilter === p.id ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                    }`}
                                >
                                    {p.label}
                                </button>
                            ))
                        )}
                    </div>
                )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                            <th className="px-6 py-4 font-bold text-slate-700">Dokumen</th>
                            <th className="px-6 py-4 font-bold text-slate-700">Kategori</th>
                            <th className="px-6 py-4 font-bold text-slate-700">Tanggal</th>
                            <th className="px-6 py-4 font-bold text-slate-700">Status</th>
                            <th className="px-6 py-4 font-bold text-slate-700 text-right">Aksi</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {loading ? (
                            <tr><td colSpan="5" className="px-6 py-12 text-center text-slate-400 italic">Memuat data...</td></tr>
                        ) : filteredDocs.length === 0 ? (
                            <tr><td colSpan="5" className="px-6 py-12 text-center text-slate-400 italic">Tidak ada dokumen ditemukan</td></tr>
                        ) : slicedDocs.map(doc => (
                            <tr key={doc.id} className="hover:bg-slate-50/50 transition-colors group">
                                <td className="px-6 py-4">
                                    <div className="flex items-center gap-3">
                                        <div className={`p-2 rounded-lg ${doc.type === 'SURAT_MASUK' ? 'bg-blue-100 text-blue-600' : 'bg-emerald-100 text-emerald-600'}`}>
                                            {doc.type === 'SURAT_MASUK' ? <Inbox size={18} /> : <Send size={18} />}
                                        </div>
                                        <div>
                                            <div className="font-bold text-slate-800 line-clamp-1">{doc.subject}</div>
                                            <div className="text-[11px] text-slate-500 font-medium">
                                                {doc.number || 'Draft'} {doc.senderName && `• Dari: ${doc.senderName}`}
                                            </div>
                                        </div>
                                    </div>
                                </td>
                                <td className="px-6 py-4">
                                    <div className="flex items-center gap-1.5 text-slate-600">
                                        <Tag size={14} className="text-slate-400" />
                                        {doc.category || '-'}
                                    </div>
                                </td>
                                <td className="px-6 py-4 text-slate-600 font-medium">{formatDate(doc.date)}</td>
                                <td className="px-6 py-4">
                                    <StatusBadge status={doc.status} />
                                    {doc.type === 'SURAT_MASUK' && (
                                        <div className="mt-1">
                                            {doc.dispositions && doc.dispositions.length > 0 ? (
                                                <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-full text-[10px] font-bold">
                                                    📋 {doc.dispositions.length} Disposisi
                                                </span>
                                            ) : (
                                                <span className="px-2 py-0.5 bg-slate-100 text-slate-500 rounded-full text-[10px] font-semibold">
                                                    ⏳ Belum Disposisi
                                                </span>
                                            )}
                                        </div>
                                    )}
                                    {doc.type === 'INVOICE' && (
                                        <div className="mt-1">
                                            {getPaymentStatus(doc) === 'PAID' ? (
                                                <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded-full text-[10px] font-black uppercase tracking-widest">LUNAS</span>
                                            ) : (
                                                <span className="px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full text-[10px] font-black uppercase tracking-widest">BELUM LUNAS</span>
                                            )}
                                        </div>
                                    )}
                                    {doc.category === 'Pesanan' && (() => {
                                        try {
                                            const pc = JSON.parse(doc.content || '{}');
                                            const cd = Array.isArray(pc) ? {} : pc;
                                            const os = cd.orderStatus || 'PENDING';
                                            const dl = cd.deadline || '';
                                            const colors = { PENDING: 'bg-amber-100 text-amber-700', PROCESSING: 'bg-blue-100 text-blue-700', COMPLETED: 'bg-green-100 text-green-700', CANCELLED: 'bg-red-100 text-red-700' };
                                            return (
                                                <div className="mt-1 flex flex-col gap-0.5">
                                                    <span className={`px-2 py-0.5 ${colors[os] || colors.PENDING} rounded-full text-[10px] font-black uppercase tracking-widest w-fit`}>{os}</span>
                                                    {dl && <span className="text-[9px] font-bold text-slate-400">DL: {dl}</span>}
                                                </div>
                                            );
                                        } catch (e) { return null; }
                                    })()}
                                    {(doc.category === 'Perintah' || doc.category === 'Surat Perintah' || (typeof doc.content === 'string' && (doc.content.includes('"orderId"') || doc.content.includes('SPO-')))) && (() => {
                                        const isSigned = !!(doc.party2Signature || doc.party2SignedAt || (typeof doc.content === 'string' && doc.content.includes('"assigneeSignature":"data:')));
                                        return (
                                            <div className="mt-1">
                                                {isSigned ? (
                                                    <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[9.5px] font-bold inline-flex items-center gap-1">
                                                        <CheckCircle2 size={11} className="text-emerald-600" /> TTD Lengkap
                                                    </span>
                                                ) : (
                                                    <span className="px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-full text-[9.5px] font-bold inline-flex items-center gap-1">
                                                        <Clock size={11} className="text-amber-600" /> Menunggu TTD Petugas
                                                    </span>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </td>
                                <td className="px-6 py-4 text-right">
                                    <div className="flex items-center justify-end gap-2">
                                        <button onClick={() => setViewingDoc(doc)} className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all" title="Lihat Detail"><Eye size={18} /></button>
                                        {doc.type === 'SURAT_MASUK' && (
                                            <button
                                                onClick={(e) => { e.stopPropagation(); onOpenDisposition && onOpenDisposition(doc); }}
                                                className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all"
                                                title="Beri / Kelola Disposisi"
                                            >
                                                <ClipboardList size={18} />
                                            </button>
                                        )}
                                        {doc.type === 'SURAT_MASUK' ? (
                                            doc.fileUrl ? (
                                                <button
                                                    onClick={() => {
                                                        const firstFile = doc.fileUrl.split(',')[0];
                                                        window.open(firstFile.startsWith('http') || firstFile.startsWith('/') ? firstFile : `/api/media/${firstFile}`, '_blank');
                                                    }}
                                                    className="p-2 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all inline-block"
                                                    title="Lihat File"
                                                >
                                                    <Download size={18} />
                                                </button>
                                            ) : null
                                        ) : (
                                            <button onClick={() => handleOpenDocument(doc)} className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all" title="Cetak PDF"><Printer size={18} /></button>
                                        )}
                                        {doc.type === 'INVOICE' && (
                                            <button
                                                onClick={(e) => { e.stopPropagation(); handleSendWA(doc.id); }}
                                                disabled={sendingWA === doc.id}
                                                className="p-2 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all"
                                                title="Kirim WA Invoice"
                                            >
                                                {sendingWA === doc.id ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                                            </button>
                                        )}
                                        <button
                                            onClick={(e) => { e.stopPropagation(); setSendDocWATarget(doc); }}
                                            className="p-2 text-slate-400 hover:text-green-600 hover:bg-green-50 rounded-lg transition-all"
                                            title="Kirim Surat via WA"
                                        >
                                            <MessageSquare size={18} />
                                        </button>
                                        {(doc.type === 'INVOICE' || doc.category === 'Invoice') && (
                                            <button
                                                onClick={(e) => { e.stopPropagation(); handleTogglePaymentStatus(doc.id, getPaymentStatus(doc)); }}
                                                className={`p-2 rounded-lg transition-all ${getPaymentStatus(doc) === 'PAID' ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'}`}
                                                title={getPaymentStatus(doc) === 'PAID' ? 'Tandai Belum Lunas' : 'Tandai Lunas'}
                                            >
                                                {getPaymentStatus(doc) === 'PAID' ? <XCircle size={18} /> : <CheckCircle size={18} />}
                                            </button>
                                        )}
                                        {(doc.status === 'DRAFT' || doc.status === 'REJECTED' || doc.status === 'PENDING_APPROVAL') && (
                                            <button onClick={() => { setEditingDoc(doc); setIsFormOpen(true); }} className="p-2 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-all" title="Edit"><Edit2 size={18} /></button>
                                        )}
                                        {isSuperAdmin && (
                                            <button onClick={() => handleDelete(doc.id)} className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all" title="Hapus"><Trash2 size={18} /></button>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden space-y-3">
                {loading ? (
                    <div className="p-8 text-center text-slate-400 italic bg-white rounded-xl border">Memuat data...</div>
                ) : filteredDocs.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 italic bg-white rounded-xl border">Tidak ada dokumen</div>
                ) : slicedDocs.map(doc => (
                    <div key={doc.id} className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm" onClick={() => setViewingDoc(doc)}>
                        <div className="flex items-start gap-3">
                            <div className={`p-2 rounded-lg shrink-0 ${doc.type === 'SURAT_MASUK' ? 'bg-blue-100 text-blue-600' : 'bg-emerald-100 text-emerald-600'}`}>
                                {doc.type === 'SURAT_MASUK' ? <Inbox size={16} /> : <Send size={16} />}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="font-bold text-slate-800 text-sm line-clamp-2">{doc.subject}</div>
                                <div className="text-[10px] text-slate-500 mt-0.5">{doc.number || 'Draft'} • {formatDate(doc.date)}</div>
                                <div className="flex items-center gap-2 mt-2 flex-wrap">
                                    <StatusBadge status={doc.status} />
                                    {doc.type === 'SURAT_MASUK' && (
                                        doc.dispositions && doc.dispositions.length > 0 ? (
                                            <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-full text-[9px] font-bold">
                                                📋 {doc.dispositions.length} Disposisi
                                            </span>
                                        ) : (
                                            <span className="px-2 py-0.5 bg-slate-100 text-slate-500 rounded-full text-[9px]">
                                                ⏳ Belum Disposisi
                                            </span>
                                        )
                                    )}
                                    {doc.category && <span className="text-[10px] text-slate-400 font-medium">{doc.category}</span>}
                                    {doc.type === 'INVOICE' && (
                                        getPaymentStatus(doc) === 'PAID'
                                            ? <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded-full text-[9px] font-black">LUNAS</span>
                                            : <span className="px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full text-[9px] font-black">BELUM LUNAS</span>
                                    )}
                                    {doc.category === 'Pesanan' && (() => {
                                        try {
                                            const pc = JSON.parse(doc.content || '{}');
                                            const cd = Array.isArray(pc) ? {} : pc;
                                            const os = cd.orderStatus || 'PENDING';
                                            const dl = cd.deadline || '';
                                            const colors = { PENDING: 'bg-amber-100 text-amber-700', PROCESSING: 'bg-blue-100 text-blue-700', COMPLETED: 'bg-green-100 text-green-700', CANCELLED: 'bg-red-100 text-red-700' };
                                            return (
                                                <>
                                                    <span className={`px-2 py-0.5 ${colors[os] || colors.PENDING} rounded-full text-[9px] font-black`}>{os}</span>
                                                    {dl && <span className="text-[8px] font-bold text-slate-400">DL: {dl}</span>}
                                                </>
                                            );
                                        } catch (e) { return null; }
                                    })()}
                                    {(doc.category === 'Perintah' || doc.category === 'Surat Perintah' || (typeof doc.content === 'string' && (doc.content.includes('"orderId"') || doc.content.includes('SPO-')))) && (() => {
                                        const isSigned = !!(doc.party2Signature || doc.party2SignedAt || (typeof doc.content === 'string' && doc.content.includes('"assigneeSignature":"data:')));
                                        return (
                                            isSigned ? (
                                                <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[9px] font-bold inline-flex items-center gap-1">
                                                    <CheckCircle2 size={10} className="text-emerald-600" /> TTD Lengkap
                                                </span>
                                            ) : (
                                                <span className="px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-full text-[9px] font-bold inline-flex items-center gap-1">
                                                    <Clock size={10} className="text-amber-600" /> Menunggu TTD
                                                </span>
                                            )
                                        );
                                    })()}
                                </div>
                            </div>
                            <div className="flex flex-col gap-1 shrink-0">
                                {doc.type === 'SURAT_MASUK' && (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onOpenDisposition && onOpenDisposition(doc);
                                        }}
                                        className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg"
                                        title="Disposisi"
                                    >
                                        <ClipboardList size={14} />
                                    </button>
                                )}
                                {doc.type === 'SURAT_MASUK' ? (
                                    doc.fileUrl && (
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                const firstFile = doc.fileUrl.split(',')[0];
                                                window.open(firstFile.startsWith('http') || firstFile.startsWith('/') ? firstFile : `/api/media/${firstFile}`, '_blank');
                                            }}
                                            className="p-1.5 text-slate-400 hover:text-emerald-600 rounded-lg"
                                        >
                                            <Download size={14} />
                                        </button>
                                    )
                                ) : (
                                    <button onClick={(e) => { e.stopPropagation(); handleOpenDocument(doc); }} className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"><Printer size={14} /></button>
                                )}
                                {doc.type === 'INVOICE' && (
                                    <button
                                        onClick={(e) => { e.stopPropagation(); handleSendWA(doc.id); }}
                                        disabled={sendingWA === doc.id}
                                        className="p-1.5 text-slate-400 hover:text-emerald-600 rounded-lg"
                                    >
                                        {sendingWA === doc.id ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                                    </button>
                                )}
                                <button
                                    onClick={(e) => { e.stopPropagation(); setSendDocWATarget(doc); }}
                                    className="p-1.5 text-slate-400 hover:text-green-600 rounded-lg"
                                    title="Kirim via WA"
                                >
                                    <MessageSquare size={14} />
                                </button>
                                {(doc.status === 'DRAFT' || doc.status === 'REJECTED' || doc.status === 'PENDING_APPROVAL') && (
                                    <button onClick={(e) => { e.stopPropagation(); setEditingDoc(doc); setIsFormOpen(true); }} className="p-1.5 text-slate-400 hover:text-amber-600 rounded-lg"><Edit2 size={14} /></button>
                                )}
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Footer / Pagination Info */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-bold text-slate-500 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <div>
                    Menampilkan {slicedDocs.length} dari {filteredDocs.length} dokumen
                </div>
                {limitFilter !== 'all' && filteredDocs.length > Number(limitFilter) && (
                    <button
                        onClick={() => setLimitFilter('all')}
                        className="text-blue-600 hover:text-blue-700 hover:underline transition-all"
                    >
                        Tampilkan Semua Dokumen
                    </button>
                )}
            </div>
        </div>
    );
};

const InfoGroup = ({ label, value, icon, full }) => {
    return (
        <div className={full ? 'col-span-full' : ''}>
            <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 flex items-center gap-1.5">
                {icon} {label}
            </div>
            <div className="text-slate-800 font-bold leading-relaxed">{value || '-'}</div>
        </div>
    );
};

const ViewModal = ({ viewingDoc, setViewingDoc, localStorage, api, formatDate, handleSendWA, sendingWA, handleTogglePaymentStatus, setSendDocWATarget, handleSubmitForApproval, setSignatureRequest, isKabidSarpras, onOpenDisposition }) => {
    if (!viewingDoc) return null;
    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-4 sm:zoom-in duration-200 max-h-[95vh] sm:max-h-[90vh] flex flex-col">
                <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-blue-600 text-white rounded-lg">
                            <FileText size={20} />
                        </div>
                        <div>
                            <h3 className="font-black text-slate-900 leading-none">Detail Dokumen</h3>
                            <p className="text-xs text-slate-500 mt-1 font-medium">{viewingDoc.number || 'DRAFT'}</p>
                        </div>
                    </div>
                    <button onClick={() => setViewingDoc(null)} className="p-2 text-slate-400 hover:text-slate-600 transition-colors">
                        <X size={24} />
                    </button>
                </div>

                <div className="p-4 sm:p-8 space-y-6 sm:space-y-8 overflow-y-auto flex-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-8">
                        <InfoGroup label="Subjek / Perihal" value={viewingDoc.subject} icon={<Tag size={16} />} full />
                        <InfoGroup label="Kategori" value={viewingDoc.category} />
                        <InfoGroup label="Prioritas" value={viewingDoc.priority} />
                        <InfoGroup label="Tanggal Dokumen" value={formatDate(viewingDoc.date, 'full')} />
                        <InfoGroup label="Penulis / Pembuat" value={viewingDoc.author?.name} />

                        {viewingDoc.type === 'SURAT_MASUK' && (
                            <>
                                <InfoGroup label="Pengirim" value={viewingDoc.senderName} />
                                <InfoGroup label="Instansi Pengirim" value={viewingDoc.senderOrg} />
                                <InfoGroup label="No. Surat Referensi" value={viewingDoc.referenceNumber} />
                                <InfoGroup label="Tanggal Diterima" value={viewingDoc.receivedDate ? formatDate(viewingDoc.receivedDate, 'full') : '-'} />
                                {viewingDoc.fileUrl && (
                                    <div className="col-span-full pt-4 space-y-2">
                                        {viewingDoc.fileUrl.split(',').filter(u => u.trim()).map((url, idx, arr) => (
                                            <a
                                                key={idx}
                                                href={url.startsWith('http') || url.startsWith('/') ? url : `/api/media/${url}`}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="flex items-center justify-center gap-2 bg-emerald-50 text-emerald-700 py-3 rounded-xl font-bold hover:bg-emerald-100 transition-colors"
                                            >
                                                <Download size={18} /> {arr.length > 1 ? `Unduh / Lihat File ${idx + 1}` : 'Unduh / Lihat File Surat Masuk'}
                                            </a>
                                        ))}
                                    </div>
                                )}

                                {/* Disposisi Section for Surat Masuk */}
                                <div className="col-span-full border-t border-slate-100 pt-6 space-y-4">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                        <div className="flex items-center gap-2">
                                            <ClipboardList className="text-blue-600" size={20} />
                                            <h4 className="font-black text-slate-900 text-sm">Disposisi & Arahan Pimpinan</h4>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    window.open(`/api/office-documents/${viewingDoc.id}/disposition-sheet?token=${localStorage.getItem('token')}`, '_blank');
                                                }}
                                                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
                                                title="Cetak Lembar Disposisi Resmi"
                                            >
                                                <Printer size={14} /> <span>Cetak Lembar Disposisi</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onOpenDisposition && onOpenDisposition(viewingDoc)}
                                                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                                            >
                                                <Plus size={14} /> <span>+ Buat Disposisi</span>
                                            </button>
                                        </div>
                                    </div>

                                    {viewingDoc.dispositions && viewingDoc.dispositions.length > 0 ? (
                                        <div className="space-y-3">
                                            {viewingDoc.dispositions.map((disp, idx) => (
                                                <div key={disp.id || idx} className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2 text-xs">
                                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                                        <div className="font-bold text-slate-900 flex items-center gap-2">
                                                            <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-[10px]">
                                                                {idx + 1}
                                                            </span>
                                                            <span>Diteruskan ke: <b className="text-blue-700">{disp.toUser?.name || 'Staf'}</b> {disp.toUser?.position ? `(${disp.toUser.position})` : ''}</span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            {disp.status === 'COMPLETED' ? (
                                                                <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 rounded-full font-bold text-[10px] flex items-center gap-1">
                                                                    <CheckCircle2 size={12} /> Selesai
                                                                </span>
                                                            ) : (
                                                                <span className="px-2.5 py-0.5 bg-amber-100 text-amber-800 rounded-full font-bold text-[10px] flex items-center gap-1">
                                                                    <Clock size={12} /> Menunggu / Proses
                                                                </span>
                                                            )}
                                                            {disp.status !== 'COMPLETED' && (
                                                                <button
                                                                    type="button"
                                                                    onClick={async () => {
                                                                        try {
                                                                            await api.patch(`/office-documents/dispositions/${disp.id}/status`, { status: 'COMPLETED' });
                                                                            alert('Status disposisi ditandai selesai!');
                                                                            disp.status = 'COMPLETED';
                                                                            setViewingDoc({ ...viewingDoc });
                                                                        } catch (err) {
                                                                            alert('Gagal update status disposisi');
                                                                        }
                                                                    }}
                                                                    className="text-[10px] font-bold text-emerald-600 hover:underline cursor-pointer"
                                                                >
                                                                    Tandai Selesai ✓
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div className="pl-7 space-y-1">
                                                        <div className="text-slate-800 font-bold">
                                                            Instruksi: <span className="text-blue-900">"{disp.instruction}"</span>
                                                        </div>
                                                        {disp.notes && (
                                                            <div className="text-slate-600 italic">
                                                                Catatan: {disp.notes}
                                                            </div>
                                                        )}
                                                        <div className="text-slate-400 flex items-center gap-4 text-[11px] pt-1">
                                                            <span>Diberikan oleh: {disp.fromUser?.name || 'Pimpinan'}</span>
                                                            {disp.deadline && <span>• Target: {formatDate(disp.deadline)}</span>}
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="p-6 bg-slate-50 border border-slate-200 border-dashed rounded-2xl text-center text-slate-400 text-xs italic">
                                            Belum ada instruksi disposisi dari pimpinan untuk surat masuk ini.
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </div>

                    {viewingDoc.status === 'SIGNED' && (
                        <div className="flex flex-col gap-4">
                            <div className="p-6 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center gap-6">
                                <div className="p-4 bg-white rounded-xl shadow-sm border border-emerald-100 shrink-0">
                                    <QrCode size={48} className="text-emerald-600" />
                                </div>
                                <div>
                                    <div className="font-black text-emerald-900 text-lg">Dokumen Terverifikasi</div>
                                    <div className="text-emerald-700 text-sm font-medium leading-relaxed">
                                        Ditandatangani oleh <span className="font-bold underline">{viewingDoc.signedBy?.name}</span> pada {formatDate(viewingDoc.signedAt, 'datetime')}.
                                    </div>
                                    <button
                                        onClick={() => window.open(`/api/office-documents/${viewingDoc.id}/tte-asset?token=${localStorage.getItem('token')}`, '_blank')}
                                        className="mt-2 text-xs font-bold text-blue-600 flex items-center gap-1 hover:underline"
                                    >
                                        <Download size={14} /> Unduh Gambar TTE (QR Code) untuk Ms. Word
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {viewingDoc.status === 'REJECTED' && (
                        <div className="p-6 bg-red-50 border border-red-100 rounded-2xl flex items-center gap-4">
                            <AlertCircle className="text-red-500 shrink-0" size={24} />
                            <div>
                                <div className="font-black text-red-900">Dokumen Ditolak</div>
                                <div className="text-red-700 text-sm font-medium">Alasan: {viewingDoc.rejectionReason || '-'}</div>
                            </div>
                        </div>
                    )}

                    <div className="space-y-4">
                        <label className="text-xs font-black text-slate-400 uppercase tracking-widest">Isi Dokumen / Rincian</label>
                        {(viewingDoc.category === 'Perintah' || (typeof viewingDoc.content === 'string' && (viewingDoc.content.includes('"orderId"') || viewingDoc.content.includes('SPO-')))) ? (
                            <div className="p-5 sm:p-6 bg-gradient-to-br from-emerald-50 via-teal-50/50 to-white border-2 border-emerald-200 rounded-2xl space-y-4 shadow-sm">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                    <div className="flex items-center gap-3.5">
                                        <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-200 shrink-0">
                                            <FileText size={22} />
                                        </div>
                                        <div>
                                            <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-200 text-emerald-800">
                                                Surat Perintah Tugas Pengadaan
                                            </span>
                                            <h4 className="font-black text-slate-900 text-base sm:text-lg mt-1 leading-snug">
                                                Surat Perintah Tugas Pengadaan Resmi
                                            </h4>
                                            <p className="text-xs text-slate-600 font-medium">Dokumen format resmi A4 terintegrasi modul Manajemen Aset &amp; Pengadaan</p>
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => {
                                            handleOpenDocument(viewingDoc);
                                            setViewingDoc(null);
                                        }}
                                        className="px-4 sm:px-5 py-2.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-700/20 flex items-center justify-center gap-2 cursor-pointer shrink-0 active:scale-95"
                                        title="Buka pratinjau surat dan cetak dokumen resmi A4"
                                    >
                                        <Printer size={15} /> Buka &amp; Cetak Surat Perintah
                                    </button>
                                </div>
                                {(() => {
                                    try {
                                        const parsed = typeof viewingDoc.content === 'string' ? JSON.parse(viewingDoc.content || '{}') : viewingDoc.content;
                                        const items = parsed.items || [];
                                        return (
                                            <div className="space-y-3 pt-1">
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                                    <div className="p-3 bg-white rounded-xl border border-emerald-100 shadow-2xs flex flex-col justify-between">
                                                        <div>
                                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Pemberi Tugas</span>
                                                            <span className="font-bold text-slate-800 text-sm block mt-0.5">{parsed.assigner?.name || 'Kepala Bidang Sarana'}</span>
                                                            <span className="text-slate-500 block text-[11px]">{parsed.assigner?.position || 'Kepala Bidang Sarana'}</span>
                                                        </div>
                                                        <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between">
                                                            <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-700">
                                                                <CheckCircle2 size={13} className="text-emerald-600" /> TTE Sah Elektronik
                                                            </span>
                                                            {(viewingDoc.signedAt || parsed.assignerTteAt) && (
                                                                <span className="text-[10px] text-slate-400">
                                                                    {formatDate(viewingDoc.signedAt || parsed.assignerTteAt, 'datetime')}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="p-3 bg-white rounded-xl border border-emerald-100 shadow-2xs flex flex-col justify-between">
                                                        <div>
                                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Petugas Penerima Perintah</span>
                                                            <span className="font-bold text-slate-800 text-sm block mt-0.5">{parsed.assignee?.name || viewingDoc.party2Name || '-'}</span>
                                                            <span className="text-slate-500 block text-[11px]">{parsed.assignee?.position || viewingDoc.party2Title || '-'} ({parsed.assignee?.unitName || 'Bidang Sarana'})</span>
                                                        </div>
                                                        {(() => {
                                                            const hasSigned = !!(parsed.assigneeSignature || viewingDoc.party2Signature || viewingDoc.party2SignedAt);
                                                            const signedTime = parsed.assigneeSignedAt || viewingDoc.party2SignedAt;
                                                            const sigImg = parsed.assigneeSignature || viewingDoc.party2Signature;
                                                            return (
                                                                <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                                                                    {hasSigned ? (
                                                                        <>
                                                                            <div className="flex items-center gap-1.5">
                                                                                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-700">
                                                                                    <CheckCircle2 size={13} className="text-emerald-600" /> Telah Ditandatangani
                                                                                </span>
                                                                                {sigImg && sigImg.startsWith('data:') && (
                                                                                    <img src={sigImg} alt="TTD Petugas" className="h-5 max-w-[60px] object-contain border border-slate-200 bg-white rounded px-0.5" />
                                                                                )}
                                                                            </div>
                                                                            {signedTime && (
                                                                                <span className="text-[10px] text-slate-400">
                                                                                    {formatDate(signedTime, 'datetime')}
                                                                                </span>
                                                                            )}
                                                                        </>
                                                                    ) : (
                                                                        <>
                                                                            <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-amber-700">
                                                                                <Clock size={13} className="text-amber-600" /> Menunggu TTD Petugas
                                                                            </span>
                                                                            <button
                                                                                onClick={() => {
                                                                                    handleOpenDocument(viewingDoc);
                                                                                    setViewingDoc(null);
                                                                                }}
                                                                                className="px-2.5 py-1 text-[10px] font-bold bg-amber-500 hover:bg-amber-600 text-white rounded-lg transition-all shadow-xs cursor-pointer active:scale-95"
                                                                            >
                                                                                Tanda Tangani
                                                                            </button>
                                                                        </>
                                                                    )}
                                                                </div>
                                                            );
                                                        })()}
                                                    </div>
                                                </div>
                                                {items.length > 0 && (
                                                    <div className="border border-emerald-200/80 rounded-xl overflow-hidden bg-white shadow-2xs">
                                                        <table className="w-full text-xs text-left border-collapse">
                                                            <thead className="bg-emerald-100/60 text-emerald-950 font-bold border-b border-emerald-200">
                                                                <tr>
                                                                    <th className="p-2.5 w-10 text-center">No</th>
                                                                    <th className="p-2.5">Nama Barang / Uraian</th>
                                                                    <th className="p-2.5">Spesifikasi</th>
                                                                    <th className="p-2.5 text-center w-20">Volume</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody className="divide-y divide-emerald-50">
                                                                {items.map((it, idx) => (
                                                                    <tr key={idx} className="hover:bg-emerald-50/40 transition-colors">
                                                                        <td className="p-2.5 text-center text-slate-500 font-medium">{idx + 1}</td>
                                                                        <td className="p-2.5 font-bold text-slate-900">{it.name}</td>
                                                                        <td className="p-2.5 text-slate-600">{it.spec || '-'}</td>
                                                                        <td className="p-2.5 text-center font-bold text-emerald-800">{it.qty} {it.unit || 'Unit'}</td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    } catch (e) { return null; }
                                })()}
                            </div>
                        ) : ['BAST', 'SURAT_KELUAR'].includes(viewingDoc.type) && ['Berita Acara', 'Serah Terima Barang', 'BAST'].includes(viewingDoc.category) ? (
                            <div className="space-y-4">
                                {/* Lokasi */}
                                {(() => {
                                    try {
                                        const content = JSON.parse(viewingDoc.content || '{}');
                                        if (content.location) {
                                            return (
                                                <div className="bg-slate-50 border border-slate-100 rounded-xl p-3 flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-400">
                                                        <Tag size={16} />
                                                    </div>
                                                    <div>
                                                        <div className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Lokasi Penyerahan (Bertempat di)</div>
                                                        <div className="text-sm font-bold text-slate-800">{content.location}</div>
                                                    </div>
                                                </div>
                                            );
                                        }
                                    } catch (e) { }
                                    return null;
                                })()}

                                {/* Pihak 1 & Pihak 2 */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 relative">
                                        <div className="text-[9px] font-black text-blue-600 uppercase tracking-widest mb-1">Pihak Pertama</div>
                                        <div className="text-sm font-bold text-slate-800">{viewingDoc.party1Name || '-'}</div>
                                        <div className="text-[11px] text-slate-500">{viewingDoc.party1Title || ''}</div>
                                        {viewingDoc.party1Org && <div className="text-[11px] font-medium text-slate-600 mt-1">{viewingDoc.party1Org}</div>}

                                        {viewingDoc.party1SignedAt && (
                                            <div className="mt-3 pt-3 border-t border-blue-200/50 flex items-center gap-2 text-[10px] font-bold text-blue-700">
                                                <ShieldCheck size={14} /> Tanda Tangan Digital OK
                                            </div>
                                        )}
                                    </div>
                                    <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3 relative">
                                        <div className="text-[9px] font-black text-emerald-600 uppercase tracking-widest mb-1">Pihak Kedua</div>
                                        <div className="text-sm font-bold text-slate-800">{viewingDoc.party2Name || '-'}</div>
                                        <div className="text-[11px] text-slate-500">{viewingDoc.party2Title || ''}</div>
                                        {viewingDoc.party2Org && <div className="text-[11px] font-medium text-slate-600 mt-1">{viewingDoc.party2Org}</div>}

                                        {viewingDoc.party2SignedAt && (
                                            <div className="mt-3 pt-3 border-t border-emerald-200/50 flex items-center gap-2 text-[10px] font-bold text-emerald-700">
                                                <CheckCircle2 size={14} /> Telah Ditandatangani
                                            </div>
                                        )}
                                    </div>
                                </div>
                                {/* Items Table */}
                                <div className="border border-slate-200 rounded-xl overflow-hidden">
                                    <table className="w-full text-left border-collapse text-sm">
                                        <thead className="bg-slate-50 text-slate-600 font-bold">
                                            <tr>
                                                <th className="p-3 border-b border-slate-200">Jenis Barang</th>
                                                <th className="p-3 border-b border-slate-200">Spesifikasi/SN</th>
                                                <th className="p-3 border-b border-slate-200 w-24">Qty</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {(() => {
                                                try {
                                                    const content = JSON.parse(viewingDoc.content || '{}');
                                                    const items = Array.isArray(content) ? content : (content.items || []);
                                                    if (items.length === 0) return <tr><td colSpan="3" className="p-4 text-center text-slate-400 italic">Tidak ada rincian barang</td></tr>;

                                                    return items.map((item, i) => (
                                                        <tr key={i} className="hover:bg-slate-50 transition-colors">
                                                            <td className="p-3 border-b border-slate-100 font-medium">{item.name}</td>
                                                            <td className="p-3 border-b border-slate-100 text-xs text-slate-500">{item.spec || '-'}</td>
                                                            <td className="p-3 border-b border-slate-100">{item.qty} {item.unit || ''}</td>
                                                        </tr>
                                                    ));
                                                } catch (e) {
                                                    return <tr><td colSpan="3" className="p-4 text-center text-slate-400 italic">Format data tidak valid</td></tr>;
                                                }
                                            })()}
                                        </tbody>
                                    </table>
                                    <LampiranPreview doc={viewingDoc} />
                                </div>
                            </div>
                        ) : (viewingDoc.type === 'INVOICE' || viewingDoc.category === 'Invoice') ? (
                            <div className="space-y-6">
                                {(() => {
                                    try {
                                        const data = JSON.parse(viewingDoc.content || '{}');
                                        const items = data.items || [];
                                        const total = items.reduce((acc, curr) => acc + (curr.total || 0), 0);
                                        return (
                                            <div className="space-y-6">
                                                <div className="border border-slate-200 rounded-xl overflow-hidden">
                                                    <table className="w-full text-left border-collapse text-xs">
                                                        <thead className="bg-slate-50 text-slate-600 font-bold uppercase">
                                                            <tr>
                                                                <th className="p-3 border-b border-slate-200">Barang / Jasa</th>
                                                                <th className="p-3 border-b border-slate-200 w-16">Qty</th>
                                                                <th className="p-3 border-b border-slate-200 w-32 text-right">Total</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {items.map((item, i) => {
                                                                const price = parseFloat(item.price) || 0;
                                                                const total = (parseFloat(item.qty) || 0) * price;
                                                                return (
                                                                    <tr key={i} className="hover:bg-slate-50 transition-colors">
                                                                        <td className="p-3 border-b border-slate-100 font-medium">
                                                                            {item.name}
                                                                            {item.spec && <div className="text-[10px] text-slate-400 font-normal">{item.spec}</div>}
                                                                        </td>
                                                                        <td className="p-3 border-b border-slate-100 font-bold">{item.qty} {item.unit}</td>
                                                                        <td className="p-3 border-b border-slate-100 text-right font-black text-blue-700">
                                                                            {price > 0 ? (
                                                                                new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(total)
                                                                            ) : (
                                                                                <span className="text-slate-400 italic font-medium">Menyusul</span>
                                                                            )}
                                                                        </td>
                                                                    </tr>
                                                                );
                                                            })}
                                                            <tr className="bg-blue-50/30">
                                                                <td colSpan="2" className="p-3 text-right font-bold text-slate-500 uppercase tracking-widest text-[10px]">Total Tagihan</td>
                                                                <td className="p-3 text-right font-black text-blue-800 text-sm">
                                                                    {items.some(it => !(parseFloat(it.price) > 0)) ? (
                                                                        <span className="text-slate-400 italic">Menyusul</span>
                                                                    ) : (
                                                                        new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(total)
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        </tbody>
                                                    </table>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                                                        <span className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Informasi Pembayaran</span>
                                                        <div className="space-y-1">
                                                            <div className="text-sm font-bold text-slate-800">{data.bankInfo?.bankName || '-'}</div>
                                                            <div className="text-xs font-medium text-slate-500">{data.bankInfo?.bankAccountNumber || '-'} a.n {data.bankInfo?.bankAccountName || '-'}</div>
                                                        </div>
                                                    </div>
                                                    <div className="p-4 bg-amber-50/50 rounded-xl border border-amber-100">
                                                        <span className="block text-[10px] font-black text-amber-600 uppercase tracking-widest mb-2">Jatuh Tempo</span>
                                                        <div className="text-sm font-black text-amber-900">{data.dueDate ? formatDate(data.dueDate, 'full') : '-'}</div>
                                                    </div>
                                                </div>

                                                {data.notes && (
                                                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 italic text-sm text-slate-600">
                                                        <span className="block text-[10px] font-black text-slate-400 uppercase tracking-widest not-italic mb-1">Catatan Tambahan</span>
                                                        {data.notes}
                                                    </div>
                                                )}
                                                <LampiranPreview doc={viewingDoc} />
                                            </div>
                                        );
                                    } catch (e) {
                                        return <p className="text-red-500 italic">Gagal memuat rincian invoice</p>;
                                    }
                                })()}
                            </div>
                        ) : viewingDoc.category === 'Pesanan' ? (
                            <div className="space-y-6">
                                <div className="text-center border-y border-slate-100 py-4">
                                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-1">Pesanan Perihal</div>
                                    <div className="text-sm font-black text-slate-900 leading-relaxed max-w-md mx-auto">{viewingDoc.subject}</div>
                                </div>
                                {/* Deadline & Order Status Inline Edit */}
                                {(() => {
                                    try {
                                        const parsedContent = JSON.parse(viewingDoc.content || '{}');
                                        const contentData = Array.isArray(parsedContent) ? { items: parsedContent } : parsedContent;
                                        const curDeadline = contentData.deadline || '';
                                        const curOrderStatus = contentData.orderStatus || 'PENDING';
                                        const statusColors = {
                                            PENDING: { bg: 'bg-amber-50', border: 'border-amber-100', text: 'text-amber-600', selectBorder: 'border-amber-200' },
                                            PROCESSING: { bg: 'bg-blue-50', border: 'border-blue-100', text: 'text-blue-600', selectBorder: 'border-blue-200' },
                                            COMPLETED: { bg: 'bg-green-50', border: 'border-green-100', text: 'text-green-600', selectBorder: 'border-green-200' },
                                            CANCELLED: { bg: 'bg-red-50', border: 'border-red-100', text: 'text-red-600', selectBorder: 'border-red-200' }
                                        };
                                        const sc = statusColors[curOrderStatus] || statusColors.PENDING;
                                        return (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 flex flex-col justify-between">
                                                    <span className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Deadline Selesai</span>
                                                    <input
                                                        type="date"
                                                        className="bg-transparent border border-slate-200 rounded-lg px-2 py-1.5 text-sm font-bold text-red-600 outline-none w-full focus:ring-2 focus:ring-red-200 transition-all"
                                                        defaultValue={curDeadline}
                                                        onBlur={async (e) => {
                                                            if (e.target.value !== curDeadline) {
                                                                try {
                                                                    const res = await api.patch(`/office-documents/${viewingDoc.id}/order-status`, { orderStatus: curOrderStatus, deadline: e.target.value });
                                                                    alert(res.data.message);
                                                                    setViewingDoc(res.data.doc);
                                                                } catch (err) {
                                                                    alert('Gagal memperbarui deadline: ' + (err.response?.data?.error || err.message));
                                                                }
                                                            }
                                                        }}
                                                    />
                                                </div>
                                                <div className={`p-4 rounded-xl border flex flex-col justify-between ${sc.bg} ${sc.border}`}>
                                                    <span className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Status Pesanan (Progress)</span>
                                                    <select
                                                        className={`bg-white border rounded-lg px-2 py-1.5 text-xs font-bold outline-none cursor-pointer w-full ${sc.text} ${sc.selectBorder} focus:ring-2 transition-all`}
                                                        defaultValue={curOrderStatus}
                                                        onChange={async (e) => {
                                                            try {
                                                                const res = await api.patch(`/office-documents/${viewingDoc.id}/order-status`, { orderStatus: e.target.value, deadline: curDeadline });
                                                                alert(res.data.message);
                                                                setViewingDoc(res.data.doc);
                                                            } catch (err) {
                                                                alert('Gagal memperbarui status: ' + (err.response?.data?.error || err.message));
                                                            }
                                                        }}
                                                    >
                                                        <option value="PENDING">🟡 PENDING (Menunggu)</option>
                                                        <option value="PROCESSING">🔵 PROCESSING (Proses)</option>
                                                        <option value="COMPLETED">🟢 COMPLETED (Selesai)</option>
                                                        <option value="CANCELLED">🔴 CANCELLED (Batal)</option>
                                                    </select>
                                                </div>
                                            </div>
                                        );
                                    } catch (e) { return null; }
                                })()}
                                <div className="border border-slate-200 rounded-xl overflow-hidden">
                                    <table className="w-full text-left border-collapse text-xs">
                                        <thead className="bg-slate-50 text-slate-600 font-bold uppercase">
                                            <tr>
                                                <th className="p-3 border-b border-slate-200">Nama Barang</th>
                                                <th className="p-3 border-b border-slate-200">Spek</th>
                                                <th className="p-3 border-b border-slate-200 w-16">Qty</th>
                                                <th className="p-3 border-b border-slate-200 w-24 text-right">Harga</th>
                                                <th className="p-3 border-b border-slate-200 w-24 text-right">Total</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {(() => {
                                                try {
                                                    const parsed = JSON.parse(viewingDoc.content || '{}');
                                                    const items = Array.isArray(parsed) ? parsed : (parsed.items || []);
                                                    const hasUnknownPrice = items.some(it => !(parseFloat(it.price) > 0));
                                                    const grandTotal = items.reduce((acc, curr) => acc + ((parseFloat(curr.qty) || 0) * (parseFloat(curr.price) || 0)), 0);

                                                    return (
                                                        <>
                                                            {items.map((item, i) => {
                                                                const price = parseFloat(item.price) || 0;
                                                                const total = (parseFloat(item.qty) || 0) * price;
                                                                return (
                                                                    <tr key={i} className="hover:bg-slate-50 transition-colors">
                                                                        <td className="p-3 border-b border-slate-100 font-bold text-slate-800">{item.name}</td>
                                                                        <td className="p-3 border-b border-slate-100 text-slate-500">{item.spec || '-'}</td>
                                                                        <td className="p-3 border-b border-slate-100 font-black text-blue-600">{item.qty} {item.unit}</td>
                                                                        <td className="p-3 border-b border-slate-100 text-right font-bold text-slate-700">
                                                                            {price > 0 ? (
                                                                                new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(price)
                                                                            ) : (
                                                                                <span className="text-slate-400 italic font-medium">Menyusul</span>
                                                                            )}
                                                                        </td>
                                                                        <td className="p-3 border-b border-slate-100 text-right font-black text-blue-700">
                                                                            {price > 0 ? (
                                                                                new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(total)
                                                                            ) : (
                                                                                <span className="text-slate-400 italic font-medium">Menyusul</span>
                                                                            )}
                                                                        </td>
                                                                    </tr>
                                                                );
                                                            })}
                                                            <tr className="bg-slate-50/50 font-black">
                                                                <td colSpan="4" className="p-3 text-right text-slate-500 uppercase tracking-widest text-[10px]">Total Perkiraan</td>
                                                                <td className="p-3 text-right text-blue-800 text-sm">
                                                                    {hasUnknownPrice ? (
                                                                        <span className="text-slate-400 italic">Menyusul</span>
                                                                    ) : (
                                                                        new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(grandTotal)
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        </>
                                                    );
                                                } catch (e) { return null; }
                                            })()}
                                        </tbody>
                                    </table>
                                </div>
                                <LampiranPreview doc={viewingDoc} />
                            </div>
                        ) : viewingDoc.category === 'Edaran' ? (
                            <div className="space-y-6">
                                {(() => {
                                    try {
                                        const data = JSON.parse(viewingDoc.content || '{}');
                                        return (
                                            <div className="space-y-6">
                                                <div className="text-center border-y border-slate-100 py-4 mb-4">
                                                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-1">Tentang</div>
                                                    <div className="text-sm font-black text-slate-900 uppercase leading-relaxed max-w-md mx-auto">{viewingDoc.subject}</div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-4 pb-6 border-b border-slate-100">
                                                    <div>
                                                        <span className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Kepada Yth.</span>
                                                        <div className="text-xs font-bold text-slate-800">{viewingDoc.party2Name}</div>
                                                    </div>
                                                    <div>
                                                        <span className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Tempat</span>
                                                        <div className="text-xs font-bold text-slate-800">{viewingDoc.party2Address}</div>
                                                    </div>
                                                </div>

                                                <div className="space-y-4">
                                                    <div>
                                                        <div className="text-[11px] font-black text-amber-600 uppercase tracking-widest mb-2 flex items-center gap-2">
                                                            <span className="w-5 h-5 rounded bg-amber-100 flex items-center justify-center text-[10px]">1</span> Latar Belakang
                                                        </div>
                                                        <div className="text-xs text-slate-600 leading-relaxed pl-7 text-justify">{data.background || '-'}</div>
                                                    </div>

                                                    <div>
                                                        <div className="text-[11px] font-black text-amber-600 uppercase tracking-widest mb-2 flex items-center gap-2">
                                                            <span className="w-5 h-5 rounded bg-amber-100 flex items-center justify-center text-[10px]">2</span> Ketentuan
                                                        </div>
                                                        <div className="space-y-3 pl-7">
                                                            {(data.points || []).map((p, i) => {
                                                                const pt = typeof p === 'string' ? { text: p, subs: [] } : p;
                                                                return (
                                                                    <div key={i}>
                                                                        <div className="flex gap-3 items-start">
                                                                            <div className="text-[10px] font-bold text-slate-400 mt-0.5">{i + 1}.</div>
                                                                            <div className="text-xs text-slate-700 leading-relaxed text-justify">{pt.text}</div>
                                                                        </div>
                                                                        {pt.subs && pt.subs.filter(s => s).length > 0 && (
                                                                            <div className="ml-8 mt-1 space-y-1">
                                                                                {pt.subs.filter(s => s).map((s, j) => (
                                                                                    <div key={j} className="flex gap-2 items-start">
                                                                                        <div className="text-[9px] font-bold text-slate-300 mt-0.5">{String.fromCharCode(97 + j)}.</div>
                                                                                        <div className="text-[11px] text-slate-500 leading-relaxed text-justify">{s}</div>
                                                                                    </div>
                                                                                ))}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                </div>
                                                <LampiranPreview doc={viewingDoc} />
                                            </div>
                                        );
                                    } catch (e) {
                                        return <p className="text-red-500 italic">Gagal memuat rincian edaran</p>;
                                    }
                                })()}
                            </div>
                        ) : viewingDoc.category === 'Keputusan' ? (
                            <div className="space-y-6">
                                {(() => {
                                    try {
                                        const data = JSON.parse(viewingDoc.content || '{}');
                                        return (
                                            <div className="space-y-6 text-xs">
                                                <div className="text-center border-y border-slate-100 py-4 mb-4">
                                                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-1">Keputusan Tentang</div>
                                                    <div className="text-sm font-black text-slate-900 uppercase leading-relaxed max-w-md mx-auto">{viewingDoc.subject}</div>
                                                </div>

                                                <div>
                                                    <div className="font-black text-amber-700 uppercase text-[10px] tracking-widest mb-2">Menimbang:</div>
                                                    <ul className="space-y-1.5 pl-4">
                                                        {(data.menimbang || []).map((item, idx) => (
                                                            <li key={idx} className="text-slate-700 flex gap-2">
                                                                <span className="font-bold text-amber-500">{String.fromCharCode(97 + idx)}.</span>
                                                                <span className="leading-relaxed text-justify">{item}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>

                                                <div>
                                                    <div className="font-black text-amber-700 uppercase text-[10px] tracking-widest mb-2">Mengingat:</div>
                                                    <ul className="space-y-1.5 pl-4">
                                                        {(data.mengingat || []).map((item, idx) => (
                                                            <li key={idx} className="text-slate-700 flex gap-2">
                                                                <span className="font-bold text-amber-500">{idx + 1}.</span>
                                                                <span className="leading-relaxed text-justify">{item}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>

                                                <div>
                                                    <div className="font-black text-blue-700 uppercase text-[10px] tracking-widest mb-2 text-center">MEMUTUSKAN:</div>
                                                    <div className="space-y-4">
                                                        {(data.menetapkan || []).map((item, idx) => (
                                                            <div key={idx}>
                                                                <div className="font-black text-slate-900 uppercase text-[9px] mb-1">{item.label}:</div>
                                                                <div className="text-slate-700 leading-relaxed text-justify pl-4">{item.text}</div>
                                                                {item.subs && item.subs.length > 0 && (
                                                                    <div className="pl-8 mt-1 space-y-1">
                                                                        {item.subs.map((sub, sIdx) => (
                                                                            <div key={sIdx} className="flex gap-2">
                                                                                <span className="font-bold text-slate-500 shrink-0">{String.fromCharCode(97 + sIdx)}.</span>
                                                                                <span className="text-slate-700 leading-relaxed text-justify">{sub}</span>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                                <LampiranPreview doc={viewingDoc} />
                                            </div>
                                        );
                                    } catch (e) {
                                        return <p className="text-red-500 italic">Gagal memuat rincian keputusan</p>;
                                    }
                                })()}
                            </div>
                        ) : viewingDoc.category === 'Berita Acara Kunjungan' ? (
                            <div className="space-y-6">
                                {(() => {
                                    try {
                                        const data = JSON.parse(viewingDoc.content || '{}');
                                        return (
                                            <div className="space-y-6">
                                                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-3">
                                                    <div className="flex items-start gap-3">
                                                        <Calendar className="text-slate-400 mt-1" size={16} />
                                                        <div>
                                                            <div className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Waktu Kunjungan</div>
                                                            <div className="text-sm font-bold text-slate-800">{formatDate(data.date, 'full')}</div>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-start gap-3">
                                                        <Tag className="text-slate-400 mt-1" size={16} />
                                                        <div>
                                                            <div className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Tujuan Kunjungan</div>
                                                            <div className="text-sm font-bold text-slate-800">{data.purpose}</div>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-start gap-3">
                                                        <Search className="text-slate-400 mt-1" size={16} />
                                                        <div>
                                                            <div className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Lokasi</div>
                                                            <div className="text-sm font-bold text-slate-800">{data.locationName}</div>
                                                            <div className="text-xs text-slate-500">{data.locationAddress}</div>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="space-y-4">
                                                    <div>
                                                        <div className="text-[11px] font-black text-emerald-600 uppercase tracking-widest mb-2">Aktivitas Kegiatan</div>
                                                        <div className="space-y-2 pl-2">
                                                            {data.activities && data.activities.map((act, i) => (
                                                                <div key={i} className="flex gap-3 text-xs text-slate-700 bg-white p-3 rounded-xl border border-slate-100 shadow-sm">
                                                                    <div className="w-5 h-5 rounded-full bg-emerald-50 flex items-center justify-center text-[10px] font-bold text-emerald-600 shrink-0">{i + 1}</div>
                                                                    <div className="leading-relaxed">{act}</div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>

                                                    <div>
                                                        <div className="text-[11px] font-black text-blue-600 uppercase tracking-widest mb-2">Hasil & Kesimpulan</div>
                                                        <div className="grid grid-cols-1 gap-3 pl-2">
                                                            {data.results && Array.isArray(data.results) ? data.results.map((res, i) => (
                                                                <div key={i} className="bg-white/50 p-3 rounded-xl border border-slate-100">
                                                                    <div className="font-black text-slate-900 text-[11px] uppercase mb-2 flex items-center gap-2">
                                                                        <div className="w-1 h-3 bg-emerald-500 rounded-full"></div>
                                                                        {res.title || '-'}
                                                                    </div>
                                                                    <ul className="space-y-1 pl-3">
                                                                        {res.items && res.items.map((it, j) => (
                                                                            <li key={j} className="text-slate-600 text-[11px] flex gap-2">
                                                                                <span className="text-emerald-400">•</span>
                                                                                <span>{it}</span>
                                                                            </li>
                                                                        ))}
                                                                    </ul>
                                                                </div>
                                                            )) : <div className="whitespace-pre-wrap leading-relaxed">{data.results || '-'}</div>}
                                                        </div>
                                                    </div>
                                                </div>
                                                <LampiranPreview doc={viewingDoc} />
                                            </div>
                                        );
                                    } catch (e) {
                                        return <p className="text-red-500 italic">Gagal memuat rincian kunjungan</p>;
                                    }
                                })()}
                            </div>
                        ) : viewingDoc.category === 'Umum' ? (
                            <div className="space-y-6">
                                {(() => {
                                    let data = {};
                                    try {
                                        data = typeof viewingDoc.content === 'string' ? JSON.parse(viewingDoc.content) : (viewingDoc.content || {});
                                    } catch (e) {
                                        data = {};
                                    }
                                    const title = (data.subCategory || 'SURAT UMUM').toUpperCase();
                                    return (
                                        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5 font-serif">
                                            {/* Header Kop Surat Mini */}
                                            <div className="text-center pb-4 border-b border-slate-200 space-y-1">
                                                <div className="text-xs font-black tracking-widest text-emerald-700 uppercase font-sans">Yayasan Dar el-Iman</div>
                                                <div className="text-[11px] font-extrabold tracking-wider text-orange-600 uppercase font-sans">Bidang Sarana</div>
                                                <div className="pt-2 text-base sm:text-lg font-bold uppercase tracking-wider text-slate-900 underline underline-offset-4 decoration-2">
                                                    {title}
                                                </div>
                                                {viewingDoc.number && (
                                                    <div className="text-xs sm:text-sm font-medium text-slate-600 font-mono">
                                                        Nomor: {viewingDoc.number}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Metadata: Perihal & Tanggal */}
                                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs sm:text-sm pb-3 border-b border-slate-100">
                                                <div className="space-y-1">
                                                    <div>
                                                        <span className="font-bold text-slate-800">Perihal:</span>{' '}
                                                        <span className="text-slate-700 font-semibold">{viewingDoc.subject || '-'}</span>
                                                    </div>
                                                    <div className="text-slate-600">
                                                        <span className="font-medium">Lampiran:</span> {data.lampiranText ? '1 (Satu) Berkas' : '-'}
                                                    </div>
                                                </div>
                                                <div className="sm:text-right text-slate-600 font-sans">
                                                    Padang, {formatDate(viewingDoc.date || viewingDoc.createdAt, 'full')}
                                                </div>
                                            </div>

                                            {/* Recipient */}
                                            <div className="text-xs sm:text-sm space-y-0.5">
                                                <div className="text-slate-600">Kepada Yth.</div>
                                                <div className="font-bold text-slate-900">{viewingDoc.party2Name || '....................'}</div>
                                                <div className="text-slate-600">di</div>
                                                <div className="font-bold text-slate-800">{viewingDoc.party2Address || 'Tempat'}</div>
                                            </div>

                                            {/* Salam Pembuka */}
                                            <div className="italic text-slate-700 text-xs sm:text-sm pt-1">
                                                Assalamu'alaikum Warahmatullahi Wabarakatuh,
                                            </div>

                                            {/* Mukadimah */}
                                            <div className="text-xs sm:text-sm text-slate-700 leading-relaxed text-justify">
                                                Segala puji bagi Allah Subhaanahu wa ta'aala yang senantiasa melimpahkan nikmat dan hidayah-Nya kepada kita semua. Shalawat dan salam atas Nabi Muhammad Shalallaahu 'alaihi wa sallam. Kami mendo'akan semoga Bapak/Ibu selalu berada dalam lindungan Allah Subhaanahu wa ta'aala, Amin.
                                            </div>

                                            {/* Structured Body via FormattedContentRenderer */}
                                            <div className="pt-2 font-sans">
                                                <FormattedContentRenderer content={viewingDoc.content} />
                                            </div>

                                            {/* Penutup */}
                                            <div className="text-xs sm:text-sm text-slate-700 leading-relaxed text-justify pt-2">
                                                Demikianlah surat ini kami sampaikan, atas perhatian dan kerjasamanya kami ucapkan terima kasih. Jazakumullahu khairan.
                                            </div>

                                            {/* Salam Penutup */}
                                            <div className="italic text-slate-700 text-xs sm:text-sm">
                                                Wassalamu'alaikum Warahmatullahi Wabarakatuh.
                                            </div>

                                            {/* Signature Block */}
                                            <div className="pt-4 flex justify-end font-sans">
                                                <div className="text-center w-56 space-y-1 text-xs">
                                                    <div className="font-bold text-slate-800">{viewingDoc.signedBy?.position || viewingDoc.party1Title || 'Kepala Bidang Sarana,'}</div>
                                                    <div className="py-2 flex justify-center">
                                                        {viewingDoc.status === 'SIGNED' ? (
                                                            <div className="w-24 h-24 border border-emerald-300 bg-emerald-50/50 rounded-xl p-2 flex flex-col items-center justify-center text-center">
                                                                <CheckCircle2 size={26} className="text-emerald-600 mb-1" />
                                                                <span className="text-[10px] font-bold text-emerald-800 uppercase leading-tight">TTE Sah Elektronik</span>
                                                            </div>
                                                        ) : (
                                                            <div className="h-16 flex items-center justify-center text-slate-300 italic text-[11px] border border-dashed border-slate-200 rounded-lg w-full">
                                                                [ Belum Ditandatangani ]
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="font-bold underline text-slate-900">{viewingDoc.signedBy?.name || viewingDoc.party1Name || 'Ravi Kurnia'}</div>
                                                    {(viewingDoc.signedBy?.nip || viewingDoc.party1Nip) && (
                                                        <div className="text-[11px] text-slate-500 font-mono">NIY. {viewingDoc.signedBy?.nip || viewingDoc.party1Nip}</div>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Lampiran Section */}
                                            <LampiranPreview doc={viewingDoc} />
                                        </div>
                                    );
                                })()}
                            </div>
                        ) : viewingDoc.category === 'Lainnya' || (viewingDoc.content && typeof viewingDoc.content === 'string' && viewingDoc.content.includes('"isManual":true')) ? (
                            <div className="p-6 bg-violet-50 rounded-2xl border border-violet-100">
                                <div className="text-center mb-6">
                                    <div className="w-12 h-12 bg-violet-100 text-violet-600 rounded-full flex items-center justify-center mx-auto mb-3">
                                        <FileText size={24} />
                                    </div>
                                    <h3 className="text-lg font-black text-violet-900 mb-1">Penyusunan Manual (Ms. Word)</h3>
                                    <p className="text-sm font-medium text-violet-700">Konten dokumen dikelola secara manual di luar sistem.</p>
                                </div>
                                <div className="bg-white p-5 rounded-xl border border-violet-100 shadow-sm space-y-3 text-sm font-medium text-slate-700">
                                    <div className="flex justify-between border-b border-slate-100 pb-3">
                                        <span className="text-slate-500">Nomor Surat:</span>
                                        <span className="font-bold font-mono">{viewingDoc.number || '-'}</span>
                                    </div>
                                    <div className="flex justify-between border-b border-slate-100 pb-3">
                                        <span className="text-slate-500">Status File Final:</span>
                                        <span className="font-bold">{viewingDoc.fileUrl ? '✅ File Tersedia' : '❌ File Belum Diunggah'}</span>
                                    </div>
                                    <p className="text-xs text-slate-500 text-center pt-2">
                                        {viewingDoc.fileUrl
                                            ? 'Klik "Lihat Dokumen Final" di bawah untuk melihat file.'
                                            : 'Silakan unggah file final PDF Anda di bawah ini.'}
                                    </p>
                                    {viewingDoc.status === 'SIGNED' && (
                                        <div className="pt-4 border-t border-slate-100">
                                            <input
                                                type="file"
                                                id="upload-final-file"
                                                className="hidden"
                                                accept=".pdf,application/pdf"
                                                onChange={async (e) => {
                                                    const file = e.target.files[0];
                                                    if (!file) return;
                                                    try {
                                                        const fd = new FormData();
                                                        fd.append('files', file);
                                                        await api.put(`/office-documents/${viewingDoc.id}/final-file`, fd, {
                                                            headers: { 'Content-Type': 'multipart/form-data' }
                                                        });
                                                        alert('File final berhasil diunggah!');
                                                        window.location.reload();
                                                    } catch (err) {
                                                        alert('Gagal mengunggah file: ' + (err.response?.data?.error || err.message));
                                                    }
                                                }}
                                            />
                                            <label
                                                htmlFor="upload-final-file"
                                                className="w-full px-4 py-2 bg-violet-100 text-violet-700 hover:bg-violet-200 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                                            >
                                                <FileText size={16} /> {viewingDoc.fileUrl ? 'Perbarui File Final' : 'Unggah File Final PDF'}
                                            </label>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : (viewingDoc.category !== 'Lainnya' && viewingDoc.status === 'SIGNED' && viewingDoc.fileUrl && (viewingDoc.fileUrl.toLowerCase().endsWith('.pdf'))) ? (
                            <div className="p-6 bg-slate-50 rounded-2xl border border-slate-100 flex flex-col items-center gap-4 text-center">
                                <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center">
                                    <CheckCircle2 size={24} />
                                </div>
                                <div>
                                    <h3 className="font-black text-slate-900">File Final Tersedia</h3>
                                    <p className="text-sm text-slate-500">Gunakan tombol "Lihat Dokumen Final" untuk membuka file.</p>
                                </div>
                                <button
                                    onClick={() => document.getElementById('upload-final-file-alt')?.click()}
                                    className="text-xs font-bold text-blue-600 hover:underline"
                                >
                                    Ganti File Final?
                                </button>
                                <input
                                    type="file"
                                    id="upload-final-file-alt"
                                    className="hidden"
                                    accept=".pdf,application/pdf"
                                    onChange={async (e) => {
                                        const file = e.target.files[0];
                                        if (!file) return;
                                        try {
                                            const fd = new FormData();
                                            fd.append('files', file);
                                            await api.put(`/office-documents/${viewingDoc.id}/final-file`, fd, {
                                                headers: { 'Content-Type': 'multipart/form-data' }
                                            });
                                            alert('File final berhasil diperbarui!');
                                            window.location.reload();
                                        } catch (err) {
                                            alert('Gagal mengunggah: ' + (err.response?.data?.error || err.message));
                                        }
                                    }}
                                />
                            </div>
                        ) : (
                            <div className="p-6 bg-slate-50 rounded-2xl border border-slate-100 text-slate-700 leading-relaxed font-medium">
                                <FormattedContentRenderer content={viewingDoc.content} />
                            </div>
                        )}
                    </div>
                </div>
                <div className="p-4 sm:p-6 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                        {viewingDoc.type !== 'SURAT_MASUK' && (
                            <button
                                onClick={() => {
                                    const isAssignmentOrder = viewingDoc.category === 'Perintah' ||
                                        viewingDoc.category === 'Surat Perintah' ||
                                        (viewingDoc.subject && viewingDoc.subject.toLowerCase().includes('perintah')) ||
                                        (typeof viewingDoc.content === 'string' && (viewingDoc.content.includes('"orderId"') || viewingDoc.content.includes('SPO-') || viewingDoc.content.includes('SURAT_PERINTAH'))) ||
                                        (typeof viewingDoc.content === 'object' && viewingDoc.content !== null && (viewingDoc.content.orderId || viewingDoc.content.items));
                                    if (isAssignmentOrder) {
                                        setViewingDoc(null);
                                    }
                                    handleOpenDocument(viewingDoc);
                                }}
                                className="flex-1 sm:flex-none px-4 sm:px-5 py-2.5 bg-slate-900 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-slate-800 transition-all shadow-lg shadow-slate-900/20"
                            >
                                <Printer size={18} /> {viewingDoc.category === 'Lainnya' || (typeof viewingDoc.content === 'string' && viewingDoc.content.includes('"isManual":true')) ? 'Lihat Dokumen Final' : 'Cetak PDF'}
                            </button>
                        )}
                        {(viewingDoc.category === 'Lainnya' || viewingDoc.status === 'SIGNED') && (
                            <>
                                <input
                                    type="file"
                                    id="global-upload-final-file"
                                    className="hidden"
                                    accept=".pdf,application/pdf"
                                    onChange={async (e) => {
                                        const file = e.target.files[0];
                                        if (!file) return;
                                        try {
                                            const fd = new FormData();
                                            fd.append('files', file);
                                            await api.put(`/office-documents/${viewingDoc.id}/final-file`, fd, {
                                                headers: { 'Content-Type': 'multipart/form-data' }
                                            });
                                            alert('File final berhasil diunggah!');
                                            window.location.reload();
                                        } catch (err) {
                                            alert('Gagal mengunggah file: ' + (err.response?.data?.error || err.message));
                                        }
                                    }}
                                />
                                <button
                                    onClick={() => document.getElementById('global-upload-final-file')?.click()}
                                    className="flex-1 sm:flex-none px-4 sm:px-5 py-2.5 bg-violet-600 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-violet-700 transition-all shadow-lg shadow-violet-900/20"
                                >
                                    <Paperclip size={18} /> {viewingDoc.fileUrl ? 'Update File Final' : 'Unggah File Final'}
                                </button>
                            </>
                        )}
                        {viewingDoc.type === 'INVOICE' && (
                            <button
                                onClick={() => handleSendWA(viewingDoc.id)}
                                disabled={sendingWA === viewingDoc.id}
                                className="flex-1 sm:flex-none px-4 sm:px-5 py-2.5 bg-emerald-600 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-900/20 disabled:opacity-50"
                            >
                                {sendingWA === viewingDoc.id ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />} Kirim Notifikasi WA
                            </button>
                        )}
                        <button
                            onClick={() => setSendDocWATarget(viewingDoc)}
                            className="flex-1 sm:flex-none px-4 sm:px-5 py-2.5 bg-green-600 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-green-700 transition-all shadow-lg shadow-green-900/20"
                        >
                            <MessageSquare size={18} /> Kirim via WA
                        </button>
                        {(viewingDoc.type === 'INVOICE' || viewingDoc.category === 'Invoice') && (
                            <button
                                onClick={() => handleTogglePaymentStatus(viewingDoc.id, getPaymentStatus(viewingDoc))}
                                className={`flex-1 sm:flex-none px-4 sm:px-5 py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-lg ${getPaymentStatus(viewingDoc) === 'PAID'
                                    ? 'bg-amber-100 text-amber-700 hover:bg-amber-200'
                                    : 'bg-green-600 text-white hover:bg-green-700'
                                    }`}
                            >
                                {getPaymentStatus(viewingDoc) === 'PAID' ? <XCircle size={18} /> : <CheckCircle size={18} />}
                                {getPaymentStatus(viewingDoc) === 'PAID' ? 'Tandai Belum Lunas' : 'Tandai Lunas'}
                            </button>
                        )}
                        {viewingDoc.type !== 'SURAT_MASUK' && viewingDoc.status === 'DRAFT' && (
                            <button
                                onClick={() => {
                                    const isManual = viewingDoc.content && typeof viewingDoc.content === 'string' && viewingDoc.content.includes('"isManual":true');
                                    handleSubmitForApproval(viewingDoc.id, isManual);
                                }}
                                className="flex-1 sm:flex-none px-4 sm:px-5 py-2.5 bg-blue-600 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-blue-700 transition-all shadow-lg shadow-blue-900/20"
                            >
                                <FileSignature size={18} /> Ajukan TTE
                            </button>
                        )}
                        {viewingDoc.status === 'PENDING_APPROVAL' && isKabidSarpras && (
                            <>
                                <button
                                    onClick={() => setSignatureRequest({ doc: viewingDoc, party: null })}
                                    className="flex-1 sm:flex-none px-4 sm:px-5 py-2.5 bg-indigo-600 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-900/20"
                                >
                                    <ShieldCheck size={18} /> Pengesahan TTE
                                </button>
                                <button
                                    onClick={async () => {
                                        const reason = prompt('Alasan penolakan:');
                                        if (!reason) return;
                                        try {
                                            await api.post(`/office-documents/${viewingDoc.id}/reject`, { rejectionReason: reason });
                                            alert('Dokumen ditolak.');
                                            setViewingDoc(null);
                                        } catch (err) {
                                            alert('Gagal menolak: ' + (err.response?.data?.error || err.message));
                                        }
                                    }}
                                    className="flex-1 sm:flex-none px-4 sm:px-5 py-2.5 bg-red-100 text-red-700 rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-red-200 transition-all"
                                >
                                    <XCircle size={18} /> Tolak
                                </button>
                            </>
                        )}
                        {/* TTD Pihak Ke 2 for BAST */}
                        {(['BAST', 'MOU'].includes(viewingDoc.type) || (viewingDoc.type === 'SURAT_KELUAR' && ['Berita Acara', 'Serah Terima Barang', 'BAST'].includes(viewingDoc.category))) && viewingDoc.status !== 'REJECTED' && !viewingDoc.party2SignedAt && !viewingDoc.party2Signature && (
                            <button
                                onClick={() => setSignatureRequest({ doc: viewingDoc, party: 'party2' })}
                                className="flex-1 sm:flex-none px-4 sm:px-5 py-2.5 bg-emerald-600 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-900/20 cursor-pointer"
                            >
                                <UserCheck size={18} /> TTD Pihak Ke-2
                            </button>
                        )}
                        {/* TTD Petugas for Surat Perintah */}
                        {(viewingDoc.category === 'Perintah' || viewingDoc.category === 'Surat Perintah' || (typeof viewingDoc.content === 'string' && (viewingDoc.content.includes('"orderId"') || viewingDoc.content.includes('SPO-')))) && !viewingDoc.party2SignedAt && !viewingDoc.party2Signature && (!viewingDoc.content || !viewingDoc.content.includes('"assigneeSignature":"data:')) && (
                            <button
                                onClick={() => {
                                    handleOpenDocument(viewingDoc);
                                    setViewingDoc(null);
                                }}
                                className="flex-1 sm:flex-none px-4 sm:px-5 py-2.5 bg-emerald-600 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-900/20 cursor-pointer active:scale-95"
                            >
                                <UserCheck size={18} /> TTD Surat Perintah
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

const SendDocWAModal = ({ doc, isOpen, onClose }) => {
    const [activeTab, setActiveTab] = useState('internal');
    const [internalUsers, setInternalUsers] = useState([]);
    const [selectedUserIds, setSelectedUserIds] = useState([]);
    const [externalTargets, setExternalTargets] = useState([{ name: '', phone: '' }]);
    const [customMessage, setCustomMessage] = useState('');
    const [sending, setSending] = useState(false);
    const [searchUser, setSearchUser] = useState('');

    useEffect(() => {
        if (isOpen) {
            fetchInternalUsers();
            setSelectedUserIds([]);
            setExternalTargets([{ name: '', phone: '' }]);
            setCustomMessage('');
            setSearchUser('');
        }
    }, [isOpen]);

    const fetchInternalUsers = async () => {
        try {
            const res = await api.get('/office-documents/internal-users');
            setInternalUsers(res.data);
        } catch (err) {
            console.error('Failed to load internal users:', err);
        }
    };

    const toggleUser = (userId) => {
        setSelectedUserIds(prev =>
            prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
        );
    };

    const handleSend = async () => {
        const targets = [];
        if (activeTab === 'internal') {
            selectedUserIds.forEach(uid => targets.push({ type: 'internal', userId: uid }));
        } else {
            externalTargets.forEach(t => {
                if (t.phone.trim()) targets.push({ type: 'external', name: t.name.trim(), phone: t.phone.trim() });
            });
        }
        if (targets.length === 0) {
            alert('Pilih minimal satu penerima!');
            return;
        }
        setSending(true);
        try {
            const res = await api.post(`/office-documents/${doc.id}/send-doc-wa`, { targets, customMessage: customMessage.trim() || undefined });
            alert(res.data.message);
            onClose();
        } catch (err) {
            alert('Gagal mengirim: ' + (err.response?.data?.error || err.message));
        } finally {
            setSending(false);
        }
    };

    const filteredUsers = internalUsers.filter(u =>
        u.name.toLowerCase().includes(searchUser.toLowerCase()) ||
        (u.position || '').toLowerCase().includes(searchUser.toLowerCase())
    );

    if (!isOpen || !doc) return null;

    const docTypeLabels = { 'SURAT_MASUK': 'Surat Masuk', 'SURAT_KELUAR': 'Surat Keluar', 'SURAT_PESANAN': 'Surat Pesanan', 'INVOICE': 'Invoice', 'BAST': 'Berita Acara', 'MOU': 'MOU', 'LAINNYA': 'Dokumen' };

    return (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg overflow-hidden animate-in fade-in slide-in-from-bottom-4 sm:zoom-in duration-200 max-h-[95vh] sm:max-h-[85vh] flex flex-col">
                {/* Header */}
                <div className="p-5 border-b border-slate-100 bg-gradient-to-r from-emerald-50 to-green-50">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="p-2.5 bg-emerald-600 text-white rounded-xl shadow-lg shadow-emerald-200">
                                <MessageSquare size={20} />
                            </div>
                            <div>
                                <h3 className="font-black text-slate-900 text-lg leading-none">Kirim via WhatsApp</h3>
                                <p className="text-xs text-slate-500 mt-1 font-medium">{docTypeLabels[doc.type] || doc.category} • {doc.subject?.substring(0, 40)}{doc.subject?.length > 40 ? '...' : ''}</p>
                            </div>
                        </div>
                        <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 transition-colors"><X size={22} /></button>
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-slate-100">
                    <button
                        onClick={() => setActiveTab('internal')}
                        className={`flex-1 py-3 text-sm font-bold flex items-center justify-center gap-2 transition-all border-b-2 ${activeTab === 'internal' ? 'border-emerald-600 text-emerald-700 bg-emerald-50/50' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
                    >
                        <Users size={16} /> Internal
                    </button>
                    <button
                        onClick={() => setActiveTab('external')}
                        className={`flex-1 py-3 text-sm font-bold flex items-center justify-center gap-2 transition-all border-b-2 ${activeTab === 'external' ? 'border-blue-600 text-blue-700 bg-blue-50/50' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
                    >
                        <Phone size={16} /> Eksternal
                    </button>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {activeTab === 'internal' ? (
                        <div className="space-y-3">
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                                <input
                                    type="text"
                                    placeholder="Cari nama atau jabatan..."
                                    className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                                    value={searchUser}
                                    onChange={(e) => setSearchUser(e.target.value)}
                                />
                            </div>
                            {selectedUserIds.length > 0 && (
                                <div className="text-xs font-bold text-emerald-600 bg-emerald-50 px-3 py-2 rounded-lg">
                                    {selectedUserIds.length} penerima dipilih
                                </div>
                            )}
                            <div className="space-y-1.5 max-h-[35vh] overflow-y-auto">
                                {filteredUsers.length === 0 ? (
                                    <div className="text-center text-slate-400 text-sm italic py-6">
                                        {internalUsers.length === 0 ? 'Memuat...' : 'Tidak ditemukan'}
                                    </div>
                                ) : filteredUsers.map(u => (
                                    <button
                                        key={u.id}
                                        onClick={() => toggleUser(u.id)}
                                        className={`w-full flex items-center gap-3 p-3 rounded-xl text-left transition-all border ${selectedUserIds.includes(u.id)
                                            ? 'bg-emerald-50 border-emerald-300 ring-1 ring-emerald-200'
                                            : 'bg-white border-slate-100 hover:bg-slate-50 hover:border-slate-200'
                                            }`}
                                    >
                                        <div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-black shrink-0 ${selectedUserIds.includes(u.id) ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                                            {selectedUserIds.includes(u.id) ? <CheckCircle2 size={18} /> : u.name?.charAt(0).toUpperCase()}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="font-bold text-slate-800 text-sm truncate">{u.name}</div>
                                            <div className="text-[10px] text-slate-400 font-medium truncate">{u.position || u.role}</div>
                                        </div>
                                        <div className="text-[10px] text-slate-300 font-mono shrink-0">{u.phone?.slice(-4)}</div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="text-xs font-bold text-slate-500 uppercase tracking-widest">Penerima Eksternal</div>
                            {externalTargets.map((t, idx) => (
                                <div key={idx} className="flex items-start gap-2">
                                    <div className="flex-1 space-y-2">
                                        <input
                                            type="text"
                                            placeholder="Nama penerima"
                                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                                            value={t.name}
                                            onChange={(e) => {
                                                const upd = [...externalTargets];
                                                upd[idx].name = e.target.value;
                                                setExternalTargets(upd);
                                            }}
                                        />
                                        <input
                                            type="tel"
                                            placeholder="No. WhatsApp (mis: 08123456789)"
                                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none font-mono"
                                            value={t.phone}
                                            onChange={(e) => {
                                                const upd = [...externalTargets];
                                                upd[idx].phone = e.target.value;
                                                setExternalTargets(upd);
                                            }}
                                        />
                                    </div>
                                    {externalTargets.length > 1 && (
                                        <button
                                            onClick={() => setExternalTargets(externalTargets.filter((_, i) => i !== idx))}
                                            className="p-2 text-slate-300 hover:text-red-500 transition-colors mt-1"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    )}
                                </div>
                            ))}
                            <button
                                onClick={() => setExternalTargets([...externalTargets, { name: '', phone: '' }])}
                                className="w-full py-2 border-2 border-dashed border-slate-200 rounded-xl text-slate-400 text-xs font-bold hover:border-blue-300 hover:text-blue-500 transition-all flex items-center justify-center gap-1.5"
                            >
                                <Plus size={14} /> Tambah Penerima
                            </button>
                        </div>
                    )}

                    {/* Custom Message */}
                    <div>
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-widest block mb-1.5">Pesan Tambahan (opsional)</label>
                        <textarea
                            placeholder="Tuliskan pesan tambahan jika diperlukan..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none resize-none"
                            rows={2}
                            value={customMessage}
                            onChange={(e) => setCustomMessage(e.target.value)}
                        />
                    </div>
                </div>

                {/* Footer */}
                <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center gap-3">
                    <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-100 transition-all">
                        Batal
                    </button>
                    <button
                        onClick={handleSend}
                        disabled={sending}
                        className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                        {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                        {sending ? 'Mengirim...' : 'Kirim WhatsApp'}
                    </button>
                </div>
            </div>
        </div>
    );
};

const EOffice = () => {
    const { tab = 'dashboard' } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);
    const [documents, setDocuments] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('');
    const [limitFilter, setLimitFilter] = useState(10);
    const [startDateFilter, setStartDateFilter] = useState('');
    const [endDateFilter, setEndDateFilter] = useState('');
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingDoc, setEditingDoc] = useState(null);
    const [viewingDoc, setViewingDoc] = useState(null);
    const [signatureRequest, setSignatureRequest] = useState(null);
    const [submitApprovalData, setSubmitApprovalData] = useState(null);
    const [isTypeModalOpen, setIsTypeModalOpen] = useState(false);
    const [sendingWA, setSendingWA] = useState(null);
    const [sendDocWATarget, setSendDocWATarget] = useState(null);
    const [isAgendaModalOpen, setIsAgendaModalOpen] = useState(false);
    const [dispositionTargetDoc, setDispositionTargetDoc] = useState(null);
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [selectedAssignmentOrder, setSelectedAssignmentOrder] = useState(null);
    const [isReportModalOpen, setIsReportModalOpen] = useState(false);

    const user = JSON.parse(localStorage.getItem('user') || '{}') || {};
    const isKabidSarpras = user?.role === 'KABID_SARPRAS' || user?.role === 'KEPALA_BIDANG' || user?.role === 'SUPER_ADMIN';
    const isSuperAdmin = user?.role === 'SUPER_ADMIN';

    useEffect(() => {
        const handleCustomEvent = (e) => {
            if (e.detail) {
                setViewingDoc(null);
                setSelectedAssignmentOrder(e.detail);
            }
        };
        window.addEventListener('open-assignment-order-modal', handleCustomEvent);
        openAssignmentOrderModal = (order) => {
            setViewingDoc(null);
            setSelectedAssignmentOrder(order);
        };
        return () => {
            window.removeEventListener('open-assignment-order-modal', handleCustomEvent);
            openAssignmentOrderModal = null;
        };
    }, []);

    useEffect(() => {
        fetchStats();
        fetchDocuments();
        setCategoryFilter('');
        setLimitFilter(10);
        setStartDateFilter('');
        setEndDateFilter('');
        setStatusFilter('ALL');

        if (location.state?.autoCreate) {
            const s = location.state;
            setEditingDoc({
                ...s,
                receivedDate: formatDate(new Date(), 'input'),
            });
            setIsFormOpen(true);
            window.history.replaceState({}, document.title);
        }
    }, [tab, location.state]);

    const fetchStats = async () => {
        try {
            const res = await api.get('/office-documents/stats');
            setStats(res.data);
        } catch (err) {
            console.error('Fetch stats error:', err);
        }
    };

    const fetchDocuments = async () => {
        setLoading(true);
        try {
            let endpoint = '/office-documents/outgoing';
            let params = { limit: 100000 };

            if (tab === 'surat-masuk') {
                endpoint = '/office-documents/incoming';
            } else if (tab === 'invoice') {
                params.type = 'INVOICE';
            } else if (tab === 'manajemen-dokumen') {
                params.type = 'LAINNYA';
                params.categories = 'SOP,Peraturan,Surat Edaran';
            } else if (tab === 'lainnya') {
                params.type = 'LAINNYA';
            } else if (tab === 'surat-keluar') {
                params.typeGroup = 'OUTGOING_STANDARD';
            } else {
                params.limit = 10;
            }

            const res = await api.get(endpoint, { params });
            setDocuments(res.data.documents || []);
        } catch (err) {
            console.error('Fetch documents error:', err);
        } finally {
            setLoading(false);
        }
    };

    const handleSendWA = async (id) => {
        try {
            setSendingWA(id);
            const res = await api.post(`/office-documents/${id}/send-wa`);
            alert(res.data.message || 'Notifikasi WhatsApp sedang dikirim!');
        } catch (err) {
            console.error('Send WA error:', err);
            alert(err.response?.data?.error || 'Gagal mengirim notifikasi');
        } finally {
            setSendingWA(null);
        }
    };

    const filteredDocs = (documents || []).filter(doc => {
        if (!doc) return false;
        const matchesSearch = (doc.subject || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
            (doc.number || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
            (doc.senderName || '').toLowerCase().includes(searchQuery.toLowerCase());
        const matchesCategory = !categoryFilter || doc.category === categoryFilter;

        let matchesDate = true;
        if (doc.date) {
            const docDate = new Date(doc.date).getTime();
            if (startDateFilter) {
                const start = new Date(startDateFilter);
                start.setHours(0, 0, 0, 0);
                if (docDate < start.getTime()) matchesDate = false;
            }
            if (endDateFilter) {
                const end = new Date(endDateFilter);
                end.setHours(23, 59, 59, 999);
                if (docDate > end.getTime()) matchesDate = false;
            }
        } else {
            if (startDateFilter || endDateFilter) matchesDate = false;
        }

        let matchesStatus = true;
        if (statusFilter !== 'ALL') {
            if (statusFilter === 'HAS_DISPOSITION') {
                matchesStatus = doc.dispositions && doc.dispositions.length > 0;
            } else if (statusFilter === 'NO_DISPOSITION') {
                matchesStatus = !doc.dispositions || doc.dispositions.length === 0;
            } else if (statusFilter === 'SIGNED') {
                matchesStatus = doc.status === 'SIGNED' || doc.status === 'APPROVED';
            } else {
                matchesStatus = doc.status === statusFilter;
            }
        }

        return matchesSearch && matchesCategory && matchesDate && matchesStatus;
    });

    const handleDelete = async (id) => {
        if (!window.confirm('Apakah Anda yakin ingin menghapus dokumen ini secara permanen?')) {
            return;
        }
        try {
            await api.delete(`/office-documents/${id}`);
            alert('Dokumen berhasil dihapus');
            setViewingDoc(null);
            fetchDocuments();
            fetchStats();
        } catch (err) {
            alert('Gagal menghapus: ' + (err.response?.data?.error || err.message));
        }
    };

    const handleTogglePaymentStatus = async (id, currentStatus) => {
        const newStatus = currentStatus === 'PAID' ? 'UNPAID' : 'PAID';
        const msg = newStatus === 'PAID' ? 'Tandai invoice ini sebagai LUNAS?' : 'Tandai invoice ini sebagai BELUM LUNAS?';
        if (!window.confirm(msg)) {
            return;
        }

        try {
            const res = await api.patch(`/office-documents/${id}/payment-status`, { status: newStatus });
            alert(res.data.message);
            setViewingDoc(res.data.doc);
            fetchDocuments();
        } catch (err) {
            alert('Gagal mengubah status: ' + (err.response?.data?.error || err.message));
        }
    };

    const handleSendInvoiceWA = async (id) => {
        if (!window.confirm('Kirim notifikasi tagihan ke nomor WhatsApp penerima?')) {
            return;
        }
        try {
            const res = await api.post(`/office-documents/${id}/send-wa`);
            alert(res.data.message);
        } catch (err) {
            alert('Gagal mengirim WA: ' + (err.response?.data?.error || err.message));
        }
    };

    const handleSubmitForApproval = async (id, isManual) => {
        if (isManual) {
            setSubmitApprovalData({ id });
            return;
        }
        if (!window.confirm('Ajukan dokumen ini untuk ditandatangani oleh pimpinan?')) {
            return;
        }
        await executeSubmitApproval(id);
    };

    const executeSubmitApproval = async (id, category = null) => {
        try {
            if (category) {
                await api.put(`/office-documents/${id}`, { category });
            }
            await api.post(`/office-documents/${id}/submit`);
            alert('Berhasil diajukan!');
            setViewingDoc(null);
            setSubmitApprovalData(null);
            fetchDocuments();
            fetchStats();
        } catch (err) {
            alert('Gagal mengajukan: ' + (err.response?.data?.error || err.message));
        }
    };

    const renderContent = () => {
        if (tab === 'whatsapp') return <WhatsAppWebTab />;
        if (tab === 'dashboard') return (
            <DashboardView
                stats={stats}
                navigate={navigate}
                setViewingDoc={setViewingDoc}
            />
        );
        return (
            <ListView
                loading={loading}
                filteredDocs={filteredDocs}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                categoryFilter={categoryFilter}
                setCategoryFilter={setCategoryFilter}
                showCategoryFilter={tab === 'surat-keluar'}
                setViewingDoc={setViewingDoc}
                setEditingDoc={setEditingDoc}
                setIsFormOpen={setIsFormOpen}
                isSuperAdmin={isSuperAdmin}
                handleDelete={handleDelete}
                handleSendWA={handleSendWA}
                sendingWA={sendingWA}
                handleTogglePaymentStatus={handleTogglePaymentStatus}
                setSendDocWATarget={setSendDocWATarget}
                limitFilter={limitFilter}
                setLimitFilter={setLimitFilter}
                startDateFilter={startDateFilter}
                setStartDateFilter={setStartDateFilter}
                endDateFilter={endDateFilter}
                setEndDateFilter={setEndDateFilter}
                statusFilter={statusFilter}
                setStatusFilter={setStatusFilter}
                onOpenAgenda={() => setIsAgendaModalOpen(true)}
                onOpenDisposition={(d) => setDispositionTargetDoc(d)}
                activeTab={tab}
            />
        );
    };

    return (
        <div className="p-3 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-4 sm:space-y-8 bg-slate-50 min-h-screen">
            <div className="flex items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2 sm:gap-3">
                        <FileSignature className="text-blue-600" size={24} /> E-Office
                    </h1>
                    <p className="text-slate-500 font-medium text-xs sm:text-base hidden sm:block">Manajemen Dokumen & Tanda Tangan Elektronik</p>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => setIsReportModalOpen(true)}
                        className="bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 px-3 sm:px-4 py-2 rounded-xl font-bold text-xs sm:text-sm shadow-2xs hover:shadow-sm transition-all flex items-center gap-1.5 sm:gap-2 shrink-0 cursor-pointer"
                        title="Ekspor rekapitulasi surat masuk dan keluar per jenis surat berdasarkan rentang tanggal"
                    >
                        <Download size={16} className="text-blue-600" />
                        <span>Ekspor Laporan</span>
                    </button>
                    <button
                        onClick={() => setIsTypeModalOpen(true)}
                        className="bg-blue-600 text-white px-3 sm:px-4 py-2 rounded-xl font-bold text-xs sm:text-sm shadow-lg shadow-blue-500/30 hover:bg-blue-700 transition-all flex items-center gap-1.5 sm:gap-2 shrink-0 cursor-pointer"
                    >
                        <Plus size={16} /> <span className="hidden sm:inline">Buat Dokumen</span><span className="sm:hidden">Buat</span>
                    </button>
                </div>
            </div>

            <div className="flex items-center gap-1 bg-white p-1 rounded-xl sm:rounded-2xl border border-slate-200 shadow-sm overflow-x-auto max-w-full" style={{ WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none' }}>
                {[
                    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={14} /> },
                    { id: 'surat-masuk', label: 'Masuk', icon: <Inbox size={14} /> },
                    { id: 'surat-keluar', label: 'Keluar', icon: <Send size={14} /> },
                    { id: 'manajemen-dokumen', label: 'Dokumen', icon: <Archive size={14} /> },
                    { id: 'invoice', label: 'Invoice', icon: <FileText size={14} /> },
                    { id: 'lainnya', label: 'Lainnya', icon: <Tag size={14} /> },
                    { id: 'whatsapp', label: 'WhatsApp', icon: <MessageSquare size={14} /> },
                ].map((t) => (
                    <button
                        key={t.id}
                        onClick={() => navigate(`/e-office/${t.id}`)}
                        className={`flex items-center gap-1.5 px-3 sm:px-5 py-2 sm:py-2.5 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${tab === t.id
                            ? 'bg-blue-600 text-white shadow-md shadow-blue-200'
                            : 'text-slate-500 hover:bg-slate-50'
                            }`}
                    >
                        {t.icon} {t.label}
                    </button>
                ))}
            </div>

            {renderContent()}

            <ViewModal
                viewingDoc={viewingDoc}
                setViewingDoc={setViewingDoc}
                localStorage={localStorage}
                api={api}
                formatDate={formatDate}
                handleSendWA={handleSendWA}
                sendingWA={sendingWA}
                handleTogglePaymentStatus={handleTogglePaymentStatus}
                setSendDocWATarget={setSendDocWATarget}
                handleSubmitForApproval={handleSubmitForApproval}
                setSignatureRequest={setSignatureRequest}
                isKabidSarpras={isKabidSarpras}
                onOpenDisposition={(d) => setDispositionTargetDoc(d)}
            />
            <SendDocWAModal
                doc={sendDocWATarget}
                isOpen={!!sendDocWATarget}
                onClose={() => setSendDocWATarget(null)}
            />
            <FormModal
                isOpen={isFormOpen}
                onClose={() => { setIsFormOpen(false); setEditingDoc(null); }}
                doc={editingDoc}
                onSuccess={() => { fetchDocuments(); fetchStats(); }}
                defaultType={tab === 'surat-masuk' ? 'SURAT_MASUK' : 'SURAT_KELUAR'}
            />
            <SignatureModal
                signatureRequest={signatureRequest}
                onClose={() => setSignatureRequest(null)}
                onSuccess={(updatedDoc) => {
                    fetchDocuments();
                    fetchStats();
                    if (updatedDoc) setViewingDoc(updatedDoc);
                }}
            />
            {selectedAssignmentOrder && (
                <ProcurementAssignmentOrderModal
                    isOpen={!!selectedAssignmentOrder}
                    onClose={() => setSelectedAssignmentOrder(null)}
                    order={selectedAssignmentOrder}
                    currentUser={user}
                    onOrderUpdated={(updated) => {
                        setSelectedAssignmentOrder(updated);
                        fetchDocuments();
                        if (viewingDoc) {
                            setViewingDoc(prev => prev ? ({
                                ...prev,
                                party2Signature: updated.assigneeSignature || updated.party2Signature,
                                party2SignedAt: updated.assigneeSignedAt || updated.party2SignedAt,
                                content: JSON.stringify(updated)
                            }) : null);
                        }
                    }}
                />
            )}
            <TypeSelectionModal
                isOpen={isTypeModalOpen}
                onClose={() => setIsTypeModalOpen(false)}
                onSelect={(type, category) => {
                    setIsTypeModalOpen(false);
                    if (type === 'MANAJEMEN_DOKUMEN') {
                        setEditingDoc({ type: 'LAINNYA', category: 'SOP', _isManagement: true });
                    } else if (type === 'SPK_VENDOR') {
                        setEditingDoc({ type: 'SURAT_KELUAR', category: 'SPK' });
                    } else if (type === 'BA_KERUSAKAN') {
                        setEditingDoc({ type: 'SURAT_KELUAR', category: 'Berita Acara Kerusakan' });
                    } else if (type === 'SURAT_MASUK') {
                        setEditingDoc({ type: 'SURAT_MASUK', category: 'Umum' });
                    } else if (type === 'SURAT_KELUAR') {
                        setEditingDoc({ type: 'SURAT_KELUAR', category: category || 'Undangan' });
                    } else if (type === 'INVOICE') {
                        setEditingDoc({ type: 'INVOICE', category: 'Invoice' });
                    } else if (type === 'LAINNYA') {
                        setEditingDoc({ type: 'LAINNYA', category: category || 'Lainnya' });
                    } else {
                        setEditingDoc({ type, category: category || 'Undangan' });
                    }
                    setIsFormOpen(true);
                }}
            />
            <DispositionModal
                doc={dispositionTargetDoc}
                isOpen={!!dispositionTargetDoc}
                onClose={() => setDispositionTargetDoc(null)}
                onSuccess={() => {
                    fetchDocuments();
                    fetchStats();
                    if (viewingDoc) {
                        api.get(`/office-documents/${viewingDoc.id}`).then(res => setViewingDoc(res.data)).catch(() => {});
                    }
                }}
            />
            <AgendaRegisterModal
                isOpen={isAgendaModalOpen}
                onClose={() => setIsAgendaModalOpen(false)}
                defaultType={tab === 'surat-masuk' ? 'SURAT_MASUK' : 'SURAT_KELUAR'}
            />
            <OfficeReportModal
                isOpen={isReportModalOpen}
                onClose={() => setIsReportModalOpen(false)}
            />

            {submitApprovalData && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden p-6 text-center animate-in zoom-in duration-200">
                        <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-4">
                            <FileSignature size={32} />
                        </div>
                        <h3 className="text-xl font-black text-slate-900 mb-2">Pilih Kategori Surat</h3>
                        <p className="text-sm text-slate-500 mb-6">Untuk penomoran otomatis, silakan pilih kategori dokumen manual Anda:</p>

                        <div className="grid grid-cols-2 gap-3 mb-6">
                            {['Undangan', 'Tugas', 'SPK', 'Perjanjian Kerja', 'Berita Acara Kerusakan', 'Keputusan', 'Keterangan', 'Pemberitahuan', 'Rekomendasi', 'SOP', 'Surat Teguran', 'Surat Peringatan', 'BAST', 'MOU', 'Pesanan', 'Edaran', 'Umum', 'Berita Acara Kunjungan', 'Lainnya'].map(c => (
                                <button
                                    key={c}
                                    onClick={() => executeSubmitApproval(submitApprovalData.id, c)}
                                    className="px-4 py-3 rounded-xl text-xs font-bold border border-slate-200 text-slate-600 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-600 transition-all"
                                >
                                    {c}
                                </button>
                            ))}
                        </div>

                        <button onClick={() => setSubmitApprovalData(null)} className="px-6 py-2 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100">Batal</button>
                    </div>
                </div>
            )}
        </div>
    );
};

const FormModal = ({ isOpen, onClose, doc, onSuccess, defaultType }) => {
    const navigate = useNavigate();
    const [formData, setFormData] = useState({
        type: defaultType,
        subject: '',
        content: '',
        category: 'Pemberitahuan',
        priority: 'BIASA',
        senderName: '',
        senderOrg: '',
        referenceNumber: '',
        receivedDate: formatDate(new Date(), 'input'),
        party1Name: 'Ravi Kurnia',
        party1Title: 'Bidang Sarana',
        party1Org: 'Yayasan Dar el-Iman',
        party1Address: 'Gunuang Juaro',
        party2Name: '',
        party2Title: '',
        party2Org: '',
        party2Address: '',
        location: 'Padang',
    });
    const [files, setFiles] = useState([]);
    const [isMultipart, setIsMultipart] = useState(false);
    const [recipientType, setRecipientType] = useState('external');
    const [recipientsData, setRecipientsData] = useState({
        isMultiple: false,
        mode: 'LIST', // LIST or MASSAL
        list: [{ name: '', title: '', address: '' }]
    });
    const [bastItems, setBastItems] = useState([]);
    const [purchasingItems, setPurchasingItems] = useState([]);
    const [priceDetermined, setPriceDetermined] = useState(true);
    const [deadline, setDeadline] = useState('');
    const [orderStatus, setOrderStatus] = useState('PENDING');
    const [staffList, setStaffList] = useState([]);
    const [lampiranText, setLampiranText] = useState('');
    const [taskData, setTaskData] = useState({
        basisList: [''],
        personnelList: [{ name: '', position: '', nip: '' }],
        purposeList: [''],
        dateStart: formatDate(new Date(), 'input'),
        dateEnd: formatDate(new Date(), 'input'),
        timeRange: '08.00 s.d Selesai',
        location: '',
        carbonCopy: ['']
    });
    const [invoiceData, setInvoiceData] = useState({
        bankName: '',
        bankAccountName: '',
        bankAccountNumber: '',
        dueDate: formatDate(new Date(), 'input'),
        notes: '',
        paymentStatus: 'UNPAID'
    });
    const [edaranData, setEdaranData] = useState({
        background: '',
        points: [{ text: '', subs: [''] }],
    });
    const [umumData, setUmumData] = useState({ subCategory: '', body: '' });
    const [lainnyaData, setLainnyaData] = useState({ title: '', body: '' });
    const [kunjunganData, setKunjunganData] = useState({
        date: formatDate(new Date(), 'input'),
        purpose: '',
        locationName: '',
        locationAddress: '',
        activities: [''],
        results: [{ title: '', items: [''] }]
    });
    const [extractingDocx, setExtractingDocx] = useState(false);
    const [keputusanData, setKeputusanData] = useState({
        menimbang: [''],
        mengingat: [''],
        menetapkan: [{ label: 'PERTAMA', text: '', subs: [] }, { label: 'KEDUA', text: '', subs: [] }],
        tembusan: ['']
    });
    const [pemberitahuanData, setPemberitahuanData] = useState({
        pembukaan: '',
        points: [''],
        penutup: ''
    });
    const [spkData, setSpkData] = useState({
        contractValue: '',
        deadline: '',
        body: ''
    });
    const [baKerusakanData, setBaKerusakanData] = useState({
        chronology: '',
        body: '',
        assetName: '',
        estimatedCost: ''
    });
    const [showLivePreview, setShowLivePreview] = useState(true);

    useEffect(() => {
        if (isOpen) {
            if (formData.category === 'Tugas') {
                fetchStaff('/users/staff');
            } else if (formData.type === 'INVOICE') {
                fetchStaff('/users/unit-admins');
            }
        }
    }, [isOpen, formData.category, formData.type]);

    const fetchStaff = async (endpoint = '/users/staff') => {
        try {
            const res = await api.get(endpoint);
            setStaffList(res.data);
        } catch (err) {
            console.error('Failed to fetch staff:', err);
        }
    };

    useEffect(() => {
        if (doc) {
            if (doc.id) {
                setFormData({
                    ...doc,
                    receivedDate: doc.receivedDate ? formatDate(doc.receivedDate, 'input') : '',
                });
            } else {
                const overrides = {};
                if (doc.type === 'INVOICE') {
                    overrides.category = 'Invoice';
                    overrides.party1Name = 'Bidang Sarana';
                    overrides.party1Title = 'Kepala Bidang Sarana';
                    overrides.party1Org = 'Yayasan Dar el-Iman';
                }
                setFormData(prev => ({
                    ...prev,
                    ...doc,
                    ...overrides,
                    receivedDate: formatDate(new Date(), 'input'),
                }));
            }

            if (doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    if (parsed.recipientsData) {
                        setRecipientsData(parsed.recipientsData);
                    }
                    setLampiranText(parsed.lampiranText || '');
                } catch (e) { }
            } else {
                setLampiranText('');
            }

            if ((doc.type === 'BAST' || ['Serah Terima Barang', 'BAST'].includes(doc.category)) && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    setBastItems(Array.isArray(parsed) ? parsed : (parsed.items || []));
                    if (parsed.location) {
                        setFormData(prev => ({ ...prev, location: parsed.location }));
                    }
                } catch (e) {
                    console.error('Failed to parse BAST content JSON', e);
                }
            }
            if (doc.category === 'Pesanan' && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    setPurchasingItems(Array.isArray(parsed) ? parsed : (parsed.items || []));
                    setPriceDetermined(parsed.priceDetermined !== undefined ? parsed.priceDetermined : true);
                    setDeadline(parsed.deadline || '');
                    setOrderStatus(parsed.orderStatus || 'PENDING');
                } catch (e) {
                    console.error('Failed to parse Purchasing content JSON', e);
                }
            }
            if ((doc.type === 'INVOICE' || doc.category === 'Invoice') && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    if (parsed.items) {
                        setPurchasingItems(Array.isArray(parsed.items) ? parsed.items : []);
                        setInvoiceData({
                            bankName: parsed.bankInfo?.bankName || '',
                            bankAccountName: parsed.bankInfo?.bankAccountName || '',
                            bankAccountNumber: parsed.bankInfo?.bankAccountNumber || '',
                            dueDate: parsed.dueDate || formatDate(new Date(), 'input'),
                            notes: parsed.notes || '',
                            paymentStatus: parsed.paymentStatus || 'UNPAID'
                        });
                    } else if (Array.isArray(parsed)) {
                        setPurchasingItems(parsed);
                    }
                } catch (e) {
                    console.error('Failed to parse Invoice content JSON', e);
                }
            }
            if (doc.category === 'Tugas' && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    setTaskData({
                        basisList: Array.isArray(parsed.basisList) ? parsed.basisList : (parsed.basis ? [parsed.basis] : ['']),
                        personnelList: Array.isArray(parsed.personnelList) ? parsed.personnelList : (parsed.personnel ? [{ name: parsed.personnel, position: '', nip: '' }] : [{ name: '', position: '', nip: '' }]),
                        purposeList: Array.isArray(parsed.purposeList) ? parsed.purposeList : (parsed.purpose ? [parsed.purpose] : ['']),
                        dateStart: parsed.dateStart || (parsed.date ? formatDate(parsed.date, 'input') : formatDate(new Date(), 'input')),
                        dateEnd: parsed.dateEnd || parsed.dateStart || formatDate(new Date(), 'input'),
                        timeRange: parsed.timeRange || '08.00 s.d Selesai',
                        location: parsed.location || '',
                        carbonCopy: Array.isArray(parsed.carbonCopy) ? parsed.carbonCopy : ['']
                    });
                } catch (e) {
                    console.error('Failed to parse Task content JSON', e);
                }
            }
            if (doc.category === 'Edaran' && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    let pts = Array.isArray(parsed.points) ? parsed.points : [];
                    if (pts.length > 0 && typeof pts[0] === 'string') {
                        pts = pts.map(p => ({ text: p, subs: [''] }));
                    }
                    setEdaranData({
                        background: parsed.background || '',
                        points: pts.length > 0 ? pts : [{ text: '', subs: [''] }],
                    });
                } catch (e) {
                    console.error('Failed to parse Edaran content JSON', e);
                }
            }
            if (doc.category === 'Keputusan' && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    setKeputusanData(prev => ({
                        ...prev,
                        ...parsed,
                        menimbang: Array.isArray(parsed.menimbang) ? parsed.menimbang : (prev.menimbang || ['']),
                        mengingat: Array.isArray(parsed.mengingat) ? parsed.mengingat : (prev.mengingat || ['']),
                        menetapkan: Array.isArray(parsed.menetapkan) ? parsed.menetapkan : (prev.menetapkan || []),
                        tembusan: Array.isArray(parsed.tembusan) ? parsed.tembusan : (prev.tembusan || [])
                    }));
                } catch (e) {
                    console.error('Failed to parse Keputusan content JSON', e);
                }
            }
            if (doc.category === 'Pemberitahuan' && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    setPemberitahuanData(prev => ({
                        ...prev,
                        ...parsed,
                        points: Array.isArray(parsed.points) ? parsed.points : (prev.points || [''])
                    }));
                } catch (e) {
                    console.error('Failed to parse Pemberitahuan content JSON', e);
                }
            }
            if (doc.category === 'Umum' && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    setUmumData({
                        subCategory: parsed.subCategory || '',
                        body: parsed.body || ''
                    });
                } catch (e) {
                    console.error('Failed to parse Umum content JSON', e);
                }
            }
            if (doc.category === 'Lainnya' && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    setLainnyaData({
                        title: parsed.title || '',
                        body: parsed.body || ''
                    });
                } catch (e) {
                    console.error('Failed to parse Lainnya content JSON', e);
                }
            }
            if ((doc.category === 'SPK' || doc.category === 'Perjanjian Kerja') && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    setSpkData({
                        contractValue: parsed.contractValue || '',
                        deadline: parsed.deadline || '',
                        body: parsed.body || ''
                    });
                } catch (e) {
                    console.error('Failed to parse SPK content JSON', e);
                }
            }
            if (doc.category === 'Berita Acara Kerusakan' && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    setBaKerusakanData({
                        chronology: parsed.chronology || '',
                        body: parsed.body || '',
                        assetName: parsed.assetName || '',
                        estimatedCost: parsed.estimatedCost || ''
                    });
                } catch (e) {
                    console.error('Failed to parse Berita Acara Kerusakan content JSON', e);
                }
            }
            if (doc.category === 'Berita Acara Kunjungan' && doc.content) {
                try {
                    const parsed = JSON.parse(doc.content);
                    setKunjunganData({
                        date: parsed.date || formatDate(new Date(), 'input'),
                        purpose: parsed.purpose || '',
                        locationName: parsed.locationName || '',
                        locationAddress: parsed.locationAddress || '',
                        activities: Array.isArray(parsed.activities) ? parsed.activities : (parsed.activities ? [parsed.activities] : ['']),
                        results: Array.isArray(parsed.results) ? parsed.results : (parsed.results ? [{ title: 'Hasil', items: [parsed.results] }] : [{ title: '', items: [''] }])
                    });
                } catch (e) {
                    console.error('Failed to parse Berita Acara Kunjungan content JSON', e);
                }
            }
        } else {
            setFormData({
                type: defaultType,
                subject: '',
                content: '',
                category: 'Undangan',
                priority: 'BIASA',
                senderName: '',
                senderOrg: '',
                referenceNumber: '',
                receivedDate: formatDate(new Date(), 'input'),
                party1Name: 'Ravi Kurnia',
                party1Title: 'Kepala Bidang Sarana',
                party1Org: 'Yayasan Dar el-Iman',
                party1Address: 'Komplek Islamic Center, Surau Gadang, Kec. Nanggalo, Kota Padang',
                party2Name: '',
                party2Title: '',
                party2Org: '',
                party2Address: '',
                location: '',
            });
            setBastItems([{ name: '', qty: '', condition: 'Baik' }]);
            setPurchasingItems([{ name: '', spec: '', qty: '', unit: 'Pcs', price: '', total: 0 }]);
            setDeadline('');
            setOrderStatus('PENDING');
            setSpkData({ contractValue: '', deadline: '', body: '' });
            setBaKerusakanData({ chronology: '', body: '', assetName: '', estimatedCost: '' });
            setTaskData({
                basisList: [''],
                personnelList: [{ name: '', position: '', nip: '' }],
                purposeList: [''],
                dateStart: formatDate(new Date(), 'input'),
                dateEnd: formatDate(new Date(), 'input'),
                timeRange: '08.00 s.d Selesai',
                location: '',
                carbonCopy: ['']
            });
            setKunjunganData({
                date: formatDate(new Date(), 'input'),
                purpose: '',
                locationName: '',
                locationAddress: '',
                activities: [''],
                results: [{ title: '', items: [''] }]
            });
        }
    }, [doc, defaultType, isOpen]);

    if (!isOpen) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        try {
            let payload;
            let config = {};

            let contentObj = {};
            if (formData.type === 'BAST' || (formData.type === 'SURAT_KELUAR' && ['Serah Terima Barang', 'BAST'].includes(formData.category))) {
                contentObj = { items: bastItems, location: formData.location };
            } else if (formData.category === 'Pesanan') {
                contentObj = { items: purchasingItems, priceDetermined, deadline, orderStatus };
            } else if (formData.type === 'INVOICE' || formData.category === 'Invoice') {
                contentObj = { items: purchasingItems, bankInfo: invoiceData, dueDate: invoiceData.dueDate, notes: invoiceData.notes, paymentStatus: invoiceData.paymentStatus };
            } else if (formData.type === 'SURAT_KELUAR' && formData.category === 'Tugas') {
                contentObj = { ...taskData };
            } else if (formData.category === 'Edaran') {
                contentObj = { ...edaranData };
            } else if (formData.category === 'Keputusan') {
                contentObj = { ...keputusanData };
            } else if (formData.category === 'Pemberitahuan') {
                contentObj = { ...pemberitahuanData };
            } else if (formData.category === 'SPK' || formData.category === 'Perjanjian Kerja') {
                contentObj = { ...spkData };
            } else if (formData.category === 'Berita Acara Kerusakan') {
                contentObj = { ...baKerusakanData };
            } else if (formData.category === 'Umum') {
                contentObj = { ...umumData };
            } else if (formData.category === 'Lainnya') {
                contentObj = { ...lainnyaData };
            } else if (formData.category === 'Berita Acara Kunjungan') {
                contentObj = { ...kunjunganData };
            } else {
                // Default for plain letters
                contentObj = { text: formData.content };
            }

            contentObj.recipientsData = recipientsData;
            contentObj.lampiranText = lampiranText;
            const contentJson = JSON.stringify(contentObj);

            // Always use FormData since all backend routes use handleBulkUpload (multer) middleware
            payload = new FormData();
            for (const key in formData) {
                if (formData[key] !== null && formData[key] !== undefined) {
                    payload.append(key, formData[key]);
                }
            }
            payload.set('content', contentJson);
            if (files.length > 0) {
                files.forEach(f => payload.append('files', f));
            }
            config = { headers: { 'Content-Type': 'multipart/form-data' } };

            if (doc && doc.id) {
                await api.put(`/office-documents/${doc.id}`, payload, config);
            } else {
                const endpoint = formData.type === 'SURAT_MASUK' ? '/office-documents/incoming' : '/office-documents/outgoing';
                await api.post(endpoint, payload, config);
            }
            onSuccess();
            onClose();

            if (!doc || !doc.id) {
                if (formData.type === 'SURAT_MASUK') {
                    navigate('/e-office/surat-masuk');
                } else if (formData.type === 'INVOICE') {
                    navigate('/e-office/invoice');
                } else if (formData.type === 'LAINNYA') {
                    if (['SOP', 'Peraturan', 'Surat Edaran'].includes(formData.category)) {
                        navigate('/e-office/manajemen-dokumen');
                    } else {
                        navigate('/e-office/lainnya');
                    }
                } else {
                    navigate('/e-office/surat-keluar');
                }
            }

            alert('Dokumen berhasil disimpan!');
        } catch (err) {
            alert('Gagal menyimpan: ' + (err.response?.data?.error || err.message));
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className={`bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full ${showLivePreview ? 'sm:max-w-6xl' : 'sm:max-w-4xl'} transition-all duration-200 overflow-hidden animate-in fade-in slide-in-from-bottom-4 sm:zoom-in duration-200 max-h-[95vh] sm:max-h-[90vh] flex flex-col`}>
                <form onSubmit={handleSubmit} className="flex flex-col h-full overflow-hidden">
                    <div className="p-4 sm:p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                        <div className="flex items-center gap-3">
                            <div className="p-2 bg-blue-600 text-white rounded-lg">
                                <Plus size={20} />
                            </div>
                            <div>
                                <h3 className="font-black text-slate-900 leading-tight">{doc ? 'Edit' : 'Buat'} {formData.type?.replace('_', ' ')}</h3>
                                <p className="text-xs text-slate-500 font-medium">Kategori: {formData.category}</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setShowLivePreview(!showLivePreview)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                                    showLivePreview
                                        ? 'bg-blue-100 text-blue-700 border border-blue-200 shadow-xs'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                            >
                                <Eye size={14} />
                                <span>{showLivePreview ? 'Tutup Preview' : 'Live Preview'}</span>
                            </button>
                            <button type="button" onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600">
                                <X size={24} />
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 overflow-y-auto flex-1">
                        {/* Form Inputs Container */}
                        <div className={`${showLivePreview ? 'lg:col-span-7' : 'lg:col-span-12'} p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 overflow-y-auto`}>
                        {formData.type === 'SURAT_KELUAR' && (
                            <div className="col-span-full space-y-4 mb-2">
                                <div className="bg-violet-50 p-4 rounded-2xl border border-violet-100 flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-violet-600 text-white rounded-lg">
                                            <FileText size={18} />
                                        </div>
                                        <div>
                                            <div className="text-sm font-black text-slate-900">Gunakan Microsoft Word (Manual)?</div>
                                            <div className="text-[10px] text-violet-600 font-bold uppercase tracking-wider">Aktifkan jika surat disusun manual di Word</div>
                                        </div>
                                    </div>
                                    <label className="relative inline-flex items-center cursor-pointer">
                                        <input
                                            type="checkbox"
                                            className="sr-only peer"
                                            checked={formData.isManual}
                                            onChange={(e) => setFormData({ ...formData, isManual: e.target.checked })}
                                        />
                                        <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-violet-600"></div>
                                    </label>
                                </div>

                                <div className="bg-blue-50/50 p-6 rounded-2xl border border-blue-100">
                                    <label className="text-xs font-black text-blue-600 uppercase tracking-widest mb-3 block">1. Pilih Kategori Surat Keluar</label>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                                        {['Undangan', 'Tugas', 'SPK', 'Perjanjian Kerja', 'Berita Acara Kerusakan', 'Keputusan', 'Keterangan', 'Pemberitahuan', 'Rekomendasi', 'SOP', 'Surat Teguran', 'Surat Peringatan', 'BAST', 'MOU', 'Pesanan', 'Edaran', 'Umum', 'Berita Acara Kunjungan', 'Lainnya'].map(c => (
                                            <button
                                                key={c}
                                                type="button"
                                                onClick={() => setFormData({ ...formData, category: c })}
                                                className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-all text-center ${formData.category === c
                                                    ? 'bg-blue-600 border-blue-600 text-white shadow-md'
                                                    : 'bg-white border-slate-200 text-slate-600 hover:border-blue-400'
                                                    }`}
                                            >
                                                {c}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}

                        {formData.type === 'LAINNYA' && (['SOP', 'Peraturan', 'Surat Edaran'].includes(formData.category) || formData._isManagement) && (
                            <div className="col-span-full bg-indigo-50/50 p-6 rounded-2xl border border-indigo-100 mb-2">
                                <label className="text-xs font-black text-indigo-600 uppercase tracking-widest mb-3 block">1. Pilih Kategori Dokumen Internal</label>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                    {['SOP', 'Peraturan', 'Surat Edaran', 'Lainnya'].map(c => (
                                        <button
                                            key={c}
                                            type="button"
                                            onClick={() => setFormData({ ...formData, category: c })}
                                            className={`px-4 py-3 rounded-xl text-xs font-bold border transition-all text-center ${formData.category === c
                                                ? 'bg-indigo-600 border-indigo-600 text-white shadow-md'
                                                : 'bg-white border-slate-200 text-slate-600 hover:border-indigo-400'
                                                }`}
                                        >
                                            {c}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="col-span-full">
                            <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">{formData.type === 'SURAT_KELUAR' ? '2. ' : ''}Perihal / Subjek Surat</label>
                            <input
                                required
                                type="text"
                                className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none font-bold"
                                value={formData.subject}
                                onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                                placeholder="Contoh: Undangan Rapat Koordinasi Sarpras"
                            />
                        </div>

                        {!formData.isManual && formData.category === 'Umum' && (
                            <div className="col-span-full animate-in slide-in-from-left duration-300">
                                <label className="text-xs font-black text-blue-600 uppercase tracking-widest mb-2 block">Jenis Surat (Header)</label>
                                <input
                                    required
                                    type="text"
                                    className="w-full px-4 py-3 rounded-xl border border-blue-200 bg-blue-50/30 outline-none font-bold"
                                    value={umumData.subCategory}
                                    onChange={(e) => setUmumData({ ...umumData, subCategory: e.target.value.toUpperCase() })}
                                    placeholder="Contoh: SURAT KETERANGAN / SURAT PEMBERITAHUAN"
                                />
                                <p className="text-[10px] text-slate-400 mt-1">* Teks ini akan menjadi judul di tengah surat</p>
                            </div>
                        )}

                        {formData.type === 'SURAT_MASUK' ? (
                            <>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Nama Pengirim</label>
                                    <input
                                        required
                                        type="text"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                        value={formData.senderName}
                                        onChange={(e) => setFormData({ ...formData, senderName: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Instansi Pengirim</label>
                                    <input
                                        type="text"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                        value={formData.senderOrg}
                                        onChange={(e) => setFormData({ ...formData, senderOrg: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">No. Surat Referensi</label>
                                    <input
                                        type="text"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                        value={formData.referenceNumber}
                                        onChange={(e) => setFormData({ ...formData, referenceNumber: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Tanggal Diterima</label>
                                    <input
                                        required
                                        type="date"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                        value={formData.receivedDate}
                                        onChange={(e) => setFormData({ ...formData, receivedDate: e.target.value })}
                                    />
                                </div>
                            </>
                        ) : (
                            <>
                                {formData.category !== 'Tugas' && (
                                    <div>
                                        <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Prioritas</label>
                                        <select
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                            value={formData.priority}
                                            onChange={(e) => setFormData({ ...formData, priority: e.target.value })}
                                        >
                                            <option value="BIASA">Biasa</option>
                                            <option value="SEGERA">Segera</option>
                                            <option value="SANGAT_SEGERA">Sangat Segera</option>
                                        </select>
                                    </div>
                                )}
                            </>
                        )}

                        {formData.isManual && (
                            <div className="col-span-full p-8 bg-violet-50/30 rounded-2xl border border-dashed border-violet-200 text-center space-y-3">
                                <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center mx-auto shadow-sm">
                                    <FileText className="text-violet-500" size={24} />
                                </div>
                                <div>
                                    <h4 className="font-black text-slate-900 uppercase text-xs tracking-widest">Penyusunan Manual Aktif</h4>
                                    <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                                        Anda hanya perlu mengisi **Perihal** dan **Kategori** untuk mendapatkan nomor surat.
                                        Setelah surat disetujui, Anda dapat mendownload QR Code TTE untuk ditempel di Word.
                                    </p>
                                </div>
                            </div>
                        )}

                        {!formData.isManual && formData.category === 'Pesanan' && (
                            <div className="col-span-full grid grid-cols-1 md:grid-cols-2 gap-6 bg-emerald-50/50 p-6 rounded-2xl border border-emerald-100">
                                <label className="col-span-full text-xs font-black text-emerald-600 uppercase tracking-widest block mb-2">3. Informasi Vendor / Penerima Pesanan</label>
                                <div className="col-span-full">
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Kepada Yth (Jabatan / Nama)</label>
                                    <input
                                        required
                                        type="text"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                        value={formData.party2Name}
                                        onChange={(e) => setFormData({ ...formData, party2Name: e.target.value })}
                                        placeholder="Contoh: Pimpinan CV. Maju Jaya"
                                    />
                                </div>
                                <div className="col-span-full">
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Alamat Vendor</label>
                                    <input
                                        type="text"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                        value={formData.party2Address}
                                        onChange={(e) => setFormData({ ...formData, party2Address: e.target.value })}
                                        placeholder="Alamat lengkap vendor..."
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Deadline Selesai</label>
                                    <input
                                        type="date"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold text-red-600"
                                        value={deadline}
                                        onChange={(e) => setDeadline(e.target.value)}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Status Pesanan</label>
                                    <select
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold text-slate-800"
                                        value={orderStatus}
                                        onChange={(e) => setOrderStatus(e.target.value)}
                                    >
                                        <option value="PENDING">PENDING (Menunggu)</option>
                                        <option value="PROCESSING">PROCESSING (Dalam Proses)</option>
                                        <option value="COMPLETED">COMPLETED (Selesai)</option>
                                        <option value="CANCELLED">CANCELLED (Batal)</option>
                                    </select>
                                </div>
                            </div>
                        )}

                        {!formData.isManual && formData.type === 'INVOICE' && (
                            <div className="col-span-full grid grid-cols-1 md:grid-cols-2 gap-6 bg-amber-50/50 p-6 rounded-2xl border border-amber-100">
                                <div className="col-span-full flex items-center justify-between">
                                    <label className="text-xs font-black text-amber-600 uppercase tracking-widest block">3. Informasi Penagihan (Bill To)</label>
                                    <div className="flex bg-white rounded-lg p-1 border border-amber-200">
                                        <button
                                            type="button"
                                            onClick={() => setRecipientType('internal')}
                                            className={`px-3 py-1 rounded-md text-[10px] font-black uppercase transition-all ${recipientType === 'internal' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                        >
                                            Internal
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setRecipientType('external')}
                                            className={`px-3 py-1 rounded-md text-[10px] font-black uppercase transition-all ${recipientType === 'external' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                        >
                                            Eksternal
                                        </button>
                                    </div>
                                </div>

                                {recipientType === 'internal' ? (
                                    <div className="col-span-full">
                                        <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Pilih Admin Unit / Staff</label>
                                        <select
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                            value={formData.party2Name}
                                            onChange={(e) => {
                                                const selected = staffList.find(s => s.name === e.target.value);
                                                setFormData({
                                                    ...formData,
                                                    party2Name: e.target.value,
                                                    party2Org: selected?.unit?.name || '',
                                                    party2Address: selected?.unit?.address || '',
                                                    party2Title: selected?.phone || ''
                                                });
                                            }}
                                        >
                                            <option value="">-- Pilih Penerima --</option>
                                            {staffList.map(s => (
                                                <option key={s.id} value={s.name}>{s.name} - {s.unit?.name}</option>
                                            ))}
                                        </select>
                                    </div>
                                ) : (
                                    <>
                                        <div className="col-span-full">
                                            <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Nama / Instansi Eksternal</label>
                                            <input
                                                required
                                                type="text"
                                                className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                                value={formData.party2Name}
                                                onChange={(e) => setFormData({ ...formData, party2Name: e.target.value })}
                                                placeholder="Contoh: Pimpinan CV. Maju Jaya"
                                            />
                                        </div>
                                        <div className="col-span-full">
                                            <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Nomor HP / WhatsApp</label>
                                            <input
                                                type="text"
                                                className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                                value={formData.party2Title}
                                                onChange={(e) => setFormData({ ...formData, party2Title: e.target.value })}
                                                placeholder="0812-xxxx-xxxx"
                                            />
                                        </div>
                                    </>
                                )}
                            </div>
                        )}

                        {!formData.isManual && formData.type === 'SURAT_KELUAR' && !['Pesanan', 'BAST', 'Berita Acara', 'Serah Terima Barang', 'Berita Acara Kunjungan', 'Tugas', 'Keputusan', 'Pemberitahuan'].includes(formData.category) && (
                            <div className="col-span-full grid grid-cols-1 md:grid-cols-2 gap-6 bg-slate-50/50 p-6 rounded-2xl border border-slate-100">
                                <label className="col-span-full text-xs font-black text-slate-600 uppercase tracking-widest block mb-2">3. Tujuan / Penerima Surat</label>

                                <div className="col-span-full mb-2">
                                    <label className="flex items-center gap-3 cursor-pointer p-4 bg-white border border-slate-200 rounded-xl hover:border-blue-300 transition-all">
                                        <input
                                            type="checkbox"
                                            className="w-5 h-5 rounded-lg text-blue-600 focus:ring-blue-500"
                                            checked={recipientsData.isMultiple}
                                            onChange={(e) => setRecipientsData({ ...recipientsData, isMultiple: e.target.checked })}
                                        />
                                        <div>
                                            <div className="text-sm font-black text-slate-900">Banyak Tujuan / Surat Massal?</div>
                                            <div className="text-[10px] text-slate-500 uppercase tracking-wider font-bold">Aktifkan untuk mengirim ke lebih dari satu penerima</div>
                                        </div>
                                    </label>
                                </div>

                                {recipientsData.isMultiple ? (
                                    <div className="col-span-full space-y-4">
                                        <div className="flex items-center justify-between p-4 bg-blue-50 rounded-xl border border-blue-100">
                                            <div>
                                                <div className="text-xs font-black text-blue-700 uppercase tracking-widest mb-1">Pilih Mode Penerima</div>
                                                <div className="text-[10px] text-blue-600/70 font-medium">Massal akan membuat 1 halaman per orang</div>
                                            </div>
                                            <div className="flex bg-white rounded-lg p-1 border border-blue-200">
                                                <button
                                                    type="button"
                                                    onClick={() => setRecipientsData({ ...recipientsData, mode: 'LIST' })}
                                                    className={`px-3 py-1.5 rounded-md text-[10px] font-black uppercase transition-all ${recipientsData.mode === 'LIST' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                                >
                                                    Daftar (List)
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setRecipientsData({ ...recipientsData, mode: 'MASSAL' })}
                                                    className={`px-3 py-1.5 rounded-md text-[10px] font-black uppercase transition-all ${recipientsData.mode === 'MASSAL' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                                >
                                                    Massal (Merge)
                                                </button>
                                            </div>
                                        </div>

                                        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                                            <table className="w-full text-left border-collapse text-[11px]">
                                                <thead className="bg-slate-50 font-black text-slate-600 uppercase tracking-tighter">
                                                    <tr>
                                                        <th className="p-3 border-b border-slate-200">Nama Penerima</th>
                                                        <th className="p-3 border-b border-slate-200">Jabatan / Unit</th>
                                                        <th className="p-3 border-b border-slate-200">Alamat / Di Tempat</th>
                                                        <th className="p-3 border-b border-slate-200 w-10 text-center"></th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {(recipientsData.list || []).map((r, idx) => (
                                                        <tr key={idx}>
                                                            <td className="p-2 border-b border-slate-100">
                                                                <input required value={r.name} onChange={(e) => { const newList = [...recipientsData.list]; newList[idx].name = e.target.value; setRecipientsData({ ...recipientsData, list: newList }); }} className="w-full px-2 py-1.5 rounded border border-slate-200 outline-none font-bold" placeholder="Nama..." />
                                                            </td>
                                                            <td className="p-2 border-b border-slate-100">
                                                                <input value={r.title} onChange={(e) => { const newList = [...recipientsData.list]; newList[idx].title = e.target.value; setRecipientsData({ ...recipientsData, list: newList }); }} className="w-full px-2 py-1.5 rounded border border-slate-200 outline-none" placeholder="Jabatan..." />
                                                            </td>
                                                            <td className="p-2 border-b border-slate-100">
                                                                <input value={r.address} onChange={(e) => { const newList = [...recipientsData.list]; newList[idx].address = e.target.value; setRecipientsData({ ...recipientsData, list: newList }); }} className="w-full px-2 py-1.5 rounded border border-slate-200 outline-none" placeholder="Alamat..." />
                                                            </td>
                                                            <td className="p-2 border-b border-slate-100 text-center">
                                                                <button type="button" onClick={() => { if (recipientsData.list.length > 1) { const newList = recipientsData.list.filter((_, i) => i !== idx); setRecipientsData({ ...recipientsData, list: newList }); } }} className="p-1 text-red-500 hover:bg-red-50 rounded"><Trash2 size={16} /></button>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                            <button
                                                type="button"
                                                onClick={() => setRecipientsData({ ...recipientsData, list: [...recipientsData.list, { name: '', title: '', address: '' }] })}
                                                className="w-full py-3 bg-slate-50 text-blue-600 font-black text-[10px] uppercase tracking-widest hover:bg-slate-100 transition-all flex items-center justify-center gap-2"
                                            >
                                                <Plus size={14} /> Tambah Penerima Lain
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        <div>
                                            <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Kepada Yth (Jabatan / Nama)</label>
                                            <input
                                                required
                                                type="text"
                                                className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                                value={formData.party2Name}
                                                onChange={(e) => setFormData({ ...formData, party2Name: e.target.value })}
                                                placeholder="Contoh: Seluruh Staff Sarpras"
                                            />
                                        </div>
                                        <div>
                                            <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Jabatan / Instansi</label>
                                            <input
                                                type="text"
                                                className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                                value={formData.party2Title}
                                                onChange={(e) => setFormData({ ...formData, party2Title: e.target.value })}
                                                placeholder="Contoh: Staff Sarpras"
                                            />
                                        </div>
                                        <div className="col-span-full">
                                            <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Alamat / Di Tempat</label>
                                            <input
                                                type="text"
                                                className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                                value={formData.party2Address}
                                                onChange={(e) => setFormData({ ...formData, party2Address: e.target.value })}
                                                placeholder="Contoh: Di Tempat"
                                            />
                                        </div>
                                    </>
                                )}
                            </div>
                        )}

                        {(['BAST', 'MOU'].includes(formData.type) || ['Berita Acara', 'Serah Terima Barang', 'BAST'].includes(formData.category)) && (
                            <div className="col-span-full">
                                <div className="flex items-center justify-between mb-2">
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest block">Daftar Barang Serah Terima</label>
                                    <button type="button" onClick={() => setBastItems([...bastItems, { name: '', spec: '', qty: '', condition: 'Baik' }])} className="text-xs font-bold text-blue-600 flex items-center gap-1 hover:text-blue-700">
                                        <Plus size={14} /> Tambah Barang
                                    </button>
                                </div>
                                <div className="border border-slate-200 rounded-xl overflow-hidden">
                                    <table className="w-full text-left border-collapse">
                                        <thead className="bg-slate-50 text-xs font-bold text-slate-600 uppercase">
                                            <tr>
                                                <th className="p-3 border-b border-slate-200">Jenis Barang</th>
                                                <th className="p-3 border-b border-slate-200">Spesifikasi/SN</th>
                                                <th className="p-3 border-b border-slate-200 w-24">Kuantitas</th>
                                                <th className="p-3 border-b border-slate-200 w-40">Kondisi</th>
                                                <th className="p-3 border-b border-slate-200 w-16 text-center">Aksi</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {(bastItems || []).map((item, index) => (
                                                <tr key={index}>
                                                    <td className="p-2 border-b border-slate-100">
                                                        <input required value={item.name} onChange={(e) => { const newI = [...bastItems]; newI[index].name = e.target.value; setBastItems(newI); }} className="w-full px-3 py-2 rounded-lg border border-slate-200 outline-none" placeholder="Nama barang..." />
                                                    </td>
                                                    <td className="p-2 border-b border-slate-100">
                                                        <input value={item.spec || ''} onChange={(e) => { const newI = [...bastItems]; newI[index].spec = e.target.value; setBastItems(newI); }} className="w-full px-3 py-2 rounded-lg border border-slate-200 outline-none" placeholder="Spesifikasi/SN..." />
                                                    </td>
                                                    <td className="p-2 border-b border-slate-100">
                                                        <input required type="number" value={item.qty} onChange={(e) => { const newI = [...bastItems]; newI[index].qty = e.target.value; setBastItems(newI); }} className="w-full px-3 py-2 rounded-lg border border-slate-200 outline-none" />
                                                    </td>
                                                    <td className="p-2 border-b border-slate-100">
                                                        <select value={item.condition} onChange={(e) => { const newI = [...bastItems]; newI[index].condition = e.target.value; setBastItems(newI); }} className="w-full px-3 py-2 rounded-lg border border-slate-200 outline-none">
                                                            <option>Baik</option>
                                                            <option>Rusak Ringan</option>
                                                            <option>Rusak Berat</option>
                                                        </select>
                                                    </td>
                                                    <td className="p-2 border-b border-slate-100 text-center">
                                                        <button type="button" onClick={() => setBastItems(bastItems.filter((_, i) => i !== index))} className="p-1 text-red-500 hover:bg-red-50 rounded"><Trash2 size={16} /></button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {(formData.category === 'Pesanan' || formData.type === 'INVOICE') && (
                            <div className="col-span-full">
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-4">
                                        <label className="text-xs font-black text-slate-500 uppercase tracking-widest block">Daftar Barang / Jasa</label>
                                        {formData.category === 'Pesanan' && (
                                            <label className="flex items-center gap-2 cursor-pointer">
                                                <div className="relative inline-flex items-center cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        className="sr-only peer"
                                                        checked={priceDetermined}
                                                        onChange={(e) => setPriceDetermined(e.target.checked)}
                                                    />
                                                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                                                </div>
                                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Tentukan Harga</span>
                                            </label>
                                        )}
                                    </div>
                                    <button type="button" onClick={() => setPurchasingItems([...purchasingItems, { name: '', spec: '', qty: '', unit: 'Pcs', price: '', total: 0 }])} className="text-xs font-bold text-blue-600 flex items-center gap-1 hover:text-blue-700">
                                        <Plus size={14} /> Tambah Baris
                                    </button>
                                </div>
                                <div className="border border-slate-200 rounded-xl overflow-hidden">
                                    <table className="w-full text-left border-collapse text-xs">
                                        <thead className="bg-slate-50 font-bold text-slate-600 uppercase">
                                            <tr>
                                                <th className="p-3 border-b border-slate-200">Nama Barang & Spesifikasi</th>
                                                <th className="p-3 border-b border-slate-200 w-16">Qty</th>
                                                <th className="p-3 border-b border-slate-200 w-20">Satuan</th>
                                                {(priceDetermined || formData.type === 'INVOICE') && (
                                                    <>
                                                        <th className="p-3 border-b border-slate-200 w-32">Harga Satuan</th>
                                                        <th className="p-3 border-b border-slate-200 w-32">Total</th>
                                                    </>
                                                )}
                                                <th className="p-3 border-b border-slate-200 w-10 text-center"></th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {(purchasingItems || []).map((item, index) => (
                                                <tr key={index}>
                                                    <td className="p-2 border-b border-slate-100">
                                                        <input required value={item.name} onChange={(e) => { const newI = [...purchasingItems]; newI[index].name = e.target.value; setPurchasingItems(newI); }} className="w-full px-2 py-1.5 rounded border border-slate-200 outline-none font-bold" placeholder="Nama barang..." />
                                                        <textarea value={item.spec} onChange={(e) => { const newI = [...purchasingItems]; newI[index].spec = e.target.value; setPurchasingItems(newI); }} className="w-full mt-1 px-2 py-1 rounded border border-slate-200 outline-none text-[11px]" placeholder="Spesifikasi..." rows="2" />
                                                    </td>
                                                    <td className="p-2 border-b border-slate-100">
                                                        <input required type="number" value={item.qty} onChange={(e) => {
                                                            const newI = [...purchasingItems];
                                                            newI[index].qty = e.target.value;
                                                            newI[index].total = (parseFloat(e.target.value) || 0) * (parseFloat(newI[index].price) || 0);
                                                            setPurchasingItems(newI);
                                                        }} className="w-full px-2 py-1.5 rounded border border-slate-200 outline-none" />
                                                    </td>
                                                    <td className="p-2 border-b border-slate-100">
                                                        <input required value={item.unit} onChange={(e) => { const newI = [...purchasingItems]; newI[index].unit = e.target.value; setPurchasingItems(newI); }} className="w-full px-2 py-1.5 rounded border border-slate-200 outline-none" placeholder="Pcs" />
                                                    </td>
                                                    {(priceDetermined || formData.type === 'INVOICE') && (
                                                        <>
                                                            <td className="p-2 border-b border-slate-100">
                                                                <input type="number" value={item.price} onChange={(e) => {
                                                                    const newI = [...purchasingItems];
                                                                    newI[index].price = e.target.value;
                                                                    newI[index].total = (parseFloat(newI[index].qty) || 0) * (parseFloat(e.target.value) || 0);
                                                                    setPurchasingItems(newI);
                                                                }} className="w-full px-2 py-1.5 rounded border border-slate-200 outline-none font-bold" placeholder="0" />
                                                            </td>
                                                            <td className="p-2 border-b border-slate-100 font-black text-blue-700">
                                                                {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(item.total || 0)}
                                                            </td>
                                                        </>
                                                    )}
                                                    <td className="p-2 border-b border-slate-100 text-center">
                                                        <button type="button" onClick={() => setPurchasingItems(purchasingItems.filter((_, i) => i !== index))} className="p-1 text-red-500 hover:bg-red-50 rounded"><Trash2 size={16} /></button>
                                                    </td>
                                                </tr>
                                            ))}
                                            {(priceDetermined || formData.type === 'INVOICE') && (
                                                <tr className="bg-slate-50 font-black">
                                                    <td colSpan={formData.type === 'INVOICE' || priceDetermined ? 4 : 3} className="p-3 text-right text-slate-500 uppercase tracking-widest text-[10px]">Total Keseluruhan</td>
                                                    <td className="p-3 text-blue-800 text-sm">
                                                        {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format((purchasingItems || []).reduce((acc, curr) => acc + (curr.total || 0), 0))}
                                                    </td>
                                                    <td></td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {formData.type === 'INVOICE' && (
                            <div className="col-span-full grid grid-cols-1 md:grid-cols-3 gap-6 bg-slate-50/50 p-6 rounded-2xl border border-slate-200">
                                <label className="col-span-full text-xs font-black text-blue-600 uppercase tracking-widest block mb-2">4. Informasi Pembayaran (Bank)</label>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Nama Bank</label>
                                    <input
                                        type="text"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                        value={invoiceData.bankName}
                                        onChange={(e) => setInvoiceData({ ...invoiceData, bankName: e.target.value })}
                                        placeholder="Contoh: Bank Nagari / BSI"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Nomor Rekening</label>
                                    <input
                                        type="text"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                        value={invoiceData.bankAccountNumber}
                                        onChange={(e) => setInvoiceData({ ...invoiceData, bankAccountNumber: e.target.value })}
                                        placeholder="0123-4567-89"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Nama Pemilik Rekening</label>
                                    <input
                                        type="text"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold"
                                        value={invoiceData.bankAccountName}
                                        onChange={(e) => setInvoiceData({ ...invoiceData, bankAccountName: e.target.value })}
                                        placeholder="Nama Lengkap"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Jatuh Tempo</label>
                                    <input
                                        required
                                        type="date"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold text-red-600"
                                        value={invoiceData.dueDate}
                                        onChange={(e) => setInvoiceData({ ...invoiceData, dueDate: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Status Pembayaran</label>
                                    <select
                                        className={`w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-bold ${invoiceData.paymentStatus === 'PAID' ? 'text-green-600' : 'text-amber-600'}`}
                                        value={invoiceData.paymentStatus}
                                        onChange={(e) => setInvoiceData({ ...invoiceData, paymentStatus: e.target.value })}
                                    >
                                        <option value="UNPAID">🔴 BELUM LUNAS</option>
                                        <option value="PAID">🟢 LUNAS</option>
                                    </select>
                                </div>
                                <div className="md:col-span-2">
                                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Catatan Tambahan</label>
                                    <input
                                        type="text"
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-medium"
                                        value={invoiceData.notes}
                                        onChange={(e) => setInvoiceData({ ...invoiceData, notes: e.target.value })}
                                        placeholder="Misal: Pembayaran harap menyertakan nomor invoice"
                                    />
                                </div>
                            </div>
                        )}

                        {formData.category === 'Edaran' && (
                            <div className="col-span-full space-y-6 bg-slate-50/50 p-6 rounded-2xl border border-slate-200">
                                <div>
                                    <label className="text-xs font-black text-amber-600 uppercase tracking-widest block mb-2">3. Struktur Surat Edaran</label>
                                    <div className="space-y-4">
                                        <div>
                                            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Yth. (Kepada)</label>
                                            <input
                                                className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold"
                                                placeholder="Contoh: Seluruh Staff Sarpras / Unit Kerja"
                                                value={formData.party2Name}
                                                onChange={(e) => setFormData({ ...formData, party2Name: e.target.value })}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Tempat</label>
                                            <input
                                                className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold"
                                                placeholder="Contoh: Di Padang / Tempat"
                                                value={formData.party2Address}
                                                onChange={(e) => setFormData({ ...formData, party2Address: e.target.value })}
                                            />
                                        </div>
                                        <div className="pt-4 border-t border-slate-100">
                                            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2 block">1. Latar Belakang</label>
                                            <textarea
                                                rows={4}
                                                className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none text-sm leading-relaxed"
                                                placeholder="Tuliskan alasan/latar belakang surat edaran ini..."
                                                value={edaranData.background}
                                                onChange={(e) => setEdaranData({ ...edaranData, background: e.target.value })}
                                            />
                                        </div>
                                        <div className="pt-4 border-t border-slate-100">
                                            <div className="flex items-center justify-between mb-2">
                                                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">2. Ketentuan / Isi Edaran</label>
                                                <button type="button" onClick={() => setEdaranData({ ...edaranData, points: [...edaranData.points, { text: '', subs: [''] }] })} className="text-[10px] font-black text-blue-600 uppercase flex items-center gap-1">
                                                    <Plus size={12} /> Tambah Poin
                                                </button>
                                            </div>
                                            <div className="space-y-4">
                                                {(edaranData.points || []).map((point, idx) => (
                                                    <div key={idx} className="bg-white rounded-xl border border-slate-100 p-3 space-y-2">
                                                        <div className="flex gap-2">
                                                            <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center text-[10px] font-bold text-blue-600 shrink-0">{idx + 1}</div>
                                                            <textarea
                                                                className="flex-1 px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm"
                                                                placeholder={`Ketentuan poin ${idx + 1}...`}
                                                                rows={2}
                                                                value={point.text}
                                                                onChange={(e) => {
                                                                    const newPoints = [...edaranData.points];
                                                                    newPoints[idx] = { ...newPoints[idx], text: e.target.value };
                                                                    setEdaranData({ ...edaranData, points: newPoints });
                                                                }}
                                                            />
                                                            {edaranData.points.length > 1 && (
                                                                <button type="button" onClick={() => setEdaranData({ ...edaranData, points: edaranData.points.filter((_, i) => i !== idx) })} className="p-2 text-red-500 hover:bg-red-50 rounded-lg shrink-0">
                                                                    <Trash2 size={16} />
                                                                </button>
                                                            )}
                                                        </div>
                                                        {/* Sub-points */}
                                                        <div className="ml-10 space-y-2">
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Sub-ketentuan</span>
                                                                <button type="button" onClick={() => {
                                                                    const newPoints = [...edaranData.points];
                                                                    newPoints[idx] = { ...newPoints[idx], subs: [...(newPoints[idx].subs || []), ''] };
                                                                    setEdaranData({ ...edaranData, points: newPoints });
                                                                }} className="text-[9px] font-bold text-blue-500 flex items-center gap-0.5">
                                                                    <Plus size={10} /> Sub
                                                                </button>
                                                            </div>
                                                            {(point.subs || []).map((sub, sIdx) => (
                                                                <div key={sIdx} className="flex gap-2">
                                                                    <div className="w-6 h-6 rounded bg-slate-50 flex items-center justify-center text-[9px] font-bold text-slate-400 shrink-0">{String.fromCharCode(97 + sIdx)}</div>
                                                                    <input
                                                                        className="flex-1 px-3 py-1.5 rounded-lg border border-slate-100 outline-none text-xs"
                                                                        placeholder={`Sub-poin ${String.fromCharCode(97 + sIdx)}...`}
                                                                        value={sub}
                                                                        onChange={(e) => {
                                                                            const newPoints = [...edaranData.points];
                                                                            const newSubs = [...(newPoints[idx].subs || [])];
                                                                            newSubs[sIdx] = e.target.value;
                                                                            newPoints[idx] = { ...newPoints[idx], subs: newSubs };
                                                                            setEdaranData({ ...edaranData, points: newPoints });
                                                                        }}
                                                                    />
                                                                    {(point.subs || []).length > 1 && (
                                                                        <button type="button" onClick={() => {
                                                                            const newPoints = [...edaranData.points];
                                                                            newPoints[idx] = { ...newPoints[idx], subs: newPoints[idx].subs.filter((_, i) => i !== sIdx) };
                                                                            setEdaranData({ ...edaranData, points: newPoints });
                                                                        }} className="p-1 text-red-400 hover:bg-red-50 rounded shrink-0">
                                                                            <Trash2 size={12} />
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* SPK Form Section */}
                        {!formData.isManual && (formData.category === 'SPK' || formData.category === 'Perjanjian Kerja') && (
                            <div className="col-span-full space-y-4 p-5 bg-indigo-50/50 border border-indigo-100 rounded-2xl animate-in zoom-in duration-200">
                                <div className="flex items-center gap-2 text-indigo-900 font-black text-sm">
                                    <FileSignature size={18} className="text-indigo-600" />
                                    <span>Rincian Surat Perintah Kerja (SPK) / Kontrak Vendor</span>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Nama Pelaksana / Vendor</label>
                                        <input
                                            required
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold bg-white"
                                            placeholder="Nama PIC Vendor / Kontraktor..."
                                            value={formData.party2Name}
                                            onChange={(e) => setFormData({ ...formData, party2Name: e.target.value })}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Nama Perusahaan / Toko</label>
                                        <input
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold bg-white"
                                            placeholder="CV / PT / Toko Rekanan..."
                                            value={formData.party2Org}
                                            onChange={(e) => setFormData({ ...formData, party2Org: e.target.value })}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Total Nilai Kontrak (Rp)</label>
                                        <input
                                            type="number"
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold bg-white"
                                            placeholder="Contoh: 15000000"
                                            value={spkData.contractValue}
                                            onChange={(e) => setSpkData({ ...spkData, contractValue: e.target.value })}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Jangka Waktu / Target Selesai</label>
                                        <input
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold bg-white"
                                            placeholder="Contoh: 14 (Empat Belas) Hari Kalender"
                                            value={spkData.deadline}
                                            onChange={(e) => setSpkData({ ...spkData, deadline: e.target.value })}
                                        />
                                    </div>
                                    <div className="col-span-full">
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Lingkup Pekerjaan & Ketentuan SPK</label>
                                        <textarea
                                            rows={4}
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none text-sm leading-relaxed bg-white"
                                            placeholder="Rincian item pekerjaan, spesifikasi, dan pasal kesepakatan..."
                                            value={spkData.body}
                                            onChange={(e) => setSpkData({ ...spkData, body: e.target.value })}
                                        />
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Berita Acara Kerusakan Form Section */}
                        {!formData.isManual && formData.category === 'Berita Acara Kerusakan' && (
                            <div className="col-span-full space-y-4 p-5 bg-rose-50/50 border border-rose-100 rounded-2xl animate-in zoom-in duration-200">
                                <div className="flex items-center gap-2 text-rose-900 font-black text-sm">
                                    <AlertTriangle size={18} className="text-rose-600" />
                                    <span>Rincian Berita Acara Kerusakan / Kehilangan Aset</span>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Nama Pelapor / Saksi</label>
                                        <input
                                            required
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold bg-white"
                                            placeholder="Nama staf / penanggung jawab..."
                                            value={formData.party2Name}
                                            onChange={(e) => setFormData({ ...formData, party2Name: e.target.value })}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Unit / Bagian Pelapor</label>
                                        <input
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold bg-white"
                                            placeholder="Contoh: Unit SD / Driver / IT..."
                                            value={formData.party2Org}
                                            onChange={(e) => setFormData({ ...formData, party2Org: e.target.value })}
                                        />
                                    </div>
                                    <div className="col-span-full">
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Deskripsi Kerusakan / Aset</label>
                                        <textarea
                                            rows={3}
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none text-sm leading-relaxed bg-white"
                                            placeholder="Nama barang/sarana, nomor plat/kode aset, tingkat kerusakan..."
                                            value={baKerusakanData.body}
                                            onChange={(e) => setBaKerusakanData({ ...baKerusakanData, body: e.target.value })}
                                        />
                                    </div>
                                    <div className="col-span-full">
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Kronologi Kejadian</label>
                                        <textarea
                                            rows={3}
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none text-sm leading-relaxed bg-white"
                                            placeholder="Kronologi waktu, penyebab, dan kejadian kerusakan..."
                                            value={baKerusakanData.chronology}
                                            onChange={(e) => setBaKerusakanData({ ...baKerusakanData, chronology: e.target.value })}
                                        />
                                    </div>
                                </div>
                            </div>
                        )}

                        {!formData.isManual && formData.category === 'Keputusan' && (
                            <div className="col-span-full space-y-6 bg-amber-50/30 p-6 rounded-2xl border border-amber-100">
                                <label className="text-xs font-black text-amber-700 uppercase tracking-widest block mb-2">3. Struktur Surat Keputusan</label>

                                {/* Menimbang */}
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Menimbang (Alasan)</label>
                                        <button type="button" onClick={() => setKeputusanData({ ...keputusanData, menimbang: [...keputusanData.menimbang, ''] })} className="text-[10px] font-black text-blue-600 flex items-center gap-1 uppercase">
                                            <Plus size={12} /> Tambah
                                        </button>
                                    </div>
                                    {(keputusanData.menimbang || []).map((item, idx) => (
                                        <div key={idx} className="flex gap-2">
                                            <div className="w-8 h-8 rounded bg-white border border-amber-100 flex items-center justify-center text-[10px] font-bold text-amber-600 shrink-0">{String.fromCharCode(97 + idx)}</div>
                                            <textarea
                                                className="flex-1 px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm"
                                                placeholder="Bahwa dalam rangka..."
                                                rows={2}
                                                value={item}
                                                onChange={(e) => {
                                                    const newList = [...keputusanData.menimbang];
                                                    newList[idx] = e.target.value;
                                                    setKeputusanData({ ...keputusanData, menimbang: newList });
                                                }}
                                            />
                                            {keputusanData.menimbang.length > 1 && (
                                                <button type="button" onClick={() => setKeputusanData({ ...keputusanData, menimbang: keputusanData.menimbang.filter((_, i) => i !== idx) })} className="p-2 text-red-500 hover:bg-red-50 rounded-lg shrink-0">
                                                    <Trash2 size={16} />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>

                                {/* Mengingat */}
                                <div className="space-y-3 pt-4 border-t border-amber-100/50">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Mengingat (Dasar Hukum)</label>
                                        <button type="button" onClick={() => setKeputusanData({ ...keputusanData, mengingat: [...keputusanData.mengingat, ''] })} className="text-[10px] font-black text-blue-600 flex items-center gap-1 uppercase">
                                            <Plus size={12} /> Tambah
                                        </button>
                                    </div>
                                    {(keputusanData.mengingat || []).map((item, idx) => (
                                        <div key={idx} className="flex gap-2">
                                            <div className="w-8 h-8 rounded bg-white border border-amber-100 flex items-center justify-center text-[10px] font-bold text-amber-600 shrink-0">{idx + 1}</div>
                                            <textarea
                                                className="flex-1 px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm"
                                                placeholder="Anggaran Dasar Yayasan..."
                                                rows={2}
                                                value={item}
                                                onChange={(e) => {
                                                    const newList = [...keputusanData.mengingat];
                                                    newList[idx] = e.target.value;
                                                    setKeputusanData({ ...keputusanData, mengingat: newList });
                                                }}
                                            />
                                            {keputusanData.mengingat.length > 1 && (
                                                <button type="button" onClick={() => setKeputusanData({ ...keputusanData, mengingat: keputusanData.mengingat.filter((_, i) => i !== idx) })} className="p-2 text-red-500 hover:bg-red-50 rounded-lg shrink-0">
                                                    <Trash2 size={16} />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>

                                {/* Menetapkan */}
                                <div className="space-y-3 pt-4 border-t border-amber-100/50">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Menetapkan (Diktum)</label>
                                        <button type="button" onClick={() => {
                                            const dictums = ["PERTAMA", "KEDUA", "KETIGA", "KEEMPAT", "KELIMA", "KEENAM", "KETUJUH", "KEDELAPAN", "KESEMBILAN", "KESEPULUH"];
                                            const nextLabel = dictums[keputusanData.menetapkan.length] || `POIN ${keputusanData.menetapkan.length + 1}`;
                                            setKeputusanData({ ...keputusanData, menetapkan: [...keputusanData.menetapkan, { label: nextLabel, text: '', subs: [] }] });
                                        }} className="text-[10px] font-black text-blue-600 flex items-center gap-1 uppercase">
                                            <Plus size={12} /> Tambah Diktum
                                        </button>
                                    </div>
                                    {(keputusanData.menetapkan || []).map((item, idx) => (
                                        <div key={idx} className="bg-white/50 rounded-xl p-3 border border-amber-50 space-y-2">
                                            <div className="flex items-center justify-between">
                                                <input
                                                    className="bg-transparent border-none outline-none text-[10px] font-black text-amber-600 uppercase tracking-widest w-24"
                                                    value={item.label}
                                                    onChange={(e) => {
                                                        const newList = [...keputusanData.menetapkan];
                                                        newList[idx].label = e.target.value;
                                                        setKeputusanData({ ...keputusanData, menetapkan: newList });
                                                    }}
                                                />
                                                {keputusanData.menetapkan.length > 1 && (
                                                    <button type="button" onClick={() => setKeputusanData({ ...keputusanData, menetapkan: keputusanData.menetapkan.filter((_, i) => i !== idx) })} className="text-red-400 hover:text-red-600">
                                                        <Trash2 size={14} />
                                                    </button>
                                                )}
                                            </div>
                                            <textarea
                                                className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm"
                                                placeholder="Isi penetapan..."
                                                rows={3}
                                                value={item.text}
                                                onChange={(e) => {
                                                    const newList = [...keputusanData.menetapkan];
                                                    newList[idx].text = e.target.value;
                                                    setKeputusanData({ ...keputusanData, menetapkan: newList });
                                                }}
                                            />
                                            {/* Sub-dictums */}
                                            <div className="ml-6 space-y-2 pt-2 border-t border-slate-100">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Sub-Diktum</span>
                                                    <button type="button" onClick={() => {
                                                        const newList = [...keputusanData.menetapkan];
                                                        newList[idx].subs = [...(newList[idx].subs || []), ''];
                                                        setKeputusanData({ ...keputusanData, menetapkan: newList });
                                                    }} className="text-[9px] font-bold text-blue-500 flex items-center gap-0.5">
                                                        <Plus size={10} /> Sub
                                                    </button>
                                                </div>
                                                {(item.subs || []).map((sub, sIdx) => (
                                                    <div key={sIdx} className="flex gap-2">
                                                        <div className="w-6 h-6 rounded bg-slate-50 flex items-center justify-center text-[9px] font-bold text-slate-400 shrink-0">{String.fromCharCode(97 + sIdx)}</div>
                                                        <input
                                                            className="flex-1 px-3 py-1.5 rounded-lg border border-slate-100 outline-none text-xs"
                                                            placeholder={`Sub-diktum ${String.fromCharCode(97 + sIdx)}...`}
                                                            value={sub}
                                                            onChange={(e) => {
                                                                const newList = [...keputusanData.menetapkan];
                                                                const newSubs = [...(newList[idx].subs || [])];
                                                                newSubs[sIdx] = e.target.value;
                                                                newList[idx].subs = newSubs;
                                                                setKeputusanData({ ...keputusanData, menetapkan: newList });
                                                            }}
                                                        />
                                                        <button type="button" onClick={() => {
                                                            const newList = [...keputusanData.menetapkan];
                                                            newList[idx].subs = newList[idx].subs.filter((_, i) => i !== sIdx);
                                                            setKeputusanData({ ...keputusanData, menetapkan: newList });
                                                        }} className="p-1 text-red-400 hover:bg-red-50 rounded shrink-0">
                                                            <Trash2 size={12} />
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                {/* Tembusan */}
                                <div className="space-y-3 pt-4 border-t border-amber-100/50">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Tembusan</label>
                                        <button type="button" onClick={() => setKeputusanData({ ...keputusanData, tembusan: [...keputusanData.tembusan, ''] })} className="text-[10px] font-black text-blue-600 flex items-center gap-1 uppercase">
                                            <Plus size={12} /> Tambah
                                        </button>
                                    </div>
                                    {(keputusanData.tembusan || []).map((item, idx) => (
                                        <div key={idx} className="flex gap-2">
                                            <input
                                                className="flex-1 px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm"
                                                placeholder="Contoh: Ketua Yayasan..."
                                                value={item}
                                                onChange={(e) => {
                                                    const newList = [...keputusanData.tembusan];
                                                    newList[idx] = e.target.value;
                                                    setKeputusanData({ ...keputusanData, tembusan: newList });
                                                }}
                                            />
                                            {keputusanData.tembusan.length > 1 && (
                                                <button type="button" onClick={() => setKeputusanData({ ...keputusanData, tembusan: keputusanData.tembusan.filter((_, i) => i !== idx) })} className="p-2 text-red-500 hover:bg-red-50 rounded-lg shrink-0">
                                                    <Trash2 size={16} />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {!formData.isManual && formData.category === 'Pemberitahuan' && (
                            <div className="col-span-full space-y-6 bg-green-50/30 p-6 rounded-2xl border border-green-100">
                                <label className="text-xs font-black text-green-700 uppercase tracking-widest block mb-2">3. Isi Surat Pemberitahuan</label>

                                {/* Kepada */}
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Yth. (Kepada)</label>
                                        <input
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold"
                                            placeholder="Contoh: Seluruh Staff Yayasan"
                                            value={formData.party2Name}
                                            onChange={(e) => setFormData({ ...formData, party2Name: e.target.value })}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Tempat</label>
                                        <input
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold"
                                            placeholder="di Tempat"
                                            value={formData.party2Address}
                                            onChange={(e) => setFormData({ ...formData, party2Address: e.target.value })}
                                        />
                                    </div>
                                </div>

                                <div className="pt-4 border-t border-green-100/50">
                                    <PointListEditor
                                        value={pemberitahuanData}
                                        onChange={(val) => {
                                            if (typeof val === 'object' && val !== null) {
                                                setPemberitahuanData(prev => ({
                                                    ...prev,
                                                    pembukaan: val.pembukaan,
                                                    points: val.points,
                                                    penutup: val.penutup
                                                }));
                                            } else if (typeof val === 'string') {
                                                setPemberitahuanData(prev => ({
                                                    ...prev,
                                                    pembukaan: val,
                                                    points: []
                                                }));
                                            }
                                        }}
                                        label="Struktur Surat Pemberitahuan"
                                    />
                                </div>
                            </div>
                        )}

                        {formData.category === 'Tugas' && (
                            <div className="col-span-full space-y-6 bg-slate-50/50 p-6 rounded-2xl border border-slate-200">
                                {/* 1. Dasar Penugasan */}
                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <label className="text-xs font-black text-blue-600 uppercase tracking-widest block">Dasar Penugasan</label>
                                        <button type="button" onClick={() => setTaskData({ ...taskData, basisList: [...taskData.basisList, ''] })} className="text-[10px] font-black text-blue-600 uppercase flex items-center gap-1">
                                            <Plus size={12} /> Tambah Dasar
                                        </button>
                                    </div>
                                    <div className="space-y-2">
                                        {(taskData.basisList || []).map((item, idx) => (
                                            <div key={idx} className="flex gap-2">
                                                <input
                                                    className="flex-1 px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm"
                                                    placeholder={`Dasar hukum/surat ${idx + 1}...`}
                                                    value={item}
                                                    onChange={(e) => {
                                                        const newList = [...taskData.basisList];
                                                        newList[idx] = e.target.value;
                                                        setTaskData({ ...taskData, basisList: newList });
                                                    }}
                                                />
                                                {taskData.basisList.length > 1 && (
                                                    <button type="button" onClick={() => setTaskData({ ...taskData, basisList: taskData.basisList.filter((_, i) => i !== idx) })} className="p-2 text-red-500 hover:bg-red-50 rounded-lg">
                                                        <Trash2 size={16} />
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* 2. Menugaskan Kepada (Tabel) */}
                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <label className="text-xs font-black text-blue-600 uppercase tracking-widest block">Menugaskan Kepada</label>
                                        <button type="button" onClick={() => setTaskData({ ...taskData, personnelList: [...taskData.personnelList, { name: '', position: '', nip: '' }] })} className="text-[10px] font-black text-blue-600 uppercase flex items-center gap-1">
                                            <Plus size={12} /> Tambah Pegawai
                                        </button>
                                    </div>
                                    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                                        <table className="w-full text-left text-sm">
                                            <thead className="bg-slate-50 text-[10px] font-black text-slate-500 uppercase">
                                                <tr>
                                                    <th className="px-4 py-2 border-b">Nama Pegawai</th>
                                                    <th className="px-4 py-2 border-b">Jabatan</th>
                                                    <th className="px-4 py-2 border-b w-32">NIY</th>
                                                    <th className="px-4 py-2 border-b w-12 text-center"></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {(taskData.personnelList || []).map((p, idx) => (
                                                    <tr key={idx}>
                                                        <td className="px-2 py-1 border-b">
                                                            <div className="relative group">
                                                                <input
                                                                    required
                                                                    className="w-full px-2 py-1.5 border-none outline-none focus:bg-blue-50 rounded"
                                                                    placeholder="Nama atau pilih staff..."
                                                                    list={`staff-list-${idx}`}
                                                                    value={p.name}
                                                                    onChange={(e) => {
                                                                        const val = e.target.value;
                                                                        const found = staffList.find(s => s.name === val);
                                                                        const nl = [...taskData.personnelList];
                                                                        nl[idx].name = val;
                                                                        if (found) {
                                                                            nl[idx].position = found.position;
                                                                            nl[idx].nip = found.username; // NIY
                                                                        }
                                                                        setTaskData({ ...taskData, personnelList: nl });
                                                                    }}
                                                                />
                                                                <datalist id={`staff-list-${idx}`}>
                                                                    {staffList.map(s => (
                                                                        <option key={s.id} value={s.name}>{s.position}</option>
                                                                    ))}
                                                                </datalist>
                                                            </div>
                                                        </td>
                                                        <td className="px-2 py-1 border-b">
                                                            <input className="w-full px-2 py-1.5 border-none outline-none focus:bg-blue-50 rounded text-slate-500" placeholder="Jabatan..." value={p.position} onChange={(e) => { const nl = [...taskData.personnelList]; nl[idx].position = e.target.value; setTaskData({ ...taskData, personnelList: nl }); }} />
                                                        </td>
                                                        <td className="px-2 py-1 border-b">
                                                            <input className="w-full px-2 py-1.5 border-none outline-none focus:bg-blue-50 rounded text-slate-500" placeholder="NIY..." value={p.nip} onChange={(e) => { const nl = [...taskData.personnelList]; nl[idx].nip = e.target.value; setTaskData({ ...taskData, personnelList: nl }); }} />
                                                        </td>
                                                        <td className="px-2 py-1 border-b text-center">
                                                            {taskData.personnelList.length > 1 && (
                                                                <button type="button" onClick={() => setTaskData({ ...taskData, personnelList: taskData.personnelList.filter((_, i) => i !== idx) })} className="text-red-400 hover:text-red-600"><X size={14} /></button>
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                {/* 3. Untuk (Maksud & Tujuan) */}
                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <label className="text-xs font-black text-blue-600 uppercase tracking-widest block">Untuk (Maksud & Tujuan)</label>
                                        <button type="button" onClick={() => setTaskData({ ...taskData, purposeList: [...taskData.purposeList, ''] })} className="text-[10px] font-black text-blue-600 uppercase flex items-center gap-1">
                                            <Plus size={12} /> Tambah Poin
                                        </button>
                                    </div>
                                    <div className="space-y-2">
                                        {taskData.purposeList.map((item, idx) => (
                                            <div key={idx} className="flex gap-2">
                                                <textarea
                                                    className="flex-1 px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm"
                                                    placeholder={`Tujuan ke-${idx + 1}...`}
                                                    rows={1}
                                                    value={item}
                                                    onChange={(e) => {
                                                        const newList = [...taskData.purposeList];
                                                        newList[idx] = e.target.value;
                                                        setTaskData({ ...taskData, purposeList: newList });
                                                    }}
                                                />
                                                {taskData.purposeList.length > 1 && (
                                                    <button type="button" onClick={() => setTaskData({ ...taskData, purposeList: taskData.purposeList.filter((_, i) => i !== idx) })} className="p-2 text-red-500 hover:bg-red-50 rounded-lg">
                                                        <Trash2 size={16} />
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* 4. Waktu & Tempat */}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    <div>
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 block">Tgl. Mulai</label>
                                        <input type="date" className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm" value={taskData.dateStart} onChange={(e) => setTaskData({ ...taskData, dateStart: e.target.value })} />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 block">Tgl. Selesai</label>
                                        <input type="date" className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm" value={taskData.dateEnd} onChange={(e) => setTaskData({ ...taskData, dateEnd: e.target.value })} />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 block">Keterangan Waktu</label>
                                        <input type="text" className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm" placeholder="Contoh: 08.00 s.d Selesai" value={taskData.timeRange} onChange={(e) => setTaskData({ ...taskData, timeRange: e.target.value })} />
                                    </div>
                                    <div className="md:col-span-3">
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 block">Tempat / Lokasi</label>
                                        <input type="text" className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm" placeholder="Lokasi penugasan..." value={taskData.location} onChange={(e) => setTaskData({ ...taskData, location: e.target.value })} />
                                    </div>
                                </div>

                                {/* 5. Tembusan */}
                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <label className="text-xs font-black text-slate-500 uppercase tracking-widest block">Tembusan (Opsional)</label>
                                        <button type="button" onClick={() => setTaskData({ ...taskData, carbonCopy: [...taskData.carbonCopy, ''] })} className="text-[10px] font-black text-slate-500 uppercase flex items-center gap-1">
                                            <Plus size={12} /> Tambah Tembusan
                                        </button>
                                    </div>
                                    <div className="space-y-2">
                                        {taskData.carbonCopy.map((item, idx) => (
                                            <div key={idx} className="flex gap-2">
                                                <input
                                                    className="flex-1 px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm"
                                                    placeholder="Contoh: Arsip..."
                                                    value={item}
                                                    onChange={(e) => {
                                                        const newList = [...taskData.carbonCopy];
                                                        newList[idx] = e.target.value;
                                                        setTaskData({ ...taskData, carbonCopy: newList });
                                                    }}
                                                />
                                                {taskData.carbonCopy.length > 1 && (
                                                    <button type="button" onClick={() => setTaskData({ ...taskData, carbonCopy: taskData.carbonCopy.filter((_, i) => i !== idx) })} className="p-2 text-red-500 hover:bg-red-50 rounded-lg">
                                                        <Trash2 size={16} />
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}

                        {formData.type === 'SURAT_MASUK' && (
                            <div className="col-span-full">
                                <label className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 block">Upload File Surat Masuk (PDF/Gambar)</label>
                                <input
                                    type="file"
                                    multiple
                                    accept=".pdf,.jpg,.jpeg,.png"
                                    onChange={(e) => setFiles(Array.from(e.target.files))}
                                    className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-bold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                                    required={!doc?.fileUrl}
                                />
                                <div className="mt-3 flex flex-wrap gap-4">
                                    {files.filter(f => f.type.startsWith('image/')).map((f, idx) => (
                                        <div key={idx} className="relative inline-block rounded-xl overflow-hidden border border-slate-200">
                                            <img src={URL.createObjectURL(f)} alt="Preview" className="h-40 object-contain bg-slate-50 rounded-xl" />
                                        </div>
                                    ))}
                                    {files.length === 0 && formData.fileUrl && formData.fileUrl.split(',').filter(u => u.trim() !== '' && u.match(/\.(jpeg|jpg|gif|png|webp)$/i)).map((u, idx) => (
                                        <div key={`existing-${idx}`} className="relative inline-block rounded-xl overflow-hidden border border-slate-200">
                                            <img src={u} alt="Preview" className="h-40 object-contain bg-slate-50 rounded-xl" />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {formData.type !== 'SURAT_MASUK' && !['Berita Acara', 'Serah Terima Barang', 'BAST', 'Pesanan', 'Tugas', 'Edaran', 'Keputusan', 'Pemberitahuan', 'Umum', 'Berita Acara Kunjungan', 'Lainnya'].includes(formData.category) && !['BAST', 'MOU'].includes(formData.type) && (
                            <PointListEditor
                                value={formData.content}
                                onChange={(val) => setFormData({ ...formData, content: typeof val === 'object' ? JSON.stringify(val) : val })}
                                label={`Isi Naskah Dokumen (${formData.category || 'Surat Keluar'})`}
                            />
                        )}

                        {formData.category === 'Lainnya' && (
                            <div className="col-span-full animate-in zoom-in duration-300 space-y-6">
                                <div className="bg-violet-50/50 p-6 rounded-2xl border border-violet-100">
                                    <label className="text-xs font-black text-violet-600 uppercase tracking-widest mb-3 flex items-center gap-2">
                                        <div className="w-1.5 h-1.5 rounded-full bg-violet-600"></div>
                                        3. Nomor Surat & Instruksi
                                    </label>
                                    <div className="bg-white p-4 rounded-xl border border-violet-200 mb-4">
                                        <p className="text-sm font-bold text-slate-700 mb-1">Nomor Surat Anda:</p>
                                        {formData.number ? (
                                            <div className="text-lg font-black text-violet-700 tracking-wider font-mono bg-violet-50 p-3 rounded-lg inline-block border border-violet-100">
                                                {formData.number}
                                            </div>
                                        ) : (
                                            <div className="text-sm font-medium text-amber-600 bg-amber-50 p-3 rounded-lg inline-block border border-amber-100">
                                                (Nomor akan muncul setelah Anda menekan tombol "Simpan Draft" di bawah)
                                            </div>
                                        )}
                                    </div>
                                    <div className="space-y-2 text-sm font-medium text-slate-600">
                                        <p className="font-bold text-violet-700">Langkah-langkah:</p>
                                        <ol className="list-decimal pl-5 space-y-1">
                                            <li>Simpan dokumen ini sebagai <span className="font-bold">Draft</span> untuk mendapatkan Nomor Surat.</li>
                                            <li>Ketik dokumen final Anda di Microsoft Word, dan masukkan Nomor Surat di atas ke dalam dokumen Anda.</li>
                                            <li>Ajukan dokumen ini ke Kabid. Setelah disetujui, Anda dapat <span className="font-bold">Mengunduh QR Code TTE</span>.</li>
                                            <li>Tempelkan gambar QR Code TTE tersebut ke dalam file Word Anda.</li>
                                            <li>Simpan file Word Anda sebagai PDF, lalu <span className="font-bold">Unggah PDF Final</span> tersebut ke sistem ini melalui form upload di bawah ini.</li>
                                        </ol>
                                    </div>
                                </div>
                            </div>
                        )}

                        {formData.category === 'Berita Acara Kunjungan' && (
                            <div className="col-span-full animate-in zoom-in duration-300 space-y-6">
                                <label className="text-xs font-black text-blue-600 uppercase tracking-widest mb-3 flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-blue-600"></div>
                                    3. Rincian Kunjungan
                                </label>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Tanggal Kunjungan</label>
                                        <input
                                            type="date"
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold"
                                            value={kunjunganData.date}
                                            onChange={(e) => setKunjunganData({ ...kunjunganData, date: e.target.value })}
                                            required
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Tujuan Kunjungan</label>
                                        <input
                                            type="text"
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold"
                                            placeholder="Contoh: Survei Lokasi Pembangunan"
                                            value={kunjunganData.purpose}
                                            onChange={(e) => setKunjunganData({ ...kunjunganData, purpose: e.target.value })}
                                            required
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Nama Tempat/Instansi</label>
                                        <input
                                            type="text"
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold"
                                            placeholder="Contoh: Proyek Gedung A"
                                            value={kunjunganData.locationName}
                                            onChange={(e) => setKunjunganData({ ...kunjunganData, locationName: e.target.value })}
                                            required
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 block">Alamat Lengkap Lokasi</label>
                                        <input
                                            type="text"
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold"
                                            placeholder="Contoh: Jl. Sudirman No. 12"
                                            value={kunjunganData.locationAddress}
                                            onChange={(e) => setKunjunganData({ ...kunjunganData, locationAddress: e.target.value })}
                                            required
                                        />
                                    </div>
                                </div>
                                <div className="space-y-6">
                                    <div className="bg-slate-50 p-6 rounded-2xl border border-slate-200">
                                        <div className="flex items-center justify-between mb-4">
                                            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">II. Uraian Kegiatan (Poin-poin)</label>
                                            <button
                                                type="button"
                                                onClick={() => setKunjunganData({ ...kunjunganData, activities: [...kunjunganData.activities, ''] })}
                                                className="text-[10px] font-bold text-blue-600 flex items-center gap-1 hover:underline"
                                            >
                                                <Plus size={14} /> Tambah Poin
                                            </button>
                                        </div>
                                        <div className="space-y-3">
                                            {kunjunganData.activities.map((act, idx) => (
                                                <div key={idx} className="flex gap-3">
                                                    <div className="w-8 h-10 flex items-center justify-center bg-white border border-slate-200 rounded-xl text-xs font-black text-slate-400 shrink-0">{idx + 1}</div>
                                                    <textarea
                                                        rows={2}
                                                        className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-medium leading-relaxed focus:border-blue-400 transition-all"
                                                        placeholder={`Tuliskan kegiatan ke-${idx + 1}...`}
                                                        value={act}
                                                        onChange={(e) => {
                                                            const newAct = [...kunjunganData.activities];
                                                            newAct[idx] = e.target.value;
                                                            setKunjunganData({ ...kunjunganData, activities: newAct });
                                                        }}
                                                        required
                                                    />
                                                    <button
                                                        type="button"
                                                        disabled={kunjunganData.activities.length === 1}
                                                        onClick={() => {
                                                            const newAct = kunjunganData.activities.filter((_, i) => i !== idx);
                                                            setKunjunganData({ ...kunjunganData, activities: newAct });
                                                        }}
                                                        className="p-2 text-red-400 hover:bg-red-50 rounded-xl h-10 flex items-center justify-center shrink-0 disabled:opacity-0"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="bg-slate-50 p-6 rounded-2xl border border-slate-200">
                                        <div className="flex items-center justify-between mb-4">
                                            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">III. Hasil & Catatan Kunjungan (Kategori & Poin)</label>
                                            <button
                                                type="button"
                                                onClick={() => setKunjunganData({ ...kunjunganData, results: [...kunjunganData.results, { title: '', items: [''] }] })}
                                                className="text-[10px] font-bold text-blue-600 flex items-center gap-1 hover:underline"
                                            >
                                                <Plus size={14} /> Tambah Judul Item
                                            </button>
                                        </div>
                                        <div className="space-y-6">
                                            {kunjunganData.results.map((res, resIdx) => (
                                                <div key={resIdx} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
                                                    <div className="flex gap-4">
                                                        <div className="flex-1">
                                                            <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1 block">Judul Item / Kategori Hasil</label>
                                                            <input
                                                                type="text"
                                                                className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-bold bg-slate-50/50"
                                                                placeholder="Misal: Kondisi Bangunan, Kelengkapan Dokumen..."
                                                                value={res.title}
                                                                onChange={(e) => {
                                                                    const newRes = [...kunjunganData.results];
                                                                    newRes[resIdx].title = e.target.value;
                                                                    setKunjunganData({ ...kunjunganData, results: newRes });
                                                                }}
                                                                required
                                                            />
                                                        </div>
                                                        <button
                                                            type="button"
                                                            disabled={kunjunganData.results.length === 1}
                                                            onClick={() => {
                                                                const newRes = kunjunganData.results.filter((_, i) => i !== resIdx);
                                                                setKunjunganData({ ...kunjunganData, results: newRes });
                                                            }}
                                                            className="mt-5 p-2 text-red-400 hover:bg-red-50 rounded-xl h-10 disabled:opacity-0"
                                                        >
                                                            <Trash2 size={18} />
                                                        </button>
                                                    </div>

                                                    <div className="pl-6 border-l-2 border-slate-100 space-y-3">
                                                        <div className="flex items-center justify-between mb-2">
                                                            <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Sub Item / Catatan Detil</label>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    const newRes = [...kunjunganData.results];
                                                                    newRes[resIdx].items.push('');
                                                                    setKunjunganData({ ...kunjunganData, results: newRes });
                                                                }}
                                                                className="text-[9px] font-bold text-emerald-600 flex items-center gap-1 hover:underline"
                                                            >
                                                                <Plus size={12} /> Tambah Sub Item
                                                            </button>
                                                        </div>
                                                        {res.items.map((item, itemIdx) => (
                                                            <div key={itemIdx} className="flex gap-2">
                                                                <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 mt-4 shrink-0"></div>
                                                                <textarea
                                                                    rows={1}
                                                                    className="w-full px-3 py-2 rounded-lg border border-slate-100 outline-none text-sm font-medium focus:border-emerald-300 transition-all bg-slate-50/30"
                                                                    placeholder="Tuliskan catatan detail..."
                                                                    value={item}
                                                                    onChange={(e) => {
                                                                        const newRes = [...kunjunganData.results];
                                                                        newRes[resIdx].items[itemIdx] = e.target.value;
                                                                        setKunjunganData({ ...kunjunganData, results: newRes });
                                                                    }}
                                                                    required
                                                                />
                                                                <button
                                                                    type="button"
                                                                    disabled={res.items.length === 1}
                                                                    onClick={() => {
                                                                        const newRes = [...kunjunganData.results];
                                                                        newRes[resIdx].items = newRes[resIdx].items.filter((_, i) => i !== itemIdx);
                                                                        setKunjunganData({ ...kunjunganData, results: newRes });
                                                                    }}
                                                                    className="p-1.5 text-red-300 hover:text-red-500 disabled:opacity-0"
                                                                >
                                                                    <Trash2 size={14} />
                                                                </button>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {!formData.isManual && formData.category === 'Umum' && (
                            <div className="col-span-full animate-in zoom-in duration-300">
                                <label className="text-xs font-black text-blue-600 uppercase tracking-widest mb-3 flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-blue-600"></div>
                                    3. Isi Inti Surat
                                </label>
                                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 mb-4 opacity-60">
                                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Pembukaan (Otomatis):</div>
                                    <p className="text-[11px] font-medium text-slate-600 leading-relaxed italic">
                                        "Segala puji bagi Allah Subhaanahu wa ta'aala yang senantiasa melimpahkan nikmat dan hidayah-Nya kepada kita semua. Shalawat dan salam atas Nabi Muhammad Shalallaahu 'alaihi wa sallam. Kami mendo'akan semoga Bapak/Ibu selalu berada dalam lindungan Allah Subhaanahu wa ta'aala, Amin."
                                    </p>
                                </div>
                                <PointListEditor
                                    value={umumData.body}
                                    onChange={(val) => setUmumData({ ...umumData, body: typeof val === 'object' ? JSON.stringify(val) : val })}
                                    label="Isi Inti Surat & Butir Poin"
                                />
                                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 mt-4 opacity-60">
                                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Penutup (Otomatis):</div>
                                    <p className="text-[11px] font-medium text-slate-600 leading-relaxed italic">
                                        "Demikianlah surat ini kami sampaikan, atas perhatian dan kerjasamanya kami ucapkan terima kasih. Jazakumullahu khairan."
                                    </p>
                                </div>
                            </div>
                        )}

                        {formData.type !== 'SURAT_MASUK' && (
                            <div className="col-span-full p-6 bg-slate-50/50 rounded-2xl border border-dashed border-slate-300">
                                <label className="text-xs font-black text-slate-500 uppercase tracking-widest block mb-4">
                                    {formData.category === 'Lainnya' ? '4. Upload File Final (Wajib untuk Lainnya, PDF)' : '4. Lampiran Dokumen (Opsional)'}
                                </label>
                                <div className="space-y-4">
                                    <div>
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">Teks Lampiran (Jika ada rincian tambahan)</label>
                                        <textarea
                                            rows={3}
                                            className="w-full px-4 py-2 rounded-xl border border-slate-200 outline-none text-sm font-medium"
                                            placeholder="Misal: Rincian jadwal kegiatan, Daftar peserta tambahan, dll..."
                                            value={lampiranText}
                                            onChange={(e) => setLampiranText(e.target.value)}
                                        />
                                    </div>
                                    <div className="flex items-center gap-4">
                                        <div className="flex-1">
                                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">Foto / Dokumen Pendukung (Format: JPG, PNG, PDF)</label>
                                            <div className="relative group">
                                                <input
                                                    type="file"
                                                    multiple
                                                    id="lampiran-file"
                                                    className="hidden"
                                                    accept="image/*,.pdf"
                                                    onChange={(e) => setFiles(Array.from(e.target.files))}
                                                />
                                                <label
                                                    htmlFor="lampiran-file"
                                                    className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-dashed border-slate-200 cursor-pointer hover:border-blue-400 hover:bg-blue-50 transition-all"
                                                >
                                                    <div className="p-2 bg-slate-100 rounded-lg group-hover:bg-blue-100 group-hover:text-blue-600">
                                                        <Paperclip size={18} />
                                                    </div>
                                                    <span className="text-sm font-bold text-slate-600 truncate max-w-[200px] sm:max-w-full">
                                                        {files.length > 0 ? `${files.length} file dipilih` : (formData.fileUrl ? 'File sudah ada (klik untuk ganti)' : 'Pilih file lampiran...')}
                                                    </span>
                                                </label>
                                            </div>
                                            <div className="mt-3 flex flex-wrap gap-4">
                                                {files.filter(f => f.type.startsWith('image/')).map((f, idx) => (
                                                    <div key={idx} className="relative inline-block rounded-xl overflow-hidden border border-slate-200">
                                                        <img src={URL.createObjectURL(f)} alt="Preview Lampiran" className="h-40 object-contain bg-slate-50 rounded-xl" />
                                                    </div>
                                                ))}
                                                {files.length === 0 && formData.fileUrl && formData.fileUrl.split(',').filter(u => u.trim() !== '' && u.match(/\.(jpeg|jpg|gif|png|webp)$/i)).map((u, idx) => (
                                                    <div key={`existing-${idx}`} className="relative inline-block rounded-xl overflow-hidden border border-slate-200">
                                                        <img src={u} alt="Preview Lampiran" className="h-40 object-contain bg-slate-50 rounded-xl" />
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                        {(files.length > 0 || formData.fileUrl) && (
                                            <button
                                                type="button"
                                                onClick={() => { setFiles([]); setFormData({ ...formData, fileUrl: '' }); }}
                                                className="mt-5 p-3 text-red-500 hover:bg-red-50 rounded-xl transition-all"
                                                title="Hapus Lampiran"
                                            >
                                                <Trash2 size={20} />
                                            </button>
                                        )}
                                    </div>
                                    {(files.length > 0 || formData.fileUrl) && (
                                        <p className="text-[10px] font-medium text-slate-400 italic">
                                            * Lampiran foto/dokumen akan ditampilkan pada halaman terpisah di akhir surat.
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}

                        {(['BAST', 'MOU'].includes(formData.type) || (formData.type === 'SURAT_KELUAR' && ['Berita Acara', 'Serah Terima Barang', 'BAST'].includes(formData.category))) && (
                            <div className="col-span-full space-y-6 pt-4 border-t border-slate-100">
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    <div className="md:col-span-3 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 block">Lokasi / Tempat Serah Terima (Bertempat di)</label>
                                        <input
                                            placeholder="Contoh: Komplek Islamic Center, Surau Gadang..."
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none focus:border-blue-400 transition-all text-sm font-medium"
                                            value={formData.location || ''}
                                            onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                                        />
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="space-y-4">
                                        <div className="text-xs font-black text-blue-600 uppercase tracking-widest">Pihak Pertama (Internal)</div>
                                        <input
                                            placeholder="Nama Pihak 1"
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                            value={formData.party1Name}
                                            onChange={(e) => setFormData({ ...formData, party1Name: e.target.value })}
                                        />
                                        <input
                                            placeholder="Jabatan Pihak 1"
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                            value={formData.party1Title}
                                            onChange={(e) => setFormData({ ...formData, party1Title: e.target.value })}
                                        />
                                        <input
                                            placeholder="Nama Perusahaan/Institusi Pihak 1"
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                            value={formData.party1Org || ''}
                                            onChange={(e) => setFormData({ ...formData, party1Org: e.target.value })}
                                        />
                                        <textarea
                                            placeholder="Alamat Pihak 1"
                                            rows={2}
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                            value={formData.party1Address || ''}
                                            onChange={(e) => setFormData({ ...formData, party1Address: e.target.value })}
                                        />
                                    </div>
                                    <div className="space-y-4">
                                        <div className="text-xs font-black text-emerald-600 uppercase tracking-widest">Pihak Kedua (Eksternal)</div>
                                        <input
                                            placeholder="Nama Pihak 2"
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                            value={formData.party2Name}
                                            onChange={(e) => setFormData({ ...formData, party2Name: e.target.value })}
                                        />
                                        <input
                                            placeholder="Jabatan Pihak 2"
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                            value={formData.party2Title}
                                            onChange={(e) => setFormData({ ...formData, party2Title: e.target.value })}
                                        />
                                        <input
                                            placeholder="Nama Perusahaan/Institusi Pihak 2"
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                            value={formData.party2Org || ''}
                                            onChange={(e) => setFormData({ ...formData, party2Org: e.target.value })}
                                        />
                                        <textarea
                                            placeholder="Alamat Pihak 2"
                                            rows={2}
                                            className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none"
                                            value={formData.party2Address || ''}
                                            onChange={(e) => setFormData({ ...formData, party2Address: e.target.value })}
                                        />
                                    </div>
                                </div>
                            </div>
                        )}
                        </div>

                        {/* Live Preview Panel Column */}
                        {showLivePreview && (
                            <div className="hidden lg:block lg:col-span-5 border-l border-slate-200 bg-slate-50/50 p-4 h-full overflow-hidden">
                                <LivePreviewPanel
                                    formData={formData}
                                    taskData={taskData}
                                    purchasingItems={purchasingItems}
                                    bastItems={bastItems}
                                    edaranData={edaranData}
                                    keputusanData={keputusanData}
                                    pemberitahuanData={pemberitahuanData}
                                    umumData={umumData}
                                    spkData={spkData}
                                    baKerusakanData={baKerusakanData}
                                    formatDate={formatDate}
                                />
                            </div>
                        )}
                    </div>

                    <div className="p-4 sm:p-6 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-3 shrink-0">
                        <button type="button" onClick={onClose} className="px-6 py-2.5 rounded-xl font-bold text-sm text-slate-600 hover:bg-slate-200 transition-all">
                            Batal
                        </button>
                        <button type="submit" className="px-8 py-2.5 bg-blue-600 text-white rounded-xl font-bold text-sm shadow-lg shadow-blue-600/20 hover:bg-blue-700 transition-all flex items-center gap-2">
                            <Save size={18} /> {doc ? 'Simpan Perubahan' : 'Simpan Sebagai Draft'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

const SignatureModal = ({ signatureRequest, onClose, onSuccess }) => {
    const { doc, party } = signatureRequest || {};
    const [approvalNote, setApprovalNote] = useState('');

    if (!doc) return null;

    const handleSign = async (dataUrl = null) => {
        try {
            const signatureData = dataUrl;

            let res;
            if (party) {
                // Multi-party sign
                res = await api.post(`/office-documents/${doc.id}/sign-party`, {
                    party,
                    signatureData,
                    name: party === 'party1' ? doc.party1Name : doc.party2Name,
                    title: party === 'party1' ? doc.party1Title : doc.party2Title,
                    org: party === 'party1' ? doc.party1Org : doc.party2Org,
                    address: party === 'party1' ? doc.party1Address : doc.party2Address,
                });
            } else {
                // Kabid Approval sign
                res = await api.post(`/office-documents/${doc.id}/approve`, {
                    signatureData,
                    approvalNote
                });
            }

            alert('Dokumen berhasil ditandatangani!');
            onSuccess(res.data);
            onClose();
        } catch (err) {
            alert('Gagal tanda tangan: ' + (err.response?.data?.error || err.message));
        }
    };

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden animate-in slide-in-from-bottom-8 duration-300">
                <div className="p-8 text-center space-y-2">
                    <div className="mx-auto w-16 h-16 bg-blue-100 text-blue-600 rounded-2xl flex items-center justify-center mb-4">
                        <FileSignature size={32} />
                    </div>
                    <h3 className="text-2xl font-black text-slate-900 leading-tight">Konfirmasi Tanda Tangan</h3>
                    <p className="text-slate-500 font-medium px-8 text-sm">Anda akan menandatangani dokumen <span className="font-bold text-slate-800">"{doc.subject}"</span></p>
                </div>

                <div className="px-8 pb-8 space-y-6">
                    {party === 'party2' ? (
                        <div className="animate-in fade-in zoom-in duration-300">
                            <SignaturePad
                                title={`Tanda Tangan Pihak Kedua (Penerima)`}
                                onCancel={onClose}
                                onSave={(dataUrl) => handleSign(dataUrl)}
                            />
                            <p className="mt-4 text-[10px] text-center text-slate-400 font-medium leading-relaxed">
                                Pihak Kedua menandatangani secara manual pada Signature Pad ini.
                            </p>
                        </div>
                    ) : (
                        <>
                            <div className="p-6 bg-emerald-50 rounded-2xl border border-emerald-100 flex flex-col items-center text-center space-y-3">
                                <ShieldCheck className="text-emerald-600" size={40} />
                                <div>
                                    <div className="text-emerald-800 font-black uppercase tracking-widest text-[10px] mb-1">Otentikasi Digital (TTE)</div>
                                    <p className="text-emerald-700 text-sm font-medium">
                                        {party === 'party1'
                                            ? 'Pihak Pertama (Internal) akan menandatangani secara elektronik (TTE/QR Code).'
                                            : 'Sistem akan menyematkan Tanda Tangan Elektronik (QR Code) resmi atas nama Anda.'
                                        }
                                    </p>
                                </div>
                            </div>

                            <div>
                                <label className="text-xs font-black text-slate-400 uppercase tracking-widest mb-2 block">Catatan Persetujuan (Opsional)</label>
                                <textarea
                                    className="w-full px-4 py-3 rounded-xl border border-slate-200 outline-none font-medium text-sm"
                                    placeholder="Tambahkan instruksi atau catatan jika ada..."
                                    value={approvalNote}
                                    onChange={(e) => setApprovalNote(e.target.value)}
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-4 pt-2">
                                <button onClick={onClose} className="px-6 py-4 rounded-2xl font-black text-slate-500 hover:bg-slate-100 transition-all uppercase tracking-widest text-xs">
                                    Batal
                                </button>
                                <button onClick={() => handleSign()} className="px-6 py-4 bg-emerald-600 text-white rounded-2xl font-black shadow-xl shadow-emerald-600/30 hover:bg-emerald-700 transition-all uppercase tracking-widest text-xs">
                                    {party === 'party1' ? 'Tandatangani (TTE)' : 'Setujui & Terbitkan TTE'}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

/**
 * Live Preview Component for FormModal
 */
const LivePreviewPanel = ({ formData, taskData, purchasingItems, bastItems, edaranData, keputusanData, pemberitahuanData, umumData, spkData, baKerusakanData, formatDate }) => {
    const isManual = formData.isManual;
    const cat = formData.category || 'Surat';

    return (
        <div className="bg-slate-100 p-4 rounded-2xl border border-slate-200 flex flex-col h-full overflow-y-auto custom-scrollbar">
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 shrink-0">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                    <Eye size={16} className="text-blue-600" />
                    <span>Live Preview Surat Resmi (Simulasi Kertas A4)</span>
                </div>
                <span className="px-2.5 py-0.5 bg-blue-100 text-blue-700 rounded-md text-[10px] font-extrabold uppercase tracking-wider">
                    {cat}
                </span>
            </div>

            {/* Simulated Sheet of Paper */}
            <div className="bg-white p-6 sm:p-8 rounded-xl shadow-md border border-slate-200 text-slate-800 text-xs space-y-4 min-h-[520px]">
                {/* Letterhead */}
                <div className="text-center border-b-2 border-orange-300 pb-3 space-y-0.5">
                    <div className="font-black text-sm tracking-wide text-emerald-600">YAYASAN DAR EL-IMAN</div>
                    <div className="font-extrabold text-xs text-orange-500">BIDANG SARANA</div>
                    <div className="text-[10px] text-slate-500 italic">"Merawat dengan Ikhlas, Melayani dengan Sunnah."</div>
                    <div className="text-[9px] text-slate-400">Komplek Islamic Center, Surau Gadang, Kec. Nanggalo, Kota Padang, Sumbar</div>
                    <div className="text-[9px] text-slate-400">WA: 0895-3202-42508 • Email: dar.el.imansarpras@gmail.com</div>
                </div>

                {/* Title & Document Number */}
                <div className="text-center pt-2 space-y-1">
                    <div className="font-black text-sm uppercase underline tracking-wider">
                        {cat === 'Tugas' ? 'SURAT TUGAS' : 
                         cat === 'SPK' || cat === 'Perjanjian Kerja' ? 'SURAT PERINTAH KERJA (SPK)' :
                         cat === 'Berita Acara Kerusakan' ? 'BERITA ACARA KERUSAKAN / KEHILANGAN ASET' :
                         cat === 'BAST' ? 'BERITA ACARA SERAH TERIMA' :
                         cat === 'Keputusan' ? 'SURAT KEPUTUSAN' :
                         cat === 'Edaran' ? 'SURAT EDARAN' :
                         cat === 'Undangan' ? 'SURAT UNDANGAN' :
                         cat === 'Rekomendasi' ? 'SURAT REKOMENDASI' :
                         cat === 'Surat Teguran' || cat === 'Surat Peringatan' ? 'SURAT TEGURAN' :
                         cat === 'Umum' ? (umumData?.subCategory ? umumData.subCategory.toUpperCase() : 'SURAT UMUM') :
                         `SURAT ${cat.toUpperCase()}`}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 font-bold">
                        {formData.number || `001/${CATEGORY_CODES_PREVIEW[cat] || 'UM'}/SRN/IX/2026`}
                    </div>
                </div>

                {/* Metadata row */}
                <div className="flex justify-between items-start pt-2 text-[11px]">
                    <div className="space-y-0.5">
                        <div><b>Perihal :</b> {formData.subject || '<Perihal Dokumen>'}</div>
                        <div><b>Lampiran :</b> -</div>
                    </div>
                    <div className="text-right text-slate-500">
                        Padang, {formatDate(new Date(), 'full')}
                    </div>
                </div>

                {/* Recipient */}
                <div className="pt-2 text-[11px] border-t border-slate-100">
                    <div>Kepada Yth,</div>
                    <div className="font-bold text-slate-900">{formData.party2Name || '<Nama Penerima / Pihak Kedua>'}</div>
                    <div className="text-slate-500">{formData.party2Org || formData.party2Address || 'di Tempat'}</div>
                </div>

                {/* Document Body */}
                <div className="pt-2 text-[11px] leading-relaxed space-y-2.5">
                    <div className="italic text-slate-600">Assalamu'alaikum Warahmatullahi Wabarakatuh,</div>

                    {cat === 'Umum' && (
                        <div className="text-slate-700 text-justify leading-relaxed">
                            Segala puji bagi Allah Subhaanahu wa ta'aala yang senantiasa melimpahkan nikmat dan hidayah-Nya kepada kita semua. Shalawat dan salam atas Nabi Muhammad Shalallaahu 'alaihi wa sallam. Kami mendo'akan semoga Bapak/Ibu selalu berada dalam lindungan Allah Subhaanahu wa ta'aala, Amin.
                        </div>
                    )}

                    {cat === 'Tugas' && taskData && (
                        <div className="space-y-2 bg-slate-50 p-3 rounded-lg border border-slate-100">
                            <div className="font-bold text-slate-800">Menugaskan kepada:</div>
                            {(taskData.personnelList || []).map((p, idx) => (
                                <div key={idx} className="pl-3 text-slate-700">
                                    {idx + 1}. <b>{p.name || 'Nama Personil'}</b> {p.position ? `— ${p.position}` : ''}
                                </div>
                            ))}
                            <div className="pt-1 text-slate-700"><b>Untuk:</b> {taskData.purposeList?.[0] || formData.subject || '-'}</div>
                            <div className="text-slate-700"><b>Lokasi:</b> {taskData.location || '-'} • <b>Waktu:</b> {taskData.timeRange || '-'}</div>
                        </div>
                    )}

                    {(cat === 'SPK' || cat === 'Perjanjian Kerja') && (
                        <div className="space-y-2 bg-slate-50 p-3 rounded-lg border border-slate-100">
                            <div className="font-bold text-slate-800">Pasal 1: Lingkup Pekerjaan & Nilai Kontrak</div>
                            <div className="text-slate-700">{spkData?.body || formData.subject || 'Pekerjaan sesuai dengan spesifikasi dan kesepakatan.'}</div>
                            {spkData?.contractValue && <div className="font-bold text-emerald-700">Nilai Kontrak: Rp {Number(spkData.contractValue).toLocaleString('id-ID')}</div>}
                            {spkData?.deadline && <div className="text-slate-600">Jangka Waktu: {spkData.deadline}</div>}
                        </div>
                    )}

                    {cat === 'Berita Acara Kerusakan' && (
                        <div className="space-y-2 bg-slate-50 p-3 rounded-lg border border-slate-100">
                            <div className="font-bold text-rose-800">Rincian Insiden / Kerusakan:</div>
                            <div className="text-slate-700">{baKerusakanData?.body || formData.subject || '-'}</div>
                            {baKerusakanData?.chronology && (
                                <div className="text-slate-600"><b>Kronologi:</b> {baKerusakanData.chronology}</div>
                            )}
                        </div>
                    )}

                    {cat !== 'Tugas' && cat !== 'SPK' && cat !== 'Perjanjian Kerja' && cat !== 'Berita Acara Kerusakan' && (
                        <div className="text-slate-700">
                            <FormattedContentRenderer
                                content={cat === 'Umum' ? (umumData?.body || formData.content) : (cat === 'Pemberitahuan' ? pemberitahuanData : formData.content)}
                                fallbackText={formData.subject || '<Isi naskah surat resmi akan terformat secara otomatis di sini...>'}
                            />
                        </div>
                    )}

                    {cat === 'Umum' && (
                        <div className="text-slate-700 text-justify leading-relaxed pt-1">
                            Demikianlah surat ini kami sampaikan, atas perhatian dan kerjasamanya kami ucapkan terima kasih. Jazakumullahu khairan.
                        </div>
                    )}

                    <div className="italic text-slate-600 pt-2">Wassalamu'alaikum Warahmatullahi Wabarakatuh.</div>
                </div>

                {/* Signature Box */}
                <div className="pt-8 flex justify-end">
                    <div className="text-center w-52 space-y-1 text-[11px]">
                        <div className="font-medium text-slate-600">Kepala Bidang Sarana,</div>
                        <div className="h-14 flex items-center justify-center text-slate-300 italic text-[10px] border border-dashed border-slate-200 rounded-lg my-1">
                            [ Tanda Tangan Digital TTE ]
                        </div>
                        <div className="font-bold underline text-slate-900">{formData.party1Name || 'Ravi Kurnia'}</div>
                        <div className="text-[10px] text-slate-400">Yayasan Dar el-Iman</div>
                    </div>
                </div>
            </div>
        </div>
    );
};

/**
 * Modal for creating and dispatching Disposisi Surat Masuk to staff
 */
const DispositionModal = ({ doc, isOpen, onClose, onSuccess }) => {
    const [staffList, setStaffList] = useState([]);
    const [toUserId, setToUserId] = useState('');
    const [instruction, setInstruction] = useState('Tindak Lanjuti Segera');
    const [notes, setNotes] = useState('');
    const [deadline, setDeadline] = useState('');
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (isOpen) {
            fetchInternalUsers();
            setInstruction('Tindak Lanjuti Segera');
            setNotes('');
            setDeadline('');
            setToUserId('');
        }
    }, [isOpen]);

    const fetchInternalUsers = async () => {
        try {
            const res = await api.get('/office-documents/internal-users');
            setStaffList(res.data || []);
        } catch (err) {
            console.error('Failed to load internal users:', err);
        }
    };

    if (!isOpen || !doc) return null;

    const quickInstructions = [
        'Tindak Lanjuti Segera',
        'Tanggapi Tertulis',
        'Koordinasikan / Bahas Bersama',
        'Hadiri / Wakilkan',
        'Pelajari & Beri Pendapat',
        'Arsipkan / Untuk Diketahui'
    ];

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!toUserId) return alert('Silakan pilih staf penerima disposisi');
        if (!instruction) return alert('Silakan masukkan instruksi disposisi');

        try {
            setLoading(true);
            const res = await api.post(`/office-documents/${doc.id}/dispositions`, {
                toUserId,
                instruction,
                notes,
                deadline: deadline || null
            });
            alert(res.data.message || 'Disposisi berhasil diterbitkan!');
            onSuccess();
            onClose();
        } catch (err) {
            console.error('Error creating disposition:', err);
            alert(err.response?.data?.error || 'Gagal membuat disposisi');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-blue-50/50">
                    <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-blue-600 text-white rounded-xl shadow-xs">
                            <ClipboardList size={20} />
                        </div>
                        <div>
                            <h3 className="font-black text-slate-900 text-base">Lembar Disposisi Pimpinan</h3>
                            <p className="text-xs text-slate-500 font-medium">Tugaskan surat masuk ke staf terkait & kirim WA</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg">
                        <X size={20} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto flex-1">
                    {/* Ringkasan Surat */}
                    <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100 space-y-1 text-xs">
                        <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Surat yang Didisposisikan</div>
                        <div className="font-bold text-slate-800 text-sm">{doc.subject}</div>
                        <div className="text-slate-500 flex items-center gap-2 text-[11px]">
                            <span>Pengirim: <b>{doc.senderName || '-'}</b></span>
                            <span>•</span>
                            <span>No: {doc.referenceNumber || '-'}</span>
                        </div>
                    </div>

                    {/* Pilih Staf */}
                    <div>
                        <label className="text-xs font-black text-slate-700 uppercase tracking-wider block mb-1.5">
                            Diteruskan Kepada (Staf) <span className="text-rose-500">*</span>
                        </label>
                        <select
                            value={toUserId}
                            onChange={(e) => setToUserId(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-sm font-bold text-slate-700 bg-white"
                            required
                        >
                            <option value="">-- Pilih Staf Penerima Tugas --</option>
                            {staffList.map(u => (
                                <option key={u.id} value={u.id}>
                                    {u.name} {u.position ? `(${u.position})` : ''} {u.phone ? `• WA: ${u.phone}` : ''}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Pilihan Cepat Instruksi */}
                    <div>
                        <label className="text-xs font-black text-slate-700 uppercase tracking-wider block mb-1.5">
                            Instruksi Disposisi <span className="text-rose-500">*</span>
                        </label>
                        <div className="grid grid-cols-2 gap-2 mb-2">
                            {quickInstructions.map((qi) => (
                                <button
                                    type="button"
                                    key={qi}
                                    onClick={() => setInstruction(qi)}
                                    className={`px-3 py-2 rounded-xl text-xs font-bold text-left border transition-all cursor-pointer ${
                                        instruction === qi
                                            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                    }`}
                                >
                                    {instruction === qi ? '✓ ' : ''}{qi}
                                </button>
                            ))}
                        </div>
                        <input
                            type="text"
                            value={instruction}
                            onChange={(e) => setInstruction(e.target.value)}
                            placeholder="Atau ketik instruksi kustom..."
                            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-xs font-medium text-slate-800"
                            required
                        />
                    </div>

                    {/* Catatan Tambahan */}
                    <div>
                        <label className="text-xs font-black text-slate-700 uppercase tracking-wider block mb-1.5">
                            Catatan Khusus Pimpinan
                        </label>
                        <textarea
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Catatan tambahan, arahan khusus, atau poin yang harus diperhatikan..."
                            rows={3}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-xs font-medium text-slate-800"
                        />
                    </div>

                    {/* Batas Waktu */}
                    <div>
                        <label className="text-xs font-black text-slate-700 uppercase tracking-wider block mb-1.5">
                            Batas Waktu / Target Selesai
                        </label>
                        <input
                            type="date"
                            value={deadline}
                            onChange={(e) => setDeadline(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-xs font-bold text-slate-700"
                        />
                    </div>

                    <div className="pt-2 flex items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                            Batal
                        </button>
                        <button
                            type="submit"
                            disabled={loading}
                            className="px-5 py-2.5 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 shadow-md shadow-blue-500/20 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                            {loading ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                            <span>Terbitkan Disposisi & Kirim WA</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

/**
 * Modal for Viewing and Exporting Buku Agenda & Register Surat
 */
const AgendaRegisterModal = ({ isOpen, onClose, defaultType = 'SURAT_MASUK' }) => {
    const [type, setType] = useState(defaultType);
    const [year, setYear] = useState(new Date().getFullYear());
    const [month, setMonth] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [data, setData] = useState([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setType(defaultType);
            fetchAgenda(defaultType, year, month, startDate, endDate);
        }
    }, [isOpen, defaultType]);

    const fetchAgenda = async (selectedType = type, y = year, m = month, s = startDate, e = endDate) => {
        try {
            setLoading(true);
            const params = { type: selectedType };
            if (s && e) {
                params.startDate = s;
                params.endDate = e;
            } else if (y) {
                params.year = y;
                if (m) params.month = m;
            }
            const res = await api.get('/office-documents/agenda-register', { params });
            setData(res.data.documents || []);
        } catch (err) {
            console.error('Failed to load agenda register:', err);
        } finally {
            setLoading(false);
        }
    };

    if (!isOpen) return null;

    const handleExportExcel = () => {
        const rows = data.map((doc, idx) => {
            const dispSummary = doc.dispositions && doc.dispositions.length > 0
                ? doc.dispositions.map(d => `${d.toUser?.name} (${d.instruction || '-'})`).join('; ')
                : '-';

            if (type === 'SURAT_MASUK') {
                return {
                    'No. Urut': idx + 1,
                    'No. Agenda': doc.number || `SM-${doc.id}`,
                    'Tanggal Diterima': doc.receivedDate ? new Date(doc.receivedDate).toLocaleDateString('id-ID') : '-',
                    'Nomor Surat Masuk': doc.referenceNumber || '-',
                    'Tanggal Surat': doc.date ? new Date(doc.date).toLocaleDateString('id-ID') : '-',
                    'Asal / Pengirim': `${doc.senderName || '-'} ${doc.senderOrg ? `(${doc.senderOrg})` : ''}`,
                    'Perihal Surat': doc.subject || '-',
                    'Disposisi Pimpinan': dispSummary,
                    'Keterangan / Arsip': doc.fileUrl ? 'Ada Berkas PDF' : 'Tanpa File'
                };
            } else {
                return {
                    'No. Urut': idx + 1,
                    'Nomor Surat Keluar': doc.number || `DRAFT-${doc.id}`,
                    'Tanggal Surat': doc.date ? new Date(doc.date).toLocaleDateString('id-ID') : '-',
                    'Kategori Surat': doc.category || doc.type,
                    'Tujuan / Penerima': doc.party2Name ? `${doc.party2Name} (${doc.party2Org || doc.party2Address || '-'})` : '-',
                    'Perihal / Subjek': doc.subject || '-',
                    'Pembuat / Konseptor': doc.author?.name || '-',
                    'Penandatangan': doc.signedBy?.name || '-',
                    'Status Dokumen': doc.status
                };
            }
        });

        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        const sheetName = type === 'SURAT_MASUK' ? 'Buku_Agenda_Surat_Masuk' : 'Buku_Agenda_Surat_Keluar';
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
        XLSX.writeFile(wb, `${sheetName}_${year || 'All'}.xlsx`);
    };

    return (
        <div className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[90vh]">
                {/* Header */}
                <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                    <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-emerald-600 text-white rounded-xl shadow-xs">
                            <ClipboardList size={20} />
                        </div>
                        <div>
                            <h3 className="font-black text-slate-900 text-base">Buku Register & Agenda Surat Resmi</h3>
                            <p className="text-xs text-slate-500 font-medium">Buku agenda rekap surat masuk dan keluar standar tata usaha</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg">
                        <X size={20} />
                    </button>
                </div>

                {/* Filters */}
                <div className="p-4 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => { setType('SURAT_MASUK'); fetchAgenda('SURAT_MASUK', year, month, startDate, endDate); }}
                            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                                type === 'SURAT_MASUK' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                        >
                            📥 Surat Masuk
                        </button>
                        <button
                            type="button"
                            onClick={() => { setType('SURAT_KELUAR'); fetchAgenda('SURAT_KELUAR', year, month, startDate, endDate); }}
                            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                                type === 'SURAT_KELUAR' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                        >
                            📤 Surat Keluar
                        </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <select
                            value={year}
                            onChange={(e) => { setYear(e.target.value); fetchAgenda(type, e.target.value, month, startDate, endDate); }}
                            className="px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white text-slate-700 outline-none"
                        >
                            {[2024, 2025, 2026, 2027].map(y => (
                                <option key={y} value={y}>Tahun {y}</option>
                            ))}
                        </select>

                        <select
                            value={month}
                            onChange={(e) => { setMonth(e.target.value); fetchAgenda(type, year, e.target.value, startDate, endDate); }}
                            className="px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white text-slate-700 outline-none"
                        >
                            <option value="">-- Semua Bulan --</option>
                            {BULAN_FULL.map((mName, idx) => (
                                <option key={idx} value={idx + 1}>{mName}</option>
                            ))}
                        </select>

                        <button
                            type="button"
                            onClick={handleExportExcel}
                            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
                        >
                            <Download size={14} /> <span>Ekspor Excel</span>
                        </button>
                    </div>
                </div>

                {/* Table Data */}
                <div className="p-4 overflow-auto flex-1">
                    {loading ? (
                        <div className="flex justify-center py-16">
                            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                        </div>
                    ) : data.length > 0 ? (
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                    <th className="p-3">No</th>
                                    <th className="p-3">{type === 'SURAT_MASUK' ? 'Tgl Terima' : 'Tgl Surat'}</th>
                                    <th className="p-3">{type === 'SURAT_MASUK' ? 'No. Surat Masuk' : 'Nomor Surat'}</th>
                                    <th className="p-3">{type === 'SURAT_MASUK' ? 'Pengirim' : 'Penerima / Tujuan'}</th>
                                    <th className="p-3">Perihal</th>
                                    <th className="p-3">{type === 'SURAT_MASUK' ? 'Disposisi' : 'Status TTE'}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {data.map((doc, idx) => (
                                    <tr key={doc.id} className="hover:bg-slate-50 font-medium text-slate-700">
                                        <td className="p-3">{idx + 1}</td>
                                        <td className="p-3 whitespace-nowrap">
                                            {formatDate(type === 'SURAT_MASUK' ? doc.receivedDate : doc.date)}
                                        </td>
                                        <td className="p-3 font-mono font-bold text-slate-900">
                                            {type === 'SURAT_MASUK' ? (doc.referenceNumber || '-') : (doc.number || 'DRAFT')}
                                        </td>
                                        <td className="p-3 max-w-[180px] truncate">
                                            {type === 'SURAT_MASUK' ? (doc.senderName || '-') : (doc.party2Name || '-')}
                                        </td>
                                        <td className="p-3 max-w-xs">{doc.subject}</td>
                                        <td className="p-3">
                                            {type === 'SURAT_MASUK' ? (
                                                doc.dispositions && doc.dispositions.length > 0 ? (
                                                    <span className="bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                                        {doc.dispositions.length} Disposisi
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-400 italic text-[11px]">Belum didisposisi</span>
                                                )
                                            ) : (
                                                <StatusBadge status={doc.status} />
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ) : (
                        <div className="p-16 text-center text-slate-400 italic">
                            Tidak ada data surat pada periode yang dipilih
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

/**
 * Modal for Range-Based E-Office Letter Reports (Surat Masuk & Surat Keluar + Breakdown per Jenis Surat)
 */
const OfficeReportModal = ({ isOpen, onClose }) => {
    const [startDate, setStartDate] = useState(dayjs().startOf('month').format('YYYY-MM-DD'));
    const [endDate, setEndDate] = useState(dayjs().endOf('month').format('YYYY-MM-DD'));
    const [loading, setLoading] = useState(false);
    const [reportData, setReportData] = useState(null);
    const [exportingPdf, setExportingPdf] = useState(false);

    useEffect(() => {
        if (isOpen) {
            fetchReport();
        }
    }, [isOpen]);

    const fetchReport = async (s = startDate, e = endDate) => {
        try {
            setLoading(true);
            const params = {};
            if (s) params.startDate = s;
            if (e) params.endDate = e;
            const res = await api.get('/office-documents/report/range', { params });
            setReportData(res.data);
        } catch (err) {
            console.error('Failed to load office range report:', err);
        } finally {
            setLoading(false);
        }
    };

    if (!isOpen) return null;

    const totalIncoming = reportData?.totalIncoming || 0;
    const totalOutgoing = reportData?.totalOutgoing || 0;
    const breakdown = reportData?.outgoingTypeBreakdown || [];
    const statusMap = reportData?.outgoingByStatus || {};
    const incomingDocs = reportData?.incomingDocs || [];
    const outgoingDocs = reportData?.outgoingDocs || [];

    const handleExportExcel = () => {
        try {
            // Sheet 1: Ringkasan
            const summaryData = [
                { 'PARAMETER LAPORAN': 'Periode Laporan', 'NILAI / JUMLAH': `${startDate ? dayjs(startDate).format('DD/MM/YYYY') : 'Awal'} s.d. ${endDate ? dayjs(endDate).format('DD/MM/YYYY') : 'Sekarang'}` },
                { 'PARAMETER LAPORAN': '1. Jumlah Surat Masuk', 'NILAI / JUMLAH': totalIncoming },
                { 'PARAMETER LAPORAN': '2. Total Surat Keluar', 'NILAI / JUMLAH': totalOutgoing },
                { 'PARAMETER LAPORAN': 'Surat Keluar Bertanda Tangan (SIGNED)', 'NILAI / JUMLAH': statusMap.SIGNED || 0 },
                { 'PARAMETER LAPORAN': 'Surat Keluar Menunggu TTE', 'NILAI / JUMLAH': statusMap.PENDING_APPROVAL || 0 },
                { 'PARAMETER LAPORAN': 'Surat Keluar Draft', 'NILAI / JUMLAH': statusMap.DRAFT || 0 },
                { 'PARAMETER LAPORAN': '', 'NILAI / JUMLAH': '' },
                { 'PARAMETER LAPORAN': '--- RINCIAN SURAT KELUAR PER JENIS SURAT ---', 'NILAI / JUMLAH': '' },
                ...breakdown.map((b, idx) => ({
                    'PARAMETER LAPORAN': `${idx + 1}. ${b.category}`,
                    'NILAI / JUMLAH': `${b.count} Dokumen (${b.percentage}%)`
                }))
            ];

            // Sheet 2: Surat Keluar
            const outgoingRows = outgoingDocs.map((doc, idx) => ({
                'No': idx + 1,
                'Nomor Surat': doc.number || 'DRAFT',
                'Tanggal Surat': doc.date ? dayjs(doc.date).format('DD/MM/YYYY') : '-',
                'Jenis Surat (Kategori)': doc.category || doc.type || 'Lainnya',
                'Tujuan / Penerima': doc.party2Name ? `${doc.party2Name} (${doc.party2Org || doc.party2Address || '-'})` : '-',
                'Perihal / Subjek': doc.subject || '-',
                'Konseptor / Pembuat': doc.author?.name || '-',
                'Penandatangan': doc.signedBy?.name || '-',
                'Status TTE': doc.status || 'DRAFT'
            }));

            // Sheet 3: Surat Masuk
            const incomingRows = incomingDocs.map((doc, idx) => ({
                'No': idx + 1,
                'Nomor Agenda': doc.number || `SM-${doc.id}`,
                'Tanggal Diterima': doc.receivedDate ? dayjs(doc.receivedDate).format('DD/MM/YYYY') : '-',
                'Nomor Surat Pengirim': doc.referenceNumber || '-',
                'Tanggal Surat Asal': doc.date ? dayjs(doc.date).format('DD/MM/YYYY') : '-',
                'Asal / Pengirim': `${doc.senderName || '-'} ${doc.senderOrg ? `(${doc.senderOrg})` : ''}`,
                'Perihal Surat': doc.subject || '-',
                'Disposisi Pimpinan': doc.dispositions?.length > 0 
                    ? doc.dispositions.map(d => `${d.toUser?.name} (${d.instruction || '-'})`).join('; ')
                    : 'Belum Didisposisi'
            }));

            const wb = XLSX.utils.book_new();
            const wsSummary = XLSX.utils.json_to_sheet(summaryData);
            XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan_Persuratan');

            if (outgoingRows.length > 0) {
                const wsOutgoing = XLSX.utils.json_to_sheet(outgoingRows);
                XLSX.utils.book_append_sheet(wb, wsOutgoing, 'Surat_Keluar');
            }

            if (incomingRows.length > 0) {
                const wsIncoming = XLSX.utils.json_to_sheet(incomingRows);
                XLSX.utils.book_append_sheet(wb, wsIncoming, 'Surat_Masuk');
            }

            XLSX.writeFile(wb, `Laporan_Persuratan_EOffice_${startDate || 'All'}_sd_${endDate || 'All'}.xlsx`);
        } catch (err) {
            console.error('Failed to export E-Office Excel:', err);
            alert('Gagal mengekspor berkas Excel: ' + err.message);
        }
    };

    const handleExportPDF = () => {
        try {
            setExportingPdf(true);
            const doc = new jsPDF({
                orientation: 'landscape',
                unit: 'mm',
                format: 'a4'
            });

            const pageW = doc.internal.pageSize.getWidth();
            const pageH = doc.internal.pageSize.getHeight();

            // Kop Surat Yayasan
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(13);
            doc.setTextColor(15, 23, 42);
            doc.text('YAYASAN DAR EL IMAN', pageW / 2, 13, { align: 'center' });

            doc.setFontSize(10);
            doc.setTextColor(30, 58, 138); // blue-900
            doc.text('BIDANG SARANA', pageW / 2, 18, { align: 'center' });

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(71, 85, 105);
            doc.text('Jl. Gunung Juaro, Kel. Surau Gadang, Kec. Nanggalo, Kota Padang, Sumatera Barat', pageW / 2, 22.5, { align: 'center' });

            doc.setDrawColor(15, 23, 42);
            doc.setLineWidth(0.6);
            doc.line(14, 25.5, pageW - 14, 25.5);
            doc.setLineWidth(0.2);
            doc.line(14, 26.5, pageW - 14, 26.5);

            // Document Title
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(11);
            doc.setTextColor(15, 23, 42);
            doc.text('LAPORAN REKAPITULASI SURAT MASUK & SURAT KELUAR', pageW / 2, 33, { align: 'center' });

            const sDateFormatted = startDate ? dayjs(startDate).format('DD MMMM YYYY') : 'Awal';
            const eDateFormatted = endDate ? dayjs(endDate).format('DD MMMM YYYY') : 'Sekarang';
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            doc.setTextColor(100, 116, 139);
            doc.text(`Periode: ${sDateFormatted} s.d. ${eDateFormatted}`, pageW / 2, 37.5, { align: 'center' });

            // KPI Box
            doc.setFillColor(248, 250, 252);
            doc.roundedRect(14, 41, pageW - 28, 11, 2, 2, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            doc.setTextColor(30, 41, 59);
            doc.text(`1. Jumlah Surat Masuk: ${totalIncoming}`, 20, 47.5);
            doc.text(`2. Total Surat Keluar: ${totalOutgoing}`, 85, 47.5);
            doc.text(`Telah Ditandatangani: ${statusMap.SIGNED || 0}`, 155, 47.5);
            doc.text(`Dicetak: ${dayjs().format('DD/MM/YYYY HH:mm')}`, 235, 47.5);

            let currentY = 56;

            // SECTION 1: Rincian Surat Keluar per Jenis Surat
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            doc.setTextColor(15, 23, 42);
            doc.text('A. Rincian Surat Keluar Berdasarkan Jenis Surat', 14, currentY);

            const breakdownHeaders = [['No', 'Jenis Surat / Kategori', 'Jumlah Dokumen', 'Persentase (%)']];
            const breakdownRows = breakdown.map((b, i) => [
                i + 1,
                b.category,
                `${b.count} Surat`,
                `${b.percentage}%`
            ]);

            autoTable(doc, {
                startY: currentY + 3,
                head: breakdownHeaders,
                body: breakdownRows.length > 0 ? breakdownRows : [[1, 'Tidak ada surat keluar', '0', '0%']],
                theme: 'grid',
                styles: { fontSize: 7.5, cellPadding: 1.8, textColor: [15, 23, 42], lineWidth: 0.1 },
                headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
                columnStyles: {
                    0: { halign: 'center', cellWidth: 12 },
                    1: { cellWidth: 100, fontStyle: 'bold' },
                    2: { halign: 'center', cellWidth: 50 },
                    3: { halign: 'center', cellWidth: 40 }
                },
                margin: { left: 14, right: 14 }
            });

            currentY = doc.lastAutoTable.finalY + 8;

            // SECTION 2: Tabel Dokumen Surat Keluar
            if (currentY + 25 > pageH) {
                doc.addPage();
                currentY = 20;
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            doc.setTextColor(15, 23, 42);
            doc.text('B. Daftar Dokumen Surat Keluar pada Periode Tersebut', 14, currentY);

            const outgoingTableHeaders = [['No', 'Nomor Surat', 'Tanggal', 'Jenis / Kategori', 'Tujuan / Penerima', 'Perihal Surat', 'Status TTE']];
            const outgoingTableRows = outgoingDocs.map((d, i) => [
                i + 1,
                d.number || 'DRAFT',
                d.date ? dayjs(d.date).format('DD/MM/YYYY') : '-',
                d.category || d.type || 'Lainnya',
                d.party2Name || '-',
                d.subject || '-',
                d.status || 'DRAFT'
            ]);

            autoTable(doc, {
                startY: currentY + 3,
                head: outgoingTableHeaders,
                body: outgoingTableRows.length > 0 ? outgoingTableRows : [[1, '-', '-', '-', '-', 'Belum ada surat keluar pada periode ini', '-']],
                theme: 'grid',
                styles: { fontSize: 7, cellPadding: 2, textColor: [15, 23, 42], lineWidth: 0.1 },
                headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
                columnStyles: {
                    0: { halign: 'center', cellWidth: 10 },
                    1: { cellWidth: 45, fontStyle: 'bold' },
                    2: { halign: 'center', cellWidth: 22 },
                    3: { cellWidth: 30 },
                    4: { cellWidth: 45 },
                    5: { cellWidth: 'auto' },
                    6: { halign: 'center', cellWidth: 25 }
                },
                margin: { left: 14, right: 14 }
            });

            currentY = doc.lastAutoTable.finalY + 8;

            // SECTION 3: Tabel Dokumen Surat Masuk (jika ada)
            if (totalIncoming > 0) {
                if (currentY + 25 > pageH) {
                    doc.addPage();
                    currentY = 20;
                }
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(9);
                doc.setTextColor(15, 23, 42);
                doc.text(`C. Daftar Dokumen Surat Masuk (${totalIncoming} Surat Diterima)`, 14, currentY);

                const incomingTableHeaders = [['No', 'No. Agenda', 'Tgl Terima', 'Nomor Surat Asal', 'Asal / Pengirim', 'Perihal Surat', 'Disposisi']];
                const incomingTableRows = incomingDocs.map((d, i) => [
                    i + 1,
                    d.number || `SM-${d.id}`,
                    d.receivedDate ? dayjs(d.receivedDate).format('DD/MM/YYYY') : '-',
                    d.referenceNumber || '-',
                    d.senderName ? `${d.senderName} ${d.senderOrg ? `(${d.senderOrg})` : ''}` : '-',
                    d.subject || '-',
                    d.dispositions?.length > 0 ? `${d.dispositions.length} Disposisi` : 'Belum Didisposisi'
                ]);

                autoTable(doc, {
                    startY: currentY + 3,
                    head: incomingTableHeaders,
                    body: incomingTableRows,
                    theme: 'grid',
                    styles: { fontSize: 7, cellPadding: 2, textColor: [15, 23, 42], lineWidth: 0.1 },
                    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
                    columnStyles: {
                        0: { halign: 'center', cellWidth: 10 },
                        1: { cellWidth: 30, fontStyle: 'bold' },
                        2: { halign: 'center', cellWidth: 22 },
                        3: { cellWidth: 35 },
                        4: { cellWidth: 50 },
                        5: { cellWidth: 'auto' },
                        6: { halign: 'center', cellWidth: 30 }
                    },
                    margin: { left: 14, right: 14 }
                });

                currentY = doc.lastAutoTable.finalY + 8;
            }

            // Signature block (Digital TTE Kepala Bidang Sarana)
            const signBoxW = 72;
            const signBoxH = 26;
            const signBoxX = pageW - signBoxW - 14;
            if (currentY + 45 > pageH) {
                doc.addPage();
                currentY = 20;
            }
            const signY = currentY + 6;

            doc.setFontSize(8.5);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(15, 23, 42);
            doc.text(`Padang, ${dayjs().format('DD MMMM YYYY')}`, signBoxX + (signBoxW / 2), signY, { align: 'center' });
            doc.setFont('helvetica', 'bold');
            doc.text('Kepala Bidang Sarana', signBoxX + (signBoxW / 2), signY + 4.5, { align: 'center' });

            // TTE Box
            doc.setFillColor(248, 250, 252);
            doc.setDrawColor(203, 213, 225);
            doc.setLineWidth(0.3);
            doc.roundedRect(signBoxX, signY + 7, signBoxW, signBoxH, 2, 2, 'FD');

            doc.setFillColor(16, 185, 129);
            doc.roundedRect(signBoxX + 1.5, signY + 8.5, 3, signBoxH - 3, 1, 1, 'F');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.2);
            doc.setTextColor(5, 150, 105);
            doc.text('DITANDATANGANI SECARA ELEKTRONIK (TTE)', signBoxX + 7, signY + 13);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.5);
            doc.setTextColor(71, 85, 105);
            doc.text('Dokumen Sah & Terverifikasi Sistem E-Office', signBoxX + 7, signY + 17.5);
            doc.text('Yayasan Dar el Iman Padang', signBoxX + 7, signY + 21.5);

            doc.setFont('helvetica', 'italic');
            doc.setFontSize(6);
            doc.setTextColor(100, 116, 139);
            doc.text(`ID: TTE-${dayjs().format('YYYYMMDD')}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`, signBoxX + 7, signY + 25.5);

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.5);
            doc.setTextColor(15, 23, 42);
            doc.text('Ravi Kurnia, S.T.', signBoxX + (signBoxW / 2), signY + 38, { align: 'center' });
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(71, 85, 105);
            doc.text('Kepala Bidang Sarana', signBoxX + (signBoxW / 2), signY + 42, { align: 'center' });

            // Page numbers
            const pageCount = doc.internal.getNumberOfPages();
            for (let i = 1; i <= pageCount; i++) {
                doc.setPage(i);
                doc.setFontSize(7.5);
                doc.setTextColor(148, 163, 184);
                doc.text(`Halaman ${i} dari ${pageCount}`, pageW - 14, pageH - 8, { align: 'right' });
                doc.text('Sistem Informasi Manajemen Persuratan & E-Office Yayasan Dar El Iman', 14, pageH - 8);
            }

            doc.save(`Laporan_Persuratan_EOffice_${startDate || 'All'}_sd_${endDate || 'All'}.pdf`);
        } catch (err) {
            console.error('Failed to export E-Office PDF:', err);
            alert('Gagal mengekspor dokumen PDF: ' + err.message);
        } finally {
            setExportingPdf(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh] border border-slate-100 animate-in zoom-in-95">
                {/* Header */}
                <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-blue-50 to-indigo-50">
                    <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-blue-600 text-white rounded-2xl shadow-md shadow-blue-500/20">
                            <FileSignature size={22} />
                        </div>
                        <div>
                            <h3 className="font-black text-slate-900 text-base sm:text-lg">Ekspor Laporan Persuratan E-Office</h3>
                            <p className="text-xs text-slate-500 font-medium">Rekapitulasi jumlah surat masuk dan surat keluar (total & per jenis surat)</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-white/80 transition cursor-pointer">
                        <X size={20} />
                    </button>
                </div>

                {/* Content */}
                <div className="p-6 space-y-6 overflow-y-auto flex-1">
                    {/* Date Presets & Inputs */}
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-black text-slate-700 uppercase tracking-wider">Rentang Tanggal Laporan:</span>
                            <div className="flex flex-wrap gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => {
                                        const s = dayjs().startOf('month').format('YYYY-MM-DD');
                                        const e = dayjs().endOf('month').format('YYYY-MM-DD');
                                        setStartDate(s);
                                        setEndDate(e);
                                        fetchReport(s, e);
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-white border border-slate-200 hover:bg-blue-50 hover:text-blue-600 text-slate-600 transition cursor-pointer"
                                >
                                    Bulan Ini
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const s = dayjs().subtract(1, 'month').startOf('month').format('YYYY-MM-DD');
                                        const e = dayjs().subtract(1, 'month').endOf('month').format('YYYY-MM-DD');
                                        setStartDate(s);
                                        setEndDate(e);
                                        fetchReport(s, e);
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-white border border-slate-200 hover:bg-blue-50 hover:text-blue-600 text-slate-600 transition cursor-pointer"
                                >
                                    Bulan Lalu
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const s = dayjs().subtract(30, 'day').format('YYYY-MM-DD');
                                        const e = dayjs().format('YYYY-MM-DD');
                                        setStartDate(s);
                                        setEndDate(e);
                                        fetchReport(s, e);
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-white border border-slate-200 hover:bg-blue-50 hover:text-blue-600 text-slate-600 transition cursor-pointer"
                                >
                                    30 Hari Terakhir
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const s = dayjs().startOf('year').format('YYYY-MM-DD');
                                        const e = dayjs().endOf('year').format('YYYY-MM-DD');
                                        setStartDate(s);
                                        setEndDate(e);
                                        fetchReport(s, e);
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-white border border-slate-200 hover:bg-blue-50 hover:text-blue-600 text-slate-600 transition cursor-pointer"
                                >
                                    Tahun {dayjs().year()}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setStartDate('');
                                        setEndDate('');
                                        fetchReport('', '');
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-white border border-slate-200 hover:bg-blue-50 hover:text-blue-600 text-slate-600 transition cursor-pointer"
                                >
                                    Semua Periode
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 pt-1">
                            <div className="w-full sm:w-1/2">
                                <label className="text-[11px] font-bold text-slate-500 block mb-1">Dari Tanggal</label>
                                <input
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => setStartDate(e.target.value)}
                                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>
                            <div className="w-full sm:w-1/2">
                                <label className="text-[11px] font-bold text-slate-500 block mb-1">Sampai Tanggal</label>
                                <input
                                    type="date"
                                    value={endDate}
                                    onChange={(e) => setEndDate(e.target.value)}
                                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>
                            <div className="self-end w-full sm:w-auto">
                                <button
                                    type="button"
                                    onClick={() => fetchReport(startDate, endDate)}
                                    disabled={loading}
                                    className="w-full sm:w-auto px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                    {loading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                                    <span>Terapkan</span>
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Ringkasan Metrik (Surat Masuk & Total Surat Keluar) */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="bg-white p-4 rounded-2xl border border-blue-200/80 shadow-2xs flex items-center gap-3.5">
                            <div className="p-3 bg-blue-100 text-blue-700 rounded-2xl">
                                <Inbox size={24} />
                            </div>
                            <div>
                                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">1. Surat Masuk</div>
                                <div className="text-2xl font-black text-blue-700">
                                    {loading ? '...' : totalIncoming}
                                </div>
                                <div className="text-[10px] text-slate-500 font-medium">
                                    {totalIncoming === 0 ? 'Tidak ada surat masuk' : `${totalIncoming} surat diterima`}
                                </div>
                            </div>
                        </div>

                        <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-2xs flex items-center gap-3.5">
                            <div className="p-3 bg-emerald-100 text-emerald-700 rounded-2xl">
                                <Send size={24} />
                            </div>
                            <div>
                                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">2. Total Surat Keluar</div>
                                <div className="text-2xl font-black text-emerald-700">
                                    {loading ? '...' : totalOutgoing}
                                </div>
                                <div className="text-[10px] text-slate-500 font-medium">
                                    {statusMap.SIGNED || 0} telah ditandatangani
                                </div>
                            </div>
                        </div>

                        <div className="bg-white p-4 rounded-2xl border border-indigo-200/80 shadow-2xs flex items-center gap-3.5">
                            <div className="p-3 bg-indigo-100 text-indigo-700 rounded-2xl">
                                <Tag size={24} />
                            </div>
                            <div>
                                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Jenis Surat Terbanyak</div>
                                <div className="text-lg font-black text-slate-800 truncate max-w-[170px]" title={breakdown[0]?.category || '-'}>
                                    {loading ? '...' : (breakdown[0]?.category || '-')}
                                </div>
                                <div className="text-[10px] text-indigo-600 font-medium">
                                    {breakdown[0] ? `${breakdown[0].count} surat (${breakdown[0].percentage}%)` : '-'}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Breakdown Bagi Per Jenis Surat */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                                Rincian Surat Keluar Bagi per Jenis Surat
                            </h4>
                            <span className="text-[11px] font-bold text-slate-500">
                                Total: {breakdown.length} Jenis Dokumen
                            </span>
                        </div>

                        {loading ? (
                            <div className="p-8 text-center text-slate-400">
                                <Loader2 size={24} className="animate-spin mx-auto text-blue-600 mb-2" />
                                <span className="text-xs">Menghitung rekapitulasi persuratan...</span>
                            </div>
                        ) : breakdown.length === 0 ? (
                            <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-slate-400 text-xs italic">
                                Belum ada surat keluar pada rentang tanggal yang dipilih.
                            </div>
                        ) : (
                            <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 text-[11px]">
                                        <tr>
                                            <th className="p-3 w-12 text-center">No</th>
                                            <th className="p-3">Jenis Surat / Kategori</th>
                                            <th className="p-3 w-32 text-center">Jumlah Surat</th>
                                            <th className="p-3 w-48">Proporsi</th>
                                            <th className="p-3 w-24 text-center">Persentase</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {breakdown.map((item, idx) => (
                                            <tr key={idx} className="hover:bg-slate-50/70 transition">
                                                <td className="p-3 text-center font-bold text-slate-400">{idx + 1}</td>
                                                <td className="p-3 font-black text-slate-800">
                                                    <span>{item.category}</span>
                                                    {CATEGORY_CODES_PREVIEW[item.category] && (
                                                        <span className="ml-2 px-1.5 py-0.5 rounded text-[9px] font-mono bg-slate-100 text-slate-600 font-bold">
                                                            {CATEGORY_CODES_PREVIEW[item.category]}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="p-3 text-center font-black text-emerald-700">
                                                    {item.count} Dokumen
                                                </td>
                                                <td className="p-3">
                                                    <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                                                        <div
                                                            className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                                                            style={{ width: `${item.percentage}%` }}
                                                        />
                                                    </div>
                                                </td>
                                                <td className="p-3 text-center">
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                        {item.percentage}%
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>

                {/* Footer Actions */}
                <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-slate-500 hover:text-slate-700 text-xs font-bold transition cursor-pointer"
                    >
                        Tutup
                    </button>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={loading || (totalIncoming === 0 && totalOutgoing === 0)}
                            onClick={handleExportExcel}
                            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
                        >
                            <Download size={15} /> <span>Ekspor Excel</span>
                        </button>
                        <button
                            type="button"
                            disabled={loading || exportingPdf || (totalIncoming === 0 && totalOutgoing === 0)}
                            onClick={handleExportPDF}
                            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-blue-500/20 disabled:opacity-50 cursor-pointer"
                        >
                            {exportingPdf ? <Loader2 size={15} className="animate-spin" /> : <Printer size={15} />}
                            <span>Cetak / Unduh PDF</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

const TabButton = ({ active, label, icon, onClick }) => (
    <button
        onClick={onClick}
        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all ${active ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
    >
        {icon} {label}
    </button>
);

const TypeSelectionModal = ({ isOpen, onClose, onSelect }) => {
    if (!isOpen) return null;

    const types = [
        {
            id: 'SURAT_MASUK', label: 'Surat Masuk', icon: <Inbox size={24} />,
            desc: 'Dokumen yang diterima dari luar instansi beserta disposisi', color: 'blue'
        },
        {
            id: 'SURAT_KELUAR', label: 'Surat Keluar Standard', icon: <Send size={24} />,
            desc: 'Surat Tugas, Edaran, Keputusan, Undangan, dll', color: 'emerald'
        },
        {
            id: 'SPK_VENDOR', label: 'SPK / Kontrak Vendor', icon: <FileSignature size={24} />,
            desc: 'Surat Perintah Kerja & Perjanjian Kerjasama Vendor', color: 'indigo', category: 'SPK'
        },
        {
            id: 'BA_KERUSAKAN', label: 'BA Kerusakan / Insiden', icon: <AlertTriangle size={24} />,
            desc: 'Berita Acara Kerusakan atau Kehilangan Aset', color: 'rose', category: 'Berita Acara Kerusakan'
        },
        {
            id: 'INVOICE', label: 'Invoice / Tagihan', icon: <FileText size={24} />,
            desc: 'Dokumen penagihan atau bukti pembayaran', color: 'amber'
        },
        {
            id: 'MANAJEMEN_DOKUMEN', label: 'Manajemen Dokumen', icon: <Archive size={24} />,
            desc: 'SOP, Peraturan, Surat Edaran, dll', color: 'indigo'
        },
        {
            id: 'LAINNYA', label: 'Dokumen Lainnya', icon: <Tag size={24} />,
            desc: 'Dokumen pendukung lainnya', color: 'slate'
        },
    ];

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in duration-200">
                <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                    <h3 className="font-black text-slate-900 leading-none text-xl">Pilih Tipe Dokumen E-Office</h3>
                    <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 transition-colors"><X size={24} /></button>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[70vh] overflow-y-auto custom-scrollbar">
                    {types.map(t => (
                        <button
                            key={t.id}
                            onClick={() => onSelect(t.id, t.category)}
                            className="group text-left p-5 rounded-2xl border-2 border-slate-100 bg-slate-50/50 hover:border-blue-500 hover:bg-blue-50 transition-all flex flex-col items-start cursor-pointer"
                        >
                            <div className="p-3 rounded-xl bg-blue-50 text-blue-600 mb-3 group-hover:scale-110 transition-transform">{t.icon}</div>
                            <div className="font-black text-slate-900 text-base leading-tight">{t.label}</div>
                            <div className="text-xs text-slate-500 font-medium mt-1.5 leading-relaxed">{t.desc}</div>

                            <div className="mt-4 flex items-center gap-1.5 text-blue-600 text-xs font-black uppercase tracking-wider opacity-0 group-hover:opacity-100 transition-all">
                                Pilih Tipe Ini <ArrowRight size={14} />
                            </div>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default EOffice;
