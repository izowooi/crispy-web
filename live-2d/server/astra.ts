import type { AvatarLandmarks, ChoreographyClip, PartRole } from '../src/types/rig.js';
import type { ArtStylePreset, BoneNode, GenerationRigType, SkeletonKind } from '../src/types/skeleton.js';
import { DEFAULT_ASTRA_CHOREOGRAPHIES, sanitizeChoreographyClip } from '../src/engine/choreography.js';
import { clampLandmarks, type LandmarkDetectionResult } from './nanoBanana.js';
import { getFallbackSkeleton, sanitizeBones } from './boneRigger.js';
import { buildEnhancedLive2DPrompt } from './promptEnhancer.js';

export const DEFAULT_ASTRA_MODEL = 'gpt-6.3-astra';
const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses';

export interface AstraConfig {
  apiKey: string;
  model?: string;
}

export interface AstraErrorMeta {
  error: string;
  status: number;
  code: 'auth' | 'billing' | 'rate_limit' | 'bad_request' | 'timeout' | 'upstream_transient' | 'aborted' | 'unknown';
  retryable: boolean;
  fatal: boolean;
}

export class AstraApiError extends Error {
  status: number;
  code: AstraErrorMeta['code'];
  retryable: boolean;
  fatal: boolean;

  constructor(
    message: string,
    opts: { status: number; code: AstraErrorMeta['code']; retryable: boolean; fatal: boolean }
  ) {
    super(message);
    this.name = 'AstraApiError';
    this.status = opts.status;
    this.code = opts.code;
    this.retryable = opts.retryable;
    this.fatal = opts.fatal;
  }
}

export function getAstraErrorMeta(
  err: unknown,
  fallback = 'GPT-6.3 Astra API 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.'
): AstraErrorMeta {
  if (err instanceof AstraApiError) {
    return {
      error: err.message,
      status: err.status,
      code: err.code,
      retryable: err.retryable,
      fatal: err.fatal,
    };
  }
  if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
    return {
      error: '작업이 취소되었습니다.',
      status: 499,
      code: 'aborted',
      retryable: false,
      fatal: true,
    };
  }
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : fallback;
  return {
    error: msg.slice(0, 320) || fallback,
    status: 500,
    code: 'unknown',
    retryable: false,
    fatal: false,
  };
}

function classifyOpenAIError(status: number, rawBody: string, model: string): AstraApiError {
  let detail = rawBody.trim();
  try {
    const parsed = JSON.parse(rawBody);
    const msg = parsed?.error?.message;
    if (typeof msg === 'string' && msg.trim()) detail = msg.trim();
  } catch {
    // keep raw text
  }
  const shortDetail = detail.length > 240 ? `${detail.slice(0, 230)}...` : detail;

  if (status === 401 || /invalid_api_key|incorrect api key|unauthorized/i.test(detail)) {
    return new AstraApiError(
      `[401] OpenAI API 키가 유효하지 않습니다. API 키 설정을 확인해 주세요.${shortDetail ? ` (${shortDetail})` : ''}`,
      { status: 401, code: 'auth', retryable: false, fatal: true }
    );
  }
  if (status === 402 || /insufficient_quota|billing/i.test(detail)) {
    return new AstraApiError(
      `[402] OpenAI 계정의 크레딧이 부족하거나 결제가 비활성화되어 ${model}을(를) 호출할 수 없습니다.`,
      { status: 402, code: 'billing', retryable: false, fatal: true }
    );
  }
  if (status === 429) {
    return new AstraApiError(
      `[429] OpenAI API 요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.`,
      { status: 429, code: 'rate_limit', retryable: true, fatal: false }
    );
  }
  if (status === 400 || status === 404) {
    return new AstraApiError(
      `[${status}] ${model} 요청 오류: ${shortDetail || 'Bad request'}`,
      { status, code: 'bad_request', retryable: false, fatal: true }
    );
  }
  return new AstraApiError(
    `[${status}] OpenAI 서버가 일시적으로 혼잡합니다. 잠시 후 다시 시도해 주세요.${shortDetail ? ` (${shortDetail})` : ''}`,
    { status: status >= 500 ? status : 503, code: 'upstream_transient', retryable: true, fatal: false }
  );
}

