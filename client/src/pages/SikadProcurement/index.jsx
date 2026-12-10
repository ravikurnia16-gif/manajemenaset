import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
    RefreshCw, Search, Store, Clock, CheckCircle2, PackageCheck,
    UserCheck, AlertTriangle, Building2, ExternalLink, ChevronDown,
    ChevronUp, FlaskConical, Plus, Trash2, ArrowRight, FileText,
    ShieldCheck, Sparkles
} from 'lucide-react';
import api from '../../lib/axios';
import VendorPurchaseModal from './VendorPurchaseModal';
import FinalizeAssetModal from './FinalizeAssetModal';

const formatRp = (val) => `Rp ${(Number(val) || 0).toLocaleString('id-ID')}`;
const formatDateTime = (val) => {
    if (!val) return '-';
    return new Date(val).toLocaleString('id-ID', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
};

const STATUS_META = {
    MASUK_DARI_SIKAD: {
        label: 'Masuk dari SIKAD',
        badge: 'bg-sky-100 text-sky-800 border-sky-200',
        dot: 'bg-sky-500'
    },
    PENCARIAN_VENDOR: {
        label: 'Pencarian Vendor',
        badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
        dot: 'bg-indigo-500'
    },
    MENUNGGU_ACC_NOTA_SIKAD: {
        label: 'Menunggu ACC Nota SIKAD',
        badge: 'bg-amber-100 text-amber-800 border-amber-200',
        dot: 'bg-amber-500'
    },
    SIAP_FINALISASI_ASET: {
        label: 'Siap Finalisasi Aset',
        badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        dot: 'bg-emerald-500'
    },
    SELESAI_TERCATAT: {
        label: 'Selesai Tercatat',
        badge: 'bg-slate-100 text-slate-700 border-slate-200',
        dot: 'bg-slate-500'
    },
    DIBATALKAN: {
        label: 'Dibatalkan',
        badge: 'bg-red-100 text-red-700 border-red-200',
        dot: 'bg-red-500'
    }
};

const FILTER_TABS = [
    { key: 'ALL', label: 'Semua' },
    { key: 'MASUK_DARI_SIKAD', label: 'Masuk dari SIKAD' },
    { key: 'PENCARIAN_VENDOR', label: 'Pencarian Vendor' },
    { key: 'MENUNGGU_ACC_NOTA_SIKAD', label: 'Menunggu ACC Nota' },
    { key: 'SIAP_FINALISASI_ASET', label: 'Siap Finalisasi Aset' },
    { key: 'SELESAI_TERCATAT', label: 'Selesai Tercatat' }
];

const SikadProcurementPage = () => {
    const [procurements, setProcurements] = useState([]);
    const [counts, setCounts] = useState({ ALL: 0 });
    const [localSimAllowed, setLocalSimAllowed] = useState(false);
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [toast, setToast] = useState(null);

    // Master Data for Modals
    const [vendors, setVendors] = useState([]);
    const [categories, setCategories] = useState([]);
    const [units, setUnits] = useState([]);
    const [rooms, setRooms] = useState([]);
    const [users, setUsers] = useState([]);

    // Active Modals & Expanded Logs
    const [vendorModalProc, setVendorModalProc] = useState(null);
    const [finalizeModalProc, setFinalizeModalProc] = useState(null);
    const [expandedLogs, setExpandedLogs] = useState({});

    // Localhost Custom Simulator Form
    const [showCustomSim, setShowCustomSim] = useState(false);
    const [simBusy, setSimBusy] = useState(false);
    const [simForm, setSimForm] = useState({
        requesterNiy: '',
        title: '',
        itemName: 'AC Split 1 PK Inverter',
        spec: 'Low Watt + Jasa Pasang',
        qty: 2,
        estPrice: 4500000
    });

    const isLocalHostBrowser =
        typeof window !== 'undefined' &&
        ['localhost', '127.0.0.1'].includes(window.location.hostname);

    const showToast = (message, type = 'success') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 4500);
    };

    const fetchProcurements = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/sikad-procurements', {
                params: {
                    status: statusFilter,
                    search: search.trim() || undefined
                }
            });
            setProcurements(res.data?.procurements || []);
            setCounts(res.data?.counts || { ALL: 0 });
            setLocalSimAllowed(Boolean(res.data?.localSimAllowed));
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal memuat data pengadaan SIKAD.', 'error');
        } finally {
            setLoading(false);
        }
    }, [statusFilter, search]);

    useEffect(() => {
        fetchProcurements();
    }, [fetchProcurements]);

    useEffect(() => {
        Promise.allSettled([
            api.get('/vendors'),
            api.get('/master/categories'),
            api.get('/master/units'),
            api.get('/master/rooms'),
            api.get('/users')
        ]).then(([vRes, cRes, uRes, rRes, usrRes]) => {
            if (vRes.status === 'fulfilled') setVendors(Array.isArray(vRes.value.data) ? vRes.value.data : []);
            if (cRes.status === 'fulfilled') setCategories(Array.isArray(cRes.value.data) ? cRes.value.data : []);
            if (uRes.status === 'fulfilled') setUnits(Array.isArray(uRes.value.data) ? uRes.value.data : []);
            if (rRes.status === 'fulfilled') setRooms(Array.isArray(rRes.value.data) ? rRes.value.data : []);
            if (usrRes.status === 'fulfilled') setUsers(Array.isArray(usrRes.value.data) ? usrRes.value.data : []);
        });
    }, []);

    const handleSimulateIncomingQuick = async () => {
        setSimBusy(true);
        try {
            const res = await api.post('/sikad-procurements/dev/simulate-incoming', {});
            showToast(`Simulasi request SIKAD (${res.data?.procurement?.sikadId}) berhasil masuk!`);
            fetchProcurements();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal menjalankan simulasi SIKAD.', 'error');
        } finally {
            setSimBusy(false);
        }
    };

    const handleSimulateIncomingCustom = async (e) => {
        e.preventDefault();
        setSimBusy(true);
        try {
            const payload = {
                requesterNiy: simForm.requesterNiy.trim() || undefined,
                title: simForm.title.trim() || undefined,
                items: [
                    {
                        name: simForm.itemName.trim() || 'Barang Pengadaan SIKAD',
                        spec: simForm.spec.trim(),
                        qty: Math.max(1, parseInt(simForm.qty, 10) || 1),
                        unit: 'unit',
                        estPrice: parseFloat(simForm.estPrice) || 0,
                        fundingSource: 'Yayasan'
                    }
                ]
            };
            const res = await api.post('/sikad-procurements/dev/simulate-incoming', payload);
            showToast(`Request simulasi (${res.data?.procurement?.sikadId}) masuk dengan NIY ${res.data?.procurement?.requesterNiy}.`);
            setShowCustomSim(false);
            fetchProcurements();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal menjalankan simulasi custom.', 'error');
        } finally {
            setSimBusy(false);
        }
    };

    const handleSimulateFinanceApprove = async (proc) => {
        if (!window.confirm(`Simulasikan ACC Nota dari SIKAD Keuangan untuk ${proc.sikadId}?`)) return;
        setSimBusy(true);
        try {
            await api.post(`/sikad-procurements/${proc.id}/dev/simulate-finance-approve`, {});
            showToast(`Simulasi ACC Nota SIKAD untuk ${proc.sikadId} berhasil — sekarang Siap Finalisasi Aset!`);
            fetchProcurements();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal simulasi ACC Keuangan.', 'error');
        } finally {
            setSimBusy(false);
        }
    };

    const handleDelete = async (proc) => {
        if (!window.confirm(`Hapus data pengadaan SIKAD "${proc.sikadId} — ${proc.title}"?`)) return;
        try {
            await api.delete(`/sikad-procurements/${proc.id}`);
            showToast('Data pengadaan SIKAD berhasil dihapus.');
            fetchProcurements();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal menghapus data.', 'error');
        }
    };

    const toggleLogs = (id) => {
        setExpandedLogs((prev) => ({ ...prev, [id]: !prev[id] }));
    };

    return (
        <div className="space-y-6 pb-10">
            {/* Toast */}
            {toast && (
                <div
                    className={`fixed top-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-semibold flex items-center gap-2 ${
                        toast.type === 'error'
                            ? 'bg-red-50 text-red-800 border-red-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    }`}
                >
                    {toast.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
                    <span>{toast.message}</span>
                </div>
            )}

            {/* Header */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 mb-2">
                            <ShieldCheck size={14} /> Terintegrasi SIKAD Keuangan (Identifikasi NIY)
                        </div>
                        <h1 className="text-2xl font-extrabold text-slate-900">Pengadaan Aset (SIKAD)</h1>
                        <p className="text-sm text-slate-500 mt-1 max-w-2xl">
                            Alur pengadaan terhubung dengan SIKAD Keuangan: pengajuan & upload nota/LPJ dikerjakan Unit di SIKAD, Bidang Sarana menangani pencarian vendor, pembelian, dan finalisasi aset resmi.
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <Link
                            to="/procurements"
                            className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
                        >
                            Pengadaan Lama
                        </Link>
                        <button
                            type="button"
                            onClick={fetchProcurements}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800"
                        >
                            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Muat Ulang
                        </button>
                    </div>
                </div>

                {/* 5-Stage Workflow Visual Strip */}
                <div className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
                    {[
                        { step: '1', title: 'Masuk dari SIKAD', desc: 'Unit request & ACC di SIKAD (NIY)' },
                        { step: '2', title: 'Pencarian Vendor', desc: 'Sarpras survei & pilih vendor' },
                        { step: '3', title: 'ACC Nota di SIKAD', desc: 'Unit upload nota di SIKAD Keuangan' },
                        { step: '4', title: 'Finalisasi Aset', desc: 'Ruangan, pinjam & perawatan' },
                        { step: '5', title: 'Tercatat Resmi', desc: 'Kode AST & masuk Data Aset' }
                    ].map((s) => (
                        <div key={s.step} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70">
                            <div className="flex items-center gap-1.5 font-bold text-slate-800">
                                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] flex items-center justify-center shrink-0">
                                    {s.step}
                                </span>
                                <span className="truncate">{s.title}</span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1 leading-snug">{s.desc}</p>
                        </div>
                    ))}
                </div>
            </div>

            {/* Localhost Simulator Bar */}
            {localSimAllowed && isLocalHostBrowser && (
                <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-amber-900">
                            <FlaskConical size={18} className="text-amber-600 shrink-0" />
                            <div className="text-sm">
                                <span className="font-bold">Mode Uji Lokal (Simulator Webhook SIKAD)</span>
                                <span className="text-amber-800 ml-1.5 text-xs">
                                    — Hanya tampil di localhost untuk menguji alur SIKAD → Sarpras → ACC Nota → Finalisasi Aset.
                                </span>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                disabled={simBusy}
                                onClick={handleSimulateIncomingQuick}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
                            >
                                <Plus size={14} /> Simulasi Request Masuk SIKAD (Cepat)
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowCustomSim((v) => !v)}
                                className="px-3 py-2 text-xs font-semibold rounded-xl border border-amber-400 bg-white text-amber-900 hover:bg-amber-100"
                            >
                                {showCustomSim ? 'Tutup Form Custom' : 'Custom NIY & Item'}
                            </button>
                        </div>
                    </div>

                    {showCustomSim && (
                        <form onSubmit={handleSimulateIncomingCustom} className="grid grid-cols-1 md:grid-cols-6 gap-2.5 pt-2 border-t border-amber-200">
                            <div>
                                <label className="block text-[11px] font-semibold text-amber-900 mb-0.5">NIY Pemohon</label>
                                <select
                                    value={simForm.requesterNiy}
                                    onChange={(e) => setSimForm({ ...simForm, requesterNiy: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-amber-300 rounded-lg bg-white"
                                >
                                    <option value="">Otomatis (Sample User)</option>
                                    {users.filter((u) => u.nip || u.username).map((u) => (
                                        <option key={u.id} value={u.nip || u.username}>
                                            {u.nip || u.username} — {u.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-[11px] font-semibold text-amber-900 mb-0.5">Judul Pengajuan</label>
                                <input
                                    type="text"
                                    value={simForm.title}
                                    onChange={(e) => setSimForm({ ...simForm, title: e.target.value })}
                                    placeholder="Pengadaan Ruang Kelas"
                                    className="w-full px-2.5 py-1.5 text-xs border border-amber-300 rounded-lg bg-white"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-semibold text-amber-900 mb-0.5">Nama Barang</label>
                                <input
                                    type="text"
                                    value={simForm.itemName}
                                    onChange={(e) => setSimForm({ ...simForm, itemName: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-amber-300 rounded-lg bg-white"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-semibold text-amber-900 mb-0.5">Qty</label>
                                <input
                                    type="number"
                                    min="1"
                                    value={simForm.qty}
                                    onChange={(e) => setSimForm({ ...simForm, qty: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-amber-300 rounded-lg bg-white"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-semibold text-amber-900 mb-0.5">Est. Harga Satuan</label>
                                <input
                                    type="number"
                                    value={simForm.estPrice}
                                    onChange={(e) => setSimForm({ ...simForm, estPrice: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-amber-300 rounded-lg bg-white"
                                />
                            </div>
                            <div className="flex items-end">
                                <button
                                    type="submit"
                                    disabled={simBusy}
                                    className="w-full py-1.5 text-xs font-bold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                                >
                                    Kirim Simulasi
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            )}

            {/* Status Filter Pills + Search */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    {FILTER_TABS.map((tab) => {
                        const active = statusFilter === tab.key;
                        const countVal = counts[tab.key] || 0;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => setStatusFilter(tab.key)}
                                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all border ${
                                    active
                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                }`}
                            >
                                <span>{tab.label}</span>
                                <span
                                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${
                                        active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                                    }`}
                                >
                                    {countVal}
                                </span>
                            </button>
                        );
                    })}
                </div>
                <div className="relative w-full lg:w-72">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Cari kode SIKAD, NIY, pemohon..."
                        className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                    />
                </div>
            </div>

            {/* List */}
            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400 text-sm">
                    Memuat data pengadaan dari SIKAD...
                </div>
            ) : procurements.length === 0 ? (
                <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-2">
                    <FileText size={36} className="mx-auto text-slate-300" />
                    <h3 className="text-base font-bold text-slate-700">Belum ada pengadaan SIKAD pada tab ini</h3>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Data akan masuk otomatis begitu pengajuan dari Unit disetujui di SIKAD Keuangan (endpoint <code className="bg-slate-100 px-1.5 py-0.5 rounded">POST /api/sikad-procurements/incoming</code>).
                    </p>
                </div>
            ) : (
                <div className="space-y-4">
                    {procurements.map((proc) => {
                        const meta = STATUS_META[proc.status] || STATUS_META.MASUK_DARI_SIKAD;
                        const totalEst = (proc.items || []).reduce((s, it) => s + (Number(it.estPrice) || 0) * (it.qty || 1), 0);
                        const totalReal = (proc.items || []).reduce(
                            (s, it) => s + (Number(it.finalPrice ?? it.estPrice) || 0) * (it.qty || 1),
                            0
                        );
                        const totalFinalizedAssets = (proc.items || []).reduce(
                            (s, it) => s + (Number(it.finalizedQty) || 0),
                            0
                        );
                        const logsOpen = Boolean(expandedLogs[proc.id]);

                        return (
                            <div
                                key={proc.id}
                                className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden hover:border-indigo-200 transition-colors"
                            >
                                {/* Card Top */}
                                <div className="p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                                    <div className="space-y-2 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${meta.badge}`}>
                                                <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                                                {meta.label}
                                            </span>
                                            <span className="font-mono text-xs font-bold bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">
                                                {proc.sikadId}
                                            </span>
                                            <span className="text-xs text-slate-400">
                                                Masuk: {formatDateTime(proc.createdAt)}
                                            </span>
                                        </div>

                                        <h3 className="text-lg font-bold text-slate-900">{proc.title}</h3>

                                        {/* Requester & NIY Badges */}
                                        <div className="flex flex-wrap items-center gap-2 text-xs">
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium">
                                                <UserCheck size={13} className="text-indigo-600" />
                                                {proc.requesterName || '-'}
                                                <span className="font-mono font-bold text-indigo-700">NIY: {proc.requesterNiy}</span>
                                            </span>
                                            {proc.requesterUserId ? (
                                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                                                    <CheckCircle2 size={12} /> Terhubung User SIMAS
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 font-semibold">
                                                    <AlertTriangle size={12} /> NIY belum terdaftar di User SIMAS
                                                </span>
                                            )}
                                            {proc.unitName && (
                                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 font-medium">
                                                    <Building2 size={13} /> {proc.unitName}
                                                </span>
                                            )}
                                        </div>

                                        {proc.notes && (
                                            <p className="text-xs text-slate-500">Catatan: {proc.notes}</p>
                                        )}
                                    </div>

                                    {/* Right Actions & Totals */}
                                    <div className="flex flex-col items-start lg:items-end gap-2.5 shrink-0">
                                        <div className="text-left lg:text-right">
                                            <div className="text-[11px] text-slate-400">Estimasi SIKAD: {formatRp(totalEst)}</div>
                                            <div className="text-base font-extrabold text-slate-900">
                                                Realisasi: {formatRp(totalReal)}
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2">
                                            {['MASUK_DARI_SIKAD', 'PENCARIAN_VENDOR'].includes(proc.status) && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => setVendorModalProc(proc)}
                                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 shadow-sm"
                                                    >
                                                        <Store size={15} /> Proses Vendor & Beli
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDelete(proc)}
                                                        className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 border border-slate-200"
                                                        title="Hapus pengadaan"
                                                    >
                                                        <Trash2 size={15} />
                                                    </button>
                                                </>
                                            )}

                                            {proc.status === 'MENUNGGU_ACC_NOTA_SIKAD' && (
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                                                        <Clock size={14} /> Menunggu Unit Upload Nota & ACC di SIKAD
                                                    </span>
                                                    {localSimAllowed && isLocalHostBrowser && (
                                                        <button
                                                            type="button"
                                                            disabled={simBusy}
                                                            onClick={() => handleSimulateFinanceApprove(proc)}
                                                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 disabled:opacity-50"
                                                        >
                                                            <FlaskConical size={14} /> Simulasi ACC Nota SIKAD
                                                        </button>
                                                    )}
                                                </div>
                                            )}

                                            {proc.status === 'SIAP_FINALISASI_ASET' && (
                                                <button
                                                    type="button"
                                                    onClick={() => setFinalizeModalProc(proc)}
                                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 shadow-sm animate-pulse hover:animate-none"
                                                >
                                                    <PackageCheck size={15} /> Finalisasi ke Data Aset
                                                </button>
                                            )}

                                            {proc.status === 'SELESAI_TERCATAT' && (
                                                <Link
                                                    to="/aset"
                                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
                                                >
                                                    <Sparkles size={14} /> {totalFinalizedAssets} Aset Tercatat <ArrowRight size={14} />
                                                </Link>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Items Table */}
                                <div className="px-5 pb-4">
                                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                                        <table className="w-full text-xs text-left">
                                            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                                                <tr>
                                                    <th className="px-3 py-2">Barang & Spesifikasi</th>
                                                    <th className="px-3 py-2 text-center">Qty</th>
                                                    <th className="px-3 py-2 text-right">Est. SIKAD</th>
                                                    <th className="px-3 py-2">Vendor & Merk</th>
                                                    <th className="px-3 py-2 text-right">Realisasi</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {(proc.items || []).map((it) => (
                                                    <tr key={it.id} className="hover:bg-slate-50/50">
                                                        <td className="px-3 py-2">
                                                            <div className="font-semibold text-slate-800">{it.name}</div>
                                                            {it.spec && <div className="text-[11px] text-slate-400">{it.spec}</div>}
                                                        </td>
                                                        <td className="px-3 py-2 text-center font-semibold text-slate-700">
                                                            {it.qty} {it.unit}
                                                        </td>
                                                        <td className="px-3 py-2 text-right text-slate-500">
                                                            {formatRp(it.estPrice)}
                                                        </td>
                                                        <td className="px-3 py-2 text-slate-700">
                                                            {it.vendorName ? (
                                                                <div>
                                                                    <span className="font-semibold">{it.vendorName}</span>
                                                                    {it.brand && <span className="text-slate-400"> • {it.brand}</span>}
                                                                </div>
                                                            ) : (
                                                                <span className="text-slate-400 italic">Belum dipilih</span>
                                                            )}
                                                        </td>
                                                        <td className="px-3 py-2 text-right font-bold text-slate-800">
                                                            {it.finalPrice !== null && it.finalPrice !== undefined
                                                                ? formatRp(it.finalPrice)
                                                                : '-'}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                {/* Footer Strip: Invoice + Timeline Toggle */}
                                <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex flex-wrap items-center gap-3 text-slate-500">
                                        {proc.invoiceUrl && (
                                            <a
                                                href={proc.invoiceUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                                            >
                                                Bukti Nota SIKAD <ExternalLink size={12} />
                                            </a>
                                        )}
                                        {proc.purchasedByName && (
                                            <span>Dibeli oleh: <strong>{proc.purchasedByName}</strong></span>
                                        )}
                                        {proc.finalizedByName && (
                                            <span>Difinalisasi oleh: <strong>{proc.finalizedByName}</strong></span>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => toggleLogs(proc.id)}
                                        className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-indigo-600"
                                    >
                                        Riwayat Proses ({proc.logs?.length || 0})
                                        {logsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                    </button>
                                </div>

                                {logsOpen && (
                                    <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-200 space-y-2">
                                        {(proc.logs || []).map((log) => (
                                            <div key={log.id} className="flex items-start gap-2.5 text-xs">
                                                <span
                                                    className={`px-1.5 py-0.5 rounded font-bold text-[10px] shrink-0 mt-0.5 ${
                                                        log.source === 'SIKAD'
                                                            ? 'bg-sky-100 text-sky-700'
                                                            : 'bg-indigo-100 text-indigo-700'
                                                    }`}
                                                >
                                                    {log.source}
                                                </span>
                                                <div className="flex-1">
                                                    <span className="font-semibold text-slate-800">{log.actorName || 'Sistem'}</span>
                                                    <span className="text-slate-600"> — {log.message}</span>
                                                    <div className="text-[10px] text-slate-400">{formatDateTime(log.createdAt)}</div>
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

            {/* Modals */}
            {vendorModalProc && (
                <VendorPurchaseModal
                    procurement={vendorModalProc}
                    vendors={vendors}
                    onClose={() => setVendorModalProc(null)}
                    onSaved={(_, msg) => {
                        setVendorModalProc(null);
                        showToast(msg);
                        fetchProcurements();
                    }}
                />
            )}

            {finalizeModalProc && (
                <FinalizeAssetModal
                    procurement={finalizeModalProc}
                    categories={categories}
                    units={units}
                    rooms={rooms}
                    users={users}
                    onClose={() => setFinalizeModalProc(null)}
                    onFinalized={() => {
                        showToast('Finalisasi Aset SIKAD selesai!');
                        fetchProcurements();
                    }}
                />
            )}
        </div>
    );
};

export default SikadProcurementPage;
