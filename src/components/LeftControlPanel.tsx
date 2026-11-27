import React, { useEffect, useState } from 'react';
import {
  Crop,
  Download,
  Eraser,
  Eye,
  Loader2,
  Minus,
  Palette,
  Plus,
  Printer,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ArtboardConfig,
  Language,
  MeasurementUnit,
  PaperOrientation,
  PhotoFitMode,
  SizeQuantityBucket,
  StudioPhotoAsset,
} from '../types/studio';
import { t } from '../i18n/translations';
import {
  fromMillimeters,
  PAPER_PRESETS,
  PHOTO_SIZE_PRESETS,
  toMillimeters,
} from '../core/units';
import { getActiveSourceDataUrl } from '../services/imageProcessor';

interface LeftControlPanelProps {
  language: Language;
  assets: StudioPhotoAsset[];
  activeAsset: StudioPhotoAsset | null;
  unit: MeasurementUnit;
  onChangeUnit: (u: MeasurementUnit) => void;
  artboard: ArtboardConfig;
  onUpdateArtboard: (patch: Partial<ArtboardConfig>, promptRearrange?: boolean) => void;
  buckets: SizeQuantityBucket[];
  activeBucketId: string;
  onSelectActiveBucket: (bucketId: string) => void;
  onSelectBucketSize: (
    bucketId: string,
    presetId: string,
    widthMm: number,
    heightMm: number,
    label: string
  ) => void;
  onUpdateBucketQuantity: (bucketId: string, quantity: number) => void;
  onAddNewSizeBucket: () => void;
  onRemoveBucket: (bucketId: string) => void;
  targetCropSize: { presetId: string; widthMm: number; heightMm: number; label: string };
  placedCount: number;
  overflowCount: number;
  exportDpi: number;
  compareOriginal: boolean;
  onToggleCompareOriginal: () => void;
  onSelectAsset: (id: string) => void;
  onAddAssetToArtboard: (id: string) => void;
  onRemoveAsset: (id: string) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onLoadSamplePortrait: () => void;
  onRemoveBackgroundApi: () => void;
  onChangeBackgroundColor: (hex: string) => void;
  onUpdateFitMode: (mode: PhotoFitMode) => void;
  onActivateCropTool: () => void;
  onQuickDownloadSingle: (asset: StudioPhotoAsset, format: 'jpeg' | 'png') => void;
  onQuickPrint: () => void;
  onOpenExport: () => void;
}

const STUDIO_BG_PRESETS = [
  { key: 'bgTransparent' as const, hex: 'transparent' },
  { key: 'bgDefaultWhite' as const, hex: '#FFFFFF' },
  { key: 'bgLightBlue' as const, hex: '#CFE8FF' },
  { key: 'bgPassportBlue' as const, hex: '#1E64B7' },
  { key: 'bgGreen' as const, hex: '#16803C' },
  { key: 'bgLightGrey' as const, hex: '#E5E7EB' },
  { key: 'bgDarkGrey' as const, hex: '#374151' },
];

