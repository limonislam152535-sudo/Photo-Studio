import { analyzeImagePixels, applyPixelAdjustments, DEFAULT_ADJUSTMENTS } from '../core/enhancement';
import { executeWithProviderFailover, FailoverResult } from '../core/failoverEngine';
import { computeAspectSafeDrawRect } from '../core/units';
import { upscaleAndSharpenRgba } from '../core/upscale';
import {
  ApiProviderAccount,
  CropRect,
  ImageAdjustments,
  ImageAnalysis,
  PhotoFitMode,
  StudioPhotoAsset,
} from '../types/studio';

const MAX_FILE_BYTES = 35 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/bmp', 'image/avif'];

export const SAMPLE_PORTRAIT_URL = '/src/assets/images/sample_studio_portrait_1795504620741.jpg';

import { centerAspectCrop, hasTransparentAlphaPixels } from '../core/cropMath';

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          await img.decode().catch(() => {});
        }
        if (img.naturalWidth === 0 || img.naturalHeight === 0) {
          reject(new Error('Decoded image has zero dimensions.'));
          return;
        }
        resolve(img);
      } catch {
        resolve(img);
      }
    };
    img.onerror = () => reject(new Error('Unable to decode image file.'));
    img.src = src;
  });
}

export function validateImageFile(file: File): { valid: true } | { valid: false; reason: string } {
  if (!ALLOWED_TYPES.includes(file.type) && !/\.(jpe?g|png|webp|bmp|avif)$/i.test(file.name)) {
    return {
      valid: false,
      reason: `Unsupported file format: ${file.name}. Use JPG, PNG, WebP, BMP, or AVIF.`,
    };
  }
  if (file.size > MAX_FILE_BYTES) {
    return {
      valid: false,
      reason: `File "${file.name}" exceeds 35 MB studio limit.`,
    };
  }
  return { valid: true };
}

