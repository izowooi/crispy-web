import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const envFile = join(root, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const dataDir = resolve(process.env.CLIP_DATA_DIR ?? join(root, 'data'));

export const config = {
  root,
  dist: join(root, 'dist'),
  port: Number(process.env.PORT ?? 5150),
  dataDir,
  dbFile: join(dataDir, 'clip.db'),
  originals: join(dataDir, 'originals'),
  renditions: join(dataDir, 'renditions'),
  incoming: join(dataDir, 'incoming'),
  insights: join(dataDir, 'insights'),
  legacyDir: process.env.CLIP_LEGACY_DIR ?? '',
  ffmpeg: process.env.FFMPEG_PATH ?? 'ffmpeg',
  ffprobe: process.env.FFPROBE_PATH ?? 'ffprobe',
  passwordHash: process.env.CLIP_PASSWORD_HASH ?? '',
  sessionSecret: process.env.CLIP_SESSION_SECRET ?? '',
  publicUrl: process.env.CLIP_PUBLIC_URL ?? 'http://127.0.0.1:5150',
  maxUploadBytes: Number(process.env.CLIP_MAX_UPLOAD_MB ?? 2048) * 1024 * 1024,
};
