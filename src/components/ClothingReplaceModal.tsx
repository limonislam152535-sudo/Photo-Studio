import React, { useState } from 'react';
import { AlertTriangle, Check, Shirt, X } from 'lucide-react';
import { ApiProviderAccount, Language, StudioPhotoAsset } from '../types/studio';
import { t } from '../i18n/translations';
import { replaceClothingWithFailover } from '../services/imageProcessor';

interface ClothingReplaceModalProps {
  language: Language;
  asset: StudioPhotoAsset;
  accounts: ApiProviderAccount[];
  allowPaidOperations: boolean;
  onEnablePaidOperations: () => void;
  onUpdateAccounts: (accounts: ApiProviderAccount[]) => void;
  onAcceptResult: (editedDataUrl: string, providerUsed: string) => void;
  onClose: () => void;
}

const CLOTHING_OPTIONS = [
  { id: 'Formal Shirt', key: 'clothFormalShirt' as const },
  { id: 'Business Suit', key: 'clothBusinessSuit' as const },
  { id: 'Blazer', key: 'clothBlazer' as const },
  { id: 'Formal Office Wear', key: 'clothOfficeWear' as const },
  { id: 'Professional Studio Clothing', key: 'clothStudioWear' as const },
  { id: 'custom', key: 'clothCustom' as const },
];

export const ClothingReplaceModal: React.FC<ClothingReplaceModalProps> = ({
  language,
  asset,
  accounts,
  allowPaidOperations,
  onEnablePaidOperations,
  onUpdateAccounts,
  onAcceptResult,
  onClose,
}) => {
  const [category, setCategory] = useState<string>('Business Suit');
  const [customInstructions, setCustomInstructions] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [providerUsed, setProviderUsed] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsPaidConsent, setNeedsPaidConsent] = useState<boolean>(false);

  const sourceImage = asset.cutoutDataUrl || asset.originalDataUrl;

  const runGenerate = async (forceAllowPaid = allowPaidOperations) => {
    setLoading(true);
    setErrorMsg(null);
    setNeedsPaidConsent(false);
    const res = await replaceClothingWithFailover(
      sourceImage,
      category,
      customInstructions,
      accounts,
      forceAllowPaid
    );
    onUpdateAccounts(res.updatedAccounts);
    setLoading(false);

    if (!res.success || !res.data) {
      if (res.finalError === 'NO_ELIGIBLE_PROVIDER') {
        if (!forceAllowPaid) {
          setNeedsPaidConsent(true);
          setErrorMsg(
            'Paid Gemini AI Image Editing is paused under Free-Only cost control. Click below to authorize paid image editing and run.'
          );
        } else {
          setErrorMsg(
            'No enabled AI Image Editing provider is eligible. Check Settings -> AI Image Editing API.'
          );
        }
      } else {
        setErrorMsg(res.finalError || 'Clothing replacement failed.');
      }
      return;
    }

    setPreviewUrl(res.data.imageDataUrl);
    setProviderUsed(res.usedAccount?.accountLabel || res.data.modelUsed);
  };

  const handleGenerate = () => runGenerate(allowPaidOperations);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(language, 'aiClothingTitle')}
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-3xl glass-panel-solid rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-3.5 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shirt className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t(language, 'aiClothingTitle')}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto studio-scroll space-y-4">
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <p className="leading-relaxed">{t(language, 'aiClothingDisclaimer')}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5">
                  {t(language, 'clothingCategory')}
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {CLOTHING_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCategory(opt.id)}
                      className={`px-2.5 py-2 rounded-xl text-xs font-medium text-left transition-colors ${
                        category === opt.id
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-900/10'
                      }`}
                    >
                      {t(language, opt.key)}
                    </button>
                  ))}
                </div>
              </div>

              {category === 'custom' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    {t(language, 'clothCustom')}
                  </label>
                  <textarea
                    rows={3}
                    value={customInstructions}
                    onChange={(e) => setCustomInstructions(e.target.value)}
                    placeholder={t(language, 'customClothingPlaceholder')}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
                  />
                </div>
              )}

              <button
                type="button"
                disabled={loading || (category === 'custom' && !customInstructions.trim())}
                onClick={handleGenerate}
                className="w-full px-4 py-2.5 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-45 transition-colors"
              >
                {loading ? t(language, 'editingClothing') : t(language, 'generatePreview')}
              </button>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-700 dark:text-rose-300 space-y-2">
                  <div>{errorMsg}</div>
                  {needsPaidConsent && (
                    <button
                      type="button"
                      onClick={() => {
                        onEnablePaidOperations();
                        runGenerate(true);
                      }}
                      className="w-full px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-600 hover:bg-amber-700 text-white transition-colors"
                    >
                      Authorize Paid AI Editing &amp; Generate
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {t(language, 'originalLabel')}
                </div>
                <div className="aspect-[3/4] rounded-xl overflow-hidden checkerboard-bg border border-slate-900/10 dark:border-white/10 flex items-center justify-center">
                  <img
                    src={sourceImage}
                    alt={t(language, 'originalLabel')}
                    referrerPolicy="no-referrer"
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {t(language, 'editedPreviewLabel')}
                </div>
                <div className="aspect-[3/4] rounded-xl overflow-hidden checkerboard-bg border border-slate-900/10 dark:border-white/10 flex items-center justify-center">
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt={t(language, 'editedPreviewLabel')}
                      referrerPolicy="no-referrer"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400 text-center px-3">
                      {loading ? t(language, 'editingClothing') : '—'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-900/10 dark:border-white/10 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10"
          >
            {t(language, 'discardResult')}
          </button>
          <button
            type="button"
            disabled={!previewUrl}
            onClick={() => previewUrl && onAcceptResult(previewUrl, providerUsed)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-45"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{t(language, 'acceptResult')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
