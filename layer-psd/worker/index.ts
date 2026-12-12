import {
  checkAndConsumeMonthlyQuota,
  getMonthlyUsage,
  isIpAllowed,
  parseAllowedIps,
  rateLimitHeaders,
  resolveMonthlyLimit,
  type QuotaStatus,
} from './access';
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VISION_MODEL,
  GeminiApiError,
  analyzeSceneLayers,
  extractLayerWithNanoBanana,
  inferClosestAspectRatio,
  testGeminiConnection,
  type GeminiConfig,
} from './gemini';

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  GEMINI_API_KEY?: string;
  ALLOWED_IPS?: string;
  MONTHLY_IP_LIMIT?: string;
  GEMINI_IMAGE_MODEL?: string;
  GEMINI_VISION_MODEL?: string;
  DEV_ALLOW_LOCALHOST?: string;
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function forbiddenResponse(isApi: boolean): Response {
  if (isApi) {
    return jsonResponse({ ok: false, error: '접근이 허용되지 않은 IP입니다.' }, 403);
  }
  const html = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>403 Forbidden</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b0c0a; color: #f0efe9; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
    main { max-width: 420px; padding: 32px; border: 1px solid rgba(255,255,255,0.12); border-radius: 16px; background: #121410; text-align: center; }
    h1 { margin: 0 0 8px; font-size: 20px; }
    p { margin: 0; font-size: 14px; color: #9c9e95; line-height: 1.6; }
  </style>
</head>
<body>
  <main>
    <h1>403 Forbidden</h1>
    <p>허용된 IP에서만 접근할 수 있습니다.</p>
  </main>
</body>
</html>`;
  return new Response(html, {
    status: 403,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getClientIp(request: Request, env: Env): string | null {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp && cfIp.trim()) return cfIp.trim();
  if (env.DEV_ALLOW_LOCALHOST === '1') {
    const forwarded = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
    return forwarded || '127.0.0.1';
  }
  return null;
}

function resolveGeminiConfig(
  request: Request,
  body: Record<string, unknown>,
  env: Env
): GeminiConfig {
  const headerKey = request.headers.get('x-gemini-api-key') || '';
  const bodyKey = typeof body.apiKey === 'string' ? body.apiKey : '';
  const apiKey = (bodyKey || headerKey || env.GEMINI_API_KEY || '').trim();

  const headerImageModel = request.headers.get('x-image-model') || '';
  const bodyImageModel = typeof body.imageModel === 'string' ? body.imageModel : '';
  const imageModel = (bodyImageModel || headerImageModel || env.GEMINI_IMAGE_MODEL || '').trim();

  const headerVisionModel = request.headers.get('x-vision-model') || '';
  const bodyVisionModel = typeof body.visionModel === 'string' ? body.visionModel : '';
  const visionModel = (
    bodyVisionModel ||
    headerVisionModel ||
    env.GEMINI_VISION_MODEL ||
    ''
  ).trim();

  return { apiKey, imageModel, visionModel };
}

function errorResponse(err: unknown, quota?: QuotaStatus): Response {
  const headers = quota ? rateLimitHeaders(quota) : undefined;
  if (err instanceof Error && err.name === 'AbortError') {
    return jsonResponse({ ok: false, error: '작업이 취소되었습니다.' }, 499, headers);
  }
  if (err instanceof GeminiApiError) {
    return jsonResponse(
      { ok: false, error: err.message, retryable: err.retryable },
      err.status,
      headers
    );
  }
  const msg = err instanceof Error ? err.message : '알 수 없는 서버 오류가 발생했습니다.';
  return jsonResponse({ ok: false, error: msg }, 500, headers);
}

async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const isApi = pathname.startsWith('/api/');

    // 1. Strict IP allowlist check on EVERY request (HTML, static assets, and API)
    const clientIp = getClientIp(request, env);
    const allowedIps = parseAllowedIps(env.ALLOWED_IPS);
    if (!isIpAllowed(clientIp, allowedIps)) {
      return forbiddenResponse(isApi);
    }

    // 2. Non-API requests -> serve static assets via ASSETS binding
    if (!isApi) {
      return env.ASSETS.fetch(request);
    }

    const monthlyLimit = resolveMonthlyLimit(env.MONTHLY_IP_LIMIT);

    // 3. Health endpoint (read-only; does not consume monthly Gemini quota)
    if (pathname === '/api/health' && request.method === 'GET') {
      const quota = await getMonthlyUsage(env.DB, clientIp!, monthlyLimit);
      return jsonResponse(
        {
          ok: true,
          hasServerKey: Boolean(env.GEMINI_API_KEY?.trim()),
          imageModel: env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL,
          visionModel: env.GEMINI_VISION_MODEL?.trim() || DEFAULT_VISION_MODEL,
          quota: {
            month: quota.month,
            used: quota.used,
            limit: quota.limit,
            remaining: quota.remaining,
          },
        },
        200,
        rateLimitHeaders(quota)
      );
    }

    if (request.method !== 'POST') {
      return jsonResponse({ ok: false, error: '허용되지 않은 HTTP 메서드입니다.' }, 405);
    }

    const body = await parseJsonBody(request);
    const cfg = resolveGeminiConfig(request, body, env);

    // 4. Route-specific input validation before consuming monthly quota
    if (pathname === '/api/test-connection') {
      if (!cfg.apiKey) {
        return jsonResponse({ ok: false, error: 'GEMINI_API_KEY가 설정되어 있지 않습니다.' }, 400);
      }

      const quota = await checkAndConsumeMonthlyQuota(env.DB, clientIp!, monthlyLimit);
      if (!quota.allowed) {
        return jsonResponse(
          {
            ok: false,
            error: `이번 달(${quota.month}) IP당 API 호출 한도(${quota.limit}회)를 초과했습니다.`,
            quota,
          },
          429,
          rateLimitHeaders(quota)
        );
      }

      try {
        const result = await testGeminiConnection(cfg, request.signal);
        return jsonResponse(result, 200, rateLimitHeaders(quota));
      } catch (err) {
        return errorResponse(err, quota);
      }
    }

    if (pathname === '/api/analyze') {
      if (!cfg.apiKey) {
        return jsonResponse(
          {
            ok: false,
            error: 'GEMINI_API_KEY가 설정되어 있지 않습니다. 우측 상단 API 설정을 확인해 주세요.',
          },
          400
        );
      }
      const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl : '';
      if (!imageUrl) {
        return jsonResponse({ ok: false, error: '분석할 이미지가 없습니다.' }, 400);
      }

      const quota = await checkAndConsumeMonthlyQuota(env.DB, clientIp!, monthlyLimit);
      if (!quota.allowed) {
        return jsonResponse(
          {
            ok: false,
            error: `이번 달(${quota.month}) IP당 API 호출 한도(${quota.limit}회)를 초과했습니다.`,
            quota,
          },
          429,
          rateLimitHeaders(quota)
        );
      }

      try {
        const plan = await analyzeSceneLayers(cfg, imageUrl, {
          mode: body.mode === 'manual' ? 'manual' : 'auto',
          targetCount: typeof body.targetCount === 'number' ? body.targetCount : undefined,
          language: body.language === 'en' ? 'en' : 'ko',
          signal: request.signal,
        });
        return jsonResponse(plan, 200, rateLimitHeaders(quota));
      } catch (err) {
        return errorResponse(err, quota);
      }
    }

    if (pathname === '/api/extract-layer') {
      if (!cfg.apiKey) {
        return jsonResponse({ ok: false, error: 'GEMINI_API_KEY가 설정되어 있지 않습니다.' }, 400);
      }
      const sourceImageUrl = typeof body.sourceImageUrl === 'string' ? body.sourceImageUrl : '';
      if (!sourceImageUrl) {
        return jsonResponse({ ok: false, error: '원본 이미지(sourceImageUrl)가 필요합니다.' }, 400);
      }

      const quota = await checkAndConsumeMonthlyQuota(env.DB, clientIp!, monthlyLimit);
      if (!quota.allowed) {
        return jsonResponse(
          {
            ok: false,
            error: `이번 달(${quota.month}) IP당 API 호출 한도(${quota.limit}회)를 초과했습니다.`,
            quota,
          },
          429,
          rateLimitHeaders(quota)
        );
      }

      const role = body.role === 'background' ? 'background' : 'object';
      const layerName = typeof body.layerName === 'string' ? body.layerName : 'Layer';
      const extractionPrompt =
        typeof body.extractionPrompt === 'string' ? body.extractionPrompt : '';
      const allObjectNames = Array.isArray(body.allObjectNames)
        ? body.allObjectNames.filter((v): v is string => typeof v === 'string')
        : [];
      const canvasW = Math.max(64, Math.min(4096, Math.round(Number(body.width) || 1280)));
      const canvasH = Math.max(64, Math.min(4096, Math.round(Number(body.height) || 720)));
      const resolvedRatio =
        typeof body.aspectRatio === 'string' && body.aspectRatio.trim()
          ? body.aspectRatio.trim()
          : inferClosestAspectRatio(canvasW, canvasH);
      const resolvedSize = body.imageSize === '2K' ? '2K' : '1K';

      try {
        const rawImage = await extractLayerWithNanoBanana(cfg, {
          sourceImageDataUrl: sourceImageUrl,
          role,
          layerName,
          extractionPrompt,
          allObjectNames,
          aspectRatio: resolvedRatio,
          imageSize: resolvedSize,
          signal: request.signal,
        });

        return jsonResponse(
          {
            rawImageUrl: `data:${rawImage.mimeType};base64,${rawImage.data}`,
            canvasWidth: canvasW,
            canvasHeight: canvasH,
          },
          200,
          rateLimitHeaders(quota)
        );
      } catch (err) {
        return errorResponse(err, quota);
      }
    }

    return jsonResponse({ ok: false, error: '존재하지 않는 API 경로입니다.' }, 404);
  },
};
