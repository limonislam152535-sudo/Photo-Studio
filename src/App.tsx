import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Printer, ExternalLink, FileText, Upload, X } from 'lucide-react';
import { TopBar } from './components/TopBar';
import { LeftControlPanel } from './components/LeftControlPanel';
import { PhotoshopToolbar } from './components/PhotoshopToolbar';
import { ArtboardCanvas } from './components/ArtboardCanvas';
import { LivePreviewPanel } from './components/LivePreviewPanel';
import { ExportModal } from './components/ExportModal';
import { FullScreenSettings } from './components/FullScreenSettings';
import {
  ApiProviderAccount,
  ArtboardConfig,
  ArtboardItem,
  CanvasTool,
  CropRect,
  Language,
  PhotoFitMode,
  ProcessingHistoryEntry,
  SavedLibraryPhoto,
  SizeQuantityBucket,
  StudioPhotoAsset,
  StudioProjectRecord,
} from './types/studio';
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  loadProviderAccounts,
  savePreferences,
  saveProviderAccounts,
  StudioPreferences,
} from './services/preferences';
import {
  clearAllLocalImageStores,
  getAllHistoryEntries,
  getAllLibraryPhotos,
  getAllProjects,
  saveHistoryEntry,
  saveLibraryPhoto,
  saveProjectRecord,
} from './services/localDb';
import {
  syncHistoryEntryToFirestore,
  syncPreferencesToFirestore,
  syncProviderMetadataToFirestore,
} from './services/firebaseService';
import {
  createStudioAssetFromFile,
  createStudioAssetFromUrl,
  getActiveSourceDataUrl,
  removeBackgroundWithFailover,
  SAMPLE_PORTRAIT_URL,
  validateImageFile,
} from './services/imageProcessor';
import {
  appendItemsToArtboard,
  generateAutoLayout,
  reorderItemLayer,
} from './core/layoutEngine';
import {
  exportBackupJson,
  exportSingleCroppedPhoto,
  generatePrintReadyPdf,
  renderArtboardCompositeCanvas,
} from './services/exportEngine';
import {
  getOrientedPaperDimensions,
  PAPER_PRESETS,
  PHOTO_SIZE_PRESETS,
} from './core/units';
import { t } from './i18n/translations';

function buildArtboardFromPrefs(prefs: StudioPreferences): ArtboardConfig {
  const paper = PAPER_PRESETS.find((p) => p.id === prefs.defaultPaperId) || PAPER_PRESETS[2];
  return {
    paperId: paper.id,
    widthMm: paper.widthMm,
    heightMm: paper.heightMm,
    orientation: prefs.defaultOrientation,
    marginMm: prefs.defaultMarginMm,
    spacingMm: prefs.defaultSpacingMm,
    showGuides: prefs.defaultShowGuides,
    showMargins: prefs.defaultShowMargins,
    snapToGrid: prefs.defaultSnapToGrid,
    gridSizeMm: 2,
    layoutMode: 'auto',
    paperColor: '#FFFFFF',
  };
}

function buildPrimaryBucketFromPrefs(
  prefs: StudioPreferences,
  photoAssetId: string | null = null,
  quantity = 1
): SizeQuantityBucket {
  const preset = PHOTO_SIZE_PRESETS.find((p) => p.id === prefs.defaultPresetId) || PHOTO_SIZE_PRESETS[0];
  return {
    id: 'bucket_primary',
    presetId: preset.id,
    label: `${preset.widthMm}×${preset.heightMm}mm`,
    widthMm: preset.widthMm,
    heightMm: preset.heightMm,
    quantity,
    photoAssetId,
  };
}

