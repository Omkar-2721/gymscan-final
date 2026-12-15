/**
 * Client-side GymScan Supplement Safety Report Generator
 * Uses lazy-loaded jsPDF, jspdf-autotable, and qrcode (zero bloat on main app bundle).
 * Keeps buildShareableReportUrl, readSharedReportFromUrl, generateScanReportPdfBytes,
 * and downloadScanReportPDF exports stable across ResultPage, HistoryPage, SavedPage & tests.
 */

import { BANNED_LIST_DISCLAIMER, evaluateWadaCompliance } from '../data/bannedSubstances.js';
import { normalizeResult } from '../scan/resultSchema.js';

function pdfText(value, fallback = 'Unknown') {
  if (value === null || value === undefined) return fallback;
  const raw = String(value).trim();
  if (!raw || /^n\/?a$/i.test(raw) || /^undefined$/i.test(raw) || /^null$/i.test(raw)) {
    return fallback;
  }
  const normalized = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2192/g, '->')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u20B9/g, 'INR ')
    .replace(/\u2022/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized || fallback;
}

function unknownIfMissing(val) {
  if (val === null || val === undefined) return 'Unknown';
  const s = String(val).trim();
  if (!s || /^unknown$/i.test(s) || /^n\/?a$/i.test(s) || /^undefined$/i.test(s)) return 'Unknown';
  return pdfText(s, 'Unknown');
}

export function buildPdfFilename(scanResult) {
  const rawName = pdfText(scanResult?.name, 'Unknown-Product');
  const sanitized =
    rawName
      .replace(/[^a-zA-Z0-9\s_-]+/g, '')
      .trim()
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'Unknown-Product';
  const dt = new Date(scanResult?.scannedAt || Date.now());
  const yyyyMmDd = Number.isNaN(dt.getTime())
    ? new Date().toISOString().slice(0, 10)
    : dt.toISOString().slice(0, 10);
  return `GymScan-Report-${sanitized}-${yyyyMmDd}.pdf`;
}

function getSemanticPalette(badge) {
  switch (String(badge || '').toUpperCase()) {
    case 'BANNED':
    case 'MISLEADING':
      return { bg: [254, 226, 226], text: [185, 28, 28], border: [239, 68, 68] };
    case 'AVOID':
      return { bg: [255, 237, 213], text: [194, 65, 12], border: [249, 115, 22] };
    case 'CAUTION':
    case 'SUSPICIOUS':
    case 'UNVERIFIED':
      return { bg: [254, 243, 199], text: [180, 83, 9], border: [245, 158, 11] };
    case 'UNRECOGNIZED':
      return { bg: [241, 245, 249], text: [71, 85, 105], border: [148, 163, 184] };
    default:
      return { bg: [209, 250, 229], text: [4, 120, 87], border: [16, 185, 129] };
  }
}

function resolveVerdictMeta(scanResult) {
  const isBlocked = Boolean(scanResult?.scoreBlocked || scanResult?.purityScore == null);
  const bannedCount = (scanResult?.bannedSubstancesDetected || []).length;
  const isBanned = bannedCount > 0 || Boolean(scanResult?.flags?.bannedSubstances);
  const score = Number(scanResult?.purityScore ?? 0);

  if (isBlocked) {
    return {
      isBlocked: true,
      label: 'NOT ENOUGH DATA',
      rgb: [217, 119, 6],
      bg: [254, 243, 199],
      summary:
        'Not enough verified ingredients or nutrition data were read from the label to calculate a safety score.',
    };
  }
  if (isBanned) {
    return {
      isBlocked: false,
      label: 'BANNED',
      rgb: [220, 38, 38],
      bg: [254, 226, 226],
      summary: 'Contains WADA-prohibited or severe stimulant compound(s); purity score capped at <=20.',
    };
  }
  if (score >= 80) {
    return {
      isBlocked: false,
      label: 'EXCELLENT',
      rgb: [5, 150, 105],
      bg: [209, 250, 229],
      summary: 'Transparent high-purity supplement formulation with clean intact protein markers.',
    };
  }
  if (score >= 65) {
    return {
      isBlocked: false,
      label: 'GOOD',
      rgb: [13, 148, 136],
      bg: [204, 251, 241],
      summary: 'Generally acceptable formulation; inspect minor caution sweeteners or emulsifiers.',
    };
  }
  if (score >= 50) {
    return {
      isBlocked: false,
      label: 'CAUTION',
      rgb: [217, 119, 6],
      bg: [254, 243, 199],
      summary: 'Mixed purity due to artificial additives, unrecognized compounds, or missing disclosures.',
    };
  }
  return {
    isBlocked: false,
    label: 'AVOID',
    rgb: [234, 88, 12],
    bg: [255, 237, 213],
    summary: 'Low purity profile caused by fillers, sugar load, or suspected amino-spiking markers.',
  };
}

