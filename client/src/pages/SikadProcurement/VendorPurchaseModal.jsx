import { useState, useMemo } from 'react';
import {
    X, Store, Plus, Trash2, CheckCircle2, ShoppingBag,
    Save, AlertCircle, Building2, UserCheck, Calendar
} from 'lucide-react';
import api from '../../lib/axios';

const formatRp = (val) => `Rp ${(Number(val) || 0).toLocaleString('id-ID')}`;

const VendorPurchaseModal = ({ procurement, vendors = [], onClose, onSaved }) => {
    const [itemsState, setItemsState] = useState(() =>
        (procurement.items || []).map((it) => ({
            id: it.id,
            name: it.name,
            spec: it.spec || '',
            qty: it.qty || 1,
            unit: it.unit || 'unit',
            estPrice: Number(it.estPrice) || 0,
            fundingSource: it.fundingSource || 'Yayasan',
            vendorId: it.vendorId ? String(it.vendorId) : '',
            vendorName: it.vendorName || '',
            brand: it.brand || '',
            finalPrice: it.finalPrice !== null && it.finalPrice !== undefined ? String(it.finalPrice) : String(it.estPrice || ''),
            comparisonVendors: Array.isArray(it.comparisonVendors) ? it.comparisonVendors : []
        }))
    );

    const [purchaseDate, setPurchaseDate] = useState(() =>
        procurement.purchaseDate
            ? new Date(procurement.purchaseDate).toISOString().slice(0, 10)
            : new Date().toISOString().slice(0, 10)
    );
    const [purchaseNote, setPurchaseNote] = useState(procurement.purchaseNote || '');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const totals = useMemo(() => {
        return itemsState.reduce(
            (acc, it) => {
                acc.est += (Number(it.estPrice) || 0) * (Number(it.qty) || 1);
                acc.real += (Number(it.finalPrice) || Number(it.estPrice) || 0) * (Number(it.qty) || 1);
                return acc;
            },
            { est: 0, real: 0 }
        );
    }, [itemsState]);

    const updateItemField = (idx, field, value) => {
        setItemsState((prev) =>
            prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it))
        );
    };

    const handleSelectMasterVendor = (idx, vendorIdVal) => {
        const found = vendors.find((v) => String(v.id) === String(vendorIdVal));
        setItemsState((prev) =>
            prev.map((it, i) =>
                i === idx
                    ? {
                        ...it,
                        vendorId: vendorIdVal,
                        vendorName: found ? found.name : it.vendorName
                    }
                    : it
            )
        );
    };

    const addComparisonVendor = (idx) => {
        setItemsState((prev) =>
            prev.map((it, i) =>
                i === idx
                    ? {
                        ...it,
                        comparisonVendors: [
                            ...it.comparisonVendors,
                            { vendorName: '', price: '', notes: '' }
                        ]
                    }
                    : it
            )
        );
    };

    const updateComparisonVendor = (itemIdx, compIdx, field, value) => {
        setItemsState((prev) =>
            prev.map((it, i) => {
                if (i !== itemIdx) return it;
                const nextComp = it.comparisonVendors.map((c, ci) =>
                    ci === compIdx ? { ...c, [field]: value } : c
                );
                return { ...it, comparisonVendors: nextComp };
            })
        );
    };

    const removeComparisonVendor = (itemIdx, compIdx) => {
        setItemsState((prev) =>
            prev.map((it, i) => {
                if (i !== itemIdx) return it;
                return {
                    ...it,
                    comparisonVendors: it.comparisonVendors.filter((_, ci) => ci !== compIdx)
                };
            })
        );
    };

    const pickComparisonAsWinner = (itemIdx, comp) => {
        setItemsState((prev) =>
            prev.map((it, i) => {
                if (i !== itemIdx) return it;
                const matchedMaster = vendors.find(
                    (v) => v.name.toLowerCase() === String(comp.vendorName || '').trim().toLowerCase()
                );
                return {
                    ...it,
                    vendorId: matchedMaster ? String(matchedMaster.id) : '',
                    vendorName: comp.vendorName || it.vendorName,
                    finalPrice: comp.price !== '' && comp.price !== undefined ? String(comp.price) : it.finalPrice
                };
            })
        );
    };

    const buildItemsPayload = () =>
        itemsState.map((it) => ({
            id: it.id,
            vendorId: it.vendorId ? parseInt(it.vendorId, 10) : null,
            vendorName: it.vendorName || null,
            brand: it.brand || null,
            finalPrice: it.finalPrice !== '' ? parseFloat(it.finalPrice) : null,
            comparisonVendors: it.comparisonVendors.filter((c) => String(c.vendorName || '').trim())
        }));

    const handleSaveVendorOnly = async () => {
        setError('');
        setSaving(true);
        try {
            const res = await api.put(`/sikad-procurements/${procurement.id}/vendor`, {
                items: buildItemsPayload(),
                logNote: purchaseNote || 'Bidang Sarana menyimpan hasil survei & pemilihan vendor.'
            });
            onSaved(res.data?.procurement, 'Data pencarian vendor berhasil disimpan.');
        } catch (err) {
            setError(err.response?.data?.error || 'Gagal menyimpan data vendor.');
        } finally {
            setSaving(false);
        }
    };

    const handleMarkPurchased = async () => {
        setError('');
        const missingVendor = itemsState.find((it) => !String(it.vendorName || '').trim());
        if (missingVendor) {
            setError(`Nama vendor terpilih wajib diisi untuk "${missingVendor.name}" sebelum menandai Sudah Dibeli.`);
            return;
        }
        if (!window.confirm('Tandai pengadaan ini SUDAH DIBELI? Notifikasi WA akan dikirim ke pemohon agar Unit mengunggah bukti nota di SIKAD Keuangan.')) {
            return;
        }
        setSaving(true);
        try {
            const res = await api.post(`/sikad-procurements/${procurement.id}/mark-purchased`, {
                items: buildItemsPayload(),
                purchaseDate,
                purchaseNote
            });
            onSaved(res.data?.procurement, 'Status diperbarui ke Menunggu ACC Nota SIKAD Keuangan.');
        } catch (err) {
            setError(err.response?.data?.error || 'Gagal menandai pengadaan sudah dibeli.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 bg-gradient-to-r from-indigo-600 to-blue-600 text-white flex items-center justify-between">
                    <div>
                        <div className="flex items-center gap-2 text-xs font-semibold text-indigo-100 uppercase tracking-wider">
                            <Store size={14} /> Tahap Pencarian Vendor & Pembelian
                        </div>
                        <h2 className="text-lg font-bold mt-0.5">{procurement.title}</h2>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-indigo-100 mt-1">
                            <span className="font-mono bg-white/15 px-2 py-0.5 rounded">{procurement.sikadId}</span>
                            <span className="flex items-center gap-1">
                                <UserCheck size={13} /> {procurement.requesterName} (NIY: {procurement.requesterNiy})
                            </span>
                            {procurement.unitName && (
                                <span className="flex items-center gap-1">
                                    <Building2 size={13} /> {procurement.unitName}
                                </span>
                            )}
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

                {/* Body */}
                <div className="p-6 overflow-y-auto space-y-5 flex-1 bg-slate-50">
                    {error && (
                        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
                            <AlertCircle size={18} className="shrink-0 mt-0.5" />
                            <span>{error}</span>
                        </div>
                    )}

                    {procurement.notes && (
                        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-sm text-blue-900">
                            <span className="font-semibold">Catatan dari SIKAD:</span> {procurement.notes}
                        </div>
                    )}

                    {/* Items */}
                    <div className="space-y-4">
                        {itemsState.map((it, idx) => (
                            <div key={it.id} className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-4">
                                <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
                                    <div>
                                        <span className="text-xs font-bold text-indigo-600 uppercase">Item #{idx + 1}</span>
                                        <h3 className="font-bold text-slate-800 text-base">{it.name}</h3>
                                        {it.spec && <p className="text-xs text-slate-500 mt-0.5">Spesifikasi: {it.spec}</p>}
                                    </div>
                                    <div className="text-right text-xs">
                                        <div className="font-semibold text-slate-700">
                                            Qty: {it.qty} {it.unit}
                                        </div>
                                        <div className="text-slate-500">
                                            Est. SIKAD: {formatRp(it.estPrice)} / {it.unit}
                                        </div>
                                        <div className="text-slate-400">Dana: {it.fundingSource}</div>
                                    </div>
                                </div>

                                {/* Vendor Pembanding */}
                                <div className="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                                            Perbandingan Vendor (Opsional)
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => addComparisonVendor(idx)}
                                            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                                        >
                                            <Plus size={14} /> Tambah Pembanding
                                        </button>
                                    </div>
                                    {it.comparisonVendors.length === 0 ? (
                                        <p className="text-xs text-slate-400 italic">
                                            Belum ada catatan vendor pembanding. Klik "Tambah Pembanding" untuk mencatat hasil survei harga.
                                        </p>
                                    ) : (
                                        <div className="space-y-2">
                                            {it.comparisonVendors.map((comp, cIdx) => (
                                                <div key={cIdx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                                                    <input
                                                        type="text"
                                                        placeholder="Nama toko / vendor pembanding"
                                                        value={comp.vendorName || ''}
                                                        onChange={(e) => updateComparisonVendor(idx, cIdx, 'vendorName', e.target.value)}
                                                        className="md:col-span-4 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                                    />
                                                    <input
                                                        type="number"
                                                        placeholder="Harga satuan (Rp)"
                                                        value={comp.price ?? ''}
                                                        onChange={(e) => updateComparisonVendor(idx, cIdx, 'price', e.target.value)}
                                                        className="md:col-span-3 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                                    />
                                                    <input
                                                        type="text"
                                                        placeholder="Catatan (garansi/ongkir)"
                                                        value={comp.notes || ''}
                                                        onChange={(e) => updateComparisonVendor(idx, cIdx, 'notes', e.target.value)}
                                                        className="md:col-span-3 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                                    />
                                                    <div className="md:col-span-2 flex items-center justify-end gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => pickComparisonAsWinner(idx, comp)}
                                                            className="px-2 py-1 text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-100"
                                                            title="Jadikan vendor terpilih"
                                                        >
                                                            Pilih
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => removeComparisonVendor(idx, cIdx)}
                                                            className="p-1 text-red-500 hover:bg-red-50 rounded"
                                                            title="Hapus"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Selected Vendor & Price */}
                                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                                            Pilih dari Master Vendor
                                        </label>
                                        <select
                                            value={it.vendorId}
                                            onChange={(e) => handleSelectMasterVendor(idx, e.target.value)}
                                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                                        >
                                            <option value="">-- Input Manual / Pilih --</option>
                                            {vendors.map((v) => (
                                                <option key={v.id} value={v.id}>{v.name}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                                            Nama Vendor Terpilih <span className="text-red-500">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            value={it.vendorName}
                                            onChange={(e) => updateItemField(idx, 'vendorName', e.target.value)}
                                            placeholder="Nama toko / supplier"
                                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                                            Merk / Brand
                                        </label>
                                        <input
                                            type="text"
                                            value={it.brand}
                                            onChange={(e) => updateItemField(idx, 'brand', e.target.value)}
                                            placeholder="Contoh: Daikin, Epson"
                                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                                            Harga Realisasi / Unit (Rp)
                                        </label>
                                        <input
                                            type="number"
                                            value={it.finalPrice}
                                            onChange={(e) => updateItemField(idx, 'finalPrice', e.target.value)}
                                            placeholder="0"
                                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-semibold text-slate-800"
                                        />
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Purchase Info & Totals */}
                    <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                        <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1 flex items-center gap-1">
                                <Calendar size={13} /> Tanggal Pembelian
                            </label>
                            <input
                                type="date"
                                value={purchaseDate}
                                onChange={(e) => setPurchaseDate(e.target.value)}
                                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                            />
                        </div>
                        <div className="md:col-span-2">
                            <label className="block text-xs font-semibold text-slate-600 mb-1">
                                Catatan Pencarian Vendor / Pembelian
                            </label>
                            <input
                                type="text"
                                value={purchaseNote}
                                onChange={(e) => setPurchaseNote(e.target.value)}
                                placeholder="Misal: Sudah dibeli via transfer, barang tiba besok..."
                                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                        <div className="flex items-start gap-2 max-w-xl">
                            <CheckCircle2 size={16} className="text-amber-600 shrink-0 mt-0.5" />
                            <span>
                                <strong>Catatan Alur:</strong> Bukti nota/LPJ <strong>diunggah oleh Unit di aplikasi SIKAD Keuangan</strong> (bukan di sini). Setelah SIKAD Keuangan menyetujui nota, pengadaan akan otomatis masuk tahap <strong>Siap Finalisasi Aset</strong>.
                            </span>
                        </div>
                        <div className="text-right">
                            <div className="text-slate-500">Est. SIKAD: <span className="font-semibold">{formatRp(totals.est)}</span></div>
                            <div className="text-sm font-bold text-slate-900">Realisasi: {formatRp(totals.real)}</div>
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <div className="px-6 py-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
                    >
                        Tutup
                    </button>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <button
                            type="button"
                            onClick={handleSaveVendorOnly}
                            disabled={saving}
                            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                        >
                            <Save size={16} /> Simpan Pencarian Vendor
                        </button>
                        <button
                            type="button"
                            onClick={handleMarkPurchased}
                            disabled={saving}
                            className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm disabled:opacity-50"
                        >
                            <ShoppingBag size={16} /> Tandai Sudah Dibeli
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default VendorPurchaseModal;
