import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAspectSafeDrawRect,
  fromMillimeters,
  mmToPixels,
  toMillimeters,
} from './units';
import {
  alignSelectedItems,
  appendItemsToArtboard,
  generateAutoLayout,
  getItemsIntersectingMarquee,
  reorderItemLayer,
  rotateSelectedItemsGroup,
} from './layoutEngine';
import {
  executeWithProviderFailover,
  getEligibleAccountsSorted,
  getEstimatedRemainingCredits,
} from './failoverEngine';
import {
  analyzeImagePixels,
  applyPixelAdjustments,
  DEFAULT_ADJUSTMENTS,
} from './enhancement';
import {
  alignCropRect,
  centerAspectCrop,
  hasTransparentAlphaPixels,
  lockCropRectToAspect,
  nudgeCropRect,
  scaleCropRectCentered,
} from './cropMath';
import {
  computeUpscaledExportDimensions,
  embedJpegDpiMetadata,
  embedPngDpiMetadata,
  enforceMinimumExportDpi,
  upscaleAndSharpenRgba,
} from './upscale';
import { ApiProviderAccount, ArtboardConfig, SizeQuantityBucket } from '../types/studio';

test('unit conversions and DPI pixel math are exact', () => {
  assert.equal(Math.round(toMillimeters(1, 'in')), 25);
  assert.equal(toMillimeters(3.5, 'cm'), 35);
  assert.equal(Math.round(fromMillimeters(25.4, 'in')), 1);
  assert.equal(mmToPixels(25.4, 300), 300);
  assert.equal(mmToPixels(50.8, 300), 600);
});

test('aspect-safe draw rect never distorts proportions', () => {
  // Portrait 3:4 photo (900x1200) into 35x45mm (ratio 0.777)
  const fit = computeAspectSafeDrawRect(900, 1200, 350, 450, 'fit');
  assert.ok(Math.abs(fit.dw / fit.dh - 900 / 1200) < 0.001);

  const fill = computeAspectSafeDrawRect(900, 1200, 350, 450, 'fill');
  assert.ok(Math.abs(fill.sw / fill.sh - 350 / 450) < 0.001);
});

test('multi-size layout places 4 passport + 6 stamp photos on A4 sheet accurately', () => {
  const artboard: ArtboardConfig = {
    paperId: 'a4',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    marginMm: 10,
    spacingMm: 4,
    showGuides: true,
    showMargins: true,
    snapToGrid: true,
    gridSizeMm: 2,
    layoutMode: 'auto',
    paperColor: '#FFFFFF',
  };
  const buckets: SizeQuantityBucket[] = [
    {
      id: 'b1',
      presetId: 'bd_passport_35x45',
      label: 'Passport 35×45mm',
      widthMm: 35,
      heightMm: 45,
      quantity: 4,
      photoAssetId: 'photo_1',
    },
    {
      id: 'b2',
      presetId: 'stamp_22x27',
      label: 'Stamp 22×27mm',
      widthMm: 22,
      heightMm: 27,
      quantity: 6,
      photoAssetId: 'photo_1',
    },
  ];

  const res = generateAutoLayout(buckets, artboard, 'photo_1');
  assert.equal(res.requestedCount, 10);
  assert.equal(res.placedCount, 10);
  assert.equal(res.overflowCount, 0);

  const passports = res.items.filter((i) => i.bucketId === 'b1');
  const stamps = res.items.filter((i) => i.bucketId === 'b2');
  assert.equal(passports.length, 4);
  assert.equal(stamps.length, 6);
  assert.equal(passports[0].widthMm, 35);
  assert.equal(passports[0].heightMm, 45);
  assert.equal(stamps[0].widthMm, 22);
  assert.equal(stamps[0].heightMm, 27);
});

