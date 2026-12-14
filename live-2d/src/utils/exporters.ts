import JSZip from 'jszip';
import { writePsd, type Layer, type Psd } from 'ag-psd';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import type { BoneNode, StudioProject } from '../types/skeleton';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 48) || 'nano2d_character';
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`이미지를 불러올 수 없습니다: ${src.slice(0, 60)}`));
    img.src = src;
  });
}

function renderBoneGuideCanvas(width: number, height: number, bones: BoneNode[]): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const byId = new Map(bones.map((b) => [b.id, b]));

  ctx.lineWidth = Math.max(2, width * 0.004);
  ctx.lineCap = 'round';
  for (const b of bones) {
    if (!b.parentId) continue;
    const p = byId.get(b.parentId);
    if (!p) continue;
    ctx.beginPath();
    ctx.moveTo(p.x * width, p.y * height);
    ctx.lineTo(b.x * width, b.y * height);
    ctx.strokeStyle = '#a3e635';
    ctx.stroke();
  }
  const r = Math.max(5, width * 0.009);
  for (const b of bones) {
    ctx.beginPath();
    ctx.arc(b.x * width, b.y * height, r, 0, Math.PI * 2);
    ctx.fillStyle = '#d9f99d';
    ctx.fill();
    ctx.strokeStyle = '#14532d';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  return canvas;
}

/**
 * Exports standard layered .psd file ready for Photoshop or Live2D Cubism Editor.
 */
export async function exportProjectPsd(project: StudioProject): Promise<void> {
  if (project.mode === 'live2d') {
    const model = project.avatar;
    const W = model.width || 864;
    const H = model.height || 1152;
    const sorted = [...model.parts].sort((a, b) => a.zIndex - b.zIndex);
    const children: Layer[] = [];

    for (const part of sorted) {
      const img = await loadImage(part.imageUrl);
      const left = Math.round(part.bounds.x);
      const top = Math.round(part.bounds.y);
      const w = Math.max(1, Math.round(part.bounds.w || img.naturalWidth));
      const h = Math.max(1, Math.round(part.bounds.h || img.naturalHeight));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, w, h);

      children.push({
        name: `${part.id} | ${part.name}`,
        left,
        top,
        right: left + w,
        bottom: top + h,
        opacity: part.opacity,
        hidden: !part.visible,
        clipping: Boolean(part.clipBy),
        canvas,
      });
    }

    // Add bone guide as an optional hidden top reference layer
    if (project.bones.length > 0) {
      const guideCanvas = renderBoneGuideCanvas(W, H, project.bones);
      children.push({
        name: 'Bone_Rig_Guide (Reference)',
        left: 0,
        top: 0,
        right: W,
        bottom: H,
        opacity: 0.85,
        hidden: true,
        canvas: guideCanvas,
      });
    }

    const psd: Psd = { width: W, height: H, children };
    const buffer = writePsd(psd);
    triggerDownload(new Blob([buffer], { type: 'application/octet-stream' }), `${safeName(project.name)}_live2d.psd`);
    return;
  }

  // Skeleton mode PSD export: full character artwork + bone guide layer
  const skel = project.skeleton;
  const img = await loadImage(skel.sourceImageUrl);
  const W = skel.width || img.naturalWidth || 1024;
  const H = skel.height || img.naturalHeight || 1024;

  const artCanvas = document.createElement('canvas');
  artCanvas.width = W;
  artCanvas.height = H;
  artCanvas.getContext('2d')!.drawImage(img, 0, 0, W, H);

  const guideCanvas = renderBoneGuideCanvas(W, H, skel.bones);

  const psd: Psd = {
    width: W,
    height: H,
    children: [
      {
        name: 'Character_Artwork',
        left: 0,
        top: 0,
        right: W,
        bottom: H,
        opacity: 1,
        canvas: artCanvas,
      },
      {
        name: 'Bone_Rig_Guide',
        left: 0,
        top: 0,
        right: W,
        bottom: H,
        opacity: 0.9,
        hidden: false,
        canvas: guideCanvas,
      },
    ],
  };

  const buffer = writePsd(psd);
  triggerDownload(new Blob([buffer], { type: 'application/octet-stream' }), `${safeName(project.name)}_rig.psd`);
}

