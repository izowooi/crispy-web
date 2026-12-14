import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VISION_MODEL,
  detectCharacterLandmarks,
  extractNative4LayersWithNB3,
  extractPartByRole,
  getGeminiErrorMeta,
  inferAspectRatio,
  invokeNanoBanana3,
  isolateCharacterBackground,
  planDecomposeSteps,
  testGeminiConnection,
  toDataUrl,
  type DecomposeMode,
  type GeminiConfig,
} from '../server/nanoBanana.js';
import {
  DEFAULT_ASTRA_MODEL,
  choreographMotionWithAstra,
  detectLandmarksWithAstra,
  detectSkeletonBonesWithAstra,
  getAstraErrorMeta,
  planCharacterWithAstra,
  testAstraConnection,
  type AstraConfig,
} from '../server/astra.js';
import { buildEnhancedLive2DPrompt } from '../server/promptEnhancer.js';
import { detectSkeletonBones } from '../server/boneRigger.js';
import type { AvatarLandmarks, PartRole, VisionProvider } from '../src/types/rig.js';
import type { ArtStylePreset, GenerationRigType, SkeletonKind } from '../src/types/skeleton.js';

export interface WorkerAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  ASSETS?: WorkerAssetsBinding;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPEN_AI_API_KEY?: string;
  GEMINI_IMAGE_MODEL?: string;
  GEMINI_VISION_MODEL?: string;
  OPENAI_ASTRA_MODEL?: string;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function resolveGeminiConfig(
  request: Request,
  body: Record<string, unknown>,
  env: Env
): GeminiConfig {
  const headerKey = (request.headers.get('x-gemini-api-key') || '').trim();
  const bodyKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const apiKey = headerKey || bodyKey || (env.GEMINI_API_KEY || '').trim();

  const imageModel =
    (request.headers.get('x-gemini-image-model') || '').trim() ||
    (typeof body.imageModel === 'string' ? body.imageModel.trim() : '') ||
    (env.GEMINI_IMAGE_MODEL || '').trim() ||
    DEFAULT_IMAGE_MODEL;

  const visionModel =
    (request.headers.get('x-gemini-vision-model') || '').trim() ||
    (typeof body.visionModel === 'string' ? body.visionModel.trim() : '') ||
    (env.GEMINI_VISION_MODEL || '').trim() ||
    DEFAULT_VISION_MODEL;

  return { apiKey, imageModel, visionModel };
}

export function resolveAstraConfig(
  request: Request,
  body: Record<string, unknown>,
  env: Env
): AstraConfig {
  const headerKey = (request.headers.get('x-openai-api-key') || '').trim();
  const bodyKey = typeof body.openaiApiKey === 'string' ? body.openaiApiKey.trim() : '';
  const apiKey =
    headerKey || bodyKey || (env.OPENAI_API_KEY || env.OPEN_AI_API_KEY || '').trim();

  const model =
    (request.headers.get('x-openai-astra-model') || '').trim() ||
    (typeof body.astraModel === 'string' ? body.astraModel.trim() : '') ||
    (env.OPENAI_ASTRA_MODEL || '').trim() ||
    DEFAULT_ASTRA_MODEL;

  return { apiKey, model };
}

export function resolveVisionProvider(
  request: Request,
  body: Record<string, unknown>
): VisionProvider {
  const raw = String(
    body.visionProvider || request.headers.get('x-vision-provider') || 'auto'
  ).trim();
  if (raw === 'astra' || raw === 'gemini') return raw;
  return 'auto';
}

function missingGeminiResponse(): Response {
  return jsonResponse(
    {
      error:
        'Gemini API 키가 설정되지 않았습니다. 오른쪽 위 [API 키] 버튼에서 Gemini 키를 입력해 주세요.',
      code: 'auth',
    },
    401
  );
}

function missingAstraResponse(): Response {
  return jsonResponse(
    {
      error:
        'OpenAI API 키(GPT-6.3 Astra)가 설정되지 않았습니다. 오른쪽 위 [API 키] 버튼에서 OpenAI 키를 입력해 주세요.',
      code: 'auth',
    },
    401
  );
}

async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text.trim()) return {};
  const parsed = JSON.parse(text);
  return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
}

