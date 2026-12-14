import type { BoneGroup, BoneNode, SkeletonKind } from '../src/types/skeleton.js';
import { invokeVisionJson, type GeminiConfig } from './nanoBanana.js';

const VALID_GROUPS = new Set<BoneGroup>([
  'root',
  'spine',
  'neck',
  'head',
  'jaw',
  'eye',
  'arm_l',
  'arm_r',
  'leg_l',
  'leg_r',
  'wing_l',
  'wing_r',
  'tail',
  'hair_l',
  'hair_r',
  'hair_front',
  'accessory',
]);

function clamp01(v: unknown, fallback = 0.5): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0.02, Math.min(0.98, n));
}

function clampRadius(v: unknown, fallback = 0.14): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0.05, Math.min(0.38, n));
}

export function getFallbackSkeleton(kind: SkeletonKind): BoneNode[] {
  if (kind === 'creature') {
    return [
      { id: 'root', name: 'body', labelKo: '몸통 중심', parentId: null, x: 0.51, y: 0.52, radius: 0.18, group: 'root' },
      { id: 'chest', name: 'chest', labelKo: '가슴', parentId: 'root', x: 0.59, y: 0.45, radius: 0.14, group: 'spine' },
      { id: 'neck_1', name: 'neck 1', labelKo: '목 아래', parentId: 'chest', x: 0.67, y: 0.34, radius: 0.12, group: 'neck' },
      { id: 'head', name: 'head', labelKo: '머리', parentId: 'neck_1', x: 0.74, y: 0.22, radius: 0.13, group: 'head' },
      { id: 'snout', name: 'snout', labelKo: '주둥이', parentId: 'head', x: 0.85, y: 0.19, radius: 0.11, group: 'head' },
      { id: 'jaw', name: 'jaw', labelKo: '아래턱', parentId: 'head', x: 0.82, y: 0.27, radius: 0.1, group: 'jaw' },
      { id: 'wing_base', name: 'wing base', labelKo: '날개 뿌리', parentId: 'root', x: 0.52, y: 0.41, radius: 0.15, group: 'wing_l' },
      { id: 'wing_mid', name: 'wing mid', labelKo: '날개 관절', parentId: 'wing_base', x: 0.37, y: 0.23, radius: 0.2, group: 'wing_l' },
      { id: 'wing_tip', name: 'wing tip', labelKo: '날개 끝', parentId: 'wing_mid', x: 0.19, y: 0.37, radius: 0.22, group: 'wing_l' },
      { id: 'tail_1', name: 'tail 1', labelKo: '꼬리 1', parentId: 'root', x: 0.36, y: 0.55, radius: 0.13, group: 'tail' },
      { id: 'tail_2', name: 'tail 2', labelKo: '꼬리 2', parentId: 'tail_1', x: 0.24, y: 0.58, radius: 0.12, group: 'tail' },
      { id: 'tail_3', name: 'tail 3', labelKo: '꼬리 3', parentId: 'tail_2', x: 0.13, y: 0.59, radius: 0.12, group: 'tail' },
      { id: 'leg_fl', name: 'front leg', labelKo: '앞다리', parentId: 'root', x: 0.58, y: 0.55, radius: 0.11, group: 'leg_l' },
      { id: 'foot_fl', name: 'front foot', labelKo: '앞발', parentId: 'leg_fl', x: 0.58, y: 0.75, radius: 0.1, group: 'leg_l' },
      { id: 'leg_bl', name: 'back leg', labelKo: '뒷다리', parentId: 'root', x: 0.4, y: 0.56, radius: 0.12, group: 'leg_r' },
      { id: 'foot_bl', name: 'back foot', labelKo: '뒷발', parentId: 'leg_bl', x: 0.39, y: 0.75, radius: 0.1, group: 'leg_r' },
    ];
  }

  if (kind === 'character-bust') {
    return [
      { id: 'root', name: 'torso', labelKo: '상체 중심', parentId: null, x: 0.5, y: 0.84, radius: 0.24, group: 'root' },
      { id: 'neck', name: 'neck', labelKo: '목', parentId: 'root', x: 0.5, y: 0.62, radius: 0.15, group: 'neck' },
      { id: 'head', name: 'head', labelKo: '머리', parentId: 'neck', x: 0.5, y: 0.4, radius: 0.22, group: 'head' },
      { id: 'head_top', name: 'crown', labelKo: '정수리', parentId: 'head', x: 0.5, y: 0.18, radius: 0.18, group: 'hair_front' },
      { id: 'hair_l', name: 'hair L', labelKo: '오른쪽 머리', parentId: 'head', x: 0.72, y: 0.48, radius: 0.18, group: 'hair_l' },
      { id: 'hair_r', name: 'hair R', labelKo: '왼쪽 머리', parentId: 'head', x: 0.28, y: 0.48, radius: 0.18, group: 'hair_r' },
      { id: 'shoulder_l', name: 'shoulder L', labelKo: '오른쪽 어깨', parentId: 'root', x: 0.64, y: 0.7, radius: 0.14, group: 'arm_l' },
      { id: 'arm_l', name: 'arm L', labelKo: '오른팔', parentId: 'shoulder_l', x: 0.72, y: 0.9, radius: 0.16, group: 'arm_l' },
      { id: 'shoulder_r', name: 'shoulder R', labelKo: '왼쪽 어깨', parentId: 'root', x: 0.36, y: 0.7, radius: 0.14, group: 'arm_r' },
      { id: 'arm_r', name: 'arm R', labelKo: '왼팔', parentId: 'shoulder_r', x: 0.28, y: 0.9, radius: 0.16, group: 'arm_r' },
    ];
  }

  // character-fullbody
  return [
    { id: 'root', name: 'hips', labelKo: '골반(중심)', parentId: null, x: 0.5, y: 0.56, radius: 0.16, group: 'root' },
    { id: 'chest', name: 'chest', labelKo: '가슴', parentId: 'root', x: 0.5, y: 0.42, radius: 0.15, group: 'spine' },
    { id: 'neck', name: 'neck', labelKo: '목', parentId: 'chest', x: 0.5, y: 0.34, radius: 0.11, group: 'neck' },
    { id: 'head', name: 'head', labelKo: '머리', parentId: 'neck', x: 0.5, y: 0.21, radius: 0.18, group: 'head' },
    { id: 'shoulder_r', name: 'shoulder R', labelKo: '왼쪽 어깨', parentId: 'chest', x: 0.39, y: 0.39, radius: 0.11, group: 'arm_r' },
    { id: 'elbow_r', name: 'elbow R', labelKo: '왼쪽 팔꿈치', parentId: 'shoulder_r', x: 0.31, y: 0.49, radius: 0.1, group: 'arm_r' },
    { id: 'hand_r', name: 'hand R', labelKo: '왼손', parentId: 'elbow_r', x: 0.25, y: 0.59, radius: 0.1, group: 'arm_r' },
    { id: 'shoulder_l', name: 'shoulder L', labelKo: '오른쪽 어깨', parentId: 'chest', x: 0.61, y: 0.39, radius: 0.11, group: 'arm_l' },
    { id: 'elbow_l', name: 'elbow L', labelKo: '오른쪽 팔꿈치', parentId: 'shoulder_l', x: 0.69, y: 0.49, radius: 0.1, group: 'arm_l' },
    { id: 'hand_l', name: 'hand L', labelKo: '오른손', parentId: 'elbow_l', x: 0.75, y: 0.59, radius: 0.1, group: 'arm_l' },
    { id: 'knee_r', name: 'knee R', labelKo: '왼쪽 무릎', parentId: 'root', x: 0.43, y: 0.73, radius: 0.11, group: 'leg_r' },
    { id: 'foot_r', name: 'foot R', labelKo: '왼발', parentId: 'knee_r', x: 0.42, y: 0.9, radius: 0.1, group: 'leg_r' },
    { id: 'knee_l', name: 'knee L', labelKo: '오른쪽 무릎', parentId: 'root', x: 0.57, y: 0.73, radius: 0.11, group: 'leg_l' },
    { id: 'foot_l', name: 'foot L', labelKo: '오른발', parentId: 'knee_l', x: 0.58, y: 0.9, radius: 0.1, group: 'leg_l' },
  ];
}

