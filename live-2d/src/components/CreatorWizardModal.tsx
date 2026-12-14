import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Upload,
  Wand2,
  X,
  Bone,
  Layers,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  ArrowLeft,
  Cpu,
} from 'lucide-react';
import type { ArtStylePreset, GenerationRigType, SkeletonKind, StudioProject } from '../types/skeleton';
import type { AvatarModel, ChoreographyClip, PartRole } from '../types/rig';
import {
  decomposeLive2DStream,
  generateCharacter,
  previewEnhancedPrompt,
  rigSkeletonAuto,
  type AstraPlanResponse,
} from '../services/api';
import { postProcessDecomposedParts } from '../engine/partPostProcessor';
import { buildLive2DBonesFromLandmarks } from '../engine/live2dBoneBridge';
import { DEFAULT_ASTRA_CHOREOGRAPHIES } from '../engine/choreography';

interface CreatorWizardModalProps {
  open: boolean;
  hasAstraKey: boolean;
  onClose: () => void;
  onProjectCreated: (project: StudioProject) => void;
}

const SAMPLE_PROMPTS: {
  label: string;
  prompt: string;
  artStyle: ArtStylePreset;
  rigType: GenerationRigType;
}[] = [
  {
    label: '✨ 천체 소녀 아스트라',
    prompt: '은빛 라벤더 트윈테일에 별빛처럼 빛나는 사파이어-골드 보석 눈, 금빛 별자리 리본과 네이비·크림 퓨처리스틱 크롭 재킷을 입은 우아한 버튜버 소녀',
    artStyle: 'anime-live2d',
    rigType: 'live2d-bust',
  },
  {
    label: '🐱 고양이 귀 소녀',
    prompt: '은발 트윈테일에 푸른 보석 같은 눈, 민트색 오버핏 후드티와 작은 고양이 귀를 가진 밝고 귀여운 소녀',
    artStyle: 'anime-live2d',
    rigType: 'live2d-bust',
  },
  {
    label: '🎧 사이버 해커',
    prompt: '보라색 단발머리에 네온 라임 헤드셋, 검은 테크웨어 재킷을 입은 시크하고 매력적인 게임 캐릭터',
    artStyle: 'anime-live2d',
    rigType: 'live2d-bust',
  },
  {
    label: '🧙 SD 숲의 마법사',
    prompt: '커다란 마녀 모자와 나뭇잎 망토, 별 지팡이를 든 통통하고 귀여운 2.5등신 SD 치비 마법사',
    artStyle: 'casual-chibi',
    rigType: 'skeleton-fullbody',
  },
  {
    label: '🐉 에메랄드 드래곤',
    prompt: '빛나는 초록색 비늘, 주황색 큰 박쥐 날개, 황금 뿔과 뾰족한 꼬리를 가진 멋진 2D 판타지 드래곤',
    artStyle: 'game-creature',
    rigType: 'skeleton-creature',
  },
];

const ART_STYLES: { id: ArtStylePreset; title: string; desc: string }[] = [
  { id: 'anime-live2d', title: '애니메 Live2D', desc: '선명한 선화·큰 눈·버튜버 표준' },
  { id: 'casual-chibi', title: '캐주얼 SD 치비', desc: '귀여운 2.5등신 게임 캐릭터' },
  { id: 'webtoon', title: '웹툰 일러스트', desc: '부드러운 채색·세련된 화풍' },
  { id: 'game-creature', title: '2D 게임 크리처', desc: '드래곤·몬스터 스파인 스타일' },
];

const RIG_TYPES: { id: GenerationRigType; title: string; desc: string }[] = [
  { id: 'live2d-bust', title: 'Live2D 캐릭터 (정면 상반신)', desc: '정면 대칭 · 표정/눈깜빡임/머리카락 특화' },
  { id: 'skeleton-fullbody', title: '전신 2D 캐릭터 (본 리깅)', desc: '전신 A-포즈 · 팔/다리/몸통 자유 조작' },
  { id: 'skeleton-creature', title: '크리처 / 드래곤 (본 리깅)', desc: '측면 전신 · 날개/꼬리/턱/다리 조작' },
];