test('group rotation preserves relative spacing and item dimensions', () => {
  const artboard: ArtboardConfig = {
    paperId: '4x6',
    widthMm: 101.6,
    heightMm: 152.4,
    orientation: 'portrait',
    marginMm: 5,
    spacingMm: 4,
    showGuides: true,
    showMargins: true,
    snapToGrid: false,
    gridSizeMm: 2,
    layoutMode: 'auto',
    paperColor: '#FFFFFF',
  };
  const items = generateAutoLayout(
    [{ id: 'b1', presetId: 'p', label: 'P', widthMm: 35, heightMm: 45, quantity: 2, photoAssetId: 'p1' }],
    artboard,
    'p1'
  ).items;

  const dxBefore = items[1].xMm - items[0].xMm;
  const dyBefore = items[1].yMm - items[0].yMm;
  const distBefore = Math.hypot(dxBefore, dyBefore);

  const rotated = rotateSelectedItemsGroup(items, [items[0].id, items[1].id], 90);
  const dxAfter = rotated[1].xMm - rotated[0].xMm;
  const dyAfter = rotated[1].yMm - rotated[0].yMm;
  const distAfter = Math.hypot(dxAfter, dyAfter);

  assert.ok(Math.abs(distBefore - distAfter) < 0.05);
  assert.equal(rotated[0].widthMm, 35);
  assert.equal(rotated[0].heightMm, 45);
  assert.equal(rotated[0].rotationDeg, 90);
  assert.equal(rotated[1].rotationDeg, 90);

  const aligned = alignSelectedItems(rotated, [rotated[0].id], 'center_h', artboard);
  assert.ok(Math.abs(aligned[0].xMm - (101.6 / 2 - 35 / 2)) < 0.1);
});

test('API failover switches from quota-exhausted priority 1 to priority 2 and respects Free-Only', async () => {
  const accounts: ApiProviderAccount[] = [
    {
      id: 'pr1',
      provider: 'photoroom',
      category: 'background_removal',
      accountLabel: 'Photoroom Account 1',
      apiKey: 'test-key-1',
      apiEndpoint: '',
      priority: 1,
      dailyLimit: 50,
      monthlyLimit: 100,
      manualCreditLimit: 100,
      enabled: true,
      billingMode: 'free_only',
      status: 'active',
      successfulCalls: 0,
      failedCalls: 0,
      dailyUsage: 0,
      monthlyUsage: 0,
      usageDate: '2026-11-23',
      usageMonth: '2026-11',
      verifiedRemainingCredits: null,
      usageSource: 'estimated',
      lastSuccessfulAt: null,
      lastError: null,
      resetDate: null,
    },
    {
      id: 'pr2',
      provider: 'photoroom',
      category: 'background_removal',
      accountLabel: 'Photoroom Account 2',
      apiKey: 'test-key-2',
      apiEndpoint: '',
      priority: 2,
      dailyLimit: 50,
      monthlyLimit: 100,
      manualCreditLimit: 100,
      enabled: true,
      billingMode: 'free_only',
      status: 'active',
      successfulCalls: 0,
      failedCalls: 0,
      dailyUsage: 0,
      monthlyUsage: 0,
      usageDate: '2026-11-23',
      usageMonth: '2026-11',
      verifiedRemainingCredits: null,
      usageSource: 'estimated',
      lastSuccessfulAt: null,
      lastError: null,
      resetDate: null,
    },
    {
      id: 'paid1',
      provider: 'removebg',
      category: 'background_removal',
      accountLabel: 'remove.bg Paid',
      apiKey: 'test-key-3',
      apiEndpoint: '',
      priority: 0,
      dailyLimit: 0,
      monthlyLimit: 0,
      manualCreditLimit: null,
      enabled: true,
      billingMode: 'paid_allowed',
      status: 'active',
      successfulCalls: 0,
      failedCalls: 0,
      dailyUsage: 0,
      monthlyUsage: 0,
      usageDate: '2026-11-23',
      usageMonth: '2026-11',
      verifiedRemainingCredits: null,
      usageSource: 'estimated',
      lastSuccessfulAt: null,
      lastError: null,
      resetDate: null,
    },
  ];

  // With allowPaidOperations=false, paid1 (priority 0) must be blocked!
  const eligibleFreeOnly = getEligibleAccountsSorted(
    accounts,
    'background_removal',
    false,
    new Date('2026-11-23T12:00:00Z')
  );
  assert.deepEqual(
    eligibleFreeOnly.map((a) => a.id),
    ['pr1', 'pr2']
  );

  // Simulate pr1 returning quota_exhausted -> pr2 succeeds
  const result = await executeWithProviderFailover(
    accounts,
    'background_removal',
    false,
    async (acc) => {
      if (acc.id === 'pr1') {
        return { ok: false, errorType: 'quota_exhausted', errorMessage: '429 Quota exceeded' };
      }
      return { ok: true, data: 'data:image/png;base64,CUTOUT', reportedRemainingCredits: 48 };
    },
    new Date('2026-11-23T12:00:00Z')
  );

  assert.equal(result.success, true);
  assert.equal(result.usedAccount?.id, 'pr2');
  assert.equal(result.attempts.length, 1);
  assert.equal(result.attempts[0].accountId, 'pr1');

  const updatedPr1 = result.updatedAccounts.find((a) => a.id === 'pr1')!;
  const updatedPr2 = result.updatedAccounts.find((a) => a.id === 'pr2')!;
  assert.equal(updatedPr1.status, 'quota_exhausted');
  assert.equal(updatedPr1.failedCalls, 1);
  assert.equal(updatedPr2.successfulCalls, 1);
  assert.equal(getEstimatedRemainingCredits(updatedPr2).remaining, 48);
  assert.equal(getEstimatedRemainingCredits(updatedPr2).source, 'provider_reported');
});

