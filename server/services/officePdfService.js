const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const axios = require('axios');

const BASE_URL = process.env.BASE_URL || 'https://sarpras.dareliman.or.id';

/**
 * Generate QR code verification data URL for a document.
 */
async function generateVerificationQR(uuid) {
    const verifyUrl = `${BASE_URL}/verify/${uuid}`;
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
        errorCorrectionLevel: 'H',
        width: 300,
        margin: 2,
        color: { dark: '#000000', light: '#ffffff' },
    });
    return qrDataUrl;
}

/**
 * Draw the official Yayasan Dar el-Iman letterhead
 */
async function embedKopSuratImages(pdfDoc) {
    let logoImage = null;
    let sarprasImage = null;
    try {
        const logoPath = path.join(__dirname, '../assets/logo_yayasan.jpg');
        if (fs.existsSync(logoPath)) {
            const logoBytes = fs.readFileSync(logoPath);
            logoImage = await pdfDoc.embedJpg(logoBytes);
        }
        const sarprasPath = path.join(__dirname, '../assets/sarpras.jpeg');
        if (fs.existsSync(sarprasPath)) {
            const sarprasBytes = fs.readFileSync(sarprasPath);
            sarprasImage = await pdfDoc.embedJpg(sarprasBytes);
        }
    } catch (e) {
        console.error('Failed to embed kop surat logos:', e);
    }
    return { logoImage, sarprasImage };
}

function drawKopSuratSync(page, fontBold, fontRegular, images) {
    const { width, height } = page.getSize();
    let y = height - 40;
    const centerX = width / 2;

    if (images && images.logoImage) {
        page.drawImage(images.logoImage, {
            x: 45, y: height - 120, width: 100, height: 85,
        });
    }

    if (images && images.sarprasImage) {
        page.drawImage(images.sarprasImage, {
            x: width - 125, y: height - 115, width: 75, height: 75,
        });
    }

    const green = rgb(0.37, 0.77, 0.64);
    const orange = rgb(0.95, 0.65, 0.48);
    const gray = rgb(0.4, 0.4, 0.4);

    const t1 = 'YAYASAN DAR EL-IMAN';
    const w1 = fontBold.widthOfTextAtSize(t1, 16);
    page.drawText(t1, { x: centerX - (w1 / 2), y, size: 16, font: fontBold, color: green });
    y -= 16;

    const t2 = 'BIDANG SARANA';
    const w2 = fontBold.widthOfTextAtSize(t2, 18);
    page.drawText(t2, { x: centerX - (w2 / 2), y, size: 18, font: fontBold, color: orange });
    y -= 16;

    const t3 = '"Merawat dengan Ikhlas, Melayani dengan Sunnah."';
    const w3 = fontRegular.widthOfTextAtSize(t3, 11);
    page.drawText(t3, { x: centerX - (w3 / 2), y, size: 11, font: fontRegular, color: gray });
    y -= 14;

    const t4 = 'Komplek Islamic Center, Surau Gadang, Kec. Nanggalo, Kota Padang,';
    const w4 = fontRegular.widthOfTextAtSize(t4, 10);
    page.drawText(t4, { x: centerX - (w4 / 2), y, size: 10, font: fontRegular, color: gray });
    y -= 12;

    const t5 = 'Sumatera Barat 25173.';
    const w5 = fontRegular.widthOfTextAtSize(t5, 10);
    page.drawText(t5, { x: centerX - (w5 / 2), y, size: 10, font: fontRegular, color: gray });
    y -= 12;

    const t6 = 'WA : 0895-3202-42508                 Email : dar.el.imansarpras@gmail.com';
    const w6 = fontRegular.widthOfTextAtSize(t6, 10);
    page.drawText(t6, { x: centerX - (w6 / 2), y, size: 10, font: fontRegular, color: gray });
    y -= 10;

    const lineOrange = rgb(0.96, 0.69, 0.51);
    y -= 1;
    page.drawLine({
        start: { x: 40, y },
        end: { x: width - 40, y },
        thickness: 1,
        color: lineOrange,
    });
    return y - 15;
}

/**
 * Helper to draw recipient block (Single or Multiple)
 */
function drawRecipientBlock(page, doc, recipientsData, x, y, fontRegular, fontBold, margin, width) {
    if (recipientsData && recipientsData.isMultiple && recipientsData.list && recipientsData.list.length > 0) {
        if (recipientsData.mode === 'MASSAL') {
            // For massal, this is called per page with a specific recipient index (passed via doc or context)
            // But for now, we'll handle the loop in the main generator.
            // This function will draw just ONE recipient if provided.
            const r = doc._currentRecipient || recipientsData.list[0];
            page.drawText(`Yth. ${r.name || '....................'}`, { x, y, size: 11, font: fontBold });
            y -= 14;
            if (r.title) {
                page.drawText(r.title, { x, y, size: 11, font: fontRegular });
                y -= 14;
            }
            page.drawText('di', { x, y, size: 11, font: fontRegular });
            y -= 14;
            page.drawText(r.address || 'Tempat', { x, y, size: 11, font: fontBold });
            return y - 25;
        } else {
            // LIST Mode: Draw all recipients as a list
            page.drawText('Kepada Yth.', { x, y, size: 11, font: fontBold });
            y -= 16;
            recipientsData.list.forEach((r, idx) => {
                const text = `${idx + 1}. ${r.name}${r.title ? ' - ' + r.title : ''}`;
                const lines = wrapText(text, width - margin * 2, fontRegular, 11);
                lines.forEach(line => {
                    page.drawText(line, { x: x + 10, y, size: 11, font: fontRegular });
                    y -= 14;
                });
            });
            page.drawText('di', { x: x + 10, y, size: 11, font: fontRegular });
            y -= 14;
            page.drawText('Tempat', { x: x + 10, y, size: 11, font: fontBold });
            return y - 25;
        }
    } else {
        // Standard Single Recipient
        page.drawText(`Yth. ${doc.party2Name || '....................'}`, { x, y, size: 11, font: fontBold });
        y -= 14;
        if (doc.party2Title) {
            page.drawText(doc.party2Title, { x, y, size: 11, font: fontRegular });
            y -= 14;
        }
        page.drawText('di', { x, y, size: 11, font: fontRegular });
        y -= 14;
        page.drawText(doc.party2Address || 'Tempat', { x, y, size: 11, font: fontBold });
        return y - 25;
    }
}

async function drawKopSurat(page, fontBold, fontRegular) {
    const images = await embedKopSuratImages(page.doc);
    return drawKopSuratSync(page, fontBold, fontRegular, images);
}

/**
 * Helper to draw QR Code Digital Signature with Logo in middle
 */
async function drawDigitalSignature(page, doc, x, y, size = 70) {
    if (!doc.uuid || (doc.status !== 'SIGNED' && doc.status !== 'APPROVED')) return;

    try {
        const qrDataUrl = await generateVerificationQR(doc.uuid);
        const qrBase64 = qrDataUrl.replace(/^data:image\/png;base64,/, '');
        const qrBytes = Buffer.from(qrBase64, 'base64');
        const qrImage = await page.doc.embedPng(qrBytes);

        page.drawImage(qrImage, { x, y, width: size, height: size });

        // Embed Sarpras Logo in the middle
        const sarprasPath = path.join(__dirname, '../assets/sarpras.jpeg');
        if (fs.existsSync(sarprasPath)) {
            const sarprasBytes = fs.readFileSync(sarprasPath);
            const sarprasImage = await page.doc.embedJpg(sarprasBytes);

            const logoSize = size * 0.22;
            const logoOffset = (size - logoSize) / 2;

            // White background for logo
            page.drawRectangle({
                x: x + logoOffset - 1,
                y: y + logoOffset - 1,
                width: logoSize + 2,
                height: logoSize + 2,
                color: rgb(1, 1, 1),
            });

            page.drawImage(sarprasImage, {
                x: x + logoOffset,
                y: y + logoOffset,
                width: logoSize,
                height: logoSize,
            });
        }
    } catch (e) {
        console.error('Digital Signature Draw Error:', e);
    }
}

/**
 * Helper to initialize PDF with standard fonts and settings
 */
async function createBasePDF() {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595.28, 841.89]); // A4
    const { width, height } = page.getSize();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
    const fontItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
    const margin = 50;
    return { pdfDoc, page, fontRegular, fontBold, fontItalic, margin, width, height, rgb };
}

/**
 * Helper to sanitize text for WinAnsi encoding (standard PDF fonts)
 */
function sanitizeTextForWinAnsi(text) {
    if (text === null || text === undefined) return text;
    return String(text)
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/\u2013/g, '-')
        .replace(/\u2014/g, '--')
        .replace(/\u2026/g, '...')
        .replace(/[^\x00-\xFF]/g, '');
}

/**
 * Helper to format date to Indonesian locale string
 */
function formatDate(date) {
    const months = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
    const d = new Date(date);
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Helper to wrap text into multiple lines
 */
function wrapText(text, maxWidth, font, size) {
    if (!text) return [];
    
    // Clean text from character that cannot be encoded by WinAnsi (like \n)
    // We split by \n to handle paragraphs
    const paragraphs = text.split('\n');
    let allLines = [];
    
    paragraphs.forEach(paragraph => {
        const words = paragraph.split(/\s+/).filter(w => w.length > 0);
        if (words.length === 0) {
            allLines.push(""); // Empty line for empty paragraph
            return;
        }
        
        let currentLine = words[0];
        for (let i = 1; i < words.length; i++) {
            const word = words[i];
            const width = font.widthOfTextAtSize(currentLine + " " + word, size);
            if (width < maxWidth) {
                currentLine += " " + word;
            } else {
                allLines.push(currentLine);
                currentLine = word;
            }
        }
        allLines.push(currentLine);
    });
    
    return allLines;
}

/**
 * Helper to draw justified text within a specified width
 */
function drawJustifiedText(page, text, x, y, maxWidth, size, font) {
    const words = text.split(/\s+/);
    let lines = [];
    let currentLine = [];

    words.forEach(word => {
        const testLine = [...currentLine, word].join(' ');
        const testWidth = font.widthOfTextAtSize(testLine, size);
        if (testWidth > maxWidth && currentLine.length > 0) {
            lines.push(currentLine.join(' '));
            currentLine = [word];
        } else {
            currentLine.push(word);
        }
    });
    lines.push(currentLine.join(' '));

    let currentY = y;
    lines.forEach((line, i) => {
        const isLastLine = i === lines.length - 1;
        if (isLastLine || line.split(' ').length <= 1) {
            page.drawText(line, { x, y: currentY, size, font });
        } else {
            const lineWords = line.split(' ');
            const totalWordsWidth = lineWords.reduce((acc, w) => acc + font.widthOfTextAtSize(w, size), 0);
            const spaceWidth = (maxWidth - totalWordsWidth) / (lineWords.length - 1);
            
            let currentX = x;
            lineWords.forEach((word, j) => {
                page.drawText(word, { x: currentX, y: currentY, size, font });
                currentX += font.widthOfTextAtSize(word, size) + spaceWidth;
            });
        }
        currentY -= size * 1.5;
    });
    return currentY;
}

/**
 * Helper to draw structured or formatted body text with true hanging indent
 * Supports:
 * 1. JSON structure: { pembukaan, points: [{ text, subs: [] }], penutup }
 * 2. Raw text strings with automatically detected numbered lists (1., 2., a., b., •, -)
 */
function drawStructuredBodyText(pageOrCtx, contentObj, startY, width, margin, fontRegular, fontBold, checkPage, fontItalic = fontRegular) {
    const isCtx = typeof pageOrCtx === 'object' && pageOrCtx !== null && typeof pageOrCtx.y === 'number';
    const ctx = isCtx ? pageOrCtx : { page: pageOrCtx, y: startY };
    const contentWidth = width - margin * 2;
    const fontSize = 11;
    const lineSpacing = 15;

    // Helper for drawing justified blocks at an arbitrary x position and width
    const drawBlock = (text, blockX, maxW, font = fontRegular, isBold = false) => {
        if (!text) return;
        const plain = sanitizeTextForWinAnsi(text).trim();
        if (!plain) return;

        const words = plain.split(/\s+/).filter(w => w.length > 0);
        if (words.length === 0) return;

        let lines = [];
        let currentLine = [words[0]];
        for (let i = 1; i < words.length; i++) {
            const word = words[i];
            const testLine = [...currentLine, word].join(' ');
            const w = font.widthOfTextAtSize(testLine, fontSize);
            if (w < maxW) {
                currentLine.push(word);
            } else {
                lines.push(currentLine);
                currentLine = [word];
            }
        }
        lines.push(currentLine);

        lines.forEach((lineWords, i) => {
            const isLast = i === lines.length - 1;
            if (checkPage) checkPage(lineSpacing + 2);
            if (isLast || lineWords.length <= 1) {
                ctx.page.drawText(lineWords.join(' '), { x: blockX, y: ctx.y, size: fontSize, font });
            } else {
                const totalW = lineWords.reduce((acc, word) => acc + font.widthOfTextAtSize(word, fontSize), 0);
                const spaceW = (maxW - totalW) / (lineWords.length - 1);
                let curX = blockX;
                lineWords.forEach((word) => {
                    ctx.page.drawText(word, { x: curX, y: ctx.y, size: fontSize, font });
                    curX += font.widthOfTextAtSize(word, fontSize) + spaceW;
                });
            }
            ctx.y -= lineSpacing;
        });
    };

    // Helper to draw a biodata line (e.g. "Nama : Ravi Kurnia" or "Jabatan : Kepala Bidang Sarana")
    const drawBiodata = (label, value) => {
        if (checkPage) checkPage(lineSpacing + 2);
        const font = fontRegular;
        const labelX = margin + 20;
        const colonX = margin + 95;
        const valX = margin + 105;
        const valMaxW = contentWidth - 105;

        ctx.page.drawText(label, { x: labelX, y: ctx.y, size: fontSize, font });
        ctx.page.drawText(':', { x: colonX, y: ctx.y, size: fontSize, font: fontBold });

        // Draw value with hanging indent at valX
        drawBlock(value, valX, valMaxW, font);
    };

    // Unpack contentObj in case it's a string, wrapped in body, or JSON-stringified
    let target = contentObj;
    if (typeof target === 'string') {
        try {
            const p = JSON.parse(target);
            if (p && typeof p === 'object') target = p;
        } catch (e) {}
    }
    if (target && target.body) {
        if (typeof target.body === 'object' && target.body !== null) {
            target = { ...target, ...target.body };
        } else if (typeof target.body === 'string') {
            try {
                const pb = JSON.parse(target.body);
                if (pb && typeof pb === 'object') {
                    target = { ...target, ...pb };
                }
            } catch (e) {}
        }
    }

    // Function to render multiline paragraphs with smart biodata alignment
    const renderParagraphWithBiodata = (text) => {
        if (!text) return;
        const lines = sanitizeTextForWinAnsi(text).split('\n');
        lines.forEach(line => {
            const trimmed = line.trim();
            if (!trimmed) {
                ctx.y -= 6;
                return;
            }
            // Check for biodata: label : value (label between 2 and 22 chars, no http or sentences)
            const bioMatch = trimmed.match(/^([A-Za-z\s\/]{2,22})\s*:\s*(.+)$/);
            if (bioMatch && !trimmed.toLowerCase().startsWith('http') && !trimmed.toLowerCase().startsWith('catatan') && !trimmed.toLowerCase().startsWith('yth') && !trimmed.toLowerCase().startsWith('di ')) {
                drawBiodata(bioMatch[1].trim(), bioMatch[2].trim());
            } else {
                drawBlock(trimmed, margin, contentWidth, fontRegular);
                ctx.y -= 4;
            }
        });
    };

    // Case 1: Structured Object with points / pembukaan / penutup
    if (target && (target.points || target.pembukaan || target.penutup)) {
        if (target.pembukaan) {
            renderParagraphWithBiodata(target.pembukaan);
            ctx.y -= 4;
        }

        const points = Array.isArray(target.points) ? target.points : [];
        points.forEach((p, idx) => {
            const pt = typeof p === 'string' ? { text: p, subs: [] } : p;
            if (!pt || (!pt.text && (!pt.subs || pt.subs.length === 0))) return;

            if (checkPage) checkPage(lineSpacing + 4);
            const numLabel = `${idx + 1}.`;
            ctx.page.drawText(numLabel, { x: margin + 12, y: ctx.y, size: fontSize, font: fontBold });

            const pointX = margin + 32;
            const pointW = contentWidth - 32;
            drawBlock(pt.text || '', pointX, pointW, fontRegular);

            const subs = (pt.subs || []).filter(s => s && String(s).trim());
            if (subs.length > 0) {
                subs.forEach((sub, sIdx) => {
                    if (checkPage) checkPage(lineSpacing + 2);
                    const subLabel = `${String.fromCharCode(97 + sIdx)}.`;
                    ctx.page.drawText(subLabel, { x: margin + 32, y: ctx.y, size: fontSize, font: fontRegular });

                    const subX = margin + 48;
                    const subW = contentWidth - 48;
                    drawBlock(String(sub), subX, subW, fontRegular);
                });
            }
            ctx.y -= 4;
        });

        if (target.penutup) {
            ctx.y -= 4;
            renderParagraphWithBiodata(target.penutup);
        }
        return ctx.y;
    }

    // Case 2: Plain text string or content.text / content.body
    let rawText = '';
    if (typeof target === 'string') rawText = target;
    else if (target && (target.text || target.body)) rawText = target.text || target.body;

    if (!rawText) return ctx.y;

    const plain = rawText
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .trim();

    const lines = plain.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.trim() === '') {
            ctx.y -= 6;
            continue;
        }

        // Subpoint e.g. "   a. ", "a. ", "a) ", "i. "
        const subMatch = line.match(/^(\s*)([a-zA-Z][\.\)]|[ivxLCDM]+[\.\)])\s+(.*)/i);
        // Main point e.g. "1. ", "2) ", "• ", "- "
        const mainMatch = line.match(/^(\s*)(\d+[\.\)]|[•\-\*])\s+(.*)/);
        // Biodata e.g. "Nama : Ravi Kurnia"
        const bioMatch = line.trim().match(/^([A-Za-z\s\/]{2,22})\s*:\s*(.+)$/);

        if (subMatch && (line.startsWith(' ') || line.startsWith('\t') || subMatch[1].length > 0 || (subMatch[2].length <= 3 && !line.startsWith('Yth')))) {
            const label = subMatch[2];
            const text = subMatch[3];
            if (checkPage) checkPage(lineSpacing + 2);
            ctx.page.drawText(label, { x: margin + 32, y: ctx.y, size: fontSize, font: fontRegular });
            drawBlock(text, margin + 48, contentWidth - 48, fontRegular);
        } else if (mainMatch) {
            const label = mainMatch[2];
            const text = mainMatch[3];
            if (checkPage) checkPage(lineSpacing + 4);
            ctx.page.drawText(label, { x: margin + 12, y: ctx.y, size: fontSize, font: fontBold });
            drawBlock(text, margin + 32, contentWidth - 32, fontRegular);
            ctx.y -= 3;
        } else if (bioMatch && !line.trim().toLowerCase().startsWith('http') && !line.trim().toLowerCase().startsWith('catatan') && !line.trim().toLowerCase().startsWith('yth') && !line.trim().toLowerCase().startsWith('di ')) {
            drawBiodata(bioMatch[1].trim(), bioMatch[2].trim());
        } else {
            drawBlock(line, margin, contentWidth, fontRegular);
            ctx.y -= 3;
        }
    }

    return ctx.y;
}

async function generateSuratPDF(doc, setting) {
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
    const fontItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
    
    let content = {};
    try { content = JSON.parse(doc.content || '{}'); } catch (e) {}
    const recipientsData = content.recipientsData;

    const generateSinglePage = async (recipient = null) => {
        let page = pdfDoc.addPage([595.28, 841.89]);
        const { width, height } = page.getSize();
        const kopImages = await embedKopSuratImages(pdfDoc);
        
        const margin = 56;
        const bottomMargin = 60;
        const ctx = {
            page,
            y: drawKopSuratSync(page, fontBold, fontRegular, kopImages)
        };
        const checkPage = (needed = 30) => {
            if (ctx.y - needed < bottomMargin) {
                ctx.page = pdfDoc.addPage([595.28, 841.89]);
                ctx.y = drawKopSuratSync(ctx.page, fontBold, fontRegular, kopImages);
            }
        };

        // === HEADER DOKUMEN ===
        if (doc.number) {
            ctx.page.drawText(`Nomor     : ${doc.number}`, { x: margin, y: ctx.y, size: 11, font: fontRegular });
            ctx.y -= 14;
        }
        ctx.page.drawText(`Lampiran : ${content.lampiranText ? '1 (Satu) Berkas' : '-'}`, { x: margin, y: ctx.y, size: 11, font: fontRegular });
        ctx.y -= 14;
        ctx.page.drawText(`Perihal    : ${doc.subject || '-'}`, { x: margin, y: ctx.y, size: 11, font: fontBold });
        ctx.y -= 30;

        // === RECIPIENT ===
        if (recipient) doc._currentRecipient = recipient;
        ctx.y = drawRecipientBlock(ctx.page, doc, recipientsData, margin, ctx.y, fontRegular, fontBold, margin, width);

        // === ISI SURAT (BERSTRUKTUR DENGAN HANGING INDENT) ===
        ctx.y = drawStructuredBodyText(ctx, content, ctx.y, width, margin, fontRegular, fontBold, checkPage, fontItalic);

        // === TANDA TANGAN ===
        checkPage(150);
        ctx.y -= 30;
        const sigX = width - margin - 180;
        const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
        const d = new Date(doc.date);
        ctx.page.drawText(`Padang, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`, { x: sigX, y: ctx.y, size: 11, font: fontRegular });
        ctx.y -= 18;

        ctx.page.drawText('Kepala Bidang Sarpras,', { x: sigX, y: ctx.y, size: 11, font: fontBold });
        ctx.y -= 65;

        await drawDigitalSignature(ctx.page, doc, sigX + 20, ctx.y, 60);
        ctx.y -= 10;
        const signerName = doc.signedBy?.name || '____________________';
        ctx.page.drawText(signerName, { x: sigX, y: ctx.y, size: 11, font: fontBold });
    };

    if (recipientsData && recipientsData.isMultiple && recipientsData.mode === 'MASSAL' && recipientsData.list.length > 0) {
        for (const r of recipientsData.list) {
            await generateSinglePage(r);
        }
    } else {
        await generateSinglePage();
    }

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    const pdfBytes = await pdfDoc.save();
    return pdfBytes;
}

