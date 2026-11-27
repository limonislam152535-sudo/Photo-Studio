import { ArtboardConfig, ArtboardItem, SizeQuantityBucket } from '../types/studio';
import { getOrientedPaperDimensions } from './units';

export interface LayoutResult {
  items: ArtboardItem[];
  placedCount: number;
  requestedCount: number;
  overflowCount: number;
}

/**
 * Automatically packs multiple photo size buckets with requested quantities onto the physical artboard.
 * Respects paper margins, image spacing, and exact physical photo dimensions without resizing photos.
 */
export function generateAutoLayout(
  buckets: SizeQuantityBucket[],
  artboard: ArtboardConfig,
  fallbackPhotoAssetId: string | null
): LayoutResult {
  const { widthMm: paperW, heightMm: paperH } = getOrientedPaperDimensions(
    artboard.widthMm,
    artboard.heightMm,
    artboard.orientation
  );

  const margin = Math.max(0, artboard.marginMm);
  const spacing = Math.max(0, artboard.spacingMm);
  const printableW = Math.max(10, paperW - margin * 2);
  const printableH = Math.max(10, paperH - margin * 2);

  // Build ordered queue of individual copies across all size buckets
  const requestedItems: Array<{
    bucketId: string;
    label: string;
    widthMm: number;
    heightMm: number;
    photoAssetId: string;
  }> = [];

  for (const bucket of buckets) {
    const qty = Math.max(0, Math.floor(bucket.quantity));
    const assetId = bucket.photoAssetId || fallbackPhotoAssetId;
    if (!assetId || qty <= 0) continue;
    for (let i = 0; i < qty; i++) {
      requestedItems.push({
        bucketId: bucket.id,
        label: bucket.label,
        widthMm: bucket.widthMm,
        heightMm: bucket.heightMm,
        photoAssetId: assetId,
      });
    }
  }

  const placed: ArtboardItem[] = [];
  let cursorX = margin;
  let cursorY = margin;
  let currentRowHeight = 0;
  let overflowCount = 0;

  for (let idx = 0; idx < requestedItems.length; idx++) {
    const req = requestedItems[idx];
    const itemW = req.widthMm;
    const itemH = req.heightMm;

    // Check if fits on current row
    if (cursorX > margin && cursorX + itemW > margin + printableW + 0.01) {
      cursorX = margin;
      cursorY += currentRowHeight + spacing;
      currentRowHeight = 0;
    }

    // Check if fits vertically inside printable height
    if (cursorY + itemH > margin + printableH + 0.01) {
      overflowCount++;
      continue;
    }

    // Also skip if item itself is wider than printable area
    if (itemW > printableW + 0.01) {
      overflowCount++;
      continue;
    }

    placed.push({
      id: `item_${req.bucketId}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
      photoAssetId: req.photoAssetId,
      bucketId: req.bucketId,
      label: req.label,
      xMm: Number(cursorX.toFixed(2)),
      yMm: Number(cursorY.toFixed(2)),
      widthMm: itemW,
      heightMm: itemH,
      rotationDeg: 0,
      zIndex: idx + 1,
    });

    cursorX += itemW + spacing;
    currentRowHeight = Math.max(currentRowHeight, itemH);
  }

  // If equal_spacing mode and items fit, center the grid horizontally inside margins
  if (artboard.layoutMode === 'equal_spacing' && placed.length > 0) {
    const minX = Math.min(...placed.map((p) => p.xMm));
    const maxX = Math.max(...placed.map((p) => p.xMm + p.widthMm));
    const usedW = maxX - minX;
    const shiftX = (printableW - usedW) / 2;
    if (shiftX > 0) {
      for (const p of placed) {
        p.xMm = Number((p.xMm + shiftX).toFixed(2));
      }
    }
  }

  return {
    items: placed,
    placedCount: placed.length,
    requestedCount: requestedItems.length,
    overflowCount,
  };
}

export function snapCoordinateMm(valueMm: number, gridSizeMm: number, enabled: boolean): number {
  if (!enabled || gridSizeMm <= 0) return Number(valueMm.toFixed(2));
  return Number((Math.round(valueMm / gridSizeMm) * gridSizeMm).toFixed(2));
}

export type AlignmentType = 'left' | 'center_h' | 'right' | 'top' | 'center_v' | 'bottom';

export function alignSelectedItems(
  items: ArtboardItem[],
  selectedIds: string[],
  alignment: AlignmentType,
  artboard: ArtboardConfig
): ArtboardItem[] {
  if (selectedIds.length === 0) return items;
  const selected = items.filter((it) => selectedIds.includes(it.id));
  if (selected.length === 0) return items;

  const { widthMm: paperW, heightMm: paperH } = getOrientedPaperDimensions(
    artboard.widthMm,
    artboard.heightMm,
    artboard.orientation
  );

  // If 1 item selected, align relative to paper; if >1 selected, align relative to selection bounds
  const usePaper = selected.length === 1;
  const refMinX = usePaper ? artboard.marginMm : Math.min(...selected.map((s) => s.xMm));
  const refMaxX = usePaper ? paperW - artboard.marginMm : Math.max(...selected.map((s) => s.xMm + s.widthMm));
  const refMinY = usePaper ? artboard.marginMm : Math.min(...selected.map((s) => s.yMm));
  const refMaxY = usePaper ? paperH - artboard.marginMm : Math.max(...selected.map((s) => s.yMm + s.heightMm));
  const refCenterX = (refMinX + refMaxX) / 2;
  const refCenterY = (refMinY + refMaxY) / 2;

  return items.map((item) => {
    if (!selectedIds.includes(item.id)) return item;
    switch (alignment) {
      case 'left':
        return { ...item, xMm: Number(refMinX.toFixed(2)) };
      case 'center_h':
        return { ...item, xMm: Number((refCenterX - item.widthMm / 2).toFixed(2)) };
      case 'right':
        return { ...item, xMm: Number((refMaxX - item.widthMm).toFixed(2)) };
      case 'top':
        return { ...item, yMm: Number(refMinY.toFixed(2)) };
      case 'center_v':
        return { ...item, yMm: Number((refCenterY - item.heightMm / 2).toFixed(2)) };
      case 'bottom':
        return { ...item, yMm: Number((refMaxY - item.heightMm).toFixed(2)) };
    }
  });
}

export function distributeSelectedItems(
  items: ArtboardItem[],
  selectedIds: string[],
  axis: 'horizontal' | 'vertical'
): ArtboardItem[] {
  if (selectedIds.length < 3) return items;
  const selected = items
    .filter((it) => selectedIds.includes(it.id))
    .sort((a, b) => (axis === 'horizontal' ? a.xMm - b.xMm : a.yMm - b.yMm));

  const first = selected[0];
  const last = selected[selected.length - 1];

  const updates = new Map<string, Partial<ArtboardItem>>();
  if (axis === 'horizontal') {
    const totalSpan = last.xMm + last.widthMm - first.xMm;
    const sumWidths = selected.reduce((acc, it) => acc + it.widthMm, 0);
    const gap = (totalSpan - sumWidths) / (selected.length - 1);
    let cursor = first.xMm;
    for (const it of selected) {
      updates.set(it.id, { xMm: Number(cursor.toFixed(2)) });
      cursor += it.widthMm + gap;
    }
  } else {
    const totalSpan = last.yMm + last.heightMm - first.yMm;
    const sumHeights = selected.reduce((acc, it) => acc + it.heightMm, 0);
    const gap = (totalSpan - sumHeights) / (selected.length - 1);
    let cursor = first.yMm;
    for (const it of selected) {
      updates.set(it.id, { yMm: Number(cursor.toFixed(2)) });
      cursor += it.heightMm + gap;
    }
  }

  return items.map((it) => {
    const patch = updates.get(it.id);
    return patch ? { ...it, ...patch } : it;
  });
}

/**
 * Rotates all selected items together around their shared group centroid,
 * preserving relative positions and exact item dimensions (never distorting photos).
 */
export function rotateSelectedItemsGroup(
  items: ArtboardItem[],
  selectedIds: string[],
  deltaDeg: number
): ArtboardItem[] {
  const selected = items.filter((it) => selectedIds.includes(it.id));
  if (selected.length === 0) return items;

  if (selected.length === 1) {
    const target = selected[0];
    return items.map((it) =>
      it.id === target.id
        ? { ...it, rotationDeg: Number(((it.rotationDeg + deltaDeg) % 360).toFixed(2)) }
        : it
    );
  }

  // Group centroid computed from centers of selected items
  const centers = selected.map((it) => ({
    id: it.id,
    cx: it.xMm + it.widthMm / 2,
    cy: it.yMm + it.heightMm / 2,
  }));
  const groupCx = centers.reduce((sum, c) => sum + c.cx, 0) / centers.length;
  const groupCy = centers.reduce((sum, c) => sum + c.cy, 0) / centers.length;

  const rad = (deltaDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return items.map((it) => {
    if (!selectedIds.includes(it.id)) return it;
    const cx = it.xMm + it.widthMm / 2;
    const cy = it.yMm + it.heightMm / 2;
    const dx = cx - groupCx;
    const dy = cy - groupCy;
    const newCx = groupCx + dx * cos - dy * sin;
    const newCy = groupCy + dx * sin + dy * cos;
    return {
      ...it,
      xMm: Number((newCx - it.widthMm / 2).toFixed(2)),
      yMm: Number((newCy - it.heightMm / 2).toFixed(2)),
      rotationDeg: Number(((it.rotationDeg + deltaDeg) % 360).toFixed(2)),
    };
  });
}

export interface MarqueeRectMm {
  x1Mm: number;
  y1Mm: number;
  x2Mm: number;
  y2Mm: number;
}

/**
 * Returns IDs of all placed artboard items intersecting the given marquee selection rectangle (in paper mm).
 */
export function getItemsIntersectingMarquee(
  items: ArtboardItem[],
  rect: MarqueeRectMm
): string[] {
  const minX = Math.min(rect.x1Mm, rect.x2Mm);
  const maxX = Math.max(rect.x1Mm, rect.x2Mm);
  const minY = Math.min(rect.y1Mm, rect.y2Mm);
  const maxY = Math.max(rect.y1Mm, rect.y2Mm);

  return items
    .filter((it) => {
      const ix1 = it.xMm;
      const iy1 = it.yMm;
      const ix2 = it.xMm + it.widthMm;
      const iy2 = it.yMm + it.heightMm;
      return ix1 <= maxX && ix2 >= minX && iy1 <= maxY && iy2 >= minY;
    })
    .map((it) => it.id);
}

export interface AppendItemEntry {
  photoAssetId: string;
  bucketId?: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

/**
 * Appends new independent image items onto an existing artboard without modifying or removing existing items.
 * Finds non-overlapping grid slots starting near dropPointMm (when provided) or after existing items.
 */
export function appendItemsToArtboard(
  existingItems: ArtboardItem[],
  entries: AppendItemEntry[],
  artboard: ArtboardConfig,
  dropPointMm?: { xMm: number; yMm: number }
): { items: ArtboardItem[]; added: ArtboardItem[] } {
  if (entries.length === 0) return { items: existingItems, added: [] };

  const { widthMm: paperW, heightMm: paperH } = getOrientedPaperDimensions(
    artboard.widthMm,
    artboard.heightMm,
    artboard.orientation
  );
  const margin = Math.max(0, artboard.marginMm);
  const spacing = Math.max(2, artboard.spacingMm);
  const maxZ = existingItems.reduce((m, it) => Math.max(m, it.zIndex), 0);

  const occupied: Array<{ x1: number; y1: number; x2: number; y2: number }> = existingItems.map((it) => ({
    x1: it.xMm,
    y1: it.yMm,
    x2: it.xMm + it.widthMm,
    y2: it.yMm + it.heightMm,
  }));

  const overlapsAny = (x: number, y: number, w: number, h: number) =>
    occupied.some(
      (b) => x < b.x2 + 0.5 && x + w + 0.5 > b.x1 && y < b.y2 + 0.5 && y + h + 0.5 > b.y1
    );

  const findFreeSlot = (w: number, h: number, idx: number): { xMm: number; yMm: number } => {
    if (dropPointMm && idx === 0) {
      const clampedX = Math.max(margin, Math.min(Math.max(margin, paperW - margin - w), dropPointMm.xMm - w / 2));
      const clampedY = Math.max(margin, Math.min(Math.max(margin, paperH - margin - h), dropPointMm.yMm - h / 2));
      if (!overlapsAny(clampedX, clampedY, w, h)) {
        return { xMm: Number(clampedX.toFixed(2)), yMm: Number(clampedY.toFixed(2)) };
      }
    }

    const stepX = Math.max(5, w + spacing);
    const stepY = Math.max(5, h + spacing);
    const maxX = Math.max(margin, paperW - margin - w);
    const maxY = Math.max(margin, paperH - margin - h);

    for (let y = margin; y <= maxY + 0.01; y += stepY) {
      for (let x = margin; x <= maxX + 0.01; x += stepX) {
        if (!overlapsAny(x, y, w, h)) {
          return { xMm: Number(x.toFixed(2)), yMm: Number(y.toFixed(2)) };
        }
      }
    }

    // Fallback cascaded offset inside printable bounds if paper is already full
    const offset = ((existingItems.length + idx) % 8) * 6;
    const fx = Math.min(maxX, margin + offset);
    const fy = Math.min(maxY, margin + offset);
    return { xMm: Number(fx.toFixed(2)), yMm: Number(fy.toFixed(2)) };
  };

  const added: ArtboardItem[] = entries.map((entry, idx) => {
    const pos = findFreeSlot(entry.widthMm, entry.heightMm, idx);
    occupied.push({
      x1: pos.xMm,
      y1: pos.yMm,
      x2: pos.xMm + entry.widthMm,
      y2: pos.yMm + entry.heightMm,
    });
    return {
      id: `item_obj_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
      photoAssetId: entry.photoAssetId,
      bucketId: entry.bucketId,
      label: entry.label,
      xMm: pos.xMm,
      yMm: pos.yMm,
      widthMm: entry.widthMm,
      heightMm: entry.heightMm,
      rotationDeg: 0,
      zIndex: maxZ + idx + 1,
      scale: 1,
    };
  });

  return {
    items: [...existingItems, ...added],
    added,
  };
}

