import { PhotoFitMode } from '../types/studio';
import { mmToPixels } from './units';

export interface UpscaledExportSpec {
  widthPx: number;
  heightPx: number;
  effectiveDpi: number;
  upscaleApplied: boolean;
  category: 'passport' | 'stamp' | 'standard';
}

/**
 * Enforces a minimum print-ready resolution of 300 DPI across all exports.
 */
export function enforceMinimumExportDpi(requestedDpi: number): number {
  if (!Number.isFinite(requestedDpi) || requestedDpi < 300) {
    return 300;
  }
  return Math.min(1200, Math.round(requestedDpi));
}

/**
 * Computes high-clarity export pixel dimensions enforcing >= 300 DPI and target studio resolutions:
 * - Passport (~35x45 mm / 40x50 mm): ~2400 x 3000 px class (2400 x 3086 px for 35x45mm) preserving exact aspect ratio
 * - Stamp (~20x25 mm / 22x27 mm): ~1200 x 1500 px class (exact 1200 x 1500 px for 20x25mm) preserving exact aspect ratio
 * - Custom/Other formats: >= 300 DPI physical pixel dimensions (upscaled cleanly if small ID format)
 */
export function computeUpscaledExportDimensions(params: {
  widthMm: number;
  heightMm: number;
  requestedDpi: number;
  presetId?: string;
  fitMode?: PhotoFitMode;
}): UpscaledExportSpec {
  const wMm = Math.max(5, params.widthMm);
  const hMm = Math.max(5, params.heightMm);
  const effectiveDpi = enforceMinimumExportDpi(params.requestedDpi);
  const baseW = mmToPixels(wMm, effectiveDpi);
  const baseH = mmToPixels(hMm, effectiveDpi);

  const minMm = Math.min(wMm, hMm);
  const maxMm = Math.max(wMm, hMm);
  const isLandscape = wMm > hMm;
  const aspectShortOverLong = minMm / maxMm;

  const isPassport =
    Boolean(params.presetId && params.presetId.includes('passport')) ||
    (minMm >= 30 && minMm <= 56 && maxMm >= 38 && maxMm <= 60);

  const isStamp =
    !isPassport &&
    (Boolean(params.presetId && params.presetId.includes('stamp')) ||
      (minMm >= 15 && minMm < 30 && maxMm >= 20 && maxMm < 38));

  let shortPx = Math.min(baseW, baseH);
  let longPx = Math.max(baseW, baseH);
  let category: UpscaledExportSpec['category'] = 'standard';

  if (isPassport) {
    category = 'passport';
    if (Math.abs(aspectShortOverLong - 1) < 0.02) {
      // Square passport (e.g., US 2x2 in = 50.8x50.8mm)
      shortPx = Math.max(shortPx, 2400);
      longPx = shortPx;
    } else {
      // Target ~2400 x 3000 class while strictly preserving physical format aspect ratio
      const scale = Math.max(2400 / minMm, 3000 / maxMm);
      const targetShort = Math.round(minMm * scale);
      const targetLong = Math.round(maxMm * scale);
      shortPx = Math.max(shortPx, targetShort);
      longPx = Math.max(longPx, targetLong);
    }
  } else if (isStamp) {
    category = 'stamp';
    if (Math.abs(aspectShortOverLong - 1) < 0.02) {
      shortPx = Math.max(shortPx, 1200);
      longPx = shortPx;
    } else {
      // Target 1200 x 1500 for 20x25mm and equivalent proportional class for 22x27mm
      const scale = Math.max(1200 / minMm, 1500 / maxMm);
      const targetShort = Math.round(minMm * scale);
      const targetLong = Math.round(maxMm * scale);
      shortPx = Math.max(shortPx, targetShort);
      longPx = Math.max(longPx, targetLong);
    }
  } else if (minMm < 60 && shortPx < 1200) {
    // Small custom ID format: enforce crisp >= 1200px short edge preserving exact ratio
    const scale = 1200 / minMm;
    shortPx = Math.round(minMm * scale);
    longPx = Math.round(maxMm * scale);
  }

  const widthPx = isLandscape ? longPx : shortPx;
  const heightPx = isLandscape ? shortPx : longPx;
  const upscaleApplied = widthPx > baseW || heightPx > baseH || effectiveDpi > params.requestedDpi;

  return {
    widthPx: Math.max(1, widthPx),
    heightPx: Math.max(1, heightPx),
    effectiveDpi,
    upscaleApplied,
    category,
  };
}

