import dayjs from 'dayjs';
import 'dayjs/locale/id';
import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

dayjs.locale('id');

const STATUS_LABELS = {
    DRAFT: 'Draft',
    BELUM_MULAI: 'Belum Mulai',
    ON_PROGRESS: 'On Progress',
    SELESAI: 'Selesai',
    DITUNDA: 'Ditunda'
};

function sanitizeFilename(raw, fallback = 'Proyek_Tahunan') {
    const cleaned = String(raw || '')
        .trim()
        .replace(/[/\\?%*:|"<>]/g, '_')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
    return cleaned ? cleaned.slice(0, 60) : fallback;
}

function formatDateId(val) {
    if (!val) return '-';
    const d = dayjs(val);
    return d.isValid() ? d.locale('id').format('DD MMM YYYY') : '-';
}

function formatDateYmd(val) {
    if (!val) return '';
    const d = dayjs(val);
    return d.isValid() ? d.format('YYYY-MM-DD') : '';
}

function resolveProjectEffectiveStatus(proj) {
    if (!proj) return 'ON_PROGRESS';
    if (proj.status === 'DRAFT') return 'DRAFT';
    if (proj.status === 'SELESAI' || (proj.accumulatedProgress || 0) >= 100) return 'SELESAI';
    return proj.status || 'ON_PROGRESS';
}

function getStatusLabel(code) {
    return STATUS_LABELS[code] || code || '-';
}

function getProjectPics(proj) {
    const names = [];
    (proj?.steps || []).forEach((s) => {
        const subs = Array.isArray(s.subSteps) ? s.subSteps : [];
        if (subs.length > 0) {
            subs.forEach((sb) => {
                if (sb.picName) names.push(sb.picName);
            });
        } else if (s.picName) {
            names.push(s.picName);
        }
    });
    return [...new Set(names)];
}

function resolveItemLatestNote(item, onlyDirectStepLogs = false) {
    if (item?.lastActivityNote) return item.lastActivityNote;
    const logs = Array.isArray(item?.logs) ? item.logs : [];
    const matched = logs.find((lg) => lg?.activityNote && (!onlyDirectStepLogs || !lg.subStepId));
    return matched?.activityNote || '';
}

function getLatestProjectNote(proj) {
    const notes = [];
    (proj?.steps || []).forEach((s) => {
        const subs = Array.isArray(s.subSteps) ? s.subSteps : [];
        if (subs.length > 0) {
            subs.forEach((sb) => {
                const subNote = resolveItemLatestNote(sb, false);
                if (subNote) notes.push(`${sb.title}: ${subNote}`);
            });
        } else {
            const stepNote = resolveItemLatestNote(s, true);
            if (stepNote) notes.push(`${s.title}: ${stepNote}`);
        }
    });
    return notes.length > 0 ? notes.slice(0, 3).join('\n') : '-';
}

function buildProjectHierarchyRows(proj, projectIndex = 0) {
    const rows = [];
    const steps = Array.isArray(proj?.steps) ? proj.steps : [];
    const prefix = projectIndex > 0 ? `${projectIndex}.` : '';

    if (steps.length === 0) {
        rows.push({
            level: 'PROJECT_ONLY',
            no: projectIndex > 0 ? `${projectIndex}` : '-',
            projectName: proj?.name || '-',
            typeLabel: 'Proyek (Belum ada langkah)',
            title: '-',
            pdfTitle: '-',
            weightPercent: null,
            progressPercent: proj?.accumulatedProgress || 0,
            statusLabel: getStatusLabel(resolveProjectEffectiveStatus(proj)),
            picName: '-',
            startDate: null,
            finishDate: proj?.targetFinishDate || null,
            note: '-'
        });
        return rows;
    }

    steps.forEach((step, sIdx) => {
        const subSteps = Array.isArray(step.subSteps) ? step.subSteps : [];
        const hasSubs = subSteps.length > 0;
        const stepNo = `${prefix}${sIdx + 1}`;
        const stepPics = hasSubs
            ? [...new Set(subSteps.map((sb) => sb.picName).filter(Boolean))].join(', ') || '-'
            : (step.picName || 'Belum ditentukan');
        const stepNote = resolveItemLatestNote(step, true);

        rows.push({
            level: hasSubs ? 'STEP_PARENT' : 'STEP',
            no: stepNo,
            projectName: proj?.name || '-',
            typeLabel: hasSubs ? 'Langkah (Induk)' : 'Langkah',
            title: step.title || '-',
            pdfTitle: step.title || '-',
            weightPercent: Number(step.weightPercent || 0),
            progressPercent: Number(step.progressPercent || 0),
            statusLabel: getStatusLabel(step.status),
            picName: stepPics,
            startDate: step.estimatedStartDate || null,
            finishDate: step.estimatedFinishDate || null,
            note: hasSubs
                ? (stepNote || `Akumulasi dari ${subSteps.length} sub-langkah`)
                : (stepNote || '-')
        });

        subSteps.forEach((sub, subIdx) => {
            rows.push({
                level: 'SUB_STEP',
                no: `${stepNo}.${subIdx + 1}`,
                projectName: proj?.name || '-',
                typeLabel: 'Sub-Langkah',
                title: `  -> ${sub.title || '-'}`,
                pdfTitle: `  - ${sub.title || '-'}`,
                weightPercent: Number(sub.weightPercent || 0),
                progressPercent: Number(sub.progressPercent || 0),
                statusLabel: getStatusLabel(sub.status),
                picName: sub.picName || 'Belum ditentukan',
                startDate: sub.estimatedStartDate || null,
                finishDate: sub.estimatedFinishDate || null,
                note: resolveItemLatestNote(sub, false) || '-'
            });
        });
    });

    return rows;
}

function triggerBlobDownload(blob, filename) {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.parentNode.removeChild(link);
    window.URL.revokeObjectURL(url);
}

function getStatusFillArgb(statusLabel) {
    if (statusLabel === 'Selesai') return 'FFD1FAE5';
    if (statusLabel === 'On Progress') return 'FFDBEAFE';
    if (statusLabel === 'Ditunda') return 'FFFEF3C7';
    return 'FFF1F5F9';
}

function applyThinBorders(row, colorArgb = 'FFCBD5E1') {
    row.eachCell((cell) => {
        cell.border = {
            top: { style: 'thin', color: { argb: colorArgb } },
            bottom: { style: 'thin', color: { argb: colorArgb } },
            left: { style: 'thin', color: { argb: colorArgb } },
            right: { style: 'thin', color: { argb: colorArgb } }
        };
    });
}

export async function exportProjectsToExcel({ projects = [], singleProject = null }) {
    const list = singleProject ? [singleProject] : (Array.isArray(projects) ? projects : []);
    if (list.length === 0) {
        throw new Error('Tidak ada data proyek untuk diekspor.');
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'SIMAS - Bidang Sarana Yayasan Dar el-Iman';
    workbook.created = new Date();

    // Sheet 1: Ringkasan Proyek
    const summarySheet = workbook.addWorksheet('Ringkasan_Proyek', {
        views: [{ state: 'frozen', ySplit: 4 }]
    });

    summarySheet.columns = [
        { key: 'no', width: 6 },
        { key: 'name', width: 34 },
        { key: 'target', width: 42 },
        { key: 'status', width: 16 },
        { key: 'progress', width: 18 },
        { key: 'stepCount', width: 14 },
        { key: 'subCount', width: 15 },
        { key: 'pics', width: 32 },
        { key: 'targetFinish', width: 18 },
        { key: 'creator', width: 22 },
        { key: 'latestNote', width: 44 }
    ];

    summarySheet.mergeCells('A1:K1');
    summarySheet.getCell('A1').value = singleProject
        ? `REKAP PROYEK TAHUNAN: ${singleProject.name || '-'}`
        : 'REKAPITULASI PROYEK TAHUNAN BIDANG SARANA - YAYASAN DAR EL-IMAN';
    summarySheet.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF1E3A8A' } };
    summarySheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left' };
    summarySheet.getRow(1).height = 24;

    summarySheet.mergeCells('A2:K2');
    summarySheet.getCell('A2').value = `Diekspor pada: ${dayjs().locale('id').format('DD MMMM YYYY HH:mm')} WIB | Total Proyek: ${list.length}`;
    summarySheet.getCell('A2').font = { italic: true, size: 10, color: { argb: 'FF475569' } };
    summarySheet.getRow(2).height = 18;
    summarySheet.getRow(3).height = 8;

    const summaryHeaders = [
        'No',
        'Nama Proyek',
        'Target Proyek',
        'Status',
        'Akumulasi Progress',
        'Jml Langkah',
        'Jml Sub-Langkah',
        'PIC Terlibat',
        'Target Selesai',
        'Dibuat Oleh',
        'Catatan Progres Terakhir'
    ];
    const headerRow1 = summarySheet.getRow(4);
    headerRow1.values = summaryHeaders;
    headerRow1.height = 30;
    headerRow1.eachCell((cell) => {
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });
    applyThinBorders(headerRow1, 'FF1E3A8A');

    list.forEach((proj, idx) => {
        const steps = Array.isArray(proj.steps) ? proj.steps : [];
        const subCount = steps.reduce((acc, s) => acc + (Array.isArray(s.subSteps) ? s.subSteps.length : 0), 0);
        const pics = getProjectPics(proj);
        const statusLabel = getStatusLabel(resolveProjectEffectiveStatus(proj));
        const row = summarySheet.addRow({
            no: idx + 1,
            name: proj.name || '-',
            target: proj.target || '-',
            status: statusLabel,
            progress: Number(proj.accumulatedProgress || 0),
            stepCount: steps.length,
            subCount,
            pics: pics.length > 0 ? pics.join(', ') : '-',
            targetFinish: formatDateYmd(proj.targetFinishDate) || '-',
            creator: proj.createdByName || '-',
            latestNote: getLatestProjectNote(proj)
        });
        row.eachCell((cell) => {
            cell.font = { size: 10, color: { argb: 'FF0F172A' } };
            cell.alignment = { vertical: 'top', wrapText: true };
        });
        row.getCell('no').alignment = { vertical: 'top', horizontal: 'center' };
        row.getCell('stepCount').alignment = { vertical: 'top', horizontal: 'center' };
        row.getCell('subCount').alignment = { vertical: 'top', horizontal: 'center' };
        row.getCell('targetFinish').alignment = { vertical: 'top', horizontal: 'center' };
        row.getCell('progress').numFmt = '0"%"';
        row.getCell('progress').alignment = { vertical: 'top', horizontal: 'center' };
        row.getCell('progress').font = { bold: true, size: 10, color: { argb: 'FF1D4ED8' } };
        row.getCell('status').alignment = { vertical: 'top', horizontal: 'center' };
        row.getCell('status').font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
        row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: getStatusFillArgb(statusLabel) } };
        applyThinBorders(row);
    });

    // Sheet 2: Rincian Langkah & Sub-Langkah
    const detailSheet = workbook.addWorksheet('Rincian_Langkah_SubLangkah', {
        views: [{ state: 'frozen', ySplit: 4 }]
    });

    detailSheet.columns = [
        { key: 'no', width: 9 },
        { key: 'projectName', width: 30 },
        { key: 'typeLabel', width: 18 },
        { key: 'title', width: 38 },
        { key: 'weightPercent', width: 13 },
        { key: 'progressPercent', width: 14 },
        { key: 'statusLabel', width: 15 },
        { key: 'picName', width: 26 },
        { key: 'startDate', width: 16 },
        { key: 'finishDate', width: 16 },
        { key: 'note', width: 44 }
    ];

    detailSheet.mergeCells('A1:K1');
    detailSheet.getCell('A1').value = singleProject
        ? `RINCIAN LANGKAH & SUB-LANGKAH: ${singleProject.name || '-'}`
        : 'RINCIAN LANGKAH, SUB-LANGKAH, PIC, & PROGRES PROYEK TAHUNAN';
    detailSheet.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF0F766E' } };
    detailSheet.getRow(1).height = 24;

    detailSheet.mergeCells('A2:K2');
    detailSheet.getCell('A2').value = `Diekspor pada: ${dayjs().locale('id').format('DD MMMM YYYY HH:mm')} WIB`;
    detailSheet.getCell('A2').font = { italic: true, size: 10, color: { argb: 'FF475569' } };
    detailSheet.getRow(2).height = 18;
    detailSheet.getRow(3).height = 8;

    const detailHeaders = [
        'No',
        'Nama Proyek',
        'Tingkat',
        'Judul Langkah / Sub-Langkah',
        'Bobot (%)',
        'Progress (%)',
        'Status',
        'PIC / Penanggung Jawab',
        'Estimasi Mulai',
        'Perkiraan Selesai',
        'Catatan Progres Terakhir'
    ];
    const headerRow2 = detailSheet.getRow(4);
    headerRow2.values = detailHeaders;
    headerRow2.height = 30;
    headerRow2.eachCell((cell) => {
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });
    applyThinBorders(headerRow2, 'FF115E59');

    list.forEach((proj, pIdx) => {
        const detailRows = buildProjectHierarchyRows(proj, singleProject ? 0 : pIdx + 1);
        detailRows.forEach((item) => {
            const row = detailSheet.addRow({
                no: item.no,
                projectName: item.projectName,
                typeLabel: item.typeLabel,
                title: item.title,
                weightPercent: item.weightPercent === null ? '-' : item.weightPercent,
                progressPercent: item.progressPercent,
                statusLabel: item.statusLabel,
                picName: item.picName,
                startDate: formatDateYmd(item.startDate) || '-',
                finishDate: formatDateYmd(item.finishDate) || '-',
                note: item.note
            });
            const isParent = item.level === 'STEP_PARENT';
            row.eachCell((cell) => {
                cell.font = { bold: isParent, size: 10, color: { argb: 'FF0F172A' } };
                cell.alignment = { vertical: 'top', wrapText: true };
                if (isParent) {
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2FF' } };
                }
            });
            row.getCell('no').alignment = { vertical: 'top', horizontal: 'center' };
            row.getCell('typeLabel').alignment = { vertical: 'top', horizontal: 'center' };
            if (typeof item.weightPercent === 'number') {
                row.getCell('weightPercent').numFmt = '0"%"';
            }
            row.getCell('weightPercent').alignment = { vertical: 'top', horizontal: 'center' };
            row.getCell('progressPercent').numFmt = '0"%"';
            row.getCell('progressPercent').alignment = { vertical: 'top', horizontal: 'center' };
            row.getCell('startDate').alignment = { vertical: 'top', horizontal: 'center' };
            row.getCell('finishDate').alignment = { vertical: 'top', horizontal: 'center' };
            row.getCell('statusLabel').alignment = { vertical: 'top', horizontal: 'center' };
            row.getCell('statusLabel').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: getStatusFillArgb(item.statusLabel) } };
            applyThinBorders(row);
        });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const dateTag = dayjs().format('YYYY-MM-DD');
    const filename = singleProject
        ? `Proyek_${sanitizeFilename(singleProject.name)}_${dateTag}.xlsx`
        : `Rekap_Proyek_Tahunan_${dateTag}.xlsx`;
    triggerBlobDownload(blob, filename);
}

async function loadPublicLogoDataUrl(publicPath) {
    try {
        const resp = await fetch(publicPath);
        if (!resp.ok) return null;
        const blob = await resp.blob();
        return await new Promise((resolve) => {
            const img = new Image();
            const objUrl = URL.createObjectURL(blob);
            img.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = img.naturalWidth || 400;
                    canvas.height = img.naturalHeight || 400;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0);
                    resolve({
                        dataUrl: canvas.toDataURL('image/jpeg', 0.85),
                        width: canvas.width,
                        height: canvas.height
                    });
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
}

export async function exportProjectsToPdf({ projects = [], singleProject = null }) {
    const list = singleProject ? [singleProject] : (Array.isArray(projects) ? projects : []);
    if (list.length === 0) {
        throw new Error('Tidak ada data proyek untuk diekspor.');
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginLeft = 14;
    const marginRight = 14;

    // Kop Surat Bidang Sarana
    const [yayasanLogo, sarprasLogo] = await Promise.all([
        loadPublicLogoDataUrl('/logo_yayasan.jpg'),
        loadPublicLogoDataUrl('/Sarpras.jpeg')
    ]);

    const maxLogoW = 24;
    const maxLogoH = 20;
    if (yayasanLogo?.dataUrl) {
        const r1 = Math.min(maxLogoW / yayasanLogo.width, maxLogoH / yayasanLogo.height);
        const w1 = yayasanLogo.width * r1;
        const h1 = yayasanLogo.height * r1;
        doc.addImage(yayasanLogo.dataUrl, 'JPEG', marginLeft, 9 + (maxLogoH - h1) / 2, w1, h1);
    }
    if (sarprasLogo?.dataUrl) {
        const r2 = Math.min(maxLogoW / sarprasLogo.width, maxLogoH / sarprasLogo.height);
        const w2 = sarprasLogo.width * r2;
        const h2 = sarprasLogo.height * r2;
        doc.addImage(sarprasLogo.dataUrl, 'JPEG', pageWidth - marginRight - w2, 9 + (maxLogoH - h2) / 2, w2, h2);
    }

    const centerX = pageWidth / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(0, 153, 68);
    doc.text('YAYASAN DAR EL-IMAN', centerX, 12.5, { align: 'center' });

    doc.setFontSize(11.5);
    doc.setTextColor(230, 108, 0);
    doc.text('BIDANG SARANA', centerX, 17.5, { align: 'center' });

    doc.setFont('times', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(30, 41, 59);
    doc.text('"Merawat dengan Ikhlas, Melayani dengan Sunnah."', centerX, 21.8, { align: 'center' });
    doc.text('Komplek islamic center, Surau Gadang, Kec. Nanggalo, Kota Padang, Sumatera Barat 25173.', centerX, 25.6, { align: 'center' });

    doc.setFontSize(8.5);
    doc.text('WA : 0895-3202-42508  |  Email : dar.el.imansarpras@gmail.com', centerX, 29.6, { align: 'center' });

    doc.setDrawColor(230, 108, 0);
    doc.setLineWidth(0.9);
    doc.line(marginLeft, 32.5, pageWidth - marginRight, 32.5);

    // Judul Dokumen
    doc.setTextColor(15, 23, 42);
    doc.setFont('times', 'bold');
    doc.setFontSize(11.5);
    doc.text(
        singleProject
            ? 'LAPORAN DETAIL PROYEK TAHUNAN BIDANG SARANA'
            : 'LAPORAN REKAPITULASI & DETAIL PROYEK TAHUNAN BIDANG SARANA',
        centerX,
        39,
        { align: 'center' }
    );
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(`Dicetak pada: ${dayjs().locale('id').format('DD MMMM YYYY HH:mm')} WIB`, centerX, 43.5, { align: 'center' });

    let currentY = 48;

    const ensureSpace = (needed = 28) => {
        if (currentY + needed > pageHeight - 16) {
            doc.addPage();
            currentY = 16;
        }
    };

    if (!singleProject) {
        // Strip Ringkasan Metrik Multi-Proyek
        const total = list.length;
        const selesai = list.filter((p) => resolveProjectEffectiveStatus(p) === 'SELESAI').length;
        const draft = list.filter((p) => resolveProjectEffectiveStatus(p) === 'DRAFT').length;
        const aktif = total - selesai - draft;
        const avgProgress = Math.round(
            list.reduce((acc, p) => acc + Number(p.accumulatedProgress || 0), 0) / total
        );

        doc.setFillColor(241, 245, 249);
        doc.roundedRect(marginLeft, currentY, pageWidth - marginLeft - marginRight, 9, 1.5, 1.5, 'F');
        doc.setFont('times', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(30, 41, 59);
        doc.text(`Total Proyek: ${total}`, marginLeft + 5, currentY + 5.8);
        doc.text(`Selesai: ${selesai}`, marginLeft + 58, currentY + 5.8);
        doc.text(`Berjalan / Ditunda: ${aktif}`, marginLeft + 105, currentY + 5.8);
        doc.text(`Draft: ${draft}`, marginLeft + 168, currentY + 5.8);
        doc.text(`Rata-rata Progres: ${avgProgress}%`, marginLeft + 215, currentY + 5.8);
        currentY += 14;

        // Tabel A: Ringkasan Semua Proyek
        doc.setFont('times', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text('A. RINGKASAN PROYEK TAHUNAN', marginLeft, currentY);

        autoTable(doc, {
            startY: currentY + 2,
            head: [['No', 'Nama Proyek', 'Target Proyek', 'Target Selesai', 'PIC Terlibat', 'Status', 'Progress']],
            body: list.map((p, idx) => {
                const pics = getProjectPics(p);
                return [
                    `${idx + 1}.`,
                    p.name || '-',
                    p.target || '-',
                    formatDateId(p.targetFinishDate),
                    pics.length > 0 ? pics.join(', ') : '-',
                    getStatusLabel(resolveProjectEffectiveStatus(p)),
                    `${Number(p.accumulatedProgress || 0)}%`
                ];
            }),
            theme: 'grid',
            styles: {
                font: 'times',
                fontSize: 8.5,
                textColor: [15, 23, 42],
                lineColor: [148, 163, 184],
                lineWidth: 0.2,
                cellPadding: 2,
                valign: 'top'
            },
            headStyles: {
                font: 'times',
                fillColor: [30, 64, 175],
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                halign: 'center'
            },
            columnStyles: {
                0: { cellWidth: 10, halign: 'center' },
                1: { cellWidth: 52, fontStyle: 'bold' },
                2: { cellWidth: 72 },
                3: { cellWidth: 26, halign: 'center' },
                4: { cellWidth: 56 },
                5: { cellWidth: 26, halign: 'center' },
                6: { cellWidth: 20, halign: 'center', fontStyle: 'bold' }
            },
            margin: { left: marginLeft, right: marginRight, bottom: 16 }
        });
        currentY = doc.lastAutoTable.finalY + 9;
    }

    // Rincian Langkah & Sub-Langkah per Proyek
    if (!singleProject) {
        ensureSpace(24);
        doc.setFont('times', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text('B. RINCIAN LANGKAH, SUB-LANGKAH, PIC, & CATATAN PROGRES', marginLeft, currentY);
        currentY += 6;
    }

    list.forEach((proj, pIdx) => {
        ensureSpace(34);
        const effStatus = getStatusLabel(resolveProjectEffectiveStatus(proj));
        const pics = getProjectPics(proj);
        const headerBoxH = 16;

        doc.setFillColor(239, 246, 255);
        doc.setDrawColor(147, 197, 253);
        doc.roundedRect(marginLeft, currentY, pageWidth - marginLeft - marginRight, headerBoxH, 1.5, 1.5, 'FD');

        doc.setFont('times', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(30, 58, 138);
        const projHeading = singleProject
            ? `${proj.name || '-'}`
            : `${pIdx + 1}. ${proj.name || '-'}`;
        doc.text(projHeading, marginLeft + 4, currentY + 5.5);

        doc.setFontSize(9);
        doc.setTextColor(15, 23, 42);
        doc.text(
            `Status: ${effStatus}  |  Akumulasi Progress: ${Number(proj.accumulatedProgress || 0)}%`,
            pageWidth - marginRight - 4,
            currentY + 5.5,
            { align: 'right' }
        );

        doc.setFont('times', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(51, 65, 85);
        const targetText = doc.splitTextToSize(`Target: ${proj.target || '-'}`, 145)[0] || 'Target: -';
        doc.text(targetText, marginLeft + 4, currentY + 10.5);
        doc.text(
            `Target Selesai: ${formatDateId(proj.targetFinishDate)}  |  Dibuat Oleh: ${proj.createdByName || '-'}`,
            pageWidth - marginRight - 4,
            currentY + 10.5,
            { align: 'right' }
        );
        doc.text(
            `PIC Terlibat: ${pics.length > 0 ? pics.join(', ') : '-'}`,
            marginLeft + 4,
            currentY + 14.3
        );

        currentY += headerBoxH + 2;

        const detailRows = buildProjectHierarchyRows(proj, 0);
        autoTable(doc, {
            startY: currentY,
            head: [[
                'No',
                'Langkah / Sub-Langkah',
                'Bobot',
                'PIC / PJ',
                'Est. Mulai',
                'Target Selesai',
                'Progress',
                'Status',
                'Catatan Progres Terakhir'
            ]],
            body: detailRows.map((item) => [
                item.no,
                item.pdfTitle,
                item.weightPercent === null ? '-' : `${item.weightPercent}%`,
                item.picName,
                formatDateId(item.startDate),
                formatDateId(item.finishDate),
                `${item.progressPercent}%`,
                item.statusLabel,
                item.note
            ]),
            theme: 'grid',
            styles: {
                font: 'times',
                fontSize: 8.2,
                textColor: [15, 23, 42],
                lineColor: [148, 163, 184],
                lineWidth: 0.2,
                cellPadding: 1.8,
                valign: 'top',
                overflow: 'linebreak'
            },
            headStyles: {
                font: 'times',
                fillColor: [15, 118, 110],
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                halign: 'center'
            },
            columnStyles: {
                0: { cellWidth: 11, halign: 'center' },
                1: { cellWidth: 56 },
                2: { cellWidth: 14, halign: 'center' },
                3: { cellWidth: 36 },
                4: { cellWidth: 23, halign: 'center' },
                5: { cellWidth: 23, halign: 'center' },
                6: { cellWidth: 17, halign: 'center', fontStyle: 'bold' },
                7: { cellWidth: 22, halign: 'center' },
                8: { cellWidth: 64 }
            },
            didParseCell: (hookData) => {
                if (hookData.section === 'body') {
                    const rowMeta = detailRows[hookData.row.index];
                    if (rowMeta?.level === 'STEP_PARENT') {
                        hookData.cell.styles.fillColor = [238, 242, 255];
                        hookData.cell.styles.fontStyle = 'bold';
                    }
                }
            },
            margin: { left: marginLeft, right: marginRight, bottom: 16 }
        });

        currentY = doc.lastAutoTable.finalY + 8;
    });

    // Footer nomor halaman di semua halaman
    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i += 1) {
        doc.setPage(i);
        doc.setFont('times', 'italic');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text('Bidang Sarana - Yayasan Dar el-Iman', marginLeft, pageHeight - 7);
        doc.text(`Halaman ${i} dari ${totalPages}`, pageWidth - marginRight, pageHeight - 7, { align: 'right' });
    }

    const dateTag = dayjs().format('YYYY-MM-DD');
    const filename = singleProject
        ? `Proyek_${sanitizeFilename(singleProject.name)}_${dateTag}.pdf`
        : `Rekap_Proyek_Tahunan_${dateTag}.pdf`;
    doc.save(filename);
}