export default function App() {
  const [preferences, setPreferences] = useState<StudioPreferences>(() => loadPreferences());
  const [accounts, setAccounts] = useState<ApiProviderAccount[]>(() => loadProviderAccounts());
  const [viewMode, setViewMode] = useState<'studio' | 'settings'>('studio');
  const [isControlPanelOpen, setIsControlPanelOpen] = useState<boolean>(true);
  const [activeTool, setActiveTool] = useState<CanvasTool>('select');
  const [fitTrigger, setFitTrigger] = useState<number>(0);
  const [targetCropSize, setTargetCropSize] = useState<{
    presetId: string;
    widthMm: number;
    heightMm: number;
    label: string;
  }>(() => {
    const b = buildPrimaryBucketFromPrefs(loadPreferences());
    return {
      presetId: b.presetId,
      widthMm: b.widthMm,
      heightMm: b.heightMm,
      label: b.label,
    };
  });

  const [assets, setAssets] = useState<StudioPhotoAsset[]>([]);
  const [activeAssetId, setActiveAssetId] = useState<string | null>(null);
  const [artboard, setArtboard] = useState<ArtboardConfig>(() => buildArtboardFromPrefs(loadPreferences()));
  const [buckets, setBuckets] = useState<SizeQuantityBucket[]>(() => [
    buildPrimaryBucketFromPrefs(loadPreferences()),
  ]);
  const [activeBucketId, setActiveBucketId] = useState<string>('bucket_primary');

  // Undo / Redo history for placed items
  const [items, setItems] = useState<ArtboardItem[]>([]);
  const [undoStack, setUndoStack] = useState<ArtboardItem[][]>([]);
  const [redoStack, setRedoStack] = useState<ArtboardItem[][]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [overflowCount, setOverflowCount] = useState<number>(0);

  const [compareOriginal, setCompareOriginal] = useState<boolean>(false);
  const [showOrientationPrompt, setShowOrientationPrompt] = useState<boolean>(false);

  // Modals & Notifications
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [toast, setToast] = useState<{ type: 'info' | 'error' | 'success'; message: string } | null>(null);

  // Persistent IndexedDB collections (used for backup/settings audit)
  const [libraryPhotos, setLibraryPhotos] = useState<SavedLibraryPhoto[]>([]);
  const [projects, setProjects] = useState<StudioProjectRecord[]>([]);
  const [, setHistory] = useState<ProcessingHistoryEntry[]>([]);

  // Native Print sheet state (continuously pre-rendered for synchronous window.print())
  const [printSheetDataUrl, setPrintSheetDataUrl] = useState<string | null>(null);
  const [printPageBlobUrl, setPrintPageBlobUrl] = useState<string | null>(null);
  const [printSubsetIds, setPrintSubsetIds] = useState<string[] | null>(null);
  const [printFallbackOpen, setPrintFallbackOpen] = useState<boolean>(false);
  const printFallbackLinkRef = useRef<HTMLAnchorElement>(null);

  // Global drag-and-drop overlay state (works anywhere on screen)
  const [isGlobalDragOver, setIsGlobalDragOver] = useState<boolean>(false);
  const [isStageDragOver, setIsStageDragOver] = useState<boolean>(false);
  const globalDragDepthRef = useRef<number>(0);

  const lang: Language = preferences.language;

  const notify = useCallback((message: string, type: 'info' | 'error' | 'success' = 'info') => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }, []);

  // Sync theme & HTML lang attribute
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.lang = preferences.language === 'bn' ? 'bn' : 'en';
  }, [preferences.theme, preferences.language]);

  // Load IndexedDB stores on startup
  useEffect(() => {
    (async () => {
      const [lib, projs] = await Promise.all([
        getAllLibraryPhotos(),
        getAllProjects(),
        getAllHistoryEntries(),
      ]);
      setLibraryPhotos(lib);
      setProjects(projs);
    })();
  }, []);

  const updatePreferences = useCallback((patch: Partial<StudioPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next);
      if (next.firebaseSyncEnabled) {
        syncPreferencesToFirestore(next);
      }
      return next;
    });
  }, []);

  const updateAccounts = useCallback(
    (next: ApiProviderAccount[]) => {
      setAccounts(next);
      saveProviderAccounts(next);
      if (preferences.firebaseSyncEnabled) {
        syncProviderMetadataToFirestore(next);
      }
    },
    [preferences.firebaseSyncEnabled]
  );

  const assetsMap = useMemo(() => {
    const m = new Map<string, StudioPhotoAsset>();
    for (const a of assets) m.set(a.id, a);
    return m;
  }, [assets]);

  const activeAsset = useMemo(
    () => assets.find((a) => a.id === activeAssetId) || assets[0] || null,
    [assets, activeAssetId]
  );

  const selectedSingleItem = useMemo(
    () => (selectedIds.length === 1 ? items.find((i) => i.id === selectedIds[0]) || null : null),
    [items, selectedIds]
  );

  const handleSelectIds = useCallback(
    (nextIds: string[]) => {
      setSelectedIds(nextIds);
      if (nextIds.length > 0) {
        const focusId = nextIds[nextIds.length - 1];
        const focusItem = items.find((it) => it.id === focusId) || items.find((it) => it.id === nextIds[0]);
        if (focusItem) {
          setActiveAssetId(focusItem.photoAssetId);
          setCompareOriginal(false);
          setTargetCropSize((prev) =>
            prev.widthMm === focusItem.widthMm && prev.heightMm === focusItem.heightMm
              ? prev
              : {
                  ...prev,
                  widthMm: focusItem.widthMm,
                  heightMm: focusItem.heightMm,
                  label: `${focusItem.widthMm}×${focusItem.heightMm}mm`,
                }
          );
        }
      }
    },
    [items]
  );

  const commitItems = useCallback(
    (nextItems: ArtboardItem[]) => {
      setUndoStack((prev) => [...prev.slice(-24), items]);
      setRedoStack([]);
      setItems(nextItems);
    },
    [items]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, items]);
    setUndoStack((u) => u.slice(0, -1));
    setItems(prev);
  }, [undoStack, items]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, items]);
    setRedoStack((r) => r.slice(0, -1));
    setItems(next);
  }, [redoStack, items]);

  const runAutoLayout = useCallback(
    (nextBuckets: SizeQuantityBucket[], nextArtboard: ArtboardConfig, fallbackAssetId: string | null) => {
      const layout = generateAutoLayout(nextBuckets, nextArtboard, fallbackAssetId);
      setOverflowCount(layout.overflowCount);
      setItems(layout.items);
      setSelectedIds([]);
    },
    []
  );

  const recordHistory = useCallback(
    async (entry: Omit<ProcessingHistoryEntry, 'id' | 'date'>) => {
      const full: ProcessingHistoryEntry = {
        ...entry,
        id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        date: Date.now(),
      };
      await saveHistoryEntry(full);
      setHistory((prev) => [full, ...prev]);
      if (preferences.firebaseSyncEnabled) {
        syncHistoryEntryToFirestore(full);
      }
    },
    [preferences.firebaseSyncEnabled]
  );

  const handleUploadFiles = async (
    fileList: FileList | File[],
    opts?: { dropPointMm?: { xMm: number; yMm: number } }
  ) => {
    globalDragDepthRef.current = 0;
    setIsGlobalDragOver(false);
    setIsStageDragOver(false);

    const files = Array.from(fileList);
    if (files.length === 0) return;

    const loaded: StudioPhotoAsset[] = [];
    for (const f of files) {
      const check = validateImageFile(f);
      if (!check.valid) {
        notify(check.reason, 'error');
        continue;
      }
      try {
        const asset = await createStudioAssetFromFile(f, {
          widthMm: targetCropSize.widthMm,
          heightMm: targetCropSize.heightMm,
        });
        loaded.push({
          ...asset,
          backgroundColor: asset.hasExistingTransparency
            ? 'transparent'
            : preferences.defaultBackgroundColor || '#FFFFFF',
        });
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : `Failed to load ${f.name}`, 'error');
      }
    }

    if (loaded.length === 0) return;

    setAssets((prev) => [...prev, ...loaded]);

    const primary = loaded[0];
    setActiveAssetId(primary.id);
    setCompareOriginal(false);

    if (items.length === 0 && loaded.length === 1 && !opts?.dropPointMm) {
      // Single initial upload onto empty sheet: honor user's configured bucket quantity
      const nextBuckets = buckets.map((b) => ({ ...b, photoAssetId: primary.id }));
      setBuckets(nextBuckets);
      runAutoLayout(nextBuckets, artboard, primary.id);
    } else {
      // Multiple simultaneous uploads OR adding new portraits onto an existing artboard:
      // Append every uploaded portrait as a separate, independent ArtboardItem without overwriting existing objects.
      const entries = loaded.map((asset) => ({
        photoAssetId: asset.id,
        label: `${targetCropSize.widthMm}×${targetCropSize.heightMm}mm`,
        widthMm: targetCropSize.widthMm,
        heightMm: targetCropSize.heightMm,
      }));
      const appended = appendItemsToArtboard(items, entries, artboard, opts?.dropPointMm);
      commitItems(appended.items);
      setSelectedIds(appended.added.map((it) => it.id));
      if (buckets.length > 0 && !buckets[0].photoAssetId) {
        setBuckets((prev) => prev.map((b, idx) => (idx === 0 ? { ...b, photoAssetId: primary.id } : b)));
      }
    }

    const transparentCount = loaded.filter((a) => a.hasExistingTransparency).length;
    if (transparentCount > 0 && transparentCount === loaded.length) {
      notify(`Loaded ${transparentCount} transparent PNG(s) locally.`, 'success');
    } else {
      notify(
        lang === 'bn'
          ? `${loaded.length}টি ছবি আর্টবোর্ডে যুক্ত হয়েছে।`
          : `Added ${loaded.length} independent photo(s) to the artboard.`,
        'success'
      );
    }
  };

  const handleUploadFilesRef = useRef(handleUploadFiles);
  handleUploadFilesRef.current = handleUploadFiles;

  // Global drag-and-drop & clipboard paste anywhere on the interface
  useEffect(() => {
    const hasFiles = (dt: DataTransfer | null): boolean => {
      if (!dt) return false;
      if (dt.files && dt.files.length > 0) return true;
      return Array.from(dt.types || []).includes('Files');
    };

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      globalDragDepthRef.current += 1;
      setIsGlobalDragOver(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setIsGlobalDragOver(true);
    };

    const onDragLeave = (e: DragEvent) => {
      if (globalDragDepthRef.current <= 0) return;
      e.preventDefault();
      globalDragDepthRef.current = Math.max(0, globalDragDepthRef.current - 1);
      if (globalDragDepthRef.current === 0) {
        setIsGlobalDragOver(false);
        setIsStageDragOver(false);
      }
    };

    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      globalDragDepthRef.current = 0;
      setIsGlobalDragOver(false);
      setIsStageDragOver(false);

      const extracted: File[] = [];
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        extracted.push(...Array.from(e.dataTransfer.files));
      } else if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
        for (const item of Array.from(e.dataTransfer.items)) {
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) extracted.push(f);
          }
        }
      }

      if (extracted.length > 0) {
        void handleUploadFilesRef.current(extracted);
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      const files: File[] = [];
      if (e.clipboardData?.files && e.clipboardData.files.length > 0) {
        files.push(...Array.from(e.clipboardData.files));
      } else if (e.clipboardData?.items) {
        for (const item of Array.from(e.clipboardData.items)) {
          if (item.kind === 'file' && item.type.startsWith('image/')) {
            const f = item.getAsFile();
            if (f) files.push(f);
          }
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void handleUploadFilesRef.current(files);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  }, []);

  const handleLoadSamplePortrait = async () => {
    try {
      const sample = await createStudioAssetFromUrl(SAMPLE_PORTRAIT_URL, 'studio_sample_portrait.jpg');
      const configuredSample: StudioPhotoAsset = {
        ...sample,
        backgroundColor: preferences.defaultBackgroundColor || '#FFFFFF',
      };
      setAssets((prev) => [...prev, configuredSample]);
      setActiveAssetId(configuredSample.id);
      setCompareOriginal(false);
      if (items.length === 0) {
        const nextBuckets = buckets.map((b) => ({ ...b, photoAssetId: configuredSample.id }));
        setBuckets(nextBuckets);
        runAutoLayout(nextBuckets, artboard, configuredSample.id);
      } else {
        const appended = appendItemsToArtboard(
          items,
          [
            {
              photoAssetId: configuredSample.id,
              label: `${targetCropSize.widthMm}×${targetCropSize.heightMm}mm`,
              widthMm: targetCropSize.widthMm,
              heightMm: targetCropSize.heightMm,
            },
          ],
          artboard
        );
        commitItems(appended.items);
        setSelectedIds(appended.added.map((it) => it.id));
      }
      notify('Loaded sample studio portrait locally.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to load sample portrait.', 'error');
    }
  };

  const updateActiveAsset = (updater: (a: StudioPhotoAsset) => StudioPhotoAsset) => {
    if (!activeAsset) return;
    setAssets((prev) => prev.map((a) => (a.id === activeAsset.id ? updater(a) : a)));
  };

  const handleSelectAsset = (id: string) => {
    setActiveAssetId(id);
    setCompareOriginal(false);
    const matching = items.filter((it) => it.photoAssetId === id);
    if (matching.length > 0) {
      setSelectedIds(matching.map((m) => m.id));
    }
  };

  const handleAddAssetToArtboard = (id: string) => {
    const targetAsset = assets.find((a) => a.id === id);
    if (!targetAsset) return;
    setActiveAssetId(id);
    const appended = appendItemsToArtboard(
      items,
      [
        {
          photoAssetId: id,
          label: `${targetCropSize.widthMm}×${targetCropSize.heightMm}mm`,
          widthMm: targetCropSize.widthMm,
          heightMm: targetCropSize.heightMm,
        },
      ],
      artboard
    );
    commitItems(appended.items);
    setSelectedIds(appended.added.map((it) => it.id));
  };

  const handleRemoveAsset = (id: string) => {
    const remaining = assets.filter((a) => a.id !== id);
    const fallbackId = remaining[0]?.id || null;
    setAssets(remaining);
    if (activeAssetId === id) {
      setActiveAssetId(fallbackId);
    }
    const nextBuckets = buckets.map((b) =>
      b.photoAssetId === id ? { ...b, photoAssetId: fallbackId } : b
    );
    setBuckets(nextBuckets);
    const remainingItems = items.filter((it) => it.photoAssetId !== id);
    setItems(remainingItems);
    setSelectedIds((prev) =>
      prev.filter((selId) => remainingItems.some((ri) => ri.id === selId))
    );
    if (remainingItems.length === 0) {
      setOverflowCount(0);
    }
  };

  const handleUpdateArtboard = (patch: Partial<ArtboardConfig>, promptRearrange = false) => {
    const orientationChanged = patch.orientation && patch.orientation !== artboard.orientation;
    const next = { ...artboard, ...patch };
    setArtboard(next);
    if (orientationChanged && promptRearrange && items.length > 0) {
      setShowOrientationPrompt(true);
    } else if (next.layoutMode !== 'manual' && items.length > 0 && !orientationChanged) {
      runAutoLayout(buckets, next, activeAsset?.id || null);
    }
  };

  const handleSelectBucketSize = (
    bucketId: string,
    presetId: string,
    widthMm: number,
    heightMm: number,
    label: string
  ) => {
    setTargetCropSize({ presetId, widthMm, heightMm, label });
    const targetAssetId = activeAsset?.id || assets[0]?.id || null;
    const nextBuckets = buckets.map((b) =>
      b.id === bucketId
        ? {
            ...b,
            presetId,
            label,
            widthMm: Number(widthMm.toFixed(1)),
            heightMm: Number(heightMm.toFixed(1)),
            photoAssetId: b.photoAssetId || targetAssetId,
          }
        : b
    );
    setBuckets(nextBuckets);
    if (targetAssetId) {
      runAutoLayout(nextBuckets, artboard, targetAssetId);
    }
  };

  const handleUpdateBucketQuantity = (bucketId: string, quantity: number) => {
    const targetAssetId = activeAsset?.id || assets[0]?.id || null;
    const nextBuckets = buckets.map((b) =>
      b.id === bucketId || b.presetId === bucketId
        ? { ...b, quantity, photoAssetId: b.photoAssetId || targetAssetId }
        : b
    );
    setBuckets(nextBuckets);
    if (targetAssetId) {
      runAutoLayout(nextBuckets, artboard, targetAssetId);
    }
  };

  const handleAddNewSizeBucket = () => {
    const targetAssetId = activeAsset?.id || assets[0]?.id || null;
    const hasPassport = buckets.some((b) => b.presetId === 'bd_passport_35x45');
    const newPreset = hasPassport
      ? { presetId: 'stamp_22x27', label: 'Stamp (22×27mm)', widthMm: 22, heightMm: 27 }
      : { presetId: 'bd_passport_35x45', label: 'Passport (35×45mm)', widthMm: 35, heightMm: 45 };

    const id = `bucket_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const nextBuckets: SizeQuantityBucket[] = [
      ...buckets,
      {
        id,
        presetId: newPreset.presetId,
        label: newPreset.label,
        widthMm: newPreset.widthMm,
        heightMm: newPreset.heightMm,
        quantity: 4,
        photoAssetId: targetAssetId,
      },
    ];

    setBuckets(nextBuckets);
    setActiveBucketId(id);
    setTargetCropSize({
      presetId: newPreset.presetId,
      widthMm: newPreset.widthMm,
      heightMm: newPreset.heightMm,
      label: newPreset.label,
    });
    if (targetAssetId) {
      runAutoLayout(nextBuckets, artboard, targetAssetId);
    }
  };

  const handleRemoveBucket = (bucketId: string) => {
    if (buckets.length <= 1) return;
    const nextBuckets = buckets.filter((b) => b.id !== bucketId);
    setBuckets(nextBuckets);
    if (activeBucketId === bucketId && nextBuckets[0]) {
      setActiveBucketId(nextBuckets[0].id);
      setTargetCropSize({
        presetId: nextBuckets[0].presetId,
        widthMm: nextBuckets[0].widthMm,
        heightMm: nextBuckets[0].heightMm,
        label: nextBuckets[0].label,
      });
    }
    const targetAssetId = activeAsset?.id || assets[0]?.id || null;
    if (targetAssetId) {
      runAutoLayout(nextBuckets, artboard, targetAssetId);
    }
  };

  const handleRemoveBackgroundApi = async () => {
    if (!activeAsset) return;
    updateActiveAsset((a) => ({ ...a, processingStatus: 'removing_bg', processingError: undefined }));
    const res = await removeBackgroundWithFailover(
      activeAsset,
      accounts,
      preferences.allowPaidOperations
    );
    updateAccounts(res.updatedAccounts);

    if (!res.success || !res.data) {
      updateActiveAsset((a) => ({
        ...a,
        processingStatus: 'error',
        processingError: res.finalError,
      }));
      const msg =
        res.finalError === 'NO_ELIGIBLE_PROVIDER'
          ? 'No eligible Background Removal API key configured. Open Settings -> Background Removal API to add Photoroom, remove.bg, Clipdrop, or a custom provider.'
          : res.finalError || 'Background removal failed.';
      notify(msg, 'error');
      recordHistory({
        imageName: activeAsset.fileName,
        backgroundUsed: activeAsset.backgroundColor,
        photoSize: 'Cutout',
        quantity: 1,
        exportType: 'BG_REMOVE',
        status: 'failed',
        notes: msg,
      });
      return;
    }

    updateActiveAsset((a) => ({
      ...a,
      cutoutDataUrl: res.data!,
      activeSourceType: 'cutout',
      processingStatus: 'ready',
    }));
    notify(`Background removed via ${res.usedAccount?.accountLabel || 'API'}.`, 'success');
    recordHistory({
      imageName: activeAsset.fileName,
      backgroundUsed: activeAsset.backgroundColor,
      photoSize: 'Cutout PNG',
      quantity: 1,
      exportType: 'BG_REMOVE',
      status: 'completed',
      providerUsed: res.usedAccount?.accountLabel,
    });
  };

  const handleQuickDownloadSingle = async (
    asset: StudioPhotoAsset,
    fmt: 'jpeg' | 'png' = asset.backgroundColor === 'transparent' ? 'png' : 'jpeg'
  ) => {
    try {
      const res = await exportSingleCroppedPhoto(
        asset,
        targetCropSize.widthMm,
        targetCropSize.heightMm,
        {
          dpi: preferences.defaultDpi,
          jpegQuality: preferences.defaultJpegQuality,
          includeCutMarks: false,
          presetId: targetCropSize.presetId,
        },
        fmt
      );
      notify(
        `Downloaded single photo: ${res.fileName} (${res.widthPx}×${res.heightPx} px @ ${res.effectiveDpi} DPI)`,
        'success'
      );
      recordHistory({
        imageName: asset.fileName,
        backgroundUsed: asset.backgroundColor,
        photoSize: `${targetCropSize.widthMm}×${targetCropSize.heightMm}mm`,
        quantity: 1,
        exportType: 'SINGLE_IMAGE',
        status: 'completed',
        notes: res.fileName,
      });
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Single photo download failed.', 'error');
    }
  };

  const { widthMm: paperW, heightMm: paperH } = getOrientedPaperDimensions(
    artboard.widthMm,
    artboard.heightMm,
    artboard.orientation
  );

  // Continuously sync @page physical dimensions for Chrome native print
  useEffect(() => {
    let styleEl = document.getElementById('studio-dynamic-page-css') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'studio-dynamic-page-css';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@media print { @page { size: ${paperW}mm ${paperH}mm; margin: 0; } }`;
  }, [paperW, paperH]);

  const buildPrintHtmlBlob = useCallback(
    (sheetImgSrc: string, wMm: number, hMm: number, bgColor: string): string => {
      const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Photo Studio Print (${wMm}x${hMm}mm)</title>
  <style>
    @page { size: ${wMm}mm ${hMm}mm; margin: 0; }
    html, body { margin: 0; padding: 0; background: #f1f5f9; font-family: system-ui, -apple-system, sans-serif; }
    .print-bar { position: fixed; top: 12px; right: 12px; z-index: 10; display: flex; gap: 8px; background: rgba(255,255,255,0.95); padding: 8px 12px; border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.12); }
    .print-bar button { border: 0; background: #0284c7; color: #fff; font-weight: 600; font-size: 13px; padding: 8px 14px; border-radius: 8px; cursor: pointer; }
    .sheet { width: ${wMm}mm; height: ${hMm}mm; margin: 16px auto; background: ${bgColor}; box-shadow: 0 10px 30px rgba(0,0,0,0.12); overflow: hidden; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: contain; }
    @media print {
      html, body { background: #ffffff !important; }
      .print-bar { display: none !important; }
      .sheet { margin: 0 !important; box-shadow: none !important; width: ${wMm}mm !important; height: ${hMm}mm !important; }
    }
  </style>
</head>
<body>
  <div class="print-bar"><button type="button" onclick="window.print()">Print / প্রিন্ট</button></div>
  <div class="sheet"><img src="${sheetImgSrc}" alt="Studio Print Sheet" /></div>
  <script>
    window.addEventListener('load', function () {
      var img = document.querySelector('img');
      function go() { setTimeout(function () { window.print(); }, 120); }
      if (img && img.decode) { img.decode().then(go).catch(go); } else { go(); }
    });
  </script>
</body>
</html>`;
      return URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    },
    []
  );

  // Pre-render the physical composite print sheet in background so Print click can invoke window.print() synchronously
  useEffect(() => {
    let cancelled = false;
    if (items.length === 0) {
      setPrintSheetDataUrl(null);
      setPrintPageBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const canvas = await renderArtboardCompositeCanvas(artboard, items, assetsMap, {
          dpi: Math.min(300, preferences.defaultDpi),
          jpegQuality: Math.max(0.92, preferences.defaultJpegQuality),
          includeCutMarks: preferences.defaultIncludeCutMarks,
        });
        if (cancelled) return;
        const url = canvas.toDataURL('image/jpeg', 0.96);
        setPrintSheetDataUrl(url);
        const blobUrl = buildPrintHtmlBlob(url, paperW, paperH, artboard.paperColor || '#FFFFFF');
        if (cancelled) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        setPrintPageBlobUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return blobUrl;
        });
      } catch {
        // Fallback DOM items inside #print-only-sheet still print cleanly
      }
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    artboard,
    items,
    assetsMap,
    paperW,
    paperH,
    preferences.defaultDpi,
    preferences.defaultJpegQuality,
    preferences.defaultIncludeCutMarks,
    buildPrintHtmlBlob,
  ]);

  const buildDomPrintHtmlBlob = useCallback(
    (targetItems: ArtboardItem[], wMm: number, hMm: number, bgColor: string): string => {
      const itemNodes = [...targetItems]
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((it) => {
          const asset = assetsMap.get(it.photoAssetId);
          if (!asset) return '';
          const src = getActiveSourceDataUrl(asset, compareOriginal);
          const bg = asset.backgroundColor === 'transparent' ? 'transparent' : asset.backgroundColor;
          return `<div style="position:absolute;left:${it.xMm}mm;top:${it.yMm}mm;width:${it.widthMm}mm;height:${it.heightMm}mm;transform:rotate(${it.rotationDeg}deg);background:${bg};overflow:hidden;"><img src="${src}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;"/></div>`;
        })
        .join('');
      const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Photo Studio Print (${wMm}x${hMm}mm)</title>
  <style>
    @page { size: ${wMm}mm ${hMm}mm; margin: 0; }
    html, body { margin: 0; padding: 0; background: #f1f5f9; font-family: system-ui, -apple-system, sans-serif; }
    .print-bar { position: fixed; top: 12px; right: 12px; z-index: 10; display: flex; gap: 8px; background: rgba(255,255,255,0.95); padding: 8px 12px; border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.12); }
    .print-bar button { border: 0; background: #0284c7; color: #fff; font-weight: 600; font-size: 13px; padding: 8px 14px; border-radius: 8px; cursor: pointer; }
    .sheet { position: relative; width: ${wMm}mm; height: ${hMm}mm; margin: 16px auto; background: ${bgColor}; box-shadow: 0 10px 30px rgba(0,0,0,0.12); overflow: hidden; }
    @media print {
      html, body { background: #ffffff !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      .print-bar { display: none !important; }
      .sheet { margin: 0 !important; box-shadow: none !important; width: ${wMm}mm !important; height: ${hMm}mm !important; }
    }
  </style>
</head>
<body>
  <div class="print-bar"><button type="button" onclick="window.print()">Print / প্রিন্ট</button></div>
  <div class="sheet">${itemNodes}</div>
  <script>
    window.addEventListener('load', function () {
      setTimeout(function () { window.print(); }, 120);
    });
  </script>
</body>
</html>`;
      return URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    },
    [assetsMap, compareOriginal]
  );

  const handleNativePrint = useCallback(
    (_dpi: number, _includeCutMarks: boolean, selectedOnly?: boolean) => {
      if (items.length === 0) return;

      const useSubset = Boolean(selectedOnly && selectedIds.length > 0 && selectedIds.length < items.length);
      const targetItems = useSubset ? items.filter((it) => selectedIds.includes(it.id)) : items;

      if (useSubset) {
        flushSync(() => {
          setPrintSubsetIds(selectedIds);
        });
      }

      let styleEl = document.getElementById('studio-dynamic-page-css') as HTMLStyleElement | null;
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'studio-dynamic-page-css';
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = `@media print { @page { size: ${paperW}mm ${paperH}mm; margin: 0; } }`;

      let beforePrintFired = false;
      const onBeforePrint = () => {
        beforePrintFired = true;
      };
      window.addEventListener('beforeprint', onBeforePrint, { once: true });
      window.print();
      window.removeEventListener('beforeprint', onBeforePrint);

      recordHistory({
        imageName: activeAsset?.fileName || 'Studio Sheet',
        backgroundUsed: activeAsset?.backgroundColor || '#FFFFFF',
        photoSize: `${paperW}×${paperH}mm`,
        quantity: targetItems.length,
        exportType: 'PRINT',
        status: 'completed',
      });

      if (useSubset) {
        window.setTimeout(() => setPrintSubsetIds(null), 250);
      }

      if (!beforePrintFired) {
        // If embedded preview iframe blocked window.print(), redirect via anchor link to standalone Chrome Print page
        const fallbackUrl =
          (!useSubset && printPageBlobUrl) ||
          buildDomPrintHtmlBlob(targetItems, paperW, paperH, artboard.paperColor || '#FFFFFF');
        if (printPageBlobUrl !== fallbackUrl) {
          setPrintPageBlobUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return fallbackUrl;
          });
        }
        if (printFallbackLinkRef.current) {
          printFallbackLinkRef.current.href = fallbackUrl;
          printFallbackLinkRef.current.click();
        }
        setPrintFallbackOpen(true);
      }
    },
    [
      items,
      selectedIds,
      paperW,
      paperH,
      artboard.paperColor,
      activeAsset,
      recordHistory,
      printPageBlobUrl,
      buildDomPrintHtmlBlob,
    ]
  );

  const handleQuickPrint = useCallback(() => {
    if (items.length === 0) return;
    handleNativePrint(preferences.defaultDpi, preferences.defaultIncludeCutMarks);
  }, [items.length, handleNativePrint, preferences.defaultDpi, preferences.defaultIncludeCutMarks]);

  const handleApplyDefaultsToCurrentSheet = useCallback(() => {
    const nextBoard = buildArtboardFromPrefs(preferences);
    const preset = PHOTO_SIZE_PRESETS.find((p) => p.id === preferences.defaultPresetId) || PHOTO_SIZE_PRESETS[0];
    const nextBuckets = buckets.map((b, idx) =>
      idx === 0
        ? {
            ...b,
            presetId: preset.id,
            label: `${preset.widthMm}×${preset.heightMm}mm`,
            widthMm: preset.widthMm,
            heightMm: preset.heightMm,
          }
        : b
    );
    setArtboard(nextBoard);
    setBuckets(nextBuckets);
    setTargetCropSize({
      presetId: preset.id,
      widthMm: preset.widthMm,
      heightMm: preset.heightMm,
      label: `${preset.widthMm}×${preset.heightMm}mm`,
    });
    if (activeAsset) {
      runAutoLayout(nextBuckets, nextBoard, activeAsset.id);
    }
  }, [preferences, buckets, activeAsset, runAutoLayout]);

  if (viewMode === 'settings') {
    return (
      <FullScreenSettings
        preferences={preferences}
        accounts={accounts}
        libraryCount={libraryPhotos.length}
        projectsCount={projects.length}
        onUpdatePreferences={updatePreferences}
        onApplyDefaultsToCurrentSheet={handleApplyDefaultsToCurrentSheet}
        onResetFactoryDefaults={() => {
          updatePreferences(DEFAULT_PREFERENCES);
        }}
        onUpdateAccounts={updateAccounts}
        onExportFullBackup={() =>
          exportBackupJson({ preferences, libraryPhotos, projects })
        }
        onImportFullBackup={async (file) => {
          try {
            const text = await file.text();
            const parsed = JSON.parse(text) as {
              preferences?: StudioPreferences;
              libraryPhotos?: SavedLibraryPhoto[];
              projects?: StudioProjectRecord[];
            };
            if (parsed.preferences) updatePreferences(parsed.preferences);
            if (Array.isArray(parsed.libraryPhotos)) {
              for (const p of parsed.libraryPhotos) await saveLibraryPhoto(p);
              setLibraryPhotos(await getAllLibraryPhotos());
            }
            if (Array.isArray(parsed.projects)) {
              for (const pr of parsed.projects) await saveProjectRecord(pr);
              setProjects(await getAllProjects());
            }
            notify('Backup restored successfully.', 'success');
          } catch {
            notify('Invalid backup JSON file.', 'error');
          }
        }}
        onClearLocalCache={async () => {
          await clearAllLocalImageStores();
          setLibraryPhotos([]);
          setProjects([]);
          setHistory([]);
          notify('Cleared local IndexedDB stores.', 'info');
        }}
        onBackToStudio={() => setViewMode('studio')}
      />
    );
  }

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[radial-gradient(circle_at_top_left,_rgba(56,189,248,0.12),_transparent_45%),radial-gradient(circle_at_bottom_right,_rgba(16,185,129,0.08),_transparent_45%)]">
      <TopBar
        language={lang}
        theme={preferences.theme}
        isControlPanelOpen={isControlPanelOpen}
        hasPlacedItems={items.length > 0}
        onToggleControlPanel={() => setIsControlPanelOpen((v) => !v)}
        onChangeLanguage={(l) => updatePreferences({ language: l })}
        onChangeTheme={(th) => updatePreferences({ theme: th })}
        onOpenSettings={() => setViewMode('settings')}
        onQuickPrint={handleQuickPrint}
        onOpenExport={() => setShowExportModal(true)}
      />

      {/* Streamlined Studio Workspace: Left Control Panel + Tool Strip + Artboard + Right Live Output Preview */}
      <main className="no-print flex-1 min-h-0 p-2.5 lg:p-3.5 flex flex-col lg:flex-row gap-3 max-w-[1920px] w-full mx-auto lg:overflow-hidden">
        {isControlPanelOpen && (
          <LeftControlPanel
            language={lang}
            assets={assets}
            activeAsset={activeAsset}
            unit={preferences.unit}
            onChangeUnit={(u) => updatePreferences({ unit: u })}
            artboard={artboard}
            onUpdateArtboard={handleUpdateArtboard}
            buckets={buckets}
            activeBucketId={activeBucketId}
            onSelectActiveBucket={(bId) => {
              setActiveBucketId(bId);
              const found = buckets.find((b) => b.id === bId);
              if (found) {
                setTargetCropSize({
                  presetId: found.presetId,
                  widthMm: found.widthMm,
                  heightMm: found.heightMm,
                  label: found.label,
                });
              }
            }}
            onSelectBucketSize={handleSelectBucketSize}
            onUpdateBucketQuantity={handleUpdateBucketQuantity}
            onAddNewSizeBucket={handleAddNewSizeBucket}
            onRemoveBucket={handleRemoveBucket}
            targetCropSize={targetCropSize}
            placedCount={items.length}
            overflowCount={overflowCount}
            exportDpi={preferences.defaultDpi}
            compareOriginal={compareOriginal}
            onToggleCompareOriginal={() => setCompareOriginal((v) => !v)}
            onSelectAsset={handleSelectAsset}
            onAddAssetToArtboard={handleAddAssetToArtboard}
            onRemoveAsset={handleRemoveAsset}
            onUploadFiles={handleUploadFiles}
            onLoadSamplePortrait={handleLoadSamplePortrait}
            onRemoveBackgroundApi={handleRemoveBackgroundApi}
            onChangeBackgroundColor={(hex) =>
              updateActiveAsset((a) => ({ ...a, backgroundColor: hex }))
            }
            onUpdateFitMode={(mode: PhotoFitMode) => {
              if (selectedSingleItem) {
                commitItems(
                  items.map((it) =>
                    it.id === selectedSingleItem.id ? { ...it, fitMode: mode } : it
                  )
                );
              } else {
                updateActiveAsset((a) => ({ ...a, fitMode: mode }));
              }
            }}
            onActivateCropTool={() => setActiveTool('crop')}
            onQuickDownloadSingle={handleQuickDownloadSingle}
            onQuickPrint={handleQuickPrint}
            onOpenExport={() => setShowExportModal(true)}
          />
        )}

        <PhotoshopToolbar
          language={lang}
          activeTool={activeTool}
          hasActiveAsset={Boolean(activeAsset)}
          isRemovingBg={activeAsset?.processingStatus === 'removing_bg'}
          onSelectTool={setActiveTool}
          onQuickRemoveBg={handleRemoveBackgroundApi}
          onFitScreen={() => setFitTrigger((c) => c + 1)}
        />

        <ArtboardCanvas
          language={lang}
          unit={preferences.unit}
          artboard={artboard}
          items={items}
          assetsMap={assetsMap}
          activeAsset={activeAsset}
          activeTool={activeTool}
          targetCropSize={targetCropSize}
          selectedIds={selectedIds}
          compareOriginal={compareOriginal}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          fitTrigger={fitTrigger}
          showOrientationPrompt={showOrientationPrompt}
          onSelectTool={setActiveTool}
          onApplyCrop={(nextCrop: CropRect) => {
            if (selectedIds.length === 1) {
              const targetId = selectedIds[0];
              commitItems(
                items.map((it) =>
                  it.id === targetId ? { ...it, fitMode: 'crop', cropRect: nextCrop } : it
                )
              );
              const assetItems = items.filter((it) => it.photoAssetId === activeAsset?.id);
              if (assetItems.length <= 1) {
                updateActiveAsset((a) => ({ ...a, fitMode: 'crop', cropRect: nextCrop }));
              }
            } else {
              updateActiveAsset((a) => ({ ...a, fitMode: 'crop', cropRect: nextCrop }));
              if (selectedIds.length > 1) {
                commitItems(
                  items.map((it) =>
                    selectedIds.includes(it.id)
                      ? { ...it, fitMode: 'crop', cropRect: nextCrop }
                      : it
                  )
                );
              }
            }
            setActiveTool('select');
            notify('Applied aspect-locked crop frame.', 'success');
          }}
          onSampledColor={(hex) => {
            updateActiveAsset((a) => ({ ...a, backgroundColor: hex }));
          }}
          onDismissOrientationPrompt={(rearrange) => {
            setShowOrientationPrompt(false);
            if (rearrange) runAutoLayout(buckets, artboard, activeAsset?.id || null);
          }}
          onSelectIds={handleSelectIds}
          onUpdateItemsLive={setItems}
          onCommitItems={commitItems}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onDuplicateSelected={() => {
            const dupes = items
              .filter((i) => selectedIds.includes(i.id))
              .map((i, idx) => ({
                ...i,
                id: `dupe_${Date.now()}_${idx}`,
                xMm: Number((i.xMm + 4).toFixed(2)),
                yMm: Number((i.yMm + 4).toFixed(2)),
                zIndex: items.length + idx + 1,
              }));
            if (dupes.length > 0) {
              commitItems([...items, ...dupes]);
              setSelectedIds(dupes.map((d) => d.id));
            }
          }}
          onDeleteSelected={() => {
            commitItems(items.filter((i) => !selectedIds.includes(i.id)));
            setSelectedIds([]);
          }}
          onChangeLayerOrder={(direction) => {
            commitItems(reorderItemLayer(items, selectedIds, direction));
          }}
          onSelectAll={() => setSelectedIds(items.map((i) => i.id))}
          onResetLayout={() => runAutoLayout(buckets, artboard, activeAsset?.id || null)}
          onToggleCompareOriginal={() => setCompareOriginal((v) => !v)}
          onToggleArtboardFlag={(flag) =>
            setArtboard((prev) => ({ ...prev, [flag]: !prev[flag] }))
          }
          onUploadFiles={handleUploadFiles}
          onLoadSamplePortrait={handleLoadSamplePortrait}
          onStageDragChange={setIsStageDragOver}
          onNotify={notify}
        />

        <LivePreviewPanel
          language={lang}
          unit={preferences.unit}
          activeAsset={activeAsset}
          selectedItem={selectedSingleItem}
          targetCropSize={targetCropSize}
          exportDpi={preferences.defaultDpi}
          compareOriginal={compareOriginal}
          onToggleCompareOriginal={() => setCompareOriginal((v) => !v)}
          onQuickDownloadSingle={handleQuickDownloadSingle}
        />
      </main>

      {showExportModal && (
        <ExportModal
          language={lang}
          artboard={artboard}
          items={items}
          assetsMap={assetsMap}
          activeAsset={activeAsset}
          targetCropSize={targetCropSize}
          defaultDpi={preferences.defaultDpi}
          defaultJpegQuality={preferences.defaultJpegQuality}
          defaultIncludeCutMarks={preferences.defaultIncludeCutMarks}
          selectedIds={selectedIds}
          onRecordExport={(exportType, status, notes) => {
            recordHistory({
              imageName: activeAsset?.fileName || 'Studio Sheet',
              backgroundUsed: activeAsset?.backgroundColor || '#FFFFFF',
              photoSize:
                exportType === 'SINGLE_IMAGE'
                  ? `${targetCropSize.widthMm}×${targetCropSize.heightMm}mm`
                  : `${paperW}×${paperH}mm`,
              quantity: exportType === 'SINGLE_IMAGE' ? 1 : items.length,
              exportType,
              status,
              notes,
            });
          }}
          onPrintNative={handleNativePrint}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {/* Hidden anchor for opening standalone Chrome Print tab when iframe restricts window.print() */}
      <a
        ref={printFallbackLinkRef}
        href={printPageBlobUrl || '#'}
        target="_blank"
        rel="noopener noreferrer"
        className="hidden"
        aria-hidden="true"
      />

      {/* Fallback Banner ONLY if parent iframe blocked synchronous window.print() */}
      {printFallbackOpen && (
        <div
          role="dialog"
          aria-label="Chrome Print Redirect"
          data-testid="print-fallback-dialog"
          className="no-print fixed bottom-5 left-1/2 -translate-x-1/2 z-50 w-[92vw] max-w-md glass-panel-solid rounded-2xl shadow-2xl border border-sky-500/35 p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Printer className="w-4 h-4 text-sky-600 shrink-0" />
              <span>{t(lang, 'printNowBtn')}</span>
            </div>
            <button
              type="button"
              aria-label="Close print notice"
              onClick={() => setPrintFallbackOpen(false)}
              className="p-1 rounded-lg hover:bg-slate-900/10 dark:hover:bg-white/10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {t(lang, 'printRedirectNotice')}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {printPageBlobUrl && (
              <a
                href={printPageBlobUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setPrintFallbackOpen(false)}
                data-testid="open-chrome-print-page-link"
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t(lang, 'openChromePrintPage')}</span>
              </a>
            )}
            <button
              type="button"
              onClick={async () => {
                setPrintFallbackOpen(false);
                await generatePrintReadyPdf(artboard, items, assetsMap, {
                  dpi: preferences.defaultDpi,
                  jpegQuality: preferences.defaultJpegQuality,
                  includeCutMarks: preferences.defaultIncludeCutMarks,
                });
              }}
              className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-900/10 dark:bg-white/10 hover:bg-slate-900/15 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{t(lang, 'tabPdf')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Always-Ready Physical-Scale Native Print Sheet (strictly no UI or developer branding) */}
      {items.length > 0 && (
        <div
          id="print-only-sheet"
          data-testid="print-only-sheet"
          className="hidden print-only-sheet"
          style={{
            width: `${paperW}mm`,
            height: `${paperH}mm`,
            backgroundColor: artboard.paperColor || '#FFFFFF',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {printSheetDataUrl && !printSubsetIds ? (
            <img
              id="print-sheet-img"
              src={printSheetDataUrl}
              alt="Print Sheet"
              style={{ width: `${paperW}mm`, height: `${paperH}mm`, display: 'block' }}
            />
          ) : (
            [...items]
              .filter((it) => !printSubsetIds || printSubsetIds.includes(it.id))
              .sort((a, b) => a.zIndex - b.zIndex)
              .map((item) => {
                const asset = assetsMap.get(item.photoAssetId);
                if (!asset) return null;
                return (
                  <div
                    key={item.id}
                    style={{
                      position: 'absolute',
                      left: `${item.xMm}mm`,
                      top: `${item.yMm}mm`,
                      width: `${item.widthMm}mm`,
                      height: `${item.heightMm}mm`,
                      transform: `rotate(${item.rotationDeg}deg)`,
                      backgroundColor:
                        asset.backgroundColor === 'transparent'
                          ? 'transparent'
                          : asset.backgroundColor,
                      overflow: 'hidden',
                    }}
                  >
                    <img
                      src={getActiveSourceDataUrl(asset, compareOriginal)}
                      alt=""
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  </div>
                );
              })
          )}
        </div>
      )}

      {/* Non-intrusive Studio Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`no-print fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-md px-4 py-2.5 rounded-xl shadow-xl text-xs font-medium border glass-panel-solid ${
            toast.type === 'error'
              ? 'border-rose-500/40 text-rose-700 dark:text-rose-300'
              : toast.type === 'success'
              ? 'border-emerald-500/40 text-emerald-800 dark:text-emerald-300'
              : 'border-sky-500/40 text-slate-800 dark:text-slate-100'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Global Drag-and-Drop Overlay (active anywhere on screen outside artboard stage) */}
      {isGlobalDragOver && !isStageDragOver && (
        <div
          data-testid="global-drop-overlay"
          className="no-print fixed inset-0 z-50 pointer-events-none bg-sky-950/35 backdrop-blur-[2px] p-4 sm:p-8 flex items-center justify-center"
        >
          <div className="w-full h-full rounded-3xl border-2 border-dashed border-sky-400 bg-sky-500/10 flex flex-col items-center justify-center gap-3 text-center px-6">
            <div className="w-14 h-14 rounded-2xl bg-sky-600 text-white flex items-center justify-center shadow-xl">
              <Upload className="w-7 h-7" />
            </div>
            <div className="px-5 py-3 rounded-2xl glass-panel-solid shadow-2xl space-y-1 max-w-md">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {t(lang, 'globalDropTitle')}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {t(lang, 'globalDropSubtitle')}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
