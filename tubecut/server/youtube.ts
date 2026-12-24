import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { VideoInfo } from '../shared/types.ts';
import { watchUrl } from '../shared/youtube-url.ts';
import { config } from './config.ts';
import { UserError } from './errors.ts';
import { listQualities, type RawFormat } from './formats.ts';

const run = promisify(execFile);

export interface RawInfo {
  id: string;
  title: string;
  channel?: string | null;
  uploader?: string | null;
  duration?: number | null;
  live_status?: string | null;
  formats?: RawFormat[];
  chapters?: { title?: string; start_time: number; end_time: number }[] | null;
}

export type Extractor = (id: string, fresh?: boolean) => Promise<RawInfo>;

const MESSAGES: [RegExp, string][] = [
  [/private video/i, '비공개 영상이라 받을 수 없습니다.'],
  [/confirm your age|age.restricted/i, '연령 제한 영상이라 받을 수 없습니다.'],
  [/members.only|join this channel/i, '채널 멤버십 전용 영상이라 받을 수 없습니다.'],
  [/not available in your country|geo.?restrict/i, '이 지역에서 볼 수 없는 영상입니다.'],
  [/premieres in|live event will begin/i, '아직 공개되지 않은 영상입니다.'],
  [/not a bot|too many requests|HTTP Error 429/i, '유튜브가 요청을 잠시 막았습니다. 몇 분 뒤 다시 시도하세요.'],
  [/drm/i, 'DRM으로 보호된 영상이라 받을 수 없습니다.'],
  [/video (is )?unavailable|removed|terminated|does not exist/i, '삭제됐거나 존재하지 않는 영상입니다.'],
];

export function explain(stderr: string): UserError {
  const hit = MESSAGES.find(([pattern]) => pattern.test(stderr));
  return hit
    ? new UserError(hit[1], 422)
    : new UserError('유튜브에서 영상 정보를 가져오지 못했습니다. 잠시 뒤 다시 시도하세요.', 503);
}

async function extract(id: string): Promise<RawInfo> {
  try {
    const { stdout } = await run(
      config.python,
      ['-m', 'yt_dlp', '--ignore-config', '--no-playlist', '--no-warnings', '--socket-timeout', '15',
        '--js-runtimes', `node:${process.execPath}`, '-J', watchUrl(id)],
      { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 },
    );
    return JSON.parse(stdout) as RawInfo;
  } catch (error) {
    const stderr = String((error as { stderr?: string }).stderr || error);
    console.error(`[yt-dlp] ${id}: ${stderr.trim().slice(-500)}`);
    throw explain(stderr);
  }
}

const CACHE_MS = 30 * 60_000;
const MAX_CACHED = 50;

/** 정보 조회 결과를 30분 재사용하고, 같은 영상의 동시 요청은 하나로 합친다. */
export function cachedExtractor(source: (id: string) => Promise<RawInfo> = extract): Extractor {
  const cache = new Map<string, { at: number; info: Promise<RawInfo> }>();
  return (id, fresh = false) => {
    const hit = cache.get(id);
    if (hit && !fresh && Date.now() - hit.at < CACHE_MS) return hit.info;
    const entry = { at: Date.now(), info: source(id) };
    cache.delete(id);
    cache.set(id, entry);
    entry.info.catch(() => { if (cache.get(id) === entry) cache.delete(id); });
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
    return entry.info;
  };
}

export function assertCuttable(raw: RawInfo): number {
  if (raw.live_status === 'is_live' || raw.live_status === 'is_upcoming' || raw.live_status === 'post_live') {
    throw new UserError('진행 중이거나 막 끝난 라이브는 자를 수 없습니다. 다시보기가 올라온 뒤 시도하세요.', 422);
  }
  if (!raw.duration) throw new UserError('영상 길이를 알 수 없어 자를 수 없습니다.', 422);
  return raw.duration;
}

export function toVideoInfo(raw: RawInfo): VideoInfo {
  const duration = assertCuttable(raw);
  return {
    id: raw.id,
    title: raw.title,
    channel: raw.channel ?? raw.uploader ?? '',
    duration,
    thumbnail: `https://i.ytimg.com/vi/${raw.id}/hqdefault.jpg`,
    qualities: listQualities(raw.formats ?? []),
    chapters: (raw.chapters ?? []).map((c) => ({ title: c.title ?? '', start: c.start_time, end: Math.min(c.end_time, duration) })),
  };
}

/** 유튜브가 바뀌면 옛 yt-dlp는 곧 멈춘다. 새 버전은 다음 호출부터 바로 쓰인다. */
export async function updateYtDlp(): Promise<string> {
  await run(config.python, ['-m', 'pip', 'install', '-q', '-U', 'yt-dlp[default]'], { timeout: 300_000 });
  return ytDlpVersion();
}

export async function ytDlpVersion(): Promise<string> {
  const { stdout } = await run(config.python, ['-m', 'yt_dlp', '--version'], { timeout: 30_000 });
  return stdout.trim();
}