test('local pixel analysis detects underexposure and preserves transparency alpha', () => {
  const width = 10;
  const height = 10;
  const src = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < src.length; i += 4) {
    src[i] = 40;
    src[i + 1] = 40;
    src[i + 2] = 40;
    src[i + 3] = i === 0 ? 0 : 255; // keep first pixel transparent
  }
  const analysis = analyzeImagePixels(src, width, height);
  assert.equal(analysis.lightingIssue, 'underexposed');

  const dst = new Uint8ClampedArray(src.length);
  applyPixelAdjustments(src, dst, width, height, { ...DEFAULT_ADJUSTMENTS, brightness: 50 });
  assert.equal(dst[3], 0); // transparent alpha preserved
  assert.ok(dst[4] > 40); // opaque pixel brightened
});

test('aspect-locked crop maintains exact Passport/Stamp proportions and detects PNG alpha', () => {
  // Landscape 1600x1200 image cropped for 35x45mm Bangladesh Passport
  const centered = centerAspectCrop(1600, 1200, 35, 45, 0.9);
  const pixelAspect = (centered.width * 1600) / (centered.height * 1200);
  assert.ok(Math.abs(pixelAspect - 35 / 45) < 0.005);

  // Locking arbitrary drag rectangle to Stamp 22x27mm proportions
  const locked = lockCropRectToAspect(
    { x: 0.2, y: 0.1, width: 0.7, height: 0.3 },
    1200,
    1600,
    22,
    27,
    true,
    'top-left'
  );
  const lockedPixelAspect = (locked.width * 1200) / (locked.height * 1600);
  assert.ok(Math.abs(lockedPixelAspect - 22 / 27) < 0.005);
  assert.ok(locked.x + locked.width <= 1.0001);
  assert.ok(locked.y + locked.height <= 1.0001);

  // Detect transparent PNG vs opaque JPEG buffer
  const transparentBuf = new Uint8ClampedArray(20 * 20 * 4);
  for (let i = 0; i < transparentBuf.length; i += 4) {
    transparentBuf[i + 3] = i < 400 ? 0 : 255;
  }
  assert.equal(hasTransparentAlphaPixels(transparentBuf, 20, 20), true);

  const opaqueBuf = new Uint8ClampedArray(20 * 20 * 4);
  for (let i = 0; i < opaqueBuf.length; i += 4) {
    opaqueBuf[i + 3] = 255;
  }
  assert.equal(hasTransparentAlphaPixels(opaqueBuf, 20, 20), false);
});

