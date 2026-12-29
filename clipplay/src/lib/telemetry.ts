import type { EventData, EventType, TelemetryBatch, TelemetryEvent } from '../../shared/events.ts';
import { klass, readEnv, type DeviceEnv } from './device.ts';
import { deviceId, firstVisit, newId } from './store.ts';

const session = newId();
const build = document.querySelector('meta[name="build"]')?.getAttribute('content') ?? 'dev';
const started = Date.now();
const MAX_ERRORS = 20;

let queue: TelemetryEvent[] = [];
let timer = 0;
let env: DeviceEnv | null = null;
let errorCount = 0;
const seenErrors = new Set<string>();

type ErrorSink = (error: unknown, data: EventData) => void;
let sink: ErrorSink | null = null;
let early: { error: unknown; data: EventData }[] = [];

export function track(type: EventType, data: EventData = {}, clipId?: string): void {
  queue.push({ type, at: Date.now(), data, ...(clipId ? { clipId } : {}) });
  if (queue.length >= 40) flush();
  else timer ||= window.setTimeout(flush, 10_000);
}

export function flush(): void {
  window.clearTimeout(timer);
  timer = 0;
  while (queue.length) {
    const batch: TelemetryBatch = { session, device: deviceId, klass, build, events: queue.slice(0, 40) };
    queue = queue.slice(40);
    const body = JSON.stringify(batch);
    let sent = false;
    try { sent = navigator.sendBeacon('/api/t', body); } catch { /* 아래에서 다시 보낸다 */ }
    if (!sent) void fetch('/api/t', { method: 'POST', body, keepalive: body.length < 60_000 }).catch(() => undefined);
  }
}

/** 앱이 처리한 오류도 여기로 모은다. Crashlytics는 첫 화면 뒤에 불러오므로 그 전 오류는 모아 두었다가 넘긴다. */
export function reportError(error: unknown, where: string, extra: EventData = {}, uncaught = false): void {
  const e = error instanceof Error ? error : new Error(String(error));
  if (/ResizeObserver loop|^Script error\.?$/.test(e.message)) return;
  const key = `${where}|${e.message}`;
  if (seenErrors.has(key) || ++errorCount > MAX_ERRORS) return;
  seenErrors.add(key);
  const data = { message: e.message, where, ...extra };
  track('error', { ...data, stack: (e.stack ?? '').slice(0, 1500) });
  if (sink) {
    // 잡히지 않은 오류는 Crashlytics가 직접 수집한다.
    if (!uncaught) sink(e, data);
  } else if (early.length < MAX_ERRORS) early.push({ error: e, data });
}

export function connectSink(next: ErrorSink): void {
  sink = next;
  for (const { error, data } of early) next(error, data);
  early = [];
}

// ---- 비정상 종료 감지 ----
// 메모리가 모자라 탭이 죽으면 어떤 이벤트도 오지 않는다. 화면이 켜져 있는 동안 표시를 남기고,
// 정상적으로 떠날 때 지운다. 다음에 열었을 때 표시가 남아 있으면 죽은 것이다.
const LIVE = 'clip.live';
interface Live { session: string; at: number; started: number; index: number; swipes: number; clipId: string }
const live: Live = { session, at: started, started, index: 0, swipes: 0, clipId: '' };

const each = (use: (s: Storage) => void) => {
  for (const pick of [() => sessionStorage, () => localStorage]) try { use(pick()); } catch { /* 저장소가 막힌 브라우저 */ }
};
export const markLive = (patch: Partial<Live> = {}) => {
  Object.assign(live, patch, { at: Date.now() });
  if (document.visibilityState === 'visible') each((s) => s.setItem(LIVE, JSON.stringify(live)));
};
const markClean = () => each((s) => {
  const saved = s.getItem(LIVE);
  if (saved && (JSON.parse(saved) as Live).session === session) s.removeItem(LIVE);
});

export function findCrash(tab: string | null, shared: string | null, now: number): (Live & { sameTab: boolean }) | null {
  const parse = (raw: string | null) => { try { return raw ? (JSON.parse(raw) as Live) : null; } catch { return null; } };
  const own = parse(tab);
  if (own) return { ...own, sameTab: true };
  const other = parse(shared);
  // 방금까지 살아 있던 표시는 다른 탭일 수 있다.
  return other && now - other.at > 15_000 && now - other.at < 7 * 86_400_000 ? { ...other, sameTab: false } : null;
}

export function startTelemetry(): void {
  window.addEventListener('error', (e) => {
    if (e.error || e.message) reportError(e.error ?? e.message, 'window', { line: e.lineno }, true);
  });
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'promise', {}, true));

  let crash: ReturnType<typeof findCrash> = null;
  try { crash = findCrash(sessionStorage.getItem(LIVE), localStorage.getItem(LIVE), started); } catch { /* 저장소가 막힌 브라우저 */ }
  markLive();
  window.setInterval(markLive, 5000);

  const leave = () => { markClean(); flush(); };
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? leave() : markLive()));
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', () => markLive());

  void readEnv().then((value) => {
    env = value;
    const { browser, conn } = value;
    track('session', { ...value, first: firstVisit, from: new URLSearchParams(location.search).get('from') ?? '', path: location.pathname.split('/')[1] ?? '' });
    if (crash) {
      const data = {
        index: crash.index, swipes: crash.swipes, upSec: Math.round((crash.at - crash.started) / 1000), sameTab: crash.sameTab,
        os: `${value.os} ${value.osVer}`, model: value.model, browser, conn,
      };
      track('suspected_crash', data, crash.clipId || undefined);
      const error = new Error('이전 화면이 비정상 종료됨');
      error.name = 'SuspectedCrash';
      if (sink) sink(error, data); else early.push({ error, data });
    }
  });

  void import('web-vitals').then(({ onCLS, onFCP, onINP, onLCP, onTTFB }) => {
    for (const on of [onCLS, onFCP, onINP, onLCP, onTTFB]) on((m) => track('vital', { name: m.name, value: m.value, rating: m.rating }));
  }).catch(() => undefined);
}

// ---- 첫 방문 깔때기 ----
const steps = new Set<string>();
export function ftue(step: 'first_frame' | 'first_swipe' | 'sound_on' | 'third_clip', data: EventData = {}): void {
  if (steps.has(step)) return;
  steps.add(step);
  track('ftue', { step, ms: Math.round(performance.now()), first: firstVisit, ...data });
}
export const currentEnv = () => env;
export { build };