export type LayerDirection = 'forward' | 'backward' | 'front' | 'back';

/**
 * Adjusts zIndex layer ordering for selected ArtboardItem(s) cleanly and deterministically.
 */
export function reorderItemLayer(
  items: ArtboardItem[],
  selectedIds: string[],
  direction: LayerDirection
): ArtboardItem[] {
  if (selectedIds.length === 0 || items.length < 2) return items;
  const selSet = new Set(selectedIds);
  const ordered = [...items].sort((a, b) => a.zIndex - b.zIndex);

  if (direction === 'front') {
    const rest = ordered.filter((it) => !selSet.has(it.id));
    const sel = ordered.filter((it) => selSet.has(it.id));
    return [...rest, ...sel].map((it, i) => ({ ...it, zIndex: i + 1 }));
  }

  if (direction === 'back') {
    const sel = ordered.filter((it) => selSet.has(it.id));
    const rest = ordered.filter((it) => !selSet.has(it.id));
    return [...sel, ...rest].map((it, i) => ({ ...it, zIndex: i + 1 }));
  }

  const nextOrder = [...ordered];
  if (direction === 'forward') {
    for (let i = nextOrder.length - 2; i >= 0; i--) {
      if (selSet.has(nextOrder[i].id) && !selSet.has(nextOrder[i + 1].id)) {
        const tmp = nextOrder[i];
        nextOrder[i] = nextOrder[i + 1];
        nextOrder[i + 1] = tmp;
      }
    }
  } else {
    for (let i = 1; i < nextOrder.length; i++) {
      if (selSet.has(nextOrder[i].id) && !selSet.has(nextOrder[i - 1].id)) {
        const tmp = nextOrder[i];
        nextOrder[i] = nextOrder[i - 1];
        nextOrder[i - 1] = tmp;
      }
    }
  }

  return nextOrder.map((it, i) => ({ ...it, zIndex: i + 1 }));
}