/**
 * Generate official BAST PDF matching the Procurement BAST layout with multi-page pagination
 */
async function generateBastPDF(doc, setting) {
    const pdfDoc = await PDFDocument.create();
    let page = pdfDoc.addPage([595.28, 841.89]); // A4
    const { width, height } = page.getSize();
    const bottomMargin = 48;

    const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
    const fontItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
    const kopImages = await embedKopSuratImages(pdfDoc);

    const margin = 45;
    const centerX = width / 2;
    const contentWidth = width - margin * 2;

    // ── 1. KOP SURAT YAYASAN & SARPRAS ──
    const logoY = height - 92;
    if (kopImages && kopImages.logoImage) {
        page.drawImage(kopImages.logoImage, {
            x: margin, y: logoY, width: 62, height: 52
        });
    }
    if (kopImages && kopImages.sarprasImage) {
        page.drawImage(kopImages.sarprasImage, {
            x: width - margin - 56, y: logoY, width: 56, height: 52
        });
    }

    let y = height - 42;
    const darkGreen = rgb(0.024, 0.373, 0.275);
    const darkAmber = rgb(0.706, 0.325, 0.035);
    const grayText = rgb(0.3, 0.35, 0.4);

    const t1 = 'YAYASAN DAR EL-IMAN';
    const w1 = fontBold.widthOfTextAtSize(t1, 14);
    page.drawText(t1, { x: centerX - (w1 / 2), y, size: 14, font: fontBold, color: darkGreen });
    y -= 15;

    const t2 = 'BIDANG SARANA';
    const w2 = fontBold.widthOfTextAtSize(t2, 17);
    page.drawText(t2, { x: centerX - (w2 / 2), y, size: 17, font: fontBold, color: darkAmber });
    y -= 13;

    const t3 = '"Merawat dengan Ikhlas, Melayani dengan Sunnah"';
    const w3 = fontItalic.widthOfTextAtSize(t3, 9.5);
    page.drawText(t3, { x: centerX - (w3 / 2), y, size: 9.5, font: fontItalic, color: grayText });
    y -= 12;

    const t4 = 'Komplek Islamic Center, Surau Gadang, Kec. Nanggalo, Kota Padang, Sumatera Barat 25173';
    const w4 = fontRegular.widthOfTextAtSize(t4, 8.5);
    page.drawText(t4, { x: centerX - (w4 / 2), y, size: 8.5, font: fontRegular, color: grayText });
    y -= 11;

    const t5 = 'WA: 0895-3202-42508  •  Email: dar.el.imansarpras@gmail.com';
    const w5 = fontRegular.widthOfTextAtSize(t5, 8.5);
    page.drawText(t5, { x: centerX - (w5 / 2), y, size: 8.5, font: fontRegular, color: grayText });
    y -= 9;

    // Double Border Bottom
    page.drawLine({
        start: { x: margin, y },
        end: { x: width - margin, y },
        thickness: 1.5,
        color: rgb(0.1, 0.1, 0.1)
    });
    page.drawLine({
        start: { x: margin, y: y - 2 },
        end: { x: width - margin, y: y - 2 },
        thickness: 0.6,
        color: rgb(0.1, 0.1, 0.1)
    });
    y -= 16;

    // ── 2. JUDUL DOKUMEN & NOMOR ──
    const title = 'BERITA ACARA SERAH TERIMA BARANG (BAST)';
    const titleSize = 13;
    const titleWidth = fontBold.widthOfTextAtSize(title, titleSize);
    const titleX = (width - titleWidth) / 2;
    page.drawText(title, { x: titleX, y, size: titleSize, font: fontBold });
    page.drawLine({
        start: { x: titleX, y: y - 2 },
        end: { x: titleX + titleWidth, y: y - 2 },
        thickness: 1,
        color: rgb(0, 0, 0)
    });
    y -= 15;

    const numText = `Nomor : ${sanitizeTextForWinAnsi(doc.number || '-')}`;
    const numSize = 10.5;
    const numWidth = fontBold.widthOfTextAtSize(numText, numSize);
    page.drawText(numText, { x: (width - numWidth) / 2, y, size: numSize, font: fontBold });
    y -= 16;

    // ── 3. PARSE CONTENT & DATA ──
    let contentData = {};
    if (doc.content) {
        try {
            contentData = typeof doc.content === 'string' ? JSON.parse(doc.content) : doc.content;
        } catch (e) {}
    }

    const sDoc = { ...doc };
    ['party1Name', 'party1Title', 'party1Org', 'party2Name', 'party2Title', 'party2Org'].forEach(field => {
        if (sDoc[field]) sDoc[field] = sanitizeTextForWinAnsi(sDoc[field]);
    });

    const docDate = new Date(doc.date || contentData.date || Date.now());
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const dayName = days[docDate.getDay()] || '—';
    const dateNum = docDate.getDate();
    const monthName = months[docDate.getMonth()] || '—';
    const yearNum = docDate.getFullYear();
    const fullDateIndo = `${dateNum} ${monthName} ${yearNum}`;

    // ── 4. TEKS PEMBUKA ──
    const openingText = `Pada hari ini, ${dayName} tanggal ${dateNum} bulan ${monthName} tahun ${yearNum} (${fullDateIndo}), kami yang bertanda tangan di bawah ini:`;
    const openLines = wrapText(openingText, contentWidth, fontRegular, 9.5);
    openLines.forEach(l => {
        page.drawText(l, { x: margin, y, size: 9.5, font: fontRegular });
        y -= 12;
    });
    y -= 5;

    // ── 5. PARA PIHAK (FORMAT TABEL SEPERTI PROCUREMENT) ──
    const p1Name = sDoc.party1Name || sanitizeTextForWinAnsi(contentData.kabidName) || 'Kepala Bidang Sarana';
    const p1Title = sDoc.party1Title || sanitizeTextForWinAnsi(contentData.kabidPosition) || 'Kepala Bidang Sarana';
    const p1Org = sDoc.party1Org || sanitizeTextForWinAnsi(contentData.unitKerja) || 'Bidang Sarana';

    const p2Name = sDoc.party2Name || sanitizeTextForWinAnsi(contentData.receiverName) || 'Penerima Barang';
    const p2Title = sDoc.party2Title || 'Penerima / Pemohon Barang';
    const p2Org = sDoc.party2Org || sanitizeTextForWinAnsi(contentData.receiverUnit || contentData.unitName) || '—';

    // 1. Pihak Pertama
    page.drawText('1.', { x: margin + 8, y, size: 9.5, font: fontBold });
    page.drawText('Nama', { x: margin + 26, y, size: 9.5, font: fontBold });
    page.drawText(`: ${p1Name}`, { x: margin + 125, y, size: 9.5, font: fontBold });
    y -= 12;

    page.drawText('Jabatan', { x: margin + 26, y, size: 9.5, font: fontRegular });
    page.drawText(`: ${p1Title}`, { x: margin + 125, y, size: 9.5, font: fontRegular });
    y -= 12;

    page.drawText('Unit Kerja', { x: margin + 26, y, size: 9.5, font: fontRegular });
    page.drawText(`: ${p1Org}`, { x: margin + 125, y, size: 9.5, font: fontRegular });
    y -= 12;

    page.drawText('Selanjutnya disebut sebagai PIHAK PERTAMA (Yang Menyerahkan).', { x: margin + 26, y, size: 9, font: fontItalic });
    y -= 14;

    // 2. Pihak Kedua
    page.drawText('2.', { x: margin + 8, y, size: 9.5, font: fontBold });
    page.drawText('Nama', { x: margin + 26, y, size: 9.5, font: fontBold });
    page.drawText(`: ${p2Name}`, { x: margin + 125, y, size: 9.5, font: fontBold });
    y -= 12;

    page.drawText('Jabatan / Status', { x: margin + 26, y, size: 9.5, font: fontRegular });
    page.drawText(`: ${p2Title}`, { x: margin + 125, y, size: 9.5, font: fontRegular });
    y -= 12;

    page.drawText('Unit Kerja / Divisi', { x: margin + 26, y, size: 9.5, font: fontRegular });
    page.drawText(`: ${p2Org}`, { x: margin + 125, y, size: 9.5, font: fontRegular });
    y -= 12;

    page.drawText('Selanjutnya disebut sebagai PIHAK KEDUA (Yang Menerima).', { x: margin + 26, y, size: 9, font: fontItalic });
    y -= 14;

    // ── 6. STATEMENT ──
    const statementText = 'Dengan ini menyatakan bahwa PIHAK PERTAMA telah menyerahkan barang pengadaan kepada PIHAK KEDUA, dan PIHAK KEDUA telah memeriksa serta menerima barang tersebut dalam keadaan baik, lengkap, dan sesuai spesifikasi dengan rincian sebagai berikut:';
    const stateLines = wrapText(statementText, contentWidth, fontRegular, 9.5);
    stateLines.forEach(l => {
        page.drawText(l, { x: margin, y, size: 9.5, font: fontRegular });
        y -= 12;
    });
    y -= 6;

    // ── 7. TABEL RINCIAN BARANG ──
    const tblMargin = margin;
    const tblWidth = contentWidth;
    const colNoW = 28;
    const colNamaW = 145;
    const colSpecW = 182;
    const colQtyW = 40;
    const colSatuanW = 50;
    const colKondisiW = tblWidth - (colNoW + colNamaW + colSpecW + colQtyW + colSatuanW);

    const colNoX = tblMargin;
    const colNamaX = colNoX + colNoW;
    const colSpecX = colNamaX + colNamaW;
    const colQtyX = colSpecX + colSpecW;
    const colSatuanX = colQtyX + colQtyW;
    const colKondisiX = colSatuanX + colSatuanW;

    const headerHeight = 17;
    const drawTableHeader = (targetPage, startY) => {
        targetPage.drawRectangle({
            x: tblMargin,
            y: startY - headerHeight,
            width: tblWidth,
            height: headerHeight,
            color: rgb(0.95, 0.96, 0.97),
            borderColor: rgb(0.1, 0.1, 0.1),
            borderWidth: 1
        });

        [colNamaX, colSpecX, colQtyX, colSatuanX, colKondisiX].forEach(bx => {
            targetPage.drawLine({
                start: { x: bx, y: startY },
                end: { x: bx, y: startY - headerHeight },
                thickness: 1,
                color: rgb(0.1, 0.1, 0.1)
            });
        });

        const textYHeader = startY - 12;
        targetPage.drawText('No', { x: colNoX + 7, y: textYHeader, size: 8.5, font: fontBold });
        targetPage.drawText('Nama Barang', { x: colNamaX + 6, y: textYHeader, size: 8.5, font: fontBold });
        targetPage.drawText('Spesifikasi / Merk', { x: colSpecX + 6, y: textYHeader, size: 8.5, font: fontBold });
        targetPage.drawText('Qty', { x: colQtyX + 11, y: textYHeader, size: 8.5, font: fontBold });
        targetPage.drawText('Satuan', { x: colSatuanX + 8, y: textYHeader, size: 8.5, font: fontBold });
        targetPage.drawText('Kondisi', { x: colKondisiX + 12, y: textYHeader, size: 8.5, font: fontBold });

        return startY - headerHeight;
    };

    const startContinuationPage = (subtitleText = '') => {
        page = pdfDoc.addPage([595.28, 841.89]);
        y = height - 42;
        const contLabel = sanitizeTextForWinAnsi(
            subtitleText || `Lanjutan Berita Acara Serah Terima Barang (BAST) - ${numText}`
        );
        page.drawText(contLabel, { x: margin, y, size: 8.5, font: fontItalic, color: grayText });
        y -= 10;
        page.drawLine({
            start: { x: margin, y },
            end: { x: width - margin, y },
            thickness: 0.6,
            color: rgb(0.75, 0.78, 0.82)
        });
        y -= 12;
    };

    y = drawTableHeader(page, y);

    let items = [];
    if (Array.isArray(contentData)) {
        items = contentData;
    } else if (contentData && contentData.items && Array.isArray(contentData.items)) {
        items = contentData.items;
    }

    if (items.length === 0) {
        const rowH = 18;
        page.drawRectangle({
            x: tblMargin,
            y: y - rowH,
            width: tblWidth,
            height: rowH,
            borderColor: rgb(0.1, 0.1, 0.1),
            borderWidth: 1,
            color: rgb(1, 1, 1)
        });
        page.drawText('Tidak ada rincian barang', { x: tblMargin + 10, y: y - 13, size: 8.5, font: fontItalic });
        y -= rowH;
    } else {
        const baseRowH = items.length > 6 ? 15 : 17;
        const cellLineHeight = 10;
        for (let i = 0; i < items.length; i++) {
            const it = items[i] || {};
            const itName = sanitizeTextForWinAnsi(it.name || '-');
            const itBrand = it.brand ? ` (${sanitizeTextForWinAnsi(it.brand)})` : '';
            const itSpec = sanitizeTextForWinAnsi(it.spec || '-') + itBrand;
            const rawQty = (it.qty !== undefined && it.qty !== null && it.qty !== '')
                ? it.qty
                : (it.quantity !== undefined && it.quantity !== null && it.quantity !== '' ? it.quantity : 1);
            const itQty = sanitizeTextForWinAnsi(String(rawQty));
            const itUnit = sanitizeTextForWinAnsi(it.unit || 'Unit');
            const itCond = sanitizeTextForWinAnsi(it.condition || 'Baik');

            const nameLines = wrapText(itName, colNamaW - 10, fontBold, 8);
            const specLines = wrapText(itSpec, colSpecW - 10, fontRegular, 8);
            const maxLines = Math.max(1, nameLines.length, specLines.length);
            const rowH = Math.max(baseRowH, maxLines * cellLineHeight + 6);

            // Jika baris melebihi batas bawah halaman, buat halaman baru dan cetak ulang header tabel
            if (y - rowH < bottomMargin) {
                startContinuationPage(`Lanjutan Rincian Barang BAST (${numText})`);
                y = drawTableHeader(page, y);
            }

            page.drawRectangle({
                x: tblMargin,
                y: y - rowH,
                width: tblWidth,
                height: rowH,
                borderColor: rgb(0.1, 0.1, 0.1),
                borderWidth: 1,
                color: rgb(1, 1, 1)
            });

            [colNamaX, colSpecX, colQtyX, colSatuanX, colKondisiX].forEach(bx => {
                page.drawLine({
                    start: { x: bx, y },
                    end: { x: bx, y: y - rowH },
                    thickness: 0.8,
                    color: rgb(0.1, 0.1, 0.1)
                });
            });

            const firstLineY = maxLines === 1 ? y - (rowH - 5) : y - 10.5;
            const noStr = String(i + 1);
            const noW = fontRegular.widthOfTextAtSize(noStr, 8);
            const qtyW = fontRegular.widthOfTextAtSize(itQty, 8);
            const unitW = fontRegular.widthOfTextAtSize(itUnit, 8);
            const condW = fontBold.widthOfTextAtSize(itCond, 8);

            page.drawText(noStr, { x: colNoX + Math.max(3, (colNoW - noW) / 2), y: firstLineY, size: 8, font: fontRegular });
            nameLines.forEach((line, lIdx) => {
                page.drawText(line, { x: colNamaX + 5, y: firstLineY - (lIdx * cellLineHeight), size: 8, font: fontBold, maxWidth: colNamaW - 8 });
            });
            specLines.forEach((line, lIdx) => {
                page.drawText(line, { x: colSpecX + 5, y: firstLineY - (lIdx * cellLineHeight), size: 8, font: fontRegular, maxWidth: colSpecW - 8 });
            });
            page.drawText(itQty, { x: colQtyX + Math.max(3, (colQtyW - qtyW) / 2), y: firstLineY, size: 8, font: fontRegular });
            page.drawText(itUnit, { x: colSatuanX + Math.max(3, (colSatuanW - unitW) / 2), y: firstLineY, size: 8, font: fontRegular, maxWidth: colSatuanW - 6 });
            page.drawText(itCond, { x: colKondisiX + Math.max(3, (colKondisiW - condW) / 2), y: firstLineY, size: 8, font: fontBold, color: rgb(0.08, 0.5, 0.24) });

            y -= rowH;
        }
    }
    y -= 10;

    // ── 8. PENUTUP & TANDA TANGAN ──
    const closingText = 'Demikian Berita Acara Serah Terima (BAST) ini dibuat dan ditandatangani oleh kedua belah pihak dengan sebenar-benarnya tanpa adanya paksaan dari pihak manapun, untuk dapat dipergunakan sebagaimana mestinya.';
    const closeLines = wrapText(closingText, contentWidth, fontRegular, 9.5);
    const closingAndSigNeeded = (closeLines.length * 12) + 8 + 15 + 11 + 58 + 12 + 10 + 14;
    if (y - closingAndSigNeeded < bottomMargin) {
        startContinuationPage(`Lanjutan Pengesahan Berita Acara Serah Terima Barang (${numText})`);
    }

    closeLines.forEach(l => {
        page.drawText(l, { x: margin, y, size: 9.5, font: fontRegular });
        y -= 12;
    });
    y -= 8;

    // ── 9. TANDA TANGAN ──
    const padangDate = `Padang, ${fullDateIndo}`;
    const dateWidth = fontRegular.widthOfTextAtSize(padangDate, 9.5);
    page.drawText(padangDate, { x: width - margin - dateWidth, y, size: 9.5, font: fontRegular });
    y -= 15;

    const sigCol2X = margin + 10;
    const sigCol1X = width - margin - 195;

    page.drawText('PIHAK KEDUA,', { x: sigCol2X, y, size: 9.5, font: fontBold });
    page.drawText('PIHAK PERTAMA,', { x: sigCol1X, y, size: 9.5, font: fontBold });
    y -= 11;

    page.drawText('Yang Menerima', { x: sigCol2X, y, size: 8.5, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });
    page.drawText('Yang Menyerahkan', { x: sigCol1X, y, size: 8.5, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });
    y -= 58;

    // Pihak 2 Signature
    const p2Sig = doc.party2Signature || contentData.receiverSignature;
    if (p2Sig) {
        try {
            const sigData = p2Sig.replace(/^data:image\/(png|jpeg|jpg);base64,/, '');
            const sigBytes = Buffer.from(sigData, 'base64');
            const sigImg = p2Sig.includes('image/png') ? await pdfDoc.embedPng(sigBytes) : await pdfDoc.embedJpg(sigBytes);
            page.drawImage(sigImg, { x: sigCol2X + 5, y: y + 6, width: 95, height: 42 });
        } catch (e) {
            console.error('P2 Sig embed error:', e);
        }
    } else {
        page.drawText('(Belum Ditandatangani)', { x: sigCol2X + 10, y: y + 18, size: 8, font: fontItalic, color: rgb(0.6, 0.6, 0.6) });
    }

    // Pihak 1 Signature (TTE Sah QR Code / Uploaded Sig)
    const isP1Signed = Boolean(doc.party1SignedAt || doc.status === 'SIGNED' || doc.status === 'APPROVED' || contentData.kabidTte);
    if (doc.party1Signature) {
        try {
            const sigData = doc.party1Signature.replace(/^data:image\/(png|jpeg|jpg);base64,/, '');
            const sigBytes = Buffer.from(sigData, 'base64');
            const sigImg = doc.party1Signature.includes('image/png') ? await pdfDoc.embedPng(sigBytes) : await pdfDoc.embedJpg(sigBytes);
            page.drawImage(sigImg, { x: sigCol1X + 5, y: y + 6, width: 95, height: 42 });
        } catch (e) {
            console.error('P1 Sig embed error:', e);
        }
    } else if (isP1Signed) {
        try {
            const qrDataUrl = doc.qrCodeData || await generateVerificationQR(doc.uuid);
            const qrBase64 = qrDataUrl.replace(/^data:image\/png;base64,/, '');
            const qrBytes = Buffer.from(qrBase64, 'base64');
            const qrImg = await pdfDoc.embedPng(qrBytes);
            const qrSize = 46;
            const qrX = sigCol1X;
            const qrY = y + 9;
            page.drawImage(qrImg, { x: qrX, y: qrY, width: qrSize, height: qrSize });

            const sarprasPath = path.join(__dirname, '../assets/sarpras.jpeg');
            if (fs.existsSync(sarprasPath)) {
                const spBytes = fs.readFileSync(sarprasPath);
                const spImg = await pdfDoc.embedJpg(spBytes);
                const logoS = 12;
                page.drawImage(spImg, {
                    x: qrX + (qrSize / 2) - (logoS / 2),
                    y: qrY + (qrSize / 2) - (logoS / 2),
                    width: logoS,
                    height: logoS
                });
            }

            const badgeX = qrX + qrSize + 5;
            page.drawText('TTE SAH ELEKTRONIK', { x: badgeX, y: qrY + 30, size: 7, font: fontBold, color: rgb(0.08, 0.5, 0.24) });
            page.drawText('Tercatat pada E-Office', { x: badgeX, y: qrY + 20, size: 6.5, font: fontRegular, color: rgb(0.3, 0.35, 0.4) });
            const shortUuid = (doc.uuid || '').substring(0, 12);
            page.drawText(`UUID: ${shortUuid}...`, { x: badgeX, y: qrY + 10, size: 6, font: fontRegular, color: rgb(0.4, 0.4, 0.4) });
        } catch (e) {
            console.error('P1 TTE embed error:', e);
        }
    } else {
        page.drawText('(Belum Ditandatangani TTE)', { x: sigCol1X + 5, y: y + 18, size: 8, font: fontItalic, color: rgb(0.6, 0.6, 0.6) });
    }

    // Pihak 2 Names & Titles
    const p2NameWidth = fontBold.widthOfTextAtSize(p2Name, 9.5);
    page.drawText(p2Name, { x: sigCol2X, y, size: 9.5, font: fontBold });
    page.drawLine({
        start: { x: sigCol2X, y: y - 2 },
        end: { x: sigCol2X + p2NameWidth, y: y - 2 },
        thickness: 0.8,
        color: rgb(0, 0, 0)
    });

    // Pihak 1 Names & Titles
    const p1NameWidth = fontBold.widthOfTextAtSize(p1Name, 9.5);
    page.drawText(p1Name, { x: sigCol1X, y, size: 9.5, font: fontBold });
    page.drawLine({
        start: { x: sigCol1X, y: y - 2 },
        end: { x: sigCol1X + p1NameWidth, y: y - 2 },
        thickness: 0.8,
        color: rgb(0, 0, 0)
    });

    y -= 12;
    page.drawText('Penerima / Pemohon Barang', { x: sigCol2X, y, size: 8, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });
    page.drawText(p1Title, { x: sigCol1X, y, size: 8, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });

    y -= 10;
    page.drawText(p2Org, { x: sigCol2X, y, size: 7.5, font: fontRegular, color: rgb(0.4, 0.4, 0.4) });
    page.drawText(p1Org, { x: sigCol1X, y, size: 7.5, font: fontRegular, color: rgb(0.4, 0.4, 0.4) });

    // Only draw Lampiran if user explicitly provided lampiranText
    if (contentData.lampiranText && contentData.lampiranText.trim()) {
        await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    }

    // Tambahkan penomoran halaman bila BAST terdiri lebih dari 1 halaman
    const bastPages = pdfDoc.getPages();
    if (bastPages.length > 1) {
        bastPages.forEach((pg, pIdx) => {
            const pWidth = pg.getSize().width;
            const pgText = `Halaman ${pIdx + 1} dari ${bastPages.length}`;
            const pgW = fontItalic.widthOfTextAtSize(pgText, 8);
            pg.drawText(pgText, {
                x: pWidth - margin - pgW,
                y: 22,
                size: 8,
                font: fontItalic,
                color: grayText
            });
        });
    }

    return await pdfDoc.save();
}

