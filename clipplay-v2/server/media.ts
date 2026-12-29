import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { Context } from 'hono';

export const MEDIA_FILES: Record<string, string> = {
  'hi.mp4': 'video/mp4', 'lo.mp4': 'video/mp4', 'poster.jpg': 'image/jpeg', 'thumb.jpg': 'image/jpeg',
};

/** "bytes=0-99", "bytes=100-", "bytes=-50". 해석할 수 없으면 null(전체 전송), 범위 밖이면 'invalid'. */
export function parseRange(header: string | undefined, size: number): { from: number; to: number } | 'invalid' | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  const from = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const to = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return from > to ? 'invalid' : { from, to };
}

export async function sendFile(c: Context, path: string, type: string, shared: boolean, etag: string): Promise<Response> {
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) return c.json({ error: '없는 파일입니다.' }, 404);
  c.header('Accept-Ranges', 'bytes');
  c.header('Content-Type', type);
  if (shared) {
    c.header('ETag', etag);
    c.header('Cache-Control', 'public, max-age=31536000, immutable');
    // 나중에 비공개로 돌린 영상이 엣지에 오래 남지 않게 한다.
    c.header('CDN-Cache-Control', 'public, max-age=86400');
    if (c.req.header('If-None-Match') === etag) return c.body(null, 304);
  } else {
    c.header('Cache-Control', 'private, no-store');
  }
  const range = parseRange(c.req.header('Range'), info.size);
  if (range === 'invalid') {
    c.header('Content-Range', `bytes */${info.size}`);
    return c.body(null, 416);
  }
  const { from, to } = range ?? { from: 0, to: info.size - 1 };
  c.header('Content-Length', String(to - from + 1));
  if (range) c.header('Content-Range', `bytes ${from}-${to}/${info.size}`);
  const status = range ? 206 : 200;
  if (c.req.method === 'HEAD') return c.body(null, status);
  return c.body(Readable.toWeb(createReadStream(path, { start: from, end: to })) as ReadableStream, status);
}
