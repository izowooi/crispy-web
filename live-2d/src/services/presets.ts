import type { AvatarModel, ChoreographyClip, RigPart } from '../types/rig';
import type { BoneNode, StudioProject } from '../types/skeleton';
import { buildLive2DBonesFromLandmarks } from '../engine/live2dBoneBridge';
import { DEFAULT_ASTRA_CHOREOGRAPHIES } from '../engine/choreography';

/**
 * Crisp 2D Emerald Dragon SVG artwork (Higgsfield-style 2D skeletal rigging demo)
 * so users can immediately test bone dragging, IK, and Idle/Fly/Walk/Roar animations
 * even before entering a Gemini API key!
 */
const EMERALD_DRAGON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900" width="1200" height="900">
  <defs>
    <linearGradient id="scaleGreen" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#34a853"/>
      <stop offset="55%" stop-color="#1e7e45"/>
      <stop offset="100%" stop-color="#114d2a"/>
    </linearGradient>
    <linearGradient id="bellyCream" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f7ecc8"/>
      <stop offset="100%" stop-color="#cbb47a"/>
    </linearGradient>
    <linearGradient id="wingOrange" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f7a048"/>
      <stop offset="65%" stop-color="#d46b27"/>
      <stop offset="100%" stop-color="#7c3312"/>
    </linearGradient>
    <linearGradient id="hornGold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#f5c969"/>
      <stop offset="100%" stop-color="#b26f22"/>
    </linearGradient>
  </defs>

  <!-- Back Wing -->
  <g stroke="#102216" stroke-width="5" stroke-linejoin="round">
    <path d="M 630 390 L 490 220 C 430 230 360 280 310 370 C 370 355 430 365 480 395 C 530 385 585 390 630 390 Z" fill="#b8561e"/>
    <path d="M 490 220 L 478 165 L 508 210 Z" fill="url(#hornGold)"/>
  </g>

  <!-- Back Far Legs -->
  <g stroke="#102216" stroke-width="5" stroke-linejoin="round">
    <path d="M 520 510 C 510 580 512 630 515 680 L 555 680 C 555 630 560 570 568 515 Z" fill="#145630"/>
    <path d="M 510 675 L 575 675 L 588 698 L 498 698 Z" fill="#145630"/>
    <path d="M 715 505 C 722 575 724 630 726 680 L 764 680 C 765 625 765 565 760 505 Z" fill="#145630"/>
    <path d="M 718 675 L 785 675 L 798 698 L 712 698 Z" fill="#145630"/>
  </g>

  <!-- Tail -->
  <g stroke="#102216" stroke-width="5" stroke-linejoin="round">
    <path d="M 475 460 C 375 495 270 555 150 545 C 125 543 105 538 85 530 L 85 552 C 155 588 300 588 475 530 Z" fill="url(#scaleGreen)"/>
    <path d="M 140 558 C 235 580 345 565 465 524 L 465 510 C 345 548 235 564 140 548 Z" fill="url(#bellyCream)" stroke-width="3"/>
    <!-- Tail Spade -->
    <path d="M 95 540 L 24 532 L 72 490 L 98 540 L 74 590 L 24 532 Z" fill="#208a4c"/>
    <!-- Tail Spikes -->
    <polygon points="410,482 426,458 438,476" fill="url(#hornGold)"/>
    <polygon points="348,505 362,482 374,499" fill="url(#hornGold)"/>
    <polygon points="288,525 300,504 312,519" fill="url(#hornGold)"/>
    <polygon points="228,538 238,520 248,535" fill="url(#hornGold)"/>
  </g>

  <!-- Main Torso -->
  <g stroke="#102216" stroke-width="5" stroke-linejoin="round">
    <path d="M 455 445 C 515 415 655 415 735 445 C 760 475 760 530 725 555 C 655 578 525 578 465 545 C 440 520 438 470 455 445 Z" fill="url(#scaleGreen)"/>
    <!-- Belly Plates -->
    <path d="M 485 538 C 555 566 645 566 715 540 L 705 515 C 640 538 560 538 492 515 Z" fill="url(#bellyCream)" stroke-width="3"/>
    <!-- Back Spikes -->
    <polygon points="520,428 532,398 546,424" fill="url(#hornGold)"/>
    <polygon points="565,422 578,392 592,420" fill="url(#hornGold)"/>
    <polygon points="612,422 626,392 640,422" fill="url(#hornGold)"/>
    <!-- Scale Accents -->
    <path d="M 525 470 Q 540 486 555 470 M 560 470 Q 575 486 590 470 M 595 470 Q 610 486 625 470 M 542 494 Q 557 510 572 494 M 577 494 Q 592 510 607 494" fill="none" stroke="#124324" stroke-width="4"/>
  </g>

  <!-- Front Wing (Large) -->
  <g stroke="#102216" stroke-width="5" stroke-linejoin="round">
    <path d="M 615 410 L 440 245 C 340 250 235 315 165 440 C 235 422 295 435 335 478 C 395 442 460 442 510 468 C 545 438 585 422 615 410 Z" fill="url(#wingOrange)"/>
    <!-- Wing Ribs -->
    <path d="M 615 410 L 440 245 L 165 440" fill="none" stroke="#1e7e45" stroke-width="14"/>
    <path d="M 615 410 L 440 245 L 165 440" fill="none" stroke="#102216" stroke-width="4"/>
    <line x1="440" y1="245" x2="335" y2="478" stroke="#1b6e3c" stroke-width="8"/>
    <line x1="440" y1="245" x2="510" y2="468" stroke="#1b6e3c" stroke-width="7"/>
    <!-- Wing Claw -->
    <path d="M 440 245 L 434 172 L 464 235 Z" fill="url(#hornGold)"/>
  </g>

  <!-- Neck & Head -->
  <g stroke="#102216" stroke-width="5" stroke-linejoin="round">
    <!-- Neck -->
    <path d="M 685 450 C 745 400 795 315 845 220 L 902 248 C 858 360 808 455 735 510 Z" fill="url(#scaleGreen)"/>
    <path d="M 745 495 C 805 440 850 355 894 256 L 872 248 C 830 340 784 424 726 476 Z" fill="url(#bellyCream)" stroke-width="3"/>
    <!-- Neck Spikes -->
    <polygon points="735,388 730,356 756,374" fill="url(#hornGold)"/>
    <polygon points="770,334 766,302 792,320" fill="url(#hornGold)"/>
    <polygon points="805,280 802,248 828,266" fill="url(#hornGold)"/>

    <!-- Horns -->
    <path d="M 870 190 C 825 162 775 152 728 156 C 772 178 820 194 862 208 Z" fill="url(#hornGold)"/>
    <path d="M 885 245 L 838 292 L 892 260 Z" fill="url(#hornGold)"/>

    <!-- Lower Jaw -->
    <path d="M 898 242 L 1030 248 C 1038 265 1022 276 998 276 L 902 270 Z" fill="#1a6f3d"/>
    <!-- Mouth Interior & Teeth -->
    <path d="M 912 222 L 1020 202 L 1024 246 L 906 244 Z" fill="#7a1b2b"/>
    <polygon points="932,218 940,232 948,216" fill="#fff" stroke-width="2"/>
    <polygon points="958,214 966,228 974,212" fill="#fff" stroke-width="2"/>
    <polygon points="984,210 992,224 1000,208" fill="#fff" stroke-width="2"/>
    <polygon points="944,244 952,232 960,244" fill="#fff" stroke-width="2"/>
    <polygon points="974,244 982,232 990,245" fill="#fff" stroke-width="2"/>

    <!-- Upper Head & Snout -->
    <path d="M 840 218 C 858 182 900 170 946 172 L 1038 164 C 1048 182 1044 202 1025 212 L 908 232 Z" fill="url(#scaleGreen)"/>
    <!-- Nose Horn -->
    <polygon points="1014,166 1026,124 1036,166" fill="url(#hornGold)"/>
    <!-- Glowing Eye -->
    <ellipse cx="922" cy="196" rx="18" ry="10" fill="#ff9f1c" stroke="#102216" stroke-width="3.5"/>
    <ellipse cx="924" cy="196" rx="4.5" ry="9" fill="#101410"/>
    <circle cx="918" cy="193" r="3" fill="#fff" stroke="none"/>
  </g>

  <!-- Near Legs (Foreground) -->
  <g stroke="#102216" stroke-width="5" stroke-linejoin="round">
    <!-- Near Back Leg -->
    <path d="M 465 480 C 446 535 456 600 462 678 L 512 678 C 510 618 525 568 532 518 C 536 490 500 465 465 480 Z" fill="url(#scaleGreen)"/>
    <path d="M 452 672 L 522 672 L 542 706 L 444 706 Z" fill="#1c7742"/>
    <polygon points="528,706 556,706 538,690" fill="url(#hornGold)" stroke-width="3"/>
    <polygon points="502,706 526,706 512,692" fill="url(#hornGold)" stroke-width="3"/>

    <!-- Near Front Leg -->
    <path d="M 662 490 C 655 555 668 620 672 678 L 720 678 C 722 615 724 550 718 492 C 708 468 672 468 662 490 Z" fill="url(#scaleGreen)"/>
    <path d="M 664 672 L 732 672 L 752 706 L 656 706 Z" fill="#1c7742"/>
    <polygon points="738,706 766,706 748,690" fill="url(#hornGold)" stroke-width="3"/>
    <polygon points="712,706 736,706 722,692" fill="url(#hornGold)" stroke-width="3"/>
  </g>
