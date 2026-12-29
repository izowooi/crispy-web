/** 화면에 두는 영상 칸은 언제나 3개다. 목록이 아무리 길어도 늘지 않는다. */
export const SLOTS = 3;
export const slotOf = (index: number) => ((index % SLOTS) + SLOTS) % SLOTS;

/** 각 칸이 맡을 목록 위치. 넘겨도 두 칸은 그대로 남아 이미 받은 영상을 다시 받지 않는다. */
export function slotIndexes(current: number, length: number): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: SLOTS }, () => null);
  for (const i of [current - 1, current, current + 1]) if (i >= 0 && i < length) out[slotOf(i)] = i;
  return out;
}

/** 손을 뗐을 때 넘길지 정한다. 짧게 튕겨도, 천천히 많이 끌어도 넘어간다. */
export function swipeTarget(dy: number, velocity: number, height: number): -1 | 0 | 1 {
  const flick = Math.abs(velocity) > 0.35 && Math.abs(dy) > 12 && Math.sign(velocity) === Math.sign(dy);
  if (!flick && Math.abs(dy) < height * 0.22) return 0;
  return dy < 0 ? 1 : -1;
}