/**
 * Captures the live WebGL2 canvas over ~2.2 seconds into a Slack-ready Animated GIF!
 */
export async function exportCanvasAnimatedGif(opts: {
  sourceCanvas: HTMLCanvasElement;
  overlayCanvas?: HTMLCanvasElement | null;
  includeBones?: boolean;
  filename: string;
  durationMs?: number;
  fps?: number;
  maxDimension?: number;
  backgroundColor?: string;
  onProgress?: (pct: number) => void;
}): Promise<void> {
  const durationMs = opts.durationMs ?? 2200;
  const fps = opts.fps ?? 15;
  const totalFrames = Math.max(12, Math.round((durationMs / 1000) * fps));
  const frameDelayMs = Math.round(1000 / fps);
  const maxDim = opts.maxDimension ?? 480;

  const srcW = opts.sourceCanvas.width || 640;
  const srcH = opts.sourceCanvas.height || 640;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const outW = Math.max(64, Math.round((srcW * scale) / 2) * 2);
  const outH = Math.max(64, Math.round((srcH * scale) / 2) * 2);

  const off = document.createElement('canvas');
  off.width = outW;
  off.height = outH;
  const ctx = off.getContext('2d', { willReadFrequently: true })!;

  const gif = GIFEncoder();

  for (let i = 0; i < totalFrames; i++) {
    ctx.fillStyle = opts.backgroundColor || '#131614';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(opts.sourceCanvas, 0, 0, outW, outH);
    if (opts.includeBones && opts.overlayCanvas) {
      ctx.drawImage(opts.overlayCanvas, 0, 0, outW, outH);
    }

    const { data } = ctx.getImageData(0, 0, outW, outH);
    const palette = quantize(data, 256);
    const index = applyPalette(data, palette);
    gif.writeFrame(index, outW, outH, { palette, delay: frameDelayMs });

    opts.onProgress?.(Math.round(((i + 1) / totalFrames) * 100));
    await new Promise((r) => setTimeout(r, frameDelayMs));
  }

  gif.finish();
  const bytes = gif.bytes();
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'image/gif' });
  triggerDownload(blob, `${safeName(opts.filename)}.gif`);
}

export function exportCanvasPng(
  sourceCanvas: HTMLCanvasElement,
  filename: string,
  overlayCanvas?: HTMLCanvasElement | null,
  includeBones?: boolean
): void {
  const out = document.createElement('canvas');
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(sourceCanvas, 0, 0);
  if (includeBones && overlayCanvas) {
    ctx.drawImage(overlayCanvas, 0, 0);
  }
  out.toBlob((blob) => {
    if (blob) triggerDownload(blob, `${safeName(filename)}.png`);
  }, 'image/png');
}

export async function exportProjectZip(project: StudioProject): Promise<void> {
  const zip = new JSZip();

  if (project.mode === 'live2d') {
    const partsFolder = zip.folder('parts')!;
    const sorted = [...project.avatar.parts].sort((a, b) => a.zIndex - b.zIndex);
    const manifestParts = [];
    for (const part of sorted) {
      const filename = `${String(part.zIndex).padStart(2, '0')}_${part.id}.png`;
      const res = await fetch(part.imageUrl);
      partsFolder.file(filename, await res.blob());
      manifestParts.push({ ...part, imageUrl: `parts/${filename}` });
    }
    try {
      const srcRes = await fetch(project.avatar.sourceImageUrl);
      zip.file('source.png', await srcRes.blob());
    } catch {
      // optional
    }
    zip.file(
      'rig.model.json',
      JSON.stringify(
        {
          schema: 'nano2d/v1',
          mode: 'live2d',
          id: project.id,
          name: project.name,
          avatar: { ...project.avatar, parts: manifestParts, sourceImageUrl: 'source.png' },
          bones: project.bones,
        },
        null,
        2
      )
    );
  } else {
    const srcRes = await fetch(project.skeleton.sourceImageUrl);
    zip.file('source.png', await srcRes.blob());
    zip.file(
      'rig.model.json',
      JSON.stringify(
        {
          schema: 'nano2d/v1',
          mode: 'skeleton',
          id: project.id,
          name: project.name,
          skeleton: { ...project.skeleton, sourceImageUrl: 'source.png' },
        },
        null,
        2
      )
    );
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, `${safeName(project.name)}_nano2d.zip`);
}
