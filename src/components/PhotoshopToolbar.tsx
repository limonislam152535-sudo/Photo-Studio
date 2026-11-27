import React from 'react';
import {
  Crop,
  Eraser,
  Hand,
  Maximize2,
  MousePointer2,
  Pipette,
  Search,
} from 'lucide-react';
import { CanvasTool, Language } from '../types/studio';
import { t } from '../i18n/translations';

interface PhotoshopToolbarProps {
  language: Language;
  activeTool: CanvasTool;
  hasActiveAsset: boolean;
  isRemovingBg: boolean;
  onSelectTool: (tool: CanvasTool) => void;
  onQuickRemoveBg: () => void;
  onFitScreen: () => void;
}

export const PhotoshopToolbar: React.FC<PhotoshopToolbarProps> = ({
  language,
  activeTool,
  hasActiveAsset,
  isRemovingBg,
  onSelectTool,
  onQuickRemoveBg,
  onFitScreen,
}) => {
  const tools: Array<{
    id: CanvasTool;
    keyLabel: string;
    shortcut: string;
    icon: React.ReactNode;
    disabled?: boolean;
  }> = [
    {
      id: 'select',
      keyLabel: t(language, 'toolSelect'),
      shortcut: 'V',
      icon: <MousePointer2 className="w-4 h-4" />,
    },
    {
      id: 'crop',
      keyLabel: t(language, 'toolCrop'),
      shortcut: 'C',
      icon: <Crop className="w-4 h-4" />,
      disabled: !hasActiveAsset,
    },
    {
      id: 'pan',
      keyLabel: t(language, 'toolPan'),
      shortcut: 'H',
      icon: <Hand className="w-4 h-4" />,
    },
    {
      id: 'zoom',
      keyLabel: t(language, 'toolZoom'),
      shortcut: 'Z',
      icon: <Search className="w-4 h-4" />,
    },
    {
      id: 'eyedropper',
      keyLabel: t(language, 'toolEyedropper'),
      shortcut: 'I',
      icon: <Pipette className="w-4 h-4" />,
      disabled: !hasActiveAsset,
    },
  ];

  return (
    <aside
      aria-label="Studio Tool Palette"
      className="no-print glass-panel rounded-2xl p-1.5 flex lg:flex-col items-center justify-between lg:justify-start gap-1.5 shrink-0"
    >
      <div className="flex lg:flex-col items-center gap-1">
        {tools.map((tool) => {
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              disabled={tool.disabled}
              data-testid={`tool-${tool.id}`}
              aria-label={tool.keyLabel}
              aria-pressed={isActive}
              title={tool.keyLabel}
              onClick={() => onSelectTool(tool.id)}
              className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition-all disabled:opacity-35 ${
                isActive
                  ? 'bg-sky-600 text-white shadow-md ring-2 ring-sky-500/35'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-900/10 dark:hover:bg-white/10'
              }`}
            >
              {tool.icon}
              <span
                className={`absolute bottom-0.5 right-1 text-[8px] font-mono-num leading-none ${
                  isActive ? 'text-sky-100' : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {tool.shortcut}
              </span>
            </button>
          );
        })}
      </div>

      <span className="w-px h-6 lg:w-6 lg:h-px bg-slate-900/10 dark:bg-white/10" />

      <div className="flex lg:flex-col items-center gap-1">
        <button
          type="button"
          disabled={!hasActiveAsset || isRemovingBg}
          aria-label={t(language, 'removeBackgroundBtn')}
          title={t(language, 'removeBackgroundBtn')}
          onClick={onQuickRemoveBg}
          className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors disabled:opacity-35 ${
            isRemovingBg
              ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300 animate-pulse'
              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-900/10 dark:hover:bg-white/10'
          }`}
        >
          <Eraser className="w-4 h-4" />
        </button>

        <button
          type="button"
          aria-label={t(language, 'fitScreen')}
          title={t(language, 'fitScreen')}
          onClick={onFitScreen}
          className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-900/10 dark:hover:bg-white/10 transition-colors"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
};
