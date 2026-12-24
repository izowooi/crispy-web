import { useCallback, useEffect, useRef, useState } from 'react';
import type { JobView } from '../shared/types.ts';
import { api, ApiError, type CreateJob } from './api.ts';

export interface SavedJob extends JobView {
  title: string;
  detail: string;
}

const KEY = 'tubecut.jobs';
const finished = (job: JobView) => ['done', 'error', 'canceled'].includes(job.state);

function load(): SavedJob[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedJob[];
    return saved.filter((job) => !job.expiresAt || job.expiresAt > Date.now());
  } catch {
    return [];
  }
}

export function saveFile(jobId: string) {
  const link = document.createElement('a');
  link.href = api.fileUrl(jobId);
  link.download = '';
  link.click();
}

export function useJobs() {
  const [jobs, setJobs] = useState<SavedJob[]>(load);
  const current = useRef(jobs);
  const autoSave = useRef(new Set<string>());
  current.current = jobs;

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(jobs.slice(0, 20))); } catch { /* 저장소를 못 쓰면 이번 화면에서만 유지한다 */ }
  }, [jobs]);

  const patch = useCallback((jobId: string, view: Partial<JobView>) => {
    setJobs((list) => list.map((job) => (job.jobId === jobId ? { ...job, ...view } : job)));
  }, []);

  const refresh = useCallback(async (jobId: string) => {
    try {
      const view = await api.job(jobId);
      patch(jobId, view);
      if (view.state === 'done' && autoSave.current.delete(jobId)) saveFile(jobId);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) setJobs((list) => list.filter((job) => job.jobId !== jobId));
    }
  }, [patch]);

  // 서버가 재시작됐으면 저장해 둔 목록의 파일은 없다.
  useEffect(() => { current.current.filter(finished).forEach((job) => void refresh(job.jobId)); }, [refresh]);

  const pending = jobs.some((job) => !finished(job));
  useEffect(() => {
    if (!pending) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await Promise.all(current.current.filter((job) => !finished(job)).map((job) => refresh(job.jobId)));
      if (live) timer = setTimeout(tick, 700);
    };
    timer = setTimeout(tick, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [pending, refresh]);

  const create = useCallback(async (request: CreateJob, title: string, detail: string) => {
    const view = await api.create(request);
    autoSave.current.add(view.jobId);
    setJobs((list) => [{ ...view, title, detail }, ...list]);
  }, []);

  const remove = useCallback(async (jobId: string) => {
    setJobs((list) => list.filter((job) => job.jobId !== jobId));
    await api.remove(jobId).catch(() => undefined);
  }, []);

  return { jobs, create, remove };
}
