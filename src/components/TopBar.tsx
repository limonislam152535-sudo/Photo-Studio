import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Languages,
  Mail,
  MessageCircle,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  Printer,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { Language, ThemeMode } from '../types/studio';
import { t } from '../i18n/translations';

const DEVELOPER_PHOTO_URL = '/assets/aistudio/file_00000000912482118b9a654ba53b05d7_7fdb5dff.png';

interface TopBarProps {
  language: Language;
  theme: ThemeMode;
  isControlPanelOpen: boolean;
  hasPlacedItems: boolean;
  onToggleControlPanel: () => void;
  onChangeLanguage: (lang: Language) => void;
  onChangeTheme: (theme: ThemeMode) => void;
  onOpenSettings: () => void;
  onQuickPrint: () => void;
  onOpenExport: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  language,
  theme,
  isControlPanelOpen,
  hasPlacedItems,
  onToggleControlPanel,
  onChangeLanguage,
  onChangeTheme,
  onOpenSettings,
  onQuickPrint,
  onOpenExport,
}) => {
  const [showDevCard, setShowDevCard] = useState<boolean>(false);
  const devProfileContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showDevCard) return;

    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        devProfileContainerRef.current &&
        target &&
        !devProfileContainerRef.current.contains(target)
      ) {
        setShowDevCard(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowDevCard(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showDevCard]);

  return (
    <header className="no-print min-h-14 sm:h-14 py-1.5 sm:py-0 px-2.5 sm:px-5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 sm:gap-3 glass-panel-solid border-b border-slate-900/10 dark:border-white/10 z-30 shrink-0 relative">
      {/* Zone 1: Panel Toggle + Studio Title + Developer Profile */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
        <button
          type="button"
          data-testid="toggle-control-panel"
          aria-label={isControlPanelOpen ? t(language, 'hideControls') : t(language, 'showControls')}
          aria-expanded={isControlPanelOpen}
          title={isControlPanelOpen ? t(language, 'hideControls') : t(language, 'showControls')}
          onClick={onToggleControlPanel}
          className="p-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-900/10 dark:hover:bg-white/10 transition-colors shrink-0"
        >
          {isControlPanelOpen ? (
            <PanelLeftClose className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          ) : (
            <PanelLeftOpen className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          )}
        </button>

        <span className="font-display text-sm sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
          {t(language, 'appName')}
        </span>

        <span className="w-px h-5 bg-slate-900/10 dark:bg-white/15 shrink-0" aria-hidden="true" />

        {/* Developer Profile Trigger & Floating Contact Card (UI-only, never printed or watermarked) */}
        <div ref={devProfileContainerRef} className="relative no-print shrink-0">
          <button
            type="button"
            data-testid="developer-profile-btn"
            aria-expanded={showDevCard}
            aria-haspopup="dialog"
            aria-label="Developer: MD LIMON ISLAM"
            onClick={() => setShowDevCard((v) => !v)}
            className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full hover:bg-slate-900/5 dark:hover:bg-white/10 border border-slate-900/10 dark:border-white/10 transition-colors text-left"
          >
            <img
              src={DEVELOPER_PHOTO_URL}
              alt="MD LIMON ISLAM"
              data-testid="developer-profile-photo"
              style={{ borderRadius: '50%', objectFit: 'cover' }}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full object-cover shrink-0 ring-1 ring-sky-500/40 bg-amber-300/20"
            />
            <div className="leading-tight min-w-0">
              <div className="text-[9px] sm:text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-none">
                Developer
              </div>
              <div className="text-[11px] sm:text-xs font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
                MD LIMON ISLAM
              </div>
            </div>
          </button>

          {showDevCard && (
            <div
              role="dialog"
              aria-label="Developer Contact Information"
              data-testid="developer-contact-card"
              className="no-print fixed inset-x-3 top-[88px] sm:inset-auto sm:absolute sm:left-0 sm:top-full sm:mt-2 w-auto sm:w-[310px] rounded-2xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-700 p-3.5 z-50 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-900/10 dark:border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={DEVELOPER_PHOTO_URL}
                    alt="MD LIMON ISLAM"
                    style={{ borderRadius: '50%', objectFit: 'cover' }}
                    className="w-11 h-11 rounded-full object-cover shrink-0 ring-2 ring-sky-500/40"
                  />
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                      Developer
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      Developer: MD LIMON ISLAM
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close developer contact card"
                  onClick={() => setShowDevCard(false)}
                  className="p-1 rounded-lg text-slate-500 hover:bg-slate-900/10 dark:hover:bg-white/10 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <a
                  href="tel:+8801797334610"
                  data-testid="dev-call-link"
                  className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-slate-900/5 dark:bg-white/5 hover:bg-sky-500/10 border border-transparent hover:border-sky-500/25 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                      <Phone className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Call Contact
                      </div>
                      <div className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                        +8801797334610
                      </div>
                    </div>
                  </div>
                  <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                </a>

                <a
                  href="https://wa.me/966555343357"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="dev-whatsapp-link"
                  className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-slate-900/5 dark:bg-white/5 hover:bg-emerald-500/10 border border-transparent hover:border-emerald-500/25 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <MessageCircle className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        WhatsApp
                      </div>
                      <div className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                        +966555343357
                      </div>
                    </div>
                  </div>
                  <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                </a>

                <a
                  href="mailto:mdlimon2001bd@gmail.com"
                  data-testid="dev-email-link"
                  className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-slate-900/5 dark:bg-white/5 hover:bg-indigo-500/10 border border-transparent hover:border-indigo-500/25 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <Mail className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Email
                      </div>
                      <div className="font-mono-num font-semibold text-slate-900 dark:text-slate-100 truncate">
                        mdlimon2001bd@gmail.com
                      </div>
                    </div>
                  </div>
                  <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Zone 2: Minimal Utilities + Primary Export / Print */}
      <div className="flex items-center justify-end gap-1 sm:gap-2 w-full sm:w-auto shrink-0">
        <button
          type="button"
          onClick={() => onChangeLanguage(language === 'en' ? 'bn' : 'en')}
          aria-label={language === 'en' ? 'Switch language to Bengali' : 'Switch language to English'}
          className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
        >
          <Languages className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
          <span className="hidden xs:inline sm:inline">{language === 'en' ? 'বাং' : 'EN'}</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTheme(theme === 'light' ? 'dark' : 'light')}
          aria-label={theme === 'light' ? 'Enable Dark Mode' : 'Enable Light Mode'}
          className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
        >
          {theme === 'light' ? (
            <Moon className="w-3.5 h-3.5 text-slate-600" />
          ) : (
            <Sun className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span className="hidden md:inline">
            {theme === 'light' ? t(language, 'darkMode') : t(language, 'lightMode')}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label={t(language, 'settings')}
          className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
        >
          <Settings className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
          <span className="hidden md:inline">{t(language, 'settings')}</span>
        </button>

        <span className="w-px h-5 bg-slate-900/10 dark:bg-white/10 mx-0.5 hidden sm:inline-block" />

        <button
          type="button"
          data-testid="topbar-print-btn"
          disabled={!hasPlacedItems}
          onClick={onQuickPrint}
          className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10 dark:hover:bg-white/15 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>{t(language, 'directPrintShort')}</span>
        </button>

        <button
          type="button"
          data-testid="topbar-export-btn"
          onClick={onOpenExport}
          className="flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-600 shadow-sm transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t(language, 'exportBtn')}</span>
        </button>
      </div>
    </header>
  );
};
