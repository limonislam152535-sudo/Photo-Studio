import { CropRect } from '../types/studio';

/**
 * Detects whether an RGBA pixel buffer has genuine transparent pixels (alpha < 245).
 * Sampling keeps this instantaneous on large studio portraits.
 */
export function hasTransparentAlphaPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number
): boolean {
  const stepX = Math.max(1, Math.floor(width / 120));
  const stepY = Math.max(1, Math.floor(height / 120));
  let totalSampled = 0;
  let transparentCount = 0;

  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const idx = (y * width + x) * 4;
      totalSampled++;
      if (data[idx + 3] < 245) {
        transparentCount++;
      }
    }
  }

  if (totalSampled === 0) return false;
  return transparentCount / totalSampled >= 0.015;
}

/**
 * Computes the largest centered crop rectangle inside an image of (imgW x imgH)
 * that matches the exact physical aspect ratio (targetWmm / targetHmm).
 */
export function centerAspectCrop(
  imgW: number,
  imgH: number,
  targetWmm: number,
  targetHmm: number,
  scale = 0.9
): CropRect {
  const safeImgW = Math.max(1, imgW);
  const safeImgH = Math.max(1, imgH);
  const targetRatio = Math.max(0.05, targetWmm) / Math.max(0.05, targetHmm);
  const imgRatio = safeImgW / safeImgH;

  let normW: number;
  let normH: number;

  if (imgRatio > targetRatio) {
    // Image is wider than target aspect ratio -> height-limited
    normH = Math.max(0.1, Math.min(1, scale));
    const pixelH = normH * safeImgH;
    const pixelW = pixelH * targetRatio;
    normW = Math.min(1, pixelW / safeImgW);
  } else {
    // Image is taller than target aspect ratio -> width-limited
    normW = Math.max(0.1, Math.min(1, scale));
    const pixelW = normW * safeImgW;
    const pixelH = pixelW / targetRatio;
    normH = Math.min(1, pixelH / safeImgH);
  }

  return {
    x: Number(((1 - normW) / 2).toFixed(4)),
    y: Number(((1 - normH) / 2).toFixed(4)),
    width: Number(normW.toFixed(4)),
    height: Number(normH.toFixed(4)),
  };
}

/**
 * Constrains a proposed crop rectangle to strictly lock onto (targetWmm / targetHmm)
 * in pixel space and clamp within [0..1] image bounds.
 */
export function lockCropRectToAspect(
  proposed: CropRect,
  imgW: number,
  imgH: number,
  targetWmm: number,
  targetHmm: number,
  lockAspect: boolean,
  anchorMode: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center' = 'top-left'
): CropRect {
  const safeImgW = Math.max(1, imgW);
  const safeImgH = Math.max(1, imgH);
  const minSize = 0.08;

  let x = Math.max(0, Math.min(1 - minSize, proposed.x));
  let y = Math.max(0, Math.min(1 - minSize, proposed.y));
  let w = Math.max(minSize, Math.min(1, proposed.width));
  let h = Math.max(minSize, Math.min(1, proposed.height));

  if (!lockAspect) {
    w = Math.min(w, 1 - x);
    h = Math.min(h, 1 - y);
    return {
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      width: Number(w.toFixed(4)),
      height: Number(h.toFixed(4)),
    };
  }

  const targetRatio = Math.max(0.05, targetWmm) / Math.max(0.05, targetHmm);

  // Derive consistent pixel width & height from proposed width
  let pxW = w * safeImgW;
  let pxH = pxW / targetRatio;

  // Compute available bounds based on anchor corner
  const rightEdge = Math.min(1, proposed.x + proposed.width);
  const bottomEdge = Math.min(1, proposed.y + proposed.height);

  let maxNormW = 1;
  let maxNormH = 1;
  if (anchorMode === 'top-left') {
    maxNormW = 1 - x;
    maxNormH = 1 - y;
  } else if (anchorMode === 'top-right') {
    maxNormW = rightEdge;
    maxNormH = 1 - y;
  } else if (anchorMode === 'bottom-left') {
    maxNormW = 1 - x;
    maxNormH = bottomEdge;
  } else if (anchorMode === 'bottom-right') {
    maxNormW = rightEdge;
    maxNormH = bottomEdge;
  } else {
    const cx = x + w / 2;
    const cy = y + h / 2;
    maxNormW = Math.min(cx, 1 - cx) * 2;
    maxNormH = Math.min(cy, 1 - cy) * 2;
  }

  const maxPxW = Math.max(minSize * safeImgW, maxNormW * safeImgW);
  const maxPxH = Math.max(minSize * safeImgH, maxNormH * safeImgH);

  if (pxW > maxPxW) {
    pxW = maxPxW;
    pxH = pxW / targetRatio;
  }
  if (pxH > maxPxH) {
    pxH = maxPxH;
    pxW = pxH * targetRatio;
  }

  const finalW = Math.max(minSize, pxW / safeImgW);
  const finalH = Math.max(minSize, (finalW * safeImgW) / (targetRatio * safeImgH));

  // If height still slightly exceeds 1, scale down both proportionally
  let clampedW = finalW;
  let clampedH = finalH;
  if (clampedW > 1) {
    const factor = 1 / clampedW;
    clampedW *= factor;
    clampedH *= factor;
  }
  if (clampedH > 1) {
    const factor = 1 / clampedH;
    clampedW *= factor;
    clampedH *= factor;
  }

  if (anchorMode === 'top-right') {
    x = Math.max(0, rightEdge - clampedW);
  } else if (anchorMode === 'bottom-left') {
    y = Math.max(0, bottomEdge - clampedH);
  } else if (anchorMode === 'bottom-right') {
    x = Math.max(0, rightEdge - clampedW);
    y = Math.max(0, bottomEdge - clampedH);
  } else if (anchorMode === 'center') {
    const cx = proposed.x + proposed.width / 2;
    const cy = proposed.y + proposed.height / 2;
    x = Math.max(0, Math.min(1 - clampedW, cx - clampedW / 2));
    y = Math.max(0, Math.min(1 - clampedH, cy - clampedH / 2));
  } else {
    x = Math.max(0, Math.min(1 - clampedW, x));
    y = Math.max(0, Math.min(1 - clampedH, y));
  }

  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    width: Number(clampedW.toFixed(4)),
    height: Number(clampedH.toFixed(4)),
  };
}

