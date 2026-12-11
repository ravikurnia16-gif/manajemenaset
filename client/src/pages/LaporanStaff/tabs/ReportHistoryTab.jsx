import { useState, useEffect, useCallback, useMemo } from 'react';
import dayjs from 'dayjs';
import {
    History, Loader2, ChevronDown, ChevronUp, Edit3, Save, X, Calendar, User
} from 'lucide-react';
import api from '../../../lib/axios';

function cleanList(items = [], checkField = 'title') {
    if (!Array.isArray(items)) return [];
    return items.filter(
        (item) =>
            item &&
            ((item[checkField] && String(item[checkField]).trim() !== '') ||
                (item.text && String(item.text).trim() !== '') ||
                (item.obstacleNote && String(item.obstacleNote).trim() !== '') ||
                (Array.isArray(item.photos) && item.photos.length > 0))
    );
}

function parseMeta(rep) {
    if (!rep?.metadata) return {};
    if (typeof rep.metadata === 'string') {
        try {
            return JSON.parse(rep.metadata);
        } catch {
            return {};
        }
    }
    return rep.metadata || {};
}

export default function ReportHistoryTab({ onOpenDate, isKabid = false, user = {} }) {
    const [historyStart, setHistoryStart] = useState(dayjs().subtract(29, 'day').format('YYYY-MM-DD'));
    const [historyEnd, setHistoryEnd] = useState(dayjs().format('YYYY-MM-DD'));
    const [reports, setReports] = useState([]);
    const [staffFilter, setStaffFilter] = useState('ALL');
    const [loading, setLoading] = useState(false);
    const [expandedId, setExpandedId] = useState(null);

    // Edit-only state for an existing report (no create new report)
    const [editingReport, setEditingReport] = useState(null);
    const [editForm, setEditForm] = useState({
        completedItems: [],
        inProgressItems: [],
        obstacleItems: [],
        tomorrowPlans: []
    });
    const [savingEdit, setSavingEdit] = useState(false);

    const fetchHistory = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/laporan', {
                params: {
                    startDate: historyStart,
                    endDate: historyEnd
                }
            });
            const list = Array.isArray(res.data) ? res.data : (res.data?.reports || []);
            setReports(list);
        } catch (err) {
            console.error('Failed to fetch report history:', err);
        } finally {
            setLoading(false);
        }
    }, [historyStart, historyEnd]);

    useEffect(() => {
        fetchHistory();
    }, [fetchHistory]);

    const reporterOptions = useMemo(() => {
        if (!isKabid) return [];
        const map = new Map();
        reports.forEach((rep) => {
            const uid = rep.userId || rep.user?.id;
            if (!uid) return;
            if (!map.has(String(uid))) {
                map.set(String(uid), {
                    id: String(uid),
                    name: rep.user?.name || rep.user?.username || `User #${uid}`,
                    position: rep.user?.position || ''
                });
            }
        });
        return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    }, [reports, isKabid]);

    const visibleReports = useMemo(() => {
        if (!isKabid) {
            if (!user?.id) return reports;
            return reports.filter((rep) => Number(rep.userId || rep.user?.id) === Number(user.id));
        }
        if (staffFilter === 'ALL') return reports;
        return reports.filter((rep) => String(rep.userId || rep.user?.id) === String(staffFilter));
    }, [reports, isKabid, user?.id, staffFilter]);

    const openEditModal = (rep) => {
        const meta = parseMeta(rep);
        setEditingReport(rep);
        setEditForm({
            completedItems: cleanList(meta.completedItems).map((it) => ({ ...it })),
            inProgressItems: cleanList(meta.inProgressItems).map((it) => ({ ...it })),
            obstacleItems: cleanList(meta.obstacleItems).map((it) => ({ ...it })),
            tomorrowPlans: cleanList(meta.tomorrowPlans).map((it) => ({ ...it }))
        });
    };

    const handleItemChange = (section, idx, field, val) => {
        setEditForm((prev) => {
            const nextList = [...(prev[section] || [])];
            nextList[idx] = { ...nextList[idx], [field]: val };
            return { ...prev, [section]: nextList };
        });
    };

    const handleSaveEdit = async (e) => {
        e.preventDefault();
        if (!editingReport || savingEdit) return;
        setSavingEdit(true);
        try {
            await api.put(`/laporan/${editingReport.id}/edit-existing`, editForm);
            setEditingReport(null);
            await fetchHistory();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan perubahan laporan.');
        } finally {
            setSavingEdit(false);
        }
    };

    const renderEditSection = (title, sectionKey, items, field = 'title') => {
        if (!items || items.length === 0) return null;
        return (
            <div className="space-y-2">
                <h4 className="text-xs font-black text-slate-700 uppercase tracking-wide">{title}</h4>
                <div className="space-y-2">
                    {items.map((it, idx) => (
                        <div key={idx} className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                            <input
                                type="text"
                                value={it[field] || it.text || ''}
                                onChange={(e) => handleItemChange(sectionKey, idx, it[field] !== undefined ? field : 'text', e.target.value)}
                                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            {it.obstacleNote !== undefined && (
                                <input
                                    type="text"
                                    value={it.obstacleNote || ''}
                                    onChange={(e) => handleItemChange(sectionKey, idx, 'obstacleNote', e.target.value)}
                                    placeholder="Catatan kendala..."
                                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-rose-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                            )}
                        </div>
                    ))}
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-4">
            {/* Header Filter */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600">
                        <History size={20} />
                    </span>
                    <div>
                        <h2 className="text-base font-black text-slate-800">
                            {isKabid ? `Riwayat Laporan Tim (${visibleReports.length})` : `Riwayat Laporan Saya (${visibleReports.length})`}
                        </h2>
                        <p className="text-xs text-slate-500">
                            {isKabid
                                ? 'Menampilkan arsip & riwayat laporan harian seluruh tim beserta nama pelapor. Anda dapat memantau maupun mengedit laporan yang sudah ada.'
                                : 'Menampilkan arsip & riwayat laporan harian Anda. Anda hanya dapat mengedit laporan yang sudah ada (laporan baru terbentuk otomatis dari Proyek & Non Proyek).'}
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {isKabid && reporterOptions.length > 0 && (
                        <select
                            value={staffFilter}
                            onChange={(e) => setStaffFilter(e.target.value)}
                            className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
                        >
                            <option value="ALL">Semua Pelapor ({reporterOptions.length})</option>
                            {reporterOptions.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                    {opt.name}{opt.position ? ` — ${opt.position}` : ''}
                                </option>
                            ))}
                        </select>
                    )}
                    <Calendar size={14} className="text-slate-400" />
                    <input
                        type="date"
                        value={historyStart}
                        onChange={(e) => setHistoryStart(e.target.value)}
                        className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
                    />
                    <span className="text-xs text-slate-400 font-bold">s/d</span>
                    <input
                        type="date"
                        value={historyEnd}
                        onChange={(e) => setHistoryEnd(e.target.value)}
                        className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
                    />
                </div>
            </div>

            {/* List */}
            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 flex items-center justify-center gap-2 text-xs font-semibold text-slate-400">
                    <Loader2 size={20} className="animate-spin text-indigo-600" />
                    Memuat riwayat laporan...
                </div>
            ) : visibleReports.length === 0 ? (
                <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-500">
                    Belum ada riwayat laporan pada rentang tanggal ini.
                </div>
            ) : (
                <div className="space-y-2.5">
                    {visibleReports.map((rep) => {
                        const meta = parseMeta(rep);
                        const rDone = cleanList(meta.completedItems);
                        const rProg = cleanList(meta.inProgressItems);
                        const rObs = cleanList(meta.obstacleItems);
                        const rPlan = cleanList(meta.tomorrowPlans);
                        const repDateStr = dayjs(rep.date).format('YYYY-MM-DD');
                        const isExpanded = expandedId === rep.id;
                        const hasEditableItems = rDone.length + rProg.length + rObs.length + rPlan.length > 0;

                        return (
                            <div key={rep.id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                                <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                    <div className="space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-sm font-black text-slate-800">
                                                {dayjs(rep.date).format('dddd, DD MMM YYYY')}
                                            </span>
                                            {isKabid && (
                                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                    <User size={11} />
                                                    <span>{rep.user?.name || rep.user?.username || 'Staf'}</span>
                                                    {rep.user?.position && (
                                                        <span className="text-[10px] font-semibold text-indigo-500">
                                                            ({rep.user.position})
                                                        </span>
                                                    )}
                                                </span>
                                            )}
                                            {rep.verificationStatus && (
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                    rep.verificationStatus === 'APPROVED' || rep.verificationStatus === 'VERIFIED'
                                                        ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                                        : 'bg-amber-100 text-amber-800 border-amber-200'
                                                }`}>
                                                    {rep.verificationStatus}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                                            <span>Selesai: <b>{rDone.length}</b></span>
                                            <span>•</span>
                                            <span>Proses: <b>{rProg.length}</b></span>
                                            <span>•</span>
                                            <span>Kendala: <b>{rObs.length}</b></span>
                                            <span>•</span>
                                            <span>Rencana: <b>{rPlan.length}</b></span>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                        {hasEditableItems && (
                                            <button
                                                type="button"
                                                onClick={() => openEditModal(rep)}
                                                className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                            >
                                                <Edit3 size={13} /> Edit
                                            </button>
                                        )}
                                        {onOpenDate && (
                                            <button
                                                type="button"
                                                onClick={() => onOpenDate(repDateStr)}
                                                className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                                            >
                                                Lihat Ringkasan
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => setExpandedId(isExpanded ? null : rep.id)}
                                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                        >
                                            {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                            {isExpanded ? 'Tutup' : 'Detail'}
                                        </button>
                                    </div>
                                </div>

                                {isExpanded && (
                                    <div className="px-4 pb-4 pt-3 border-t border-slate-100 bg-slate-50/70 space-y-2 text-xs text-slate-700">
                                        {rDone.length > 0 && (
                                            <div>
                                                <div className="font-bold text-emerald-700">Selesai:</div>
                                                <ul className="list-disc pl-4 space-y-0.5">
                                                    {rDone.map((it, i) => <li key={i}>{it.title || it.text}</li>)}
                                                </ul>
                                            </div>
                                        )}
                                        {rProg.length > 0 && (
                                            <div>
                                                <div className="font-bold text-amber-700">Progres Berjalan:</div>
                                                <ul className="list-disc pl-4 space-y-0.5">
                                                    {rProg.map((it, i) => <li key={i}>{it.title || it.text}</li>)}
                                                </ul>
                                            </div>
                                        )}
                                        {rObs.length > 0 && (
                                            <div>
                                                <div className="font-bold text-rose-700">Kendala:</div>
                                                <ul className="list-disc pl-4 space-y-0.5">
                                                    {rObs.map((it, i) => <li key={i}>{it.title || it.obstacleNote}</li>)}
                                                </ul>
                                            </div>
                                        )}
                                        {rPlan.length > 0 && (
                                            <div>
                                                <div className="font-bold text-indigo-700">Rencana:</div>
                                                <ul className="list-disc pl-4 space-y-0.5">
                                                    {rPlan.map((it, i) => <li key={i}>{it.title}</li>)}
                                                </ul>
                                            </div>
                                        )}
                                        {!hasEditableItems && rep.content && (
                                            <p className="whitespace-pre-line text-slate-600">{rep.content}</p>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Modal Edit Laporan yang Sudah Ada */}
            {editingReport && (
                <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-black text-slate-800">
                                    Edit Laporan — {dayjs(editingReport.date).format('DD MMM YYYY')}
                                </h3>
                                <p className="text-[11px] text-slate-500">
                                    Hanya mengubah isi laporan yang sudah tercatat (tidak menambah laporan baru).
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setEditingReport(null)}
                                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveEdit} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
                            {renderEditSection('Pekerjaan Selesai', 'completedItems', editForm.completedItems)}
                            {renderEditSection('Progres Berjalan', 'inProgressItems', editForm.inProgressItems)}
                            {renderEditSection('Kendala Lapangan', 'obstacleItems', editForm.obstacleItems)}
                            {renderEditSection('Rencana Lanjutan', 'tomorrowPlans', editForm.tomorrowPlans)}

                            <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setEditingReport(null)}
                                    className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 cursor-pointer"
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingEdit}
                                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                    {savingEdit ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    Simpan Perubahan
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
