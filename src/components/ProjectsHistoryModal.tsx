import React, { useState } from 'react';
import { Copy, Edit3, FolderOpen, Trash2, X } from 'lucide-react';
import { Language, ProcessingHistoryEntry, StudioProjectRecord } from '../types/studio';
import { t } from '../i18n/translations';

interface ProjectsHistoryModalProps {
  language: Language;
  projects: StudioProjectRecord[];
  history: ProcessingHistoryEntry[];
  onReopenProject: (project: StudioProjectRecord) => void;
  onDuplicateProject: (project: StudioProjectRecord) => void;
  onRenameProject: (id: string, name: string) => void;
  onDeleteProject: (id: string) => void;
  onClearHistory: () => void;
  onClose: () => void;
}

export const ProjectsHistoryModal: React.FC<ProjectsHistoryModalProps> = ({
  language,
  projects,
  history,
  onReopenProject,
  onDuplicateProject,
  onRenameProject,
  onDeleteProject,
  onClearHistory,
  onClose,
}) => {
  const [tab, setTab] = useState<'projects' | 'history'>('projects');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(language, 'projectsHistory')}
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl glass-panel-solid rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('projects')}
              className={`px-3 py-1 rounded-md text-xs font-medium ${
                tab === 'projects'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t(language, 'projectsTab')} ({projects.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`px-3 py-1 rounded-md text-xs font-medium ${
                tab === 'history'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t(language, 'historyTab')} ({history.length})
            </button>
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

        <div className="p-5 overflow-y-auto studio-scroll flex-1">
          {tab === 'projects' ? (
            projects.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">{t(language, 'noProjectsYet')}</div>
            ) : (
              <div className="space-y-2.5">
                {projects.map((proj) => (
                  <div
                    key={proj.id}
                    className="p-3 rounded-xl border border-slate-900/10 dark:border-white/10 bg-white/60 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      {editingId === proj.id ? (
                        <div className="flex items-center gap-1.5 max-w-xs">
                          <input
                            type="text"
                            value={draftName}
                            onChange={(e) => setDraftName(e.target.value)}
                            className="flex-1 px-2 py-1 text-xs rounded border border-sky-500 bg-white dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (draftName.trim()) onRenameProject(proj.id, draftName.trim());
                              setEditingId(null);
                            }}
                            className="px-2 py-1 text-xs rounded bg-sky-600 text-white"
                          >
                            OK
                          </button>
                        </div>
                      ) : (
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {proj.name}
                        </div>
                      )}
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                        {proj.artboard.paperId.toUpperCase()} · {proj.items.length} photos · BG {proj.primaryBackground} ·{' '}
                        {new Date(proj.updatedAt).toLocaleString()}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onReopenProject(proj)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>{t(language, 'reopenProject')}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`${t(language, 'duplicateProject')} ${proj.name}`}
                        onClick={() => onDuplicateProject(proj)}
                        className="p-1.5 rounded-lg bg-slate-900/5 dark:bg-white/10"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`${t(language, 'rename')} ${proj.name}`}
                        onClick={() => {
                          setEditingId(proj.id);
                          setDraftName(proj.name);
                        }}
                        className="p-1.5 rounded-lg bg-slate-900/5 dark:bg-white/10"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`${t(language, 'delete')} ${proj.name}`}
                        onClick={() => onDeleteProject(proj.id)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-3">
              {history.length > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClearHistory}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-500/10"
                  >
                    {t(language, 'clearHistory')}
                  </button>
                </div>
              )}
              {history.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">{t(language, 'noHistoryYet')}</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-900/10 dark:border-white/10 text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-3 font-medium">Image</th>
                        <th className="py-2 pr-3 font-medium">Date</th>
                        <th className="py-2 pr-3 font-medium">Background</th>
                        <th className="py-2 pr-3 font-medium">Size</th>
                        <th className="py-2 pr-3 font-medium text-right">Qty</th>
                        <th className="py-2 pr-3 font-medium">Type</th>
                        <th className="py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/5 dark:divide-white/5">
                      {history.map((h) => (
                        <tr key={h.id}>
                          <td className="py-2 pr-3 font-medium max-w-[160px] truncate">{h.imageName}</td>
                          <td className="py-2 pr-3 font-mono-num text-[11px] text-slate-500">
                            {new Date(h.date).toLocaleString()}
                          </td>
                          <td className="py-2 pr-3 font-mono-num">{h.backgroundUsed}</td>
                          <td className="py-2 pr-3 font-mono-num">{h.photoSize}</td>
                          <td className="py-2 pr-3 font-mono-num text-right">{h.quantity}</td>
                          <td className="py-2 pr-3 font-mono-num">{h.exportType}</td>
                          <td className="py-2">{h.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
