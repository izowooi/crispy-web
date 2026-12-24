import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const number = (name: string, fallback: number) => Number(process.env[name] ?? fallback);

export const config = {
  root,
  port: number('PORT', 5140),
  dist: path.join(root, 'dist'),
  workDir: process.env.TUBECUT_WORK_DIR ?? path.join(root, 'work'),
  python: path.join(root, '.venv/bin/python'),
  ffmpeg: process.env.FFMPEG_PATH ?? 'ffmpeg',
  concurrency: number('TUBECUT_CONCURRENCY', 2),
  maxQueued: 10,
  maxClipSeconds: number('TUBECUT_MAX_CLIP_SECONDS', 2 * 3600),
  fileTtlMs: number('TUBECUT_FILE_TTL_HOURS', 6) * 3_600_000,
  minFreeBytes: number('TUBECUT_MIN_FREE_GB', 20) * 1024 ** 3,
};