function drawArcStroke(doc, cx, cy, radius, startDeg, endDeg, rgb, lineWidth = 3.2) {
  const stepDeg = 6;
  const steps = Math.max(2, Math.ceil(Math.abs(endDeg - startDeg) / stepDeg));
  doc.setDrawColor(...rgb);
  doc.setLineWidth(lineWidth);
  for (let i = 0; i < steps; i++) {
    const a1 = ((startDeg + (endDeg - startDeg) * (i / steps)) * Math.PI) / 180;
    const a2 = ((startDeg + (endDeg - startDeg) * ((i + 1) / steps)) * Math.PI) / 180;
    doc.line(
      cx + radius * Math.cos(a1),
      cy + radius * Math.sin(a1),
      cx + radius * Math.cos(a2),
      cy + radius * Math.sin(a2)
    );
  }
}

function drawVectorBrandMark(doc, x, y) {
  // Emerald shield / dumbbell mark
  doc.setFillColor(16, 185, 129);
  doc.roundedRect(x, y, 12, 12, 2.5, 2.5, 'F');
  doc.setDrawColor(9, 9, 11);
  doc.setLineWidth(1.2);
  doc.line(x + 2.5, y + 6, x + 9.5, y + 6);
  doc.setFillColor(9, 9, 11);
  doc.roundedRect(x + 2.2, y + 3.5, 1.8, 5, 0.5, 0.5, 'F');
  doc.roundedRect(x + 8.0, y + 3.5, 1.8, 5, 0.5, 0.5, 'F');
}

