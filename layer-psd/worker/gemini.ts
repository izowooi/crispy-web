import type { AnalyzeResponse, ImageResolution, LayerRole } from '../src/types/layer';

export const DEFAULT_IMAGE_MODEL = 'gemini-nano-banana-3';
export const DEFAULT_VISION_MODEL = 'gemini-4-hydrogen';

const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

const SUPPORTED_ASPECT_RATIOS: Array<{ label: string; value: number }> = [
  { label: '21:9', value: 21 / 9 },
  { label: '16:9', value: 16 / 9 },
  { label: '3:2', value: 3 / 2 },
  { label: '4:3', value: 4 / 3 },
  { label: '5:4', value: 5 / 4 },
  { label: '1:1', value: 1 },
  { label: '4:5', value: 4 / 5 },
  { label: '3:4', value: 3 / 4 },
  { label: '2:3', value: 2 / 3 },
  { label: '9:16', value: 9 / 16 },
];

export interface GeminiConfig {
  apiKey: string;
  imageModel?: string;
  visionModel?: string;
}

export class GeminiApiError extends Error {
  status: number;
  retryable: boolean;

  constructor(message: string, status = 500, retryable = false) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.retryable = retryable;
  }
}

export function resolveModels(cfg: GeminiConfig) {
  return {
    imageModel: cfg.imageModel?.trim() || DEFAULT_IMAGE_MODEL,
    visionModel: cfg.visionModel?.trim() || DEFAULT_VISION_MODEL,
  };
}

export function inferClosestAspectRatio(width: number, height: number): string {
  if (!width || !height) return '16:9';
  const target = width / height;
  let best = SUPPORTED_ASPECT_RATIOS[1];
  let bestDiff = Infinity;
  for (const ar of SUPPORTED_ASPECT_RATIOS) {
    const diff = Math.abs(ar.value - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = ar;
    }
  }
  return best.label;
}

export function stripDataUrl(input: string): { data: string; mimeType: string } {
  const trimmed = (input || '').trim();
  const match = trimmed.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return { mimeType: 'image/png', data: trimmed };
}

function classifyError(status: number, rawBody: string, model: string): GeminiApiError {
  let detail = rawBody.trim();
  try {
    const parsed = JSON.parse(detail) as { error?: { message?: string }; message?: string };
    detail = parsed?.error?.message || parsed?.message || detail;
  } catch {
    // keep raw
  }
  if (detail.length > 260) detail = `${detail.slice(0, 250)}...`;

  if (status === 401 || /API_KEY_INVALID|UNAUTHENTICATED/i.test(detail)) {
    return new GeminiApiError(`Gemini API 키가 유효하지 않습니다. (${detail})`, 401, false);
  }
  if (status === 403 || /PERMISSION_DENIED/i.test(detail)) {
    return new GeminiApiError(`모델(${model}) 접근 권한이 없습니다. (${detail})`, 403, false);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(detail)) {
    const isZeroQuota = /limit:\s*0\b|free_?tier|billing.*required/i.test(detail);
    return new GeminiApiError(
      isZeroQuota
        ? `API 키가 무료 티어이거나 ${model} 할당량이 0입니다. 유료 결제가 연결된 키를 사용해 주세요.`
        : `요청 속도 제한(429)이 발생했습니다. 잠시 후 자동 재시도합니다. (${detail})`,
      429,
      !isZeroQuota
    );
  }
  if (status >= 500 || status === 408) {
    return new GeminiApiError(`Gemini 서버 일시적 오류 (${status}): ${detail}`, status, true);
  }
  return new GeminiApiError(`Gemini API 오류 (${status}): ${detail}`, status || 500, false);
}

interface InteractionResponse {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      data?: string;
      mime_type?: string;
      text?: string;
    }>;
  }>;
  output_image?: { data?: string; mime_type?: string };
  output_text?: string;
}