/**
 * Catmull-Rom cubic interpolation kernel (a = -0.5) for crisp edge-preserving resampling.
 */
function catmullRomWeight(t: number): number {
  const x = Math.abs(t);
  if (x <= 1) {
    return 1.5 * x * x * x - 2.5 * x * x + 1;
  }
  if (x < 2) {
    return -0.5 * x * x * x + 2.5 * x * x - 4 * x + 2;
  }
  return 0;
}

/**
 * Separable 2-pass Catmull-Rom bicubic RGBA resampler with premultiplied alpha
 * to prevent dark edge halos on transparent cutouts.
 */
export function resampleRgbaCatmullRom(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  if (srcW === dstW && srcH === dstH) {
    return new Uint8ClampedArray(src);
  }

  // Pass 1: Horizontal resample srcW x srcH -> dstW x srcH (Float32 premultiplied)
  const temp = new Float32Array(dstW * srcH * 4);
  const scaleX = srcW / dstW;

  const hIndices = new Int32Array(dstW * 4);
  const hWeights = new Float32Array(dstW * 4);

  for (let x = 0; x < dstW; x++) {
    const sx = (x + 0.5) * scaleX - 0.5;
    const ix = Math.floor(sx);
    const fx = sx - ix;
    let wSum = 0;
    for (let k = 0; k < 4; k++) {
      const sampleX = Math.max(0, Math.min(srcW - 1, ix + k - 1));
      const w = catmullRomWeight(fx - (k - 1));
      hIndices[x * 4 + k] = sampleX;
      hWeights[x * 4 + k] = w;
      wSum += w;
    }
    if (wSum !== 0) {
      for (let k = 0; k < 4; k++) hWeights[x * 4 + k] /= wSum;
    }
  }

  for (let y = 0; y < srcH; y++) {
    const rowInOffset = y * srcW * 4;
    const rowOutOffset = y * dstW * 4;
    for (let x = 0; x < dstW; x++) {
      const i0 = rowInOffset + hIndices[x * 4] * 4;
      const i1 = rowInOffset + hIndices[x * 4 + 1] * 4;
      const i2 = rowInOffset + hIndices[x * 4 + 2] * 4;
      const i3 = rowInOffset + hIndices[x * 4 + 3] * 4;

      const w0 = hWeights[x * 4];
      const w1 = hWeights[x * 4 + 1];
      const w2 = hWeights[x * 4 + 2];
      const w3 = hWeights[x * 4 + 3];

      const a0 = src[i0 + 3] / 255;
      const a1 = src[i1 + 3] / 255;
      const a2 = src[i2 + 3] / 255;
      const a3 = src[i3 + 3] / 255;

      const outIdx = rowOutOffset + x * 4;
      temp[outIdx] = src[i0] * a0 * w0 + src[i1] * a1 * w1 + src[i2] * a2 * w2 + src[i3] * a3 * w3;
      temp[outIdx + 1] =
        src[i0 + 1] * a0 * w0 + src[i1 + 1] * a1 * w1 + src[i2 + 1] * a2 * w2 + src[i3 + 1] * a3 * w3;
      temp[outIdx + 2] =
        src[i0 + 2] * a0 * w0 + src[i1 + 2] * a1 * w1 + src[i2 + 2] * a2 * w2 + src[i3 + 2] * a3 * w3;
      temp[outIdx + 3] = src[i0 + 3] * w0 + src[i1 + 3] * w1 + src[i2 + 3] * w2 + src[i3 + 3] * w3;
    }
  }

  // Pass 2: Vertical resample dstW x srcH -> dstW x dstH
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const scaleY = srcH / dstH;

  const vIndices = new Int32Array(dstH * 4);
  const vWeights = new Float32Array(dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const sy = (y + 0.5) * scaleY - 0.5;
    const iy = Math.floor(sy);
    const fy = sy - iy;
    let wSum = 0;
    for (let k = 0; k < 4; k++) {
      const sampleY = Math.max(0, Math.min(srcH - 1, iy + k - 1));
      const w = catmullRomWeight(fy - (k - 1));
      vIndices[y * 4 + k] = sampleY;
      vWeights[y * 4 + k] = w;
      wSum += w;
    }
    if (wSum !== 0) {
      for (let k = 0; k < 4; k++) vWeights[y * 4 + k] /= wSum;
    }
  }

  const rowStride = dstW * 4;
  for (let y = 0; y < dstH; y++) {
    const r0 = vIndices[y * 4] * rowStride;
    const r1 = vIndices[y * 4 + 1] * rowStride;
    const r2 = vIndices[y * 4 + 2] * rowStride;
    const r3 = vIndices[y * 4 + 3] * rowStride;

    const w0 = vWeights[y * 4];
    const w1 = vWeights[y * 4 + 1];
    const w2 = vWeights[y * 4 + 2];
    const w3 = vWeights[y * 4 + 3];

    const outRow = y * rowStride;
    for (let x = 0; x < dstW; x++) {
      const c = x * 4;
      const a = temp[r0 + c + 3] * w0 + temp[r1 + c + 3] * w1 + temp[r2 + c + 3] * w2 + temp[r3 + c + 3] * w3;
      const aClamped = Math.max(0, Math.min(255, a));
      const outIdx = outRow + c;
      if (aClamped < 0.5) {
        out[outIdx] = 0;
        out[outIdx + 1] = 0;
        out[outIdx + 2] = 0;
        out[outIdx + 3] = 0;
        continue;
      }
      const invA = 255 / aClamped;
      const pr = temp[r0 + c] * w0 + temp[r1 + c] * w1 + temp[r2 + c] * w2 + temp[r3 + c] * w3;
      const pg =
        temp[r0 + c + 1] * w0 + temp[r1 + c + 1] * w1 + temp[r2 + c + 1] * w2 + temp[r3 + c + 1] * w3;
      const pb =
        temp[r0 + c + 2] * w0 + temp[r1 + c + 2] * w1 + temp[r2 + c + 2] * w2 + temp[r3 + c + 2] * w3;

      out[outIdx] = Math.max(0, Math.min(255, Math.round(pr * invA)));
      out[outIdx + 1] = Math.max(0, Math.min(255, Math.round(pg * invA)));
      out[outIdx + 2] = Math.max(0, Math.min(255, Math.round(pb * invA)));
      out[outIdx + 3] = Math.round(aClamped);
    }
  }

  return out;
}

