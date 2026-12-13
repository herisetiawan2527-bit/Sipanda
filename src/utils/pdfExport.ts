import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Activity,
  BudgetAccount,
  Organization,
  PdfFontConfig,
  PdfFontFamily,
  PdfMarginConfig,
  SubActivity,
  Transaction,
} from '../types';
import {
  formatDateId,
  formatDateLongId,
  formatNumber,
  formatPaymentMethodLabel,
  MONTH_NAMES_ID,
  terbilangRupiah,
} from './formatters';
import {
  BkuReportResult,
  BukuPajakResult,
  LraReportResult,
  RincianObjekAccountReport,
  SpjFungsionalResult,
} from './reportEngine';

export interface ReportSignatories {
  kpaName: string;
  kpaNip: string;
  kpaLabel: string;
  pptkName: string;
  pptkNip: string;
  treasurerName: string;
  treasurerNip: string;
  treasurerLabel: string;
}

export const DEFAULT_PORTRAIT_MARGINS: PdfMarginConfig = {
  top: 14,
  right: 14,
  bottom: 14,
  left: 14,
};

export const DEFAULT_LANDSCAPE_MARGINS: PdfMarginConfig = {
  top: 12,
  right: 12,
  bottom: 12,
  left: 12,
};

export const DEFAULT_KUITANSI_MARGINS: PdfMarginConfig = {
  top: 4,
  right: 1,
  bottom: 2,
  left: 1,
};

export const DEFAULT_KUITANSI_FONT: PdfFontConfig = {
  fontFamily: 'helvetica',
  fontSize: 12,
  receiptWidthMm: 220,
  receiptHeightMm: 180,
  showGoodsReceiverSignature: true,
  showRecipientSignature: true,
};

function resolveMargins(
  margins: Partial<PdfMarginConfig> | undefined,
  defaults: PdfMarginConfig,
): PdfMarginConfig {
  const clamp = (v: unknown, fallback: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(45, n));
  };
  return {
    top: clamp(margins?.top, defaults.top),
    right: clamp(margins?.right, defaults.right),
    bottom: clamp(margins?.bottom, defaults.bottom),
    left: clamp(margins?.left, defaults.left),
  };
}

function scaleColumnStyles(
  baseWidths: number[],
  usableWidth: number,
  extra?: Record<number, Record<string, unknown>>,
): Record<number, Record<string, unknown>> {
  const baseSum = baseWidths.reduce((s, w) => s + w, 0) || usableWidth;
  const factor = usableWidth / baseSum;
  const out: Record<number, Record<string, unknown>> = {};
  baseWidths.forEach((w, idx) => {
    out[idx] = {
      ...(extra?.[idx] || {}),
      cellWidth: Math.max(6, Number((w * factor).toFixed(2))),
    };
  });
  return out;
}

function formatPctComma(val: number): string {
  return `${val.toFixed(2).replace('.', ',')}%`;
}

function resolveLogoImageType(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (/^data:image\/jpe?g/i.test(dataUrl)) return 'JPEG';
  if (/^data:image\/webp/i.test(dataUrl)) return 'WEBP';
  return 'PNG';
}

function drawPdfKop(
  doc: jsPDF,
  organization: Organization,
  margins: PdfMarginConfig,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const isLandscape = pageWidth > pageHeight;
  const usableW = pageWidth - margins.left - margins.right;
  const centerX = margins.left + usableW / 2;

  const showLogo = organization.kopShowLogo !== false && Boolean(organization.kopLogoDataUrl);
  const line1 = (organization.kopLine1 || `PEMERINTAH ${organization.regencyName || ''}`).trim().toUpperCase();
  const line2 = (organization.kopLine2 || organization.skpdName || '').trim().toUpperCase();
  const line3 = (organization.kopAddress || '').trim();
  const line4 = (organization.kopContact || '').trim();

  if (isLandscape) {
    const logoSize = 17;
    const logoGap = 6;
    const sideReserve = showLogo ? logoSize + logoGap + 4 : 0;
    const textMaxW = Math.min(195, Math.max(100, usableW - sideReserve * 2));

    interface KopBlock {
      lines: string[];
      fontStyle: 'bold' | 'normal';
      fontSize: number;
      lineHeight: number;
    }

    const blocks: KopBlock[] = [];
    let maxLineWidth = 0;

    const pushBlock = (
      raw: string,
      fontStyle: 'bold' | 'normal',
      fontSize: number,
      lineHeight: number,
    ) => {
      if (!raw) return;
      doc.setFont('helvetica', fontStyle);
      doc.setFontSize(fontSize);
      const wrapped: string[] = doc.splitTextToSize(raw, textMaxW);
      for (const ln of wrapped) {
        maxLineWidth = Math.max(maxLineWidth, doc.getTextWidth(ln));
      }
      blocks.push({ lines: wrapped, fontStyle, fontSize, lineHeight });
    };

    pushBlock(line1, 'bold', 10.5, 4.7);
    pushBlock(line2, 'bold', 11.5, 4.9);
    pushBlock(line3, 'normal', 8.5, 3.8);
    pushBlock(line4, 'normal', 8, 3.6);

    const totalTextH = blocks.reduce((sum, b) => sum + b.lines.length * b.lineHeight, 0);
    const kopHeight = Math.max(totalTextH + 1, showLogo ? logoSize + 2 : 11);

    let textY = margins.top + Math.max(3.6, (kopHeight - totalTextH) / 2 + 2.8);
    doc.setTextColor(0, 0, 0);
    for (const block of blocks) {
      doc.setFont('helvetica', block.fontStyle);
      doc.setFontSize(block.fontSize);
      doc.text(block.lines, centerX, textY, { align: 'center' });
      textY += block.lines.length * block.lineHeight;
    }

    const contentBottomY = margins.top + kopHeight;

    if (showLogo && organization.kopLogoDataUrl) {
      try {
        const props = doc.getImageProperties(organization.kopLogoDataUrl);
        const ratio = props.width && props.height ? props.width / props.height : 1;
        let drawW = logoSize;
        let drawH = logoSize;
        if (ratio > 1) {
          drawH = logoSize / ratio;
        } else if (ratio < 1) {
          drawW = logoSize * ratio;
        }
        const textLeft = centerX - maxLineWidth / 2;
        const logoSlotX = Math.max(margins.left + 2, textLeft - logoGap - logoSize);
        const logoX = logoSlotX + (logoSize - drawW) / 2;
        const logoY = margins.top + Math.max(0, (kopHeight - drawH) / 2);
        doc.addImage(
          organization.kopLogoDataUrl,
          resolveLogoImageType(organization.kopLogoDataUrl),
          logoX,
          logoY,
          drawW,
          drawH,
        );
      } catch {
        // Ignore invalid logo data URL
      }
    }

    const ruleY = contentBottomY + 1.8;
    doc.setLineWidth(0.7);
    doc.line(margins.left, ruleY, pageWidth - margins.right, ruleY);
    doc.setLineWidth(0.2);
    doc.line(margins.left, ruleY + 0.9, pageWidth - margins.right, ruleY + 0.9);

    return ruleY + 6.5;
  }

  // Portrait layout (unchanged)
  const logoSize = 15;
  const textMaxW = showLogo ? Math.max(80, usableW - (logoSize + 6) * 2) : usableW;

  let textY = margins.top + 3.2;
  doc.setTextColor(0, 0, 0);

  if (line1) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(line1, centerX, textY, { align: 'center' });
    textY += 4.6;
  }

  if (line2) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    const l2Lines = doc.splitTextToSize(line2, textMaxW);
    doc.text(l2Lines, centerX, textY, { align: 'center' });
    textY += l2Lines.length * 4.5;
  }

  if (line3) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const l3Lines = doc.splitTextToSize(line3, textMaxW);
    doc.text(l3Lines, centerX, textY, { align: 'center' });
    textY += l3Lines.length * 3.6;
  }

  if (line4) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    const l4Lines = doc.splitTextToSize(line4, textMaxW);
    doc.text(l4Lines, centerX, textY, { align: 'center' });
    textY += l4Lines.length * 3.5;
  }

  const contentBottomY = Math.max(
    textY - 1,
    showLogo ? margins.top + logoSize + 1 : margins.top + 10,
  );

  if (showLogo && organization.kopLogoDataUrl) {
    try {
      const props = doc.getImageProperties(organization.kopLogoDataUrl);
      const ratio = props.width && props.height ? props.width / props.height : 1;
      let drawW = logoSize;
      let drawH = logoSize;
      if (ratio > 1) {
        drawH = logoSize / ratio;
      } else if (ratio < 1) {
        drawW = logoSize * ratio;
      }
      const logoX = margins.left + 1 + (logoSize - drawW) / 2;
      const kopHeight = contentBottomY - margins.top;
      const logoY = margins.top + Math.max(0, (kopHeight - drawH) / 2);
      doc.addImage(
        organization.kopLogoDataUrl,
        resolveLogoImageType(organization.kopLogoDataUrl),
        logoX,
        logoY,
        drawW,
        drawH,
      );
    } catch {
      // Ignore invalid logo data URL
    }
  }

  const ruleY = contentBottomY + 1.5;
  doc.setLineWidth(0.7);
  doc.line(margins.left, ruleY, pageWidth - margins.right, ruleY);
  doc.setLineWidth(0.2);
  doc.line(margins.left, ruleY + 0.9, pageWidth - margins.right, ruleY + 0.9);

  return ruleY + 6;
}

