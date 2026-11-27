import React, { useState } from 'react';
import { Download, Edit3, Search, Trash2, X } from 'lucide-react';
import { Language, SavedLibraryPhoto } from '../types/studio';
import { t } from '../i18n/translations';

interface PhotoLibraryModalProps {
  language: Language;
  photos: SavedLibraryPhoto[];
  onReusePhoto: (photo: SavedLibraryPhoto) => void;
  onRenamePhoto: (id: string, nextName: string) => void;
  onDeletePhoto: (id: string) => void;
  onBackupLibrary: () => void;
  onClose: () => void;
}

export const PhotoLibraryModal: React.FC<PhotoLibraryModalProps> = ({
  language,
  photos,
  onReusePhoto,
  onRenamePhoto,
  onDeletePhoto,
  onBackupLibrary,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const filtered = photos.filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.referenceName.toLowerCase().includes(q) ||
      p.fileName.toLowerCase().includes(q)
    );
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(language, 'libraryTitle')}
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl glass-panel-solid rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t(language, 'libraryTitle')}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBackupLibrary}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t(language, 'backupLibrary')}</span>
            </button>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 py-3 border-b border-slate-900/10 dark:border-white/10">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(language, 'searchLibrary')}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-900/10 dark:border-white/10"
            />
          </div>
        </div>

        <div className="p-5 overflow-y-auto studio-scroll flex-1">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              {t(language, 'libraryEmpty')}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map((photo) => {
                const thumb = photo.clothingEditedDataUrl || photo.cutoutDataUrl || photo.originalDataUrl;
                return (
                  <div
                    key={photo.id}
                    className="rounded-xl border border-slate-900/10 dark:border-white/10 bg-white/60 dark:bg-slate-800/60 overflow-hidden flex flex-col"
                  >
                    <div
                      className="aspect-[4/3] checkerboard-bg flex items-center justify-center p-2"
                      style={!photo.hasTransparentCutout ? undefined : { backgroundColor: photo.backgroundColor }}
                    >
                      <img
                        src={thumb}
                        alt={photo.referenceName}
                        referrerPolicy="no-referrer"
                        className="max-h-full max-w-full object-contain rounded"
                      />
                    </div>
                    <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                      <div>
                        {editingId === photo.id ? (
                          <div className="flex gap-1">
                            <input
                              type="text"
                              value={draftName}
                              onChange={(e) => setDraftName(e.target.value)}
                              className="flex-1 px-2 py-1 text-xs rounded border border-sky-500 bg-white dark:bg-slate-900"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (draftName.trim()) onRenamePhoto(photo.id, draftName.trim());
                                setEditingId(null);
                              }}
                              className="px-2 py-1 text-xs rounded bg-sky-600 text-white"
                            >
                              OK
                            </button>
                          </div>
                        ) : (
                          <div className="font-semibold text-xs text-slate-900 dark:text-slate-100 truncate">
                            {photo.referenceName}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                          {photo.widthPx}×{photo.heightPx} · {photo.hasTransparentCutout ? 'Cutout PNG' : 'Original'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => onReusePhoto(photo)}
                          className="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white"
                        >
                          {t(language, 'reusePhoto')}
                        </button>
                        <button
                          type="button"
                          aria-label={`${t(language, 'rename')} ${photo.referenceName}`}
                          onClick={() => {
                            setEditingId(photo.id);
                            setDraftName(photo.referenceName);
                          }}
                          className="p-1.5 rounded-lg bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${t(language, 'delete')} ${photo.referenceName}`}
                          onClick={() => onDeletePhoto(photo.id)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
