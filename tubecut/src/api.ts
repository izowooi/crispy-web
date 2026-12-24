import type { CutMode, JobView, Output, VideoInfo } from '../shared/types.ts';

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers: { 'X-TubeCut': '1', 'Content-Type': 'application/json' } });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    // Cloudflare Access 세션이 끝나면 로그인 주소로 넘어가면서 fetch가 막힌다.
    throw new ApiError('서버에 연결하지 못했습니다. 로그인이 만료됐을 수 있으니 페이지를 새로고침하세요.', 0);
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new ApiError(body?.error ?? `요청이 실패했습니다 (${response.status}).`, response.status);
  return body as T;
}

export interface CreateJob {
  url: string;
  start: number | null;
  end: number | null;
  output: Output;
  mode: CutMode;
  height: number;
}

export const api = {
  info: (url: string, signal: AbortSignal) => call<VideoInfo>(`/api/info?url=${encodeURIComponent(url)}`, { signal }),
  create: (job: CreateJob) => call<JobView>('/api/jobs', { method: 'POST', body: JSON.stringify(job) }),
  job: (id: string) => call<JobView>(`/api/jobs/${id}`),
  remove: (id: string) => call<void>(`/api/jobs/${id}`, { method: 'DELETE' }),
  fileUrl: (id: string) => `/api/jobs/${id}/file`,
};
