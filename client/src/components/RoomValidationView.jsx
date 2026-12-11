import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
    Building2, MapPin, CheckCircle2, AlertTriangle, ChevronDown, ChevronRight,
    ChevronLeft, ArrowRight, Search, RefreshCw, Package, Wrench, ArrowLeftRight,
    Check, X, Printer, ExternalLink, Layers, Sparkles, RotateCcw, MessageSquareText
} from 'lucide-react';
import api from '../lib/axios';

const CONDITION_OPTIONS = [
    { value: 'BAIK', label: 'Baik', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    { value: 'RUSAK_RINGAN', label: 'Rusak Ringan', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    { value: 'RUSAK_BERAT', label: 'Rusak Berat', cls: 'bg-red-50 text-red-700 border-red-200' },
    { value: 'DISPOSED', label: 'Disposed', cls: 'bg-slate-100 text-slate-600 border-slate-300' }
];

const QUICK_NOTE_PRESETS = [
    'Jumlah fisik kurang / tidak ditemukan',
    'Sebagian barang rusak',
    'Barang berpindah ruangan',
    'Data merk / harga perlu dilengkapi',
    'Label QR rusak / belum tertempel',
    'Kondisi fisik tidak sesuai catatan'
];

const RoomValidationView = ({
    units = [],
    allRooms = [],
    selectedUnit,
    onUnitChange,
    selectedRoom,
    onRoomChange,
    isGlobalAdmin = false,
    isReadOnlyUser = false,
    onPrintKIR,
    onValidationMutated
}) => {
    const [overview, setOverview] = useState({ rooms: [], totals: { total: 0, validated: 0, unverified: 0, needsUpdate: 0, rejected: 0, progressPercent: 0, totalRoomsWithAssets: 0, completedRooms: 0 } });
    const [loadingOverview, setLoadingOverview] = useState(true);

    const [roomData, setRoomData] = useState(null);
    const [loadingRoom, setLoadingRoom] = useState(false);

    // Room list sidebar controls
    const [roomSearch, setRoomSearch] = useState('');
    const [roomFilterTab, setRoomFilterTab] = useState('PENDING'); // ALL | PENDING | DONE

    // Group list controls
    const [groupSearch, setGroupSearch] = useState('');
    const [groupStatusFilter, setGroupStatusFilter] = useState('ALL'); // ALL | PENDING | VALIDATED | NEEDS_UPDATE
    const [expandedGroups, setExpandedGroups] = useState({});
    const [selectedByGroup, setSelectedByGroup] = useState({}); // { [groupKey]: number[] }

    // Busy states & toast
    const [busyKey, setBusyKey] = useState('');
    const [toast, setToast] = useState(null);

    // Reconcile / Revision modal for a group (handles physical qty mismatch!)
    const [reconcileModal, setReconcileModal] = useState(null);
    // Validator finding note modal (for group / selected items / single item)
    const [findingModal, setFindingModal] = useState(null);
    // Bulk move modal inside expanded group
    const [bulkMoveTarget, setBulkMoveTarget] = useState({}); // { [groupKey]: roomId }

    const showToast = useCallback((message, type = 'success') => {
        setToast({ message, type });
        setTimeout(() => {
            setToast((prev) => (prev?.message === message ? null : prev));
        }, 3500);
    }, []);

    const fetchOverview = useCallback(async () => {
        setLoadingOverview(true);
        try {
            const res = await api.get('/assets/validation/room-overview', {
                params: { unitId: selectedUnit || undefined }
            });
            const data = res.data || { rooms: [], totals: {} };
            setOverview(data);

            // Auto-pick first room with pending assets if none selected or selected room not in overview
            const availableIds = new Set((data.rooms || []).map((r) => String(r.id)));
            if (!selectedRoom || !availableIds.has(String(selectedRoom))) {
                const firstPending = (data.rooms || []).find((r) => r.total > r.validated)
                    || (data.rooms || []).find((r) => r.total > 0)
                    || (data.rooms || [])[0];
                if (firstPending && onRoomChange) {
                    onRoomChange(String(firstPending.id));
                } else if (!firstPending && onRoomChange) {
                    onRoomChange('');
                }
            }
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal memuat daftar ruangan.', 'error');
        } finally {
            setLoadingOverview(false);
        }
    }, [selectedUnit, selectedRoom, onRoomChange, showToast]);

    const fetchRoomGroups = useCallback(async (targetRoomId = selectedRoom) => {
        if (!targetRoomId) {
            setRoomData(null);
            return;
        }
        setLoadingRoom(true);
        try {
            const res = await api.get('/assets/validation/by-room', {
                params: {
                    roomId: targetRoomId,
                    unitId: selectedUnit || undefined
                }
            });
            setRoomData(res.data || null);
            setSelectedByGroup({});
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal memuat aset ruangan.', 'error');
        } finally {
            setLoadingRoom(false);
        }
    }, [selectedRoom, selectedUnit, showToast]);

    useEffect(() => {
        fetchOverview();
    }, [selectedUnit]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (selectedRoom) {
            fetchRoomGroups(selectedRoom);
            setExpandedGroups({});
            setGroupSearch('');
        } else {
            setRoomData(null);
        }
    }, [selectedRoom, selectedUnit]); // eslint-disable-line react-hooks/exhaustive-deps

    const refreshBoth = async () => {
        await Promise.all([fetchOverview(), fetchRoomGroups(selectedRoom)]);
        if (onValidationMutated) onValidationMutated();
    };

    // Filtered rooms for sidebar/list
    const filteredRooms = useMemo(() => {
        const q = roomSearch.trim().toLowerCase();
        return (overview.rooms || []).filter((r) => {
            if (roomFilterTab === 'PENDING' && !(r.total > 0 && r.validated < r.total)) return false;
            if (roomFilterTab === 'DONE' && !(r.total > 0 && r.validated === r.total)) return false;
            if (q) {
                const hay = `${r.name} ${r.building || ''} ${r.unitName || ''} ${r.code || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [overview.rooms, roomSearch, roomFilterTab]);

    // Find next pending room for 1-click "Ruangan Berikutnya ->"
    const nextPendingRoom = useMemo(() => {
        const pendingRooms = (overview.rooms || []).filter((r) => r.total > 0 && r.validated < r.total);
        if (pendingRooms.length === 0) return null;
        const curIdx = pendingRooms.findIndex((r) => String(r.id) === String(selectedRoom));
        if (curIdx === -1) return pendingRooms[0];
        return pendingRooms[(curIdx + 1) % pendingRooms.length];
    }, [overview.rooms, selectedRoom]);

    // Filtered asset groups in current room
    const filteredGroups = useMemo(() => {
        const groups = roomData?.groups || [];
        const q = groupSearch.trim().toLowerCase();
        return groups.filter((g) => {
            if (groupStatusFilter === 'PENDING' && g.pendingIds.length === 0) return false;
            if (groupStatusFilter === 'VALIDATED' && g.pendingIds.length > 0) return false;
            if (groupStatusFilter === 'NEEDS_UPDATE' && g.needsUpdateCount === 0) return false;
            if (q) {
                const hay = `${g.name} ${(g.categories || []).join(' ')} ${(g.brands || []).join(' ')}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [roomData, groupSearch, groupStatusFilter]);

    // Available rooms for quick-move dropdown (prefer same unit first)
    const moveRoomOptions = useMemo(() => {
        const curUnitId = selectedUnit ? parseInt(selectedUnit, 10) : roomData?.room?.unitId;
        const sameUnit = [];
        const otherUnits = [];
        for (const r of allRooms) {
            if (curUnitId && r.unitId === curUnitId) sameUnit.push(r);
            else otherUnits.push(r);
        }
        return { sameUnit, otherUnits };
    }, [allRooms, selectedUnit, roomData]);

    // --- MUTATION HANDLERS ---

    const handleValidateIds = async (ids, status = 'VALIDATED', note = '', key = 'bulk') => {
        if (!ids || ids.length === 0 || isReadOnlyUser) return;
        setBusyKey(key);
        try {
            await api.post('/assets/validate/bulk', { ids, status, note });
            const label = status === 'VALIDATED'
                ? `${ids.length} aset ditandai VALID.`
                : status === 'NEEDS_UPDATE'
                    ? `${ids.length} aset ditandai PERLU REVISI.`
                    : `Status ${ids.length} aset diperbarui.`;
            showToast(label, 'success');
            await refreshBoth();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal menyimpan validasi.', 'error');
        } finally {
            setBusyKey('');
        }
    };

    const handleValidateWholeRoom = async () => {
        const pendingIds = roomData?.summary?.allPendingIds || [];
        if (pendingIds.length === 0 || isReadOnlyUser) return;
        if (!window.confirm(`Validkan seluruh ${pendingIds.length} aset yang belum tervalidasi di "${roomData?.room?.name}"?`)) {
            return;
        }
        await handleValidateIds(pendingIds, 'VALIDATED', 'Validasi menyeluruh per ruangan', 'whole-room');
    };

    const handleQuickUpdate = async (ids, patch, successMsg, key = 'quick') => {
        if (!ids || ids.length === 0 || isReadOnlyUser) return;
        setBusyKey(key);
        try {
            await api.patch('/assets/validation/quick-update', { ids, ...patch });
            showToast(successMsg, 'success');
            await refreshBoth();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal memperbarui data aset.', 'error');
        } finally {
            setBusyKey('');
        }
    };

    const openReconcileModal = (group) => {
        setReconcileModal({
            group,
            physicalQty: String(group.totalQty),
            mode: 'SPLIT', // SPLIT (auto validate physicalQty, flag remainder) | ALL_REVISION
            note: ''
        });
    };

    const openFindingModal = ({ ids, title, defaultStatus = 'KEEP', initialNote = '', key = 'finding' }) => {
        if (!ids || ids.length === 0 || isReadOnlyUser) return;
        setFindingModal({
            ids,
            title,
            status: defaultStatus, // 'KEEP' | 'VALIDATED' | 'NEEDS_UPDATE' | 'REJECTED'
            note: initialNote || '',
            key
        });
    };

    const handleFindingSubmit = async (e) => {
        e.preventDefault();
        if (!findingModal || isReadOnlyUser) return;
        const { ids, status, note, key } = findingModal;
        const cleanNote = String(note || '').trim();
        setBusyKey(key);
        try {
            if (status === 'KEEP') {
                await api.patch('/assets/validation/quick-update', {
                    ids,
                    validationNote: cleanNote
                });
                showToast(`Catatan temuan untuk ${ids.length} aset berhasil disimpan.`, 'success');
                await refreshBoth();
            } else {
                await api.post('/assets/validate/bulk', {
                    ids,
                    status,
                    note: cleanNote
                });
                const label = status === 'VALIDATED'
                    ? `${ids.length} aset ditandai VALID dengan catatan temuan.`
                    : status === 'REJECTED'
                        ? `${ids.length} aset ditandai DITOLAK.`
                        : `${ids.length} aset ditandai PERLU REVISI.`;
                showToast(label, 'success');
                await refreshBoth();
            }
            setFindingModal(null);
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal menyimpan catatan temuan.', 'error');
        } finally {
            setBusyKey('');
        }
    };

    const handleReconcileSubmit = async (e) => {
        e.preventDefault();
        if (!reconcileModal || isReadOnlyUser) return;
        const { group, physicalQty, mode, note } = reconcileModal;
        const recorded = group.totalQty;
        const phys = Math.max(0, parseInt(physicalQty, 10) || 0);

        let validIds = [];
        let revisionIds = [];
        let revisionNote = note.trim();

        if (mode === 'ALL_REVISION' || phys === 0 || phys >= recorded) {
            revisionIds = group.assetIds;
            if (!revisionNote) {
                if (phys > recorded) {
                    revisionNote = `Kelebihan fisik: tercatat ${recorded}, fisik ditemukan ${phys} (+${phys - recorded} belum tercatat)`;
                } else if (phys === 0) {
                    revisionNote = `Fisik tidak ditemukan di ruangan (tercatat ${recorded}, fisik 0)`;
                } else {
                    revisionNote = 'Perlu pemeriksaan / perbaikan data aset';
                }
            }
        } else {
            // Prioritize keeping already-validated items in validIds first
            const sortedItems = [...group.items].sort((a, b) => {
                const av = a.validationStatus === 'VALIDATED' ? 0 : 1;
                const bv = b.validationStatus === 'VALIDATED' ? 0 : 1;
                return av - bv;
            });
            validIds = sortedItems.slice(0, phys).map((i) => i.id);
            revisionIds = sortedItems.slice(phys).map((i) => i.id);
            const diffText = `Selisih fisik: tercatat ${recorded}, fisik ditemukan ${phys} (kurang ${recorded - phys})`;
            revisionNote = revisionNote ? `${diffText}. ${revisionNote}` : diffText;
        }

        setBusyKey(`reconcile-${group.groupKey}`);
        try {
            const res = await api.post('/assets/validation/group-reconcile', {
                validIds,
                revisionIds,
                validNote: phys < recorded && validIds.length > 0 ? `Cocok fisik (${phys} dari ${recorded} tercatat)` : '',
                revisionNote
            });
            showToast(res.data?.message || 'Rekonsiliasi grup tersimpan.');
            setReconcileModal(null);
            await refreshBoth();
        } catch (err) {
            showToast(err.response?.data?.error || 'Gagal menyimpan rekonsiliasi.', 'error');
        } finally {
            setBusyKey('');
        }
    };

    const toggleExpandGroup = (groupKey) => {
        setExpandedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
    };

    const toggleSelectItem = (groupKey, assetId) => {
        setSelectedByGroup((prev) => {
            const cur = prev[groupKey] || [];
            const next = cur.includes(assetId) ? cur.filter((id) => id !== assetId) : [...cur, assetId];
            return { ...prev, [groupKey]: next };
        });
    };

    const toggleSelectAllInGroup = (group) => {
        setSelectedByGroup((prev) => {
            const cur = prev[group.groupKey] || [];
            const allSelected = cur.length === group.assetIds.length;
            return { ...prev, [group.groupKey]: allSelected ? [] : [...group.assetIds] };
        });
    };

    const currentRoomMeta = useMemo(
        () => (overview.rooms || []).find((r) => String(r.id) === String(selectedRoom)),
        [overview.rooms, selectedRoom]
    );

    const totals = overview.totals || {};

    return (
        <div className="space-y-4">
            {/* Floating Toast */}
            {toast && (
                <div
                    className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-xl border text-xs sm:text-sm font-bold flex items-center gap-2 animate-in slide-in-from-bottom-3 duration-200 ${
                        toast.type === 'error'
                            ? 'bg-red-600 text-white border-red-700'
                            : 'bg-emerald-600 text-white border-emerald-700'
                    }`}
                >
                    {toast.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
                    <span>{toast.message}</span>
                </div>
            )}

            {/* Top Unit Bar + Overall Progress */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-3 flex-1">
                        <div className="relative min-w-[220px] flex-1 sm:flex-initial">
                            <Building2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-indigo-500 pointer-events-none" />
                            <select
                                value={selectedUnit}
                                disabled={!isGlobalAdmin}
                                onChange={(e) => {
                                    onUnitChange(e.target.value);
                                    onRoomChange('');
                                }}
                                className="w-full pl-9 pr-4 py-2.5 text-sm font-bold bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-60"
                            >
                                <option value="">Semua Unit</option>
                                {units.map((u) => (
                                    <option key={u.id} value={u.id}>{u.name}</option>
                                ))}
                            </select>
                        </div>

                        <div className="flex-1 min-w-[220px]">
                            <div className="flex items-center justify-between text-xs mb-1">
                                <span className="font-bold text-slate-700">
                                    Progres Validasi: <span className="text-emerald-600">{totals.validated || 0}</span> / {totals.total || 0} aset
                                </span>
                                <span className="font-black text-indigo-700">{totals.progressPercent || 0}%</span>
                            </div>
                            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-gradient-to-r from-indigo-500 to-emerald-500 rounded-full transition-all duration-500"
                                    style={{ width: `${totals.progressPercent || 0}%` }}
                                />
                            </div>
                            <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] text-slate-500">
                                <span>Ruangan tuntas: <strong className="text-slate-700">{totals.completedRooms || 0} / {totals.totalRoomsWithAssets || 0}</strong></span>
                                <span>Belum cek: <strong className="text-amber-600">{totals.unverified || 0}</strong></span>
                                {(totals.needsUpdate || 0) > 0 && (
                                    <span>Perlu revisi: <strong className="text-orange-600">{totals.needsUpdate}</strong></span>
                                )}
                            </div>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={refreshBoth}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    >
                        <RefreshCw size={14} className={loadingOverview || loadingRoom ? 'animate-spin' : ''} /> Muat Ulang
                    </button>
                </div>
            </div>

            {/* Main 2-Column Workspace: Left Room Picker + Right Grouped Asset Validation */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* LEFT: Room Picker */}
                <div className="lg:col-span-4 xl:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col lg:max-h-[76vh]">
                    <div className="p-3.5 border-b border-slate-100 space-y-2.5 bg-slate-50/70">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                                <MapPin size={14} className="text-indigo-600" /> Pilih Ruangan
                            </span>
                            <span className="text-[11px] font-bold text-slate-400">{filteredRooms.length} ruang</span>
                        </div>

                        <div className="relative">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={roomSearch}
                                onChange={(e) => setRoomSearch(e.target.value)}
                                placeholder="Cari ruangan..."
                                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                            />
                        </div>

                        <div className="grid grid-cols-3 gap-1 bg-slate-200/70 p-0.5 rounded-lg text-[11px] font-bold">
                            {[
                                { id: 'PENDING', label: 'Belum' },
                                { id: 'DONE', label: 'Selesai ✓' },
                                { id: 'ALL', label: 'Semua' }
                            ].map((t) => (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => setRoomFilterTab(t.id)}
                                    className={`py-1 rounded-md transition-all ${
                                        roomFilterTab === t.id
                                            ? 'bg-white text-indigo-700 shadow-sm'
                                            : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="overflow-y-auto divide-y divide-slate-100 max-h-[300px] lg:max-h-none flex-1">
                        {loadingOverview ? (
                            <div className="p-6 text-center text-xs text-slate-400">Memuat ruangan...</div>
                        ) : filteredRooms.length === 0 ? (
                            <div className="p-6 text-center text-xs text-slate-400 space-y-2">
                                <p>Tidak ada ruangan pada filter ini.</p>
                                {roomFilterTab !== 'ALL' && (
                                    <button
                                        type="button"
                                        onClick={() => setRoomFilterTab('ALL')}
                                        className="text-indigo-600 font-bold hover:underline"
                                    >
                                        Tampilkan Semua Ruangan
                                    </button>
                                )}
                            </div>
                        ) : (
                            filteredRooms.map((r) => {
                                const isActive = String(r.id) === String(selectedRoom);
                                const isDone = r.total > 0 && r.validated === r.total;
                                const pending = r.total - r.validated;
                                return (
                                    <button
                                        key={r.id}
                                        type="button"
                                        onClick={() => onRoomChange(String(r.id))}
                                        className={`w-full text-left px-3.5 py-3 transition-all flex items-start justify-between gap-2 ${
                                            isActive
                                                ? 'bg-indigo-50 border-l-4 border-l-indigo-600'
                                                : 'hover:bg-slate-50 border-l-4 border-l-transparent'
                                        }`}
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className={`text-xs font-bold truncate ${isActive ? 'text-indigo-900' : 'text-slate-800'}`}>
                                                {r.name}
                                            </div>
                                            <div className="text-[10px] text-slate-400 truncate mt-0.5">
                                                {!selectedUnit && r.unitName && r.unitName !== '-' ? `${r.unitName} • ` : ''}
                                                {r.building && r.building !== '-' ? `Gedung ${r.building}` : r.code}
                                            </div>
                                            {r.total > 0 && (
                                                <div className="w-full h-1 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                                                    <div
                                                        className={`h-full rounded-full ${isDone ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                                                        style={{ width: `${r.progressPercent}%` }}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                        <div className="shrink-0 text-right">
                                            {r.total === 0 ? (
                                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-400 font-semibold">
                                                    Kosong
                                                </span>
                                            ) : isDone ? (
                                                <span className="inline-flex items-center gap-0.5 text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold">
                                                    <Check size={10} /> {r.total}/{r.total}
                                                </span>
                                            ) : (
                                                <div className="flex flex-col items-end gap-0.5">
                                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                                                        {r.validated}/{r.total}
                                                    </span>
                                                    <span className="text-[9px] text-slate-400 font-semibold">
                                                        sisa {pending}
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* RIGHT: Selected Room Grouped Assets */}
                <div className="lg:col-span-8 xl:col-span-9 space-y-4">
                    {!selectedRoom ? (
                        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-2">
                            <MapPin size={36} className="mx-auto text-slate-300" />
                            <h3 className="text-base font-bold text-slate-700">Pilih Ruangan di Sebelah Kiri</h3>
                            <p className="text-xs text-slate-500">
                                Daftar aset dengan nama yang sama akan otomatis dikelompokkan beserta jumlah unitnya agar validasi jauh lebih cepat.
                            </p>
                        </div>
                    ) : loadingRoom && !roomData ? (
                        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-400">
                            Memuat rekap aset ruangan...
                        </div>
                    ) : (
                        <>
                            {/* Room Action Header */}
                            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                    <div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                <Layers size={12} /> {roomData?.summary?.totalGroups || 0} Jenis Barang
                                            </span>
                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                                                <Package size={12} /> {roomData?.summary?.totalAssets || 0} Total Unit
                                            </span>
                                            {roomData?.summary?.totalAssets > 0 && roomData?.summary?.validated === roomData?.summary?.totalAssets && (
                                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
                                                    <Sparkles size={12} /> Ruangan Tuntas 100%
                                                </span>
                                            )}
                                        </div>
                                        <h2 className="text-lg sm:text-xl font-black text-slate-900 mt-1.5">
                                            {roomData?.room?.name || currentRoomMeta?.name || 'Ruangan'}
                                        </h2>
                                        <p className="text-xs text-slate-500">
                                            {roomData?.room?.unit?.name || currentRoomMeta?.unitName || '-'}
                                            {roomData?.room?.building && roomData.room.building !== '-' ? ` • Gedung ${roomData.room.building}` : ''}
                                            {roomData?.room?.floor && roomData.room.floor !== '-' ? ` • Lt. ${roomData.room.floor}` : ''}
                                        </p>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                        {!isReadOnlyUser && (roomData?.summary?.allPendingIds?.length || 0) > 0 && (
                                            <button
                                                type="button"
                                                disabled={busyKey === 'whole-room'}
                                                onClick={handleValidateWholeRoom}
                                                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm disabled:opacity-50 transition-all"
                                            >
                                                <CheckCircle2 size={16} />
                                                Validkan Seluruh Ruangan ({roomData.summary.allPendingIds.length})
                                            </button>
                                        )}

                                        {onPrintKIR && selectedRoom && selectedRoom !== 'NO_ROOM' && (
                                            <button
                                                type="button"
                                                onClick={() => onPrintKIR()}
                                                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold"
                                                title="Cetak Kartu Inventaris Ruangan"
                                            >
                                                <Printer size={15} /> KIR
                                            </button>
                                        )}

                                        {nextPendingRoom && String(nextPendingRoom.id) !== String(selectedRoom) && (
                                            <button
                                                type="button"
                                                onClick={() => onRoomChange(String(nextPendingRoom.id))}
                                                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                                                title={`Lanjut ke ${nextPendingRoom.name}`}
                                            >
                                                Ruangan Berikutnya <ArrowRight size={14} />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Room Progress + Group Filter Bar */}
                                <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {[
                                            { id: 'ALL', label: `Semua (${roomData?.groups?.length || 0})` },
                                            { id: 'PENDING', label: `Belum Selesai (${(roomData?.groups || []).filter((g) => g.pendingIds.length > 0).length})` },
                                            { id: 'VALIDATED', label: `Sudah Valid (${(roomData?.groups || []).filter((g) => g.pendingIds.length === 0).length})` },
                                            { id: 'NEEDS_UPDATE', label: `Revisi (${(roomData?.groups || []).filter((g) => g.needsUpdateCount > 0).length})` }
                                        ].map((tab) => (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                onClick={() => setGroupStatusFilter(tab.id)}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
                                                    groupStatusFilter === tab.id
                                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                                }`}
                                            >
                                                {tab.label}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="relative w-full sm:w-56">
                                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                        <input
                                            type="text"
                                            value={groupSearch}
                                            onChange={(e) => setGroupSearch(e.target.value)}
                                            placeholder="Filter nama aset..."
                                            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Grouped Assets Cards */}
                            {filteredGroups.length === 0 ? (
                                <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-10 text-center text-sm text-slate-400">
                                    {(roomData?.groups?.length || 0) === 0
                                        ? 'Belum ada aset tercatat di ruangan ini.'
                                        : 'Tidak ada jenis aset yang sesuai dengan filter.'}
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {filteredGroups.map((group) => {
                                        const isExpanded = Boolean(expandedGroups[group.groupKey]);
                                        const isAllValid = group.pendingIds.length === 0;
                                        const selectedInGroup = selectedByGroup[group.groupKey] || [];
                                        const cond = group.conditions || {};
                                        const isBusy = busyKey === `grp-${group.groupKey}`;

                                        return (
                                            <div
                                                key={group.groupKey}
                                                className={`bg-white rounded-2xl border shadow-sm overflow-hidden transition-all ${
                                                    isAllValid
                                                        ? 'border-emerald-200/80 bg-emerald-50/10'
                                                        : group.needsUpdateCount > 0
                                                            ? 'border-orange-200'
                                                            : 'border-slate-200'
                                                }`}
                                            >
                                                {/* Group Summary Row */}
                                                <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                                                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                                                        {/* Big Quantity Badge */}
                                                        <div
                                                            className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center shrink-0 border ${
                                                                isAllValid
                                                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                                                    : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                                            }`}
                                                        >
                                                            <span className="text-xl font-black leading-none">{group.totalQty}</span>
                                                            <span className="text-[10px] font-bold uppercase mt-0.5 opacity-80">unit</span>
                                                        </div>

                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex flex-wrap items-center gap-2">
                                                                <h3 className="text-base font-extrabold text-slate-900">
                                                                    {group.name}
                                                                </h3>
                                                                {isAllValid ? (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
                                                                        <CheckCircle2 size={12} /> {group.validatedCount}/{group.totalQty} Valid
                                                                    </span>
                                                                ) : (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                                                                        {group.validatedCount}/{group.totalQty} Valid
                                                                    </span>
                                                                )}
                                                                {group.needsUpdateCount > 0 && (
                                                                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-100 text-orange-700">
                                                                        {group.needsUpdateCount} Revisi
                                                                    </span>
                                                                )}
                                                            </div>

                                                            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-slate-500">
                                                                {group.categories?.length > 0 && (
                                                                    <span className="font-semibold text-slate-600">{group.categories.join(', ')}</span>
                                                                )}
                                                                {group.brands?.length > 0 && (
                                                                    <span>• Merk: {group.brands.slice(0, 3).join(', ')}{group.brands.length > 3 ? '...' : ''}</span>
                                                                )}
                                                                <span className="flex flex-wrap items-center gap-1.5 ml-1">
                                                                    {cond.BAIK > 0 && (
                                                                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[10px]">
                                                                            {cond.BAIK} Baik
                                                                        </span>
                                                                    )}
                                                                    {cond.RUSAK_RINGAN > 0 && (
                                                                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-bold text-[10px]">
                                                                            {cond.RUSAK_RINGAN} Rusak Ringan
                                                                        </span>
                                                                    )}
                                                                    {cond.RUSAK_BERAT > 0 && (
                                                                        <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 font-bold text-[10px]">
                                                                            {cond.RUSAK_BERAT} Rusak Berat
                                                                        </span>
                                                                    )}
                                                                </span>
                                                            </div>
                                                            {(() => {
                                                                const noteEntries = [];
                                                                const seen = new Set();
                                                                for (const it of group.items || []) {
                                                                    const n = String(it.validationNote || '').trim();
                                                                    if (!n || seen.has(n)) continue;
                                                                    seen.add(n);
                                                                    const vName = it.validatedBy?.name || it.validatedBy?.username || '';
                                                                    noteEntries.push({ note: n, validator: vName });
                                                                }
                                                                if (noteEntries.length === 0) return null;
                                                                return (
                                                                    <div className="mt-2 flex flex-wrap items-start gap-1.5 text-[11px] bg-amber-50/90 border border-amber-200 text-amber-900 px-2.5 py-1.5 rounded-lg">
                                                                        <MessageSquareText size={13} className="text-amber-600 shrink-0 mt-0.5" />
                                                                        <div className="space-y-0.5">
                                                                            <span className="font-bold">Temuan Validator: </span>
                                                                            {noteEntries.slice(0, 2).map((entry, idx) => (
                                                                                <span key={idx} className="mr-2">
                                                                                    {entry.note}
                                                                                    {entry.validator ? <span className="text-amber-700 font-semibold"> ({entry.validator})</span> : null}
                                                                                    {idx === 0 && noteEntries.length > 1 ? ' •' : ''}
                                                                                </span>
                                                                            ))}
                                                                            {noteEntries.length > 2 && (
                                                                                <span className="text-amber-700 font-semibold">+{noteEntries.length - 2} catatan lainnya</span>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })()}
                                                        </div>
                                                    </div>

                                                    {/* Group Quick Actions */}
                                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                                        {!isReadOnlyUser && !isAllValid && (
                                                            <button
                                                                type="button"
                                                                disabled={isBusy}
                                                                onClick={() =>
                                                                    handleValidateIds(
                                                                        group.pendingIds,
                                                                        'VALIDATED',
                                                                        `Validasi cepat grup ${group.name} (${group.totalQty} unit)`,
                                                                        `grp-${group.groupKey}`
                                                                    )
                                                                }
                                                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm disabled:opacity-50"
                                                            >
                                                                <CheckCircle2 size={14} />
                                                                {isBusy ? 'Menyimpan...' : `Validkan ${group.pendingIds.length}`}
                                                            </button>
                                                        )}

                                                        {!isReadOnlyUser && (
                                                            <button
                                                                type="button"
                                                                onClick={() => openReconcileModal(group)}
                                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 text-xs font-bold"
                                                                title="Catat selisih jumlah fisik atau tandai perlu revisi"
                                                            >
                                                                <AlertTriangle size={14} /> Selisih / Revisi
                                                            </button>
                                                        )}

                                                        {!isReadOnlyUser && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    const firstNote = group.items.find((it) => it.validationNote)?.validationNote || '';
                                                                    openFindingModal({
                                                                        ids: group.assetIds,
                                                                        title: `Grup: ${group.name} (${group.totalQty} unit)`,
                                                                        defaultStatus: 'KEEP',
                                                                        initialNote: firstNote,
                                                                        key: `note-grp-${group.groupKey}`
                                                                    });
                                                                }}
                                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold"
                                                                title="Tambah / ubah catatan temuan validator untuk grup ini"
                                                            >
                                                                <MessageSquareText size={14} /> Catatan
                                                            </button>
                                                        )}

                                                        {!isReadOnlyUser && isAllValid && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleValidateIds(
                                                                        group.assetIds,
                                                                        'UNVERIFIED',
                                                                        '',
                                                                        `grp-${group.groupKey}`
                                                                    )
                                                                }
                                                                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 border border-slate-200"
                                                                title="Batalkan status valid grup ini"
                                                            >
                                                                <RotateCcw size={14} />
                                                            </button>
                                                        )}

                                                        <button
                                                            type="button"
                                                            onClick={() => toggleExpandGroup(group.groupKey)}
                                                            className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                                                                isExpanded
                                                                    ? 'bg-slate-900 text-white border-slate-900'
                                                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                                            }`}
                                                        >
                                                            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                            Rincian
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Expanded Individual Items Table (Inline Condition + Inline Move + Selective Validate) */}
                                                {isExpanded && (
                                                    <div className="border-t border-slate-200 bg-slate-50/70">
                                                        {/* Group Multi-Select Bulk Action Bar */}
                                                        {!isReadOnlyUser && selectedInGroup.length > 0 && (
                                                            <div className="px-4 py-2.5 bg-indigo-50 border-b border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                                                                <span className="font-bold text-indigo-900">
                                                                    {selectedInGroup.length} item terpilih:
                                                                </span>
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleValidateIds(selectedInGroup, 'VALIDATED', 'Validasi pilihan rincian', `sel-${group.groupKey}`)}
                                                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
                                                                    >
                                                                        ✓ Validkan ({selectedInGroup.length})
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            openFindingModal({
                                                                                ids: selectedInGroup,
                                                                                title: `${selectedInGroup.length} aset terpilih (${group.name})`,
                                                                                defaultStatus: 'NEEDS_UPDATE',
                                                                                initialNote: '',
                                                                                key: `sel-${group.groupKey}`
                                                                            })
                                                                        }
                                                                        className="px-2.5 py-1 rounded-lg bg-orange-600 text-white font-bold hover:bg-orange-700"
                                                                    >
                                                                        ! Revisi / Catatan ({selectedInGroup.length})
                                                                    </button>
                                                                    <select
                                                                        defaultValue=""
                                                                        onChange={(e) => {
                                                                            if (!e.target.value) return;
                                                                            handleQuickUpdate(
                                                                                selectedInGroup,
                                                                                { condition: e.target.value },
                                                                                `Kondisi ${selectedInGroup.length} aset diubah ke ${e.target.value.replace('_', ' ')}.`,
                                                                                `cond-bulk-${group.groupKey}`
                                                                            );
                                                                            e.target.value = '';
                                                                        }}
                                                                        className="px-2 py-1 rounded-lg border border-indigo-300 bg-white text-slate-700 font-semibold"
                                                                    >
                                                                        <option value="">Ubah Kondisi Massal...</option>
                                                                        {CONDITION_OPTIONS.filter((c) => c.value !== 'DISPOSED').map((c) => (
                                                                            <option key={c.value} value={c.value}>{c.label}</option>
                                                                        ))}
                                                                    </select>
                                                                    <div className="flex items-center gap-1">
                                                                        <select
                                                                            value={bulkMoveTarget[group.groupKey] || ''}
                                                                            onChange={(e) => setBulkMoveTarget((p) => ({ ...p, [group.groupKey]: e.target.value }))}
                                                                            className="px-2 py-1 rounded-lg border border-indigo-300 bg-white text-slate-700 font-semibold max-w-[180px]"
                                                                        >
                                                                            <option value="">Pindah ke ruangan...</option>
                                                                            {moveRoomOptions.sameUnit.length > 0 && (
                                                                                <optgroup label="Unit Ini">
                                                                                    {moveRoomOptions.sameUnit.map((rm) => (
                                                                                        <option key={rm.id} value={rm.id}>{rm.name}</option>
                                                                                    ))}
                                                                                </optgroup>
                                                                            )}
                                                                            {isGlobalAdmin && moveRoomOptions.otherUnits.length > 0 && (
                                                                                <optgroup label="Unit Lain">
                                                                                    {moveRoomOptions.otherUnits.map((rm) => (
                                                                                        <option key={rm.id} value={rm.id}>
                                                                                            {rm.name} ({rm.unit?.name || '-'})
                                                                                        </option>
                                                                                    ))}
                                                                                </optgroup>
                                                                            )}
                                                                        </select>
                                                                        {bulkMoveTarget[group.groupKey] && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    const targetRm = allRooms.find((r) => String(r.id) === String(bulkMoveTarget[group.groupKey]));
                                                                                    if (window.confirm(`Pindahkan ${selectedInGroup.length} aset ke ruangan "${targetRm?.name || ''}"?`)) {
                                                                                        handleQuickUpdate(
                                                                                            selectedInGroup,
                                                                                            { roomId: bulkMoveTarget[group.groupKey] },
                                                                                            `${selectedInGroup.length} aset dipindahkan ke ${targetRm?.name || 'ruangan baru'}.`,
                                                                                            `move-bulk-${group.groupKey}`
                                                                                        );
                                                                                        setBulkMoveTarget((p) => ({ ...p, [group.groupKey]: '' }));
                                                                                    }
                                                                                }}
                                                                                className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold hover:bg-indigo-700"
                                                                            >
                                                                                Pindah
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        )}

                                                        <div className="overflow-x-auto">
                                                            <table className="w-full text-xs text-left">
                                                                <thead className="bg-slate-100/80 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                                                                    <tr>
                                                                        {!isReadOnlyUser && (
                                                                            <th className="px-3 py-2.5 w-8 text-center">
                                                                                <input
                                                                                    type="checkbox"
                                                                                    checked={selectedInGroup.length === group.assetIds.length && group.assetIds.length > 0}
                                                                                    onChange={() => toggleSelectAllInGroup(group)}
                                                                                    className="rounded border-slate-300 text-indigo-600"
                                                                                />
                                                                            </th>
                                                                        )}
                                                                        <th className="px-3 py-2.5">Kode & Detail</th>
                                                                        <th className="px-3 py-2.5">Kondisi (Edit Cepat)</th>
                                                                        <th className="px-3 py-2.5">Pindah Ruangan</th>
                                                                        <th className="px-3 py-2.5">Status Validasi</th>
                                                                        {!isReadOnlyUser && <th className="px-3 py-2.5 text-right">Aksi 1-Klik</th>}
                                                                    </tr>
                                                                </thead>
                                                                <tbody className="divide-y divide-slate-200/70 bg-white">
                                                                    {group.items.map((item) => {
                                                                        const isChecked = selectedInGroup.includes(item.id);
                                                                        const condObj = CONDITION_OPTIONS.find((c) => c.value === item.condition) || CONDITION_OPTIONS[0];
                                                                        return (
                                                                            <tr key={item.id} className={`hover:bg-slate-50 ${isChecked ? 'bg-indigo-50/40' : ''}`}>
                                                                                {!isReadOnlyUser && (
                                                                                    <td className="px-3 py-2.5 text-center">
                                                                                        <input
                                                                                            type="checkbox"
                                                                                            checked={isChecked}
                                                                                            onChange={() => toggleSelectItem(group.groupKey, item.id)}
                                                                                            className="rounded border-slate-300 text-indigo-600"
                                                                                        />
                                                                                    </td>
                                                                                )}
                                                                                <td className="px-3 py-2.5">
                                                                                    <div className="flex items-center gap-1.5">
                                                                                        <Link
                                                                                            to={`/aset/view/${item.id}`}
                                                                                            target="_blank"
                                                                                            rel="noreferrer"
                                                                                            className="font-mono font-bold text-indigo-700 hover:underline inline-flex items-center gap-1"
                                                                                        >
                                                                                            {item.code}
                                                                                            <ExternalLink size={10} />
                                                                                        </Link>
                                                                                    </div>
                                                                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                                                                        {item.brand ? `${item.brand} • ` : ''}
                                                                                        PIC: {item.picName || item.pic?.name || '-'} • Rp {(item.price || 0).toLocaleString('id-ID')}
                                                                                    </div>
                                                                                    {item.validationNote && (
                                                                                        <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 px-2 py-1 rounded-lg mt-1.5 inline-flex items-start gap-1.5">
                                                                                            <MessageSquareText size={12} className="text-amber-600 shrink-0 mt-0.5" />
                                                                                            <div>
                                                                                                <span className="font-bold">Temuan Validator: </span>
                                                                                                <span>{item.validationNote}</span>
                                                                                                {(item.validatedBy?.name || item.validatedBy?.username) && (
                                                                                                    <span className="text-[10px] text-amber-700 font-semibold ml-1.5">
                                                                                                        — {item.validatedBy.name || item.validatedBy.username}
                                                                                                        {item.validatedAt ? ` (${new Date(item.validatedAt).toLocaleDateString('id-ID')})` : ''}
                                                                                                    </span>
                                                                                                )}
                                                                                            </div>
                                                                                        </div>
                                                                                    )}
                                                                                </td>
                                                                                <td className="px-3 py-2.5">
                                                                                    {isReadOnlyUser ? (
                                                                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${condObj.cls}`}>
                                                                                            {condObj.label}
                                                                                        </span>
                                                                                    ) : (
                                                                                        <select
                                                                                            value={item.condition || 'BAIK'}
                                                                                            disabled={busyKey === `cond-${item.id}`}
                                                                                            onChange={(e) =>
                                                                                                handleQuickUpdate(
                                                                                                    [item.id],
                                                                                                    { condition: e.target.value },
                                                                                                    `Kondisi ${item.code} diubah ke ${e.target.value.replace('_', ' ')}.`,
                                                                                                    `cond-${item.id}`
                                                                                                )
                                                                                            }
                                                                                            className={`px-2 py-1 rounded-lg text-[11px] font-bold border outline-none cursor-pointer ${condObj.cls}`}
                                                                                        >
                                                                                            {CONDITION_OPTIONS.map((opt) => (
                                                                                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                                                            ))}
                                                                                        </select>
                                                                                    )}
                                                                                </td>
                                                                                <td className="px-3 py-2.5">
                                                                                    {isReadOnlyUser ? (
                                                                                        <span className="text-slate-500">{item.room?.name || '-'}</span>
                                                                                    ) : (
                                                                                        <select
                                                                                            value={item.roomId ? String(item.roomId) : ''}
                                                                                            disabled={busyKey === `room-${item.id}`}
                                                                                            onChange={(e) => {
                                                                                                const nextRmId = e.target.value;
                                                                                                const targetRm = allRooms.find((r) => String(r.id) === nextRmId);
                                                                                                if (!nextRmId) return;
                                                                                                if (window.confirm(`Pindahkan ${item.code} ke ruangan "${targetRm?.name || ''}"?`)) {
                                                                                                    handleQuickUpdate(
                                                                                                        [item.id],
                                                                                                        { roomId: nextRmId },
                                                                                                        `${item.code} dipindahkan ke ${targetRm?.name || 'ruangan baru'}.`,
                                                                                                        `room-${item.id}`
                                                                                                    );
                                                                                                }
                                                                                            }}
                                                                                            className="px-2 py-1 rounded-lg text-[11px] bg-slate-50 border border-slate-200 text-slate-700 max-w-[165px] cursor-pointer"
                                                                                        >
                                                                                            <option value="">-- Tanpa Ruang --</option>
                                                                                            {moveRoomOptions.sameUnit.length > 0 && (
                                                                                                <optgroup label="Unit Ini">
                                                                                                    {moveRoomOptions.sameUnit.map((rm) => (
                                                                                                        <option key={rm.id} value={String(rm.id)}>{rm.name}</option>
                                                                                                    ))}
                                                                                                </optgroup>
                                                                                            )}
                                                                                            {isGlobalAdmin && moveRoomOptions.otherUnits.length > 0 && (
                                                                                                <optgroup label="Unit Lain">
                                                                                                    {moveRoomOptions.otherUnits.map((rm) => (
                                                                                                        <option key={rm.id} value={String(rm.id)}>
                                                                                                            {rm.name} ({rm.unit?.name || '-'})
                                                                                                        </option>
                                                                                                    ))}
                                                                                                </optgroup>
                                                                                            )}
                                                                                        </select>
                                                                                    )}
                                                                                </td>
                                                                                <td className="px-3 py-2.5">
                                                                                    {item.validationStatus === 'VALIDATED' ? (
                                                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                                                                            <Check size={10} /> VALID
                                                                                        </span>
                                                                                    ) : item.validationStatus === 'NEEDS_UPDATE' ? (
                                                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-700">
                                                                                            <AlertTriangle size={10} /> REVISI
                                                                                        </span>
                                                                                    ) : (
                                                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">
                                                                                            BELUM CEK
                                                                                        </span>
                                                                                    )}
                                                                                </td>
                                                                                {!isReadOnlyUser && (
                                                                                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                                                                        <div className="inline-flex items-center gap-1">
                                                                                            {item.validationStatus !== 'VALIDATED' && (
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={() => handleValidateIds([item.id], 'VALIDATED', '', `item-${item.id}`)}
                                                                                                    className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold border border-emerald-200"
                                                                                                    title="Tandai Valid"
                                                                                                >
                                                                                                    ✓ Valid
                                                                                                </button>
                                                                                            )}
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={() =>
                                                                                                    openFindingModal({
                                                                                                        ids: [item.id],
                                                                                                        title: `${item.code} — ${item.name || group.name}`,
                                                                                                        defaultStatus: 'KEEP',
                                                                                                        initialNote: item.validationNote || '',
                                                                                                        key: `note-${item.id}`
                                                                                                    })
                                                                                                }
                                                                                                className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold border border-amber-200 inline-flex items-center gap-1"
                                                                                                title="Tambah / Edit Catatan Temuan Validator"
                                                                                            >
                                                                                                <MessageSquareText size={11} /> Catatan
                                                                                            </button>
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={() =>
                                                                                                    openFindingModal({
                                                                                                        ids: [item.id],
                                                                                                        title: `${item.code} — ${item.name || group.name}`,
                                                                                                        defaultStatus: 'NEEDS_UPDATE',
                                                                                                        initialNote: item.validationNote || '',
                                                                                                        key: `item-${item.id}`
                                                                                                    })
                                                                                                }
                                                                                                className="px-2 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-700 font-bold border border-orange-200"
                                                                                                title="Tandai Perlu Revisi"
                                                                                            >
                                                                                                ! Revisi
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
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* Modal Selisih Jumlah Fisik / Revisi Grup */}
            {reconcileModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <form
                        onSubmit={handleReconcileSubmit}
                        className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150"
                    >
                        <div className="px-5 py-4 bg-orange-600 text-white flex items-center justify-between">
                            <div>
                                <div className="text-[11px] font-bold uppercase text-orange-100">Cek Selisih Fisik / Revisi Grup</div>
                                <h3 className="text-base font-extrabold">{reconcileModal.group.name}</h3>
                            </div>
                            <button type="button" onClick={() => setReconcileModal(null)} className="p-1.5 hover:bg-white/15 rounded-lg">
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-5 space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                                    <div className="text-[10px] font-bold uppercase text-slate-400">Tercatat di Sistem</div>
                                    <div className="text-2xl font-black text-slate-800 mt-0.5">{reconcileModal.group.totalQty} <span className="text-xs font-semibold">unit</span></div>
                                </div>
                                <div className="p-3 rounded-xl bg-orange-50 border border-orange-200">
                                    <label className="block text-[10px] font-bold uppercase text-orange-700">Jumlah Fisik Ada</label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={reconcileModal.physicalQty}
                                        onChange={(e) => setReconcileModal((p) => ({ ...p, physicalQty: e.target.value }))}
                                        className="w-full mt-1 px-2.5 py-1 text-xl font-black text-orange-900 bg-white border border-orange-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-400"
                                    />
                                </div>
                            </div>

                            {(() => {
                                const rec = reconcileModal.group.totalQty;
                                const phys = Math.max(0, parseInt(reconcileModal.physicalQty, 10) || 0);
                                if (phys > 0 && phys < rec) {
                                    return (
                                        <div className="space-y-2">
                                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                                                <strong>Otomatis Pisah Status:</strong> <strong>{phys} unit</strong> akan ditandai <span className="font-bold text-emerald-700">VALID</span>, dan <strong>{rec - phys} unit</strong> sisanya ditandai <span className="font-bold text-orange-700">PERLU REVISI</span>.
                                            </div>
                                            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={reconcileModal.mode === 'ALL_REVISION'}
                                                    onChange={(e) => setReconcileModal((p) => ({ ...p, mode: e.target.checked ? 'ALL_REVISION' : 'SPLIT' }))}
                                                    className="rounded border-slate-300 text-orange-600"
                                                />
                                                Tandai semua {rec} unit sebagai Perlu Revisi saja
                                            </label>
                                        </div>
                                    );
                                }
                                if (phys > rec) {
                                    return (
                                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                                            Fisik lebih banyak <strong>+{phys - rec} unit</strong> dari catatan sistem. Seluruh grup akan ditandai <strong>Perlu Revisi</strong> dengan catatan kelebihan fisik.
                                        </div>
                                    );
                                }
                                return (
                                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                                        {phys === 0
                                            ? `Semua ${rec} unit akan ditandai Perlu Revisi (fisik tidak ditemukan).`
                                            : `Jumlah sama (${rec} unit) — grup akan ditandai Perlu Revisi sesuai catatan di bawah.`}
                                    </div>
                                );
                            })()}

                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1.5">Catatan Cepat</label>
                                <div className="flex flex-wrap gap-1.5 mb-2">
                                    {QUICK_NOTE_PRESETS.map((preset) => (
                                        <button
                                            key={preset}
                                            type="button"
                                            onClick={() => setReconcileModal((p) => ({ ...p, note: preset }))}
                                            className="px-2 py-1 text-[11px] rounded-lg bg-slate-100 hover:bg-orange-100 hover:text-orange-800 text-slate-600 font-medium transition-colors"
                                        >
                                            {preset}
                                        </button>
                                    ))}
                                </div>
                                <textarea
                                    rows={2}
                                    value={reconcileModal.note}
                                    onChange={(e) => setReconcileModal((p) => ({ ...p, note: e.target.value }))}
                                    placeholder="Tambahkan keterangan (opsional)..."
                                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400"
                                />
                            </div>
                        </div>

                        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setReconcileModal(null)}
                                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={Boolean(busyKey)}
                                className="px-4 py-2 text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white rounded-xl shadow-sm disabled:opacity-50"
                            >
                                Simpan Status Revisi
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Modal Catatan Temuan Validator */}
            {findingModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <form
                        onSubmit={handleFindingSubmit}
                        className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150"
                    >
                        <div className="px-5 py-4 bg-amber-600 text-white flex items-center justify-between">
                            <div>
                                <div className="text-[11px] font-bold uppercase text-amber-100">Catatan Temuan Validator</div>
                                <h3 className="text-sm sm:text-base font-extrabold line-clamp-1">{findingModal.title}</h3>
                            </div>
                            <button type="button" onClick={() => setFindingModal(null)} className="p-1.5 hover:bg-white/15 rounded-lg">
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-5 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1.5">Tindakan Status Validasi</label>
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    {[
                                        { value: 'KEEP', label: 'Simpan Catatan Saja', cls: 'border-slate-300 bg-slate-50 text-slate-800' },
                                        { value: 'VALIDATED', label: 'Tandai Valid + Catatan', cls: 'border-emerald-300 bg-emerald-50 text-emerald-800' },
                                        { value: 'NEEDS_UPDATE', label: 'Perlu Revisi', cls: 'border-orange-300 bg-orange-50 text-orange-800' },
                                        { value: 'REJECTED', label: 'Ditolak', cls: 'border-red-300 bg-red-50 text-red-800' }
                                    ].map((opt) => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setFindingModal((p) => ({ ...p, status: opt.value }))}
                                            className={`px-3 py-2 rounded-xl border font-bold text-left transition-all ${
                                                findingModal.status === opt.value
                                                    ? `${opt.cls} ring-2 ring-amber-500 ring-offset-1`
                                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                            }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1.5">Template Cepat Temuan</label>
                                <div className="flex flex-wrap gap-1.5 mb-2">
                                    {QUICK_NOTE_PRESETS.map((preset) => (
                                        <button
                                            key={preset}
                                            type="button"
                                            onClick={() => setFindingModal((p) => ({ ...p, note: preset }))}
                                            className="px-2 py-1 text-[11px] rounded-lg bg-slate-100 hover:bg-amber-100 hover:text-amber-900 text-slate-600 font-medium transition-colors"
                                        >
                                            {preset}
                                        </button>
                                    ))}
                                </div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Catatan Temuan dari Validator</label>
                                <textarea
                                    rows={3}
                                    value={findingModal.note}
                                    onChange={(e) => setFindingModal((p) => ({ ...p, note: e.target.value }))}
                                    placeholder="Tuliskan temuan lapangan, kondisi barang, kekurangan kelengkapan, dll..."
                                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-400"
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
                                disabled={Boolean(busyKey)}
                                className="px-4 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-xl shadow-sm disabled:opacity-50"
                            >
                                {busyKey ? 'Menyimpan...' : 'Simpan Temuan'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};

export default RoomValidationView;
