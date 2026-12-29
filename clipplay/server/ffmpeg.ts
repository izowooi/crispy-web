import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.ts';

export interface Probe {
  duration: number;
  /** 회전을 반영한, 화면에 보이는 크기 */
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  hdr: boolean;
  /** 카메라가 적어 둔 촬영 날짜(KST, YYYY-MM-DD) */
  takenOn: string | null;
}

function run(bin: string, args: string[], signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], signal });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err = (err + chunk).slice(-2000)));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${bin} ${code}: ${err.trim()}`))));
  });
}

interface ProbeStream {
  codec_type: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  color_transfer?: string;
  duration?: string;
  disposition?: { attached_pic?: number };
  side_data_list?: { rotation?: number }[];
}

export async function probe(file: string): Promise<Probe> {
  const json = JSON.parse(
    await run(config.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]),
  ) as { streams: ProbeStream[]; format: { duration?: string; tags?: Record<string, string> } };
  const video = json.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!video?.width || !video.height) throw new Error('영상 트랙이 없습니다.');
  const rotation = Math.abs(video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0) % 180;
  const [num = 30, den = 1] = (video.avg_frame_rate ?? '30/1').split('/').map(Number);
  return {
    duration: Number(json.format.duration ?? video.duration ?? 0),
    width: rotation === 90 ? video.height : video.width,
    height: rotation === 90 ? video.width : video.height,
    fps: den ? num / den : 30,
    hasAudio: json.streams.some((s) => s.codec_type === 'audio'),
    hdr: video.color_transfer === 'smpte2084' || video.color_transfer === 'arib-std-b67',
    takenOn: takenDate(json.format.tags),
  };
}

export function takenDate(tags: Record<string, string> = {}): string | null {
  const raw = tags['com.apple.quicktime.creationdate'] ?? tags.creation_time;
  const at = raw ? Date.parse(raw) : NaN;
  // 일부 앱은 1904년이나 1970년을 적어 넣는다.
  if (!Number.isFinite(at) || at < Date.UTC(2000, 0, 1) || at > Date.now() + 86_400_000) return null;
  return new Date(at + 9 * 3_600_000).toISOString().slice(0, 10);
}

const TIERS = {
  hi: { short: 720, crf: 23, maxrate: '2800k', bufsize: '5600k', profile: 'high', level: '4.0', audio: '128k' },
  lo: { short: 480, crf: 25, maxrate: '1000k', bufsize: '2000k', profile: 'main', level: '3.1', audio: '96k' },
} as const;

/** 짧은 변을 short 이하로 줄인다. 키우지는 않는다. */
const scale = (short: number) =>
  `scale=w='if(lt(iw,ih),min(${short},iw),-2)':h='if(lt(iw,ih),-2,min(${short},ih))':flags=bicubic,` +
  'scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1';

const TONEMAP = 'zscale=t=linear:npl=100,tonemap=hable:desat=0,zscale=p=bt709:t=bt709:m=bt709:r=tv,';

export function renditionArgs(input: string, info: Probe, out: { hi: string; lo: string }): string[] {
  const pre = info.hdr ? TONEMAP : '';
  const fps = info.fps > 31 ? 'fps=30,' : '';
  const encode = (tier: 'hi' | 'lo', file: string) => {
    const t = TIERS[tier];
    return [
      '-map', `[${tier}]`, '-map', '0:a:0?',
      '-c:v', 'libx264', '-preset', 'medium', '-profile:v', t.profile, '-level', t.level, '-pix_fmt', 'yuv420p',
      '-crf', String(t.crf), '-maxrate', t.maxrate, '-bufsize', t.bufsize,
      // 2초마다 키프레임을 두면 탐색이 빠르고, 참조 프레임을 줄이면 구형 디코더의 메모리가 준다.
      '-g', '60', '-refs', '2',
      '-c:a', 'aac', '-b:a', t.audio, '-ac', '2', '-ar', '48000',
      '-map_metadata', '-1', '-movflags', '+faststart', '-f', 'mp4', file,
    ];
  };
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', input,
    '-filter_complex', `[0:v:0]${pre}${fps}format=yuv420p,split=2[a][b];[a]${scale(720)}[hi];[b]${scale(480)}[lo]`,
    ...encode('hi', out.hi), ...encode('lo', out.lo),
  ];
}

const jpeg = (input: string, width: number, quality: number, out: string, at?: number) => [
  '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
  ...(at === undefined ? [] : ['-ss', at.toFixed(2)]),
  '-i', input, '-frames:v', '1', '-vf', `scale='min(${width},iw)':-2`, '-q:v', String(quality), '-f', 'image2', out,
];

/** 완성된 폴더만 보이도록 임시 폴더에서 만든 뒤 바꿔 넣는다. */
export async function buildRenditions(input: string, outDir: string, customPoster?: string): Promise<Probe> {
  const info = await probe(input);
  const tmp = `${outDir}.tmp`;
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  try {
    await run(config.ffmpeg, renditionArgs(input, info, { hi: join(tmp, 'hi.mp4'), lo: join(tmp, 'lo.mp4') }));
    await buildPosters(join(tmp, 'hi.mp4'), tmp, info.duration, customPoster);
    await rm(outDir, { recursive: true, force: true });
    await rename(tmp, outDir);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  return info;
}

export async function buildPosters(video: string, dir: string, duration: number, custom?: string): Promise<void> {
  const useCustom = custom !== undefined && existsSync(custom);
  const at = useCustom ? undefined : Math.min(1, duration / 2);
  const source = useCustom ? custom : video;
  await run(config.ffmpeg, jpeg(source, 720, 6, join(dir, 'poster.jpg'), at));
  await run(config.ffmpeg, jpeg(join(dir, 'poster.jpg'), 320, 6, join(dir, 'thumb.jpg')));
}

export async function posterAt(video: string, dir: string, seconds: number): Promise<void> {
  await run(config.ffmpeg, jpeg(video, 720, 6, join(dir, 'poster.jpg'), Math.max(0, seconds)));
  await run(config.ffmpeg, jpeg(join(dir, 'poster.jpg'), 320, 6, join(dir, 'thumb.jpg')));
}