export async function readFileAsDataUrl(file: File): Promise<string> {
  const check = validateImageFile(file);
  if (!check.valid) {
    throw new Error(check.reason);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read image data.'));
    };
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export async function analyzeImageFromDataUrl(dataUrl: string): Promise<{
  widthPx: number;
  heightPx: number;
  analysis: ImageAnalysis;
  hasExistingTransparency: boolean;
}> {
  const img = await loadHtmlImage(dataUrl);
  const maxSample = 360;
  const scale = Math.min(1, maxSample / Math.max(img.naturalWidth, img.naturalHeight));
  const sw = Math.max(1, Math.round(img.naturalWidth * scale));
  const sh = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.clearRect(0, 0, sw, sh);
  ctx.drawImage(img, 0, 0, sw, sh);
  const imgData = ctx.getImageData(0, 0, sw, sh);
  const analysis = analyzeImagePixels(imgData.data, sw, sh);
  const hasExistingTransparency = hasTransparentAlphaPixels(imgData.data, sw, sh);
  return {
    widthPx: img.naturalWidth,
    heightPx: img.naturalHeight,
    hasExistingTransparency,
    analysis: {
      ...analysis,
      width: img.naturalWidth,
      height: img.naturalHeight,
    },
  };
}

export async function createStudioAssetFromFile(
  file: File,
  targetSize?: { widthMm: number; heightMm: number }
): Promise<StudioPhotoAsset> {
  const dataUrl = await readFileAsDataUrl(file);
  const { widthPx, heightPx, analysis, hasExistingTransparency } = await analyzeImageFromDataUrl(dataUrl);
  const initialCrop = targetSize
    ? centerAspectCrop(widthPx, heightPx, targetSize.widthMm, targetSize.heightMm, 0.94)
    : { x: 0.05, y: 0.05, width: 0.9, height: 0.9 };
  return {
    id: `asset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fileName: file.name,
    originalDataUrl: dataUrl,
    cutoutDataUrl: hasExistingTransparency ? dataUrl : null,
    clothingEditedDataUrl: null,
    activeSourceType: hasExistingTransparency ? 'cutout' : 'original',
    backgroundColor: hasExistingTransparency ? 'transparent' : '#FFFFFF',
    widthPx,
    heightPx,
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    fitMode: 'fill',
    cropRect: initialCrop,
    panOffset: { x: 0, y: 0, scale: 1 },
    analysis,
    hasExistingTransparency,
    processingStatus: 'ready',
    createdAt: Date.now(),
  };
}

export async function createStudioAssetFromUrl(url: string, fileName: string): Promise<StudioPhotoAsset> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('Could not load sample studio portrait.');
  const blob = await resp.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read sample image.'));
    reader.readAsDataURL(blob);
  });
  const { widthPx, heightPx, analysis } = await analyzeImageFromDataUrl(dataUrl);
  return {
    id: `asset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fileName,
    originalDataUrl: dataUrl,
    cutoutDataUrl: null,
    clothingEditedDataUrl: null,
    activeSourceType: 'original',
    backgroundColor: '#FFFFFF',
    widthPx,
    heightPx,
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    fitMode: 'fill',
    cropRect: { x: 0.05, y: 0.05, width: 0.9, height: 0.9 },
    panOffset: { x: 0, y: 0, scale: 1 },
    analysis,
    processingStatus: 'ready',
    createdAt: Date.now(),
  };
}

export function getActiveSourceDataUrl(asset: StudioPhotoAsset, forceOriginal = false): string {
  if (forceOriginal) return asset.originalDataUrl;
  if (asset.activeSourceType === 'clothing_edited' && asset.clothingEditedDataUrl) {
    return asset.clothingEditedDataUrl;
  }
  if (asset.activeSourceType === 'cutout' && asset.cutoutDataUrl) {
    return asset.cutoutDataUrl;
  }
  return asset.originalDataUrl;
}

export function hasActiveAdjustments(adj: ImageAdjustments): boolean {
  return (
    adj.brightness !== 0 ||
    adj.contrast !== 0 ||
    adj.exposure !== 0 ||
    adj.highlights !== 0 ||
    adj.shadows !== 0 ||
    adj.saturation !== 0 ||
    adj.temperature !== 0 ||
    adj.tint !== 0 ||
    adj.sharpness !== 0 ||
    adj.noiseReduction !== 0
  );
}

/**
 * Renders a photo asset into an offscreen canvas at exact target pixel dimensions,
 * applying non-destructive adjustments, rotation/tilt, aspect-safe framing, and background fill.
 */
export async function renderProcessedPhotoCanvas(
  asset: StudioPhotoAsset,
  targetWidthPx: number,
  targetHeightPx: number,
  options?: {
    forceOriginal?: boolean;
    maxPreviewDim?: number;
    forceOpaqueBackground?: string;
    cropRectOverride?: CropRect;
    fitModeOverride?: PhotoFitMode;
    highClarityUpscale?: boolean;
  }
): Promise<HTMLCanvasElement> {
  const forceOriginal = Boolean(options?.forceOriginal);
  const srcUrl = getActiveSourceDataUrl(asset, forceOriginal);
  const img = await loadHtmlImage(srcUrl);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(targetWidthPx));
  canvas.height = Math.max(1, Math.round(targetHeightPx));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Preserve transparency when backgroundColor is 'transparent' (unless opaque output is requested for JPEG)
  const effectiveBg = forceOriginal
    ? asset.hasExistingTransparency
      ? 'transparent'
      : '#FFFFFF'
    : options?.forceOpaqueBackground ?? (asset.backgroundColor || '#FFFFFF');

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (effectiveBg !== 'transparent') {
    ctx.fillStyle = effectiveBg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // Prepare rotated & adjusted working source canvas (preserve full native resolution when upscaling)
  const adj = forceOriginal ? DEFAULT_ADJUSTMENTS : asset.adjustments;
  const maxWork = options?.highClarityUpscale
    ? Math.max(img.naturalWidth, img.naturalHeight, options?.maxPreviewDim ?? 3200)
    : options?.maxPreviewDim ?? 2400;
  const workScale = Math.min(1, maxWork / Math.max(img.naturalWidth, img.naturalHeight));
  const rawW = Math.max(1, Math.round(img.naturalWidth * workScale));
  const rawH = Math.max(1, Math.round(img.naturalHeight * workScale));

  const rot90 = adj.rotation90;
  const swap = rot90 === 90 || rot90 === 270;
  const workW = swap ? rawH : rawW;
  const workH = swap ? rawW : rawH;

  const workCanvas = document.createElement('canvas');
  workCanvas.width = workW;
  workCanvas.height = workH;
  const wCtx = workCanvas.getContext('2d');
  if (!wCtx) throw new Error('Working Canvas 2D context unavailable.');

  // Apply 90-deg rotation + fine tilt (-15 to +15 deg) with slight scale compensation so edges don't clip
  const tiltRad = (adj.tiltAngle * Math.PI) / 180;
  const totalRad = (rot90 * Math.PI) / 180 + tiltRad;
  const tiltExpand = 1 + Math.abs(Math.sin(tiltRad)) * 0.35;

  wCtx.save();
  wCtx.translate(workW / 2, workH / 2);
  wCtx.rotate(totalRad);
  wCtx.scale(tiltExpand, tiltExpand);
  wCtx.drawImage(img, -rawW / 2, -rawH / 2, rawW, rawH);
  wCtx.restore();

  // Apply pixel-level adjustments if needed
  if (hasActiveAdjustments(adj)) {
    const imgData = wCtx.getImageData(0, 0, workW, workH);
    const outData = wCtx.createImageData(workW, workH);
    applyPixelAdjustments(imgData.data, outData.data, workW, workH, adj);
    wCtx.putImageData(outData, 0, 0);
  }

  // Draw onto target canvas with aspect-ratio-safe framing
  const rect = computeAspectSafeDrawRect(
    workW,
    workH,
    canvas.width,
    canvas.height,
    options?.fitModeOverride ?? asset.fitMode,
    options?.cropRectOverride ?? asset.cropRect,
    asset.panOffset
  );

  const dstW = Math.max(1, Math.round(rect.dw));
  const dstH = Math.max(1, Math.round(rect.dh));
  const srcCropW = Math.max(1, Math.round(rect.sw));
  const srcCropH = Math.max(1, Math.round(rect.sh));

  if (options?.highClarityUpscale && (dstW > srcCropW || dstH > srcCropH)) {
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = srcCropW;
    cropCanvas.height = srcCropH;
    const cropCtx = cropCanvas.getContext('2d');
    if (cropCtx) {
      cropCtx.drawImage(
        workCanvas,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        0,
        0,
        srcCropW,
        srcCropH
      );
      const srcImgData = cropCtx.getImageData(0, 0, srcCropW, srcCropH);
      const upscaledRgba = upscaleAndSharpenRgba(srcImgData.data, srcCropW, srcCropH, dstW, dstH);

      const upCanvas = document.createElement('canvas');
      upCanvas.width = dstW;
      upCanvas.height = dstH;
      const upCtx = upCanvas.getContext('2d');
      if (upCtx) {
        const outImgData = new ImageData(new Uint8ClampedArray(upscaledRgba), dstW, dstH);
        upCtx.putImageData(outImgData, 0, 0);
        ctx.drawImage(upCanvas, rect.dx, rect.dy, dstW, dstH);
        return canvas;
      }
    }
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(workCanvas, rect.sx, rect.sy, rect.sw, rect.sh, rect.dx, rect.dy, rect.dw, rect.dh);

  return canvas;
}

/**
 * Local-only transparent edge refinement / backdrop matte cleanup (zero API calls).
 */
export async function applyLocalEdgeFeather(dataUrl: string): Promise<string> {
  const img = await loadHtmlImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  const w = canvas.width;
  const h = canvas.height;
  const copy = new Uint8ClampedArray(d);

  // Soften 1px semi-transparent boundary alpha without eating hair/ears
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      const a = copy[idx + 3];
      if (a > 0 && a < 240) {
        const avgA =
          (copy[idx - 4 + 3] +
            copy[idx + 4 + 3] +
            copy[idx - w * 4 + 3] +
            copy[idx + w * 4 + 3] +
            a * 2) /
          6;
        d[idx + 3] = Math.round(avgA);
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

export interface SafeApiJsonResult<T> {
  ok: boolean;
  status: number;
  isHtml: boolean;
  data: T | null;
  errorMessage?: string;
}

export async function safeReadApiJson<T>(response: Response): Promise<SafeApiJsonResult<T>> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();
  const trimmed = rawText.trim();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<') ||
    /<html[\s>]/i.test(trimmed);

  if (looksLikeHtml) {
    const titleMatch = trimmed.match(/<title[^>]*>([^<]+)<\/title>/i);
    const detail = titleMatch ? titleMatch[1].trim() : `HTTP ${response.status}`;
    return {
      ok: false,
      status: response.status,
      isHtml: true,
      data: null,
      errorMessage: `API endpoint returned HTML instead of JSON (${detail}). Check that the full-stack server proxy is running.`,
    };
  }

  if (!trimmed) {
    return {
      ok: response.ok,
      status: response.status,
      isHtml: false,
      data: null,
      errorMessage: response.ok ? undefined : `Empty response (HTTP ${response.status})`,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: response.ok,
      status: response.status,
      isHtml: false,
      data: parsed,
    };
  } catch {
    return {
      ok: false,
      status: response.status,
      isHtml: false,
      data: null,
      errorMessage: trimmed.slice(0, 220) || `Invalid JSON response (HTTP ${response.status})`,
    };
  }
}

/**
 * Downscales oversized uploads (>1500px or >1.5MB) before sending to API proxies
 * to avoid 413 Payload Too Large HTML errors from reverse proxies.
 */
async function prepareApiUploadDataUrl(dataUrl: string, maxDim = 1500): Promise<string> {
  try {
    if (dataUrl.length < 1_400_000) {
      const img = await loadHtmlImage(dataUrl);
      if (Math.max(img.naturalWidth, img.naturalHeight) <= maxDim) {
        return dataUrl;
      }
    }
    const img = await loadHtmlImage(dataUrl);
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, w, h);
    const isPng = dataUrl.startsWith('data:image/png');
    return isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
  } catch {
    return dataUrl;
  }
}

async function tryDirectBgRemoveFallback(
  account: ApiProviderAccount,
  uploadDataUrl: string
): Promise<{
  ok: boolean;
  data?: string;
  errorType?: 'quota_exhausted' | 'rate_limited' | 'auth_error' | 'connection_error' | 'server_error';
  errorMessage?: string;
}> {
  if (
    account.provider !== 'photoroom' &&
    account.provider !== 'removebg' &&
    account.provider !== 'clipdrop' &&
    account.provider !== 'custom'
  ) {
    return {
      ok: false,
      errorType: 'connection_error',
      errorMessage: 'Background removal requires the backend API server.',
    };
  }

  try {
    const resBlob = await (await fetch(uploadDataUrl)).blob();
    const form = new FormData();
    form.append('image_file', resBlob, 'photo.png');

    let targetUrl = account.apiEndpoint;
    const headers: Record<string, string> = {};
    if (account.provider === 'photoroom') {
      targetUrl = 'https://sdk.photoroom.com/v1/segment';
      headers['x-api-key'] = account.apiKey;
    } else if (account.provider === 'removebg') {
      targetUrl = 'https://api.remove.bg/v1.0/removebg';
      form.append('size', 'auto');
      form.append('format', 'png');
      headers['X-Api-Key'] = account.apiKey;
    } else if (account.provider === 'clipdrop') {
      targetUrl = 'https://clipdrop-api.co/remove-background/v1';
      headers['x-api-key'] = account.apiKey;
    } else if (account.provider === 'custom') {
      headers['x-api-key'] = account.apiKey;
      headers['Authorization'] = `Bearer ${account.apiKey}`;
    }

    const upstream = await fetch(targetUrl, { method: 'POST', headers, body: form });
    if (!upstream.ok) {
      const errorType =
        upstream.status === 401 || upstream.status === 403
          ? 'auth_error'
          : upstream.status === 402 || upstream.status === 429
          ? 'quota_exhausted'
          : 'server_error';
      const parsedErr = await safeReadApiJson<{ message?: string }>(upstream);
      return {
        ok: false,
        errorType,
        errorMessage: parsedErr.data?.message || parsedErr.errorMessage || `HTTP ${upstream.status}`,
      };
    }

    const ct = (upstream.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/json')) {
      const parsed = await safeReadApiJson<{ imageDataUrl?: string; image?: string }>(upstream);
      const out = parsed.data?.imageDataUrl || parsed.data?.image;
      if (out) {
        return { ok: true, data: out.startsWith('data:') ? out : `data:image/png;base64,${out}` };
      }
      return { ok: false, errorType: 'server_error', errorMessage: parsed.errorMessage || 'Invalid JSON image response' };
    }

    const outBlob = await upstream.blob();
    const outDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to decode returned PNG.'));
      reader.readAsDataURL(outBlob);
    });
    return { ok: true, data: outDataUrl };
  } catch (err: unknown) {
    return {
      ok: false,
      errorType: 'connection_error',
      errorMessage:
        err instanceof Error
          ? `Server proxy returned HTML and direct browser request failed (${err.message}). Ensure Express backend server.ts is serving /api/*.`
          : 'Server proxy unavailable.',
    };
  }
}

