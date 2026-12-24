export type Output = 'mp4' | 'mp3' | 'm4a';
/** precise: 다시 인코딩해 지정한 프레임에서 자른다. copy: 원본 스트림을 그대로 담는다. */
export type CutMode = 'precise' | 'copy';

export interface Quality {
  height: number;
  label: string;
  codec: 'h264' | 'av1' | 'vp9';
  /** 원본 영상+음성의 kbps. 예상 용량 계산용. */
  kbps: number;
}

export interface VideoInfo {
  id: string;
  title: string;
  channel: string;
  duration: number;
  thumbnail: string;
  qualities: Quality[];
  chapters: { title: string; start: number; end: number }[];
}

export interface JobRequest {
  id: string;
  start: number | null;
  end: number | null;
  output: Output;
  mode: CutMode;
  height: number;
}

export type JobState = 'queued' | 'preparing' | 'cutting' | 'done' | 'error' | 'canceled';

export interface JobView {
  jobId: string;
  state: JobState;
  /** 0~1 */
  progress: number;
  queuePosition: number;
  filename: string | null;
  size: number | null;
  error: string | null;
  expiresAt: number | null;
}
