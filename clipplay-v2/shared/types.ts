export type Tier = 'hi' | 'lo';
export type ClipStatus = 'importing' | 'queued' | 'processing' | 'ready' | 'failed';

export interface Clip {
  id: string;
  title: string;
  description: string;
  emoji: string;
  duration: number;
  width: number;
  height: number;
  /** YYYY-MM-DD */
  filmingDate: string;
  createdAt: string;
  isPublic: boolean;
  status: ClipStatus;
  hasAudio: boolean;
  /** 변환할 때마다 바뀐다. 미디어 주소에 넣어 영구 캐시를 무효로 만든다. */
  rev: number;
  likes: number;
}
