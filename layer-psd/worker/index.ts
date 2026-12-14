import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookie,
  buildSessionCookie,
  checkAndConsumeMonthlyQuota,
  createSessionToken,
  extractCookie,
  getMonthlyUsage,
  isLoginThrottled,
  rateLimitHeaders,
  recordLoginFailure,
  resolveMonthlyLimit,
  verifyPassword,
  verifySessionToken,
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
  ACCESS_PASSWORD?: string;
  MONTHLY_IP_LIMIT?: string;
  GEMINI_IMAGE_MODEL?: string;
  GEMINI_VISION_MODEL?: string;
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

function passwordGateHtmlResponse(): Response {
  const html = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>LayerD Studio — 접근 인증</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 20px;
      background: #0b0c0a;
      color: #f0efe9;
      font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    main {
      width: 100%;
      max-width: 380px;
      padding: 28px 24px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 18px;
      background: #121410;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 18px;
    }
    .logo {
      width: 32px;
      height: 32px;
      border-radius: 9px;
      background: #d4ff3b;
      color: #0b0c0a;
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: 16px;
    }
    .brand-name {
      font-size: 17px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 18px;
      font-weight: 600;
    }
    p {
      margin: 0 0 20px;
      font-size: 13px;
      color: #9c9e95;
      line-height: 1.5;
    }
    form { display: flex; flex-direction: column; gap: 12px; }
    input[type="password"] {
      width: 100%;
      padding: 12px 14px;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: #0b0c0a;
      color: #f0efe9;
      font-size: 15px;
      outline: none;
      transition: border-color 0.15s;
    }
    input[type="password"]:focus { border-color: #d4ff3b; }
    button {
      width: 100%;
      padding: 12px 14px;
      border: 0;
      border-radius: 12px;
      background: #d4ff3b;
      color: #0b0c0a;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s, opacity 0.15s;
    }
    button:hover { background: #e1ff70; }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    .err {
      min-height: 18px;
      font-size: 12px;
      color: #fca5a5;
    }
  </style>
</head>
<body>
  <main>
    <div class="brand">
      <div class="logo">L</div>
      <span class="brand-name">LayerD Studio</span>
    </div>
    <h1>접근 암호 입력</h1>
    <p>허가된 사용자만 입장할 수 있습니다. 암호를 입력해 주세요.</p>
    <form id="gate-form" autocomplete="on">
      <input
        id="pw"
        name="password"
        type="password"
        placeholder="암호"
        autocomplete="current-password"
        autofocus
        required
      />
      <button id="submit-btn" type="submit">입장하기</button>
      <div id="err" class="err" role="alert" aria-live="polite"></div>
    </form>
  </main>
  <script>
    const form = document.getElementById('gate-form');
    const pw = document.getElementById('pw');
    const btn = document.getElementById('submit-btn');
    const err = document.getElementById('err');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      btn.disabled = true;
      btn.textContent = '확인 중...';
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: pw.value }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          err.textContent = data.error || '암호가 올바르지 않습니다.';
          pw.focus();
          pw.select();
          return;
        }
        window.location.reload();
      } catch {
        err.textContent = '네트워크 오류가 발생했습니다. 다시 시도해 주세요.';
      } finally {
        btn.disabled = false;
        btn.textContent = '입장하기';
      }
    });
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const forwarded = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  return forwarded || '127.0.0.1';
}

function isHtmlNavigation(request: Request, pathname: string): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const accept = request.headers.get('Accept') || '';
  if (accept.includes('text/html')) return true;
  return pathname === '/' || !pathname.includes('.');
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
    const isHttps = url.protocol === 'https:';
    const clientIp = getClientIp(request);

    // 1. Fail-closed if ACCESS_PASSWORD is not configured
    const accessPassword = (env.ACCESS_PASSWORD || '').trim();
    if (!accessPassword) {
      return jsonResponse({ ok: false, error: '접근 암호가 설정되어 있지 않습니다.' }, 503);
    }

    // 2. Public authentication routes
    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      return jsonResponse({ ok: true }, 200, {
        'Set-Cookie': buildClearSessionCookie(isHttps),
      });
    }

    if (pathname === '/api/auth/login' && request.method === 'POST') {
      if (await isLoginThrottled(env.DB, clientIp)) {
        return jsonResponse(
          { ok: false, error: '로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요.' },
          429
        );
      }

      const body = await parseJsonBody(request);
      const candidate = typeof body.password === 'string' ? body.password : '';
      const matched = await verifyPassword(candidate, accessPassword);

      if (!matched) {
        await recordLoginFailure(env.DB, clientIp);
        return jsonResponse({ ok: false, error: '암호가 올바르지 않습니다.' }, 401);
      }

      const token = await createSessionToken(accessPassword);
      return jsonResponse({ ok: true }, 200, {
        'Set-Cookie': buildSessionCookie(token, isHttps),
      });
    }

    // 3. Require valid signed session cookie on EVERY other route (HTML, assets, and API)
    const token = extractCookie(request.headers.get('Cookie'), SESSION_COOKIE_NAME);
    const authenticated = await verifySessionToken(token, accessPassword);
    if (!authenticated) {
      if (isApi) {
        return jsonResponse({ ok: false, error: '로그인이 필요합니다.' }, 401);
      }
      if (isHtmlNavigation(request, pathname)) {
        return passwordGateHtmlResponse();
      }
      return new Response('Unauthorized', {
        status: 401,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    // 4. Authenticated non-API requests -> serve static assets via ASSETS binding
    if (!isApi) {
      return env.ASSETS.fetch(request);
    }

    const monthlyLimit = resolveMonthlyLimit(env.MONTHLY_IP_LIMIT);

    // 5. Health endpoint (read-only; does not consume monthly Gemini quota)
    if (pathname === '/api/health' && request.method === 'GET') {
      const quota = await getMonthlyUsage(env.DB, clientIp, monthlyLimit);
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

    // 6. Gemini API routes (rate-limited per IP per KST month via D1)
    if (pathname === '/api/test-connection') {
      if (!cfg.apiKey) {
        return jsonResponse({ ok: false, error: 'GEMINI_API_KEY가 설정되어 있지 않습니다.' }, 400);
      }

      const quota = await checkAndConsumeMonthlyQuota(env.DB, clientIp, monthlyLimit);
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

      const quota = await checkAndConsumeMonthlyQuota(env.DB, clientIp, monthlyLimit);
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

      const quota = await checkAndConsumeMonthlyQuota(env.DB, clientIp, monthlyLimit);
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