async function generateBASTMouPDF(doc, setting) {
    const isBAST = doc.type === 'BAST' || 
        ['Berita Acara', 'Serah Terima Barang', 'BAST'].includes(doc.category) ||
        (doc.type === 'SURAT_KELUAR' && (doc.category === 'Serah Terima Barang' || doc.category === 'Berita Acara' || doc.category === 'BAST')) ||
        (doc.subject && doc.subject.toUpperCase().includes('BAST')) ||
        (doc.subject && doc.subject.toLowerCase().includes('serah terima'));

    if (isBAST) {
        return await generateBastPDF(doc, setting);
    }

    const pdfDoc = await PDFDocument.create();
    let page = pdfDoc.addPage([595.28, 841.89]); // A4
    const { width, height } = page.getSize();

    const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
    const fontItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
    const kopImages = await embedKopSuratImages(pdfDoc);

    const margin = 56;
    const bottomMargin = 60;
    const checkPage = (needed = 30) => {
        if (y - needed < bottomMargin) {
            page = pdfDoc.addPage([595.28, 841.89]);
            y = drawKopSuratSync(page, fontBold, fontRegular, kopImages);
        }
    };

    const startY = drawKopSuratSync(page, fontBold, fontRegular, kopImages);
    let y = startY;

    // Judul
    const title = 'MEMORANDUM OF UNDERSTANDING';
    const titleWidth = fontBold.widthOfTextAtSize(title, 14);
    page.drawText(title, { x: (width - titleWidth) / 2, y, size: 14, font: fontBold });
    y -= 16;

    // Nomor
    if (doc.number) {
        const numText = `Nomor: ${doc.number}`;
        const numWidth = fontRegular.widthOfTextAtSize(numText, 11);
        page.drawText(numText, { x: (width - numWidth) / 2, y, size: 11, font: fontRegular });
        y -= 20;
    } else {
        y -= 15;
    }

    // Parse content JSON early to get location and items
    let contentData = {};
    if (doc.content) {
        try {
            contentData = JSON.parse(doc.content);
        } catch (e) {}
    }

    // Sanitize document fields to prevent WinAnsi encoding errors
    const sDoc = { ...doc };
    const fieldsToSanitize = ['number', 'party1Name', 'party1Title', 'party1Address', 'party1Org', 'party2Name', 'party2Title', 'party2Address', 'party2Org'];
    fieldsToSanitize.forEach(field => {
        if (sDoc[field]) sDoc[field] = sanitizeTextForWinAnsi(sDoc[field]);
    });


    // Tanggal Teks Pembuka
    const docDate = new Date(doc.date);
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    
    const formattedDateNum = `${String(docDate.getDate()).padStart(2, '0')}/${String(docDate.getMonth() + 1).padStart(2, '0')}/${docDate.getFullYear()}`;

    const bastLocation = sanitizeTextForWinAnsi(contentData.location) || sDoc.party1Address || 'Padang';
    const openingText = `Pada hari ini, ${days[docDate.getDay()]}, tanggal ${docDate.getDate()} bulan ${months[docDate.getMonth()]} tahun ${docDate.getFullYear()} (${formattedDateNum}), bertempat di ${bastLocation}, kami yang bertanda tangan di bawah ini:`;
    const openingLines = wrapText(openingText, width - margin * 2, fontRegular, 11);
    openingLines.forEach(line => {
        checkPage(18);
        page.drawText(line, { x: margin, y, size: 11, font: fontRegular });
        y -= 15;
    });
    y -= 10;

    // Bagian I: PARA PIHAK
    checkPage(30);
    page.drawText('I. PARA PIHAK', { x: margin, y, size: 11, font: fontBold });
    y -= 15;

    // Pihak 1
    checkPage(20);
    page.drawText('1.', { x: margin + 10, y, size: 11, font: fontRegular });
    page.drawText('Nama', { x: margin + 25, y, size: 11, font: fontBold });
    page.drawText(`: ${sDoc.party1Name || '-'}`, { x: margin + 75, y, size: 11, font: fontBold });
    y -= 15;
    checkPage(20);
    page.drawText('Jabatan', { x: margin + 25, y, size: 11, font: fontBold });
    page.drawText(`: ${sDoc.party1Title || '-'}`, { x: margin + 75, y, size: 11, font: fontBold });
    y -= 15;
    checkPage(20);
    page.drawText('Alamat', { x: margin + 25, y, size: 11, font: fontBold });
    page.drawText(`: ${sDoc.party1Address || '-'}`, { x: margin + 75, y, size: 11, font: fontBold, maxWidth: width - margin - 125 });
    y -= 30; // space for multiline address if any
    checkPage(35);
    page.drawText(`Dalam hal ini bertindak untuk dan atas nama ${sDoc.party1Org || '-'}, selanjutnya disebut sebagai PIHAK PERTAMA (YANG MENYERAHKAN).`, { x: margin + 25, y, size: 11, font: fontRegular, maxWidth: width - margin * 2 - 25, lineHeight: 15 });
    y -= 35;

    // Pihak 2
    checkPage(20);
    page.drawText('2.', { x: margin + 10, y, size: 11, font: fontRegular });
    page.drawText('Nama', { x: margin + 25, y, size: 11, font: fontBold });
    page.drawText(`: ${sDoc.party2Name || '-'}`, { x: margin + 75, y, size: 11, font: fontBold });
    y -= 15;
    checkPage(20);
    page.drawText('Jabatan', { x: margin + 25, y, size: 11, font: fontBold });
    page.drawText(`: ${sDoc.party2Title || '-'}`, { x: margin + 75, y, size: 11, font: fontBold });
    y -= 15;
    checkPage(20);
    page.drawText('Alamat', { x: margin + 25, y, size: 11, font: fontBold });
    page.drawText(`: ${sDoc.party2Address || '-'}`, { x: margin + 75, y, size: 11, font: fontBold, maxWidth: width - margin - 125 });
    y -= 30;
    checkPage(35);
    page.drawText(`Dalam hal ini bertindak untuk dan atas nama ${sDoc.party2Org || '-'}, selanjutnya disebut sebagai PIHAK KEDUA (YANG MENERIMA).`, { x: margin + 25, y, size: 11, font: fontRegular, maxWidth: width - margin * 2 - 25, lineHeight: 15 });
    y -= 45;

    // Garis Pemisah (Opsional, di screenshot ada garis horizontal kecil)
    page.drawLine({ start: { x: margin, y: y + 15 }, end: { x: width - margin, y: y + 15 }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) });
    y -= 10;

    // Bagian II: OBJEK SERAH TERIMA
    checkPage(40);
    page.drawText('II. OBJEK SERAH TERIMA', { x: margin, y, size: 11, font: fontBold });
    y -= 15;
    page.drawText('PIHAK PERTAMA menyerahkan kepada PIHAK KEDUA, dan PIHAK KEDUA menyatakan telah menerima dari PIHAK PERTAMA berupa:', {
        x: margin, y, size: 11, font: fontRegular, maxWidth: width - margin * 2, lineHeight: 15
    });
    y -= 30;

    // Tabel Barang (Gunakan contentData yang sudah di-parse)
    let items = [];
    if (Array.isArray(contentData)) {
        items = contentData;
    } else if (contentData && typeof contentData === 'object') {
        items = contentData.items || [];
    }

    if (items.length > 0) {
        // Header Tabel (4 kolom sesuai screenshot)
        const colNoX = margin;
        const colNamaX = margin + 30;
        const colSpecX = margin + 200;
        const colQtyX = width - margin - 100;

        const drawTableHeader = (currentY) => {
            page.drawLine({ start: { x: margin, y: currentY + 12 }, end: { x: width - margin, y: currentY + 12 }, thickness: 1, color: rgb(0.8, 0.8, 0.8) });
            page.drawText('No', { x: colNoX + 5, y: currentY, size: 10, font: fontBold });
            page.drawText('Nama Barang/Pekerjaan', { x: colNamaX + 5, y: currentY, size: 10, font: fontBold });
            page.drawText('Spesifikasi/Serial Number', { x: colSpecX + 5, y: currentY, size: 10, font: fontBold });
            page.drawText('Jumlah', { x: colQtyX + 5, y: currentY, size: 10, font: fontBold });
            page.drawLine({ start: { x: margin, y: currentY - 5 }, end: { x: width - margin, y: currentY - 5 }, thickness: 1, color: rgb(0.8, 0.8, 0.8) });
            return currentY - 20;
        };

        y = drawTableHeader(y);

        // Isi Tabel
        for (let i = 0; i < items.length; i++) {
            const item = items[i];

            checkPage(40);

            const itemName = sanitizeTextForWinAnsi(item.name || '-');
            const itemSpec = sanitizeTextForWinAnsi(item.spec || '-');
            const itemQty = sanitizeTextForWinAnsi(String(item.qty || '-'));

            page.drawText(`${i + 1}`, { x: colNoX + 5, y, size: 10, font: fontRegular });
            page.drawText(itemName, { x: colNamaX + 5, y, size: 10, font: fontRegular, maxWidth: 160 });
            page.drawText(itemSpec, { x: colSpecX + 5, y, size: 10, font: fontRegular, maxWidth: 160 });
            page.drawText(itemQty, { x: colQtyX + 5, y, size: 10, font: fontRegular });

            y -= 25;
            page.drawLine({ start: { x: margin, y: y + 15 }, end: { x: width - margin, y: y + 15 }, thickness: 0.5, color: rgb(0.9, 0.9, 0.9) });
        }
        y -= 10;
        // y -= 25; // Removed redundant decrement
    } else {
        checkPage(30);
        page.drawText('(Tidak ada rincian barang)', { x: margin, y, size: 11, font: fontItalic });
        y -= 25;
    }

    // Penutup
    checkPage(50);
    page.drawText('Demikian Berita Acara Serah Terima ini dibuat dalam keadaan sadar dan tanpa paksaan dari pihak manapun untuk dapat dipergunakan sebagaimana mestinya.', {
        x: margin, y, size: 11, font: fontRegular, maxWidth: width - margin * 2, lineHeight: 15
    });
    y -= 60;

    // Tanda Tangan
    checkPage(150);
    const col2X = margin + 20; // Pihak Kedua (Kiri)
    const col1X = width - margin - 180; // Pihak Pertama (Kanan)

    page.drawText('PIHAK PERTAMA,', { x: col1X, y, size: 11, font: fontBold });
    page.drawText('PIHAK KEDUA,', { x: col2X, y, size: 11, font: fontBold });
    y -= 15;
    page.drawText(sDoc.party1Title || '', { x: col1X, y, size: 10, font: fontRegular });
    page.drawText(sDoc.party2Title || '', { x: col2X, y, size: 10, font: fontRegular });

    y -= 85; // Increased space for signature to avoid overlap

    // Embed Signatures
    const embedSig = async (sigBase64, xPos, yPos) => {
        if (!sigBase64) return;
        try {
            const sigData = sigBase64.replace(/^data:image\/(png|jpeg|jpg);base64,/, '');
            const sigBytes = Buffer.from(sigData, 'base64');
            const sigImage = sigBase64.includes('image/png') ? await pdfDoc.embedPng(sigBytes) : await pdfDoc.embedJpg(sigBytes);
            page.drawImage(sigImage, { x: xPos, y: yPos, width: 100, height: 60 });
        } catch (e) { console.error('Sig Embed Error:', e); }
    };

    if (doc.party1Signature) {
        await embedSig(doc.party1Signature, col1X, y + 10);
    } else if (doc.party1SignedAt) {
        // Pihak 1 signed electronically (TTE)
        try {
            const qrData = doc.qrCodeData || await generateVerificationQR(doc.uuid);
            const qrBytes = Buffer.from(qrData.replace(/^data:image\/png;base64,/, ''), 'base64');
            const qrImage = await pdfDoc.embedPng(qrBytes);
            const qrSize = 65;
            const qrX = col1X;
            const qrY = y + 10;
            page.drawImage(qrImage, { x: qrX, y: qrY, width: qrSize, height: qrSize });

            // Draw small Sarpras logo in the middle of QR
            const sarprasPath = path.join(__dirname, '../assets/sarpras.jpeg');
            if (fs.existsSync(sarprasPath)) {
                const sarprasBytes = fs.readFileSync(sarprasPath);
                const sarprasImage = await pdfDoc.embedJpg(sarprasBytes);
                const logoSize = 15;
                page.drawImage(sarprasImage, {
                    x: qrX + (qrSize / 2) - (logoSize / 2),
                    y: qrY + (qrSize / 2) - (logoSize / 2),
                    width: logoSize,
                    height: logoSize,
                });
            }
        } catch (e) { console.error('P1 QR Embed Error:', e); }
    }

    // Only embed party 2 if they have a signature (they always use pad as per request)
    if (doc.party2Signature) await embedSig(doc.party2Signature, col2X, y + 10);

    // Names
    y -= 5;
    page.drawText(sDoc.party1Name || '____________________', { x: col1X, y, size: 11, font: fontBold });
    page.drawText(sDoc.party2Name || '____________________', { x: col2X, y, size: 11, font: fontBold });

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    const pdfBytes = await pdfDoc.save();
    return pdfBytes;
}

async function generateSuratTugasPDF(doc, setting) {
    const pdfDoc = await PDFDocument.create();
    let page = pdfDoc.addPage([595.28, 841.89]);
    const { width, height } = page.getSize();

    const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);

    const startY = await drawKopSurat(page, fontBold, fontRegular);
    const kopImages = await embedKopSuratImages(pdfDoc);

    const margin = 70;
    const bottomMargin = 60;
    const checkPage = (needed = 30) => {
        if (y - needed < bottomMargin) {
            page = pdfDoc.addPage([595.28, 841.89]);
            y = drawKopSuratSync(page, fontBold, fontRegular, kopImages);
        }
    };

    let y = startY;

    // Judul
    const title = 'SURAT TUGAS';
    const titleWidth = fontBold.widthOfTextAtSize(title, 14);
    page.drawText(title, { x: (width - titleWidth) / 2, y, size: 14, font: fontBold });
    y -= 16;

    // Nomor
    if (doc.number) {
        const numText = sanitizeTextForWinAnsi(`Nomor: ${doc.number}`);
        const numWidth = fontRegular.widthOfTextAtSize(numText, 11);
        page.drawText(numText, { x: (width - numWidth) / 2, y, size: 11, font: fontRegular });
        y -= 25;
    } else {
        y -= 15;
    }

    // Parse Content
    let task = {
        basisList: [''],
        personnelList: [{ name: '', position: '', nip: '' }],
        purposeList: [''],
        dateStart: '',
        dateEnd: '',
        timeRange: '',
        location: '',
        carbonCopy: []
    };

    if (doc.content) {
        try {
            const parsed = JSON.parse(doc.content);
            if (parsed && typeof parsed === 'object') {
                task = { ...task, ...parsed };
                // Handle old data formats if any
                if (!task.basisList && parsed.basis) task.basisList = [parsed.basis];
                if (!task.personnelList && parsed.personnel) task.personnelList = [{ name: parsed.personnel, position: '', nip: '' }];
                if (!task.purposeList && parsed.purpose) task.purposeList = [parsed.purpose];
            }
        } catch (e) {
            task.purposeList = [String(doc.content)];
        }
    }

    const drawListSection = (label, list) => {
        if (!list || list.length === 0 || (list.length === 1 && !list[0])) return;
        
        checkPage(25);
        page.drawText(label, { x: margin, y, size: 11, font: fontBold });

        const contentX = margin + 80;
        list.forEach((item, idx) => {
            if (!item) return;
            const prefix = list.length > 1 ? `${idx + 1}. ` : ': ';
            const fullText = sanitizeTextForWinAnsi(prefix + item);

            const textWidth = fontRegular.widthOfTextAtSize(fullText, 11);
            const numLines = Math.ceil(textWidth / (width - margin - 100));
            const needed = numLines * 15;
            
            checkPage(needed);

            page.drawText(fullText, {
                x: contentX,
                y,
                size: 11,
                font: fontRegular,
                maxWidth: width - margin - 100
            });

            y -= needed;
        });
        y -= 8;
    };

    // 1. Dasar
    drawListSection('Dasar', task.basisList);
    y -= 10;

    // MENUGASKAN
    const mText = 'MENUGASKAN:';
    const mw = fontBold.widthOfTextAtSize(mText, 11);
    page.drawText(mText, { x: (width - mw) / 2, y, size: 11, font: fontBold });
    y -= 25;

    // 2. Kepada (Personel)
    page.drawText('Kepada', { x: margin, y, size: 11, font: fontBold });
    const pX = margin + 80;

    if (task.personnelList && task.personnelList.length > 0) {
        task.personnelList.forEach((p, idx) => {
            const prefix = task.personnelList.length > 1 ? `${idx + 1}. ` : '';
            const indent = task.personnelList.length > 1 ? 15 : 0;
            const labelWidth = 55;
            const valueX = pX + labelWidth + indent;
            const maxWidth = width - valueX - margin;

            // Nama
            const safeName = sanitizeTextForWinAnsi(p.name || '-');
            const safePos = sanitizeTextForWinAnsi(p.position || '');
            const safeNip = sanitizeTextForWinAnsi(p.nip || '');

            const nameLines = Math.ceil(fontBold.widthOfTextAtSize(`: ${safeName}`, 11) / maxWidth);
            const posLines = safePos ? Math.ceil(fontRegular.widthOfTextAtSize(`: ${safePos}`, 10) / maxWidth) : 0;
            const nipLines = safeNip ? Math.ceil(fontRegular.widthOfTextAtSize(`: ${safeNip}`, 10) / maxWidth) : 0;
            
            const needed = (nameLines * 14) + (posLines * 13) + (nipLines * 13) + 10;
            checkPage(needed);

            page.drawText(`${prefix}Nama`, { x: pX, y, size: 11, font: fontRegular });
            page.drawText(`: ${safeName}`, {
                x: valueX, y, size: 11, font: fontBold,
                maxWidth: maxWidth
            });
            y -= (nameLines * 14);

            // Jabatan
            if (safePos) {
                page.drawText('Jabatan', { x: pX + indent, y, size: 10, font: fontRegular });
                page.drawText(`: ${safePos}`, {
                    x: valueX, y, size: 10, font: fontRegular,
                    maxWidth: maxWidth
                });
                y -= (posLines * 13);
            }

            // NIY
            if (safeNip) {
                page.drawText('NIY', { x: pX + indent, y, size: 10, font: fontRegular });
                page.drawText(`: ${safeNip}`, {
                    x: valueX, y, size: 10, font: fontRegular,
                    maxWidth: maxWidth
                });
                y -= (nipLines * 13);
            }
            y -= 8; // Space between personnel entries
        });
    }
    y -= 8;

    // 3. Untuk
    drawListSection('Untuk', task.purposeList);

    // 4. Waktu & Tempat
    const formatPeriod = () => {
        if (!task.dateStart) return '';
        const ds = new Date(task.dateStart);
        const de = task.dateEnd ? new Date(task.dateEnd) : ds;
        const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

        if (task.dateStart === task.dateEnd || !task.dateEnd) {
            return `${ds.getDate()} ${months[ds.getMonth()]} ${ds.getFullYear()}`;
        }
        if (ds.getMonth() === de.getMonth() && ds.getFullYear() === de.getFullYear()) {
            return `${ds.getDate()} s.d ${de.getDate()} ${months[ds.getMonth()]} ${ds.getFullYear()}`;
        }
        return `${ds.getDate()} ${months[ds.getMonth()]} s.d ${de.getDate()} ${months[de.getMonth()]} ${de.getFullYear()}`;
    };

    const timeInfo = `${formatPeriod()}${task.timeRange ? ' (' + task.timeRange + ')' : ''}`;
    if (timeInfo) drawListSection('Waktu', [timeInfo]);
    if (task.location) drawListSection('Tempat', [sanitizeTextForWinAnsi(task.location)]);

    y -= 25;
    const closing = 'Demikian surat tugas ini diberikan untuk dapat dilaksanakan dengan penuh tanggung jawab.';
    page.drawText(closing, {
        x: margin, y, size: 11, font: fontRegular, maxWidth: width - margin * 2
    });

    // Signature Area
    checkPage(180);
    y -= 50;
    const sigX = width - margin - 180;
    const docDate = new Date(doc.date);
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    page.drawText(`Padang, ${docDate.getDate()} ${months[docDate.getMonth()]} ${docDate.getFullYear()}`, { x: sigX, y, size: 11, font: fontRegular });
    y -= 18;
    page.drawText('Kepala Bidang Sarpras,', { x: sigX, y, size: 11, font: fontBold });

    y -= 85;
    // TTE (QR Code)
    await drawDigitalSignature(page, doc, sigX + 20, y);

    y -= 20;
    const signerName = doc.signedBy?.name || 'Yayasan Dar el-Iman';
    page.drawText(signerName, { x: sigX, y, size: 11, font: fontBold });
    if (doc.signedBy?.nip) {
        y -= 14;
        page.drawText(`NIY. ${doc.signedBy.nip}`, { x: sigX, y, size: 11, font: fontRegular });
    }

    // Tembusan
    if (task.carbonCopy && task.carbonCopy.length > 0 && task.carbonCopy[0]) {
        y = 120; // Fixed position at bottom left
        page.drawText('Tembusan:', { x: margin, y, size: 9, font: fontBold });
        y -= 12;
        task.carbonCopy.forEach((item, idx) => {
            if (!item) return;
            page.drawText(`${idx + 1}. ${item}`, { x: margin, y, size: 9, font: fontRegular });
            y -= 11;
        });
    }

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    const pdfBytes = await pdfDoc.save();
    return pdfBytes;
}

