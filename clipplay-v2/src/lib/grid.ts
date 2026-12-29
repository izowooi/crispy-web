import type { Clip } from '../../shared/types.ts';

export type Row = { kind: 'head'; key: string; label: string; count: number; top: number; height: number }
  | { kind: 'cells'; key: string; clips: { clip: Clip; index: number }[]; top: number; height: number };

const HEAD = 52;

/** 달별 제목과 썸네일 줄의 위치를 미리 계산한다. 화면에는 보이는 줄만 그린다. */
export function layoutGrid(clips: Clip[], columns: number, width: number, gap = 3): { rows: Row[]; height: number } {
  const cell = (width - gap * (columns - 1)) / columns;
  const rowHeight = Math.round((cell * 4) / 3) + gap;
  const rows: Row[] = [];
  let top = 0;
  for (let i = 0; i < clips.length;) {
    const month = clips[i]!.filmingDate.slice(0, 7);
    let end = i;
    while (end < clips.length && clips[end]!.filmingDate.slice(0, 7) === month) end++;
    const [y, m] = month.split('-').map(Number);
    rows.push({ kind: 'head', key: `h${month}-${i}`, label: `${y}년 ${m}월`, count: end - i, top, height: HEAD });
    top += HEAD;
    for (; i < end; i += columns) {
      const slice = clips.slice(i, Math.min(end, i + columns)).map((clip, k) => ({ clip, index: i + k }));
      rows.push({ kind: 'cells', key: slice[0]!.clip.id, clips: slice, top, height: rowHeight });
      top += rowHeight;
    }
    i = end;
  }
  return { rows, height: top };
}

/** 이분 탐색으로 보이는 범위만 고른다. */
export function visibleRows(rows: Row[], from: number, to: number): Row[] {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.top + rows[mid]!.height < from) lo = mid + 1;
    else hi = mid;
  }
  const out: Row[] = [];
  for (let i = lo; i < rows.length && rows[i]!.top <= to; i++) out.push(rows[i]!);
  return out;
}
