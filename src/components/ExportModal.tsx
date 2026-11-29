import React, { useState } from 'react';
import { Download, FileArchive, FileText, Image as ImageIcon, Printer, X } from 'lucide-react';
import {
  ArtboardConfig,
  ArtboardItem,
  ExportOptions,
  Language,
  StudioPhotoAsset,
} from '../types/studio';
import { t } from '../i18n/translations';
import { getOrientedPaperDimensions, PHOTO_SIZE_PRESETS } from '../core/units';
import { computeUpscaledExportDimensions, enforceMinimumExportDpi } from '../core/upscale';
import {
  exportFullArtboardJpeg,
  exportFullArtboardPng,
  exportIndividualJpegsZip,
  exportSingleCroppedPhoto,
  generatePrintReadyPdf,
} from '../services/exportEngine';

interface ExportModalProps {
  language: Language;
  artboard: ArtboardConfig;
  items: ArtboardItem[];
  assetsMap: Map<string, StudioPhotoAsset>;
  activeAsset: StudioPhotoAsset | null;
  targetCropSize: { presetId: string; widthMm: number; heightMm: number; label: string };
  defaultDpi: number;
  defaultJpegQuality?: number;
  defaultIncludeCutMarks?: boolean;
  selectedIds?: string[];
  onRecordExport: (
    exportType: 'PDF' | 'JPEG_ZIP' | 'JPEG_SHEET' | 'PNG_SHEET' | 'SINGLE_IMAGE' | 'PRINT',
    status: 'completed' | 'failed',
    notes?: string
  ) => void;
  onPrintNative: (dpi: number, includeCutMarks: boolean, selectedOnly?: boolean) => void;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  language,
  artboard,
  items,
  assetsMap,
  activeAsset,
  targetCropSize,
  defaultDpi,
  defaultJpegQuality = 0.95,
  defaultIncludeCutMarks = false,
  selectedIds = [],
  onRecordExport,
  onPrintNative,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'pdf' | 'jpeg' | 'print'>('jpeg');
  const [printSelectedOnly, setPrintSelectedOnly] = useState<boolean>(false);
  const [dpiMode, setDpiMode] = useState<string>(
    [150, 200, 300, 350, 600].includes(defaultDpi) ? String(defaultDpi) : 'custom'
  );
  const [customDpi, setCustomDpi] = useState<number>(defaultDpi || 300);
  const [jpegQuality, setJpegQuality] = useState<number>(defaultJpegQuality);
  const [includeCutMarks, setIncludeCutMarks] = useState<boolean>(defaultIncludeCutMarks);
  const [singlePresetId, setSinglePresetId] = useState<string>(
    targetCropSize.presetId || 'bd_passport_35x45'
  );
  const [singleWidthMm, setSingleWidthMm] = useState<number>(targetCropSize.widthMm || 35);
  const [singleHeightMm, setSingleHeightMm] = useState<number>(targetCropSize.heightMm || 45);
  const [individualFormat, setIndividualFormat] = useState<'jpeg' | 'png'>(() => {
    for (const item of items) {
      if (assetsMap.get(item.photoAssetId)?.backgroundColor === 'transparent') return 'png';
    }
    if (activeAsset?.backgroundColor === 'transparent') return 'png';
    return 'jpeg';
  });
  const [busy, setBusy] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const rawRequestedDpi =
    dpiMode === 'custom' ? Math.max(72, Math.min(1200, customDpi)) : Number(dpiMode);
  const effectiveDpi = enforceMinimumExportDpi(rawRequestedDpi);
  const { widthMm: paperW, heightMm: paperH } = getOrientedPaperDimensions(
    artboard.widthMm,
    artboard.heightMm,
    artboard.orientation
  );

  const exportOpts: ExportOptions = {
    dpi: effectiveDpi,
    jpegQuality,
    includeCutMarks,
    individualFormat,
    presetId: singlePresetId,
  };

