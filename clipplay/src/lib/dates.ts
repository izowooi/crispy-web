import type { Clip } from '../../shared/types.ts';

const parts = (date: string) => date.split('-').map(Number) as [number, number, number];
const dayNumber = (date: string) => { const [y, m, d] = parts(date); return Date.UTC(y, m - 1, d) / 86_400_000; };
export const todayKst = (now = Date.now()) => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);

export const longDate = (date: string) => { const [y, m, d] = parts(date); return `${y}년 ${m}월 ${d}일`; };
/** 필름 카메라가 사진 구석에 찍던 날짜 */
export const stamp = (date: string) => { const [y, m, d] = parts(date); return `'${String(y % 100).padStart(2, '0')} ${String(m).padStart(2, ' ')} ${String(d).padStart(2, ' ')}`; };

export function ago(date: string, today = todayKst()): string {
  const days = dayNumber(today) - dayNumber(date);
  if (days <= 0) return '오늘';
  if (days === 1) return '어제';
  if (days < 30) return `${days}일 전`;
  const [y, m, d] = parts(date);
  const [ty, tm, td] = parts(today);
  const months = Math.max(1, (ty - y) * 12 + tm - m - (td < d ? 1 : 0));
  return months < 12 ? `${months}달 전` : `${Math.floor(months / 12)}년 전`;
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 지난 해들의 오늘 무렵(앞뒤 3일). 연말연시에도 이어진다. */
export function onThisDay(clips: Clip[], today = todayKst(), within = 3): Clip[] {
  const [ty, tm, td] = parts(today);
  return clips.filter((c) => {
    const [y, m, d] = parts(c.filmingDate);
    if (dayNumber(today) - dayNumber(c.filmingDate) < 180) return false;
    return [-1, 0, 1].some((shift) => Math.abs(Date.UTC(y, m - 1, d) - Date.UTC(y + shift, tm - 1, td)) / 86_400_000 <= within) && y <= ty;
  });
}

export const onDate = (clips: Clip[], month: number, day: number) =>
  clips.filter((c) => { const [, m, d] = parts(c.filmingDate); return m === month && d === day; });
export const inYear = (clips: Clip[], year: number) => clips.filter((c) => parts(c.filmingDate)[0] === year);
export const years = (clips: Clip[]) => [...new Set(clips.map((c) => parts(c.filmingDate)[0]))].sort((a, b) => b - a);

export function shuffle<T>(items: T[], random = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** 달마다 하나씩 골라 오래된 순으로 잇는다. */
export function onePerMonth(clips: Clip[], random = Math.random): Clip[] {
  const months = new Map<string, Clip[]>();
  for (const c of clips) {
    const key = c.filmingDate.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), c]);
  }
  return [...months].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, list]) => list[Math.floor(random() * list.length)]!);
}
