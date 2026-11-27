import {
  ApiProviderAccount,
  Language,
  MeasurementUnit,
  PaperOrientation,
  ThemeMode,
} from '../types/studio';

const PREFS_KEY = 'photo_studio_prefs_v1';
const PROVIDERS_KEY = 'photo_studio_providers_v1';

export interface StudioPreferences {
  language: Language;
  theme: ThemeMode;
  unit: MeasurementUnit;
  defaultDpi: number;
  defaultPaperId: string;
  defaultOrientation: PaperOrientation;
  defaultMarginMm: number;
  defaultSpacingMm: number;
  defaultPresetId: string;
  defaultBackgroundColor: string;
  defaultJpegQuality: number;
  defaultShowGuides: boolean;
  defaultShowMargins: boolean;
  defaultSnapToGrid: boolean;
  defaultIncludeCutMarks: boolean;
  favoriteColors: string[];
  allowPaidOperations: boolean;
  autoFailoverEnabled: boolean;
  autoRemoveBgOnUpload: boolean;
  firebaseSyncEnabled: boolean;
}

export const DEFAULT_PREFERENCES: StudioPreferences = {
  language: 'en',
  theme: 'light',
  unit: 'mm',
  defaultDpi: 300,
  defaultPaperId: 'a4',
  defaultOrientation: 'portrait',
  defaultMarginMm: 10,
  defaultSpacingMm: 4,
  defaultPresetId: 'bd_passport_35x45',
  defaultBackgroundColor: '#FFFFFF',
  defaultJpegQuality: 0.95,
  defaultShowGuides: true,
  defaultShowMargins: true,
  defaultSnapToGrid: true,
  defaultIncludeCutMarks: false,
  favoriteColors: ['#FFFFFF', '#CFE8FF', '#1E64B7', '#16803C', '#E5E7EB', '#374151'],
  allowPaidOperations: false,
  autoFailoverEnabled: true,
  autoRemoveBgOnUpload: false,
  firebaseSyncEnabled: true,
};

export function loadPreferences(): StudioPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<StudioPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      language: parsed.language === 'bn' ? 'bn' : 'en',
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      autoRemoveBgOnUpload: false,
      defaultMarginMm:
        typeof parsed.defaultMarginMm === 'number'
          ? Math.max(0, Math.min(40, parsed.defaultMarginMm))
          : DEFAULT_PREFERENCES.defaultMarginMm,
      defaultSpacingMm:
        typeof parsed.defaultSpacingMm === 'number'
          ? Math.max(0, Math.min(30, parsed.defaultSpacingMm))
          : DEFAULT_PREFERENCES.defaultSpacingMm,
      defaultJpegQuality:
        typeof parsed.defaultJpegQuality === 'number'
          ? Math.max(0.6, Math.min(1, parsed.defaultJpegQuality))
          : DEFAULT_PREFERENCES.defaultJpegQuality,
      favoriteColors:
        Array.isArray(parsed.favoriteColors) && parsed.favoriteColors.length > 0
          ? parsed.favoriteColors
          : DEFAULT_PREFERENCES.favoriteColors,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: StudioPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function createDefaultProviderAccounts(): ApiProviderAccount[] {
  const today = new Date().toISOString().slice(0, 10);
  const month = new Date().toISOString().slice(0, 7);
  return [
    {
      id: 'default_photoroom_1',
      provider: 'photoroom',
      category: 'background_removal',
      accountLabel: 'Photoroom Account 1',
      apiKey: '',
      apiEndpoint: 'https://sdk.photoroom.com/v1/segment',
      priority: 1,
      dailyLimit: 50,
      monthlyLimit: 250,
      manualCreditLimit: null,
      enabled: true,
      billingMode: 'free_only',
      status: 'needs_configuration',
      successfulCalls: 0,
      failedCalls: 0,
      dailyUsage: 0,
      monthlyUsage: 0,
      usageDate: today,
      usageMonth: month,
      verifiedRemainingCredits: null,
      usageSource: 'estimated',
      lastSuccessfulAt: null,
      lastError: null,
      resetDate: null,
    },
    {
      id: 'default_removebg_1',
      provider: 'removebg',
      category: 'background_removal',
      accountLabel: 'remove.bg Account 1',
      apiKey: '',
      apiEndpoint: 'https://api.remove.bg/v1.0/removebg',
      priority: 2,
      dailyLimit: 20,
      monthlyLimit: 50,
      manualCreditLimit: 50,
      enabled: true,
      billingMode: 'free_only',
      status: 'needs_configuration',
      successfulCalls: 0,
      failedCalls: 0,
      dailyUsage: 0,
      monthlyUsage: 0,
      usageDate: today,
      usageMonth: month,
      verifiedRemainingCredits: null,
      usageSource: 'estimated',
      lastSuccessfulAt: null,
      lastError: null,
      resetDate: null,
    },
  ];
}

export function loadProviderAccounts(): ApiProviderAccount[] {
  try {
    const raw = localStorage.getItem(PROVIDERS_KEY);
    if (!raw) return createDefaultProviderAccounts();
    const parsed = JSON.parse(raw) as ApiProviderAccount[];
    if (!Array.isArray(parsed) || parsed.length === 0) return createDefaultProviderAccounts();
    const bgOnly = parsed.filter(
      (a) => a.category === 'background_removal' && a.provider !== 'gemini'
    );
    return bgOnly.length > 0 ? bgOnly : createDefaultProviderAccounts();
  } catch {
    return createDefaultProviderAccounts();
  }
}

export function saveProviderAccounts(accounts: ApiProviderAccount[]): void {
  try {
    localStorage.setItem(PROVIDERS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore
  }
}

/**
 * Strips secret apiKey before syncing non-sensitive provider metadata to Firestore.
 */
export function sanitizeProviderMetadata(account: ApiProviderAccount): Omit<ApiProviderAccount, 'apiKey'> & { hasLocalKey: boolean } {
  const { apiKey, ...rest } = account;
  return {
    ...rest,
    hasLocalKey: Boolean(apiKey && apiKey.trim().length > 0),
  };
}

