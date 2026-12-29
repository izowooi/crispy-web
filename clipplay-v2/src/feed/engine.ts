import type { Tuning } from '../../shared/tuning.ts';
import type { Clip, Tier } from '../../shared/types.ts';
import { mediaUrl } from '../lib/api.ts';
import { klass, slowNetwork } from '../lib/device.ts';
import { recordTrace } from '../lib/firebase.ts';
import { prefs } from '../lib/store.ts';
import { ftue, reportError, track } from '../lib/telemetry.ts';
import { slotIndexes, slotOf, SLOTS } from './slots.ts';

export interface EngineState {
  playing: boolean;
  /** 브라우저가 소리를 막아 음소거로 틀고 있다 */
  soundBlocked: boolean;
  muted: boolean;
  /** 저전력 모드 등으로 자동 재생이 아예 막혔다 */
  needsTap: boolean;
  buffering: boolean;
  failed: boolean;
}
const INITIAL: EngineState = { playing: false, soundBlocked: false, muted: true, needsTap: false, buffering: true, failed: false };

interface Slot { video: HTMLVideoElement; clip: Clip | null; tier: Tier; ready: boolean; retries: number }
interface View { clip: Clip; activatedAt: number; startupMs: number; watchMs: number; stalls: number; resumedAt: number }

export interface EngineHooks {
  onState(state: EngineState): void;
  onReady(slot: number, ready: boolean): void;
  onEnded(): void;
}

/**
 * <video> 3개를 처음 한 번만 만들어 끝까지 돌려쓴다.
 *
 * - 요소를 새로 만들지 않으므로 iOS에서 한 번 켠 소리가 다음 영상에도 이어지고, 디코더가 쌓이지 않는다.
 * - 재생은 언제나 하나뿐이고, 쓰지 않는 요소는 src를 비워 디코더와 버퍼를 돌려준다.
 */
export class FeedEngine {
  private readonly slots: Slot[];
  private readonly hooks: EngineHooks;
  private readonly tuning: Tuning;
  private clips: Clip[] = [];
  private index = -1;
  private state: EngineState = { ...INITIAL };
  private view: View | null = null;
  private userPaused = false;
  private sessionTier: Tier | null = null;
  private sessionDowngrades = 0;
  private seen = 0;
  private lastTime = -1;
  private stuckSince = 0;
  private trimTimer = 0;
  private readonly watchdog: number;
  private readonly listeners = new AbortController();

