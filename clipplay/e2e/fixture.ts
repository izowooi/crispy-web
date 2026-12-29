/** 가짜 영상 300편으로 서버를 띄운다. 파일은 6편만 만들고 나머지는 같은 파일을 가리킨다. */
import { cpSync, existsSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', 'test-results', 'data');
const COUNT = 300;
rmSync(root, { recursive: true, force: true });
mkdirSync(join(root, 'renditions'), { recursive: true });
process.env.CLIP_DATA_DIR = root;
process.env.PORT = '5199';
process.env.CLIP_SESSION_SECRET = 'e2e-secret-e2e-secret-e2e-secret-';
const { hashPassword } = await import('../server/auth.ts');
process.env.CLIP_PASSWORD_HASH = hashPassword('family-test');
const { openDb } = await import('../server/db.ts');
const { buildRenditions } = await import('../server/ffmpeg.ts');
const { makeVideo } = await import('../tests/helpers.ts');

const base = join(root, 'base');
mkdirSync(base);
const sizes = ['720x1280', '720x1280', '1280x720', '720x1280', '960x960', '720x1280'];
await Promise.all(sizes.map(async (size, i) => {
  const file = join(base, `${i}.mp4`);
  makeVideo(file, { size, seconds: 5, hue: i * 55 });
  await buildRenditions(file, join(base, `r${i}`));
}));

const db = openDb(join(root, 'clip.db'));
const insert = db.prepare(`INSERT INTO clips (id, title, description, original, duration, width, height, filming_date, is_public, status, rev, created_at, updated_at)
  VALUES (?, ?, ?, 'x.mp4', 5, ?, ?, ?, 1, 'ready', 1, ?, ?)`);
for (let i = 0; i < COUNT; i++) {
  const id = `clip-${String(i).padStart(4, '0')}`;
  const [w, h] = sizes[i % 6]!.split('x').map(Number) as [number, number];
  const date = new Date(Date.now() - i * 3.65 * 86_400_000).toISOString();
  insert.run(id, `시험 영상 ${i}`, i % 3 ? '' : '바닷가에서 모래성을 만들었어요. 파도가 와서 무너졌지만 또 만들었어요.', w, h, date.slice(0, 10), date, date);
  const target = join(root, 'renditions', id);
  if (!existsSync(target)) symlinkSync(join(base, `r${i % 6}`), target);
}
cpSync(join(base, '0.mp4'), join(root, 'sample.mp4'));
db.close();
await import('../server/index.ts');
