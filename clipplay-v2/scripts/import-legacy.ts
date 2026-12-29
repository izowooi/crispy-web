/**
 * 예전 clipplay의 metadata.json과 원본을 v2 데이터 폴더로 가져와 변환한다.
 * 예전 폴더는 읽기만 한다. 이미 끝난 클립은 건너뛰므로 여러 번 돌려도 된다.
 *   node scripts/import-legacy.ts [--jobs 3] [--limit N]
 */
import { existsSync } from 'node:fs';
import { constants, copyFile, mkdir, readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { config } from '../server/config.ts';
import { getClip, openDb } from '../server/db.ts';
import { buildRenditions } from '../server/ffmpeg.ts';

interface LegacyClip {
  id: string; title: string; description?: string; emoji?: string; fileKey: string; thumbnailKey?: string;
  filmingDate?: string; isPublic?: boolean; createdAt: string; updatedAt: string;
}

const { values } = parseArgs({ options: { jobs: { type: 'string', default: '3' }, limit: { type: 'string' } } });
if (!config.legacyDir) throw new Error('CLIP_LEGACY_DIR를 지정하세요.');

const { clips } = JSON.parse(await readFile(join(config.legacyDir, 'metadata.json'), 'utf8')) as { clips: LegacyClip[] };
const db = openDb(config.dbFile);
await mkdir(config.originals, { recursive: true });
await mkdir(config.renditions, { recursive: true });

const insert = db.prepare(`INSERT OR IGNORE INTO clips
  (id, title, description, emoji, original, filming_date, is_public, status, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, 'importing', ?, ?)`);
const kstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);
for (const c of clips) {
  insert.run(c.id, c.title, c.description ?? '', c.emoji || '🎬', `${c.id}${extname(c.fileKey) || '.mp4'}`,
    c.filmingDate?.slice(0, 10) ?? kstDate(c.createdAt), c.isPublic === false ? 0 : 1, c.createdAt, c.updatedAt);
}

const pending = clips.filter((c) => {
  const row = getClip(db, c.id);
  return row && row.rev === 0;
}).slice(0, values.limit ? Number(values.limit) : undefined);
console.log(`전체 ${clips.length}편, 변환할 것 ${pending.length}편`);

const started = Date.now();
let done = 0;
let failed = 0;
const finish = db.prepare("UPDATE clips SET status='ready', error=NULL, duration=?, width=?, height=?, has_audio=?, rev=rev+1 WHERE id=?");
const fail = db.prepare("UPDATE clips SET status='failed', error=? WHERE id=?");

async function worker(): Promise<void> {
  for (let clip = pending.shift(); clip; clip = pending.shift()) {
    try {
      const original = join(config.originals, `${clip.id}${extname(clip.fileKey) || '.mp4'}`);
      // 같은 APFS 볼륨이면 clone이라 용량을 더 쓰지 않고, 예전 폴더가 지워져도 남는다.
      if (!existsSync(original)) await copyFile(join(config.legacyDir, 'videos', basename(clip.fileKey)), original, constants.COPYFILE_FICLONE);
      const poster = clip.thumbnailKey && join(config.legacyDir, 'thumbnails', basename(clip.thumbnailKey));
      const info = await buildRenditions(original, join(config.renditions, clip.id), poster);
      finish.run(info.duration, info.width, info.height, info.hasAudio ? 1 : 0, clip.id);
      done += 1;
    } catch (error) {
      failed += 1;
      fail.run(String(error).slice(0, 500), clip.id);
      console.error(`실패 ${clip.id}: ${error}`);
    }
    if ((done + failed) % 10 === 0) console.log(`${done + failed} 처리, ${pending.length} 남음, ${Math.round((Date.now() - started) / 1000)}초`);
  }
}
await Promise.all(Array.from({ length: Number(values.jobs) }, worker));
console.log(`끝: 성공 ${done}, 실패 ${failed}, ${Math.round((Date.now() - started) / 1000)}초`);
process.exitCode = failed ? 1 : 0;
