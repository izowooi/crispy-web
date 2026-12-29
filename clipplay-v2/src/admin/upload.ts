import { api, ApiError } from '../lib/api.ts';

/** 조각 하나를 올린다. fetch는 올리는 중의 진행률을 알려 주지 않아 XHR을 쓴다. */
function putChunk(url: string, body: Blob, onProgress: (sent: number) => void, signal: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('X-Clip', '1');
    xhr.timeout = 180_000;
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    const fail = () => reject(new ApiError('연결이 끊겼습니다.', 0));
    xhr.onerror = fail;
    xhr.ontimeout = fail;
    xhr.onabort = () => reject(new DOMException('취소', 'AbortError'));
    xhr.onload = () => {
      const data = (() => { try { return JSON.parse(xhr.responseText) as { received?: number; error?: string }; } catch { return {}; } })();
      if (xhr.status === 200 && typeof data.received === 'number') resolve(data.received);
      else reject(new ApiError(data.error ?? '올리지 못했습니다.', xhr.status));
    };
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 끊기면 서버가 받은 자리부터 이어 올린다. */
export async function uploadFile(file: File, onProgress: (part: number) => void, signal: AbortSignal): Promise<string> {
  const { id, chunk } = await api<{ id: string; chunk: number }>('/api/admin/uploads', { json: { size: file.size } });
  let offset = 0;
  let tries = 0;
  while (offset < file.size) {
    const from = offset;
    try {
      offset = await putChunk(`/api/admin/uploads/${id}?offset=${from}`, file.slice(from, from + chunk), (sent) => onProgress((from + sent) / file.size), signal);
      tries = 0;
    } catch (error) {
      const status = error instanceof ApiError ? error.status : -1;
      const temporary = status === 0 || status === 409 || status >= 500;
      if (signal.aborted || !temporary || ++tries > 6) throw error;
      await wait(Math.min(15_000, 1000 * 2 ** tries));
      offset = await api<{ received: number }>(`/api/admin/uploads/${id}`).then((r) => r.received, () => from);
    }
  }
  return id;
}
