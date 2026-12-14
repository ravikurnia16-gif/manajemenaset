import { useState, useEffect, useCallback } from 'react';
import {
    Activity, RefreshCw, Download, Search, Calendar, MapPin,
    Gauge, Clock, CheckCircle2, AlertCircle, Loader2, ChevronLeft, ChevronRight, Navigation, User
} from 'lucide-react';
import api from '../../../lib/axios';

const SERVICE_TYPE_META = {
    antar_pasien: { label: 'Antar Pasien', badge: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    rujukan: { label: 'Rujukan', badge: 'bg-blue-100 text-blue-700 border-blue-200' },
    pulang_rawat: { label: 'Pulang Rawat', badge: 'bg-cyan-100 text-cyan-700 border-cyan-200' },
    jenazah: { label: 'Jenazah', badge: 'bg-slate-200 text-slate-800 border-slate-300' },
    lainnya: { label: 'Lainnya', badge: 'bg-amber-100 text-amber-800 border-amber-200' }
};

const formatDateTime = (val) => {
    if (!val) return '-';
    const d = new Date(val);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
};

const AmbulanceHistoryTab = ({ showToast }) => {
    const [trips, setTrips] = useState([]);
    const [vehicles, setVehicles] = useState([]);
    const [summary, setSummary] = useState({
        totalTrips: 0,
        totalDistanceKm: 0,
        byServiceType: { antar_pasien: 0, rujukan: 0, pulang_rawat: 0, jenazah: 0, lainnya: 0 }
    });
    const [syncState, setSyncState] = useState(null);
    const [configured, setConfigured] = useState(true);
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [exporting, setExporting] = useState(false);

    // Filters
    const [normalizedPlate, setNormalizedPlate] = useState('');
    const [serviceType, setServiceType] = useState('ALL');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [totalRows, setTotalRows] = useState(0);

    const fetchTrips = useCallback(async (targetPage = page) => {
        setLoading(true);
        try {
            const params = { page: targetPage, limit: 25 };
            if (normalizedPlate) params.normalizedPlate = normalizedPlate;
            if (serviceType && serviceType !== 'ALL') params.serviceType = serviceType;
            if (startDate) params.startDate = startDate;
            if (endDate) params.endDate = endDate;
            if (search.trim()) params.search = search.trim();

            const res = await api.get('/vehicles/ambulance-trips', { params });
            setTrips(res.data?.trips || []);
            setVehicles(res.data?.vehicles || []);
            if (res.data?.summary) setSummary(res.data.summary);
            setSyncState(res.data?.syncState || null);
            setConfigured(res.data?.configured !== false);
            setTotalPages(res.data?.pagination?.totalPages || 1);
            setTotalRows(res.data?.pagination?.total || 0);
        } catch (err) {
            console.error('Failed to fetch ambulance trips:', err);
            showToast?.(err.response?.data?.error || 'Gagal memuat riwayat perjalanan ambulance.', 'error');
        } finally {
            setLoading(false);
        }
    }, [page, normalizedPlate, serviceType, startDate, endDate, search, showToast]);

    useEffect(() => {
        fetchTrips(page);
    }, [fetchTrips, page]);

    const handleFilterChange = (setter) => (val) => {
        setter(val);
        setPage(1);
    };

    const handleSyncTrips = async (fullSync = false) => {
        if (syncing) return;
        setSyncing(true);
        try {
            const res = await api.post('/vehicles/ambulance-trips/sync', { fullSync });
            const d = res.data || {};
            showToast?.(
                `Sinkronisasi ${d.mode === 'full' ? 'penuh' : 'inkremental'} selesai: ${d.syncedTrips || 0} trip diproses (Total tersimpan: ${d.totalStoredTrips || 0}).`,
                'success'
            );
            setPage(1);
            await fetchTrips(1);
        } catch (err) {
            showToast?.(err.response?.data?.error || 'Gagal menyinkronkan riwayat perjalanan ambulance.', 'error');
        } finally {
            setSyncing(false);
        }
    };

    const handleExportExcel = async () => {
        if (exporting) return;
        setExporting(true);
        try {
            const params = {};
            if (normalizedPlate) params.normalizedPlate = normalizedPlate;
            if (serviceType && serviceType !== 'ALL') params.serviceType = serviceType;
            if (startDate) params.startDate = startDate;
            if (endDate) params.endDate = endDate;
            if (search.trim()) params.search = search.trim();

            const res = await api.get('/vehicles/ambulance-trips/export', {
                params,
                responseType: 'blob'
            });

            const blob = new Blob([res.data], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            });
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `Riwayat_Perjalanan_Ambulance_${new Date().toISOString().split('T')[0]}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.parentNode.removeChild(link);
            window.URL.revokeObjectURL(url);
            showToast?.('File Excel riwayat perjalanan ambulance berhasil diunduh.', 'success');
        } catch (err) {
            console.error('Export ambulance trips error:', err);
            showToast?.('Gagal mengekspor Excel riwayat ambulance.', 'error');
        } finally {
            setExporting(false);
        }
    };

    return (
        <div className="space-y-5">
            {/* Header & Sync Controls */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <h2 className="text-lg font-extrabold text-slate-800 flex items-center gap-2">
                        <Activity size={20} className="text-rose-600" />
                        Riwayat Perjalanan Ambulance (DEIPED)
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                        Menampilkan daftar perjalanan ambulance yang telah <b>diverifikasi</b> dari API DEIPED (tanpa data pribadi pasien atau biaya).
                    </p>
                    {syncState?.lastSyncedAt && (
                        <p className="text-[11px] text-emerald-700 font-semibold mt-1.5 flex items-center gap-1.5">
                            <CheckCircle2 size={13} />
                            Sinkronisasi terakhir: {formatDateTime(syncState.lastSyncedAt)} • Total tersimpan: {syncState.totalTripsSynced || 0} trip
                        </p>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        disabled={syncing || !configured}
                        onClick={() => handleSyncTrips(false)}
                        className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50 transition-all cursor-pointer"
                    >
                        {syncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                        <span>{syncing ? 'Menyinkronkan...' : 'Sinkronkan Terbaru'}</span>
                    </button>

                    <button
                        type="button"
                        disabled={syncing || !configured}
                        onClick={() => handleSyncTrips(true)}
                        title="Impor ulang seluruh riwayat terverifikasi dari awal"
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 transition-all cursor-pointer"
                    >
                        <RefreshCw size={13} />
                        <span>Sync Penuh</span>
                    </button>

                    <button
                        type="button"
                        disabled={exporting || totalRows === 0}
                        onClick={handleExportExcel}
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50 transition-all cursor-pointer"
                    >
                        {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                        <span>{exporting ? 'Mengekspor...' : 'Export Excel'}</span>
                    </button>
                </div>
            </div>

            {!configured && (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-800 flex items-start gap-2.5">
                    <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                    <span>
                        Variabel <code>AMBULANCE_API_URL</code> dan <code>AMBULANCE_API_TOKEN</code> belum dikonfigurasi di <code>server/.env</code>. Hubungi pengelola untuk mengaktifkan sinkronisasi langsung.
                    </span>
                </div>
            )}

            {/* Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs">
                    <div className="text-[10px] font-bold text-slate-400 uppercase">Total Perjalanan</div>
                    <div className="text-xl font-black text-slate-800 mt-1">{(summary.totalTrips || 0).toLocaleString('id-ID')}</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs">
                    <div className="text-[10px] font-bold text-slate-400 uppercase">Total Jarak</div>
                    <div className="text-xl font-black text-blue-700 mt-1">{(summary.totalDistanceKm || 0).toLocaleString('id-ID')} <span className="text-xs font-bold">km</span></div>
                </div>
                <div className="bg-emerald-50/70 rounded-2xl border border-emerald-200 p-3.5">
                    <div className="text-[10px] font-bold text-emerald-700 uppercase">Antar Pasien</div>
                    <div className="text-xl font-black text-emerald-800 mt-1">{summary.byServiceType?.antar_pasien || 0}</div>
                </div>
                <div className="bg-blue-50/70 rounded-2xl border border-blue-200 p-3.5">
                    <div className="text-[10px] font-bold text-blue-700 uppercase">Rujukan</div>
                    <div className="text-xl font-black text-blue-800 mt-1">{summary.byServiceType?.rujukan || 0}</div>
                </div>
                <div className="bg-cyan-50/70 rounded-2xl border border-cyan-200 p-3.5">
                    <div className="text-[10px] font-bold text-cyan-700 uppercase">Pulang Rawat</div>
                    <div className="text-xl font-black text-cyan-800 mt-1">{summary.byServiceType?.pulang_rawat || 0}</div>
                </div>
                <div className="bg-slate-100 rounded-2xl border border-slate-200 p-3.5">
                    <div className="text-[10px] font-bold text-slate-600 uppercase">Jenazah / Lainnya</div>
                    <div className="text-xl font-black text-slate-800 mt-1">
                        {(summary.byServiceType?.jenazah || 0)} <span className="text-xs font-bold text-slate-500">/ {summary.byServiceType?.lainnya || 0}</span>
                    </div>
                </div>
            </div>

            {/* Filter Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="relative">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        type="text"
                        placeholder="Cari driver, tujuan, area, plat..."
                        value={search}
                        onChange={(e) => handleFilterChange(setSearch)(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500"
                    />
                </div>

                <select
                    value={normalizedPlate}
                    onChange={(e) => handleFilterChange(setNormalizedPlate)(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                >
                    <option value="">Semua Unit Ambulance</option>
                    {vehicles.map((v) => (
                        <option key={v.normalizedPlate} value={v.normalizedPlate}>
                            {v.name} ({v.plateNumber})
                        </option>
                    ))}
                </select>

                <select
                    value={serviceType}
                    onChange={(e) => handleFilterChange(setServiceType)(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                >
                    <option value="ALL">Semua Jenis Layanan</option>
                    <option value="antar_pasien">Antar Pasien</option>
                    <option value="rujukan">Rujukan</option>
                    <option value="pulang_rawat">Pulang Rawat</option>
                    <option value="jenazah">Jenazah</option>
                    <option value="lainnya">Lainnya</option>
                </select>

                <div className="flex items-center gap-1.5">
                    <Calendar size={14} className="text-slate-400 shrink-0" />
                    <input
                        type="date"
                        value={startDate}
                        onChange={(e) => handleFilterChange(setStartDate)(e.target.value)}
                        className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500"
                        title="Tanggal Mulai"
                    />
                </div>

                <div className="flex items-center gap-1.5">
                    <Calendar size={14} className="text-slate-400 shrink-0" />
                    <input
                        type="date"
                        value={endDate}
                        onChange={(e) => handleFilterChange(setEndDate)(e.target.value)}
                        className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500"
                        title="Tanggal Akhir"
                    />
                </div>
            </div>

            {/* Data Display */}
            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 flex flex-col items-center justify-center text-slate-400 gap-2">
                    <Loader2 className="animate-spin text-blue-600" size={28} />
                    <span className="text-xs font-semibold">Memuat riwayat perjalanan ambulance...</span>
                </div>
            ) : trips.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
                    <Navigation size={32} className="mx-auto text-slate-300" />
                    <p className="text-sm font-bold text-slate-600">Belum ada riwayat perjalanan ambulance yang sesuai.</p>
                    <p className="text-xs text-slate-400">
                        Klik tombol <b>Sinkronkan Terbaru</b> untuk mengambil data perjalanan terverifikasi dari API DEIPED.
                    </p>
                </div>
            ) : (
                <>
                    {/* Mobile Cards */}
                    <div className="grid grid-cols-1 gap-3 md:hidden">
                        {trips.map((t) => {
                            const st = SERVICE_TYPE_META[t.serviceType] || SERVICE_TYPE_META.lainnya;
                            return (
                                <div key={t.id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-2.5">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="font-bold text-sm text-slate-800">
                                                {t.vehicle?.name || t.externalVehicleName || 'Ambulance'}
                                            </div>
                                            <div className="text-[11px] font-mono text-slate-500">
                                                {t.vehicle?.plateNumber || t.plateNumber}
                                            </div>
                                        </div>
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.badge}`}>
                                            {st.label}
                                        </span>
                                    </div>

                                    <div className="text-xs text-slate-600 space-y-1 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                                        <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                                            <User size={13} className="text-indigo-500 shrink-0" />
                                            <span>Driver: {t.driverName || '-'}</span>
                                        </div>
                                        <div className="flex items-start gap-1.5">
                                            <Clock size={13} className="text-blue-500 shrink-0 mt-0.5" />
                                            <span>{formatDateTime(t.startedAt)} → {formatDateTime(t.finishedAt)}</span>
                                        </div>
                                        <div className="flex items-start gap-1.5">
                                            <MapPin size={13} className="text-rose-500 shrink-0 mt-0.5" />
                                            <span>
                                                <b>Jemput:</b> {t.pickupArea || '-'} <br />
                                                <b>Tujuan:</b> {[t.destinationLabel, t.destinationArea].filter(Boolean).join(' • ') || '-'}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                                            <Gauge size={13} className="text-emerald-600 shrink-0" />
                                            <span>
                                                {(t.startKm || 0).toLocaleString('id-ID')} → {t.endKm !== null && t.endKm !== undefined ? t.endKm.toLocaleString('id-ID') : '-'} km
                                                {t.distanceKm !== null && t.distanceKm !== undefined ? ` (${t.distanceKm.toLocaleString('id-ID')} km)` : ''}
                                            </span>
                                        </div>
                                    </div>

                                    {t.verifiedAt && (
                                        <div className="text-[10px] text-emerald-700 font-medium flex items-center gap-1">
                                            <CheckCircle2 size={11} /> Diverifikasi: {formatDateTime(t.verifiedAt)}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-x-auto">
                        <table className="w-full text-xs text-left">
                            <thead className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200">
                                <tr>
                                    <th className="px-4 py-3">Ambulance</th>
                                    <th className="px-4 py-3">Driver</th>
                                    <th className="px-4 py-3">Layanan</th>
                                    <th className="px-4 py-3">Waktu Berangkat / Kembali</th>
                                    <th className="px-4 py-3">Rute (Jemput → Tujuan)</th>
                                    <th className="px-4 py-3 text-right">Kilometer</th>
                                    <th className="px-4 py-3 text-center">Verifikasi</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {trips.map((t) => {
                                    const st = SERVICE_TYPE_META[t.serviceType] || SERVICE_TYPE_META.lainnya;
                                    return (
                                        <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                                            <td className="px-4 py-3">
                                                <div className="font-bold text-slate-800">{t.vehicle?.name || t.externalVehicleName || 'Ambulance'}</div>
                                                <div className="text-[10px] font-mono text-slate-500">{t.vehicle?.plateNumber || t.plateNumber}</div>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className="font-semibold text-slate-700">{t.driverName || '-'}</span>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border whitespace-nowrap ${st.badge}`}>
                                                    {st.label}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                                                <div className="font-semibold">{formatDateTime(t.startedAt)}</div>
                                                <div className="text-[10px] text-slate-400">s/d {formatDateTime(t.finishedAt)}</div>
                                            </td>
                                            <td className="px-4 py-3 max-w-xs">
                                                <div className="text-slate-700 font-semibold truncate" title={t.pickupArea || '-'}>
                                                    Jemput: {t.pickupArea || '-'}
                                                </div>
                                                <div className="text-blue-700 font-bold truncate" title={[t.destinationLabel, t.destinationArea].filter(Boolean).join(' • ') || '-'}>
                                                    Tujuan: {[t.destinationLabel, t.destinationArea].filter(Boolean).join(' • ') || '-'}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                <div className="font-bold text-slate-800">
                                                    {t.distanceKm !== null && t.distanceKm !== undefined ? `${t.distanceKm.toLocaleString('id-ID')} km` : '-'}
                                                </div>
                                                <div className="text-[10px] text-slate-400 font-mono">
                                                    {(t.startKm || 0).toLocaleString('id-ID')} → {t.endKm !== null && t.endKm !== undefined ? t.endKm.toLocaleString('id-ID') : '-'}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-center whitespace-nowrap">
                                                {t.verifiedAt ? (
                                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                                        <CheckCircle2 size={11} /> {formatDateTime(t.verifiedAt)}
                                                    </span>
                                                ) : (
                                                    <span className="text-[10px] text-slate-400 italic">Arsip Lama</span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination */}
                    {totalPages > 1 && (
                        <div className="flex items-center justify-between bg-white px-4 py-3 rounded-2xl border border-slate-200 text-xs">
                            <span className="text-slate-500 font-medium">
                                Halaman <b>{page}</b> dari <b>{totalPages}</b> ({totalRows.toLocaleString('id-ID')} perjalanan)
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={page <= 1}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                                >
                                    <ChevronLeft size={16} />
                                </button>
                                <button
                                    type="button"
                                    disabled={page >= totalPages}
                                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                    className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                                >
                                    <ChevronRight size={16} />
                                </button>
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

export default AmbulanceHistoryTab;
