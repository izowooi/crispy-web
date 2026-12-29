import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, test } from 'node:test';
import type { Hono } from 'hono';
import type { DatabaseSync } from 'node:sqlite';
import type { Boot } from '../shared/boot.ts';
import type { Clip } from '../shared/types.ts';
import { createApp } from '../server/app.ts';
import { createAuth, createLimiter, hashPassword } from '../server/auth.ts';
import { openDb } from '../server/db.ts';
import { probe, takenDate } from '../server/ffmpeg.ts';
import { parseRange } from '../server/media.ts';
import { renderPage } from '../server/page.ts';
import { TranscodeQueue } from '../server/queue.ts';
import { parseBatch } from '../server/telemetry.ts';
import { Uploads } from '../server/uploads.ts';
import { DEFAULT_TUNING } from '../shared/tuning.ts';
import { makeVideo, tempDir } from './helpers.ts';

const PASSWORD = 'correct horse';
const dir = tempDir();
const dirs = { dist: join(dir, 'dist'), originals: join(dir, 'originals'), renditions: join(dir, 'renditions'), insights: join(dir, 'insights') };
let db: DatabaseSync;
let app: Hono;
let queue: TranscodeQueue;
let cookie = '';
const X = { 'X-Clip': '1' };
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { ...X, 'Content-Type': 'application/json', ...headers } });

