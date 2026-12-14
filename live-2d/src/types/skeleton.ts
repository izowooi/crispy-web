import type { AvatarModel } from './rig';

export type BoneGroup =
  | 'root'
  | 'spine'
  | 'neck'
  | 'head'
  | 'jaw'
  | 'eye'
  | 'arm_l'
  | 'arm_r'
  | 'leg_l'
  | 'leg_r'
  | 'wing_l'
  | 'wing_r'
  | 'tail'
  | 'hair_l'
  | 'hair_r'
  | 'hair_front'
  | 'accessory';

export interface BoneNode {
  id: string;
  /** Short English display name (e.g. "tail 3", "head", "wing L") */
  name: string;
  /** Korean friendly label */
  labelKo: string;
  parentId: string | null;
  /** Bind pose normalized coordinates [0..1] in image space */
  x: number;
  y: number;
  /** Influence radius in normalized image units (0.06 .. 0.35) */
  radius: number;
  group: BoneGroup;
  /** Optional Live2D binding hint when overlaying bones on a Live2D model */
  live2dTarget?:
    | 'root'
    | 'torso'
    | 'neck'
    | 'head'
    | 'eye_gaze'
    | 'arm_l'
    | 'arm_r'
    | 'hair_front'
    | 'hair_l'
    | 'hair_r';
}

export type SkeletonKind = 'character-fullbody' | 'creature' | 'character-bust';

export type SkeletonActionId =
  | 'idle'
  | 'wave'
  | 'walk'
  | 'jump'
  | 'dance'
  | 'fly'
  | 'roar'
  | 'happy';

export interface SkeletonModel {
  id: string;
  name: string;
  kind: SkeletonKind;
  sourceImageUrl: string;
  width: number;
  height: number;
  bones: BoneNode[];
  createdWith: 'astra-nb3' | 'nano-banana-3' | 'upload' | 'preset';
  createdAt: number;
  note?: string;
}

export type StudioProject =
  | {
      id: string;
      name: string;
      mode: 'live2d';
      avatar: AvatarModel;
      bones: BoneNode[];
      initialBones: BoneNode[];
      thumbnailUrl: string;
      createdAt: number;
      isPreset?: boolean;
      demoDesc?: string;
      badge?: string;
    }
  | {
      id: string;
      name: string;
      mode: 'skeleton';
      skeleton: SkeletonModel;
      initialBones: BoneNode[];
      thumbnailUrl: string;
      createdAt: number;
      isPreset?: boolean;
      demoDesc?: string;
      badge?: string;
    };

export type ArtStylePreset = 'anime-live2d' | 'casual-chibi' | 'webtoon' | 'game-creature';
export type GenerationRigType = 'live2d-bust' | 'skeleton-fullbody' | 'skeleton-creature';
