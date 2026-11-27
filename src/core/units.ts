import { MeasurementUnit, PaperOrientation, PaperPreset, PhotoFitMode, PhotoSizePreset } from '../types/studio';

export const MM_PER_INCH = 25.4;

export const PAPER_PRESETS: PaperPreset[] = [
  { id: '4x6', nameKey: 'paper4x6', widthMm: 101.6, heightMm: 152.4 },
  { id: '5x7', nameKey: 'paper5x7', widthMm: 127.0, heightMm: 177.8 },
  { id: 'a4', nameKey: 'paperA4', widthMm: 210.0, heightMm: 297.0 },
  { id: 'a5', nameKey: 'paperA5', widthMm: 148.0, heightMm: 210.0 },
  { id: 'letter', nameKey: 'paperLetter', widthMm: 215.9, heightMm: 279.4 },
  { id: 'custom', nameKey: 'paperCustom', widthMm: 150.0, heightMm: 200.0 },
];

export const PHOTO_SIZE_PRESETS: PhotoSizePreset[] = [
  {
    id: 'bd_passport_35x45',
    nameKey: 'presetBdPassport',
    category: 'passport',
    widthMm: 35,
    heightMm: 45,
    regionNote: 'Bangladesh / Standard 35×45 mm',
    configurableNote: 'Commonly used for Bangladesh & international passport prints; verify current issuing authority specs before printing.',
  },
  {
    id: 'bd_passport_40x50',
    nameKey: 'presetBdPassportAlt',
    category: 'passport',
    widthMm: 40,
    heightMm: 50,
    regionNote: 'Bangladesh Studio 40×50 mm',
    configurableNote: 'Alternate local studio portrait/application format (editable custom dimensions supported).',
  },
  {
    id: 'us_passport_2x2',
    nameKey: 'presetUsPassport',
    category: 'passport',
    widthMm: 50.8,
    heightMm: 50.8,
    regionNote: '2×2 in (50.8×50.8 mm)',
  },
  {
    id: 'stamp_22x27',
    nameKey: 'presetStampStandard',
    category: 'stamp',
    widthMm: 22,
    heightMm: 27,
    regionNote: '22×27 mm',
  },
  {
    id: 'stamp_20x25',
    nameKey: 'presetStampSmall',
    category: 'stamp',
    widthMm: 20,
    heightMm: 25,
    regionNote: '20×25 mm',
  },
  {
    id: 'studio_3r',
    nameKey: 'presetStudio3R',
    category: 'studio',
    widthMm: 89,
    heightMm: 127,
    regionNote: '3.5×5 in (89×127 mm)',
  },
  {
    id: 'custom_photo',
    nameKey: 'presetCustomPhoto',
    category: 'custom',
    widthMm: 35,
    heightMm: 45,
  },
];

export function toMillimeters(value: number, unit: MeasurementUnit, dpi = 300): number {
  if (!Number.isFinite(value)) return 0;
  switch (unit) {
    case 'mm':
      return value;
    case 'cm':
      return value * 10;
    case 'in':
      return value * MM_PER_INCH;
    case 'px':
      return (value / Math.max(1, dpi)) * MM_PER_INCH;
  }
}

export function fromMillimeters(mm: number, unit: MeasurementUnit, dpi = 300): number {
  if (!Number.isFinite(mm)) return 0;
  switch (unit) {
    case 'mm':
      return mm;
    case 'cm':
      return mm / 10;
    case 'in':
      return mm / MM_PER_INCH;
    case 'px':
      return (mm / MM_PER_INCH) * Math.max(1, dpi);
  }
}

export function mmToPixels(mm: number, dpi: number): number {
  return Math.max(1, Math.round((mm / MM_PER_INCH) * dpi));
}

export function formatUnitValue(mm: number, unit: MeasurementUnit, dpi = 300): string {
  const val = fromMillimeters(mm, unit, dpi);
  if (unit === 'px') return `${Math.round(val)}`;
  if (unit === 'in') return val.toFixed(2);
  return val.toFixed(1).replace(/\.0$/, '');
}

export function getOrientedPaperDimensions(
  widthMm: number,
  heightMm: number,
  orientation: PaperOrientation
): { widthMm: number; heightMm: number } {
  const minSide = Math.min(widthMm, heightMm);
  const maxSide = Math.max(widthMm, heightMm);
  return orientation === 'portrait'
    ? { widthMm: minSide, heightMm: maxSide }
    : { widthMm: maxSide, heightMm: minSide };
}

export interface AspectSafeRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/**
 * Computes source and destination draw rectangles that NEVER stretch or distort the image.
 */
export function computeAspectSafeDrawRect(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  fitMode: PhotoFitMode,
  cropRect = { x: 0, y: 0, width: 1, height: 1 },
  panOffset = { x: 0, y: 0, scale: 1 }
): AspectSafeRect {
  const swFull = Math.max(1, sourceWidth);
  const shFull = Math.max(1, sourceHeight);
  const tw = Math.max(1, targetWidth);
  const th = Math.max(1, targetHeight);

  if (fitMode === 'crop') {
    const cx = Math.max(0, Math.min(0.95, cropRect.x)) * swFull;
    const cy = Math.max(0, Math.min(0.95, cropRect.y)) * shFull;
    const cw = Math.max(0.05, Math.min(1 - cropRect.x, cropRect.width)) * swFull;
    const ch = Math.max(0.05, Math.min(1 - cropRect.y, cropRect.height)) * shFull;
    const cropAspect = cw / ch;
    const targetAspect = tw / th;
    // Always preserve aspect ratio inside target
    let sx = cx;
    let sy = cy;
    let sw = cw;
    let sh = ch;
    if (cropAspect > targetAspect) {
      sw = ch * targetAspect;
      sx = cx + (cw - sw) / 2;
    } else {
      sh = cw / targetAspect;
      sy = cy + (ch - sh) / 2;
    }
    return { sx, sy, sw, sh, dx: 0, dy: 0, dw: tw, dh: th };
  }

  const srcAspect = swFull / shFull;
  const dstAspect = tw / th;

  if (fitMode === 'fit') {
    let dw = tw;
    let dh = th;
    if (srcAspect > dstAspect) {
      dh = tw / srcAspect;
    } else {
      dw = th * srcAspect;
    }
    const dx = (tw - dw) / 2;
    const dy = (th - dh) / 2;
    return { sx: 0, sy: 0, sw: swFull, sh: shFull, dx, dy, dw, dh };
  }

  // 'fill' or 'manual': cover target frame preserving 1:1 aspect ratio with optional pan/zoom
  const zoom = fitMode === 'manual' ? Math.max(1, panOffset.scale) : 1;
  let sw = swFull;
  let sh = shFull;
  if (srcAspect > dstAspect) {
    sw = shFull * dstAspect;
  } else {
    sh = swFull / dstAspect;
  }
  sw = sw / zoom;
  sh = sh / zoom;

  const maxOffsetX = (swFull - sw) / 2;
  const maxOffsetY = (shFull - sh) / 2;
  const offsetX = fitMode === 'manual' ? Math.max(-maxOffsetX, Math.min(maxOffsetX, panOffset.x * maxOffsetX)) : 0;
  const offsetY = fitMode === 'manual' ? Math.max(-maxOffsetY, Math.min(maxOffsetY, panOffset.y * maxOffsetY)) : 0;

  const sx = (swFull - sw) / 2 - offsetX;
  const sy = (shFull - sh) / 2 - offsetY;

  return { sx, sy, sw, sh, dx: 0, dy: 0, dw: tw, dh: th };
}