/**
 * Edge-aware luminance Unsharp Mask pass to remove blurriness after upscaling
 * without amplifying flat-area noise or introducing color fringes.
 */
export function applyAdaptiveUnsharpClarity(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  upscaleRatio: number
): Uint8ClampedArray {
  if (width < 4 || height < 4) return rgba;
  const amount = Math.max(0.22, Math.min(0.65, 0.24 + Math.max(0, upscaleRatio - 1) * 0.12));
  const threshold = 4;

  const out = new Uint8ClampedArray(rgba);
  const lum = new Float32Array(width * height);
  for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
    lum[p] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  }

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const p = row + x;
      const idx = p * 4;
      if (rgba[idx + 3] < 16) continue;

      const blurLum =
        (lum[p - width - 1] +
          lum[p - width] * 2 +
          lum[p - width + 1] +
          lum[p - 1] * 2 +
          lum[p] * 4 +
          lum[p + 1] * 2 +
          lum[p + width - 1] +
          lum[p + width] * 2 +
          lum[p + width + 1]) /
        16;

      const diff = lum[p] - blurLum;
      if (Math.abs(diff) <= threshold) continue;

      const delta = diff * amount;
      out[idx] = Math.max(0, Math.min(255, Math.round(rgba[idx] + delta)));
      out[idx + 1] = Math.max(0, Math.min(255, Math.round(rgba[idx + 1] + delta)));
      out[idx + 2] = Math.max(0, Math.min(255, Math.round(rgba[idx + 2] + delta)));
    }
  }

  return out;
}