function drawSignatureBlock(
  doc: jsPDF,
  startY: number,
  city: string,
  periodLabel: string,
  sig: ReportSignatories,
  margins: PdfMarginConfig,
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = startY;
  if (y + 50 > pageHeight - margins.bottom) {
    doc.addPage();
    y = margins.top + 4;
  }

  const usableW = pageWidth - margins.left - margins.right;
  const leftX = margins.left + usableW * 0.18;
  const centerX = margins.left + usableW * 0.5;
  const rightX = margins.left + usableW * 0.82;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(0, 0, 0);

  doc.text('PPTK', leftX, y + 5, { align: 'center' });
  doc.text(`${city},     ${periodLabel}`, rightX, y + 2, { align: 'center' });
  doc.text(sig.treasurerLabel, rightX, y + 6.5, { align: 'center' });

  doc.text('Mengetahui', centerX, y + 14, { align: 'center' });
  doc.text(sig.kpaLabel, centerX, y + 18.5, { align: 'center' });

  // PPTK & Treasurer names
  const nameY1 = y + 24;
  doc.setFont('helvetica', 'bold');
  doc.text(sig.pptkName, leftX, nameY1, { align: 'center' });
  const pptkW = doc.getTextWidth(sig.pptkName);
  doc.line(leftX - pptkW / 2, nameY1 + 0.8, leftX + pptkW / 2, nameY1 + 0.8);

  doc.text(sig.treasurerName, rightX, nameY1, { align: 'center' });
  const trW = doc.getTextWidth(sig.treasurerName);
  doc.line(rightX - trW / 2, nameY1 + 0.8, rightX + trW / 2, nameY1 + 0.8);

  doc.setFont('helvetica', 'normal');
  doc.text(`NIP.${sig.pptkNip}`, leftX, nameY1 + 4.5, { align: 'center' });
  doc.text(`NIP.${sig.treasurerNip}`, rightX, nameY1 + 4.5, { align: 'center' });

  // KPA name
  const nameY2 = y + 38;
  doc.setFont('helvetica', 'bold');
  doc.text(sig.kpaName, centerX, nameY2, { align: 'center' });
  const kpaW = doc.getTextWidth(sig.kpaName);
  doc.line(centerX - kpaW / 2, nameY2 + 0.8, centerX + kpaW / 2, nameY2 + 0.8);

  doc.setFont('helvetica', 'normal');
  doc.text(`NIP.${sig.kpaNip}`, centerX, nameY2 + 4.5, { align: 'center' });
}

function addPageFooters(doc: jsPDF, margins: PdfMarginConfig) {
  const total = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const footerY = Math.min(pageHeight - 4, pageHeight - Math.max(5, margins.bottom - 5));
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    doc.text(String(i), pageWidth - margins.right, footerY, { align: 'right' });
  }
}

export function buildRincianObjekPdf(params: {
  organization: Organization;
  year: number;
  periodLabel: string;
  reports: RincianObjekAccountReport[];
  sig: ReportSignatories;
  margins?: Partial<PdfMarginConfig>;
}): jsPDF {
  const { organization, year, periodLabel, reports, sig } = params;
  const m = resolveMargins(params.margins, DEFAULT_PORTRAIT_MARGINS);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableW = pageWidth - m.left - m.right;
  const centerX = m.left + usableW / 2;
  const skpdClean = organization.skpdName.replace(/ KABUPATEN CILACAP$/i, '');

  reports.forEach((rep, idx) => {
    if (idx > 0) doc.addPage();

    const titleY = drawPdfKop(doc, organization, m);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(0, 0, 0);
    doc.text('BUKU REKAPITULASI PENGELUARAN', centerX, titleY, { align: 'center' });
    doc.text('PER RINCIAN OBJEK', centerX, titleY + 5.2, { align: 'center' });

    const infoY = titleY + 11.5;
    doc.setFontSize(8.5);
    const drawRow = (label: string, val: string, y: number, boldVal = true) => {
      doc.setFont('helvetica', 'normal');
      doc.text(label, m.left, y);
      doc.setFont('helvetica', boldVal ? 'bold' : 'normal');
      const lines = doc.splitTextToSize(val, Math.max(60, usableW - 32));
      doc.text(lines, m.left + 32, y);
      return y + Math.max(4.5, lines.length * 4);
    };

    let y = drawRow('S K P D', skpdClean, infoY, true);
    y = drawRow('Kode Rekening', rep.account.code, y, true);
    y = drawRow('Nama Rekening', rep.account.name, y, true);
    y = drawRow('Jumlah Anggaran', `Rp.     ${formatNumber(rep.pagu)}`, y, true);
    y = drawRow('Tahun Anggaran', String(year), y, true);
    y = drawRow('Bulan', periodLabel, y, false);

    const subText = `---${rep.subActivity?.code || ''}. ${rep.subActivity?.name || ''}`;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const subLines = doc.splitTextToSize(subText, usableW);
    doc.text(subLines, m.left, y + 2);
    const tableStartY = y + 2 + subLines.length * 3.8 + 1.5;

    const bodyRows: any[] = rep.rows.map((r) => [
      { content: String(r.no), styles: { halign: 'center' } },
      { content: formatDateId(r.txDate), styles: { halign: 'center' } },
      { content: r.bkuNumber, styles: { halign: 'left', fontSize: 7 } },
      { content: r.description, styles: { halign: 'left' } },
      { content: formatNumber(r.lsAmount), styles: { halign: 'right' } },
      { content: formatNumber(r.tuAmount), styles: { halign: 'right' } },
      { content: formatNumber(r.upGuAmount), styles: { halign: 'right' } },
      { content: formatNumber(r.totalAmount), styles: { halign: 'right' } },
    ]);

    bodyRows.push(
      [
        { content: '', colSpan: 3, styles: { lineWidth: { top: 0.2, bottom: 0, left: 0.2, right: 0 } } },
        { content: 'Jumlah bulan ini', styles: { fontStyle: 'bold', lineWidth: { top: 0.2, bottom: 0, left: 0, right: 0.2 } } },
        { content: formatNumber(rep.bulanIni.ls), styles: { halign: 'right' } },
        { content: formatNumber(rep.bulanIni.tu), styles: { halign: 'right' } },
        { content: formatNumber(rep.bulanIni.upGu), styles: { halign: 'right' } },
        { content: formatNumber(rep.bulanIni.total), styles: { halign: 'right' } },
      ],
      [
        { content: '', colSpan: 3, styles: { lineWidth: { top: 0, bottom: 0, left: 0.2, right: 0 } } },
        { content: 'Jumlah Sampai Dengan Bulan Lalu', styles: { fontStyle: 'bold', lineWidth: { top: 0, bottom: 0, left: 0, right: 0.2 } } },
        { content: formatNumber(rep.sdBulanLalu.ls), styles: { halign: 'right' } },
        { content: formatNumber(rep.sdBulanLalu.tu), styles: { halign: 'right' } },
        { content: formatNumber(rep.sdBulanLalu.upGu), styles: { halign: 'right' } },
        { content: formatNumber(rep.sdBulanLalu.total), styles: { halign: 'right' } },
      ],
      [
        { content: '', colSpan: 3, styles: { lineWidth: { top: 0, bottom: 0.2, left: 0.2, right: 0 } } },
        { content: 'Jumlah Sampai Dengan Bulan Ini', styles: { fontStyle: 'bold', lineWidth: { top: 0, bottom: 0.2, left: 0, right: 0.2 } } },
        { content: formatNumber(rep.sdBulanIni.ls), styles: { halign: 'right' } },
        { content: formatNumber(rep.sdBulanIni.tu), styles: { halign: 'right' } },
        { content: formatNumber(rep.sdBulanIni.upGu), styles: { halign: 'right' } },
        { content: formatNumber(rep.sdBulanIni.total), styles: { halign: 'right' } },
      ],
      [
        { content: '', colSpan: 3 },
        { content: 'Saldo Anggaran', styles: { fontStyle: 'bold' } },
        { content: '' },
        { content: '' },
        { content: '' },
        { content: formatNumber(rep.saldoAnggaran), styles: { halign: 'right', fontStyle: 'bold' } },
      ],
    );

    autoTable(doc, {
      startY: tableStartY,
      margin: { top: m.top, left: m.left, right: m.right, bottom: m.bottom + 4 },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.5,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.2,
        cellPadding: 1.5,
        valign: 'top',
      },
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
        halign: 'center',
        valign: 'middle',
      },
      head: [
        [
          { content: 'No.', rowSpan: 2 },
          { content: 'Tanggal', rowSpan: 2 },
          { content: 'Nomor\nBKU', rowSpan: 2 },
          { content: 'Uraian', rowSpan: 2 },
          { content: 'Pengeluaran', colSpan: 4 },
        ],
        ['LS', 'TU', 'UP/GU', 'Jumlah'],
      ],
      columnStyles: scaleColumnStyles([9, 19, 18, 56, 18, 18, 22, 22], usableW),
      body: bodyRows,
    });

    const finalY = (doc as any).lastAutoTable.finalY + 8;
    drawSignatureBlock(doc, finalY, organization.citySignature || 'Cilacap', periodLabel, sig, m);
  });

  addPageFooters(doc, m);
  return doc;
}

export function downloadRincianObjekPdf(params: {
  organization: Organization;
  year: number;
  periodLabel: string;
  reports: RincianObjekAccountReport[];
  sig: ReportSignatories;
  margins?: Partial<PdfMarginConfig>;
}) {
  const doc = buildRincianObjekPdf(params);
  doc.save(`Rincian_Objek_${params.periodLabel.replace(/\s+/g, '_')}.pdf`);
}

