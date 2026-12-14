import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VISION_MODEL,
  decomposeCharacterPipeline,
  getGeminiErrorMeta,
  type DecomposeMode,
} from './nanoBanana.js';
import { DEFAULT_ASTRA_MODEL, detectLandmarksWithAstra } from './astra.js';
import {
  handleApiRequest,
  resolveAstraConfig,
  resolveGeminiConfig,
  resolveVisionProvider,
  type Env as WorkerEnv,
} from '../worker/index.js';

// Load .env.local first, then .env, then .env.test for local development convenience
const cwd = process.cwd();
for (const filename of ['.env.local', '.env', '.env.test']) {
  const fullPath = path.join(cwd, filename);
  if (fs.existsSync(fullPath)) {
    dotenv.config({ path: fullPath, override: false });
  }
}

const app = express();
const PORT = Number(process.env.PORT || 3005);

app.use(cors());
app.use(express.json({ limit: '50mb' }));

function getWorkerEnv(): WorkerEnv {
  return {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPEN_AI_API_KEY: process.env.OPEN_AI_API_KEY,
    GEMINI_IMAGE_MODEL: process.env.GEMINI_IMAGE_MODEL,
    GEMINI_VISION_MODEL: process.env.GEMINI_VISION_MODEL,
    OPENAI_ASTRA_MODEL: process.env.OPENAI_ASTRA_MODEL,
  };
}

function toWebRequest(req: express.Request): Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(', '));
  }
  const url = `http://127.0.0.1:${PORT}${req.originalUrl}`;
  if (req.method === 'GET' || req.method === 'HEAD') {
    return new Request(url, { method: req.method, headers });
  }
  return new Request(url, {
    method: req.method,
    headers,
    body: JSON.stringify(req.body ?? {}),
  });
}

// Keep legacy SSE /api/decompose endpoint for local dev convenience
app.post('/api/decompose', async (req, res) => {
  const webReq = toWebRequest(req);
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const env = getWorkerEnv();
  const cfg = resolveGeminiConfig(webReq, body, env);
  const astraCfg = resolveAstraConfig(webReq, body, env);
  const visionProvider = resolveVisionProvider(webReq, body);

  if (!cfg.apiKey) {
    res.status(401).json({
      error: 'Gemini API 키가 설정되지 않았습니다. 오른쪽 위 [API 키] 버튼에서 키를 입력해 주세요.',
      code: 'auth',
    });
    return;
  }

  const image = String(body.image || '');
  if (!image) {
    res.status(400).json({ error: '분해할 캐릭터 이미지가 필요합니다.' });
    return;
  }

  const mode: DecomposeMode = body.mode === 'precision-face' ? 'precision-face' : 'fast-layered';
  const imageSize = (body.imageSize === '2K' ? '2K' : '1K') as '1K' | '2K';
  const width = Number(body.width) || 864;
  const height = Number(body.height) || 1152;
  const aspectRatio = (body.aspectRatio || '3:4') as '3:4' | '1:1' | '2:3' | '4:5';

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });

  const sendEvent = (type: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    let preDetected;
    const preferAstra =
      visionProvider === 'astra' || (visionProvider === 'auto' && Boolean(astraCfg.apiKey));
    if (preferAstra && astraCfg.apiKey) {
      sendEvent('progress', {
        step: 1,
        totalSteps: mode === 'fast-layered' ? 10 : 30,
        stage: 'landmarks',
        message: 'GPT-6.3 Astra 비전으로 얼굴 랜드마크와 파츠 토폴로지를 정밀 분석 중...',
      });
      try {
        preDetected = await detectLandmarksWithAstra(astraCfg, image, abortController.signal);
      } catch {
        // fallback to Gemini inside pipeline
      }
    }

    const output = await decomposeCharacterPipeline(
      cfg,
      image,
      {
        mode,
        imageSize,
        aspectRatio,
        width,
        height,
        concurrency: 2,
        retainPartsInReturn: true,
        preDetected,
        signal: abortController.signal,
      },
      (progress) => sendEvent('progress', progress)
    );

    sendEvent('complete', {
      landmarks: output.landmarks,
      partsCount: output.parts.length,
      summary: `${output.parts.length}개 Live2D 파츠 분해 완료`,
    });
    res.end();
  } catch (err) {
    const meta = getGeminiErrorMeta(err);
    sendEvent('error', meta);
    res.end();
  }
});

// Delegate all stateless /api/* routes to the exact same Cloudflare Worker handler
app.all('/api/{*splat}', async (req, res) => {
  const response = await handleApiRequest(toWebRequest(req), getWorkerEnv());
  res.status(response.status);
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.send(await response.text());
});

app.listen(PORT, '127.0.0.1', () => {
  const hasGem = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasOai = Boolean((process.env.OPENAI_API_KEY || process.env.OPEN_AI_API_KEY)?.trim());
  console.log(`[Nano2D Studio API] Running on http://127.0.0.1:${PORT}`);
  console.log(
    `[Nano2D Studio API] Gemini(${process.env.GEMINI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL}): ${hasGem ? 'configured' : 'BYOK'} | Astra(${process.env.OPENAI_ASTRA_MODEL || DEFAULT_ASTRA_MODEL}): ${hasOai ? 'configured' : 'BYOK'} | Vision fallback: ${process.env.GEMINI_VISION_MODEL || DEFAULT_VISION_MODEL}`
  );
});
