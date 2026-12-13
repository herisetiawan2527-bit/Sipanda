import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import jsPDF from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Download,
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PdfFontConfig, PdfFontFamily, PdfMarginConfig } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfPreviewModalProps {
  isOpen: boolean;
  title: string;
  fileName: string;
  pdfDoc?: jsPDF | null;
  buildPdf?: (margins: PdfMarginConfig, fontConfig: PdfFontConfig) => jsPDF;
  defaultMargins?: PdfMarginConfig;
  defaultFont?: PdfFontConfig;
  showFontControls?: boolean;
  onClose: () => void;
  onDownloaded?: () => void;
}

interface RenderedPage {
  pageNumber: number;
  dataUrl: string;
  printDataUrl: string;
  width: number;
  height: number;
}

const FALLBACK_MARGINS: PdfMarginConfig = { top: 14, right: 14, bottom: 14, left: 14 };
const FALLBACK_FONT: PdfFontConfig = {
  fontFamily: 'helvetica',
  fontSize: 12,
  receiptWidthMm: 220,
  receiptHeightMm: 180,
  showGoodsReceiverSignature: true,
  showRecipientSignature: true,
};

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({
  isOpen,
  title,
  fileName,
  pdfDoc,
  buildPdf,
  defaultMargins,
  defaultFont,
  showFontControls = false,
  onClose,
  onDownloaded,
}) => {
  const initialMargins = useMemo(
    () => defaultMargins || FALLBACK_MARGINS,
    [defaultMargins],
  );
  const initialFont = useMemo(
    () => defaultFont || FALLBACK_FONT,
    [defaultFont],
  );

  const [margins, setMargins] = useState<PdfMarginConfig>(initialMargins);
  const [fontConfig, setFontConfig] = useState<PdfFontConfig>(initialFont);
  const [zoom, setZoom] = useState<number>(1.05);
  const [renderedPages, setRenderedPages] = useState<RenderedPage[]>([]);
  const [rendering, setRendering] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string>('');
  const [printNotice, setPrintNotice] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setMargins(initialMargins);
      setFontConfig(initialFont);
      setPrintNotice('');
    }
  }, [isOpen, initialMargins, initialFont]);

  const activeDoc = useMemo(() => {
    if (!isOpen) return null;
    if (buildPdf) {
      try {
        return buildPdf(margins, fontConfig);
      } catch (err) {
        console.error('Failed building PDF with margins:', err);
        return pdfDoc || null;
      }
    }
    return pdfDoc || null;
  }, [isOpen, buildPdf, margins, fontConfig, pdfDoc]);

  useEffect(() => {
    if (!isOpen || !activeDoc) {
      setRenderedPages([]);
      return;
    }

    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    const renderPdfPages = async () => {
      setRendering(true);
      setRenderError('');
      try {
        const buffer = activeDoc.output('arraybuffer');
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const pdf = await loadingTask.promise;
        if (cancelled) return;

        const pages: RenderedPage[] = [];
        const renderScale = 2.0; // crisp HiDPI render scale

        for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
          if (cancelled) return;
          const page = await pdf.getPage(pageNo);
          const baseViewport = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: renderScale });

          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({
            canvasContext: ctx,
            viewport,
            canvas,
          }).promise;

          const dataUrl = canvas.toDataURL('image/png');
          let printDataUrl = dataUrl;

          // For upper-half F4 receipt prints, crop empty lower half only during direct print
          // so browsers set to A4/Letter do not scale down the 330mm tall sheet by 15-25%.
          if (showFontControls && fontConfig.receiptHeightMm) {
            const pageHeightMm = activeDoc.internal.pageSize.getHeight();
            const cropMm = Math.min(pageHeightMm, Math.max(135, fontConfig.receiptHeightMm + 2));
            if (cropMm < pageHeightMm - 10) {
              const cropHeightPx = Math.min(
                canvas.height,
                Math.max(100, Math.ceil((cropMm / pageHeightMm) * canvas.height)),
              );
              const cropCanvas = document.createElement('canvas');
              cropCanvas.width = canvas.width;
              cropCanvas.height = cropHeightPx;
              const cropCtx = cropCanvas.getContext('2d');
              if (cropCtx) {
                cropCtx.fillStyle = '#ffffff';
                cropCtx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
                cropCtx.drawImage(
                  canvas,
                  0,
                  0,
                  canvas.width,
                  cropHeightPx,
                  0,
                  0,
                  canvas.width,
                  cropHeightPx,
                );
                printDataUrl = cropCanvas.toDataURL('image/png');
              }
            }
          }

          pages.push({
            pageNumber: pageNo,
            dataUrl,
            printDataUrl,
            width: baseViewport.width,
            height: baseViewport.height,
          });
        }

        if (!cancelled) {
          setRenderedPages(pages);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('PDF canvas render error:', err);
          setRenderError(
            err instanceof Error
              ? err.message
              : 'Gagal merender pratinjau PDF di browser.',
          );
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    renderPdfPages();

    return () => {
      cancelled = true;
      loadingTask?.destroy().catch(() => {});
    };
  }, [isOpen, activeDoc]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !activeDoc) return null;

  const pageCount = activeDoc.getNumberOfPages();

  const updateMargin = (key: keyof PdfMarginConfig, raw: string) => {
    const parsed = Number(raw);
    const val = Number.isFinite(parsed) ? Math.max(0, Math.min(45, Math.round(parsed))) : 0;
    setMargins((prev) => ({ ...prev, [key]: val }));
  };

  const updateFontSize = (nextRaw: number) => {
    const clamped = Math.max(6.5, Math.min(13, Math.round(nextRaw * 2) / 2));
    setFontConfig((prev) => ({ ...prev, fontSize: clamped }));
  };

  const updateReceiptWidth = (nextRaw: number) => {
    const clamped = Math.max(160, Math.min(260, Math.round(nextRaw)));
    setFontConfig((prev) => ({ ...prev, receiptWidthMm: clamped }));
  };

  const updateReceiptHeight = (nextRaw: number) => {
    const clamped = Math.max(140, Math.min(200, Math.round(nextRaw)));
    setFontConfig((prev) => ({ ...prev, receiptHeightMm: clamped }));
  };

  const handleConfirmPrintDownload = () => {
    activeDoc.save(fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`);
    onDownloaded?.();
    onClose();
  };

  const tryPdfIframePrintFallback = () => {
    try {
      const pdfBlob = activeDoc.output('blob');
      const blobUrl = URL.createObjectURL(pdfBlob);
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '1px';
      iframe.style.height = '1px';
      iframe.style.opacity = '0';
      iframe.style.pointerEvents = 'none';
      iframe.style.border = '0';

      const removeIframe = () => {
        window.setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(blobUrl);
        }, 1500);
      };

      let handled = false;
      iframe.onload = () => {
        if (handled) return;
        handled = true;
        try {
          let frameBeforePrint = false;
          const onFrameBeforePrint = () => {
            frameBeforePrint = true;
          };
          iframe.contentWindow?.addEventListener('beforeprint', onFrameBeforePrint, { once: true });
          iframe.contentWindow?.focus();
          const started = Date.now();
          iframe.contentWindow?.print();
          const elapsed = Date.now() - started;
          if (!frameBeforePrint && elapsed < 120) {
            setPrintNotice(
              'Dialog print langsung diblokir oleh mode preview/iframe browser. Klik Download PDF untuk mencetak file PDF, atau buka aplikasi di tab browser baru.',
            );
          }
        } catch {
          setPrintNotice(
            'Browser memblokir print langsung dari iframe ini. Silakan klik tombol Download PDF untuk mencetak.',
          );
        }
        removeIframe();
      };

      iframe.src = blobUrl;
      document.body.appendChild(iframe);
    } catch {
      setPrintNotice(
        'Print langsung tidak tersedia di browser ini. Silakan klik tombol Download PDF untuk mencetak.',
      );
    }
  };

  const handleBrowserPrint = () => {
    setPrintNotice('');

    if (renderedPages.length === 0) {
      tryPdfIframePrintFallback();
      return;
    }

    const pageW = Math.round(activeDoc.internal.pageSize.getWidth() * 10) / 10;
    const pageH = Math.round(activeDoc.internal.pageSize.getHeight() * 10) / 10;
    let styleEl = document.getElementById('sipanda-pdf-print-page-style') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'sipanda-pdf-print-page-style';
      document.head.appendChild(styleEl);
    }
    const orientationCss = pageW > pageH ? 'landscape' : 'portrait';
    styleEl.textContent = `@page pdf-modal-exact { size: ${orientationCss}; margin: 0; }`;

    let beforePrintFired = false;
    const onBeforePrint = () => {
      beforePrintFired = true;
    };
    const cleanup = () => {
      document.body.classList.remove('printing-pdf-modal');
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', cleanup);
    };

    document.body.classList.add('printing-pdf-modal');
    // Force layout flush so .print-pdf-portal is ready synchronously within user gesture
    void document.body.offsetHeight;

    window.addEventListener('beforeprint', onBeforePrint, { once: true });
    window.addEventListener('afterprint', cleanup, { once: true });

    const startedAt = Date.now();
    window.print();
    const elapsed = Date.now() - startedAt;

    if (!beforePrintFired && elapsed < 120) {
      cleanup();
      tryPdfIframePrintFallback();
      return;
    }

    window.setTimeout(cleanup, 1500);
  };

  return (
    <>
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-5 no-print">
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-6xl h-[92vh] flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 bg-gradient-to-r from-[#1B4D35] via-[#288C54] to-[#174E3E] text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#E8F838] text-[#15462E] flex items-center justify-center shrink-0 shadow-xs">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate font-display">
                  Preview Hasil Cetak — {title}
                </h3>
                <p className="text-[11px] text-emerald-100 font-mono truncate">
                  {fileName} · {pageCount} halaman
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleBrowserPrint}
                disabled={!activeDoc}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-emerald-50 disabled:opacity-50 text-[#15462E] text-xs font-bold shadow-xs cursor-pointer"
                title="Cetak langsung ke printer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Langsung
              </button>
              <button
                type="button"
                onClick={handleConfirmPrintDownload}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#ddf026] text-[#15462E] text-xs font-bold shadow-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                aria-label="Tutup preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Toolbar Margin, Pengaturan Kuitansi & Zoom */}
          <div className="border-b border-slate-200 bg-slate-50 text-xs">
            <div className="px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 text-[#1B4D35] font-bold">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#288C54]" />
                  <span>Margin PDF (mm):</span>
                </div>
                {buildPdf ? (
                  <>
                    <label className="inline-flex items-center gap-1 bg-white border border-slate-300 rounded-lg px-2 py-1">
                      <span className="text-[11px] font-semibold text-slate-600">Atas</span>
                      <input
                        type="number"
                        min={0}
                        max={45}
                        value={margins.top}
                        onChange={(e) => updateMargin('top', e.target.value)}
                        className="w-11 text-center font-mono text-xs font-bold text-[#121516] focus:outline-none"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1 bg-white border border-slate-300 rounded-lg px-2 py-1">
                      <span className="text-[11px] font-semibold text-slate-600">Bawah</span>
                      <input
                        type="number"
                        min={0}
                        max={45}
                        value={margins.bottom}
                        onChange={(e) => updateMargin('bottom', e.target.value)}
                        className="w-11 text-center font-mono text-xs font-bold text-[#121516] focus:outline-none"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1 bg-white border border-slate-300 rounded-lg px-2 py-1">
                      <span className="text-[11px] font-semibold text-slate-600">Kiri</span>
                      <input
                        type="number"
                        min={0}
                        max={45}
                        value={margins.left}
                        onChange={(e) => updateMargin('left', e.target.value)}
                        className="w-11 text-center font-mono text-xs font-bold text-[#121516] focus:outline-none"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1 bg-white border border-slate-300 rounded-lg px-2 py-1">
                      <span className="text-[11px] font-semibold text-slate-600">Kanan</span>
                      <input
                        type="number"
                        min={0}
                        max={45}
                        value={margins.right}
                        onChange={(e) => updateMargin('right', e.target.value)}
                        className="w-11 text-center font-mono text-xs font-bold text-[#121516] focus:outline-none"
                      />
                    </label>

                    {showFontControls && (
                      <>
                        <label className="inline-flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg px-2 py-1">
                          <span className="text-[11px] font-semibold text-slate-600">Font</span>
                          <select
                            value={fontConfig.fontFamily}
                            onChange={(e) =>
                              setFontConfig((prev) => ({
                                ...prev,
                                fontFamily: e.target.value as PdfFontFamily,
                              }))
                            }
                            className="bg-transparent text-xs font-bold text-[#121516] focus:outline-none cursor-pointer"
                          >
                            <option value="helvetica">Arial / Helvetica</option>
                            <option value="times">Times New Roman</option>
                            <option value="courier">Courier</option>
                          </select>
                        </label>

                        <div className="inline-flex items-center gap-1 bg-white border border-slate-300 rounded-lg px-2 py-1">
                          <span className="text-[11px] font-semibold text-slate-600">Ukuran</span>
                          <button
                            type="button"
                            onClick={() => updateFontSize(fontConfig.fontSize - 0.5)}
                            className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold leading-none cursor-pointer"
                            title="Perkecil font"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min={6.5}
                            max={13}
                            step={0.5}
                            value={fontConfig.fontSize}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val)) updateFontSize(val);
                            }}
                            className="w-11 text-center font-mono text-xs font-bold text-[#121516] focus:outline-none"
                          />
                          <span className="text-[10px] text-slate-500">pt</span>
                          <button
                            type="button"
                            onClick={() => updateFontSize(fontConfig.fontSize + 0.5)}
                            className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold leading-none cursor-pointer"
                            title="Perbesar font"
                          >
                            +
                          </button>
                        </div>

                        {typeof fontConfig.receiptWidthMm === 'number' && (
                          <div className="inline-flex items-center gap-1 bg-white border border-slate-300 rounded-lg px-2 py-1">
                            <span className="text-[11px] font-semibold text-slate-600">Lebar</span>
                            <button
                              type="button"
                              onClick={() => updateReceiptWidth((fontConfig.receiptWidthMm || 215) - 5)}
                              className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold leading-none cursor-pointer"
                              title="Kurangi lebar kuitansi"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min={160}
                              max={260}
                              step={1}
                              value={fontConfig.receiptWidthMm}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                if (Number.isFinite(val)) updateReceiptWidth(val);
                              }}
                              className="w-12 text-center font-mono text-xs font-bold text-[#121516] focus:outline-none"
                            />
                            <span className="text-[10px] text-slate-500">mm</span>
                            <button
                              type="button"
                              onClick={() => updateReceiptWidth((fontConfig.receiptWidthMm || 215) + 5)}
                              className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold leading-none cursor-pointer"
                              title="Tambah lebar kuitansi"
                            >
                              +
                            </button>
                          </div>
                        )}

                        {typeof fontConfig.receiptHeightMm === 'number' && (
                          <div className="inline-flex items-center gap-1 bg-white border border-slate-300 rounded-lg px-2 py-1">
                            <span className="text-[11px] font-semibold text-slate-600">Tinggi</span>
                            <button
                              type="button"
                              onClick={() => updateReceiptHeight((fontConfig.receiptHeightMm || 163) - 5)}
                              className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold leading-none cursor-pointer"
                              title="Kurangi tinggi kuitansi"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min={140}
                              max={200}
                              step={1}
                              value={fontConfig.receiptHeightMm}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                if (Number.isFinite(val)) updateReceiptHeight(val);
                              }}
                              className="w-12 text-center font-mono text-xs font-bold text-[#121516] focus:outline-none"
                            />
                            <span className="text-[10px] text-slate-500">mm</span>
                            <button
                              type="button"
                              onClick={() => updateReceiptHeight((fontConfig.receiptHeightMm || 163) + 5)}
                              className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold leading-none cursor-pointer"
                              title="Tambah tinggi kuitansi"
                            >
                              +
                            </button>
                          </div>
                        )}

                        <label className="inline-flex items-center gap-1.5 bg-emerald-50/80 border border-[#288C54]/35 hover:border-[#288C54] rounded-lg px-2.5 py-1 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={fontConfig.showGoodsReceiverSignature !== false}
                            onChange={(e) =>
                              setFontConfig((prev) => ({
                                ...prev,
                                showGoodsReceiverSignature: e.target.checked,
                              }))
                            }
                            className="accent-[#288C54] w-3.5 h-3.5 cursor-pointer"
                          />
                          <span className="text-[11px] font-semibold text-[#15462E]">
                            TTD Barang Diterima
                          </span>
                        </label>

                        <label className="inline-flex items-center gap-1.5 bg-emerald-50/80 border border-[#288C54]/35 hover:border-[#288C54] rounded-lg px-2.5 py-1 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={fontConfig.showRecipientSignature !== false}
                            onChange={(e) =>
                              setFontConfig((prev) => ({
                                ...prev,
                                showRecipientSignature: e.target.checked,
                              }))
                            }
                            className="accent-[#288C54] w-3.5 h-3.5 cursor-pointer"
                          />
                          <span className="text-[11px] font-semibold text-[#15462E]">
                            TTD Penerima
                          </span>
                        </label>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setMargins(initialMargins);
                        setFontConfig(initialFont);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-emerald-50 text-slate-700 font-semibold cursor-pointer"
                      title="Kembalikan pengaturan standar"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset
                    </button>
                  </>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    Margin standar ({margins.top}/{margins.right}/{margins.bottom}/{margins.left} mm)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
                  className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                  title="Perkecil tampilan"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="w-14 text-center font-mono text-xs font-bold text-slate-700">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))}
                  className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                  title="Perbesar tampilan"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {printNotice && (
            <div className="px-4 sm:px-6 py-2 bg-amber-50 border-b border-amber-200 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2">
              <span>{printNotice}</span>
              <button
                type="button"
                onClick={handleConfirmPrintDownload}
                className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
              >
                Download PDF Sekarang
              </button>
            </div>
          )}

          {/* Canvas Pages Body */}
          <div className="flex-1 bg-slate-200/85 p-3 sm:p-6 overflow-auto">
            {rendering && renderedPages.length === 0 ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-xs text-slate-600">
                <Loader2 className="w-6 h-6 animate-spin text-[#288C54]" />
                <span>Menyiapkan pratinjau halaman PDF...</span>
              </div>
            ) : renderError ? (
              <div className="max-w-lg mx-auto my-8 bg-white border border-rose-200 rounded-xl p-5 text-center space-y-3">
                <p className="text-sm font-bold text-[#E05252]">Pratinjau tidak dapat dimuat</p>
                <p className="text-xs text-slate-600">{renderError}</p>
                <button
                  type="button"
                  onClick={handleConfirmPrintDownload}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#288C54] text-white text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Tetap Download PDF
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-5">
                {renderedPages.map((pg) => (
                  <div
                    key={pg.pageNumber}
                    className="bg-white shadow-lg border border-slate-300/90 rounded-xs overflow-hidden relative"
                    style={{
                      width: `${Math.round(pg.width * zoom)}px`,
                      maxWidth: '100%',
                    }}
                  >
                    <img
                      src={pg.dataUrl}
                      alt={`Halaman ${pg.pageNumber}`}
                      className="w-full h-auto block select-none"
                    />
                    <div className="px-3 py-1 bg-slate-50 border-t border-slate-200 text-[10px] font-mono text-slate-500 flex flex-wrap justify-between gap-2">
                      <span>Halaman {pg.pageNumber} dari {pageCount}</span>
                      <span>
                        Margin: A {margins.top} · B {margins.bottom} · Ki {margins.left} · Ka {margins.right} mm
                        {showFontControls
                          ? ` · Font ${fontConfig.fontFamily} ${fontConfig.fontSize}pt · Ukuran ${fontConfig.receiptWidthMm || 220}×${fontConfig.receiptHeightMm || 180}mm`
                          : ''}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 sm:px-6 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[11px] text-slate-600">
              Sesuaikan <strong>Margin PDF</strong> di atas bila perlu — hasil unduhan PDF mengikuti pengaturan pratinjau ini.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={handleConfirmPrintDownload}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] text-white font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Cetak &amp; Download PDF
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Print-only portal holding crisp rendered pages */}
      {renderedPages.length > 0 &&
        createPortal(
          <div className="print-pdf-portal hidden">
            {renderedPages.map((pg) => (
              <img key={pg.pageNumber} src={pg.printDataUrl} alt={`Print page ${pg.pageNumber}`} />
            ))}
          </div>,
          document.body,
        )}
    </>
  );
};