export function buildBkuPdf(params: {
  organization: Organization;
  periodLabel: string;
  bku: BkuReportResult;
  sig: ReportSignatories;
  margins?: Partial<PdfMarginConfig>;
}): jsPDF {
  const { organization, periodLabel, bku, sig } = params;
  const m = resolveMargins(params.margins, DEFAULT_PORTRAIT_MARGINS);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableW = pageWidth - m.left - m.right;
  const centerX = m.left + usableW / 2;
  const skpdClean = organization.skpdName.replace(/ KABUPATEN CILACAP$/i, '');

  const titleY = drawPdfKop(doc, organization, m);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('BUKU KAS UMUM', centerX, titleY, { align: 'center' });

  doc.setFontSize(8.5);
  let y = titleY + 7;
  const drawMeta = (label: string, val: string, bold = true) => {
    doc.setFont('helvetica', 'normal');
    doc.text(label, m.left, y);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    const lines = doc.splitTextToSize(val, Math.max(60, usableW - 58));
    doc.text(lines, m.left + 58, y);
    y += Math.max(4.5, lines.length * 4);
  };

  drawMeta('S K P D', skpdClean, true);
  drawMeta('Pengguna Anggaran/Kuasa PA', sig.kpaName, true);
  drawMeta('Bendahara Penerimaan/Pengeluaran', '', false);
  drawMeta('PA/KPA/PPTK-NIP', `${sig.pptkName} / ${sig.pptkNip}`, true);
  drawMeta('Bendahara Pembantu - NIP', `${sig.treasurerName} / ${sig.treasurerNip}`, true);
  drawMeta('Bulan', periodLabel, true);

  const monthName = periodLabel.split(' ')[0];

  const bodyRows: any[] = bku.rows.map((r) => [
    { content: String(r.no), styles: { halign: 'center' } },
    { content: r.txDate ? formatDateId(r.txDate) : '-', styles: { halign: 'center' } },
    { content: r.bkuNumber, styles: { halign: 'left', fontSize: 6.5 } },
    { content: r.kodeRekening, styles: { halign: 'center', fontSize: 6.5 } },
    { content: r.description, styles: { halign: 'left' } },
    { content: formatNumber(r.penerimaan), styles: { halign: 'right' } },
    { content: formatNumber(r.pengeluaran), styles: { halign: 'right' } },
  ]);

  bodyRows.push(
    [
      { content: '', colSpan: 4 },
      { content: `Jumlah Bulan  ${monthName}`, styles: { halign: 'center', fontStyle: 'bold' } },
      { content: formatNumber(bku.bulanIni.penerimaan), styles: { halign: 'right' } },
      { content: formatNumber(bku.bulanIni.pengeluaran), styles: { halign: 'right' } },
    ],
    [
      { content: '', colSpan: 4 },
      { content: 'Jumlah Sampai Bulan Lalu', styles: { halign: 'center', fontStyle: 'bold' } },
      { content: formatNumber(bku.sdBulanLalu.penerimaan), styles: { halign: 'right' } },
      { content: formatNumber(bku.sdBulanLalu.pengeluaran), styles: { halign: 'right' } },
    ],
    [
      { content: '', colSpan: 4 },
      { content: `Jumlah Sampai Dengan Bulan  ${monthName}`, styles: { halign: 'center', fontStyle: 'bold' } },
      { content: formatNumber(bku.sdBulanIni.penerimaan), styles: { halign: 'right' } },
      { content: formatNumber(bku.sdBulanIni.pengeluaran), styles: { halign: 'right' } },
    ],
  );

  autoTable(doc, {
    startY: y + 2,
    margin: { top: m.top, left: m.left, right: m.right, bottom: m.bottom + 4 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 1.4,
      valign: 'top',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
    },
    head: [['No.', 'Tanggal', 'Nomor', 'Kode Rekening', 'Uraian', 'Penerimaan', 'Pengeluaran']],
    columnStyles: scaleColumnStyles([9, 19, 22, 23, 65, 22, 22], usableW),
    body: bodyRows,
  });

  let fy = (doc as any).lastAutoTable.finalY + 5;
  if (fy + 62 > doc.internal.pageSize.getHeight() - m.bottom) {
    doc.addPage();
    fy = m.top + 4;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('Sisa Kas Pada hari ini', m.left, fy);
  doc.text(formatNumber(bku.sisaKas), pageWidth - m.right - 2, fy, { align: 'right' });

  doc.text(`Oleh kami Didapat Rp. ${bku.sisaKas > 0 ? formatNumber(bku.sisaKas) : ''}`, m.left, fy + 5);
  doc.text(`Terbilang : ${bku.sisaKas > 0 ? terbilangRupiah(bku.sisaKas) : '(rupiah)'}`, m.left, fy + 9.5);
  doc.text(`a. Tunai         Rp. ${bku.tunai > 0 ? formatNumber(bku.tunai) : ''}`, m.left + 3, fy + 16);
  doc.text(`b. Saldo Bank   Rp. ${bku.saldoBank > 0 ? formatNumber(bku.saldoBank) : ''}`, m.left + 3, fy + 20.5);

  drawSignatureBlock(doc, fy + 26, organization.citySignature || 'Cilacap', periodLabel, sig, m);
  addPageFooters(doc, m);
  return doc;
}

export function downloadBkuPdf(params: {
  organization: Organization;
  periodLabel: string;
  bku: BkuReportResult;
  sig: ReportSignatories;
  margins?: Partial<PdfMarginConfig>;
}) {
  const doc = buildBkuPdf(params);
  doc.save(`BKU_${params.periodLabel.replace(/\s+/g, '_')}.pdf`);
}

export function buildSpjFungsionalPdf(params: {
  organization: Organization;
  periodLabel: string;
  spj: SpjFungsionalResult;
  sig: ReportSignatories;
  margins?: Partial<PdfMarginConfig>;
}): jsPDF {
  const { organization, periodLabel, spj, sig } = params;
  const m = resolveMargins(params.margins, DEFAULT_LANDSCAPE_MARGINS);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableW = pageWidth - m.left - m.right;
  const centerX = m.left + usableW / 2;
  const skpdClean = organization.skpdName.replace(/ KABUPATEN CILACAP$/i, '');

  const titleY = drawPdfKop(doc, organization, m);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('LAPORAN PERTANGGUNGJAWABAN BENDAHARA PENGELUARAN PEMBANTU', centerX, titleY, { align: 'center' });
  doc.text('(SPJ BELANJA)', centerX, titleY + 5.2, { align: 'center' });
  const textW = doc.getTextWidth('(SPJ BELANJA)');
  doc.line(centerX - textW / 2, titleY + 6, centerX + textW / 2, titleY + 6);

  doc.setFontSize(8.5);
  let y = titleY + 11.5;
  const drawMeta = (label: string, val: string, bold = true) => {
    doc.setFont('helvetica', 'normal');
    doc.text(label, m.left, y);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.text(val, m.left + 70, y);
    y += 4.6;
  };
  drawMeta('S K P D', skpdClean, true);
  drawMeta('Pengguna Anggaran / Kuasa PA / PPTK', sig.kpaName, true);
  drawMeta('Bendahara Pengeluaran / Pengeluaran Pembantu', sig.treasurerName, true);
  drawMeta('Bulan', periodLabel, true);

  const head = [
    [
      { content: 'Kode\nRekening', rowSpan: 2 },
      { content: 'Uraian', rowSpan: 2 },
      { content: 'Jumlah\nAnggaran', rowSpan: 2 },
      { content: 'SPJ - LS Gaji', colSpan: 3 },
      { content: 'SPJ - LS Barang & Jasa', colSpan: 3 },
      { content: 'SPJ - UP/GU/TU', colSpan: 3 },
      { content: 'Jumlah SPJ\nBulan Ini', rowSpan: 2 },
      { content: 'Sisa Pagu\nAnggaran', rowSpan: 2 },
    ],
    [
      'sd. bln lalu',
      'bulan ini',
      'sd. bln ini',
      'sd. bln lalu',
      'bulan ini',
      'sd. bln ini',
      'sd. bln lalu',
      'bulan ini',
      'sd. bln ini',
    ],
  ];

  const page1Body = spj.budgetRows.map((r) => {
    const isBold = r.level === 'SKPD' || r.level === 'SUB_ACTIVITY' || r.level === 'TOTAL';
    return [
      { content: r.code, styles: { fontStyle: isBold ? 'bold' : 'normal', halign: r.level === 'ACCOUNT' ? 'center' : 'left' } },
      { content: r.name, styles: { fontStyle: isBold ? 'bold' : 'normal', halign: r.level === 'TOTAL' ? 'right' : 'left' } },
      { content: formatNumber(r.jumlahAnggaran), styles: { halign: 'right' } },
      { content: formatNumber(r.lsGaji.sdBulanLalu), styles: { halign: 'right' } },
      { content: formatNumber(r.lsGaji.bulanIni), styles: { halign: 'right' } },
      { content: formatNumber(r.lsGaji.sdBulanIni), styles: { halign: 'right' } },
      { content: formatNumber(r.lsBarangJasa.sdBulanLalu), styles: { halign: 'right' } },
      { content: formatNumber(r.lsBarangJasa.bulanIni), styles: { halign: 'right' } },
      { content: formatNumber(r.lsBarangJasa.sdBulanIni), styles: { halign: 'right' } },
      { content: formatNumber(r.upGuTu.sdBulanLalu), styles: { halign: 'right' } },
      { content: formatNumber(r.upGuTu.bulanIni), styles: { halign: 'right' } },
      { content: formatNumber(r.upGuTu.sdBulanIni), styles: { halign: 'right' } },
      { content: formatNumber(r.jumlahSpjKumulatif), styles: { halign: 'right' } },
      { content: formatNumber(r.sisaPagu), styles: { halign: 'right' } },
    ];
  });

  const colStyles = scaleColumnStyles([21, 46, 18, 16, 14, 16, 16, 14, 16, 18, 16, 18, 22, 22], usableW);

  autoTable(doc, {
    startY: y + 1,
    margin: { top: m.top, left: m.left, right: m.right, bottom: m.bottom + 4 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 6.8,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 1.2,
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
    },
    head,
    columnStyles: colStyles as any,
    body: page1Body as any,
  });

  doc.addPage();

  const buildSectionRows = (title: string, rows: SpjFungsionalResult['penerimaanRows']) => {
    const out: any[] = [
      [{ content: title, colSpan: 14, styles: { fontStyle: 'bold', halign: 'left' } }],
    ];
    for (const r of rows) {
      const isTotal = r.label.startsWith('Jumlah');
      out.push([
        { content: '', styles: {} },
        {
          content: r.isIndent ? `     ${r.label}` : r.label,
          styles: { fontStyle: r.isBold ? 'bold' : 'normal', halign: isTotal ? 'right' : 'left' },
        },
        { content: '', styles: {} },
        { content: formatNumber(r.lsGaji.sdBulanLalu), styles: { halign: 'right' } },
        { content: formatNumber(r.lsGaji.bulanIni), styles: { halign: 'right' } },
        { content: formatNumber(r.lsGaji.sdBulanIni), styles: { halign: 'right' } },
        { content: formatNumber(r.lsBarangJasa.sdBulanLalu), styles: { halign: 'right' } },
        { content: formatNumber(r.lsBarangJasa.bulanIni), styles: { halign: 'right' } },
        { content: formatNumber(r.lsBarangJasa.sdBulanIni), styles: { halign: 'right' } },
        { content: formatNumber(r.upGuTu.sdBulanLalu), styles: { halign: 'right' } },
        { content: formatNumber(r.upGuTu.bulanIni), styles: { halign: 'right' } },
        { content: formatNumber(r.upGuTu.sdBulanIni), styles: { halign: 'right' } },
        { content: formatNumber(r.jumlahKumulatif), styles: { halign: 'right' } },
        { content: '', styles: {} },
      ]);
    }
    return out;
  };

  const page2Body = [
    ...buildSectionRows('PENERIMAAN', spj.penerimaanRows),
    ...buildSectionRows('PENGELUARAN', spj.pengeluaranRows),
    [
      { content: '' },
      { content: 'Saldo', styles: { fontStyle: 'bold', halign: 'right' } },
      { content: '' },
      { content: formatNumber(spj.saldo.lsGaji.sdBulanLalu), styles: { halign: 'right' } },
      { content: formatNumber(spj.saldo.lsGaji.bulanIni), styles: { halign: 'right' } },
      { content: formatNumber(spj.saldo.lsGaji.sdBulanIni), styles: { halign: 'right' } },
      { content: formatNumber(spj.saldo.lsBarangJasa.sdBulanLalu), styles: { halign: 'right' } },
      { content: formatNumber(spj.saldo.lsBarangJasa.bulanIni), styles: { halign: 'right' } },
      { content: formatNumber(spj.saldo.lsBarangJasa.sdBulanIni), styles: { halign: 'right' } },
      { content: formatNumber(spj.saldo.upGuTu.sdBulanLalu), styles: { halign: 'right' } },
      { content: formatNumber(spj.saldo.upGuTu.bulanIni), styles: { halign: 'right' } },
      { content: formatNumber(spj.saldo.upGuTu.sdBulanIni), styles: { halign: 'right' } },
      { content: formatNumber(spj.saldo.jumlah), styles: { halign: 'right' } },
      { content: '' },
    ],
  ];

  autoTable(doc, {
    startY: m.top + 2,
    margin: { top: m.top, left: m.left, right: m.right, bottom: m.bottom + 4 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 6.8,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 1.2,
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
    },
    head,
    columnStyles: colStyles as any,
    body: page2Body as any,
  });

  const finalY = (doc as any).lastAutoTable.finalY + 6;
  drawSignatureBlock(doc, finalY, organization.citySignature || 'Cilacap', periodLabel, sig, m);
  addPageFooters(doc, m);
  return doc;
}

export function downloadSpjFungsionalPdf(params: {
  organization: Organization;
  periodLabel: string;
  spj: SpjFungsionalResult;
  sig: ReportSignatories;
  margins?: Partial<PdfMarginConfig>;
}) {
  const doc = buildSpjFungsionalPdf(params);
  doc.save(`SPJ_Fungsional_${params.periodLabel.replace(/\s+/g, '_')}.pdf`);
}

export function buildBukuPajakPdf(params: {
  organization: Organization;
  periodLabel: string;
  bukuPajak: BukuPajakResult;
  sig: ReportSignatories;
  margins?: Partial<PdfMarginConfig>;
}): jsPDF {
  const { organization, periodLabel, bukuPajak, sig } = params;
  const m = resolveMargins(params.margins, DEFAULT_PORTRAIT_MARGINS);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableW = pageWidth - m.left - m.right;
  const centerX = m.left + usableW / 2;
  const skpdClean = organization.skpdName.replace(/ KABUPATEN CILACAP$/i, '');

  const titleY = drawPdfKop(doc, organization, m);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('BUKU PAJAK/PPh', centerX, titleY, { align: 'center' });

  doc.setFontSize(8.5);
  let y = titleY + 7;
  const drawMeta = (label: string, val: string, bold = true) => {
    doc.setFont('helvetica', 'normal');
    doc.text(label, m.left, y);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    const lines = doc.splitTextToSize(val, Math.max(60, usableW - 58));
    doc.text(lines, m.left + 58, y);
    y += Math.max(4.5, lines.length * 4);
  };

  drawMeta('S K P D', skpdClean, true);
  drawMeta('Pengguna Anggaran/Kuasa PA', sig.kpaName, true);
  drawMeta('Bendahara Penerimaan/Pengeluaran', sig.treasurerName, true);
  drawMeta('Bulan', periodLabel, false);

  const bodyRows: any[] = [];

  for (const grp of bukuPajak.groups) {
    for (const r of grp.rows) {
      bodyRows.push([
        { content: String(r.no), styles: { halign: 'center' } },
        { content: formatDateId(r.date), styles: { halign: 'center' } },
        { content: r.description, colSpan: 2, styles: { halign: 'left' } },
        { content: formatNumber(r.pemotongan), styles: { halign: 'right' } },
        { content: formatNumber(r.penyetoran), styles: { halign: 'right' } },
        { content: '' },
      ]);
    }

    bodyRows.push(
      [
        { content: '', rowSpan: 3 },
        { content: grp.taxType.taxCode, rowSpan: 3, styles: { fontStyle: 'bold', halign: 'center', fontSize: 7 } },
        { content: grp.taxType.taxName, rowSpan: 3, styles: { fontStyle: 'bold', halign: 'left' } },
        { content: 'Bulan Ini', styles: { fontStyle: 'bold' } },
        { content: formatNumber(grp.bulanIni.pemotongan), styles: { halign: 'right' } },
        { content: formatNumber(grp.bulanIni.penyetoran), styles: { halign: 'right' } },
        { content: formatNumber(grp.bulanIni.saldo), styles: { halign: 'right' } },
      ],
      [
        { content: 's.d Bulan lalu', styles: { fontStyle: 'bold' } },
        { content: formatNumber(grp.sdBulanLalu.pemotongan), styles: { halign: 'right' } },
        { content: formatNumber(grp.sdBulanLalu.penyetoran), styles: { halign: 'right' } },
        { content: formatNumber(grp.sdBulanLalu.saldo), styles: { halign: 'right' } },
      ],
      [
        { content: 's.d. Bulan ini', styles: { fontStyle: 'bold' } },
        { content: formatNumber(grp.sdBulanIni.pemotongan), styles: { halign: 'right' } },
        { content: formatNumber(grp.sdBulanIni.penyetoran), styles: { halign: 'right' } },
        { content: formatNumber(grp.sdBulanIni.saldo), styles: { halign: 'right' } },
      ],
    );
  }

  bodyRows.push(
    [
      { content: '', rowSpan: 3 },
      { content: '', rowSpan: 3 },
      { content: '', rowSpan: 3 },
      { content: 'Bulan Ini', styles: { fontStyle: 'bold' } },
      { content: formatNumber(bukuPajak.grandTotal.bulanIni.pemotongan), styles: { halign: 'right' } },
      { content: formatNumber(bukuPajak.grandTotal.bulanIni.penyetoran), styles: { halign: 'right' } },
      { content: formatNumber(bukuPajak.grandTotal.bulanIni.saldo), styles: { halign: 'right' } },
    ],
    [
      { content: 's.d Bulan lalu', styles: { fontStyle: 'bold' } },
      { content: formatNumber(bukuPajak.grandTotal.sdBulanLalu.pemotongan), styles: { halign: 'right' } },
      { content: formatNumber(bukuPajak.grandTotal.sdBulanLalu.penyetoran), styles: { halign: 'right' } },
      { content: formatNumber(bukuPajak.grandTotal.sdBulanLalu.saldo), styles: { halign: 'right' } },
    ],
    [
      { content: 's.d. Bulan ini', styles: { fontStyle: 'bold' } },
      { content: formatNumber(bukuPajak.grandTotal.sdBulanIni.pemotongan), styles: { halign: 'right' } },
      { content: formatNumber(bukuPajak.grandTotal.sdBulanIni.penyetoran), styles: { halign: 'right' } },
      { content: formatNumber(bukuPajak.grandTotal.sdBulanIni.saldo), styles: { halign: 'right' } },
    ],
  );

  autoTable(doc, {
    startY: y + 2,
    margin: { top: m.top, left: m.left, right: m.right, bottom: m.bottom + 4 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 1.4,
      valign: 'top',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
    },
    head: [
      [
        'No.',
        'Tanggal',
        { content: 'U r a i a n', colSpan: 2 },
        'Pemotongan',
        'Penyetoran',
        'Saldo',
      ],
    ],
    columnStyles: scaleColumnStyles([9, 21, 42, 44, 23, 23, 20], usableW),
    body: bodyRows,
  });

  const finalY = (doc as any).lastAutoTable.finalY + 8;
  drawSignatureBlock(doc, finalY, organization.citySignature || 'Cilacap', periodLabel, sig, m);
  addPageFooters(doc, m);
  return doc;
}

export function downloadBukuPajakPdf(params: {
  organization: Organization;
  periodLabel: string;
  bukuPajak: BukuPajakResult;
  sig: ReportSignatories;
  margins?: Partial<PdfMarginConfig>;
}) {
  const doc = buildBukuPajakPdf(params);
  doc.save(`Buku_Pajak_PPh_${params.periodLabel.replace(/\s+/g, '_')}.pdf`);
}

export interface RekapPdfAccountRow {
  code: string;
  name: string;
  subCode: string;
  definitif: number;
  perubahan: number;
  pagu: number;
  realBulanIni: number;
  realKumulatif: number;
  sisa: number;
  pct: number;
}

export function buildRekapPdf(params: {
  organization: Organization;
  year: number;
  periodLabel: string;
  rows: RekapPdfAccountRow[];
  sig: ReportSignatories;
  margins?: Partial<PdfMarginConfig>;
}): jsPDF {
  const { organization, year, periodLabel, rows, sig } = params;
  const m = resolveMargins(params.margins, DEFAULT_LANDSCAPE_MARGINS);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableW = pageWidth - m.left - m.right;
  const centerX = m.left + usableW / 2;
  const skpdClean = organization.skpdName.replace(/ KABUPATEN CILACAP$/i, '');

  const titleY = drawPdfKop(doc, organization, m);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('REKAPITULASI PENGENDALIAN ANGGARAN & REALISASI BELANJA', centerX, titleY, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${skpdClean} — Tahun Anggaran ${year} (${periodLabel})`, centerX, titleY + 5, { align: 'center' });

  const totals = rows.reduce(
    (acc, r) => ({
      definitif: acc.definitif + r.definitif,
      perubahan: acc.perubahan + r.perubahan,
      pagu: acc.pagu + r.pagu,
      realBulanIni: acc.realBulanIni + r.realBulanIni,
      realKumulatif: acc.realKumulatif + r.realKumulatif,
      sisa: acc.sisa + r.sisa,
    }),
    { definitif: 0, perubahan: 0, pagu: 0, realBulanIni: 0, realKumulatif: 0, sisa: 0 },
  );
  const totalPct = totals.pagu > 0 ? (totals.realKumulatif / totals.pagu) * 100 : 0;

  const bodyRows: any[] = rows.map((r, i) => [
    { content: String(i + 1), styles: { halign: 'center' } },
    { content: r.subCode, styles: { halign: 'center', fontSize: 6.8 } },
    { content: r.code, styles: { halign: 'center', fontSize: 6.8 } },
    { content: r.name, styles: { halign: 'left' } },
    { content: formatNumber(r.definitif), styles: { halign: 'right' } },
    { content: formatNumber(r.perubahan), styles: { halign: 'right' } },
    { content: formatNumber(r.pagu), styles: { halign: 'right' } },
    { content: formatNumber(r.realBulanIni), styles: { halign: 'right' } },
    { content: formatNumber(r.realKumulatif), styles: { halign: 'right' } },
    { content: formatNumber(r.sisa), styles: { halign: 'right' } },
    { content: `${r.pct.toFixed(1)}%`, styles: { halign: 'right' } },
  ]);

  bodyRows.push([
    { content: '', colSpan: 3 },
    { content: 'JUMLAH TOTAL', styles: { fontStyle: 'bold', halign: 'right' } },
    { content: formatNumber(totals.definitif), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatNumber(totals.perubahan), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatNumber(totals.pagu), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatNumber(totals.realBulanIni), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatNumber(totals.realKumulatif), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatNumber(totals.sisa), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: `${totalPct.toFixed(1)}%`, styles: { halign: 'right', fontStyle: 'bold' } },
  ]);

  autoTable(doc, {
    startY: titleY + 9.5,
    margin: { top: m.top, left: m.left, right: m.right, bottom: m.bottom + 4 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 1.4,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
    },
    head: [
      [
        'No.',
        'Sub Keg',
        'Kode Rekening',
        'Nama Rekening Belanja',
        'Definitif',
        'Perubahan',
        'Pagu Aktif',
        'Real. Bln Ini',
        'Real. s.d. Ini',
        'Sisa Pagu',
        '%',
      ],
    ],
    columnStyles: scaleColumnStyles([9, 23, 28, 67, 23, 23, 23, 23, 24, 23, 11], usableW),
    body: bodyRows,
  });

  const finalY = (doc as any).lastAutoTable.finalY + 7;
  drawSignatureBlock(doc, finalY, organization.citySignature || 'Cilacap', periodLabel, sig, m);
  addPageFooters(doc, m);
  return doc;
}

export function buildLraPdf(params: {
  organization: Organization;
  periodLabel: string;
  report: LraReportResult;
  mode: 'REKAP' | 'RINCIAN';
  sig?: ReportSignatories;
  margins?: Partial<PdfMarginConfig>;
}): jsPDF {
  const { organization, periodLabel, report, mode, sig } = params;
  const m = resolveMargins(params.margins, DEFAULT_LANDSCAPE_MARGINS);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableW = pageWidth - m.left - m.right;
  const centerX = m.left + usableW / 2;

  const titleY = drawPdfKop(doc, organization, m);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(0, 0, 0);
  doc.text('REALISASI ANGGARAN', centerX, titleY, { align: 'center' });
  doc.text('BERDASARKAN PROGRAM, KEGIATAN, SUB KEGIATAN', centerX, titleY + 4.8, { align: 'center' });
  doc.text(report.skpdUpper, centerX, titleY + 9.6, { align: 'center' });
  doc.text(report.regencyUpper, centerX, titleY + 14.4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(report.periodRangeLabel, centerX, titleY + 19.2, { align: 'center' });

  const bodyRows: any[] = [];

  for (const prog of report.programs) {
    bodyRows.push([
      {
        content: '',
        styles: { fillColor: [155, 194, 230], fontStyle: 'bold', halign: 'center' },
      },
      {
        content: `${prog.code} - ${prog.name}`,
        styles: { fillColor: [155, 194, 230], fontStyle: 'bold', halign: 'left' },
      },
      {
        content: formatNumber(prog.pagu),
        styles: { fillColor: [155, 194, 230], fontStyle: 'bold', halign: 'right' },
      },
      {
        content: formatNumber(prog.realisasi),
        styles: { fillColor: [155, 194, 230], fontStyle: 'bold', halign: 'right' },
      },
      {
        content: formatNumber(prog.sisa),
        styles: { fillColor: [155, 194, 230], fontStyle: 'bold', halign: 'right' },
      },
      {
        content: formatPctComma(prog.pct),
        styles: { fillColor: [155, 194, 230], fontStyle: 'bold', halign: 'right' },
      },
    ]);

    for (const act of prog.activities) {
      bodyRows.push([
        {
          content: '',
          styles: { fillColor: [255, 230, 153], fontStyle: 'bold', halign: 'center' },
        },
        {
          content: `${act.code} - ${act.name}`,
          styles: { fillColor: [255, 230, 153], fontStyle: 'bold', halign: 'left' },
        },
        {
          content: formatNumber(act.pagu),
          styles: { fillColor: [255, 230, 153], fontStyle: 'bold', halign: 'right' },
        },
        {
          content: formatNumber(act.realisasi),
          styles: { fillColor: [255, 230, 153], fontStyle: 'bold', halign: 'right' },
        },
        {
          content: formatNumber(act.sisa),
          styles: { fillColor: [255, 230, 153], fontStyle: 'bold', halign: 'right' },
        },
        {
          content: formatPctComma(act.pct),
          styles: { fillColor: [255, 230, 153], fontStyle: 'bold', halign: 'right' },
        },
      ]);

      for (const sub of act.subActivities) {
        bodyRows.push([
          {
            content: String(sub.no),
            styles: { fillColor: [217, 217, 217], fontStyle: 'bold', halign: 'center' },
          },
          {
            content: `${sub.code} - ${sub.name}`,
            styles: { fillColor: [217, 217, 217], fontStyle: 'bold', halign: 'left' },
          },
          {
            content: formatNumber(sub.pagu),
            styles: { fillColor: [217, 217, 217], fontStyle: 'bold', halign: 'right' },
          },
          {
            content: formatNumber(sub.realisasi),
            styles: { fillColor: [217, 217, 217], fontStyle: 'bold', halign: 'right' },
          },
          {
            content: formatNumber(sub.sisa),
            styles: { fillColor: [217, 217, 217], fontStyle: 'bold', halign: 'right' },
          },
          {
            content: formatPctComma(sub.pct),
            styles: { fillColor: [217, 217, 217], fontStyle: 'bold', halign: 'right' },
          },
        ]);

        if (mode === 'RINCIAN') {
          bodyRows.push([
            {
              content: '',
              styles: { fillColor: [198, 224, 180], fontStyle: 'bold', halign: 'center' },
            },
            {
              content: report.skpdLine,
              styles: { fillColor: [198, 224, 180], fontStyle: 'bold', halign: 'left' },
            },
            { content: '', styles: { fillColor: [198, 224, 180] } },
            { content: '', styles: { fillColor: [198, 224, 180] } },
            { content: '', styles: { fillColor: [198, 224, 180] } },
            { content: '', styles: { fillColor: [198, 224, 180] } },
          ]);

          for (const rek of sub.rekeningRows) {
            bodyRows.push([
              { content: '', styles: { fillColor: [255, 255, 255], halign: 'center' } },
              {
                content: `${rek.code} - ${rek.name}`,
                styles: { fillColor: [255, 255, 255], halign: 'left' },
              },
              {
                content: formatNumber(rek.pagu),
                styles: { fillColor: [255, 255, 255], halign: 'right' },
              },
              {
                content: formatNumber(rek.realisasi),
                styles: { fillColor: [255, 255, 255], halign: 'right' },
              },
              {
                content: formatNumber(rek.sisa),
                styles: { fillColor: [255, 255, 255], halign: 'right' },
              },
              {
                content: formatPctComma(rek.pct),
                styles: { fillColor: [255, 255, 255], halign: 'right' },
              },
            ]);
          }
        }
      }
    }
  }

  bodyRows.push([
    {
      content: 'JUMLAH',
      colSpan: 2,
      styles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
    },
    {
      content: formatNumber(report.totalPagu),
      styles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'right' },
    },
    {
      content: formatNumber(report.totalRealisasi),
      styles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'right' },
    },
    {
      content: formatNumber(report.totalSisa),
      styles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'right' },
    },
    {
      content: formatPctComma(report.totalPct),
      styles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'right' },
    },
  ]);

  bodyRows.push([
    {
      content: 'PERSENTASE REALISASI KEUANGAN',
      colSpan: 2,
      styles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
    },
    {
      content: formatPctComma(report.totalPct),
      styles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
    },
    { content: '', styles: { fillColor: [255, 255, 255] } },
    { content: '', styles: { fillColor: [255, 255, 255] } },
    { content: '', styles: { fillColor: [255, 255, 255] } },
  ]);

  autoTable(doc, {
    startY: titleY + 23,
    margin: { top: m.top, left: m.left, right: m.right, bottom: m.bottom + 4 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.4,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 1.5,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
    },
    head: [['NO', 'KEGIATAN', 'PAGU ANGGARAN', 'REALISASI', 'SISA PAGU', '%']],
    columnStyles: scaleColumnStyles([12, 152, 34, 34, 34, 17], usableW),
    body: bodyRows,
  });

  if (sig) {
    const finalY = (doc as any).lastAutoTable.finalY + 7;
    drawSignatureBlock(doc, finalY, organization.citySignature || 'Cilacap', periodLabel, sig, m);
  }

  addPageFooters(doc, m);
  return doc;
}

export interface NpdPdfLineItem {
  account?: BudgetAccount;
  code: string;
  name: string;
  pagu: number;
  realisasiSebelumnya: number;
  sisaPagu: number;
  pengajuanAmount: number;
}

export function buildNpdPdf(params: {
  organization: Organization;
  year: number;
  npd: Transaction;
  activity?: Activity;
  subActivity?: SubActivity;
  items: NpdPdfLineItem[];
  kpaName?: string;
  kpaNip?: string;
  kpaLabel?: string;
  pptkName: string;
  pptkNip: string;
  treasurerName: string;
  treasurerNip: string;
  treasurerLabel: string;
  margins?: Partial<PdfMarginConfig>;
}): jsPDF {
  const {
    organization,
    year,
    npd,
    activity,
    subActivity,
    items,
    kpaName,
    kpaNip,
    kpaLabel = 'Kuasa Pengguna Anggaran',
    pptkName,
    pptkNip,
    treasurerName,
    treasurerNip,
    treasurerLabel,
  } = params;

  const m = resolveMargins(params.margins, DEFAULT_PORTRAIT_MARGINS);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const usableW = pageWidth - m.left - m.right;
  const centerX = m.left + usableW / 2;
  const skpdClean = organization.skpdName.replace(/ KABUPATEN CILACAP$/i, '');

  // Header Kop Seragam + Logo
  const titleY = drawPdfKop(doc, organization, m);

  // Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(0, 0, 0);
  doc.text('NOTA PENCAIRAN DANA (NPD)', centerX, titleY, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Nomor : ${npd.txNumber}`, centerX, titleY + 5, { align: 'center' });

  // Metadata Pengajuan
  let y = titleY + 11.5;
  doc.setFontSize(8.5);
  const drawMeta = (label: string, val: string, bold = false) => {
    doc.setFont('helvetica', 'normal');
    doc.text(label, m.left, y);
    doc.text(':', m.left + 38, y);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    const lines = doc.splitTextToSize(val || '-', Math.max(60, usableW - 42));
    doc.text(lines, m.left + 41, y);
    y += Math.max(4.6, lines.length * 4);
  };

  drawMeta('S K P D', skpdClean, true);
  drawMeta('Tahun Anggaran', String(year), true);
  drawMeta('Tanggal Pengajuan', formatDateLongId(npd.txDate), false);
  drawMeta('Jenis Pencairan', formatPaymentMethodLabel(npd.paymentMethod), true);
  drawMeta('Kegiatan', activity ? `${activity.code} - ${activity.name}` : '-', false);
  drawMeta('Sub Kegiatan', subActivity ? `${subActivity.code} - ${subActivity.name}` : '-', true);
  drawMeta('Keperluan / Uraian', npd.description || '-', false);

  // Table Rincian Rekening Belanja
  // Urutan kolom: No | Kode Rekening / Uraian | Pagu Anggaran | Realisasi s.d. Bulan Ini | Jumlah Pengajuan NPD | Sisa Pagu setelah NPD
  const totalPengajuan = items.reduce((s, it) => s + it.pengajuanAmount, 0) || npd.grossAmount;
  const totalPagu = items.reduce((s, it) => s + it.pagu, 0);
  const totalReal = items.reduce((s, it) => s + it.realisasiSebelumnya, 0);
  const totalSisa = items.reduce((s, it) => s + it.sisaPagu, 0);

  const bodyRows: any[] = items.map((it, idx) => [
    { content: String(idx + 1), styles: { halign: 'center' } },
    { content: `${it.code}\n${it.name}`, styles: { halign: 'left' } },
    { content: formatNumber(it.pagu), styles: { halign: 'right' } },
    { content: formatNumber(it.realisasiSebelumnya), styles: { halign: 'right' } },
    { content: formatNumber(it.pengajuanAmount), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatNumber(it.sisaPagu), styles: { halign: 'right' } },
  ]);

  bodyRows.push([
    { content: 'JUMLAH PENGAJUAN NPD', colSpan: 2, styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatNumber(totalPagu), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatNumber(totalReal), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatNumber(totalPengajuan), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatNumber(totalSisa), styles: { halign: 'right', fontStyle: 'bold' } },
  ]);

  autoTable(doc, {
    startY: y + 2,
    margin: { top: m.top, left: m.left, right: m.right, bottom: m.bottom + 4 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 1.8,
      valign: 'top',
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
    },
    head: [
      [
        'No.',
        'Kode Rekening / Uraian',
        'Pagu Anggaran\n(Rp)',
        'Realisasi s.d.\nBulan Ini (Rp)',
        'Jumlah Pengajuan\nNPD (Rp)',
        'Sisa Pagu\nsetelah NPD (Rp)',
      ],
    ],
    columnStyles: scaleColumnStyles([9, 73, 25, 25, 25, 25], usableW),
    body: bodyRows,
  });

  let fy = (doc as any).lastAutoTable.finalY + 6;
  if (fy + 76 > pageHeight - m.bottom) {
    doc.addPage();
    fy = m.top + 4;
  }

  // Terbilang
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  const terbilangLines = doc.splitTextToSize(
    `Terbilang : ${terbilangRupiah(totalPengajuan)}`,
    usableW,
  );
  doc.text(terbilangLines, m.left, fy);
  fy += terbilangLines.length * 4.2 + 7;

  if (fy + 64 > pageHeight - m.bottom) {
    doc.addPage();
    fy = m.top + 4;
  }

  // Signature Block: PPTK, Bendahara (BPP/BP), dan Mengetahui PA/KPA
  const leftX = m.left + usableW * 0.23;
  const rightX = m.left + usableW * 0.77;
  const city = organization.citySignature || 'Cilacap';

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);

  doc.text('Mengajukan,', leftX, fy, { align: 'center' });
  doc.text('Pejabat Pelaksana Teknis Kegiatan (PPTK)', leftX, fy + 4.5, { align: 'center' });

  doc.text(`${city}, ${formatDateLongId(npd.txDate)}`, rightX, fy, { align: 'center' });
  doc.text(treasurerLabel, rightX, fy + 4.5, { align: 'center' });

  const sigNameY = fy + 22;
  doc.setFont('helvetica', 'bold');
  doc.text(pptkName, leftX, sigNameY, { align: 'center' });
  const pptkW = doc.getTextWidth(pptkName);
  doc.line(leftX - pptkW / 2, sigNameY + 0.8, leftX + pptkW / 2, sigNameY + 0.8);

  doc.text(treasurerName, rightX, sigNameY, { align: 'center' });
  const trW = doc.getTextWidth(treasurerName);
  doc.line(rightX - trW / 2, sigNameY + 0.8, rightX + trW / 2, sigNameY + 0.8);

  doc.setFont('helvetica', 'normal');
  doc.text(`NIP. ${pptkNip}`, leftX, sigNameY + 4.5, { align: 'center' });
  doc.text(`NIP. ${treasurerNip}`, rightX, sigNameY + 4.5, { align: 'center' });

  if (kpaName) {
    const kpaHeaderY = sigNameY + 12;
    doc.text('Mengetahui,', centerX, kpaHeaderY, { align: 'center' });
    doc.text(kpaLabel, centerX, kpaHeaderY + 4.5, { align: 'center' });

    const kpaNameY = kpaHeaderY + 23;
    doc.setFont('helvetica', 'bold');
    doc.text(kpaName, centerX, kpaNameY, { align: 'center' });
    const kpaW = doc.getTextWidth(kpaName);
    doc.line(centerX - kpaW / 2, kpaNameY + 0.8, centerX + kpaW / 2, kpaNameY + 0.8);

    doc.setFont('helvetica', 'normal');
    doc.text(`NIP. ${kpaNip || '-'}`, centerX, kpaNameY + 4.5, { align: 'center' });
  }

  addPageFooters(doc, m);
  return doc;
}

