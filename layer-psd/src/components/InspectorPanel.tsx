import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  AlertCircle,
} from 'lucide-react';
import type { BlendMode, LayerItem, ProjectDocument, SplitCountMode } from '../types/layer';

interface InspectorPanelProps {
  project: ProjectDocument;
  splitMode: SplitCountMode;
  manualCount: number;
  selectedLayerId: string | null;
  soloLayerId: string | null;
  isAnalyzing: boolean;
  isExtracting: boolean;
  extractProgress: { done: number; total: number };
  onChangeSplitMode: (mode: SplitCountMode) => void;
  onChangeManualCount: (count: number) => void;
  onAnalyze: () => void;
  onExtractAll: () => void;
  onCancelExtraction: () => void;
  onSelectLayer: (id: string | null) => void;
  onSoloLayer: (id: string | null) => void;
  onUpdateLayer: (id: string, patch: Partial<LayerItem>) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down') => void;
  onDeleteLayer: (id: string) => void;
  onRegenerateLayer: (id: string) => void;
  onAddCustomLayer: (name: string, prompt: string, depth: number) => void;
  onDownloadLayerPng: (layer: LayerItem) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  splitMode,
  manualCount,
  selectedLayerId,
  soloLayerId,
  isAnalyzing,
  isExtracting,
  extractProgress,
  onChangeSplitMode,
  onChangeManualCount,
  onAnalyze,
  onExtractAll,
  onCancelExtraction,
  onSelectLayer,
  onSoloLayer,
  onUpdateLayer,
  onMoveLayer,
  onDeleteLayer,
  onRegenerateLayer,
  onAddCustomLayer,
  onDownloadLayerPng,
}) => {
  const [addingCustom, setAddingCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customPrompt, setCustomPrompt] = useState('');
  const [customDepth, setCustomDepth] = useState(0.75);

  // Photoshop order: highest zIndex (closest to camera) on top
  const layersTopDown = [...project.layers].sort((a, b) => b.zIndex - a.zIndex);
  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) || null;
  const enabledCount = project.layers.filter((l) => l.enabled).length;
  const pendingCount = project.layers.filter((l) => l.enabled && l.status !== 'ready').length;

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;
    onAddCustomLayer(
      customName.trim(),
      customPrompt.trim() || customName.trim(),
      customDepth
    );
    setCustomName('');
    setCustomPrompt('');
    setAddingCustom(false);
  };

  return (
    <aside className="flex h-full w-full flex-col border-l border-white/10 bg-[#131511] lg:w-[360px] shrink-0">
      {/* Top: Auto / Manual Split Controls */}
      <div className="border-b border-white/10 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#f0efe9]">레이어 분리 설정</h2>
          <span className="text-xs text-[#9c9e95] tabular-nums">
            {project.layers.length > 0 ? `${project.layers.length}개 레이어` : '분석 전'}
          </span>
        </div>

        {/* Mode Segmented Control */}
        <div className="grid grid-cols-2 rounded-xl border border-white/10 bg-[#0b0c0a] p-1 text-xs">
          <button
            type="button"
            disabled={isAnalyzing || isExtracting}
            onClick={() => onChangeSplitMode('auto')}
            className={`rounded-lg py-1.5 font-medium transition-colors ${
              splitMode === 'auto'
                ? 'bg-white/14 text-[#f0efe9]'
                : 'text-[#9c9e95] hover:text-[#f0efe9]'
            }`}
          >
            자동 객체 감지
          </button>
          <button
            type="button"
            disabled={isAnalyzing || isExtracting}
            onClick={() => onChangeSplitMode('manual')}
            className={`rounded-lg py-1.5 font-medium transition-colors ${
              splitMode === 'manual'
                ? 'bg-white/14 text-[#f0efe9]'
                : 'text-[#9c9e95] hover:text-[#f0efe9]'
            }`}
          >
            수동 개수 지정
          </button>
        </div>

        {splitMode === 'manual' && (
          <div className="flex items-center gap-3 rounded-xl border border-white/8 bg-[#0b0c0a]/70 px-3 py-2">
            <span className="text-xs text-[#9c9e95] shrink-0">목표 레이어</span>
            <input
              type="range"
              min={2}
              max={20}
              step={1}
              disabled={isAnalyzing || isExtracting}
              value={manualCount}
              onChange={(e) => onChangeManualCount(Number(e.target.value))}
              className="studio-slider flex-1"
            />
            <span className="w-8 text-right text-xs font-semibold text-[#d4ff3b] tabular-nums">
              {manualCount}개
            </span>
          </div>
        )}

        {/* Primary Workflow Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isAnalyzing || isExtracting}
            onClick={onAnalyze}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
              project.layers.length === 0
                ? 'bg-[#d4ff3b] text-[#0b0c0a] hover:bg-[#e1ff70]'
                : 'border border-white/14 bg-white/6 text-[#f0efe9] hover:bg-white/10'
            }`}
          >
            {isAnalyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wand2 className="w-3.5 h-3.5" />
            )}
            {isAnalyzing
              ? '장면 분석 중...'
              : project.layers.length === 0
              ? 'AI 장면 분석'
              : '다시 분석'}
          </button>

          {project.layers.length > 0 && !isExtracting && (
            <button
              type="button"
              disabled={isAnalyzing || enabledCount === 0}
              onClick={onExtractAll}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#d4ff3b] px-3 py-2.5 text-xs font-semibold text-[#0b0c0a] hover:bg-[#e1ff70] transition-colors disabled:opacity-45"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {pendingCount > 0 ? `레이어 추출 (${pendingCount})` : '전체 다시 추출'}
            </button>
          )}

          {isExtracting && (
            <button
              type="button"
              onClick={onCancelExtraction}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-400/40 bg-red-500/15 px-3 py-2.5 text-xs font-semibold text-red-200 hover:bg-red-500/25 transition-colors"
            >
              <Square className="w-3 h-3 fill-current" />
              중지 ({extractProgress.done}/{extractProgress.total})
            </button>
          )}
        </div>

        {/* Extraction Progress Bar */}
        {isExtracting && extractProgress.total > 0 && (
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-[#d4ff3b] transition-[width] duration-300"
                style={{
                  width: `${Math.round((extractProgress.done / extractProgress.total) * 100)}%`,
                }}
              />
            </div>
            <p className="text-[11px] text-[#9c9e95] tabular-nums">
              Nano Banana 3로 개별 RGBA 레이어 추출 중 ({extractProgress.done} / {extractProgress.total})
            </p>
          </div>
        )}

        {project.sceneSummary && (
          <p className="text-xs leading-relaxed text-[#9c9e95]">{project.sceneSummary}</p>
        )}
      </div>

      {/* Middle: Photoshop-style Layer Stack */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        <div className="flex items-center justify-between px-1 pb-1">
          <span className="text-xs font-medium text-[#9c9e95]">
            레이어 스택 (위가 앞쪽, 아래가 배경)
          </span>
          <button
            type="button"
            disabled={isExtracting}
            onClick={() => setAddingCustom((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#d4ff3b] hover:bg-[#d4ff3b]/10 transition-colors disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            추가
          </button>
        </div>

        {addingCustom && (
          <form
            onSubmit={handleCreateCustom}
            className="mb-2 space-y-2 rounded-xl border border-[#d4ff3b]/35 bg-[#191d15] p-3 text-xs"
          >
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="레이어 이름 (예: 오른쪽 유리컵)"
              className="w-full rounded-lg border border-white/12 bg-[#0b0c0a] px-2.5 py-1.5 text-[#f0efe9] placeholder:text-[#666960] focus:border-[#d4ff3b] focus:outline-none"
              autoFocus
            />
            <input
              type="text"
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder="추출 프롬프트 (영문 권장, 비워두면 이름 사용)"
              className="w-full rounded-lg border border-white/12 bg-[#0b0c0a] px-2.5 py-1.5 text-[#f0efe9] placeholder:text-[#666960] focus:border-[#d4ff3b] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9c9e95] tabular-nums">깊이 Z: {customDepth.toFixed(2)}</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={customDepth}
                onChange={(e) => setCustomDepth(Number(e.target.value))}
                className="studio-slider flex-1"
              />
            </div>
            <div className="flex justify-end gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setAddingCustom(false)}
                className="rounded-lg px-2.5 py-1 text-[#9c9e95] hover:text-[#f0efe9]"
              >
                취소
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#d4ff3b] px-3 py-1 font-semibold text-[#0b0c0a]"
              >
                추가 후 추출
              </button>
            </div>
          </form>
        )}

        {layersTopDown.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/12 p-6 text-center text-xs text-[#9c9e95] leading-relaxed">
            위의 <strong className="text-[#f0efe9]">AI 장면 분석</strong> 버튼을 누르면
            <br />
            이미지의 모든 객체와 깊이를 자동으로 파악해
            <br />
            레이어 목록을 구성합니다.
          </div>
        ) : (
          layersTopDown.map((layer) => {
            const isSelected = selectedLayerId === layer.id;
            const isSolo = soloLayerId === layer.id;
            const depthIndex = project.layers
              .slice()
              .sort((a, b) => a.zIndex - b.zIndex)
              .findIndex((l) => l.id === layer.id);

            return (
              <div
                key={layer.id}
                onClick={() => onSelectLayer(layer.id)}
                className={`group flex items-center gap-2.5 rounded-xl border p-2 cursor-pointer transition-colors ${
                  isSelected
                    ? 'border-[#d4ff3b]/55 bg-[#d4ff3b]/8'
                    : 'border-white/8 bg-[#181b16] hover:border-white/18'
                }`}
              >
                {/* Visibility or Plan Enable toggle */}
                {layer.status === 'ready' ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateLayer(layer.id, { visible: !layer.visible });
                    }}
                    className={`rounded-md p-1 transition-colors ${
                      layer.visible
                        ? 'text-[#f0efe9] hover:bg-white/10'
                        : 'text-[#5b5e55] hover:text-[#9c9e95]'
                    }`}
                    title={layer.visible ? '숨기기' : '보이기'}
                  >
                    {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateLayer(layer.id, { enabled: !layer.enabled });
                    }}
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                      layer.enabled
                        ? 'border-[#d4ff3b] bg-[#d4ff3b] text-[#0b0c0a]'
                        : 'border-white/25 bg-transparent'
                    }`}
                    title="추출 대상 포함 여부"
                  >
                    {layer.enabled && <Check className="w-3 h-3 stroke-[3]" />}
                  </button>
                )}

                {/* Thumbnail */}
                <div className="relative h-10 w-12 shrink-0 overflow-hidden rounded-lg border border-white/10 checkerboard-bg flex items-center justify-center">
                  {layer.imageUrl ? (
                    <img
                      src={layer.imageUrl}
                      alt={layer.name}
                      className="h-full w-full object-contain"
                    />
                  ) : layer.status === 'extracting' ? (
                    <Loader2 className="w-4 h-4 text-[#d4ff3b] animate-spin" />
                  ) : layer.status === 'error' ? (
                    <AlertCircle className="w-4 h-4 text-red-400" />
                  ) : (
                    <span className="text-[10px] text-[#7a7d74] tabular-nums">
                      {String(depthIndex + 1).padStart(2, '0')}
                    </span>
                  )}
                </div>

                {/* Title & Depth */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-[#7c7f76] tabular-nums">
                      {String(depthIndex + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate text-xs font-medium text-[#f0efe9]">
                      {layer.name}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#8d9086] tabular-nums">
                    <span>{layer.role === 'background' ? '배경' : `깊이 ${layer.depth.toFixed(2)}`}</span>
                    {layer.status === 'error' && (
                      <span className="text-red-400 truncate">실패</span>
                    )}
                    {layer.status === 'planned' && <span>대기</span>}
                  </div>
                </div>

                {/* Quick actions */}
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveLayer(layer.id, 'up');
                    }}
                    className="rounded p-1 text-[#9c9e95] hover:bg-white/10 hover:text-[#f0efe9]"
                    title="앞으로 이동"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveLayer(layer.id, 'down');
                    }}
                    className="rounded p-1 text-[#9c9e95] hover:bg-white/10 hover:text-[#f0efe9]"
                    title="뒤로 이동"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  {layer.status === 'ready' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSoloLayer(isSolo ? null : layer.id);
                      }}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        isSolo
                          ? 'bg-[#d4ff3b] text-[#0b0c0a]'
                          : 'text-[#9c9e95] hover:bg-white/10 hover:text-[#f0efe9]'
                      }`}
                      title="단독 보기 (Solo)"
                    >
                      S
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom: Selected Layer Detail Inspector */}
      {selectedLayer && (
        <div className="border-t border-white/10 bg-[#10120e] p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              value={selectedLayer.name}
              onChange={(e) => onUpdateLayer(selectedLayer.id, { name: e.target.value })}
              className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-semibold text-[#f0efe9] hover:border-white/12 focus:border-[#d4ff3b] focus:bg-[#0b0c0a] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onDeleteLayer(selectedLayer.id)}
              className="rounded-lg p-1.5 text-[#9c9e95] hover:bg-red-500/15 hover:text-red-300 transition-colors"
              title="레이어 삭제"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {selectedLayer.error && (
            <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
              {selectedLayer.error}
            </div>
          )}

          {/* Opacity + Depth Sliders */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex justify-between text-[11px] text-[#9c9e95] mb-1 tabular-nums">
                <span>불투명도</span>
                <span className="text-[#f0efe9]">{Math.round(selectedLayer.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={selectedLayer.opacity}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, { opacity: Number(e.target.value) })
                }
                className="studio-slider w-full"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-[#9c9e95] mb-1 tabular-nums">
                <span>깊이 (Z)</span>
                <span className="text-[#f0efe9]">{selectedLayer.depth.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={selectedLayer.depth}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, { depth: Number(e.target.value) })
                }
                className="studio-slider w-full"
              />
            </div>
          </div>

          {/* Blend mode & Position nudge */}
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-[#9c9e95] mb-1">블렌드</label>
              <select
                value={selectedLayer.blendMode}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, { blendMode: e.target.value as BlendMode })
                }
                className="w-full rounded-lg border border-white/12 bg-[#0b0c0a] px-2 py-1 text-xs text-[#f0efe9] focus:border-[#d4ff3b] focus:outline-none"
              >
                <option value="normal">Normal</option>
                <option value="multiply">Multiply</option>
                <option value="screen">Screen</option>
                <option value="overlay">Overlay</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#9c9e95] mb-1">X 보정 (px)</label>
              <input
                type="number"
                value={selectedLayer.offsetX}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, { offsetX: Number(e.target.value) || 0 })
                }
                className="w-full rounded-lg border border-white/12 bg-[#0b0c0a] px-2 py-1 text-xs text-[#f0efe9] tabular-nums focus:border-[#d4ff3b] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9c9e95] mb-1">Y 보정 (px)</label>
              <input
                type="number"
                value={selectedLayer.offsetY}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, { offsetY: Number(e.target.value) || 0 })
                }
                className="w-full rounded-lg border border-white/12 bg-[#0b0c0a] px-2 py-1 text-xs text-[#f0efe9] tabular-nums focus:border-[#d4ff3b] focus:outline-none"
              />
            </div>
          </div>

          {/* Extraction Prompt Editor */}
          <div>
            <label className="block text-[11px] text-[#9c9e95] mb-1">추출 프롬프트</label>
            <textarea
              rows={2}
              value={selectedLayer.extractionPrompt}
              onChange={(e) =>
                onUpdateLayer(selectedLayer.id, { extractionPrompt: e.target.value })
              }
              className="w-full resize-none rounded-lg border border-white/12 bg-[#0b0c0a] px-2.5 py-1.5 text-[11px] leading-relaxed text-[#f0efe9] focus:border-[#d4ff3b] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={selectedLayer.status === 'extracting'}
              onClick={() => onRegenerateLayer(selectedLayer.id)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/14 bg-white/6 px-3 py-2 text-xs font-medium text-[#f0efe9] hover:bg-white/12 transition-colors disabled:opacity-45"
            >
              {selectedLayer.status === 'extracting' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              이 레이어 다시 추출
            </button>
            {selectedLayer.status === 'ready' && selectedLayer.imageUrl && (
              <button
                type="button"
                onClick={() => onDownloadLayerPng(selectedLayer)}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/14 bg-white/6 px-3 py-2 text-xs font-medium text-[#f0efe9] hover:bg-white/12 transition-colors"
                title="이 레이어만 PNG 저장"
              >
                <Download className="w-3.5 h-3.5" />
                PNG
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
