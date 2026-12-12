export type LayerRole = 'background' | 'object';
export type LayerStatus = 'planned' | 'extracting' | 'ready' | 'error';
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay';
export type ImageResolution = '1K' | '2K';
export type SplitCountMode = 'auto' | 'manual';

export interface LayerBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayerItem {
  id: string;
  name: string;
  role: LayerRole;
  /** 0.0 = farthest background, 1.0 = closest foreground */
  depth: number;
  /** 0 = bottommost layer in stack, higher = on top */
  zIndex: number;
  description: string;
  extractionPrompt: string;
  status: LayerStatus;
  error?: string;
  /** Tight-cropped RGBA PNG data URL (or full-canvas opaque PNG for background) */
  imageUrl?: string;
  /** Exact pixel bounds on the canvas (width x height) */
  bounds: LayerBounds;
  coveragePct?: number;
  visible: boolean;
  opacity: number;
  blendMode: BlendMode;
  offsetX: number;
  offsetY: number;
  /** Used in Plan review before extraction */
  enabled: boolean;
}

export interface ProjectDocument {
  id: string;
  name: string;
  sourceImageUrl: string;
  width: number;
  height: number;
  aspectRatio: string;
  sceneSummary?: string;
  layers: LayerItem[];
  createdAt: number;
  updatedAt: number;
}

export interface ApiSettings {
  apiKey: string;
  imageModel: string;
  visionModel: string;
  imageSize: ImageResolution;
  concurrency: number;
}

export interface MonthlyQuotaInfo {
  month: string;
  used: number;
  limit: number;
  remaining: number;
}

export interface HealthResponse {
  ok: boolean;
  hasServerKey: boolean;
  imageModel: string;
  visionModel: string;
  quota?: MonthlyQuotaInfo;
}

export interface AnalyzeResponse {
  sceneSummary: string;
  recommendedCount: number;
  layers: Array<{
    id: string;
    name: string;
    role: LayerRole;
    depth: number;
    description: string;
    extractionPrompt: string;
  }>;
}

export interface ExtractLayerResponse {
  imageUrl: string;
  bounds: LayerBounds;
  canvasWidth: number;
  canvasHeight: number;
  coveragePct: number;
}
