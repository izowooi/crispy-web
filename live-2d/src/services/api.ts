import type {
  AvatarLandmarks,
  ChoreographyClip,
  PartRole,
  RigPart,
  VisionProvider,
} from '../types/rig';
import type {
  ArtStylePreset,
  BoneNode,
  GenerationRigType,
  SkeletonKind,
} from '../types/skeleton';

const STORAGE_GEMINI_KEY = 'nano2d_gemini_api_key';
const STORAGE_OPENAI_KEY = 'nano2d_openai_api_key';
const STORAGE_VISION_PROVIDER = 'nano2d_vision_provider';

export function getSavedApiKey(): string {
  try {
    return localStorage.getItem(STORAGE_GEMINI_KEY) || '';
  } catch {
    return '';
  }
}

export function saveApiKey(key: string): void {
  try {
    if (key.trim()) localStorage.setItem(STORAGE_GEMINI_KEY, key.trim());
    else localStorage.removeItem(STORAGE_GEMINI_KEY);
  } catch {
    // ignore
  }
}

export function getSavedOpenAiKey(): string {
  try {
    return localStorage.getItem(STORAGE_OPENAI_KEY) || '';
  } catch {
    return '';
  }
}

export function saveOpenAiKey(key: string): void {
  try {
    if (key.trim()) localStorage.setItem(STORAGE_OPENAI_KEY, key.trim());
    else localStorage.removeItem(STORAGE_OPENAI_KEY);
  } catch {
    // ignore
  }
}

export function getSavedVisionProvider(): VisionProvider {
  try {
    const val = localStorage.getItem(STORAGE_VISION_PROVIDER);
    if (val === 'astra' || val === 'gemini' || val === 'auto') return val;
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function saveVisionProvider(provider: VisionProvider): void {
  try {
    localStorage.setItem(STORAGE_VISION_PROVIDER, provider);
  } catch {
    // ignore
  }
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const geminiKey = getSavedApiKey();
  const openaiKey = getSavedOpenAiKey();
  const visionProvider = getSavedVisionProvider();
  if (geminiKey) headers['x-gemini-api-key'] = geminiKey;
  if (openaiKey) headers['x-openai-api-key'] = openaiKey;
  headers['x-vision-provider'] = visionProvider;
  if (extra) Object.assign(headers, extra);
  return headers;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `서버 오류 (${res.status})`);
  }
  return data as T;
}

export interface ServerHealthResponse {
  ok: boolean;
  hasServerKey: boolean;
  hasGeminiServerKey?: boolean;
  hasAstraServerKey?: boolean;
  defaultImageModel: string;
  defaultVisionModel: string;
  defaultAstraModel?: string;
}

export async function fetchServerHealth(): Promise<ServerHealthResponse> {
  const res = await fetch('/api/health');
  return parseJsonOrThrow(res);
}

export async function testGeminiKey(apiKey?: string): Promise<{
  ok: boolean;
  imageModel: string;
  visionModel: string;
  latencyMs: number;
  message: string;
}> {
  const headers = buildHeaders();
  if (apiKey !== undefined && apiKey.trim()) {
    headers['x-gemini-api-key'] = apiKey.trim();
  }
  const res = await fetch('/api/test-key', {
    method: 'POST',
    headers,
    body: JSON.stringify({ provider: 'gemini' }),
  });
  return parseJsonOrThrow(res);
}

export async function testAstraKey(openaiApiKey?: string): Promise<{
  ok: boolean;
  model: string;
  latencyMs: number;
  message: string;
}> {
  const headers = buildHeaders();
  if (openaiApiKey !== undefined && openaiApiKey.trim()) {
    headers['x-openai-api-key'] = openaiApiKey.trim();
  }
  const res = await fetch('/api/test-key', {
    method: 'POST',
    headers,
    body: JSON.stringify({ provider: 'astra' }),
  });
  return parseJsonOrThrow(res);
}

