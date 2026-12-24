import type { CutMode, Output, Quality } from '../shared/types.ts';

/** yt-dlp info JSON의 formats 항목 중 쓰는 필드만. */
export interface RawFormat {
  format_id: string;
  url: string;
  protocol: string;
  vcodec?: string | null;
  acodec?: string | null;
  width?: number | null;
  height?: number | null;
  fps?: number | null;
  tbr?: number | null;
  format_note?: string | null;
  dynamic_range?: string | null;
  audio_channels?: number | null;
  language_preference?: number | null;
  has_drm?: boolean | null;
  http_headers?: Record<string, string>;
}

export interface Source {
  video: RawFormat | null;
  audio: RawFormat | null;
}

const hasVideo = (f: RawFormat) => !!f.vcodec && f.vcodec !== 'none';
const hasAudio = (f: RawFormat) => !!f.acodec && f.acodec !== 'none';

export function codecOf(f: RawFormat): Quality['codec'] | null {
  const codec = f.vcodec ?? '';
  if (codec.startsWith('avc1')) return 'h264';
  if (codec.startsWith('av01')) return 'av1';
  if (/^vp0?9/.test(codec)) return 'vp9';
  return null;
}

/** 유튜브가 부르는 화질 숫자. 세로 영상과 울트라와이드는 height와 다르다. */
export function qualityHeight(f: RawFormat): number {
  const note = f.format_note?.match(/(\d{3,4})p/);
  if (note) return Number(note[1]);
  return Math.min(f.width ?? Infinity, f.height ?? Infinity);
}

const CODEC_RANK = { h264: 0, av1: 1, vp9: 2 };

function compare(...pairs: [number, number][]): number {
  for (const [a, b] of pairs) if (a !== b) return a - b;
  return 0;
}

/** 화질별 최선의 영상 스트림. 직접 https > HLS, 높은 fps > H.264 > AV1 > VP9 순. */
export function videoByHeight(formats: RawFormat[]): Map<number, RawFormat> {
  const usable = formats.filter(
    (f) => hasVideo(f) && codecOf(f) && !f.has_drm && /^(https|m3u8)/.test(f.protocol) &&
      (f.dynamic_range ?? 'SDR') === 'SDR' && Number.isFinite(qualityHeight(f)),
  );
  usable.sort((a, b) => compare(
    [a.protocol === 'https' ? 0 : 1, b.protocol === 'https' ? 0 : 1],
    [hasAudio(a) ? 1 : 0, hasAudio(b) ? 1 : 0],
    [-(a.fps ?? 0), -(b.fps ?? 0)],
    [CODEC_RANK[codecOf(a)!], CODEC_RANK[codecOf(b)!]],
    [-(a.tbr ?? 0), -(b.tbr ?? 0)],
  ));
  const best = new Map<number, RawFormat>();
  for (const f of usable) if (!best.has(qualityHeight(f))) best.set(qualityHeight(f), f);
  return best;
}

/** 원래 언어의 스테레오 AAC를 우선한다. 5.1 트랙은 기기에 따라 소리가 작거나 안 난다. */
export function bestAudio(formats: RawFormat[]): RawFormat | null {
  const usable = formats.filter((f) => hasAudio(f) && !hasVideo(f) && !f.has_drm && f.protocol === 'https');
  usable.sort((a, b) => compare(
    [-(a.language_preference ?? -1), -(b.language_preference ?? -1)],
    [(a.audio_channels ?? 2) > 2 ? 1 : 0, (b.audio_channels ?? 2) > 2 ? 1 : 0],
    [a.acodec!.startsWith('mp4a') ? 0 : 1, b.acodec!.startsWith('mp4a') ? 0 : 1],
    [-(a.tbr ?? 0), -(b.tbr ?? 0)],
  ));
  return usable[0] ?? null;
}

export function listQualities(formats: RawFormat[]): Quality[] {
  const audioKbps = bestAudio(formats)?.tbr ?? 0;
  return [...videoByHeight(formats)]
    .sort(([a], [b]) => b - a)
    .map(([height, f]) => ({
      height,
      label: `${height}p${(f.fps ?? 0) > 32 ? Math.round(f.fps!) : ''}`,
      codec: codecOf(f)!,
      kbps: Math.round((f.tbr ?? 0) + audioKbps),
    }));
}

export function pickSource(formats: RawFormat[], output: Output, height: number): Source | null {
  const audio = bestAudio(formats);
  const videos = videoByHeight(formats);
  if (output !== 'mp4') {
    // 음성 전용 스트림이 없으면 영상에 섞인 음성을 쓴다.
    const source = audio ?? formats.find((f) => hasAudio(f) && f.protocol === 'https' && !f.has_drm) ?? null;
    return source && { video: null, audio: source };
  }
  const heights = [...videos.keys()].sort((a, b) => b - a);
  const chosen = heights.find((h) => h <= height) ?? heights.at(-1);
  if (chosen === undefined) return null;
  const video = videos.get(chosen)!;
  return { video, audio: hasAudio(video) ? null : audio };
}

export interface CutPlan {
  source: Source;
  start: number;
  end: number;
  output: Output;
  mode: CutMode;
  title: string;
  comment: string;
  outFile: string;
  /** ffmpeg 8.1 이상의 http -request_size 지원 여부 */
  requestSize: boolean;
}

function inputArgs(f: RawFormat, plan: CutPlan): string[] {
  const args: string[] = [];
  if (f.protocol === 'https') {
    // 유튜브는 끝이 열린 요청을 재생 속도 수준으로 늦춘다. 10MB씩 나눠 받으면 제한이 걸리지 않는다.
    if (plan.requestSize) args.push('-request_size', String(10 * 1024 * 1024));
    args.push('-reconnect', '1', '-reconnect_on_network_error', '1', '-reconnect_delay_max', '5', '-rw_timeout', '20000000');
  }
  const agent = f.http_headers?.['User-Agent'];
  if (agent) args.push('-user_agent', agent);
  return [...args, '-ss', plan.start.toFixed(3), '-t', (plan.end - plan.start).toFixed(3), '-i', f.url];
}

export function ffmpegArgs(plan: CutPlan): string[] {
  const { video, audio } = plan.source;
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats'];
  if (video) args.push(...inputArgs(video, plan));
  if (audio) args.push(...inputArgs(audio, plan));

  if (plan.output === 'mp4') {
    args.push('-map', '0:v:0', '-map', audio ? '1:a:0' : '0:a:0?');
    if (plan.mode === 'copy') args.push('-c', 'copy');
    else {
      args.push(
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k', '-ac', '2',
      );
    }
    args.push('-movflags', '+faststart');
  } else {
    args.push('-map', '0:a:0', '-vn', '-ac', '2');
    if (plan.output === 'mp3') args.push('-c:a', 'libmp3lame', '-q:a', '0', '-id3v2_version', '3');
    else args.push('-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart');
  }
  return [
    ...args, '-map_metadata', '-1', '-map_chapters', '-1',
    '-metadata', `title=${plan.title}`, '-metadata', `comment=${plan.comment}`,
    '-f', plan.output === 'm4a' ? 'ipod' : plan.output, plan.outFile,
  ];
}
