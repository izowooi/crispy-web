import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { buildRenditions, posterAt } from './ffmpeg.ts';

interface QueueDeps { db: DatabaseSync; originals: string; renditions: string; build?: typeof buildRenditions }

/** 업로드된 원본을 한 번에 하나씩 변환한다. 상태는 DB에 있어 재시작해도 이어진다. */
export class TranscodeQueue {
  private readonly deps: QueueDeps;
  private running: Promise<void> | null = null;

  constructor(deps: QueueDeps) {
    this.deps = deps;
    deps.db.exec("UPDATE clips SET status = 'queued' WHERE status = 'processing'");
  }

  get idle(): boolean {
    return this.running === null;
  }

  kick(): Promise<void> {
    this.running ??= this.drain().finally(() => (this.running = null));
    return this.running;
  }

  private async drain(): Promise<void> {
    const { db, originals, renditions, build = buildRenditions } = this.deps;
    const next = db.prepare("SELECT id, original, poster_at FROM clips WHERE status = 'queued' AND deleted_at IS NULL ORDER BY created_at LIMIT 1");
    for (;;) {
      const row = next.get() as { id: string; original: string; poster_at: number | null } | undefined;
      if (!row) return;
      db.prepare("UPDATE clips SET status = 'processing' WHERE id = ?").run(row.id);
      try {
        const info = await build(join(originals, row.original), join(renditions, row.id));
        if (row.poster_at !== null) {
          const dir = join(renditions, row.id);
          await posterAt(join(dir, 'hi.mp4'), dir, Math.min(row.poster_at, Math.max(0, info.duration - 0.1)));
        }
        db.prepare("UPDATE clips SET status = 'ready', error = NULL, duration = ?, width = ?, height = ?, has_audio = ?, rev = rev + 1, updated_at = ? WHERE id = ?")
          .run(info.duration, info.width, info.height, info.hasAudio ? 1 : 0, new Date().toISOString(), row.id);
      } catch (error) {
        console.error(`[변환 실패 ${row.id}]`, error);
        db.prepare("UPDATE clips SET status = 'failed', error = ? WHERE id = ?").run(String(error).slice(0, 500), row.id);
      }
    }
  }
}