export const LeftControlPanel: React.FC<LeftControlPanelProps> = (props) => {
  const {
    language,
    assets,
    activeAsset,
    unit,
    artboard,
    buckets,
    activeBucketId,
    targetCropSize,
    exportDpi,
  } = props;

  const activeBucket = buckets.find((b) => b.id === activeBucketId) || buckets[0];
  const selectedPresetId = activeBucket?.presetId || targetCropSize.presetId;

  const [customWidthVal, setCustomWidthVal] = useState<string>(() =>
    fromMillimeters(activeBucket?.widthMm ?? targetCropSize.widthMm, unit, exportDpi).toFixed(
      unit === 'px' ? 0 : 1
    )
  );
  const [customHeightVal, setCustomHeightVal] = useState<string>(() =>
    fromMillimeters(activeBucket?.heightMm ?? targetCropSize.heightMm, unit, exportDpi).toFixed(
      unit === 'px' ? 0 : 1
    )
  );
  const [draftQty, setDraftQty] = useState<number>(activeBucket?.quantity ?? 1);
  const [hexDraft, setHexDraft] = useState<string>(
    activeAsset?.backgroundColor && activeAsset.backgroundColor !== 'transparent'
      ? activeAsset.backgroundColor
      : '#FFFFFF'
  );

  useEffect(() => {
    const wMm = activeBucket?.widthMm ?? targetCropSize.widthMm;
    const hMm = activeBucket?.heightMm ?? targetCropSize.heightMm;
    setCustomWidthVal(fromMillimeters(wMm, unit, exportDpi).toFixed(unit === 'px' ? 0 : 1));
    setCustomHeightVal(fromMillimeters(hMm, unit, exportDpi).toFixed(unit === 'px' ? 0 : 1));
  }, [activeBucket?.id, activeBucket?.widthMm, activeBucket?.heightMm, targetCropSize.widthMm, targetCropSize.heightMm, unit, exportDpi]);

  useEffect(() => {
    if (activeBucket) {
      setDraftQty(activeBucket.quantity);
    }
  }, [activeBucket?.id, activeBucket?.quantity]);

  useEffect(() => {
    if (activeAsset?.backgroundColor && activeAsset.backgroundColor !== 'transparent') {
      setHexDraft(activeAsset.backgroundColor);
    }
  }, [activeAsset?.id, activeAsset?.backgroundColor]);

  const currentBg = activeAsset?.backgroundColor || '#FFFFFF';
  const colorPickerValue = currentBg === 'transparent' ? '#FFFFFF' : currentBg;
  const isTransparentBg = currentBg === 'transparent';
  const isProcessingBg = activeAsset?.processingStatus === 'removing_bg';
  const hasProcessedVariant = Boolean(
    activeAsset?.cutoutDataUrl || activeAsset?.clothingEditedDataUrl
  );
  const previewSrc = activeAsset
    ? getActiveSourceDataUrl(activeAsset, props.compareOriginal)
    : null;

  const buildLabel = (presetId: string, wMm: number, hMm: number): string => {
    const preset = PHOTO_SIZE_PRESETS.find((p) => p.id === presetId);
    if (preset && preset.id !== 'custom_photo') {
      return `${t(language, preset.nameKey as Parameters<typeof t>[1]).split('(')[0].trim()} (${Math.round(wMm)}×${Math.round(hMm)}mm)`;
    }
    return `Custom (${Math.round(wMm)}×${Math.round(hMm)}mm)`;
  };

  const handlePresetChange = (presetId: string) => {
    if (!activeBucket) return;
    const preset = PHOTO_SIZE_PRESETS.find((p) => p.id === presetId);
    const wMm = preset
      ? preset.widthMm
      : toMillimeters(parseFloat(customWidthVal) || 35, unit, exportDpi);
    const hMm = preset
      ? preset.heightMm
      : toMillimeters(parseFloat(customHeightVal) || 45, unit, exportDpi);
    const label = buildLabel(presetId, wMm, hMm);
    props.onSelectBucketSize(activeBucket.id, presetId, wMm, hMm, label);
  };

  const handleDimensionInputChange = (nextWStr: string, nextHStr: string) => {
    setCustomWidthVal(nextWStr);
    setCustomHeightVal(nextHStr);
    if (!activeBucket) return;
    const wMm = Math.max(5, toMillimeters(parseFloat(nextWStr) || 35, unit, exportDpi));
    const hMm = Math.max(5, toMillimeters(parseFloat(nextHStr) || 45, unit, exportDpi));
    const label = buildLabel('custom_photo', wMm, hMm);
    props.onSelectBucketSize(activeBucket.id, 'custom_photo', wMm, hMm, label);
  };

  const handlePrimaryQtyChange = (nextQty: number) => {
    const clamped = Math.max(1, Math.min(100, Math.round(nextQty || 1)));
    setDraftQty(clamped);
    if (activeBucket) {
      props.onUpdateBucketQuantity(activeBucket.id, clamped);
    }
  };

  return (
    <aside
      aria-label="Studio Controls"
      className="no-print w-full lg:w-[310px] xl:w-[325px] shrink-0 glass-panel rounded-2xl flex flex-col lg:h-full overflow-hidden"
    >
      {/* Scrollable Studio Workflow Steps */}
      <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-slate-900/10 dark:divide-white/10">
        {/* STEP 1: Upload & Processed Output Preview */}
        <section className="p-3.5 space-y-2.5">
          <h2 className="text-xs font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t(language, 'stepUploadPreview')}
          </h2>

          {!activeAsset ? (
            <div className="space-y-2">
              <label className="flex flex-col items-center justify-center gap-1.5 px-3 py-4 rounded-xl border border-dashed border-sky-500/45 bg-sky-500/5 hover:bg-sky-500/10 cursor-pointer transition-colors text-center">
                <Upload className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {t(language, 'uploadPhotoBtn')}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  JPG, PNG, WebP
                </span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) {
                      props.onUploadFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
              </label>
              <button
                type="button"
                onClick={props.onLoadSamplePortrait}
                className="w-full px-3 py-1.5 rounded-lg text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-500/10 hover:bg-sky-500/15 transition-colors"
              >
                {t(language, 'loadSamplePortrait')}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* Multi-person photo switcher strip + Add Photo button */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 studio-scroll" data-testid="asset-switcher-strip">
                {assets.map((asset) => {
                  const isSel = asset.id === activeAsset.id;
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      data-testid={`asset-thumb-${asset.id}`}
                      title={asset.fileName}
                      onClick={() => props.onSelectAsset(asset.id)}
                      className={`relative w-10 h-11 rounded-lg overflow-hidden shrink-0 border transition-all ${
                        isSel
                          ? 'border-sky-500 ring-2 ring-sky-500/30'
                          : 'border-slate-900/15 dark:border-white/15 opacity-75 hover:opacity-100'
                      }`}
                      style={{
                        backgroundColor:
                          asset.backgroundColor === 'transparent'
                            ? undefined
                            : asset.backgroundColor,
                      }}
                    >
                      <img
                        src={getActiveSourceDataUrl(asset, false)}
                        alt={asset.fileName}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  );
                })}
                <label
                  title={t(language, 'uploadMultiple')}
                  className="w-10 h-11 rounded-lg border border-dashed border-sky-500/50 bg-sky-500/5 hover:bg-sky-500/15 flex items-center justify-center shrink-0 cursor-pointer text-sky-600 dark:text-sky-400 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    data-testid="add-more-photos-input"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) {
                        props.onUploadFiles(e.target.files);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              </div>

              {/* Compact Processed Output Preview Card */}
              <div className="flex items-start gap-2.5 p-2 rounded-xl bg-slate-900/5 dark:bg-white/5 border border-slate-900/10 dark:border-white/10">
                <div
                  data-testid="control-panel-preview"
                  className={`relative w-20 h-24 rounded-lg overflow-hidden shrink-0 border border-slate-900/10 dark:border-white/15 ${
                    isTransparentBg ? 'checkerboard-bg' : ''
                  }`}
                  style={isTransparentBg ? undefined : { backgroundColor: currentBg }}
                >
                  {previewSrc && (
                    <img
                      src={previewSrc}
                      alt={activeAsset.fileName}
                      className="w-full h-full object-contain"
                    />
                  )}
                  {isProcessingBg && (
                    <div className="absolute inset-0 bg-slate-950/60 flex flex-col items-center justify-center gap-1 text-white">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span className="text-[9px] font-semibold">Processing</span>
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {activeAsset.fileName}
                  </div>
                  <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    {activeAsset.widthPx} × {activeAsset.heightPx} px
                  </div>
                  <div
                    className={`text-[11px] font-medium ${
                      isProcessingBg
                        ? 'text-amber-600 dark:text-amber-400'
                        : activeAsset.cutoutDataUrl
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isProcessingBg
                      ? t(language, 'removingBg')
                      : activeAsset.cutoutDataUrl
                      ? t(language, 'cutoutReady')
                      : t(language, 'originalPhotoActive')}
                  </div>

                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <label className="px-2 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/15 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap">
                      {t(language, 'uploadPhotoBtn')}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files) {
                            props.onUploadFiles(e.target.files);
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="add-asset-copy-btn"
                      onClick={() => props.onAddAssetToArtboard(activeAsset.id)}
                      title="Place another copy on Artboard"
                      className="px-2 py-1 rounded-md text-[11px] font-medium bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 whitespace-nowrap"
                    >
                      + Sheet
                    </button>
                    <button
                      type="button"
                      aria-label={t(language, 'removePhoto')}
                      title={t(language, 'removePhoto')}
                      onClick={() => props.onRemoveAsset(activeAsset.id)}
                      className="p-1 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    {hasProcessedVariant && (
                      <button
                        type="button"
                        onClick={props.onToggleCompareOriginal}
                        title={t(language, 'beforeAfter')}
                        className={`ml-auto px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 whitespace-nowrap ${
                          props.compareOriginal
                            ? 'bg-amber-500 text-white'
                            : 'bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/15 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <Eye className="w-3 h-3" />
                        <span>{t(language, 'originalLabel')}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Compact Remove Background & Crop Actions */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="remove-bg-btn"
                  disabled={isProcessingBg}
                  onClick={props.onRemoveBackgroundApi}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:opacity-90 disabled:opacity-45 whitespace-nowrap"
                >
                  <Eraser className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {isProcessingBg ? '...' : t(language, 'bgCutShort')}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="open-crop-btn"
                  onClick={props.onActivateCropTool}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-900/5 dark:bg-white/10 text-slate-800 dark:text-slate-100 hover:bg-slate-900/10 whitespace-nowrap"
                >
                  <Crop className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(language, 'cropBtnShort')}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* STEP 2: Background Color */}
        <section className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>{t(language, 'stepBackground')}</span>
            </h2>
            <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
              {isTransparentBg ? 'PNG' : currentBg}
            </span>
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {STUDIO_BG_PRESETS.map((preset) => {
              const isTransparent = preset.hex === 'transparent';
              const isSelected = currentBg.toUpperCase() === preset.hex.toUpperCase();
              return (
                <button
                  key={preset.hex}
                  type="button"
                  data-testid={
                    isTransparent ? 'bg-preset-transparent' : `bg-preset-${preset.hex.slice(1)}`
                  }
                  title={t(language, preset.key)}
                  aria-label={t(language, preset.key)}
                  onClick={() => {
                    if (!isTransparent) setHexDraft(preset.hex);
                    props.onChangeBackgroundColor(preset.hex);
                  }}
                  className={`h-7 rounded-lg border transition-transform ${
                    isTransparent ? 'checkerboard-bg' : ''
                  } ${
                    isSelected
                      ? 'ring-2 ring-sky-500 scale-105 border-white'
                      : 'border-slate-300 dark:border-slate-600 hover:scale-105'
                  }`}
                  style={isTransparent ? undefined : { backgroundColor: preset.hex }}
                />
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label={t(language, 'customColor')}
              value={colorPickerValue}
              onChange={(e) => {
                const val = e.target.value.toUpperCase();
                setHexDraft(val);
                props.onChangeBackgroundColor(val);
              }}
              className="w-8 h-7 rounded-md cursor-pointer bg-transparent border-0 p-0 shrink-0"
            />
            <input
              type="text"
              aria-label="Background HEX color"
              value={hexDraft}
              onChange={(e) => {
                const val = e.target.value.toUpperCase();
                setHexDraft(val);
                if (/^#[0-9A-F]{6}$/.test(val)) {
                  props.onChangeBackgroundColor(val);
                }
              }}
              className="flex-1 px-2.5 py-1 text-xs font-mono-num rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
            />
          </div>
        </section>

        {/* STEP 3: Size, Quantity & Paper */}
        <section className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {t(language, 'stepSizeQty')}
            </h2>
            <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
              {props.placedCount} {language === 'bn' ? 'টি' : 'on sheet'}
            </span>
          </div>

          {/* Preset + Unit */}
          <div className="flex items-center gap-1.5">
            <select
              aria-label={t(language, 'secPhotoSize')}
              data-testid="photo-size-preset-select"
              value={selectedPresetId}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg bg-white/85 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
            >
              {PHOTO_SIZE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {t(language, p.nameKey as Parameters<typeof t>[1])}
                </option>
              ))}
            </select>
            <select
              aria-label={t(language, 'unitLabel')}
              value={unit}
              onChange={(e) => props.onChangeUnit(e.target.value as MeasurementUnit)}
              className="w-16 px-1.5 py-1.5 text-xs font-mono-num rounded-lg bg-white/85 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
            >
              <option value="mm">mm</option>
              <option value="cm">cm</option>
              <option value="in">in</option>
              <option value="px">px</option>
            </select>
          </div>

          {/* Width, Height & Quantity Stepper */}
          <div className="grid grid-cols-12 gap-1.5 items-end">
            <div className="col-span-3">
              <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                {t(language, 'widthLabel')}
              </label>
              <input
                type="number"
                step="0.1"
                aria-label={t(language, 'widthLabel')}
                value={customWidthVal}
                onChange={(e) => handleDimensionInputChange(e.target.value, customHeightVal)}
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-lg bg-white/85 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
              />
            </div>
            <div className="col-span-3">
              <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                {t(language, 'heightLabel')}
              </label>
              <input
                type="number"
                step="0.1"
                aria-label={t(language, 'heightLabel')}
                value={customHeightVal}
                onChange={(e) => handleDimensionInputChange(customWidthVal, e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-lg bg-white/85 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
              />
            </div>
            <div className="col-span-6">
              <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                {t(language, 'quantityLabel')}
              </label>
              <div className="flex items-center rounded-lg bg-white/85 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10 overflow-hidden">
                <button
                  type="button"
                  data-testid="qty-minus-btn"
                  aria-label="Decrease quantity"
                  onClick={() => handlePrimaryQtyChange(draftQty - 1)}
                  className="px-2 py-1.5 hover:bg-slate-900/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={100}
                  data-testid="primary-qty-input"
                  aria-label={t(language, 'quantityLabel')}
                  value={draftQty}
                  onChange={(e) => handlePrimaryQtyChange(Number(e.target.value))}
                  className="w-full text-center py-1 text-xs font-mono-num bg-transparent focus:outline-none"
                />
                <button
                  type="button"
                  data-testid="qty-plus-btn"
                  aria-label="Increase quantity"
                  onClick={() => handlePrimaryQtyChange(draftQty + 1)}
                  className="px-2 py-1.5 hover:bg-slate-900/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            data-testid="add-size-bucket-btn"
            onClick={props.onAddNewSizeBucket}
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10 text-slate-700 dark:text-slate-200 transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>{t(language, 'addSizeBucket')}</span>
          </button>

          {/* Active multi-size rows (shown when mixing 2+ sizes on sheet) */}
          {buckets.length > 1 && (
            <div className="space-y-1.5 pt-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {t(language, 'activeSheetSizes')}
              </div>
              {buckets.map((b) => {
                const isEditing = b.id === activeBucket?.id;
                return (
                  <div
                    key={b.id}
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs border transition-colors ${
                      isEditing
                        ? 'bg-sky-500/10 border-sky-500/35'
                        : 'bg-slate-900/5 dark:bg-white/5 border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => props.onSelectActiveBucket(b.id)}
                      className="truncate text-left text-[11px] font-medium text-slate-800 dark:text-slate-100 flex-1"
                    >
                      {b.label}
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        aria-label={`Quantity for ${b.label}`}
                        value={b.quantity}
                        onChange={(e) =>
                          props.onUpdateBucketQuantity(b.id, Math.max(0, Number(e.target.value)))
                        }
                        className="w-12 px-1.5 py-0.5 text-right text-xs font-mono-num rounded bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                      />
                      <button
                        type="button"
                        aria-label={`Remove ${b.label}`}
                        onClick={() => props.onRemoveBucket(b.id)}
                        className="p-0.5 text-slate-400 hover:text-rose-500"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Framing Fit Mode */}
          <div className="grid grid-cols-3 gap-1 pt-0.5">
            {(
              [
                ['fill', 'fitModeFill'],
                ['fit', 'fitModeFit'],
                ['crop', 'fitModeCrop'],
              ] as const
            ).map(([mode, labelKey]) => (
              <button
                key={mode}
                type="button"
                disabled={!activeAsset}
                onClick={() => {
                  props.onUpdateFitMode(mode);
                  if (mode === 'crop') props.onActivateCropTool();
                }}
                className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors truncate ${
                  activeAsset?.fitMode === mode
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-900/10'
                }`}
              >
                {mode === 'fill'
                  ? 'Fill'
                  : mode === 'fit'
                  ? 'Fit'
                  : t(language, 'cropBtnShort')}
              </button>
            ))}
          </div>

          {/* Paper Size & Orientation */}
          <div className="pt-2 border-t border-slate-900/10 dark:border-white/10 space-y-2">
            <div className="flex items-center gap-1.5">
              <select
                aria-label={t(language, 'secPaperSize')}
                value={artboard.paperId}
                onChange={(e) => {
                  const preset = PAPER_PRESETS.find((p) => p.id === e.target.value);
                  if (preset) {
                    props.onUpdateArtboard({
                      paperId: preset.id,
                      widthMm: preset.widthMm,
                      heightMm: preset.heightMm,
                    });
                  }
                }}
                className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg bg-white/85 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
              >
                {PAPER_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {t(language, p.nameKey as Parameters<typeof t>[1])}
                  </option>
                ))}
              </select>

              <div className="flex rounded-lg bg-slate-900/5 dark:bg-white/10 p-0.5 shrink-0">
                {(['portrait', 'landscape'] as PaperOrientation[]).map((orient) => (
                  <button
                    key={orient}
                    type="button"
                    onClick={() => props.onUpdateArtboard({ orientation: orient }, true)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      artboard.orientation === orient
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {orient === 'portrait' ? 'P' : 'L'}
                  </button>
                ))}
              </div>
            </div>

            {artboard.paperId === 'custom' && (
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min={40}
                  max={1000}
                  aria-label="Custom paper width mm"
                  value={artboard.widthMm}
                  onChange={(e) =>
                    props.onUpdateArtboard({ widthMm: Math.max(40, Number(e.target.value)) })
                  }
                  className="px-2 py-1 text-xs font-mono-num rounded-lg bg-white/85 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                />
                <input
                  type="number"
                  min={40}
                  max={1000}
                  aria-label="Custom paper height mm"
                  value={artboard.heightMm}
                  onChange={(e) =>
                    props.onUpdateArtboard({ heightMm: Math.max(40, Number(e.target.value)) })
                  }
                  className="px-2 py-1 text-xs font-mono-num rounded-lg bg-white/85 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                />
              </div>
            )}

            {props.overflowCount > 0 && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                {props.overflowCount} {t(language, 'overflowWarning')}
              </p>
            )}
          </div>
        </section>
      </div>

      {/* STEP 4: Pinned Direct Export & Print Footer */}
      <div className="p-3 border-t border-slate-900/10 dark:border-white/10 bg-white/50 dark:bg-slate-900/45 space-y-2 shrink-0">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="quick-single-jpg-btn"
            disabled={!activeAsset}
            onClick={() => activeAsset && props.onQuickDownloadSingle(activeAsset, 'jpeg')}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold bg-slate-900/5 dark:bg-white/10 text-slate-800 dark:text-slate-100 hover:bg-slate-900/10 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span>{t(language, 'singleJpgShort')}</span>
          </button>
          <button
            type="button"
            data-testid="quick-single-png-btn"
            disabled={!activeAsset}
            onClick={() => activeAsset && props.onQuickDownloadSingle(activeAsset, 'png')}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold bg-slate-900/5 dark:bg-white/10 text-slate-800 dark:text-slate-100 hover:bg-slate-900/10 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>{t(language, 'singlePngShort')}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            data-testid="panel-export-btn"
            disabled={props.placedCount === 0 && !activeAsset}
            onClick={props.onOpenExport}
            className="col-span-2 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t(language, 'exportPdfSheetBtn')}</span>
          </button>
          <button
            type="button"
            data-testid="panel-print-btn"
            disabled={props.placedCount === 0}
            onClick={props.onQuickPrint}
            className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t(language, 'directPrintShort')}</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
