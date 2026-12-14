import type { ChoreographyClip, ChoreographyKeyframe, RigParams } from '../types/rig';

const PARAM_BOUNDS: Record<keyof RigParams, [number, number]> = {
  angleX: [-30, 30],
  angleY: [-30, 30],
  angleZ: [-30, 30],
  bodyAngleX: [-15, 15],
  bodyAngleY: [-10, 10],
  bodyAngleZ: [-12, 12],
  bodyPosY: [-1, 1],
  armL: [-1, 1],
  armR: [-1, 1],
  breath: [0, 1],
  eyeLOpen: [0, 1.25],
  eyeROpen: [0, 1.25],
  eyeLSmile: [0, 1],
  eyeRSmile: [0, 1],
  eyeBallX: [-1, 1],
  eyeBallY: [-1, 1],
  eyeSparkle: [0, 1],
  browLY: [-1, 1],
  browRY: [-1, 1],
  browLAngle: [-1, 1],
  browRAngle: [-1, 1],
  browLForm: [-1, 1],
  browRForm: [-1, 1],
  mouthOpenY: [0, 1],
  mouthForm: [-1, 1],
  mouthFunnel: [0, 1],
  mouthPucker: [0, 1],
  mouthX: [-1, 1],
  cheekPuff: [0, 1],
  cheekBlush: [0, 1],
  physicsStrength: [0, 2],
  hairStiffness: [0.4, 1.8],
  airDamping: [0.4, 1.5],
  eyeJellyStrength: [0, 2],
  wind: [0, 2],
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

export function sanitizeRigParamPatch(raw: unknown): Partial<RigParams> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: Partial<RigParams> = {};
  for (const key of Object.keys(PARAM_BOUNDS) as (keyof RigParams)[]) {
    const val = obj[key];
    if (val === undefined || val === null) continue;
    const num = Number(val);
    if (!Number.isFinite(num)) continue;
    const [min, max] = PARAM_BOUNDS[key];
    out[key] = clamp(num, min, max);
  }
  return out;
}

export function sanitizeChoreographyClip(
  raw: unknown,
  fallbackId = `astra_clip_${Date.now()}`
): ChoreographyClip | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawFrames = Array.isArray(obj.keyframes) ? obj.keyframes : [];
  if (rawFrames.length < 2) return null;

  const frames: ChoreographyKeyframe[] = [];
  for (let i = 0; i < rawFrames.length; i++) {
    const f = rawFrames[i] as Record<string, unknown>;
    if (!f || typeof f !== 'object') continue;
    const tNum = Number(f.t);
    const t = Number.isFinite(tNum) ? clamp(tNum, 0, 1) : i / Math.max(1, rawFrames.length - 1);
    const params = sanitizeRigParamPatch(f.params ?? f);
    const bounceNum = f.bounce !== undefined ? Number(f.bounce) : undefined;
    frames.push({
      t,
      params,
      bounce: bounceNum !== undefined && Number.isFinite(bounceNum) ? clamp(bounceNum, 0, 1.5) : undefined,
    });
  }

  if (frames.length < 2) return null;
  frames.sort((a, b) => a.t - b.t);
  if (frames[0].t > 0) {
    frames.unshift({ t: 0, params: { ...frames[0].params } });
  }
  if (frames[frames.length - 1].t < 1) {
    frames.push({ t: 1, params: { ...frames[frames.length - 1].params } });
  }

  const durationNum = Number(obj.durationMs);
  const durationMs = Number.isFinite(durationNum) ? Math.round(clamp(durationNum, 1000, 8000)) : 2800;

  return {
    id: String(obj.id || fallbackId)
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 48) || fallbackId,
    title: String(obj.title || 'Astra 커스텀 모션').trim().slice(0, 32),
    descriptionKo: String(obj.descriptionKo || 'GPT-6.3 Astra가 생성한 Live2D 키프레임 모션').trim().slice(0, 120),
    durationMs,
    loop: Boolean(obj.loop),
    authoredBy: obj.authoredBy === 'preset' ? 'preset' : 'gpt-6.3-astra',
    keyframes: frames,
  };
}

