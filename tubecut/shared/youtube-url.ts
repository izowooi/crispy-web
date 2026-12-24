import { parseTime } from './time.ts';

export interface ParsedUrl {
  id: string;
  start: number | null;
  end: number | null;
}

const ID = /^[\w-]{11}$/;
const HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be', 'www.youtu.be',
]);

/** 유튜브 주소에서 영상 ID와 시간 표시(t, start, end)만 꺼낸다. 유튜브가 아니면 null. */
export function parseYouTubeUrl(input: string): ParsedUrl | null {
  const text = input.trim();
  if (ID.test(text)) return { id: text, start: null, end: null };

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!HOSTS.has(url.hostname)) return null;

  const segments = url.pathname.split('/').filter(Boolean);
  let id: string | null | undefined;
  if (url.hostname.endsWith('youtu.be')) id = segments[0];
  else if (segments[0] === 'watch') id = url.searchParams.get('v');
  else if (['shorts', 'live', 'embed', 'v'].includes(segments[0] ?? '')) id = segments[1];
  if (!id || !ID.test(id)) return null;

  const hash = new URLSearchParams(url.hash.slice(1));
  const time = (name: string) => {
    const value = parseTime(url.searchParams.get(name) ?? hash.get(name) ?? '');
    return Number.isNaN(value) ? null : value;
  };
  return { id, start: time('t') ?? time('start'), end: time('end') };
}

export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
