import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  KeyRound,
  Bone,
  Hand,
  SlidersHorizontal,
  Download,
  Film,
  Layers,
  Image as ImageIcon,
  Archive,
  Eye,
  EyeOff,
  Wrench,
  Plus,
  Loader2,
  CheckCircle2,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Home,
  Play,
  Wand2,
  Sun,
  Moon,
  Cpu,
  Clapperboard,
  AlertCircle,
  Grid3X3,
} from 'lucide-react';
import type {
  ChoreographyClip,
  ExpressionId,
  MotionId,
  RigParams,
  StageBackground,
} from './types/rig';
import type { BoneNode, SkeletonActionId, StudioProject } from './types/skeleton';
import { UnifiedStage } from './components/UnifiedStage';
import { CreatorWizardModal } from './components/CreatorWizardModal';
import { ApiKeyModal } from './components/ApiKeyModal';
import { createEmeraldDragonPreset, loadLive2DPreset } from './services/presets';
import {
  choreographMotionWithAstraApi,
  fetchServerHealth,
  getSavedApiKey,
  getSavedOpenAiKey,
} from './services/api';
import {
  exportCanvasAnimatedGif,
  exportCanvasPng,
  exportProjectPsd,
  exportProjectZip,
} from './utils/exporters';
import { DEFAULT_ASTRA_CHOREOGRAPHIES } from './engine/choreography';

interface Live2DActionBtn {
  id: string;
  label: string;
  expression?: ExpressionId;
  motion?: MotionId;
}

const LIVE2D_ACTIONS: Live2DActionBtn[] = [
  { id: 'idle', label: '대기 Idle', expression: 'normal' },
  { id: 'happy', label: '웃기 Smile', expression: 'happy', motion: 'nod' },
  { id: 'wink', label: '윙크 Wink', expression: 'wink', motion: 'tilt' },
  { id: 'bounce', label: '점프 Bounce', expression: 'happy', motion: 'bounce' },
  { id: 'surprised', label: '놀람 Surprised', expression: 'surprised' },
  { id: 'shy', label: '수줍 Blush', expression: 'shy_puff', motion: 'tilt' },
  { id: 'tsun', label: '화남 Angry', expression: 'tsun' },
  { id: 'sleepy', label: '졸림 Sleepy', expression: 'sleepy' },
  { id: 'talk', label: '말하기 Talk', expression: 'normal', motion: 'talk' },
  { id: 'breeze', label: '바람 Breeze', expression: 'happy', motion: 'breeze' },
];

const CREATURE_ACTIONS: { id: SkeletonActionId; label: string }[] = [
  { id: 'idle', label: 'Idle' },
  { id: 'fly', label: 'Fly' },
  { id: 'walk', label: 'Walk' },
  { id: 'roar', label: 'Roar' },
  { id: 'jump', label: 'Jump' },
];

const HUMANOID_SKEL_ACTIONS: { id: SkeletonActionId; label: string }[] = [
  { id: 'idle', label: '대기 Idle' },
  { id: 'wave', label: '인사 Wave' },
  { id: 'walk', label: '걷기 Walk' },
  { id: 'jump', label: '점프 Jump' },
  { id: 'dance', label: '신남 Dance' },
];

const ASTRA_DIRECTOR_SUGGESTIONS = [
  '깜짝 놀랐다가 수줍게 볼을 붉히며 고개 갸웃',
  '신나게 노래 부르며 양팔 흔들고 윙크하기',
  '도도하게 한쪽 눈썹 올리며 씩 미소짓기',
  '은하수 바람에 머리카락 날리며 아련하게 눈 감았다 뜨기',
];

type InspectorTab = 'director' | 'layers' | 'export';

