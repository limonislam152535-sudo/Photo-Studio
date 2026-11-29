import React, { useEffect, useState } from 'react';
import { Download, Eye, Image as ImageIcon, Loader2 } from 'lucide-react';
import { ArtboardItem, Language, MeasurementUnit, StudioPhotoAsset } from '../types/studio';
import { t } from '../i18n/translations';
import { formatUnitValue } from '../core/units';
import { computeUpscaledExportDimensions } from '../core/upscale';
import { renderProcessedPhotoCanvas } from '../services/imageProcessor';

interface LivePreviewPanelProps {
  language: Language;
  unit: MeasurementUnit;
  activeAsset: StudioPhotoAsset | null;
  selectedItem?: ArtboardItem | null;
  targetCropSize: { presetId: string; widthMm: number; heightMm: number; label: string };
  exportDpi: number;
  compareOriginal: boolean;
  onToggleCompareOriginal: () => void;
  onQuickDownloadSingle: (asset: StudioPhotoAsset, format: 'jpeg' | 'png') => void;
}

export const LivePreviewPanel: React.FC<LivePreviewPanelProps> = ({
  language,
  unit,
  activeAsset,
  selectedItem,
  targetCropSize,
  exportDpi,
  compareOriginal,
  onToggleCompareOriginal,
  onQuickDownloadSingle,
}) => {
  const [renderedDataUrl, setRenderedDataUrl] = useState<string | null>(null);

  const widthMm = Math.max(5, selectedItem?.widthMm ?? targetCropSize.widthMm);
  const heightMm = Math.max(5, selectedItem?.heightMm ?? targetCropSize.heightMm);
  const upscaledSpec = computeUpscaledExportDimensions({
    widthMm,
    heightMm,
    requestedDpi: exportDpi,
    presetId: selectedItem ? undefined : targetCropSize.presetId,
    fitMode: selectedItem?.fitMode || activeAsset?.fitMode,
  });
  const exportPxW = upscaledSpec.widthPx;
  const exportPxH = upscaledSpec.heightPx;
  const effectiveExportDpi = upscaledSpec.effectiveDpi;

  useEffect(() => {
    let cancelled = false;
    if (!activeAsset) {
      setRenderedDataUrl(null);
      return;
    }

    async function renderLivePreview() {
      if (!activeAsset) return;
      try {
        const previewScale = Math.min(420 / Math.max(widthMm, heightMm), 10);
        const wPx = Math.max(120, Math.round(widthMm * previewScale));
        const hPx = Math.max(120, Math.round(heightMm * previewScale));
        const canvas = await renderProcessedPhotoCanvas(activeAsset, wPx, hPx, {
          forceOriginal: compareOriginal,
          maxPreviewDim: 1000,
          cropRectOverride: selectedItem?.cropRect,
          fitModeOverride: selectedItem?.fitMode,
        });
        if (!cancelled) {
          setRenderedDataUrl(canvas.toDataURL('image/png'));
        }
      } catch {
        if (!cancelled) {
          setRenderedDataUrl(null);
        }
      }
    }

    void renderLivePreview();
    return () => {
      cancelled = true;
    };
  }, [
    activeAsset,
    activeAsset?.backgroundColor,
    activeAsset?.cutoutDataUrl,
    activeAsset?.activeSourceType,
    activeAsset?.fitMode,
    activeAsset?.cropRect,
    activeAsset?.adjustments,
    selectedItem?.id,
    selectedItem?.cropRect,
    selectedItem?.fitMode,
    widthMm,
    heightMm,
    compareOriginal,
  ]);

  const isTransparent = activeAsset?.backgroundColor === 'transparent';
  const isProcessingBg = activeAsset?.processingStatus === 'removing_bg';
  const hasCutout = Boolean(activeAsset?.cutoutDataUrl);

  return (
    <aside
      aria-label={t(language, 'livePreviewTitle')}
      data-testid="live-preview-panel"
      className="no-print w-full lg:w-[248px] xl:w-[272px] shrink-0 glass-panel rounded-2xl flex flex-col lg:h-full overflow-hidden"
    >
      <div className="px-3.5 py-2.5 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
        <h2 className="text-xs font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
          {t(language, 'livePreviewTitle')}
        </h2>
        {hasCutout && (
          <button
            type="button"
            data-testid="preview-before-after-btn"
            onClick={onToggleCompareOriginal}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              compareOriginal
                ? 'bg-amber-500 text-white'
                : 'bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-900/10'
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>{compareOriginal ? t(language, 'originalLabel') : t(language, 'beforeAfter')}</span>
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto studio-scroll p-3.5 flex flex-col justify-between gap-3">
        {!activeAsset ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-3 py-8 gap-2.5 text-slate-400 dark:text-slate-500">
            <div className="w-11 h-11 rounded-xl bg-slate-900/5 dark:bg-white/5 flex items-center justify-center">
              <ImageIcon className="w-5 h-5" />
            </div>
            <p className="text-xs leading-relaxed">{t(language, 'livePreviewEmpty')}</p>
          </div>
        ) : (
          <>
            {/* Live Aspect-Matched Output Frame */}
            <div className="flex flex-col items-center gap-2.5">
              <div
                data-testid="live-preview-frame"
                data-transparent={isTransparent ? 'true' : 'false'}
                style={{
                  aspectRatio: `${widthMm} / ${heightMm}`,
                  backgroundColor: isTransparent ? undefined : activeAsset.backgroundColor,
                }}
                className={`relative w-full max-w-[205px] max-h-[290px] rounded-xl overflow-hidden border border-slate-900/15 dark:border-white/15 shadow-md ${
                  isTransparent ? 'checkerboard-bg' : ''
                }`}
              >
                {renderedDataUrl && (
                  <img
                    src={renderedDataUrl}
                    alt={activeAsset.fileName}
                    className="w-full h-full object-contain block"
                  />
                )}
                {isProcessingBg && (
                  <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 text-white">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span className="text-[11px] font-semibold">{t(language, 'removingBg')}</span>
                  </div>
                )}
              </div>

              {/* Concise Studio Output Specs */}
              <div className="w-full p-2.5 rounded-xl bg-slate-900/5 dark:bg-white/5 border border-slate-900/10 dark:border-white/10 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t(language, 'targetRatioLabel')}
                  </span>
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                    {formatUnitValue(widthMm, unit)} × {formatUnitValue(heightMm, unit)} {unit}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {t(language, 'dimensions')}
                  </span>
                  <span
                    data-testid="live-preview-export-dims"
                    className="font-mono-num text-slate-700 dark:text-slate-200 whitespace-nowrap"
                  >
                    {exportPxW}×{exportPxH} px · {effectiveExportDpi} DPI
                  </span>
                </div>
                {upscaledSpec.upscaleApplied && (
                  <div className="flex items-center justify-end">
                    <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                      {t(language, 'autoUpscaleBadge')}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t(language, 'status')}
                  </span>
                  <span
                    className={`font-medium ${
                      isProcessingBg
                        ? 'text-amber-600 dark:text-amber-400'
                        : activeAsset.cutoutDataUrl
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {isProcessingBg
                      ? t(language, 'removingBg')
                      : activeAsset.cutoutDataUrl
                      ? t(language, 'cutoutReady')
                      : t(language, 'originalPhotoActive')}
                  </span>
                </div>
              </div>
            </div>

            {/* Direct Single-File Download Actions */}
            <div className="space-y-1.5 pt-2 border-t border-slate-900/10 dark:border-white/10">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="live-preview-jpg-btn"
                  onClick={() => onQuickDownloadSingle(activeAsset, 'jpeg')}
                  className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t(language, 'singleJpgShort')}</span>
                </button>
                <button
                  type="button"
                  data-testid="live-preview-png-btn"
                  onClick={() => onQuickDownloadSingle(activeAsset, 'png')}
                  className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t(language, 'singlePngShort')}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
