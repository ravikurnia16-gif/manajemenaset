import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
    X, CheckCircle2, Split, Trash2, AlertCircle, ExternalLink,
    PackageCheck, Wrench, HandCoins, Camera, Sparkles, ArrowRight
} from 'lucide-react';
import api from '../../lib/axios';

const formatRp = (val) => `Rp ${(Number(val) || 0).toLocaleString('id-ID')}`;

const FinalizeAssetModal = ({
    procurement,
    categories = [],
    units = [],
    rooms = [],
    users = [],
    onClose,
    onFinalized
}) => {
    const defaultPurchaseDate = procurement.purchaseDate
        ? new Date(procurement.purchaseDate).toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10);

    const [allocations, setAllocations] = useState(() =>
        (procurement.items || []).map((it, idx) => ({
            key: `alloc-${it.id}-${idx}`,
            itemId: it.id,
            originalItemName: it.name,
            requestedQty: it.qty || 1,
            name: it.name || '',
            brand: it.brand || '',
            vendorName: it.vendorName || '',
            specification: it.spec || '',
            qty: it.qty || 1,
            price: Number(it.finalPrice ?? it.estPrice ?? 0),
            purchaseDate: defaultPurchaseDate,
            sourceOfFunds: it.fundingSource || 'Yayasan',
            categoryId: '',
            unitId: procurement.unitId ? String(procurement.unitId) : '',
            roomId: '',
            usefulLife: 5,
            condition: 'BAIK',
            isLendable: false,
            rentalFee: '',
            needsRoutineMaintenance: false,
            maintenanceInterval: 180,
            picId: procurement.requesterUserId ? String(procurement.requesterUserId) : '',
            picName: procurement.requesterName || '',
            image: ''
        }))
    );

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [createdAssets, setCreatedAssets] = useState(null);

    const qtyCheckByItem = useMemo(() => {
        const map = {};
        for (const it of procurement.items || []) {
            map[it.id] = { requested: it.qty || 1, allocated: 0, name: it.name };
        }
        for (const a of allocations) {
            if (a.itemId && map[a.itemId]) {
                map[a.itemId].allocated += Math.max(1, parseInt(a.qty, 10) || 1);
            }
        }
        return map;
    }, [allocations, procurement.items]);

    const totalAssetsToCreate = useMemo(
        () => allocations.reduce((sum, a) => sum + Math.max(1, parseInt(a.qty, 10) || 1), 0),
        [allocations]
    );

    const updateAlloc = (idx, field, value) => {
        setAllocations((prev) =>
            prev.map((row, i) => {
                if (i !== idx) return row;
                const next = { ...row, [field]: value };
                if (field === 'categoryId') {
                    const cat = categories.find((c) => String(c.id) === String(value));
                    if (cat?.usefulLife) next.usefulLife = cat.usefulLife;
                }
                if (field === 'unitId') {
                    next.roomId = '';
                }
                if (field === 'picId') {
                    const u = users.find((usr) => String(usr.id) === String(value));
                    if (u) next.picName = u.name || u.username;
                }
                return next;
            })
        );
    };

    const handleSplitRow = (idx) => {
        setAllocations((prev) => {
            const target = prev[idx];
            const currentQty = parseInt(target.qty, 10) || 1;
            if (currentQty <= 1) return prev;
            const firstQty = currentQty - 1;
            const updatedFirst = { ...target, qty: firstQty };
            const clonedSecond = {
                ...target,
                key: `alloc-${target.itemId}-${Date.now()}-${Math.random()}`,
                qty: 1,
                roomId: ''
            };
            const next = [...prev];
            next.splice(idx, 1, updatedFirst, clonedSecond);
            return next;
        });
    };

    const handleRemoveSplitRow = (idx) => {
        setAllocations((prev) => {
            if (prev.length <= 1) return prev;
            const removed = prev[idx];
            const sameItemSiblings = prev.filter((r, i) => i !== idx && r.itemId === removed.itemId);
            if (sameItemSiblings.length === 0) return prev;
            const firstSiblingKey = sameItemSiblings[0].key;
            return prev
                .filter((_, i) => i !== idx)
                .map((r) =>
                    r.key === firstSiblingKey
                        ? { ...r, qty: (parseInt(r.qty, 10) || 1) + (parseInt(removed.qty, 10) || 1) }
                        : r
                );
        });
    };

    const handleImageUpload = (idx, file) => {
        if (!file) return;
        if (file.size > 3 * 1024 * 1024) {
            setError('Ukuran foto fisik maksimal 3 MB.');
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            updateAlloc(idx, 'image', reader.result);
        };
        reader.readAsDataURL(file);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');

        for (let i = 0; i < allocations.length; i++) {
            const a = allocations[i];
            if (!String(a.name || '').trim()) {
                setError(`Nama aset pada baris #${i + 1} wajib diisi.`);
                return;
            }
            if (!a.categoryId) {
                setError(`Kategori aset wajib dipilih untuk "${a.name}".`);
                return;
            }
            if (!a.unitId) {
                setError(`Unit penempatan wajib dipilih untuk "${a.name}".`);
                return;
            }
            if (!a.roomId) {
                setError(`Ruangan penempatan wajib dipilih untuk "${a.name}".`);
                return;
            }
        }

        if (!window.confirm(`Finalisasi dan daftarkan ${totalAssetsToCreate} aset resmi ke inventaris? Kode aset akan di-generate otomatis.`)) {
            return;
        }

        setSubmitting(true);
        try {
            const payload = {
                allocations: allocations.map((a) => ({
                    itemId: a.itemId,
                    name: a.name,
                    brand: a.brand || null,
                    vendorName: a.vendorName || null,
                    specification: a.specification || null,
                    qty: Math.max(1, parseInt(a.qty, 10) || 1),
                    price: parseFloat(a.price) || 0,
                    purchaseDate: a.purchaseDate,
                    sourceOfFunds: a.sourceOfFunds || 'Yayasan',
                    categoryId: parseInt(a.categoryId, 10),
                    unitId: parseInt(a.unitId, 10),
                    roomId: parseInt(a.roomId, 10),
                    usefulLife: parseInt(a.usefulLife, 10) || 5,
                    condition: a.condition || 'BAIK',
                    isLendable: Boolean(a.isLendable),
                    rentalFee: a.isLendable && a.rentalFee ? parseFloat(a.rentalFee) : null,
                    needsRoutineMaintenance: Boolean(a.needsRoutineMaintenance),
                    maintenanceInterval: parseInt(a.maintenanceInterval, 10) || 180,
                    picId: a.picId ? parseInt(a.picId, 10) : null,
                    picName: a.picName || null,
                    image: a.image || null
                }))
            };
            const res = await api.post(`/sikad-procurements/${procurement.id}/finalize`, payload);
            setCreatedAssets(res.data?.createdAssets || []);
            if (onFinalized) onFinalized(res.data?.procurement);
        } catch (err) {
            setError(err.response?.data?.error || 'Gagal memfinalisasi aset.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between">
                    <div>
                        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-100 uppercase tracking-wider">
                            <PackageCheck size={14} /> Tahap Finalisasi Aset (Pasca ACC Nota SIKAD Keuangan)
                        </div>
                        <h2 className="text-lg font-bold mt-0.5">{procurement.title}</h2>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-emerald-100 mt-1">
                            <span className="font-mono bg-white/15 px-2 py-0.5 rounded">{procurement.sikadId}</span>
                            <span>Pemohon: {procurement.requesterName} (NIY: {procurement.requesterNiy})</span>
                            <span>Unit: {procurement.unitName || '-'}</span>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-lg hover:bg-white/15 transition-colors"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Success View after Finalization */}
                {createdAssets ? (
                    <div className="p-8 text-center space-y-5 overflow-y-auto">
                        <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                            <Sparkles size={32} />
                        </div>
                        <div>
                            <h3 className="text-xl font-bold text-slate-800">
                                {createdAssets.length} Aset Resmi Berhasil Didaftarkan!
                            </h3>
                            <p className="text-sm text-slate-500 mt-1">
                                Kode aset telah dibuat otomatis, bukti nota SIKAD telah tertaut, dan notifikasi WA sudah dikirim ke pemohon.
                            </p>
                        </div>
                        <div className="max-w-2xl mx-auto bg-slate-50 border border-slate-200 rounded-xl p-4 text-left max-h-64 overflow-y-auto">
                            <div className="text-xs font-bold text-slate-500 uppercase mb-2">Daftar Kode Aset Terbentuk</div>
                            <ul className="divide-y divide-slate-200 text-sm">
                                {createdAssets.map((a) => (
                                    <li key={a.id} className="py-2 flex items-center justify-between gap-2">
                                        <div>
                                            <span className="font-mono font-bold text-emerald-700 mr-2">{a.code}</span>
                                            <span className="text-slate-800 font-medium">{a.name}</span>
                                        </div>
                                        <span className="text-xs text-slate-500">{formatRp(a.price)}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="flex items-center justify-center gap-3 pt-2">
                            <Link
                                to="/aset"
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold text-sm hover:bg-emerald-700"
                            >
                                Lihat di Data Aset <ArrowRight size={16} />
                            </Link>
                            <button
                                type="button"
                                onClick={onClose}
                                className="px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm hover:bg-slate-50"
                            >
                                Tutup
                            </button>
                        </div>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
                        <div className="p-6 overflow-y-auto space-y-5 flex-1 bg-slate-50">
                            {error && (
                                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
                                    <AlertCircle size={18} className="shrink-0 mt-0.5" />
                                    <span>{error}</span>
                                </div>
                            )}

                            {/* Finance Approval Banner */}
                            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3 text-sm">
                                <div className="flex items-start gap-2.5 text-emerald-900">
                                    <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                                    <div>
                                        <div className="font-bold">Bukti Nota Telah Di-ACC SIKAD Keuangan</div>
                                        <div className="text-xs text-emerald-800 mt-0.5">
                                            Disetujui oleh: <strong>{procurement.financeApprovedBy || 'SIKAD Keuangan'}</strong>
                                            {procurement.financeApprovedAt && (
                                                <> • {new Date(procurement.financeApprovedAt).toLocaleString('id-ID')}</>
                                            )}
                                            . Bukti nota akan otomatis ditautkan ke setiap aset yang difinalisasi.
                                        </div>
                                    </div>
                                </div>
                                {procurement.invoiceUrl && (
                                    <a
                                        href={procurement.invoiceUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-700 text-xs font-semibold hover:bg-emerald-100"
                                    >
                                        Lihat Bukti Nota (SIKAD) <ExternalLink size={13} />
                                    </a>
                                )}
                            </div>

                            {/* Allocation Cards */}
                            <div className="space-y-4">
                                {allocations.map((alloc, idx) => {
                                    const filteredRooms = alloc.unitId
                                        ? rooms.filter((r) => String(r.unitId) === String(alloc.unitId))
                                        : rooms;
                                    const sameItemCount = allocations.filter((r) => r.itemId === alloc.itemId).length;
                                    const qtyStatus = alloc.itemId ? qtyCheckByItem[alloc.itemId] : null;

                                    return (
                                        <div key={alloc.key} className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
                                            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                                                <div className="flex items-center gap-2">
                                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-teal-50 text-teal-700 border border-teal-200">
                                                        Alokasi #{idx + 1}
                                                    </span>
                                                    <span className="font-bold text-slate-800 text-sm">{alloc.originalItemName}</span>
                                                    {qtyStatus && (
                                                        <span
                                                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                                                                qtyStatus.allocated === qtyStatus.requested
                                                                    ? 'bg-emerald-50 text-emerald-700'
                                                                    : 'bg-amber-50 text-amber-700'
                                                            }`}
                                                        >
                                                            Total alokasi: {qtyStatus.allocated} / {qtyStatus.requested} unit
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    {parseInt(alloc.qty, 10) > 1 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSplitRow(idx)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100"
                                                        >
                                                            <Split size={13} /> Pecah Ruangan
                                                        </button>
                                                    )}
                                                    {sameItemCount > 1 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveSplitRow(idx)}
                                                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-lg text-red-600 hover:bg-red-50"
                                                            title="Gabungkan kembali qty ke baris utama"
                                                        >
                                                            <Trash2 size={13} /> Hapus Pecahan
                                                        </button>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Row 1: Identity & Value */}
                                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                                                <div className="md:col-span-4">
                                                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                                                        Nama Aset Resmi <span className="text-red-500">*</span>
                                                    </label>
                                                    <input
                                                        type="text"
                                                        required
                                                        value={alloc.name}
                                                        onChange={(e) => updateAlloc(idx, 'name', e.target.value)}
                                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                                                    />
                                                </div>
                                                <div className="md:col-span-2">
                                                    <label className="block text-xs font-semibold text-slate-600 mb-1">Merk / Brand</label>
                                                    <input
                                                        type="text"
                                                        value={alloc.brand}
                                                        onChange={(e) => updateAlloc(idx, 'brand', e.target.value)}
                                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                                                    />
                                                </div>
                                                <div className="md:col-span-2">
                                                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                                                        Jumlah Unit <span className="text-red-500">*</span>
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        required
                                                        value={alloc.qty}
                                                        onChange={(e) => updateAlloc(idx, 'qty', e.target.value)}
                                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-bold"
                                                    />
                                                </div>
                                                <div className="md:col-span-2">
                                                    <label className="block text-xs font-semibold text-slate-600 mb-1">Harga Satuan (Rp)</label>
                                                    <input
                                                        type="number"
                                                        value={alloc.price}
                                                        onChange={(e) => updateAlloc(idx, 'price', e.target.value)}
                                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                                                    />
                                                </div>
                                                <div className="md:col-span-2">
                                                    <label className="block text-xs font-semibold text-slate-600 mb-1">Tgl Perolehan</label>
                                                    <input
                                                        type="date"
                                                        value={alloc.purchaseDate}
                                                        onChange={(e) => updateAlloc(idx, 'purchaseDate', e.target.value)}
                                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                                                    />
                                                </div>
                                            </div>

                                            {/* Row 2: Category, Unit, Room (REQUIRED) */}
                                            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-emerald-50/60 p-3.5 rounded-xl border border-emerald-200/70">
                                                <div>
                                                    <label className="block text-xs font-bold text-emerald-900 mb-1">
                                                        Kategori Aset <span className="text-red-500">*</span>
                                                    </label>
                                                    <select
                                                        required
                                                        value={alloc.categoryId}
                                                        onChange={(e) => updateAlloc(idx, 'categoryId', e.target.value)}
                                                        className="w-full px-3 py-2 text-sm border border-emerald-300 rounded-lg bg-white"
                                                    >
                                                        <option value="">-- Pilih Kategori --</option>
                                                        {categories.map((c) => (
                                                            <option key={c.id} value={c.id}>
                                                                {c.code} — {c.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-emerald-900 mb-1">
                                                        Unit Penempatan <span className="text-red-500">*</span>
                                                    </label>
                                                    <select
                                                        required
                                                        value={alloc.unitId}
                                                        onChange={(e) => updateAlloc(idx, 'unitId', e.target.value)}
                                                        className="w-full px-3 py-2 text-sm border border-emerald-300 rounded-lg bg-white"
                                                    >
                                                        <option value="">-- Pilih Unit --</option>
                                                        {units.map((u) => (
                                                            <option key={u.id} value={u.id}>
                                                                {u.code} — {u.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-emerald-900 mb-1">
                                                        Ruangan Penempatan <span className="text-red-500">*</span>
                                                    </label>
                                                    <select
                                                        required
                                                        value={alloc.roomId}
                                                        onChange={(e) => updateAlloc(idx, 'roomId', e.target.value)}
                                                        className="w-full px-3 py-2 text-sm border border-emerald-300 rounded-lg bg-white"
                                                    >
                                                        <option value="">
                                                            {filteredRooms.length === 0 ? '-- Belum ada ruangan di unit ini --' : '-- Pilih Ruangan --'}
                                                        </option>
                                                        {filteredRooms.map((r) => (
                                                            <option key={r.id} value={r.id}>
                                                                {r.name} {r.building && r.building !== '-' ? `(${r.building})` : ''}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-emerald-900 mb-1">
                                                        PIC Aset (Default dr NIY)
                                                    </label>
                                                    <select
                                                        value={alloc.picId}
                                                        onChange={(e) => updateAlloc(idx, 'picId', e.target.value)}
                                                        className="w-full px-3 py-2 text-sm border border-emerald-300 rounded-lg bg-white"
                                                    >
                                                        <option value="">{alloc.picName ? `Manual: ${alloc.picName}` : '-- Pilih PIC --'}</option>
                                                        {users.map((u) => (
                                                            <option key={u.id} value={u.id}>
                                                                {u.name} {u.nip ? `(${u.nip})` : ''}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                            </div>

                                            {/* Row 3: Lendable, Routine Maintenance, Useful Life, Photo */}
                                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                                                {/* Bisa Dipinjam */}
                                                <div className="md:col-span-4 p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                                                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                                                        <input
                                                            type="checkbox"
                                                            checked={alloc.isLendable}
                                                            onChange={(e) => updateAlloc(idx, 'isLendable', e.target.checked)}
                                                            className="w-4 h-4 rounded text-emerald-600"
                                                        />
                                                        <HandCoins size={14} className="text-blue-600" />
                                                        Bisa Dipinjam (Peminjaman Aset)
                                                    </label>
                                                    {alloc.isLendable && (
                                                        <div>
                                                            <label className="block text-[11px] text-slate-500 mb-0.5">
                                                                Tarif Sewa / Hari (Opsional, Rp)
                                                            </label>
                                                            <input
                                                                type="number"
                                                                value={alloc.rentalFee}
                                                                onChange={(e) => updateAlloc(idx, 'rentalFee', e.target.value)}
                                                                placeholder="0 (Gratis)"
                                                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                                            />
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Perawatan Rutin */}
                                                <div className="md:col-span-4 p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                                                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                                                        <input
                                                            type="checkbox"
                                                            checked={alloc.needsRoutineMaintenance}
                                                            onChange={(e) => updateAlloc(idx, 'needsRoutineMaintenance', e.target.checked)}
                                                            className="w-4 h-4 rounded text-emerald-600"
                                                        />
                                                        <Wrench size={14} className="text-amber-600" />
                                                        Butuh Perawatan Rutin
                                                    </label>
                                                    {alloc.needsRoutineMaintenance && (
                                                        <div>
                                                            <label className="block text-[11px] text-slate-500 mb-0.5">
                                                                Interval Perawatan (Hari)
                                                            </label>
                                                            <input
                                                                type="number"
                                                                min="7"
                                                                value={alloc.maintenanceInterval}
                                                                onChange={(e) => updateAlloc(idx, 'maintenanceInterval', e.target.value)}
                                                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                                            />
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Umur Manfaat & Foto Fisik */}
                                                <div className="md:col-span-4 grid grid-cols-2 gap-2">
                                                    <div>
                                                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                                                            Umur Manfaat (Thn)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            value={alloc.usefulLife}
                                                            onChange={(e) => updateAlloc(idx, 'usefulLife', e.target.value)}
                                                            className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                                                            Foto Fisik (Opsional)
                                                        </label>
                                                        <label className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium border border-dashed border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50 text-slate-600">
                                                            <Camera size={14} />
                                                            {alloc.image ? 'Ganti Foto' : 'Upload'}
                                                            <input
                                                                type="file"
                                                                accept="image/*"
                                                                className="hidden"
                                                                onChange={(e) => handleImageUpload(idx, e.target.files?.[0])}
                                                            />
                                                        </label>
                                                        {alloc.image && (
                                                            <img
                                                                src={alloc.image}
                                                                alt="Preview"
                                                                className="mt-1.5 h-12 w-full object-cover rounded border border-slate-200"
                                                            />
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="px-6 py-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                            <div className="text-xs text-slate-500">
                                Total akan dibuat: <strong className="text-slate-800 text-sm">{totalAssetsToCreate} aset resmi</strong> dengan nomor kode otomatis <span className="font-mono">AST.UNIT.KAT.TAHUN.XXXX</span>
                            </div>
                            <div className="flex items-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    disabled={submitting}
                                    className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm disabled:opacity-50"
                                >
                                    <PackageCheck size={17} />
                                    {submitting ? 'Memfinalisasi...' : `Finalisasi & Daftarkan ${totalAssetsToCreate} Aset`}
                                </button>
                            </div>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
};

export default FinalizeAssetModal;
