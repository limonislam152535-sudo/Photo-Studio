import { ImageAdjustments, ImageAnalysis } from '../types/studio';

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  exposure: 0,
  highlights: 0,
  shadows: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  sharpness: 0,
  noiseReduction: 0,
  tiltAngle: 0,
  rotation90: 0,
};

/**
 * Analyzes RGBA pixel data locally (no external API calls) to detect lighting, contrast, and subtle tilt.
 */
export function analyzeImagePixels(
  data: Uint8ClampedArray,
  width: number,
  height: number
): ImageAnalysis {
  let sumLum = 0;
  let minLum = 255;
  let maxLum = 0;
  let count = 0;

  // Sample grid for speed on high-res photos
  const stepX = Math.max(1, Math.floor(width / 120));
  const stepY = Math.max(1, Math.floor(height / 120));

  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const idx = (y * width + x) * 4;
      const a = data[idx + 3];
      if (a < 20) continue;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      sumLum += lum;
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
      count++;
    }
  }

  const meanLuminance = count > 0 ? Math.round(sumLum / count) : 128;
  const contrastSpread = count > 0 ? Math.round((maxLum - minLum) / 2) : 64;

  let lightingIssue: ImageAnalysis['lightingIssue'] = 'none';
  if (meanLuminance < 85) lightingIssue = 'underexposed';
  else if (meanLuminance > 195) lightingIssue = 'overexposed';
  else if (contrastSpread < 45) lightingIssue = 'low_contrast';

  // Estimate subtle horizontal asymmetry / eye-line tilt heuristic across upper-middle portrait band
  let leftEdgeY = 0;
  let leftWeight = 0;
  let rightEdgeY = 0;
  let rightWeight = 0;
  const bandTop = Math.floor(height * 0.22);
  const bandBottom = Math.floor(height * 0.48);
  const midX = Math.floor(width / 2);

  for (let y = bandTop; y < bandBottom; y += stepY) {
    for (let x = Math.floor(width * 0.25); x < Math.floor(width * 0.75); x += stepX) {
      const idx = (y * width + x) * 4;
      const nextIdx = (y * width + Math.min(width - 1, x + stepX)) * 4;
      const grad = Math.abs(data[idx] - data[nextIdx]);
      if (grad > 28) {
        if (x < midX) {
          leftEdgeY += y * grad;
          leftWeight += grad;
        } else {
          rightEdgeY += y * grad;
          rightWeight += grad;
        }
      }
    }
  }

  let estimatedTiltDeg = 0;
  if (leftWeight > 0 && rightWeight > 0) {
    const ly = leftEdgeY / leftWeight;
    const ry = rightEdgeY / rightWeight;
    const dx = width * 0.24;
    const angle = (Math.atan2(ry - ly, dx) * 180) / Math.PI;
    // Clamp conservative straightening suggestion to [-8, +8] and ignore noise < 0.8 deg
    if (Math.abs(angle) >= 0.8 && Math.abs(angle) <= 10) {
      estimatedTiltDeg = Number((-angle * 0.5).toFixed(1));
    }
  }

  const aspectRatio = width / Math.max(1, height);
  const orientation: ImageAnalysis['orientation'] =
    Math.abs(aspectRatio - 1) < 0.04 ? 'square' : aspectRatio > 1 ? 'landscape' : 'portrait';

  return {
    width,
    height,
    aspectRatio,
    orientation,
    estimatedTiltDeg,
    meanLuminance,
    contrastSpread,
    lightingIssue,
    needsStraighten: Math.abs(estimatedTiltDeg) >= 1.0,
  };
}

/**
 * Generates non-destructive automatic enhancement recommendations from local pixel analysis.
 */
export function computeAutoEnhancement(
  current: ImageAdjustments,
  analysis: ImageAnalysis | null
): ImageAdjustments {
  if (!analysis) {
    return { ...current, brightness: 6, contrast: 10, sharpness: 18 };
  }

  let brightness = 0;
  let exposure = 0;
  let contrast = 8;
  let shadows = 8;
  let highlights = -4;
  let saturation = 4;

  if (analysis.meanLuminance < 105) {
    brightness = Math.min(28, Math.round((125 - analysis.meanLuminance) * 0.45));
    exposure = 12;
    shadows = 18;
  } else if (analysis.meanLuminance > 180) {
    brightness = Math.max(-22, Math.round((155 - analysis.meanLuminance) * 0.35));
    highlights = -18;
  }

  if (analysis.contrastSpread < 55) {
    contrast = 18;
  }

  return {
    ...current,
    brightness,
    exposure,
    contrast,
    shadows,
    highlights,
    saturation,
    sharpness: 20,
    noiseReduction: 10,
  };
}

