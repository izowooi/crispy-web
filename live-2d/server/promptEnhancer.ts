import type { ArtStylePreset, GenerationRigType } from '../src/types/skeleton.js';

export interface EnhancedPromptResult {
  engineeredPrompt: string;
  aspectRatio: '3:4' | '1:1' | '2:3' | '4:3' | '16:9';
  summaryKo: string;
}

const STYLE_PROMPTS: Record<ArtStylePreset, { prompt: string; labelKo: string }> = {
  'anime-live2d': {
    labelKo: '애니메 Live2D',
    prompt:
      'Ultra-refined commercial Japanese Live2D VTuber anime illustration, crisp clean ink lineart, luminous cel-shading with soft painterly gradients, glossy layered hair strands, expressive gem-like eyes with detailed specular highlights, soft rosy blush, vibrant polished finish.',
  },
  'casual-chibi': {
    labelKo: '캐주얼 게임 / SD 치비',
    prompt:
      'Adorable 2.5-head-tall casual mobile game chibi / SD character illustration, bold clean dark lineart, bright vivid cel-shading, rounded charming proportions, big expressive glossy eyes, super clear silhouette suitable for 2D skeletal animation.',
  },
  webtoon: {
    labelKo: '웹툰 / 일러스트',
    prompt:
      'Modern Korean webtoon & digital character illustration style, clean refined outlines, soft luminous lighting, delicate facial features, stylish modern outfit details, clean color separation for 2D rigging.',
  },
  'game-creature': {
    labelKo: '2D 게임 크리처 / 드래곤',
    prompt:
      'Polished 2D game sprite illustration (Spine 2D / DragonBones style), crisp clean vector-like outlines, rich cel-shaded scales/feathers/armor, vibrant contrasting colors, clearly articulated limbs, wings, tail, neck, and jaw designed specifically for 2D skeletal bone rigging.',
  },
};

const RIG_COMPOSITION_RULES: Record<
  GenerationRigType,
  { aspectRatio: '3:4' | '1:1' | '4:3'; rules: string[]; summaryKo: string }
> = {
  'live2d-bust': {
    aspectRatio: '3:4',
    summaryKo: '정면 좌우 대칭 상반신 · 눈 정면 응시 · 자연스럽게 내린 팔 · 투명 배경 고정',
    rules: [
      'Strictly symmetrical front-facing bust-up / upper-body pose centered in the frame (camera directly at eye level, zero top-down or low-angle distortion).',
      'Head centered horizontally in the upper half; neck, collar, shoulders, chest, and upper arms clearly visible below with comfortable margin around hair.',
      'Eyes wide open, symmetric, crisp white sclera + detailed colored irises looking directly forward at the viewer.',
      'Relaxed gentle closed smiling mouth; clean minimal nose.',
      'Arms hanging naturally to the left and right sides (NEVER crossing in front of the chest, face, or hair).',
      'Hair bangs, side locks, and twin-tails/back hair cleanly separated with distinct silhouette.',
      'Isolated cleanly on a 100% pure transparent background with crisp anti-aliased edges, zero drop shadow, zero floor shadow, zero outer glow, zero text, zero UI.',
    ],
  },
  'skeleton-fullbody': {
    aspectRatio: '3:4',
    summaryKo: '전신 정면 A-포즈 · 팔/다리 겹침 방지 · 머리~발끝 여유 프레임 · 투명 배경 고정',
    rules: [
      'Full-body standing character from head to toe centered in frame with 10% margin on all sides.',
      'Front-facing neutral A-pose: arms extended slightly outward at ~30 degrees away from the torso (so arms never overlap torso), legs slightly apart and straight.',
      'Camera strictly at straight eye-level (no extreme perspective, no foreshortening).',
      'Clear separation between head, neck, torso, left arm, right arm, left leg, right leg, and any cape/hair/tail so 2D skeletal bone skinning bends cleanly without tearing.',
      'Isolated cleanly on a 100% pure transparent background with crisp edges, zero cast shadow on floor, zero glow, zero text.',
    ],
  },
  'skeleton-creature': {
    aspectRatio: '4:3',
    summaryKo: '측면/3/4 전신 크리처 · 날개·꼬리·목·다리 완전 분리 · 투명 배경 고정',
    rules: [
      'Full-body 2D side-profile (facing right) or clean 3/4 side view centered in frame with 10% margin on all sides.',
      'Clear articulated rigging pose: wings spread upward and backward away from the body, tail extended smoothly outward behind, neck raised cleanly forward, head and mouth/jaw clearly defined in profile, all legs standing firmly with clear gaps between front and back legs.',
      'Zero overlapping clutter so every limb, wing, tail segment, and neck joint can be rigged with 2D skeletal bones.',
      'Isolated cleanly on a 100% pure transparent background with crisp edges, zero ground shadow, zero background scenery, zero text.',
    ],
  },
};

export function buildEnhancedLive2DPrompt(input: {
  userPrompt: string;
  artStyle: ArtStylePreset;
  rigType: GenerationRigType;
}): EnhancedPromptResult {
  const style = STYLE_PROMPTS[input.artStyle] || STYLE_PROMPTS['anime-live2d'];
  const rig = RIG_COMPOSITION_RULES[input.rigType] || RIG_COMPOSITION_RULES['live2d-bust'];

  const engineeredPrompt = [
    `Art Style: ${style.prompt}`,
    `Character / Subject Design: ${input.userPrompt.trim()}`,
    'Mandatory 2D Rigging & Live2D Composition Rules:',
    ...rig.rules.map((r) => `- ${r}`),
  ].join('\n');

  return {
    engineeredPrompt,
    aspectRatio: rig.aspectRatio,
    summaryKo: `${style.labelKo} · ${rig.summaryKo}`,
  };
}
