import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  Languages,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ApiProviderAccount,
  Language,
  MeasurementUnit,
  PaperOrientation,
  ProviderVendor,
  ThemeMode,
} from '../types/studio';
import { t } from '../i18n/translations';
import { StudioPreferences } from '../services/preferences';
import {
  executeWithProviderFailover,
  getEstimatedRemainingCredits,
  getMonthKey,
  getTodayKey,
} from '../core/failoverEngine';
import { PAPER_PRESETS, PHOTO_SIZE_PRESETS } from '../core/units';
import { estimateStorageUsage } from '../services/localDb';
import { safeReadApiJson } from '../services/imageProcessor';

type SettingsSectionId =
  | 'general'
  | 'language'
  | 'appearance'
  | 'bg_api'
  | 'usage_limits'
  | 'priority'
  | 'failover'
  | 'backup';

interface FullScreenSettingsProps {
  preferences: StudioPreferences;
  accounts: ApiProviderAccount[];
  libraryCount: number;
  projectsCount: number;
  onUpdatePreferences: (patch: Partial<StudioPreferences>) => void;
  onApplyDefaultsToCurrentSheet: () => void;
  onResetFactoryDefaults: () => void;
  onUpdateAccounts: (accounts: ApiProviderAccount[]) => void;
  onExportFullBackup: () => void;
  onImportFullBackup: (file: File) => Promise<void>;
  onClearLocalCache: () => Promise<void>;
  onBackToStudio: () => void;
}

function defaultEndpointForVendor(vendor: ProviderVendor): string {
  switch (vendor) {
    case 'photoroom':
      return 'https://sdk.photoroom.com/v1/segment';
    case 'removebg':
      return 'https://api.remove.bg/v1.0/removebg';
    case 'clipdrop':
      return 'https://clipdrop-api.co/remove-background/v1';
    default:
      return '';
  }
}

const PROVIDER_API_PAGES: Record<
  Exclude<ProviderVendor, 'gemini'>,
  { label: string; url: string; subtitleEn: string; subtitleBn: string }
> = {
  photoroom: {
    label: 'Photoroom API',
    url: 'https://app.photoroom.com/api-dashboard',
    subtitleEn: 'app.photoroom.com/api-dashboard',
    subtitleBn: 'app.photoroom.com/api-dashboard',
  },
  removebg: {
    label: 'remove.bg API',
    url: 'https://www.remove.bg/dashboard#api-key',
    subtitleEn: 'remove.bg/dashboard#api-key',
    subtitleBn: 'remove.bg/dashboard#api-key',
  },
  clipdrop: {
    label: 'Clipdrop API',
    url: 'https://clipdrop.co/apis',
    subtitleEn: 'clipdrop.co/apis',
    subtitleBn: 'clipdrop.co/apis',
  },
  custom: {
    label: 'Custom API',
    url: '',
    subtitleEn: 'Custom endpoint URL',
    subtitleBn: 'কাস্টম এন্ডপয়েন্ট URL',
  },
};

const DEFAULT_BG_CHOICES = [
  { hex: '#FFFFFF', labelKey: 'bgDefaultWhite' as const },
  { hex: '#CFE8FF', labelKey: 'bgLightBlue' as const },
  { hex: '#1E64B7', labelKey: 'bgPassportBlue' as const },
  { hex: '#16803C', labelKey: 'bgGreen' as const },
  { hex: 'transparent', labelKey: 'bgTransparent' as const },
];

