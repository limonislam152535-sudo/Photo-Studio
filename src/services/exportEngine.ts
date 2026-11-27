import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import { getOrientedPaperDimensions, mmToPixels } from '../core/units';
import {
  ArtboardConfig,
  ArtboardItem,
  ExportOptions,
  SavedLibraryPhoto,
  StudioPhotoAsset,
  StudioProjectRecord,
} from '../types/studio';
import { renderProcessedPhotoCanvas } from './imageProcessor';
import { StudioPreferences } from './preferences';

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Renders an ArtboardItem into a rotated-ready JPEG or PNG canvas at exact DPI resolution.
 */
async function renderItemAtDpi(
  item: ArtboardItem,
  asset: StudioPhotoAsset,
  dpi: number,
  jpegQuality: number,
  options?: { format?: 'jpeg' | 'png'; opaqueBgFallback?: string }
): Promise<{ dataUrl: string; canvas: HTMLCanvasElement; widthPx: number; heightPx: number; mime: 'JPEG' | 'PNG' }> {
  const wPx = mmToPixels(item.widthMm, dpi);
  const hPx = mmToPixels(item.heightMm, dpi);
  const wantsPng =
    options?.format === 'png' ||
    (options?.format === undefined && asset.backgroundColor === 'transparent');

  const photoCanvas = await renderProcessedPhotoCanvas(asset, wPx, hPx, {
    maxPreviewDim: Math.max(wPx, hPx, 1600),
    cropRectOverride: item.cropRect,
    fitModeOverride: item.fitMode,
    forceOpaqueBackground:
      options?.format === 'jpeg' && asset.backgroundColor === 'transparent'
        ? options?.opaqueBgFallback || '#FFFFFF'
        : undefined,
  });

  if (wantsPng) {
    return {
      dataUrl: photoCanvas.toDataURL('image/png'),
      canvas: photoCanvas,
      widthPx: wPx,
      heightPx: hPx,
      mime: 'PNG',
    };
  }
  const dataUrl = photoCanvas.toDataURL('image/jpeg', jpegQuality);
  return { dataUrl, canvas: photoCanvas, widthPx: wPx, heightPx: hPx, mime: 'JPEG' };
}

/**
 * Generates a genuine print-ready PDF preserving physical paper size, photo dimensions, transparency, and placement.
 */
