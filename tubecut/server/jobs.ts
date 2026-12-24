import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { formatTime, resolveRange } from '../shared/time.ts';
import type { JobRequest, JobState, JobView } from '../shared/types.ts';
import { watchUrl } from '../shared/youtube-url.ts';
import { UserError } from './errors.ts';
import { ffmpegArgs, pickSource } from './formats.ts';
import { assertCuttable, type Extractor } from './youtube.ts';

export interface JobDeps {
  extract: Extractor;
  run: (args: string[], signal: AbortSignal, onSeconds: (seconds: number) => void) => Promise<void>;
  requestSize: boolean;
  workDir: string;
  concurrency: number;
  maxQueued: number;
  maxClipSeconds: number;
  fileTtlMs: number;
  minFreeBytes: number;
}

interface Job {
  jobId: string;
  request: JobRequest;
  state: JobState;
  progress: number;
  file: string;
  filename: string | null;
  size: number | null;
  error: string | null;
  finishedAt: number | null;
  abort: AbortController;
}

export function clipFilename(title: string, start: number, end: number, extension: string): string {
  // 파일 이름에 ':'를 쓸 수 없어 1:15.5를 1m15.5s로 적는다.
  const stamp = (t: number) => {
    const parts = formatTime(t).split(':');
    return parts.map((part, i) => part + 'hms'.at(i - parts.length)).join('');
  };
  const safe = title.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).trim();
  return `${safe || 'clip'} [${stamp(start)}-${stamp(end)}].${extension}`;
}

const active = (job: Job) => job.state === 'preparing' || job.state === 'cutting';

export class JobQueue {
  private readonly deps: JobDeps;
  private readonly jobs = new Map<string, Job>();

  constructor(deps: JobDeps) {
    this.deps = deps;
  }

  /** 작업 목록은 메모리에만 있으므로 재시작하면 남은 파일은 주인이 없다. */
  async reset(): Promise<void> {
    await fs.rm(this.deps.workDir, { recursive: true, force: true });
    await fs.mkdir(this.deps.workDir, { recursive: true });
  }

  get idle(): boolean {
    return ![...this.jobs.values()].some((job) => active(job) || job.state === 'queued');
  }

  async create(request: JobRequest): Promise<JobView> {
    const disk = await fs.statfs(this.deps.workDir);
    if (disk.bavail * disk.bsize < this.deps.minFreeBytes) throw new UserError('서버 저장 공간이 부족합니다.', 507);
    const waiting = [...this.jobs.values()].filter((job) => job.state === 'queued').length;
    if (waiting >= this.deps.maxQueued) throw new UserError('대기 중인 작업이 많습니다. 잠시 뒤 다시 시도하세요.', 429);

    const jobId = randomUUID();
    const job: Job = {
      jobId, request, state: 'queued', progress: 0, file: path.join(this.deps.workDir, jobId),
      filename: null, size: null, error: null, finishedAt: null, abort: new AbortController(),
    };
    this.jobs.set(jobId, job);
    this.pump();
    return this.view(job);
  }

  get(jobId: string): JobView {
    return this.view(this.find(jobId));
  }

  file(jobId: string): { path: string; filename: string; size: number } {
    const job = this.find(jobId);
    if (job.state !== 'done') throw new UserError('아직 파일이 준비되지 않았습니다.', 409);
    return { path: job.file, filename: job.filename!, size: job.size! };
  }

  /** 진행 중이면 멈추고, 끝난 작업이면 파일을 지운다. */
  async remove(jobId: string): Promise<void> {
    const job = this.find(jobId);
    this.jobs.delete(jobId);
    job.state = 'canceled';
    job.abort.abort();
    await fs.rm(job.file, { force: true });
    this.pump();
  }

  async sweep(now = Date.now()): Promise<void> {
    for (const job of [...this.jobs.values()]) {
      if (job.finishedAt && now - job.finishedAt >= this.deps.fileTtlMs) await this.remove(job.jobId);
    }
  }

  private find(jobId: string): Job {
    const job = this.jobs.get(jobId);
    if (!job) throw new UserError('작업이 없거나 보관 기간이 지났습니다.', 404);
    return job;
  }

  private view(job: Job): JobView {
    const queued = [...this.jobs.values()].filter((other) => other.state === 'queued');
    return {
      jobId: job.jobId, state: job.state, progress: job.progress,
      queuePosition: queued.indexOf(job) + 1,
      filename: job.filename, size: job.size, error: job.error,
      expiresAt: job.finishedAt && job.finishedAt + this.deps.fileTtlMs,
    };
  }

  private pump(): void {
    const jobs = [...this.jobs.values()];
    let running = jobs.filter(active).length;
    for (const job of jobs) {
      if (running >= this.deps.concurrency) return;
      if (job.state !== 'queued') continue;
      running += 1;
      job.state = 'preparing';
      void this.process(job);
    }
  }

  private async process(job: Job): Promise<void> {
    try {
      try {
        await this.cut(job, false);
      } catch (error) {
        // 스트림 주소는 만료되거나 IP가 바뀌면 403이 난다. 새 주소로 한 번만 다시 한다.
        if (error instanceof UserError || job.abort.signal.aborted) throw error;
        console.error(`[job ${job.jobId}] 재시도: ${withoutUrls(error)}`);
        await this.cut(job, true);
      }
      if (job.abort.signal.aborted) return;
      job.size = (await fs.stat(job.file)).size;
      if (!job.size) throw new Error('empty output');
      job.progress = 1;
      job.state = 'done';
    } catch (error) {
      if (!job.abort.signal.aborted) {
        console.error(`[job ${job.jobId}] 실패: ${withoutUrls(error)}`);
        job.state = 'error';
        job.error = error instanceof UserError ? error.message : '영상을 자르지 못했습니다. 다른 화질이나 자르기 방식으로 다시 시도하세요.';
      }
      await fs.rm(job.file, { force: true });
    } finally {
      job.finishedAt = Date.now();
      this.pump();
    }
  }

  private async cut(job: Job, fresh: boolean): Promise<void> {
    const { request } = job;
    job.state = 'preparing';
    job.progress = 0;
    const raw = await this.deps.extract(request.id, fresh);
    if (job.abort.signal.aborted) return;

    const range = resolveRange(request.start, request.end, assertCuttable(raw));
    if ('error' in range) throw new UserError(range.error, 422);
    const length = range.end - range.start;
    if (length > this.deps.maxClipSeconds) {
      throw new UserError(`한 번에 ${formatTime(this.deps.maxClipSeconds)}까지 자를 수 있습니다. 구간을 줄이세요.`, 422);
    }
    const source = pickSource(raw.formats ?? [], request.output, request.height);
    if (!source) throw new UserError('받을 수 있는 스트림이 없는 영상입니다.', 422);

    job.filename = clipFilename(raw.title, range.start, range.end, request.output);
    job.state = 'cutting';
    const args = ffmpegArgs({
      ...range, source, output: request.output, mode: request.mode, title: raw.title,
      comment: watchUrl(request.id), outFile: job.file, requestSize: this.deps.requestSize,
    });
    await this.deps.run(args, job.abort.signal, (seconds) => { job.progress = Math.min(0.99, seconds / length); });
  }
}

/** 서명된 스트림 주소에는 접속 IP가 들어 있어 로그에 남기지 않는다. */
function withoutUrls(error: unknown): string {
  return String(error).replace(/https?:\/\/\S+/g, '<url>');
}
