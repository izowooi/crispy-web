import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { runFfmpeg, supportsRequestSize } from './ffmpeg.ts';
import { JobQueue } from './jobs.ts';
import { cachedExtractor, updateYtDlp, ytDlpVersion } from './youtube.ts';

const requestSize = await supportsRequestSize();
if (!requestSize) console.warn('ffmpeg 8.1 미만이라 -request_size를 쓸 수 없습니다. 긴 구간은 느립니다.');
let ytDlp = await ytDlpVersion();

const extract = cachedExtractor();
const jobs = new JobQueue({ ...config, extract, run: runFfmpeg, requestSize });
await jobs.reset();

setInterval(() => void jobs.sweep().catch(console.error), 10 * 60_000);

let updatedAt = 0;
setInterval(async () => {
  if (Date.now() - updatedAt < 24 * 3_600_000 || !jobs.idle) return;
  updatedAt = Date.now();
  try {
    ytDlp = await updateYtDlp();
    console.log(`yt-dlp ${ytDlp}`);
  } catch (error) {
    console.error('yt-dlp 업데이트 실패', error);
  }
}, 30 * 60_000);

const app = createApp({ extract, jobs, distDir: config.dist, health: () => ({ ok: true, idle: jobs.idle, ytDlp, requestSize }) });
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: config.port }, ({ port }) => {
  console.log(`tubecut http://127.0.0.1:${port} (yt-dlp ${ytDlp})`);
});