/**
 * Applies non-destructive pixel-level enhancements to RGBA buffer in place.
 * Preserves alpha channel cleanly for transparent PNG cutouts.
 */
export function applyPixelAdjustments(
  srcData: Uint8ClampedArray,
  dstData: Uint8ClampedArray,
  width: number,
  height: number,
  adj: ImageAdjustments
): void {
  const brightOffset = (adj.brightness / 100) * 65 + (adj.exposure / 100) * 55;
  const contrastFactor = Math.pow((100 + adj.contrast) / 100, 1.45);
  const satFactor = 1 + adj.saturation / 100;
  const tempShift = (adj.temperature / 100) * 32;
  const tintShift = (adj.tint / 100) * 24;
  const shadowGain = (adj.shadows / 100) * 45;
  const highlightGain = (adj.highlights / 100) * 45;

  const len = width * height * 4;
  for (let i = 0; i < len; i += 4) {
    const a = srcData[i + 3];
    if (a === 0) {
      dstData[i] = 0;
      dstData[i + 1] = 0;
      dstData[i + 2] = 0;
      dstData[i + 3] = 0;
      continue;
    }

    let r = srcData[i];
    let g = srcData[i + 1];
    let b = srcData[i + 2];

    // Temperature & tint (white balance)
    r += tempShift;
    b -= tempShift;
    g += tintShift;

    // Brightness & exposure
    r += brightOffset;
    g += brightOffset;
    b += brightOffset;

    // Shadow recovery / Highlight adjustment based on local luminance
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (shadowGain !== 0 && lum < 0.5) {
      const weight = (0.5 - lum) * 2;
      const delta = shadowGain * weight;
      r += delta;
      g += delta;
      b += delta;
    }
    if (highlightGain !== 0 && lum > 0.5) {
      const weight = (lum - 0.5) * 2;
      const delta = highlightGain * weight;
      r += delta;
      g += delta;
      b += delta;
    }

    // Contrast around midpoint 128
    r = (r - 128) * contrastFactor + 128;
    g = (g - 128) * contrastFactor + 128;
    b = (b - 128) * contrastFactor + 128;

    // Saturation
    if (satFactor !== 1) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * satFactor;
      g = gray + (g - gray) * satFactor;
      b = gray + (b - gray) * satFactor;
    }

    dstData[i] = Math.max(0, Math.min(255, r));
    dstData[i + 1] = Math.max(0, Math.min(255, g));
    dstData[i + 2] = Math.max(0, Math.min(255, b));
    dstData[i + 3] = a;
  }

  // Subtle noise smoothing (3x3 box blend) before sharpening if noiseReduction > 0
  if (adj.noiseReduction > 0 && width > 4 && height > 4) {
    const blend = Math.min(0.65, adj.noiseReduction / 130);
    const copy = new Uint8ClampedArray(dstData);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = (y * width + x) * 4;
        if (copy[idx + 3] < 10) continue;
        for (let c = 0; c < 3; c++) {
          const avg =
            (copy[idx - 4 + c] +
              copy[idx + 4 + c] +
              copy[idx - width * 4 + c] +
              copy[idx + width * 4 + c] +
              copy[idx + c]) /
            5;
          dstData[idx + c] = Math.round(copy[idx + c] * (1 - blend) + avg * blend);
        }
      }
    }
  }

  // Unsharp mask convolution when sharpness > 0
  if (adj.sharpness > 0 && width > 4 && height > 4) {
    const amount = (adj.sharpness / 100) * 0.85;
    const copy = new Uint8ClampedArray(dstData);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = (y * width + x) * 4;
        if (copy[idx + 3] < 10) continue;
        for (let c = 0; c < 3; c++) {
          const center = copy[idx + c] * 5;
          const neighbors =
            copy[idx - 4 + c] +
            copy[idx + 4 + c] +
            copy[idx - width * 4 + c] +
            copy[idx + width * 4 + c];
          const sharpVal = center - neighbors;
          const blended = copy[idx + c] * (1 - amount) + sharpVal * amount;
          dstData[idx + c] = Math.max(0, Math.min(255, blended));
        }
      }
    }
  }
}