export async function generatePrintReadyPdf(
  artboard: ArtboardConfig,
  items: ArtboardItem[],
  assetsMap: Map<string, StudioPhotoAsset>,
  options: ExportOptions
): Promise<{ fileName: string; pageWidthMm: number; pageHeightMm: number; count: number }> {
  if (items.length === 0) {
    throw new Error('Artboard has no placed photographs to export.');
  }

  const { widthMm: paperW, heightMm: paperH } = getOrientedPaperDimensions(
    artboard.widthMm,
    artboard.heightMm,
    artboard.orientation
  );

  const pdf = new jsPDF({
    orientation: artboard.orientation,
    unit: 'mm',
    format: [paperW, paperH],
    compress: true,
  });

  const paperBg = artboard.paperColor || '#FFFFFF';
  // Fill paper background
  pdf.setFillColor(paperBg);
  pdf.rect(0, 0, paperW, paperH, 'F');

  // Cache rendered canvases per (assetId + widthMm + heightMm) for fast batch placement
  const cache = new Map<string, { canvas: HTMLCanvasElement; mime: 'JPEG' | 'PNG' }>();

  const sortedItems = [...items].sort((a, b) => a.zIndex - b.zIndex);
  for (const item of sortedItems) {
    const asset = assetsMap.get(item.photoAssetId);
    if (!asset) continue;

    const isTransparent = asset.backgroundColor === 'transparent';
    const itemCropKey = item.cropRect
      ? `${item.cropRect.x}_${item.cropRect.y}_${item.cropRect.width}_${item.cropRect.height}_${item.fitMode || ''}`
      : item.fitMode || '';
    const cacheKey = `${asset.id}_${item.widthMm}_${item.heightMm}_${isTransparent ? 'png' : 'jpg'}_${itemCropKey}`;
    let cached = cache.get(cacheKey);
    if (!cached) {
      const rendered = await renderItemAtDpi(item, asset, options.dpi, options.jpegQuality, {
        format: isTransparent ? 'png' : 'jpeg',
        opaqueBgFallback: paperBg,
      });
      cached = { canvas: rendered.canvas, mime: rendered.mime };
      cache.set(cacheKey, cached);
    }

    const baseCanvas = cached.canvas;
    const angle = ((item.rotationDeg % 360) + 360) % 360;
    if (Math.abs(angle) < 0.05) {
      const dataUrl = isTransparent
        ? baseCanvas.toDataURL('image/png')
        : baseCanvas.toDataURL('image/jpeg', options.jpegQuality);
      pdf.addImage(
        dataUrl,
        isTransparent ? 'PNG' : 'JPEG',
        item.xMm,
        item.yMm,
        item.widthMm,
        item.heightMm
      );
    } else {
      const rad = (angle * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      const boxWMm = item.widthMm * cos + item.heightMm * sin;
      const boxHMm = item.widthMm * sin + item.heightMm * cos;
      const boxWPx = mmToPixels(boxWMm, options.dpi);
      const boxHPx = mmToPixels(boxHMm, options.dpi);

      const rotCanvas = document.createElement('canvas');
      rotCanvas.width = boxWPx;
      rotCanvas.height = boxHPx;
      const rCtx = rotCanvas.getContext('2d');
      if (rCtx) {
        if (!isTransparent) {
          rCtx.fillStyle = paperBg;
          rCtx.fillRect(0, 0, boxWPx, boxHPx);
        } else {
          rCtx.clearRect(0, 0, boxWPx, boxHPx);
        }
        rCtx.translate(boxWPx / 2, boxHPx / 2);
        rCtx.rotate(rad);
        rCtx.drawImage(baseCanvas, -baseCanvas.width / 2, -baseCanvas.height / 2);
        const cx = item.xMm + item.widthMm / 2;
        const cy = item.yMm + item.heightMm / 2;
        pdf.addImage(
          isTransparent
            ? rotCanvas.toDataURL('image/png')
            : rotCanvas.toDataURL('image/jpeg', options.jpegQuality),
          isTransparent ? 'PNG' : 'JPEG',
          cx - boxWMm / 2,
          cy - boxHMm / 2,
          boxWMm,
          boxHMm
        );
      }
    }

    if (options.includeCutMarks) {
      pdf.setDrawColor(180, 180, 180);
      pdf.setLineWidth(0.15);
      pdf.rect(item.xMm, item.yMm, item.widthMm, item.heightMm);
    }
  }

  const fileName = `photo-studio-${artboard.paperId}-${options.dpi}dpi-${Date.now()}.pdf`;
  pdf.save(fileName);
  return { fileName, pageWidthMm: paperW, pageHeightMm: paperH, count: items.length };
}

/**
 * Exports every placed photograph on the artboard as separate high-res files inside a ZIP archive.
 * Supports both JPEG (composited onto background/paper) and transparent PNG.
 */
export async function exportIndividualJpegsZip(
  items: ArtboardItem[],
  assetsMap: Map<string, StudioPhotoAsset>,
  options: ExportOptions,
  paperColor = '#FFFFFF'
): Promise<{ fileName: string; count: number; format: 'jpeg' | 'png' }> {
  if (items.length === 0) {
    throw new Error('Artboard has no placed photographs to export.');
  }

  const fmt = options.individualFormat || 'jpeg';
  const ext = fmt === 'png' ? 'png' : 'jpg';
  const zip = new JSZip();
  const folder = zip.folder(fmt === 'png' ? 'photo-studio-pngs' : 'photo-studio-jpegs')!;

  let exportedCount = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const asset = assetsMap.get(item.photoAssetId);
    if (!asset) continue;
    const { dataUrl } = await renderItemAtDpi(item, asset, options.dpi, options.jpegQuality, {
      format: fmt,
      opaqueBgFallback: paperColor,
    });
    const base64 = dataUrl.split(',')[1];
    const safeName = asset.fileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const sizeTag = `${Math.round(item.widthMm)}x${Math.round(item.heightMm)}mm`;
    folder.file(`${String(i + 1).padStart(2, '0')}_${safeName}_${sizeTag}.${ext}`, base64, {
      base64: true,
    });
    exportedCount++;
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const fileName = `photo-studio-bulk-${fmt}-${options.dpi}dpi-${Date.now()}.zip`;
  triggerDownload(blob, fileName);
  return { fileName, count: exportedCount, format: fmt };
}

/**
 * Renders the full artboard sheet into one print-resolution JPEG file.
 */
export async function renderArtboardCompositeCanvas(
  artboard: ArtboardConfig,
  items: ArtboardItem[],
  assetsMap: Map<string, StudioPhotoAsset>,
  options: ExportOptions
): Promise<HTMLCanvasElement> {
  const { widthMm: paperW, heightMm: paperH } = getOrientedPaperDimensions(
    artboard.widthMm,
    artboard.heightMm,
    artboard.orientation
  );

  const sheetW = mmToPixels(paperW, options.dpi);
  const sheetH = mmToPixels(paperH, options.dpi);

  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = sheetW;
  sheetCanvas.height = sheetH;
  const ctx = sheetCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable.');

  ctx.fillStyle = artboard.paperColor || '#FFFFFF';
  ctx.fillRect(0, 0, sheetW, sheetH);

  const cache = new Map<string, HTMLCanvasElement>();

  const sortedItems = [...items].sort((a, b) => a.zIndex - b.zIndex);
  for (const item of sortedItems) {
    const asset = assetsMap.get(item.photoAssetId);
    if (!asset) continue;

    const wPx = mmToPixels(item.widthMm, options.dpi);
    const hPx = mmToPixels(item.heightMm, options.dpi);
    const itemCropKey = item.cropRect
      ? `${item.cropRect.x}_${item.cropRect.y}_${item.cropRect.width}_${item.cropRect.height}_${item.fitMode || ''}`
      : item.fitMode || '';
    const cacheKey = `${asset.id}_${wPx}_${hPx}_${itemCropKey}`;
    let itemCanvas = cache.get(cacheKey);
    if (!itemCanvas) {
      itemCanvas = await renderProcessedPhotoCanvas(asset, wPx, hPx, {
        maxPreviewDim: Math.max(wPx, hPx, 1600),
        cropRectOverride: item.cropRect,
        fitModeOverride: item.fitMode,
      });
      cache.set(cacheKey, itemCanvas);
    }

    const xPx = mmToPixels(item.xMm, options.dpi);
    const yPx = mmToPixels(item.yMm, options.dpi);

    ctx.save();
    ctx.translate(xPx + wPx / 2, yPx + hPx / 2);
    ctx.rotate((item.rotationDeg * Math.PI) / 180);
    ctx.drawImage(itemCanvas, -wPx / 2, -hPx / 2, wPx, hPx);
    if (options.includeCutMarks) {
      ctx.strokeStyle = 'rgba(150, 150, 150, 0.7)';
      ctx.lineWidth = Math.max(1, options.dpi / 150);
      ctx.strokeRect(-wPx / 2, -hPx / 2, wPx, hPx);
    }
    ctx.restore();
  }

  return sheetCanvas;
}

/**
 * Exports a SINGLE photo directly (not wrapped in ZIP or full paper artboard),
 * cropped and scaled to the exact requested physical ratio (e.g. Passport 35x45mm or Stamp 22x27mm).
 */
export async function exportSingleCroppedPhoto(
  asset: StudioPhotoAsset,
  widthMm: number,
  heightMm: number,
  options: ExportOptions,
  format: 'jpeg' | 'png' = 'jpeg'
): Promise<{ fileName: string; widthPx: number; heightPx: number; format: 'jpeg' | 'png' }> {
  const wPx = mmToPixels(widthMm, options.dpi);
  const hPx = mmToPixels(heightMm, options.dpi);

  const canvas = await renderProcessedPhotoCanvas(asset, wPx, hPx, {
    maxPreviewDim: Math.max(wPx, hPx, 2000),
    forceOpaqueBackground:
      format === 'jpeg' && asset.backgroundColor === 'transparent' ? '#FFFFFF' : undefined,
  });

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const ext = format === 'png' ? 'png' : 'jpg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error(`Failed to encode single ${format.toUpperCase()}.`))),
      mime,
      format === 'jpeg' ? options.jpegQuality : undefined
    );
  });

  const safeName = asset.fileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const sizeTag = `${Math.round(widthMm)}x${Math.round(heightMm)}mm`;
  const fileName = `${safeName}_${sizeTag}_${options.dpi}dpi.${ext}`;
  triggerDownload(blob, fileName);
  return { fileName, widthPx: wPx, heightPx: hPx, format };
}

