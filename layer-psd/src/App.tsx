import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  Clock,
  Download,
  FileImage,
  FolderOpen,
  ImagePlus,
  Layers,
  Loader2,
  LogOut,
  Settings,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  ApiSettings,
  HealthResponse,
  LayerItem,
  ProjectDocument,
  SplitCountMode,
} from './types/layer';
import {
  analyzeImageApi,
  extractLayerApi,
  fetchHealth,
  inferClosestAspectRatioClient,
} from './services/api';
import {
  exportProjectToPsd,
  exportProjectToZip,
  exportSingleLayerPng,
  importPsdFile,
} from './utils/psdExport';
import {
  deleteProjectFromHistory,
  listProjectHistory,
  loadApiSettings,
  saveApiSettings,
  saveProjectToHistory,
} from './utils/storage';
import { loadDemoProject } from './utils/demoScene';
import { DepthStage, type StageViewMode } from './components/DepthStage';
import { InspectorPanel } from './components/InspectorPanel';
import { SettingsModal } from './components/SettingsModal';
import { HistoryDrawer } from './components/HistoryDrawer';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

function getImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('이미지 크기를 읽지 못했습니다.'));
    img.src = dataUrl;
  });
}

export default function App() {
  const [settings, setSettings] = useState<ApiSettings>(() => loadApiSettings());
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [project, setProject] = useState<ProjectDocument | null>(null);
  const [history, setHistory] = useState<ProjectDocument[]>([]);

  const [viewMode, setViewMode] = useState<StageViewMode>('depth');
  const [splitMode, setSplitMode] = useState<SplitCountMode>('auto');
  const [manualCount, setManualCount] = useState<number>(8);
  const [autoRunOnUpload, setAutoRunOnUpload] = useState<boolean>(true);

  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [soloLayerId, setSoloLayerId] = useState<string | null>(null);
  const [hoveredLayerId, setHoveredLayerId] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isExportingPsd, setIsExportingPsd] = useState(false);
  const [extractProgress, setExtractProgress] = useState({ done: 0, total: 0 });
  const [dragActive, setDragActive] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const psdInputRef = useRef<HTMLInputElement>(null);
  const projectRef = useRef<ProjectDocument | null>(null);
  projectRef.current = project;

  const showToast = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ text, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshHealth = useCallback(() => {
    fetchHealth()
      .then((h) => setHealth(h))
      .catch(() => setHealth(null));
  }, []);

  // Boot: load server health & local IndexedDB history (+ optional ?demo=1 preview)
  useEffect(() => {
    refreshHealth();
    listProjectHistory().then(setHistory);
    const params = new URLSearchParams(window.location.search);
    if (params.get('demo') === '1') {
      loadDemoProject()
        .then((demo) => {
          setProject(demo);
          setSelectedLayerId(demo.layers[demo.layers.length - 1]?.id || null);
        })
        .catch(() => {});
    }
  }, [refreshHealth]);

  const persistProject = useCallback(async (doc: ProjectDocument) => {
    await saveProjectToHistory(doc);
    const updated = await listProjectHistory();
    setHistory(updated);
  }, []);

  // Core: extract a list of layer IDs with controlled concurrency
  const runExtractionQueue = useCallback(
    async (baseDoc: ProjectDocument, targetIds: string[]) => {
      if (targetIds.length === 0) return;

      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;

      setIsExtracting(true);
      setExtractProgress({ done: 0, total: targetIds.length });

      const allObjectNames = baseDoc.layers
        .filter((l) => l.role === 'object')
        .map((l) => l.extractionPrompt || l.name);

      // Mark queued layers as extracting
      setProject((prev) => {
        if (!prev || prev.id !== baseDoc.id) return prev;
        return {
          ...prev,
          layers: prev.layers.map((l) =>
            targetIds.includes(l.id) ? { ...l, status: 'extracting', error: undefined } : l
          ),
        };
      });

      let completed = 0;
      const queue = [...targetIds];
      const concurrency = Math.max(1, Math.min(4, settings.concurrency || 2));

      const worker = async () => {
        while (queue.length > 0 && !ac.signal.aborted) {
          const id = queue.shift();
          if (!id) break;

          const currentDoc = projectRef.current || baseDoc;
          const layer = currentDoc.layers.find((l) => l.id === id);
          if (!layer) continue;

          try {
            const res = await extractLayerApi(settings, {
              sourceImageUrl: currentDoc.sourceImageUrl,
              role: layer.role,
              layerName: layer.name,
              extractionPrompt: layer.extractionPrompt,
              allObjectNames,
              width: currentDoc.width,
              height: currentDoc.height,
              aspectRatio: currentDoc.aspectRatio,
              signal: ac.signal,
            });

            setProject((prev) => {
              if (!prev || prev.id !== baseDoc.id) return prev;
              const nextDoc: ProjectDocument = {
                ...prev,
                updatedAt: Date.now(),
                layers: prev.layers.map((l) =>
                  l.id === id
                    ? {
                        ...l,
                        status: 'ready',
                        error: undefined,
                        imageUrl: res.imageUrl,
                        bounds: res.bounds,
                        coveragePct: res.coveragePct,
                      }
                    : l
                ),
              };
              projectRef.current = nextDoc;
              return nextDoc;
            });
          } catch (err) {
            if (ac.signal.aborted) break;
            const msg = err instanceof Error ? err.message : '추출 실패';
            setProject((prev) => {
              if (!prev || prev.id !== baseDoc.id) return prev;
              const nextDoc: ProjectDocument = {
                ...prev,
                layers: prev.layers.map((l) =>
                  l.id === id ? { ...l, status: 'error', error: msg } : l
                ),
              };
              projectRef.current = nextDoc;
              return nextDoc;
            });
          } finally {
            completed++;
            setExtractProgress({ done: completed, total: targetIds.length });
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, targetIds.length) }, () => worker()));

      setIsExtracting(false);
      refreshHealth();
      if (projectRef.current && projectRef.current.id === baseDoc.id) {
        await persistProject(projectRef.current);
        const readyNow = projectRef.current.layers.filter((l) => l.status === 'ready').length;
        if (!ac.signal.aborted) {
          showToast(`레이어 추출 완료 (${readyNow}/${projectRef.current.layers.length}개 준비됨)`);
        }
      }
    },
    [settings, persistProject, showToast]
  );

  // Core: Analyze scene with Gemini Vision
  const runAnalyze = useCallback(
    async (targetDoc?: ProjectDocument, triggerExtractAfter = false) => {
      const doc = targetDoc || projectRef.current;
      if (!doc) return;

      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;

      setIsAnalyzing(true);
      try {
        const res = await analyzeImageApi(settings, {
          imageUrl: doc.sourceImageUrl,
          mode: splitMode,
          targetCount: splitMode === 'manual' ? manualCount : undefined,
          language: 'ko',
          signal: ac.signal,
        });

        const plannedLayers: LayerItem[] = res.layers.map((item, idx) => ({
          id: `${item.id}_${idx}`,
          name: item.name,
          role: item.role,
          depth: item.depth,
          zIndex: idx,
          description: item.description,
          extractionPrompt: item.extractionPrompt,
          status: 'planned',
          bounds: { x: 0, y: 0, w: doc.width, h: doc.height },
          visible: true,
          opacity: 1,
          blendMode: 'normal',
          offsetX: 0,
          offsetY: 0,
          enabled: true,
        }));

        const nextDoc: ProjectDocument = {
          ...doc,
          sceneSummary: res.sceneSummary,
          layers: plannedLayers,
          updatedAt: Date.now(),
        };

        setProject(nextDoc);
        projectRef.current = nextDoc;
        setSelectedLayerId(plannedLayers[plannedLayers.length - 1]?.id || null);
        setSoloLayerId(null);
        showToast(`${plannedLayers.length}개 깊이 레이어 분석 완료`);

        if (triggerExtractAfter) {
          await runExtractionQueue(
            nextDoc,
            plannedLayers.map((l) => l.id)
          );
        }
      } catch (err) {
        if (!ac.signal.aborted) {
          showToast(err instanceof Error ? err.message : '장면 분석에 실패했습니다.', 'err');
        }
      } finally {
        setIsAnalyzing(false);
        refreshHealth();
      }
    },
    [settings, splitMode, manualCount, runExtractionQueue, showToast]
  );

  // Load uploaded image or PSD file
  const handleFileSelected = useCallback(
    async (file: File) => {
      if (file.name.toLowerCase().endsWith('.psd')) {
        try {
          const imported = await importPsdFile(file);
          setProject(imported);
          setSelectedLayerId(imported.layers[imported.layers.length - 1]?.id || null);
          setSoloLayerId(null);
          setViewMode('depth');
          await persistProject(imported);
          showToast(`PSD 불러오기 완료 (${imported.layers.length}개 레이어)`);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'PSD 파일을 열지 못했습니다.', 'err');
        }
        return;
      }

      if (!file.type.startsWith('image/')) {
        showToast('이미지 파일(PNG, JPG, WebP) 또는 PSD 파일을 선택해 주세요.', 'err');
        return;
      }

      try {
        const dataUrl = await readFileAsDataUrl(file);
        const { width, height } = await getImageDimensions(dataUrl);
        const now = Date.now();
        const newDoc: ProjectDocument = {
          id: `proj-${now}`,
          name: file.name.replace(/\.[^.]+$/, '') || 'Untitled_Scene',
          sourceImageUrl: dataUrl,
          width,
          height,
          aspectRatio: inferClosestAspectRatioClient(width, height),
          layers: [],
          createdAt: now,
          updatedAt: now,
        };
        setProject(newDoc);
        projectRef.current = newDoc;
        setSelectedLayerId(null);
        setSoloLayerId(null);
        setViewMode('depth');

        if (autoRunOnUpload) {
          await runAnalyze(newDoc, true);
        } else {
          await runAnalyze(newDoc, false);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '이미지를 불러오지 못했습니다.', 'err');
      }
    },
    [autoRunOnUpload, persistProject, runAnalyze, showToast]
  );

  // Global clipboard paste support (Cmd+V / Ctrl+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            handleFileSelected(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFileSelected]);

  const handleExtractAll = () => {
    if (!project) return;
    const pending = project.layers.filter((l) => l.enabled && l.status !== 'ready');
    const targets = pending.length > 0 ? pending : project.layers.filter((l) => l.enabled);
    runExtractionQueue(
      project,
      targets.map((l) => l.id)
    );
  };

  const handleCancelExtraction = () => {
    abortRef.current?.abort();
    setIsExtracting(false);
    setProject((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        layers: prev.layers.map((l) =>
          l.status === 'extracting' ? { ...l, status: l.imageUrl ? 'ready' : 'planned' } : l
        ),
      };
    });
    showToast('추출 작업이 중지되었습니다.');
  };

  const handleUpdateLayer = (id: string, patch: Partial<LayerItem>) => {
    setProject((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        updatedAt: Date.now(),
        layers: prev.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      };
    });
  };

  const handleMoveLayer = (id: string, direction: 'up' | 'down') => {
    setProject((prev) => {
      if (!prev) return prev;
      const ordered = [...prev.layers].sort((a, b) => a.zIndex - b.zIndex);
      const idx = ordered.findIndex((l) => l.id === id);
      if (idx === -1) return prev;
      // 'up' means higher zIndex (closer to camera), 'down' means lower zIndex
      const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
      if (targetIdx < 0 || targetIdx >= ordered.length) return prev;
      [ordered[idx], ordered[targetIdx]] = [ordered[targetIdx], ordered[idx]];
      const remapped = ordered.map((l, i) => ({
        ...l,
        zIndex: i,
        depth:
          ordered.length <= 1
            ? 0
            : Number((i / (ordered.length - 1)).toFixed(2)),
      }));
      return { ...prev, layers: remapped, updatedAt: Date.now() };
    });
  };

  const handleDeleteLayer = (id: string) => {
    setProject((prev) => {
      if (!prev) return prev;
      const nextLayers = prev.layers
        .filter((l) => l.id !== id)
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((l, i) => ({ ...l, zIndex: i }));
      return { ...prev, layers: nextLayers, updatedAt: Date.now() };
    });
    if (selectedLayerId === id) setSelectedLayerId(null);
    if (soloLayerId === id) setSoloLayerId(null);
  };

  const handleRegenerateLayer = (id: string) => {
    if (!project) return;
    runExtractionQueue(project, [id]);
  };

  const handleAddCustomLayer = (name: string, prompt: string, depth: number) => {
    if (!project) return;
    const newId = `custom_${Date.now()}`;
    const newLayer: LayerItem = {
      id: newId,
      name,
      role: 'object',
      depth,
      zIndex: project.layers.length,
      description: name,
      extractionPrompt: prompt,
      status: 'planned',
      bounds: { x: 0, y: 0, w: project.width, h: project.height },
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      offsetX: 0,
      offsetY: 0,
      enabled: true,
    };
    const nextDoc: ProjectDocument = {
      ...project,
      layers: [...project.layers, newLayer],
      updatedAt: Date.now(),
    };
    setProject(nextDoc);
    projectRef.current = nextDoc;
    setSelectedLayerId(newId);
    runExtractionQueue(nextDoc, [newId]);
  };

  const handleExportPsd = async () => {
    if (!project) return;
    setIsExportingPsd(true);
    try {
      const res = await exportProjectToPsd(project);
      const mb = (res.byteLength / (1024 * 1024)).toFixed(2);
      showToast(`PSD 내보내기 완료 (${res.layerCount}개 레이어 · ${mb} MB)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PSD 내보내기 실패', 'err');
    } finally {
      setIsExportingPsd(false);
    }
  };

  const handleExportZip = async () => {
    if (!project) return;
    try {
      await exportProjectToZip(project);
      showToast('PNG 레이어 ZIP 패키지 저장 완료');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ZIP 내보내기 실패', 'err');
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.reload();
    }
  };

  const handleLoadDemo = async () => {
    try {
      const demo = await loadDemoProject();
      setProject(demo);
      setSelectedLayerId(demo.layers[demo.layers.length - 1]?.id || null);
      setSoloLayerId(null);
      setViewMode('depth');
      showToast(`${demo.layers.length}개 실사 깊이 레이어 데모가 로드되었습니다. Play 또는 슬라이더를 움직여 보세요!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '데모 씬을 불러오지 못했습니다.', 'err');
    }
  };

  const readyLayerCount = project
    ? project.layers.filter((l) => l.status === 'ready' && Boolean(l.imageUrl)).length
    : 0;
  const hasApiKey = Boolean(settings.apiKey.trim() || health?.hasServerKey);

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-[#0b0c0a] text-[#f0efe9]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleFileSelected(file);
      }}
    >
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.psd"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileSelected(f);
          e.target.value = '';
        }}
      />
      <input
        ref={psdInputRef}
        type="file"
        accept=".psd"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {/* Compact Single-Line Studio Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-[#10120e] px-4">
        {/* Left: Brand + Project Name */}
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setProject(null)}
            className="flex items-center gap-2 text-left group"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#d4ff3b] text-[#0b0c0a]">
              <Layers className="w-4 h-4 stroke-[2.4]" />
            </span>
            <span className="text-base font-bold tracking-tight text-[#f0efe9]">
              LayerD
            </span>
          </button>

          {project && (
            <>
              <span className="h-4 w-px bg-white/12" />
              <input
                type="text"
                value={project.name}
                onChange={(e) =>
                  setProject((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                }
                className="w-36 sm:w-48 truncate rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-[#f0efe9] hover:border-white/12 focus:border-[#d4ff3b] focus:bg-[#0b0c0a] focus:outline-none"
              />
              <span className="hidden md:inline text-xs text-[#9c9e95] tabular-nums">
                {project.width}×{project.height}
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 text-xs text-[#c8cac1] hover:bg-white/10 hover:text-[#f0efe9] transition-colors"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                새 이미지
              </button>
            </>
          )}
        </div>

        {/* Center: View Mode Switcher */}
        {project && (
          <div className="hidden md:flex items-center rounded-xl border border-white/10 bg-[#0b0c0a] p-1 text-xs">
            {(
              [
                { id: 'depth', label: '3D 깊이 분해' },
                { id: 'parallax', label: '2.5D 패럴랙스' },
                { id: 'compare', label: '원본 비교' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`rounded-lg px-3 py-1 font-medium transition-colors ${
                  viewMode === tab.id
                    ? 'bg-white/14 text-[#f0efe9]'
                    : 'text-[#9c9e95] hover:text-[#f0efe9]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {/* Right: Utility & Export Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/4 px-2.5 py-1.5 text-xs text-[#c8cac1] hover:bg-white/10 hover:text-[#f0efe9] transition-colors"
            title="로컬 작업 기록"
          >
            <Clock className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">기록</span>
            {history.length > 0 && (
              <span className="text-[10px] text-[#9c9e95] tabular-nums">{history.length}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => psdInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/4 px-2.5 py-1.5 text-xs text-[#c8cac1] hover:bg-white/10 hover:text-[#f0efe9] transition-colors"
            title="기존 PSD 파일 열기"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">PSD 열기</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/4 px-2.5 py-1.5 text-xs text-[#c8cac1] hover:bg-white/10 hover:text-[#f0efe9] transition-colors"
            title="Gemini API 설정"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                hasApiKey ? 'bg-[#d4ff3b]' : 'bg-amber-400'
              }`}
            />
            {health?.quota && (
              <span className="hidden sm:inline text-[11px] text-[#9c9e95] tabular-nums">
                {health.quota.used}/{health.quota.limit}
              </span>
            )}
            <Settings className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/4 px-2.5 py-1.5 text-xs text-[#c8cac1] hover:bg-white/10 hover:text-[#f0efe9] transition-colors"
            title="로그아웃"
            aria-label="로그아웃"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>

          {project && readyLayerCount > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportZip}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/6 px-2.5 py-1.5 text-xs font-medium text-[#f0efe9] hover:bg-white/12 transition-colors"
                title="개별 PNG + JSON ZIP 다운로드"
              >
                <Archive className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">ZIP</span>
              </button>

              <button
                type="button"
                disabled={isExportingPsd}
                onClick={handleExportPsd}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#d4ff3b] px-3.5 py-1.5 text-xs font-semibold text-[#0b0c0a] hover:bg-[#e1ff70] transition-colors disabled:opacity-50"
              >
                {isExportingPsd ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5 stroke-[2.3]" />
                )}
                PSD 내보내기
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Workspace */}
      {!project ? (
        /* Immediate Tool Dropzone Canvas */
        <main className="relative flex flex-1 flex-col items-center justify-center p-6 overflow-y-auto">
          <div
            className={`w-full max-w-2xl rounded-2xl border-2 border-dashed p-8 sm:p-10 text-center transition-colors ${
              dragActive
                ? 'border-[#d4ff3b] bg-[#d4ff3b]/8'
                : 'border-white/14 bg-[#121410] hover:border-white/24'
            }`}
          >
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1c2018] border border-white/10 text-[#d4ff3b]">
              <Upload className="w-6 h-6" />
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#f0efe9]">
              사진을 깊이별 투명 레이어로 분리하고 PSD로 받으세요
            </h1>
            <p className="mx-auto mt-2.5 max-w-lg text-sm text-[#9c9e95] leading-relaxed">
              Nano Banana 3의 6개 제한을 넘어, AI가 객체 수만큼 자동으로 파악하거나 원하는 개수(2~20개)로
              개별 RGBA 레이어를 추출해 3D 깊이로 탐색하고 Photoshop PSD로 한 번에 내보냅니다.
            </p>

            {/* Quick Mode Pre-selector */}
            <div className="mx-auto mt-6 max-w-md rounded-xl border border-white/10 bg-[#0b0c0a] p-3.5 text-left space-y-3">
              <div className="grid grid-cols-2 rounded-lg bg-[#151812] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setSplitMode('auto')}
                  className={`rounded-md py-1.5 font-medium transition-colors ${
                    splitMode === 'auto'
                      ? 'bg-white/14 text-[#f0efe9]'
                      : 'text-[#9c9e95] hover:text-[#f0efe9]'
                  }`}
                >
                  자동 객체 수 감지
                </button>
                <button
                  type="button"
                  onClick={() => setSplitMode('manual')}
                  className={`rounded-md py-1.5 font-medium transition-colors ${
                    splitMode === 'manual'
                      ? 'bg-white/14 text-[#f0efe9]'
                      : 'text-[#9c9e95] hover:text-[#f0efe9]'
                  }`}
                >
                  수동 레이어 개수
                </button>
              </div>

              {splitMode === 'manual' && (
                <div className="flex items-center gap-3 px-1">
                  <span className="text-xs text-[#9c9e95] shrink-0">레이어 개수</span>
                  <input
                    type="range"
                    min={2}
                    max={20}
                    step={1}
                    value={manualCount}
                    onChange={(e) => setManualCount(Number(e.target.value))}
                    className="studio-slider flex-1"
                  />
                  <span className="w-9 text-right text-xs font-semibold text-[#d4ff3b] tabular-nums">
                    {manualCount}개
                  </span>
                </div>
              )}

              <label className="flex items-center justify-between gap-2 px-1 text-xs text-[#9c9e95] cursor-pointer">
                <span>업로드 즉시 분석 후 바로 모든 레이어 추출까지 진행</span>
                <input
                  type="checkbox"
                  checked={autoRunOnUpload}
                  onChange={(e) => setAutoRunOnUpload(e.target.checked)}
                  className="h-4 w-4 accent-[#d4ff3b] rounded cursor-pointer"
                />
              </label>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#d4ff3b] px-5 py-2.5 text-sm font-semibold text-[#0b0c0a] hover:bg-[#e1ff70] transition-colors"
              >
                <FileImage className="w-4 h-4" />
                이미지 선택 (또는 드래그 · Cmd+V)
              </button>

              <button
                type="button"
                onClick={handleLoadDemo}
                className="inline-flex items-center gap-2 rounded-xl border border-white/14 bg-white/5 px-4 py-2.5 text-sm font-medium text-[#f0efe9] hover:bg-white/10 transition-colors"
              >
                <Sparkles className="w-4 h-4 text-[#d4ff3b]" />
                실사 데모로 바로 체험
              </button>
            </div>
          </div>

          {history.length > 0 && (
            <div className="mt-6 w-full max-w-2xl">
              <div className="mb-2 flex items-center justify-between text-xs text-[#9c9e95]">
                <span>최근 작업</span>
                <span>{history.length}개 저장됨</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {history.slice(0, 4).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setProject(item);
                      setSelectedLayerId(item.layers[item.layers.length - 1]?.id || null);
                    }}
                    className="group overflow-hidden rounded-xl border border-white/10 bg-[#131511] text-left hover:border-[#d4ff3b]/50 transition-colors"
                  >
                    <img
                      src={item.sourceImageUrl}
                      alt={item.name}
                      className="h-20 w-full object-cover"
                    />
                    <div className="px-2.5 py-2">
                      <div className="truncate text-xs font-medium text-[#f0efe9]">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-[#9c9e95] tabular-nums">
                        {item.layers.filter((l) => l.status === 'ready').length}개 레이어
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </main>
      ) : (
        /* Active Studio Workspace: Left 3D Depth Stage + Right Inspector Panel */
        <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
          <div className="flex-1 min-w-0 min-h-[380px]">
            <DepthStage
              project={project}
              viewMode={viewMode}
              selectedLayerId={selectedLayerId}
              soloLayerId={soloLayerId}
              hoveredLayerId={hoveredLayerId}
              onSelectLayer={setSelectedLayerId}
              onSoloLayer={setSoloLayerId}
              onHoverLayer={setHoveredLayerId}
              onExtractAll={handleExtractAll}
              isAnalyzing={isAnalyzing}
              isExtracting={isExtracting}
              extractProgress={extractProgress}
            />
          </div>

          <InspectorPanel
            project={project}
            splitMode={splitMode}
            manualCount={manualCount}
            selectedLayerId={selectedLayerId}
            soloLayerId={soloLayerId}
            isAnalyzing={isAnalyzing}
            isExtracting={isExtracting}
            extractProgress={extractProgress}
            onChangeSplitMode={setSplitMode}
            onChangeManualCount={setManualCount}
            onAnalyze={() => runAnalyze(project, false)}
            onExtractAll={handleExtractAll}
            onCancelExtraction={handleCancelExtraction}
            onSelectLayer={setSelectedLayerId}
            onSoloLayer={setSoloLayerId}
            onUpdateLayer={handleUpdateLayer}
            onMoveLayer={handleMoveLayer}
            onDeleteLayer={handleDeleteLayer}
            onRegenerateLayer={handleRegenerateLayer}
            onAddCustomLayer={handleAddCustomLayer}
            onDownloadLayerPng={(layer) =>
              exportSingleLayerPng(layer).catch((e) =>
                showToast(e instanceof Error ? e.message : 'PNG 저장 실패', 'err')
              )
            }
          />
        </div>
      )}

      {/* Drag Overlay */}
      {dragActive && project && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs">
          <div className="rounded-2xl border-2 border-dashed border-[#d4ff3b] bg-[#131511] px-10 py-8 text-center">
            <Upload className="mx-auto mb-3 h-8 w-8 text-[#d4ff3b]" />
            <p className="text-base font-semibold text-[#f0efe9]">
              여기에 이미지 또는 PSD 파일을 놓으세요
            </p>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 left-5 z-50 max-w-md rounded-xl border px-4 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-md ${
            toast.type === 'err'
              ? 'border-red-400/40 bg-red-950/90 text-red-100'
              : 'border-[#d4ff3b]/35 bg-[#161a12]/95 text-[#f0efe9]'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Modals */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        health={health}
        onSave={(next) => {
          setSettings(next);
          saveApiSettings(next);
          showToast('API 설정이 저장되었습니다.');
        }}
        onClose={() => setSettingsOpen(false)}
      />

      <HistoryDrawer
        open={historyOpen}
        projects={history}
        currentProjectId={project?.id}
        onSelect={(doc) => {
          setProject(doc);
          setSelectedLayerId(doc.layers[doc.layers.length - 1]?.id || null);
          setSoloLayerId(null);
        }}
        onDelete={async (id) => {
          await deleteProjectFromHistory(id);
          setHistory(await listProjectHistory());
        }}
        onClose={() => setHistoryOpen(false)}
      />
    </div>
  );
}
