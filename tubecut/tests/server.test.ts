import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp, parseRange } from '../server/app.ts';
import { UserError } from '../server/errors.ts';
import { runFfmpeg } from '../server/ffmpeg.ts';
import { ffmpegArgs } from '../server/formats.ts';
import { clipFilename, JobQueue, type JobDeps } from '../server/jobs.ts';
import { cachedExtractor, explain, type RawInfo } from '../server/youtube.ts';
import type { JobView } from '../shared/types.ts';

const ID = 'aqz-KE-bpKQ';
let dir: string;
let sample: string;

const raw = (extra: Partial<RawInfo> = {}): RawInfo => ({
  id: ID, title: '한글 제목: 테스트/1', channel: '채널', duration: 20, live_status: 'not_live',
  formats: [
    { format_id: 'v', url: sample, protocol: 'file', vcodec: 'avc1', acodec: 'mp4a', height: 180, width: 320, tbr: 100 },
  ],
  ...extra,
});

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tubecut-'));
  sample = path.join(dir, 'sample.mp4');
  // 키프레임이 10초마다 하나라, 정확히 자르지 않으면 첫 프레임이 크게 어긋난다.
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=20', '-f', 'lavfi', '-i', 'sine=440:d=20',
    '-c:v', 'libx264', '-g', '300', '-keyint_min', '300', '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', sample]);
});
after(() => fs.rm(dir, { recursive: true, force: true }));

async function setup(overrides: Partial<JobDeps> = {}) {
  const workDir = path.join(dir, `work-${Math.random()}`);
  const jobs = new JobQueue({
    extract: async () => raw({ formats: [{ ...raw().formats![0]!, protocol: 'https' }] }),
    run: async (args, _signal, onSeconds) => { onSeconds(1); await fs.writeFile(args.at(-1)!, '0123456789'); },
    requestSize: true, workDir, concurrency: 1, maxQueued: 2, maxClipSeconds: 15, fileTtlMs: 1000, minFreeBytes: 0, ...overrides,
  });
  await jobs.reset();
  const app = createApp({ extract: async () => raw(), jobs, distDir: dir, health: () => ({ ok: true }) });
  const post = (body: object, headers: Record<string, string> = { 'X-TubeCut': '1' }) =>
    app.request('/api/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const finish = async (jobId: string) => {
    for (let i = 0; i < 200; i += 1) {
      const view = jobs.get(jobId);
      if (['done', 'error', 'canceled'].includes(view.state)) return view;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error('timeout');
  };
  return { app, jobs, workDir, post, finish };
}

const frame = (file: string, at: number) =>
  execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=gte(t\\,${at - 0.001}),scale=80:45,format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-']);
const difference = (a: Buffer, b: Buffer) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / a.length;

test('정확히 자르기는 키프레임이 아닌 지점에서도 그 프레임부터 시작한다', async () => {
  const outFile = path.join(dir, 'cut.mp4');
  const seen: number[] = [];
  const args = ffmpegArgs({
    source: { video: raw().formats![0]!, audio: null }, start: 7.5, end: 12, output: 'mp4', mode: 'precise',
    title: '제목', comment: 'c', outFile, requestSize: false,
  });
  await runFfmpeg(args, new AbortController().signal, (s) => seen.push(s));
  const first = frame(outFile, 0);
  assert.ok(difference(first, frame(sample, 7.5)) < 2, '7.5초 프레임과 같아야 한다');
  assert.ok(difference(first, frame(sample, 7)) > 2, '비교가 프레임 차이를 구별해야 한다');
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', outFile]).toString());
  assert.deepEqual(probe.streams.map((s: { codec_type: string }) => s.codec_type), ['video', 'audio']);
  assert.ok(Math.abs(Number(probe.format.duration) - 4.5) < 0.1);
  assert.equal(probe.format.tags.title, '제목');
  assert.ok(seen.length > 0);
});

test('작업을 넣고 파일을 받는다', async () => {
  const { app, post, finish } = await setup();
  const response = await post({ url: `https://youtu.be/${ID}`, start: 5, end: null });
  assert.equal(response.status, 202);
  const { jobId } = await response.json() as JobView;
  const done = await finish(jobId);
  assert.equal(done.state, 'done');
  assert.equal(done.filename, '한글 제목 테스트 1 [0m05s-0m20s].mp4');

  const file = await app.request(`/api/jobs/${jobId}/file`);
  assert.equal(await file.text(), '0123456789');
  assert.match(file.headers.get('Content-Disposition')!, /^attachment; filename="clip.mp4"; filename\*=UTF-8''%ED%95%9C/);
  assert.equal(file.headers.get('Cache-Control'), 'private, no-store');

  const part = await app.request(`/api/jobs/${jobId}/file`, { headers: { Range: 'bytes=2-4' } });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), '234');
  assert.equal(part.headers.get('Content-Range'), 'bytes 2-4/10');
});