test('crop alignment, directional nudge, centered scaling, and marquee selection work accurately', () => {
  const baseCrop = { x: 0.2, y: 0.25, width: 0.5, height: 0.4 };

  assert.equal(alignCropRect(baseCrop, 'left').x, 0);
  assert.equal(alignCropRect(baseCrop, 'right').x, 0.5);
  assert.equal(alignCropRect(baseCrop, 'center_h').x, 0.25);
  assert.equal(alignCropRect(baseCrop, 'top').y, 0);
  assert.equal(alignCropRect(baseCrop, 'bottom').y, 0.6);
  assert.equal(alignCropRect(baseCrop, 'center_v').y, 0.3);

  const nudgedRight = nudgeCropRect(baseCrop, 0.4, 0);
  assert.equal(nudgedRight.x, 0.5); // clamped cleanly at 1 - width

  const nudgedUpLeft = nudgeCropRect(baseCrop, -0.5, -0.5);
  assert.equal(nudgedUpLeft.x, 0);
  assert.equal(nudgedUpLeft.y, 0);

  const scaled = scaleCropRectCentered(baseCrop, 0.6, 1200, 1600, 35, 45, true);
  const scaledAspect = (scaled.width * 1200) / (scaled.height * 1600);
  assert.ok(Math.abs(scaledAspect - 35 / 45) < 0.005);

  const placed = generateAutoLayout(
    [{ id: 'b1', presetId: 'bd_passport_35x45', label: 'P', widthMm: 35, heightMm: 45, quantity: 4, photoAssetId: 'a1' }],
    {
      paperId: 'a4',
      widthMm: 210,
      heightMm: 297,
      orientation: 'portrait',
      marginMm: 10,
      spacingMm: 4,
      showGuides: true,
      showMargins: true,
      snapToGrid: false,
      gridSizeMm: 2,
      layoutMode: 'auto',
      paperColor: '#FFFFFF',
    },
    'a1'
  ).items;

  // Marquee spanning first 2 photos (x=10..80, y=10..55)
  const hitTwo = getItemsIntersectingMarquee(placed, { x1Mm: 8, y1Mm: 8, x2Mm: 60, y2Mm: 50 });
  assert.equal(hitTwo.length, 2);

  // Marquee spanning all 4 photos
  const hitAll = getItemsIntersectingMarquee(placed, { x1Mm: 5, y1Mm: 5, x2Mm: 180, y2Mm: 70 });
  assert.equal(hitAll.length, 4);
});