export function sanitizeBones(raw: unknown, fallbackKind: SkeletonKind): BoneNode[] {
  if (!Array.isArray(raw) || raw.length < 4) {
    return getFallbackSkeleton(fallbackKind);
  }

  const seen = new Set<string>();
  const cleaned: BoneNode[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || `bone_${i}`).trim().replace(/[^a-zA-Z0-9_-]/g, '_');
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const groupRaw = String(item.group || 'spine') as BoneGroup;
    const group: BoneGroup = VALID_GROUPS.has(groupRaw) ? groupRaw : 'spine';

    cleaned.push({
      id,
      name: String(item.name || id).slice(0, 24),
      labelKo: String(item.labelKo || item.name || id).slice(0, 24),
      parentId: item.parentId ? String(item.parentId).trim() : null,
      x: clamp01(item.x, 0.5),
      y: clamp01(item.y, 0.5),
      radius: clampRadius(item.radius, 0.14),
      group,
    });
  }

  if (cleaned.length < 4) {
    return getFallbackSkeleton(fallbackKind);
  }

  // Ensure exactly one root at index 0 (prefer explicit parentId === null before broken-parent orphans)
  const idSet = new Set(cleaned.map((b) => b.id));
  let rootIdx = cleaned.findIndex((b) => !b.parentId);
  if (rootIdx === -1) rootIdx = cleaned.findIndex((b) => !idSet.has(b.parentId!));
  if (rootIdx === -1) rootIdx = 0;
  const root = cleaned[rootIdx];
  root.parentId = null;
  if (rootIdx > 0) {
    cleaned.splice(rootIdx, 1);
    cleaned.unshift(root);
  }

  // Topological sort so parents always appear before children
  const ordered: BoneNode[] = [root];
  const added = new Set<string>([root.id]);
  let remaining = cleaned.slice(1);

  for (let pass = 0; pass < cleaned.length + 2 && remaining.length > 0; pass++) {
    const nextRemaining: BoneNode[] = [];
    for (const b of remaining) {
      if (b.parentId && added.has(b.parentId)) {
        ordered.push(b);
        added.add(b.id);
      } else {
        nextRemaining.push(b);
      }
    }
    if (nextRemaining.length === remaining.length) {
      // Attach any disconnected/cyclic bones directly to root
      for (const b of nextRemaining) {
        b.parentId = root.id;
        ordered.push(b);
        added.add(b.id);
      }
      break;
    }
    remaining = nextRemaining;
  }

  return ordered;
}

