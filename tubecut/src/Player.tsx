import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';

interface YTPlayer {
  getCurrentTime(): number;
  getPlayerState(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  destroy(): void;
}

declare global {
  interface Window {
    YT?: { Player: new (element: HTMLElement, options: object) => YTPlayer };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let loading: Promise<void> | null = null;
function loadApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve();
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => { loading = null; reject(new Error('iframe_api')); };
    document.head.append(script);
  });
  return loading;
}

const PLAYING = 1;

export interface PlayerHandle {
  time(): number | null;
  seek(seconds: number): void;
  toggle(): void;
  playRange(start: number, end: number): void;
}

interface Props {
  videoId: string;
  startAt: number;
  onTime: (seconds: number) => void;
  onReady: (ready: boolean) => void;
  ref: Ref<PlayerHandle>;
}

export function Player({ videoId, startAt, onTime, onReady, ref }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const stopAt = useRef<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    let created: YTPlayer | null = null;
    setFailed(false);
    onReady(false);
    const fail = () => { if (live) { player.current = null; setFailed(true); onReady(false); } };

    loadApi().then(() => {
      if (!live || !host.current) return;
      const slot = document.createElement('div');
      host.current.replaceChildren(slot);
      created = new window.YT!.Player(slot, {
        width: '100%', height: '100%', videoId,
        playerVars: { playsinline: 1, rel: 0, start: Math.floor(startAt) },
        events: {
          onReady: () => { if (live) { player.current = created; onReady(true); } },
          onError: fail,
        },
      });
    }).catch(fail);

    const timer = setInterval(() => {
      const current = player.current;
      if (!current) return;
      const now = current.getCurrentTime();
      onTime(now);
      if (stopAt.current !== null && now >= stopAt.current) {
        stopAt.current = null;
        current.pauseVideo();
      }
    }, 100);

    return () => {
      live = false;
      clearInterval(timer);
      player.current = null;
      stopAt.current = null;
      created?.destroy();
    };
    // startAt은 처음 불러올 때만 쓴다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  useImperativeHandle(ref, () => ({
    time: () => player.current?.getCurrentTime() ?? null,
    seek: (seconds) => { stopAt.current = null; player.current?.seekTo(seconds, true); },
    toggle: () => {
      const current = player.current;
      if (!current) return;
      stopAt.current = null;
      if (current.getPlayerState() === PLAYING) current.pauseVideo();
      else current.playVideo();
    },
    playRange: (start, end) => {
      const current = player.current;
      if (!current) return;
      host.current?.scrollIntoView({ block: 'nearest' });
      current.seekTo(start, true);
      current.playVideo();
      // seek이 반영되기 전의 옛 위치로 바로 멈추지 않게 한다.
      stopAt.current = null;
      setTimeout(() => { if (player.current === current) stopAt.current = end; }, 400);
    },
  }), []);

  return (
    <div className="relative aspect-video overflow-hidden rounded-lg bg-black">
      <div ref={host} className="size-full" />
      {failed && (
        <p className="absolute inset-0 grid place-items-center bg-[#16181b] p-6 text-center text-sm text-white">
          이 영상은 미리보기를 지원하지 않습니다. 아래에 시간을 직접 입력하면 자를 수 있습니다.
        </p>
      )}
    </div>
  );
}