export function extractTextFromResponsesApi(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const obj = data as Record<string, unknown>;
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  const chunks: string[] = [];
  if (Array.isArray(obj.output)) {
    for (const item of obj.output) {
      if (!item || typeof item !== 'object') continue;
      const content = (item as Record<string, unknown>).content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (!block || typeof block !== 'object') continue;
        const b = block as Record<string, unknown>;
        if ((b.type === 'output_text' || b.type === 'text') && typeof b.text === 'string') {
          chunks.push(b.text);
        }
      }
    }
  }
  return chunks.join('\n').trim();
}

export function extractJsonBlock<T = Record<string, unknown>>(rawText: string): T | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as T;
  } catch {
    return null;
  }
}

async function invokeAstraResponses(
  cfg: AstraConfig,
  args: {
    prompt: string;
    imageDataUrl?: string;
    effort?: 'low' | 'medium' | 'high';
    timeoutMs?: number;
    signal?: AbortSignal;
  }
): Promise<{ text: string; model: string }> {
  const model = cfg.model?.trim() || DEFAULT_ASTRA_MODEL;
  const timeoutMs = args.timeoutMs ?? 90_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('GPT-6.3 Astra 응답 시간 초과')), timeoutMs);

  const onParentAbort = () => controller.abort(args.signal?.reason);
  args.signal?.addEventListener('abort', onParentAbort, { once: true });

  const input = args.imageDataUrl
    ? [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: args.prompt },
            { type: 'input_image', image_url: args.imageDataUrl },
          ],
        },
      ]
    : args.prompt;

  try {
    const res = await fetch(OPENAI_RESPONSES_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model,
        input,
        reasoning: { effort: args.effort || 'low' },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw classifyOpenAIError(res.status, errText, model);
    }

    const data = await res.json();
    return {
      text: extractTextFromResponsesApi(data),
      model: typeof data?.model === 'string' ? data.model : model,
    };
  } catch (err) {
    if (err instanceof AstraApiError) throw err;
    if (args.signal?.aborted) {
      const abortErr = new Error('작업이 취소되었습니다.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (controller.signal.aborted || /abort|timeout|시간 초과/i.test(rawMsg)) {
      throw new AstraApiError('GPT-6.3 Astra 응답 시간이 초과되었습니다. 다시 시도해 주세요.', {
        status: 504,
        code: 'timeout',
        retryable: true,
        fatal: false,
      });
    }
    throw new AstraApiError(`OpenAI 네트워크 오류: ${rawMsg.slice(0, 200)}`, {
      status: 503,
      code: 'upstream_transient',
      retryable: true,
      fatal: false,
    });
  } finally {
    clearTimeout(timer);
    args.signal?.removeEventListener('abort', onParentAbort);
  }
}

export async function testAstraConnection(
  cfg: AstraConfig,
  signal?: AbortSignal
): Promise<{ ok: boolean; model: string; latencyMs: number; message: string }> {
  const start = Date.now();
  const res = await invokeAstraResponses(cfg, {
    prompt: 'Reply ONLY with raw valid JSON: {"status":"ok"}',
    effort: 'low',
    timeoutMs: 30_000,
    signal,
  });
  const latencyMs = Date.now() - start;
  return {
    ok: true,
    model: res.model,
    latencyMs,
    message: `GPT-6.3 Astra 연결 정상 (${latencyMs}ms · ${res.model})`,
  };
}

export interface AstraCharacterPlan {
  nameKo: string;
  engineeredPrompt: string;
  aspectRatio: '3:4' | '1:1' | '2:3' | '4:3' | '16:9';
  summaryKo: string;
  designNoteKo: string;
  partCues: Partial<Record<PartRole | 'general', string>>;
  choreographies: ChoreographyClip[];
  model: string;
}

