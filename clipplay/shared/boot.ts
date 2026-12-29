import type { TuningMap } from './tuning.ts';
import type { Clip } from './types.ts';

/** 서버가 HTML에 함께 넣어 보내는 첫 데이터. 왕복 한 번을 줄여 첫 화면을 앞당긴다. */
export interface Boot {
  clips: Clip[];
  admin: boolean;
  tuning: TuningMap;
  build: string;
  firebase: Record<string, string> | null;
}
