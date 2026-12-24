import type { SavedJob } from './useJobs.ts';
import { api } from './api.ts';

export function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)}GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(bytes >= 1e7 ? 0 : 1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))}KB`;
}

function status(job: SavedJob): string {
  switch (job.state) {
    case 'queued': return `대기 ${job.queuePosition}번째`;
    case 'preparing': return '영상 확인 중';
    case 'cutting': return `자르는 중 ${Math.floor(job.progress * 100)}%`;
    case 'done': {
      const until = new Date(job.expiresAt!).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
      return `${formatSize(job.size!)}, ${until}까지 보관`;
    }
    case 'error': return job.error ?? '실패했습니다.';
    case 'canceled': return '취소됨';
  }
}

export function JobList({ jobs, onRemove }: { jobs: SavedJob[]; onRemove: (jobId: string) => void }) {
  if (!jobs.length) return null;
  return (
    <section aria-labelledby="jobs-title" className="mt-10">
      <h2 id="jobs-title" className="text-lg font-semibold">자른 영상</h2>
      <ul className="mt-3 divide-y divide-line border-y border-line">
        {jobs.map((job) => {
          const working = job.state === 'queued' || job.state === 'preparing' || job.state === 'cutting';
          return (
            <li key={job.jobId} className="py-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="truncate font-medium">{job.title}</p>
                  <p className="mt-0.5 font-mono text-xs text-muted tabular-nums">{job.detail}</p>
                  <p role="status" className={`mt-1 text-sm ${job.state === 'error' ? 'text-danger' : 'text-muted'}`}>{status(job)}</p>
                </div>
                <div className="flex gap-2">
                  {job.state === 'done' && <a className="btn border-ink!" href={api.fileUrl(job.jobId)} download>다운로드</a>}
                  <button type="button" className="btn" onClick={() => onRemove(job.jobId)}>{working ? '취소' : '삭제'}</button>
                </div>
              </div>
              {working && (
                <div className="mt-3 h-1.5 overflow-hidden bg-sunken" role="progressbar" aria-label="진행률" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(job.progress * 100)}>
                  <div className="h-full bg-mark transition-[width] duration-500" style={{ width: `${Math.max(2, job.progress * 100)}%` }} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