export async function planCharacterWithAstra(
  cfg: AstraConfig,
  input: {
    userPrompt: string;
    artStyle: ArtStylePreset;
    rigType: GenerationRigType;
  },
  signal?: AbortSignal
): Promise<AstraCharacterPlan> {
  const fallback = buildEnhancedLive2DPrompt(input);

  const prompt = `You are a lead Live2D Art Director & VTuber Technical Rigger collaborating with Google Nano Banana 3 (native RGBA image generator & layer decomposer).
Transform the user's brief idea into a production Live2D art-direction blueprint.

User idea: ${input.userPrompt}
Art style preset: ${input.artStyle}
Rig composition type: ${input.rigType}
Mandatory base composition rules that MUST be preserved in engineeredPrompt:
${fallback.engineeredPrompt}

Your tasks:
1. Craft "engineeredPrompt" (rich, concrete English art direction for Nano Banana 3): elevate visual design, costume details, hair silhouette separation, eye gem reflections, lighting harmony, while STRICTLY enforcing front-facing symmetrical bust-up (for live2d-bust) or clean A-pose/side-profile (for skeleton) on a 100% pure transparent background with zero drop shadow.
2. Provide a short memorable Korean character name "nameKo" (2-14 chars).
3. Provide "designNoteKo" (1 concise Korean sentence explaining the Live2D rigging points Astra 6.3 designed).
4. Provide "partCues" (short English visual hints to help Nano Banana 3 isolate front_hair, body, eye_iris, twin_tail_r/l, general cleanly).
5. Author 3 signature Live2D keyframe choreography clips ("choreographies") matching this character's personality!
   Each clip has:
   - id (slug), title (short Korean with 1 emoji), descriptionKo (1 Korean sentence), durationMs (2200..4200), loop (false)
   - keyframes: 4 to 6 keyframes with t from 0 to 1, optional bounce (0.5..1.2), and params subset from:
     angleX (-30..30), angleY (-30..30), angleZ (-30..30), bodyAngleX (-15..15), bodyAngleZ (-12..12), bodyPosY (-1..1),
     armL (-1..1), armR (-1..1), eyeLOpen (0..1.25), eyeROpen (0..1.25), eyeLSmile (0..1), eyeRSmile (0..1),
     eyeBallX (-1..1), eyeBallY (-1..1), eyeSparkle (0..1), browLY (-1..1), browRY (-1..1), browLAngle (-1..1), browRAngle (-1..1),
     mouthOpenY (0..1), mouthForm (-1..1), mouthFunnel (0..1), mouthPucker (0..1), cheekPuff (0..1), cheekBlush (0..1), wind (0..2).

Return ONLY raw valid JSON (no markdown fences):
{
  "nameKo": "...",
  "designNoteKo": "...",
  "engineeredPrompt": "...",
  "partCues": {
    "general": "...",
    "front_hair": "...",
    "body": "..."
  },
  "choreographies": [...]
}`;

  const res = await invokeAstraResponses(cfg, {
    prompt,
    effort: 'low',
    timeoutMs: 120_000,
    signal,
  });

  const parsed = extractJsonBlock<Record<string, unknown>>(res.text);
  const rawChoreos = Array.isArray(parsed?.choreographies) ? parsed.choreographies : [];
  const choreographies = rawChoreos
    .map((c, idx) => sanitizeChoreographyClip(c, `astra_sig_${idx + 1}`))
    .filter((c): c is ChoreographyClip => Boolean(c));

  const partCues: Partial<Record<PartRole | 'general', string>> = {};
  if (parsed?.partCues && typeof parsed.partCues === 'object') {
    for (const [k, v] of Object.entries(parsed.partCues as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        partCues[k as PartRole | 'general'] = v.trim().slice(0, 220);
      }
    }
  }

  return {
    nameKo:
      typeof parsed?.nameKo === 'string' && parsed.nameKo.trim()
        ? parsed.nameKo.trim().slice(0, 24)
        : input.userPrompt.trim().slice(0, 18),
    engineeredPrompt:
      typeof parsed?.engineeredPrompt === 'string' && parsed.engineeredPrompt.trim().length > 40
        ? parsed.engineeredPrompt.trim()
        : fallback.engineeredPrompt,
    aspectRatio: fallback.aspectRatio,
    summaryKo: `GPT-6.3 Astra 아트 디렉팅 · ${fallback.summaryKo}`,
    designNoteKo:
      typeof parsed?.designNoteKo === 'string' && parsed.designNoteKo.trim()
        ? parsed.designNoteKo.trim().slice(0, 140)
        : 'GPT-6.3 Astra가 Live2D 관절 분리와 전용 모션 연출을 설계했습니다.',
    partCues,
    choreographies: choreographies.length > 0 ? choreographies : DEFAULT_ASTRA_CHOREOGRAPHIES,
    model: res.model,
  };
}