/**
 * Invokes configured Background Removal APIs sequentially using the Failover Engine.
 */
export async function removeBackgroundWithFailover(
  asset: StudioPhotoAsset,
  accounts: ApiProviderAccount[],
  allowPaidOperations: boolean,
  options?: { simulateQuotaAccountId?: string }
): Promise<FailoverResult<string>> {
  const uploadDataUrl = await prepareApiUploadDataUrl(asset.originalDataUrl, 1500);

  return executeWithProviderFailover<string>(
    accounts,
    'background_removal',
    allowPaidOperations,
    async (account) => {
      try {
        const simulateQuotaError = options?.simulateQuotaAccountId === account.id;
        const response = await fetch('/api/bg-remove/proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: account.provider,
            apiKey: account.apiKey,
            apiEndpoint: account.apiEndpoint,
            imageDataUrl: uploadDataUrl,
            simulateQuotaError,
          }),
        });

        const parsed = await safeReadApiJson<{
          ok: boolean;
          imageDataUrl?: string;
          errorType?: 'quota_exhausted' | 'rate_limited' | 'auth_error' | 'connection_error' | 'server_error';
          message?: string;
          reportedRemainingCredits?: number | null;
        }>(response);

        if (parsed.isHtml || response.status === 404 || response.status === 405) {
          return await tryDirectBgRemoveFallback(account, uploadDataUrl);
        }

        const json = parsed.data;
        if (!response.ok || !json || !json.ok || !json.imageDataUrl) {
          return {
            ok: false,
            errorType: json?.errorType || 'server_error',
            errorMessage: json?.message || parsed.errorMessage || `HTTP ${response.status}`,
          };
        }
        return {
          ok: true,
          data: json.imageDataUrl,
          reportedRemainingCredits: json.reportedRemainingCredits,
        };
      } catch (err: unknown) {
        return {
          ok: false,
          errorType: 'connection_error',
          errorMessage: err instanceof Error ? err.message : 'Network error',
        };
      }
    }
  );
}