export async function detectSkeletonBones(
  cfg: GeminiConfig,
  imageDataUrl: string,
  hintKind?: SkeletonKind,
  signal?: AbortSignal
): Promise<{ kind: SkeletonKind; bones: BoneNode[]; summary: string }> {
  const prompt = `You are a professional 2D skeletal rigging artist (Spine 2D / Live2D).
Analyze this 2D character or creature illustration and place an accurate hierarchical 2D skeleton (12 to 20 joints) directly on the character's anatomical joints.

Coordinate system:
- x is normalized [0.0 = left edge, 1.0 = right edge]
- y is normalized [0.0 = top edge, 1.0 = bottom edge]
- Every joint (x, y) MUST lie accurately inside the visible body part of the character!

Rules:
1. Determine "kind":
   - "creature" if it is a dragon, animal, monster, quadruped, or winged creature
   - "character-fullbody" if it is a humanoid/chibi character showing legs/feet
   - "character-bust" if it is a humanoid portrait/upper-body only
   ${hintKind ? `(User hint: likely "${hintKind}", verify from the image.)` : ''}
2. Place a single root bone at the torso/pelvis center ("parentId": null).
3. Connect bones anatomically:
   - For creatures/dragons: root -> chest -> neck_1 -> neck_2 -> head -> snout & jaw; root -> wing_base -> wing_mid -> wing_tip (if wings exist); root -> tail_1 -> tail_2 -> tail_3 (if tail exists); legs -> feet.
   - For full-body characters: root (hips) -> chest -> neck -> head -> crown; chest -> shoulder_l/r -> elbow_l/r -> hand_l/r; root -> knee_l/r -> foot_l/r; plus long hair/tail/wings if clearly visible.
   - For bust characters: root (torso) -> neck -> head -> crown; head -> hair_l / hair_r; root -> shoulder_l/r -> arm_l/r.
4. Set "radius" (0.08 to 0.22) representing how wide the limb/body area is around that joint.
5. Set "group" to one of: root, spine, neck, head, jaw, eye, arm_l, arm_r, leg_l, leg_r, wing_l, wing_r, tail, hair_l, hair_r, hair_front, accessory.
6. Provide a short English "name" (e.g. "tail 3", "head", "wing tip") and Korean "labelKo" (e.g. "꼬리 3", "머리", "날개 끝").

Return ONLY valid JSON (no markdown fences) matching:
{
  "kind": "creature" | "character-fullbody" | "character-bust",
  "summary": "one short Korean sentence describing the rigged character",
  "bones": [
    { "id": "root", "name": "body", "labelKo": "몸통 중심", "parentId": null, "x": 0.5, "y": 0.55, "radius": 0.16, "group": "root" }
  ]
}`;

  try {
    const rawText = await invokeVisionJson(cfg, prompt, imageDataUrl, signal);
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      const kind = hintKind || 'character-fullbody';
      return {
        kind,
        bones: getFallbackSkeleton(kind),
        summary: '기본 스켈레톤 구조로 자동 리깅되었습니다.',
      };
    }
    const parsed = JSON.parse(jsonMatch[0]);
    const kind: SkeletonKind =
      parsed.kind === 'creature' || parsed.kind === 'character-fullbody' || parsed.kind === 'character-bust'
        ? parsed.kind
        : hintKind || 'character-fullbody';
    const bones = sanitizeBones(parsed.bones, kind);
    return {
      kind,
      bones,
      summary: typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : `${bones.length}개의 2D 본 관절이 자동으로 배치되었습니다.`,
    };
  } catch (err) {
    console.warn('[boneRigger] Vision skeleton detection failed, using fallback:', err);
    const kind = hintKind || 'character-fullbody';
    return {
      kind,
      bones: getFallbackSkeleton(kind),
      summary: '기본 스켈레톤으로 배치되었습니다 (본 위치 보정으로 미세 조정 가능).',
    };
  }
}