test('잘못된 요청과 다른 사이트의 요청을 거부한다', async () => {
  const { post, app } = await setup();
  const good = { url: ID, start: 1, end: 2 };
  assert.equal((await post(good, {})).status, 403);
  for (const bad of [{ ...good, url: 'http://192.168.0.1/' }, { ...good, start: -1 }, { ...good, start: '1' }, { ...good, output: 'exe' }, { ...good, mode: 'x' }, { ...good, height: 1.5 }]) {
    assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await app.request('/api/jobs/none')).status, 404);
  assert.equal((await app.request('/api/jobs/none/file')).status, 404);
});

test('구간이 영상을 벗어나거나 너무 길면 이유를 알려 준다', async () => {
  const { jobs, finish } = await setup();
  const base = { id: ID, output: 'mp4', mode: 'precise', height: 1080 } as const;
  const over = await finish((await jobs.create({ ...base, start: 30, end: null })).jobId);
  assert.match(over.error!, /영상 길이/);
  const long = await finish((await jobs.create({ ...base, start: null, end: null })).jobId);
  assert.match(long.error!, /까지 자를 수 있습니다/);
});

test('실패하면 새 주소로 한 번만 다시 한다', async () => {
  const fresh: boolean[] = [];
  let runs = 0;
  const { jobs, finish } = await setup({
    extract: async (_id, isFresh = false) => { fresh.push(isFresh); return raw({ formats: [{ ...raw().formats![0]!, protocol: 'https' }] }); },
    run: async (args) => { runs += 1; if (runs === 1) throw new Error('403'); await fs.writeFile(args.at(-1)!, 'x'); },
  });
  const view = await finish((await jobs.create({ id: ID, start: 1, end: 2, output: 'mp4', mode: 'precise', height: 1080 })).jobId);
  assert.equal(view.state, 'done');
  assert.deepEqual(fresh, [false, true]);
});

test('동시 실행 수를 지키고, 대기열이 차면 거부하고, 취소하면 다음 작업이 돈다', async () => {
  const running = new Set<string>();
  const { jobs, workDir } = await setup({
    run: (args, signal) => new Promise((_, reject) => {
      running.add(args.at(-1)!);
      signal.addEventListener('abort', () => { running.delete(args.at(-1)!); reject(new Error('abort')); });
    }),
  });
  const request = { id: ID, start: 1, end: 2, output: 'mp4', mode: 'precise', height: 1080 } as const;
  const first = await jobs.create(request);
  const second = await jobs.create(request);
  const third = await jobs.create(request);
  assert.equal(jobs.get(third.jobId).queuePosition, 2);
  await assert.rejects(jobs.create(request), (error: UserError) => error.status === 429);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual([...running], [path.join(workDir, first.jobId)]);
  await jobs.remove(first.jobId);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual([...running], [path.join(workDir, second.jobId)]);
  assert.equal(jobs.idle, false);
  await jobs.remove(second.jobId);
  await jobs.remove(third.jobId);
  assert.equal(jobs.idle, true);
});

test('보관 기간이 지난 파일을 지운다', async () => {
  const { jobs, workDir, finish } = await setup();
  const { jobId } = await jobs.create({ id: ID, start: 1, end: 2, output: 'mp4', mode: 'precise', height: 1080 });
  await finish(jobId);
  await jobs.sweep();
  assert.equal((await fs.readdir(workDir)).length, 1);
  await jobs.sweep(Date.now() + 2000);
  assert.equal((await fs.readdir(workDir)).length, 0);
  assert.throws(() => jobs.get(jobId), /보관 기간/);
});

test('정보 조회는 합쳐서 캐시하고 실패는 캐시하지 않는다', async () => {
  let calls = 0;
  const extract = cachedExtractor(async () => { calls += 1; if (calls === 1) throw new UserError('x'); return raw(); });
  await assert.rejects(extract(ID));
  await Promise.all([extract(ID), extract(ID)]);
  assert.equal(calls, 2);
  await extract(ID, true);
  assert.equal(calls, 3);
});

test('작은 부품들', () => {
  assert.deepEqual(parseRange('bytes=-3', 10), { from: 7, to: 9 });
  assert.deepEqual(parseRange('bytes=5-', 10), { from: 5, to: 9 });
  assert.equal(parseRange('bytes=10-', 10), 'invalid');
  assert.equal(parseRange('items=1-2', 10), null);
  assert.equal(clipFilename('///', 0, 61.5, 'mp3'), 'clip [0m00s-1m01.5s].mp3');
  assert.equal(clipFilename('a', 3723, 3724, 'mp4'), 'a [1h02m03s-1h02m04s].mp4');
  assert.match(explain('ERROR: Private video. Sign in').message, /비공개/);
  assert.equal(explain('boom').status, 503);
  assert.match(explain('ERROR: [youtube] AAAAAAAAAAA: This video is unavailable').message, /존재하지 않는/);
});