export type CropAlignment = 'left' | 'center_h' | 'right' | 'top' | 'center_v' | 'bottom';

/**
 * Aligns the crop frame to an edge or axis inside [0..1] bounds without altering its size.
 */
export function alignCropRect(crop: CropRect, alignment: CropAlignment): CropRect {
  const w = Math.max(0.08, Math.min(1, crop.width));
  const h = Math.max(0.08, Math.min(1, crop.height));
  let x = Math.max(0, Math.min(1 - w, crop.x));
  let y = Math.max(0, Math.min(1 - h, crop.y));

  switch (alignment) {
    case 'left':
      x = 0;
      break;
    case 'center_h':
      x = (1 - w) / 2;
      break;
    case 'right':
      x = 1 - w;
      break;
    case 'top':
      y = 0;
      break;
    case 'center_v':
      y = (1 - h) / 2;
      break;
    case 'bottom':
      y = 1 - h;
      break;
  }

  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    width: Number(w.toFixed(4)),
    height: Number(h.toFixed(4)),
  };
}

/**
 * Nudges the crop frame by normalized (dx, dy) deltas while keeping dimensions intact and clamped inside [0..1].
 */
export function nudgeCropRect(crop: CropRect, dx: number, dy: number): CropRect {
  const w = Math.max(0.08, Math.min(1, crop.width));
  const h = Math.max(0.08, Math.min(1, crop.height));
  const x = Math.max(0, Math.min(1 - w, crop.x + dx));
  const y = Math.max(0, Math.min(1 - h, crop.y + dy));
  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    width: Number(w.toFixed(4)),
    height: Number(h.toFixed(4)),
  };
}

/**
 * Scales the crop box smoothly around its current center while preserving aspect lock when enabled.
 */
export function scaleCropRectCentered(
  current: CropRect,
  targetScale: number,
  imgW: number,
  imgH: number,
  targetWmm: number,
  targetHmm: number,
  lockAspect: boolean
): CropRect {
  const safeScale = Math.max(0.2, Math.min(1, targetScale));
  const cx = current.x + current.width / 2;
  const cy = current.y + current.height / 2;

  if (lockAspect) {
    const base = centerAspectCrop(imgW, imgH, targetWmm, targetHmm, safeScale);
    const x = Math.max(0, Math.min(1 - base.width, cx - base.width / 2));
    const y = Math.max(0, Math.min(1 - base.height, cy - base.height / 2));
    return {
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      width: base.width,
      height: base.height,
    };
  }

  const ratio = current.width / Math.max(0.05, current.height);
  let w = safeScale;
  let h = w / ratio;
  if (h > 1) {
    h = 1;
    w = h * ratio;
  }
  w = Math.max(0.08, Math.min(1, w));
  h = Math.max(0.08, Math.min(1, h));
  const x = Math.max(0, Math.min(1 - w, cx - w / 2));
  const y = Math.max(0, Math.min(1 - h, cy - h / 2));
  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    width: Number(w.toFixed(4)),
    height: Number(h.toFixed(4)),
  };
}