export async function detectLandmarksWithAstra(
  cfg: AstraConfig,
  imageDataUrl: string,
  signal?: AbortSignal
): Promise<LandmarkDetectionResult & { model: string }> {
  const prompt = `You are a precision Live2D Cubism Technical Director.
Analyze this anime character illustration and measure pixel-accurate normalized coordinates in [0.0, 1.0] (x=0 left edge, x=1 right edge, y=0 top edge, y=1 bottom edge).

CRITICAL LIVE2D L/R CONVENTION:
- eyeR / browR / earR / cheekR / hairRootR = character's RIGHT side = VIEWER'S LEFT half of the image (x < 0.5)
- eyeL / browL / earL / cheekL / hairRootL = character's LEFT side = VIEWER'S RIGHT half of the image (x > 0.5)
- Measure the exact center & tight width/height of each eye opening, eyebrow span, mouth center, nose dot, chin/neck pivot, and hair roots!
- hasTwinTails: true if character has twin-tails, pigtails, or distinct side hair bundles.
- hasLongBackHair: true ONLY if long loose back hair visibly hangs behind the shoulders/torso (false if short hair or twin-tails only).
- hasAhoge: true if there is a visible cowlick / ahoge strand at the top crown.
- partCues: short English visual hints describing this character's exact eye color, hair strands/ribbons, and outfit collar so Nano Banana 3 extracts each RGBA layer faithfully.
- analysisKo: one concise Korean sentence summarizing the character's detected Live2D topology.

Return ONLY raw valid JSON (no markdown fences):
{
  "hasTwinTails": boolean,
  "hasLongBackHair": boolean,
  "hasAhoge": boolean,
  "analysisKo": "...",
  "partCues": {
    "general": "...",
    "front_hair": "...",
    "eye_r_iris": "...",
    "eye_l_iris": "...",
    "body": "..."
  },
  "landmarks": {
    "headPivot": { "x": number, "y": number },
    "neckPivot": { "x": number, "y": number },
    "headCenter": { "x": number, "y": number },
    "faceRadius": { "rx": number, "ry": number },
    "eyeR": { "x": number, "y": number, "w": number, "h": number },
    "eyeL": { "x": number, "y": number, "w": number, "h": number },
    "nose": { "x": number, "y": number },
    "mouth": { "x": number, "y": number, "w": number, "h": number },
    "browR": { "x": number, "y": number, "w": number },
    "browL": { "x": number, "y": number, "w": number },
    "earR": { "x": number, "y": number },
    "earL": { "x": number, "y": number },
    "cheekR": { "x": number, "y": number },
    "cheekL": { "x": number, "y": number },
    "bustCenter": { "x": number, "y": number, "w": number, "h": number },
    "hairRootR": { "x": number, "y": number },
    "hairRootL": { "x": number, "y": number },
    "bangsRoot": { "x": number, "y": number }
  }
}`;

  const res = await invokeAstraResponses(cfg, {
    prompt,
    imageDataUrl,
    effort: 'low',
    timeoutMs: 120_000,
    signal,
  });

  const parsed = extractJsonBlock<Record<string, unknown>>(res.text);
  if (!parsed || !parsed.landmarks || typeof parsed.landmarks !== 'object') {
    throw new AstraApiError('GPT-6.3 Astra가 랜드마크 JSON을 반환하지 못했습니다.', {
      status: 502,
      code: 'upstream_transient',
      retryable: true,
      fatal: false,
    });
  }

  const hasLongBackHair = Boolean(parsed.hasLongBackHair);
  const landmarks: AvatarLandmarks = clampLandmarks(parsed.landmarks);
  landmarks.hasLongBackHair = hasLongBackHair;

  const partCues: Partial<Record<PartRole | 'general', string>> = {};
  if (parsed.partCues && typeof parsed.partCues === 'object') {
    for (const [k, v] of Object.entries(parsed.partCues as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        partCues[k as PartRole | 'general'] = v.trim().slice(0, 220);
      }
    }
  }

  return {
    landmarks,
    hasTwinTails: Boolean(parsed.hasTwinTails),
    hasLongBackHair,
    hasAhoge: Boolean(parsed.hasAhoge),
    partCues,
    analysisKo:
      typeof parsed.analysisKo === 'string' && parsed.analysisKo.trim()
        ? parsed.analysisKo.trim().slice(0, 160)
        : 'GPT-6.3 Astra 비전으로 얼굴 랜드마크와 헤어 토폴로지를 정밀 분석했습니다.',
    provider: 'gpt-6.3-astra',
    model: res.model,
  };
}