test('appendItemsToArtboard adds independent multi-person items without overwriting existing objects', () => {
  const artboard: ArtboardConfig = {
    paperId: 'a4',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    marginMm: 10,
    spacingMm: 4,
    showGuides: true,
    showMargins: true,
    snapToGrid: false,
    gridSizeMm: 2,
    layoutMode: 'auto',
    paperColor: '#FFFFFF',
  };

  const initial = appendItemsToArtboard(
    [],
    [{ photoAssetId: 'person_a', label: '35×45mm', widthMm: 35, heightMm: 45 }],
    artboard
  );
  assert.equal(initial.items.length, 1);
  assert.equal(initial.added[0].photoAssetId, 'person_a');

  const second = appendItemsToArtboard(
    initial.items,
    [
      { photoAssetId: 'person_b', label: '35×45mm', widthMm: 35, heightMm: 45 },
      { photoAssetId: 'person_c', label: '22×27mm', widthMm: 22, heightMm: 27 },
    ],
    artboard
  );
  assert.equal(second.items.length, 3);
  assert.equal(second.added.length, 2);
  // Existing person_a item kept exact position & id
  assert.equal(second.items[0].id, initial.items[0].id);
  assert.equal(second.items[0].xMm, initial.items[0].xMm);
  assert.equal(second.items[0].yMm, initial.items[0].yMm);
  // New person_b does not overlap person_a
  const a = second.items[0];
  const b = second.items[1];
  const overlaps =
    b.xMm < a.xMm + a.widthMm &&
    b.xMm + b.widthMm > a.xMm &&
    b.yMm < a.yMm + a.heightMm &&
    b.yMm + b.heightMm > a.yMm;
  assert.equal(overlaps, false);

  // Drop point placement clamps cleanly inside paper bounds
  const dropped = appendItemsToArtboard(
    second.items,
    [{ photoAssetId: 'person_d', label: '35×45mm', widthMm: 35, heightMm: 45 }],
    artboard,
    { xMm: 120, yMm: 160 }
  );
  assert.equal(dropped.items.length, 4);
  assert.ok(dropped.added[0].xMm >= 95 && dropped.added[0].xMm <= 125);
});

test('reorderItemLayer shifts zIndex forward, backward, front, and back cleanly', () => {
  const artboard: ArtboardConfig = {
    paperId: 'a4',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    marginMm: 10,
    spacingMm: 4,
    showGuides: true,
    showMargins: true,
    snapToGrid: false,
    gridSizeMm: 2,
    layoutMode: 'auto',
    paperColor: '#FFFFFF',
  };
  const items = appendItemsToArtboard(
    [],
    [
      { photoAssetId: 'a', label: 'A', widthMm: 35, heightMm: 45 },
      { photoAssetId: 'b', label: 'B', widthMm: 35, heightMm: 45 },
      { photoAssetId: 'c', label: 'C', widthMm: 35, heightMm: 45 },
    ],
    artboard
  ).items;

  const forward = reorderItemLayer(items, [items[0].id], 'forward');
  assert.ok(
    forward.find((i) => i.id === items[0].id)!.zIndex >
      forward.find((i) => i.id === items[1].id)!.zIndex
  );

  const toBack = reorderItemLayer(forward, [items[2].id], 'back');
  assert.equal(toBack.find((i) => i.id === items[2].id)!.zIndex, 1);
});

test('enforceMinimumExportDpi and computeUpscaledExportDimensions meet Passport and Stamp specs', () => {
  assert.equal(enforceMinimumExportDpi(72), 300);
  assert.equal(enforceMinimumExportDpi(150), 300);
  assert.equal(enforceMinimumExportDpi(200), 300);
  assert.equal(enforceMinimumExportDpi(300), 300);
  assert.equal(enforceMinimumExportDpi(350), 350);
  assert.equal(enforceMinimumExportDpi(600), 600);

  // Passport 35x45mm -> ~2400x3000 class preserving exact 35:45 aspect ratio
  const passport = computeUpscaledExportDimensions({
    widthMm: 35,
    heightMm: 45,
    requestedDpi: 150,
    presetId: 'bd_passport_35x45',
  });
  assert.equal(passport.effectiveDpi, 300);
  assert.equal(passport.widthPx, 2400);
  assert.equal(passport.heightPx, 3086);
  assert.ok(Math.abs(passport.widthPx / passport.heightPx - 35 / 45) < 0.001);
  assert.equal(passport.category, 'passport');
  assert.equal(passport.upscaleApplied, true);

  // 40x50mm Passport -> exact 2400x3000
  const passport40x50 = computeUpscaledExportDimensions({
    widthMm: 40,
    heightMm: 50,
    requestedDpi: 300,
    presetId: 'bd_passport_40x50',
  });
  assert.equal(passport40x50.widthPx, 2400);
  assert.equal(passport40x50.heightPx, 3000);

  // Stamp 20x25mm -> exact 1200x1500
  const stamp = computeUpscaledExportDimensions({
    widthMm: 20,
    heightMm: 25,
    requestedDpi: 150,
    presetId: 'stamp_20x25',
  });
  assert.equal(stamp.effectiveDpi, 300);
  assert.equal(stamp.widthPx, 1200);
  assert.equal(stamp.heightPx, 1500);
  assert.equal(stamp.category, 'stamp');

  // Stamp 22x27mm -> 1222x1500 preserving exact 22:27 aspect ratio
  const stamp22x27 = computeUpscaledExportDimensions({
    widthMm: 22,
    heightMm: 27,
    requestedDpi: 300,
    presetId: 'stamp_22x27',
  });
  assert.equal(stamp22x27.widthPx, 1222);
  assert.equal(stamp22x27.heightPx, 1500);
  assert.ok(Math.abs(stamp22x27.widthPx / stamp22x27.heightPx - 22 / 27) < 0.001);
});