/**
 * Generate PDF for Surat Pesanan (Purchasing Order)
 */
async function generateSuratPesananPDF(doc) {
    let { pdfDoc, page, fontRegular, fontBold, fontItalic, margin, width, height, rgb } = await createBasePDF();
    const startY = await drawKopSurat(page, fontBold, fontRegular);
    const kopImages = await embedKopSuratImages(pdfDoc);

    const bottomMargin = 80;
    const checkPage = (needed = 30) => {
        if (y - needed < bottomMargin) {
            page = pdfDoc.addPage([595.28, 841.89]);
            y = drawKopSuratSync(page, fontBold, fontRegular, kopImages);
            return true;
        }
        return false;
    };

    let y = startY;
    const centerX = width / 2;

    // Title
    const title = 'SURAT PESANAN (PURCHASE ORDER)';
    const titleWidth = fontBold.widthOfTextAtSize(title, 14);
    page.drawText(title, { x: centerX - (titleWidth / 2), y, size: 14, font: fontBold });
    y -= 4;
    page.drawLine({ start: { x: centerX - (titleWidth / 2), y }, end: { x: centerX + (titleWidth / 2), y }, thickness: 1 });
    y -= 15;
    if (doc.number) {
        const numText = `Nomor: ${doc.number}`;
        const numWidth = fontRegular.widthOfTextAtSize(numText, 11);
        page.drawText(numText, { x: centerX - (numWidth / 2), y, size: 11, font: fontRegular });
        y -= 25;
    } else {
        y -= 15;
    }

    // Recipient Info
    page.drawText('Kepada Yth,', { x: margin, y, size: 11, font: fontBold });
    y -= 15;
    page.drawText(doc.party2Name || '............................', { x: margin, y, size: 11, font: fontBold });
    y -= 14;
    page.drawText('di tempat', { x: margin, y, size: 10, font: fontRegular });
    y -= 25;

    page.drawText('Dengan hormat,', { x: margin, y, size: 11, font: fontRegular });
    y -= 15;
    
    const preambleText = 'Sehubungan dengan kebutuhan sarana dan prasarana di lingkungan Yayasan Dar el-Iman, bersama ini kami sampaikan pesanan barang/jasa dengan rincian sebagai berikut:';
    y = drawJustifiedText(page, preambleText, margin, y, width - margin * 2, 11, fontRegular);
    y -= 10;

    let content = {};
    try { content = JSON.parse(doc.content || '{}'); } catch (e) {}
    
    let items = [];
    if (Array.isArray(content)) {
        items = content;
    } else if (content && typeof content === 'object') {
        items = content.items || [];
    }
    
    const isPriceDetermined = content.priceDetermined !== false; // Default true

    // Table Header
    const cols = {
        no: margin,
        desc: margin + 30,
        qty: isPriceDetermined ? margin + 230 : width - margin - 120,
        unit: isPriceDetermined ? margin + 270 : width - margin - 70,
        price: margin + 320,
        total: margin + 420
    };

    const drawTableHeader = (currentY) => {
        page.drawRectangle({ x: margin, y: currentY - 5, width: width - margin * 2, height: 20, color: rgb(0.95, 0.95, 0.95) });
        page.drawText('NO', { x: cols.no + 5, y: currentY, size: 8, font: fontBold });
        page.drawText('NAMA BARANG & SPESIFIKASI', { x: cols.desc + 5, y: currentY, size: 8, font: fontBold });
        page.drawText('QTY', { x: cols.qty + 5, y: currentY, size: 8, font: fontBold });
        page.drawText('SAT', { x: cols.unit + 5, y: currentY, size: 8, font: fontBold });
        
        if (isPriceDetermined) {
            page.drawText('HARGA (Rp)', { x: cols.price + 5, y: currentY, size: 8, font: fontBold });
            page.drawText('TOTAL (Rp)', { x: cols.total + 5, y: currentY, size: 8, font: fontBold });
        }
        return currentY - 20;
    };

    y = drawTableHeader(y);

    let grandTotal = 0;
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (checkPage(50)) {
            y = drawTableHeader(y);
        }

        page.drawText(String(i + 1), { x: cols.no + 5, y, size: 9, font: fontRegular });
        
        // Name & Spec
        page.drawText(item.name || '-', { x: cols.desc + 5, y, size: 9, font: fontBold });
        if (item.spec) {
            page.drawText(item.spec, { x: cols.desc + 5, y: y - 11, size: 8, font: fontRegular, maxWidth: 190, lineHeight: 10 });
        }

        page.drawText(String(item.qty || 0), { x: cols.qty + 5, y, size: 9, font: fontRegular });
        page.drawText(item.unit || 'Pcs', { x: cols.unit + 5, y, size: 9, font: fontRegular });
        
        if (isPriceDetermined) {
            const price = parseFloat(item.price) || 0;
            const total = (parseFloat(item.qty) || 0) * price;
            const hasPrice = price > 0;
            
            if (hasPrice) {
                grandTotal += total;
                page.drawText(price.toLocaleString('id-ID'), { x: cols.price + 5, y, size: 9, font: fontRegular });
                page.drawText(total.toLocaleString('id-ID'), { x: cols.total + 5, y, size: 9, font: fontBold });
            } else {
                page.drawText('-', { x: cols.price + 5, y, size: 8, font: fontRegular, color: rgb(0.5, 0.5, 0.5) });
                page.drawText('-', { x: cols.total + 5, y, size: 8, font: fontRegular, color: rgb(0.5, 0.5, 0.5) });
            }
        }
        
        y -= 35; // Row spacing
    }

    // Grand Total
    if (isPriceDetermined) {
        y -= 5;
        page.drawLine({ start: { x: margin, y: y + 10 }, end: { x: width - margin, y: y + 10 }, thickness: 1 });
        page.drawText('TOTAL KESELURUHAN', { x: cols.price - 60, y: y - 5, size: 10, font: fontBold });
        
        const hasAnyUnknownPrice = items.some(it => !(parseFloat(it.price) > 0));
        if (hasAnyUnknownPrice) {
            page.drawText('Menyusul', { x: cols.total + 5, y: y - 5, size: 10, font: fontBold, color: rgb(0.5, 0.5, 0.5) });
        } else {
            page.drawText(`Rp ${grandTotal.toLocaleString('id-ID')}`, { x: cols.total + 5, y: y - 5, size: 11, font: fontBold, color: rgb(0.1, 0.3, 0.7) });
        }
    } else {
        y -= 5;
        page.drawLine({ start: { x: margin, y: y + 10 }, end: { x: width - margin, y: y + 10 }, thickness: 1 });
        page.drawText('* Harga akan ditentukan kemudian setelah konfirmasi/negosiasi.', { x: margin + 5, y: y - 5, size: 9, font: fontItalic, color: rgb(0.4, 0.4, 0.4) });
    }

    y -= 40;

    // Deadline Selesai
    const deadlineVal = content.deadline;
    if (deadlineVal) {
        let formattedDeadline = deadlineVal;
        try {
            const parts = deadlineVal.split('-');
            if (parts.length === 3) {
                const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
                formattedDeadline = `${parseInt(parts[2])} ${months[parseInt(parts[1]) - 1]} ${parts[0]}`;
            }
        } catch (e) {}
        checkPage(40);
        page.drawText(`Deadline Penyelesaian Pekerjaan / Pengiriman Barang: ${formattedDeadline}`, {
            x: margin,
            y,
            size: 10,
            font: fontBold,
            color: rgb(0.7, 0.15, 0.15)
        });
        y -= 20;
    }

    const closingText = 'Demikianlah surat pesanan ini kami buat untuk dapat dipergunakan sebagaimana mestinya. Atas perhatian dan kerjasamanya kami ucapkan terima kasih.';
    y = drawJustifiedText(page, closingText, margin, y, width - margin * 2, 11, fontRegular);

    y -= 30;
    checkPage(180);
    const sigX = width - margin - 180;

    page.drawText('Hormat Kami,', { x: sigX, y, size: 11, font: fontBold });
    y -= 15;
    page.drawText('Kepala Bidang Sarpras', { x: sigX, y, size: 10, font: fontRegular });

    y -= 85;
    // TTE for Kabid
    await drawDigitalSignature(page, doc, sigX, y, 80);

    y -= 15;
    page.drawText(doc.party1Name || 'Ravi Kurnia', { x: sigX, y, size: 11, font: fontBold });
    y -= 14;
    page.drawText(`NIY. ${doc.signedBy?.nip || '-'}`, { x: sigX, y, size: 10, font: fontRegular });

    // Catatan / Syarat & Ketentuan at the very bottom
    y = 120;
    page.drawLine({ start: { x: margin, y: y + 15 }, end: { x: width - margin, y: y + 15 }, thickness: 0.5, color: rgb(0.7, 0.7, 0.7) });
    page.drawText('Catatan:', { x: margin, y, size: 9, font: fontBold });
    y -= 12;
    const term1 = '1. Barang harus dikirimkan sesuai dengan spesifikasi dan kualitas yang telah disepakati.';
    y = drawJustifiedText(page, term1, margin, y, width - margin * 2, 8, fontRegular);
    
    const term2 = '2. Pembayaran akan diproses setelah barang diterima dan diperiksa oleh tim Sarpras.';
    y = drawJustifiedText(page, term2, margin, y, width - margin * 2, 8, fontRegular);
    
    const term3 = '3. Surat pesanan ini merupakan dokumen resmi yang mengikat kedua belah pihak.';
    y = drawJustifiedText(page, term3, margin, y, width - margin * 2, 8, fontRegular);

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    const pdfBytes = await pdfDoc.save();
    return pdfBytes;
}

async function generateInvoicePDF(doc, setting) {
    const pdfDoc = await PDFDocument.create();
    // A5 Size (Setengah A4) - Landscape (Wide)
    // A4 is [595.28, 841.89] -> A5 is [595.28, 420.94]
    const page = pdfDoc.addPage([595.28, 420.94]);
    const { width, height } = page.getSize();

    const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
    const margin = 35;
    let y = height - margin;

    // Header - INVOICE
    page.drawText('INVOICE', { x: width - margin - 120, y, size: 24, font: fontBold, color: rgb(0.1, 0.3, 0.7) });
    
    // Org Info
    const orgName = setting?.orgName || 'Manajemen Aset';
    page.drawText(orgName, { x: margin, y: y + 10, size: 14, font: fontBold });
    page.drawText('Sarana & Prasarana', { x: margin, y: y - 5, size: 10, font: fontRegular });
    
    y -= 50;
    
    // Invoice Details
    if (doc.number) {
        page.drawText(`No. Invoice: ${doc.number}`, { x: margin, y, size: 10, font: fontBold });
    }
    page.drawText(`Tanggal: ${new Date(doc.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`, { x: width - margin - 150, y, size: 10, font: fontRegular });
    
    y -= 35;
    
    // Bill To
    page.drawText('TAGIHAN KEPADA:', { x: margin, y, size: 9, font: fontBold, color: rgb(0.5, 0.5, 0.5) });
    y -= 15;
    page.drawText(doc.party2Name || '............................', { x: margin, y, size: 11, font: fontBold });
    if (doc.party2Title) {
        y -= 12;
        page.drawText(`Telp: ${doc.party2Title}`, { x: margin, y, size: 9, font: fontRegular });
    }
    y -= 12;
    page.drawText('di tempat', { x: margin, y, size: 9, font: fontRegular });
    
    y -= 30;
    
    // Table Header
    const cols = {
        no: margin,
        desc: margin + 30,
        qty: margin + 280,
        price: margin + 330,
        total: margin + 440
    };
    
    page.drawRectangle({ x: margin, y: y - 5, width: width - margin * 2, height: 20, color: rgb(0.95, 0.96, 0.98) });
    page.drawText('NO', { x: cols.no + 5, y, size: 8, font: fontBold });
    page.drawText('DESKRIPSI', { x: cols.desc + 5, y, size: 8, font: fontBold });
    page.drawText('QTY', { x: cols.qty + 5, y, size: 8, font: fontBold });
    page.drawText('HARGA', { x: cols.price + 5, y, size: 8, font: fontBold });
    page.drawText('TOTAL', { x: cols.total + 5, y, size: 8, font: fontBold });
    
    y -= 25;
    
    let items = [];
    let bankInfo = {};
    let dueDate = '';
    let notes = '';
    try { 
        const parsed = JSON.parse(doc.content || '{}');
        if (Array.isArray(parsed)) {
            items = parsed;
        } else {
            items = parsed.items || [];
            bankInfo = parsed.bankInfo || {};
            dueDate = parsed.dueDate || '';
            notes = parsed.notes || '';
        }
    } catch (e) {}

    let grandTotal = 0;
    items.forEach((item, index) => {
        const itemPrice = parseFloat(item.price) || 0;
        const itemTotal = (parseFloat(item.qty) || 0) * itemPrice;
        grandTotal += itemTotal;
        
        page.drawText(String(index + 1), { x: cols.no + 5, y, size: 9, font: fontRegular });
        page.drawText(item.name || '-', { x: cols.desc + 5, y, size: 9, font: fontBold });
        page.drawText(String(item.qty || 0), { x: cols.qty + 5, y, size: 9, font: fontRegular });
        page.drawText(itemPrice.toLocaleString('id-ID'), { x: cols.price + 5, y, size: 9, font: fontRegular });
        page.drawText(itemTotal.toLocaleString('id-ID'), { x: cols.total + 5, y, size: 9, font: fontBold });
        
        y -= 18;
    });
    
    y -= 10;
    page.drawLine({ start: { x: margin, y: y + 5 }, end: { x: width - margin, y: y + 5 }, thickness: 1, color: rgb(0.1, 0.3, 0.7) });
    
    // Grand Total
    page.drawText('TOTAL PEMBAYARAN', { x: cols.total - 120, y: y - 5, size: 10, font: fontBold });
    page.drawText(`Rp ${grandTotal.toLocaleString('id-ID')}`, { x: cols.total + 5, y: y - 5, size: 12, font: fontBold, color: rgb(0.1, 0.3, 0.7) });
    
    y -= 50;
    
    // Payment Info (Left)
    if (bankInfo.bankName) {
        page.drawText('Informasi Pembayaran:', { x: margin, y: y + 25, size: 8, font: fontBold, color: rgb(0.4, 0.4, 0.4) });
        page.drawText(`Bank: ${bankInfo.bankName}`, { x: margin, y: y + 10, size: 9, font: fontRegular });
        page.drawText(`No. Rek: ${bankInfo.bankAccountNumber}`, { x: margin, y: y - 5, size: 10, font: fontBold });
        page.drawText(`A/N: ${bankInfo.bankAccountName}`, { x: margin, y: y - 20, size: 9, font: fontRegular });
    }
    
    if (dueDate) {
        page.drawText(`Jatuh Tempo: ${new Date(dueDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`, { x: margin, y: y - 35, size: 9, font: fontBold, color: rgb(0.8, 0.1, 0.1) });
    }
    
    // Signature (Right)
    const sigX = width - margin - 150;
    page.drawText('Hormat Kami,', { x: sigX, y: y + 10, size: 10, font: fontBold });
    
    // TTE for Kabid
    await drawDigitalSignature(page, doc, sigX + 10, y - 50, 60);
    
    page.drawText(doc.party1Name || 'Ravi Kurnia', { x: sigX, y: y - 70, size: 10, font: fontBold });

    // LUNAS Stamp
    try {
        const parsed = JSON.parse(doc.content || '{}');
        if (parsed.paymentStatus === 'PAID') {
            const stampX = width / 2 - 50;
            const stampY = 50;
            page.drawRectangle({
                x: stampX,
                y: stampY,
                width: 100,
                height: 40,
                borderColor: rgb(0, 0.6, 0),
                borderWidth: 2,
            });
            page.drawText('LUNAS', {
                x: stampX + 15,
                y: stampY + 12,
                size: 20,
                font: fontBold,
                color: rgb(0, 0.6, 0),
            });
        } else {
            const stampX = width / 2 - 65;
            const stampY = 50;
            page.drawRectangle({
                x: stampX,
                y: stampY,
                width: 130,
                height: 40,
                borderColor: rgb(0.8, 0, 0),
                borderWidth: 2,
            });
            page.drawText('BELUM LUNAS', {
                x: stampX + 12,
                y: stampY + 13,
                size: 14,
                font: fontBold,
                color: rgb(0.8, 0, 0),
            });
        }
    } catch (e) {}

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    const pdfBytes = await pdfDoc.save();
    return pdfBytes;
}
async function generateSuratEdaranPDF(doc, setting) {
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
    const kopImages = await embedKopSuratImages(pdfDoc);
    
    let content = {};
    try { content = JSON.parse(doc.content || '{}'); } catch (e) {}
    const recipientsData = content.recipientsData;

    const generateSinglePage = async (recipient = null) => {
        let page = pdfDoc.addPage([595.28, 841.89]);
        const { width, height } = page.getSize();
        const margin = 70;
        const contentWidth = width - margin * 2;
        const bottomMargin = 28;
        let y = drawKopSuratSync(page, fontBold, fontRegular, kopImages);

        const checkPage = (needed = 30) => {
            if (y - needed < bottomMargin) {
                page = pdfDoc.addPage([595.28, 841.89]);
                y = drawKopSuratSync(page, fontBold, fontRegular, kopImages);
            }
        };

        const drawJustified = (text, x, maxW, font, size = 11, reserveSpaceForLastLine = 0) => {
            const paragraphs = (text || '').split('\n');
            paragraphs.forEach(para => {
                const words = para.split(/\s+/).filter(w => w.length > 0);
                if (words.length === 0) { y -= 8; return; }
                let lines = [];
                let currentLine = [words[0]];
                for (let i = 1; i < words.length; i++) {
                    const testLine = [...currentLine, words[i]].join(' ');
                    if (font.widthOfTextAtSize(testLine, size) > maxW) {
                        lines.push(currentLine);
                        currentLine = [words[i]];
                    } else {
                        currentLine.push(words[i]);
                    }
                }
                lines.push(currentLine);

                lines.forEach((lineWords, li) => {
                    const isLast = li === lines.length - 1;
                    checkPage(16 + (isLast ? reserveSpaceForLastLine : 0));
                    if (isLast || lineWords.length <= 1) {
                        page.drawText(lineWords.join(' '), { x, y, size, font });
                    } else {
                        const totalW = lineWords.reduce((a, w) => a + font.widthOfTextAtSize(w, size), 0);
                        const space = (maxW - totalW) / (lineWords.length - 1);
                        let cx = x;
                        lineWords.forEach(word => {
                            page.drawText(word, { x: cx, y, size, font });
                            cx += font.widthOfTextAtSize(word, size) + space;
                        });
                    }
                    y -= 15;
                });
            });
        };

        // Title
        const title = "SURAT EDARAN";
        const titleWidth = fontBold.widthOfTextAtSize(title, 14);
        page.drawText(title, { x: (width - titleWidth) / 2, y, size: 14, font: fontBold });
        y -= 2;
        page.drawLine({ start: { x: (width - titleWidth) / 2, y }, end: { x: (width + titleWidth) / 2, y }, thickness: 1.5 });
        y -= 15;

        // Number
        if (doc.number) {
            const numberText = `Nomor: ${doc.number}`;
            const numWidth = fontRegular.widthOfTextAtSize(numberText, 11);
            page.drawText(numberText, { x: (width - numWidth) / 2, y, size: 11, font: fontRegular });
            y -= 18;
        }

        // TENTANG
        const tentangLabel = "TENTANG";
        const tentangLabelWidth = fontBold.widthOfTextAtSize(tentangLabel, 12);
        page.drawText(tentangLabel, { x: (width - tentangLabelWidth) / 2, y, size: 12, font: fontBold });
        y -= 12;

        // Subject
        const subjectLines = wrapText((doc.subject || '').toUpperCase(), width - 140, fontBold, 12);
        subjectLines.forEach(line => {
            const lw = fontBold.widthOfTextAtSize(line, 12);
            page.drawText(line, { x: (width - lw) / 2, y, size: 12, font: fontBold });
            y -= 15;
        });
        y -= 20;

        // Recipient
        if (recipient) doc._currentRecipient = recipient;
        y = drawRecipientBlock(page, doc, recipientsData, margin, y, fontRegular, fontBold, margin, width);

        // 1. Latar Belakang
        checkPage(30);
        page.drawText("1. Latar Belakang", { x: margin, y, size: 11, font: fontBold });
        y -= 15;
        drawJustified(content.background || '-', margin, contentWidth, fontRegular, 11);
        y -= 10;

        // 2. Ketentuan
        checkPage(30);
        page.drawText("2. Ketentuan", { x: margin, y, size: 11, font: fontBold });
        y -= 15;
        drawJustified("Melalui surat edaran ini, disampaikan bahwa:", margin, contentWidth, fontRegular, 11);
        y -= 5;

        const points = content.points || [];
        points.forEach((p, idx) => {
            const pt = typeof p === 'string' ? { text: p, subs: [] } : p;
            checkPage(20);
            const numLabel = `${idx + 1}.`;
            page.drawText(numLabel, { x: margin + 10, y, size: 11, font: fontRegular });
            const pointX = margin + 30;
            const pointW = contentWidth - 30;
            drawJustified(pt.text || '', pointX, pointW, fontRegular, 11);

            const subs = (pt.subs || []).filter(s => s);
            if (subs.length > 0) {
                subs.forEach((sub, sIdx) => {
                    checkPage(16);
                    const subLabel = `${String.fromCharCode(97 + sIdx)}.`;
                    page.drawText(subLabel, { x: margin + 30, y, size: 10, font: fontRegular });
                    const subX = margin + 50;
                    const subW = contentWidth - 50;
                    drawJustified(sub, subX, subW, fontRegular, 10);
                });
            }
            y -= 3;
        });
        y -= 10;

        // 3. Penutup
        checkPage(30);
        page.drawText("3. Penutup", { x: margin, y, size: 11, font: fontBold });
        y -= 15;
        const closing = "Demikian surat edaran ini disampaikan untuk diketahui dan dilaksanakan sebagaimana mestinya. Atas perhatian dan kerja samanya, kami ucapkan terima kasih.";
        drawJustified(closing, margin, contentWidth, fontRegular, 11, 150);
        y -= 20;

        const sigX = width - 250;
        checkPage(120);
        page.drawText("Ditetapkan di: Padang", { x: sigX, y, size: 10, font: fontRegular });
        y -= 14;
        if (doc.signedAt) {
            page.drawText(`Pada tanggal: ${formatDate(doc.signedAt)}`, { x: sigX, y, size: 10, font: fontRegular });
            y -= 18;
        } else {
            y -= 18;
        }

        page.drawText(doc.signedBy?.position || doc.party1Title || 'Kepala Bidang Sarpras', { x: sigX, y, size: 10, font: fontBold });
        y -= 65; // Space for QR

        await drawDigitalSignature(page, doc, sigX, y, 60);
        y -= 10; // Space below QR

        page.drawText(doc.signedBy?.name || doc.party1Name || 'Ravi Kurnia', { x: sigX, y, size: 10, font: fontBold });
        y -= 12;
        page.drawText(`NIY. ${doc.signedBy?.nip || '-'}`, { x: sigX, y, size: 9, font: fontRegular });
    };

    if (recipientsData && recipientsData.isMultiple && recipientsData.mode === 'MASSAL' && recipientsData.list.length > 0) {
        for (const r of recipientsData.list) {
            await generateSinglePage(r);
        }
    } else {
        await generateSinglePage();
    }

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    const pdfBytes = await pdfDoc.save();
    return pdfBytes;
}


