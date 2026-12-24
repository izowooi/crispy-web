import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { formatTime, MIN_CLIP_SECONDS } from '../shared/time.ts';
import type { VideoInfo } from '../shared/types.ts';

interface Props {
  duration: number;
  start: number;
  end: number;
  now: number | null;
  chapters: VideoInfo['chapters'];
  onChange: (edge: 'start' | 'end', seconds: number) => void;
  onSeek: (seconds: number) => void;
}

export function Timeline({ duration, start, end, now, chapters, onChange, onSeek }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const percent = (seconds: number) => `${Math.min(100, Math.max(0, (seconds / duration) * 100))}%`;

  const move = (edge: 'start' | 'end', seconds: number) => {
    const limited = edge === 'start'
      ? Math.min(Math.max(0, seconds), end - MIN_CLIP_SECONDS)
      : Math.max(Math.min(duration, seconds), start + MIN_CLIP_SECONDS);
    onChange(edge, Math.round(limited * 10) / 10);
  };
  const secondsAt = (clientX: number) => {
    const box = track.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * duration;
  };

  const handle = (edge: 'start' | 'end') => {
    const value = edge === 'start' ? start : end;
    return (
      <div
        role="slider"
        tabIndex={0}
        aria-label={edge === 'start' ? '시작 지점' : '끝 지점'}
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={value}
        aria-valuetext={formatTime(value)}
        className={`absolute inset-y-0 z-10 flex w-11 cursor-ew-resize touch-none items-center ${edge === 'start' ? '-translate-x-full justify-end' : 'justify-start'}`}
        style={{ left: percent(value) }}
        onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) move(edge, secondsAt(event.clientX));
        }}
        onPointerUp={() => onSeek(value)}
        onKeyDown={(event: KeyboardEvent) => {
          const step = event.shiftKey ? 10 : event.altKey ? 0.1 : 1;
          const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
          if (!direction) return;
          event.preventDefault();
          move(edge, value + direction * step);
        }}
      >
        <span className={`h-14 w-3 bg-ink ${edge === 'start' ? 'rounded-l' : 'rounded-r'}`} />
      </div>
    );
  };

  return (
    <div className="px-3">
      <div
        ref={track}
        className="relative h-14 cursor-pointer"
        onPointerDown={(event) => onSeek(secondsAt(event.clientX))}
      >
        <div className="absolute inset-x-0 inset-y-2 bg-sunken" />
        <div className="absolute inset-y-0 bg-mark" style={{ left: percent(start), width: percent(end - start) }} />
        {chapters.slice(1).map((chapter) => (
          <span key={chapter.start} className="absolute inset-y-2 w-px bg-control" style={{ left: percent(chapter.start) }} />
        ))}
        {now !== null && (
          <span className="pointer-events-none absolute -inset-y-1 z-20 w-0.5 bg-[#e5342b]" style={{ left: percent(now) }} />
        )}
        {handle('start')}
        {handle('end')}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-xs text-muted tabular-nums">
        <span>0:00</span>
        <span>{formatTime(Math.floor(duration))}</span>
      </div>
    </div>
  );
}