  const singleSpec = computeUpscaledExportDimensions({
    widthMm: Math.max(5, singleWidthMm),
    heightMm: Math.max(5, singleHeightMm),
    requestedDpi: rawRequestedDpi,
    presetId: singlePresetId,
    fitMode: activeAsset?.fitMode,
  });
  const singlePxW = singleSpec.widthPx;
  const singlePxH = singleSpec.heightPx;

  const handleSinglePresetSelect = (presetId: string) => {
    setSinglePresetId(presetId);
    const preset = PHOTO_SIZE_PRESETS.find((p) => p.id === presetId);
    if (preset && preset.id !== 'custom_photo') {
      setSingleWidthMm(preset.widthMm);
      setSingleHeightMm(preset.heightMm);
    }
  };

  const handleDownloadSinglePhoto = async (format: 'jpeg' | 'png') => {
    if (!activeAsset) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const wMm = Math.max(5, singleWidthMm);
      const hMm = Math.max(5, singleHeightMm);
      const res = await exportSingleCroppedPhoto(activeAsset, wMm, hMm, exportOpts, format);
      setStatusMessage(
        `Single photo downloaded: ${res.fileName} (${res.widthPx}×${res.heightPx} px · ${wMm}×${hMm} mm @ ${res.effectiveDpi} DPI)`
      );
      onRecordExport('SINGLE_IMAGE', 'completed', `${res.fileName} (${wMm}×${hMm}mm)`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Single photo export failed.';
      setErrorMsg(msg);
      onRecordExport('SINGLE_IMAGE', 'failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPdf = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const res = await generatePrintReadyPdf(artboard, items, assetsMap, exportOpts);
      setStatusMessage(`PDF generated: ${res.fileName} (${res.pageWidthMm}×${res.pageHeightMm} mm @ ${effectiveDpi} DPI)`);
      onRecordExport('PDF', 'completed', res.fileName);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'PDF generation failed.';
      setErrorMsg(msg);
      onRecordExport('PDF', 'failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadZip = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const res = await exportIndividualJpegsZip(
        items,
        assetsMap,
        exportOpts,
        artboard.paperColor || '#FFFFFF'
      );
      setStatusMessage(
        `ZIP exported: ${res.fileName} (${res.count} ${res.format.toUpperCase()}s @ ${effectiveDpi} DPI)`
      );
      onRecordExport('JPEG_ZIP', 'completed', res.fileName);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ZIP export failed.';
      setErrorMsg(msg);
      onRecordExport('JPEG_ZIP', 'failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadSheetJpeg = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const res = await exportFullArtboardJpeg(artboard, items, assetsMap, exportOpts);
      setStatusMessage(`Artboard JPEG downloaded: ${res.fileName}`);
      onRecordExport('JPEG_SHEET', 'completed', res.fileName);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Artboard JPEG export failed.';
      setErrorMsg(msg);
      onRecordExport('JPEG_SHEET', 'failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadSheetPng = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const res = await exportFullArtboardPng(artboard, items, assetsMap, exportOpts);
      setStatusMessage(`Artboard PNG downloaded: ${res.fileName}`);
      onRecordExport('PNG_SHEET', 'completed', res.fileName);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Artboard PNG export failed.';
      setErrorMsg(msg);
      onRecordExport('PNG_SHEET', 'failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handlePrint = () => {
    setErrorMsg(null);
    setStatusMessage(null);
    onPrintNative(effectiveDpi, includeCutMarks, printSelectedOnly);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(language, 'exportTitle')}
      className="no-print fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl glass-panel-solid rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-3.5 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t(language, 'exportTitle')}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Primary Export Option Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('jpeg')}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'jpeg'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>{t(language, 'tabJpeg')}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pdf')}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'pdf'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{t(language, 'tabPdf')}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('print')}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'print'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t(language, 'tabPrint')}</span>
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto studio-scroll space-y-4">
          {/* Physical Summary */}
          <div className="p-3 rounded-xl bg-slate-900/5 dark:bg-white/5 text-xs flex flex-wrap items-center justify-between gap-2 font-mono-num">
            <span>{t(language, 'physicalSummary')}:</span>
            <span>
              {artboard.paperId.toUpperCase()} ({paperW.toFixed(1)}×{paperH.toFixed(1)} mm) · {items.length} photos ·{' '}
              {effectiveDpi} DPI
            </span>
          </div>

          {/* DPI & Quality Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {t(language, 'outputDpi')}
              </label>
              <select
                aria-label={t(language, 'outputDpi')}
                value={dpiMode}
                onChange={(e) => setDpiMode(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-num rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
              >
                <option value="150">150 DPI</option>
                <option value="200">200 DPI</option>
                <option value="300">300 DPI</option>
                <option value="350">350 DPI</option>
                <option value="600">600 DPI</option>
                <option value="custom">{t(language, 'customDpi')}</option>
              </select>
            </div>

            {dpiMode === 'custom' ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  {t(language, 'customDpi')}
                </label>
                <input
                  type="number"
                  min={72}
                  max={1200}
                  value={customDpi}
                  onChange={(e) => setCustomDpi(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono-num rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  {t(language, 'jpegQuality')} ({Math.round(jpegQuality * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.6}
                  max={1}
                  step={0.05}
                  value={jpegQuality}
                  onChange={(e) => setJpegQuality(Number(e.target.value))}
                  className="w-full mt-2 accent-sky-600"
                />
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={includeCutMarks}
              onChange={(e) => setIncludeCutMarks(e.target.checked)}
              className="rounded accent-sky-600"
            />
            <span>{t(language, 'includeCutMarks')}</span>
          </label>

          {/* Active Tab Action */}
          {activeTab === 'pdf' && (
            <button
              type="button"
              disabled={busy || items.length === 0}
              onClick={handleDownloadPdf}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-45"
            >
              <FileText className="w-4 h-4" />
              <span>{t(language, 'downloadPdfBtn')}</span>
            </button>
          )}

          {activeTab === 'jpeg' && (
            <div className="space-y-4">
              {/* 1. Single Ratio-Matched Photo Download */}
              <div className="p-3.5 rounded-xl border border-sky-500/25 bg-sky-500/5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {t(language, 'singlePhotoSection')}
                  </div>
                  <div
                    data-testid="single-upscale-spec"
                    className="text-[11px] font-mono-num text-sky-700 dark:text-sky-300"
                  >
                    {singlePxW} × {singlePxH} px · {singleSpec.effectiveDpi} DPI ({t(language, 'autoUpscaleBadge')})
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                      {t(language, 'singleRatioTarget')}
                    </label>
                    <select
                      aria-label={t(language, 'singleRatioTarget')}
                      data-testid="single-export-preset"
                      value={singlePresetId}
                      onChange={(e) => handleSinglePresetSelect(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs rounded-xl bg-white/90 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                    >
                      {PHOTO_SIZE_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {t(language, p.nameKey as Parameters<typeof t>[1])}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">W (mm)</label>
                      <input
                        type="number"
                        min={5}
                        max={300}
                        step={0.5}
                        aria-label="Single width mm"
                        value={singleWidthMm}
                        onChange={(e) => {
                          setSinglePresetId('custom_photo');
                          setSingleWidthMm(Number(e.target.value) || 35);
                        }}
                        className="w-full px-2 py-2 text-xs font-mono-num rounded-xl bg-white/90 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">H (mm)</label>
                      <input
                        type="number"
                        min={5}
                        max={300}
                        step={0.5}
                        aria-label="Single height mm"
                        value={singleHeightMm}
                        onChange={(e) => {
                          setSinglePresetId('custom_photo');
                          setSingleHeightMm(Number(e.target.value) || 45);
                        }}
                        className="w-full px-2 py-2 text-xs font-mono-num rounded-xl bg-white/90 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="download-single-jpg-btn"
                    disabled={busy || !activeAsset}
                    onClick={() => handleDownloadSinglePhoto('jpeg')}
                    className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-45"
                  >
                    <Download className="w-4 h-4" />
                    <span>{t(language, 'downloadSingleJpgBtn')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="download-single-png-btn"
                    disabled={busy || !activeAsset}
                    onClick={() => handleDownloadSinglePhoto('png')}
                    className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-45"
                  >
                    <Download className="w-4 h-4" />
                    <span>{t(language, 'downloadSinglePngBtn')}</span>
                  </button>
                </div>
              </div>

              {/* 2. Full Artboard Sheet Download (All Placed Layouts) */}
              <div className="p-3.5 rounded-xl border border-slate-900/10 dark:border-white/10 bg-white/40 dark:bg-slate-800/40 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <span>{t(language, 'artboardSheetSection')}</span>
                  <span className="font-mono-num text-[11px] text-slate-500">
                    {paperW.toFixed(0)}×{paperH.toFixed(0)} mm
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="download-sheet-jpeg-btn"
                    disabled={busy || items.length === 0}
                    onClick={handleDownloadSheetJpeg}
                    className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 disabled:opacity-45"
                  >
                    <ImageIcon className="w-4 h-4" />
                    <span>{t(language, 'downloadSheetJpegBtn')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="download-sheet-png-btn"
                    disabled={busy || items.length === 0}
                    onClick={handleDownloadSheetPng}
                    className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-slate-700 hover:bg-slate-800 dark:bg-slate-700 text-white disabled:opacity-45"
                  >
                    <ImageIcon className="w-4 h-4" />
                    <span>{t(language, 'downloadSheetPngBtn')}</span>
                  </button>
                </div>
              </div>

              {/* 3. Bulk Individual Files in ZIP */}
              <div className="p-3.5 rounded-xl border border-slate-900/10 dark:border-white/10 bg-white/40 dark:bg-slate-800/40 space-y-2.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {t(language, 'bulkZipSection')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setIndividualFormat('jpeg')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                      individualFormat === 'jpeg'
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white/70 dark:bg-slate-800 border-slate-900/10 dark:border-white/10'
                    }`}
                  >
                    {t(language, 'formatJpegSolid')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIndividualFormat('png')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                      individualFormat === 'png'
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white/70 dark:bg-slate-800 border-slate-900/10 dark:border-white/10'
                    }`}
                  >
                    {t(language, 'formatPngTransparent')}
                  </button>
                </div>
                <button
                  type="button"
                  data-testid="download-zip-btn"
                  disabled={busy || items.length === 0}
                  onClick={handleDownloadZip}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-sky-600/15 text-sky-700 dark:text-sky-300 hover:bg-sky-600/25 disabled:opacity-45"
                >
                  <FileArchive className="w-4 h-4" />
                  <span>
                    {individualFormat === 'png'
                      ? t(language, 'downloadZipPngBtn')
                      : t(language, 'downloadZipBtn')}
                  </span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'print' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {t(language, 'printBrowserNote')}
              </p>
              {selectedIds.length > 0 && selectedIds.length < items.length && (
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer p-2.5 rounded-xl bg-sky-500/5 border border-sky-500/20">
                  <input
                    type="checkbox"
                    checked={printSelectedOnly}
                    onChange={(e) => setPrintSelectedOnly(e.target.checked)}
                    className="rounded accent-sky-600"
                  />
                  <span>
                    {t(language, 'printSelectedOnly')} ({selectedIds.length})
                  </span>
                </label>
              )}
              <button
                type="button"
                data-testid="print-now-btn"
                disabled={busy || items.length === 0}
                onClick={handlePrint}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-45"
              >
                <Printer className="w-4 h-4" />
                <span>{t(language, 'printNowBtn')}</span>
              </button>
            </div>
          )}

          {statusMessage && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-800 dark:text-emerald-300">
              {statusMessage}
            </div>
          )}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

