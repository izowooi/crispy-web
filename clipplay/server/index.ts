import { mkdir } from 'node:fs/promises';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { createAuth } from './auth.ts';
import { config } from './config.ts';
import { openDb } from './db.ts';
import { TranscodeQueue } from './queue.ts';
import { Uploads } from './uploads.ts';

for (const dir of [config.originals, config.renditions, config.incoming, config.insights]) await mkdir(dir, { recursive: true });
const db = openDb(config.dbFile);
const auth = createAuth(config);
if (!auth.enabled) console.warn('CLIP_PASSWORD_HASH·CLIP_SESSION_SECRET이 없어 업로드와 편집을 막아 둡니다.');

const uploads = new Uploads(config.incoming, config.maxUploadBytes);
const queue = new TranscodeQueue({ db, originals: config.originals, renditions: config.renditions });
void queue.kick();
setInterval(() => void uploads.sweep().catch(console.error), 6 * 3_600_000);

const app = createApp({
  db, auth, uploads, queue, dirs: config, publicUrl: config.publicUrl,
  firebase: process.env.CLIP_FIREBASE_CONFIG ? (JSON.parse(process.env.CLIP_FIREBASE_CONFIG) as Record<string, string>) : null,
});
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: config.port }, ({ port }) => console.log(`clip http://127.0.0.1:${port}`));
