import type { AvatarLandmarks, PhysicsOutputs, RigParams } from '../types/rig';
import type { BoneNode } from '../types/skeleton';
import type { ComputedBoneWorld } from './skeletonSkinning';

/**
 * Generates an intuitive 2D Live2D skeleton overlay directly from AvatarLandmarks,
 * allowing users to see and drag bones on Live2D characters just like in 2D bone editors.
 */
export function buildLive2DBonesFromLandmarks(lm: AvatarLandmarks): BoneNode[] {
  const rootX = lm.bustCenter?.x ?? 0.5;
  const rootY = Math.min(0.92, (lm.bustCenter?.y ?? 0.78) + 0.08);
  const neckX = lm.neckPivot?.x ?? 0.5;
  const neckY = lm.neckPivot?.y ?? 0.62;
  const headX = lm.headCenter?.x ?? 0.5;
  const headY = lm.headCenter?.y ?? 0.38;
  const eyeCenterX = ((lm.eyeR?.x ?? 0.42) + (lm.eyeL?.x ?? 0.58)) * 0.5;
  const eyeCenterY = ((lm.eyeR?.y ?? 0.42) + (lm.eyeL?.y ?? 0.42)) * 0.5;

  const shoulderOffset = Math.max(0.12, (lm.bustCenter?.w ?? 0.28) * 0.52);
  const shoulderY = Math.min(0.82, neckY + 0.09);

  return [
    {
      id: 'l2d_root',
      name: 'torso',
      labelKo: '상체 중심',
      parentId: null,
      x: rootX,
      y: rootY,
      radius: 0.22,
      group: 'root',
      live2dTarget: 'torso',
    },
    {
      id: 'l2d_neck',
      name: 'neck',
      labelKo: '목',
      parentId: 'l2d_root',
      x: neckX,
      y: neckY,
      radius: 0.14,
      group: 'neck',
      live2dTarget: 'neck',
    },
    {
      id: 'l2d_head',
      name: 'head',
      labelKo: '머리',
      parentId: 'l2d_neck',
      x: headX,
      y: headY,
      radius: 0.2,
      group: 'head',
      live2dTarget: 'head',
    },
    {
      id: 'l2d_gaze',
      name: 'eye gaze',
      labelKo: '시선',
      parentId: 'l2d_head',
      x: eyeCenterX,
      y: eyeCenterY,
      radius: 0.1,
      group: 'eye',
      live2dTarget: 'eye_gaze',
    },
    {
      id: 'l2d_bangs',
      name: 'bangs',
      labelKo: '앞머리',
      parentId: 'l2d_head',
      x: lm.bangsRoot?.x ?? headX,
      y: lm.bangsRoot?.y ?? Math.max(0.14, headY - 0.16),
      radius: 0.14,
      group: 'hair_front',
      live2dTarget: 'hair_front',
    },
    {
      id: 'l2d_hair_r',
      name: 'hair R',
      labelKo: '왼쪽 머리카락',
      parentId: 'l2d_head',
      x: Math.max(0.12, (lm.hairRootR?.x ?? headX - 0.18) - 0.06),
      y: Math.min(0.75, (lm.hairRootR?.y ?? headY) + 0.16),
      radius: 0.16,
      group: 'hair_r',
      live2dTarget: 'hair_r',
    },
    {
      id: 'l2d_hair_l',
      name: 'hair L',
      labelKo: '오른쪽 머리카락',
      parentId: 'l2d_head',
      x: Math.min(0.88, (lm.hairRootL?.x ?? headX + 0.18) + 0.06),
      y: Math.min(0.75, (lm.hairRootL?.y ?? headY) + 0.16),
      radius: 0.16,
      group: 'hair_l',
      live2dTarget: 'hair_l',
    },
    {
      id: 'l2d_shoulder_r',
      name: 'shoulder R',
      labelKo: '왼쪽 어깨',
      parentId: 'l2d_root',
      x: Math.max(0.16, rootX - shoulderOffset),
      y: shoulderY,
      radius: 0.12,
      group: 'arm_r',
      live2dTarget: 'arm_r',
    },
    {
      id: 'l2d_arm_r',
      name: 'arm R',
      labelKo: '왼팔',
      parentId: 'l2d_shoulder_r',
      x: Math.max(0.12, rootX - shoulderOffset - 0.06),
      y: Math.min(0.95, shoulderY + 0.2),
      radius: 0.14,
      group: 'arm_r',
      live2dTarget: 'arm_r',
    },
    {
      id: 'l2d_shoulder_l',
      name: 'shoulder L',
      labelKo: '오른쪽 어깨',
      parentId: 'l2d_root',
      x: Math.min(0.84, rootX + shoulderOffset),
      y: shoulderY,
      radius: 0.12,
      group: 'arm_l',
      live2dTarget: 'arm_l',
    },
    {
      id: 'l2d_arm_l',
      name: 'arm L',
      labelKo: '오른팔',
      parentId: 'l2d_shoulder_l',
      x: Math.min(0.88, rootX + shoulderOffset + 0.06),
      y: Math.min(0.95, shoulderY + 0.2),
      radius: 0.14,
      group: 'arm_l',
      live2dTarget: 'arm_l',
    },
  ];
}

