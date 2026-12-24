import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ffmpegArgs, listQualities, pickSource, type RawFormat } from '../server/formats.ts';

const f = (format_id: string, extra: Partial<RawFormat>): RawFormat =>
  ({ format_id, url: `https://cdn/${format_id}`, protocol: 'https', vcodec: 'none', acodec: 'none', ...extra });

const formats = [
  f('140', { acodec: 'mp4a.40.2', audio_channels: 2, tbr: 129, language_preference: 10 }),
  f('258', { acodec: 'mp4a.40.2', audio_channels: 6, tbr: 388, language_preference: 10 }),
  f('251', { acodec: 'opus', audio_channels: 2, tbr: 140, language_preference: 10 }),
  f('140-dub', { acodec: 'mp4a.40.2', audio_channels: 2, tbr: 130, language_preference: -1 }),
  f('18', { vcodec: 'avc1.42001E', acodec: 'mp4a.40.2', width: 640, height: 360, fps: 30, tbr: 379, format_note: '360p' }),
  f('134', { vcodec: 'avc1.4D401E', width: 640, height: 360, fps: 30, tbr: 250, format_note: '360p, mp4_dash' }),
  f('136', { vcodec: 'avc1.4D401F', width: 1280, height: 720, fps: 30, tbr: 1195, format_note: '720p, mp4_dash' }),
  f('298', { vcodec: 'avc1.4D4020', width: 1280, height: 720, fps: 60, tbr: 2017, format_note: '720p60' }),
  f('312', { vcodec: 'avc1.64002A', width: 1920, height: 1080, fps: 60, tbr: 7206, protocol: 'm3u8_native' }),
  f('299', { vcodec: 'avc1.64002A', width: 1920, height: 1080, fps: 60, tbr: 3558, format_note: '1080p60' }),
  f('399', { vcodec: 'av01.0.09M.08', width: 1920, height: 1080, fps: 60, tbr: 1713, format_note: '1080p60' }),
  f('315', { vcodec: 'vp9', width: 3840, height: 2160, fps: 60, tbr: 18518, format_note: '2160p60' }),
  f('401', { vcodec: 'av01.0.13M.08', width: 3840, height: 2160, fps: 60, tbr: 8844, format_note: '2160p60' }),
  f('701', { vcodec: 'av01.0.13M.10', width: 3840, height: 2160, fps: 60, tbr: 9999, format_note: '2160p60 HDR', dynamic_range: 'HDR10' }),
];

test('화질 목록은 높은 순이고 화질마다 하나다', () => {
  assert.deepEqual(listQualities(formats).map((q) => [q.label, q.codec]), [
    ['2160p60', 'av1'], ['1080p60', 'h264'], ['720p60', 'h264'], ['360p', 'h264'],
  ]);
});

test('H.264와 원어 스테레오 AAC를 고르고, 없는 화질은 바로 아래로 내린다', () => {
  const ids = (height: number) => {
    const source = pickSource(formats, 'mp4', height)!;
    return [source.video?.format_id, source.audio?.format_id];
  };
  assert.deepEqual(ids(1080), ['299', '140']);
  assert.deepEqual(ids(1440), ['299', '140']);
  assert.deepEqual(ids(2160), ['401', '140']);
  assert.deepEqual(ids(100), ['134', '140']);
});

test('세로 영상은 짧은 변이 화질이다', () => {
  const short = [f('137', { vcodec: 'avc1', width: 1080, height: 1920, fps: 30, tbr: 3000 })];
  assert.equal(listQualities(short)[0]!.label, '1080p');
});

test('분리된 스트림이 없으면 합쳐진 스트림을 쓴다', () => {
  const only = formats.filter((x) => x.format_id === '18');
  assert.deepEqual(pickSource(only, 'mp4', 1080), { video: only[0], audio: null });
  assert.deepEqual(pickSource(only, 'mp3', 1080), { video: null, audio: only[0] });
  assert.equal(pickSource([], 'mp4', 1080), null);
});

test('음성만 받을 때 영상 스트림을 열지 않는다', () => {
  const args = ffmpegArgs({
    source: pickSource(formats, 'mp3', 1080)!, start: 1, end: 2, output: 'mp3', mode: 'precise',
    title: 't', comment: 'c', outFile: '/tmp/x', requestSize: true,
  });
  assert.deepEqual(args.filter((a) => a.startsWith('https://cdn')), ['https://cdn/140']);
  assert.ok(args.includes('-request_size'));
});