test('upscaleAndSharpenRgba preserves transparent alpha and crisp edges while upscaling', () => {
  const srcW = 8;
  const srcH = 8;
  const src = new Uint8ClampedArray(srcW * srcH * 4);
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      const idx = (y * srcW + x) * 4;
      if (x < 2 || y < 2) {
        // Transparent background border (black RGB with alpha 0 to catch premultiplied bleeding)
        src[idx] = 0;
        src[idx + 1] = 0;
        src[idx + 2] = 0;
        src[idx + 3] = 0;
      } else {
        // High-contrast bright foreground step edge
        src[idx] = x >= 5 ? 240 : 80;
        src[idx + 1] = x >= 5 ? 240 : 120;
        src[idx + 2] = x >= 5 ? 240 : 200;
        src[idx + 3] = 255;
      }
    }
  }

  const dstW = 24;
  const dstH = 24;
  const upscaled = upscaleAndSharpenRgba(src, srcW, srcH, dstW, dstH);
  assert.equal(upscaled.length, dstW * dstH * 4);
  // Top-left transparent corner must stay completely transparent
  assert.equal(upscaled[3], 0);
  // Interior right opaque pixel must stay bright opaque
  const innerIdx = (18 * dstW + 20) * 4;
  assert.equal(upscaled[innerIdx + 3], 255);
  assert.ok(upscaled[innerIdx] >= 220);
});

test('embedPngDpiMetadata and embedJpegDpiMetadata write valid 300 DPI headers', () => {
  // Minimal fake PNG header + 25-byte IHDR + trailing bytes
  const fakePng = new Uint8Array(45);
  fakePng.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  const stampedPng = embedPngDpiMetadata(fakePng, 300);
  assert.equal(stampedPng.length, fakePng.length + 21);
  assert.equal(String.fromCharCode(...stampedPng.slice(37, 41)), 'pHYs');
  const dvPng = new DataView(stampedPng.buffer, stampedPng.byteOffset, stampedPng.byteLength);
  assert.equal(dvPng.getUint32(41, false), 11811); // 300 DPI in px/meter
  assert.equal(dvPng.getUint32(45, false), 11811);
  assert.equal(stampedPng[49], 1); // meters unit

  // Minimal fake JPEG JFIF header
  const fakeJpeg = new Uint8Array(24);
  fakeJpeg.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01], 0);
  const stampedJpeg = embedJpegDpiMetadata(fakeJpeg, 300);
  assert.equal(stampedJpeg[13], 1); // DPI units
  const dvJpeg = new DataView(stampedJpeg.buffer, stampedJpeg.byteOffset, stampedJpeg.byteLength);
  assert.equal(dvJpeg.getUint16(14, false), 300);
  assert.equal(dvJpeg.getUint16(16, false), 300);
});