async function generateKeputusanPDF(doc, setting) {
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
    const kopImages = await embedKopSuratImages(pdfDoc);

    let content = { menimbang: [], mengingat: [], menetapkan: [], tembusan: [] };
    try { content = JSON.parse(doc.content || '{}'); } catch (e) {}
    const recipientsData = content.recipientsData;

    const generateSinglePage = async (recipient = null) => {
        let page = pdfDoc.addPage([595.28, 841.89]);
        const { width, height } = page.getSize();
        const margin = 70;
        const contentWidth = width - margin * 2;
        const bottomMargin = 28;
        let y = drawKopSuratSync(page, fontBold, fontRegular, kopImages) - 10;

        const checkPage = (needed = 30) => {
            if (y - needed < bottomMargin) {
                page = pdfDoc.addPage([595.28, 841.89]);
                y = drawKopSuratSync(page, fontBold, fontRegular, kopImages) - 10;
            }
        };

        const drawJustified = (text, x, maxW, font, size = 11, lineSpacing = 1.4, reserveSpaceForLastLine = 0) => {
            const paragraphs = (text || '').split('\n');
            paragraphs.forEach(para => {
                const words = para.split(/\s+/).filter(w => w.length > 0);
                if (words.length === 0) { y -= 8; return; }
                let lines = [];
                let currentLine = [words[0]];
                for (let i = 1; i < words.length; i++) {
                    const testLine = [...currentLine, words[i]].join(' ');
                    if (font.widthOfTextAtSize(testLine, size) > maxW) {
                        lines.push(currentLine);
                        currentLine = [words[i]];
                    } else {
                        currentLine.push(words[i]);
                    }
                }
                lines.push(currentLine);

                lines.forEach((lineWords, li) => {
                    const isLast = li === lines.length - 1;
                    checkPage(size * lineSpacing + 2 + (isLast ? reserveSpaceForLastLine : 0));
                    if (isLast || lineWords.length <= 1) {
                        page.drawText(lineWords.join(' '), { x, y, size, font });
                    } else {
                        const totalW = lineWords.reduce((a, w) => a + font.widthOfTextAtSize(w, size), 0);
                        const space = (maxW - totalW) / (lineWords.length - 1);
                        let cx = x;
                        lineWords.forEach(word => {
                            page.drawText(word, { x: cx, y, size, font });
                            cx += font.widthOfTextAtSize(word, size) + space;
                        });
                    }
                    y -= size * lineSpacing;
                });
            });
        };

        // Header Title
        const headerTitle = "KEPUTUSAN KEPALA BIDANG SARPRAS YAYASAN DAR EL-IMAN";
        const headerTitleLines = wrapText(headerTitle, contentWidth, fontBold, 12);
        headerTitleLines.forEach(line => {
            const lw = fontBold.widthOfTextAtSize(line, 12);
            page.drawText(line, { x: (width - lw) / 2, y, size: 12, font: fontBold });
            y -= 15;
        });

        // Number
        if (doc.number) {
            const numberText = `Nomor: ${doc.number}`;
            const numWidth = fontRegular.widthOfTextAtSize(numberText, 11);
            page.drawText(numberText, { x: (width - numWidth) / 2, y, size: 11, font: fontRegular });
            y -= 20;
        }

        // TENTANG
        const tentangLabel = "TENTANG";
        const tentangLabelWidth = fontBold.widthOfTextAtSize(tentangLabel, 12);
        page.drawText(tentangLabel, { x: (width - tentangLabelWidth) / 2, y, size: 12, font: fontBold });
        y -= 12;

        // Subject
        const subjectLines = wrapText((doc.subject || '').toUpperCase(), contentWidth, fontBold, 12);
        subjectLines.forEach(line => {
            const lw = fontBold.widthOfTextAtSize(line, 12);
            page.drawText(line, { x: (width - lw) / 2, y, size: 12, font: fontBold });
            y -= 15;
        });
        y -= 25;

        // Recipient (Optional in Keputusan, but support it if mode is Massal)
        if (recipientsData && recipientsData.isMultiple) {
            if (recipient) doc._currentRecipient = recipient;
            y = drawRecipientBlock(page, doc, recipientsData, margin, y, fontRegular, fontBold, margin, width);
            y -= 10;
        }

        // Menimbang
        checkPage(30);
        page.drawText("Menimbang :", { x: margin, y, size: 11, font: fontBold });
        const menimbang = content.menimbang || [];
        menimbang.forEach((item, idx) => {
            checkPage(20);
            const label = `${String.fromCharCode(97 + idx)}. `;
            page.drawText(label, { x: margin + 80, y, size: 11, font: fontRegular });
            drawJustified(item, margin + 100, contentWidth - 100, fontRegular, 11);
            y -= 5;
        });
        y -= 15;

        // Mengingat
        checkPage(30);
        page.drawText("Mengingat   :", { x: margin, y, size: 11, font: fontBold });
        const mengingat = content.mengingat || [];
        mengingat.forEach((item, idx) => {
            checkPage(20);
            const label = `${idx + 1}. `;
            page.drawText(label, { x: margin + 80, y, size: 11, font: fontRegular });
            drawJustified(item, margin + 100, contentWidth - 100, fontRegular, 11);
            y -= 5;
        });
        y -= 25;

        // MEMUTUSKAN
        checkPage(40);
        const mLabel = "MEMUTUSKAN:";
        const mlWidth = fontBold.widthOfTextAtSize(mLabel, 12);
        page.drawText(mLabel, { x: (width - mlWidth) / 2, y, size: 12, font: fontBold });
        y -= 30;

        // Menetapkan
        checkPage(30);
        page.drawText("Menetapkan :", { x: margin, y, size: 11, font: fontBold });
        y -= 15;

        const menetapkan = content.menetapkan || [];
        menetapkan.forEach((item, idx) => {
            const isLastItem = idx === menetapkan.length - 1;
            checkPage(30);
            page.drawText(`${item.label} :`, { x: margin + 30, y, size: 11, font: fontBold });
            y -= 15;
            
            const hasSubs = item.subs && Array.isArray(item.subs) && item.subs.length > 0;
            drawJustified(item.text, margin + 30, contentWidth - 30, fontRegular, 11, 1.4, (isLastItem && !hasSubs) ? 150 : 0);
            y -= 10;
            
            if (hasSubs) {
                item.subs.forEach((sub, sIdx) => {
                    if (!sub) return;
                    const isLastSub = sIdx === item.subs.length - 1;
                    checkPage(20);
                    const subLabel = `${String.fromCharCode(97 + sIdx)}. `;
                    page.drawText(subLabel, { x: margin + 50, y, size: 11, font: fontRegular });
                    drawJustified(sub, margin + 70, contentWidth - 70, fontRegular, 11, 1.4, (isLastItem && isLastSub) ? 150 : 0);
                    y -= 5;
                });
            }
        });
        y -= 20;

        // Footer
        checkPage(150);
        const sigX = width - 250;
        page.drawText("Ditetapkan di: Padang", { x: sigX, y, size: 10, font: fontRegular });
        y -= 14;
        if (doc.signedAt) {
            page.drawText(`Pada tanggal: ${formatDate(doc.signedAt)}`, { x: sigX, y, size: 10, font: fontRegular });
            y -= 18;
        } else {
            y -= 18;
        }

        page.drawText(doc.signedBy?.position || doc.party1Title || 'Kepala Bidang Sarpras', { x: sigX, y, size: 10, font: fontBold });
        y -= 65; // Space for QR

        await drawDigitalSignature(page, doc, sigX, y, 60);
        y -= 10; // Space below QR

        page.drawText(doc.signedBy?.name || doc.party1Name || 'Ravi Kurnia', { x: sigX, y, size: 10, font: fontBold });
        y -= 12;
        page.drawText(`NIY. ${doc.signedBy?.nip || '-'}`, { x: sigX, y, size: 9, font: fontRegular });
        y -= 30;

        // Tembusan
        const tembusan = (content.tembusan || []).filter(t => t);
        if (tembusan.length > 0) {
            checkPage(40);
            page.drawText("Tembusan:", { x: margin, y, size: 10, font: fontBold });
            y -= 15;
            tembusan.forEach((item, idx) => {
                checkPage(15);
                page.drawText(`${idx + 1}. ${item}`, { x: margin + 10, y, size: 9, font: fontRegular });
                y -= 12;
            });
        }
    };

    if (recipientsData && recipientsData.isMultiple && recipientsData.mode === 'MASSAL' && recipientsData.list.length > 0) {
        for (const r of recipientsData.list) {
            await generateSinglePage(r);
        }
    } else {
        await generateSinglePage();
    }

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    const pdfBytes = await pdfDoc.save();
    return pdfBytes;
}

async function generatePemberitahuanPDF(doc, setting) {
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
    const fontItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
    const kopImages = await embedKopSuratImages(pdfDoc);

    let content = {};
    try { content = JSON.parse(doc.content || '{}'); } catch (e) {}
    const recipientsData = content.recipientsData;

    const generateSinglePage = async (recipient = null) => {
        let page = pdfDoc.addPage([595.28, 841.89]);
        const { width, height } = page.getSize();
        const margin = 70;
        const contentWidth = width - margin * 2;
        const bottomMargin = 28;
        let y = drawKopSuratSync(page, fontBold, fontRegular, kopImages);

        const checkPage = (needed = 30) => {
            if (y - needed < bottomMargin) {
                page = pdfDoc.addPage([595.28, 841.89]);
                y = drawKopSuratSync(page, fontBold, fontRegular, kopImages);
            }
        };

        const drawJustified = (text, x, maxW, font, size = 11, lineSpacing = 1.4, reserveSpaceForLastLine = 0) => {
            const paragraphs = (text || '').split('\n');
            paragraphs.forEach(para => {
                const words = para.split(/\s+/).filter(w => w.length > 0);
                if (words.length === 0) { y -= 8; return; }
                let lines = [];
                let currentLine = [words[0]];
                for (let i = 1; i < words.length; i++) {
                    const testLine = [...currentLine, words[i]].join(' ');
                    if (font.widthOfTextAtSize(testLine, size) > maxW) {
                        lines.push(currentLine);
                        currentLine = [words[i]];
                    } else {
                        currentLine.push(words[i]);
                    }
                }
                lines.push(currentLine);

                lines.forEach((lineWords, li) => {
                    const isLast = li === lines.length - 1;
                    checkPage(size * lineSpacing + 2 + (isLast ? reserveSpaceForLastLine : 0));
                    if (isLast || lineWords.length <= 1) {
                        page.drawText(lineWords.join(' '), { x, y, size, font });
                    } else {
                        const totalW = lineWords.reduce((a, w) => a + font.widthOfTextAtSize(w, size), 0);
                        const space = (maxW - totalW) / (lineWords.length - 1);
                        let cx = x;
                        lineWords.forEach(word => {
                            page.drawText(word, { x: cx, y, size, font });
                            cx += font.widthOfTextAtSize(word, size) + space;
                        });
                    }
                    y -= size * lineSpacing;
                });
            });
        };

        // Title: SURAT PEMBERITAHUAN
        const title = "SURAT PEMBERITAHUAN";
        const titleWidth = fontBold.widthOfTextAtSize(title, 14);
        page.drawText(title, { x: (width - titleWidth) / 2, y, size: 14, font: fontBold });
        y -= 2;
        page.drawLine({ start: { x: (width - titleWidth) / 2, y }, end: { x: (width + titleWidth) / 2, y }, thickness: 1.5 });
        y -= 15;

        // Number
        if (doc.number) {
            const numberText = `Nomor: ${doc.number}`;
            const numWidth = fontRegular.widthOfTextAtSize(numberText, 11);
            page.drawText(numberText, { x: (width - numWidth) / 2, y, size: 11, font: fontRegular });
            y -= 25;
        }

        // Perihal
        const perihalLabel = "Perihal:";
        page.drawText(perihalLabel, { x: margin, y, size: 11, font: fontBold });
        const perihalValueX = margin + fontBold.widthOfTextAtSize(perihalLabel, 11) + 8;
        const subjectLines = wrapText(doc.subject || '', contentWidth - (perihalValueX - margin), fontBold, 11);
        subjectLines.forEach((line, idx) => {
            page.drawText(line, { x: perihalValueX, y, size: 11, font: fontBold });
            y -= 14;
        });
        y -= 15;

        // Recipient
        if (recipient) doc._currentRecipient = recipient;
        y = drawRecipientBlock(page, doc, recipientsData, margin, y, fontRegular, fontBold, margin, width);

        // Salam Pembuka
        checkPage(20);
        page.drawText("Assalamu'alaikum Warahmatullahi Wabarakatuh,", { x: margin, y, size: 11, font: fontItalic });
        y -= 20;

        checkPage(20);
        page.drawText("Dengan hormat,", { x: margin, y, size: 11, font: fontRegular });
        y -= 15;

        // Fixed intro
        checkPage(30);
        const introText = "Segala puji bagi Allah Subhaanahu wa ta'aala yang senantiasa melimpahkan nikmat dan hidayah-Nya kepada kita semua. Shalawat dan salam atas Nabi Muhammad Shalallaahu 'alaihi wa sallam. Kami mendo'akan semoga Bapak/Ibu selalu berada dalam lindungan Allah Subhaanahu wa ta'aala, Amin.";
        drawJustified(introText, margin, contentWidth, fontRegular, 11);
        y -= 8;

        // Pembukaan paragraph
        if (content.pembukaan) {
            checkPage(30);
            drawJustified(content.pembukaan, margin, contentWidth, fontRegular, 11);
            y -= 8;
        }

        // Points
        const points = (content.points || []).filter(p => p);
        if (points.length > 0) {
            checkPage(20);
            page.drawText("Adapun poin-poin penting yang perlu diperhatikan adalah:", { x: margin, y, size: 11, font: fontRegular });
            y -= 18;

            points.forEach((point, idx) => {
                checkPage(25);
                const ptText = typeof point === 'string' ? point : (point?.text || '');
                const subs = typeof point === 'object' && point !== null && Array.isArray(point.subs) ? point.subs : [];
                const label = `${idx + 1}. `;
                const labelWidth = fontBold.widthOfTextAtSize(label, 11);
                page.drawText(label, { x: margin + 15, y, size: 11, font: fontBold });
                drawJustified(ptText, margin + 15 + labelWidth + 3, contentWidth - 15 - labelWidth - 3, fontRegular, 11);
                if (subs.length > 0) {
                    subs.filter(s => s && String(s).trim()).forEach((sub, sIdx) => {
                        checkPage(20);
                        const sLabel = `${String.fromCharCode(97 + sIdx)}. `;
                        const sLabelWidth = fontRegular.widthOfTextAtSize(sLabel, 11);
                        page.drawText(sLabel, { x: margin + 35, y, size: 11, font: fontRegular });
                        drawJustified(String(sub), margin + 35 + sLabelWidth + 3, contentWidth - 35 - sLabelWidth - 3, fontRegular, 11);
                        y -= 3;
                    });
                }
                y -= 5;
            });
            y -= 5;
        }

        // Penutup
        if (content.penutup) {
            checkPage(30);
            drawJustified(content.penutup, margin, contentWidth, fontRegular, 11);
            y -= 8;
        }

        // Salam Penutup
        checkPage(130);
        page.drawText("Wassalamu'alaikum Warahmatullahi Wabarakatuh.", { x: margin, y, size: 11, font: fontItalic });
        y -= 20;

        // Signature
        const sigX = width - 250;
            page.drawText(doc.signedBy?.position || doc.party1Title || 'Kepala Bidang Sarana,', { x: sigX, y, size: 10, font: fontBold });
        y -= 65;

        await drawDigitalSignature(page, doc, sigX, y, 60);
        y -= 10;

        page.drawText(doc.signedBy?.name || doc.party1Name || 'Ravi Kurnia', { x: sigX, y, size: 10, font: fontBold });
        y -= 12;
        page.drawText(`NIY. ${doc.signedBy?.nip || '-'}`, { x: sigX, y, size: 9, font: fontRegular });
    };

    if (recipientsData && recipientsData.isMultiple && recipientsData.mode === 'MASSAL' && recipientsData.list.length > 0) {
        for (const r of recipientsData.list) {
            await generateSinglePage(r);
        }
    } else {
        await generateSinglePage();
    }

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    const pdfBytes = await pdfDoc.save();
    return pdfBytes;
}

async function drawLampiranSection(pdfDoc, doc, fontBold, fontRegular) {
    let content = {};
    try { content = JSON.parse(doc.content || '{}'); } catch (e) {}

    const hasTextLampiran = content.lampiranText && content.lampiranText.trim();
    const fileUrls = doc.fileUrl ? doc.fileUrl.split(',').map(u => u.trim()).filter(u => u !== '') : [];
    const photoUrls = fileUrls.filter(u => u.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/i) != null);
    const hasPhotoLampiran = photoUrls.length > 0;

    if (!hasTextLampiran && !hasPhotoLampiran) return;

    let page = pdfDoc.addPage([595.28, 841.89]);
    const { width, height } = page.getSize();
    const margin = 70;
    const contentWidth = width - margin * 2;
    let y = height - 60;

    page.drawText("LAMPIRAN", { x: margin, y, size: 14, font: fontBold });
    y -= 5;
    page.drawLine({ start: { x: margin, y }, end: { x: margin + 80, y }, thickness: 1.5 });
    y -= 30;

    if (hasTextLampiran) {
        const paragraphs = content.lampiranText.split('\n');
        paragraphs.forEach(para => {
            const lines = wrapText(para, contentWidth, fontRegular, 11);
            lines.forEach(line => {
                if (y < 60) {
                    page = pdfDoc.addPage([595.28, 841.89]);
                    y = height - 60;
                }
                page.drawText(line, { x: margin, y, size: 11, font: fontRegular });
                y -= 15;
            });
            y -= 5;
        });
        y -= 20;
    }

    if (hasPhotoLampiran) {
        const colCount = 2;
        const rowCount = 3;
        const gapX = 15;
        const gapY = 20;
        const colWidth = (contentWidth - gapX) / colCount;
        const maxRowHeight = (height - 120 - (gapY * (rowCount - 1))) / rowCount;

        let currentImgIndex = 0;
        let pageStartY = y;

        for (const url of photoUrls) {
            try {
                let imgBytes;
                let fileExt = '';
                
                if (url.startsWith('http')) {
                    const response = await axios.get(url, { responseType: 'arraybuffer' });
                    imgBytes = Buffer.from(response.data);
                    const contentType = response.headers['content-type'] || '';
                    if (contentType.includes('png')) fileExt = '.png';
                    else if (contentType.includes('jpeg') || contentType.includes('jpg')) fileExt = '.jpg';
                    else fileExt = url.toLowerCase().endsWith('.png') ? '.png' : '.jpg';
                } else if (url.startsWith('/api/media/')) {
                    const { minioClient, bucketName } = require('./minioService');
                    const objectName = url.replace('/api/media/', '');
                    try {
                        const dataStream = await minioClient.getObject(bucketName, objectName);
                        const chunks = [];
                        for await (const chunk of dataStream) {
                            chunks.push(chunk);
                        }
                        imgBytes = Buffer.concat(chunks);
                        fileExt = objectName.toLowerCase().endsWith('.png') ? '.png' : '.jpg';
                    } catch (minioErr) {
                        console.error('Failed to get from MinIO:', minioErr);
                    }
                } else {
                    const filePath = path.join(__dirname, '..', url);
                    if (fs.existsSync(filePath)) {
                        imgBytes = fs.readFileSync(filePath);
                        fileExt = path.extname(filePath).toLowerCase();
                    }
                }

                if (imgBytes) {
                    const img = (fileExt === '.png') ? await pdfDoc.embedPng(imgBytes) : await pdfDoc.embedJpg(imgBytes);
                    
                    const indexOnPage = currentImgIndex % (colCount * rowCount);

                    // Handle pagination
                    if (currentImgIndex > 0 && indexOnPage === 0) {
                        page = pdfDoc.addPage([595.28, 841.89]);
                        pageStartY = height - 60;
                    } else if (currentImgIndex === 0 && pageStartY - maxRowHeight < 60) {
                        // If the first page doesn't even have space for one row
                        page = pdfDoc.addPage([595.28, 841.89]);
                        pageStartY = height - 60;
                    }

                    const col = indexOnPage % colCount;
                    const row = Math.floor(indexOnPage / colCount);

                    const imgDims = img.scale(1);
                    let finalWidth = imgDims.width;
                    let finalHeight = imgDims.height;
                    
                    if (finalWidth > colWidth) {
                        const ratio = colWidth / finalWidth;
                        finalWidth = colWidth;
                        finalHeight = finalHeight * ratio;
                    }
                    
                    if (finalHeight > maxRowHeight) {
                        const ratio = maxRowHeight / finalHeight;
                        finalHeight = maxRowHeight;
                        finalWidth = finalWidth * ratio;
                    }

                    const xPos = margin + col * (colWidth + gapX);
                    const centeredX = xPos + (colWidth - finalWidth) / 2;

                    const rowTopY = pageStartY - row * (maxRowHeight + gapY);
                    const centeredY = rowTopY - (maxRowHeight - finalHeight) / 2 - finalHeight;

                    page.drawImage(img, {
                        x: centeredX,
                        y: centeredY,
                        width: finalWidth,
                        height: finalHeight
                    });

                    currentImgIndex++;
                }
            } catch (e) {
                console.error('Failed to draw photo lampiran:', e);
            }
        }
    }
}


