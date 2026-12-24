import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatTime, parseTime, resolveRange } from '../shared/time.ts';
import { parseYouTubeUrl } from '../shared/youtube-url.ts';

test('시간 입력을 초로 읽는다', () => {
  for (const [input, expected] of [
    ['', null], ['  ', null], ['83', 83], ['1:23', 83], ['01:02:03.5', 3723.5], ['0:00', 0], ['90.25', 90.25],
    ['1h2m3s', 3723], ['83s', 83], ['2m', 120], ['125:10', 7510],
  ] as const) assert.equal(parseTime(input), expected, input);
  for (const bad of ['abc', '1:75', '1:2:3:4', '-5', '1:', '1:60:00']) assert.ok(Number.isNaN(parseTime(bad)), bad);
});

test('초를 시간으로 쓰고 다시 읽으면 같다', () => {
  assert.equal(formatTime(83.5), '1:23.5');
  assert.equal(formatTime(3723), '1:02:03');
  assert.equal(formatTime(59.9996), '1:00');
  for (const value of [0, 0.1, 59.999, 60, 3599.95, 7322.007]) assert.equal(parseTime(formatTime(value)), value);
});

test('시작만, 끝만, 둘 다 넣은 구간을 확정한다', () => {
  assert.deepEqual(resolveRange(10, null, 100), { start: 10, end: 100 });
  assert.deepEqual(resolveRange(null, 20, 100), { start: 0, end: 20 });
  assert.deepEqual(resolveRange(10, 20, 100), { start: 10, end: 20 });
  assert.deepEqual(resolveRange(null, null, 100), { start: 0, end: 100 });
  assert.deepEqual(resolveRange(10, 500, 100), { start: 10, end: 100 });
  for (const [start, end] of [[20, 10], [10, 10], [100, null], [NaN, null], [null, NaN], [null, 0]] as const) {
    assert.ok('error' in resolveRange(start, end, 100), `${start}-${end}`);
  }
});

test('유튜브 주소에서 ID와 시간을 꺼낸다', () => {
  const id = 'aqz-KE-bpKQ';
  for (const url of [
    id, `https://www.youtube.com/watch?v=${id}`, `youtube.com/watch?app=desktop&v=${id}&list=PL1`, `https://youtu.be/${id}?si=x`,
    `https://m.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}`, `https://www.youtube.com/embed/${id}`,
    `https://music.youtube.com/watch?v=${id}`,
  ]) assert.equal(parseYouTubeUrl(url)?.id, id, url);
  assert.deepEqual(parseYouTubeUrl(`https://youtu.be/${id}?t=1m5s`), { id, start: 65, end: null });
  assert.deepEqual(parseYouTubeUrl(`https://www.youtube.com/embed/${id}?start=10&end=20`), { id, start: 10, end: 20 });
});

test('유튜브가 아닌 주소는 거부한다', () => {
  for (const url of [
    '', 'hello', 'https://example.com/watch?v=aqz-KE-bpKQ', 'http://192.168.0.1/', 'https://youtube.com.evil.com/watch?v=aqz-KE-bpKQ',
    'https://evil.com/youtu.be/aqz-KE-bpKQ', 'file:///etc/passwd', 'https://www.youtube.com/@channel', 'https://youtu.be/--exec',
  ]) assert.equal(parseYouTubeUrl(url), null, url);
});
