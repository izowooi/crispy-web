export type JobName = 'daily' | 'weekly';

const KST = 9 * 3_600_000;
const DAY = 86_400_000;

/** now 이전에 마지막으로 돌아온 예정 시각. weekday는 0이 일요일이다. */
export function lastSlot(now: number, minutes: number, weekday?: number): number {
  const local = now + KST;
  let slot = Math.floor(local / DAY) * DAY + minutes * 60_000;
  if (slot > local) slot -= DAY;
  while (weekday !== undefined && new Date(slot).getUTCDay() !== weekday) slot -= DAY;
  return slot - KST;
}

/** 맥미니가 꺼져 있어 시각을 놓쳤으면 켜진 뒤에 한 번만 돌린다. */
export function dueJobs(now: number, last: Partial<Record<JobName, number>>): JobName[] {
  const due: JobName[] = [];
  if ((last.daily ?? 0) < lastSlot(now, 6 * 60 + 40)) due.push('daily');
  if ((last.weekly ?? 0) < lastSlot(now, 9 * 60, 2)) due.push('weekly');
  return due;
}
