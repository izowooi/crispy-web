import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import type { Boot } from '../shared/boot.ts';
import { normalizeTuning } from '../shared/tuning.ts';
import { summarize } from '../ops/aggregate.ts';
import { listReports, readReport } from '../ops/reports.ts';
import { createLimiter, type Auth } from './auth.ts';
import { getClip, listClips, readKv, toClip, type ClipRow } from './db.ts';
import { UserError } from './errors.ts';
import { posterAt, probe } from './ffmpeg.ts';
import { MEDIA_FILES, sendFile } from './media.ts';
import { renderPage } from './page.ts';
import type { TranscodeQueue } from './queue.ts';
import { parseBatch, storeBatch } from './telemetry.ts';
import type { Uploads } from './uploads.ts';

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:",
  // Firebase Crashlytics·Performance·Installations가 쓰는 주소
  "connect-src 'self' https://*.googleapis.com", "worker-src 'self'", "manifest-src 'self'",
  "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
].join('; ');

const COOKIE = 'clip_session';
const CLIP_ID = /^[A-Za-z0-9-]{6,64}$/;
const DATE = /^\d{4}-\d\d-\d\d$/;

export interface AppDeps {
  db: DatabaseSync;
  auth: Auth;
  uploads: Uploads;
  queue: TranscodeQueue;
  dirs: { dist: string; originals: string; renditions: string; insights: string };
  publicUrl: string;
  firebase: Record<string, string> | null;
}