</svg>`;

const EMERALD_DRAGON_BONES: BoneNode[] = [
  { id: 'root', name: 'body', labelKo: '몸통 중심', parentId: null, x: 0.505, y: 0.545, radius: 0.16, group: 'root' },
  { id: 'chest', name: 'chest', labelKo: '가슴', parentId: 'root', x: 0.59, y: 0.49, radius: 0.13, group: 'spine' },
  { id: 'neck_1', name: 'neck 1', labelKo: '목 아래', parentId: 'chest', x: 0.665, y: 0.37, radius: 0.11, group: 'neck' },
  { id: 'head', name: 'head', labelKo: '머리', parentId: 'neck_1', x: 0.74, y: 0.23, radius: 0.12, group: 'head' },
  { id: 'snout', name: 'snout', labelKo: '주둥이', parentId: 'head', x: 0.84, y: 0.20, radius: 0.11, group: 'head' },
  { id: 'jaw', name: 'jaw', labelKo: '아래턱', parentId: 'head', x: 0.81, y: 0.29, radius: 0.09, group: 'jaw' },
  { id: 'wing_base', name: 'wing base', labelKo: '날개 뿌리', parentId: 'root', x: 0.51, y: 0.455, radius: 0.14, group: 'wing_l' },
  { id: 'wing_mid', name: 'wing joint', labelKo: '날개 관절', parentId: 'wing_base', x: 0.365, y: 0.275, radius: 0.19, group: 'wing_l' },
  { id: 'wing_tip', name: 'wing tip', labelKo: '날개 끝', parentId: 'wing_mid', x: 0.165, y: 0.475, radius: 0.2, group: 'wing_l' },
  { id: 'tail_1', name: 'tail 1', labelKo: '꼬리 1', parentId: 'root', x: 0.36, y: 0.555, radius: 0.12, group: 'tail' },
  { id: 'tail_2', name: 'tail 2', labelKo: '꼬리 2', parentId: 'tail_1', x: 0.22, y: 0.60, radius: 0.11, group: 'tail' },
  { id: 'tail_3', name: 'tail 3', labelKo: '꼬리 3', parentId: 'tail_2', x: 0.085, y: 0.60, radius: 0.12, group: 'tail' },
  { id: 'leg_fl', name: 'front leg', labelKo: '앞다리', parentId: 'root', x: 0.575, y: 0.56, radius: 0.11, group: 'leg_l' },
  { id: 'foot_fl', name: 'front foot', labelKo: '앞발', parentId: 'leg_fl', x: 0.585, y: 0.76, radius: 0.1, group: 'leg_l' },
  { id: 'leg_bl', name: 'back leg', labelKo: '뒷다리', parentId: 'root', x: 0.405, y: 0.56, radius: 0.11, group: 'leg_r' },
  { id: 'foot_bl', name: 'back foot', labelKo: '뒷발', parentId: 'leg_bl', x: 0.40, y: 0.76, radius: 0.1, group: 'leg_r' },
];

export function createEmeraldDragonPreset(): StudioProject {
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(EMERALD_DRAGON_SVG)}`;
  return {
    id: 'preset-emerald-dragon',
    name: '에메랄드 드래곤',
    mode: 'skeleton',
    thumbnailUrl: dataUrl,
    createdAt: Date.now() - 1000,
    isPreset: true,
    demoDesc: '2D 본 스키닝 데모 · 날개·꼬리·턱을 마우스로 잡고 Idle/Fly/Walk/Roar를 테스트해보세요',
    initialBones: EMERALD_DRAGON_BONES.map((b) => ({ ...b })),
    skeleton: {
      id: 'preset-emerald-dragon',
      name: '에메랄드 드래곤',
      kind: 'creature',
      sourceImageUrl: dataUrl,
      width: 1200,
      height: 900,
      bones: EMERALD_DRAGON_BONES.map((b) => ({ ...b })),
      createdWith: 'preset',
      createdAt: Date.now() - 1000,
      note: '본을 마우스로 직접 드래그하거나 하단 Idle / Fly / Walk / Roar 버튼을 눌러보세요!',
    },
  };
}