export interface Live2DBoneManualOverrides {
  angleX: number;
  angleY: number;
  angleZ: number;
  bodyAngleX: number;
  bodyAngleZ: number;
  bodyPosY: number;
  armL: number;
  armR: number;
  eyeBallX: number;
  eyeBallY: number;
  windBoost: number;
}

export function createEmptyLive2DOverrides(): Live2DBoneManualOverrides {
  return {
    angleX: 0,
    angleY: 0,
    angleZ: 0,
    bodyAngleX: 0,
    bodyAngleZ: 0,
    bodyPosY: 0,
    armL: 0,
    armR: 0,
    eyeBallX: 0,
    eyeBallY: 0,
    windBoost: 0,
  };
}

/**
 * Projects Live2D rig parameters + physics onto visual world bone positions
 * so the neon green skeleton moves in lockstep with the Live2D avatar.
 */
export function computeLive2DWorldBones(
  bones: BoneNode[],
  params: RigParams,
  phys: PhysicsOutputs
): ComputedBoneWorld[] {
  const bodyDx = (params.bodyAngleX / 15) * 0.025;
  const bodyDy = -params.bodyPosY * 0.025 + phys.bounceOffsetY * 0.02 - params.breath * 0.008;
  const headDx = bodyDx + (params.angleX / 30) * 0.055;
  const headDy = bodyDy - (params.angleY / 30) * 0.04;
  const headTilt = (params.angleZ * Math.PI) / 180;

  return bones.map((b) => {
    let wx = b.x;
    let wy = b.y;

    switch (b.live2dTarget) {
      case 'torso':
        wx += bodyDx;
        wy += bodyDy;
        break;
      case 'neck':
        wx += bodyDx * 1.15;
        wy += bodyDy;
        break;
      case 'head':
        wx += headDx;
        wy += headDy;
        break;
      case 'eye_gaze':
        wx += headDx + params.eyeBallX * 0.032;
        wy += headDy - params.eyeBallY * 0.024;
        break;
      case 'hair_front':
        wx += headDx + phys.hairFront * 0.022 + Math.sin(headTilt) * 0.04;
        wy += headDy;
        break;
      case 'hair_r':
        wx += headDx + phys.twinTailR1 * 0.035 + phys.hairSide1 * 0.015;
        wy += headDy + Math.abs(phys.twinTailR1) * 0.01;
        break;
      case 'hair_l':
        wx += headDx + phys.twinTailL1 * 0.035 + phys.hairSide2 * 0.015;
        wy += headDy + Math.abs(phys.twinTailL1) * 0.01;
        break;
      case 'arm_r': {
        const sway = (params.armR + phys.armR * 0.5) * 0.07;
        wx += bodyDx + (b.id.includes('arm') ? sway : sway * 0.25);
        wy += bodyDy - (b.id.includes('arm') ? Math.abs(sway) * 0.35 : 0);
        break;
      }
      case 'arm_l': {
        const sway = (params.armL + phys.armL * 0.5) * 0.07;
        wx += bodyDx + (b.id.includes('arm') ? sway : sway * 0.25);
        wy += bodyDy - (b.id.includes('arm') ? Math.abs(sway) * 0.35 : 0);
        break;
      }
      default:
        wx += bodyDx;
        wy += bodyDy;
    }

    return {
      id: b.id,
      name: b.name,
      labelKo: b.labelKo,
      parentId: b.parentId,
      bindX: b.x,
      bindY: b.y,
      worldX: wx,
      worldY: wy,
      worldAngle: 0,
      bindAngle: 0,
    };
  });
}

/**
 * Converts dragging a Live2D skeleton joint to intuitive Live2D parameter overrides.
 */
export function applyLive2DBoneDrag(
  bone: BoneNode,
  targetNormX: number,
  targetNormY: number,
  overrides: Live2DBoneManualOverrides
): void {
  const dx = targetNormX - bone.x;
  const dy = targetNormY - bone.y;

  switch (bone.live2dTarget) {
    case 'head':
    case 'neck':
      overrides.angleX = Math.max(-30, Math.min(30, dx * 210));
      overrides.angleY = Math.max(-30, Math.min(30, -dy * 210));
      overrides.angleZ = Math.max(-28, Math.min(28, dx * 120));
      break;
    case 'torso':
      overrides.bodyAngleX = Math.max(-15, Math.min(15, dx * 120));
      overrides.bodyAngleZ = Math.max(-12, Math.min(12, dx * 90));
      overrides.bodyPosY = Math.max(-1, Math.min(1, -dy * 8));
      break;
    case 'eye_gaze':
      overrides.eyeBallX = Math.max(-1, Math.min(1, dx * 11));
      overrides.eyeBallY = Math.max(-1, Math.min(1, -dy * 11));
      break;
    case 'arm_l':
      overrides.armL = Math.max(-1, Math.min(1, dx * 9 - dy * 4));
      break;
    case 'arm_r':
      overrides.armR = Math.max(-1, Math.min(1, dx * 9 + dy * 4));
      break;
    case 'hair_front':
    case 'hair_l':
    case 'hair_r':
      overrides.windBoost = Math.max(0, Math.min(2, Math.hypot(dx, dy) * 14));
      overrides.angleZ = Math.max(-22, Math.min(22, dx * 95));
      break;
    default:
      break;
  }
}