  constructor(videos: HTMLVideoElement[], tuning: Tuning, hooks: EngineHooks) {
    if (videos.length !== SLOTS) throw new Error('영상 칸 수가 맞지 않습니다.');
    this.tuning = tuning;
    this.hooks = hooks;
    this.slots = videos.map((video) => ({ video, clip: null, tier: 'hi', ready: false, retries: 0 }));
    this.slots.forEach((slot, i) => this.bind(slot, i));
    this.state.muted = !prefs.sound;
    this.watchdog = window.setInterval(() => this.watch(), 500);
    const { signal } = this.listeners;
    document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? this.suspend() : this.wake()), { signal });
    window.addEventListener('pagehide', () => this.suspend(), { signal });
  }

  private bind(slot: Slot, i: number): void {
    const { video } = slot;
    const { signal } = this.listeners;
    const current = () => this.slots[slotOf(this.index)] === slot;
    const on = (type: keyof HTMLMediaElementEventMap, run: () => void) => video.addEventListener(type, run, { signal });
    video.playsInline = true;
    video.disableRemotePlayback = true;
    on('playing', () => {
      if (!current()) return void video.pause();
      this.firstFrame(slot, i);
      this.stuckSince = 0;
      if (this.view) this.view.resumedAt ||= performance.now();
      this.set({ playing: true, buffering: false, needsTap: false, failed: false });
    });
    on('timeupdate', () => { if (current() && video.currentTime > 0 && !video.paused) this.firstFrame(slot, i); });
    on('pause', () => { if (current()) { this.addWatch(); this.set({ playing: false }); } });
    on('waiting', () => {
      if (!current() || video.paused) return;
      this.addWatch();
      if (this.view?.startupMs) this.view.stalls += 1;
      this.set({ buffering: true });
    });
    on('canplaythrough', () => { if (current()) this.preloadNext(); });
    on('ended', () => {
      if (!current()) return;
      if (prefs.autoNext && this.index < this.clips.length - 1) this.hooks.onEnded();
      else { video.currentTime = 0; void this.play(slot); }
    });
    on('error', () => this.onError(slot));
  }

  private set(patch: Partial<EngineState>): void {
    const next = { ...this.state, ...patch };
    if ((Object.keys(patch) as (keyof EngineState)[]).every((k) => this.state[k] === next[k])) return;
    this.state = next;
    this.hooks.onState(next);
  }

  setClips(clips: Clip[]): void {
    this.clips = clips;
  }

  /** 목록의 index번째를 튼다. 손가락을 떼는 순간 불러 화면이 넘어가는 동안 이미 재생이 시작되게 한다. */
  activate(index: number): void {
    const clip = this.clips[index];
    if (!clip) return;
    if (index === this.index && this.slots[slotOf(index)]?.clip?.id === clip.id) return;
    this.finishView();
    const old = this.slots[slotOf(this.index)];
    if (this.index >= 0 && old && old !== this.slots[slotOf(index)]) old.video.pause();
    this.index = index;
    this.userPaused = false;
    this.lastTime = -1;
    this.stuckSince = 0;

    const wanted = slotIndexes(index, this.clips.length);
    this.slots.forEach((slot, i) => {
      const at = wanted[i];
      const next = at === null || at === undefined ? null : this.clips[at] ?? null;
      // 다음 영상은 지금 것을 충분히 받은 뒤에 받는다. 지나온 영상은 설정에 따라 비운다.
      const keep = next !== null && slot.clip?.id === next.id && slot.clip.rev === next.rev && (at === index || at === index + 1 || this.tuning.keepPrev);
      // 방금 보던 영상은 화면에서 다 밀려난 뒤에 비운다. 바로 비우면 넘기는 중에 표지로 바뀌어 튄다.
      if (at === index - 1 && slot === old && next) slot.video.pause();
      else if (!keep) this.release(slot, i);
      else if (at !== index) slot.video.pause();
    });
    window.clearTimeout(this.trimTimer);
    if (!this.tuning.keepPrev) this.trimTimer = window.setTimeout(() => {
      const prev = this.slots[slotOf(this.index - 1)];
      if (prev && prev.clip?.id === this.clips[this.index - 1]?.id) this.release(prev, this.slots.indexOf(prev));
    }, 450);

    const slot = this.slots[slotOf(index)]!;
    if (!slot.clip) this.load(slot, clip, this.pickTier(), 'auto');
    else if (slot.video.currentTime > 0) slot.video.currentTime = 0;
    slot.retries = 0;
    this.view = { clip, activatedAt: performance.now(), startupMs: 0, watchMs: 0, stalls: 0, resumedAt: 0 };
    this.set({ buffering: slot.video.readyState < 3, failed: false, needsTap: false });
    void this.play(slot);
    if (slot.video.readyState >= 4) this.preloadNext();
    this.seen += 1;
    if (this.seen === 3) ftue('third_clip');
  }

  private pickTier(): Tier {
    if (prefs.dataSaver || slowNetwork()) return 'lo';
    return this.sessionTier ?? this.tuning.tier;
  }

  private load(slot: Slot, clip: Clip, tier: Tier, preload: 'auto' | 'metadata', at = 0): void {
    slot.clip = clip;
    slot.tier = tier;
    slot.video.preload = preload;
    slot.video.src = mediaUrl(clip, tier === 'hi' ? 'hi.mp4' : 'lo.mp4') + (at > 0.5 ? `#t=${at.toFixed(1)}` : '');
    slot.video.load();
  }

  private release(slot: Slot, i: number): void {
    if (slot.ready) { slot.ready = false; this.hooks.onReady(i, false); }
    if (!slot.clip) return;
    slot.clip = null;
    slot.video.pause();
    // src를 비우고 load()까지 불러야 WebKit이 디코더와 받은 데이터를 놓는다.
    slot.video.removeAttribute('src');
    slot.video.load();
  }

  private preloadNext(): void {
    if (!this.tuning.preloadNext || slowNetwork()) return;
    const clip = this.clips[this.index + 1];
    const slot = this.slots[slotOf(this.index + 1)];
    if (!clip || !slot || slot.clip) return;
    this.load(slot, clip, this.pickTier(), 'auto');
  }

  private async play(slot: Slot): Promise<void> {
    const { video } = slot;
    const clip = slot.clip;
    const stale = () => this.slots[slotOf(this.index)] !== slot || slot.clip !== clip;
    video.muted = this.state.muted;
    try {
      await video.play();
      return;
    } catch (error) {
      if (stale() || (error as DOMException).name !== 'NotAllowedError') return;
    }
    if (!video.muted) {
      // 사용자가 화면을 만지기 전에는 소리를 낼 수 없다. 음소거로 먼저 보여 주고 안내한다.
      video.muted = true;
      this.set({ muted: true, soundBlocked: true });
      track('autoplay_blocked', { kind: 'sound' });
      try {
        await video.play();
        return;
      } catch (error) {
        if (stale() || (error as DOMException).name !== 'NotAllowedError') return;
      }
    }
    track('autoplay_blocked', { kind: 'all' });
    this.set({ needsTap: true, buffering: false });
  }

  private firstFrame(slot: Slot, i: number): void {
    if (!slot.ready) { slot.ready = true; this.hooks.onReady(i, true); }
    const view = this.view;
    if (!view || view.startupMs) return;
    view.startupMs = Math.max(1, Math.round(performance.now() - view.activatedAt));
    ftue('first_frame', { tier: slot.tier });
    recordTrace('clip_startup', view.startupMs, { device_class: klass, tier: slot.tier }, {});
  }

  /** 멈춘 채로 두지 않는다. 화질을 낮추고, 그래도 안 되면 다시 받고, 끝내 안 되면 알린다. */
  private watch(): void {
    const slot = this.slots[slotOf(this.index)];
    if (!slot?.clip || document.visibilityState === 'hidden' || this.userPaused || this.state.needsTap || this.state.failed) {
      this.stuckSince = 0;
      return;
    }
    const { video } = slot;
    if (video.currentTime !== this.lastTime && !video.paused) {
      this.lastTime = video.currentTime;
      this.stuckSince = 0;
      return;
    }
    const now = performance.now();
    this.stuckSince ||= now;
    if (now - this.stuckSince < this.tuning.stallMs) return;
    this.stuckSince = 0;
    this.recover(slot, 'stall');
  }

  private recover(slot: Slot, why: 'stall' | 'error'): void {
    const clip = slot.clip;
    if (!clip) return;
    const at = slot.video.currentTime;
    if (slot.tier === 'hi') {
      track('downgrade', { why, at }, clip.id);
      // 두 번이나 밀리면 이 회선·기기에는 720p가 벅찬 것이다.
      if (++this.sessionDowngrades >= 2) this.sessionTier = 'lo';
      this.load(slot, clip, 'lo', 'auto', at);
      void this.play(slot);
    } else if (slot.retries < 2) {
      slot.retries += 1;
      this.load(slot, clip, 'lo', 'auto', at);
      void this.play(slot);
    } else {
      this.set({ failed: true, buffering: false });
    }
  }

  private onError(slot: Slot): void {
    const { video, clip } = slot;
    // release()가 src를 비울 때 나는 이벤트는 오류가 아니다.
    if (!clip || !video.getAttribute('src') || !video.error) return;
    const data = { code: video.error.code, message: `MediaError ${video.error.code} ${video.error.message}`.trim(), tier: slot.tier, where: 'video' };
    if (this.slots[slotOf(this.index)] !== slot) {
      // 미리 받던 것이 실패했으면 비워 두고, 차례가 오면 다시 받는다.
      this.release(slot, this.slots.indexOf(slot));
      return;
    }
    track('video_error', data, clip.id);
    if (navigator.onLine !== false) reportError(new Error(data.message), 'video', { tier: slot.tier, clip: clip.id });
    this.recover(slot, 'error');
  }

  toggle(): void {
    const slot = this.slots[slotOf(this.index)];
    if (!slot?.clip) return;
    if (slot.video.paused) {
      this.userPaused = false;
      if (this.view) this.view.activatedAt = this.view.startupMs ? this.view.activatedAt : performance.now();
      void this.play(slot);
    } else {
      this.userPaused = true;
      slot.video.pause();
    }
  }

  retry(): void {
    const slot = this.slots[slotOf(this.index)];
    if (!slot?.clip) return;
    slot.retries = 0;
    this.set({ failed: false, buffering: true });
    this.load(slot, slot.clip, 'lo', 'auto', slot.video.currentTime);
    void this.play(slot);
  }

  /** 반드시 손가락이 닿은 처리 안에서 불러야 한다. 세 요소를 모두 풀어 두어 다음 영상에도 소리가 이어진다. */
  setMuted(muted: boolean): void {
    prefs.sound = !muted;
    this.set({ muted, soundBlocked: false });
    const active = this.slots[slotOf(this.index)];
    for (const slot of this.slots) {
      slot.video.muted = muted;
      if (muted || slot === active) continue;
      const attempt = slot.video.play();
      slot.video.pause();
      attempt.catch(() => undefined);
    }
    if (!muted) ftue('sound_on');
    if (active?.video.paused && !this.userPaused) void this.play(active);
  }

  position(): { time: number; duration: number } {
    const slot = this.slots[slotOf(this.index)];
    const duration = slot?.video.duration;
    return { time: slot?.video.currentTime ?? 0, duration: duration && Number.isFinite(duration) ? duration : slot?.clip?.duration ?? 0 };
  }

  seek(time: number): void {
    const slot = this.slots[slotOf(this.index)];
    if (!slot?.clip) return;
    slot.video.currentTime = Math.max(0, Math.min(time, this.position().duration - 0.1));
    this.stuckSince = 0;
  }

  /** 화면을 떠나면 옆 칸을 비운다. 뒤에 있는 동안 메모리를 많이 쥔 탭이 먼저 죽기 때문이다. */
  private suspend(): void {
    const active = this.slots[slotOf(this.index)];
    active?.video.pause();
    this.slots.forEach((slot, i) => { if (slot !== active) this.release(slot, i); });
    this.finishView();
  }

  private wake(): void {
    const slot = this.slots[slotOf(this.index)];
    if (!slot?.clip) return;
    this.view = { clip: slot.clip, activatedAt: performance.now(), startupMs: 0, watchMs: 0, stalls: 0, resumedAt: 0 };
    this.stuckSince = 0;
    if (!this.userPaused) void this.play(slot);
  }

  private addWatch(): void {
    if (!this.view?.resumedAt) return;
    this.view.watchMs += performance.now() - this.view.resumedAt;
    this.view.resumedAt = 0;
  }

  private finishView(): void {
    this.addWatch();
    const view = this.view;
    this.view = null;
    if (!view) return;
    const slot = this.slots[slotOf(this.index)];
    const quality = slot?.video.getVideoPlaybackQuality?.();
    track('view', {
      watchMs: Math.round(view.watchMs), startupMs: view.startupMs, stalls: view.stalls, tier: slot?.tier ?? 'hi', index: this.index,
      pct: Math.min(100, Math.round((view.watchMs / 1000 / Math.max(1, view.clip.duration)) * 100)), muted: this.state.muted,
      dropped: quality?.droppedVideoFrames ?? 0,
    }, view.clip.id);
  }

  destroy(): void {
    this.finishView();
    window.clearInterval(this.watchdog);
    window.clearTimeout(this.trimTimer);
    this.slots.forEach((slot, i) => this.release(slot, i));
    this.listeners.abort();
  }
}