export async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  if (request.method === 'GET' && pathname === '/api/health') {
    const hasGeminiServerKey = Boolean((env.GEMINI_API_KEY || '').trim());
    const hasAstraServerKey = Boolean((env.OPENAI_API_KEY || env.OPEN_AI_API_KEY || '').trim());
    return jsonResponse({
      ok: true,
      hasServerKey: hasGeminiServerKey,
      hasGeminiServerKey,
      hasAstraServerKey,
      defaultImageModel: (env.GEMINI_IMAGE_MODEL || '').trim() || DEFAULT_IMAGE_MODEL,
      defaultVisionModel: (env.GEMINI_VISION_MODEL || '').trim() || DEFAULT_VISION_MODEL,
      defaultAstraModel: (env.OPENAI_ASTRA_MODEL || '').trim() || DEFAULT_ASTRA_MODEL,
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let body: Record<string, unknown>;
  try {
    body = await parseJsonBody(request);
  } catch {
    return jsonResponse({ error: '잘못된 JSON 요청입니다.' }, 400);
  }

  const geminiCfg = resolveGeminiConfig(request, body, env);
  const astraCfg = resolveAstraConfig(request, body, env);
  const visionProvider = resolveVisionProvider(request, body);

  if (pathname === '/api/preview-prompt') {
    const userPrompt = String(body.prompt || '').trim();
    const artStyle = (body.artStyle || 'anime-live2d') as ArtStylePreset;
    const rigType = (body.rigType || 'live2d-bust') as GenerationRigType;
    return jsonResponse(
      buildEnhancedLive2DPrompt({
        userPrompt: userPrompt || '(캐릭터 설명을 입력하세요)',
        artStyle,
        rigType,
      })
    );
  }

  if (pathname === '/api/test-key') {
    const target = String(body.provider || 'gemini');
    if (target === 'astra') {
      if (!astraCfg.apiKey) return missingAstraResponse();
      try {
        return jsonResponse(await testAstraConnection(astraCfg));
      } catch (err) {
        const meta = getAstraErrorMeta(err);
        return jsonResponse(meta, meta.status);
      }
    }
    if (!geminiCfg.apiKey) return missingGeminiResponse();
    try {
      return jsonResponse(await testGeminiConnection(geminiCfg));
    } catch (err) {
      const meta = getGeminiErrorMeta(err);
      return jsonResponse(meta, meta.status);
    }
  }

  if (pathname === '/api/astra-plan') {
    if (!astraCfg.apiKey) return missingAstraResponse();
    const userPrompt = String(body.prompt || '').trim();
    if (!userPrompt) {
      return jsonResponse({ error: '캐릭터 설명을 입력해 주세요.' }, 400);
    }
    const artStyle = (body.artStyle || 'anime-live2d') as ArtStylePreset;
    const rigType = (body.rigType || 'live2d-bust') as GenerationRigType;
    try {
      const plan = await planCharacterWithAstra(astraCfg, { userPrompt, artStyle, rigType });
      return jsonResponse(plan);
    } catch (err) {
      const meta = getAstraErrorMeta(err);
      return jsonResponse(meta, meta.status);
    }
  }

  if (pathname === '/api/astra-choreograph') {
    if (!astraCfg.apiKey) return missingAstraResponse();
    const prompt = String(body.prompt || '').trim();
    if (!prompt) {
      return jsonResponse({ error: '연출할 표정이나 모션 설명을 입력해 주세요.' }, 400);
    }
    try {
      const result = await choreographMotionWithAstra(astraCfg, {
        prompt,
        characterName: typeof body.characterName === 'string' ? body.characterName : undefined,
        characterNote: typeof body.characterNote === 'string' ? body.characterNote : undefined,
        loop: Boolean(body.loop),
      });
      return jsonResponse(result);
    } catch (err) {
      const meta = getAstraErrorMeta(err);
      return jsonResponse(meta, meta.status);
    }
  }

  if (pathname === '/api/generate-character') {
    if (!geminiCfg.apiKey) return missingGeminiResponse();
    const userPrompt = String(body.prompt || '').trim();
    if (!userPrompt) {
      return jsonResponse({ error: '캐릭터 프롬프트를 입력해 주세요.' }, 400);
    }

    const artStyle = (body.artStyle || 'anime-live2d') as ArtStylePreset;
    const rigType = (body.rigType || 'live2d-bust') as GenerationRigType;
    const imageSize = (body.imageSize === '2K' ? '2K' : '1K') as '1K' | '2K';
    const referenceImage =
      typeof body.referenceImage === 'string' ? body.referenceImage : undefined;
    const useAstraDirector = Boolean(body.useAstraDirector) && Boolean(astraCfg.apiKey);

    let engineeredPrompt: string;
    let aspectRatio: string;
    let summaryKo: string;
    let astraPlan: Awaited<ReturnType<typeof planCharacterWithAstra>> | null = null;

    if (typeof body.engineeredPrompt === 'string' && body.engineeredPrompt.trim().length > 40) {
      const base = buildEnhancedLive2DPrompt({ userPrompt, artStyle, rigType });
      engineeredPrompt = body.engineeredPrompt.trim();
      aspectRatio = typeof body.aspectRatio === 'string' ? body.aspectRatio : base.aspectRatio;
      summaryKo = typeof body.summaryKo === 'string' ? body.summaryKo : base.summaryKo;
    } else if (useAstraDirector) {
      try {
        astraPlan = await planCharacterWithAstra(astraCfg, { userPrompt, artStyle, rigType });
        engineeredPrompt = astraPlan.engineeredPrompt;
        aspectRatio = astraPlan.aspectRatio;
        summaryKo = astraPlan.summaryKo;
      } catch {
        const base = buildEnhancedLive2DPrompt({ userPrompt, artStyle, rigType });
        engineeredPrompt = base.engineeredPrompt;
        aspectRatio = base.aspectRatio;
        summaryKo = base.summaryKo;
      }
    } else {
      const base = buildEnhancedLive2DPrompt({ userPrompt, artStyle, rigType });
      engineeredPrompt = base.engineeredPrompt;
      aspectRatio = base.aspectRatio;
      summaryKo = base.summaryKo;
    }

    try {
      const result = await invokeNanoBanana3(geminiCfg, {
        prompt: engineeredPrompt,
        inputImages: referenceImage ? [referenceImage] : undefined,
        aspectRatio,
        imageSize,
        transparent: true,
        thinkingLevel: 'medium',
        transientRetries: 1,
      });

      if (result.images.length === 0) {
        return jsonResponse(
          { error: 'Nano Banana 3가 이미지를 반환하지 않았습니다. 다시 시도해 주세요.' },
          502
        );
      }

      return jsonResponse({
        imageUrl: toDataUrl(result.images[0].data, result.images[0].mimeType),
        model: result.model,
        engineeredPrompt,
        summaryKo,
        aspectRatio,
        astraPlan,
      });
    } catch (err) {
      const meta = getGeminiErrorMeta(err);
      return jsonResponse(meta, meta.status);
    }
  }

  if (pathname === '/api/isolate-background') {
    if (!geminiCfg.apiKey) return missingGeminiResponse();
    const image = String(body.image || '');
    const aspectRatio = String(body.aspectRatio || '3:4');
    const imageSize = (body.imageSize === '2K' ? '2K' : '1K') as '1K' | '2K';
    if (!image) return jsonResponse({ error: '이미지가 필요합니다.' }, 400);

    try {
      const cleanImageUrl = await isolateCharacterBackground(
        geminiCfg,
        image,
        aspectRatio,
        imageSize
      );
      return jsonResponse({ imageUrl: cleanImageUrl });
    } catch (err) {
      const meta = getGeminiErrorMeta(err);
      return jsonResponse(meta, meta.status);
    }
  }

  if (pathname === '/api/rig-skeleton') {
    const rawImage = String(body.image || '');
    const hintKind = body.kind as SkeletonKind | undefined;
    const removeBackground = Boolean(body.removeBackground);
    const aspectRatio = String(body.aspectRatio || '3:4');
    if (!rawImage) return jsonResponse({ error: '리깅할 이미지가 필요합니다.' }, 400);

    const preferAstra =
      visionProvider === 'astra' || (visionProvider === 'auto' && Boolean(astraCfg.apiKey));
    if (removeBackground && !geminiCfg.apiKey) return missingGeminiResponse();
    if (preferAstra && !astraCfg.apiKey && !geminiCfg.apiKey) return missingAstraResponse();
    if (!preferAstra && !geminiCfg.apiKey) return missingGeminiResponse();

    try {
      let workingImage = rawImage;
      if (removeBackground) {
        workingImage = await isolateCharacterBackground(geminiCfg, rawImage, aspectRatio, '1K');
      }

      if (preferAstra && astraCfg.apiKey) {
        try {
          const result = await detectSkeletonBonesWithAstra(astraCfg, workingImage, hintKind);
          return jsonResponse({
            imageUrl: workingImage,
            kind: result.kind,
            bones: result.bones,
            summary: result.summary,
            provider: 'gpt-6.3-astra',
            model: result.model,
          });
        } catch (err) {
          if (visionProvider === 'astra' || !geminiCfg.apiKey) {
            const meta = getAstraErrorMeta(err);
            return jsonResponse(meta, meta.status);
          }
        }
      }

      const result = await detectSkeletonBones(geminiCfg, workingImage, hintKind);
      return jsonResponse({
        imageUrl: workingImage,
        kind: result.kind,
        bones: result.bones,
        summary: result.summary,
        provider: 'gemini-vision',
      });
    } catch (err) {
      const meta = getGeminiErrorMeta(err);
      return jsonResponse(meta, meta.status);
    }
  }

  if (pathname === '/api/analyze-landmarks') {
    const image = String(body.image || '');
    if (!image) return jsonResponse({ error: '분석할 캐릭터 이미지가 필요합니다.' }, 400);

    const mode: DecomposeMode =
      body.mode === 'precision-face' ? 'precision-face' : 'fast-layered';
    const preferAstra =
      visionProvider === 'astra' || (visionProvider === 'auto' && Boolean(astraCfg.apiKey));

    if (visionProvider === 'astra' && !astraCfg.apiKey) return missingAstraResponse();
    if (!astraCfg.apiKey && !geminiCfg.apiKey) return missingGeminiResponse();

    try {
      let detected;
      if (preferAstra && astraCfg.apiKey) {
        try {
          detected = await detectLandmarksWithAstra(astraCfg, image);
        } catch (err) {
          if (visionProvider === 'astra' || !geminiCfg.apiKey) {
            const meta = getAstraErrorMeta(err);
            return jsonResponse(meta, meta.status);
          }
          detected = await detectCharacterLandmarks(geminiCfg, image);
        }
      } else {
        detected = await detectCharacterLandmarks(geminiCfg, image);
      }

      const plan = planDecomposeSteps(mode, {
        hasTwinTails: detected.hasTwinTails,
        hasAhoge: detected.hasAhoge,
        hasLongBackHair: detected.hasLongBackHair,
      });

      return jsonResponse({
        landmarks: detected.landmarks,
        hasTwinTails: detected.hasTwinTails,
        hasLongBackHair: detected.hasLongBackHair,
        hasAhoge: detected.hasAhoge,
        partCues: detected.partCues || {},
        analysisKo: detected.analysisKo || '',
        provider: detected.provider || 'gemini-vision',
        plan,
      });
    } catch (err) {
      const meta = getGeminiErrorMeta(err);
      return jsonResponse(meta, meta.status);
    }
  }

  if (pathname === '/api/decompose-native4') {
    if (!geminiCfg.apiKey) return missingGeminiResponse();
    const image = String(body.image || '');
    const landmarks = body.landmarks as AvatarLandmarks | undefined;
    if (!image || !landmarks) {
      return jsonResponse({ error: '이미지와 랜드마크 정보가 필요합니다.' }, 400);
    }
    const width = Number(body.width) || 864;
    const height = Number(body.height) || 1152;
    const aspectRatio = String(body.aspectRatio || inferAspectRatio(width, height));
    const imageSize = (body.imageSize === '2K' ? '2K' : '1K') as '1K' | '2K';

    try {
      const parts = await extractNative4LayersWithNB3(geminiCfg, image, landmarks, {
        aspectRatio,
        imageSize,
        width,
        height,
        hasTwinTails: Boolean(body.hasTwinTails),
        hasAhoge: Boolean(body.hasAhoge),
        hasLongBackHair: Boolean(body.hasLongBackHair),
      });
      return jsonResponse({ parts });
    } catch (err) {
      const meta = getGeminiErrorMeta(err);
      return jsonResponse(meta, meta.status);
    }
  }

  if (pathname === '/api/decompose-part') {
    if (!geminiCfg.apiKey) return missingGeminiResponse();
    const image = String(body.image || '');
    const role = String(body.role || '') as PartRole;
    const landmarks = body.landmarks as AvatarLandmarks | undefined;
    if (!image || !role || !landmarks) {
      return jsonResponse({ error: '이미지, 파츠 role, 랜드마크가 필요합니다.' }, 400);
    }

    const width = Number(body.width) || 864;
    const height = Number(body.height) || 1152;
    const aspectRatio = String(body.aspectRatio || inferAspectRatio(width, height));
    const imageSize = (body.imageSize === '2K' ? '2K' : '1K') as '1K' | '2K';
    const customInstruction =
      typeof body.customInstruction === 'string' && body.customInstruction.trim()
        ? body.customInstruction.trim()
        : undefined;

    try {
      const part = await extractPartByRole(geminiCfg, image, role, landmarks, {
        width,
        height,
        imageSize,
        aspectRatio,
        customInstruction,
        hasLongBackHair: Boolean(body.hasLongBackHair),
        transientRetries: 1,
      });
      return jsonResponse({ part });
    } catch (err) {
      const meta = getGeminiErrorMeta(err);
      return jsonResponse(meta, meta.status);
    }
  }

  return jsonResponse({ error: `Not found: ${pathname}` }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};
