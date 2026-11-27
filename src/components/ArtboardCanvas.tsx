import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Grid,
  Loader2,
  Lock,
  Magnet,
  Maximize2,
  Redo2,
  RotateCcw,
  Ruler,
  Trash2,
  Unlock,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ArtboardConfig,
  ArtboardItem,
  CanvasTool,
  CropRect,
  Language,
  MeasurementUnit,
  StudioPhotoAsset,
} from '../types/studio';
import { t } from '../i18n/translations';
import { formatUnitValue, getOrientedPaperDimensions } from '../core/units';
import { getItemsIntersectingMarquee, snapCoordinateMm } from '../core/layoutEngine';
import {
  alignCropRect,
  centerAspectCrop,
  CropAlignment,
  lockCropRectToAspect,
  nudgeCropRect,
  scaleCropRectCentered,
} from '../core/cropMath';
import {
  getActiveSourceDataUrl,
  loadHtmlImage,
  renderProcessedPhotoCanvas,
  validateImageFile,
} from '../services/imageProcessor';

interface ArtboardCanvasProps {
  language: Language;
  unit: MeasurementUnit;
  artboard: ArtboardConfig;
  items: ArtboardItem[];
  assetsMap: Map<string, StudioPhotoAsset>;
  activeAsset: StudioPhotoAsset | null;
  activeTool: CanvasTool;
  targetCropSize: { presetId: string; widthMm: number; heightMm: number; label: string };
  selectedIds: string[];
  compareOriginal: boolean;
  canUndo: boolean;
  canRedo: boolean;
  fitTrigger: number;
  showOrientationPrompt: boolean;
  onSelectTool: (tool: CanvasTool) => void;
  onApplyCrop: (cropRect: CropRect) => void;
  onSampledColor: (hex: string) => void;
  onDismissOrientationPrompt: (rearrange: boolean) => void;
  onSelectIds: (ids: string[]) => void;
  onUpdateItemsLive: (items: ArtboardItem[]) => void;
  onCommitItems: (items: ArtboardItem[]) => void;
  onUndo: () => void;
  onRedo: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onChangeLayerOrder?: (direction: 'forward' | 'backward') => void;
  onSelectAll: () => void;
  onResetLayout: () => void;
  onToggleCompareOriginal?: () => void;
  onToggleArtboardFlag: (flag: 'showGuides' | 'showMargins' | 'snapToGrid') => void;
  onUploadFiles: (files: FileList | File[], opts?: { dropPointMm?: { xMm: number; yMm: number } }) => void;
  onLoadSamplePortrait: () => void;
  onNotify: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

export const ArtboardCanvas: React.FC<ArtboardCanvasProps> = ({
  language,
  unit,
  artboard,
  items,
  assetsMap,
  activeAsset,
  activeTool,
  targetCropSize,
  selectedIds,
  compareOriginal,
  canUndo,
  canRedo,
  fitTrigger,
  showOrientationPrompt,
  onSelectTool,
  onApplyCrop,
  onSampledColor,
  onDismissOrientationPrompt,
  onSelectIds,
  onUpdateItemsLive,
  onCommitItems,
  onUndo,
  onRedo,
  onDuplicateSelected,
  onDeleteSelected,
  onChangeLayerOrder,
  onSelectAll,
  onResetLayout,
  onToggleCompareOriginal,
  onToggleArtboardFlag,
  onUploadFiles,
  onLoadSamplePortrait,
  onNotify,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const paperSheetRef = useRef<HTMLDivElement>(null);
  const cropImgBoxRef = useRef<HTMLDivElement>(null);
  const latestItemsRef = useRef<ArtboardItem[]>(items);
  latestItemsRef.current = items;

  const clipboardRef = useRef<ArtboardItem[]>([]);

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [spaceHeld, setSpaceHeld] = useState<boolean>(false);
  const [renderedThumbnails, setRenderedThumbnails] = useState<Record<string, string>>({});
  const [snapGuide, setSnapGuide] = useState<{ xMm: number | null; yMm: number | null }>({
    xMm: null,
    yMm: null,
  });
  const [marqueeBox, setMarqueeBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const dragDepthRef = useRef<number>(0);

  const selectedSingleItem = useMemo(
    () => (selectedIds.length === 1 ? items.find((i) => i.id === selectedIds[0]) || null : null),
    [items, selectedIds]
  );
  const effectiveCropWidthMm = selectedSingleItem?.widthMm ?? targetCropSize.widthMm;
  const effectiveCropHeightMm = selectedSingleItem?.heightMm ?? targetCropSize.heightMm;

  // Aspect-locked interactive crop state
  const [lockCropAspect, setLockCropAspect] = useState<boolean>(true);
  const [draftCrop, setDraftCrop] = useState<CropRect>(
    selectedSingleItem?.cropRect ||
      activeAsset?.cropRect || { x: 0.05, y: 0.05, width: 0.9, height: 0.9 }
  );

  // Sync draftCrop when entering Crop tool or selecting a different item/asset
  useEffect(() => {
    if (!activeAsset) return;
    if (activeTool === 'crop') {
      const baseCrop = selectedSingleItem?.cropRect || activeAsset.cropRect;
      const baseFitMode = selectedSingleItem?.fitMode || activeAsset.fitMode;
      if (lockCropAspect) {
        const currentRatio =
          (baseCrop.width * activeAsset.widthPx) /
          Math.max(1, baseCrop.height * activeAsset.heightPx);
        const targetRatio = effectiveCropWidthMm / Math.max(0.1, effectiveCropHeightMm);
        if (Math.abs(currentRatio - targetRatio) > 0.02 || baseFitMode !== 'crop') {
          setDraftCrop(
            centerAspectCrop(
              activeAsset.widthPx,
              activeAsset.heightPx,
              effectiveCropWidthMm,
              effectiveCropHeightMm,
              0.9
            )
          );
        } else {
          setDraftCrop(baseCrop);
        }
      } else {
        setDraftCrop(baseCrop);
      }
    }
  }, [
    activeTool,
    activeAsset?.id,
    selectedSingleItem?.id,
    effectiveCropWidthMm,
    effectiveCropHeightMm,
    lockCropAspect,
  ]);

  const { widthMm: paperW, heightMm: paperH } = useMemo(
    () => getOrientedPaperDimensions(artboard.widthMm, artboard.heightMm, artboard.orientation),
    [artboard.widthMm, artboard.heightMm, artboard.orientation]
  );

  const basePxPerMm = 2.6;
  const pxPerMm = basePxPerMm * zoom;

  const fitToScreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const rect = el.getBoundingClientRect();
    const availW = Math.max(240, rect.width - 72);
    const availH = Math.max(240, rect.height - 108);
    const neededZoom = Math.min(availW / (paperW * basePxPerMm), availH / (paperH * basePxPerMm));
    setZoom(Number(Math.max(0.35, Math.min(2.2, neededZoom)).toFixed(2)));
    setPan({ x: 0, y: 0 });
  }, [paperW, paperH]);

  useEffect(() => {
    fitToScreen();
  }, [paperW, paperH, fitTrigger, fitToScreen]);

  // Render crisp preview thumbnails for every unique item configuration (including per-item crop/fit)
  useEffect(() => {
    let cancelled = false;
    async function buildPreviews() {
      const next: Record<string, string> = {};
      const seenKeys = new Set<string>();
      for (const item of items) {
        const asset = assetsMap.get(item.photoAssetId);
        if (!asset) continue;
        const itemCropStr = item.cropRect
          ? `${item.cropRect.x}_${item.cropRect.y}_${item.cropRect.width}_${item.cropRect.height}_${item.fitMode || ''}`
          : item.fitMode || '';
        const key = `${asset.id}_${item.widthMm}_${item.heightMm}_${compareOriginal}_${itemCropStr}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        try {
          const canvas = await renderProcessedPhotoCanvas(
            asset,
            Math.max(120, Math.round(item.widthMm * 8)),
            Math.max(120, Math.round(item.heightMm * 8)),
            {
              forceOriginal: compareOriginal,
              maxPreviewDim: 900,
              cropRectOverride: item.cropRect,
              fitModeOverride: item.fitMode,
            }
          );
          next[key] = canvas.toDataURL('image/png');
        } catch {
          // ignore decode errors
        }
      }
      if (!cancelled) setRenderedThumbnails(next);
    }
    buildPreviews();
    return () => {
      cancelled = true;
    };
  }, [items, assetsMap, compareOriginal]);

  // Prevent browser from opening dropped files anywhere outside drop zones
  useEffect(() => {
    const preventWindowDrop = (e: DragEvent) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', preventWindowDrop);
    window.addEventListener('drop', preventWindowDrop);
    return () => {
      window.removeEventListener('dragover', preventWindowDrop);
      window.removeEventListener('drop', preventWindowDrop);
    };
  }, []);

  // Keyboard shortcuts (Ctrl+C/V/D/Z/Y/A, Delete, Arrows, V/C/H/Z/I tool switches, Space temporary Pan)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpaceHeld(true);
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      if (mod && keyLower === 'z' && !e.shiftKey) {
        e.preventDefault();
        onUndo();
      } else if ((mod && keyLower === 'y') || (mod && e.shiftKey && keyLower === 'z')) {
        e.preventDefault();
        onRedo();
      } else if (mod && keyLower === 'c') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          clipboardRef.current = latestItemsRef.current.filter((it) => selectedIds.includes(it.id));
          onNotify(`Copied ${clipboardRef.current.length} photo(s).`, 'info');
        }
      } else if (mod && keyLower === 'v') {
        if (clipboardRef.current.length > 0) {
          e.preventDefault();
          const cur = latestItemsRef.current;
          const pasted = clipboardRef.current.map((it, idx) => ({
            ...it,
            id: `paste_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
            xMm: Number((it.xMm + 5).toFixed(2)),
            yMm: Number((it.yMm + 5).toFixed(2)),
            zIndex: cur.length + idx + 1,
          }));
          clipboardRef.current = pasted;
          onCommitItems([...cur, ...pasted]);
          onSelectIds(pasted.map((p) => p.id));
        }
      } else if (mod && keyLower === 'd') {
        e.preventDefault();
        onDuplicateSelected();
      } else if (mod && keyLower === 'a') {
        e.preventDefault();
        onSelectAll();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0 && activeTool !== 'crop') {
          e.preventDefault();
          onDeleteSelected();
        }
      } else if (e.key === 'Escape') {
        if (activeTool === 'crop') {
          onSelectTool('select');
        } else {
          onSelectIds([]);
        }
      } else if (e.key === 'Enter' && activeTool === 'crop' && activeAsset) {
        e.preventDefault();
        onApplyCrop(draftCrop);
      } else if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
        activeTool === 'crop' &&
        activeAsset
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 0.04 : 0.015;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        setDraftCrop((prev) => nudgeCropRect(prev, dx, dy));
      } else if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
        selectedIds.length > 0 &&
        activeTool !== 'crop'
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.5;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const next = latestItemsRef.current.map((it) =>
          selectedIds.includes(it.id)
            ? { ...it, xMm: Number((it.xMm + dx).toFixed(2)), yMm: Number((it.yMm + dy).toFixed(2)) }
            : it
        );
        onCommitItems(next);
      } else if (!mod && !e.altKey && !e.shiftKey) {
        if (keyLower === 'v') onSelectTool('select');
        else if (keyLower === 'c' && activeAsset) onSelectTool('crop');
        else if (keyLower === 'h') onSelectTool('pan');
        else if (keyLower === 'z') onSelectTool('zoom');
        else if (keyLower === 'i' && activeAsset) onSelectTool('eyedropper');
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpaceHeld(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    selectedIds,
    activeTool,
    activeAsset,
    draftCrop,
    onApplyCrop,
    onUndo,
    onRedo,
    onDuplicateSelected,
    onSelectAll,
    onDeleteSelected,
    onSelectIds,
    onCommitItems,
    onSelectTool,
    onNotify,
  ]);

  const dragState = useRef<{
    mode: 'move' | 'resize' | 'rotate' | 'pan' | 'marquee' | null;
    startX: number;
    startY: number;
    initialItems: ArtboardItem[];
    movingIds: string[];
    activeItemId?: string;
    initialPan?: { x: number; y: number };
    marqueeStartMm?: { xMm: number; yMm: number };
    marqueeBaseSelected?: string[];
  }>({ mode: null, startX: 0, startY: 0, initialItems: [], movingIds: [] });

  const cropDragRef = useRef<{
    mode: 'move' | 'draw' | 'nw' | 'ne' | 'sw' | 'se' | null;
    startNormX: number;
    startNormY: number;
    initialCrop: CropRect;
  }>({ mode: null, startNormX: 0, startNormY: 0, initialCrop: draftCrop });

  const sampleColorFromPreview = async (
    previewSrc: string,
    relX: number,
    relY: number
  ): Promise<void> => {
    try {
      const img = await loadHtmlImage(previewSrc);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const px = Math.max(0, Math.min(c.width - 1, Math.floor(relX * c.width)));
      const py = Math.max(0, Math.min(c.height - 1, Math.floor(relY * c.height)));
      const data = ctx.getImageData(px, py, 1, 1).data;
      if (data[3] < 20) {
        onSampledColor('transparent');
        onNotify('Eyedropper sampled Transparent pixel.', 'info');
        return;
      }
      const hex =
        '#' +
        [data[0], data[1], data[2]]
          .map((v) => v.toString(16).padStart(2, '0').toUpperCase())
          .join('');
      onSampledColor(hex);
      onNotify(`Eyedropper applied ${hex} to background.`, 'success');
    } catch {
      onNotify('Could not sample color from image.', 'error');
    }
  };

  const effectivePanMode = activeTool === 'pan' || spaceHeld;

  const clientToPaperMm = (clientX: number, clientY: number) => {
    const paperEl = paperSheetRef.current;
    if (!paperEl) return { xMm: 0, yMm: 0 };
    const rect = paperEl.getBoundingClientRect();
    return {
      xMm: (clientX - rect.left) / pxPerMm,
      yMm: (clientY - rect.top) / pxPerMm,
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === 'crop') return;

    if (e.button === 1 || effectivePanMode) {
      dragState.current = {
        mode: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        initialItems: latestItemsRef.current,
        movingIds: [],
        initialPan: { ...pan },
      };
      return;
    }

    if (activeTool === 'zoom' && e.button === 0) {
      const step = e.altKey ? -0.2 : 0.2;
      setZoom((z) => Number(Math.max(0.3, Math.min(2.8, z + step)).toFixed(2)));
      return;
    }

    if (activeTool === 'select' && e.button === 0) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'LABEL') return;

      const startMm = clientToPaperMm(e.clientX, e.clientY);
      const baseSel = e.shiftKey ? [...selectedIds] : [];
      if (!e.shiftKey) {
        onSelectIds([]);
      }
      dragState.current = {
        mode: 'marquee',
        startX: e.clientX,
        startY: e.clientY,
        initialItems: latestItemsRef.current,
        movingIds: [],
        marqueeStartMm: startMm,
        marqueeBaseSelected: baseSel,
      };
      setMarqueeBox(null);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
    }
  };

  const handleItemPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    item: ArtboardItem,
    previewSrc?: string
  ) => {
    if (effectivePanMode || e.button === 1) {
      // Allow bubbling to pan when Hand/Space is active
      return;
    }
    e.stopPropagation();

    if (activeTool === 'zoom') {
      const step = e.altKey ? -0.2 : 0.2;
      setZoom((z) => Number(Math.max(0.3, Math.min(2.8, z + step)).toFixed(2)));
      return;
    }

    if (activeTool === 'eyedropper' && previewSrc) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
      sampleColorFromPreview(previewSrc, relX, relY);
      return;
    }

    const currentItems = latestItemsRef.current;

    // Alt/Option + Left-Click + Drag immediately duplicates selected/clicked item(s) and drags the copy
    if (e.button === 0 && e.altKey && activeTool === 'select') {
      const sourceIds = selectedIds.includes(item.id) ? selectedIds : [item.id];
      const sourceItems = currentItems.filter((it) => sourceIds.includes(it.id));
      const clones = sourceItems.map((orig, idx) => ({
        ...orig,
        id: `altdupe_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        zIndex: currentItems.length + idx + 1,
      }));
      const withClones = [...currentItems, ...clones];
      const cloneIds = clones.map((c) => c.id);
      onUpdateItemsLive(withClones);
      onSelectIds(cloneIds);
      dragState.current = {
        mode: 'move',
        startX: e.clientX,
        startY: e.clientY,
        initialItems: withClones,
        movingIds: cloneIds,
        activeItemId: cloneIds[0],
      };
      return;
    }

    let nextSelected = selectedIds;
    if (e.shiftKey) {
      nextSelected = selectedIds.includes(item.id)
        ? selectedIds.filter((id) => id !== item.id)
        : [...selectedIds, item.id];
      onSelectIds(nextSelected);
    } else if (!selectedIds.includes(item.id)) {
      nextSelected = [item.id];
      onSelectIds(nextSelected);
    }

    dragState.current = {
      mode: 'move',
      startX: e.clientX,
      startY: e.clientY,
      initialItems: currentItems,
      movingIds: nextSelected,
      activeItemId: item.id,
    };
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLButtonElement>, item: ArtboardItem) => {
    e.stopPropagation();
    dragState.current = {
      mode: 'resize',
      startX: e.clientX,
      startY: e.clientY,
      initialItems: latestItemsRef.current,
      movingIds: [item.id],
      activeItemId: item.id,
    };
  };

  const handleRotatePointerDown = (e: React.PointerEvent<HTMLButtonElement>, item: ArtboardItem) => {
    e.stopPropagation();
    dragState.current = {
      mode: 'rotate',
      startX: e.clientX,
      startY: e.clientY,
      initialItems: latestItemsRef.current,
      movingIds: [item.id],
      activeItemId: item.id,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragState.current;
    if (!st.mode) return;

    if (st.mode === 'pan' && st.initialPan) {
      setPan({
        x: st.initialPan.x + (e.clientX - st.startX),
        y: st.initialPan.y + (e.clientY - st.startY),
      });
      return;
    }

    if (st.mode === 'marquee' && st.marqueeStartMm) {
      const stageRect = containerRef.current?.getBoundingClientRect();
      if (stageRect) {
        const left = Math.min(st.startX, e.clientX) - stageRect.left;
        const top = Math.min(st.startY, e.clientY) - stageRect.top;
        const width = Math.abs(e.clientX - st.startX);
        const height = Math.abs(e.clientY - st.startY);
        setMarqueeBox({ left, top, width, height });
      }
      if (Math.hypot(e.clientX - st.startX, e.clientY - st.startY) >= 4) {
        const curMm = clientToPaperMm(e.clientX, e.clientY);
        const hitIds = getItemsIntersectingMarquee(latestItemsRef.current, {
          x1Mm: st.marqueeStartMm.xMm,
          y1Mm: st.marqueeStartMm.yMm,
          x2Mm: curMm.xMm,
          y2Mm: curMm.yMm,
        });
        const merged = Array.from(new Set([...(st.marqueeBaseSelected || []), ...hitIds]));
        onSelectIds(merged);
      }
      return;
    }

    const dxMm = (e.clientX - st.startX) / pxPerMm;
    const dyMm = (e.clientY - st.startY) / pxPerMm;

    if (st.mode === 'move') {
      let guideX: number | null = null;
      let guideY: number | null = null;
      const moveSet = new Set(st.movingIds.length > 0 ? st.movingIds : st.activeItemId ? [st.activeItemId] : []);
      const next = st.initialItems.map((it) => {
        if (!moveSet.has(it.id)) return it;
        let nx = snapCoordinateMm(it.xMm + dxMm, artboard.gridSizeMm, artboard.snapToGrid);
        let ny = snapCoordinateMm(it.yMm + dyMm, artboard.gridSizeMm, artboard.snapToGrid);

        const itemCenterX = nx + it.widthMm / 2;
        const itemCenterY = ny + it.heightMm / 2;
        if (Math.abs(itemCenterX - paperW / 2) < 1.5) {
          nx = Number((paperW / 2 - it.widthMm / 2).toFixed(2));
          guideX = paperW / 2;
        }
        if (Math.abs(itemCenterY - paperH / 2) < 1.5) {
          ny = Number((paperH / 2 - it.heightMm / 2).toFixed(2));
          guideY = paperH / 2;
        }
        return { ...it, xMm: nx, yMm: ny };
      });
      setSnapGuide({ xMm: guideX, yMm: guideY });
      onUpdateItemsLive(next);
    } else if (st.mode === 'resize' && st.activeItemId) {
      const orig = st.initialItems.find((i) => i.id === st.activeItemId);
      if (!orig) return;
      const ratio = orig.widthMm / Math.max(1, orig.heightMm);
      const newW = Math.max(10, Number((orig.widthMm + dxMm).toFixed(2)));
      const newH = Number((newW / ratio).toFixed(2));
      const baseW = orig.widthMm / Math.max(0.1, orig.scale || 1);
      const nextScale = Number((newW / Math.max(1, baseW)).toFixed(3));
      const next = st.initialItems.map((it) =>
        it.id === st.activeItemId ? { ...it, widthMm: newW, heightMm: newH, scale: nextScale } : it
      );
      onUpdateItemsLive(next);
    } else if (st.mode === 'rotate' && st.activeItemId) {
      const orig = st.initialItems.find((i) => i.id === st.activeItemId);
      if (!orig) return;
      const degDelta = Math.round(dxMm * 1.8);
      const next = st.initialItems.map((it) =>
        it.id === st.activeItemId ? { ...it, rotationDeg: (orig.rotationDeg + degDelta) % 360 } : it
      );
      onUpdateItemsLive(next);
    }
  };

  const handlePointerUp = (e?: React.PointerEvent<HTMLDivElement>) => {
    const mode = dragState.current.mode;
    if (mode === 'marquee') {
      setMarqueeBox(null);
      if (e) {
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
      }
    } else if (mode && mode !== 'pan') {
      onCommitItems(latestItemsRef.current);
    }
    dragState.current.mode = null;
    setSnapGuide({ xMm: null, yMm: null });
  };

  // Interactive Aspect-Locked Crop pointer handlers
  const getNormalizedCropPointer = (clientX: number, clientY: number) => {
    const el = cropImgBoxRef.current;
    if (!el) return { nx: 0.5, ny: 0.5 };
    const rect = el.getBoundingClientRect();
    return {
      nx: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
      ny: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = cropDragRef.current;
    if (!st.mode || !activeAsset) return;
    const { nx, ny } = getNormalizedCropPointer(e.clientX, e.clientY);
    const dx = nx - st.startNormX;
    const dy = ny - st.startNormY;
    const init = st.initialCrop;

    if (st.mode === 'move') {
      const nextX = Math.max(0, Math.min(1 - init.width, init.x + dx));
      const nextY = Math.max(0, Math.min(1 - init.height, init.y + dy));
      setDraftCrop({ ...init, x: Number(nextX.toFixed(4)), y: Number(nextY.toFixed(4)) });
      return;
    }

    if (st.mode === 'draw') {
      const x = Math.min(st.startNormX, nx);
      const y = Math.min(st.startNormY, ny);
      const w = Math.max(0.08, Math.abs(nx - st.startNormX));
      const h = Math.max(0.08, Math.abs(ny - st.startNormY));
      const anchor =
        nx >= st.startNormX && ny >= st.startNormY
          ? 'top-left'
          : nx < st.startNormX && ny >= st.startNormY
          ? 'top-right'
          : nx >= st.startNormX && ny < st.startNormY
          ? 'bottom-left'
          : 'bottom-right';
      setDraftCrop(
        lockCropRectToAspect(
          { x, y, width: w, height: h },
          activeAsset.widthPx,
          activeAsset.heightPx,
          targetCropSize.widthMm,
          targetCropSize.heightMm,
          lockCropAspect,
          anchor
        )
      );
      return;
    }

    // Corner resize handles with strict aspect lock
    let proposed: CropRect = { ...init };
    let anchorMode: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' = 'top-left';
    if (st.mode === 'se') {
      anchorMode = 'top-left';
      proposed = {
        x: init.x,
        y: init.y,
        width: Math.max(0.08, init.width + dx),
        height: Math.max(0.08, init.height + dy),
      };
    } else if (st.mode === 'sw') {
      anchorMode = 'top-right';
      const right = init.x + init.width;
      const newW = Math.max(0.08, init.width - dx);
      proposed = {
        x: Math.max(0, right - newW),
        y: init.y,
        width: newW,
        height: Math.max(0.08, init.height + dy),
      };
    } else if (st.mode === 'ne') {
      anchorMode = 'bottom-left';
      const bottom = init.y + init.height;
      const newH = Math.max(0.08, init.height - dy);
      proposed = {
        x: init.x,
        y: Math.max(0, bottom - newH),
        width: Math.max(0.08, init.width + dx),
        height: newH,
      };
    } else if (st.mode === 'nw') {
      anchorMode = 'bottom-right';
      const right = init.x + init.width;
      const bottom = init.y + init.height;
      const newW = Math.max(0.08, init.width - dx);
      const newH = Math.max(0.08, init.height - dy);
      proposed = {
        x: Math.max(0, right - newW),
        y: Math.max(0, bottom - newH),
        width: newW,
        height: newH,
      };
    }

    setDraftCrop(
      lockCropRectToAspect(
        proposed,
        activeAsset.widthPx,
        activeAsset.heightPx,
        targetCropSize.widthMm,
        targetCropSize.heightMm,
        lockCropAspect,
        anchorMode
      )
    );
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (activeTool === 'crop') return;
    if (e.ctrlKey || e.metaKey || activeTool === 'zoom') {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom((z) => Number(Math.max(0.3, Math.min(2.8, z + delta)).toFixed(2)));
    }
  };

  const hasFilesInDrag = (dt: DataTransfer | null): boolean => {
    if (!dt) return false;
    if (dt.files && dt.files.length > 0) return true;
    return Array.from(dt.types || []).includes('Files');
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasFilesInDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasFilesInDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isDragOver && dragDepthRef.current <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleFileDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);

    const rawFiles: File[] = [];
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      rawFiles.push(...Array.from(e.dataTransfer.files));
    } else if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      for (const item of Array.from(e.dataTransfer.items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) rawFiles.push(f);
        }
      }
    }
    if (rawFiles.length === 0) return;

    const validFiles: File[] = [];
    const errors: string[] = [];
    for (const file of rawFiles) {
      const check = validateImageFile(file);
      if (check.valid) validFiles.push(file);
      else errors.push(check.reason);
    }

    if (errors.length > 0) {
      onNotify(errors[0], 'error');
    }

    if (validFiles.length > 0) {
      const dropPointMm = paperSheetRef.current
        ? clientToPaperMm(e.clientX, e.clientY)
        : undefined;
      onUploadFiles(validFiles, { dropPointMm });
    }
  };

  const stageCursorClass =
    activeTool === 'crop'
      ? 'cursor-crosshair'
      : effectivePanMode
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'zoom'
      ? 'cursor-zoom-in'
      : activeTool === 'eyedropper'
      ? 'cursor-crosshair'
      : 'cursor-default';

  return (
    <section
      aria-label="Interactive Artboard Canvas"
      className="flex-1 flex flex-col min-w-0 min-h-0 gap-2.5 overflow-hidden"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleFileDrop}
    >
      {/* Top Canvas Toolbar */}
      <div className="no-print glass-panel rounded-2xl px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            aria-label={t(language, 'undo')}
            title={`${t(language, 'undo')} (Ctrl+Z)`}
            className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            aria-label={t(language, 'redo')}
            title={`${t(language, 'redo')} (Ctrl+Y)`}
            className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <span className="w-px h-4 bg-slate-900/10 dark:bg-white/10 mx-0.5" />
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={onDuplicateSelected}
            aria-label={t(language, 'duplicate')}
            title={`${t(language, 'duplicate')} (Ctrl+D / Alt+Drag)`}
            className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={onDeleteSelected}
            aria-label={t(language, 'deleteSelected')}
            title={t(language, 'deleteSelected')}
            className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-35 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {onChangeLayerOrder && (
            <>
              <button
                type="button"
                data-testid="layer-forward-btn"
                disabled={selectedIds.length === 0 || items.length < 2}
                onClick={() => onChangeLayerOrder('forward')}
                aria-label="Bring Forward"
                title="Bring Forward (Layer Up)"
                className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="layer-backward-btn"
                disabled={selectedIds.length === 0 || items.length < 2}
                onClick={() => onChangeLayerOrder('backward')}
                aria-label="Send Backward"
                title="Send Backward (Layer Down)"
                className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onResetLayout}
            className="px-2 py-1 rounded-lg text-[11px] font-medium hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
          >
            {t(language, 'resetLayout')}
          </button>

          {activeAsset && (activeAsset.cutoutDataUrl || activeAsset.clothingEditedDataUrl) && onToggleCompareOriginal && (
            <button
              type="button"
              onClick={onToggleCompareOriginal}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                compareOriginal
                  ? 'bg-amber-500 text-white'
                  : 'bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-900/10'
              }`}
            >
              {t(language, 'beforeAfter')}
            </button>
          )}
        </div>

        {/* Guides / Margins / Zoom */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onToggleArtboardFlag('showGuides')}
            title={t(language, 'showGuides')}
            aria-label={t(language, 'showGuides')}
            className={`p-1.5 rounded-lg text-[11px] font-medium transition-colors shrink-0 ${
              artboard.showGuides
                ? 'bg-sky-600/15 text-sky-700 dark:text-sky-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-900/5'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onToggleArtboardFlag('showMargins')}
            title={t(language, 'showMargins')}
            aria-label={t(language, 'showMargins')}
            className={`p-1.5 rounded-lg text-[11px] font-medium transition-colors shrink-0 ${
              artboard.showMargins
                ? 'bg-sky-600/15 text-sky-700 dark:text-sky-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-900/5'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onToggleArtboardFlag('snapToGrid')}
            title={t(language, 'snapToGrid')}
            aria-label={t(language, 'snapToGrid')}
            className={`p-1.5 rounded-lg text-[11px] font-medium transition-colors shrink-0 ${
              artboard.snapToGrid
                ? 'bg-sky-600/15 text-sky-700 dark:text-sky-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-900/5'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-slate-900/10 dark:bg-white/10 mx-0.5" />

          <button
            type="button"
            aria-label={t(language, 'zoomOut')}
            onClick={() => setZoom((z) => Number(Math.max(0.3, z - 0.15).toFixed(2)))}
            className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono-num w-9 text-center">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            aria-label={t(language, 'zoomIn')}
            onClick={() => setZoom((z) => Number(Math.min(2.8, z + 0.15).toFixed(2)))}
            className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label={t(language, 'fitScreen')}
            title={t(language, 'fitScreen')}
            onClick={fitToScreen}
            className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showOrientationPrompt && (
        <div className="no-print glass-panel rounded-xl px-3.5 py-2 flex items-center justify-between gap-3 text-xs border border-sky-500/30 shrink-0">
          <span>{t(language, 'rearrangePrompt')}</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onDismissOrientationPrompt(true)}
              className="px-2.5 py-1 rounded-lg bg-sky-600 text-white font-medium"
            >
              {t(language, 'rearrangeNow')}
            </button>
            <button
              type="button"
              onClick={() => onDismissOrientationPrompt(false)}
              className="px-2 py-1 rounded-lg bg-slate-900/5 dark:bg-white/10"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Fixed Interactive Paper Stage */}
      <div
        ref={containerRef}
        data-testid="artboard-stage"
        data-placed-count={items.length}
        data-active-tool={activeTool}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleStageWheel}
        className={`relative flex-1 min-h-[440px] lg:min-h-0 glass-panel rounded-2xl overflow-hidden select-none ${stageCursorClass}`}
      >
        {/* Physical Dimensions Metadata Line */}
        <div className="no-print absolute top-2.5 left-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-num pointer-events-none z-10">
          <span>{artboard.paperId.toUpperCase()}</span>
          <span aria-hidden="true">·</span>
          <span>
            {formatUnitValue(paperW, unit)} × {formatUnitValue(paperH, unit)} {unit}
          </span>
          <span aria-hidden="true">·</span>
          <span>{t(language, artboard.orientation)}</span>
        </div>

        {/* Shortcut hint bar bottom-left */}
        <div className="no-print hidden md:block absolute bottom-2 left-4 text-[10px] text-slate-400 dark:text-slate-500 pointer-events-none z-10">
          {t(language, 'altDragTip')}
        </div>

        {/* Fixed-Center Printable Physical Paper Sheet (does not shift or deform flex parent) */}
        <div
          ref={paperSheetRef}
          data-testid="paper-sheet"
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: `${paperW * pxPerMm}px`,
            height: `${paperH * pxPerMm}px`,
            transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px))`,
            backgroundColor: artboard.paperColor || '#FFFFFF',
          }}
          className="shadow-2xl ring-1 ring-slate-900/15 dark:ring-white/20 transition-shadow shrink-0"
        >
          {/* Printable Safe Margin Box */}
          {artboard.showMargins && (
            <div
              className="absolute pointer-events-none border border-dashed border-sky-500/45"
              style={{
                left: `${artboard.marginMm * pxPerMm}px`,
                top: `${artboard.marginMm * pxPerMm}px`,
                width: `${Math.max(0, paperW - artboard.marginMm * 2) * pxPerMm}px`,
                height: `${Math.max(0, paperH - artboard.marginMm * 2) * pxPerMm}px`,
              }}
            />
          )}

          {/* Guides & Grid */}
          {artboard.showGuides && (
            <>
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-sky-500/20 pointer-events-none" />
              <div className="absolute top-1/2 left-0 right-0 h-px bg-sky-500/20 pointer-events-none" />
            </>
          )}

          {/* Active Drag Snap Alignment Lines */}
          {snapGuide.xMm !== null && (
            <div
              className="absolute top-0 bottom-0 w-px bg-sky-500 pointer-events-none z-30"
              style={{ left: `${snapGuide.xMm * pxPerMm}px` }}
            />
          )}
          {snapGuide.yMm !== null && (
            <div
              className="absolute left-0 right-0 h-px bg-sky-500 pointer-events-none z-30"
              style={{ top: `${snapGuide.yMm * pxPerMm}px` }}
            />
          )}

          {/* Empty State Inside Paper when no photos placed */}
          {items.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
              <div className="max-w-xs space-y-3">
                <Upload className="w-8 h-8 mx-auto text-sky-600/70" />
                <p className="text-xs text-slate-600 leading-relaxed">
                  {t(language, 'noPhotoLoaded')}
                </p>
                <div className="flex flex-col gap-2">
                  <label className="px-4 py-2 rounded-xl text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700 cursor-pointer">
                    {t(language, 'browseFiles')}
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
                  <button
                    type="button"
                    onClick={onLoadSamplePortrait}
                    className="px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-900/5 text-slate-700 hover:bg-slate-900/10"
                  >
                    {t(language, 'loadSamplePortrait')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Placed Photo Items */}
          {items.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            const asset = assetsMap.get(item.photoAssetId);
            const itemCropStr = item.cropRect
              ? `${item.cropRect.x}_${item.cropRect.y}_${item.cropRect.width}_${item.cropRect.height}_${item.fitMode || ''}`
              : item.fitMode || '';
            const thumbKey = asset
              ? `${asset.id}_${item.widthMm}_${item.heightMm}_${compareOriginal}_${itemCropStr}`
              : '';
            const previewSrc =
              renderedThumbnails[thumbKey] ||
              (asset ? getActiveSourceDataUrl(asset, compareOriginal) : undefined);
            const isTransparentBg = asset?.backgroundColor === 'transparent';
            const isProcessingBg = asset?.processingStatus === 'removing_bg';

            return (
              <div
                key={item.id}
                data-testid={`artboard-item-${item.id}`}
                data-transparent={isTransparentBg ? 'true' : 'false'}
                onPointerDown={(e) => handleItemPointerDown(e, item, previewSrc)}
                style={{
                  left: `${item.xMm * pxPerMm}px`,
                  top: `${item.yMm * pxPerMm}px`,
                  width: `${item.widthMm * pxPerMm}px`,
                  height: `${item.heightMm * pxPerMm}px`,
                  transform: `rotate(${item.rotationDeg}deg)`,
                  zIndex: isSelected ? item.zIndex + 50 : item.zIndex,
                }}
                className={`absolute group ${
                  effectivePanMode
                    ? 'cursor-grab'
                    : activeTool === 'eyedropper'
                    ? 'cursor-crosshair'
                    : activeTool === 'zoom'
                    ? 'cursor-zoom-in'
                    : 'cursor-move'
                } ${isTransparentBg ? 'checkerboard-bg' : ''} ${
                  isSelected ? 'ring-2 ring-sky-500 shadow-lg' : 'ring-1 ring-slate-900/10'
                }`}
              >
                {previewSrc && (
                  <img
                    src={previewSrc}
                    alt={item.label}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-fill pointer-events-none"
                  />
                )}

                {/* Processing Background Removal Indicator */}
                {isProcessingBg && (
                  <div
                    data-testid={`item-processing-${item.id}`}
                    className="no-print absolute inset-0 bg-slate-900/45 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1 text-white pointer-events-none"
                  >
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="text-[9px] font-semibold px-1 text-center leading-tight">
                      {t(language, 'removingBg')}
                    </span>
                  </div>
                )}

                {/* Physical dimension tooltip + transform handles on selection */}
                {isSelected && activeTool === 'select' && (
                  <>
                    <div className="no-print -bottom-6 left-0 absolute px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-mono-num whitespace-nowrap pointer-events-none">
                      {formatUnitValue(item.widthMm, unit)}×{formatUnitValue(item.heightMm, unit)}
                      {unit}
                    </div>
                    <button
                      type="button"
                      aria-label={`Rotate ${item.label}`}
                      onPointerDown={(e) => handleRotatePointerDown(e, item)}
                      className="no-print -top-5 left-1/2 -translate-x-1/2 absolute w-4 h-4 rounded-full bg-sky-600 text-white flex items-center justify-center cursor-grab shadow"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Resize ${item.label}`}
                      onPointerDown={(e) => handleResizePointerDown(e, item)}
                      className="no-print -bottom-1.5 -right-1.5 absolute w-3.5 h-3.5 rounded-sm bg-white border-2 border-sky-600 cursor-nwse-resize shadow"
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Interactive Rubber-Band Marquee Selection Box */}
        {marqueeBox && (
          <div
            data-testid="canvas-marquee-box"
            style={{
              left: `${marqueeBox.left}px`,
              top: `${marqueeBox.top}px`,
              width: `${marqueeBox.width}px`,
              height: `${marqueeBox.height}px`,
            }}
            className="no-print absolute pointer-events-none z-40 border border-sky-500 bg-sky-500/15 rounded-xs"
          />
        )}

        {/* Visual Drag & Drop File Import Indicator */}
        {isDragOver && (
          <div
            data-testid="artboard-drop-indicator"
            className="no-print absolute inset-3 z-50 rounded-2xl border-2 border-dashed border-sky-500 bg-sky-500/12 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 pointer-events-none"
          >
            <div className="w-12 h-12 rounded-2xl bg-sky-600 text-white flex items-center justify-center shadow-lg">
              <Upload className="w-6 h-6" />
            </div>
            <div className="px-4 py-1.5 rounded-xl glass-panel-solid text-xs font-semibold text-slate-900 dark:text-slate-100 shadow">
              {t(language, 'dropImagesHere')}
            </div>
          </div>
        )}

        {/* Interactive Aspect-Ratio-Locked Crop Studio Overlay */}
        {activeTool === 'crop' && activeAsset && (
          <div
            data-testid="crop-overlay"
            onPointerMove={handleCropPointerMove}
            onPointerUp={() => {
              cropDragRef.current.mode = null;
            }}
            className="no-print absolute inset-0 z-40 bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-between p-3 sm:p-4 gap-2"
          >
            {/* Top Crop Control Bar */}
            <div className="glass-panel-solid rounded-xl px-2.5 py-1.5 flex flex-wrap items-center justify-center gap-1.5 text-xs shadow-lg max-w-full">
              <button
                type="button"
                data-testid="crop-aspect-lock-btn"
                onClick={() => setLockCropAspect((v) => !v)}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  lockCropAspect
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-900/10 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                }`}
              >
                {lockCropAspect ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                <span>
                  {lockCropAspect
                    ? `${targetCropSize.widthMm}×${targetCropSize.heightMm}mm`
                    : t(language, 'cropFreeform')}
                </span>
              </button>

              {/* Crop Frame Scale Slider */}
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-900/5 dark:bg-white/10">
                <span className="text-[11px] font-medium whitespace-nowrap">
                  {t(language, 'cropSize')}:
                </span>
                <input
                  type="range"
                  data-testid="crop-scale-slider"
                  aria-label={t(language, 'cropSize')}
                  min={25}
                  max={100}
                  step={1}
                  value={Math.round(Math.max(draftCrop.width, draftCrop.height) * 100)}
                  onChange={(e) => {
                    const nextScale = Number(e.target.value) / 100;
                    setDraftCrop((prev) =>
                      scaleCropRectCentered(
                        prev,
                        nextScale,
                        activeAsset.widthPx,
                        activeAsset.heightPx,
                        targetCropSize.widthMm,
                        targetCropSize.heightMm,
                        lockCropAspect
                      )
                    );
                  }}
                  className="w-16 sm:w-20 accent-sky-600 cursor-pointer"
                />
                <span className="text-[11px] font-mono-num w-8 text-right">
                  {Math.round(Math.max(draftCrop.width, draftCrop.height) * 100)}%
                </span>
              </div>

              <button
                type="button"
                data-testid="crop-center-btn"
                onClick={() =>
                  setDraftCrop(
                    centerAspectCrop(
                      activeAsset.widthPx,
                      activeAsset.heightPx,
                      targetCropSize.widthMm,
                      targetCropSize.heightMm,
                      0.9
                    )
                  )
                }
                className="px-2 py-1 rounded-lg bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/15 font-medium whitespace-nowrap"
              >
                {t(language, 'centerCrop')}
              </button>

              <button
                type="button"
                data-testid="crop-reset-btn"
                onClick={() => setDraftCrop({ x: 0, y: 0, width: 1, height: 1 })}
                className="px-2 py-1 rounded-lg bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/15 font-medium whitespace-nowrap"
              >
                {t(language, 'resetCrop')}
              </button>

              <button
                type="button"
                data-testid="apply-crop-btn"
                onClick={() => onApplyCrop(draftCrop)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{t(language, 'applyCrop')}</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectTool('select')}
                className="px-2 py-1 rounded-lg bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/15 whitespace-nowrap"
              >
                {t(language, 'exitCrop')}
              </button>
            </div>

            {/* Interactive Source Photo Crop Box (Underlying Photo Remains Stationary) */}
            <div className="flex-1 w-full flex items-center justify-center overflow-hidden py-1">
              <div
                ref={cropImgBoxRef}
                onPointerDown={(e) => {
                  if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.cropBackdrop) {
                    return;
                  }
                  const { nx, ny } = getNormalizedCropPointer(e.clientX, e.clientY);
                  cropDragRef.current = {
                    mode: 'draw',
                    startNormX: nx,
                    startNormY: ny,
                    initialCrop: draftCrop,
                  };
                }}
                style={{
                  aspectRatio: `${activeAsset.widthPx} / ${activeAsset.heightPx}`,
                  maxHeight: '100%',
                  maxWidth: '100%',
                }}
                className="relative h-full max-h-[480px] checkerboard-bg shadow-2xl border border-white/20 overflow-hidden cursor-crosshair"
              >
                <img
                  data-testid="crop-source-image"
                  src={getActiveSourceDataUrl(activeAsset, false)}
                  alt="Crop source"
                  draggable={false}
                  className="w-full h-full object-contain pointer-events-none select-none"
                />

                {/* Dimmed outside scrim */}
                <div
                  data-crop-backdrop="true"
                  className="absolute inset-0 bg-slate-950/45"
                />

                {/* Active Aspect-Locked Selection Box */}
                <div
                  data-testid="crop-selection-box"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const { nx, ny } = getNormalizedCropPointer(e.clientX, e.clientY);
                    cropDragRef.current = {
                      mode: 'move',
                      startNormX: nx,
                      startNormY: ny,
                      initialCrop: draftCrop,
                    };
                  }}
                  style={{
                    left: `${draftCrop.x * 100}%`,
                    top: `${draftCrop.y * 100}%`,
                    width: `${draftCrop.width * 100}%`,
                    height: `${draftCrop.height * 100}%`,
                    boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.55)',
                  }}
                  className="absolute border-2 border-sky-400 cursor-move"
                >
                  {/* Rule-of-thirds grid */}
                  <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/35" />
                    <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/35" />
                    <div className="absolute top-1/3 left-0 right-0 h-px bg-white/35" />
                    <div className="absolute top-2/3 left-0 right-0 h-px bg-white/35" />
                  </div>

                  {/* Corner Handles */}
                  {(
                    [
                      ['nw', '-top-1.5 -left-1.5 cursor-nwse-resize'],
                      ['ne', '-top-1.5 -right-1.5 cursor-nesw-resize'],
                      ['sw', '-bottom-1.5 -left-1.5 cursor-nesw-resize'],
                      ['se', '-bottom-1.5 -right-1.5 cursor-nwse-resize'],
                    ] as const
                  ).map(([corner, posClass]) => (
                    <button
                      key={corner}
                      type="button"
                      aria-label={`Crop handle ${corner}`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const { nx, ny } = getNormalizedCropPointer(e.clientX, e.clientY);
                        cropDragRef.current = {
                          mode: corner,
                          startNormX: nx,
                          startNormY: ny,
                          initialCrop: draftCrop,
                        };
                      }}
                      className={`absolute w-3.5 h-3.5 bg-white border-2 border-sky-500 rounded-sm shadow ${posClass}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Bottom Crop Alignment (6 buttons) + Directional Nudge (4 buttons) + Readout */}
            <div className="glass-panel-solid rounded-xl px-3 py-2 flex flex-wrap items-center justify-center gap-2 text-xs shadow-lg max-w-full">
              {/* 6 Alignment Buttons */}
              <div className="flex items-center gap-1">
                {(
                  [
                    ['left', 'alignLeft', AlignStartVertical],
                    ['center_h', 'alignCenterH', AlignCenterVertical],
                    ['right', 'alignRight', AlignEndVertical],
                    ['top', 'alignTop', AlignStartHorizontal],
                    ['center_v', 'alignCenterV', AlignCenterHorizontal],
                    ['bottom', 'alignBottom', AlignEndHorizontal],
                  ] as Array<[CropAlignment, Parameters<typeof t>[1], React.ComponentType<{ className?: string }>]>
                ).map(([alignKey, labelKey, IconComp]) => (
                  <button
                    key={alignKey}
                    type="button"
                    data-testid={`crop-align-${alignKey}`}
                    aria-label={t(language, labelKey)}
                    title={t(language, labelKey)}
                    onClick={() => setDraftCrop((prev) => alignCropRect(prev, alignKey))}
                    className="p-1.5 rounded-lg bg-slate-900/5 dark:bg-white/10 hover:bg-sky-500/15 hover:text-sky-600 dark:hover:text-sky-300 transition-colors"
                  >
                    <IconComp className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>

              <span className="w-px h-5 bg-slate-900/10 dark:bg-white/10" />

              {/* 4 Directional Frame Nudge Buttons */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="crop-nudge-left"
                  aria-label={t(language, 'nudgeLeft')}
                  title={t(language, 'nudgeLeft')}
                  onClick={() => setDraftCrop((prev) => nudgeCropRect(prev, -0.02, 0))}
                  className="p-1.5 rounded-lg bg-slate-900/5 dark:bg-white/10 hover:bg-sky-500/15 hover:text-sky-600 dark:hover:text-sky-300 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="crop-nudge-up"
                  aria-label={t(language, 'nudgeUp')}
                  title={t(language, 'nudgeUp')}
                  onClick={() => setDraftCrop((prev) => nudgeCropRect(prev, 0, -0.02))}
                  className="p-1.5 rounded-lg bg-slate-900/5 dark:bg-white/10 hover:bg-sky-500/15 hover:text-sky-600 dark:hover:text-sky-300 transition-colors"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="crop-nudge-down"
                  aria-label={t(language, 'nudgeDown')}
                  title={t(language, 'nudgeDown')}
                  onClick={() => setDraftCrop((prev) => nudgeCropRect(prev, 0, 0.02))}
                  className="p-1.5 rounded-lg bg-slate-900/5 dark:bg-white/10 hover:bg-sky-500/15 hover:text-sky-600 dark:hover:text-sky-300 transition-colors"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="crop-nudge-right"
                  aria-label={t(language, 'nudgeRight')}
                  title={t(language, 'nudgeRight')}
                  onClick={() => setDraftCrop((prev) => nudgeCropRect(prev, 0.02, 0))}
                  className="p-1.5 rounded-lg bg-slate-900/5 dark:bg-white/10 hover:bg-sky-500/15 hover:text-sky-600 dark:hover:text-sky-300 transition-colors"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <span className="w-px h-5 bg-slate-900/10 dark:bg-white/10 hidden sm:inline-block" />

              <div className="text-[11px] font-mono-num text-slate-600 dark:text-slate-300 whitespace-nowrap">
                {Math.round(draftCrop.width * activeAsset.widthPx)} ×{' '}
                {Math.round(draftCrop.height * activeAsset.heightPx)} px ·{' '}
                {targetCropSize.widthMm}×{targetCropSize.heightMm} mm
              </div>
              <span className="hidden md:inline text-[10px] text-slate-400">
                {t(language, 'cropArrowTip')}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
