import { useState, useRef } from 'react';
import {
    X, Download, Upload, FileSpreadsheet, CheckCircle2,
    AlertTriangle, AlertCircle, Loader2, ChevronDown, ChevronUp, Users, BookOpen
} from 'lucide-react';
import api from '../../../lib/axios';

const FILL_STEPS = [
    {
        step: '1',
        title: 'Unduh Template Excel (.xlsx)',
        desc: 'File berisi 3 sheet: Template_Proyek_Tahunan (tempat input), Panduan_Cara_Mengisi (petunjuk kolom A–N), dan Referensi_PIC (daftar nama untuk dropdown).'
    },
    {
        step: '2',
        title: 'Tulis Nama Proyek & Target',
        desc: 'Untuk 1 proyek yang punya beberapa langkah atau sub-langkah, tulis Nama Proyek yang SAMA PERSIS di setiap barisnya. Kolom Target Proyek, Target Selesai Proyek, dan Status cukup diisi di baris pertama proyek (atau boleh diulang).'
    },
    {
        step: '3',
        title: 'Pilih Status lewat Dropdown (Kolom D)',
        desc: 'Pilih DRAFT bila tanggal, bobot, atau PIC belum final (cukup Nama Proyek yang wajib). Pilih ON_PROGRESS untuk proyek aktif (total bobot langkah wajib = 100%).'
    },
    {
        step: '4',
        title: 'Isi Langkah & Sub-Langkah (Opsional)',
        desc: 'Isi Judul Langkah (Kolom E) & Bobot Langkah (%). Jika suatu langkah memiliki Sub-Langkah, ulangi Nama Proyek & Judul Langkah yang sama persis, lalu isi Judul Sub-Langkah (Kolom I) dan Bobot Sub-Langkah (%) dengan total 100% per langkah.'
    },
    {
        step: '5',
        title: 'Pilih Nama PIC dari Dropdown (Kolom K)',
        desc: 'Klik sel di Kolom K untuk memilih nama penanggung jawab langsung dari dropdown Excel (diambil otomatis dari data staf Bidang Sarana). Jika langkah memiliki sub-langkah, PIC diisi di baris sub-langkah.'
    },
    {
        step: '6',
        title: 'Format Tanggal & Upload Kembali',
        desc: 'Gunakan format YYYY-MM-DD (mis. 2027-06-25) atau format tanggal Excel. Hapus/timpa baris [CONTOH], simpan file, lalu unggah di bawah untuk pratinjau sebelum disimpan ke sistem.'
    }
];