async function buildJsPdfDocument(rawScanResult = {}) {
  const scanResult = normalizeResult(rawScanResult || {});
  const [jspdfMod, autoTableMod, qrMod] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    import('qrcode'),
  ]);
  const JsPDF = jspdfMod.jsPDF || jspdfMod.default;
  const autoTable = autoTableMod.default || autoTableMod.autoTable;
  const QRCode = qrMod.default || qrMod;

  const doc = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentW = pageW - marginX * 2;
  const bottomLimit = pageH - 22;
  let y = 14;

  const ensureSpace = (neededMm) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = 18;
    }
  };

  const drawSectionHeading = (title) => {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfText(title, 'Section'), marginX, y);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.line(marginX, y + 2, pageW - marginX, y + 2);
    y += 7;
  };

  const drawChip = (label, bx, by, palette) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    const w = doc.getTextWidth(label) + 7;
    doc.setFillColor(...palette.bg);
    doc.setDrawColor(...palette.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(bx, by, w, 6, 1.5, 1.5, 'FD');
    doc.setTextColor(...palette.text);
    doc.text(label, bx + 3.5, by + 4.1);
    return w;
  };

  // --- 1. COVER / HEADER BAND ---
  doc.setFillColor(9, 9, 11);
  doc.rect(0, 0, pageW, 30, 'F');
  doc.setFillColor(16, 185, 129);
  doc.rect(0, 30, pageW, 1.4, 'F');

  drawVectorBrandMark(doc, marginX, 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(255, 255, 255);
  doc.text('Supplement Safety Report', marginX + 16, 13);

  const reportId = pdfText(scanResult?.id, `GS-${Date.now().toString(36).toUpperCase()}`);
  const scanDt = new Date(scanResult?.scannedAt || Date.now());
  const dateLabel = Number.isNaN(scanDt.getTime())
    ? new Date().toISOString().slice(0, 16).replace('T', ' ')
    : `${scanDt.toISOString().slice(0, 10)} ${scanDt.toTimeString().slice(0, 5)}`;
  const engineUsed = pdfText(
    scanResult?.ocrEngineUsed || scanResult?.debugInfo?.engineUsed,
    'tesseract.js'
  );
  const mlBadge = scanResult?.mlPowered ? ' + ML Ensemble' : '';

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Report ID: ${reportId.slice(0, 34)}  |  Date: ${dateLabel}  |  Engine: ${engineUsed}${mlBadge}`,
    marginX + 16,
    20.5
  );

  y = 38;

  // --- 2. PRODUCT BLOCK + THUMBNAIL + QR CODE ---
  let qrDataUrl = null;
  try {
    const shareUrl = buildShareableReportUrl(scanResult);
    qrDataUrl = await QRCode.toDataURL(shareUrl, {
      width: 160,
      margin: 1,
      color: { dark: '#09090b', light: '#ffffff' },
    });
  } catch {
    qrDataUrl = null;
  }

  const productBlockH = 34;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, y, contentW, productBlockH, 2.5, 2.5, 'FD');

  let textLeftX = marginX + 4;
  const thumbData = scanResult?.thumbnailUrl;
  if (typeof thumbData === 'string' && /^data:image\/(png|jpe?g);base64,/i.test(thumbData)) {
    try {
      const fmt = /image\/png/i.test(thumbData) ? 'PNG' : 'JPEG';
      doc.addImage(thumbData, fmt, marginX + 3.5, y + 3.5, 25, 27, undefined, 'FAST');
      doc.setDrawColor(203, 213, 225);
      doc.rect(marginX + 3.5, y + 3.5, 25, 27);
      textLeftX = marginX + 32;
    } catch {
      textLeftX = marginX + 4;
    }
  }

  const qrBoxW = qrDataUrl ? 29 : 0;
  const infoMaxW = pageW - marginX - qrBoxW - textLeftX - 4;

  const productName = pdfText(scanResult?.name, 'Unknown product');
  const brand = unknownIfMissing(scanResult?.brand);
  const category = unknownIfMissing(scanResult?.category);
  const servingSize = unknownIfMissing(scanResult?.servingSize);
  const nameSource = unknownIfMissing(scanResult?.nameSource);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  const nameLines = doc.splitTextToSize(productName, infoMaxW).slice(0, 2);
  doc.text(nameLines, textLeftX, y + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const metaY = y + 8 + nameLines.length * 4.8 + 1;
  doc.text(`Brand: ${brand}   |   Category: ${category}`, textLeftX, metaY, { maxWidth: infoMaxW });
  doc.text(
    `Serving Size: ${servingSize}   |   Name Source: ${nameSource}`,
    textLeftX,
    metaY + 5,
    { maxWidth: infoMaxW }
  );

  if (qrDataUrl) {
    const qx = pageW - marginX - 28;
    doc.addImage(qrDataUrl, 'PNG', qx, y + 2.5, 24, 24, undefined, 'FAST');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    doc.setTextColor(100, 116, 139);
    doc.text('SCAN QR TO SHARE', qx + 12, y + 30.2, { align: 'center' });
  }

  y += productBlockH + 6;

  // --- 3. SCORE GAUGE OR NOT ENOUGH DATA STATUS ---
  const vMeta = resolveVerdictMeta(scanResult);
  const ings = Array.isArray(scanResult?.ingredientsList) ? scanResult.ingredientsList : [];
  const ingredientsAnalyzed = ings.length > 0;
  const gaugeBoxH = 38;
  ensureSpace(gaugeBoxH + 6);

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.roundedRect(marginX, y, contentW, gaugeBoxH, 2.5, 2.5, 'FD');

  if (vMeta.isBlocked) {
    // Do NOT draw a circular score ring or GOOD badge when data is insufficient
    doc.setFillColor(...vMeta.bg);
    doc.setDrawColor(...vMeta.rgb);
    doc.setLineWidth(0.5);
    doc.roundedRect(marginX + 5, y + 6, 30, 26, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...vMeta.rgb);
    doc.text('NOT ENOUGH', marginX + 20, y + 17.5, { align: 'center' });
    doc.text('DATA', marginX + 20, y + 22.5, { align: 'center' });
  } else {
    const cx = marginX + 20;
    const cy = y + 19;
    const r = 13.5;

    drawArcStroke(doc, cx, cy, r, 0, 360, [226, 232, 240], 3.2);
    const gaugePct = Math.max(4, Math.min(100, Number(scanResult?.purityScore ?? 0)));
    drawArcStroke(doc, cx, cy, r, -90, -90 + (gaugePct / 100) * 360, vMeta.rgb, 3.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(...vMeta.rgb);
    doc.text(String(Math.round(scanResult.purityScore)), cx, cy + 1.5, { align: 'center' });
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text('OUT OF 100', cx, cy + 6.5, { align: 'center' });
  }

  const sumX = marginX + 41;
  const sumW = contentW - 45;

  // Verdict Pill
  const pillW = vMeta.isBlocked ? 38 : 32;
  doc.setFillColor(...vMeta.bg);
  doc.setDrawColor(...vMeta.rgb);
  doc.roundedRect(sumX, y + 4.5, pillW, 6, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...vMeta.rgb);
  doc.text(vMeta.label, sumX + pillW / 2, y + 8.6, { align: 'center' });

  const ocrConf = scanResult?.ocrMeta?.confidence;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Extraction Confidence: ${typeof ocrConf === 'number' ? `${ocrConf}%` : 'Unknown'}`,
    sumX + pillW + 4,
    y + 8.6
  );

  if (scanResult?.flags?.aminoSpiking) {
    const sx = pageW - marginX - 39;
    const sy = y + 3.8;
    doc.setFillColor(254, 226, 226);
    doc.setDrawColor(220, 38, 38);
    doc.setLineWidth(0.7);
    doc.roundedRect(sx, sy, 35, 7.6, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(185, 28, 28);
    doc.text('HIGH AMINO SPIKE', sx + 17.5, sy + 5.0, { align: 'center' });
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const headlineVerdict = vMeta.isBlocked ? 'Not enough data' : pdfText(scanResult?.verdict, vMeta.summary);
  doc.text(doc.splitTextToSize(headlineVerdict, sumW).slice(0, 1), sumX, y + 16.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(doc.splitTextToSize(vMeta.summary, sumW).slice(0, 2), sumX, y + 21.5);

  // Ingredient count summary chips (only rendered when ingredients were extracted)
  const counts = { safe: 0, caution: 0, avoid: 0, banned: 0, unrecognized: 0 };
  for (const ing of ings) {
    const b = String(ing?.badge || (ing?.unrecognized ? 'UNRECOGNIZED' : 'SAFE')).toUpperCase();
    if (b === 'BANNED') counts.banned++;
    else if (b === 'AVOID') counts.avoid++;
    else if (b === 'CAUTION') counts.caution++;
    else if (b === 'UNRECOGNIZED') counts.unrecognized++;
    else counts.safe++;
  }

  if (ings.length > 0) {
    let chipX = sumX;
    const chipY = y + 29;
    chipX += drawChip(`Safe: ${counts.safe}`, chipX, chipY, getSemanticPalette('SAFE')) + 2.5;
    chipX += drawChip(`Caution: ${counts.caution}`, chipX, chipY, getSemanticPalette('CAUTION')) + 2.5;
    chipX += drawChip(`Avoid: ${counts.avoid}`, chipX, chipY, getSemanticPalette('AVOID')) + 2.5;
    chipX += drawChip(`Banned: ${counts.banned}`, chipX, chipY, getSemanticPalette('BANNED')) + 2.5;
    if (counts.unrecognized > 0 && chipX < pageW - marginX - 28) {
      drawChip(`Unknown: ${counts.unrecognized}`, chipX, chipY, getSemanticPalette('UNRECOGNIZED'));
    }
  }

  y += gaugeBoxH + 7;

  if (scanResult?.catalogMatchUsed) {
    ensureSpace(12);
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.4);
    doc.roundedRect(marginX, y, contentW, 9, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(180, 83, 9);
    doc.text(
      pdfText(
        scanResult?.catalogBanner,
        'Identified from catalog - add the ingredients photo to verify'
      ),
      marginX + 4,
      y + 5.8
    );
    y += 12;
  }

  const missingReasons = Array.isArray(scanResult?.missingDataReasons)
    ? scanResult.missingDataReasons
    : [];
  if (vMeta.isBlocked) {
    const partialRead = scanResult?.partialSummary?.whatWasRead || [];
    const whyFallback = (scanResult?.whyThisScore || []).map((w) => ({
      missing: w.label,
      fix: w.detail,
    }));
    const rowsToDraw = missingReasons.length > 0 ? missingReasons : whyFallback;
    drawSectionHeading(
      partialRead.length > 0
        ? 'Partial Result: What Was Read & What Is Missing'
        : 'What Is Missing & How to Fix It'
    );
    if (partialRead.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(30, 41, 59);
      const readLines = doc.splitTextToSize(`Read from label: ${partialRead.join(' | ')}`, contentW);
      doc.text(readLines, marginX, y);
      y += readLines.length * 4 + 3;
    }
    if (rowsToDraw.length > 0) {
      autoTable(doc, {
        startY: y,
        margin: { left: marginX, right: marginX, bottom: 22 },
        head: [['Missing Information', 'How to Fix']],
        body: rowsToDraw.map((r) => [
          pdfText(r?.missing, 'Missing label details'),
          pdfText(r?.fix, 'Add a clear photo of the Ingredients and Nutrition panel.'),
        ]),
        showHead: 'everyPage',
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.5, overflow: 'linebreak' },
        headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255], fontStyle: 'bold' },
        columnStyles: { 0: { cellWidth: 68, fontStyle: 'bold' }, 1: { cellWidth: 'auto' } },
      });
      y = (doc.lastAutoTable?.finalY || y) + 7;
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(
        'Add a photo of the ingredients and nutrition panel to get a safety score.',
        marginX,
        y
      );
      y += 7;
    }
  }

  // --- 4. BANNED SUBSTANCE RED ALERT BOX ---
  const bannedList = Array.isArray(scanResult?.bannedSubstancesDetected)
    ? scanResult.bannedSubstancesDetected
    : [];
  if (bannedList.length > 0) {
    const rowsH = bannedList.reduce((acc, b) => {
      const desc = doc.splitTextToSize(
        `${pdfText(b?.name || b?.substance, 'Banned Compound')} (${unknownIfMissing(b?.category)}): ${unknownIfMissing(b?.whyProblem)}`,
        contentW - 10
      );
      return acc + desc.length * 4 + 2;
    }, 10);
    ensureSpace(rowsH + 4);
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(220, 38, 38);
    doc.setLineWidth(0.7);
    doc.roundedRect(marginX, y, contentW, rowsH, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(185, 28, 28);
    doc.text('BANNED SUBSTANCE ALERT (WADA PROHIBITED - SCORE CAPPED <= 20)', marginX + 4, y + 6);

    let by = y + 11.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(127, 29, 29);
    for (const b of bannedList) {
      const lines = doc.splitTextToSize(
        `- ${pdfText(b?.name || b?.substance, 'Substance')} (${unknownIfMissing(b?.category)}): ${unknownIfMissing(b?.whyProblem)}`,
        contentW - 10
      );
      doc.text(lines, marginX + 4, by);
      by += lines.length * 4 + 1.5;
    }
    y += rowsH + 6;
  }

  // --- 4B. WADA 2026 COMPLIANCE SCREEN SUMMARY (MAIN USP) ---
  const wadaSummary =
    scanResult?.wadaStatus ||
    evaluateWadaCompliance({
      ingredients: ings,
      proprietaryBlends: scanResult?.scanDetails?.proprietaryBlends || [],
      bannedDetected: bannedList,
      contaminationDetected: scanResult?.contaminationRisksDetected || [],
      missingBackPanel: Boolean(scanResult?.missingBackPanel),
      catalogMatchUsed: Boolean(scanResult?.catalogMatchUsed),
      rawText: scanResult?.rawText || '',
    });

  {
    const wadaPalette =
      wadaSummary.status === 'WADA_PROHIBITED'
        ? { bg: [254, 242, 242], border: [220, 38, 38], text: [185, 28, 28] }
        : wadaSummary.status === 'POTENTIALLY_PROHIBITED_RISK' || wadaSummary.status === 'INGREDIENTS_UNAVAILABLE'
        ? { bg: [255, 251, 235], border: [217, 119, 6], text: [180, 83, 9] }
        : { bg: [236, 253, 245], border: [5, 150, 105], text: [6, 95, 70] };

    const subLines = doc.splitTextToSize(pdfText(wadaSummary.subtext, ''), contentW - 10);
    const monLines = (wadaSummary.monitoringNotices || []).map((m) =>
      `${pdfText(m.name)}: ${pdfText(m.wadaStatus)}`
    );
    const boxH = 14 + subLines.length * 4 + (monLines.length > 0 ? monLines.length * 4 + 3 : 0);
    ensureSpace(boxH + 4);
    doc.setFillColor(...wadaPalette.bg);
    doc.setDrawColor(...wadaPalette.border);
    doc.setLineWidth(0.5);
    doc.roundedRect(marginX, y, contentW, boxH, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...wadaPalette.text);
    doc.text(
      pdfText(`WADA 2026 COMPLIANCE SCREEN: ${wadaSummary.badgeLabel}`),
      marginX + 4,
      y + 5.8
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(30, 41, 59);
    doc.text(subLines, marginX + 4, y + 10.5);
    if (monLines.length > 0) {
      doc.setFontSize(7.4);
      doc.setTextColor(71, 85, 105);
      doc.text(monLines, marginX + 4, y + 10.5 + subLines.length * 4 + 1.5);
    }
    y += boxH + 6;
  }

  // Contamination Warning Box
  const contamList = Array.isArray(scanResult?.contaminationRisksDetected)
    ? scanResult.contaminationRisksDetected
    : [];
  if (contamList.length > 0) {
    const cLinesAll = contamList.map((c) =>
      doc.splitTextToSize(
        `- ${pdfText(c?.name || c?.substance, 'Compound')} (${unknownIfMissing(c?.category)}): ${unknownIfMissing(c?.whyProblem)}`,
        contentW - 10
      )
    );
    const boxH = 10 + cLinesAll.reduce((a, l) => a + l.length * 4 + 1.5, 0);
    ensureSpace(boxH + 4);
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.5);
    doc.roundedRect(marginX, y, contentW, boxH, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    doc.text('CONTAMINATION & ATHLETE CAUTION NOTICE', marginX + 4, y + 6);
    let cyPos = y + 11;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    for (const lines of cLinesAll) {
      doc.text(lines, marginX + 4, cyPos);
      cyPos += lines.length * 4 + 1.5;
    }
    y += boxH + 6;
  }

  // --- 5. INGREDIENTS TABLE (only when extracted) ---
  if (ings.length > 0) {
    drawSectionHeading(`Ingredient Analysis (${ings.length} items)`);
    const ingRows = ings.map((ing) => {
      const badge = String(ing?.badge || (ing?.unrecognized ? 'UNRECOGNIZED' : 'SAFE')).toUpperCase();
      return [
        pdfText(ing?.name || ing?.canonicalName || ing?.raw, 'Unknown Ingredient'),
        unknownIfMissing(ing?.category || ing?.mlClass),
        badge,
        pdfText(
          ing?.reason ||
            (ing?.unrecognized
              ? 'Not matched in supplement dictionary; treated transparently as unknown.'
              : 'Evaluated via GymScan dictionary and WADA rules.'),
          'Evaluated compound'
        ),
      ];
    });

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, bottom: 22 },
      head: [['Ingredient', 'Category', 'Rating', 'Reason']],
      body: ingRows,
      showHead: 'everyPage',
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
        overflow: 'linebreak',
      },
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { cellWidth: 42, fontStyle: 'bold' },
        1: { cellWidth: 28 },
        2: { cellWidth: 24, halign: 'center', fontStyle: 'bold' },
        3: { cellWidth: 'auto' },
      },
      didDrawCell(data) {
        if (data.section === 'body' && data.column.index === 2) {
          const val = String(data.cell.raw || 'SAFE').toUpperCase();
          const pal = getSemanticPalette(val);
          const { x: cxCell, y: cyCell, width, height } = data.cell;
          doc.setFillColor(...pal.bg);
          doc.setDrawColor(...pal.border);
          doc.setLineWidth(0.25);
          doc.roundedRect(cxCell + 1.5, cyCell + 1.5, width - 3, height - 3, 1.2, 1.2, 'FD');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.8);
          doc.setTextColor(...pal.text);
          doc.text(val, cxCell + width / 2, cyCell + height / 2 + 1.2, { align: 'center' });
        }
      },
    });
    y = (doc.lastAutoTable?.finalY || y) + 7;
  }

  // --- 6. NUTRITION PER SERVING + AMINO SPIKING RISK (only if analyzed or macros present) ---
  const hasAnyMacroInScan = [
    scanResult?.servingSize,
    scanResult?.calories,
    scanResult?.claimedProtein,
    scanResult?.sugar,
    scanResult?.carbs,
    scanResult?.fat,
    scanResult?.caffeine,
  ].some((val) => val && !/^unknown$/i.test(String(val).trim()));

  if (ingredientsAnalyzed || hasAnyMacroInScan) {
    drawSectionHeading('Nutrition Per Serving & Amino-Spiking Risk');
    const spikingFlag = Boolean(scanResult?.flags?.aminoSpiking);
    const spikingLabel = spikingFlag
      ? 'HIGH RISK - Non-protein amino spiking fillers detected (capped <= 45)'
      : 'LOW RISK - No cheap nitrogen-spiking amino pattern detected';

    const nutRows = [
      ['Serving Size', unknownIfMissing(scanResult?.servingSize), 'Calories', unknownIfMissing(scanResult?.calories)],
      ['Protein (Claimed)', unknownIfMissing(scanResult?.claimedProtein), 'Est. Intact Protein', unknownIfMissing(scanResult?.actualProtein)],
      ['Total Carbs', unknownIfMissing(scanResult?.carbs), 'Sugars', unknownIfMissing(scanResult?.sugar)],
      ['Total Fat', unknownIfMissing(scanResult?.fat), 'Caffeine', unknownIfMissing(scanResult?.caffeine)],
      ['Amino-Spiking Audit', spikingLabel, 'Protein Ratio Est.', unknownIfMissing(scanResult?.flags?.trueProteinRatio)],
    ];

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, bottom: 22 },
      body: nutRows,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: 2.3,
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
        overflow: 'linebreak',
      },
      columnStyles: {
        0: { cellWidth: 36, fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [71, 85, 105] },
        1: { cellWidth: 55, textColor: [15, 23, 42] },
        2: { cellWidth: 36, fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [71, 85, 105] },
        3: { cellWidth: 'auto', textColor: [15, 23, 42] },
      },
    });
    y = (doc.lastAutoTable?.finalY || y) + 7;
  }

  // --- 7. COMBINATION RISKS (only when ingredients were actually analyzed) ---
  const comboAlerts = Array.isArray(scanResult?.combinationAlerts) ? scanResult.combinationAlerts : [];
  if (ingredientsAnalyzed && comboAlerts.length > 0) {
    drawSectionHeading('Combination & Stacking Risks');
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, bottom: 22 },
      head: [['Interaction Alert', 'Severity', 'Details']],
      body: comboAlerts.map((a) => [
        pdfText(a?.title, 'Stacking Risk'),
        unknownIfMissing(a?.severity),
        pdfText(a?.detail, 'Unknown'),
      ]),
      showHead: 'everyPage',
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.3, overflow: 'linebreak' },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 48, fontStyle: 'bold' }, 1: { cellWidth: 24 }, 2: { cellWidth: 'auto' } },
    });
    y = (doc.lastAutoTable?.finalY || y) + 7;
  }

  // --- 8. CLAIM VS REALITY (only when claims exist) ---
  const claimChecks = Array.isArray(scanResult?.claimChecks) ? scanResult.claimChecks : [];
  if (claimChecks.length > 0) {
    drawSectionHeading('Front Claim vs. Label Reality');
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, bottom: 22 },
      head: [['Marketing Claim', 'Verdict', 'Audit Finding']],
      body: claimChecks.map((c) => [
        pdfText(c?.claim, 'Claim'),
        unknownIfMissing(c?.verdict),
        pdfText(c?.explanation, 'Unknown'),
      ]),
      showHead: 'everyPage',
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.3, overflow: 'linebreak' },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 46, fontStyle: 'bold' }, 1: { cellWidth: 26 }, 2: { cellWidth: 'auto' } },
    });
    y = (doc.lastAutoTable?.finalY || y) + 7;
  }

  // --- 9. PERSONAL PROFILE WARNINGS (when warnings exist) ---
  const profileAlerts = Array.isArray(scanResult?.personalizationAlerts)
    ? scanResult.personalizationAlerts
    : [];
  if (profileAlerts.length > 0) {
    drawSectionHeading('Personal Profile Warnings');
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, bottom: 22 },
      head: [['Profile Guardrail', 'Severity', 'Advisory']],
      body: profileAlerts.map((p) => [
        pdfText(p?.title, 'Profile Alert'),
        unknownIfMissing(p?.severity),
        pdfText(p?.detail, 'Unknown'),
      ]),
      showHead: 'everyPage',
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.3, overflow: 'linebreak' },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 48, fontStyle: 'bold' }, 1: { cellWidth: 24 }, 2: { cellWidth: 'auto' } },
    });
    y = (doc.lastAutoTable?.finalY || y) + 7;
  }

  // --- 10. WHY THIS SCORE (when breakdown entries or analyzed ingredients exist) ---
  const whyList = Array.isArray(scanResult?.whyThisScore) ? scanResult.whyThisScore : [];
  if (whyList.length > 0) {
    drawSectionHeading('Why This Score (Point Impact Breakdown)');
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, bottom: 22 },
      head: [['Factor / Rule', 'Impact', 'Detail']],
      body: whyList.map((w) => {
        const imp = Number(w?.impact || 0);
        return [
          pdfText(w?.label, 'Scoring Rule'),
          imp === 0 ? 'GATE' : imp > 0 ? `+${imp} pts` : `${imp} pts`,
          unknownIfMissing(w?.detail),
        ];
      }),
      showHead: 'everyPage',
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.2, overflow: 'linebreak' },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 66, fontStyle: 'bold' },
        1: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
        2: { cellWidth: 'auto' },
      },
    });
    y = (doc.lastAutoTable?.finalY || y) + 7;
  }

  // --- 11. SMART SWAP ALTERNATIVES (up to 3) ---
  const swaps = (
    scanResult?.smartSwaps?.items ||
    scanResult?.cleanAlternatives ||
    []
  ).slice(0, 3);
  if (swaps.length > 0) {
    drawSectionHeading('Smart Swap Cleaner Alternatives (Sample Catalog Reference)');
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, bottom: 22 },
      head: [['Brand', 'Product Name', 'Score', 'Why Cleaner']],
      body: swaps.map((s) => [
        unknownIfMissing(s?.brand),
        pdfText(s?.name, 'Cleaner Alternative'),
        typeof s?.purityScore === 'number' ? `${s.purityScore}/100` : 'Unknown',
        unknownIfMissing(s?.whyCleaner || s?.whyBetter),
      ]),
      showHead: 'everyPage',
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.3, overflow: 'linebreak' },
      headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 32, fontStyle: 'bold' },
        1: { cellWidth: 46, fontStyle: 'bold' },
        2: { cellWidth: 20, halign: 'center' },
        3: { cellWidth: 'auto' },
      },
    });
    y = (doc.lastAutoTable?.finalY || y) + 6;
  }

  // --- 12. EVERY-PAGE FOOTER ---
  const totalPages = doc.getNumberOfPages();
  const isDemo = Boolean(scanResult?.isDemoSample || scanResult?.source === 'demo');
  const disclaimerText =
    'Informational only, not medical advice. Check the official WADA list for competition.';
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.line(marginX, pageH - 16, pageW - marginX, pageH - 16);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(
      isDemo
        ? 'Generated by GymScan Safety Engine  |  Sample data - not a real product'
        : 'Generated by GymScan Supplement Safety Engine',
      marginX,
      pageH - 11.5
    );

    doc.setFont('helvetica', 'bold');
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 11.5, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(disclaimerText, marginX, pageH - 7.5);
  }

  return doc;
}

/**
 * Generates raw bytes (Uint8Array) of the professional Supplement Safety Report PDF.
 */
export async function generateScanReportPdfBytes(scanResult) {
  const doc = await buildJsPdfDocument(scanResult);
  const ab = doc.output('arraybuffer');
  return new Uint8Array(ab);
}

/**
 * Triggers client-side PDF download as `GymScan-Report-<ProductName>-<YYYY-MM-DD>.pdf`.
 */
export async function downloadScanReportPDF(scanResult) {
  const filename = buildPdfFilename(scanResult);
  const doc = await buildJsPdfDocument(scanResult);
  doc.save(filename);
  return { ok: true, filename };
}

/**
 * Re-export URL sharing helpers so all existing callers stay compatible without duplicating logic.
 */
export { buildShareableReportUrl, readSharedReportFromUrl } from './shareReport.js';