export function createApp({ db, auth, uploads, queue, dirs, publicUrl, firebase }: AppDeps): Hono {
  const app = new Hono();
  const loginLimit = createLimiter(8, 15 * 60_000);
  const loginLimitAll = createLimiter(60, 15 * 60_000);
  const telemetryLimit = createLimiter(120, 60_000);
  const likeLimit = createLimiter(120, 60_000);

  const indexFile = join(dirs.dist, 'index.html');
  const template = existsSync(indexFile) ? readFileSync(indexFile, 'utf8') : '<!doctype html><!--head-->';
  const build = template.match(/name="build" content="([^"]*)"/)?.[1] ?? 'dev';

  // 127.0.0.1에서만 듣고 앞에는 Cloudflare Tunnel만 있으므로 이 헤더를 믿을 수 있다.
  const ip = (c: Context) => c.req.header('CF-Connecting-IP') ?? 'local';
  const isAdmin = (c: Context) => auth.check(getCookie(c, COOKIE));
  const json = async (c: Context) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new UserError('요청 형식이 잘못됐습니다.');
    return body as Record<string, unknown>;
  };
  const clipOr404 = (id: string | undefined): ClipRow => {
    const row = id && CLIP_ID.test(id) ? getClip(db, id) : undefined;
    if (!row) throw new UserError('영상을 찾을 수 없습니다.', 404);
    return row;
  };
  const boot = (c: Context): Boot => {
    const admin = isAdmin(c);
    return { clips: listClips(db, admin), admin, tuning: normalizeTuning(readKv(db, 'tuning', null)), build, firebase };
  };

  app.use(async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Content-Security-Policy', CSP);
    // 아이들이 나오는 가족 영상이라 주소를 아는 사람만 오게 하고 검색에는 올리지 않는다.
    c.header('X-Robots-Tag', 'noindex, nofollow');
    if (c.req.path.startsWith('/api/')) c.header('Cache-Control', 'private, no-store');
  });

  app.onError((error, c) => {
    if (error instanceof UserError) return c.json({ error: error.message }, error.status);
    if (error instanceof HTTPException) return c.json({ error: '요청이 너무 크거나 잘못됐습니다.' }, error.status);
    console.error(c.req.method, c.req.path, error);
    return c.json({ error: '서버 오류가 났습니다.' }, 500);
  });

  // sendBeacon은 헤더를 붙일 수 없어 통계만 예외로 둔다.
  app.use('/api/*', async (c, next) => {
    if (!['GET', 'HEAD'].includes(c.req.method) && c.req.path !== '/api/t' && c.req.header('X-Clip') !== '1') {
      return c.json({ error: '허용되지 않은 요청입니다.' }, 403);
    }
    await next();
  });
  app.use('/api/admin/*', async (c, next) => {
    if (!isAdmin(c)) return c.json({ error: '암호를 다시 입력해 주세요.' }, 401);
    await next();
  });

  app.get('/api/health', (c) => c.json({ ok: true, build, idle: queue.idle, admin: auth.enabled }));
  app.get('/api/boot', (c) => c.json(boot(c)));

  app.post('/api/login', bodyLimit({ maxSize: 4096 }), async (c) => {
    if (!auth.enabled) throw new UserError('서버에 암호가 설정되지 않았습니다.', 503);
    const key = ip(c);
    if (loginLimit.blocked(key) || loginLimitAll.blocked('all')) throw new UserError('여러 번 틀렸습니다. 15분 뒤에 다시 해 주세요.', 429);
    const { password } = await json(c);
    if (typeof password !== 'string' || password.length > 200 || !auth.verify(password)) {
      loginLimit.hit(key);
      loginLimitAll.hit('all');
      throw new UserError('암호가 맞지 않습니다.', 401);
    }
    loginLimit.clear(key);
    setCookie(c, COOKIE, auth.issue(), {
      httpOnly: true, sameSite: 'Lax', path: '/', maxAge: auth.maxAge, secure: publicUrl.startsWith('https:'),
    });
    return c.json({ ok: true });
  });
  app.post('/api/logout', (c) => {
    setCookie(c, COOKIE, '', { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 0, secure: publicUrl.startsWith('https:') });
    return c.json({ ok: true });
  });

  app.post('/api/t', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    if (!telemetryLimit.hit(ip(c))) return c.body(null, 429);
    const batch = parseBatch(await c.req.text().then(JSON.parse).catch(() => null));
    if (!batch) return c.body(null, 400);
    storeBatch(db, batch);
    return c.body(null, 204);
  });

  app.post('/api/clips/:id/like', bodyLimit({ maxSize: 1024 }), async (c) => {
    if (!likeLimit.hit(ip(c))) throw new UserError('잠시 뒤에 다시 눌러 주세요.', 429);
    const row = clipOr404(c.req.param('id'));
    if (row.is_public !== 1 && !isAdmin(c)) throw new UserError('영상을 찾을 수 없습니다.', 404);
    const { device, on } = await json(c);
    if (typeof device !== 'string' || !CLIP_ID.test(device)) throw new UserError('요청 형식이 잘못됐습니다.');
    if (on) db.prepare('INSERT OR IGNORE INTO likes (clip_id, device, at) VALUES (?, ?, ?)').run(row.id, device, new Date().toISOString());
    else db.prepare('DELETE FROM likes WHERE clip_id = ? AND device = ?').run(row.id, device);
    return c.json({ likes: clipOr404(row.id).likes });
  });

  app.post('/api/admin/uploads', async (c) => c.json(await uploads.create((await json(c)).size), 201));
  app.get('/api/admin/uploads/:id', async (c) => c.json({ received: await uploads.received(c.req.param('id')) }));
  app.put('/api/admin/uploads/:id', async (c) =>
    c.json({ received: await uploads.write(c.req.param('id'), Number(c.req.query('offset')), c.req.raw.body) }));
  app.post('/api/admin/uploads/:id/finish', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const body = await json(c);
    const fields = clipFields(body, true);
    const id = `${Date.now()}-${randomBytes(5).toString('hex')}`;
    const ext = extname(typeof body.name === 'string' ? body.name : '').toLowerCase();
    const original = `${id}${/^\.[a-z0-9]{2,4}$/.test(ext) ? ext : '.mp4'}`;
    await mkdir(dirs.originals, { recursive: true });
    let taken: string | null = null;
    let duration = 0;
    await uploads.take(c.req.param('id'), join(dirs.originals, original), async (path) => {
      const info = await probe(path).catch(() => null);
      if (!info) throw new UserError('재생할 수 있는 영상이 아닙니다.', 415);
      taken = info.takenOn;
      duration = info.duration;
    });
    const now = new Date().toISOString();
    const date = fields.filming_date ?? taken ?? (DATE.test(String(body.fallbackDate)) ? String(body.fallbackDate) : now.slice(0, 10));
    db.prepare(`INSERT INTO clips (id, title, description, emoji, original, duration, filming_date, is_public, poster_at, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`)
      .run(id, fields.title ?? '제목 없음', fields.description ?? '', fields.emoji ?? '🎬', original, duration, date, fields.is_public ?? 1,
        typeof body.posterAt === 'number' && body.posterAt >= 0 ? body.posterAt : null, now, now);
    void queue.kick();
    return c.json(toClip(clipOr404(id)), 201);
  });

  app.patch('/api/admin/clips/:id', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const row = clipOr404(c.req.param('id'));
    const body = await json(c);
    const fields = clipFields(body, false);
    let bump = fields.is_public !== undefined && fields.is_public !== row.is_public ? 1 : 0;
    if (typeof body.posterAt === 'number' && row.rev > 0) {
      const dir = join(dirs.renditions, row.id);
      await posterAt(join(dir, 'hi.mp4'), dir, Math.min(Math.max(0, body.posterAt), Math.max(0, row.duration - 0.1)));
      bump = 1;
    }
    db.prepare('UPDATE clips SET title = ?, description = ?, emoji = ?, filming_date = ?, is_public = ?, rev = rev + ?, updated_at = ? WHERE id = ?')
      .run(fields.title ?? row.title, fields.description ?? row.description, fields.emoji ?? row.emoji, fields.filming_date ?? row.filming_date,
        fields.is_public ?? row.is_public, bump, new Date().toISOString(), row.id);
    return c.json(toClip(clipOr404(row.id)));
  });
  app.post('/api/admin/clips/:id/retry', (c) => {
    const row = clipOr404(c.req.param('id'));
    if (row.status !== 'failed') throw new UserError('다시 변환할 상태가 아닙니다.', 409);
    db.prepare("UPDATE clips SET status = 'queued', error = NULL WHERE id = ?").run(row.id);
    void queue.kick();
    return c.json(toClip(clipOr404(row.id)));
  });
  // 파일은 남기고 목록에서만 뺀다. 가족 영상은 실수로 지웠을 때 되돌릴 수 있어야 한다.
  app.delete('/api/admin/clips/:id', (c) => {
    const row = clipOr404(c.req.param('id'));
    db.prepare('UPDATE clips SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
    return c.body(null, 204);
  });
  app.post('/api/admin/clips/:id/restore', (c) => {
    const id = c.req.param('id');
    db.prepare('UPDATE clips SET deleted_at = NULL WHERE id = ?').run(id);
    return c.json(toClip(clipOr404(id)));
  });

  app.get('/api/admin/insights', (c) => {
    const days = Math.min(30, Math.max(1, Number(c.req.query('days')) || 7));
    return c.json({
      summary: summarize(db, Date.now() - days * 86_400_000, Date.now()),
      tuning: normalizeTuning(readKv(db, 'tuning', null)),
      history: readKv<unknown[]>(db, 'tuning_history', []).slice(-20).reverse(),
      reports: listReports(dirs.insights),
    });
  });
  app.get('/api/admin/insights/:date', (c) => {
    const report = readReport(dirs.insights, c.req.param('date'));
    if (!report) throw new UserError('보고서를 찾을 수 없습니다.', 404);
    return c.json(report);
  });
  app.all('/api/*', (c) => c.json({ error: '없는 주소입니다.' }, 404));

  app.get('/m/:id/:file', async (c) => {
    const { id, file } = c.req.param();
    const type = Object.hasOwn(MEDIA_FILES, file) ? MEDIA_FILES[file] : undefined;
    if (!type) throw new UserError('없는 파일입니다.', 404);
    const row = clipOr404(id);
    if (row.is_public !== 1 && !isAdmin(c)) throw new UserError('영상을 찾을 수 없습니다.', 404);
    // 주소의 판 번호가 지금 것과 다르면 옛 내용이 새 주소로 굳지 않게 캐시하지 않는다.
    const shared = row.is_public === 1 && c.req.query('v') === String(row.rev);
    return sendFile(c, join(dirs.renditions, row.id, file), type, shared, `"${row.id}-${row.rev}-${file}"`);
  });

  const page = (c: Context, clip?: ClipRow, status: 200 | 404 = 200) => {
    c.header('Cache-Control', 'private, no-store');
    return c.html(renderPage(template, boot(c), publicUrl, clip && toClip(clip)), status);
  };
  app.get('/c/:id', (c) => {
    const id = c.req.param('id');
    const row = CLIP_ID.test(id) ? getClip(db, id) : undefined;
    const visible = row && row.rev > 0 && (row.is_public === 1 || isAdmin(c));
    return page(c, visible ? row : undefined, visible ? 200 : 404);
  });
  // 예전 clipplay에서 공유한 주소도 계속 열리게 한다.
  app.get('/clip/:id', (c) => c.redirect(`/c/${encodeURIComponent(c.req.param('id'))}`, 301));
  for (const path of ['/', '/grid', '/memories', '/more', '/admin', '/admin/*']) app.get(path, (c) => page(c));

  app.use('/assets/*', async (c, next) => {
    await next();
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
  });
  app.use('/sw.js', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-cache');
  });
  // 소스맵은 Crashlytics에만 올리고 밖에 내보내지 않는다.
  app.get('/assets/:file{.+\\.map}', (c) => c.body(null, 404));
  app.use('*', serveStatic({ root: dirs.dist }));
  app.notFound((c) => (c.req.header('Accept')?.includes('text/html') ? page(c, undefined, 404) : c.json({ error: '없는 주소입니다.' }, 404)));
  return app;
}

interface ClipFields { title?: string; description?: string; emoji?: string; filming_date?: string; is_public?: number }

export function clipFields(body: Record<string, unknown>, creating: boolean): ClipFields {
  const out: ClipFields = {};
  if (typeof body.title === 'string') {
    out.title = body.title.trim().slice(0, 100);
    if (!out.title) throw new UserError('제목을 적어 주세요.');
  } else if (creating) throw new UserError('제목을 적어 주세요.');
  if (typeof body.description === 'string') out.description = body.description.trim().slice(0, 1000);
  if (typeof body.emoji === 'string') {
    const [first] = new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(body.emoji.trim());
    if (first && /\p{Emoji}/u.test(first.segment)) out.emoji = first.segment;
  }
  if (body.filmingDate) {
    if (typeof body.filmingDate !== 'string' || !DATE.test(body.filmingDate) || Number.isNaN(Date.parse(body.filmingDate))) {
      throw new UserError('촬영 날짜가 잘못됐습니다.');
    }
    out.filming_date = body.filmingDate;
  }
  if (typeof body.isPublic === 'boolean') out.is_public = body.isPublic ? 1 : 0;
  return out;
}
