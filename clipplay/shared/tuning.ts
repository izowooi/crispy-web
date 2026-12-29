import type { Tier } from './types.ts';

export const DEVICE_CLASSES = ['ios', 'ios-old', 'android', 'android-low', 'desktop'] as const;
export type DeviceClass = (typeof DEVICE_CLASSES)[number];

/** 자가 개선 작업이 배포 없이 바꿀 수 있는 값은 이것뿐이다. */
export interface Tuning {
  tier: Tier;
  /** 다음 영상을 미리 받을지 */
  preloadNext: boolean;
  /** 지나온 영상의 디코더를 남겨 둘지. 끄면 뒤로 갈 때 느리지만 메모리를 덜 쓴다. */
  keepPrev: boolean;
  /** 이만큼 멈춰 있으면 낮은 화질로 바꾼다 */
  stallMs: number;
}
export type TuningMap = Record<DeviceClass, Tuning>;

export const DEFAULT_TUNING: TuningMap = {
  ios: { tier: 'hi', preloadNext: true, keepPrev: true, stallMs: 5000 },
  'ios-old': { tier: 'lo', preloadNext: true, keepPrev: false, stallMs: 4000 },
  android: { tier: 'hi', preloadNext: true, keepPrev: true, stallMs: 5000 },
  'android-low': { tier: 'lo', preloadNext: false, keepPrev: false, stallMs: 4000 },
  desktop: { tier: 'hi', preloadNext: true, keepPrev: true, stallMs: 6000 },
};

/** 저장된 값이 깨졌거나 옛 형식이어도 항상 쓸 수 있는 값을 돌려준다. */
export function normalizeTuning(raw: unknown): TuningMap {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<DeviceClass, Partial<Tuning>>>;
  return Object.fromEntries(
    DEVICE_CLASSES.map((klass) => {
      const base = DEFAULT_TUNING[klass];
      const own = saved[klass] ?? {};
      return [klass, {
        tier: own.tier === 'hi' || own.tier === 'lo' ? own.tier : base.tier,
        preloadNext: typeof own.preloadNext === 'boolean' ? own.preloadNext : base.preloadNext,
        keepPrev: typeof own.keepPrev === 'boolean' ? own.keepPrev : base.keepPrev,
        stallMs: typeof own.stallMs === 'number' ? Math.min(10_000, Math.max(2000, own.stallMs)) : base.stallMs,
      }];
    }),
  ) as TuningMap;
}