export async function loadLive2DPreset(
  folder: 'astra-star' | 're7-girl' | 're7-pro',
  displayName: string
): Promise<StudioProject> {
  const base = `/presets/${folder}`;
  const res = await fetch(`${base}/rig.json`);
  if (!res.ok) {
    throw new Error(`프리셋 ${folder}을(를) 불러오지 못했습니다.`);
  }
  const raw = await res.json();
  const parts: RigPart[] = (raw.parts || []).map((p: RigPart) => ({
    ...p,
    imageUrl: p.imageUrl.startsWith('http') || p.imageUrl.startsWith('data:') || p.imageUrl.startsWith('/')
      ? p.imageUrl
      : `${base}/${p.imageUrl}`,
  }));

  const sourceImageUrl = raw.sourceImageUrl
    ? raw.sourceImageUrl.startsWith('/') || raw.sourceImageUrl.startsWith('data:')
      ? raw.sourceImageUrl
      : `${base}/${raw.sourceImageUrl}`
    : `${base}/source.png`;

  const choreographies: ChoreographyClip[] =
    Array.isArray(raw.choreographies) && raw.choreographies.length > 0
      ? raw.choreographies
      : DEFAULT_ASTRA_CHOREOGRAPHIES;

  const avatar: AvatarModel = {
    id: `preset-${folder}`,
    name: displayName,
    version: raw.version || '1.0',
    sourceImageUrl,
    width: raw.width || 864,
    height: raw.height || 1152,
    parts,
    landmarks: raw.landmarks,
    createdWith: raw.createdWith || 'preset',
    createdAt: raw.createdAt || Date.now(),
    modelNote: raw.modelNote,
    choreographies,
    astraAnalysis: raw.astraAnalysis,
  };

  const initialBones = buildLive2DBonesFromLandmarks(avatar.landmarks);

  const demoDesc =
    folder === 'astra-star'
      ? 'GPT-6.3 Astra 아트 디렉팅·비전 랜드마크·전용 모션 + Nano Banana 3 정밀 RGBA 분해로 완성한 최신 데모'
      : folder === 're7-girl'
        ? 'Live2D 캐릭터 데모 · 눈 깜빡임, 웃기, 윙크, 마우스 시선 추적과 본 드래그를 체험해보세요'
        : '고화질 일러스트 Live2D 데모 · 자연스러운 표정 변화와 머리카락·양팔 흔들림을 확인해보세요';

  return {
    id: `preset-${folder}`,
    name: displayName,
    mode: 'live2d',
    avatar,
    bones: initialBones.map((b) => ({ ...b })),
    initialBones: initialBones.map((b) => ({ ...b })),
    thumbnailUrl: sourceImageUrl,
    createdAt: avatar.createdAt,
    isPreset: true,
    badge: folder === 'astra-star' ? 'NEW · Astra 6.3 × NB3' : 'Live2D 데모',
    demoDesc,
  };
}
