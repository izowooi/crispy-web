import React from 'react';
import { Clock, Layers, Trash2, X } from 'lucide-react';
import type { ProjectDocument } from '../types/layer';

interface HistoryDrawerProps {
  open: boolean;
  projects: ProjectDocument[];
  currentProjectId?: string;
  onSelect: (project: ProjectDocument) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export const HistoryDrawer: React.FC<HistoryDrawerProps> = ({
  open,
  projects,
  currentProjectId,
  onSelect,
  onDelete,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-sm flex-col border-l border-white/10 bg-[#131511] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#d4ff3b]" />
            <h2 className="text-base font-semibold text-[#f0efe9]">로컬 작업 기록</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#9c9e95] hover:bg-white/8 hover:text-[#f0efe9]"
            aria-label="닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {projects.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#9c9e95]">
              저장된 프로젝트가 아직 없습니다.
              <br />
              레이어를 추출하면 자동으로 이곳에 저장됩니다.
            </div>
          ) : (
            projects.map((p) => {
              const readyCount = p.layers.filter((l) => l.status === 'ready').length;
              const isCurrent = p.id === currentProjectId;
              return (
                <div
                  key={p.id}
                  onClick={() => {
                    onSelect(p);
                    onClose();
                  }}
                  className={`group flex items-center gap-3 rounded-xl border p-2.5 cursor-pointer transition-colors ${
                    isCurrent
                      ? 'border-[#d4ff3b]/50 bg-[#d4ff3b]/8'
                      : 'border-white/8 bg-[#1a1d17] hover:border-white/20'
                  }`}
                >
                  <img
                    src={p.sourceImageUrl}
                    alt={p.name}
                    className="h-14 w-20 shrink-0 rounded-lg object-cover bg-black/40"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-[#f0efe9]">{p.name}</div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-[#9c9e95] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Layers className="w-3 h-3" />
                        {readyCount}/{p.layers.length}
                      </span>
                      <span>
                        {p.width}×{p.height}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(p.id);
                    }}
                    className="rounded-lg p-1.5 text-[#9c9e95] opacity-0 group-hover:opacity-100 hover:bg-red-500/15 hover:text-red-300 transition-opacity"
                    aria-label="삭제"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
