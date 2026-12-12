import JSZip from 'jszip';
import { readPsd, writePsd, type BlendMode as PsdBlendMode, type Layer, type Psd } from 'ag-psd';
import type { BlendMode, LayerItem, ProjectDocument } from '../types/layer';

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

function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 48) || 'layerd_project';
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 불러오지 못했습니다.'));
    img.src = src;
  });
}

function toPsdBlendMode(mode: BlendMode): PsdBlendMode {
  switch (mode) {
    case 'multiply':
      return 'multiply';
    case 'screen':
      return 'screen';
    case 'overlay':
      return 'overlay';
    default:
      return 'normal';
  }
}

function fromPsdBlendMode(mode?: PsdBlendMode): BlendMode {
  if (mode === 'multiply' || mode === 'screen' || mode === 'overlay') return mode;
  return 'normal';
}

/**
 * Exports all ready layers into a Photoshop-compatible multi-layer `.psd` file
 * with exact pixel coordinates, opacity, visibility, blend mode, and composite thumbnail.
 */
export async function exportProjectToPsd(project: ProjectDocument): Promise<{ layerCount: number; byteLength: number }> {
  const W = Math.max(64, Math.round(project.width));
  const H = Math.max(64, Math.round(project.height));

  // Bottom-to-top order for Photoshop
  const readyLayers = [...project.layers]
    .filter((l) => l.status === 'ready' && Boolean(l.imageUrl))
    .sort((a, b) => a.zIndex - b.zIndex);

  if (readyLayers.length === 0) {
    throw new Error('내보낼 수 있는 추출 완료 레이어가 없습니다.');
  }

  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = W;
  compositeCanvas.height = H;
  const compCtx = compositeCanvas.getContext('2d')!;

  const children: Layer[] = [];

  for (let i = 0; i < readyLayers.length; i++) {
    const layer = readyLayers[i];
    const img = await loadImage(layer.imageUrl!);
    const left = Math.round(layer.bounds.x + layer.offsetX);
    const top = Math.round(layer.bounds.y + layer.offsetY);
    const w = Math.max(1, Math.round(layer.bounds.w || img.naturalWidth));
    const h = Math.max(1, Math.round(layer.bounds.h || img.naturalHeight));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);

    if (layer.visible) {
      compCtx.save();
      compCtx.globalAlpha = layer.opacity;
      compCtx.globalCompositeOperation =
        layer.blendMode === 'normal' ? 'source-over' : layer.blendMode;
      compCtx.drawImage(canvas, left, top, w, h);
      compCtx.restore();
    }

    const prefix = String(i + 1).padStart(2, '0');
    children.push({
      name: `${prefix} ${layer.name}`,
      left,
      top,
      right: left + w,
      bottom: top + h,
      opacity: layer.opacity,
      hidden: !layer.visible,
      blendMode: toPsdBlendMode(layer.blendMode),
      canvas,
    });
  }

  const psd: Psd = {
    width: W,
    height: H,
    channels: 4,
    bitsPerChannel: 8,
    canvas: compositeCanvas,
    children,
  };

  const buffer = writePsd(psd);
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  triggerDownload(blob, `${safeFileName(project.name)}_layered.psd`);
  return { layerCount: children.length, byteLength: buffer.byteLength };
}

/**
 * Exports all ready layers as individual transparent PNGs + original image + manifest.json in a ZIP archive.
 */