/**
 * Full high-clarity resampling pipeline: progressive or direct Catmull-Rom bicubic
 * interpolation paired with edge-aware de-blurring clarity enhancement.
 */
export function upscaleAndSharpenRgba(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  const ratio = Math.max(dstW / Math.max(1, srcW), dstH / Math.max(1, srcH));
  let resampled = resampleRgbaCatmullRom(src, srcW, srcH, dstW, dstH);
  if (ratio > 1.05) {
    resampled = applyAdaptiveUnsharpClarity(resampled, dstW, dstH, ratio);
  }
  return resampled;
}

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32Bytes(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff];
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Embeds standard PNG pHYs DPI metadata (e.g., 300 DPI = 11811 px/m) right after IHDR.
 */
export function embedPngDpiMetadata(pngBytes: Uint8Array, dpi: number): Uint8Array {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (pngBytes.length < 33 || !sig.every((b, idx) => pngBytes[idx] === b)) {
    return pngBytes;
  }

  const ppm = Math.max(1, Math.round((dpi / 25.4) * 1000));
  const physData = new Uint8Array(4 + 9); // type 'pHYs' + 9 payload bytes
  physData[0] = 112; // p
  physData[1] = 72; // H
  physData[2] = 89; // Y
  physData[3] = 115; // s
  const dv = new DataView(physData.buffer);
  dv.setUint32(4, ppm, false);
  dv.setUint32(8, ppm, false);
  physData[12] = 1; // meters

  const chunk = new Uint8Array(4 + physData.length + 4);
  const chunkView = new DataView(chunk.buffer);
  chunkView.setUint32(0, 9, false);
  chunk.set(physData, 4);
  chunkView.setUint32(4 + physData.length, crc32Bytes(physData), false);

  // Insert directly after 8-byte PNG signature + 25-byte IHDR chunk = offset 33
  const ihdrEnd = 33;
  const result = new Uint8Array(pngBytes.length + chunk.length);
  result.set(pngBytes.slice(0, ihdrEnd), 0);
  result.set(chunk, ihdrEnd);
  result.set(pngBytes.slice(ihdrEnd), ihdrEnd + chunk.length);
  return result;
}

/**
 * Updates JFIF APP0 DPI density fields on encoded JPEG bytes to enforce print DPI metadata.
 */
export function embedJpegDpiMetadata(jpegBytes: Uint8Array, dpi: number): Uint8Array {
  if (
    jpegBytes.length < 20 ||
    jpegBytes[0] !== 0xff ||
    jpegBytes[1] !== 0xd8 ||
    jpegBytes[2] !== 0xff ||
    jpegBytes[3] !== 0xe0
  ) {
    return jpegBytes;
  }
  const out = new Uint8Array(jpegBytes);
  // Standard JFIF header: FFE0 + length(2) + "JFIF\0"(5) + version(2) + units(1 at 13) + Xdensity(2 at 14) + Ydensity(2 at 16)
  if (
    out[6] === 0x4a &&
    out[7] === 0x46 &&
    out[8] === 0x49 &&
    out[9] === 0x46 &&
    out[10] === 0x00
  ) {
    const dv = new DataView(out.buffer);
    out[13] = 1; // dots per inch
    dv.setUint16(14, dpi, false);
    dv.setUint16(16, dpi, false);
  }
  return out;
}
