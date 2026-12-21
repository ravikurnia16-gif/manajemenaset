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

function resolveOverallProgress(row) {
    if (row?.overallProgress !== undefined && row?.overallProgress !== null && row?.overallProgress !== '') {
        const parsed = Number(row.overallProgress);
        if (Number.isFinite(parsed)) {
            return Math.min(100, Math.max(0, Math.round(parsed)));
        }
    }
    const match = String(row?.thisWeekProgress || '').match(/(\d+)\s*%/);
    if (match) return Math.min(100, Math.max(0, parseInt(match[1], 10)));
    if (String(row?.status || '').toLowerCase() === 'selesai') return 100;
    return null;
}

function formatWeeklyStepsText(row) {
    const rawActivity = String(row?.thisWeekActivity || '').trim();
    const rawProgress = String(row?.thisWeekProgress || '').trim();

    if (rawActivity && rawActivity !== '-') {
        return rawActivity.replace(/(\(\d+%\));\s+/g, '$1\n');
    }
    if (rawProgress && rawProgress !== '-') {
        return rawProgress.replace(/(\(\d+%\));\s+/g, '$1\n');
    }
    return '';
}

function normalizeAnnualProjectRows(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.map((row) => {
        const overallPct = resolveOverallProgress(row);
        const formattedSteps = formatWeeklyStepsText(row);
        const rawProgress = String(row?.thisWeekProgress || '').trim();
        const isLegacyHeaderProgress =
            Boolean(rawProgress) &&
            !rawProgress.includes(':') &&
            overallPct !== null &&
            rawProgress.includes(`(${overallPct}%)`);

        const cleanedActivity = formattedSteps || (!isLegacyHeaderProgress ? rawProgress : '');
        return {
            ...row,
            ...(overallPct !== null ? { overallProgress: overallPct } : {}),
            thisWeekProgress: '',
            thisWeekActivity: cleanedActivity
        };
    });
}

function buildAnnualProjectExportRows(rows) {
    return (rows || []).map((r, i) => {
        const baseName = r.projectName || '-';
        const overallPct = resolveOverallProgress(r);
        const nameWithOverall = overallPct !== null
            ? `${baseName}\n(Progress Menyeluruh: ${overallPct}%)`
            : baseName;
        const formattedSteps = formatWeeklyStepsText(r);
        return [
            `${i + 1}.`,
            nameWithOverall,
            r.target || '-',
            r.lastWeekProgress || '-',
            formattedSteps || '-',
            r.status || 'On Progress'
        ];
    });
}

function buildNonProjectExportRows(rows) {
    return (rows || []).map((r, i) => [
        `${i + 1}.`,
        r.jobName || '-',
        r.description || '-',
        r.by || '-',
        r.status || 'On Progress'
    ]);
}

function getDefaultWeek() {
    const mon = dayjs().startOf('isoWeek');
    const fri = mon.add(4, 'day');
    return {
        periodStart: mon.format('YYYY-MM-DD'),
        periodEnd: fri.format('YYYY-MM-DD')
    };
}

const INCIDENTAL_CATEGORY_OPTIONS = [
    'Kepala Bidang',
    'Tiket Unit',
    'Pengurus Yayasan',
    'Kejadian Lapangan',
    'Perbaikan Darurat',
    'Permintaan Unit'
];

const LEGACY_INCIDENTAL_CATEGORY_MAP = {
    'tiket unit': 'Tiket Unit',
    'tiket laporan unit': 'Tiket Unit',
    'kepala bidang': 'Kepala Bidang',
    pengurus: 'Pengurus Yayasan',
    'pengurus yayasan': 'Pengurus Yayasan',
    'kejadian lapangan': 'Kejadian Lapangan',
    'perbaikan darurat': 'Perbaikan Darurat',
    'permintaan unit': 'Permintaan Unit'
};

function normalizeIncidentalRows(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.map((row) => {
        const rawJob = String(row?.jobName || '').trim();
        const match = rawJob.match(/^(.*?)\s*\((MENDESAK|PENTING|BIASA)\)$/i);
        if (match) {
            const mapped = LEGACY_INCIDENTAL_CATEGORY_MAP[match[1].trim().toLowerCase()];
            if (mapped) {
                const prio = match[2].toUpperCase();
                const rawDesc = String(row?.description || '').trim();
                const hasPrio = rawDesc.toUpperCase().startsWith(`[${prio}]`);
                return {
                    ...row,
                    jobName: mapped,
                    description: hasPrio ? rawDesc : (rawDesc ? `[${prio}] ${rawDesc}` : `[${prio}]`),
                    isCustomCategory: false
                };
            }
        }
        const directMapped = LEGACY_INCIDENTAL_CATEGORY_MAP[rawJob.toLowerCase()];
        if (directMapped) {
            return { ...row, jobName: directMapped, isCustomCategory: false };
        }
        return {
            ...row,
            isCustomCategory: Boolean(row?.isCustomCategory) || (Boolean(rawJob) && !INCIDENTAL_CATEGORY_OPTIONS.includes(rawJob))
        };
    });
}