export async function detectSkeletonBonesWithAstra(
  cfg: AstraConfig,
  imageDataUrl: string,
  hintKind?: SkeletonKind,
  signal?: AbortSignal
): Promise<{ kind: SkeletonKind; bones: BoneNode[]; summary: string; model: string }> {
  const prompt = `You are a master 2D skeletal rigging artist (Spine 2D / Live2D).
Inspect this 2D character or creature illustration carefully and place an anatomically exact hierarchical 2D skeleton (12 to 20 joints) directly on the character's visible body joints.

Coordinate system:
- x in [0.0 = left edge, 1.0 = right edge]
- y in [0.0 = top edge, 1.0 = bottom edge]
- Every joint (x, y) MUST lie cleanly inside the visible body part!

Rules:
1. Determine "kind":
   - "creature" for dragons, animals, monsters, quadrupeds, or winged creatures
   - "character-fullbody" for humanoid/chibi characters showing legs/feet
   - "character-bust" for portrait/upper-body characters
   ${hintKind ? `(User hint: likely "${hintKind}", verify visually.)` : ''}
2. Single root bone at torso/pelvis center ("parentId": null).
3. Anatomical parent-child chains:
   - creature: root -> chest -> neck_1 -> head -> snout & jaw; root -> wing_base -> wing_mid -> wing_tip; root -> tail_1 -> tail_2 -> tail_3; legs -> feet.
   - character-fullbody: root (hips) -> chest -> neck -> head -> crown; chest -> shoulder_l/r -> elbow_l/r -> hand_l/r; root -> knee_l/r -> foot_l/r.
   - character-bust: root (torso) -> neck -> head -> crown; head -> hair_l / hair_r; root -> shoulder_l/r -> arm_l/r.
4. Set "radius" (0.08..0.22) matching limb width around the joint.
5. Set "group" to one of: root, spine, neck, head, jaw, eye, arm_l, arm_r, leg_l, leg_r, wing_l, wing_r, tail, hair_l, hair_r, hair_front, accessory.
6. Provide concise English "name" and Korean "labelKo".

Return ONLY raw valid JSON (no markdown fences):
{
  "kind": "creature" | "character-fullbody" | "character-bust",
  "summary": "짧은 한국어 리깅 요약",
  "bones": [
    { "id": "root", "name": "body", "labelKo": "몸통 중심", "parentId": null, "x": 0.5, "y": 0.55, "radius": 0.16, "group": "root" }
  ]
}`;

  const res = await invokeAstraResponses(cfg, {
    prompt,
    imageDataUrl,
    effort: 'low',
    timeoutMs: 120_000,
    signal,
  });

  const parsed = extractJsonBlock<Record<string, unknown>>(res.text);
  const kind: SkeletonKind =
    parsed?.kind === 'creature' || parsed?.kind === 'character-fullbody' || parsed?.kind === 'character-bust'
      ? parsed.kind
      : hintKind || 'character-fullbody';

  const bones = parsed?.bones ? sanitizeBones(parsed.bones, kind) : getFallbackSkeleton(kind);
  return {
    kind,
    bones,
    summary:
      typeof parsed?.summary === 'string' && parsed.summary.trim()
        ? `GPT-6.3 Astra: ${parsed.summary.trim()}`
        : `GPT-6.3 Astra가 ${bones.length}개의 2D 본 관절을 정밀 배치했습니다.`,
    model: res.model,
  };
}