export const FullScreenSettings: React.FC<FullScreenSettingsProps> = ({
  preferences,
  accounts,
  libraryCount,
  projectsCount,
  onUpdatePreferences,
  onApplyDefaultsToCurrentSheet,
  onResetFactoryDefaults,
  onUpdateAccounts,
  onExportFullBackup,
  onImportFullBackup,
  onClearLocalCache,
  onBackToStudio,
}) => {
  const lang: Language = preferences.language;
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('general');
  const [editingAccount, setEditingAccount] = useState<ApiProviderAccount | null>(null);
  const [showForm, setShowForm] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [failoverLog, setFailoverLog] = useState<string | null>(null);
  const [defaultsAppliedMsg, setDefaultsAppliedMsg] = useState<string | null>(null);
  const [storageEst, setStorageEst] = useState<{ usedBytes: number; quotaBytes: number }>({
    usedBytes: 0,
    quotaBytes: 0,
  });

  useEffect(() => {
    estimateStorageUsage().then(setStorageEst);
  }, []);

  const bgAccounts = accounts.filter(
    (a) => a.category === 'background_removal' && a.provider !== 'gemini'
  );

  const navItems: Array<{ id: SettingsSectionId; label: string; icon: React.ReactNode }> = [
    { id: 'general', label: t(lang, 'secGenSettings'), icon: <Sliders className="w-4 h-4" /> },
    { id: 'language', label: t(lang, 'secLanguage'), icon: <Languages className="w-4 h-4" /> },
    { id: 'appearance', label: t(lang, 'secAppearance'), icon: <Palette className="w-4 h-4" /> },
    { id: 'bg_api', label: t(lang, 'secBgApi'), icon: <KeyRound className="w-4 h-4" /> },
    { id: 'usage_limits', label: t(lang, 'secUsageLimits'), icon: <Database className="w-4 h-4" /> },
    { id: 'priority', label: t(lang, 'secProviderPriority'), icon: <Sliders className="w-4 h-4" /> },
    { id: 'failover', label: t(lang, 'secAutoFailover'), icon: <RefreshCw className="w-4 h-4" /> },
    { id: 'backup', label: t(lang, 'secBackupRestore'), icon: <Download className="w-4 h-4" /> },
  ];

  const openNewProviderForm = () => {
    const today = getTodayKey();
    const month = getMonthKey();
    const nextPriority = bgAccounts.reduce((m, a) => Math.max(m, a.priority), 0) + 1;

    setEditingAccount({
      id: `acc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      provider: 'photoroom',
      category: 'background_removal',
      accountLabel: `Photoroom Account ${nextPriority}`,
      apiKey: '',
      apiEndpoint: defaultEndpointForVendor('photoroom'),
      priority: nextPriority,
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
    });
    setTestResult(null);
    setShowForm(true);
  };

  const handleSaveProviderForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    const finalized: ApiProviderAccount = {
      ...editingAccount,
      category: 'background_removal',
      status: !editingAccount.enabled
        ? 'disabled'
        : editingAccount.apiKey.trim()
        ? 'active'
        : 'needs_configuration',
    };
    const exists = bgAccounts.some((a) => a.id === finalized.id);
    const next = exists
      ? bgAccounts.map((a) => (a.id === finalized.id ? finalized : a))
      : [...bgAccounts, finalized];
    onUpdateAccounts(next);
    setShowForm(false);
    setEditingAccount(null);
  };

  const handleTestAccountConnection = async (acc: ApiProviderAccount) => {
    setTestResult('Testing connection...');
    try {
      const resp = await fetch('/api/bg-remove/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: acc.provider,
          apiKey: acc.apiKey,
          apiEndpoint: acc.apiEndpoint,
        }),
      });
      const parsed = await safeReadApiJson<{
        ok: boolean;
        message?: string;
        reportedRemainingCredits?: number | null;
        errorType?: string;
      }>(resp);
      const json = parsed.data;
      const resolvedMsg =
        json?.message || parsed.errorMessage || (json?.ok ? 'Connected' : 'Connection test failed');
      const isOk = Boolean(resp.ok && json?.ok);

      setTestResult(resolvedMsg);
      onUpdateAccounts(
        bgAccounts.map((item) => {
          if (item.id !== acc.id) return item;
          return {
            ...item,
            status: isOk
              ? 'active'
              : json?.errorType === 'auth_error'
              ? 'auth_error'
              : 'connection_error',
            verifiedRemainingCredits:
              json?.reportedRemainingCredits !== undefined
                ? json.reportedRemainingCredits
                : item.verifiedRemainingCredits,
            usageSource:
              json?.reportedRemainingCredits !== undefined && json.reportedRemainingCredits !== null
                ? 'provider_reported'
                : item.usageSource,
            lastError: isOk ? null : resolvedMsg,
          };
        })
      );
    } catch (err: unknown) {
      setTestResult(err instanceof Error ? err.message : 'Test request failed.');
    }
  };

  const handleSimulateFailover = async () => {
    const activeBg = bgAccounts
      .filter((a) => a.enabled)
      .sort((a, b) => a.priority - b.priority);
    if (activeBg.length < 2) {
      setFailoverLog(
        'Add or enable at least 2 Background Removal accounts to simulate quota failover.'
      );
      return;
    }

    const hasKeys = activeBg.every((a) => a.apiKey.trim().length > 0 && a.status !== 'needs_configuration');
    const simAccounts = hasKeys
      ? bgAccounts
      : bgAccounts.map((a) =>
          a.enabled ? { ...a, apiKey: a.apiKey || 'dry-run-sim-key', status: 'active' as const } : a
        );

    const firstId = activeBg[0].id;
    const simResult = await executeWithProviderFailover(
      simAccounts,
      'background_removal',
      preferences.allowPaidOperations,
      async (acc) => {
        if (acc.id === firstId) {
          return {
            ok: false,
            errorType: 'quota_exhausted',
            errorMessage: 'Simulated 429 Quota Exhausted on Priority 1 account',
          };
        }
        return { ok: true, data: 'SIMULATED_OK' };
      }
    );

    if (simResult.success && simResult.usedAccount) {
      if (hasKeys) {
        onUpdateAccounts(simResult.updatedAccounts);
      }
      setFailoverLog(
        `Failover verified: "${activeBg[0].accountLabel}" (Priority ${activeBg[0].priority}) marked quota_exhausted -> automatically switched to "${simResult.usedAccount.accountLabel}" (Priority ${simResult.usedAccount.priority}).`
      );
    } else {
      setFailoverLog(`Failover simulation halted: ${simResult.finalError}`);
    }
  };

  const sortedBgAccounts = [...bgAccounts].sort((a, b) => a.priority - b.priority);

  return (
    <div
      role="region"
      aria-label={t(lang, 'settingsTitle')}
      className="min-h-screen flex flex-col bg-[var(--studio-bg)] text-[var(--studio-text)]"
    >
      {/* Top Settings Header */}
      <header className="h-14 px-5 glass-panel-solid border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-4 sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <button
            type="button"
            data-testid="back-to-studio-btn"
            onClick={onBackToStudio}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t(lang, 'backToStudio')}</span>
          </button>
          <h1 className="font-display text-base font-bold">{t(lang, 'settingsTitle')}</h1>
        </div>
      </header>

      <div className="flex-1 max-w-[1320px] w-full mx-auto p-4 lg:p-6 flex flex-col lg:flex-row gap-5">
        {/* Left Navigation */}
        <nav
          aria-label="Settings sections"
          className="w-full lg:w-64 shrink-0 glass-panel rounded-2xl p-2 space-y-0.5 self-start"
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`settings-tab-${item.id}`}
              onClick={() => setActiveSection(item.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-left transition-colors ${
                activeSection === item.id
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/10'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Main Settings Content */}
        <main className="flex-1 glass-panel rounded-2xl p-5 lg:p-7 space-y-6">
          {activeSection === 'general' && (
            <div className="space-y-6 max-w-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">{t(lang, 'secGenSettings')}</h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="apply-defaults-sheet-btn"
                    onClick={() => {
                      onApplyDefaultsToCurrentSheet();
                      setDefaultsAppliedMsg(
                        lang === 'bn'
                          ? 'ডিফল্ট সেটিংস বর্তমান শিটে প্রয়োগ করা হয়েছে।'
                          : 'Applied defaults to active studio sheet.'
                      );
                    }}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white"
                  >
                    {t(lang, 'applyDefaultsToSheet')}
                  </button>
                  <button
                    type="button"
                    data-testid="reset-factory-defaults-btn"
                    onClick={() => {
                      onResetFactoryDefaults();
                      setDefaultsAppliedMsg(
                        lang === 'bn' ? 'ডিফল্ট সেটিংস রিসেট হয়েছে।' : 'Restored factory defaults.'
                      );
                    }}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t(lang, 'resetFactoryDefaults')}</span>
                  </button>
                </div>
              </div>

              {defaultsAppliedMsg && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-800 dark:text-emerald-300">
                  {defaultsAppliedMsg}
                </div>
              )}

              {/* Measurement, DPI, Paper & Studio Size */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">{t(lang, 'unitLabel')}</label>
                  <select
                    aria-label={t(lang, 'unitLabel')}
                    data-testid="settings-unit-select"
                    value={preferences.unit}
                    onChange={(e) => onUpdatePreferences({ unit: e.target.value as MeasurementUnit })}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                  >
                    <option value="mm">Millimetres (mm)</option>
                    <option value="cm">Centimetres (cm)</option>
                    <option value="in">Inches (in)</option>
                    <option value="px">Pixels (px)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">{t(lang, 'outputDpi')}</label>
                  <select
                    aria-label={t(lang, 'outputDpi')}
                    data-testid="settings-dpi-select"
                    value={preferences.defaultDpi}
                    onChange={(e) => onUpdatePreferences({ defaultDpi: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs font-mono-num rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                  >
                    <option value={150}>150 DPI</option>
                    <option value={200}>200 DPI</option>
                    <option value={300}>300 DPI</option>
                    <option value={350}>350 DPI</option>
                    <option value={600}>600 DPI</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">{t(lang, 'defaultPaperLabel')}</label>
                  <select
                    aria-label={t(lang, 'defaultPaperLabel')}
                    data-testid="settings-paper-select"
                    value={preferences.defaultPaperId}
                    onChange={(e) => onUpdatePreferences({ defaultPaperId: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                  >
                    {PAPER_PRESETS.filter((p) => p.id !== 'custom').map((p) => (
                      <option key={p.id} value={p.id}>
                        {t(lang, p.nameKey as Parameters<typeof t>[1])}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">{t(lang, 'orientation')}</label>
                  <select
                    aria-label={t(lang, 'orientation')}
                    data-testid="settings-orientation-select"
                    value={preferences.defaultOrientation}
                    onChange={(e) =>
                      onUpdatePreferences({ defaultOrientation: e.target.value as PaperOrientation })
                    }
                    className="w-full px-3 py-2 text-xs rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                  >
                    <option value="portrait">{t(lang, 'portrait')}</option>
                    <option value="landscape">{t(lang, 'landscape')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">{t(lang, 'defaultPhotoSizeLabel')}</label>
                  <select
                    aria-label={t(lang, 'defaultPhotoSizeLabel')}
                    data-testid="settings-preset-select"
                    value={preferences.defaultPresetId}
                    onChange={(e) => onUpdatePreferences({ defaultPresetId: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                  >
                    {PHOTO_SIZE_PRESETS.filter((p) => p.id !== 'custom_photo').map((p) => (
                      <option key={p.id} value={p.id}>
                        {t(lang, p.nameKey as Parameters<typeof t>[1])}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">{t(lang, 'defaultBgColorLabel')}</label>
                  <select
                    aria-label={t(lang, 'defaultBgColorLabel')}
                    data-testid="settings-bg-select"
                    value={preferences.defaultBackgroundColor}
                    onChange={(e) => onUpdatePreferences({ defaultBackgroundColor: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                  >
                    {DEFAULT_BG_CHOICES.map((c) => (
                      <option key={c.hex} value={c.hex}>
                        {t(lang, c.labelKey)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    {t(lang, 'marginLabel')} (mm)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    step={0.5}
                    data-testid="settings-margin-input"
                    value={preferences.defaultMarginMm}
                    onChange={(e) =>
                      onUpdatePreferences({
                        defaultMarginMm: Math.max(0, Math.min(40, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-3 py-2 text-xs font-mono-num rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    {t(lang, 'spacingLabel')} (mm)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    data-testid="settings-spacing-input"
                    value={preferences.defaultSpacingMm}
                    onChange={(e) =>
                      onUpdatePreferences({
                        defaultSpacingMm: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-3 py-2 text-xs font-mono-num rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                  />
                </div>
              </div>

              {/* JPEG Quality Slider */}
              <div className="p-3.5 rounded-xl bg-white/60 dark:bg-slate-800/60 border border-slate-900/10 dark:border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>{t(lang, 'defaultJpegQualityLabel')}</span>
                  <span className="font-mono-num font-semibold">
                    {Math.round(preferences.defaultJpegQuality * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1}
                  step={0.05}
                  data-testid="settings-jpeg-quality"
                  value={preferences.defaultJpegQuality}
                  onChange={(e) => onUpdatePreferences({ defaultJpegQuality: Number(e.target.value) })}
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </div>

              {/* Artboard & Print Behavior Defaults */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t(lang, 'artboardDefaultsHeading')}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {(
                    [
                      ['defaultShowGuides', t(lang, 'showGuides')],
                      ['defaultShowMargins', t(lang, 'showMargins')],
                      ['defaultSnapToGrid', t(lang, 'snapToGrid')],
                      ['defaultIncludeCutMarks', t(lang, 'includeCutMarks')],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2.5 p-3 rounded-xl bg-white/60 dark:bg-slate-800/60 border border-slate-900/10 dark:border-white/10 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(preferences[key])}
                        onChange={(e) => onUpdatePreferences({ [key]: e.target.checked })}
                        className="rounded accent-sky-600"
                      />
                      <span className="font-medium">{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSection === 'language' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold">{t(lang, 'secLanguage')}</h2>
              <div className="flex flex-wrap gap-3">
                {(['en', 'bn'] as Language[]).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => onUpdatePreferences({ language: l })}
                    className={`px-5 py-3 rounded-xl text-sm font-semibold border transition-colors ${
                      preferences.language === l
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white/70 dark:bg-slate-800 border-slate-900/10 dark:border-white/10'
                    }`}
                  >
                    {l === 'en' ? 'English (Default)' : 'বাংলা (Bengali)'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeSection === 'appearance' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold">{t(lang, 'secAppearance')}</h2>
              <div className="flex flex-wrap gap-3">
                {(['light', 'dark'] as ThemeMode[]).map((th) => (
                  <button
                    key={th}
                    type="button"
                    onClick={() => onUpdatePreferences({ theme: th })}
                    className={`px-5 py-3 rounded-xl text-sm font-semibold border transition-colors ${
                      preferences.theme === th
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white/70 dark:bg-slate-800 border-slate-900/10 dark:border-white/10'
                    }`}
                  >
                    {th === 'light' ? t(lang, 'lightMode') : t(lang, 'darkMode')}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeSection === 'bg_api' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold">{t(lang, 'secBgApi')}</h2>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  {sortedBgAccounts.length} configured account(s)
                </div>
                <button
                  type="button"
                  onClick={openNewProviderForm}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t(lang, 'addApiProvider')}</span>
                </button>
              </div>

              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <p className="leading-relaxed">{t(lang, 'localKeyWarning')}</p>
              </div>

              {/* Direct Platform Links to Obtain API Keys */}
              <div className="p-3.5 rounded-xl border border-sky-500/20 bg-sky-500/5 space-y-2.5">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {t(lang, 'apiPlatformLinksTitle')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(['photoroom', 'removebg', 'clipdrop'] as const).map((vendorKey) => {
                    const info = PROVIDER_API_PAGES[vendorKey];
                    return (
                      <a
                        key={vendorKey}
                        href={info.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`platform-api-link-${vendorKey}`}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/85 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10 hover:border-sky-500/40 hover:bg-sky-50/70 dark:hover:bg-slate-700/80 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {info.label}
                          </div>
                          <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 truncate">
                            {info.subtitleEn}
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 shrink-0 whitespace-nowrap">
                          <span>{t(lang, 'openApiPageLink')}</span>
                          <ExternalLink className="w-3 h-3" />
                        </span>
                      </a>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                {sortedBgAccounts.map((acc) => {
                  const credits = getEstimatedRemainingCredits(acc);
                  return (
                    <div
                      key={acc.id}
                      className="p-3.5 rounded-xl border border-slate-900/10 dark:border-white/10 bg-white/60 dark:bg-slate-800/60 flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono-num font-semibold text-sky-700 dark:text-sky-300">
                            P{acc.priority}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {acc.accountLabel}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="uppercase text-[11px] font-mono-num text-slate-600 dark:text-slate-300">
                            {acc.provider}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-[11px] font-medium">
                            {acc.billingMode === 'free_only' ? t(lang, 'freeOnly') : t(lang, 'paidAllowed')}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                          <span>Status: {acc.status}</span>
                          <span>OK: {acc.successfulCalls}</span>
                          <span>Fail: {acc.failedCalls}</span>
                          <span>
                            Remaining:{' '}
                            {credits.remaining === null
                              ? 'Untracked'
                              : `${credits.remaining} (${credits.source === 'provider_reported' ? 'Verified' : 'Estimated'})`}
                          </span>
                          {acc.lastError && (
                            <span className="text-rose-600 dark:text-rose-400">Err: {acc.lastError}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {acc.provider !== 'custom' && acc.provider !== 'gemini' && PROVIDER_API_PAGES[acc.provider]?.url && (
                          <a
                            href={PROVIDER_API_PAGES[acc.provider].url}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`account-api-link-${acc.id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 whitespace-nowrap"
                          >
                            <span>{t(lang, 'apiPageShortLink')}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleTestAccountConnection(acc)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10"
                        >
                          {t(lang, 'testConnection')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateAccounts(
                              bgAccounts.map((a) =>
                                a.id === acc.id
                                  ? {
                                      ...a,
                                      enabled: !a.enabled,
                                      status: !a.enabled
                                        ? a.apiKey.trim()
                                          ? 'active'
                                          : 'needs_configuration'
                                        : 'disabled',
                                    }
                                  : a
                              )
                            );
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${
                            acc.enabled
                              ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-500/15 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {acc.enabled ? t(lang, 'enableAccount') : t(lang, 'disableAccount')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAccount({ ...acc });
                            setTestResult(null);
                            setShowForm(true);
                          }}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-sky-500/10 text-sky-700 dark:text-sky-300"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${acc.accountLabel}`}
                          onClick={() => onUpdateAccounts(bgAccounts.filter((a) => a.id !== acc.id))}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {testResult && (
                <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs text-sky-900 dark:text-sky-200">
                  {testResult}
                </div>
              )}
            </div>
          )}

          {activeSection === 'usage_limits' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold">{t(lang, 'secUsageLimits')}</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-900/10 dark:border-white/10 text-slate-500">
                      <th className="py-2 pr-3">Provider</th>
                      <th className="py-2 pr-3">Account</th>
                      <th className="py-2 pr-3">Prio</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3 text-right">OK / Fail</th>
                      <th className="py-2 pr-3 text-right">Daily / Monthly</th>
                      <th className="py-2 pr-3 text-right">Remaining</th>
                      <th className="py-2">Last Success / Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/5 dark:divide-white/5 font-mono-num">
                    {sortedBgAccounts.map((acc) => {
                      const rem = getEstimatedRemainingCredits(acc);
                      return (
                        <tr key={acc.id}>
                          <td className="py-2.5 pr-3 uppercase">{acc.provider}</td>
                          <td className="py-2.5 pr-3 font-sans font-medium">{acc.accountLabel}</td>
                          <td className="py-2.5 pr-3">{acc.priority}</td>
                          <td className="py-2.5 pr-3">{acc.status}</td>
                          <td className="py-2.5 pr-3 text-right">
                            {acc.successfulCalls} / {acc.failedCalls}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {acc.dailyUsage}/{acc.dailyLimit || '∞'} · {acc.monthlyUsage}/{acc.monthlyLimit || '∞'}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {rem.remaining === null
                              ? '—'
                              : `${rem.remaining} (${rem.source === 'provider_reported' ? 'API' : 'Est.'})`}
                          </td>
                          <td className="py-2.5 text-[11px] font-sans">
                            {acc.lastError
                              ? acc.lastError
                              : acc.lastSuccessfulAt
                              ? new Date(acc.lastSuccessfulAt).toLocaleString()
                              : 'Never called'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeSection === 'priority' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold">{t(lang, 'secProviderPriority')}</h2>
              <div className="space-y-2">
                {sortedBgAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="p-3 rounded-xl border border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-3"
                  >
                    <div className="text-xs">
                      <span className="font-mono-num font-bold mr-2">#{acc.priority}</span>
                      <span className="font-semibold">{acc.accountLabel}</span>
                      <span className="ml-2 uppercase text-slate-500">({acc.provider})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-slate-500">Priority:</label>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={acc.priority}
                        onChange={(e) =>
                          onUpdateAccounts(
                            bgAccounts.map((a) =>
                              a.id === acc.id ? { ...a, priority: Math.max(1, Number(e.target.value)) } : a
                            )
                          )
                        }
                        className="w-16 px-2 py-1 text-xs font-mono-num rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSection === 'failover' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold">{t(lang, 'secAutoFailover')}</h2>

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-900/10 dark:border-white/10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferences.autoFailoverEnabled}
                  onChange={(e) => onUpdatePreferences({ autoFailoverEnabled: e.target.checked })}
                  className="mt-0.5 accent-sky-600"
                />
                <div className="text-xs">
                  <div className="font-semibold">{t(lang, 'secAutoFailover')}</div>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    Automatically mark quota-exhausted accounts and continue with the next enabled account by priority.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-900/10 dark:border-white/10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferences.allowPaidOperations}
                  onChange={(e) => onUpdatePreferences({ allowPaidOperations: e.target.checked })}
                  className="mt-0.5 accent-sky-600"
                />
                <div className="text-xs">
                  <div className="font-semibold">{t(lang, 'allowPaidGlobalLabel')}</div>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    {t(lang, 'allowPaidGlobalDesc')}
                  </p>
                </div>
              </label>

              <div className="pt-2 space-y-2">
                <button
                  type="button"
                  onClick={handleSimulateFailover}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{t(lang, 'simulateFailoverBtn')}</span>
                </button>
                {failoverLog && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-800 dark:text-emerald-200">
                    {failoverLog}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSection === 'backup' && (
            <div className="space-y-5">
              <h2 className="text-base font-semibold">{t(lang, 'secBackupRestore')}</h2>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onExportFullBackup}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700"
                >
                  <Download className="w-4 h-4" />
                  <span>{t(lang, 'exportBackupBtn')}</span>
                </button>
                <label className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>{t(lang, 'importBackupBtn')}</span>
                  <input
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && onImportFullBackup(e.target.files[0])}
                  />
                </label>
              </div>

              <div className="pt-3 border-t border-slate-900/10 dark:border-white/10 space-y-3">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t(lang, 'secLocalStorage')}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl border border-slate-900/10 dark:border-white/10">
                    <div className="text-slate-500">Saved Photos</div>
                    <div className="text-base font-bold font-mono-num mt-0.5">{libraryCount}</div>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-900/10 dark:border-white/10">
                    <div className="text-slate-500">Saved Projects</div>
                    <div className="text-base font-bold font-mono-num mt-0.5">{projectsCount}</div>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-900/10 dark:border-white/10">
                    <div className="text-slate-500">Storage Used</div>
                    <div className="text-base font-bold font-mono-num mt-0.5">
                      {(storageEst.usedBytes / (1024 * 1024)).toFixed(2)} MB
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClearLocalCache}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white"
                >
                  {t(lang, 'clearLocalCacheBtn')}
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Add / Edit Background Removal API Provider Modal */}
      {showForm && editingAccount && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t(lang, 'addApiProvider')}
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveProviderForm}
            className="w-full max-w-lg glass-panel-solid rounded-2xl shadow-2xl p-5 space-y-3.5 max-h-[90vh] overflow-y-auto studio-scroll"
          >
            <h3 className="text-sm font-semibold">{t(lang, 'addApiProvider')}</h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium mb-1">{t(lang, 'providerName')}</label>
                <select
                  value={editingAccount.provider}
                  onChange={(e) => {
                    const vendor = e.target.value as ProviderVendor;
                    setEditingAccount({
                      ...editingAccount,
                      provider: vendor,
                      category: 'background_removal',
                      apiEndpoint: defaultEndpointForVendor(vendor),
                    });
                  }}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                >
                  <option value="photoroom">Photoroom API</option>
                  <option value="removebg">remove.bg API</option>
                  <option value="clipdrop">Clipdrop API</option>
                  <option value="custom">Custom Compatible API</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">{t(lang, 'accountLabel')}</label>
                <input
                  type="text"
                  required
                  value={editingAccount.accountLabel}
                  onChange={(e) => setEditingAccount({ ...editingAccount, accountLabel: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-[11px] font-medium">{t(lang, 'apiKeyLabel')}</label>
                {editingAccount.provider !== 'custom' &&
                  editingAccount.provider !== 'gemini' &&
                  PROVIDER_API_PAGES[editingAccount.provider]?.url && (
                    <a
                      href={PROVIDER_API_PAGES[editingAccount.provider].url}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="modal-provider-api-link"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                    >
                      <span>{t(lang, 'openApiPageLink')}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
              </div>
              <input
                type="password"
                value={editingAccount.apiKey}
                onChange={(e) => setEditingAccount({ ...editingAccount, apiKey: e.target.value })}
                placeholder="Enter Background Removal API key"
                className="w-full px-3 py-1.5 text-xs font-mono-num rounded-lg bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium mb-1">{t(lang, 'apiEndpointLabel')}</label>
              <input
                type="url"
                value={editingAccount.apiEndpoint}
                onChange={(e) => setEditingAccount({ ...editingAccount, apiEndpoint: e.target.value })}
                className="w-full px-3 py-1.5 text-xs font-mono-num rounded-lg bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[10px] mb-1">{t(lang, 'priorityLabel')}</label>
                <input
                  type="number"
                  min={1}
                  value={editingAccount.priority}
                  onChange={(e) =>
                    setEditingAccount({ ...editingAccount, priority: Math.max(1, Number(e.target.value)) })
                  }
                  className="w-full px-2 py-1 text-xs font-mono-num rounded-lg bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                />
              </div>
              <div>
                <label className="block text-[10px] mb-1">{t(lang, 'dailyLimitLabel')}</label>
                <input
                  type="number"
                  min={0}
                  value={editingAccount.dailyLimit}
                  onChange={(e) =>
                    setEditingAccount({ ...editingAccount, dailyLimit: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full px-2 py-1 text-xs font-mono-num rounded-lg bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                />
              </div>
              <div>
                <label className="block text-[10px] mb-1">{t(lang, 'monthlyLimitLabel')}</label>
                <input
                  type="number"
                  min={0}
                  value={editingAccount.monthlyLimit}
                  onChange={(e) =>
                    setEditingAccount({ ...editingAccount, monthlyLimit: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full px-2 py-1 text-xs font-mono-num rounded-lg bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                />
              </div>
              <div>
                <label className="block text-[10px] mb-1">{t(lang, 'manualCreditLimitLabel')}</label>
                <input
                  type="number"
                  min={0}
                  value={editingAccount.manualCreditLimit ?? ''}
                  placeholder="Optional"
                  onChange={(e) =>
                    setEditingAccount({
                      ...editingAccount,
                      manualCreditLimit: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                    })
                  }
                  className="w-full px-2 py-1 text-xs font-mono-num rounded-lg bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium mb-1">{t(lang, 'billingModeLabel')}</label>
                <select
                  value={editingAccount.billingMode}
                  onChange={(e) =>
                    setEditingAccount({
                      ...editingAccount,
                      billingMode: e.target.value as 'free_only' | 'paid_allowed',
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                >
                  <option value="free_only">{t(lang, 'freeOnly')}</option>
                  <option value="paid_allowed">{t(lang, 'paidAllowed')}</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingAccount.enabled}
                    onChange={(e) => setEditingAccount({ ...editingAccount, enabled: e.target.checked })}
                    className="accent-sky-600"
                  />
                  <span>{t(lang, 'enableAccount')}</span>
                </label>
              </div>
            </div>

            {testResult && (
              <div className="p-2.5 rounded-lg bg-sky-500/10 text-xs text-sky-800 dark:text-sky-200">{testResult}</div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleTestAccountConnection(editingAccount)}
                className="px-3 py-2 rounded-xl text-xs font-medium bg-slate-900/5 dark:bg-white/10"
              >
                {t(lang, 'testConnection')}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-3 py-2 rounded-xl text-xs font-medium bg-slate-900/5 dark:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700"
                >
                  {t(lang, 'saveConfig')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