export default function WeeklySaranaReportTab({ showToast }) {
    const defWeek = getDefaultWeek();
    const [periodStart, setPeriodStart] = useState(defWeek.periodStart);
    const [periodEnd, setPeriodEnd] = useState(defWeek.periodEnd);
    const [loading, setLoading] = useState(true);
    const [drafting, setDrafting] = useState(false);
    const [saving, setSaving] = useState(false);
    const [exportingPdf, setExportingPdf] = useState(false);
    const [exportingDoc, setExportingDoc] = useState(false);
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
                    annualProjectsJson: normalizeAnnualProjectRows(resPeriod.data.annualProjectsJson),
                    routineActivitiesJson: Array.isArray(resPeriod.data.routineActivitiesJson) ? resPeriod.data.routineActivitiesJson : [],
                    incidentalActivitiesJson: normalizeIncidentalRows(resPeriod.data.incidentalActivitiesJson),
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
                        annualProjectsJson: normalizeAnnualProjectRows(draftRes.data.annualProjectsJson),
                        routineActivitiesJson: draftRes.data.routineActivitiesJson || [],
                        incidentalActivitiesJson: normalizeIncidentalRows(draftRes.data.incidentalActivitiesJson),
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
                annualProjectsJson: normalizeAnnualProjectRows(d.annualProjectsJson),
                routineActivitiesJson: d.routineActivitiesJson || [],
                incidentalActivitiesJson: normalizeIncidentalRows(d.incidentalActivitiesJson),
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
            const cleanIncidentals = (report.incidentalActivitiesJson || []).map(({ isCustomCategory, ...rest }) => rest);
            const res = await api.post('/weekly-sarana/reports', {
                ...report,
                incidentalActivitiesJson: cleanIncidentals,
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

    const handleIncidentalCategorySelect = (idx, val) => {
        setReport((prev) => {
            const list = [...(prev.incidentalActivitiesJson || [])];
            const cur = list[idx] || {};
            if (val === '__OTHER__') {
                const keepCustom = cur.jobName && !INCIDENTAL_CATEGORY_OPTIONS.includes(cur.jobName) ? cur.jobName : '';
                list[idx] = { ...cur, jobName: keepCustom, isCustomCategory: true };
            } else {
                list[idx] = { ...cur, jobName: val, isCustomCategory: false };
            }
            return { ...prev, incidentalActivitiesJson: list };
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
        ...(report.annualProjectsJson || []).flatMap((p) =>
            (Array.isArray(p?.photos) ? p.photos : [])
                .filter((ph) => ph && ph.photoUrl)
                .map((ph) => ({
                    source: 'Proyek Tahunan',
                    title: ph.title || p.projectName || 'Proyek Tahunan',
                    description: ph.description || '-',
                    by: ph.by || '-',
                    photoUrl: ph.photoUrl
                }))
        ),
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

    const loadImageForPdf = async (rawUrl, isPublicAsset = false) => {
        const fullUrl = isPublicAsset ? rawUrl : getMediaUrl(rawUrl);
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
        if (exportingPdf) return;
        setExportingPdf(true);
        try {
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const startD = dayjs(periodStart);
        const endD = dayjs(periodEnd);
        const sameMonthYear = startD.month() === endD.month() && startD.year() === endD.year();
        const periodLabel = (sameMonthYear
            ? `${startD.format('D')} - ${endD.format('D MMMM YYYY')}`
            : `${startD.format('D MMMM')} - ${endD.format('D MMMM YYYY')}`
        ).toUpperCase();

        const pageWidth = 210;
        const pageHeight = 297;
        const marginLeft = 16;
        const marginRight = 16;
        const contentWidth = pageWidth - marginLeft - marginRight;

        // KOP BIDANG SARANA (2 Logo: Kiri Yayasan, Kanan Bidang Sarana + Teks Resmi + Garis Oranye)
        const [yayasanLogo, sarprasLogo] = await Promise.all([
            loadImageForPdf('/logo_yayasan.jpg', true),
            loadImageForPdf('/Sarpras.jpeg', true)
        ]);
        const maxLogoW = 26;
        const maxLogoH = 22;
        if (yayasanLogo?.dataUrl) {
            const r1 = Math.min(maxLogoW / yayasanLogo.width, maxLogoH / yayasanLogo.height);
            const w1 = yayasanLogo.width * r1;
            const h1 = yayasanLogo.height * r1;
            doc.addImage(yayasanLogo.dataUrl, 'JPEG', marginLeft, 10 + (maxLogoH - h1) / 2, w1, h1);
        }
        if (sarprasLogo?.dataUrl) {
            const r2 = Math.min(maxLogoW / sarprasLogo.width, maxLogoH / sarprasLogo.height);
            const w2 = sarprasLogo.width * r2;
            const h2 = sarprasLogo.height * r2;
            doc.addImage(sarprasLogo.dataUrl, 'JPEG', pageWidth - marginRight - w2, 10 + (maxLogoH - h2) / 2, w2, h2);
        }

        const centerX = pageWidth / 2;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13.5);
        doc.setTextColor(0, 153, 68); // Hijau YAYASAN DAR EL-IMAN
        doc.text('YAYASAN DAR EL-IMAN', centerX, 13.5, { align: 'center' });

        doc.setFontSize(12);
        doc.setTextColor(230, 108, 0); // Oranye BIDANG SARANA
        doc.text('BIDANG SARANA', centerX, 18.5, { align: 'center' });

        doc.setFont('times', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(30, 41, 59);
        doc.text('“Merawat dengan Ikhlas, Melayani dengan Sunnah.”', centerX, 23, { align: 'center' });
        doc.text('Komplek islamic center, Surau Gadang, Kec. Nanggalo, Kota Padang,', centerX, 27, { align: 'center' });
        doc.text('Sumatera Barat 25173.', centerX, 31, { align: 'center' });

        doc.setFontSize(8.5);
        doc.text('WA : 0895-3202-42508', marginLeft + maxLogoW + 4, 35.5);
        doc.text('Email : dar.el.imansarpras@gmail.com', pageWidth - marginRight - maxLogoW - 4, 35.5, { align: 'right' });

        doc.setDrawColor(230, 108, 0);
        doc.setLineWidth(0.95);
        doc.line(marginLeft, 37.5, pageWidth - marginRight, 37.5);

        // Judul Laporan & Periode di bawah Kop
        doc.setTextColor(0, 0, 0);
        doc.setFont('times', 'bold');
        doc.setFontSize(11.5);
        doc.text(report.title || 'LAPORAN PEKANAN BIDANG SARANA', centerX, 44.5, { align: 'center' });
        doc.setFont('times', 'normal');
        doc.setFontSize(10);
        doc.text(periodLabel, centerX, 49.5, { align: 'center' });

        let currentY = 56;

        const ensureSpace = (neededHeight = 28) => {
            if (currentY + neededHeight > pageHeight - 16) {
                doc.addPage();
                currentY = 18;
            }
        };

        const addSectionTable = (heading, columns, rows, { leftOffset = marginLeft, colStyles = {} } = {}) => {
            ensureSpace(26);
            doc.setTextColor(0, 0, 0);
            doc.setFont('times', 'bold');
            doc.setFontSize(10.5);
            doc.text(heading, leftOffset, currentY);
            autoTable(doc, {
                startY: currentY + 2,
                head: [columns],
                body: rows.length > 0 ? rows : [['-', ...columns.slice(1).map(() => '-')]],
                theme: 'grid',
                styles: {
                    font: 'times',
                    fontSize: 9,
                    textColor: [0, 0, 0],
                    lineColor: [0, 0, 0],
                    lineWidth: 0.2,
                    cellPadding: 2.2,
                    valign: 'top',
                    overflow: 'linebreak'
                },
                headStyles: {
                    font: 'times',
                    fillColor: [248, 250, 252],
                    textColor: [0, 0, 0],
                    fontStyle: 'bold',
                    lineColor: [0, 0, 0],
                    lineWidth: 0.25
                },
                columnStyles: colStyles,
                margin: { left: leftOffset, right: marginRight }
            });
            currentY = doc.lastAutoTable.finalY + 7;
        };

        // A. PROYEK TAHUNAN
        addSectionTable(
            'A. PROYEK TAHUNAN',
            [
                'No',
                'Nama Proyek',
                'Target',
                'Progress Pekan Lalu (dalam bentuk % dan uraian)',
                'Progress Pekan Ini (dalam bentuk Persentase dan uraian)',
                'Status'
            ],
            buildAnnualProjectExportRows(report.annualProjectsJson),
            { colStyles: { 0: { cellWidth: 10, halign: 'center' }, 5: { cellWidth: 22 } } }
        );

        // B. NON PROYEK
        ensureSpace(32);
        doc.setTextColor(0, 0, 0);
        doc.setFont('times', 'bold');
        doc.setFontSize(10.5);
        doc.text('B. NON PROYEK', marginLeft, currentY);
        currentY += 5.5;

        // a) PEKERJAAN RUTIN
        addSectionTable(
            'a) PEKERJAAN RUTIN',
            ['No', 'Pekerjaan', 'Uraian', 'Pelapor', 'Status'],
            buildNonProjectExportRows(report.routineActivitiesJson),
            { leftOffset: marginLeft + 6, colStyles: { 0: { cellWidth: 10, halign: 'center' }, 3: { cellWidth: 28 }, 4: { cellWidth: 22 } } }
        );

        // b) INSIDENTIL
        addSectionTable(
            'b) INSIDENTIL',
            ['No', 'Kategori Insidentil', 'Uraian', 'Pelapor', 'Status'],
            buildNonProjectExportRows(report.incidentalActivitiesJson),
            { leftOffset: marginLeft + 6, colStyles: { 0: { cellWidth: 10, halign: 'center' }, 3: { cellWidth: 28 }, 4: { cellWidth: 24 } } }
        );

        // C. KENDALA DAN DUKUNGAN YANG DIBUTUHKAN
        addSectionTable(
            'C. KENDALA DAN DUKUNGAN YANG DIBUTUHKAN',
            ['No', 'Kendala', 'Dampak', 'Tindakan yang Sudah Dilakukan', 'Dukungan yang Dibutuhkan'],
            (report.obstaclesJson || []).map((r, i) => [
                `${i + 1}.`,
                r.obstacle || '-',
                r.impact || '-',
                r.actionTaken || '-',
                r.supportNeeded || '-'
            ]),
            { colStyles: { 0: { cellWidth: 10, halign: 'center' } } }
        );

        // D. TARGET PEKAN DEPAN
        addSectionTable(
            'D. TARGET PEKAN DEPAN',
            ['No', 'Jenis (Proyek/Non Proyek)', 'Nama Kegiatan', 'Kegiatan yang Akan Dilakukan', 'Perkiraan Selesai'],
            (report.nextWeekTargetsJson || []).map((r, i) => [
                `${i + 1}.`,
                r.category || 'Proyek',
                r.activityName || '-',
                r.target || '-',
                r.estimatedFinish || '-'
            ]),
            { colStyles: { 0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 34 } } }
        );

        // E. HAL YANG PERLU KEPUTUSAN
        addSectionTable(
            'E. HAL YANG PERLU KEPUTUSAN',
            ['No', 'Hal yang Perlu Diputuskan', 'Alasan', 'Rekomendasi', 'Dampak Jika Tidak Diputuskan'],
            (report.decisionsNeededJson || []).map((r, i) => [
                `${i + 1}.`,
                r.decisionTopic || '-',
                r.reason || '-',
                r.recommendation || '-',
                r.impactIfUndecided || '-'
            ]),
            { colStyles: { 0: { cellWidth: 10, halign: 'center' } } }
        );

        // LAMPIRAN FOTO PER ITEM (GRID 2 KOLOM x 2-3 BARIS = 4-6 FOTO PER HALAMAN A4 PORTRAIT)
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
                doc.setTextColor(0, 0, 0);
                doc.setFont('times', 'bold');
                doc.setFontSize(11);
                doc.text('LAMPIRAN FOTO KEGIATAN', pageWidth / 2, 16, { align: 'center' });

                let imgY = 22;
                const colGap = 6;
                const colWidth = (contentWidth - colGap) / 2; // ~86mm per kolom
                const imgBoxH = 52; // cukup tinggi & rapi untuk 3 baris (6 foto) per halaman A4 Portrait

                for (let i = 0; i < validAttachments.length; i += 2) {
                    const pair = validAttachments.slice(i, i + 2);
                    const prepared = pair.map((item, idxInPair) => {
                        const numberLabel = `${i + idxInPair + 1}. ${item.title}`;
                        doc.setFont('times', 'bold');
                        doc.setFontSize(9.5);
                        const titleLines = doc.splitTextToSize(numberLabel, colWidth - 5);

                        const headerH = titleLines.length * 4 + 3.5;
                        const totalH = headerH + imgBoxH + 4;
                        return { item, titleLines, headerH, totalH };
                    });

                    const maxRowH = Math.max(...prepared.map((p) => p.totalH));
                    if (imgY + maxRowH > pageHeight - 14) {
                        doc.addPage();
                        imgY = 16;
                    }

                    prepared.forEach((p, colIdx) => {
                        const x = marginLeft + colIdx * (colWidth + colGap);
                        doc.setDrawColor(160, 160, 160);
                        doc.setLineWidth(0.2);
                        doc.rect(x, imgY, colWidth, maxRowH);

                        const cursorY = imgY + 4.8;
                        doc.setTextColor(0, 0, 0);
                        doc.setFont('times', 'bold');
                        doc.setFontSize(9.5);
                        doc.text(p.titleLines, x + 2.5, cursorY);

                        const imgAreaTop = imgY + p.headerH + 1;
                        const maxW = colWidth - 5;
                        const maxH = imgBoxH;
                        const { dataUrl, width, height } = p.item.imgData;
                        const ratio = Math.min(maxW / width, maxH / height);
                        const drawW = width * ratio;
                        const drawH = height * ratio;
                        const drawX = x + (colWidth - drawW) / 2;
                        const drawY = imgAreaTop + (maxH - drawH) / 2;
                        doc.addImage(dataUrl, 'JPEG', drawX, drawY, drawW, drawH);
                    });

                    imgY += maxRowH + 4.5;
                }
            }
        }

        // Footer resmi Yayasan di setiap halaman PDF
        const totalPages = doc.internal.getNumberOfPages();
        for (let p = 1; p <= totalPages; p++) {
            doc.setPage(p);
            doc.setFont('times', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(71, 85, 105);
            doc.text(
                'Alamat : Jl. Gajah Mada, Gang BPKP II, RT01/RW05, Kel. Kampung Olo, Kec. Nanggalo Padang, Sumatera Barat,',
                pageWidth / 2,
                pageHeight - 10,
                { align: 'center' }
            );
            doc.text(
                '25143, Indonesia, Telp. : 0751 - 447950, HP/WA : 0895320242508 www.dareliman.or.id',
                pageWidth / 2,
                pageHeight - 6.5,
                { align: 'center' }
            );
        }

        doc.save(`Laporan_Pekanan_Bidang_Sarana_${periodStart}_${periodEnd}.pdf`);
        showToast?.('PDF Laporan Pekanan Bidang Sarana berhasil diunduh.', 'success');
        } catch (err) {
            console.error('Export PDF failed:', err);
            showToast?.('Gagal mengekspor PDF: ' + (err?.message || 'Terjadi kesalahan'), 'error');
        } finally {
            setExportingPdf(false);
        }
    };

    const escapeHtml = (val) => String(val ?? '-')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/\n/g, '<br/>');

    const handleExportDoc = async () => {
        if (exportingDoc) return;
        setExportingDoc(true);
        try {
            const startD = dayjs(periodStart);
            const endD = dayjs(periodEnd);
            const sameMonthYear = startD.month() === endD.month() && startD.year() === endD.year();
            const periodLabel = (sameMonthYear
                ? `${startD.format('D')} - ${endD.format('D MMMM YYYY')}`
                : `${startD.format('D MMMM')} - ${endD.format('D MMMM YYYY')}`
            ).toUpperCase();

            const renderTable = (headers, rows) => {
                const bodyRows = rows.length > 0 ? rows : [['-', ...headers.slice(1).map(() => '-')]];
                return `
                    <table style="width:100%; border-collapse:collapse; font-family:'Times New Roman', serif; font-size:10pt; margin-top:4px; margin-bottom:14px;">
                        <thead>
                            <tr>
                                ${headers.map((h) => `<th style="border:1px solid #000; padding:5px 6px; background:#f8fafc; text-align:left; vertical-align:top; font-weight:bold;">${escapeHtml(h)}</th>`).join('')}
                            </tr>
                        </thead>
                        <tbody>
                            ${bodyRows.map((row) => `
                                <tr>
                                    ${row.map((cell, cIdx) => `<td style="border:1px solid #000; padding:5px 6px; vertical-align:top; ${cIdx === 0 ? 'text-align:center; width:28px;' : ''}">${escapeHtml(cell)}</td>`).join('')}
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                `;
            };

            const projRows = buildAnnualProjectExportRows(report.annualProjectsJson);

            const routineRows = buildNonProjectExportRows(report.routineActivitiesJson);
            const incRows = buildNonProjectExportRows(report.incidentalActivitiesJson);
            const obsRows = (report.obstaclesJson || []).map((r, i) => [
                `${i + 1}.`, r.obstacle || '-', r.impact || '-', r.actionTaken || '-', r.supportNeeded || '-'
            ]);
            const nextRows = (report.nextWeekTargetsJson || []).map((r, i) => [
                `${i + 1}.`, r.category || 'Proyek', r.activityName || '-', r.target || '-', r.estimatedFinish || '-'
            ]);
            const decRows = (report.decisionsNeededJson || []).map((r, i) => [
                `${i + 1}.`, r.decisionTopic || '-', r.reason || '-', r.recommendation || '-', r.impactIfUndecided || '-'
            ]);

            let photoHtml = '';
            if (staffPhotoAttachments.length > 0) {
                const loadedImgs = await Promise.all(
                    staffPhotoAttachments.map(async (att) => ({
                        ...att,
                        imgData: await loadImageForPdf(att.photoUrl)
                    }))
                );
                const validAttachments = loadedImgs.filter((a) => a.imgData);
                if (validAttachments.length > 0) {
                    const pairRows = [];
                    for (let i = 0; i < validAttachments.length; i += 2) {
                        const left = validAttachments[i];
                        const right = validAttachments[i + 1];
                        const renderCell = (item, num) => item ? `
                            <td style="width:50%; border:1px solid #999; padding:8px; vertical-align:top;">
                                <div style="font-weight:bold; font-size:10pt; margin-bottom:6px;">${num}. ${escapeHtml(item.title)}</div>
                                <div style="text-align:center;">
                                    <img src="${item.imgData.dataUrl}" style="max-width:100%; max-height:190px; height:auto;" />
                                </div>
                            </td>
                        ` : '<td style="width:50%;"></td>';
                        pairRows.push(`<tr>${renderCell(left, i + 1)}${renderCell(right, i + 2)}</tr>`);
                    }
                    photoHtml = `
                        <div style="page-break-before:always;"></div>
                        <h3 style="text-align:center; font-family:'Times New Roman', serif; font-size:12pt; margin:0 0 10px 0;">LAMPIRAN FOTO KEGIATAN</h3>
                        <table style="width:100%; border-collapse:separate; border-spacing:8px; font-family:'Times New Roman', serif;">
                            <tbody>${pairRows.join('')}</tbody>
                        </table>
                    `;
                }
            }

            const [yayasanLogo, sarprasLogo] = await Promise.all([
                loadImageForPdf('/logo_yayasan.jpg', true),
                loadImageForPdf('/Sarpras.jpeg', true)
            ]);
            const html = `
                <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
                <head>
                    <meta charset="utf-8" />
                    <style>
                        @page { size: A4 portrait; margin: 16mm; }
                        body { font-family: 'Times New Roman', serif; font-size: 11pt; color: #000; }
                        .sec-title { font-weight: bold; font-size: 11pt; margin: 10px 0 4px 0; }
                        .sub-wrap { margin-left: 18px; }
                    </style>
                </head>
                <body>
                    <table style="width:100%; border-bottom:3px solid #e66c00; padding-bottom:6px; margin-bottom:12px; border-collapse:collapse;">
                        <tr>
                            <td style="width:82px; text-align:center; vertical-align:middle;">
                                ${yayasanLogo?.dataUrl ? `<img src="${yayasanLogo.dataUrl}" style="width:74px; height:74px; object-fit:contain;" />` : ''}
                            </td>
                            <td style="text-align:center; vertical-align:middle; padding:0 6px;">
                                <div style="font-family:Arial, sans-serif; font-size:14pt; font-weight:bold; color:#009944; line-height:1.15;">YAYASAN DAR EL-IMAN</div>
                                <div style="font-family:Arial, sans-serif; font-size:12pt; font-weight:bold; color:#e66c00; line-height:1.2; margin-bottom:2px;">BIDANG SARANA</div>
                                <div style="font-family:'Times New Roman', serif; font-size:9.5pt; color:#1e293b;">&ldquo;Merawat dengan Ikhlas, Melayani dengan Sunnah.&rdquo;</div>
                                <div style="font-family:'Times New Roman', serif; font-size:9.5pt; color:#1e293b;">Komplek islamic center, Surau Gadang, Kec. Nanggalo, Kota Padang,</div>
                                <div style="font-family:'Times New Roman', serif; font-size:9.5pt; color:#1e293b;">Sumatera Barat 25173.</div>
                                <table style="width:100%; margin-top:2px; border-collapse:collapse;">
                                    <tr>
                                        <td style="font-family:'Times New Roman', serif; font-size:9pt; color:#1e293b; text-align:left;">WA : 0895-3202-42508</td>
                                        <td style="font-family:'Times New Roman', serif; font-size:9pt; color:#1e293b; text-align:right;">Email : dar.el.imansarpras@gmail.com</td>
                                    </tr>
                                </table>
                            </td>
                            <td style="width:82px; text-align:center; vertical-align:middle;">
                                ${sarprasLogo?.dataUrl ? `<img src="${sarprasLogo.dataUrl}" style="width:74px; height:74px; object-fit:contain;" />` : ''}
                            </td>
                        </tr>
                    </table>
                    <div style="text-align:center; margin-bottom:14px;">
                        <div style="font-size:12pt; font-weight:bold;">${escapeHtml(report.title || 'LAPORAN PEKANAN BIDANG SARANA')}</div>
                        <div style="font-size:10.5pt;">${escapeHtml(periodLabel)}</div>
                    </div>

                    <div class="sec-title">A. PROYEK TAHUNAN</div>
                    ${renderTable(['No', 'Nama Proyek', 'Target', 'Progress Pekan Lalu (dalam bentuk % dan uraian)', 'Progress Pekan Ini (dalam bentuk Persentase dan uraian)', 'Status'], projRows)}

                    <div class="sec-title">B. NON PROYEK</div>
                    <div class="sub-wrap">
                        <div class="sec-title">a) PEKERJAAN RUTIN</div>
                        ${renderTable(['No', 'Pekerjaan', 'Uraian', 'Pelapor', 'Status'], routineRows)}
                        <div class="sec-title">b) INSIDENTIL</div>
                        ${renderTable(['No', 'Kategori Insidentil', 'Uraian', 'Pelapor', 'Status'], incRows)}
                    </div>

                    <div class="sec-title">C. KENDALA DAN DUKUNGAN YANG DIBUTUHKAN</div>
                    ${renderTable(['No', 'Kendala', 'Dampak', 'Tindakan yang Sudah Dilakukan', 'Dukungan yang Dibutuhkan'], obsRows)}

                    <div class="sec-title">D. TARGET PEKAN DEPAN</div>
                    ${renderTable(['No', 'Jenis (Proyek/Non Proyek)', 'Nama Kegiatan', 'Kegiatan yang Akan Dilakukan', 'Perkiraan Selesai'], nextRows)}

                    <div class="sec-title">E. HAL YANG PERLU KEPUTUSAN</div>
                    ${renderTable(['No', 'Hal yang Perlu Diputuskan', 'Alasan', 'Rekomendasi', 'Dampak Jika Tidak Diputuskan'], decRows)}

                    ${photoHtml}
                    <div style="margin-top:22px; text-align:center; font-family:'Times New Roman', serif; font-size:8.5pt; color:#475569;">
                        Alamat : Jl. Gajah Mada, Gang BPKP II, RT01/RW05, Kel. Kampung Olo, Kec. Nanggalo Padang, Sumatera Barat,<br/>
                        25143, Indonesia, Telp. : 0751 - 447950, HP/WA : 0895320242508 www.dareliman.or.id
                    </div>
                </body>
                </html>
            `;

            const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `Laporan_Pekanan_Bidang_Sarana_${periodStart}_${periodEnd}.doc`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            showToast?.('File Word (.doc) Laporan Pekanan berhasil diunduh.', 'success');
        } catch (err) {
            console.error('Export DOC failed:', err);
            showToast?.('Gagal mengekspor DOC: ' + (err?.message || 'Terjadi kesalahan'), 'error');
        } finally {
            setExportingDoc(false);
        }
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
                            disabled={exportingPdf}
                            onClick={handleExportPdf}
                            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            {exportingPdf ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />}
                            <span>Download PDF</span>
                        </button>
                        <button
                            type="button"
                            disabled={exportingDoc}
                            onClick={handleExportDoc}
                            className="px-3.5 py-2 bg-sky-700 hover:bg-sky-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            {exportingDoc ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
                            <span>Download DOC</span>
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
                                onClick={() => addRow('annualProjectsJson', { projectName: '', overallProgress: 0, target: '', lastWeekProgress: '-', thisWeekProgress: '', thisWeekActivity: '', status: 'On Progress' })}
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
                                        <th className="p-2.5 min-w-[320px]">Progress Pekan Ini (Langkah/Sublangkah : Catatan &amp; %)</th>
                                        <th className="p-2.5 w-32">Status</th>
                                        <th className="p-2.5 w-10"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(report.annualProjectsJson || []).map((row, idx) => (
                                        <tr key={idx}>
                                            <td className="p-2 text-center font-bold text-slate-400">{idx + 1}</td>
                                            <td className="p-2 min-w-[200px]">
                                                <input
                                                    value={row.projectName || ''}
                                                    onChange={(e) => updateRow('annualProjectsJson', idx, 'projectName', e.target.value)}
                                                    className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold"
                                                />
                                                <div className="mt-1.5 flex items-center gap-1.5">
                                                    <span className="text-[10px] font-bold text-blue-700 whitespace-nowrap">Progress Menyeluruh:</span>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        max={100}
                                                        value={row.overallProgress ?? resolveOverallProgress(row) ?? ''}
                                                        onChange={(e) => {
                                                            const raw = e.target.value;
                                                            const next = raw === '' ? '' : Math.min(100, Math.max(0, parseInt(raw, 10) || 0));
                                                            updateRow('annualProjectsJson', idx, 'overallProgress', next);
                                                        }}
                                                        placeholder="0"
                                                        className="w-14 px-1.5 py-0.5 bg-blue-50/70 border border-blue-200 rounded text-[11px] font-black text-blue-800 text-center"
                                                    />
                                                    <span className="text-[10px] font-bold text-blue-700">%</span>
                                                </div>
                                            </td>
                                            <td className="p-2"><textarea rows={3} value={row.target || ''} onChange={(e) => updateRow('annualProjectsJson', idx, 'target', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2"><textarea rows={3} value={row.lastWeekProgress || ''} onChange={(e) => updateRow('annualProjectsJson', idx, 'lastWeekProgress', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                            <td className="p-2">
                                                <textarea
                                                    rows={4}
                                                    value={row.thisWeekActivity ?? ''}
                                                    placeholder="Langkah/Sublangkah : Catatan (XX%)"
                                                    onChange={(e) => updateRow('annualProjectsJson', idx, 'thisWeekActivity', e.target.value)}
                                                    className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg leading-relaxed"
                                                />
                                            </td>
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
                                onClick={() => addRow('routineActivitiesJson', { jobName: '', description: '', by: '', status: 'On Progress' })}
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
                                        <th className="p-2.5 w-40">Pelapor</th>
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
                                            <td className="p-2"><input value={row.by || ''} onChange={(e) => updateRow('routineActivitiesJson', idx, 'by', e.target.value)} placeholder="Nama pelapor..." className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-medium" /></td>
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
                                onClick={() => addRow('incidentalActivitiesJson', { jobName: '', description: '', by: '', status: 'On Progress' })}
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
                                        <th className="p-2.5 min-w-[190px]">Kategori Insidentil</th>
                                        <th className="p-2.5">Uraian</th>
                                        <th className="p-2.5 w-40">Pelapor</th>
                                        <th className="p-2.5 w-40">Status</th>
                                        <th className="p-2.5 w-10"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(report.incidentalActivitiesJson || []).map((row, idx) => {
                                        const isPreset = INCIDENTAL_CATEGORY_OPTIONS.includes(row.jobName);
                                        const selectValue = (row.isCustomCategory || (row.jobName && !isPreset))
                                            ? '__OTHER__'
                                            : (row.jobName || '');
                                        return (
                                            <tr key={idx}>
                                                <td className="p-2 text-center font-bold text-slate-400">{idx + 1}</td>
                                                <td className="p-2 align-top">
                                                    <div className="space-y-1.5">
                                                        <select
                                                            value={selectValue}
                                                            onChange={(e) => handleIncidentalCategorySelect(idx, e.target.value)}
                                                            className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold text-slate-700"
                                                        >
                                                            <option value="">-- Pilih Kategori --</option>
                                                            {INCIDENTAL_CATEGORY_OPTIONS.map((opt) => (
                                                                <option key={opt} value={opt}>{opt}</option>
                                                            ))}
                                                            <option value="__OTHER__">Lainnya (tulis manual)...</option>
                                                        </select>
                                                        {selectValue === '__OTHER__' && (
                                                            <input
                                                                type="text"
                                                                value={row.jobName || ''}
                                                                onChange={(e) => updateRow('incidentalActivitiesJson', idx, 'jobName', e.target.value)}
                                                                placeholder="Tulis kategori insidentil lainnya..."
                                                                className="w-full px-2 py-1.5 bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400"
                                                            />
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="p-2 align-top"><textarea rows={2} value={row.description || ''} onChange={(e) => updateRow('incidentalActivitiesJson', idx, 'description', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg" /></td>
                                                <td className="p-2 align-top"><input value={row.by || ''} onChange={(e) => updateRow('incidentalActivitiesJson', idx, 'by', e.target.value)} placeholder="Nama pelapor..." className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-medium" /></td>
                                                <td className="p-2 align-top"><input value={row.status || ''} onChange={(e) => updateRow('incidentalActivitiesJson', idx, 'status', e.target.value)} className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold" /></td>
                                                <td className="p-2 text-center align-top">
                                                    <button type="button" onClick={() => removeRow('incidentalActivitiesJson', idx)} className="text-rose-500 hover:bg-rose-50 p-1 rounded cursor-pointer"><Trash2 size={14} /></button>
                                                </td>
                                            </tr>
                                        );
                                    })}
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
                                        <th className="p-2.5">Kegiatan yang Akan Dilakukan</th>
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
                                Diambil otomatis dari foto bukti Proyek Tahunan, Pekerjaan Rutin &amp; Insidentil staf (otomatis tercetak di PDF).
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
