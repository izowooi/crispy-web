import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarize, percentile, type Summary } from '../ops/aggregate.ts';
import { codexArgs } from '../ops/improve.ts';
import { dueJobs, lastSlot } from '../ops/schedule.ts';
import { tune, type TuningChange } from '../ops/tune.ts';
import { openDb } from '../server/db.ts';
import { storeBatch } from '../server/telemetry.ts';
import type { TelemetryEvent } from '../shared/events.ts';
import { DEFAULT_TUNING, normalizeTuning, type DeviceClass } from '../shared/tuning.ts';

const NOW = Date.UTC(2027, 0, 5, 1);
const view = (startupMs: number, stalls = 0): TelemetryEvent => ({ type: 'view', at: NOW - 1000, clipId: 'clip-1', data: { startupMs, stalls, watchMs: 6000, pct: 50 } });

function seed(klass: DeviceClass, sessions: number, each: () => TelemetryEvent[]): Summary {
  const db = openDb(':memory:');
  for (let i = 0; i < sessions; i++) {
    storeBatch(db, { session: `session-${i}`, device: `device-${i}`, klass, build: 'b', events: [{ type: 'session', at: NOW - 2000, data: { first: i % 2 === 0, model: 'SM-A135' } }, ...each()] });
  }
  return summarize(db, NOW - 7 * 86_400_000, NOW);
}

test('백분위', () => {
  assert.equal(percentile([], 0.5), 0);
  assert.equal(percentile([5, 1, 3], 0.5), 3);
  assert.equal(percentile([1, 2, 3, 4], 0.75), 3);
});

test('기기군, 깔때기, 오류를 모은다', () => {
  const s = seed('android', 10, () => [
    view(400), view(900, 1), { type: 'ftue', at: NOW - 900, data: { step: 'first_frame', ms: 1200 } },
    { type: 'error', at: NOW - 800, data: { message: 'boom', where: 'react', stack: 'at x' } },
  ]);
  assert.equal(s.classes.android.sessions, 10);
  assert.equal(s.classes.android.stallRate, 0.5);
  assert.equal(s.classes.android.startupP75, 900);
  assert.equal(s.funnel.newDevices, 5);
  assert.equal(s.funnel.firstFrame, 5);
  assert.equal(s.errors[0]?.devices, 10);
  assert.equal(s.classes.ios.views, 0);
});

test('재생 오류는 한 번만 센다', () => {
  const s = seed('ios', 1, () => [
    { type: 'error', at: NOW - 800, data: { message: 'MediaError 4', where: 'video' } },
    { type: 'video_error', at: NOW - 800, clipId: 'clip-1', data: { message: 'MediaError 4', where: 'video' } },
  ]);
  assert.deepEqual(s.errors.map((e) => e.count), [1]);
});

test('자주 죽으면 디코더부터 줄이고, 한 번에 하나만 바꾼다', () => {
  const s = seed('android', 10, () => [view(400), view(400), view(400), view(400), { type: 'suspected_crash', at: NOW - 500, data: { swipes: 40 } }]);
  const { next, changes } = tune(s, normalizeTuning(null), [], NOW);
  assert.equal(changes.length, 1);
  assert.deepEqual(next.android, { ...DEFAULT_TUNING.android, keepPrev: false });
  assert.deepEqual(next.ios, DEFAULT_TUNING.ios);
});

test('표본이 적거나 방금 바꿨으면 그대로 둔다', () => {
  const few = seed('android', 6, () => [view(400, 1)]);
  assert.equal(tune(few, normalizeTuning(null), [], NOW).changes.length, 0);
  const many = seed('android', 10, () => [view(1, 1), view(1, 1), view(1, 1), view(1, 1)]);
  assert.equal(tune(many, normalizeTuning(null), [], NOW).changes[0]?.to.tier, 'lo');
  const recent = { klass: 'android', at: new Date(NOW - 86_400_000).toISOString() } as TuningChange;
  assert.equal(tune(many, normalizeTuning(null), [recent], NOW).changes.length, 0);
});

test('화질을 올린 뒤 나빠지면 되돌린다', () => {
  const s = seed('android-low', 10, () => [view(400, 1), view(400), view(400), view(400)]);
  const from = DEFAULT_TUNING['android-low'];
  const raised: TuningChange = { at: new Date(NOW - 5 * 86_400_000).toISOString(), klass: 'android-low', from, to: { ...from, tier: 'hi', preloadNext: true }, reason: '올림', before: { views: 100, crashRate: 0, stallRate: 0.01, startupP75: 300 } };
  const { next, changes } = tune(s, { ...normalizeTuning(null), 'android-low': raised.to }, [raised], NOW);
  assert.equal(changes[0]?.reverted, true);
  assert.deepEqual(next['android-low'], from);
});

test('저장된 설정이 깨져도 안전한 값으로 돌아온다', () => {
  const t = normalizeTuning({ ios: { tier: '4k', stallMs: 1, preloadNext: 'yes' }, bogus: 1 });
  assert.deepEqual(t.ios, { ...DEFAULT_TUNING.ios, stallMs: 2000 });
});

test('예정 시각(KST)과 놓친 작업', () => {
  const tuesday9 = Date.UTC(2027, 0, 5, 0);
  assert.equal(lastSlot(tuesday9 + 1000, 9 * 60, 2), tuesday9);
  assert.equal(lastSlot(tuesday9 - 1000, 9 * 60, 2), tuesday9 - 7 * 86_400_000);
  const last = { daily: tuesday9 - 3_600_000, weekly: Date.UTC(2026, 11, 29, 14) };
  assert.deepEqual(dueJobs(tuesday9 - 60_000, last), []);
  assert.deepEqual(dueJobs(tuesday9 + 60_000, last), ['weekly']);
  assert.deepEqual(dueJobs(tuesday9 + 60_000, { ...last, weekly: tuesday9 + 1 }), []);
});

test('AI 작업은 샌드박스 밖 도구와 네트워크 없이 뜬다', () => {
  const args = codexArgs().join(' ');
  for (const part of ['--ignore-user-config', 'workspace-write', 'network_access=false', 'web_search="disabled"', 'mcp_servers={}', '--disable plugins', '--disable apps', '--disable computer_use', '--disable browser_use_external']) {
    assert.ok(args.includes(part), part);
  }
});
