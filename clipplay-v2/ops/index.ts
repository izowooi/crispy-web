/**
 * pm2 clip-ops. 매일 06:40에 통계를 모아 재생 설정을 다듬고, 매주 화요일 09:00에 AI 개선 작업을 돌린다.
 *   node ops/index.ts          상주
 *   node ops/index.ts daily    지금 한 번
 *   node ops/index.ts weekly   지금 한 번
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../server/config.ts';
import { openDb, readKv, writeKv } from '../server/db.ts';
import { normalizeTuning } from '../shared/tuning.ts';
import { summarize } from './aggregate.ts';
import { improve } from './improve.ts';
import { dueJobs, type JobName } from './schedule.ts';
import { tune, type TuningChange } from './tune.ts';

const DAY = 86_400_000;
const KEEP_EVENTS_MS = 180 * DAY;
const db = openDb(config.dbFile);
const today = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

async function daily(): Promise<void> {
  const now = Date.now();
  const summary = summarize(db, now - 7 * DAY, now);
  const history = readKv<TuningChange[]>(db, 'tuning_history', []);
  const { next, changes } = tune(summary, normalizeTuning(readKv(db, 'tuning', null)), history, now);
  if (changes.length) {
    writeKv(db, 'tuning', next);
    writeKv(db, 'tuning_history', [...history, ...changes].slice(-200));
    for (const change of changes) log(`설정 변경 ${change.klass}: ${change.reason}`);
  }
  const dir = join(config.insights, today());
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'summary.json'), JSON.stringify({ summary, changes }, null, 1));
  db.prepare('DELETE FROM events WHERE at < ?').run(now - KEEP_EVENTS_MS);
}

async function weekly(): Promise<void> {
  const now = Date.now();
  const outDir = join(config.insights, today());
  await mkdir(outDir, { recursive: true });
  await improve({
    root: config.root, outDir,
    summary: summarize(db, now - 7 * DAY, now), previous: summarize(db, now - 14 * DAY, now - 7 * DAY),
    tuning: normalizeTuning(readKv(db, 'tuning', null)), history: readKv<TuningChange[]>(db, 'tuning_history', []),
  });
}

const JOBS: Record<JobName, () => Promise<void>> = { daily, weekly };
const stamp = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 19);
const log = (text: string) => console.log(`${stamp()}: ${text}`);

/** 운영판이 이 줄의 모양으로 실행 여부를 확인한다. */
async function run(name: JobName): Promise<boolean> {
  log(`===== ${name} 시작`);
  try {
    await JOBS[name]();
    log(`===== ${name} 종료(code=0)`);
    return true;
  } catch (error) {
    console.error(`${stamp()}: ${name} 실패`, error);
    log(`===== ${name} 종료(code=1)`);
    return false;
  }
}

const once = process.argv[2];
if (once === 'daily' || once === 'weekly') {
  process.exitCode = (await run(once)) ? 0 : 1;
} else {
  const lastRuns = () => readKv<Partial<Record<JobName, number>>>(db, 'ops_last_run', {});
  if (!lastRuns().weekly) writeKv(db, 'ops_last_run', { daily: Date.now(), weekly: Date.now() });
  log('clip-ops 대기');
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      for (const name of dueJobs(Date.now(), lastRuns())) {
        // 실패해도 기록해 같은 작업을 1분마다 되풀이하지 않는다. 다음 차례에 다시 한다.
        writeKv(db, 'ops_last_run', { ...lastRuns(), [name]: Date.now() });
        await run(name);
      }
    } finally {
      busy = false;
    }
  }, 60_000);
}