/**
 * Evaluates a GPT-6.3 Astra keyframe choreography clip at normalized progress t in [0..1].
 */
export function evaluateChoreography(
  clip: ChoreographyClip,
  tRaw: number,
  baseParams: RigParams
): Partial<RigParams> {
  const frames = clip.keyframes;
  if (!frames || frames.length === 0) return {};
  const t = clamp(tRaw, 0, 1);

  if (frames.length === 1) return { ...frames[0].params };

  let leftIdx = 0;
  for (let i = 0; i < frames.length - 1; i++) {
    if (t >= frames[i].t && t <= frames[i + 1].t) {
      leftIdx = i;
      break;
    }
    if (t > frames[i + 1].t) {
      leftIdx = i + 1;
    }
  }

  const a = frames[leftIdx];
  const b = frames[Math.min(frames.length - 1, leftIdx + 1)];
  const span = Math.max(0.0001, b.t - a.t);
  const alpha = a === b ? 1 : smoothstep((t - a.t) / span);

  const keys = new Set<keyof RigParams>([
    ...(Object.keys(a.params) as (keyof RigParams)[]),
    ...(Object.keys(b.params) as (keyof RigParams)[]),
  ]);

  const result: Partial<RigParams> = {};
  for (const key of keys) {
    const va = a.params[key] ?? baseParams[key];
    const vb = b.params[key] ?? baseParams[key];
    result[key] = va + (vb - va) * alpha;
  }

  return result;
}

