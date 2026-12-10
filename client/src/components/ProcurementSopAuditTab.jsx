import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
    ShieldCheck, ShieldAlert, CheckCircle2, AlertTriangle, Clock, Search,
    Building2, ExternalLink, RefreshCw, X, RotateCcw, FileWarning
} from 'lucide-react';
import api from '../lib/axios';

const MONTH_NAMES = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const SOP_VIOLATION_OPTIONS = [
    'Beli langsung tanpa pengajuan / ACC awal',
    'Tidak ada perbandingan harga / vendor',
    'Realisasi melebihi pagu / RAB tanpa persetujuan',
    'Bukti nota / kuitansi / BAST tidak lengkap',
    'Spesifikasi / barang tidak sesuai pengajuan',
    'Tidak melalui alur persetujuan Kepala Unit / Sarpras'
];

const formatRp = (val) => `Rp ${(Number(val) || 0).toLocaleString('id-ID')}`;

const ProcurementSopAuditTab = ({ units = [] }) => {
    const now = new Date();
    const [month, setMonth] = useState(now.getMonth() + 1);
    const [year, setYear] = useState(now.getFullYear());
    const [unitId, setUnitId] = useState('');
    const [auditStatusFilter, setAuditStatusFilter] = useState('ALL'); // ALL | PENDING | COMPLIANT | NON_COMPLIANT
    const [search, setSearch] = useState('');

    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState(null);
    const [selectedIds, setSelectedIds] = useState([]);
    const [findingModal, setFindingModal] = useState(null); // { proc, violations: [], notes: '' }
    const [toast, setToast] = useState(null);

    const showToast = (message, type = 'success') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 3500);
    };

    const fetchSopAudits = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/audit/sop-procurement', {
                params: {
                    month,
                    year,
                    unitId: unitId || undefined
                }
            });
            setData(res.data || null);
            setSelectedIds([]);
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal memuat data Audit SOP Pengadaan.', 'error');
        } finally {
            setLoading(false);
        }
    }, [month, year, unitId]);

    useEffect(() => {
        fetchSopAudits();
    }, [fetchSopAudits]);

    const filteredProcurements = useMemo(() => {
        const list = data?.procurements || [];
        const q = search.trim().toLowerCase();
        return list.filter((p) => {
            const st = p.sopAudit?.status || 'PENDING';
            if (auditStatusFilter !== 'ALL' && st !== auditStatusFilter) return false;
            if (q) {
                const hay = `${p.code} ${p.title} ${p.unit?.name || ''} ${p.requesterName || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [data, auditStatusFilter, search]);

    const handleMarkStatus = async (procurementId, status, violations = [], notes = '') => {
        setBusyId(procurementId);
        try {
            await api.post(`/audit/sop-procurement/${procurementId}`, {
                status,
                violations,
                notes
            });
            showToast(
                status === 'COMPLIANT'
                    ? 'Ditandai Sesuai SOP.'
                    : status === 'NON_COMPLIANT'
                        ? 'Temuan ketidakpatuhan SOP tersimpan.'
                        : 'Status audit direset.'
            );
            await fetchSopAudits();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal menyimpan status audit.', 'error');
        } finally {
            setBusyId(null);
        }
    };

    const handleBulkCompliant = async () => {
        if (selectedIds.length === 0) return;
        setBusyId('bulk');
        try {
            await api.post('/audit/sop-procurement/bulk-mark', {
                procurementIds: selectedIds,
                status: 'COMPLIANT'
            });
            showToast(`${selectedIds.length} pengadaan ditandai Sesuai SOP.`);
            await fetchSopAudits();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal memproses bulk audit.', 'error');
        } finally {
            setBusyId(null);
        }
    };

    const openFindingModal = (proc) => {
        const existingViolations = Array.isArray(proc.sopAudit?.violations)
            ? proc.sopAudit.violations
            : [];
        setFindingModal({
            proc,
            violations: existingViolations.length > 0 ? existingViolations : [],
            notes: proc.sopAudit?.notes || ''
        });
    };

    const toggleViolation = (label) => {
        setFindingModal((prev) => {
            if (!prev) return prev;
            const exists = prev.violations.includes(label);
            return {
                ...prev,
                violations: exists
                    ? prev.violations.filter((v) => v !== label)
                    : [...prev.violations, label]
            };
        });
    };

    const submitFindingModal = async (e) => {
        e.preventDefault();
        if (!findingModal) return;
        if (findingModal.violations.length === 0 && !findingModal.notes.trim()) {
            showToast('Pilih minimal 1 poin temuan atau isi catatan pelanggaran SOP.', 'error');
            return;
        }
        await handleMarkStatus(
            findingModal.proc.id,
            'NON_COMPLIANT',
            findingModal.violations,
            findingModal.notes
        );
        setFindingModal(null);
    };

    const summary = data?.summary || {
        totalProcurements: 0,
        nonCompliantCount: 0,
        compliantCount: 0,
        pendingCount: 0,
        nonCompliancePercent: 0,
        isTargetMet: true
    };

    return (
        <div className="space-y-6">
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

            {/* Period & Unit Filter Card */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            Target YDEI: Ketidakpatuhan &lt; 20%
                        </span>
                        <span className="text-xs text-slate-400 font-medium">
                            Rumus: (Temuan Tidak Sesuai SOP / Total Pengadaan) × 100%
                        </span>
                    </div>
                    <h2 className="text-lg font-black text-slate-900 mt-1">
                        Audit Kepatuhan SOP Pengadaan — {MONTH_NAMES[month - 1]} {year}
                    </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    <select
                        value={month}
                        onChange={(e) => setMonth(parseInt(e.target.value, 10))}
                        className="px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                        {MONTH_NAMES.map((m, idx) => (
                            <option key={idx + 1} value={idx + 1}>{m}</option>
                        ))}
                    </select>
                    <select
                        value={year}
                        onChange={(e) => setYear(parseInt(e.target.value, 10))}
                        className="px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                        {[2024, 2025, 2026, 2027, 2028].map((y) => (
                            <option key={y} value={y}>{y}</option>
                        ))}
                    </select>
                    <select
                        value={unitId}
                        onChange={(e) => setUnitId(e.target.value)}
                        className="px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 max-w-[200px]"
                    >
                        <option value="">Semua Unit Pendidikan</option>
                        {units.map((u) => (
                            <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                    </select>
                    <button
                        type="button"
                        onClick={fetchSopAudits}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-slate-900 text-white hover:bg-slate-800"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Muat Ulang
                    </button>
                </div>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className={`bg-white rounded-2xl border p-5 shadow-sm border-l-4 ${summary.isTargetMet ? 'border-emerald-200 border-l-emerald-500' : 'border-red-200 border-l-red-500'}`}>
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500 uppercase">Ketidakpatuhan SOP</span>
                        {summary.isTargetMet
                            ? <ShieldCheck size={20} className="text-emerald-600" />
                            : <ShieldAlert size={20} className="text-red-600" />}
                    </div>
                    <div className={`text-3xl font-black mt-2 ${summary.isTargetMet ? 'text-emerald-700' : 'text-red-600'}`}>
                        {summary.nonCompliancePercent.toFixed(1)}%
                    </div>
                    <div className="mt-1.5">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold ${summary.isTargetMet ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                            {summary.isTargetMet ? 'MEMENUHI TARGET (< 20%)' : 'MELEBIHI BATAS (≥ 20%)'}
                        </span>
                    </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm border-l-4 border-l-indigo-500">
                    <div className="text-xs font-bold text-slate-500 uppercase">Total Pengadaan</div>
                    <div className="text-3xl font-black text-slate-900 mt-2">{summary.totalProcurements}</div>
                    <div className="text-xs text-slate-400 mt-1">Transaksi non-draft pada periode</div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm border-l-4 border-l-orange-500">
                    <div className="text-xs font-bold text-slate-500 uppercase">Temuan Tidak Sesuai SOP</div>
                    <div className="text-3xl font-black text-orange-600 mt-2">{summary.nonCompliantCount}</div>
                    <div className="text-xs text-slate-400 mt-1">Pembilang dalam rumus KPI</div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm border-l-4 border-l-slate-400">
                    <div className="text-xs font-bold text-slate-500 uppercase">Status Pemeriksaan</div>
                    <div className="flex items-baseline gap-3 mt-2">
                        <div>
                            <span className="text-2xl font-black text-emerald-700">{summary.compliantCount}</span>
                            <span className="text-xs text-slate-500 ml-1">Sesuai</span>
                        </div>
                        <span className="text-slate-300">/</span>
                        <div>
                            <span className="text-2xl font-black text-amber-600">{summary.pendingCount}</span>
                            <span className="text-xs text-slate-500 ml-1">Belum Audit</span>
                        </div>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">Progress audit bulan ini</div>
                </div>
            </div>

            {/* Per-Unit Compliance Table */}
            {(data?.unitBreakdown?.length || 0) > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                            <Building2 size={14} className="text-indigo-600" /> Rekap Kepatuhan SOP Per Unit Pendidikan
                        </h3>
                        {unitId && (
                            <button
                                type="button"
                                onClick={() => setUnitId('')}
                                className="text-xs font-bold text-indigo-600 hover:underline"
                            >
                                Tampilkan Semua Unit
                            </button>
                        )}
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                            <thead className="bg-slate-50/70 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                                <tr>
                                    <th className="px-4 py-2.5">Unit Pendidikan</th>
                                    <th className="px-4 py-2.5 text-center">Total Pengadaan</th>
                                    <th className="px-4 py-2.5 text-center">Sesuai SOP</th>
                                    <th className="px-4 py-2.5 text-center">Temuan SOP</th>
                                    <th className="px-4 py-2.5 text-center">Belum Audit</th>
                                    <th className="px-4 py-2.5 text-right">% Ketidakpatuhan</th>
                                    <th className="px-4 py-2.5 text-center">Target (&lt; 20%)</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {data.unitBreakdown.map((u) => {
                                    const active = String(unitId) === String(u.unitId);
                                    return (
                                        <tr
                                            key={u.unitId}
                                            onClick={() => setUnitId(active ? '' : String(u.unitId))}
                                            className={`cursor-pointer transition-colors ${active ? 'bg-indigo-50/70' : 'hover:bg-slate-50'}`}
                                        >
                                            <td className="px-4 py-2.5 font-bold text-slate-800">{u.unitName}</td>
                                            <td className="px-4 py-2.5 text-center font-bold text-slate-700">{u.totalProcurements}</td>
                                            <td className="px-4 py-2.5 text-center font-bold text-emerald-700">{u.compliantCount}</td>
                                            <td className="px-4 py-2.5 text-center font-bold text-orange-600">{u.nonCompliantCount}</td>
                                            <td className="px-4 py-2.5 text-center font-semibold text-slate-500">{u.pendingCount}</td>
                                            <td className={`px-4 py-2.5 text-right font-black ${u.isTargetMet ? 'text-emerald-700' : 'text-red-600'}`}>
                                                {u.nonCompliancePercent.toFixed(1)}%
                                            </td>
                                            <td className="px-4 py-2.5 text-center">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${u.isTargetMet ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                                                    {u.isTargetMet ? 'PATUH' : '≥ 20%'}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Procurement Audit Checklist List */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                        {[
                            { id: 'ALL', label: `Semua (${summary.totalProcurements})` },
                            { id: 'PENDING', label: `Belum Audit (${summary.pendingCount})` },
                            { id: 'NON_COMPLIANT', label: `Temuan SOP (${summary.nonCompliantCount})` },
                            { id: 'COMPLIANT', label: `Sesuai SOP (${summary.compliantCount})` }
                        ].map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setAuditStatusFilter(t.id)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                                    auditStatusFilter === t.id
                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {selectedIds.length > 0 && (
                            <button
                                type="button"
                                disabled={busyId === 'bulk'}
                                onClick={handleBulkCompliant}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
                            >
                                <CheckCircle2 size={14} /> Tandai {selectedIds.length} Sesuai SOP
                            </button>
                        )}
                        <div className="relative w-full sm:w-64">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Cari kode, judul, unit..."
                                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                            />
                        </div>
                    </div>
                </div>

                {loading ? (
                    <div className="p-12 text-center text-xs text-slate-400">Memuat daftar pengadaan bulan ini...</div>
                ) : filteredProcurements.length === 0 ? (
                    <div className="p-12 text-center text-sm text-slate-400">
                        Tidak ada transaksi pengadaan pada periode & filter ini.
                    </div>
                ) : (
                    <div className="divide-y divide-slate-100">
                        {filteredProcurements.map((p) => {
                            const st = p.sopAudit?.status || 'PENDING';
                            const isChecked = selectedIds.includes(p.id);
                            const violations = Array.isArray(p.sopAudit?.violations) ? p.sopAudit.violations : [];

                            return (
                                <div key={p.id} className={`p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 ${isChecked ? 'bg-indigo-50/30' : ''}`}>
                                    <div className="flex items-start gap-3 min-w-0 flex-1">
                                        <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={() =>
                                                setSelectedIds((prev) =>
                                                    prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                                                )
                                            }
                                            className="mt-1 rounded border-slate-300 text-indigo-600"
                                        />
                                        <div className="min-w-0 flex-1 space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <Link
                                                    to={`/procurements/${p.id}`}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="font-mono text-xs font-bold text-indigo-700 hover:underline inline-flex items-center gap-1"
                                                >
                                                    {p.code} <ExternalLink size={11} />
                                                </Link>
                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                                    {p.unit?.name || '-'}
                                                </span>
                                                <span className="text-[11px] text-slate-400">
                                                    {new Date(p.createdAt).toLocaleDateString('id-ID')} • {p.procurementStatus}
                                                </span>
                                                {st === 'COMPLIANT' && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-700">
                                                        <CheckCircle2 size={11} /> SESUAI SOP
                                                    </span>
                                                )}
                                                {st === 'NON_COMPLIANT' && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-red-100 text-red-700">
                                                        <AlertTriangle size={11} /> TEMUAN SOP
                                                    </span>
                                                )}
                                                {st === 'PENDING' && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800">
                                                        <Clock size={11} /> BELUM AUDIT
                                                    </span>
                                                )}
                                            </div>

                                            <h4 className="font-bold text-slate-900 text-sm">{p.title}</h4>
                                            <div className="text-xs text-slate-500">
                                                Pemohon: <strong>{p.requesterName}</strong> • {p.itemCount} item • Estimasi: {formatRp(p.totalEst)}
                                                {p.totalReal > 0 && ` • Realisasi: ${formatRp(p.totalReal)}`}
                                            </div>

                                            {/* Automatic Red-Flag Hints from System */}
                                            {p.autoFlags?.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5 pt-1">
                                                    {p.autoFlags.map((flag, idx) => (
                                                        <span key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                                                            <FileWarning size={11} /> Indikasi: {flag}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}

                                            {/* Saved Violations & Notes */}
                                            {st === 'NON_COMPLIANT' && (violations.length > 0 || p.sopAudit?.notes) && (
                                                <div className="mt-1.5 p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 space-y-1">
                                                    {violations.length > 0 && (
                                                        <div className="flex flex-wrap gap-1">
                                                            {violations.map((v, vi) => (
                                                                <span key={vi} className="px-2 py-0.5 rounded bg-white border border-red-200 text-[10px] font-bold text-red-700">
                                                                    • {v}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                    {p.sopAudit?.notes && (
                                                        <div className="text-[11px] text-red-800">Catatan: {p.sopAudit.notes}</div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                        <button
                                            type="button"
                                            disabled={busyId === p.id}
                                            onClick={() => handleMarkStatus(p.id, 'COMPLIANT')}
                                            className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
                                                st === 'COMPLIANT'
                                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                            }`}
                                        >
                                            <CheckCircle2 size={14} /> Sesuai SOP
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busyId === p.id}
                                            onClick={() => openFindingModal(p)}
                                            className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
                                                st === 'NON_COMPLIANT'
                                                    ? 'bg-red-600 text-white border-red-600'
                                                    : 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100'
                                            }`}
                                        >
                                            <AlertTriangle size={14} /> Temuan SOP
                                        </button>
                                        {st !== 'PENDING' && (
                                            <button
                                                type="button"
                                                disabled={busyId === p.id}
                                                onClick={() => handleMarkStatus(p.id, 'PENDING')}
                                                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 border border-slate-200"
                                                title="Reset ke Belum Audit"
                                            >
                                                <RotateCcw size={14} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Modal Checklist Temuan SOP */}
            {findingModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <form
                        onSubmit={submitFindingModal}
                        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-150"
                    >
                        <div className="px-5 py-4 bg-red-600 text-white flex items-center justify-between">
                            <div>
                                <div className="text-[11px] font-bold uppercase text-red-100">Catat Temuan Ketidakpatuhan SOP</div>
                                <h3 className="text-base font-extrabold">{findingModal.proc.code} — {findingModal.proc.title}</h3>
                            </div>
                            <button type="button" onClick={() => setFindingModal(null)} className="p-1.5 hover:bg-white/15 rounded-lg">
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-5 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-2">
                                    Pilih Poin Pelanggaran SOP Pengadaan YDEI:
                                </label>
                                <div className="space-y-2">
                                    {SOP_VIOLATION_OPTIONS.map((opt) => {
                                        const checked = findingModal.violations.includes(opt);
                                        return (
                                            <label
                                                key={opt}
                                                className={`flex items-center gap-2.5 p-2.5 rounded-xl border cursor-pointer text-xs font-semibold transition-colors ${
                                                    checked
                                                        ? 'bg-red-50 border-red-300 text-red-800'
                                                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                                }`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggleViolation(opt)}
                                                    className="rounded border-slate-300 text-red-600"
                                                />
                                                <span>{opt}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                    Catatan Temuan / Keterangan Tambahan
                                </label>
                                <textarea
                                    rows={3}
                                    value={findingModal.notes}
                                    onChange={(e) => setFindingModal((p) => ({ ...p, notes: e.target.value }))}
                                    placeholder="Tuliskan detail temuan atau tindak lanjut pembinaan..."
                                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-400"
                                />
                            </div>
                        </div>

                        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setFindingModal(null)}
                                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={Boolean(busyId)}
                                className="px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-xl shadow-sm disabled:opacity-50"
                            >
                                Simpan Temuan SOP
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};

export default ProcurementSopAuditTab;
