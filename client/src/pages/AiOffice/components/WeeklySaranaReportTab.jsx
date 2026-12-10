import { useState, useEffect, useCallback } from 'react';
import {
    FileSpreadsheet, Sparkles, RefreshCw, Save, Printer, Plus, Trash2,
    Calendar, CheckCircle2, Loader2, Bot, AlertTriangle, HelpCircle, FolderKanban, ListChecks,
    Image as ImageIcon
} from 'lucide-react';
import dayjs from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import 'dayjs/locale/id';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import api from '../../../lib/axios';
import { getMediaUrl } from '../../../lib/media';

dayjs.extend(isoWeek);
dayjs.locale('id');

function getDefaultWeek() {
    const mon = dayjs().startOf('isoWeek');
    const fri = mon.add(4, 'day');
    return {
        periodStart: mon.format('YYYY-MM-DD'),
        periodEnd: fri.format('YYYY-MM-DD')
    };
}

export default function WeeklySaranaReportTab({ showToast }) {
    const defWeek = getDefaultWeek();
    const [periodStart, setPeriodStart] = useState(defWeek.periodStart);
    const [periodEnd, setPeriodEnd] = useState(defWeek.periodEnd);
    const [loading, setLoading] = useState(true);
    const [drafting, setDrafting] = useState(false);
    const [saving, setSaving] = useState(false);
    const [savedReports, setSavedReports] = useState([]);

    const [report, setReport] = useState({
        title: 'LAPORAN PEKANAN BIDANG SARANA',
        status: 'DRAFT',
        annualProjectsJson: [],
        routineActivitiesJson: [],
        incidentalActivitiesJson: [],
        obstaclesJson: [],
        nextWeekTargetsJson: [],
        decisionsNeededJson: []
    });

    const loadPeriodReport = useCallback(async () => {
        setLoading(true);
        try {
            const [resPeriod, resList] = await Promise.all([
                api.get('/weekly-sarana/reports/by-period', { params: { periodStart, periodEnd } }),
                api.get('/weekly-sarana/reports')
            ]);
            setSavedReports(Array.isArray(resList.data) ? resList.data : []);
            if (resPeriod.data) {
                setReport({
                    title: resPeriod.data.title || 'LAPORAN PEKANAN BIDANG SARANA',
                    status: resPeriod.data.status || 'DRAFT',
                    annualProjectsJson: Array.isArray(resPeriod.data.annualProjectsJson) ? resPeriod.data.annualProjectsJson : [],
                    routineActivitiesJson: Array.isArray(resPeriod.data.routineActivitiesJson) ? resPeriod.data.routineActivitiesJson : [],
                    incidentalActivitiesJson: Array.isArray(resPeriod.data.incidentalActivitiesJson) ? resPeriod.data.incidentalActivitiesJson : [],
                    obstaclesJson: Array.isArray(resPeriod.data.obstaclesJson) ? resPeriod.data.obstaclesJson : [],
                    nextWeekTargetsJson: Array.isArray(resPeriod.data.nextWeekTargetsJson) ? resPeriod.data.nextWeekTargetsJson : [],
                    decisionsNeededJson: Array.isArray(resPeriod.data.decisionsNeededJson) ? resPeriod.data.decisionsNeededJson : []
                });
            } else {
                // Auto-fetch initial draft from system data when no snapshot saved yet
                const draftRes = await api.post('/weekly-sarana/reports/auto-draft', { periodStart, periodEnd, useAi: false });
                if (draftRes.data) {
                    setReport({
                        title: draftRes.data.title || 'LAPORAN PEKANAN BIDANG SARANA',
                        status: 'DRAFT',
                        annualProjectsJson: draftRes.data.annualProjectsJson || [],
                        routineActivitiesJson: draftRes.data.routineActivitiesJson || [],
                        incidentalActivitiesJson: draftRes.data.incidentalActivitiesJson || [],
                        obstaclesJson: draftRes.data.obstaclesJson || [],
                        nextWeekTargetsJson: draftRes.data.nextWeekTargetsJson || [],
                        decisionsNeededJson: draftRes.data.decisionsNeededJson || []
                    });
                }
            }
        } catch (err) {
            console.error('Failed to load weekly Sarana report:', err);
            showToast?.(err.response?.data?.error || 'Gagal memuat laporan pekanan.', 'error');
        } finally {
            setLoading(false);
        }
    }, [periodStart, periodEnd, showToast]);

    useEffect(() => {
        loadPeriodReport();
    }, [loadPeriodReport]);

    const handleAutoDraft = async (useAi = false) => {
        if (drafting) return;
        setDrafting(true);
        try {
            const res = await api.post('/weekly-sarana/reports/auto-draft', {
                periodStart,
                periodEnd,
                useAi
            });
            const d = res.data || {};
            setReport((prev) => ({
                ...prev,
                annualProjectsJson: d.annualProjectsJson || [],
                routineActivitiesJson: d.routineActivitiesJson || [],
                incidentalActivitiesJson: d.incidentalActivitiesJson || [],
                obstaclesJson: (d.obstaclesJson && d.obstaclesJson.length > 0) ? d.obstaclesJson : prev.obstaclesJson,
                nextWeekTargetsJson: d.nextWeekTargetsJson || [],
                decisionsNeededJson: d.decisionsNeededJson || []
            }));
            showToast?.(
                useAi ? 'Data sistem berhasil ditarik dan dirapikan dengan AI.' : 'Data Proyek, Rutin, Insidentil & Target Pekan Depan berhasil ditarik.',
                'success'
            );
        } catch (err) {
            showToast?.(err.response?.data?.error || 'Gagal menarik data otomatis.', 'error');
        } finally {
            setDrafting(false);
        }
    };

    const handleSave = async (targetStatus = 'DRAFT') => {
        if (saving) return;
        setSaving(true);
        try {
            const res = await api.post('/weekly-sarana/reports', {
                ...report,
                periodStart,
                periodEnd,
                status: targetStatus
            });
            setReport((prev) => ({ ...prev, status: res.data?.status || targetStatus }));
            showToast?.(
                targetStatus === 'FINAL' ? 'Laporan Pekanan berhasil difinalisasi!' : 'Draft Laporan Pekanan berhasil disimpan.',
                'success'
            );
            const resList = await api.get('/weekly-sarana/reports');
            setSavedReports(Array.isArray(resList.data) ? resList.data : []);
        } catch (err) {
            showToast?.(err.response?.data?.error || 'Gagal menyimpan laporan pekanan.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const updateRow = (sectionKey, idx, field, value) => {
        setReport((prev) => {
            const list = [...(prev[sectionKey] || [])];
            list[idx] = { ...list[idx], [field]: value };
            return { ...prev, [sectionKey]: list };
        });
    };

    const addRow = (sectionKey, template) => {
        setReport((prev) => ({
            ...prev,
            [sectionKey]: [...(prev[sectionKey] || []), template]
        }));
    };

    const removeRow = (sectionKey, idx) => {
        setReport((prev) => ({
            ...prev,
            [sectionKey]: (prev[sectionKey] || []).filter((_, i) => i !== idx)
        }));
    };

    const staffPhotoAttachments = [
        ...(report.routineActivitiesJson || [])
            .filter((r) => r && r.photoUrl)
            .map((r) => ({
                source: 'Pekerjaan Rutin',
                title: r.jobName || 'Kegiatan Rutin',
                description: r.description || '-',
                by: r.by || '-',
                photoUrl: r.photoUrl
            })),
        ...(report.incidentalActivitiesJson || [])
            .filter((r) => r && r.photoUrl)
            .map((r) => ({
                source: 'Pekerjaan Insidentil',
                title: r.jobName || 'Kegiatan Insidentil',
                description: r.description || '-',
                by: r.by || '-',
                photoUrl: r.photoUrl
            }))
    ];

    const loadImageForPdf = async (rawUrl) => {
        const fullUrl = getMediaUrl(rawUrl);
        if (!fullUrl) return null;
        try {
            const resp = await fetch(fullUrl);
            if (!resp.ok) return null;
            const blob = await resp.blob();
            return await new Promise((resolve) => {
                const img = new Image();
                const objUrl = URL.createObjectURL(blob);
                img.onload = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = img.naturalWidth || 800;
                        canvas.height = img.naturalHeight || 600;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0);
                        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
                        resolve({ dataUrl, width: canvas.width, height: canvas.height });
                    } catch {
                        resolve(null);
                    } finally {
                        URL.revokeObjectURL(objUrl);
                    }
                };
                img.onerror = () => {
                    URL.revokeObjectURL(objUrl);
                    resolve(null);
                };
                img.src = objUrl;
            });
        } catch {
            return null;
        }
    };

    const handleExportPdf = async () => {
        const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
        const periodLabel = `${dayjs(periodStart).format('D MMMM')} - ${dayjs(periodEnd).format('D MMMM YYYY')}`.toUpperCase();

        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.text(report.title || 'LAPORAN PEKANAN BIDANG SARANA', 148.5, 14, { align: 'center' });
        doc.setFontSize(11);
        doc.text('YAYASAN DAR EL IMAN', 148.5, 20, { align: 'center' });
        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        doc.text(periodLabel, 148.5, 25.5, { align: 'center' });

        let currentY = 32;

        const addSectionTable = (heading, columns, rows) => {
            if (currentY > 175) {
                doc.addPage();
                currentY = 15;
            }
            doc.setFontSize(10);
            doc.setFont('helvetica', 'bold');
            doc.text(heading, 14, currentY);
            autoTable(doc, {
                startY: currentY + 2,
                head: [columns],
                body: rows.length > 0 ? rows : [['-', ...columns.slice(1).map(() => '-')]],
                theme: 'grid',
                styles: { fontSize: 8, cellPadding: 2, valign: 'top', overflow: 'linebreak' },
                headStyles: { fillColor: [30, 64, 175], textColor: 255, fontStyle: 'bold' },
                margin: { left: 14, right: 14 }
            });
            currentY = doc.lastAutoTable.finalY + 7;
        };

        // 1. PROYEK TAHUNAN
        addSectionTable(
            'PROYEK TAHUNAN',
            ['No', 'Nama Proyek', 'Target', 'Progress Pekan Lalu', 'Progress Pekan Ini', 'Kegiatan Pekan Ini', 'Status'],
            (report.annualProjectsJson || []).map((r, i) => [
                i + 1,
                r.projectName || '-',
                r.target || '-',
                r.lastWeekProgress || '-',
                r.thisWeekProgress || '-',
                r.thisWeekActivity || '-',
                r.status || 'On Progress'
            ])
        );

        // 2. NON PROYEK - PEKERJAAN RUTIN
        addSectionTable(
            'NON PROYEK — PEKERJAAN RUTIN',
            ['No', 'Pekerjaan', 'Uraian', 'Status'],
            (report.routineActivitiesJson || []).map((r, i) => [
                i + 1,
                r.jobName || '-',
                r.description || '-',
                r.status || 'On Progress'
            ])
        );

        // 3. NON PROYEK - INSIDENTIL
        addSectionTable(
            'NON PROYEK — INSIDENTIL',
            ['No', 'Pekerjaan', 'Uraian', 'Status'],
            (report.incidentalActivitiesJson || []).map((r, i) => [
                i + 1,
                r.jobName || '-',
                r.description || '-',
                r.status || 'On Progress'
            ])
        );

        // 4. KENDALA DAN DUKUNGAN YANG DIBUTUHKAN
        addSectionTable(
            'KENDALA DAN DUKUNGAN YANG DIBUTUHKAN',
            ['No', 'Kendala', 'Dampak', 'Tindakan yang Sudah Dilakukan', 'Dukungan yang Dibutuhkan'],
            (report.obstaclesJson || []).map((r, i) => [
                i + 1,
                r.obstacle || '-',
                r.impact || '-',
                r.actionTaken || '-',
                r.supportNeeded || '-'
            ])
        );

        // 5. TARGET PEKAN DEPAN
        addSectionTable(
            'TARGET PEKAN DEPAN',
            ['No', 'Jenis (Proyek/Non Proyek)', 'Nama Kegiatan', 'Target', 'Perkiraan Selesai'],
            (report.nextWeekTargetsJson || []).map((r, i) => [
                i + 1,
                r.category || 'Proyek',
                r.activityName || '-',
                r.target || '-',
                r.estimatedFinish || '-'
            ])
        );

        // 6. HAL YANG PERLU KEPUTUSAN
        addSectionTable(
            'HAL YANG PERLU KEPUTUSAN',
            ['No', 'Hal yang Perlu Diputuskan', 'Alasan', 'Rekomendasi', 'Dampak Jika Tidak Diputuskan'],
            (report.decisionsNeededJson || []).map((r, i) => [
                i + 1,
                r.decisionTopic || '-',
                r.reason || '-',
                r.recommendation || '-',
                r.impactIfUndecided || '-'
            ])
        );

        // 7. LAMPIRAN FOTO KEGIATAN STAF (FOTO + URAIAN DI BAWAH FOTO)
        if (staffPhotoAttachments.length > 0) {
            const loadedImgs = await Promise.all(
                staffPhotoAttachments.map(async (att) => ({
                    ...att,
                    imgData: await loadImageForPdf(att.photoUrl)
                }))
            );
            const validAttachments = loadedImgs.filter((a) => a.imgData);
            if (validAttachments.length > 0) {
                doc.addPage();
                doc.setFontSize(12);
                doc.setFont('helvetica', 'bold');
                doc.text('LAMPIRAN FOTO KEGIATAN STAF', 148.5, 14, { align: 'center' });

                let imgY = 22;
                const colWidth = 128;
                const colGap = 13;
                const imgBoxH = 68;

                for (let i = 0; i < validAttachments.length; i += 2) {
                    const pair = validAttachments.slice(i, i + 2);
                    const rowHeights = pair.map((item) => {
                        const captionLines = doc.splitTextToSize(`${item.title} (${item.source}) — ${item.description}`, colWidth - 4);
                        return imgBoxH + 8 + captionLines.length * 4 + 6;
                    });
                    const maxRowH = Math.max(...rowHeights);

                    if (imgY + maxRowH > 195) {
                        doc.addPage();
                        imgY = 16;
                    }

                    pair.forEach((item, colIdx) => {
                        const x = 14 + colIdx * (colWidth + colGap);
                        doc.setDrawColor(226, 232, 240);
                        doc.rect(x, imgY, colWidth, maxRowH);

                        const { dataUrl, width, height } = item.imgData;
                        const maxW = colWidth - 4;
                        const maxH = imgBoxH - 2;
                        const ratio = Math.min(maxW / width, maxH / height);
                        const drawW = width * ratio;
                        const drawH = height * ratio;
                        const drawX = x + (colWidth - drawW) / 2;
                        const drawY = imgY + 2 + (maxH - drawH) / 2;
                        doc.addImage(dataUrl, 'JPEG', drawX, drawY, drawW, drawH);

                        const textStartY = imgY + imgBoxH + 5;
                        doc.setFontSize(8);
                        doc.setFont('helvetica', 'bold');
                        const titleLines = doc.splitTextToSize(`${item.title} (${item.source})`, colWidth - 6);
                        doc.text(titleLines, x + 3, textStartY);

                        doc.setFont('helvetica', 'normal');
                        doc.setFontSize(7.5);
                        const descY = textStartY + titleLines.length * 3.8 + 1;
                        const descLines = doc.splitTextToSize(`${item.description} • Oleh: ${item.by}`, colWidth - 6);
                        doc.text(descLines, x + 3, descY);
                    });

                    imgY += maxRowH + 6;
                }
            }
        }

        doc.save(`Laporan_Pekanan_Bidang_Sarana_${periodStart}_${periodEnd}.pdf`);
        showToast?.('PDF Laporan Pekanan Bidang Sarana berhasil diunduh.', 'success');
    };

    return (
        <div className="space-y-5">
            {/* Control Header */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2">
                            <h3 className="text-base sm:text-lg font-black text-slate-800 flex items-center gap-2">
                                <FileSpreadsheet size={20} className="text-blue-600" />
                                Laporan Pekanan Bidang Sarana
                            </h3>
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                                report.status === 'FINAL'
                                    ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                    : 'bg-amber-100 text-amber-800 border-amber-200'
                            }`}>
                                {report.status === 'FINAL' ? 'FINAL' : 'DRAFT'}
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                            Menarik otomatis akumulasi Proyek Tahunan, Kegiatan Rutin, Insidentil, Rencana Pekan Depan, dan Hal yang Perlu Keputusan.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs">
                            <Calendar size={14} className="text-slate-400" />
                            <input
                                type="date"
                                value={periodStart}
                                onChange={(e) => setPeriodStart(e.target.value)}
                                className="bg-transparent font-bold text-slate-700 outline-none"
                            />
                            <span className="text-slate-400 font-bold">s/d</span>
                            <input
                                type="date"
                                value={periodEnd}
                                onChange={(e) => setPeriodEnd(e.target.value)}
                                className="bg-transparent font-bold text-slate-700 outline-none"
                            />
                        </div>

                        <button
                            type="button"
                            disabled={drafting}
                            onClick={() => handleAutoDraft(false)}
                            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
                        >
                            {drafting ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                            <span>Tarik Data Otomatis</span>
                        </button>

                        <button
                            type="button"
                            disabled={drafting}
                            onClick={() => handleAutoDraft(true)}
                            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
                        >
                            {drafting ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                            <span>Susun AI</span>
                        </button>
                    </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        {savedReports.length > 0 && (
                            <select
                                value={`${periodStart}|${periodEnd}`}
                                onChange={(e) => {
                                    const [ps, pe] = e.target.value.split('|');
                                    if (ps && pe) {
                                        setPeriodStart(ps);
                                        setPeriodEnd(pe);
                                    }
                                }}
                                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
                            >
                                <option value={`${periodStart}|${periodEnd}`}>Periode Aktif: {periodStart} s/d {periodEnd}</option>
                                {savedReports.map((sr) => (
                                    <option key={sr.id} value={`${sr.periodStart}|${sr.periodEnd}`}>
                                        Arsip: {sr.periodStart} s/d {sr.periodEnd} ({sr.status})
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSave('DRAFT')}
                            className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            <Save size={14} /> Simpan Draft
                        </button>
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSave('FINAL')}
                            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            <CheckCircle2 size={14} /> Finalisasi
                        </button>
                        <button
                            type="button"
                            onClick={handleExportPdf}
                            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                            <Printer size={14} /> Export PDF (6 Tabel)
                        </button>
                    </div>
                </div>
            </div>

            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400">
                    <Loader2 className="mx-auto animate-spin text-blue-600 mb-2" size={26} />
                    <p className="text-xs font-semibold">Memuat struktur laporan pekanan...</p>
                </div>
            ) : (
                <div className="space-y-5">
                    {/* 1. PROYEK TAHUNAN */}
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-4 py-3 bg-blue-50/70 border-b border-blue-100 flex items-center justify-between">
                            <h4 className="text-xs font-black uppercase text-blue-900 flex items-center gap-1.5">
                                <FolderKanban size={15} /> 1. Proyek Tahunan
                            </h4>
                            <button
                                type="button"
                                onClick={() => addRow('annualProjectsJson', { projectName: '', target: '', lastWeekProgress: '-', thisWeekProgress: '', thisWeekActivity: '', status: 'On Progress' })}
                                className="px-2.5 py-1 bg-blue-600 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                                <Plus size={12} /> Tambah Baris
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                                    <tr>
                                        <th className="p-2.5 w-10">No</th>
                                        <th className="p-2.5">Nama Proyek</th>
                                        <th className="p-2.5">Target</th>
                                        <th className="p-2.5">Progress Pekan Lalu</th>
                                        <th className="p-2.5">Progress Pekan Ini</th>
                                        <th className="p-2.5">Kegiatan Pekan Ini</th>
                                        <th className="p-2.5 w-32">Status</th>
                                        <th className="p-2.5 w-10"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(report.annualProjectsJson || []).map((row, idx) => (
                                        <tr key={idx}>
                                            <td className="p-2 text-center font-bold text-slate-400">{idx + 1}</td>
                                            <td className="p-2"><input value={row.projectName || ''} onChange={(e) => updateRow('annualProjectsJson', idx, 'projectName', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.target || ''} onChange={(e) => updateRow('annualProjectsJson', idx, 'target', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.lastWeekProgress || ''} onChange={(e) => updateRow('annualProjectsJson', idx, 'lastWeekProgress', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.thisWeekProgress || ''} onChange={(e) => updateRow('annualProjectsJson', idx, 'thisWeekProgress', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.thisWeekActivity || ''} onChange={(e) => updateRow('annualProjectsJson', idx, 'thisWeekActivity', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2">
                                                <select value={row.status || 'On Progress'} onChange={(e) => updateRow('annualProjectsJson', idx, 'status', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold">
                                                    <option value="On Progress">On Progress</option>
                                                    <option value="Selesai">Selesai</option>
                                                    <option value="Pending">Pending</option>
                                                </select>
                                            </td>
                                            <td className="p-2 text-center">
                                                <button type="button" onClick={() => removeRow('annualProjectsJson', idx)} className="text-rose-500 hover:bg-rose-50 p-1 rounded cursor-pointer"><Trash2 size={14} /></button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* 2. NON PROYEK - PEKERJAAN RUTIN */}
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-4 py-3 bg-emerald-50/70 border-b border-emerald-100 flex items-center justify-between">
                            <h4 className="text-xs font-black uppercase text-emerald-900 flex items-center gap-1.5">
                                <ListChecks size={15} /> 2. Non Proyek — Pekerjaan Rutin
                            </h4>
                            <button
                                type="button"
                                onClick={() => addRow('routineActivitiesJson', { jobName: '', description: '', status: 'On Progress' })}
                                className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                                <Plus size={12} /> Tambah Baris
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                                    <tr>
                                        <th className="p-2.5 w-10">No</th>
                                        <th className="p-2.5">Pekerjaan</th>
                                        <th className="p-2.5">Uraian</th>
                                        <th className="p-2.5 w-36">Status</th>
                                        <th className="p-2.5 w-10"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(report.routineActivitiesJson || []).map((row, idx) => (
                                        <tr key={idx}>
                                            <td className="p-2 text-center font-bold text-slate-400">{idx + 1}</td>
                                            <td className="p-2"><input value={row.jobName || ''} onChange={(e) => updateRow('routineActivitiesJson', idx, 'jobName', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.description || ''} onChange={(e) => updateRow('routineActivitiesJson', idx, 'description', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2">
                                                <select value={row.status || 'On Progress'} onChange={(e) => updateRow('routineActivitiesJson', idx, 'status', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold">
                                                    <option value="On Progress">On Progress</option>
                                                    <option value="Selesai">Selesai</option>
                                                    <option value="Belum">Belum</option>
                                                </select>
                                            </td>
                                            <td className="p-2 text-center">
                                                <button type="button" onClick={() => removeRow('routineActivitiesJson', idx)} className="text-rose-500 hover:bg-rose-50 p-1 rounded cursor-pointer"><Trash2 size={14} /></button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* 3. NON PROYEK - INSIDENTIL */}
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-4 py-3 bg-amber-50/70 border-b border-amber-100 flex items-center justify-between">
                            <h4 className="text-xs font-black uppercase text-amber-900 flex items-center gap-1.5">
                                <Bot size={15} /> 3. Non Proyek — Insidentil
                            </h4>
                            <button
                                type="button"
                                onClick={() => addRow('incidentalActivitiesJson', { jobName: '', description: '', status: 'On Progress' })}
                                className="px-2.5 py-1 bg-amber-600 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                                <Plus size={12} /> Tambah Baris
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                                    <tr>
                                        <th className="p-2.5 w-10">No</th>
                                        <th className="p-2.5">Pekerjaan</th>
                                        <th className="p-2.5">Uraian</th>
                                        <th className="p-2.5 w-40">Status</th>
                                        <th className="p-2.5 w-10"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(report.incidentalActivitiesJson || []).map((row, idx) => (
                                        <tr key={idx}>
                                            <td className="p-2 text-center font-bold text-slate-400">{idx + 1}</td>
                                            <td className="p-2"><input value={row.jobName || ''} onChange={(e) => updateRow('incidentalActivitiesJson', idx, 'jobName', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.description || ''} onChange={(e) => updateRow('incidentalActivitiesJson', idx, 'description', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><input value={row.status || ''} onChange={(e) => updateRow('incidentalActivitiesJson', idx, 'status', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold" /></td>
                                            <td className="p-2 text-center">
                                                <button type="button" onClick={() => removeRow('incidentalActivitiesJson', idx)} className="text-rose-500 hover:bg-rose-50 p-1 rounded cursor-pointer"><Trash2 size={14} /></button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* 4. KENDALA DAN DUKUNGAN YANG DIBUTUHKAN */}
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-4 py-3 bg-rose-50/70 border-b border-rose-100 flex items-center justify-between">
                            <h4 className="text-xs font-black uppercase text-rose-900 flex items-center gap-1.5">
                                <AlertTriangle size={15} /> 4. Kendala dan Dukungan yang Dibutuhkan
                            </h4>
                            <button
                                type="button"
                                onClick={() => addRow('obstaclesJson', { obstacle: '', impact: '', actionTaken: '', supportNeeded: '' })}
                                className="px-2.5 py-1 bg-rose-600 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                                <Plus size={12} /> Tambah Kendala
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                                    <tr>
                                        <th className="p-2.5 w-10">No</th>
                                        <th className="p-2.5">Kendala</th>
                                        <th className="p-2.5">Dampak</th>
                                        <th className="p-2.5">Tindakan yang Sudah Dilakukan</th>
                                        <th className="p-2.5">Dukungan yang Dibutuhkan</th>
                                        <th className="p-2.5 w-10"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(report.obstaclesJson || []).map((row, idx) => (
                                        <tr key={idx}>
                                            <td className="p-2 text-center font-bold text-slate-400">{idx + 1}</td>
                                            <td className="p-2"><textarea rows={2} value={row.obstacle || ''} onChange={(e) => updateRow('obstaclesJson', idx, 'obstacle', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.impact || ''} onChange={(e) => updateRow('obstaclesJson', idx, 'impact', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.actionTaken || ''} onChange={(e) => updateRow('obstaclesJson', idx, 'actionTaken', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.supportNeeded || ''} onChange={(e) => updateRow('obstaclesJson', idx, 'supportNeeded', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2 text-center">
                                                <button type="button" onClick={() => removeRow('obstaclesJson', idx)} className="text-rose-500 hover:bg-rose-50 p-1 rounded cursor-pointer"><Trash2 size={14} /></button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* 5. TARGET PEKAN DEPAN */}
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-4 py-3 bg-indigo-50/70 border-b border-indigo-100 flex items-center justify-between">
                            <h4 className="text-xs font-black uppercase text-indigo-900 flex items-center gap-1.5">
                                <Calendar size={15} /> 5. Target Pekan Depan
                            </h4>
                            <button
                                type="button"
                                onClick={() => addRow('nextWeekTargetsJson', { category: 'Proyek', activityName: '', target: '', estimatedFinish: '' })}
                                className="px-2.5 py-1 bg-indigo-600 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                                <Plus size={12} /> Tambah Target
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                                    <tr>
                                        <th className="p-2.5 w-10">No</th>
                                        <th className="p-2.5 w-32">Jenis</th>
                                        <th className="p-2.5">Nama Kegiatan</th>
                                        <th className="p-2.5">Target</th>
                                        <th className="p-2.5 w-40">Perkiraan Selesai</th>
                                        <th className="p-2.5 w-10"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(report.nextWeekTargetsJson || []).map((row, idx) => (
                                        <tr key={idx}>
                                            <td className="p-2 text-center font-bold text-slate-400">{idx + 1}</td>
                                            <td className="p-2">
                                                <select value={row.category || 'Proyek'} onChange={(e) => updateRow('nextWeekTargetsJson', idx, 'category', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold">
                                                    <option value="Proyek">Proyek</option>
                                                    <option value="Non Proyek">Non Proyek</option>
                                                </select>
                                            </td>
                                            <td className="p-2"><input value={row.activityName || ''} onChange={(e) => updateRow('nextWeekTargetsJson', idx, 'activityName', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.target || ''} onChange={(e) => updateRow('nextWeekTargetsJson', idx, 'target', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><input value={row.estimatedFinish || ''} onChange={(e) => updateRow('nextWeekTargetsJson', idx, 'estimatedFinish', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2 text-center">
                                                <button type="button" onClick={() => removeRow('nextWeekTargetsJson', idx)} className="text-rose-500 hover:bg-rose-50 p-1 rounded cursor-pointer"><Trash2 size={14} /></button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* 6. HAL YANG PERLU KEPUTUSAN */}
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-4 py-3 bg-purple-50/70 border-b border-purple-100 flex items-center justify-between">
                            <h4 className="text-xs font-black uppercase text-purple-900 flex items-center gap-1.5">
                                <HelpCircle size={15} /> 6. Hal yang Perlu Keputusan
                            </h4>
                            <button
                                type="button"
                                onClick={() => addRow('decisionsNeededJson', { decisionTopic: '', reason: '', recommendation: '', impactIfUndecided: '' })}
                                className="px-2.5 py-1 bg-purple-600 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                                <Plus size={12} /> Tambah Keputusan
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                                    <tr>
                                        <th className="p-2.5 w-10">No</th>
                                        <th className="p-2.5">Hal yang Perlu Diputuskan</th>
                                        <th className="p-2.5">Alasan</th>
                                        <th className="p-2.5">Rekomendasi</th>
                                        <th className="p-2.5">Dampak Jika Tidak Diputuskan</th>
                                        <th className="p-2.5 w-10"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(report.decisionsNeededJson || []).map((row, idx) => (
                                        <tr key={idx}>
                                            <td className="p-2 text-center font-bold text-slate-400">{idx + 1}</td>
                                            <td className="p-2"><textarea rows={2} value={row.decisionTopic || ''} onChange={(e) => updateRow('decisionsNeededJson', idx, 'decisionTopic', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.reason || ''} onChange={(e) => updateRow('decisionsNeededJson', idx, 'reason', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.recommendation || ''} onChange={(e) => updateRow('decisionsNeededJson', idx, 'recommendation', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={2} value={row.impactIfUndecided || ''} onChange={(e) => updateRow('decisionsNeededJson', idx, 'impactIfUndecided', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2 text-center">
                                                <button type="button" onClick={() => removeRow('decisionsNeededJson', idx)} className="text-rose-500 hover:bg-rose-50 p-1 rounded cursor-pointer"><Trash2 size={14} /></button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* 7. LAMPIRAN FOTO KEGIATAN STAF */}
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                            <h4 className="text-xs font-black uppercase text-slate-800 flex items-center gap-1.5">
                                <ImageIcon size={15} className="text-blue-600" />
                                7. Lampiran Foto Kegiatan Staf ({staffPhotoAttachments.length})
                            </h4>
                            <span className="text-[11px] text-slate-500">
                                Diambil otomatis dari foto bukti Pekerjaan Rutin &amp; Insidentil staf (otomatis tercetak di PDF).
                            </span>
                        </div>
                        <div className="p-4">
                            {staffPhotoAttachments.length === 0 ? (
                                <p className="text-xs text-slate-400 text-center py-4">
                                    Belum ada foto lampiran yang diunggah staf pada periode ini.
                                </p>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                    {staffPhotoAttachments.map((att, idx) => (
                                        <div key={idx} className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col">
                                            <div className="h-44 bg-slate-200 overflow-hidden">
                                                <img
                                                    src={getMediaUrl(att.photoUrl)}
                                                    alt={att.title}
                                                    className="w-full h-full object-cover"
                                                />
                                            </div>
                                            <div className="p-3 space-y-1">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-black text-slate-800 truncate">{att.title}</span>
                                                    <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold shrink-0">
                                                        {att.source}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-slate-600 leading-snug">{att.description}</p>
                                                <p className="text-[10px] text-slate-400">Oleh: {att.by}</p>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
