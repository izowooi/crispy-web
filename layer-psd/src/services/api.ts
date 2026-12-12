import type {
  AnalyzeResponse,
  ApiSettings,
  ExtractLayerResponse,
  HealthResponse,
  LayerRole,
  SplitCountMode,
} from '../types/layer';
import { normalizeSourceImage, processExtractedLayerClient } from '../utils/imageProcessing';

function buildHeaders(settings: ApiSettings): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.apiKey.trim()) headers['x-gemini-api-key'] = settings.apiKey.trim();
  if (settings.imageModel.trim()) headers['x-image-model'] = settings.imageModel.trim();
  if (settings.visionModel.trim()) headers['x-vision-model'] = settings.visionModel.trim();
  return headers;
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status} 오류가 발생했습니다.`);
  }
  return data as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch('/api/health');
  return handleJson<HealthResponse>(res);
}

export async function testConnection(
  settings: ApiSettings
): Promise<{ ok: boolean; visionModel: string; imageModel: string }> {
  const res = await fetch('/api/test-connection', {
    method: 'POST',
    headers: buildHeaders(settings),
    body: JSON.stringify({}),
  });
  return handleJson(res);
}

export async function analyzeImageApi(
  settings: ApiSettings,
  params: {
    imageUrl: string;
    mode: SplitCountMode;
    targetCount?: number;
    language?: 'ko' | 'en';
    signal?: AbortSignal;
  }
): Promise<AnalyzeResponse> {
  const normalized = await normalizeSourceImage(params.imageUrl, 1280);
  const res = await fetch('/api/analyze', {
    method: 'POST',
    headers: buildHeaders(settings),
    body: JSON.stringify({
      imageUrl: normalized.dataUrl,
      mode: params.mode,
      targetCount: params.targetCount,
      language: params.language || 'ko',
    }),
    signal: params.signal,
  });
  return handleJson<AnalyzeResponse>(res);
}

interface RawExtractLayerResponse {
  rawImageUrl: string;
  canvasWidth: number;
  canvasHeight: number;
}

export async function extractLayerApi(
  settings: ApiSettings,
  params: {
    sourceImageUrl: string;
    role: LayerRole;
    layerName: string;
    extractionPrompt: string;
    allObjectNames: string[];
    width: number;
    height: number;
    aspectRatio: string;
    signal?: AbortSignal;
  }
): Promise<ExtractLayerResponse> {
  const normalized = await normalizeSourceImage(params.sourceImageUrl, 2048);
  const res = await fetch('/api/extract-layer', {
    method: 'POST',
    headers: buildHeaders(settings),
    body: JSON.stringify({
      sourceImageUrl: normalized.dataUrl,
      role: params.role,
      layerName: params.layerName,
      extractionPrompt: params.extractionPrompt,
      allObjectNames: params.allObjectNames,
      width: params.width,
      height: params.height,
      aspectRatio: params.aspectRatio,
      imageSize: settings.imageSize,
    }),
    signal: params.signal,
  });
  const raw = await handleJson<RawExtractLayerResponse>(res);
  return processExtractedLayerClient(
    raw.rawImageUrl,
    raw.canvasWidth || params.width,
    raw.canvasHeight || params.height,
    params.role === 'background'
  );
}

export function inferClosestAspectRatioClient(width: number, height: number): string {
  const ratios = [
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
  const target = width / Math.max(1, height);
  let best = ratios[1];
  let bestDiff = Infinity;
  for (const r of ratios) {
    const d = Math.abs(r.value - target);
    if (d < bestDiff) {
      bestDiff = d;
      best = r;
    }
  }
  return best.label;
}