export async function choreographMotionWithAstra(
  cfg: AstraConfig,
  input: {
    prompt: string;
    characterName?: string;
    characterNote?: string;
    loop?: boolean;
  },
  signal?: AbortSignal
): Promise<{ clip: ChoreographyClip; model: string }> {
  const prompt = `You are a Live2D Animation Choreographer & VTuber Motion Director.
Create an expressive, lively, smooth Live2D keyframe animation clip for this user direction:
Direction: "${input.prompt}"
Character: ${input.characterName || 'Live2D Anime Character'} ${input.characterNote ? `(${input.characterNote})` : ''}
Loop: ${Boolean(input.loop)}

Available Live2D RigParams (animate multiple synchronized channels for expressive acting — head tilt, gaze lead, eye smile/blink, eyebrows, mouth vowels, arm sway, cheek blush, wind physics):
- angleX: -30..30 (head yaw: + looks viewer-right, - looks viewer-left)
- angleY: -30..30 (head pitch: + looks up, - looks down)
- angleZ: -30..30 (head roll tilt)
- bodyAngleX: -15..15, bodyAngleZ: -12..12, bodyPosY: -1..1 (vertical bounce/dip)
- armL: -1..1, armR: -1..1
- eyeLOpen: 0..1.25, eyeROpen: 0..1.25 (0 = closed, 1 = open, 1.24 = wide surprised)
- eyeLSmile: 0..1, eyeRSmile: 0..1 (1 with eyeOpen=0 creates happy crescent eyes ^_^)
- eyeBallX: -1..1, eyeBallY: -1..1, eyeSparkle: 0..1
- browLY: -1..1, browRY: -1..1, browLAngle: -1..1, browRAngle: -1..1
- mouthOpenY: 0..1, mouthForm: -1..1 (-1 frown, +1 smile), mouthFunnel: 0..1 (O), mouthPucker: 0..1 (U)
- cheekPuff: 0..1, cheekBlush: 0..1
- wind: 0..2 (hair wind gusts)

Design 5 to 7 well-timed keyframes with t from 0.0 to 1.0 (start and end smoothly near neutral if not looping, or seamless if looping). Use optional "bounce" (0.5..1.2) on energetic peak keyframes.

Return ONLY raw valid JSON (no markdown fences):
{
  "id": "astra_motion_slug",
  "title": "짧은 한국어 제목 (이모지 1개 포함)",
  "descriptionKo": "연출 포인트를 설명하는 한 줄 한국어",
  "durationMs": 2800,
  "loop": ${Boolean(input.loop)},
  "keyframes": [
    { "t": 0.0, "params": { "angleX": 0, "angleY": 0, "angleZ": 0 } }
  ]
}`;

  const res = await invokeAstraResponses(cfg, {
    prompt,
    effort: 'low',
    timeoutMs: 60_000,
    signal,
  });

  const parsed = extractJsonBlock<Record<string, unknown>>(res.text);
  const clip = sanitizeChoreographyClip(parsed, `astra_motion_${Date.now()}`);
  if (!clip) {
    throw new AstraApiError('GPT-6.3 Astra가 유효한 모션 키프레임을 생성하지 못했습니다. 다시 시도해 주세요.', {
      status: 502,
      code: 'upstream_transient',
      retryable: true,
      fatal: false,
    });
  }
  clip.authoredBy = 'gpt-6.3-astra';
  return { clip, model: res.model };
}
