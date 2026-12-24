import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { JobRequest } from '../shared/types.ts';
import { parseYouTubeUrl } from '../shared/youtube-url.ts';
import { UserError } from './errors.ts';
import type { JobQueue } from './jobs.ts';
import { toVideoInfo, type Extractor } from './youtube.ts';

const CSP = [
  "default-src 'self'", "script-src 'self' https://www.youtube.com", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://i.ytimg.com", 'frame-src https://www.youtube.com https://www.youtube-nocookie.com',
  "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
].join('; ');

const time = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);

export function parseJobRequest(body: unknown): JobRequest {
  const { url, start = null, end = null, output = 'mp4', mode = 'precise', height = 1080 } =
    (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const parsed = typeof url === 'string' ? parseYouTubeUrl(url) : null;
  if (!parsed) throw new UserError('유튜브 영상 주소를 확인하세요.');
  if (!time(start) || !time(end)) throw new UserError('시작과 끝은 0 이상의 초여야 합니다.');
  if (output !== 'mp4' && output !== 'mp3' && output !== 'm4a') throw new UserError('지원하지 않는 형식입니다.');
  if (mode !== 'precise' && mode !== 'copy') throw new UserError('지원하지 않는 자르기 방식입니다.');
  if (typeof height !== 'number' || !Number.isInteger(height) || height < 1) throw new UserError('화질 값이 잘못됐습니다.');
  return { id: parsed.id, start, end, output, mode, height };
}

/** "bytes=0-99", "bytes=100-", "bytes=-50". 해석할 수 없으면 null(전체 전송), 범위 밖이면 'invalid'. */
export function parseRange(header: string | undefined, size: number): { from: number; to: number } | 'invalid' | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  const from = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const to = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return from > to ? 'invalid' : { from, to };
}

export interface AppDeps {
  extract: Extractor;
  jobs: JobQueue;
  distDir: string;
  health: () => object;
}

export function createApp({ extract, jobs, distDir, health }: AppDeps): Hono {
  const app = new Hono();

  app.use(async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Content-Security-Policy', CSP);
    if (c.req.path.startsWith('/api/')) c.header('Cache-Control', 'private, no-store');
  });

  // 집 IP는 로그인 없이 통과하므로, 다른 사이트가 방문자의 브라우저로 작업을 넣지 못하게 막는다.
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.header('X-TubeCut') !== '1') {
      return c.json({ error: '허용되지 않은 요청입니다.' }, 403);
    }
    await next();
  });

  app.onError((error, c) => {
    if (error instanceof UserError) return c.json({ error: error.message }, error.status);
    console.error(error);
    return c.json({ error: '서버 오류가 났습니다.' }, 500);
  });

  app.get('/api/health', (c) => c.json(health()));

  app.get('/api/info', async (c) => {
    const parsed = parseYouTubeUrl(c.req.query('url') ?? '');
    if (!parsed) throw new UserError('유튜브 영상 주소를 확인하세요.');
    return c.json(toVideoInfo(await extract(parsed.id)));
  });

  app.post('/api/jobs', async (c) => {
    const body = await c.req.json().catch(() => null);
    return c.json(await jobs.create(parseJobRequest(body)), 202);
  });
  app.get('/api/jobs/:id', (c) => c.json(jobs.get(c.req.param('id'))));
  app.delete('/api/jobs/:id', async (c) => {
    await jobs.remove(c.req.param('id'));
    return c.body(null, 204);
  });

  app.get('/api/jobs/:id/file', (c) => {
    const file = jobs.file(c.req.param('id'));
    const range = parseRange(c.req.header('Range'), file.size);
    c.header('Accept-Ranges', 'bytes');
    if (range === 'invalid') {
      c.header('Content-Range', `bytes */${file.size}`);
      return c.body(null, 416);
    }
    const { from, to } = range ?? { from: 0, to: file.size - 1 };
    const extension = file.filename.split('.').at(-1);
    c.header('Content-Type', extension === 'mp3' ? 'audio/mpeg' : extension === 'm4a' ? 'audio/mp4' : 'video/mp4');
    c.header('Content-Length', String(to - from + 1));
    c.header('Content-Disposition', `attachment; filename="clip.${extension}"; filename*=UTF-8''${encodeRfc5987(file.filename)}`);
    if (range) c.header('Content-Range', `bytes ${from}-${to}/${file.size}`);
    if (c.req.method === 'HEAD') return c.body(null, range ? 206 : 200);
    const stream = Readable.toWeb(createReadStream(file.path, { start: from, end: to })) as ReadableStream;
    return c.body(stream, range ? 206 : 200);
  });

  app.all('/api/*', (c) => c.json({ error: '없는 주소입니다.' }, 404));

  app.use('/assets/*', async (c, next) => {
    await next();
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
  });
  app.use('*', serveStatic({ root: distDir }));
  return app;
}

function encodeRfc5987(text: string): string {
  return encodeURIComponent(text).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}
