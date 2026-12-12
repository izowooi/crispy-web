import type { ExtractLayerResponse, LayerBounds } from '../types/layer';

/**
 * Integral-image 2D box sum used to remove isolated alpha speckles
 * (identical algorithm to the original server sharp pipeline).
 */
export function boxSum2d(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number
): Int32Array {
  const pad = radius + 1;
  const pw = width + 2 * radius + 1;
  const csum = new Int32Array(pw * (height + 2 * radius + 1));

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const dst = (y + pad) * pw;
    const prev = dst - pw;
    for (let x = 0; x < width; x++) {
      rowSum += mask[y * width + x];
      csum[dst + x + pad] = csum[prev + x + pad] + rowSum;
    }
    for (let x = width; x < width + radius; x++) {
      csum[dst + x + pad] = csum[prev + x + pad] + rowSum;
    }
  }
  for (let y = height; y < height + radius; y++) {
    const dst = (y + pad) * pw;
    csum.copyWithin(dst, dst - pw, dst);
  }

  const win = 2 * radius + 1;
  const out = new Int32Array(width * height);
  for (let y = 0; y < height; y++) {
    const r1 = (y + win) * pw;
    const r0 = y * pw;
    for (let x = 0; x < width; x++) {
      out[y * width + x] = csum[r1 + x + win] - csum[r0 + x + win] - csum[r1 + x] + csum[r0 + x];
    }
  }
  return out;
}

export interface DespeckleResult {
  empty: boolean;
  bounds: LayerBounds;
  coveragePct: number;
}

/**
 * Mutates an RGBA pixel buffer in-place to remove stray alpha speckles
 * and computes tight non-transparent bounding box with a 2px safety margin.
 */
export function despeckleAndComputeBounds(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): DespeckleResult {
  const total = width * height;
  const mask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    mask[i] = rgba[i * 4 + 3] > 14 ? 1 : 0;
  }

  const radius = Math.max(3, Math.min(8, Math.round(Math.min(width, height) / 220)));
  const minNeighbors = Math.max(8, Math.round(radius * radius * 0.45));
  const neighbors = boxSum2d(mask, width, height, radius);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let visiblePixels = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const idx = i * 4;
      const a = rgba[idx + 3];
      if (a > 0 && neighbors[i] < minNeighbors) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
        continue;
      }
      if (a <= 8) {
        rgba[idx + 3] = 0;
        continue;
      }
      visiblePixels++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      empty: true,
      bounds: { x: 0, y: 0, w: 4, h: 4 },
      coveragePct: 0,
    };
  }

  const pad = 2;
  const left = Math.max(0, minX - pad);
  const top = Math.max(0, minY - pad);
  const right = Math.min(width, maxX + 1 + pad);
  const bottom = Math.min(height, maxY + 1 + pad);
  const cropW = Math.max(1, right - left);
  const cropH = Math.max(1, bottom - top);

  return {
    empty: false,
    bounds: { x: left, y: top, w: cropW, h: cropH },
    coveragePct: Number(((visiblePixels / total) * 100).toFixed(2)),
  };
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 디코딩하지 못했습니다.'));
    img.src = src;
  });
}

/**
 * Downscales oversized uploaded images in the browser before calling the Worker API
 * while preserving exact aspect ratio.
 */
export async function normalizeSourceImage(
  dataUrl: string,
  maxEdge = 2048
): Promise<{ dataUrl: string; mimeType: string; width: number; height: number }> {
  const img = await loadHtmlImage(dataUrl);
  const origW = img.naturalWidth || 1024;
  const origH = img.naturalHeight || 1024;

  let targetW = origW;
  let targetH = origH;
  const longest = Math.max(origW, origH);
  if (longest > maxEdge) {
    const scale = maxEdge / longest;
    targetW = Math.max(1, Math.round(origW * scale));
    targetH = Math.max(1, Math.round(origH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('브라우저 2D 캔버스를 초기화하지 못했습니다.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    mimeType: 'image/png',
    width: targetW,
    height: targetH,
  };
}

/**
 * Aligns a generated layer PNG from Gemini to the target canvas dimensions,
 * cleans isolated alpha speckles for foreground layers, and tightly crops
 * transparent layers to their alpha bounding box for 3D depth frames and PSD export.
 */
export async function processExtractedLayerClient(
  rawImageDataUrl: string,
  targetWidth: number,
  targetHeight: number,
  isBackground: boolean
): Promise<ExtractLayerResponse> {
  const img = await loadHtmlImage(rawImageDataUrl);
  const w = Math.max(64, Math.round(targetWidth));
  const h = Math.max(64, Math.round(targetHeight));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('브라우저 2D 캔버스를 초기화하지 못했습니다.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (isBackground) {
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    for (let i = 3; i < d.length; i += 4) {
      d[i] = 255;
    }
    ctx.putImageData(imgData, 0, 0);

    return {
      imageUrl: canvas.toDataURL('image/png'),
      bounds: { x: 0, y: 0, w, h },
      canvasWidth: w,
      canvasHeight: h,
      coveragePct: 100,
    };
  }

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const { empty, bounds, coveragePct } = despeckleAndComputeBounds(imgData.data, w, h);

  if (empty) {
    const emptyCanvas = document.createElement('canvas');
    emptyCanvas.width = 4;
    emptyCanvas.height = 4;
    return {
      imageUrl: emptyCanvas.toDataURL('image/png'),
      bounds,
      canvasWidth: w,
      canvasHeight: h,
      coveragePct: 0,
    };
  }

  ctx.putImageData(imgData, 0, 0);

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = bounds.w;
  cropCanvas.height = bounds.h;
  const cropCtx = cropCanvas.getContext('2d');
  if (!cropCtx) throw new Error('크롭 캔버스를 초기화하지 못했습니다.');

  cropCtx.drawImage(canvas, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, bounds.w, bounds.h);

  return {
    imageUrl: cropCanvas.toDataURL('image/png'),
    bounds,
    canvasWidth: w,
    canvasHeight: h,
    coveragePct,
  };
}
