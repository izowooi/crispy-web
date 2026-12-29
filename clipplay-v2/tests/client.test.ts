import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Clip } from '../shared/types.ts';
import { swipeTarget, slotIndexes, slotOf } from '../src/feed/slots.ts';
import { ago, onePerMonth, onThisDay, shuffle, stamp } from '../src/lib/dates.ts';
import { layoutGrid, visibleRows } from '../src/lib/grid.ts';

const clip = (id: string, filmingDate: string) => ({ id, filmingDate }) as Clip;

test('영상 칸은 늘 3개이고 넘겨도 이웃 두 개는 자리를 지킨다', () => {
  for (let i = 0; i < 299; i++) {
    const now = slotIndexes(i, 300);
    assert.equal(now.length, 3);
    assert.equal(now[slotOf(i)], i);
    const next = slotIndexes(i + 1, 300);
    assert.ok(now.filter((v, slot) => v !== null && next[slot] === v).length >= Math.min(2, now.filter((v) => v !== null).length));
  }
  assert.deepEqual(slotIndexes(0, 1).filter((v) => v !== null), [0]);
});

test('넘기기 판정', () => {
  assert.equal(swipeTarget(-300, 0, 800), 1);
  assert.equal(swipeTarget(300, 0, 800), -1);
  assert.equal(swipeTarget(-40, -0.8, 800), 1, '짧고 빠르게 튕기기');
  assert.equal(swipeTarget(-40, 0, 800), 0);
  assert.equal(swipeTarget(-60, 0.8, 800), 0, '되돌리는 손짓');
});

test('이맘때는 해를 넘겨도 이어지고 최근 영상은 뺀다', () => {
  const clips = [clip('a', '2026-12-29'), clip('b', '2025-12-28'), clip('c', '2025-01-01'), clip('d', '2024-07-01')];
  assert.deepEqual(onThisDay(clips, '2026-12-30').map((c) => c.id), ['b', 'c']);
});

test('날짜 표시', () => {
  assert.equal(ago('2026-12-29', '2026-12-29'), '오늘');
  assert.equal(ago('2026-11-30', '2026-12-29'), '29일 전');
  assert.equal(ago('2026-08-04', '2026-12-29'), '4달 전');
  assert.equal(ago('2024-12-30', '2026-12-29'), '1년 전');
  assert.equal(stamp('2024-07-05'), "'24  7  5");
});

test('섞기와 달마다 하나', () => {
  assert.deepEqual(shuffle([1, 2, 3, 4]).sort(), [1, 2, 3, 4]);
  assert.deepEqual(onePerMonth([clip('a', '2026-02-02'), clip('b', '2026-01-09'), clip('c', '2026-01-01')], () => 0).map((c) => c.id), ['b', 'a']);
});

test('앨범은 1만 편이어도 보이는 줄만 그린다', () => {
  const clips = Array.from({ length: 10_000 }, (_, i) => clip(`c${i}`, `20${10 + Math.floor(i / 1000)}-0${1 + (Math.floor(i / 100) % 9)}-01`));
  const { rows, height } = layoutGrid(clips, 3, 390);
  assert.equal(rows.flatMap((r) => (r.kind === 'cells' ? r.clips : [])).length, 10_000);
  const seen = visibleRows(rows, height / 2, height / 2 + 2400);
  assert.ok(seen.length > 5 && seen.length < 25);
  assert.ok(seen[0]!.top + seen[0]!.height >= height / 2);
});
