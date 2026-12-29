import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Tuning } from '../../shared/tuning.ts';
import type { Clip } from '../../shared/types.ts';
import { BackIcon, HeartIcon, MuteIcon, PlayIcon, ShareIcon, SoundIcon } from '../icons.tsx';
import { mediaUrl, sendLike } from '../lib/api.ts';
import { ago, duration, longDate, stamp } from '../lib/dates.ts';
import { store } from '../lib/store.ts';
import { ftue, markLive, track } from '../lib/telemetry.ts';
import { toast } from '../toast.tsx';
import { FeedEngine, type EngineState } from './engine.ts';
import { slotIndexes, swipeTarget, SLOTS } from './slots.ts';

const SETTLE_MS = 260;
const DOUBLE_TAP_MS = 280;

interface FeedProps {
  clips: Clip[];
  start: number;
  title?: string;
  tuning: Tuning;
  onBack?: () => void;
  onIndex?: (clip: Clip, index: number) => void;
  onFirstFrame?: () => void;
}
interface Drag { id: number; x: number; y: number; dy: number; at: number; lastY: number; lastAt: number; velocity: number; axis: 'none' | 'y' | 'x' }

export function Feed({ clips, start, title, tuning, onBack, onIndex, onFirstFrame }: FeedProps) {
  const [index, setIndex] = useState(() => Math.min(Math.max(0, start), clips.length - 1));
  const [state, setState] = useState<EngineState | null>(null);
  const [ready, setReady] = useState<boolean[]>(() => Array.from({ length: SLOTS }, () => false));
  const [hint, setHint] = useState(() => store.get('hinted') !== '1' && clips.length > 1);
  const [heart, setHeart] = useState<{ x: number; y: number; key: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const track3 = useRef<HTMLDivElement>(null);
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const engine = useRef<FeedEngine | null>(null);
  const drag = useRef<Drag | null>(null);
  const settle = useRef<{ timer: number; finish: () => void } | null>(null);
  const tap = useRef<{ timer: number; at: number }>({ timer: 0, at: 0 });
  const wheelAt = useRef(0);
  const swipes = useRef(0);
  const at = useRef(index);
  const latest = useRef({ clips, onIndex, onFirstFrame, move: (_dir: -1 | 1, _via: string) => {} });
  const clip = clips[index];
  const liked = useLiked(clip);

  // 끌기 위치는 React를 거치지 않고 바로 쓴다. 구형 폰에서도 손가락을 놓치지 않는다.
  const shift = (y: number, animate: boolean) => {
    const el = track3.current;
    if (!el) return;
    el.style.transition = animate ? `transform ${SETTLE_MS}ms cubic-bezier(.22,.8,.3,1)` : 'none';
    el.style.transform = `translate3d(0,${y}px,0)`;
  };

  const show = useCallback((next: number) => {
    at.current = next;
    engine.current?.activate(next);
    const { clips: list, onIndex: notify } = latest.current;
    const target = list[next];
    if (!target) return;
    markLive({ index: next, swipes: swipes.current, clipId: target.id });
    notify?.(target, next);
  }, []);

  const move = useCallback((dir: -1 | 1, via: string) => {
    settle.current?.finish();
    const next = at.current + dir;
    const height = stage.current?.clientHeight ?? window.innerHeight;
    if (next < 0 || next >= latest.current.clips.length) {
      shift(0, true);
      if (dir === 1) toast('마지막 영상이에요');
      return;
    }
    swipes.current += 1;
    ftue('first_swipe', { via });
    if (store.get('hinted') !== '1') store.set('hinted', '1');
    setHint(false);
    show(next);
    shift(-dir * height, true);
    const finish = () => {
      if (!settle.current) return;
      window.clearTimeout(settle.current.timer);
      settle.current = null;
      // 칸의 자리와 끌기 위치를 같은 프레임에 바꿔야 깜빡이지 않는다.
      flushSync(() => { setIndex(next); setExpanded(false); });
      shift(0, false);
    };
    settle.current = { timer: window.setTimeout(finish, SETTLE_MS), finish };
  }, [show]);
  latest.current = { clips, onIndex, onFirstFrame, move };

  useLayoutEffect(() => {
    const list = videos.current.filter((v): v is HTMLVideoElement => v !== null);
    const next = new FeedEngine(list, tuning, {
      onState: setState,
      onReady: (slot, value) => {
        setReady((old) => old.map((v, i) => (i === slot ? value : v)));
        if (value) latest.current.onFirstFrame?.();
      },
      onEnded: () => latest.current.move(1, 'auto'),
    });
    engine.current = next;
    next.setClips(latest.current.clips);
    show(at.current);
    return () => {
      if (settle.current) window.clearTimeout(settle.current.timer);
      settle.current = null;
      window.clearTimeout(tap.current.timer);
      engine.current = null;
      next.destroy();
    };
  }, [tuning, show]);

  useEffect(() => {
    engine.current?.setClips(clips);
    if (at.current >= clips.length && clips.length) { setIndex(clips.length - 1); show(clips.length - 1); }
    else if (clips.length) engine.current?.activate(at.current);
  }, [clips, show]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, button, a')) return;
      const keys: Record<string, () => void> = {
        ArrowDown: () => move(1, 'key'), ArrowUp: () => move(-1, 'key'), j: () => move(1, 'key'), k: () => move(-1, 'key'),
        ' ': () => engine.current?.toggle(), m: () => setState((s) => { if (s) engine.current?.setMuted(!s.muted); return s; }),
        Escape: () => onBack?.(),
      };
      const run = keys[e.key];
      if (run) { e.preventDefault(); run(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move, onBack]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // 트랙패드는 한 번 쓸어도 이벤트가 수십 번 온다. 관성이 멎을 때까지 한 번으로 친다.
      const now = performance.now();
      const fresh = now - wheelAt.current > 160;
      wheelAt.current = now;
      if (fresh && Math.abs(e.deltaY) > 4) move(e.deltaY > 0 ? 1 : -1, 'wheel');
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [move]);

  const like = (on: boolean, x?: number, y?: number) => {
    if (!clip) return;
    if (x !== undefined && y !== undefined) setHeart({ x, y, key: Date.now() });
    if (on !== liked.on) liked.set(on);
  };

  const onTap = (x: number, y: number) => {
    if (!state) return;
    if (state.failed) return engine.current?.retry();
    if (state.needsTap) return engine.current?.toggle();
    // 처음 만졌을 때는 멈추지 말고 소리를 켠다. 소리가 안 난다고 느끼는 것이 첫 방문의 가장 흔한 막힘이다.
    if (state.soundBlocked) return engine.current?.setMuted(false);
    const now = performance.now();
    if (now - tap.current.at < DOUBLE_TAP_MS) {
      window.clearTimeout(tap.current.timer);
      tap.current.at = 0;
      return like(true, x, y);
    }
    tap.current = { at: now, timer: window.setTimeout(() => engine.current?.toggle(), DOUBLE_TAP_MS) };
  };

  const down = (e: ReactPointerEvent) => {
    if (drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    settle.current?.finish();
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dy: 0, at: e.timeStamp, lastY: e.clientY, lastAt: e.timeStamp, velocity: 0, axis: 'none' };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const dragMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.dy = e.clientY - d.y;
    if (d.axis === 'none' && Math.max(Math.abs(d.dy), Math.abs(e.clientX - d.x)) > 8) d.axis = Math.abs(d.dy) > Math.abs(e.clientX - d.x) ? 'y' : 'x';
    const dt = e.timeStamp - d.lastAt;
    if (dt > 8) {
      d.velocity = 0.6 * ((e.clientY - d.lastY) / dt) + 0.4 * d.velocity;
      d.lastY = e.clientY;
      d.lastAt = e.timeStamp;
    }
    if (d.axis !== 'y') return;
    const edge = (d.dy > 0 && at.current === 0) || (d.dy < 0 && at.current === clips.length - 1);
    shift(edge ? d.dy * 0.25 : d.dy, false);
  };
  const up = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (e.type === 'pointercancel') return shift(0, true);
    if (d.axis === 'none') return onTap(e.clientX, e.clientY);
    if (d.axis === 'x') {
      if (onBack && e.clientX - d.x > 90 && Math.abs(d.dy) < 60) onBack();
      return;
    }
    const velocity = e.timeStamp - d.lastAt > 80 ? 0 : d.velocity;
    const dir = swipeTarget(d.dy, velocity, stage.current?.clientHeight ?? window.innerHeight);
    if (dir === 0) shift(0, true);
    else move(dir, 'swipe');
  };

  if (!clip) return null;
  const share = async () => {
    const url = `${location.origin}/c/${clip.id}`;
    track('ui', { action: 'share' }, clip.id);
    try {
      if (navigator.share) await navigator.share({ title: clip.title, url });
      else { await navigator.clipboard.writeText(url); toast('주소를 복사했어요'); }
    } catch (error) {
      if ((error as DOMException).name !== 'AbortError') toast('공유하지 못했어요');
    }
  };

  return (
    <div className="feed" ref={stage}>
      <div className="feed-touch" role="application" aria-label="영상. 위아래로 넘기고, 누르면 멈춥니다."
        onPointerDown={down} onPointerMove={dragMove} onPointerUp={up} onPointerCancel={up}>
        <div className="feed-track" ref={track3}>
          {slotIndexes(index, clips.length).map((i, slot) => {
            const item = i === null ? undefined : clips[i];
            const wide = item ? item.width / Math.max(1, item.height) > 0.7 : false;
            return (
              <div key={slot} className={`slide${wide ? ' wide' : ''}`} style={{ transform: `translate3d(0,${((i ?? index + 9) - index) * 100}%,0)` }}>
                {item && wide && <img className="slide-back" src={mediaUrl(item, 'thumb.jpg')} alt="" />}
                {item && <img className="slide-poster" key={item.id} src={mediaUrl(item, 'poster.jpg')} alt="" decoding="async" />}
                <video ref={(el) => { videos.current[slot] = el; }} className={ready[slot] && item ? 'on' : ''} playsInline muted preload="none" tabIndex={-1} />
              </div>
            );
          })}
        </div>
        {heart && <span key={heart.key} className="burst" style={{ left: heart.x, top: heart.y }} onAnimationEnd={() => setHeart(null)}><HeartIcon /></span>}
      </div>

      <header className="feed-top">
        {onBack && <button className="round" onClick={onBack} aria-label="뒤로"><BackIcon /></button>}
        {title && <h1>{title}<small>{index + 1} / {clips.length}</small></h1>}
      </header>

      {state?.soundBlocked && !state.needsTap && (
        <button className="sound-pill" onClick={() => engine.current?.setMuted(false)}><MuteIcon /> 눌러서 소리 켜기</button>
      )}
      {state && (state.needsTap || (!state.playing && !state.buffering && !state.failed)) && <span className="big-play" aria-hidden="true"><PlayIcon /></span>}
      {state?.buffering && <span className="spinner late" role="status" aria-label="불러오는 중" />}
      {state?.failed && (
        <div className="feed-fail" role="alert">
          <p>영상을 불러오지 못했어요.</p>
          <button className="button" onClick={() => engine.current?.retry()}>다시 시도</button>
        </div>
      )}
      {hint && state?.playing && !state.soundBlocked && <div className="swipe-hint" aria-hidden="true"><i /><span>위로 넘기면 다음 영상</span></div>}

      <aside className="rail">
        <button onClick={() => like(!liked.on)} aria-pressed={liked.on} aria-label="좋아요" className={liked.on ? 'liked' : ''}><HeartIcon /><small>{liked.count || ''}</small></button>
        <button onClick={() => void share()} aria-label="공유"><ShareIcon /></button>
        <button onClick={() => engine.current?.setMuted(!state?.muted)} aria-label={state?.muted ? '소리 켜기' : '소리 끄기'}>{state?.muted ? <MuteIcon /> : <SoundIcon />}</button>
      </aside>

      <section className="caption" onClick={() => setExpanded((v) => !v)}>
        <time dateTime={clip.filmingDate} title={longDate(clip.filmingDate)}>{stamp(clip.filmingDate)}</time><span className="when">{ago(clip.filmingDate)}</span>
        <h2>{clip.emoji} {clip.title}{!clip.isPublic && <em>비공개</em>}</h2>
        {clip.description && <p className={expanded ? 'open' : ''}>{clip.description}</p>}
      </section>
      <SeekBar engine={engine} clipId={clip.id} />
    </div>
  );
}

function SeekBar({ engine, clipId }: { engine: React.RefObject<FeedEngine | null>; clipId: string }) {
  const fill = useRef<HTMLElement>(null);
  const label = useRef<HTMLElement>(null);
  const seeking = useRef(false);
  const [active, setActive] = useState(false);
  useEffect(() => {
    const paint = () => {
      if (seeking.current || !engine.current || !fill.current) return;
      const { time, duration: total } = engine.current.position();
      fill.current.style.transform = `scaleX(${total ? Math.min(1, time / total) : 0})`;
    };
    paint();
    const timer = window.setInterval(paint, 200);
    return () => window.clearInterval(timer);
  }, [engine, clipId]);
  const scrub = (e: ReactPointerEvent, commit: boolean) => {
    const box = e.currentTarget.getBoundingClientRect();
    const part = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const total = engine.current?.position().duration ?? 0;
    if (fill.current) fill.current.style.transform = `scaleX(${part})`;
    if (label.current) label.current.textContent = `${duration(part * total)} / ${duration(total)}`;
    if (commit) engine.current?.seek(part * total);
  };
  return (
    <div className={`seek${active ? ' active' : ''}`} role="presentation"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); seeking.current = true; setActive(true); scrub(e, false); }}
      onPointerMove={(e) => { if (seeking.current) scrub(e, false); }}
      onPointerUp={(e) => { if (seeking.current) { scrub(e, true); seeking.current = false; setActive(false); } }}
      onPointerCancel={() => { seeking.current = false; setActive(false); }}>
      <b ref={label} /><span><i ref={fill} /></span>
    </div>
  );
}

const likedSet = new Set<string>(store.json<string[]>('liked', []));
const counts = new Map<string, number>();
export const isLiked = (id: string) => likedSet.has(id);

function useLiked(clip: Clip | undefined) {
  const [, redraw] = useState(0);
  const id = clip?.id ?? '';
  return {
    on: likedSet.has(id),
    count: counts.get(id) ?? clip?.likes ?? 0,
    set: (on: boolean) => {
      const before = counts.get(id) ?? clip?.likes ?? 0;
      const apply = (value: boolean, count: number) => {
        if (value) likedSet.add(id); else likedSet.delete(id);
        counts.set(id, Math.max(0, count));
        store.set('liked', JSON.stringify([...likedSet]));
        redraw((n) => n + 1);
      };
      apply(on, before + (on ? 1 : -1));
      sendLike(id, on).then(({ likes }) => apply(on, likes), () => { apply(!on, before); toast('좋아요를 저장하지 못했어요'); });
    },
  };
}