export interface KuitansiPdfParams {
  organization: Organization;
  fiscalYearNumber: number;
  tx: Transaction;
  subActivity?: SubActivity;
  budgetAccount?: BudgetAccount;
  receivedFromText: string;
  kpaName: string;
  kpaNip: string;
  kpaLabel: string;
  pptkName: string;
  pptkNip: string;
  treasurerName: string;
  treasurerNip: string;
  treasurerLabel: string;
  pbppName?: string;
  pbppNip?: string;
  margins?: Partial<PdfMarginConfig>;
  fontFamily?: PdfFontFamily;
  fontSize?: number;
  receiptWidthMm?: number;
  receiptHeightMm?: number;
  showGoodsReceiverSignature?: boolean;
  showRecipientSignature?: boolean;
}

function formatTerbilangTitleCase(amount: number): string {
  const raw = terbilangRupiah(amount)
    .replace(/^\(/, '')
    .replace(/\)$/, '')
    .trim();
  const titled = raw
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
  return `${titled}.`;
}

export function buildKuitansiPdf(params: KuitansiPdfParams): jsPDF {
  const {
    organization,
    fiscalYearNumber,
    tx,
    subActivity,
    budgetAccount,
    receivedFromText,
    kpaName,
    kpaNip,
    kpaLabel,
    pptkName,
    pptkNip,
    treasurerName,
    treasurerNip,
    treasurerLabel,
    pbppName = '',
    pbppNip = '',
  } = params;

  const m = resolveMargins(params.margins, DEFAULT_KUITANSI_MARGINS);
  const fontFamily: PdfFontFamily = params.fontFamily || DEFAULT_KUITANSI_FONT.fontFamily;
  const baseSize = Math.max(
    6.5,
    Math.min(13, Number(params.fontSize) || DEFAULT_KUITANSI_FONT.fontSize),
  );
  const scale = baseSize / 9.5;

  const govFontSize = Math.max(6, Number((baseSize * 1.18).toFixed(2)));
  const titleFontSize = Math.max(7, Number((baseSize * 1.36).toFixed(2)));
  const metaFontSize = Math.max(5.5, Number((baseSize * 0.94).toFixed(2)));
  const amtFontSize = Math.max(6.5, Number((baseSize * 1.10).toFixed(2)));
  const sigFontSize = Math.max(5.5, Number((baseSize * 0.88).toFixed(2)));
  const nipFontSize = Math.max(5.2, Number((baseSize * 0.84).toFixed(2)));

  // F4 Portrait = 215 x 330 mm (lebar dapat disesuaikan 160-260 mm); kuitansi di setengah halaman atas
  const targetWidthMm = Math.max(
    160,
    Math.min(260, Number(params.receiptWidthMm) || DEFAULT_KUITANSI_FONT.receiptWidthMm || 215),
  );
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [targetWidthMm, 330] });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const usableW = pageWidth - m.left - m.right;
  const rightEdge = m.left + usableW;
  const requestedHeight = Number(params.receiptHeightMm) || DEFAULT_KUITANSI_FONT.receiptHeightMm || 163;
  const maxReceiptHeight = Math.max(135, Math.min(pageHeight - m.bottom, requestedHeight));
  const bottomLimit = Math.max(120, maxReceiptHeight - m.bottom);

  const city = organization.citySignature || 'Cilacap';
  const monthNum =
    Number(tx.month) || parseInt((tx.txDate || '').split('-')[1] || '1', 10) || 1;
  const monthName = MONTH_NAMES_ID[monthNum - 1] || '';
  const txYear = (tx.txDate || '').split('-')[0] || String(fiscalYearNumber);
  const monthYearBlankDay = `          ${monthName} ${txYear}`.trimEnd();

  doc.setTextColor(0, 0, 0);

  // Measure body label width so colon aligns cleanly across font families & sizes
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(baseSize);
  const bodyLabelWidth = doc.getTextWidth('Untuk Pembayaran');
  const labelX = m.left;
  const colonX = labelX + Math.max(26, bodyLabelWidth + 2);
  const valX = colonX + 2.5;

  // --- TOP HEADER: PEMERINTAH KABUPATEN (kiri) & SURAT BUKTI PEMBAYARAN (kanan) ---
  const regencyRaw = (organization.regencyName || 'KABUPATEN CILACAP').trim().toUpperCase();
  const regencyWords = regencyRaw.split(/\s+/).filter(Boolean);
  const govLine1 = regencyWords.length >= 2 ? `PEMERINTAH ${regencyWords[0]}` : 'PEMERINTAH KABUPATEN';
  const govLine2 = regencyWords.length >= 2 ? regencyWords.slice(1).join(' ') : regencyRaw;

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(govFontSize);
  const govUnderlineW = Math.max(doc.getTextWidth(govLine1), doc.getTextWidth(govLine2)) + 2;
  const leftHeaderCenterX = m.left + govUnderlineW / 2;
  const govY1 = m.top + Math.max(3, govFontSize * 0.34);
  const govY2 = govY1 + Math.max(3.4, govFontSize * 0.40);

  doc.text(govLine1, leftHeaderCenterX, govY1, { align: 'center' });
  doc.text(govLine2, leftHeaderCenterX, govY2, { align: 'center' });
  doc.setLineWidth(0.35);
  doc.line(m.left, govY2 + 1.1, m.left + govUnderlineW, govY2 + 1.1);

  // Title Top-Right (flush near rightEdge)
  const titleText = 'SURAT BUKTI PEMBAYARAN';
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(titleFontSize);
  const titleW = doc.getTextWidth(titleText);
  const preferredRightX = m.left + usableW * 0.58;
  const rightBlockX = Math.max(m.left + govUnderlineW + 4, Math.min(preferredRightX, rightEdge - titleW));
  const rightBlockW = Math.max(40, rightEdge - rightBlockX);
  const titleY = m.top + Math.max(4.0, titleFontSize * 0.38);
  doc.text(titleText, rightBlockX, titleY);
  doc.setLineWidth(0.4);
  doc.line(rightBlockX, titleY + 1.1, rightBlockX + Math.min(titleW, rightBlockW), titleY + 1.1);

  // Right Metadata (Nomor, Lembar, SKPD)
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(metaFontSize);
  const rMetaColonX = rightBlockX + Math.max(13, doc.getTextWidth('Lembar') + 2.5);
  const rMetaValX = rMetaColonX + 2.2;
  const metaStep = Math.max(3.3, Math.min(4.8, metaFontSize * 0.46));

  let ry = titleY + metaStep + 0.8;
  doc.text('Nomor', rightBlockX, ry);
  doc.text(':', rMetaColonX, ry);
  doc.text((tx.txNumber || tx.bkuNumber || '').trim(), rMetaValX, ry);

  ry += metaStep;
  doc.text('Lembar', rightBlockX, ry);
  doc.text(':', rMetaColonX, ry);
  doc.text('I / II / III / IV', rMetaValX, ry);

  ry += metaStep;
  const skpdLines: string[] = doc.splitTextToSize(organization.skpdName || '', rightBlockW);
  doc.text(skpdLines.slice(0, 2), rightBlockX, ry);

  // Left Metadata (Tahun Anggaran, Kode Rekening, Telah Terima dari)
  const leftMetaColonX = labelX + Math.max(22, doc.getTextWidth('Tahun Anggaran') + 2);
  const leftMetaValX = leftMetaColonX + 2.5;
  const leftMetaMaxW = Math.max(40, rightBlockX - leftMetaValX - 3);

  const kodeRekening =
    subActivity?.code && budgetAccount?.code
      ? budgetAccount.code.startsWith(subActivity.code)
        ? budgetAccount.code
        : `${subActivity.code}.${budgetAccount.code}`
      : budgetAccount?.code || subActivity?.code || '-';

  let ly = govY2 + metaStep + 1.2;
  doc.text('Tahun Anggaran', labelX, ly);
  doc.text(':', leftMetaColonX, ly);
  doc.text(String(fiscalYearNumber), leftMetaValX, ly);

  ly += metaStep;
  doc.text('Kode Rekening', labelX, ly);
  doc.text(':', leftMetaColonX, ly);
  const rekLines: string[] = doc.splitTextToSize(kodeRekening, leftMetaMaxW);
  doc.text(rekLines.slice(0, 2), leftMetaValX, ly);
  ly += rekLines.length > 1 ? metaStep * 1.9 : metaStep;

  const diterimaDariText = (receivedFromText || treasurerLabel || 'Bendahara Pengeluaran').trim();
  const receivedLines: string[] = doc.splitTextToSize(
    `Telah Terima dari ${diterimaDariText}`,
    Math.max(45, rightBlockX - leftMetaValX - 2),
  );
  doc.text(receivedLines.slice(0, 2), leftMetaValX, ly);
  if (receivedLines.length > 1) ly += metaStep * 0.9;

  // --- BODY FIELDS ---
  let y = Math.max(ly, ry + (skpdLines.length > 1 ? metaStep * 0.95 : 0)) + Math.max(5.5, 6.8 * scale);

  // Uang sebesar + slanted gray parallelogram
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(baseSize);
  doc.text('Uang sebesar', labelX, y);
  doc.text(':', colonX, y);

  const amtText = `Rp. ${formatNumber(tx.grossAmount)},-`;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(amtFontSize);
  const amtW = doc.getTextWidth(amtText);

  const boxX = valX + 1.5;
  const boxH = Math.max(5.8, amtFontSize * 0.65);
  const boxY = y - boxH + 1.9;
  const boxW = Math.max(60, amtW + 18);
  const slant = 5.5;

  // Fill parallelogram with 2 triangles + crisp black outline
  doc.setFillColor(196, 200, 206);
  doc.triangle(boxX + slant, boxY, boxX + slant + boxW, boxY, boxX, boxY + boxH, 'F');
  doc.triangle(
    boxX + slant + boxW,
    boxY,
    boxX + boxW,
    boxY + boxH,
    boxX,
    boxY + boxH,
    'F',
  );
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.28);
  doc.line(boxX + slant, boxY, boxX + slant + boxW, boxY);
  doc.line(boxX + slant + boxW, boxY, boxX + boxW, boxY + boxH);
  doc.line(boxX + boxW, boxY + boxH, boxX, boxY + boxH);
  doc.line(boxX, boxY + boxH, boxX + slant, boxY);

  doc.text(amtText, boxX + (boxW + slant) / 2, boxY + boxH * 0.69, { align: 'center' });

  // Dengan huruf (ruled line)
  const rowStep = Math.max(3.6, Math.min(5.2, baseSize * 0.47));
  y += Math.max(6.4, boxH + 1.3);
  const lineMaxW = rightEdge - valX;
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(baseSize);
  doc.text('Dengan huruf', labelX, y);
  doc.text(':', colonX, y);

  const terbilangText = formatTerbilangTitleCase(tx.grossAmount);
  const terbilangLines: string[] = doc.splitTextToSize(terbilangText, lineMaxW - 2);
  const shownTerbilang = terbilangLines.slice(0, 2);
  shownTerbilang.forEach((ln, idx) => {
    const lineY = y + idx * rowStep;
    doc.text(ln, valX, lineY);
    doc.setLineWidth(0.22);
    doc.line(valX, lineY + 0.95, rightEdge, lineY + 0.95);
  });

  // Untuk Pembayaran (4 ruled lines + right Rp. column + Jumlah row)
  y += shownTerbilang.length > 1 ? rowStep * 2 + 1.0 : rowStep + 1.4;

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(baseSize);
  const formattedGross = formatNumber(tx.grossAmount);
  const rpColW = Math.max(38, doc.getTextWidth(formattedGross) + 14);
  const rpColX = rightEdge - rpColW;
  const descColW = Math.max(50, rpColX - valX - 2.5);

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(baseSize);
  doc.text('Untuk Pembayaran', labelX, y);
  doc.text(':', colonX, y);

  const descWrapped: string[] = doc.splitTextToSize(tx.description || '-', descColW);
  const descLines = [0, 1, 2, 3].map((i) => descWrapped[i] || '');

  for (let i = 0; i < 4; i++) {
    const rowY = y + i * rowStep;
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(baseSize);
    if (descLines[i]) {
      doc.text(descLines[i], valX, rowY);
    }
    doc.setLineWidth(0.22);
    doc.line(valX, rowY + 0.9, rpColX - 2.5, rowY + 0.9);

    // Right Rp. column
    doc.text('Rp.', rpColX, rowY);
    if (i === 0) {
      doc.text(formattedGross, rightEdge, rowY, { align: 'right' });
    }
    doc.setLineWidth(i === 3 ? 0.35 : 0.22);
    doc.line(rpColX, rowY + 0.9, rightEdge, rowY + 0.9);
  }

  // Row 5: J u m l a h
  const jumlahY = y + 4 * rowStep;
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(baseSize);
  doc.text('J u m l a h', rpColX - 18, jumlahY, { align: 'center' });
  doc.text('Rp.', rpColX, jumlahY);
  doc.setFont(fontFamily, 'bold');
  doc.text(formattedGross, rightEdge, jumlahY, { align: 'right' });
  doc.setLineWidth(0.25);
  doc.line(rpColX, jumlahY + 0.9, rightEdge, jumlahY + 0.9);

  // Untuk pekerjaan (Sub Kegiatan)
  y = jumlahY + rowStep + 0.6;
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(baseSize);
  doc.text('Untuk pekerjaan', labelX, y);
  doc.text(':', colonX, y);

  const subText = subActivity ? subActivity.name || subActivity.code : '-';
  const subWrapped: string[] = doc.splitTextToSize(subText, descColW);
  for (let i = 0; i < 2; i++) {
    const rowY = y + i * rowStep;
    if (subWrapped[i]) {
      doc.text(subWrapped[i], valX, rowY);
    }
    doc.setLineWidth(0.22);
    doc.line(valX, rowY + 0.9, rpColX - 2.5, rowY + 0.9);
  }

  // --- BOTTOM SIGNATURE GRID (3 columns when recipient shown, 2 columns if recipient hidden) ---
  const showGoodsSig = params.showGoodsReceiverSignature !== false;
  const showRecipientSig = params.showRecipientSignature !== false;
  const sigTopY = Math.min(y + 2 * rowStep + 1.8, bottomLimit - 52);
  const sigBottomY = bottomLimit;
  const colCount = showRecipientSig ? 3 : 2;
  const colW = usableW / colCount;
  const col1End = m.left + colW;
  const col2End = m.left + colW * 2;
  const c1X = m.left + colW * 0.5;
  const c2X = col1End + colW * 0.5;
  const c3X = col2End + colW * 0.5;

  const sigLineGap = Math.max(3.0, sigFontSize * 0.43);
  const nameLineGap = Math.max(3.0, sigFontSize * 0.43);
  const nipLineOffset = Math.max(3.1, nipFontSize * 0.44);

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.25);
  doc.line(m.left, sigTopY, rightEdge, sigTopY);
  doc.line(col1End, sigTopY, col1End, sigBottomY);
  if (showRecipientSig) {
    doc.line(col2End, sigTopY, col2End, sigBottomY);
  }

  const drawUnderlinedCenteredName = (
    name: string,
    xCenter: number,
    nameY: number,
    maxColW: number,
  ): number => {
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(sigFontSize);
    const lines: string[] = doc.splitTextToSize(name, maxColW - 3);
    const shown = lines.slice(0, 2);
    shown.forEach((ln, idx) => {
      const lyPos = nameY + idx * nameLineGap;
      doc.text(ln, xCenter, lyPos, { align: 'center' });
      const w = doc.getTextWidth(ln);
      doc.setLineWidth(0.22);
      doc.line(xCenter - w / 2, lyPos + 0.65, xCenter + w / 2, lyPos + 0.65);
    });
    return shown.length;
  };

  const availSigH = sigBottomY - sigTopY;
  const row1Y = sigTopY + Math.max(3.3, sigFontSize * 0.44);
  const row2Y = row1Y + sigLineGap;
  const topNameY = sigTopY + Math.round(availSigH * 0.35);
  const midLabel1Y = Math.max(
    topNameY + nameLineGap + nipLineOffset + 3.2,
    sigTopY + Math.round(availSigH * 0.53),
  );
  const midLabel2Y = midLabel1Y + sigLineGap;
  const botNameY = sigBottomY - (nameLineGap + nipLineOffset + 0.6);

  // COLUMN 1 (LEFT): Barang tsb telah diterima (opsional, default muncul) + Mengetahui PPTK
  if (showGoodsSig) {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(sigFontSize);
    doc.text('Barang tsb. telah diterima pada', c1X, row1Y, {
      align: 'center',
      maxWidth: colW - 2,
    });
    doc.text(`Tgl. ${monthYearBlankDay}`, c1X, row2Y, {
      align: 'center',
      maxWidth: colW - 2,
    });

    if (pbppName.trim()) {
      const pbppLines = drawUnderlinedCenteredName(pbppName.trim(), c1X, topNameY, colW);
      if (pbppNip.trim()) {
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(nipFontSize);
        doc.text(`NIP. ${pbppNip.trim()}`, c1X, topNameY + pbppLines * nameLineGap + 0.3, {
          align: 'center',
        });
      }
    }
  }

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(sigFontSize);
  doc.text('Mengetahui', c1X, midLabel1Y, { align: 'center' });
  doc.text('Pejabat Pelaksana Teknis Kegiatan', c1X, midLabel2Y, {
    align: 'center',
    maxWidth: colW - 2,
  });
  const pptkLines = drawUnderlinedCenteredName(pptkName || '-', c1X, botNameY, colW);
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(nipFontSize);
  doc.text(`NIP. ${pptkNip || '-'}`, c1X, botNameY + pptkLines * nameLineGap + 0.3, {
    align: 'center',
  });

  // COLUMN 2 (MIDDLE / RIGHT IF 2 COL): Setuju dibayar KPA/PA + Dibayarkan pd tgl BP/BPP
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(sigFontSize);
  doc.text('Setuju dibayar', c2X, row1Y, { align: 'center' });
  doc.text(kpaLabel || 'Kuasa Pengguna Anggaran', c2X, row2Y, {
    align: 'center',
    maxWidth: colW - 2,
  });

  const kpaLines = drawUnderlinedCenteredName(kpaName || '-', c2X, topNameY, colW);
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(nipFontSize);
  doc.text(`NIP. ${kpaNip || '-'}`, c2X, topNameY + kpaLines * nameLineGap + 0.3, {
    align: 'center',
  });

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(sigFontSize);
  doc.text(`Dibayarkan pd tgl. ${monthYearBlankDay}`, c2X, midLabel1Y, {
    align: 'center',
    maxWidth: colW - 2,
  });
  doc.text(treasurerLabel || 'Bendahara Pengeluaran Pembantu', c2X, midLabel2Y, {
    align: 'center',
    maxWidth: colW - 2,
  });
  const treasLines = drawUnderlinedCenteredName(treasurerName || '-', c2X, botNameY, colW);
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(nipFontSize);
  doc.text(`NIP. ${treasurerNip || '-'}`, c2X, botNameY + treasLines * nameLineGap + 0.3, {
    align: 'center',
  });

  // COLUMN 3 (RIGHT): City, Month Year + Vendor space + Alamat : (opsional, default muncul)
  if (showRecipientSig) {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(sigFontSize);
    doc.text(`${city}, ${monthYearBlankDay}`, c3X, row2Y, {
      align: 'center',
      maxWidth: colW - 2,
    });

    const recipientDisplay = (tx.recipientName || '').trim();
    if (recipientDisplay) {
      drawUnderlinedCenteredName(
        recipientDisplay,
        c3X,
        botNameY - Math.max(8.5, nameLineGap * 2.3),
        colW,
      );
    }

    const alamatY = botNameY + 1.5;
    const alamatLabelX = col2End + 2.5;
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(sigFontSize);
    const alamatLineStartX = alamatLabelX + Math.max(12, doc.getTextWidth('Alamat :') + 1.5);
    doc.text('Alamat :', alamatLabelX, alamatY);
    doc.setLineWidth(0.22);
    doc.line(alamatLineStartX, alamatY + 0.9, rightEdge, alamatY + 0.9);
  }

  return doc;
}


