import React, { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Download,
  Loader2,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  BatchTaskItem,
  Language,
  StudioPhotoAsset,
  WorkingMode,
} from '../types/studio';
import { t } from '../i18n/translations';
import { renderProcessedPhotoCanvas } from '../services/imageProcessor';

interface UploadInspectorPanelProps {
  language: Language;
  workingMode: WorkingMode;
  assets: StudioPhotoAsset[];
  activeAssetId: string | null;
  compareOriginal: boolean;
  targetCropSize: { widthMm: number; heightMm: number };
  onSelectAsset: (id: string) => void;
  onRemoveAsset: (id: string) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onSaveToLibrary: (asset: StudioPhotoAsset, referenceName: string) => void;
  onQuickDownloadSingle: (asset: StudioPhotoAsset) => void;
  onApplyAutoStraighten: () => void;
  batchTasks: BatchTaskItem[];
  batchPaused: boolean;
  onRunBatchRemoveBg: () => void;
  onRunBatchEnhance: () => void;
  onToggleBatchPause: () => void;
  onCancelBatchPending: () => void;
}

export const UploadInspectorPanel: React.FC<UploadInspectorPanelProps> = ({
  language,
  workingMode,
  assets,
  activeAssetId,
  compareOriginal,
  targetCropSize,
  onSelectAsset,
  onRemoveAsset,
  onUploadFiles,
  onSaveToLibrary,
  onQuickDownloadSingle,
  onApplyAutoStraighten,
  batchTasks,
  batchPaused,
  onRunBatchRemoveBg,
  onRunBatchEnhance,
  onToggleBatchPause,
  onCancelBatchPending,
}) => {
  const activeAsset = assets.find((a) => a.id === activeAssetId) || assets[0] || null;
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [referenceName, setReferenceName] = useState<string>('');

  useEffect(() => {
    if (!activeAsset) {
      setPreviewUrl('');
      return;
    }
    setReferenceName(activeAsset.fileName.replace(/\.[^.]+$/, ''));
    let cancelled = false;
    (async () => {
      try {
        const aspect = activeAsset.widthPx / Math.max(1, activeAsset.heightPx);
        const w = 360;
        const h = Math.round(w / aspect);
        const c = await renderProcessedPhotoCanvas(activeAsset, w, h, {
          forceOriginal: compareOriginal,
          maxPreviewDim: 600,
        });
        if (!cancelled) setPreviewUrl(c.toDataURL('image/png'));
      } catch {
        if (!cancelled) setPreviewUrl(activeAsset.originalDataUrl);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeAsset, compareOriginal]);

  const lightingLabel = (issue: string | undefined) => {
    switch (issue) {
      case 'underexposed':
        return t(language, 'lightingUnderexposed');
      case 'overexposed':
        return t(language, 'lightingOverexposed');
      case 'low_contrast':
        return t(language, 'lightingLowContrast');
      default:
        return t(language, 'lightingNormal');
    }
  };

  return (
    <aside
      aria-label="Photo Preview and Queue"
      className="no-print w-full lg:w-[270px] xl:w-[295px] shrink-0 glass-panel rounded-2xl p-3.5 flex flex-col gap-3.5 overflow-y-auto studio-scroll lg:h-full"
    >
      {/* Active Photo Inspector */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            {t(language, 'activePhotoPreview')}
          </h2>
          {compareOriginal && (
            <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
              {t(language, 'comparingOriginal')}
            </span>
          )}
        </div>

        {activeAsset ? (
          <>
            <div className="relative rounded-xl overflow-hidden checkerboard-bg border border-slate-900/10 dark:border-white/10 aspect-[3/4] max-h-[240px] w-full flex items-center justify-center">
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt={activeAsset.fileName}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-full object-contain"
                />
              )}
              {activeAsset.processingStatus === 'removing_bg' && (
                <div
                  data-testid="inspector-processing-overlay"
                  className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-white text-xs font-semibold"
                >
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span>{t(language, 'removingBg')}</span>
                </div>
              )}
            </div>

            <div className="text-xs space-y-1 text-slate-600 dark:text-slate-300">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'fileName')}:</span>
                <span className="font-medium truncate max-w-[165px]" title={activeAsset.fileName}>
                  {activeAsset.fileName}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'dimensions')}:</span>
                <span className="font-mono-num">
                  {activeAsset.widthPx} × {activeAsset.heightPx} px
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'status')}:</span>
                <span
                  className={`font-medium ${
                    activeAsset.processingStatus === 'removing_bg'
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {activeAsset.processingStatus === 'removing_bg'
                    ? t(language, 'removingBg')
                    : activeAsset.cutoutDataUrl
                    ? activeAsset.hasExistingTransparency
                      ? t(language, 'transparentPngDetected')
                      : t(language, 'cutoutReady')
                    : t(language, 'originalPhotoActive')}
                </span>
              </div>
            </div>

            {/* Local Image Analysis Diagnostics */}
            {activeAsset.analysis && (
              <div className="pt-2 border-t border-slate-900/10 dark:border-white/10 space-y-1 text-[11px]">
                <div className="font-semibold text-slate-700 dark:text-slate-200">
                  {t(language, 'localDiagnostics')}
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>{t(language, 'lightingStatus')}:</span>
                  <span>{lightingLabel(activeAsset.analysis.lightingIssue)}</span>
                </div>
                <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                  <span>{t(language, 'tiltDetected')}:</span>
                  <span className="font-mono-num">
                    {activeAsset.analysis.needsStraighten
                      ? `${activeAsset.analysis.estimatedTiltDeg}°`
                      : t(language, 'noTiltDetected')}
                  </span>
                </div>
                {activeAsset.analysis.needsStraighten && (
                  <button
                    type="button"
                    onClick={onApplyAutoStraighten}
                    className="w-full mt-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20"
                  >
                    {t(language, 'autoStraighten')} ({activeAsset.analysis.estimatedTiltDeg}°)
                  </button>
                )}
              </div>
            )}

            {/* Save Reusable Photo to Local Library (IndexedDB) */}
            <div className="pt-2 border-t border-slate-900/10 dark:border-white/10 space-y-1.5">
              <label
                htmlFor="library-ref-name"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                {t(language, 'referenceNamePrompt')}
              </label>
              <input
                id="library-ref-name"
                type="text"
                value={referenceName}
                onChange={(e) => setReferenceName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
              />
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => onSaveToLibrary(activeAsset, referenceName.trim() || activeAsset.fileName)}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(language, 'saveToLibrary')}</span>
                </button>
                <button
                  type="button"
                  data-testid="inspector-download-single-btn"
                  onClick={() => onQuickDownloadSingle(activeAsset)}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white transition-colors"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {t(language, 'quickDownloadSingleBtn')} ({Math.round(targetCropSize.widthMm)}×{Math.round(targetCropSize.heightMm)} mm)
                  </span>
                </button>
              </div>
            </div>
          </>
        ) : (
          <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border border-dashed border-slate-400/50 text-center cursor-pointer hover:bg-slate-900/5 dark:hover:bg-white/5 transition-colors">
            <Upload className="w-6 h-6 text-sky-600" />
            <span className="text-xs text-slate-600 dark:text-slate-300">{t(language, 'dropImagesHere')}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  onUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </label>
        )}
      </div>

      {/* Uploaded Assets / Batch Queue */}
      <div className="pt-2.5 border-t border-slate-900/10 dark:border-white/10 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            {t(language, 'batchQueueTitle')} ({assets.length})
          </h3>
        </div>

        {(workingMode === 'batch' || assets.length > 1) && assets.length > 0 && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onRunBatchEnhance}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium bg-sky-600 text-white hover:bg-sky-700"
              >
                <Sparkles className="w-3 h-3" />
                <span>{t(language, 'batchEnhance')}</span>
              </button>
              <button
                type="button"
                onClick={onRunBatchRemoveBg}
                className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-slate-900 text-white dark:bg-white dark:text-slate-900"
              >
                {t(language, 'batchRemoveBg')}
              </button>
            </div>
            {batchTasks.some((b) => b.status === 'queued' || b.status === 'processing' || b.status === 'paused') && (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onToggleBatchPause}
                  className="flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[11px] bg-amber-500/15 text-amber-700 dark:text-amber-300"
                >
                  {batchPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                  <span>{batchPaused ? t(language, 'batchResume') : t(language, 'batchPause')}</span>
                </button>
                <button
                  type="button"
                  onClick={onCancelBatchPending}
                  className="flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[11px] bg-rose-500/15 text-rose-700 dark:text-rose-300"
                >
                  <XCircle className="w-3 h-3" />
                  <span>{t(language, 'batchCancel')}</span>
                </button>
              </div>
            )}
          </div>
        )}

        <div className="space-y-1.5 max-h-56 overflow-y-auto studio-scroll">
          {assets.map((asset) => {
            const task = batchTasks.find((bt) => bt.photoAssetId === asset.id);
            const isActive = activeAsset?.id === asset.id;
            return (
              <div
                key={asset.id}
                className={`flex items-center gap-2 p-1.5 rounded-xl border transition-colors ${
                  isActive
                    ? 'bg-sky-500/10 border-sky-500/40'
                    : 'bg-white/50 dark:bg-slate-800/60 border-slate-900/5 dark:border-white/5'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectAsset(asset.id)}
                  className="flex items-center gap-2 flex-1 min-w-0 text-left"
                >
                  <img
                    src={asset.cutoutDataUrl || asset.originalDataUrl}
                    alt={asset.fileName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-11 rounded-md object-cover checkerboard-bg shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate text-slate-800 dark:text-slate-100">
                      {asset.fileName}
                    </div>
                    <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                      {asset.widthPx}×{asset.heightPx}
                      {asset.processingStatus === 'removing_bg'
                        ? ` · ${t(language, 'removingBg')}`
                        : task && ` · ${task.status} (${task.progress}%)`}
                    </div>
                  </div>
                </button>
                {asset.processingStatus === 'removing_bg' ? (
                  <Loader2 className="w-3.5 h-3.5 text-sky-600 animate-spin shrink-0" />
                ) : (
                  asset.cutoutDataUrl && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                )}
                <button
                  type="button"
                  aria-label={`Remove ${asset.fileName}`}
                  onClick={() => onRemoveAsset(asset.id)}
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
};
