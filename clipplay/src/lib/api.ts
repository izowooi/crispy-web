import type { Boot } from '../../shared/boot.ts';
import type { Clip } from '../../shared/types.ts';
import { deviceId } from './store.ts';

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.json === undefined ? 'GET' : 'POST'),
      headers: { 'X-Clip': '1', ...(init.json === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(init.json === undefined ? {} : { body: JSON.stringify(init.json) }),
    });
  } catch {
    throw new ApiError('인터넷 연결을 확인해 주세요.', 0);
  }
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new ApiError(body?.error ?? '서버에 연결하지 못했습니다.', res.status);
  return body;
}

export function readBoot(): Boot | null {
  try {
    const raw = document.getElementById('boot')?.textContent;
    return raw ? (JSON.parse(raw) as Boot) : null;
  } catch {
    return null;
  }
}
export const fetchBoot = () => api<Boot>('/api/boot');
export const sendLike = (id: string, on: boolean) => api<{ likes: number }>(`/api/clips/${id}/like`, { json: { device: deviceId, on } });

type MediaFile = 'hi.mp4' | 'lo.mp4' | 'poster.jpg' | 'thumb.jpg';
export const mediaUrl = (clip: Pick<Clip, 'id' | 'rev'>, file: MediaFile) => `/m/${clip.id}/${file}?v=${clip.rev}`;
