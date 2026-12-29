/** 사파리 비공개 모드나 저장 공간 부족에서도 앱이 멈추지 않게 감싼다. */
export const store = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string): void {
    try { localStorage.setItem(key, value); } catch { /* 저장하지 못해도 이번 방문에는 문제없다 */ }
  },
  json<T>(key: string, fallback: T): T {
    try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback; } catch { return fallback; }
  },
};

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const savedDevice = store.get('device');
export const firstVisit = savedDevice === null;
export const deviceId = savedDevice ?? newId();
if (firstVisit) store.set('device', deviceId);

export const prefs = {
  get sound() { return store.get('sound') !== 'off'; },
  set sound(on: boolean) { store.set('sound', on ? 'on' : 'off'); },
  get autoNext() { return store.get('autoNext') === 'on'; },
  set autoNext(on: boolean) { store.set('autoNext', on ? 'on' : 'off'); },
  get dataSaver() { return store.get('dataSaver') === 'on'; },
  set dataSaver(on: boolean) { store.set('dataSaver', on ? 'on' : 'off'); },
};