async function createInteraction(
  cfg: GeminiConfig,
  payload: Record<string, unknown>,
  opts?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<InteractionResponse> {
  const timeoutMs = opts?.timeoutMs ?? 240_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Gemini API timeout')), timeoutMs);

  const onParentAbort = () => controller.abort(opts?.signal?.reason);
  opts?.signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const res = await fetch(GEMINI_INTERACTIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-goog-api-key': cfg.apiKey,
      },
      body: JSON.stringify({ store: false, ...payload }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw classifyError(res.status, txt, String(payload.model || ''));
    }
    return (await res.json()) as InteractionResponse;
  } catch (err) {
    if (err instanceof GeminiApiError) throw err;
    if (opts?.signal?.aborted) {
      const abortErr = new Error('작업이 취소되었습니다.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new GeminiApiError(`네트워크/타임아웃 오류: ${msg}`, 503, true);
  } finally {
    clearTimeout(timer);
    opts?.signal?.removeEventListener('abort', onParentAbort);
  }
}

function extractOutput(interaction: InteractionResponse): {
  images: Array<{ data: string; mimeType: string }>;
  text: string;
} {
  const images: Array<{ data: string; mimeType: string }> = [];
  const texts: string[] = [];

  for (const step of interaction?.steps || []) {
    if (step?.type !== 'model_output') continue;
    for (const block of step?.content || []) {
      if (block?.type === 'image' && block?.data) {
        images.push({ data: block.data, mimeType: block.mime_type || 'image/png' });
      } else if (block?.type === 'text' && typeof block?.text === 'string') {
        texts.push(block.text);
      }
    }
  }

  if (images.length === 0 && interaction?.output_image?.data) {
    images.push({
      data: interaction.output_image.data,
      mimeType: interaction.output_image.mime_type || 'image/png',
    });
  }
  if (texts.length === 0 && typeof interaction?.output_text === 'string') {
    texts.push(interaction.output_text);
  }

  return { images, text: texts.join('\n').trim() };
}

export async function testGeminiConnection(cfg: GeminiConfig, signal?: AbortSignal) {
  const { visionModel, imageModel } = resolveModels(cfg);
  const res = await createInteraction(
    cfg,
    {
      model: visionModel,
      input: 'Reply with OK only.',
    },
    { signal, timeoutMs: 20_000 }
  );
  const out = extractOutput(res);
  return {
    ok: true,
    visionModel,
    imageModel,
    reply: out.text.slice(0, 40),
  };
}

export async function analyzeSceneLayers(
  cfg: GeminiConfig,
  imageDataUrl: string,
  options: {
    mode: 'auto' | 'manual';
    targetCount?: number;
    language?: 'ko' | 'en';
    signal?: AbortSignal;
  }
): Promise<AnalyzeResponse> {
  const { visionModel } = resolveModels(cfg);
  const { data, mimeType } = stripDataUrl(imageDataUrl);
  const lang = options.language || 'ko';
  const countInstruction =
    options.mode === 'manual' && options.targetCount
      ? `Decompose the image into EXACTLY ${Math.max(2, Math.min(20, Math.round(options.targetCount)))} layers total (1 clean background layer + ${Math.max(1, Math.min(19, Math.round(options.targetCount) - 1))} distinct foreground/midground object layers ordered from farthest to closest).`
      : `Automatically detect the natural number of distinct visual objects and depth planes in this image (typically between 4 and 12 layers, or more if there are many clearly separate objects — do NOT artificially cap at 6). Always include 1 clean background plate as the first layer, followed by every distinct separable object or depth plane ordered from farthest to closest.`;

  const nameLangInstruction =
    lang === 'ko'
      ? 'Write each layer "name" and "sceneSummary" in concise, natural Korean (e.g., "벽과 돌 받침대", "꽃병과 갈대", "향수병", "왼쪽 난초"). Write "extractionPrompt" in precise, clear English for best image-model accuracy.'
      : 'Write each layer "name", "sceneSummary", and "extractionPrompt" in concise, clear English.';

  const prompt = `You are a senior VFX compositor and Photoshop layer-decomposition director.
Analyze this image carefully to split it into cleanly stacked depth layers for a 3D exploded depth viewer and layered Photoshop (.psd) file.

${countInstruction}
${nameLangInstruction}

Rules:
1. Layer 0 MUST have role "background" and depth 0.0: it represents the complete empty background environment with ALL foreground/midground objects cleanly removed and seamlessly inpainted.
2. Layers 1..N MUST have role "object" and strictly increasing depth values from 0.12 to 1.00 (farthest object to closest object to the camera).
3. Every object layer should be spatially distinct and visually identifiable (e.g. if there are 3 separate flowers or 2 people or distinct props at different depths, separate them cleanly).
4. For each layer, write a crystal-clear English "extractionPrompt" that specifically identifies THAT exact element (including its position like left/center/right, color, material, and what to exclude so adjacent objects do not bleed into this layer).
5. Return ONLY raw valid JSON (no markdown fences) matching this exact schema:
{
  "sceneSummary": "One concise sentence describing the scene and its depth structure",
  "recommendedCount": 8,
  "layers": [
    {
      "id": "layer_01_bg",
      "name": "Short human-readable layer name",
      "role": "background",
      "depth": 0.0,
      "description": "What this layer contains",
      "extractionPrompt": "Specific English description of what to keep/remove for Nano Banana 3"
    }
  ]
}`;

  const interaction = await createInteraction(
    cfg,
    {
      model: visionModel,
      input: [
        { type: 'image', mime_type: mimeType, data },
        { type: 'text', text: prompt },
      ],
    },
    { signal: options.signal, timeoutMs: 90_000 }
  );

  const { text } = extractOutput(interaction);
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new GeminiApiError('장면 분석 결과를 JSON으로 파싱하지 못했습니다. 다시 시도해 주세요.', 502, true);
  }

  let parsed: { sceneSummary?: unknown; layers?: unknown[] };
  try {
    parsed = JSON.parse(jsonMatch[0]) as { sceneSummary?: unknown; layers?: unknown[] };
  } catch {
    throw new GeminiApiError('장면 분석 JSON 형식이 올바르지 않습니다. 다시 시도해 주세요.', 502, true);
  }

  const rawLayers = Array.isArray(parsed?.layers) ? parsed.layers : [];
  if (rawLayers.length === 0) {
    throw new GeminiApiError('분리할 레이어를 감지하지 못했습니다.', 502, true);
  }

  const normalized = rawLayers.map((raw, idx) => {
    const l = (raw || {}) as Record<string, unknown>;
    const role: LayerRole = idx === 0 || l.role === 'background' ? 'background' : 'object';
    const rawDepth = Number(l.depth);
    const fallbackDepth =
      idx === 0 ? 0 : Number(((idx / Math.max(1, rawLayers.length - 1)) * 0.9 + 0.1).toFixed(2));
    return {
      id:
        typeof l.id === 'string' && l.id.trim()
          ? l.id.trim()
          : `layer_${String(idx + 1).padStart(2, '0')}`,
      name: typeof l.name === 'string' && l.name.trim() ? l.name.trim() : `Layer ${idx + 1}`,
      role,
      depth:
        role === 'background'
          ? 0
          : Math.min(1, Math.max(0.05, Number.isFinite(rawDepth) ? rawDepth : fallbackDepth)),
      description: typeof l.description === 'string' ? l.description.trim() : '',
      extractionPrompt:
        typeof l.extractionPrompt === 'string' && l.extractionPrompt.trim()
          ? l.extractionPrompt.trim()
          : String(l.description || l.name || ''),
    };
  });

  normalized.sort((a, b) => {
    if (a.role === 'background' && b.role !== 'background') return -1;
    if (b.role === 'background' && a.role !== 'background') return 1;
    return a.depth - b.depth;
  });

  return {
    sceneSummary: typeof parsed.sceneSummary === 'string' ? parsed.sceneSummary.trim() : '',
    recommendedCount: normalized.length,
    layers: normalized,
  };
}

export async function extractLayerWithNanoBanana(
  cfg: GeminiConfig,
  params: {
    sourceImageDataUrl: string;
    role: LayerRole;
    layerName: string;
    extractionPrompt: string;
    allObjectNames?: string[];
    aspectRatio: string;
    imageSize: ImageResolution;
    signal?: AbortSignal;
  }
): Promise<{ data: string; mimeType: string }> {
  const { imageModel } = resolveModels(cfg);
  const { data, mimeType } = stripDataUrl(params.sourceImageDataUrl);

  const otherObjectsList =
    params.allObjectNames && params.allObjectNames.length > 0
      ? `Foreground objects to remove cleanly: ${params.allObjectNames.join(', ')}.`
      : '';

  const fullPrompt =
    params.role === 'background'
      ? [
          'The EXACT same photograph as the reference image, with EVERY foreground and midground object completely removed and the empty background cleanly, naturally inpainted behind where those objects were.',
          params.extractionPrompt ? `Background details to preserve: ${params.extractionPrompt}.` : '',
          otherObjectsList,
          'STRICT PIXEL REGISTRATION: Preserve the EXACT camera angle, framing, perspective, lighting, shadows, color grading, and surface textures at the exact original coordinates. Do NOT crop, zoom, shift, or invent new objects.',
        ]
          .filter(Boolean)
          .join(' ')
      : [
          `Extract ONLY the following subject from the reference image onto a completely transparent background (RGBA PNG): ${params.extractionPrompt || params.layerName}.`,
          'STRICT PIXEL REGISTRATION: Keep every pixel of this object in its EXACT original canvas position, scale, perspective, lighting, and color. Never crop, never recenter, never zoom, never shift.',
          'AMODAL COMPLETION: If a small portion of this object is occluded by another object in front of it, subtly reconstruct the hidden part naturally so there is no awkward hole.',
          'Remove ALL background and ALL other objects completely with crisp, clean anti-aliased edges and zero background halo or fringe. Output pure RGBA PNG with real alpha transparency.',
        ].join(' ');

  const reqPayload: Record<string, unknown> = {
    model: imageModel,
    input: [
      { type: 'image', mime_type: mimeType, data },
      { type: 'text', text: fullPrompt },
    ],
    generation_config: {
      thinking_level: 'medium',
    },
    response_format: {
      type: 'image',
      mime_type: 'image/png',
      background: params.role === 'background' ? 'opaque' : 'transparent',
      aspect_ratio: params.aspectRatio,
      image_size: params.imageSize,
    },
  };

  const backoffs = [0, 3000, 7000];
  let lastErr: unknown;
  for (let attempt = 0; attempt < backoffs.length; attempt++) {
    if (backoffs[attempt] > 0) {
      await new Promise((r) => setTimeout(r, backoffs[attempt]));
    }
    try {
      const interaction = await createInteraction(cfg, reqPayload, {
        signal: params.signal,
        timeoutMs: 240_000,
      });
      const { images } = extractOutput(interaction);
      if (images.length > 0 && images[0].data) {
        return images[0];
      }
      throw new GeminiApiError('Nano Banana 3가 이미지를 반환하지 않았습니다.', 502, true);
    } catch (err) {
      lastErr = err;
      if (err instanceof Error && err.name === 'AbortError') throw err;
      if (err instanceof GeminiApiError && !err.retryable) throw err;
      if (attempt === backoffs.length - 1) throw err;
    }
  }
  throw lastErr;
}