export async function exportFullArtboardJpeg(
  artboard: ArtboardConfig,
  items: ArtboardItem[],
  assetsMap: Map<string, StudioPhotoAsset>,
  options: ExportOptions
): Promise<{ fileName: string }> {
  if (items.length === 0) {
    throw new Error('Artboard has no placed photographs to export.');
  }
  const sheetCanvas = await renderArtboardCompositeCanvas(artboard, items, assetsMap, options);
  const blob = await new Promise<Blob>((resolve, reject) => {
    sheetCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode JPEG.'))),
      'image/jpeg',
      options.jpegQuality
    );
  });
  const fileName = `photo-studio-sheet-${artboard.paperId}-${options.dpi}dpi-${Date.now()}.jpg`;
  triggerDownload(blob, fileName);
  return { fileName };
}

export async function exportFullArtboardPng(
  artboard: ArtboardConfig,
  items: ArtboardItem[],
  assetsMap: Map<string, StudioPhotoAsset>,
  options: ExportOptions
): Promise<{ fileName: string }> {
  if (items.length === 0) {
    throw new Error('Artboard has no placed photographs to export.');
  }
  const sheetCanvas = await renderArtboardCompositeCanvas(artboard, items, assetsMap, options);
  const blob = await new Promise<Blob>((resolve, reject) => {
    sheetCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode PNG.'))),
      'image/png'
    );
  });
  const fileName = `photo-studio-sheet-${artboard.paperId}-${options.dpi}dpi-${Date.now()}.png`;
  triggerDownload(blob, fileName);
  return { fileName };
}

export function exportBackupJson(payload: {
  preferences: StudioPreferences;
  libraryPhotos: SavedLibraryPhoto[];
  projects: StudioProjectRecord[];
}): void {
  const json = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), ...payload }, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  triggerDownload(blob, `photo-studio-backup-${new Date().toISOString().slice(0, 10)}.json`);
}
