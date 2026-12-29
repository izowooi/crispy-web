import type { ClassStats, Summary } from './aggregate.ts';
import { DEVICE_CLASSES, type DeviceClass, type Tuning, type TuningMap } from '../shared/tuning.ts';

export interface TuningChange {
  at: string; klass: DeviceClass; from: Tuning; to: Tuning; reason: string;
  before: Pick<ClassStats, 'views' | 'crashRate' | 'stallRate' | 'startupP75'>;
  reverted?: boolean;
}

/** 가족 몇 명의 자료라 적다. 이보다 적으면 우연으로 보고 건드리지 않는다. */
const MIN_VIEWS = 30;
const MIN_SESSIONS = 5;
const COOLDOWN_MS = 3 * 86_400_000;

type Step = { to: Partial<Tuning>; reason: string } | null;

/** 메모리를 아끼는 방향이 먼저다. 끊김보다 앱이 죽는 쪽이 훨씬 나쁘다. */
function ease(t: Tuning, why: string): Step {
  if (t.keepPrev) return { to: { keepPrev: false }, reason: `${why} → 지나온 영상의 디코더를 바로 비움` };
  if (t.tier === 'hi') return { to: { tier: 'lo' }, reason: `${why} → 기본 화질을 480p로` };
  if (t.preloadNext) return { to: { preloadNext: false }, reason: `${why} → 다음 영상 미리 받기를 끔` };
  return null;
}

function decide(s: ClassStats, t: Tuning, last: TuningChange | undefined): Step {
  if (s.crashes >= 2 && s.crashRate >= 0.05) return ease(t, `비정상 종료 ${s.crashes}회(${Math.round(s.crashRate * 100)}%)`);
  if (s.stallRate >= 0.15 && t.tier === 'hi') return { to: { tier: 'lo' }, reason: `끊긴 시청 ${Math.round(s.stallRate * 100)}% → 기본 화질을 480p로` };
  if (s.crashes === 0 && s.stallRate < 0.03 && s.views >= MIN_VIEWS * 3) {
    if (!t.preloadNext && s.startupP75 > 800) return { to: { preloadNext: true }, reason: `죽지 않고 안정적인데 시작이 느림(p75 ${s.startupP75}ms) → 다음 영상을 미리 받음` };
    // 한 번 낮춘 화질을 자동으로 되올리면 오르내림을 반복하므로 낮춘 기록이 없을 때만 올린다.
    if (t.tier === 'lo' && t.preloadNext && s.startupP75 < 500 && last?.to.tier !== 'lo') return { to: { tier: 'hi' }, reason: `여유가 있음(끊김 ${Math.round(s.stallRate * 100)}%, p75 ${s.startupP75}ms) → 기본 화질을 720p로` };
  }
  return null;
}

/** 기기군마다 한 번에 한 가지만 바꾼다. 바꾼 뒤 나빠졌으면 되돌린다. */
export function tune(summary: Summary, current: TuningMap, history: TuningChange[], now = Date.now()): { next: TuningMap; changes: TuningChange[] } {
  const next = structuredClone(current);
  const changes: TuningChange[] = [];
  for (const klass of DEVICE_CLASSES) {
    const s = summary.classes[klass];
    const last = history.filter((h) => h.klass === klass).slice(-1)[0];
    if (s.views < MIN_VIEWS || s.sessions < MIN_SESSIONS) continue;
    if (last && now - Date.parse(last.at) < COOLDOWN_MS) continue;
    const before = { views: s.views, crashRate: s.crashRate, stallRate: s.stallRate, startupP75: s.startupP75 };
    const worse = last && !last.reverted && (s.crashRate > last.before.crashRate + 0.05 || s.stallRate > last.before.stallRate + 0.1);
    const easing = last && (last.to.tier === 'lo' && last.from.tier === 'hi' || !last.to.keepPrev && last.from.keepPrev || !last.to.preloadNext && last.from.preloadNext);
    // 부하를 줄인 변경은 되돌려도 나아질 이유가 없으니, 올린 변경만 되돌린다.
    if (worse && !easing) {
      next[klass] = last.from;
      changes.push({ at: new Date(now).toISOString(), klass, from: current[klass], to: last.from, reason: `바꾼 뒤 나빠져 되돌림: ${last.reason}`, before, reverted: true });
      continue;
    }
    const step = decide(s, current[klass], last);
    if (!step) continue;
    next[klass] = { ...current[klass], ...step.to };
    changes.push({ at: new Date(now).toISOString(), klass, from: current[klass], to: next[klass], reason: step.reason, before });
  }
  return { next, changes };
}
