import type { ProjectDocument } from '../types/layer';

async function urlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`리소스를 불러오지 못했습니다: ${url}`);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('이미지 변환 실패'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Loads the real photorealistic Solenne demo scene pre-extracted via Nano Banana 3
 * from `public/demo/manifest.json` + transparent RGBA layer PNGs.
 */
export async function loadDemoProject(): Promise<ProjectDocument> {
  const res = await fetch('/demo/manifest.json');
  if (!res.ok) {
    throw new Error('데모 씬 매니페스트를 불러오지 못했습니다.');
  }
  const manifest = (await res.json()) as Omit<ProjectDocument, 'createdAt' | 'updatedAt'>;
  const sourceDataUrl = await urlToDataUrl(manifest.sourceImageUrl);
  const now = Date.now();
  return {
    ...manifest,
    id: `demo-${now}`,
    sourceImageUrl: sourceDataUrl,
    createdAt: now,
    updatedAt: now,
  };
}