export const DEFAULT_ASTRA_CHOREOGRAPHIES: ChoreographyClip[] = [
  {
    id: 'astra-starlight-greeting',
    title: '✨ 별빛 인사',
    descriptionKo: '고개를 살짝 갸웃하며 환하게 웃고 양팔로 반갑게 인사합니다',
    durationMs: 2800,
    loop: false,
    authoredBy: 'gpt-6.3-astra',
    keyframes: [
      { t: 0, params: { angleX: 0, angleY: 0, angleZ: 0, eyeLOpen: 1, eyeROpen: 1, mouthOpenY: 0, mouthForm: 0.25, armL: 0, armR: 0 } },
      { t: 0.24, params: { angleX: 12, angleY: 6, angleZ: 10, bodyAngleZ: 4, eyeLOpen: 1.12, eyeROpen: 1.12, eyeSparkle: 0.95, browLY: 0.4, browRY: 0.4, mouthOpenY: 0.52, mouthForm: 0.9, cheekBlush: 0.45, armL: 0.65, armR: 0.28 }, bounce: 0.85 },
      { t: 0.55, params: { angleX: -10, angleY: 4, angleZ: -11, bodyAngleZ: -4, eyeLOpen: 0, eyeROpen: 0, eyeLSmile: 1, eyeRSmile: 1, eyeSparkle: 1, mouthOpenY: 0.62, mouthForm: 0.95, cheekBlush: 0.62, armL: 0.22, armR: 0.62, wind: 0.65 } },
      { t: 0.82, params: { angleX: 4, angleY: 2, angleZ: 5, eyeLOpen: 1.05, eyeROpen: 0, eyeRSmile: 1, mouthOpenY: 0.3, mouthForm: 0.85, cheekBlush: 0.42, armL: 0.3, armR: 0.2 } },
      { t: 1, params: { angleX: 0, angleY: 0, angleZ: 0, bodyAngleZ: 0, eyeLOpen: 1, eyeROpen: 1, eyeLSmile: 0, eyeRSmile: 0, mouthOpenY: 0, mouthForm: 0.3, cheekBlush: 0.14, armL: 0, armR: 0, wind: 0.28 } },
    ],
  },
  {
    id: 'astra-shy-surprise',
    title: '💫 깜짝 → 수줍',
    descriptionKo: '깜짝 놀라 눈을 크게 떴다가 볼을 붉히며 시선을 피합니다',
    durationMs: 3200,
    loop: false,
    authoredBy: 'gpt-6.3-astra',
    keyframes: [
      { t: 0, params: { angleX: 0, angleY: 0, angleZ: 0, eyeLOpen: 1, eyeROpen: 1, mouthOpenY: 0, cheekBlush: 0.1 } },
      { t: 0.22, params: { angleX: 0, angleY: 11, angleZ: -4, bodyPosY: 0.35, eyeLOpen: 1.24, eyeROpen: 1.24, eyeSparkle: 1, browLY: 0.85, browRY: 0.85, mouthOpenY: 0.78, mouthFunnel: 0.9, armL: 0.45, armR: 0.45 }, bounce: 1.05 },
      { t: 0.56, params: { angleX: -14, angleY: -9, angleZ: -10, bodyAngleX: -5, eyeLOpen: 0.82, eyeROpen: 0.82, eyeBallX: 0.62, eyeBallY: 0.18, browLY: 0.35, browRY: 0.35, browLAngle: 0.55, browRAngle: 0.55, mouthOpenY: 0.08, mouthForm: -0.25, mouthPucker: 0.55, cheekPuff: 0.65, cheekBlush: 0.92, armL: -0.25, armR: -0.25 } },
      { t: 0.82, params: { angleX: -8, angleY: -4, angleZ: -6, eyeLOpen: 0.9, eyeROpen: 0.9, eyeBallX: 0.25, mouthOpenY: 0.22, mouthForm: 0.7, cheekPuff: 0.15, cheekBlush: 0.65, armL: -0.1, armR: -0.1 } },
      { t: 1, params: { angleX: 0, angleY: 0, angleZ: 0, bodyAngleX: 0, bodyPosY: 0, eyeLOpen: 1, eyeROpen: 1, eyeBallX: 0, eyeBallY: 0, mouthOpenY: 0, mouthForm: 0.28, cheekPuff: 0, cheekBlush: 0.12, armL: 0, armR: 0 } },
    ],
  },
  {
    id: 'astra-nebula-breeze',
    title: '🌌 은하수 바람',
    descriptionKo: '부드러운 바람에 머리카락이 휘날리며 아련하게 눈을 감았다 뜹니다',
    durationMs: 3600,
    loop: false,
    authoredBy: 'gpt-6.3-astra',
    keyframes: [
      { t: 0, params: { angleX: 0, angleY: 0, angleZ: 0, wind: 0.3, eyeLOpen: 1, eyeROpen: 1 } },
      { t: 0.28, params: { angleX: 16, angleY: 8, angleZ: -8, bodyAngleX: 6, bodyAngleZ: -4, wind: 1.85, eyeLOpen: 0.12, eyeROpen: 0.12, eyeLSmile: 0.35, eyeRSmile: 0.35, mouthOpenY: 0.15, mouthForm: 0.55, armL: 0.35, armR: -0.12, cheekBlush: 0.35 } },
      { t: 0.64, params: { angleX: -12, angleY: 6, angleZ: 9, bodyAngleX: -4, bodyAngleZ: 4, wind: 1.55, eyeLOpen: 1.05, eyeROpen: 1.05, eyeBallX: 0.35, eyeSparkle: 0.95, mouthOpenY: 0.35, mouthForm: 0.78, armL: -0.05, armR: 0.38, cheekBlush: 0.38 } },
      { t: 1, params: { angleX: 0, angleY: 0, angleZ: 0, bodyAngleX: 0, bodyAngleZ: 0, wind: 0.28, eyeLOpen: 1, eyeROpen: 1, eyeLSmile: 0, eyeRSmile: 0, eyeBallX: 0, mouthOpenY: 0, mouthForm: 0.25, armL: 0, armR: 0, cheekBlush: 0.1 } },
    ],
  },
];
