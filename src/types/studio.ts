export type Language = 'en' | 'bn';
export type ThemeMode = 'light' | 'dark';
export type MeasurementUnit = 'mm' | 'cm' | 'in' | 'px';
export type PaperOrientation = 'portrait' | 'landscape';
export type PhotoFitMode = 'fit' | 'fill' | 'crop' | 'manual';
export type WorkingMode = 'single' | 'batch';
export type LayoutMode = 'auto' | 'manual' | 'grid' | 'equal_spacing';
export type CanvasTool = 'select' | 'crop' | 'pan' | 'zoom' | 'eyedropper';

export interface ImageAdjustments {
  brightness: number; // -100 to +100
  contrast: number; // -100 to +100
  exposure: number; // -100 to +100
  highlights: number; // -100 to +100
  shadows: number; // -100 to +100
  saturation: number; // -100 to +100
  temperature: number; // -100 to +100
  tint: number; // -100 to +100
  sharpness: number; // 0 to 100
  noiseReduction: number; // 0 to 100
  tiltAngle: number; // -15 to +15 degrees
  rotation90: 0 | 90 | 180 | 270;
}

export interface CropRect {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
}

export interface ImageAnalysis {
  width: number;
  height: number;
  aspectRatio: number;
  orientation: 'portrait' | 'landscape' | 'square';
  estimatedTiltDeg: number;
  meanLuminance: number; // 0..255
  contrastSpread: number; // 0..128
  lightingIssue: 'none' | 'underexposed' | 'overexposed' | 'low_contrast';
  needsStraighten: boolean;
}

export interface StudioPhotoAsset {
  id: string;
  fileName: string;
  originalDataUrl: string;
  cutoutDataUrl: string | null; // Transparent PNG after BG removal
  clothingEditedDataUrl: string | null; // Optional AI clothing replacement output
  activeSourceType: 'original' | 'cutout' | 'clothing_edited';
  backgroundColor: string; // e.g. '#FFFFFF'
  widthPx: number;
  heightPx: number;
  adjustments: ImageAdjustments;
  fitMode: PhotoFitMode;
  cropRect: CropRect;
  panOffset: { x: number; y: number; scale: number };
  analysis: ImageAnalysis | null;
  processingStatus: 'ready' | 'analyzing' | 'removing_bg' | 'editing_clothing' | 'error';
  processingError?: string;
  hasExistingTransparency?: boolean;
  savedLibraryId?: string;
  createdAt: number;
}

export interface PhotoSizePreset {
  id: string;
  nameKey: string;
  customLabel?: string;
  category: 'passport' | 'stamp' | 'studio' | 'custom';
  widthMm: number;
  heightMm: number;
  regionNote?: string;
  configurableNote?: string;
}

export interface SizeQuantityBucket {
  id: string;
  presetId: string;
  label: string;
  widthMm: number;
  heightMm: number;
  quantity: number;
  photoAssetId: string | null;
}

export interface PaperPreset {
  id: string;
  nameKey: string;
  widthMm: number;
  heightMm: number;
}

export interface ArtboardConfig {
  paperId: string;
  widthMm: number;
  heightMm: number;
  orientation: PaperOrientation;
  marginMm: number;
  spacingMm: number;
  showGuides: boolean;
  showMargins: boolean;
  snapToGrid: boolean;
  gridSizeMm: number;
  layoutMode: LayoutMode;
  paperColor: string;
}

export interface ArtboardItem {
  id: string;
  photoAssetId: string;
  bucketId?: string;
  label: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number; // arbitrary rotation angle
  zIndex: number;
  cropRect?: CropRect;
  fitMode?: PhotoFitMode;
  scale?: number;
}

export type ProviderCategory = 'background_removal' | 'ai_editing';
export type ProviderVendor = 'photoroom' | 'removebg' | 'clipdrop' | 'gemini' | 'custom';
export type ProviderStatus =
  | 'active'
  | 'disabled'
  | 'quota_exhausted'
  | 'temporarily_unavailable'
  | 'auth_error'
  | 'connection_error'
  | 'needs_configuration';

export interface ApiProviderAccount {
  id: string;
  provider: ProviderVendor;
  category: ProviderCategory;
  accountLabel: string;
  apiKey: string; // Kept strictly local unless explicitly omitted in Firestore sync
  apiEndpoint: string;
  model?: string;
  priority: number;
  dailyLimit: number;
  monthlyLimit: number;
  manualCreditLimit: number | null;
  enabled: boolean;
  billingMode: 'free_only' | 'paid_allowed';
  status: ProviderStatus;
  successfulCalls: number;
  failedCalls: number;
  dailyUsage: number;
  monthlyUsage: number;
  usageDate: string; // YYYY-MM-DD
  usageMonth: string; // YYYY-MM
  verifiedRemainingCredits: number | null;
  usageSource: 'estimated' | 'provider_reported';
  lastSuccessfulAt: string | null;
  lastError: string | null;
  resetDate: string | null;
}

export interface SavedLibraryPhoto {
  id: string;
  referenceName: string;
  fileName: string;
  originalDataUrl: string;
  cutoutDataUrl: string | null;
  clothingEditedDataUrl: string | null;
  backgroundColor: string;
  widthPx: number;
  heightPx: number;
  adjustments: ImageAdjustments;
  hasTransparentCutout: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StudioProjectRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  artboard: ArtboardConfig;
  buckets: SizeQuantityBucket[];
  items: ArtboardItem[];
  photoAssetIds: string[];
  primaryBackground: string;
  thumbnailDataUrl?: string;
}

export interface ProcessingHistoryEntry {
  id: string;
  projectId?: string;
  imageName: string;
  date: number;
  backgroundUsed: string;
  photoSize: string;
  quantity: number;
  exportType: 'PDF' | 'JPEG_ZIP' | 'JPEG_SHEET' | 'PNG_SHEET' | 'SINGLE_IMAGE' | 'PRINT' | 'EDIT' | 'BG_REMOVE' | 'AI_CLOTHING';
  status: 'completed' | 'failed' | 'cancelled';
  providerUsed?: string;
  notes?: string;
}

export interface BatchTaskItem {
  id: string;
  photoAssetId: string;
  fileName: string;
  status: 'queued' | 'processing' | 'paused' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  operation: 'enhance' | 'bg_remove' | 'layout';
  error?: string;
}

export interface ExportOptions {
  dpi: number;
  jpegQuality: number; // 0.5 to 1.0
  includeCutMarks: boolean;
  individualFormat?: 'jpeg' | 'png';
  presetId?: string;
}
