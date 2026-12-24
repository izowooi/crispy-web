import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { formatTime, parseTime, resolveRange, roundMs } from '../shared/time.ts';
import type { CutMode, Output, VideoInfo } from '../shared/types.ts';
import { parseYouTubeUrl, watchUrl } from '../shared/youtube-url.ts';
import { api } from './api.ts';
import { formatSize, JobList } from './JobList.tsx';
import { Player, type PlayerHandle } from './Player.tsx';
import { Timeline } from './Timeline.tsx';
import { useJobs } from './useJobs.ts';

const CODEC_NAME = { h264: 'H.264', av1: 'AV1', vp9: 'VP9' };
type Edge = 'start' | 'end';

function initialState() {
  const params = new URLSearchParams(location.search);
  const text = params.get('url') ?? params.get('v') ?? '';
  const parsed = parseYouTubeUrl(text);
  return {
    url: parsed ? watchUrl(parsed.id) : text,
    start: params.get('s') ?? (parsed?.start ? formatTime(parsed.start) : ''),
    end: params.get('e') ?? (parsed?.end ? formatTime(parsed.end) : ''),
  };
}

export function App() {
  const [initial] = useState(initialState);
  const [url, setUrl] = useState(initial.url);
  const [info, setInfo] = useState<VideoInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState({ start: initial.start, end: initial.end });
  const [output, setOutput] = useState<Output>('mp4');
  const [mode, setMode] = useState<CutMode>('precise');
  const [height, setHeight] = useState(1080);
  const [now, setNow] = useState<number | null>(null);
  const [playable, setPlayable] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const player = useRef<PlayerHandle>(null);
  const request = useRef<AbortController | null>(null);
  const { jobs, create, remove } = useJobs();

  const load = useCallback(async (input: string, keepRange = false) => {
    const parsed = parseYouTubeUrl(input);
    if (!parsed) {
      setError('유튜브 영상 주소를 확인하세요. 예: https://youtu.be/…');
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setSubmitError(null);
    setInfo(null);
    setNow(null);
    setLoading(true);
    if (!keepRange) {
      setText({ start: parsed.start ? formatTime(parsed.start) : '', end: parsed.end ? formatTime(parsed.end) : '' });
    }
    try {
      const next = await api.info(watchUrl(parsed.id), controller.signal);
      setInfo(next);
      setHeight((current) => (next.qualities.find((q) => q.height <= Math.min(current, 1080)) ?? next.qualities.at(-1))?.height ?? 1080);
      if (!next.qualities.length) setOutput((current) => (current === 'mp4' ? 'mp3' : current));
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message);
    } finally {
      if (request.current === controller) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initial.url) void load(initial.url, true);
  }, [initial, load]);

  // 새로고침하거나 주소를 공유해도 같은 구간이 열린다.
  useEffect(() => {
    if (!info) return;
    const params = new URLSearchParams({ v: info.id });
    if (text.start) params.set('s', text.start);
    if (text.end) params.set('e', text.end);
    history.replaceState(null, '', `?${params.toString().replaceAll('%3A', ':')}`);
  }, [info, text]);

  const duration = info?.duration ?? 0;
  const range = resolveRange(parseTime(text.start), parseTime(text.end), duration);
  const valid = 'error' in range ? null : range;
  const shown = useRef({ start: 0, end: 0 });
  if (valid) shown.current = valid;
  else if (shown.current.end > duration) shown.current = { start: 0, end: duration };

  const setEdge = useCallback((edge: Edge, seconds: number) => {
    const limited = roundMs(Math.min(duration, Math.max(0, seconds)));
    const whole = edge === 'start' ? limited === 0 : limited >= duration;
    setText((current) => ({ ...current, [edge]: whole ? '' : formatTime(limited) }));
  }, [duration]);

  const mark = useCallback((edge: Edge) => {
    const seconds = player.current?.time();
    if (seconds != null) setEdge(edge, Math.round(seconds * 10) / 10);
  }, [setEdge]);

  // 영상 편집기의 관례대로 I는 시작점, O는 끝점, Space는 재생/정지.
  useEffect(() => {
    if (!playable) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.metaKey || event.ctrlKey || event.altKey || target.closest('input, select, textarea')) return;
      if (event.code === 'KeyI') mark('start');
      else if (event.code === 'KeyO') mark('end');
      else if (event.code === 'Space' && !target.closest('button, a, summary')) {
        event.preventDefault();
        player.current?.toggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playable, mark]);

  const submit = async () => {
    if (!info || !valid) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const quality = output === 'mp4' ? info.qualities.find((q) => q.height === height)?.label : null;
      const detail = [`${formatTime(valid.start)}–${formatTime(valid.end)}`, output.toUpperCase(), quality, output === 'mp4' && mode === 'copy' && '원본 그대로']
        .filter(Boolean).join('  ');
      await create({ url: watchUrl(info.id), start: parseTime(text.start), end: parseTime(text.end), output, mode, height }, info.title, detail);
    } catch (cause) {
      setSubmitError((cause as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const quality = info?.qualities.find((q) => q.height === height);
  const length = valid ? valid.end - valid.start : 0;
  const copySize = output === 'mp4' && mode === 'copy' && quality ? (quality.kbps * 125) * length : null;

  return (
    <div className="mx-auto max-w-3xl px-4 pt-5 pb-20 sm:px-6">
      <header className="flex items-center justify-between">
        <a href="/" className="flex min-h-11 items-center gap-2.5 text-lg font-bold tracking-tight">
          <img src="/icon.svg" alt="" className="size-7" />TubeCut
        </a>
        <ThemeToggle />
      </header>

      <main>
        <form
          className="mt-6"
          onSubmit={(event: FormEvent) => { event.preventDefault(); void load(url); }}
        >
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">유튜브에서 필요한 구간만 받기</h1>
          <label htmlFor="url" className="mt-5 block text-sm font-medium">유튜브 주소</label>
          <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
            <input
              id="url" className="field min-h-12 flex-1" inputMode="url" autoComplete="off" spellCheck={false}
              placeholder="https://www.youtube.com/watch?v=…" value={url}
              aria-invalid={!!error} aria-describedby={error ? 'url-error' : undefined}
              onChange={(event) => setUrl(event.target.value)}
              onFocus={(event) => event.target.select()}
              onPaste={(event) => {
                const pasted = event.clipboardData.getData('text').trim();
                if (!parseYouTubeUrl(pasted)) return;
                event.preventDefault();
                setUrl(pasted);
                void load(pasted);
              }}
            />
            <button className={info ? 'btn min-h-12 px-5' : 'btn-mark'} disabled={loading || !url.trim()}>{loading ? '불러오는 중' : '불러오기'}</button>
          </div>
          {error && <p id="url-error" role="alert" className="mt-2 text-sm text-danger">{error}</p>}
        </form>

        {loading && (
          <div role="status" className="mt-6">
            <div className="grid aspect-video animate-pulse place-items-center rounded-lg bg-sunken text-sm text-muted motion-reduce:animate-none">
              영상 정보를 읽고 있습니다. 5초쯤 걸립니다.
            </div>
          </div>
        )}

        {info && (
          <>
            <section className="mt-6" aria-label="미리보기">
              <Player ref={player} videoId={info.id} startAt={valid?.start ?? 0} onTime={setNow} onReady={setPlayable} />
              <h2 className="mt-3 text-lg leading-snug font-semibold">{info.title}</h2>
              <p className="mt-0.5 text-sm text-muted">{info.channel}</p>
            </section>

            <section className="mt-6 rounded-lg border border-line bg-panel p-4 sm:p-5" aria-label="구간 선택">
              <Timeline
                duration={duration} start={shown.current.start} end={shown.current.end} now={playable ? now : null} chapters={info.chapters}
                onChange={setEdge} onSeek={(seconds) => player.current?.seek(seconds)}
              />
              <div className="mt-5 grid gap-5 sm:grid-cols-2">
                <TimeField
                  edge="start" label="시작" empty="처음부터" value={text.start} fallback={0} playable={playable}
                  onText={(value) => setText((current) => ({ ...current, start: value }))} onStep={setEdge} onMark={mark}
                />
                <TimeField
                  edge="end" label="끝" empty="끝까지" value={text.end} fallback={duration} playable={playable}
                  onText={(value) => setText((current) => ({ ...current, end: value }))} onStep={setEdge} onMark={mark}
                />
              </div>
              <div className="mt-4 flex min-h-11 flex-wrap items-center justify-between gap-3">
                {valid
                  ? <p className="text-sm">자를 길이 <strong className="font-mono tabular-nums">{formatTime(length)}</strong></p>
                  : <p role="alert" className="text-sm text-danger">{'error' in range && range.error}</p>}
                <button type="button" className="btn" disabled={!playable || !valid} onClick={() => valid && player.current?.playRange(valid.start, valid.end)}>
                  구간 재생
                </button>
              </div>
              {info.chapters.length > 1 && (
                <details className="mt-3 border-t border-line pt-1">
                  <summary className="flex min-h-11 items-center text-sm font-medium">챕터로 고르기 ({info.chapters.length}개)</summary>
                  <ul className="max-h-64 overflow-y-auto">
                    {info.chapters.map((chapter) => (
                      <li key={chapter.start}>
                        <button
                          type="button" className="flex min-h-11 w-full items-center gap-3 rounded px-2 text-left text-sm hover:bg-sunken"
                          onClick={() => { setEdge('start', chapter.start); setEdge('end', chapter.end); player.current?.seek(chapter.start); }}
                        >
                          <span className="w-16 shrink-0 font-mono text-xs text-muted tabular-nums">{formatTime(chapter.start)}</span>
                          <span className="min-w-0">{chapter.title}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>

            <section className="mt-6 grid gap-5" aria-label="저장 설정">
              <Choice
                legend="형식" value={output} onChange={setOutput}
                options={[
                  { value: 'mp4', label: 'MP4 영상', disabled: !info.qualities.length },
                  { value: 'mp3', label: 'MP3 음성' },
                  { value: 'm4a', label: 'M4A 음성' },
                ]}
              />
              {output === 'mp4' && (
                <>
                  <div>
                    <label htmlFor="quality" className="block text-sm font-medium">화질</label>
                    <select id="quality" className="field mt-1.5 sm:max-w-60" value={height} onChange={(event) => setHeight(Number(event.target.value))}>
                      {info.qualities.map((q) => <option key={q.height} value={q.height}>{q.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <Choice
                      legend="자르기 방식" value={mode} onChange={setMode}
                      options={[{ value: 'precise', label: '정확하게' }, { value: 'copy', label: '원본 그대로' }]}
                    />
                    <p className="mt-2 text-sm text-muted">
                      {mode === 'precise'
                        ? '지정한 프레임에서 정확히 자릅니다. 다시 인코딩하지만 눈으로는 차이를 알기 어렵습니다.'
                        : `다시 인코딩하지 않아 화질 손실이 없고 빠릅니다. 재생 앱에 따라 시작점이 몇 초 앞당겨질 수 있습니다.${quality && quality.codec !== 'h264' ? ` 이 화질은 ${CODEC_NAME[quality.codec]} 코덱이라 일부 기기에서 열리지 않습니다.` : ''}`}
                    </p>
                  </div>
                </>
              )}
              <div>
                <button type="button" className="btn-mark min-h-14 w-full text-lg" disabled={!valid || submitting} onClick={() => void submit()}>
                  {submitting ? '요청하는 중' : `잘라서 받기${copySize ? ` (약 ${formatSize(copySize)})` : ''}`}
                </button>
                {submitError && <p role="alert" className="mt-2 text-sm text-danger">{submitError}</p>}
              </div>
            </section>
          </>
        )}

        <JobList jobs={jobs} onRemove={(jobId) => void remove(jobId)} />

        <p className="mt-12 text-sm text-muted">내가 올린 영상이나 저장이 허용된 영상만 받으세요. 만든 파일은 6시간 뒤 서버에서 지워집니다.</p>
      </main>
    </div>
  );
}

interface TimeFieldProps {
  edge: Edge;
  label: string;
  empty: string;
  value: string;
  fallback: number;
  playable: boolean;
  onText: (value: string) => void;
  onStep: (edge: Edge, seconds: number) => void;
  onMark: (edge: Edge) => void;
}

function TimeField({ edge, label, empty, value, fallback, playable, onText, onStep, onMark }: TimeFieldProps) {
  const parsed = parseTime(value);
  const step = (delta: number) => { if (!Number.isNaN(parsed)) onStep(edge, (parsed ?? fallback) + delta); };
  const onKeyDown = (event: KeyboardEvent) => {
    const direction = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    step(direction * (event.shiftKey ? 10 : event.altKey ? 0.1 : 1));
  };
  return (
    <div>
      <label htmlFor={edge} className="text-sm font-medium">{label}</label>
      <input
        id={edge} className="field mt-1.5 min-h-12 font-mono text-lg tabular-nums" placeholder={empty} autoComplete="off"
        value={value} aria-invalid={Number.isNaN(parsed)}
        onChange={(event) => onText(event.target.value)} onKeyDown={onKeyDown}
      />
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {[-1, -0.1, 0.1, 1].map((delta) => (
          <button key={delta} type="button" className="btn px-1 font-mono text-xs tabular-nums" aria-label={`${label} ${Math.abs(delta)}초 ${delta < 0 ? '앞으로' : '뒤로'}`} onClick={() => step(delta)}>
            {delta < 0 ? '−' : '+'}{Math.abs(delta)}초
          </button>
        ))}
      </div>
      <button type="button" className="btn mt-1.5 w-full" disabled={!playable} onClick={() => onMark(edge)}>
        지금 위치를 {label}으로
        <kbd className="hidden rounded border border-line px-1.5 font-mono text-xs text-muted sm:inline">{edge === 'start' ? 'I' : 'O'}</kbd>
      </button>
    </div>
  );
}

interface ChoiceProps<T extends string> {
  legend: ReactNode;
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}

function Choice<T extends string>({ legend, value, options, onChange }: ChoiceProps<T>) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.value} className="btn cursor-pointer has-checked:border-ink has-checked:bg-ink has-checked:text-bg has-disabled:cursor-not-allowed has-disabled:opacity-45 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
            <input type="radio" className="sr-only" checked={value === option.value} disabled={option.disabled} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  return (
    <button
      type="button" className="btn"
      onClick={() => {
        document.documentElement.classList.toggle('dark', !dark);
        try { localStorage.setItem('theme', dark ? 'light' : 'dark'); } catch { /* 이번 화면에만 적용 */ }
        setDark(!dark);
      }}
    >
      {dark ? '밝게' : '어둡게'}
    </button>
  );
}