function measureImage(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 864, height: img.naturalHeight || 1152 });
    img.onerror = () => resolve({ width: 864, height: 1152 });
    img.src = dataUrl;
  });
}

export const CreatorWizardModal: React.FC<CreatorWizardModalProps> = ({
  open,
  hasAstraKey,
  onClose,
  onProjectCreated,
}) => {
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [sourceTab, setSourceTab] = useState<'prompt' | 'upload'>('prompt');

  // Step 1 state
  const [prompt, setPrompt] = useState(SAMPLE_PROMPTS[0].prompt);
  const [artStyle, setArtStyle] = useState<ArtStylePreset>('anime-live2d');
  const [rigType, setRigType] = useState<GenerationRigType>('live2d-bust');
  const [characterName, setCharacterName] = useState('');
  const [useAstraDirector, setUseAstraDirector] = useState(true);
  const [showEnhanced, setShowEnhanced] = useState(false);
  const [enhancedPreview, setEnhancedPreview] = useState<{ engineeredPrompt: string; summaryKo: string } | null>(null);
  const [astraPlan, setAstraPlan] = useState<AstraPlanResponse | null>(null);

  const [generatedImage, setGeneratedImage] = useState<string | null>(null);
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [removeBgOnRig, setRemoveBgOnRig] = useState(false);

  // Step 2 state
  const [rigEngineChoice, setRigEngineChoice] = useState<'speed' | 'quality' | 'precision'>('quality');

  // Async progress / errors
  const [busy, setBusy] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressMsg, setProgressMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
  }, [open]);

  // Live preview of prompt enhancement rules
  useEffect(() => {
    if (!open || sourceTab !== 'prompt') return;
    let alive = true;
    const timer = setTimeout(() => {
      previewEnhancedPrompt({ prompt, artStyle, rigType })
        .then((res) => {
          if (alive) setEnhancedPreview(res);
        })
        .catch(() => {});
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, sourceTab, prompt, artStyle, rigType]);

  // Automatically pick best default rig engine for chosen rigType
  useEffect(() => {
    if (rigType === 'live2d-bust') setRigEngineChoice('quality');
    else setRigEngineChoice('speed');
  }, [rigType]);

  if (!open) return null;

  const activeImage = sourceTab === 'prompt' ? generatedImage : uploadedImage;

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      setErrorMsg('캐릭터 설명 프롬프트를 입력해 주세요.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    const activeAstra = useAstraDirector && hasAstraKey;
    setProgressMsg(
      activeAstra
        ? 'GPT-6.3 Astra가 Live2D 프롬프트·전용 모션을 설계하고 Nano Banana 3로 생성 중... (약 15~25초)'
        : 'Nano Banana 3로 Live2D 최적화 캐릭터를 생성하고 있습니다... (약 10~20초)'
    );
    try {
      const res = await generateCharacter({
        prompt: prompt.trim(),
        artStyle,
        rigType,
        imageSize: '1K',
        useAstraDirector: activeAstra,
      });
      setGeneratedImage(res.imageUrl);
      setAstraPlan(res.astraPlan || null);
      if (res.astraPlan?.nameKo && !characterName.trim()) {
        setCharacterName(res.astraPlan.nameKo);
      } else if (!characterName.trim()) {
        setCharacterName(prompt.trim().slice(0, 18));
      }
      setRemoveBgOnRig(false);
      setWizardStep(2);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '캐릭터 생성에 실패했습니다.');
    } finally {
      setBusy(false);
      setProgressMsg('');
    }
  };

  const handleFileSelected = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('PNG, JPG, WebP 이미지 파일만 업로드할 수 있습니다.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedImage(reader.result);
        setAstraPlan(null);
        setCharacterName(file.name.replace(/\.[^.]+$/, '').slice(0, 24));
        setErrorMsg(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleStartRigging = async () => {
    if (!activeImage) {
      setErrorMsg('먼저 캐릭터 이미지를 생성하거나 업로드해 주세요.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setProgressPct(8);
    abortRef.current = new AbortController();

    const finalName = characterName.trim() || '내 Live2D 캐릭터';

    try {
      const { width, height } = await measureImage(activeImage);

      if (rigEngineChoice === 'speed') {
        setProgressMsg(
          removeBgOnRig
            ? '1/2 Nano Banana 3로 배경을 깔끔하게 제거하고 있습니다...'
            : 'GPT-6.3 Astra / 비전 엔진으로 캐릭터 관절 본을 배치하고 있습니다...'
        );
        setProgressPct(35);

        const hintKind: SkeletonKind =
          rigType === 'skeleton-creature'
            ? 'creature'
            : rigType === 'live2d-bust'
              ? 'character-bust'
              : 'character-fullbody';

        const res = await rigSkeletonAuto({
          image: activeImage,
          kind: hintKind,
          removeBackground: removeBgOnRig,
          aspectRatio: width > height ? '4:3' : '3:4',
        });

        setProgressPct(100);
        const finalDim = await measureImage(res.imageUrl);

        const project: StudioProject = {
          id: `skel_${Date.now()}`,
          name: finalName,
          mode: 'skeleton',
          thumbnailUrl: res.imageUrl,
          createdAt: Date.now(),
          badge: res.provider === 'gpt-6.3-astra' ? 'Astra 6.3 본 리깅' : '2D 본',
          initialBones: res.bones.map((b) => ({ ...b })),
          skeleton: {
            id: `skel_${Date.now()}`,
            name: finalName,
            kind: res.kind,
            sourceImageUrl: res.imageUrl,
            width: finalDim.width,
            height: finalDim.height,
            bones: res.bones.map((b) => ({ ...b })),
            createdWith:
              res.provider === 'gpt-6.3-astra'
                ? 'astra-nb3'
                : sourceTab === 'prompt'
                  ? 'nano-banana-3'
                  : 'upload',
            createdAt: Date.now(),
            note: res.summary,
          },
        };

        onProjectCreated(project);
        onClose();
        setWizardStep(1);
        return;
      }

      // Live2D decomposition mode (fast-layered or precision-face)
      const decomposeMode = rigEngineChoice === 'precision' ? 'precision-face' : 'fast-layered';
      setProgressMsg(
        decomposeMode === 'precision-face'
          ? 'GPT-6.3 Astra 정밀 분석 + Nano Banana 3 풀 파츠 분리를 시작합니다...'
          : '고퀄리티 Live2D 캐릭터로 변환하고 있습니다...'
      );

      const decomposed = await decomposeLive2DStream(
        {
          image: activeImage,
          mode: decomposeMode,
          imageSize: '1K',
          width,
          height,
          aspectRatio: '3:4',
          extraPartCues: astraPlan?.partCues as Partial<Record<PartRole | 'general', string>> | undefined,
        },
        (ev) => {
          const pct = ev.totalSteps > 0 ? Math.min(92, Math.round((ev.step / ev.totalSteps) * 90)) : 20;
          setProgressPct(Math.max(10, pct));
          setProgressMsg(`[${ev.step}/${ev.totalSteps}] ${ev.message}`);
        },
        abortRef.current.signal
      );

      setProgressPct(95);
      setProgressMsg('마이크로 파츠 보정(하이라이트·양팔·목 그림자) 및 2D 본 연결 중...');

      const processedParts = await postProcessDecomposedParts(
        activeImage,
        decomposed.parts,
        decomposed.landmarks,
        width,
        height
      );

      const choreographies: ChoreographyClip[] =
        astraPlan?.choreographies && astraPlan.choreographies.length > 0
          ? astraPlan.choreographies
          : DEFAULT_ASTRA_CHOREOGRAPHIES;

      const usedAstra = decomposed.visionProvider === 'gpt-6.3-astra' || Boolean(astraPlan);

      const avatar: AvatarModel = {
        id: `l2d_${Date.now()}`,
        name: finalName,
        version: usedAstra ? '2.0.0-astra63-nb3' : '1.0',
        sourceImageUrl: activeImage,
        width,
        height,
        parts: processedParts,
        landmarks: decomposed.landmarks,
        createdWith: usedAstra ? 'astra-nb3' : 'nano-banana-3',
        createdAt: Date.now(),
        modelNote: decomposed.summary,
        choreographies,
        astraAnalysis: [astraPlan?.designNoteKo, decomposed.analysisKo].filter(Boolean).join(' · ') || undefined,
      };

      const initialBones = buildLive2DBonesFromLandmarks(avatar.landmarks);

      const project: StudioProject = {
        id: avatar.id,
        name: finalName,
        mode: 'live2d',
        avatar,
        bones: initialBones.map((b) => ({ ...b })),
        initialBones: initialBones.map((b) => ({ ...b })),
        thumbnailUrl: activeImage,
        createdAt: Date.now(),
        badge: usedAstra ? 'Astra 6.3 × NB3' : 'Nano Banana 3',
      };

      setProgressPct(100);
      onProjectCreated(project);
      onClose();
      setWizardStep(1);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '리깅 작업 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-950/50">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500/20 to-lime-400/20 border border-lime-500/30 text-lime-600 dark:text-lime-300 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                새 Live2D & 2D 본 캐릭터 만들기
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                1단계: Astra 6.3 기획 & Nano Banana 3 생성 → 2단계: 정밀 랜드마크 & 파츠 분해 → 3단계: 실시간 연출
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/5 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-6 py-2.5 bg-zinc-50/70 dark:bg-zinc-950/30 border-b border-zinc-200/70 dark:border-white/5 flex items-center gap-3 text-xs">
          <button
            type="button"
            disabled={busy}
            onClick={() => setWizardStep(1)}
            className={`flex items-center gap-2 px-3 py-1 rounded-full font-semibold transition ${
              wizardStep === 1
                ? 'bg-lime-400 text-zinc-950'
                : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-700'
            }`}
          >
            <span>1</span>
            <span>캐릭터 생성 / 업로드</span>
          </button>
          <ArrowRight className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-600" />
          <button
            type="button"
            disabled={busy || !activeImage}
            onClick={() => activeImage && setWizardStep(2)}
            className={`flex items-center gap-2 px-3 py-1 rounded-full font-semibold transition disabled:opacity-40 ${
              wizardStep === 2
                ? 'bg-lime-400 text-zinc-950'
                : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-700'
            }`}
          >
            <span>2</span>
            <span>Astra 6.3 × NB3 본 심기 & 분해</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {wizardStep === 1 ? (
            <>
              {/* Source Tabs */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setSourceTab('prompt')}
                  className={`py-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition ${
                    sourceTab === 'prompt'
                      ? 'bg-white dark:bg-lime-400/15 text-zinc-900 dark:text-lime-300 border border-lime-500/40 shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <Wand2 className="w-4 h-4" />
                  프롬프트로 캐릭터 자동 생성 (Live2D 최적화)
                </button>
                <button
                  type="button"
                  onClick={() => setSourceTab('upload')}
                  className={`py-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition ${
                    sourceTab === 'upload'
                      ? 'bg-white dark:bg-lime-400/15 text-zinc-900 dark:text-lime-300 border border-lime-500/40 shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <Upload className="w-4 h-4" />
                  내 캐릭터 이미지 업로드
                </button>
              </div>

              {sourceTab === 'prompt' ? (
                <div className="space-y-4">
                  {/* Quick Sample Prompt Chips */}
                  <div>
                    <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-2">
                      추천 캐릭터 프리셋 (클릭해서 바로 적용)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {SAMPLE_PROMPTS.map((sample) => (
                        <button
                          key={sample.label}
                          type="button"
                          onClick={() => {
                            setPrompt(sample.prompt);
                            setArtStyle(sample.artStyle);
                            setRigType(sample.rigType);
                            setCharacterName(sample.label.replace(/^[^\s]+\s/, ''));
                          }}
                          className="px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800/90 hover:bg-lime-500/15 border border-zinc-200 dark:border-white/10 hover:border-lime-500/40 text-xs text-zinc-700 dark:text-zinc-200 hover:text-lime-700 dark:hover:text-lime-200 transition"
                        >
                          {sample.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* GPT-6.3 Astra Art Director Option */}
                  <label className="flex items-start gap-3 p-3.5 rounded-xl bg-violet-500/5 border border-violet-500/25 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={useAstraDirector}
                      onChange={(e) => setUseAstraDirector(e.target.checked)}
                      className="mt-0.5 rounded accent-violet-500 w-4 h-4"
                    />
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                        <Cpu className="w-3.5 h-3.5 text-violet-500 dark:text-violet-300" />
                        GPT-6.3 Astra 아트 디렉터 & 시그니처 모션 자동 설계
                        {!hasAstraKey && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                            OpenAI 키 필요
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        짧은 한국어 아이디어를 Nano Banana 3용 고급 Live2D 아트 디렉션으로 확장하고, 캐릭터 성격에 맞는 전용 AI 모션 3종을 함께 제작합니다.
                      </p>
                    </div>
                  </label>

                  {/* Rig Type Selection */}
                  <div>
                    <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-2">
                      구도 자동 고정 (Live2D가 잘 움직이도록 포즈를 고정합니다)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {RIG_TYPES.map((rt) => (
                        <button
                          key={rt.id}
                          type="button"
                          onClick={() => setRigType(rt.id)}
                          className={`text-left p-3 rounded-xl border transition ${
                            rigType === rt.id
                              ? 'bg-lime-500/10 border-lime-500/60 text-zinc-900 dark:text-zinc-100'
                              : 'bg-zinc-50 dark:bg-zinc-950/60 border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400 dark:hover:border-white/25'
                          }`}
                        >
                          <div className="text-xs font-bold">{rt.title}</div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">{rt.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Art Style Preset */}
                  <div>
                    <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-2">화풍 고정</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {ART_STYLES.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setArtStyle(st.id)}
                          className={`text-left p-2.5 rounded-xl border transition ${
                            artStyle === st.id
                              ? 'bg-lime-500/10 border-lime-500/60 text-zinc-900 dark:text-zinc-100'
                              : 'bg-zinc-50 dark:bg-zinc-950/60 border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400 dark:hover:border-white/25'
                          }`}
                        >
                          <div className="text-xs font-bold">{st.title}</div>
                          <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">{st.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Prompt Input */}
                  <div>
                    <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                      캐릭터 설명 (한국어로 몇 줄만 적으세요!)
                    </label>
                    <textarea
                      rows={3}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder="예: 은발 트윈테일에 파란 눈, 고양이 귀 후드티를 입은 귀여운 소녀"
                      className="w-full rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-white/10 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-lime-500 resize-none"
                    />
                  </div>

                  {/* Prompt Enhancement Auto-Guard Preview */}
                  {enhancedPreview && (
                    <div className="rounded-xl bg-zinc-50 dark:bg-zinc-950/80 border border-lime-500/25 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowEnhanced((v) => !v)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs text-lime-700 dark:text-lime-300 hover:bg-zinc-100 dark:hover:bg-white/5"
                      >
                        <span className="flex items-center gap-2 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          자동 적용 중: {enhancedPreview.summaryKo}
                        </span>
                        {showEnhanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      {showEnhanced && (
                        <pre className="px-3.5 pb-3 text-[11px] text-zinc-600 dark:text-zinc-400 whitespace-pre-wrap font-mono border-t border-zinc-200 dark:border-white/5 pt-2">
                          {enhancedPreview.engineeredPrompt}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleFileSelected(file);
                    }}
                    className="border-2 border-dashed border-zinc-300 dark:border-white/15 hover:border-lime-500/60 rounded-2xl p-8 text-center cursor-pointer bg-zinc-50 dark:bg-zinc-950/50 transition"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleFileSelected(file);
                      }}
                    />
                    {uploadedImage ? (
                      <div className="flex flex-col items-center gap-3">
                        <img
                          src={uploadedImage}
                          alt="업로드 미리보기"
                          className="max-h-52 rounded-xl object-contain bg-studio-checker p-2"
                        />
                        <span className="text-xs text-lime-700 dark:text-lime-300 font-medium">
                          이미지가 준비되었습니다 (클릭해서 변경 가능)
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-zinc-500 dark:text-zinc-400">
                        <Upload className="w-8 h-8 text-lime-600 dark:text-lime-400/80" />
                        <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                          캐릭터 또는 드래곤 이미지를 여기에 드래그하거나 클릭하세요
                        </div>
                        <div className="text-xs text-zinc-500">
                          PNG (투명 배경 권장) · JPG · WebP 지원
                        </div>
                      </div>
                    )}
                  </div>

                  <label className="flex items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={removeBgOnRig}
                      onChange={(e) => setRemoveBgOnRig(e.target.checked)}
                      className="rounded accent-lime-500 w-4 h-4"
                    />
                    <span>배경이 있는 이미지라면 Nano Banana 3로 배경을 자동 제거하기</span>
                  </label>
                </div>
              )}
            </>
          ) : (
            /* Step 2: Rigging & Bone Setup */
            <div className="grid grid-cols-1 md:grid-cols-5 gap-5">
              <div className="md:col-span-2 flex flex-col items-center gap-3">
                <div className="w-full aspect-[3/4] rounded-2xl bg-studio-checker border border-zinc-200 dark:border-white/10 p-3 flex items-center justify-center overflow-hidden">
                  {activeImage && (
                    <img
                      src={activeImage}
                      alt="캐릭터 미리보기"
                      className="max-w-full max-h-full object-contain"
                    />
                  )}
                </div>
                <input
                  type="text"
                  value={characterName}
                  onChange={(e) => setCharacterName(e.target.value)}
                  placeholder="캐릭터 이름 입력"
                  className="w-full rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-white/10 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-lime-500"
                />
                {astraPlan?.designNoteKo && (
                  <div className="w-full rounded-xl bg-violet-500/10 border border-violet-500/25 p-2.5 text-[11px] text-violet-700 dark:text-violet-200">
                    <span className="font-bold">Astra 6.3 설계: </span>
                    {astraPlan.designNoteKo}
                  </div>
                )}
              </div>

              <div className="md:col-span-3 space-y-2.5">
                <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  리깅 엔진 선택 (GPT-6.3 Astra 비전 + Nano Banana 3)
                </div>

                <button
                  type="button"
                  onClick={() => setRigEngineChoice('speed')}
                  className={`w-full text-left p-3.5 rounded-xl border transition ${
                    rigEngineChoice === 'speed'
                      ? 'bg-lime-500/10 border-lime-500/60'
                      : 'bg-zinc-50 dark:bg-zinc-950/60 border-zinc-200 dark:border-white/10 hover:border-zinc-400 dark:hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      <Bone className="w-4 h-4 text-lime-600 dark:text-lime-400" />
                      초고속 2D 본 리깅
                    </div>
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-lime-500/20 text-lime-700 dark:text-lime-300 font-semibold">
                      약 5초
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                    SD 전신·크리처·드래곤 등 어떤 이미지든 Astra 6.3 / Gemini 비전이 관절 본을 즉시 심어줍니다.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setRigEngineChoice('quality')}
                  className={`w-full text-left p-3.5 rounded-xl border transition ${
                    rigEngineChoice === 'quality'
                      ? 'bg-lime-500/10 border-lime-500/60'
                      : 'bg-zinc-50 dark:bg-zinc-950/60 border-zinc-200 dark:border-white/10 hover:border-zinc-400 dark:hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      <Sparkles className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                      고퀄리티 Live2D (추천)
                    </div>
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold">
                      약 30초 · 16+ 파츠
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                    눈 깜빡임, 웃기, 윙크, 시선 추적, 머리카락/양팔 물리와 레이어 분리 PSD까지 빠르게 완성합니다.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setRigEngineChoice('precision')}
                  className={`w-full text-left p-3.5 rounded-xl border transition ${
                    rigEngineChoice === 'precision'
                      ? 'bg-violet-500/10 border-violet-500/60'
                      : 'bg-zinc-50 dark:bg-zinc-950/60 border-zinc-200 dark:border-white/10 hover:border-zinc-400 dark:hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      <Layers className="w-4 h-4 text-violet-500 dark:text-violet-400" />
                      마스터 정밀 Live2D (풀 파츠)
                    </div>
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-violet-500/20 text-violet-700 dark:text-violet-300 font-semibold">
                      약 60초 · 30+ 파츠
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                    양쪽 귀, 쌍꺼풀, 아랫속눈썹, 트윈테일, 옆머리, 바보털, 오므린 입까지 상업용 풀 파츠로 정밀 분리합니다.
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* Progress Bar */}
          {busy && (
            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-lime-500/30 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-lime-700 dark:text-lime-300 font-medium">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {progressMsg || '처리 중...'}
                </span>
                {progressPct > 0 && <span className="font-mono text-zinc-500 dark:text-zinc-400">{progressPct}%</span>}
              </div>
              {progressPct > 0 && (
                <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-lime-500 dark:bg-lime-400 transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Error Box */}
          {errorMsg && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500 dark:text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-950/50 flex items-center justify-between">
          {wizardStep === 2 ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setWizardStep(1)}
              className="px-4 py-2 rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5 disabled:opacity-40"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              이전 단계
            </button>
          ) : (
            <div className="text-[11px] text-zinc-500">
              {sourceTab === 'prompt'
                ? 'GPT-6.3 Astra 기획 + Nano Banana 3 투명 배경 생성'
                : '이미지를 올린 뒤 다음 단계에서 본을 심을 수 있습니다.'}
            </div>
          )}

          <div className="flex items-center gap-2">
            {wizardStep === 1 ? (
              sourceTab === 'prompt' ? (
                <>
                  {generatedImage && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setWizardStep(2)}
                      className="px-4 py-2.5 rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition"
                    >
                      생성된 이미지로 다음 단계 →
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGenerate}
                    className="px-5 py-2.5 rounded-xl bg-lime-400 hover:bg-lime-300 text-zinc-950 text-xs font-bold flex items-center gap-2 transition disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                    {useAstraDirector && hasAstraKey
                      ? 'Astra 6.3 × NB3 캐릭터 생성'
                      : 'Nano Banana 3로 캐릭터 생성'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={!uploadedImage || busy}
                  onClick={() => setWizardStep(2)}
                  className="px-5 py-2.5 rounded-xl bg-lime-400 hover:bg-lime-300 text-zinc-950 text-xs font-bold flex items-center gap-2 transition disabled:opacity-40"
                >
                  다음: 본 심기 설정
                  <ArrowRight className="w-4 h-4" />
                </button>
              )
            ) : (
              <button
                type="button"
                disabled={busy || !activeImage}
                onClick={handleStartRigging}
                className="px-6 py-2.5 rounded-xl bg-lime-400 hover:bg-lime-300 text-zinc-950 text-xs font-bold flex items-center gap-2 transition disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bone className="w-4 h-4" />}
                본 심기 & Live2D 완성하기
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
