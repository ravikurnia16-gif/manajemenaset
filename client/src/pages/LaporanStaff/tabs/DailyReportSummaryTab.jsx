import { useState, useEffect, useCallback } from 'react';
import dayjs from 'dayjs';
import {
    CheckCircle2, Clock, AlertTriangle, ArrowRight,
    Target, Layers, Calendar, Image as ImageIcon, ShieldCheck,
    History, Loader2, ChevronDown, ChevronUp
} from 'lucide-react';
import api from '../../../lib/axios';
import { getMediaUrl } from '../../../lib/media';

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

export default function DailyReportSummaryTab({
    selectedDate,
    onSelectDate,
    completedItems = [],
    inProgressItems = [],
    obstacleItems = [],
    tomorrowPlans = [],
    morningPoints = [],
    afternoonPoints = [],
    setLightboxPhoto,
    onNavigateTab
}) {
    const [historyStart, setHistoryStart] = useState(dayjs(selectedDate).subtract(29, 'day').format('YYYY-MM-DD'));
    const [historyEnd, setHistoryEnd] = useState(dayjs(selectedDate).format('YYYY-MM-DD'));
    const [historyReports, setHistoryReports] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [expandedHistoryId, setExpandedHistoryId] = useState(null);

    const fetchMyHistory = useCallback(async () => {
        setLoadingHistory(true);
        try {
            const res = await api.get('/laporan', {
                params: {
                    startDate: historyStart,
                    endDate: historyEnd
                }
            });
            const list = Array.isArray(res.data) ? res.data : (res.data?.reports || []);
            setHistoryReports(list);
        } catch (err) {
            console.error('Failed to fetch report history:', err);
        } finally {
            setLoadingHistory(false);
        }
    }, [historyStart, historyEnd]);

    useEffect(() => {
        fetchMyHistory();
    }, [fetchMyHistory]);

    const done = cleanList(completedItems);
    const inProg = cleanList(inProgressItems);
    const obstacles = cleanList(obstacleItems);
    const plans = cleanList(tomorrowPlans);
    const legacyMorning = cleanList(morningPoints, 'text');
    const legacyAfternoon = cleanList(afternoonPoints, 'text');

    const totalCount =
        done.length +
        inProg.length +
        obstacles.length +
        plans.length +
        legacyMorning.length +
        legacyAfternoon.length;

    const renderPhotoRow = (photos) => {
        if (!Array.isArray(photos) || photos.length === 0) return null;
        return (
            <div className="flex flex-wrap gap-1.5 mt-2">
                {photos.map((p, idx) => {
                    const url = getMediaUrl(typeof p === 'string' ? p : p?.url);
                    if (!url) return null;
                    return (
                        <button
                            key={idx}
                            type="button"
                            onClick={() => setLightboxPhoto && setLightboxPhoto(url)}
                            className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 hover:ring-2 hover:ring-blue-400 cursor-pointer bg-slate-100"
                            title="Lihat Foto"
                        >
                            <img src={url} alt="Bukti" className="w-full h-full object-cover" />
                        </button>
                    );
                })}
            </div>
        );
    };

    const renderSection = (title, items, badgeClass, IconComponent, emptyText) => {
        if (items.length === 0) return null;
        return (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span className={`p-1.5 rounded-xl ${badgeClass}`}>
                            <IconComponent size={16} />
                        </span>
                        <h3 className="text-sm font-black text-slate-800">{title}</h3>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                        {items.length} item
                    </span>
                </div>
                <div className="space-y-2.5">
                    {items.map((item, idx) => (
                        <div
                            key={item.id || item.sourceKey || idx}
                            className="p-3 rounded-xl bg-slate-50/80 border border-slate-100"
                        >
                            <div className="flex items-start justify-between gap-2">
                                <p className="text-xs sm:text-sm font-bold text-slate-800 leading-snug">
                                    {item.title || item.text || emptyText}
                                </p>
                                {item.sourceType && (
                                    <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-bold shrink-0">
                                        {item.sourceType}
                                    </span>
                                )}
                            </div>
                            {item.obstacleNote && (
                                <p className="text-xs text-rose-700 mt-1">
                                    Kendala: {item.obstacleNote}
                                </p>
                            )}
                            {item.solutionNote && (
                                <p className="text-xs text-slate-600 mt-0.5">
                                    Tindak lanjut: {item.solutionNote}
                                </p>
                            )}
                            {item.targetNote && (
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Catatan: {item.targetNote}
                                </p>
                            )}
                            {renderPhotoRow(item.photos)}
                        </div>
                    ))}
                </div>
            </div>
        );
    };

    const parseMeta = (rep) => {
        if (!rep?.metadata) return {};
        if (typeof rep.metadata === 'string') {
            try {
                return JSON.parse(rep.metadata);
            } catch {
                return {};
            }
        }
        return rep.metadata || {};
    };

    return (
        <div className="space-y-5">
            {/* Info Header */}
            <div className="bg-gradient-to-r from-slate-800 to-indigo-900 text-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                    <div className="flex items-center gap-2 text-indigo-200 text-xs font-bold">
                        <Calendar size={14} />
                        <span>{dayjs(selectedDate).format('dddd, DD MMMM YYYY')}</span>
                        <span className="px-2 py-0.5 rounded-full bg-white/15 text-white text-[10px]">
                            Sinkron Otomatis
                        </span>
                    </div>
                    <h2 className="text-base sm:text-lg font-black">
                        Ringkasan Laporan Harian
                    </h2>
                    <p className="text-xs text-slate-200 max-w-2xl">
                        Setiap progres yang Anda input di <strong>Proyek Tahunan</strong> maupun <strong>Non Proyek</strong> otomatis tercatat di sini sesuai tanggal pengerjaan, sekaligus menyimpan riwayat laporan Anda.
                    </p>
                </div>
                {onNavigateTab && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => onNavigateTab('proyek-tahunan')}
                            className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all"
                        >
                            <Target size={14} /> Isi Proyek Tahunan
                        </button>
                        <button
                            type="button"
                            onClick={() => onNavigateTab('non-proyek')}
                            className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all"
                        >
                            <Layers size={14} /> Isi Non Proyek
                        </button>
                    </div>
                )}
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-4">
                    <div className="text-[11px] font-bold text-slate-500">Selesai</div>
                    <div className="text-xl font-black text-emerald-600 mt-0.5">{done.length}</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-4">
                    <div className="text-[11px] font-bold text-slate-500">Progres Berjalan</div>
                    <div className="text-xl font-black text-amber-600 mt-0.5">{inProg.length}</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-4">
                    <div className="text-[11px] font-bold text-slate-500">Kendala</div>
                    <div className="text-xl font-black text-rose-600 mt-0.5">{obstacles.length}</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-4">
                    <div className="text-[11px] font-bold text-slate-500">Rencana / Catatan</div>
                    <div className="text-xl font-black text-indigo-600 mt-0.5">
                        {plans.length + legacyMorning.length + legacyAfternoon.length}
                    </div>
                </div>
            </div>

            {totalCount === 0 ? (
                <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                        <ImageIcon size={22} />
                    </div>
                    <div className="space-y-1">
                        <h3 className="text-sm font-black text-slate-700">
                            Belum Ada Aktivitas pada {dayjs(selectedDate).format('DD MMM YYYY')}
                        </h3>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                            Pengisian laporan harian dilakukan otomatis saat Anda memperbarui progres di <strong>Proyek Tahunan</strong> atau menambah kegiatan di <strong>Non Proyek</strong>.
                        </p>
                    </div>
                </div>
            ) : (
                <div className="space-y-3">
                    {renderSection(
                        'Pekerjaan Selesai',
                        done,
                        'bg-emerald-100 text-emerald-700',
                        CheckCircle2,
                        'Aktivitas Selesai'
                    )}
                    {renderSection(
                        'Progres Berjalan',
                        inProg,
                        'bg-amber-100 text-amber-700',
                        Clock,
                        'Aktivitas Berjalan'
                    )}
                    {renderSection(
                        'Kendala Lapangan',
                        obstacles,
                        'bg-rose-100 text-rose-700',
                        AlertTriangle,
                        'Kendala'
                    )}
                    {renderSection(
                        'Rencana Lanjutan',
                        plans,
                        'bg-indigo-100 text-indigo-700',
                        ArrowRight,
                        'Rencana'
                    )}
                    {renderSection(
                        'Arsip Laporan Lama (Sesi Pagi)',
                        legacyMorning,
                        'bg-slate-100 text-slate-700',
                        ShieldCheck,
                        'Catatan Pagi'
                    )}
                    {renderSection(
                        'Arsip Laporan Lama (Sesi Siang)',
                        legacyAfternoon,
                        'bg-slate-100 text-slate-700',
                        ShieldCheck,
                        'Catatan Siang'
                    )}
                </div>
            )}

            {/* RIWAYAT LAPORAN SAYA */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                        <span className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
                            <History size={18} />
                        </span>
                        <div>
                            <h3 className="text-sm font-black text-slate-800">
                                Riwayat Laporan Harian Saya ({historyReports.length})
                            </h3>
                            <p className="text-[11px] text-slate-500">
                                Lihat seluruh catatan laporan Anda sebelumnya (termasuk arsip laporan lama).
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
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

                {loadingHistory ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-xs font-semibold text-slate-400">
                        <Loader2 size={18} className="animate-spin text-indigo-600" />
                        Memuat riwayat laporan...
                    </div>
                ) : historyReports.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                        Belum ada riwayat laporan pada rentang tanggal ini.
                    </div>
                ) : (
                    <div className="space-y-2.5">
                        {historyReports.map((rep) => {
                            const meta = parseMeta(rep);
                            const rDone = cleanList(meta.completedItems);
                            const rProg = cleanList(meta.inProgressItems);
                            const rObs = cleanList(meta.obstacleItems);
                            const rPlan = cleanList(meta.tomorrowPlans);
                            const rMorning = cleanList(meta.morningPoints, 'text');
                            const rAfternoon = cleanList(meta.afternoonPoints, 'text');
                            const repDateStr = dayjs(rep.date).format('YYYY-MM-DD');
                            const isSelected = repDateStr === selectedDate;
                            const isExpanded = expandedHistoryId === rep.id;

                            return (
                                <div
                                    key={rep.id}
                                    className={`rounded-xl border transition-all ${
                                        isSelected
                                            ? 'border-indigo-300 bg-indigo-50/40'
                                            : 'border-slate-200 bg-slate-50/60'
                                    }`}
                                >
                                    <div className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                        <div className="space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-xs font-black text-slate-800">
                                                    {dayjs(rep.date).format('dddd, DD MMM YYYY')}
                                                </span>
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
                                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                                                <span>Selesai: <b>{rDone.length}</b></span>
                                                <span>•</span>
                                                <span>Proses: <b>{rProg.length}</b></span>
                                                <span>•</span>
                                                <span>Kendala: <b>{rObs.length}</b></span>
                                                {(rMorning.length > 0 || rAfternoon.length > 0) && (
                                                    <>
                                                        <span>•</span>
                                                        <span>Arsip Lama: <b>{rMorning.length + rAfternoon.length}</b></span>
                                                    </>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                            {onSelectDate && (
                                                <button
                                                    type="button"
                                                    onClick={() => onSelectDate(repDateStr)}
                                                    className="px-2.5 py-1.5 bg-white hover:bg-indigo-50 border border-slate-200 text-indigo-700 rounded-lg text-[11px] font-bold cursor-pointer"
                                                >
                                                    Buka Tanggal
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => setExpandedHistoryId(isExpanded ? null : rep.id)}
                                                className="px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                            >
                                                {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                                {isExpanded ? 'Tutup' : 'Detail'}
                                            </button>
                                        </div>
                                    </div>

                                    {isExpanded && (
                                        <div className="px-3 pb-3 pt-2 border-t border-slate-200/70 space-y-2 text-xs text-slate-700 bg-white/80 rounded-b-xl">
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
                                            {(rMorning.length > 0 || rAfternoon.length > 0) && (
                                                <div>
                                                    <div className="font-bold text-slate-600">Arsip Sesi Pagi / Siang:</div>
                                                    <ul className="list-disc pl-4 space-y-0.5">
                                                        {[...rMorning, ...rAfternoon].map((it, i) => <li key={i}>{it.text || it.title}</li>)}
                                                    </ul>
                                                </div>
                                            )}
                                            {rDone.length === 0 && rProg.length === 0 && rObs.length === 0 && rPlan.length === 0 && rMorning.length === 0 && rAfternoon.length === 0 && rep.content && (
                                                <p className="whitespace-pre-line text-slate-600">{rep.content}</p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