function addClip(id: string, isPublic: boolean): void {
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO clips (id, title, original, duration, width, height, filming_date, is_public, status, rev, created_at, updated_at)
    VALUES (?, ?, 'x.mp4', 5, 720, 1280, '2026-01-02', ?, 'ready', 1, ?, ?)`).run(id, `제목 ${id}`, isPublic ? 1 : 0, now, now);
  mkdirSync(join(dirs.renditions, id), { recursive: true });
  for (const file of ['hi.mp4', 'lo.mp4', 'poster.jpg', 'thumb.jpg']) writeFileSync(join(dirs.renditions, id, file), '0123456789');
}

before(async () => {
  for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true });
  writeFileSync(join(dirs.dist, 'index.html'), '<!doctype html><meta name="build" content="t1"><!--head--><div id="root"></div>');
  db = openDb(':memory:');
  queue = new TranscodeQueue({ db, originals: dirs.originals, renditions: dirs.renditions });
  app = createApp({
    db, queue, dirs, publicUrl: 'https://clip.test', firebase: null, uploads: new Uploads(join(dir, 'incoming'), 50 * 1024 * 1024),
    auth: createAuth({ passwordHash: hashPassword(PASSWORD), sessionSecret: 's'.repeat(32) }),
  });
  addClip('public-1', true);
  addClip('secret-1', false);
  const res = await post('/api/login', { password: PASSWORD });
  assert.equal(res.status, 200);
  const header = res.headers.get('Set-Cookie') ?? '';
  assert.match(header, /HttpOnly/);
  assert.match(header, /Secure/);
  cookie = header.split(';')[0]!;
});

test('Range 해석', () => {
  assert.deepEqual(parseRange('bytes=0-1', 10), { from: 0, to: 1 });
  assert.deepEqual(parseRange('bytes=5-', 10), { from: 5, to: 9 });
  assert.deepEqual(parseRange('bytes=-3', 10), { from: 7, to: 9 });
  assert.equal(parseRange('bytes=20-30', 10), 'invalid');
  assert.equal(parseRange('nonsense', 10), null);
});

test('영상은 206으로 나눠 보내고 공개본만 캐시한다', async () => {
  const res = await app.request('/m/public-1/hi.mp4?v=1', { headers: { Range: 'bytes=2-4' } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('Content-Range'), 'bytes 2-4/10');
  assert.equal(await res.text(), '234');
  assert.match(res.headers.get('Cache-Control') ?? '', /immutable/);
  const stale = await app.request('/m/public-1/hi.mp4?v=99');
  assert.match(stale.headers.get('Cache-Control') ?? '', /no-store/);
});

test('비공개 영상은 목록, 파일, 공유 화면, 좋아요 어디에서도 드러나지 않는다', async () => {
  const boot = (await (await app.request('/api/boot')).json()) as Boot;
  assert.deepEqual(boot.clips.map((c) => c.id), ['public-1']);
  for (const file of ['hi.mp4', 'poster.jpg']) assert.equal((await app.request(`/m/secret-1/${file}?v=1`)).status, 404);
  const page = await app.request('/c/secret-1');
  assert.equal(page.status, 404);
  assert.doesNotMatch(await page.text(), /secret-1/);
  assert.equal((await post('/api/clips/secret-1/like', { device: 'device-1', on: true })).status, 404);

  const mine = await app.request('/m/secret-1/hi.mp4?v=1', { headers: { Cookie: cookie } });
  assert.equal(mine.status, 200);
  assert.match(mine.headers.get('Cache-Control') ?? '', /private, no-store/);
});

test('미디어 폴더 밖의 파일은 읽지 못한다', async () => {
  for (const path of ['/m/public-1/..%2F..%2Fclip.db', '/m/..%2F..%2Foriginals/hi.mp4', '/m/public-1/__proto__']) {
    assert.equal((await app.request(path)).status, 404, path);
  }
});

test('암호 없이는 고칠 수 없고 다른 사이트의 요청도 막는다', async () => {
  assert.equal((await post('/api/admin/uploads', { size: 1 })).status, 401);
  assert.equal((await app.request('/api/admin/clips/public-1', { method: 'DELETE', headers: X })).status, 401);
  assert.equal((await app.request('/api/admin/clips/public-1', { method: 'DELETE', headers: { Cookie: cookie } })).status, 403);
  assert.equal((await post('/api/login', { password: 'wrong' })).status, 401);
  const forged = `clip_session=${Date.now() + 1e9}.AAAA`;
  assert.equal((await post('/api/admin/uploads', { size: 1 }, { Cookie: forged })).status, 401);
});

test('암호를 바꾸면 예전 로그인이 풀린다', () => {
  const secret = 's'.repeat(32);
  const old = createAuth({ passwordHash: hashPassword('first-one'), sessionSecret: secret });
  const next = createAuth({ passwordHash: hashPassword('second-one'), sessionSecret: secret });
  const token = old.issue();
  assert.equal(old.check(token), true);
  assert.equal(next.check(token), false);
  assert.equal(old.check(token, Date.now() + 100 * 86_400_000), false);
  assert.equal(createAuth({ passwordHash: '', sessionSecret: secret }).check(token), false);
});

test('로그인 시도는 횟수를 센다', () => {
  const limit = createLimiter(2, 1000);
  limit.hit('a', 0);
  assert.equal(limit.blocked('a', 0), false);
  limit.hit('a', 0);
  assert.equal(limit.blocked('a', 0), true);
  assert.equal(limit.blocked('b', 0), false);
  assert.equal(limit.blocked('a', 1500), false);
});

test('올리기: 끊긴 뒤 이어 올리고, 변환해서, 표지를 만든다', async () => {
  const file = join(dir, 'IMG_0001.MOV');
  makeVideo(file, { size: '1920x1080', tags: ['creation_time=2024-07-05T16:30:00Z'] });
  const bytes = readFileSync(file);
  const auth = { ...X, Cookie: cookie };
  const { id } = (await (await post('/api/admin/uploads', { size: bytes.length }, { Cookie: cookie })).json()) as { id: string };
  const put = (offset: number, body: Uint8Array<ArrayBuffer>) => app.request(`/api/admin/uploads/${id}?offset=${offset}`, { method: 'PUT', body, headers: auth });
  const half = Math.floor(bytes.length / 2);
  assert.equal((await put(0, new Uint8Array(bytes.subarray(0, half)))).status, 200);
  assert.equal((await post(`/api/admin/uploads/${id}/finish`, { title: '덜 올림' }, { Cookie: cookie })).status, 409);
  assert.equal((await put(bytes.length, new Uint8Array(1))).status, 409);
  const { received } = (await (await app.request(`/api/admin/uploads/${id}`, { headers: auth })).json()) as { received: number };
  assert.equal(received, half);
  // 받던 조각이 끊겨 다시 보내는 경우: 앞자리부터 덮어쓴다.
  assert.equal((await put(half - 10, new Uint8Array(bytes.subarray(half - 10)))).status, 200);

  const res = await post(`/api/admin/uploads/${id}/finish`, { title: '여름 <b>', name: 'IMG_0001.MOV', posterAt: 1.5 }, { Cookie: cookie });
  assert.equal(res.status, 201);
  const clip = (await res.json()) as Clip;
  assert.equal(clip.filmingDate, '2024-07-06', '촬영 시각을 한국 날짜로 읽는다');
  assert.equal(((await (await app.request('/api/boot')).json()) as Boot).clips.some((c) => c.id === clip.id), false, '변환 전에는 보이지 않는다');
  await queue.kick();
  const ready = ((await (await app.request('/api/boot')).json()) as Boot).clips.find((c) => c.id === clip.id)!;
  assert.equal(ready.status, 'ready');
  assert.deepEqual([ready.width, ready.height], [1920, 1080]);
  const hi = await probe(join(dirs.renditions, clip.id, 'hi.mp4'));
  assert.deepEqual([hi.width, hi.height], [1280, 720]);
  const lo = await probe(join(dirs.renditions, clip.id, 'lo.mp4'));
  assert.equal(lo.height, 480);
  const head = readFileSync(join(dirs.renditions, clip.id, 'hi.mp4'));
  assert.ok(head.indexOf('moov') < head.indexOf('mdat'), '앞부분만 받아도 재생을 시작할 수 있어야 한다');
  assert.ok(statSync(join(dirs.renditions, clip.id, 'thumb.jpg')).size < 60_000);

  const page = await (await app.request(`/c/${clip.id}`)).text();
  assert.match(page, /og:image" content="https:\/\/clip\.test\/m\//);
  assert.doesNotMatch(page, /여름 <b>/);

  assert.equal((await app.request(`/api/admin/clips/${clip.id}`, { method: 'DELETE', headers: auth })).status, 204);
  assert.equal((await app.request(`/m/${clip.id}/hi.mp4?v=1`)).status, 404);
  assert.equal((await post(`/api/admin/clips/${clip.id}/restore`, {}, { Cookie: cookie })).status, 200);
});

test('영상이 아닌 파일은 받지 않고, 소리 없는 영상은 받는다', async () => {
  const send = async (bytes: Uint8Array<ArrayBuffer>, title: string) => {
    const { id } = (await (await post('/api/admin/uploads', { size: bytes.length }, { Cookie: cookie })).json()) as { id: string };
    await app.request(`/api/admin/uploads/${id}?offset=0`, { method: 'PUT', body: bytes, headers: { ...X, Cookie: cookie } });
    return post(`/api/admin/uploads/${id}/finish`, { title, name: 'a.mp4', fallbackDate: '2025-05-05' }, { Cookie: cookie });
  };
  assert.equal((await send(new TextEncoder().encode('not a video'), '가짜')).status, 415);
  const silent = join(dir, 'silent.mp4');
  makeVideo(silent, { audio: false, seconds: 1 });
  const res = await send(new Uint8Array(readFileSync(silent)), '조용한 영상');
  assert.equal(res.status, 201);
  assert.equal(((await res.json()) as Clip).filmingDate, '2025-05-05');
  await queue.kick();
  assert.equal(((await (await app.request('/api/boot')).json()) as Boot).clips.find((c) => c.title === '조용한 영상')?.hasAudio, false);
});

test('비공개로 바꾸면 주소의 판 번호가 올라간다', async () => {
  const patch = (body: unknown) => app.request('/api/admin/clips/public-1', { method: 'PATCH', body: JSON.stringify(body), headers: { ...X, Cookie: cookie } });
  assert.equal(((await (await patch({ title: '새 제목' })).json()) as Clip).rev, 1);
  assert.equal(((await (await patch({ isPublic: false })).json()) as Clip).rev, 2);
  assert.equal((await app.request('/m/public-1/hi.mp4?v=1')).status, 404);
  await patch({ isPublic: true });
  assert.equal((await patch({ title: '  ' })).status, 400);
  assert.equal((await patch({ filmingDate: '2026-99-99' })).status, 400);
});

test('좋아요는 기기마다 한 번만 센다', async () => {
  const like = async (device: string, on: boolean) => ((await (await post('/api/clips/public-1/like', { device, on })).json()) as { likes: number }).likes;
  assert.equal(await like('device-a', true), 1);
  assert.equal(await like('device-a', true), 1);
  assert.equal(await like('device-b', true), 2);
  assert.equal(await like('device-a', false), 1);
});

test('통계는 아는 모양만 받고 개인정보와 긴 값을 지운다', async () => {
  const batch = parseBatch({
    session: 'session-1', device: 'device-1', klass: 'ios', build: 'b', events: [
      { type: 'error', at: 1, data: { message: 'fail for a@b.com ?token=abc&x=1', stack: 'x'.repeat(5000), nested: { a: 1 }, 'bad key': 1 } },
      { type: 'hack', at: 1, data: {} },
    ],
  })!;
  assert.equal(batch.events.length, 1);
  const { data, at } = batch.events[0]!;
  assert.equal(data.message, 'fail for <email> ?token=<redacted>&x=1');
  assert.equal(String(data.stack).length, 1500);
  assert.deepEqual(Object.keys(data), ['message', 'stack']);
  assert.ok(Date.now() - at < 1000, '터무니없는 시각은 받은 시각으로 바꾼다');
  assert.equal(parseBatch({ session: 'session-1', device: 'device-1', klass: '<script>', events: [] }), null);
  assert.equal((await app.request('/api/t', { method: 'POST', body: '{' })).status, 400);
  assert.equal((await app.request('/api/t', { method: 'POST', body: 'x'.repeat(70_000) })).status, 413);
});

test('HTML에 넣는 데이터가 태그를 끝내지 못한다', () => {
  const clip = { id: 'c1', title: '</script><script>alert(1)</script>$&', emoji: '🎬', description: '', rev: 1 } as Clip;
  const html = renderPage('<!--head-->', { clips: [clip], admin: false, tuning: DEFAULT_TUNING, build: 'b', firebase: null }, 'https://x', clip);
  assert.equal(html.match(/<\/script>/g)?.length, 1);
  assert.doesNotMatch(html, /<script>alert/);
});

test('이상한 촬영 시각은 버린다', () => {
  assert.equal(takenDate({ creation_time: '1970-01-01T00:00:00Z' }), null);
  assert.equal(takenDate({ 'com.apple.quicktime.creationdate': '2025-12-31T23:30:00+0900', creation_time: '2020-01-01T00:00:00Z' }), '2025-12-31');
  assert.equal(takenDate(), null);
});

test('보안 헤더와 예전 공유 주소', async () => {
  const res = await app.request('/');
  assert.match(res.headers.get('Content-Security-Policy') ?? '', /script-src 'self'/);
  assert.match(res.headers.get('X-Robots-Tag') ?? '', /noindex/);
  const old = await app.request('/clip/public-1');
  assert.equal(old.status, 301);
  assert.equal(old.headers.get('Location'), '/c/public-1');
});