/**
 * GENERATE SURAT LAINNYA (OTHER / CUSTOM LETTER)
 * Content extracted from uploaded .doc/.docx file.
 * Features: Kop Surat, Judul Surat centered, Nomor Surat otomatis, TTE.
 */
async function generateSuratLainnyaPDF(doc, setting) {
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
    const fontItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
    const kopImages = await embedKopSuratImages(pdfDoc);

    let content = {};
    try { content = JSON.parse(doc.content || '{}'); } catch (e) {}

    let page = pdfDoc.addPage([595.28, 841.89]);
    const { width, height } = page.getSize();
    const margin = 56;
    const contentWidth = width - margin * 2;
    const bottomMargin = 60;
    let y = drawKopSuratSync(page, fontBold, fontRegular, kopImages);

    const checkPage = (needed = 30) => {
        if (y - needed < bottomMargin) {
            page = pdfDoc.addPage([595.28, 841.89]);
            y = height - 50;
        }
    };

    const drawJustified = (text, x, maxW, font, size = 11) => {
        const paragraphs = (text || '').split('\n');
        paragraphs.forEach(para => {
            const words = para.split(/\s+/).filter(w => w.length > 0);
            if (words.length === 0) { y -= 8; return; }
            let lines = [];
            let currentLine = [words[0]];
            for (let i = 1; i < words.length; i++) {
                const testLine = [...currentLine, words[i]].join(' ');
                if (font.widthOfTextAtSize(testLine, size) > maxW) {
                    lines.push(currentLine);
                    currentLine = [words[i]];
                } else {
                    currentLine.push(words[i]);
                }
            }
            lines.push(currentLine);

            lines.forEach((lineWords, li) => {
                const isLast = li === lines.length - 1;
                checkPage(size * 1.4 + 2);
                if (isLast || lineWords.length <= 1) {
                    page.drawText(lineWords.join(' '), { x, y, size, font });
                } else {
                    const totalW = lineWords.reduce((a, w) => a + font.widthOfTextAtSize(w, size), 0);
                    const space = (maxW - totalW) / (lineWords.length - 1);
                    let cx = x;
                    lineWords.forEach(word => {
                        page.drawText(word, { x: cx, y, size, font });
                        cx += font.widthOfTextAtSize(word, size) + space;
                    });
                }
                y -= size * 1.4;
            });
        });
    };

    // === JUDUL SURAT (centered, bold, uppercase) ===
    const title = (content.title || doc.subject || 'SURAT').toUpperCase();
    const titleLines = wrapText(title, contentWidth, fontBold, 14);
    titleLines.forEach(line => {
        const lw = fontBold.widthOfTextAtSize(line, 14);
        page.drawText(line, { x: (width - lw) / 2, y, size: 14, font: fontBold });
        y -= 18;
    });

    // Underline title
    const lastTitleLine = titleLines[titleLines.length - 1] || '';
    const lastTitleWidth = fontBold.widthOfTextAtSize(lastTitleLine, 14);
    page.drawLine({
        start: { x: (width - lastTitleWidth) / 2, y: y + 4 },
        end: { x: (width + lastTitleWidth) / 2, y: y + 4 },
        thickness: 1.5,
    });
    y -= 8;

    // === NOMOR SURAT (centered) ===
    if (doc.number) {
        const numText = `Nomor: ${doc.number}`;
        const numWidth = fontRegular.widthOfTextAtSize(numText, 11);
        page.drawText(numText, { x: (width - numWidth) / 2, y, size: 11, font: fontRegular });
        y -= 25;
    } else {
        y -= 15;
    }

    // === ISI DOKUMEN (from extracted docx) ===
    const bodyText = content.body || '';

    if (bodyText) {
        // Clean text for WinAnsi encoding
        const cleanText = bodyText
            .replace(/[\u2018\u2019]/g, "'")
            .replace(/[\u201C\u201D]/g, '"')
            .replace(/\u2013/g, '-')
            .replace(/\u2014/g, '--')
            .replace(/\u2026/g, '...')
            .replace(/[^\x00-\xFF]/g, '');

        const paragraphs = cleanText.split('\n');
        for (const para of paragraphs) {
            if (para.trim() === '') {
                y -= 10;
                continue;
            }
            checkPage(20);
            drawJustified(para.trim(), margin, contentWidth, fontRegular, 11);
            y -= 4;
        }
    } else {
        checkPage(20);
        page.drawText('(Konten dokumen kosong)', { x: margin, y, size: 11, font: fontItalic, color: rgb(0.5, 0.5, 0.5) });
        y -= 20;
    }

    // === TANDA TANGAN ===
    y -= 30;
    const sigX = width - 250;
    checkPage(130);

    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const d = new Date(doc.date);
    page.drawText(`Padang, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`, { x: sigX, y, size: 11, font: fontRegular });
    y -= 18;

    page.drawText(doc.signedBy?.position || 'Kepala Bidang Sarana,', { x: sigX, y, size: 10, font: fontBold });
    y -= 65;

    await drawDigitalSignature(page, doc, sigX, y, 60);
    y -= 10;

    const signerName = doc.signedBy?.name || doc.party1Name || '____________________';
    page.drawText(signerName, { x: sigX, y, size: 10, font: fontBold });
    y -= 14;
    if (doc.signedBy?.nip) {
        page.drawText(`NIY. ${doc.signedBy.nip}`, { x: sigX, y, size: 9, font: fontRegular });
    }

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    return await pdfDoc.save();
}


module.exports = {
    generateVerificationQR,
    generateSuratPDF,
    generateBASTMouPDF,
    generateSuratTugasPDF,
    generateSuratPesananPDF,
    generateInvoicePDF,
    generateSuratEdaranPDF,
    generateKeputusanPDF,
    generatePemberitahuanPDF,
    generateSuratUmumPDF,
    generateSuratLainnyaPDF,
    generateBeritaAcaraKunjunganPDF
};

/**
 * GENERATE BERITA ACARA KUNJUNGAN
 */
async function generateBeritaAcaraKunjunganPDF(doc, setting) {
    const { pdfDoc, fontBold, fontRegular, width, height, margin } = await createBasePDF(setting);
    let page = pdfDoc.getPages()[0];
    const contentWidth = width - (2 * margin);
    const cursor = { y: height - 145 };

    // Draw Kop Surat
    await drawKopSurat(page, fontBold, fontRegular);

    const content = typeof doc.content === 'string' ? JSON.parse(doc.content) : (doc.content || {});

    // Title
    const title = "BERITA ACARA KUNJUNGAN";
    const titleWidth = fontBold.widthOfTextAtSize(title, 14);
    page.drawText(title, { x: (width - titleWidth) / 2, y: cursor.y, size: 14, font: fontBold });
    cursor.y -= 2;
    page.drawLine({ start: { x: (width - titleWidth) / 2, y: cursor.y }, end: { x: (width + titleWidth) / 2, y: cursor.y }, thickness: 1.5 });
    cursor.y -= 15;

    if (doc.number) {
        const numberText = sanitizeTextForWinAnsi(`Nomor: ${doc.number}`);
        const numWidth = fontRegular.widthOfTextAtSize(numberText, 11);
        page.drawText(numberText, { x: (width - numWidth) / 2, y: cursor.y, size: 11, font: fontRegular });
        cursor.y -= 30;
    } else {
        cursor.y -= 20;
    }

    const checkPage = (needed) => {
        if (cursor.y < 60 + needed) {
            page = pdfDoc.addPage([595.28, 841.89]);
            cursor.y = height - 60;
        }
    };

    const drawTextWrapped = (text, xOffset, size, font, lineHeight = 15) => {
        const safeText = sanitizeTextForWinAnsi(text || '-');
        const lines = wrapText(safeText, contentWidth - xOffset, font, size);
        lines.forEach(line => {
            checkPage(lineHeight);
            page.drawText(line, { x: margin + xOffset, y: cursor.y, size, font });
            cursor.y -= lineHeight;
        });
    };

    const drawJustified = (text, x, w, font, size) => {
        const safeText = sanitizeTextForWinAnsi(text || '-');
        const lines = wrapText(safeText, w, font, size);
        lines.forEach((line, i) => {
            const isLast = i === lines.length - 1;
            checkPage(20);
            if (isLast || line.split(' ').length <= 1) {
                page.drawText(line, { x, y: cursor.y, size, font });
            } else {
                const words = line.split(' ');
                const totalW = words.reduce((acc, word) => acc + font.widthOfTextAtSize(word, size), 0);
                const spaceW = (w - totalW) / (words.length - 1);
                let curX = x;
                words.forEach((word) => {
                    page.drawText(word, { x: curX, y: cursor.y, size, font });
                    curX += font.widthOfTextAtSize(word, size) + spaceW;
                });
            }
            cursor.y -= 15;
        });
    };

    // Pembukaan
    const d = new Date(content.date || doc.date || new Date());
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    
    const openingText = `Pada hari ini, ${days[d.getDay()]} tanggal ${d.getDate()} bulan ${months[d.getMonth()]} tahun ${d.getFullYear()}, telah dilaksanakan kegiatan kunjungan dalam rangka ${content.purpose || '................................'}.`;
    
    drawJustified(openingText, margin, contentWidth, fontRegular, 11);
    cursor.y -= 15;

    // Bagian I: LOKASI
    checkPage(40);
    page.drawText("I. LOKASI KUNJUNGAN", { x: margin, y: cursor.y, size: 11, font: fontBold });
    cursor.y -= 15;
    page.drawText("Kegiatan kunjungan tersebut dilaksanakan di:", { x: margin, y: cursor.y, size: 11, font: fontRegular });
    cursor.y -= 20;

    checkPage(40);
    drawTextWrapped(content.locationName, 20, 11, fontBold);
    cursor.y -= 5;
    drawTextWrapped(content.locationAddress, 20, 11, fontRegular);
    cursor.y -= 15;

    // Bagian II: URAIAN
    checkPage(40);
    page.drawText("II. URAIAN KEGIATAN", { x: margin, y: cursor.y, size: 11, font: fontBold });
    cursor.y -= 15;
    page.drawText("Selama kunjungan berlangsung, rangkaian kegiatan yang telah dilaksanakan adalah:", { x: margin, y: cursor.y, size: 11, font: fontRegular });
    cursor.y -= 20;

    if (Array.isArray(content.activities)) {
        content.activities.forEach((act, i) => {
            if (!act) return;
            checkPage(20);
            page.drawText(`${i + 1}.`, { x: margin + 20, y: cursor.y, size: 11, font: fontRegular });
            drawJustified(act, margin + 35, contentWidth - 35, fontRegular, 11);
            cursor.y -= 5;
        });
    } else if (content.activities) {
        drawJustified(content.activities, margin + 20, contentWidth - 20, fontRegular, 11);
    }
    cursor.y -= 10;

    // Bagian III: HASIL
    checkPage(40);
    page.drawText("III. HASIL & CATATAN KUNJUNGAN", { x: margin, y: cursor.y, size: 11, font: fontBold });
    cursor.y -= 15;
    page.drawText("Berdasarkan hasil kunjungan di lokasi tersebut, terdapat beberapa poin penting sebagai berikut:", { x: margin, y: cursor.y, size: 11, font: fontRegular });
    cursor.y -= 20;

    if (Array.isArray(content.results)) {
        content.results.forEach((res, i) => {
            checkPage(30);
            page.drawText(sanitizeTextForWinAnsi(res.title || '-'), { x: margin + 20, y: cursor.y, size: 11, font: fontBold });
            cursor.y -= 15;
            
            if (res.items && Array.isArray(res.items)) {
                res.items.forEach(it => {
                    if (!it) return;
                    checkPage(20);
                    page.drawText("-", { x: margin + 35, y: cursor.y, size: 11, font: fontRegular });
                    drawJustified(it, margin + 45, contentWidth - 45, fontRegular, 11);
                    cursor.y -= 2;
                });
            }
            cursor.y -= 8;
        });
    } else if (content.results) {
        drawJustified(content.results, margin + 20, contentWidth - 20, fontRegular, 11);
    }
    cursor.y -= 15;

    // Penutup
    const closingText = "Demikian Berita Acara ini dibuat dengan sebenarnya sesuai dengan kondisi di lapangan untuk dapat dipergunakan sebagaimana mestinya.";
    drawJustified(closingText, margin, contentWidth, fontRegular, 11);
    cursor.y -= 30;

    // Signature
    const sigX = width - 250;
    checkPage(120);
    
    // Fix location string to use content.locationName as fallback since doc.location doesn't exist
    const docLocation = content.locationName || 'Padang';
    page.drawText(sanitizeTextForWinAnsi(`Dibuat di: ${docLocation}`), { x: margin, y: cursor.y, size: 11, font: fontRegular });
    cursor.y -= 20;
    
    page.drawText(sanitizeTextForWinAnsi(doc.signedBy?.position || doc.party1Title || 'Kepala Bidang Sarana,'), { x: sigX, y: cursor.y, size: 10, font: fontBold });
    cursor.y -= 65;

    await drawDigitalSignature(page, doc, sigX, cursor.y, 60);
    cursor.y -= 10;

    page.drawText(sanitizeTextForWinAnsi(doc.signedBy?.name || doc.party1Name || 'Ravi Kurnia'), { x: sigX, y: cursor.y, size: 10, font: fontBold });
    cursor.y -= 14;
    if (doc.signedBy?.nip || doc.party1Nip) {
        page.drawText(sanitizeTextForWinAnsi(`NIY. ${doc.signedBy?.nip || doc.party1Nip}`), { x: sigX, y: cursor.y, size: 10, font: fontRegular });
    }

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    return await pdfDoc.save();
}

/**
 * GENERATE SURAT UMUM (GENERAL LETTER)
 * Pre-filled opening and closing, custom body and subcategory.
 */