export async function previewEnhancedPrompt(input: {
  prompt: string;
  artStyle: ArtStylePreset;
  rigType: GenerationRigType;
}): Promise<{ engineeredPrompt: string; aspectRatio: string; summaryKo: string }> {
  const res = await fetch('/api/preview-prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export interface AstraPlanResponse {
  nameKo: string;
  engineeredPrompt: string;
  aspectRatio: string;
  summaryKo: string;
  designNoteKo: string;
  partCues: Partial<Record<PartRole | 'general', string>>;
  choreographies: ChoreographyClip[];
  model: string;
}

export async function planCharacterWithAstraApi(input: {
  prompt: string;
  artStyle: ArtStylePreset;
  rigType: GenerationRigType;
}): Promise<AstraPlanResponse> {
  const res = await fetch('/api/astra-plan', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function choreographMotionWithAstraApi(input: {
  prompt: string;
  characterName?: string;
  characterNote?: string;
  loop?: boolean;
}): Promise<{ clip: ChoreographyClip; model: string }> {
  const res = await fetch('/api/astra-choreograph', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function generateCharacter(input: {
  prompt: string;
  artStyle: ArtStylePreset;
  rigType: GenerationRigType;
  imageSize?: '1K' | '2K';
  referenceImage?: string;
  useAstraDirector?: boolean;
  engineeredPrompt?: string;
  aspectRatio?: string;
  summaryKo?: string;
}): Promise<{
  imageUrl: string;
  model: string;
  engineeredPrompt: string;
  summaryKo: string;
  aspectRatio: string;
  astraPlan?: AstraPlanResponse | null;
}> {
  const res = await fetch('/api/generate-character', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function rigSkeletonAuto(input: {
  image: string;
  kind?: SkeletonKind;
  removeBackground?: boolean;
  aspectRatio?: string;
}): Promise<{
  imageUrl: string;
  kind: SkeletonKind;
  bones: BoneNode[];
  summary: string;
  provider?: string;
  model?: string;
}> {
  const res = await fetch('/api/rig-skeleton', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export interface DecomposeProgressEvent {
  step: number;
  totalSteps: number;
  stage: string;
  message: string;
  part?: RigPart;
  landmarks?: AvatarLandmarks;
  done?: boolean;
}

interface AnalyzeLandmarksResponse {
  landmarks: AvatarLandmarks;
  hasTwinTails: boolean;
  hasLongBackHair: boolean;
  hasAhoge: boolean;
  partCues: Partial<Record<PartRole | 'general', string>>;
  analysisKo: string;
  provider: string;
  plan: {
    mode: 'precision-face' | 'fast-layered';
    tryNative4Layer: boolean;
    macroRoles: PartRole[];
    specs: { id: string; role: PartRole; name: string; zIndex: number }[];
  };
}

/**
 * Cloudflare Workers-friendly stateless Live2D decomposition orchestrator:
 * 1) /api/analyze-landmarks (GPT-6.3 Astra Vision or Gemini Vision)
 * 2) /api/decompose-native4 (Nano Banana 3 fast macro 4-layer split when in fast-layered mode)
 * 3) /api/decompose-part (batched parallel calls with Astra partCues, zero worker timeout/subrequest limit)
 */
export async function decomposeLive2DStream(
  input: {
    image: string;
    mode: 'precision-face' | 'fast-layered';
    imageSize?: '1K' | '2K';
    width: number;
    height: number;
    aspectRatio?: string;
    extraPartCues?: Partial<Record<PartRole | 'general', string>>;
  },
  onProgress: (ev: DecomposeProgressEvent) => void,
  signal?: AbortSignal
): Promise<{
  landmarks: AvatarLandmarks;
  parts: RigPart[];
  summary: string;
  analysisKo?: string;
  visionProvider?: string;
}> {
  const initialTotal = input.mode === 'fast-layered' ? 14 : 26;
  onProgress({
    step: 1,
    totalSteps: initialTotal,
    stage: 'landmarks',
    message: 'GPT-6.3 Astra / 비전 엔진으로 얼굴 랜드마크와 헤어 구조를 분석 중...',
  });

  const analyzeRes = await fetch('/api/analyze-landmarks', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify({
      image: input.image,
      mode: input.mode,
    }),
    signal,
  });
  const analyzed = await parseJsonOrThrow<AnalyzeLandmarksResponse>(analyzeRes);

  const mergedCues: Partial<Record<PartRole | 'general', string>> = {
    ...(input.extraPartCues || {}),
    ...(analyzed.partCues || {}),
  };

  const providerLabel =
    analyzed.provider === 'gpt-6.3-astra' ? 'GPT-6.3 Astra 비전' : 'Gemini Vision';
  const parts: RigPart[] = [];
  const emittedRoles = new Set<PartRole>();
  let totalSteps = 2 + analyzed.plan.specs.length;
  let completed = 2;

  onProgress({
    step: completed,
    totalSteps,
    stage: 'landmarks_done',
    message: `${providerLabel} 분석 완료! Nano Banana 3 파츠 분리를 시작합니다...`,
    landmarks: analyzed.landmarks,
  });

  if (analyzed.plan.tryNative4Layer) {
    try {
      const nativeRes = await fetch('/api/decompose-native4', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          image: input.image,
          landmarks: analyzed.landmarks,
          width: input.width,
          height: input.height,
          aspectRatio: input.aspectRatio,
          imageSize: input.imageSize || '1K',
          hasTwinTails: analyzed.hasTwinTails,
          hasAhoge: analyzed.hasAhoge,
          hasLongBackHair: analyzed.hasLongBackHair,
        }),
        signal,
      });
      if (nativeRes.ok) {
        const nativeJson = (await nativeRes.json()) as { parts?: RigPart[] };
        for (const p of nativeJson.parts || []) {
          emittedRoles.add(p.role);
          parts.push(p);
          completed++;
          onProgress({
            step: Math.min(completed, totalSteps),
            totalSteps,
            stage: 'part_ready',
            message: `Nano Banana 3 레이어 분리 완료: ${p.name}`,
            part: p,
          });
        }
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }

  const remainingSpecs = analyzed.plan.specs.filter((s) => !emittedRoles.has(s.role));
  totalSteps = completed + remainingSpecs.length;

  let cursor = 0;
  let firstErr: unknown = null;
  const concurrency = 2;

  const runWorker = async () => {
    while (cursor < remainingSpecs.length && !firstErr && !signal?.aborted) {
      const spec = remainingSpecs[cursor++];
      const cueChunks = [mergedCues.general, mergedCues[spec.role]].filter(Boolean);
      try {
        const res = await fetch('/api/decompose-part', {
          method: 'POST',
          headers: buildHeaders(),
          body: JSON.stringify({
            image: input.image,
            role: spec.role,
            landmarks: analyzed.landmarks,
            width: input.width,
            height: input.height,
            aspectRatio: input.aspectRatio,
            imageSize: input.imageSize || '1K',
            hasLongBackHair: analyzed.hasLongBackHair,
            customInstruction: cueChunks.length > 0 ? cueChunks.join(' ') : undefined,
          }),
          signal,
        });
        const data = await parseJsonOrThrow<{ part: RigPart }>(res);
        parts.push(data.part);
        completed++;
        onProgress({
          step: completed,
          totalSteps,
          stage: 'part_ready',
          message: `Nano Banana 3 파츠 완료: ${data.part.name}`,
          part: data.part,
        });
      } catch (err) {
        if (!firstErr) firstErr = err;
        return;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, remainingSpecs.length)) }, runWorker));
  if (firstErr) throw firstErr;

  if (parts.length === 0) {
    throw new Error('분해된 파츠가 없습니다. 다시 시도해 주세요.');
  }

  parts.sort((a, b) => a.zIndex - b.zIndex);
  onProgress({
    step: totalSteps,
    totalSteps,
    stage: 'done',
    message: `${parts.length}개 Live2D 파츠 분리가 완료되었습니다!`,
    done: true,
  });

  return {
    landmarks: analyzed.landmarks,
    parts,
    summary: `${providerLabel} + Nano Banana 3 · ${parts.length}개 파츠 완성`,
    analysisKo: analyzed.analysisKo,
    visionProvider: analyzed.provider,
  };
}