/**
 * Invokes AI Image Editing provider ONLY when the operator explicitly confirms Clothing Replacement.
 */
export async function replaceClothingWithFailover(
  sourceDataUrl: string,
  clothingCategory: string,
  customInstructions: string,
  accounts: ApiProviderAccount[],
  allowPaidOperations: boolean
): Promise<FailoverResult<{ imageDataUrl: string; modelUsed: string }>> {
  const uploadDataUrl = await prepareApiUploadDataUrl(sourceDataUrl, 1400);

  return executeWithProviderFailover<{ imageDataUrl: string; modelUsed: string }>(
    accounts,
    'ai_editing',
    allowPaidOperations,
    async (account) => {
      try {
        const response = await fetch('/api/ai/clothing-replace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl: uploadDataUrl,
            clothingCategory,
            customInstructions,
            model: account.model || 'gemini-3.1-flash-lite-image',
            apiKey: account.apiKey || undefined,
          }),
        });
        const parsed = await safeReadApiJson<{
          ok: boolean;
          imageDataUrl?: string;
          modelUsed?: string;
          errorType?: 'quota_exhausted' | 'rate_limited' | 'auth_error' | 'connection_error' | 'server_error';
          message?: string;
        }>(response);

        const json = parsed.data;
        if (!response.ok || !json || !json.ok || !json.imageDataUrl) {
          return {
            ok: false,
            errorType: json?.errorType || (parsed.isHtml ? 'connection_error' : 'server_error'),
            errorMessage: json?.message || parsed.errorMessage || `HTTP ${response.status}`,
          };
        }
        return {
          ok: true,
          data: {
            imageDataUrl: json.imageDataUrl,
            modelUsed: json.modelUsed || account.model || 'gemini-3.1-flash-lite-image',
          },
        };
      } catch (err: unknown) {
        return {
          ok: false,
          errorType: 'connection_error',
          errorMessage: err instanceof Error ? err.message : 'Network error',
        };
      }
    }
  );
}