async function generateSuratUmumPDF(doc, setting) {
    const { pdfDoc, fontBold, fontRegular, fontItalic, width, height, margin } = await createBasePDF(setting);
    let page = pdfDoc.getPages()[0];
    const contentWidth = width - (2 * margin);
    const kopImages = await embedKopSuratImages(pdfDoc);

    const ctx = {
        page,
        y: height - 145
    };

    // Draw Kop Surat
    await drawKopSurat(ctx.page, fontBold, fontRegular);

    let content = {};
    try {
        content = typeof doc.content === 'string' ? JSON.parse(doc.content) : (doc.content || {});
    } catch (e) {
        content = {};
    }

    // Function to check page overflow
    const checkPage = (needed = 30) => {
        if (ctx.y < 60 + needed) {
            ctx.page = pdfDoc.addPage([595.28, 841.89]);
            ctx.y = height - 60;
        }
    };

    // Header Title (SubCategory)
    const title = (content.subCategory || "SURAT").toUpperCase();
    const titleWidth = fontBold.widthOfTextAtSize(title, 14);
    ctx.page.drawText(title, { x: (width - titleWidth) / 2, y: ctx.y, size: 14, font: fontBold });
    ctx.y -= 2;
    ctx.page.drawLine({ start: { x: (width - titleWidth) / 2, y: ctx.y }, end: { x: (width + titleWidth) / 2, y: ctx.y }, thickness: 1.5 });
    ctx.y -= 15;

    // Number
    if (doc.number) {
        const numberText = `Nomor: ${doc.number}`;
        const numWidth = fontRegular.widthOfTextAtSize(numberText, 11);
        ctx.page.drawText(numberText, { x: (width - numWidth) / 2, y: ctx.y, size: 11, font: fontRegular });
        ctx.y -= 22;
    }

    // Perihal
    const perihalLabel = "Perihal:";
    ctx.page.drawText(perihalLabel, { x: margin, y: ctx.y, size: 11, font: fontBold });
    const perihalValueX = margin + fontBold.widthOfTextAtSize(perihalLabel, 11) + 8;
    const subjectLines = wrapText(doc.subject || '', contentWidth - (perihalValueX - margin), fontBold, 11);
    subjectLines.forEach((line) => {
        ctx.page.drawText(line, { x: perihalValueX, y: ctx.y, size: 11, font: fontBold });
        ctx.y -= 14;
    });
    ctx.y -= 15;

    // Recipient
    ctx.page.drawText(`Yth. ${doc.party2Name || '....................'}`, { x: margin, y: ctx.y, size: 11, font: fontBold });
    ctx.y -= 15;
    ctx.page.drawText('di', { x: margin, y: ctx.y, size: 11, font: fontRegular });
    ctx.y -= 15;
    ctx.page.drawText(doc.party2Address || 'Tempat', { x: margin, y: ctx.y, size: 11, font: fontBold });
    ctx.y -= 26;

    // Salam Pembuka
    checkPage(20);
    ctx.page.drawText("Assalamu'alaikum Warahmatullahi Wabarakatuh,", { x: margin, y: ctx.y, size: 11, font: fontItalic });
    ctx.y -= 18;

    // Opening Text (Mukadimah)
    const openingText = "Segala puji bagi Allah Subhaanahu wa ta'aala yang senantiasa melimpahkan nikmat dan hidayah-Nya kepada kita semua. Shalawat dan salam atas Nabi Muhammad Shalallaahu 'alaihi wa sallam. Kami mendo'akan semoga Bapak/Ibu selalu berada dalam lindungan Allah Subhaanahu wa ta'aala, Amin.";
    ctx.y = drawJustifiedText(ctx.page, openingText, margin, ctx.y, contentWidth, 11, fontRegular);
    ctx.y -= 8;

    // Body Text (Structured or Free Text)
    ctx.y = drawStructuredBodyText(ctx, content.body || content, ctx.y, width, margin, fontRegular, fontBold, checkPage, fontItalic);

    // Closing Text (Fixed / Contextual)
    let bodyObj = content.body;
    if (typeof bodyObj === 'string') {
        try { bodyObj = JSON.parse(bodyObj); } catch (e) {}
    }
    const hasCustomPenutup = bodyObj && typeof bodyObj === 'object' && bodyObj.penutup && bodyObj.penutup.trim();
    const penutupContainsClosing = hasCustomPenutup && (bodyObj.penutup.toLowerCase().includes('demikian') || bodyObj.penutup.toLowerCase().includes('terima kasih'));

    if (!penutupContainsClosing) {
        checkPage(25);
        const closingText = "Demikianlah surat ini kami sampaikan, atas perhatian dan kerjasamanya kami ucapkan terima kasih. Jazakumullahu khairan.";
        ctx.y = drawJustifiedText(ctx.page, closingText, margin, ctx.y, contentWidth, 11, fontRegular);
        ctx.y -= 8;
    }

    // Salam Penutup
    checkPage(20);
    ctx.page.drawText("Wassalamu'alaikum Warahmatullahi Wabarakatuh.", { x: margin, y: ctx.y, size: 11, font: fontItalic });
    ctx.y -= 30;

    // Signature Block
    checkPage(120);
    const sigX = width - margin - 180;
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const d = new Date(doc.date || Date.now());
    const dateFormatted = isNaN(d.getTime()) ? '-' : `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
    ctx.page.drawText(`Padang, ${dateFormatted}`, { x: sigX, y: ctx.y, size: 10, font: fontRegular });
    ctx.y -= 15;

    ctx.page.drawText(doc.signedBy?.position || doc.party1Title || 'Kepala Bidang Sarana,', { x: sigX, y: ctx.y, size: 10, font: fontBold });
    ctx.y -= 65;

    await drawDigitalSignature(ctx.page, doc, sigX + 15, ctx.y, 60);
    ctx.y -= 10;

    ctx.page.drawText(doc.signedBy?.name || doc.party1Name || 'Ravi Kurnia', { x: sigX, y: ctx.y, size: 10, font: fontBold });
    ctx.y -= 14;
    if (doc.signedBy?.nip || doc.party1Nip) {
        ctx.page.drawText(`NIY. ${doc.signedBy?.nip || doc.party1Nip}`, { x: sigX, y: ctx.y, size: 9, font: fontRegular });
    }

    await drawLampiranSection(pdfDoc, doc, fontBold, fontRegular);
    return await pdfDoc.save();
}

/**
 * GENERATE LEMBAR DISPOSISI SURAT MASUK
 */
async function generateDispositionSheetPDF(doc, dispositions = [], setting) {
    const { pdfDoc, fontBold, fontRegular, fontItalic, width, height, margin } = await createBasePDF(setting);
    let page = pdfDoc.getPages()[0];
    const contentWidth = width - (2 * margin);
    let y = height - 135;

    await drawKopSurat(page, fontBold, fontRegular);

    // Title
    const title = "LEMBAR DISPOSISI SURAT MASUK";
    const titleW = fontBold.widthOfTextAtSize(title, 14);
    page.drawText(title, { x: (width - titleW) / 2, y, size: 14, font: fontBold });
    y -= 4;
    page.drawLine({ start: { x: (width - titleW) / 2, y }, end: { x: (width + titleW) / 2, y }, thickness: 1.5 });
    y -= 20;

    // Outer Box for metadata
    const boxTop = y;
    const boxHeight = 110;
    page.drawRectangle({
        x: margin,
        y: boxTop - boxHeight,
        width: contentWidth,
        height: boxHeight,
        borderColor: rgb(0.8, 0.8, 0.8),
        borderWidth: 1,
    });

    // Content inside metadata box
    let rowY = boxTop - 18;
    const col1 = margin + 10;
    const col2 = margin + 140;
    const col3 = margin + (contentWidth / 2) + 10;
    const col4 = col3 + 120;

    page.drawText("Nomor Agenda / Index:", { x: col1, y: rowY, size: 9, font: fontBold });
    page.drawText(doc.number || `SM-${doc.id}`, { x: col2, y: rowY, size: 9, font: fontRegular });
    
    page.drawText("Tingkat Urgensi:", { x: col3, y: rowY, size: 9, font: fontBold });
    page.drawText(doc.priority || 'BIASA', { x: col4, y: rowY, size: 9, font: fontBold, color: doc.priority === 'SANGAT_SEGERA' ? rgb(0.8, 0.1, 0.1) : rgb(0.2, 0.2, 0.2) });
    rowY -= 16;

    page.drawText("Nomor Surat Masuk:", { x: col1, y: rowY, size: 9, font: fontBold });
    page.drawText(doc.referenceNumber || '-', { x: col2, y: rowY, size: 9, font: fontRegular });

    page.drawText("Tanggal Diterima:", { x: col3, y: rowY, size: 9, font: fontBold });
    page.drawText(doc.receivedDate ? new Date(doc.receivedDate).toLocaleDateString('id-ID') : '-', { x: col4, y: rowY, size: 9, font: fontRegular });
    rowY -= 16;

    page.drawText("Asal / Pengirim:", { x: col1, y: rowY, size: 9, font: fontBold });
    page.drawText(`${doc.senderName || '-'} ${doc.senderOrg ? `(${doc.senderOrg})` : ''}`, { x: col2, y: rowY, size: 9, font: fontRegular });

    page.drawText("Tanggal Surat:", { x: col3, y: rowY, size: 9, font: fontBold });
    page.drawText(doc.date ? new Date(doc.date).toLocaleDateString('id-ID') : '-', { x: col4, y: rowY, size: 9, font: fontRegular });
    rowY -= 16;

    page.drawText("Perihal Surat:", { x: col1, y: rowY, size: 9, font: fontBold });
    const subjLines = wrapText(doc.subject || '-', contentWidth - 150, fontRegular, 9);
    subjLines.slice(0, 2).forEach(line => {
        page.drawText(line, { x: col2, y: rowY, size: 9, font: fontRegular });
        rowY -= 12;
    });

    y = boxTop - boxHeight - 20;

    // Section: Instruksi Disposisi Pimpinan
    page.drawText("INSTRUKSI / DISPOSISI PIMPINAN:", { x: margin, y, size: 10, font: fontBold });
    y -= 15;

    const instructionsList = [
        "Tindak Lanjuti Segera",
        "Tanggapi Tertulis",
        "Koordinasikan / Bahas Bersama",
        "Hadiri / Wakilkan",
        "Pelajari & Beri Pendapat",
        "Arsipkan / Untuk Diketahui"
    ];

    const halfW = contentWidth / 2;
    const latestDisp = (dispositions && dispositions.length > 0) ? dispositions[0] : null;
    const selectedInst = latestDisp?.instruction || '';

    instructionsList.forEach((inst, idx) => {
        const isLeft = idx % 2 === 0;
        const curX = isLeft ? margin + 10 : margin + halfW + 10;
        const curY = y - (Math.floor(idx / 2) * 16);
        
        const isChecked = selectedInst.toLowerCase().includes(inst.toLowerCase());
        page.drawRectangle({
            x: curX,
            y: curY,
            width: 10,
            height: 10,
            borderColor: rgb(0.3, 0.3, 0.3),
            borderWidth: 1,
            color: isChecked ? rgb(0.2, 0.6, 0.9) : rgb(1, 1, 1)
        });
        if (isChecked) {
            page.drawText("v", { x: curX + 2, y: curY + 1, size: 8, font: fontBold, color: rgb(1, 1, 1) });
        }
        page.drawText(inst, { x: curX + 16, y: curY + 1, size: 9, font: isChecked ? fontBold : fontRegular });
    });

    y -= (Math.ceil(instructionsList.length / 2) * 16) + 15;

    // Disposisi Details Table
    page.drawText("Daftar Disposisi & Penerima Tugas:", { x: margin, y, size: 10, font: fontBold });
    y -= 15;

    const tableTop = y;
    page.drawRectangle({
        x: margin,
        y: tableTop - 18,
        width: contentWidth,
        height: 18,
        color: rgb(0.93, 0.95, 0.98),
        borderColor: rgb(0.8, 0.85, 0.9),
        borderWidth: 1
    });

    page.drawText("No", { x: margin + 5, y: tableTop - 13, size: 8, font: fontBold });
    page.drawText("Diteruskan Kepada", { x: margin + 25, y: tableTop - 13, size: 8, font: fontBold });
    page.drawText("Instruksi & Catatan Pimpinan", { x: margin + 150, y: tableTop - 13, size: 8, font: fontBold });
    page.drawText("Batas Waktu", { x: margin + 340, y: tableTop - 13, size: 8, font: fontBold });
    page.drawText("Status / Paraf", { x: margin + 420, y: tableTop - 13, size: 8, font: fontBold });
    y = tableTop - 18;

    if (dispositions && dispositions.length > 0) {
        dispositions.forEach((d, idx) => {
            const rowH = 36;
            page.drawRectangle({
                x: margin,
                y: y - rowH,
                width: contentWidth,
                height: rowH,
                borderColor: rgb(0.85, 0.85, 0.85),
                borderWidth: 0.8
            });

            page.drawText(String(idx + 1), { x: margin + 5, y: y - 14, size: 8, font: fontRegular });
            page.drawText(d.toUser?.name || 'Staf', { x: margin + 25, y: y - 14, size: 8, font: fontBold });
            if (d.toUser?.position) {
                page.drawText(d.toUser.position, { x: margin + 25, y: y - 24, size: 7, font: fontRegular, color: rgb(0.4, 0.4, 0.4) });
            }

            page.drawText(`[${d.instruction}]`, { x: margin + 150, y: y - 14, size: 8, font: fontBold });
            const notesLines = wrapText(d.notes || '-', 180, fontRegular, 8);
            if (notesLines[0]) page.drawText(notesLines[0], { x: margin + 150, y: y - 24, size: 8, font: fontRegular });

            page.drawText(d.deadline ? new Date(d.deadline).toLocaleDateString('id-ID') : '-', { x: margin + 340, y: y - 14, size: 8, font: fontRegular });
            
            const isDone = d.status === 'COMPLETED';
            page.drawText(isDone ? '✓ SELESAI' : '⏳ PROSES', { 
                x: margin + 420, 
                y: y - 14, 
                size: 8, 
                font: fontBold, 
                color: isDone ? rgb(0.1, 0.6, 0.2) : rgb(0.8, 0.5, 0.1) 
            });

            y -= rowH;
        });
    } else {
        const rowH = 40;
        page.drawRectangle({
            x: margin,
            y: y - rowH,
            width: contentWidth,
            height: rowH,
            borderColor: rgb(0.85, 0.85, 0.85),
            borderWidth: 0.8
        });
        page.drawText("Belum ada disposisi yang diterbitkan untuk surat ini.", { x: margin + 20, y: y - 24, size: 9, font: fontItalic, color: rgb(0.5, 0.5, 0.5) });
        y -= rowH;
    }

    y -= 30;

    // Tanda Tangan Pimpinan
    const sigX = width - 200;
    page.drawText("Padang, " + new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }), { x: sigX, y, size: 9, font: fontRegular });
    y -= 14;
    page.drawText("Kepala Bidang Sarana,", { x: sigX, y, size: 9, font: fontBold });
    y -= 50;

    page.drawText("Ravi Kurnia", { x: sigX, y, size: 9, font: fontBold });
    y -= 12;
    page.drawText("Yayasan Dar el-Iman", { x: sigX, y, size: 8, font: fontRegular, color: rgb(0.4, 0.4, 0.4) });

    return await pdfDoc.save();
}

/**
 * GENERATE SURAT PERINTAH KERJA (SPK / VENDOR CONTRACT)
 */
async function generateSPKPDF(doc, setting) {
    const { pdfDoc, fontBold, fontRegular, fontItalic, width, height, margin } = await createBasePDF(setting);
    let page = pdfDoc.getPages()[0];
    const contentWidth = width - (2 * margin);
    let cursor = { y: height - 145 };

    await drawKopSurat(page, fontBold, fontRegular);

    const title = "SURAT PERINTAH KERJA (SPK)";
    const titleW = fontBold.widthOfTextAtSize(title, 14);
    page.drawText(title, { x: (width - titleW) / 2, y: cursor.y, size: 14, font: fontBold });
    cursor.y -= 2;
    page.drawLine({ start: { x: (width - titleW) / 2, y: cursor.y }, end: { x: (width + titleW) / 2, y: cursor.y }, thickness: 1.5 });
    cursor.y -= 15;

    if (doc.number) {
        const numberText = `Nomor: ${doc.number}`;
        const numWidth = fontRegular.widthOfTextAtSize(numberText, 11);
        page.drawText(numberText, { x: (width - numWidth) / 2, y: cursor.y, size: 11, font: fontRegular });
        cursor.y -= 25;
    }

    const content = typeof doc.content === 'string' ? JSON.parse(doc.content || '{}') : (doc.content || {});

    // Parties
    page.drawText("Yang bertanda tangan di bawah ini:", { x: margin, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 16;

    // PIHAK PERTAMA
    page.drawText("1. PIHAK PERTAMA (Pemberi Tugas):", { x: margin, y: cursor.y, size: 10, font: fontBold });
    cursor.y -= 14;
    page.drawText(`Nama        : ${doc.party1Name || 'Ravi Kurnia'}`, { x: margin + 15, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 14;
    page.drawText(`Jabatan     : ${doc.party1Title || 'Kepala Bidang Sarana'}`, { x: margin + 15, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 14;
    page.drawText(`Instansi    : ${doc.party1Org || 'Yayasan Dar el-Iman'}`, { x: margin + 15, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 18;

    // PIHAK KEDUA
    page.drawText("2. PIHAK KEDUA (Pelaksana / Vendor):", { x: margin, y: cursor.y, size: 10, font: fontBold });
    cursor.y -= 14;
    page.drawText(`Nama        : ${doc.party2Name || '....................'}`, { x: margin + 15, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 14;
    page.drawText(`Perusahaan  : ${doc.party2Org || '....................'}`, { x: margin + 15, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 14;
    page.drawText(`Alamat/Kontak : ${doc.party2Address || '....................'}`, { x: margin + 15, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 22;

    // Lingkup Pekerjaan & Detail SPK
    page.drawText("Pasal 1: Lingkup Pekerjaan & Nilai Kontrak", { x: margin, y: cursor.y, size: 10, font: fontBold });
    cursor.y -= 14;
    const bodyLines = wrapText(content.body || doc.subject || 'Pekerjaan sesuai dengan spesifikasi dan kesepakatan.', contentWidth, fontRegular, 10);
    bodyLines.forEach(l => {
        page.drawText(l, { x: margin, y: cursor.y, size: 10, font: fontRegular });
        cursor.y -= 14;
    });

    if (content.contractValue) {
        cursor.y -= 6;
        page.drawText(`Total Nilai Kontrak: Rp ${Number(content.contractValue).toLocaleString('id-ID')}`, { x: margin, y: cursor.y, size: 10, font: fontBold });
        cursor.y -= 14;
    }

    if (content.deadline) {
        page.drawText(`Jangka Waktu Penyelesaian: ${content.deadline}`, { x: margin, y: cursor.y, size: 10, font: fontRegular });
        cursor.y -= 14;
    }

    cursor.y -= 20;

    // Dual Signatures
    const halfWidth = contentWidth / 2;
    page.drawText("PIHAK KEDUA,", { x: margin + 20, y: cursor.y, size: 10, font: fontBold });
    page.drawText("PIHAK PERTAMA,", { x: margin + halfWidth + 20, y: cursor.y, size: 10, font: fontBold });
    cursor.y -= 65;

    page.drawText(doc.party2Name || '....................', { x: margin + 20, y: cursor.y, size: 10, font: fontBold });
    page.drawText(doc.signedBy?.name || doc.party1Name || 'Ravi Kurnia', { x: margin + halfWidth + 20, y: cursor.y, size: 10, font: fontBold });
    cursor.y -= 14;
    page.drawText(doc.party2Org || 'Pelaksana', { x: margin + 20, y: cursor.y, size: 9, font: fontRegular });
    page.drawText(doc.signedBy?.position || doc.party1Title || 'Kepala Bidang Sarana', { x: margin + halfWidth + 20, y: cursor.y, size: 9, font: fontRegular });

    return await pdfDoc.save();
}

/**
 * GENERATE BERITA ACARA KERUSAKAN / KEHILANGAN ASET
 */
async function generateBAKerusakanPDF(doc, setting) {
    const { pdfDoc, fontBold, fontRegular, fontItalic, width, height, margin } = await createBasePDF(setting);
    let page = pdfDoc.getPages()[0];
    const contentWidth = width - (2 * margin);
    let cursor = { y: height - 145 };

    await drawKopSurat(page, fontBold, fontRegular);

    const title = "BERITA ACARA KERUSAKAN / KEHILANGAN ASET";
    const titleW = fontBold.widthOfTextAtSize(title, 13);
    page.drawText(title, { x: (width - titleW) / 2, y: cursor.y, size: 13, font: fontBold });
    cursor.y -= 2;
    page.drawLine({ start: { x: (width - titleW) / 2, y: cursor.y }, end: { x: (width + titleW) / 2, y: cursor.y }, thickness: 1.5 });
    cursor.y -= 15;

    if (doc.number) {
        const numberText = `Nomor: ${doc.number}`;
        const numWidth = fontRegular.widthOfTextAtSize(numberText, 11);
        page.drawText(numberText, { x: (width - numWidth) / 2, y: cursor.y, size: 11, font: fontRegular });
        cursor.y -= 25;
    }

    const content = typeof doc.content === 'string' ? JSON.parse(doc.content || '{}') : (doc.content || {});

    page.drawText(`Pada hari ini, ${new Date(doc.date).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, kami yang bertanda tangan di bawah ini:`, { x: margin, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 16;

    page.drawText(`1. Nama Pelapor : ${doc.party2Name || '-' }`, { x: margin + 15, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 14;
    page.drawText(`   Unit / Bagian : ${doc.party2Org || '-' }`, { x: margin + 15, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 18;

    page.drawText("Menerangkan bahwa telah terjadi kerusakan/insiden pada sarana/aset sebagai berikut:", { x: margin, y: cursor.y, size: 10, font: fontRegular });
    cursor.y -= 16;

    const descLines = wrapText(content.body || doc.subject || '-', contentWidth, fontRegular, 10);
    descLines.forEach(l => {
        page.drawText(l, { x: margin, y: cursor.y, size: 10, font: fontRegular });
        cursor.y -= 14;
    });

    if (content.chronology) {
        cursor.y -= 8;
        page.drawText("Kronologi Kejadian:", { x: margin, y: cursor.y, size: 10, font: fontBold });
        cursor.y -= 14;
        const chronoLines = wrapText(content.chronology, contentWidth, fontRegular, 10);
        chronoLines.forEach(l => {
            page.drawText(l, { x: margin, y: cursor.y, size: 10, font: fontRegular });
            cursor.y -= 14;
        });
    }

    cursor.y -= 20;

    const halfWidth = contentWidth / 2;
    page.drawText("Pelapor,", { x: margin + 20, y: cursor.y, size: 10, font: fontBold });
    page.drawText("Mengetahui / Menyetujui,", { x: margin + halfWidth + 20, y: cursor.y, size: 10, font: fontBold });
    cursor.y -= 65;

    page.drawText(doc.party2Name || '....................', { x: margin + 20, y: cursor.y, size: 10, font: fontBold });
    page.drawText(doc.signedBy?.name || doc.party1Name || 'Ravi Kurnia', { x: margin + halfWidth + 20, y: cursor.y, size: 10, font: fontBold });
    cursor.y -= 14;
    page.drawText(doc.party2Org || 'Pelapor Unit', { x: margin + 20, y: cursor.y, size: 9, font: fontRegular });
    page.drawText(doc.signedBy?.position || doc.party1Title || 'Kepala Bidang Sarana', { x: margin + halfWidth + 20, y: cursor.y, size: 9, font: fontRegular });

    return await pdfDoc.save();
}

/**
 * Generate PDF for Surat Perintah Tugas Pengadaan (matching ProcurementAssignmentOrderModal)
 */
async function generateSuratPerintahPengadaanPDF(doc, setting) {
    let { pdfDoc, page, fontRegular, fontBold, fontItalic, margin, width, height, rgb } = await createBasePDF();
    const kopImages = await embedKopSuratImages(pdfDoc);
    const startY = drawKopSuratSync(page, fontBold, fontRegular, kopImages);

    const bottomMargin = 50;
    const checkPage = (needed = 30) => {
        if (y - needed < bottomMargin) {
            page = pdfDoc.addPage([595.28, 841.89]);
            y = drawKopSuratSync(page, fontBold, fontRegular, kopImages);
            return true;
        }
        return false;
    };

    let y = startY - 8;
    const centerX = width / 2;

    let order = {};
    try {
        order = typeof doc.content === 'string' ? JSON.parse(doc.content || '{}') : (doc.content || {});
    } catch (e) {
        order = {};
    }

    if (!order.assigneeSignature && doc.party2Signature) {
        order.assigneeSignature = doc.party2Signature;
        order.assigneeSignedAt = doc.party2SignedAt;
    }

    const orderNumber = order.orderNumber || doc.number || '-';
    const procurementCode = order.procurementCode || '-';
    const procurementTitle = sanitizeTextForWinAnsi(order.procurementTitle || 'Pengadaan Barang / Jasa');
    const unitName = sanitizeTextForWinAnsi(order.unitName || 'Unit Pemohon');
    const assignerName = sanitizeTextForWinAnsi(order.assigner?.name || doc.signedBy?.name || 'Kepala Bidang Sarana');
    const assignerPosition = sanitizeTextForWinAnsi(order.assigner?.position || 'Kepala Bidang Sarana');
    const assignerNiy = order.assigner?.nip || doc.signedBy?.nip || '-';
    const assigneeName = sanitizeTextForWinAnsi(order.assignee?.name || doc.party2Name || 'Petugas Pengadaan');
    const assigneePosition = sanitizeTextForWinAnsi(order.assignee?.position || doc.party2Title || 'Staf Pelaksana Pengadaan');
    const assigneeNiy = order.assignee?.nip || '-';
    const assignedItems = order.items || [];
    const notes = order.notes || '';

    const formatCurrency = (val) => {
        if (!val || isNaN(val)) return 'Rp 0';
        return `Rp ${Number(val).toLocaleString('id-ID')}`;
    };

    const totalEstimate = (assignedItems || []).reduce((acc, it) => {
        const p = parseFloat(it.estPrice || it.estimatedPrice || it.price || 0) || 0;
        const q = parseFloat(it.qty || it.quantity || 1) || 1;
        return acc + (p * q);
    }, 0);

    // Judul Surat
    const title = 'SURAT PERINTAH TUGAS PENGADAAN';
    const titleWidth = fontBold.widthOfTextAtSize(title, 13);
    page.drawText(title, { x: centerX - (titleWidth / 2), y, size: 13, font: fontBold });
    y -= 3;
    page.drawLine({ start: { x: centerX - (titleWidth / 2), y }, end: { x: centerX + (titleWidth / 2), y }, thickness: 1 });
    y -= 13;

    // Nomor
    const numText = `Nomor: ${orderNumber}`;
    const numWidth = fontBold.widthOfTextAtSize(numText, 10.5);
    page.drawText(numText, { x: centerX - (numWidth / 2), y, size: 10.5, font: fontBold });
    y -= 18;

    // Konsideran
    const preamble = `Menindaklanjuti permohonan pengadaan barang/jasa yang diajukan oleh ${unitName} dengan nomor registrasi ${procurementCode} perihal "${procurementTitle}", maka bersama ini:`;
    y = drawJustifiedText(page, preamble, margin + 20, y, width - (margin * 2) - 20, 10.5, fontRegular);
    y -= 10;

    // Pemberi Tugas
    page.drawText('Nama Pemberi Tugas', { x: margin, y, size: 10.5, font: fontBold });
    page.drawText(':', { x: margin + 120, y, size: 10.5, font: fontBold });
    page.drawText(assignerName, { x: margin + 130, y, size: 10.5, font: fontBold });
    y -= 14;
    page.drawText('Jabatan', { x: margin, y, size: 10.5, font: fontRegular });
    page.drawText(':', { x: margin + 120, y, size: 10.5, font: fontRegular });
    page.drawText(assignerPosition, { x: margin + 130, y, size: 10.5, font: fontRegular });
    y -= 16;

    // Penerima Perintah
    page.drawText('MEMBERIKAN PERINTAH KEPADA:', { x: margin, y, size: 10.5, font: fontBold });
    y -= 14;
    page.drawText('Nama Petugas', { x: margin, y, size: 10.5, font: fontBold });
    page.drawText(':', { x: margin + 120, y, size: 10.5, font: fontBold });
    page.drawText(assigneeName, { x: margin + 130, y, size: 10.5, font: fontBold });
    y -= 14;
    page.drawText('Jabatan', { x: margin, y, size: 10.5, font: fontRegular });
    page.drawText(':', { x: margin + 120, y, size: 10.5, font: fontRegular });
    page.drawText(assigneePosition, { x: margin + 130, y, size: 10.5, font: fontRegular });
    y -= 16;

    // Untuk
    page.drawText('UNTUK:', { x: margin, y, size: 10.5, font: fontBold });
    y -= 14;
    const task1 = '1. Melaksanakan survei perbandingan harga pasar, evaluasi vendor/penyedia terpercaya, dan proses pengadaan barang/jasa sesuai dengan rincian kebutuhan berikut:';
    y = drawJustifiedText(page, task1, margin + 10, y, width - (margin * 2) - 10, 10, fontRegular);
    y -= 8;

    // Table of Items
    const contentWidth = width - (margin * 2);
    const colW = { no: 24, name: 150, spec: 140, vol: 50, price: 65, total: 66 };
    const remainingW = contentWidth - (colW.no + colW.name + colW.vol + colW.price + colW.total);
    colW.spec = Math.max(100, remainingW);

    const tableX = margin;
    // Header row
    page.drawRectangle({ x: tableX, y: y - 5, width: contentWidth, height: 18, color: rgb(0.93, 0.94, 0.96) });
    page.drawRectangle({ x: tableX, y: y - 5, width: contentWidth, height: 18, borderColor: rgb(0, 0, 0), borderWidth: 0.5 });
    
    let curX = tableX;
    page.drawText('No', { x: curX + 6, y, size: 8.5, font: fontBold }); curX += colW.no;
    page.drawText('Nama Barang / Uraian', { x: curX + 5, y, size: 8.5, font: fontBold }); curX += colW.name;
    page.drawText('Spesifikasi', { x: curX + 5, y, size: 8.5, font: fontBold }); curX += colW.spec;
    page.drawText('Volume', { x: curX + 8, y, size: 8.5, font: fontBold }); curX += colW.vol;
    page.drawText('Est. Harga', { x: curX + 5, y, size: 8.5, font: fontBold }); curX += colW.price;
    page.drawText('Total Est.', { x: curX + 8, y, size: 8.5, font: fontBold });
    y -= 19;

    assignedItems.forEach((it, idx) => {
        checkPage(24);
        const qty = parseFloat(it.qty || it.quantity || 1) || 1;
        const price = parseFloat(it.estPrice || it.estimatedPrice || it.price || 0) || 0;
        const subtotal = qty * price;

        const rowH = 18;
        page.drawRectangle({ x: tableX, y: y - 4, width: contentWidth, height: rowH, borderColor: rgb(0, 0, 0), borderWidth: 0.5 });
        
        let cx = tableX;
        page.drawText(String(idx + 1), { x: cx + 8, y, size: 8.5, font: fontRegular }); cx += colW.no;
        page.drawText(sanitizeTextForWinAnsi((it.name || '-').substring(0, 28)), { x: cx + 5, y, size: 8.5, font: fontBold }); cx += colW.name;
        page.drawText(sanitizeTextForWinAnsi((it.spec || '-').substring(0, 30)), { x: cx + 5, y, size: 8, font: fontRegular }); cx += colW.spec;
        page.drawText(`${qty} ${sanitizeTextForWinAnsi(it.unit || 'Unit')}`, { x: cx + 5, y, size: 8.5, font: fontRegular }); cx += colW.vol;
        page.drawText(price > 0 ? formatCurrency(price) : '-', { x: cx + 5, y, size: 8, font: fontRegular }); cx += colW.price;
        page.drawText(subtotal > 0 ? formatCurrency(subtotal) : '-', { x: cx + 5, y, size: 8, font: fontBold });
        y -= rowH;
    });

    if (totalEstimate > 0) {
        checkPage(20);
        page.drawRectangle({ x: tableX, y: y - 4, width: contentWidth, height: 18, color: rgb(0.97, 0.98, 0.99), borderColor: rgb(0, 0, 0), borderWidth: 0.5 });
        page.drawText('Total Perkiraan Biaya Pengadaan:', { x: tableX + contentWidth - colW.total - 160, y, size: 8.5, font: fontBold });
        page.drawText(formatCurrency(totalEstimate), { x: tableX + contentWidth - colW.total + 5, y, size: 8.5, font: fontBold });
        y -= 22;
    } else {
        y -= 10;
    }

    // Additional instructions
    checkPage(60);
    const instr2 = '2. Menginput sekurang-kurangnya vendor pembanding (jika dibutuhkan) serta harga penawaran resmi sesuai SOP.';
    const instr3 = '3. Menjaga kesesuaian mutu, spesifikasi, kuantitas barang, dan serah terima barang (BAST) bersama pemohon.';
    const instr4 = '4. Melaporkan seluruh tahapan pelaksanaan tugas kepada Kepala Bidang Sarana.';
    y = drawJustifiedText(page, instr2, margin + 10, y, width - (margin * 2) - 10, 9.5, fontRegular); y -= 4;
    y = drawJustifiedText(page, instr3, margin + 10, y, width - (margin * 2) - 10, 9.5, fontRegular); y -= 4;
    y = drawJustifiedText(page, instr4, margin + 10, y, width - (margin * 2) - 10, 9.5, fontRegular); y -= 8;

    // Catatan Khusus
    if (notes) {
        checkPage(30);
        page.drawText(`Catatan / Instruksi Khusus: ${sanitizeTextForWinAnsi(notes)}`, { x: margin, y, size: 9, font: fontItalic, maxWidth: contentWidth });
        y -= 14;
    }

    // Penutup
    checkPage(40);
    const closing = 'Surat perintah ini berlaku sejak tanggal diterbitkan hingga proses serah terima pengadaan barang/jasa selesai dilaksanakan dengan penuh rasa tanggung jawab dan amanah.';
    y = drawJustifiedText(page, closing, margin + 20, y, width - (margin * 2) - 20, 9.5, fontRegular);
    y -= 14;

    // Tanggal & Tanda Tangan
    checkPage(120);
    const dateObj = new Date(order.createdAt || doc.date || Date.now());
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const formattedDate = `${dateObj.getDate()} ${months[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
    
    page.drawText(`Padang, ${formattedDate}`, { x: width - margin - 150, y, size: 10, font: fontRegular });
    y -= 16;

    const col1X = margin + 30;
    const col2X = width - margin - 180;

    page.drawText('Penerima Perintah,', { x: col1X, y, size: 10, font: fontBold });
    page.drawText('Pemberi Perintah,', { x: col2X, y, size: 10, font: fontBold });
    y -= 12;
    page.drawText('Petugas Pengadaan', { x: col1X, y, size: 9, font: fontRegular });
    page.drawText(assignerPosition, { x: col2X, y, size: 9, font: fontRegular });
    y -= 55;

    // Draw Assignee Signature if exists
    const assigneeSig = order.assigneeSignature || doc.party2Signature;
    if (assigneeSig && assigneeSig.startsWith('data:')) {
        try {
            const sigBase64 = assigneeSig.replace(/^data:image\/\w+;base64,/, '');
            const sigImg = await pdfDoc.embedPng(Buffer.from(sigBase64, 'base64'));
            page.drawImage(sigImg, { x: col1X - 5, y: y, width: 90, height: 45 });
        } catch (sigErr) {
            console.error('Assignee sig embed error:', sigErr);
        }
    }

    // Draw Assigner Digital QR Signature
    await drawDigitalSignature(page, doc, col2X, y - 5, 55);

    y -= 12;
    page.drawText(assigneeName, { x: col1X, y, size: 10, font: fontBold });
    page.drawText(assignerName, { x: col2X, y, size: 10, font: fontBold });
    y -= 11;
    page.drawText(`NIY. ${assigneeNiy}`, { x: col1X, y, size: 9, font: fontRegular });
    page.drawText(`NIY. ${assignerNiy}`, { x: col2X, y, size: 9, font: fontRegular });

    return await pdfDoc.save();
}

function splitMarkdownTableRow(line) {
    let trimmed = String(line || '').trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
        trimmed = trimmed.slice(0, -1);
    }
    const cells = [];
    let current = '';
    for (let i = 0; i < trimmed.length; i++) {
        if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
            current += '|';
            i++;
        } else if (trimmed[i] === '|') {
            cells.push(current.trim());
            current = '';
        } else {
            current += trimmed[i];
        }
    }
    cells.push(current.trim());
    return cells;
}

function isMarkdownTableSeparator(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
    const cells = splitMarkdownTableRow(trimmed);
    return cells.length >= 2 && cells.every(c => /^:?-+:?$/.test(c));
}

function parseTableAlignments(separatorLine) {
    return splitMarkdownTableRow(separatorLine).map(cell => {
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        return 'left';
    });
}

function stripInlineMarkdown(text) {
    return String(text || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/\*\*([^*\n]+)\*\*/g, '$1')
        .replace(/__([^_\n]+)__/g, '$1')
        .replace(/`([^`\n]+)`/g, '$1')
        .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '$1')
        .replace(/(^|[\s([{"'])_([^_\n]+)_(?=$|[\s)\]}"'.,;:!?])/g, '$1$2');
}

function wrapCellText(text, maxWidth, font, size) {
    const safeText = sanitizeTextForWinAnsi(stripInlineMarkdown(text));
    const paragraphs = safeText.split('\n');
    const allLines = [];
    const usableWidth = Math.max(12, maxWidth);

    const pushLongToken = (token) => {
        const segments = token.split(/(?<=[/-])/).filter(Boolean);
        let buf = '';
        const chunks = segments.length > 1 ? segments : [token];
        for (const chunk of chunks) {
            if (font.widthOfTextAtSize(buf + chunk, size) <= usableWidth) {
                buf += chunk;
            } else {
                if (buf) {
                    allLines.push(buf);
                    buf = '';
                }
                if (font.widthOfTextAtSize(chunk, size) <= usableWidth) {
                    buf = chunk;
                } else {
                    for (const ch of chunk) {
                        if (buf && font.widthOfTextAtSize(buf + ch, size) > usableWidth) {
                            allLines.push(buf);
                            buf = ch;
                        } else {
                            buf += ch;
                        }
                    }
                }
            }
        }
        if (buf) allLines.push(buf);
    };

    for (const para of paragraphs) {
        const words = para.trim().split(/\s+/).filter(Boolean);
        if (words.length === 0) {
            allLines.push('');
            continue;
        }
        let current = '';
        for (const word of words) {
            const candidate = current ? `${current} ${word}` : word;
            if (font.widthOfTextAtSize(candidate, size) <= usableWidth) {
                current = candidate;
            } else {
                if (current) allLines.push(current);
                if (font.widthOfTextAtSize(word, size) <= usableWidth) {
                    current = word;
                } else {
                    pushLongToken(word);
                    current = '';
                }
            }
        }
        if (current) allLines.push(current);
    }

    return allLines.length > 0 ? allLines : [''];
}

function computeTableColWidths(headers, rows, totalWidth) {
    const colCount = headers.length;
    if (colCount === 0) return [];
    const weights = new Array(colCount).fill(0);
    const isNarrowIndexCol = new Array(colCount).fill(false);

    for (let c = 0; c < colCount; c++) {
        const hClean = stripInlineMarkdown(headers[c] || '').trim().toLowerCase();
        const maxCellLen = rows.reduce((m, r) => Math.max(m, stripInlineMarkdown(r[c] || '').trim().length), 0);
        if (['no', 'no.', '#'].includes(hClean) && maxCellLen <= 5) {
            isNarrowIndexCol[c] = true;
        } else {
            const avgLen = rows.length
                ? rows.reduce((s, r) => s + stripInlineMarkdown(r[c] || '').trim().length, 0) / rows.length
                : hClean.length;
            weights[c] = Math.max(8, Math.min(48, Math.max(hClean.length * 1.15, (maxCellLen * 0.55) + (avgLen * 0.45))));
        }
    }

    const widths = new Array(colCount).fill(0);
    let fixedSum = 0;
    let weightSum = 0;
    for (let c = 0; c < colCount; c++) {
        if (isNarrowIndexCol[c]) {
            widths[c] = 30;
            fixedSum += 30;
        } else {
            weightSum += weights[c];
        }
    }

    const remainingWidth = Math.max(40, totalWidth - fixedSum);
    const minFlexW = colCount >= 6 ? 48 : 58;
    const flexCount = isNarrowIndexCol.filter(x => !x).length;

    if (flexCount > 0 && remainingWidth > minFlexW * flexCount) {
        let allocated = 0;
        for (let c = 0; c < colCount; c++) {
            if (!isNarrowIndexCol[c]) {
                widths[c] = Math.max(minFlexW, (weights[c] / (weightSum || flexCount)) * remainingWidth);
                allocated += widths[c];
            }
        }
        const scale = remainingWidth / allocated;
        for (let c = 0; c < colCount; c++) {
            if (!isNarrowIndexCol[c]) {
                widths[c] *= scale;
            }
        }
    } else if (flexCount > 0) {
        const equalFlex = remainingWidth / flexCount;
        for (let c = 0; c < colCount; c++) {
            if (!isNarrowIndexCol[c]) widths[c] = equalFlex;
        }
    } else {
        const eq = totalWidth / colCount;
        for (let c = 0; c < colCount; c++) widths[c] = eq;
    }

    return widths;
}

/**
 * Generate branded internal PDF for Kantor AI outputs (Laporan Supervisi, SOP, Aturan, Surat).
 */
async function generateAiOfficeDocumentPDF(item, config = {}) {
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
    const images = await embedKopSuratImages(pdfDoc);

    const pageWidth = 595.28; // A4
    const pageHeight = 841.89;
    const margin = 45;
    const bottomMargin = 52;
    const contentWidth = pageWidth - (margin * 2);

    const drawFooter = (p, pageNum) => {
        const footerText = sanitizeTextForWinAnsi(
            `Dokumen Internal Kantor AI -- Bidang Sarana Yayasan Dar el-Iman | Belum dipublikasikan ke E-Office | Hal. ${pageNum}`
        );
        p.drawLine({
            start: { x: margin, y: 36 },
            end: { x: pageWidth - margin, y: 36 },
            thickness: 0.5,
            color: rgb(0.82, 0.85, 0.89)
        });
        p.drawText(footerText, {
            x: margin,
            y: 23,
            size: 7.5,
            font: fontItalic,
            color: rgb(0.45, 0.48, 0.54)
        });
    };

    let pageCount = 1;
    let page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = drawKopSuratSync(page, fontBold, fontRegular, images);
    drawFooter(page, pageCount);

    const addNewPage = () => {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        pageCount += 1;
        y = pageHeight - 45;
        drawFooter(page, pageCount);
    };

    const ensureSpace = (needed = 24) => {
        if (y - needed < bottomMargin) {
            addNewPage();
        }
    };

    // Badge header
    const badgeLabel = sanitizeTextForWinAnsi(`KANTOR AI -- INTERNAL ${String(item.status || 'DRAFT').toUpperCase()}`);
    page.drawRectangle({
        x: margin,
        y: y - 16,
        width: 230,
        height: 18,
        color: rgb(0.93, 0.96, 1)
    });
    page.drawText(badgeLabel, {
        x: margin + 8,
        y: y - 11,
        size: 8.5,
        font: fontBold,
        color: rgb(0.12, 0.35, 0.72)
    });
    y -= 28;

    // Document Title
    const cleanTitle = sanitizeTextForWinAnsi(item.title || 'Dokumen Kantor AI');
    const titleLines = wrapText(cleanTitle, contentWidth, fontBold, 13.5);
    for (const line of titleLines) {
        ensureSpace(20);
        page.drawText(line, { x: margin, y, size: 13.5, font: fontBold, color: rgb(0.09, 0.14, 0.22) });
        y -= 17;
    }
    y -= 4;

    // Metadata box
    const staffLabel = item.staffRole === 'SUPERVISI'
        ? (config.supervisorName || 'Staf Supervisi AI')
        : (config.adminStaffName || 'Staf Administrasi AI');
    const metaText = sanitizeTextForWinAnsi(
        `Kode: ${item.code || '-'}   |   Kategori: ${item.category || '-'}   |   Bidang: ${item.domain || 'Umum'}   |   Tanggal: ${item.outputDate || '-'}   |   Penyusun: ${staffLabel}`
    );
    const metaLines = wrapText(metaText, contentWidth - 16, fontRegular, 8.5);
    const boxHeight = (metaLines.length * 12) + 12;
    ensureSpace(boxHeight + 12);
    page.drawRectangle({
        x: margin,
        y: y - boxHeight + 6,
        width: contentWidth,
        height: boxHeight,
        color: rgb(0.97, 0.98, 0.99),
        borderColor: rgb(0.86, 0.89, 0.93),
        borderWidth: 0.8
    });
    let metaY = y - 8;
    for (const mLine of metaLines) {
        page.drawText(mLine, { x: margin + 8, y: metaY, size: 8.5, font: fontRegular, color: rgb(0.28, 0.33, 0.41) });
        metaY -= 12;
    }
    y -= boxHeight + 10;

    const drawMarkdownTable = (headers, alignments, rows) => {
        const colCount = headers.length;
        if (colCount === 0) return;

        const colWidths = computeTableColWidths(headers, rows, contentWidth);
        const tableFontSize = colCount >= 6 ? 7.8 : colCount === 5 ? 8.2 : 8.6;
        const cellPadX = 5;
        const cellPadY = 4;
        const rowLineHeight = tableFontSize + 3.2;

        const indexFlags = headers.map((h, c) =>
            ['no', 'no.', '#'].includes(stripInlineMarkdown(h || '').trim().toLowerCase()) &&
            rows.every(r => stripInlineMarkdown(r[c] || '').trim().length <= 5)
        );

        const measureRow = (cells, isHeader) => {
            const rowFont = isHeader ? fontBold : fontRegular;
            const wrappedCols = colWidths.map((colW, c) =>
                wrapCellText(cells[c] || '', Math.max(12, colW - (cellPadX * 2)), rowFont, tableFontSize)
            );
            const maxLines = Math.max(1, ...wrappedCols.map(lines => lines.length));
            const rowHeight = (maxLines * rowLineHeight) + (cellPadY * 2);
            return { wrappedCols, rowHeight };
        };

        const drawMeasuredRow = (measured, isHeader, rowIndex = 0) => {
            const { wrappedCols, rowHeight } = measured;
            const rowFont = isHeader ? fontBold : fontRegular;
            const bgColor = isHeader
                ? rgb(0.91, 0.94, 0.98)
                : (rowIndex % 2 === 1 ? rgb(0.985, 0.99, 0.998) : rgb(1, 1, 1));
            const borderColor = isHeader ? rgb(0.75, 0.8, 0.87) : rgb(0.8, 0.84, 0.89);
            const borderWidth = isHeader ? 0.6 : 0.5;
            const textColor = isHeader ? rgb(0.08, 0.2, 0.38) : rgb(0.14, 0.17, 0.22);

            let colX = margin;
            for (let c = 0; c < colWidths.length; c++) {
                const colW = colWidths[c];
                page.drawRectangle({
                    x: colX,
                    y: y - rowHeight,
                    width: colW,
                    height: rowHeight,
                    color: bgColor,
                    borderColor,
                    borderWidth
                });

                const lines = wrappedCols[c] || [''];
                const topTextY = y - cellPadY - tableFontSize + 1.5;
                let align = alignments[c] || 'left';
                if (align === 'left' && indexFlags[c]) align = 'center';

                lines.forEach((lineText, lineIdx) => {
                    if (!lineText) return;
                    const textW = rowFont.widthOfTextAtSize(lineText, tableFontSize);
                    let textX = colX + cellPadX;
                    if (align === 'center') {
                        textX = colX + Math.max(cellPadX, (colW - textW) / 2);
                    } else if (align === 'right') {
                        textX = colX + Math.max(cellPadX, colW - cellPadX - textW);
                    }
                    page.drawText(lineText, {
                        x: textX,
                        y: topTextY - (lineIdx * rowLineHeight),
                        size: tableFontSize,
                        font: rowFont,
                        color: textColor
                    });
                });
                colX += colW;
            }
            y -= rowHeight;
        };

        const headerMeasured = measureRow(headers, true);
        const firstBodyMeasured = rows.length > 0 ? measureRow(rows[0], false) : null;
        const neededToStart = headerMeasured.rowHeight + (firstBodyMeasured ? firstBodyMeasured.rowHeight : 0);
        if (y - Math.min(neededToStart, 180) < bottomMargin) {
            addNewPage();
        }

        y -= 3;
        drawMeasuredRow(headerMeasured, true, 0);

        for (let rIdx = 0; rIdx < rows.length; rIdx++) {
            const measured = rIdx === 0 && firstBodyMeasured ? firstBodyMeasured : measureRow(rows[rIdx], false);
            if (y - measured.rowHeight < bottomMargin) {
                addNewPage();
                drawMeasuredRow(headerMeasured, true, 0);
            }
            drawMeasuredRow(measured, false, rIdx);
        }
        y -= 8;
    };

    // Render Markdown-style body cleanly
    const rawBody = String(item.content || item.brief || item.rationale || 'Belum ada isi dokumen.');
    const rawLines = rawBody.split(/\r?\n/);

    for (let i = 0; i < rawLines.length; i++) {
        const trimmed = rawLines[i].trim();
        if (!trimmed) {
            y -= 7;
            continue;
        }
        if (trimmed.startsWith('```')) {
            continue;
        }
        if (trimmed === '---' || trimmed === '***') {
            ensureSpace(14);
            page.drawLine({
                start: { x: margin, y: y - 2 },
                end: { x: pageWidth - margin, y: y - 2 },
                thickness: 0.6,
                color: rgb(0.82, 0.85, 0.89)
            });
            y -= 10;
            continue;
        }

        // Detect Markdown pipe table: header row + separator row (e.g. | :-- | :--- |)
        if (trimmed.includes('|') && i + 1 < rawLines.length && isMarkdownTableSeparator(rawLines[i + 1])) {
            const headers = splitMarkdownTableRow(trimmed);
            const alignments = parseTableAlignments(rawLines[i + 1]);
            const rows = [];
            let j = i + 2;
            while (j < rawLines.length) {
                const rowLine = rawLines[j].trim();
                if (!rowLine || !rowLine.includes('|') || rowLine.startsWith('#') || isMarkdownTableSeparator(rowLine)) {
                    break;
                }
                const cells = splitMarkdownTableRow(rowLine);
                while (cells.length < headers.length) cells.push('');
                if (cells.length > headers.length) cells.length = headers.length;
                rows.push(cells);
                j += 1;
            }
            drawMarkdownTable(headers, alignments, rows);
            i = j - 1;
            continue;
        }

        let font = fontRegular;
        let size = 9.8;
        let lineHeight = 13.5;
        let xOffset = 0;
        let color = rgb(0.14, 0.17, 0.22);
        let text = trimmed;

        if (text.startsWith('#### ')) {
            text = text.slice(5);
            font = fontBold;
            size = 10.0;
            lineHeight = 14;
            y -= 3;
            color = rgb(0.15, 0.25, 0.4);
        } else if (text.startsWith('### ')) {
            text = text.slice(4);
            font = fontBold;
            size = 10.5;
            lineHeight = 15;
            y -= 4;
            color = rgb(0.12, 0.25, 0.45);
        } else if (text.startsWith('## ')) {
            text = text.slice(3);
            font = fontBold;
            size = 11.2;
            lineHeight = 16;
            y -= 6;
            color = rgb(0.08, 0.2, 0.38);
        } else if (text.startsWith('# ')) {
            text = text.slice(2);
            font = fontBold;
            size = 12.2;
            lineHeight = 17;
            y -= 6;
            color = rgb(0.06, 0.15, 0.3);
        } else if (text.startsWith('> ')) {
            text = text.slice(2);
            font = fontItalic;
            xOffset = 10;
            color = rgb(0.3, 0.35, 0.42);
        } else if (/^[-*]\s+/.test(text)) {
            text = `- ${text.replace(/^[-*]\s+/, '')}`;
            xOffset = 10;
        } else if (/^\d+\.\s+/.test(text)) {
            xOffset = 10;
        }

        text = stripInlineMarkdown(text);

        const safeLine = sanitizeTextForWinAnsi(text);
        const wrapped = wrapText(safeLine, contentWidth - xOffset, font, size);
        for (const wLine of wrapped) {
            ensureSpace(lineHeight + 4);
            if (wLine) {
                page.drawText(wLine, { x: margin + xOffset, y, size, font, color });
            }
            y -= lineHeight;
        }
    }

    return await pdfDoc.save();
}

module.exports = {
    generateVerificationQR,
    generateSuratPDF,
    generateBASTMouPDF,
    generateBastPDF,
    generateSuratTugasPDF,
    generateSuratPerintahPengadaanPDF,
    generateSuratPesananPDF,
    generateInvoicePDF,
    generateSuratEdaranPDF,
    generateKeputusanPDF,
    generatePemberitahuanPDF,
    generateSuratUmumPDF,
    generateSuratLainnyaPDF,
    generateBeritaAcaraKunjunganPDF,
    generateDispositionSheetPDF,
    generateSPKPDF,
    generateBAKerusakanPDF,
    generateAiOfficeDocumentPDF
};
