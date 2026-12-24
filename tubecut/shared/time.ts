/** "83", "1:23", "1:02:03.5", "1h2m3s"를 초로 바꾼다. 빈 문자열은 null, 해석할 수 없으면 NaN. */
export function parseTime(input: string): number | null {
  const text = input.trim().toLowerCase();
  if (!text) return null;

  const units = text.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/);
  if (units && (units[1] || units[2] || units[3])) {
    return Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0);
  }

  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d{1,3})?$/.test(text)) return NaN;
  const parts = text.split(':').map(Number);
  if (parts.slice(1).some((part) => part >= 60)) return NaN;
  return roundMs(parts.reduce((total, part) => total * 60 + part, 0));
}

export function roundMs(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

/** 83.5 → "1:23.5", 3723 → "1:02:03" */
export function formatTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms / 60_000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  const fraction = ms % 1000 ? `.${String(ms % 1000).padStart(3, '0').replace(/0+$/, '')}` : '';
  const ss = String(s).padStart(2, '0');
  return (h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`) + fraction;
}

export const MIN_CLIP_SECONDS = 0.1;

export type RangeResult = { start: number; end: number } | { error: string };

/** 시작만, 끝만, 둘 다 넣은 경우를 실제 구간으로 확정한다. null은 영상의 처음 또는 끝을 뜻한다. */
export function resolveRange(start: number | null, end: number | null, duration: number): RangeResult {
  if (Number.isNaN(start)) return { error: '시작 시간을 읽을 수 없습니다. 1:23 또는 83처럼 입력하세요.' };
  if (Number.isNaN(end)) return { error: '끝 시간을 읽을 수 없습니다. 1:23 또는 83처럼 입력하세요.' };
  const from = start ?? 0;
  const to = Math.min(end ?? duration, duration);
  if (from < 0) return { error: '시작 시간은 0보다 작을 수 없습니다.' };
  if (from >= duration) return { error: `시작 시간이 영상 길이(${formatTime(duration)})를 넘었습니다.` };
  if (to - from < MIN_CLIP_SECONDS) return { error: '끝 시간은 시작 시간보다 뒤여야 합니다.' };
  return { start: roundMs(from), end: roundMs(to) };
}