export default function App() {
  const [view, setView] = useState<'home' | 'studio'>('home');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [projects, setProjects] = useState<StudioProject[]>(() => [createEmeraldDragonPreset()]);
  const [activeId, setActiveId] = useState<string>('preset-emerald-dragon');

  // Server & modals
  const [hasGeminiServerKey, setHasGeminiServerKey] = useState(false);
  const [hasAstraServerKey, setHasAstraServerKey] = useState(false);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [apiModalOpen, setApiModalOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('director');

  // Stage interactive controls
  const [showBones, setShowBones] = useState(true);
  const [editBonesMode, setEditBonesMode] = useState(false);
  const [cursorFollow, setCursorFollow] = useState(true);
  const [autoBlink, setAutoBlink] = useState(true);
  const [physicsEnabled, setPhysicsEnabled] = useState(true);
  const [showMesh, setShowMesh] = useState(false);
  const [highlightedPartId, setHighlightedPartId] = useState<string | null>(null);
  const [stageBg, setStageBg] = useState<StageBackground>('dark');
  const [animIntensity, setAnimIntensity] = useState(1.0);

  // Active actions, expressions & Astra 6.3 choreography
  const [activeLive2DAction, setActiveLive2DAction] = useState<string>('idle');
  const [live2dExpression, setLive2dExpression] = useState<ExpressionId>('normal');
  const [live2dMotionPulse, setLive2dMotionPulse] = useState<{ id: MotionId; seq: number } | null>(null);
  const [activeChoreography, setActiveChoreography] = useState<{ clip: ChoreographyClip; seq: number } | null>(null);
  const [live2dSliders, setLive2dSliders] = useState<Partial<RigParams>>({});
  const [skeletonAction, setSkeletonAction] = useState<SkeletonActionId>('idle');

  // Astra 6.3 Live Choreography prompt
  const [directorPrompt, setDirectorPrompt] = useState(ASTRA_DIRECTOR_SUGGESTIONS[0]);
  const [directorLoop, setDirectorLoop] = useState(false);
  const [directorBusy, setDirectorBusy] = useState(false);
  const [directorErr, setDirectorErr] = useState<string | null>(null);

  // Bone interaction status
  const [letGoSeq, setLetGoSeq] = useState(0);
  const [activeBoneLabel, setActiveBoneLabel] = useState<string | null>(null);

  // Export & toast states
  const [exportingGifPct, setExportingGifPct] = useState<number | null>(null);
  const [includeBonesInExport, setIncludeBonesInExport] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const toggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('theme', next ? 'dark' : 'light');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleCanvasRefs = useCallback(
    (gl: HTMLCanvasElement | null, ov: HTMLCanvasElement | null) => {
      webglCanvasRef.current = gl;
      overlayCanvasRef.current = ov;
    },
    []
  );

  // Load server health + built-in Live2D demos on mount
  useEffect(() => {
    fetchServerHealth()
      .then((res) => {
        setHasGeminiServerKey(Boolean(res.hasGeminiServerKey ?? res.hasServerKey));
        setHasAstraServerKey(Boolean(res.hasAstraServerKey));
      })
      .catch(() => {});

    Promise.allSettled([
      loadLive2DPreset('astra-star', '아스트라 스타라이트'),
      loadLive2DPreset('re7-girl', '미소녀 Live2D'),
      loadLive2DPreset('re7-pro', '프로 Live2D'),
    ]).then((results) => {
      const loaded: StudioProject[] = [];
      for (const r of results) {
        if (r.status === 'fulfilled') loaded.push(r.value);
      }
      if (loaded.length > 0) {
        setProjects((prev) => [...loaded, ...prev.filter((p) => !loaded.some((l) => l.id === p.id))]);
        setActiveId(loaded[0].id);
      }
    });
  }, []);

  const activeProject = projects.find((p) => p.id === activeId) || projects[0];
  const hasAnyGeminiKey = hasGeminiServerKey || Boolean(getSavedApiKey());
  const hasAnyAstraKey = hasAstraServerKey || Boolean(getSavedOpenAiKey());

  const triggerToast = useCallback((msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast(null), 3200);
  }, []);

  const openProjectInStudio = (id: string) => {
    setActiveId(id);
    setView('studio');
    setEditBonesMode(false);
    setActiveBoneLabel(null);
    setLive2dExpression('normal');
    setActiveLive2DAction('idle');
    setActiveChoreography(null);
    setSkeletonAction('idle');
    setLive2dSliders({});
    setHighlightedPartId(null);
    setDirectorErr(null);
  };

  const handleProjectCreated = (project: StudioProject) => {
    setProjects((prev) => [project, ...prev]);
    openProjectInStudio(project.id);
    setShowBones(true);
    triggerToast(`'${project.name}' 캐릭터가 완성되었습니다!`);
  };

  const handleUpdateBones = useCallback(
    (updatedBones: BoneNode[]) => {
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== activeId) return p;
          if (p.mode === 'skeleton') {
            return { ...p, skeleton: { ...p.skeleton, bones: updatedBones } };
          }
          return { ...p, bones: updatedBones };
        })
      );
    },
    [activeId]
  );

  const handleTogglePartVisibility = (partId: string) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeId || p.mode !== 'live2d') return p;
        return {
          ...p,
          avatar: {
            ...p.avatar,
            parts: p.avatar.parts.map((part) =>
              part.id === partId ? { ...part, visible: !part.visible } : part
            ),
          },
        };
      })
    );
  };

  const handleResetBonePositions = () => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeId) return p;
        const restored = p.initialBones.map((b) => ({ ...b }));
        if (p.mode === 'skeleton') {
          return { ...p, skeleton: { ...p.skeleton, bones: restored } };
        }
        return { ...p, bones: restored };
      })
    );
    setLetGoSeq((n) => n + 1);
    setEditBonesMode(false);
    setActiveBoneLabel(null);
    triggerToast('본 위치와 포즈가 처음 상태로 초기화되었습니다.');
  };

  const handlePlayChoreography = (clip: ChoreographyClip) => {
    setActiveLive2DAction(`choreo:${clip.id}`);
    setActiveChoreography((prev) => ({ clip, seq: (prev?.seq || 0) + 1 }));
  };

  const handleGenerateAstraMotion = async () => {
    if (activeProject.mode !== 'live2d') return;
    if (!directorPrompt.trim()) {
      setDirectorErr('연출할 표정이나 모션 설명을 입력해 주세요.');
      return;
    }
    setDirectorBusy(true);
    setDirectorErr(null);
    try {
      const res = await choreographMotionWithAstraApi({
        prompt: directorPrompt.trim(),
        characterName: activeProject.name,
        characterNote: activeProject.avatar.astraAnalysis || activeProject.avatar.modelNote,
        loop: directorLoop,
      });

      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== activeProject.id || p.mode !== 'live2d') return p;
          const existing = p.avatar.choreographies || DEFAULT_ASTRA_CHOREOGRAPHIES;
          return {
            ...p,
            avatar: {
              ...p.avatar,
              choreographies: [res.clip, ...existing.filter((c) => c.id !== res.clip.id)],
            },
          };
        })
      );

      handlePlayChoreography(res.clip);
      triggerToast(`GPT-6.3 Astra 연출 '${res.clip.title}' 재생 중!`);
    } catch (err) {
      setDirectorErr(err instanceof Error ? err.message : 'AI 모션 연출에 실패했습니다.');
    } finally {
      setDirectorBusy(false);
    }
  };

  const handleExportGif = async () => {
    const gl = webglCanvasRef.current;
    if (!gl || exportingGifPct !== null) return;
    setExportingGifPct(1);
    try {
      const bgHex =
        stageBg === 'studio' ? '#f1f5f9' : stageBg === 'chroma' ? '#00b140' : '#121513';
      await exportCanvasAnimatedGif({
        sourceCanvas: gl,
        overlayCanvas: overlayCanvasRef.current,
        includeBones: includeBonesInExport && showBones,
        filename: `${activeProject.name}_${activeProject.mode === 'live2d' ? activeLive2DAction : skeletonAction}`,
        durationMs: 2400,
        fps: 15,
        maxDimension: 480,
        backgroundColor: bgHex,
        onProgress: (pct) => setExportingGifPct(pct),
      });
      triggerToast('움직이는 GIF 애니메이션이 저장되었습니다!');
    } catch (err) {
      triggerToast(err instanceof Error ? err.message : 'GIF 내보내기 실패');
    } finally {
      setExportingGifPct(null);
    }
  };

  const handleExportPsd = async () => {
    try {
      await exportProjectPsd(activeProject);
      triggerToast('포토샵/Live2D용 PSD 파일이 저장되었습니다!');
    } catch (err) {
      triggerToast(err instanceof Error ? err.message : 'PSD 내보내기 실패');
    }
  };

  const handleExportPng = () => {
    const gl = webglCanvasRef.current;
    if (!gl) return;
    exportCanvasPng(gl, activeProject.name, overlayCanvasRef.current, includeBonesInExport && showBones);
    triggerToast('투명 PNG 스냅샷이 저장되었습니다!');
  };

  const handleExportZip = async () => {
    try {
      await exportProjectZip(activeProject);
      triggerToast('프로젝트 ZIP 백업이 저장되었습니다!');
    } catch (err) {
      triggerToast(err instanceof Error ? err.message : 'ZIP 내보내기 실패');
    }
  };

  const currentSkelActions =
    activeProject.mode === 'skeleton' && activeProject.skeleton.kind === 'creature'
      ? CREATURE_ACTIONS
      : HUMANOID_SKEL_ACTIONS;

  const activeChoreographies: ChoreographyClip[] =
    activeProject.mode === 'live2d'
      ? activeProject.avatar.choreographies && activeProject.avatar.choreographies.length > 0
        ? activeProject.avatar.choreographies
        : DEFAULT_ASTRA_CHOREOGRAPHIES
      : [];

  const demoProjects = projects.filter((p) => p.isPreset);
  const myProjects = projects.filter((p) => !p.isPreset);

  return (
    <div className="h-screen w-screen flex flex-col bg-zinc-50 dark:bg-[#0b0d0c] text-zinc-900 dark:text-zinc-100 overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 shrink-0 px-4 border-b border-zinc-200 dark:border-white/10 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md flex items-center justify-between gap-3 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setView('home')}
            className="flex items-center gap-2 shrink-0 hover:opacity-90 transition text-left"
            title="홈 화면으로"
          >
            <div className="w-8 h-8 rounded-xl bg-lime-400 text-zinc-950 flex items-center justify-center font-black shadow-md shadow-lime-400/20">
              <Bone className="w-4 h-4" />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
                Nano2D Studio
              </div>
              <div className="text-[10px] text-lime-700 dark:text-lime-400/90 font-semibold">
                Nano Banana 3 × GPT-6.3 Astra
              </div>
            </div>
          </button>

          {view === 'studio' && (
            <>
              <div className="h-5 w-px bg-zinc-200 dark:bg-white/10 mx-1 hidden sm:block" />
              <button
                type="button"
                onClick={() => setView('home')}
                className="px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-white/10 text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5 shrink-0 transition"
              >
                <Home className="w-3.5 h-3.5 text-lime-600 dark:text-lime-400" />
                <span className="hidden sm:inline">홈</span>
              </button>

              {/* Character / Preset Switcher */}
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {projects.map((p) => {
                  const selected = p.id === activeProject.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => openProjectInStudio(p.id)}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs font-medium shrink-0 transition ${
                        selected
                          ? 'bg-lime-500/15 border-lime-500/50 text-lime-800 dark:text-lime-200'
                          : 'bg-zinc-100/80 dark:bg-zinc-900/80 border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      <img
                        src={p.thumbnailUrl}
                        alt={p.name}
                        className="w-5 h-5 rounded-md object-cover bg-zinc-200 dark:bg-zinc-800"
                      />
                      <span className="max-w-[120px] truncate">{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Right Header Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCreatorOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-lime-400 hover:bg-lime-300 text-zinc-950 text-xs font-bold flex items-center gap-1.5 shadow-md shadow-lime-400/15 transition"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>새 캐릭터 만들기</span>
          </button>

          <button
            type="button"
            onClick={() => setApiModalOpen(true)}
            className="px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-white/10 text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5 transition"
            title="Gemini & OpenAI API 키 설정"
          >
            <KeyRound className="w-3.5 h-3.5 text-lime-600 dark:text-lime-400" />
            <span className="hidden md:inline">API 키</span>
            {(hasAnyGeminiKey || hasAnyAstraKey) && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-white/10 text-zinc-700 dark:text-zinc-300 transition"
            title={darkMode ? '라이트 모드로 전환' : '다크 모드로 전환'}
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-zinc-600" />}
          </button>

          {view === 'studio' && (
            <button
              type="button"
              onClick={() => setInspectorOpen((v) => !v)}
              className="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-white/10 text-zinc-700 dark:text-zinc-300 transition"
              title="연출 · 레이어 · 내보내기 패널"
            >
              {inspectorOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            </button>
          )}
        </div>
      </header>

      {/* Main View: Welcome Home Screen OR Interactive Studio */}
      {view === 'home' ? (
        <main className="flex-1 overflow-y-auto bg-gradient-to-b from-zinc-50 via-white to-zinc-100 dark:bg-studio-dark dark:from-transparent dark:via-transparent dark:to-transparent">
          <div className="max-w-6xl mx-auto px-5 md:px-6 py-8 md:py-10 space-y-8">
            {/* Hero / Dual-Model Spotlight */}
            <section className="rounded-3xl bg-white dark:bg-zinc-950/75 border border-zinc-200 dark:border-white/10 p-6 md:p-9 backdrop-blur-md shadow-xl dark:shadow-2xl space-y-6">
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                <div className="space-y-3 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-lime-500/15 border border-lime-500/35 text-lime-800 dark:text-lime-300 text-xs font-bold">
                      <Sparkles className="w-3.5 h-3.5" />
                      Nano Banana 3
                    </span>
                    <span className="text-xs font-bold text-zinc-400">×</span>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-500/15 border border-violet-500/35 text-violet-700 dark:text-violet-300 text-xs font-bold">
                      <Cpu className="w-3.5 h-3.5" />
                      GPT-6.3 Astra
                    </span>
                  </div>
                  <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 leading-snug">
                    두 최신 AI 모델로 만드는
                    <br />
                    <span className="text-lime-600 dark:text-lime-300">실시간 Live2D & 2D 본 스튜디오</span>
                  </h1>
                  <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    <strong className="text-zinc-900 dark:text-zinc-200">GPT-6.3 Astra</strong>가 캐릭터 아트 디렉팅,
                    정밀 얼굴 랜드마크·본 배치, 자연어 AI 모션 연출을 맡고,{' '}
                    <strong className="text-zinc-900 dark:text-zinc-200">Nano Banana 3</strong>가 순수 투명(RGBA)
                    일러스트 생성과 30+ 파츠 픽셀 정렬 분해를 완성합니다.
                  </p>
                </div>

                <div className="flex flex-col gap-2.5 shrink-0 w-full md:w-auto">
                  <button
                    type="button"
                    onClick={() => setCreatorOpen(true)}
                    className="px-6 py-4 rounded-2xl bg-lime-400 hover:bg-lime-300 text-zinc-950 text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-lime-400/20 transition"
                  >
                    <Wand2 className="w-4 h-4" />
                    새 캐릭터 만들기 (프롬프트 / 업로드)
                  </button>
                  <div className="text-[11px] text-center text-zinc-500">
                    생성 · 자동 파츠 분해 · AI 모션 연출 · GIF/PSD 저장
                  </div>
                </div>
              </div>

              {/* Dual Model Architecture Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-200/80 dark:border-white/10">
                <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-white/5 p-3.5">
                  <div className="text-xs font-bold text-violet-700 dark:text-violet-300 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5" />
                    1. GPT-6.3 Astra 비전 & 기획
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                    눈·입·눈썹·트윈테일 토폴로지를 정밀 측정하고 캐릭터별 파츠 분리 큐를 자동 생성합니다.
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-white/5 p-3.5">
                  <div className="text-xs font-bold text-lime-700 dark:text-lime-300 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" />
                    2. Nano Banana 3 정밀 RGBA 분해
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                    원본 픽셀 좌표를 유지한 채 얼굴·속눈썹·동공·머리카락·양팔을 투명 PNG 레이어로 분리합니다.
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-white/5 p-3.5">
                  <div className="text-xs font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                    <Clapperboard className="w-3.5 h-3.5" />
                    3. Astra 6.3 실시간 모션 연출
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                    한국어 문장 한 줄로 Live2D 키프레임 연기를 즉시 생성해 60FPS WebGL2로 재생하고 GIF/PSD로 저장합니다.
                  </p>
                </div>
              </div>
            </section>

            {/* My Created Characters (if any) */}
            {myProjects.length > 0 && (
              <section className="space-y-3.5">
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-200 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-lime-600 dark:text-lime-400" />
                  내가 만든 캐릭터 ({myProjects.length})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {myProjects.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => openProjectInStudio(p.id)}
                      className="group text-left rounded-2xl bg-white dark:bg-zinc-950/75 border border-zinc-200 dark:border-white/10 hover:border-lime-500/60 overflow-hidden transition shadow-md"
                    >
                      <div className="h-52 bg-zinc-100 dark:bg-zinc-900/80 flex items-center justify-center p-4 overflow-hidden relative">
                        <img
                          src={p.thumbnailUrl}
                          alt={p.name}
                          className="max-h-full max-w-full object-contain group-hover:scale-105 transition duration-300"
                        />
                        {p.badge && (
                          <span className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-900/85 text-lime-300">
                            {p.badge}
                          </span>
                        )}
                      </div>
                      <div className="p-4 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">{p.name}</div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                            {p.mode === 'live2d' ? `${p.avatar.parts.length}파츠 Live2D` : '2D 본 스키닝'}
                          </div>
                        </div>
                        <span className="px-3 py-1.5 rounded-xl bg-lime-500/15 text-lime-800 dark:text-lime-300 text-xs font-bold shrink-0 group-hover:bg-lime-400 group-hover:text-zinc-950 transition">
                          열기
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Demo Showcase (4 Built-in Interactive Demos) */}
            <section className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-200 flex items-center gap-2">
                  <Play className="w-4 h-4 text-lime-600 dark:text-lime-400" />
                  인터랙티브 데모 쇼케이스 (클릭해서 바로 체험해보세요!)
                </h2>
                <span className="text-xs text-zinc-500">API 키 없이 100% 바로 움직임·표정·레이어·PSD/GIF 체험 가능</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {demoProjects.map((p) => {
                  const isAstraSpotlight = p.id === 'preset-astra-star';
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => openProjectInStudio(p.id)}
                      className={`group text-left rounded-2xl bg-white dark:bg-zinc-950/80 border overflow-hidden transition shadow-lg flex flex-col ${
                        isAstraSpotlight
                          ? 'border-violet-500/50 hover:border-lime-500 ring-1 ring-violet-500/20'
                          : 'border-zinc-200 dark:border-white/10 hover:border-lime-500/60'
                      }`}
                    >
                      <div className="h-56 bg-zinc-100 dark:bg-zinc-900/70 flex items-center justify-center p-4 relative overflow-hidden">
                        <img
                          src={p.thumbnailUrl}
                          alt={p.name}
                          className="max-h-full max-w-full object-contain group-hover:scale-105 transition duration-300"
                        />
                        <span
                          className={`absolute top-3 left-3 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                            isAstraSpotlight
                              ? 'bg-gradient-to-r from-violet-600 to-lime-500 text-white border-transparent shadow-md'
                              : 'bg-white/90 dark:bg-zinc-950/80 border-zinc-200 dark:border-white/10 text-lime-700 dark:text-lime-300'
                          }`}
                        >
                          {p.badge || (p.mode === 'live2d' ? 'Live2D 데모' : '2D 본 데모')}
                        </span>
                        {p.mode === 'live2d' && (
                          <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md text-[10px] font-mono bg-zinc-900/75 text-zinc-100">
                            {p.avatar.parts.length} layers
                          </span>
                        )}
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{p.name}</div>
                          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                            {p.demoDesc}
                          </p>
                        </div>
                        <div className="flex items-center justify-end">
                          <span className="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 group-hover:bg-lime-400 text-zinc-800 dark:text-zinc-200 group-hover:text-zinc-950 border border-zinc-200 dark:border-white/10 group-hover:border-lime-400 text-xs font-bold flex items-center gap-1.5 transition">
                            <Play className="w-3 h-3 fill-current" />
                            체험하기
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </main>
      ) : (
        /* Studio Workspace */
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Stage Column */}
          <div className="flex-1 flex flex-col min-w-0 relative">
            <div className="flex-1 min-h-0 relative">
              <UnifiedStage
                project={activeProject}
                stageBackground={stageBg}
                showBones={showBones}
                editBonesMode={editBonesMode}
                cursorFollow={cursorFollow}
                autoBlink={autoBlink}
                physicsEnabled={physicsEnabled}
                animIntensity={animIntensity}
                live2dExpression={live2dExpression}
                live2dMotionPulse={live2dMotionPulse}
                activeChoreography={activeChoreography}
                live2dSliders={live2dSliders}
                showMesh={showMesh}
                highlightedPartId={highlightedPartId}
                skeletonAction={skeletonAction}
                letGoSeq={letGoSeq}
                onActiveBoneChange={setActiveBoneLabel}
                onUpdateBones={handleUpdateBones}
                onCanvasRefs={handleCanvasRefs}
              />

              {/* Floating Status Toast */}
              {statusToast && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full bg-zinc-950/90 border border-lime-400/40 text-xs font-medium text-lime-200 flex items-center gap-2 shadow-2xl">
                  <CheckCircle2 className="w-4 h-4 text-lime-400" />
                  {statusToast}
                </div>
              )}
            </div>

            {/* Bottom Control Dock */}
            <div className="shrink-0 bg-white dark:bg-[#101211] border-t border-zinc-200 dark:border-white/10 px-4 py-3 space-y-2.5 z-10">
              {/* Row 1: One-click Action / Expression Buttons + Astra 6.3 Signature Choreographies */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {activeProject.mode === 'live2d' &&
                  activeChoreographies.map((clip) => {
                    const isActive = activeLive2DAction === `choreo:${clip.id}`;
                    return (
                      <button
                        key={clip.id}
                        type="button"
                        onClick={() => handlePlayChoreography(clip)}
                        title={clip.descriptionKo}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-bold border shrink-0 transition flex items-center gap-1.5 ${
                          isActive
                            ? 'bg-violet-500 border-violet-500 text-white shadow-md shadow-violet-500/25'
                            : 'bg-violet-500/10 border-violet-500/35 text-violet-700 dark:text-violet-200 hover:bg-violet-500/20'
                        }`}
                      >
                        <Cpu className="w-3 h-3" />
                        <span>{clip.title}</span>
                      </button>
                    );
                  })}

                {activeProject.mode === 'live2d' && activeChoreographies.length > 0 && (
                  <div className="h-4 w-px bg-zinc-300 dark:bg-white/15 mx-1 shrink-0" />
                )}

                {activeProject.mode === 'live2d'
                  ? LIVE2D_ACTIONS.map((act) => {
                      const isActive = activeLive2DAction === act.id;
                      return (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => {
                            setActiveChoreography(null);
                            setActiveLive2DAction(act.id);
                            if (act.expression) setLive2dExpression(act.expression);
                            if (act.motion) {
                              setLive2dMotionPulse((prev) => ({
                                id: act.motion!,
                                seq: (prev?.seq || 0) + 1,
                              }));
                            }
                          }}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border shrink-0 transition ${
                            isActive
                              ? 'bg-lime-400 border-lime-400 text-zinc-950 shadow-md shadow-lime-400/20'
                              : 'bg-zinc-100 dark:bg-zinc-900/90 border-zinc-200 dark:border-white/15 text-zinc-700 dark:text-zinc-200 hover:border-lime-500/50'
                          }`}
                        >
                          {act.label}
                        </button>
                      );
                    })
                  : currentSkelActions.map((act) => {
                      const isActive = skeletonAction === act.id;
                      return (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => {
                            setSkeletonAction(act.id);
                            setEditBonesMode(false);
                          }}
                          className={`px-4 py-1.5 rounded-full text-xs font-semibold border shrink-0 transition ${
                            isActive
                              ? 'bg-lime-400 border-lime-400 text-zinc-950 shadow-md shadow-lime-400/20'
                              : 'bg-zinc-100 dark:bg-zinc-900/90 border-zinc-200 dark:border-white/15 text-zinc-700 dark:text-zinc-200 hover:border-lime-500/50'
                          }`}
                        >
                          {act.label}
                        </button>
                      );
                    })}
              </div>

              {/* Row 2: Show Bones / Let Go / Bone Edit / Reset / Gaze */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowBones((v) => {
                        if (v) setEditBonesMode(false);
                        return !v;
                      });
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold border flex items-center gap-1.5 transition ${
                      showBones
                        ? 'bg-lime-400 border-lime-400 text-zinc-950 shadow-sm'
                        : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-white/15 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <Bone className="w-3.5 h-3.5" />
                    <span>본 보기</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLetGoSeq((n) => n + 1)}
                    className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-white/15 text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 transition"
                    title="마우스로 잡아둔 포즈를 부드럽게 원래대로 놓아줍니다"
                  >
                    <Hand className="w-3.5 h-3.5 text-lime-600 dark:text-lime-300" />
                    <span>놓아주기</span>
                  </button>

                  {activeProject.mode === 'skeleton' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!showBones) setShowBones(true);
                        setEditBonesMode((v) => !v);
                      }}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border flex items-center gap-1.5 transition ${
                        editBonesMode
                          ? 'bg-sky-500 border-sky-500 text-white'
                          : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-white/15 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>본 위치 보정</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleResetBonePositions}
                    className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-white/15 text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 transition"
                    title="본 위치와 포즈를 처음 생성된 원래 값으로 되돌립니다"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                    <span>초기화</span>
                  </button>

                  {activeProject.mode === 'live2d' && (
                    <button
                      type="button"
                      onClick={() => setCursorFollow((v) => !v)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border flex items-center gap-1.5 transition ${
                        cursorFollow
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-200'
                          : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-white/15 text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>시선 추적</span>
                    </button>
                  )}

                  {activeBoneLabel && (
                    <span className="ml-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                      {activeBoneLabel}
                    </span>
                  )}
                </div>

                <div className="text-[11px] text-zinc-500 hidden xl:block">
                  연두색 관절 드래그로 포즈 조작 · 휠로 확대/축소
                </div>
              </div>
            </div>
          </div>

          {/* Right Collapsible Inspector Panel */}
          {inspectorOpen && (
            <aside className="w-80 shrink-0 border-l border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-950/95 flex flex-col min-h-0">
              {/* Inspector Tabs */}
              <div className="grid grid-cols-3 gap-1 p-2 border-b border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900/50 shrink-0">
                {(
                  [
                    { id: 'director', label: 'AI 연출', icon: Clapperboard },
                    { id: 'layers', label: '레이어', icon: Layers },
                    { id: 'export', label: '내보내기', icon: Download },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = inspectorTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setInspectorTab(tab.id)}
                      className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                        active
                          ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-lime-300 shadow-sm border border-zinc-200 dark:border-white/10'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Tab Content */}
              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {inspectorTab === 'director' && (
                  <>
                    {/* GPT-6.3 Astra Live Choreography Director */}
                    {activeProject.mode === 'live2d' && (
                      <section className="space-y-2.5 rounded-2xl bg-violet-500/5 border border-violet-500/25 p-3.5">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold text-violet-800 dark:text-violet-200 flex items-center gap-1.5">
                            <Cpu className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                            GPT-6.3 Astra AI 모션 연출
                          </h3>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300 font-semibold">
                            Live2D
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                          원하는 감정이나 장면을 한국어로 입력하면 GPT-6.3 Astra가 60FPS 키프레임 연기를 즉시 생성합니다.
                        </p>
                        <textarea
                          rows={2}
                          value={directorPrompt}
                          onChange={(e) => setDirectorPrompt(e.target.value)}
                          placeholder="예: 깜짝 놀랐다가 수줍게 웃으며 윙크"
                          className="w-full rounded-xl bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-white/10 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-violet-400 resize-none"
                        />
                        <div className="flex flex-wrap gap-1">
                          {ASTRA_DIRECTOR_SUGGESTIONS.map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => setDirectorPrompt(s)}
                              className="text-[10px] px-2 py-1 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:border-violet-400 truncate max-w-full"
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <label className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={directorLoop}
                              onChange={(e) => setDirectorLoop(e.target.checked)}
                              className="accent-violet-500 rounded"
                            />
                            반복 재생
                          </label>
                          <button
                            type="button"
                            disabled={directorBusy}
                            onClick={handleGenerateAstraMotion}
                            className="px-3.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 transition"
                          >
                            {directorBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                            연출 생성 & 재생
                          </button>
                        </div>
                        {directorErr && (
                          <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2 text-[11px] text-rose-700 dark:text-rose-200 flex items-start gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{directorErr}</span>
                          </div>
                        )}

                        {activeProject.avatar.astraAnalysis && (
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 pt-2 border-t border-violet-500/15">
                            <span className="font-semibold text-violet-700 dark:text-violet-300">Astra 6.3 분석: </span>
                            {activeProject.avatar.astraAnalysis}
                          </div>
                        )}
                      </section>
                    )}

                    {/* Stage Background */}
                    <section className="space-y-2">
                      <h3 className="text-xs font-bold text-zinc-800 dark:text-zinc-200">무대 배경</h3>
                      <div className="grid grid-cols-4 gap-1.5">
                        {(
                          [
                            { id: 'dark', label: '다크' },
                            { id: 'studio', label: '라이트' },
                            { id: 'transparent', label: '투명' },
                            { id: 'chroma', label: '크로마' },
                          ] as { id: StageBackground; label: string }[]
                        ).map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setStageBg(b.id)}
                            className={`py-1.5 rounded-lg text-[11px] font-medium border transition ${
                              stageBg === b.id
                                ? 'bg-lime-500/15 border-lime-500/50 text-lime-800 dark:text-lime-200'
                                : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400'
                            }`}
                          >
                            {b.label}
                          </button>
                        ))}
                      </div>
                    </section>

                    <div className="h-px bg-zinc-200 dark:bg-white/10" />

                    {/* Animation & Live2D Sliders */}
                    <section className="space-y-3">
                      <h3 className="text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-lime-600 dark:text-lime-400" />
                        움직임 & 표정 미세 조정
                      </h3>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                          <span>모션 강도</span>
                          <span className="font-mono text-zinc-700 dark:text-zinc-300">
                            {Math.round(animIntensity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1.8}
                          step={0.05}
                          value={animIntensity}
                          onChange={(e) => setAnimIntensity(Number(e.target.value))}
                          className="w-full accent-lime-500"
                        />
                      </div>

                      {activeProject.mode === 'live2d' && (
                        <>
                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                              <span>입 벌리기</span>
                              <span className="font-mono text-zinc-700 dark:text-zinc-300">
                                {Math.round((live2dSliders.mouthOpenY ?? 0) * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.02}
                              value={live2dSliders.mouthOpenY ?? 0}
                              onChange={(e) =>
                                setLive2dSliders((s) => ({ ...s, mouthOpenY: Number(e.target.value) }))
                              }
                              className="w-full accent-lime-500"
                            />
                          </div>

                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                              <span>볼 홍조</span>
                              <span className="font-mono text-zinc-700 dark:text-zinc-300">
                                {Math.round((live2dSliders.cheekBlush ?? 0.1) * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.02}
                              value={live2dSliders.cheekBlush ?? 0.1}
                              onChange={(e) =>
                                setLive2dSliders((s) => ({ ...s, cheekBlush: Number(e.target.value) }))
                              }
                              className="w-full accent-lime-500"
                            />
                          </div>

                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                              <span>바람 물리</span>
                              <span className="font-mono text-zinc-700 dark:text-zinc-300">
                                {Math.round((live2dSliders.wind ?? 0.28) * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={2}
                              step={0.05}
                              value={live2dSliders.wind ?? 0.28}
                              onChange={(e) =>
                                setLive2dSliders((s) => ({ ...s, wind: Number(e.target.value) }))
                              }
                              className="w-full accent-lime-500"
                            />
                          </div>

                          <div className="space-y-2 pt-1">
                            <label className="flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                              <span>자동 눈 깜빡임</span>
                              <input
                                type="checkbox"
                                checked={autoBlink}
                                onChange={(e) => setAutoBlink(e.target.checked)}
                                className="accent-lime-500 rounded"
                              />
                            </label>
                            <label className="flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                              <span>머리카락 · 양팔 물리 엔진</span>
                              <input
                                type="checkbox"
                                checked={physicsEnabled}
                                onChange={(e) => setPhysicsEnabled(e.target.checked)}
                                className="accent-lime-500 rounded"
                              />
                            </label>
                            <label className="flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                              <span className="flex items-center gap-1.5">
                                <Grid3X3 className="w-3.5 h-3.5 text-zinc-400" />
                                WebGL2 변형 메시 보기
                              </span>
                              <input
                                type="checkbox"
                                checked={showMesh}
                                onChange={(e) => setShowMesh(e.target.checked)}
                                className="accent-lime-500 rounded"
                              />
                            </label>
                          </div>
                        </>
                      )}
                    </section>
                  </>
                )}

                {inspectorTab === 'layers' && (
                  <section className="space-y-3">
                    {activeProject.mode === 'live2d' ? (
                      <>
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                            분리된 RGBA 파츠 ({activeProject.avatar.parts.length})
                          </h3>
                          <span className="text-[10px] text-zinc-500">호버로 위치 강조</span>
                        </div>
                        <div className="space-y-1.5">
                          {[...activeProject.avatar.parts]
                            .sort((a, b) => b.zIndex - a.zIndex)
                            .map((part) => (
                              <div
                                key={part.id}
                                onMouseEnter={() => setHighlightedPartId(part.id)}
                                onMouseLeave={() => setHighlightedPartId(null)}
                                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-xs transition ${
                                  highlightedPartId === part.id
                                    ? 'bg-lime-500/15 border-lime-500/50'
                                    : 'bg-zinc-50 dark:bg-zinc-900/70 border-zinc-200 dark:border-white/5'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <img
                                    src={part.imageUrl}
                                    alt={part.name}
                                    className="w-7 h-7 rounded-md object-contain bg-studio-checker p-0.5 shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                                      {part.name}
                                    </div>
                                    <div className="text-[10px] text-zinc-500 font-mono truncate">
                                      z:{part.zIndex} · {part.bounds.w}×{part.bounds.h}
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleTogglePartVisibility(part.id)}
                                  className={`p-1.5 rounded-lg transition ${
                                    part.visible
                                      ? 'text-lime-700 dark:text-lime-300 hover:bg-lime-500/15'
                                      : 'text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800'
                                  }`}
                                  title={part.visible ? '레이어 숨기기' : '레이어 보이기'}
                                >
                                  {part.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            ))}
                        </div>
                      </>
                    ) : (
                      <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-white/10 p-4 text-xs text-zinc-600 dark:text-zinc-400 space-y-2">
                        <div className="font-bold text-zinc-800 dark:text-zinc-200">
                          2D 본 스키닝 모델 ({activeProject.skeleton.bones.length}개 본)
                        </div>
                        <p>
                          단일 RGBA 스프라이트 위에 WebGL2 선형 블렌드 스키닝(LBS)으로 실시간 변형됩니다.
                        </p>
                      </div>
                    )}
                  </section>
                )}

                {inspectorTab === 'export' && (
                  <section className="space-y-3">
                    <h3 className="text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                      <Download className="w-3.5 h-3.5 text-lime-600 dark:text-lime-400" />
                      내보내기 (공유 & 후편집)
                    </h3>

                    <div className="grid grid-cols-1 gap-2">
                      <button
                        type="button"
                        disabled={exportingGifPct !== null}
                        onClick={handleExportGif}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-lime-400 hover:bg-lime-300 text-zinc-950 text-xs font-bold flex items-center justify-between transition disabled:opacity-60"
                      >
                        <span className="flex items-center gap-2">
                          {exportingGifPct !== null ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Film className="w-4 h-4" />
                          )}
                          {exportingGifPct !== null
                            ? `GIF 녹화 중... ${exportingGifPct}%`
                            : '움직이는 GIF 저장 (.gif)'}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-950/15 font-bold">
                          루프
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleExportPsd}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-white/10 hover:border-lime-500/40 text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center justify-between transition"
                      >
                        <span className="flex items-center gap-2">
                          <Layers className="w-4 h-4 text-sky-500 dark:text-sky-400" />
                          포토샵 PSD 저장 (.psd)
                        </span>
                        <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                          {activeProject.mode === 'live2d' ? '레이어 분리' : '본 가이드 포함'}
                        </span>
                      </button>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleExportPng}
                          className="px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-white/10 text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center justify-center gap-1.5 transition"
                        >
                          <ImageIcon className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                          PNG
                        </button>
                        <button
                          type="button"
                          onClick={handleExportZip}
                          className="px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-white/10 text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center justify-center gap-1.5 transition"
                        >
                          <Archive className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                          ZIP 백업
                        </button>
                      </div>

                      <label className="flex items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={includeBonesInExport}
                          onChange={(e) => setIncludeBonesInExport(e.target.checked)}
                          className="accent-lime-500 rounded"
                        />
                        <span>GIF / PNG 저장 시 본(Bone) 선도 함께 포함</span>
                      </label>
                    </div>
                  </section>
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      {/* Modals */}
      <CreatorWizardModal
        open={creatorOpen}
        hasAstraKey={hasAnyAstraKey}
        onClose={() => setCreatorOpen(false)}
        onProjectCreated={handleProjectCreated}
      />

      <ApiKeyModal
        open={apiModalOpen}
        hasGeminiServerKey={hasGeminiServerKey}
        hasAstraServerKey={hasAstraServerKey}
        onClose={() => setApiModalOpen(false)}
      />
    </div>
  );
}