export async function exportProjectToZip(project: ProjectDocument): Promise<void> {
  const zip = new JSZip();
  const layersDir = zip.folder('layers')!;

  const readyLayers = [...project.layers]
    .filter((l) => l.status === 'ready' && Boolean(l.imageUrl))
    .sort((a, b) => a.zIndex - b.zIndex);

  if (readyLayers.length === 0) {
    throw new Error('내보낼 수 있는 추출 완료 레이어가 없습니다.');
  }

  const manifestLayers = [];
  for (let i = 0; i < readyLayers.length; i++) {
    const layer = readyLayers[i];
    const filename = `${String(i + 1).padStart(2, '0')}_${safeFileName(layer.name)}.png`;
    const res = await fetch(layer.imageUrl!);
    const blob = await res.blob();
    layersDir.file(filename, blob);
    manifestLayers.push({
      id: layer.id,
      name: layer.name,
      role: layer.role,
      depth: layer.depth,
      zIndex: layer.zIndex,
      bounds: layer.bounds,
      offsetX: layer.offsetX,
      offsetY: layer.offsetY,
      opacity: layer.opacity,
      visible: layer.visible,
      blendMode: layer.blendMode,
      file: `layers/${filename}`,
    });
  }

  if (project.sourceImageUrl) {
    try {
      const srcRes = await fetch(project.sourceImageUrl);
      zip.file('original.png', await srcRes.blob());
    } catch {
      // optional
    }
  }

  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        schema: 'layerd-psd/v1',
        name: project.name,
        width: project.width,
        height: project.height,
        sceneSummary: project.sceneSummary || '',
        createdAt: new Date(project.createdAt).toISOString(),
        layers: manifestLayers,
      },
      null,
      2
    )
  );

  const outBlob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(outBlob, `${safeFileName(project.name)}_layers.zip`);
}

export async function exportSingleLayerPng(layer: LayerItem): Promise<void> {
  if (!layer.imageUrl) throw new Error('레이어 이미지가 없습니다.');
  const res = await fetch(layer.imageUrl);
  const blob = await res.blob();
  triggerDownload(blob, `${safeFileName(layer.name)}.png`);
}

/**
 * Imports any standard layered `.psd` file into a ProjectDocument so it can be
 * viewed and inspected in the 3D Depth Stage.
 */
export async function importPsdFile(file: File): Promise<ProjectDocument> {
  const ab = await file.arrayBuffer();
  const psd = readPsd(ab);
  const W = psd.width || 1280;
  const H = psd.height || 720;

  const flatLayers: Layer[] = [];
  const walk = (nodes?: Layer[]) => {
    if (!nodes) return;
    for (const node of nodes) {
      if (node.children && node.children.length > 0) {
        walk(node.children);
      } else if (node.canvas) {
        flatLayers.push(node);
      }
    }
  };
  walk(psd.children);

  if (flatLayers.length === 0) {
    throw new Error('PSD 파일에서 이미지 레이어를 찾지 못했습니다.');
  }

  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = W;
  compositeCanvas.height = H;
  const compCtx = compositeCanvas.getContext('2d')!;

  const layers: LayerItem[] = flatLayers.map((node, idx) => {
    const left = node.left ?? 0;
    const top = node.top ?? 0;
    const w = node.canvas!.width;
    const h = node.canvas!.height;
    const visible = !node.hidden;
    const opacity = typeof node.opacity === 'number' ? node.opacity : 1;

    if (visible) {
      compCtx.save();
      compCtx.globalAlpha = opacity;
      compCtx.drawImage(node.canvas!, left, top);
      compCtx.restore();
    }

    const depth =
      flatLayers.length <= 1
        ? 0
        : Number((idx / (flatLayers.length - 1)).toFixed(2));

    return {
      id: `psd_layer_${idx + 1}`,
      name: (node.name || `Layer ${idx + 1}`).trim(),
      role: idx === 0 ? 'background' : 'object',
      depth,
      zIndex: idx,
      description: 'Imported from PSD',
      extractionPrompt: (node.name || `Layer ${idx + 1}`).trim(),
      status: 'ready',
      imageUrl: node.canvas!.toDataURL('image/png'),
      bounds: { x: left, y: top, w, h },
      visible,
      opacity,
      blendMode: fromPsdBlendMode(node.blendMode),
      offsetX: 0,
      offsetY: 0,
      enabled: true,
    };
  });

  const now = Date.now();
  return {
    id: `psd-${now}`,
    name: file.name.replace(/\.psd$/i, ''),
    sourceImageUrl: compositeCanvas.toDataURL('image/png'),
    width: W,
    height: H,
    aspectRatio: `${W}:${H}`,
    sceneSummary: `PSD 파일에서 ${layers.length}개 레이어를 불러왔습니다.`,
    layers,
    createdAt: now,
    updatedAt: now,
  };
}
