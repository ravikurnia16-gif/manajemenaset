import { useState, useEffect, useCallback } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
    CalendarClock, Plus, Search, CheckCircle2, AlertTriangle, Clock,
    Download, Edit2, Trash2, X, RefreshCw, Target, Check
} from 'lucide-react';
import api from '../../lib/axios';

const formatDate = (val) => {
    if (!val) return '-';
    return new Date(val).toLocaleDateString('id-ID', {
        day: '2-digit', month: 'short', year: 'numeric'
    });
};

const getDefaultTargetDate = (acYear) => {
    const parts = String(acYear || '').split('/');
    const endYr = parseInt(parts[1], 10) || (parseInt(parts[0], 10) ? parseInt(parts[0], 10) + 1 : new Date().getFullYear() + 1);
    return `${endYr}-06-25`;
};

const TIMELINESS_BADGE = {
    ON_TIME: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    LATE: 'bg-red-100 text-red-700 border-red-200',
    OVERDUE: 'bg-orange-100 text-orange-800 border-orange-200',
    IN_PROGRESS: 'bg-sky-100 text-sky-700 border-sky-200',
    CANCELLED: 'bg-slate-100 text-slate-500 border-slate-200'
};

export default function SpmbProcurementPage() {
    const curYear = new Date().getFullYear();
    const defaultAcYear = `${curYear}/${curYear + 1}`;

    const [items, setItems] = useState([]);
    const [units, setUnits] = useState([]);
    const [academicYears, setAcademicYears] = useState([defaultAcYear]);
    const [kpi, setKpi] = useState({
        totalAll: 0,
        totalActive: 0,
        completedCount: 0,
        onTimeCount: 0,
        lateCount: 0,
        overdueCount: 0,
        inProgressCount: 0,
        onTimePercent: 0
    });
    const [loading, setLoading] = useState(true);

    // Filters
    const [academicYear, setAcademicYear] = useState(defaultAcYear);
    const [timelinessFilter, setTimelinessFilter] = useState('ALL');
    const [search, setSearch] = useState('');

    // Modal state
    const [showModal, setShowModal] = useState(false);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({});
    const [completeModal, setCompleteModal] = useState(null);
    const [toast, setToast] = useState(null);

    const currentUser = (() => {
        try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
    })();
    const canEditSpmb =
        ['SUPER_ADMIN', 'ADMIN_ASET'].includes(currentUser.role) ||
        (currentUser.position || '').toLowerCase().includes('kepala bidang sarana');

    const showToast = (message, type = 'success') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 3500);
    };

    const fetchList = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/spmb-procurements', {
                params: {
                    academicYear,
                    timeliness: timelinessFilter,
                    search: search.trim() || undefined
                }
            });
            setItems(res.data?.items || []);
            if (Array.isArray(res.data?.academicYears) && res.data.academicYears.length > 0) {
                setAcademicYears(res.data.academicYears);
            }
            if (res.data?.kpi) setKpi(res.data.kpi);
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal memuat pemantauan pengadaan SPMB.', 'error');
        } finally {
            setLoading(false);
        }
    }, [academicYear, timelinessFilter, search]);

    useEffect(() => {
        fetchList();
    }, [fetchList]);

    useEffect(() => {
        api.get('/master/units')
            .then((res) => setUnits(Array.isArray(res.data) ? res.data : []))
            .catch(() => {});
    }, []);

    const openCreateModal = () => {
        const acYr = academicYear === 'ALL' ? defaultAcYear : academicYear;
        setForm({
            academicYear: acYr,
            unitName: 'Semua Unit Pendidikan',
            itemName: '',
            quantity: 1,
            unitLabel: 'paket',
            orderDate: new Date().toISOString().split('T')[0],
            targetDate: getDefaultTargetDate(acYr),
            actualDate: '',
            progressPercent: 0
        });
        setShowModal(true);
    };

    const openEditModal = (row) => {
        setForm({
            id: row.id,
            academicYear: row.academicYear,
            unitName: row.unitName || 'Semua Unit Pendidikan',
            itemName: row.itemName,
            quantity: row.quantity || 1,
            unitLabel: row.unitLabel || 'paket',
            orderDate: row.orderDate ? new Date(row.orderDate).toISOString().split('T')[0] : '',
            targetDate: row.targetDate ? new Date(row.targetDate).toISOString().split('T')[0] : getDefaultTargetDate(row.academicYear),
            actualDate: row.actualDate ? new Date(row.actualDate).toISOString().split('T')[0] : '',
            progressPercent: row.progressPercent ?? (row.status === 'SELESAI' ? 100 : 0)
        });
        setShowModal(true);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            if (form.id) {
                await api.put(`/spmb-procurements/${form.id}`, form);
                showToast('Data pengadaan SPMB diperbarui.');
            } else {
                await api.post('/spmb-procurements', form);
                showToast('Pengadaan SPMB baru ditambahkan.');
            }
            setShowModal(false);
            fetchList();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal menyimpan data.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleMarkComplete = async (e) => {
        e.preventDefault();
        if (!completeModal) return;
        setSaving(true);
        try {
            await api.post(`/spmb-procurements/${completeModal.item.id}/complete`, {
                actualDate: completeModal.actualDate
            });
            showToast('Pengadaan SPMB ditandai Selesai (100%).');
            setCompleteModal(null);
            fetchList();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal menandai selesai.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (row) => {
        if (!window.confirm(`Hapus pengadaan "${row.itemName}"?`)) return;
        try {
            await api.delete(`/spmb-procurements/${row.id}`);
            showToast('Data berhasil dihapus.');
            fetchList();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal menghapus data.', 'error');
        }
    };

    const handleExportPdf = () => {
        const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.text(`LAPORAN KPI KETEPATAN WAKTU PENGADAAN SPMB (${academicYear === 'ALL' ? 'Semua Tahun' : academicYear})`, 14, 16);
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.text(
            `Ketepatan Waktu: ${kpi.onTimePercent}% (${kpi.onTimeCount} Tepat Waktu dari ${kpi.totalActive} Total Aktif) • Terlambat: ${kpi.lateCount} • Lewat Target: ${kpi.overdueCount} • Dicetak: ${new Date().toLocaleString('id-ID')}`,
            14,
            22
        );

        autoTable(doc, {
            startY: 28,
            head: [['Tahun Ajaran', 'Nama Pengadaan', 'Unit Pemesan', 'Jumlah', 'Tgl Mulai', 'Target Selesai', 'Tgl Realisasi', 'Progres (%)', 'Ketepatan Waktu']],
            body: items.map((it) => [
                it.academicYear,
                it.itemName,
                it.unitName || 'Semua Unit Pendidikan',
                `${it.quantity || 1} ${it.unitLabel || 'paket'}`,
                formatDate(it.orderDate),
                formatDate(it.targetDate),
                formatDate(it.actualDate),
                `${it.progressPercent ?? (it.status === 'SELESAI' ? 100 : 0)}%`,
                it.label
            ]),
            styles: { fontSize: 8.5 },
            headStyles: { fillColor: [30, 64, 175] }
        });

        doc.save(`KPI_Pengadaan_SPMB_${String(academicYear).replace('/', '-')}.pdf`);
    };

    return (
        <div className="space-y-6 pb-10">
            {toast && (
                <div
                    className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-xl border text-xs sm:text-sm font-bold flex items-center gap-2 ${
                        toast.type === 'error'
                            ? 'bg-red-600 text-white border-red-700'
                            : 'bg-emerald-600 text-white border-emerald-700'
                    }`}
                >
                    {toast.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
                    <span>{toast.message}</span>
                </div>
            )}

            {/* Header */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 mb-2">
                        <CalendarClock size={13} /> Pemantauan Mandiri KPI Pengadaan SPMB
                    </div>
                    <h1 className="text-2xl font-extrabold text-slate-900">Ketepatan Waktu Pengadaan SPMB</h1>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">
                        Target selesai default setiap <strong>25 Juni</strong> per tahun ajaran • Rumus KPI: <strong>(Selesai Tepat Waktu ÷ Total Pengadaan) × 100%</strong>.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    <button
                        type="button"
                        onClick={handleExportPdf}
                        disabled={items.length === 0}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 disabled:opacity-50"
                    >
                        <Download size={15} /> Export PDF
                    </button>
                    {canEditSpmb && (
                        <button
                            type="button"
                            onClick={openCreateModal}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shadow-sm"
                        >
                            <Plus size={16} /> Tambah Pengadaan SPMB
                        </button>
                    )}
                </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-5 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase text-blue-100">KPI Ketepatan Waktu</span>
                        <Target size={20} className="text-blue-200" />
                    </div>
                    <div className="text-3xl font-black mt-2">{kpi.onTimePercent}%</div>
                    <p className="text-xs text-blue-100 mt-1">
                        {kpi.onTimeCount} tepat waktu dari {kpi.totalActive} proyek
                    </p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm border-l-4 border-l-emerald-500">
                    <div className="text-xs font-bold text-slate-500 uppercase">Selesai Tepat Waktu</div>
                    <div className="text-3xl font-black text-emerald-700 mt-2">{kpi.onTimeCount}</div>
                    <p className="text-xs text-slate-400 mt-1">Realisasi ≤ Target (25 Juni)</p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm border-l-4 border-l-red-500">
                    <div className="text-xs font-bold text-slate-500 uppercase">Terlambat / Lewat Target</div>
                    <div className="text-3xl font-black text-red-600 mt-2">{kpi.lateCount + kpi.overdueCount}</div>
                    <p className="text-xs text-slate-400 mt-1">
                        {kpi.lateCount} selesai telat • {kpi.overdueCount} lewat target
                    </p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm border-l-4 border-l-sky-500">
                    <div className="text-xs font-bold text-slate-500 uppercase">Dalam Proses</div>
                    <div className="text-3xl font-black text-sky-700 mt-2">{kpi.inProgressCount}</div>
                    <p className="text-xs text-slate-400 mt-1">Masih dalam batas waktu target</p>
                </div>
            </div>

            {/* Filter & Table Card */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            value={academicYear}
                            onChange={(e) => setAcademicYear(e.target.value)}
                            className="px-3 py-2 text-xs font-bold bg-white border border-slate-200 rounded-xl outline-none"
                        >
                            <option value="ALL">Semua Tahun Ajaran</option>
                            {academicYears.map((yr) => (
                                <option key={yr} value={yr}>TA {yr}</option>
                            ))}
                        </select>
                        <select
                            value={timelinessFilter}
                            onChange={(e) => setTimelinessFilter(e.target.value)}
                            className="px-3 py-2 text-xs font-bold bg-white border border-slate-200 rounded-xl outline-none"
                        >
                            <option value="ALL">Semua Status Waktu</option>
                            <option value="ON_TIME">Tepat Waktu</option>
                            <option value="LATE">Selesai Terlambat</option>
                            <option value="OVERDUE">Lewat Target</option>
                            <option value="IN_PROGRESS">Dalam Proses</option>
                        </select>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto">
                        <div className="relative flex-1 sm:w-64">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Cari nama pengadaan..."
                                className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={fetchList}
                            className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                            title="Muat ulang"
                        >
                            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
                        </button>
                    </div>
                </div>

                {loading ? (
                    <div className="p-12 text-center text-xs text-slate-400">Memuat data pengadaan SPMB...</div>
                ) : items.length === 0 ? (
                    <div className="p-12 text-center space-y-2">
                        <Clock size={34} className="mx-auto text-slate-300" />
                        <h3 className="text-sm font-bold text-slate-700">Belum ada data pengadaan SPMB</h3>
                        <p className="text-xs text-slate-400">Klik "Tambah Pengadaan SPMB" untuk mencatat proyek pengadaan dan target 25 Juni.</p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                            <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                                <tr>
                                    <th className="px-4 py-3">Nama Pengadaan</th>
                                    <th className="px-4 py-3">Unit Pemesan</th>
                                    <th className="px-4 py-3">Jumlah</th>
                                    <th className="px-4 py-3">Tahun Ajaran</th>
                                    <th className="px-4 py-3">Tgl Mulai</th>
                                    <th className="px-4 py-3">Target Selesai</th>
                                    <th className="px-4 py-3">Tgl Realisasi</th>
                                    <th className="px-4 py-3">Progres Proyek</th>
                                    <th className="px-4 py-3">Ketepatan Waktu</th>
                                    {canEditSpmb && <th className="px-4 py-3 text-right">Aksi</th>}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {items.map((it) => {
                                    const pct = it.progressPercent ?? (it.status === 'SELESAI' ? 100 : 0);
                                    return (
                                        <tr key={it.id} className="hover:bg-slate-50/70">
                                            <td className="px-4 py-3 font-bold text-slate-900 text-sm">{it.itemName}</td>
                                            <td className="px-4 py-3 font-semibold text-slate-700">{it.unitName || 'Semua Unit Pendidikan'}</td>
                                            <td className="px-4 py-3 font-bold text-slate-800 whitespace-nowrap">{it.quantity || 1} {it.unitLabel || 'paket'}</td>
                                            <td className="px-4 py-3 font-semibold text-slate-700">TA {it.academicYear}</td>
                                            <td className="px-4 py-3 text-slate-600">{formatDate(it.orderDate)}</td>
                                            <td className="px-4 py-3 font-bold text-slate-800">{formatDate(it.targetDate)}</td>
                                            <td className="px-4 py-3 font-semibold text-slate-700">
                                                {it.actualDate ? formatDate(it.actualDate) : <span className="text-slate-400 italic">-</span>}
                                            </td>
                                            <td className="px-4 py-3 w-44">
                                                <div className="flex items-center gap-2">
                                                    <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                                        <div
                                                            className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-500' : 'bg-blue-600'}`}
                                                            style={{ width: `${pct}%` }}
                                                        />
                                                    </div>
                                                    <span className="font-black text-slate-800 w-9 text-right">{pct}%</span>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-extrabold border ${TIMELINESS_BADGE[it.timeliness] || TIMELINESS_BADGE.IN_PROGRESS}`}>
                                                    {it.label}
                                                </span>
                                            </td>
                                            {canEditSpmb && (
                                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1.5">
                                                        {it.status !== 'SELESAI' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setCompleteModal({ item: it, actualDate: new Date().toISOString().split('T')[0] })}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 font-bold"
                                                                title="Tandai Selesai 100%"
                                                            >
                                                                <Check size={13} /> Selesai
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => openEditModal(it)}
                                                            className="p-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100"
                                                            title="Edit"
                                                        >
                                                            <Edit2 size={14} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDelete(it)}
                                                            className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100"
                                                            title="Hapus"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>
                                                </td>
                                            )}
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Modal Tambah / Edit Pengadaan SPMB (Minimal & Terfokus) */}
            {showModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <form
                        onSubmit={handleSubmit}
                        className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150"
                    >
                        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
                            <div>
                                <div className="text-[11px] font-bold uppercase text-slate-300">Pemantauan Pengadaan SPMB</div>
                                <h3 className="text-base font-extrabold">{form.id ? 'Edit Pengadaan SPMB' : 'Tambah Pengadaan SPMB'}</h3>
                            </div>
                            <button type="button" onClick={() => setShowModal(false)} className="p-1.5 hover:bg-white/15 rounded-lg">
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-5 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Tahun Ajaran *</label>
                                <input
                                    type="text"
                                    required
                                    value={form.academicYear || ''}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        setForm((p) => ({
                                            ...p,
                                            academicYear: val,
                                            targetDate: /^\d{4}\/\d{4}$/.test(val.trim())
                                                ? getDefaultTargetDate(val.trim())
                                                : p.targetDate
                                        }));
                                    }}
                                    placeholder="2026/2027"
                                    className="w-full px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Nama Pengadaan *</label>
                                <input
                                    type="text"
                                    required
                                    value={form.itemName || ''}
                                    onChange={(e) => setForm((p) => ({ ...p, itemName: e.target.value }))}
                                    placeholder="Contoh: Pengadaan Seragam SPMB 2026/2027"
                                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
                                />
                            </div>

                            <div className="grid grid-cols-12 gap-2.5">
                                <div className="col-span-6">
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Unit yang Memesan *</label>
                                    <select
                                        value={form.unitName || 'Semua Unit Pendidikan'}
                                        onChange={(e) => setForm((p) => ({ ...p, unitName: e.target.value }))}
                                        className="w-full px-2.5 py-2 text-xs font-semibold border border-slate-300 rounded-xl bg-white"
                                    >
                                        <option value="Semua Unit Pendidikan">Semua Unit Pendidikan</option>
                                        {units.map((u) => (
                                            <option key={u.id} value={u.name}>{u.name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="col-span-3">
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Jumlah *</label>
                                    <input
                                        type="number"
                                        min="1"
                                        required
                                        value={form.quantity ?? 1}
                                        onChange={(e) => setForm((p) => ({ ...p, quantity: e.target.value }))}
                                        className="w-full px-2.5 py-2 text-xs font-bold border border-slate-300 rounded-xl"
                                    />
                                </div>
                                <div className="col-span-3">
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Satuan</label>
                                    <input
                                        type="text"
                                        value={form.unitLabel || 'paket'}
                                        onChange={(e) => setForm((p) => ({ ...p, unitLabel: e.target.value }))}
                                        placeholder="paket / pcs"
                                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-xl"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2.5 p-3 rounded-xl bg-blue-50/70 border border-blue-200">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Tanggal Mulai</label>
                                    <input
                                        type="date"
                                        value={form.orderDate || ''}
                                        onChange={(e) => setForm((p) => ({ ...p, orderDate: e.target.value }))}
                                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-blue-900 mb-1">Target Selesai *</label>
                                    <input
                                        type="date"
                                        required
                                        value={form.targetDate || ''}
                                        onChange={(e) => setForm((p) => ({ ...p, targetDate: e.target.value }))}
                                        className="w-full px-2 py-1.5 text-xs border border-blue-300 rounded-lg bg-white font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-emerald-900 mb-1">Tgl Realisasi</label>
                                    <input
                                        type="date"
                                        value={form.actualDate || ''}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setForm((p) => ({
                                                ...p,
                                                actualDate: val,
                                                progressPercent: val ? 100 : p.progressPercent
                                            }));
                                        }}
                                        className="w-full px-2 py-1.5 text-xs border border-emerald-300 rounded-lg bg-white"
                                    />
                                </div>
                            </div>

                            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                                <div className="flex items-center justify-between">
                                    <label className="text-xs font-bold text-slate-700">Persentase Proyek Pengadaan (%)</label>
                                    <div className="flex items-center gap-1">
                                        <input
                                            type="number"
                                            min="0"
                                            max="100"
                                            value={form.progressPercent ?? 0}
                                            onChange={(e) => {
                                                const v = Math.min(100, Math.max(0, parseInt(e.target.value || 0, 10)));
                                                setForm((p) => ({
                                                    ...p,
                                                    progressPercent: v,
                                                    actualDate: v >= 100 && !p.actualDate ? new Date().toISOString().split('T')[0] : p.actualDate
                                                }));
                                            }}
                                            className="w-16 px-2 py-1 text-xs font-black text-right border border-slate-300 rounded-lg bg-white"
                                        />
                                        <span className="text-xs font-bold text-slate-600">%</span>
                                    </div>
                                </div>
                                <input
                                    type="range"
                                    min="0"
                                    max="100"
                                    value={form.progressPercent ?? 0}
                                    onChange={(e) => {
                                        const v = parseInt(e.target.value, 10);
                                        setForm((p) => ({
                                            ...p,
                                            progressPercent: v,
                                            actualDate: v >= 100 && !p.actualDate ? new Date().toISOString().split('T')[0] : p.actualDate
                                        }));
                                    }}
                                    className="w-full accent-blue-600 cursor-pointer"
                                />
                            </div>
                        </div>

                        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setShowModal(false)}
                                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="px-5 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl disabled:opacity-50"
                            >
                                {saving ? 'Menyimpan...' : 'Simpan'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Modal Tandai Selesai Cepat */}
            {completeModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <form
                        onSubmit={handleMarkComplete}
                        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-150"
                    >
                        <div className="px-5 py-4 bg-emerald-600 text-white flex items-center justify-between">
                            <div>
                                <div className="text-[11px] font-bold uppercase text-emerald-100">Konfirmasi Selesai (100%)</div>
                                <h3 className="text-sm font-extrabold line-clamp-1">{completeModal.item.itemName}</h3>
                            </div>
                            <button type="button" onClick={() => setCompleteModal(null)} className="p-1.5 hover:bg-white/15 rounded-lg">
                                <X size={18} />
                            </button>
                        </div>
                        <div className="p-5 space-y-3">
                            <div className="text-xs text-slate-600">
                                Target selesai: <strong className="text-slate-900">{formatDate(completeModal.item.targetDate)}</strong>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal Realisasi *</label>
                                <input
                                    type="date"
                                    required
                                    value={completeModal.actualDate}
                                    onChange={(e) => setCompleteModal((p) => ({ ...p, actualDate: e.target.value }))}
                                    className="w-full px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl"
                                />
                            </div>
                        </div>
                        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setCompleteModal(null)}
                                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl disabled:opacity-50"
                            >
                                {saving ? 'Menyimpan...' : 'Tandai Selesai'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