export default function ProjectImportTemplateModal({ staffList = [], onClose, onImported }) {
    const fileInputRef = useRef(null);
    const [downloading, setDownloading] = useState(false);
    const [parsing, setParsing] = useState(false);
    const [importing, setImporting] = useState(false);
    const [showPicNames, setShowPicNames] = useState(false);
    const [fileName, setFileName] = useState('');
    const [previewResult, setPreviewResult] = useState(null);
    const [selectedIndices, setSelectedIndices] = useState(new Set());
    const [errorMsg, setErrorMsg] = useState('');

    const handleDownloadTemplate = async () => {
        setDownloading(true);
        setErrorMsg('');
        try {
            const res = await api.get('/weekly-sarana/projects/template', { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', 'Template_Proyek_Tahunan.xlsx');
            document.body.appendChild(link);
            link.click();
            link.parentNode.removeChild(link);
            window.URL.revokeObjectURL(url);
        } catch (err) {
            setErrorMsg(err.response?.data?.error || 'Gagal mengunduh template Excel Proyek Tahunan.');
        } finally {
            setDownloading(false);
        }
    };

    const handleFileSelect = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setFileName(file.name);
        setErrorMsg('');
        setPreviewResult(null);
        setParsing(true);
        try {
            const fd = new FormData();
            fd.append('file', file);
            const res = await api.post('/weekly-sarana/projects/import-preview', fd, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            const data = res.data;
            setPreviewResult(data);
            const defaultSel = new Set();
            (data.projects || []).forEach((p, idx) => {
                if (p.valid && !p.isSample) defaultSel.add(idx);
            });
            setSelectedIndices(defaultSel);
        } catch (err) {
            setErrorMsg(err.response?.data?.error || 'Gagal membaca file Excel. Pastikan menggunakan template resmi.');
        } finally {
            setParsing(false);
        }
    };

    const toggleSelectProject = (idx) => {
        setSelectedIndices((prev) => {
            const next = new Set(prev);
            if (next.has(idx)) next.delete(idx);
            else next.add(idx);
            return next;
        });
    };

    const handleConfirmImport = async () => {
        if (!previewResult || importing) return;
        const selectedProjects = (previewResult.projects || []).filter((p, idx) => p.valid && selectedIndices.has(idx));
        if (selectedProjects.length === 0) {
            setErrorMsg('Pilih minimal 1 proyek valid untuk diimpor.');
            return;
        }
        setImporting(true);
        setErrorMsg('');
        try {
            await api.post('/weekly-sarana/projects/import', { projects: selectedProjects });
            await onImported();
        } catch (err) {
            setErrorMsg(err.response?.data?.error || 'Gagal mengimpor proyek tahunan.');
        } finally {
            setImporting(false);
        }
    };

    const selectedValidCount = (previewResult?.projects || []).filter((p, idx) => p.valid && selectedIndices.has(idx)).length;

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
                {/* Modal Header */}
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50 shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                            <FileSpreadsheet size={18} />
                        </div>
                        <div>
                            <h3 className="text-sm sm:text-base font-black text-slate-800">
                                Template Excel &amp; Import Proyek Tahunan
                            </h3>
                            <p className="text-[11px] text-slate-500">
                                Dilengkapi panduan langkah pengisian dan dropdown nama PIC serta status proyek langsung di Excel.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                        <X size={16} />
                    </button>
                </div>

                {/* Modal Body */}
                <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
                    {/* Langkah 1: Download Template & Panduan Mengisi */}
                    <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <h4 className="text-xs sm:text-sm font-black text-blue-900 flex items-center gap-1.5">
                                    <BookOpen size={15} className="text-blue-600" />
                                    Langkah 1: Unduh Template &amp; Pelajari Cara Mengisinya
                                </h4>
                                <p className="text-xs text-blue-800/80 mt-0.5">
                                    Template Excel sudah memiliki validasi <b>Dropdown Nama PIC</b> ({staffList.length} staf) dan <b>Dropdown Status</b> serta sheet <b>Panduan_Cara_Mengisi</b>.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={handleDownloadTemplate}
                                disabled={downloading}
                                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer shrink-0"
                            >
                                {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                                <span>{downloading ? 'Menyiapkan File...' : 'Unduh Template Excel (.xlsx)'}</span>
                            </button>
                        </div>

                        {/* Langkah Pengisian */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                            {FILL_STEPS.map((item) => (
                                <div key={item.step} className="bg-white/90 border border-blue-100 rounded-xl p-2.5 flex items-start gap-2.5">
                                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5">
                                        {item.step}
                                    </span>
                                    <div className="min-w-0">
                                        <p className="text-xs font-extrabold text-slate-800">{item.title}</p>
                                        <p className="text-[11px] text-slate-600 leading-relaxed mt-0.5">{item.desc}</p>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Toggle Preview Daftar Nama PIC Dropdown */}
                        {staffList.length > 0 && (
                            <div className="pt-1">
                                <button
                                    type="button"
                                    onClick={() => setShowPicNames((v) => !v)}
                                    className="text-[11px] font-bold text-blue-700 hover:text-blue-900 flex items-center gap-1 cursor-pointer"
                                >
                                    <Users size={13} />
                                    <span>Lihat Daftar Nama PIC pada Dropdown Template ({staffList.length} orang)</span>
                                    {showPicNames ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                </button>
                                {showPicNames && (
                                    <div className="mt-2 p-2.5 bg-white border border-blue-100 rounded-xl flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                                        {staffList.map((u) => (
                                            <span key={u.id} className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold border border-slate-200">
                                                {u.name || u.username}
                                                {u.position ? <span className="text-slate-400"> ({u.position})</span> : ''}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Langkah 2: Upload & Pratinjau */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <h4 className="text-xs sm:text-sm font-black text-slate-800 flex items-center gap-1.5">
                                    <Upload size={15} className="text-emerald-600" />
                                    Langkah 2: Upload File Template yang Sudah Diisi
                                </h4>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Sistem akan memeriksa format tanggal, bobot 100%, serta mencocokkan nama PIC dari dropdown sebelum disimpan.
                                </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept=".xlsx,.xls"
                                    onChange={handleFileSelect}
                                    className="hidden"
                                />
                                <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    disabled={parsing}
                                    className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer"
                                >
                                    {parsing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                                    <span>{fileName ? 'Ganti File Excel' : 'Pilih File Excel (.xlsx)'}</span>
                                </button>
                            </div>
                        </div>

                        {fileName && (
                            <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 flex items-center justify-between gap-2">
                                <span className="truncate font-semibold">File dipilih: <b>{fileName}</b></span>
                                {previewResult && (
                                    <span className="text-[11px] font-bold text-slate-500 shrink-0">
                                        {previewResult.totalRows} baris • {previewResult.projects?.length || 0} proyek terdeteksi
                                    </span>
                                )}
                            </div>
                        )}

                        {errorMsg && (
                            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 flex items-start gap-2">
                                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                                <span>{errorMsg}</span>
                            </div>
                        )}

                        {previewResult && (
                            <div className="space-y-2.5 pt-1">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex flex-wrap items-center gap-2 font-bold">
                                        <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            {previewResult.validCount} Proyek Valid
                                        </span>
                                        {previewResult.invalidCount > 0 && (
                                            <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                                                {previewResult.invalidCount} Perlu Perbaikan
                                            </span>
                                        )}
                                    </div>
                                    {(previewResult.projects || []).some((p) => p.isSample) && (
                                        <span className="text-[11px] font-semibold text-amber-700">
                                            * Baris [CONTOH] otomatis tidak dicentang.
                                        </span>
                                    )}
                                </div>

                                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                                    {(previewResult.projects || []).map((proj, pIdx) => {
                                        const isChecked = proj.valid && selectedIndices.has(pIdx);
                                        const totalSub = (proj.steps || []).reduce((acc, s) => acc + (s.subSteps?.length || 0), 0);
                                        return (
                                            <div
                                                key={`${proj.name}-${pIdx}`}
                                                className={`p-3 rounded-xl border space-y-2 ${
                                                    !proj.valid
                                                        ? 'bg-rose-50/50 border-rose-200'
                                                        : isChecked
                                                            ? 'bg-emerald-50/40 border-emerald-300'
                                                            : 'bg-slate-50/80 border-slate-200'
                                                }`}
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <label className={`flex items-start gap-2.5 ${proj.valid ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'}`}>
                                                        <input
                                                            type="checkbox"
                                                            disabled={!proj.valid}
                                                            checked={isChecked}
                                                            onChange={() => toggleSelectProject(pIdx)}
                                                            className="mt-1 rounded accent-emerald-600"
                                                        />
                                                        <div>
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <span className="text-xs font-black text-slate-800">{proj.name}</span>
                                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                                    proj.status === 'DRAFT'
                                                                        ? 'bg-slate-100 text-slate-700 border-slate-300'
                                                                        : 'bg-blue-50 text-blue-700 border-blue-200'
                                                                }`}>
                                                                    {proj.status}
                                                                </span>
                                                                {proj.isSample && (
                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                                                        Baris Contoh
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="text-[11px] text-slate-500 mt-0.5">
                                                                Target Selesai: <b>{proj.targetFinishDate || '-'}</b> • {(proj.steps || []).length} Langkah {totalSub > 0 ? `• ${totalSub} Sub-Langkah` : ''}
                                                            </p>
                                                        </div>
                                                    </label>
                                                    {proj.valid ? (
                                                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold flex items-center gap-1 shrink-0">
                                                            <CheckCircle2 size={11} /> Siap Import
                                                        </span>
                                                    ) : (
                                                        <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold flex items-center gap-1 shrink-0">
                                                            <AlertCircle size={11} /> Tidak Valid
                                                        </span>
                                                    )}
                                                </div>

                                                {proj.errors?.length > 0 && (
                                                    <div className="pl-6 space-y-0.5 text-[11px] font-semibold text-rose-700">
                                                        {proj.errors.map((er, eIdx) => (
                                                            <p key={eIdx}>• {er}</p>
                                                        ))}
                                                    </div>
                                                )}

                                                {proj.warnings?.length > 0 && (
                                                    <div className="pl-6 space-y-0.5 text-[11px] text-amber-800">
                                                        {proj.warnings.map((w, wIdx) => (
                                                            <p key={wIdx} className="flex items-start gap-1">
                                                                <AlertTriangle size={12} className="shrink-0 mt-0.5 text-amber-600" />
                                                                <span>{w}</span>
                                                            </p>
                                                        ))}
                                                    </div>
                                                )}

                                                {(proj.steps || []).length > 0 && (
                                                    <div className="pl-6 space-y-1 text-[11px] text-slate-600">
                                                        {proj.steps.map((st, sIdx) => (
                                                            <div key={sIdx} className="bg-white/80 border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                                    <span className="font-bold text-slate-700">
                                                                        {sIdx + 1}. {st.title} ({st.weightPercent || 0}%)
                                                                    </span>
                                                                    <span className="text-[10px] text-slate-500">
                                                                        {!st.subSteps?.length && (
                                                                            <>
                                                                                PIC: <b className={st.picUserId ? 'text-emerald-700' : 'text-amber-700'}>{st.picName || 'Belum diisi'}</b> •{' '}
                                                                            </>
                                                                        )}
                                                                        {st.estimatedStartDate || '-'} s/d {st.estimatedFinishDate || '-'}
                                                                    </span>
                                                                </div>
                                                                {st.subSteps?.length > 0 && (
                                                                    <div className="mt-1 pl-3 border-l border-indigo-200 space-y-0.5">
                                                                        {st.subSteps.map((sub, subIdx) => (
                                                                            <div key={subIdx} className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                                                                                <span>{sIdx + 1}.{subIdx + 1} {sub.title} ({sub.weightPercent || 0}%)</span>
                                                                                <span className="text-slate-500">
                                                                                    PIC: <b className={sub.picUserId ? 'text-emerald-700' : 'text-amber-700'}>{sub.picName || 'Belum diisi'}</b> • {sub.estimatedStartDate || '-'} s/d {sub.estimatedFinishDate || '-'}
                                                                                </span>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Modal Footer */}
                <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <span className="text-[11px] text-slate-500 font-medium">
                        {previewResult
                            ? `${selectedValidCount} proyek valid siap diimpor`
                            : 'Unduh template, isi data proyek, lalu upload file .xlsx untuk pratinjau'}
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
                        >
                            Tutup
                        </button>
                        <button
                            type="button"
                            onClick={handleConfirmImport}
                            disabled={importing || selectedValidCount === 0}
                            className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                            {importing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                            <span>Import {selectedValidCount > 0 ? `${selectedValidCount} Proyek` : 'Proyek'}</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
