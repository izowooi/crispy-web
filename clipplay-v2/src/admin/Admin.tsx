import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Boot } from '../../shared/boot.ts';
import type { Clip } from '../../shared/types.ts';
import { LockIcon } from '../icons.tsx';
import { api, mediaUrl } from '../lib/api.ts';
import { duration, todayKst } from '../lib/dates.ts';
import { toast } from '../toast.tsx';
import { Insights } from './Insights.tsx';
import { uploadFile } from './upload.ts';

interface AdminProps { boot: Boot; path: string; go: (path: string) => void; refresh: () => Promise<void> }
const message = (error: unknown) => (error instanceof Error ? error.message : '문제가 생겼습니다.');

export default function Admin({ boot, path, go, refresh }: AdminProps) {
  if (!boot.admin) return <Login refresh={refresh} />;
  const id = path.match(/^\/admin\/clip\/([^/]+)/)?.[1];
  const clip = id ? boot.clips.find((c) => c.id === id) : undefined;
  if (clip) return <Edit key={clip.id} clip={clip} refresh={refresh} back={() => go('/admin/clips')} />;
  const tabs = [['/admin', '올리기'], ['/admin/clips', '편집'], ['/admin/insights', '통계']] as const;
  return (
    <main className="page admin">
      <header className="page-top"><h1>영상 관리</h1>
        <button className="plain" onClick={() => void api('/api/logout', { method: 'POST' }).then(refresh)}>잠그기</button></header>
      <div className="segments" role="tablist">{tabs.map(([to, label]) => <button key={to} role="tab" aria-selected={path === to} onClick={() => go(to)}>{label}</button>)}</div>
      {path === '/admin/clips' ? <ClipList clips={boot.clips} go={go} /> : path === '/admin/insights' ? <Insights /> : <Upload clips={boot.clips} refresh={refresh} go={go} />}
    </main>
  );
}

function Login({ refresh }: { refresh: () => Promise<void> }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await api('/api/login', { json: { password } }); await refresh(); } catch (err) { setError(message(err)); } finally { setBusy(false); }
  };
  return (
    <main className="page login"><form onSubmit={(e) => void submit(e)}>
      <LockIcon /><h1>암호를 입력해 주세요</h1><p className="note">영상 올리기와 편집에 필요해요. 보는 것은 누구나 할 수 있어요.</p>
      <input type="text" name="username" value="가족" autoComplete="username" readOnly hidden />
      <input type="password" aria-label="암호" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button" disabled={busy || !password}>{busy ? '확인하는 중' : '들어가기'}</button>
    </form></main>
  );
}

interface Job { key: number; file: File; title: string; progress: number; state: 'ready' | 'sending' | 'done' | 'error'; error?: string }
const fileDate = (file: File) => new Date(file.lastModified + 9 * 3_600_000).toISOString().slice(0, 10);
// 카메라가 붙인 이름은 제목으로 쓸모가 없다.
const titleFrom = (name: string) => { const base = name.replace(/\.[^.]+$/, ''); return /^(IMG|VID|MOV|PXL|DSC|\d{6,}|[0-9A-F-]{20,}|video|image|trim)/i.test(base) ? '' : base.slice(0, 100); };

function Upload({ clips, refresh, go }: { clips: Clip[]; refresh: () => Promise<void>; go: (path: string) => void }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [isPublic, setIsPublic] = useState(true);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const working = clips.filter((c) => c.status !== 'ready');
  const patch = (key: number, next: Partial<Job>) => setJobs((list) => list.map((j) => (j.key === key ? { ...j, ...next } : j)));

  useEffect(() => {
    if (!working.length) return;
    const timer = window.setInterval(() => void refresh(), 4000);
    return () => window.clearInterval(timer);
  }, [working.length, refresh]);
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    // 화면이 꺼지면 iOS가 올리기를 멈춘다.
    const lock = navigator.wakeLock?.request('screen').catch(() => null);
    return () => { window.removeEventListener('beforeunload', warn); void lock?.then((l) => l?.release()); };
  }, [busy]);
  useEffect(() => () => abort.current?.abort(), []);

  const send = async () => {
    const controller = (abort.current = new AbortController());
    setBusy(true);
    for (const job of jobs.filter((j) => j.state === 'ready' || j.state === 'error')) {
      patch(job.key, { state: 'sending', progress: 0 });
      try {
        const id = await uploadFile(job.file, (progress) => patch(job.key, { progress }), controller.signal);
        await api(`/api/admin/uploads/${id}/finish`, {
          json: { name: job.file.name, title: job.title.trim() || fileDate(job.file).replace(/^\d+-0?(\d+)-0?(\d+)$/, '$1월 $2일'), fallbackDate: fileDate(job.file), isPublic },
        });
        patch(job.key, { state: 'done', progress: 1 });
      } catch (error) {
        if (controller.signal.aborted) return;
        patch(job.key, { state: 'error', error: message(error) });
      }
    }
    setBusy(false);
    await refresh();
  };
  const waiting = jobs.filter((j) => j.state !== 'done').length;

  return (
    <>
      <input ref={input} type="file" accept="video/*" multiple hidden onChange={(e) => {
        const files = [...(e.target.files ?? [])];
        setJobs((list) => [...list.filter((j) => j.state !== 'done'), ...files.map((file, i) => ({ key: Date.now() + i, file, title: titleFrom(file.name), progress: 0, state: 'ready' as const }))]);
        e.target.value = '';
      }} />
      <button className="drop" disabled={busy} onClick={() => input.current?.click()}><b>영상 고르기</b><small>여러 편을 한 번에 골라도 돼요. 촬영 날짜는 영상에서 읽어 와요.</small></button>
      {jobs.map((job) => (
        <div key={job.key} className="job">
          <input type="text" aria-label="제목" placeholder="제목 (비우면 날짜로)" maxLength={100} value={job.title} disabled={job.state !== 'ready'} onChange={(e) => patch(job.key, { title: e.target.value })} />
          <small>{job.state === 'done' ? '다 올렸어요' : job.state === 'error' ? <span className="error">{job.error}</span> : job.state === 'sending' ? `${Math.round(job.progress * 100)}%` : `${(job.file.size / 1024 ** 2).toFixed(0)}MB`}</small>
          {job.state === 'ready' && !busy && <button className="plain" onClick={() => setJobs((list) => list.filter((j) => j.key !== job.key))}>빼기</button>}
          {job.state === 'sending' && <progress value={job.progress} />}
        </div>
      ))}
      {waiting > 0 && (
        <>
          <label className="row"><span>누구나 볼 수 있게<small>끄면 암호를 넣은 사람만 봐요</small></span><input type="checkbox" role="switch" checked={isPublic} disabled={busy} onChange={(e) => setIsPublic(e.target.checked)} /></label>
          <button className="button wide" disabled={busy} onClick={() => void send()}>{busy ? '올리는 중. 화면을 켜 두세요' : `${waiting}편 올리기`}</button>
        </>
      )}
      {working.length > 0 && <><h2>변환 중</h2>{working.map((c) => (
        <button key={c.id} className="row" onClick={() => go(`/admin/clip/${c.id}`)}><span>{c.emoji} {c.title}<small>{c.status === 'failed' ? '변환하지 못했어요. 눌러서 다시 해 보세요' : c.status === 'processing' ? '폰에서 잘 나오게 바꾸는 중' : '차례를 기다리는 중'}</small></span></button>
      ))}</>}
    </>
  );
}

function ClipList({ clips, go }: { clips: Clip[]; go: (path: string) => void }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(40);
  const found = clips.filter((c) => `${c.title} ${c.description} ${c.filmingDate}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <label className="search"><input type="search" placeholder="제목, 날짜로 찾기" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(40); }} /></label>
      {found.slice(0, limit).map((c) => (
        <button key={c.id} className="row clip-row" onClick={() => go(`/admin/clip/${c.id}`)}>
          {c.rev > 0 ? <img src={mediaUrl(c, 'thumb.jpg')} alt="" loading="lazy" /> : <i>{c.emoji}</i>}
          <span>{c.title}<small>{c.filmingDate} · {duration(c.duration)}{c.isPublic ? '' : ' · 비공개'}{c.status === 'ready' ? '' : ' · 변환 중'}</small></span>›
        </button>
      ))}
      {found.length > limit && <button className="button quiet wide" onClick={() => setLimit(limit + 80)}>더 보기 ({found.length - limit})</button>}
      {found.length === 0 && <p className="empty">맞는 영상이 없어요.</p>}
    </>
  );
}

function Edit({ clip, refresh, back }: { clip: Clip; refresh: () => Promise<void>; back: () => void }) {
  const [form, setForm] = useState({ title: clip.title, description: clip.description, emoji: clip.emoji, filmingDate: clip.filmingDate, isPublic: clip.isPublic });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const act = async (run: () => Promise<unknown>, done: string, leave = false) => {
    setBusy(true);
    setError('');
    try { await run(); await refresh(); toast(done); if (leave) back(); } catch (err) { setError(message(err)); } finally { setBusy(false); }
  };
  const field = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const url = `/api/admin/clips/${clip.id}`;
  return (
    <main className="page admin">
      <header className="page-top"><button className="plain" onClick={back}>‹ 목록</button></header>
      {clip.rev > 0 && <div className="preview">
        <video ref={video} src={mediaUrl(clip, 'lo.mp4')} poster={mediaUrl(clip, 'poster.jpg')} controls playsInline preload="metadata" />
        <button className="button quiet" disabled={busy} onClick={() => void act(() => api(url, { method: 'PATCH', json: { posterAt: video.current?.currentTime ?? 0 } }), '표지를 바꿨어요')}>지금 장면을 표지로</button>
      </div>}
      {clip.status === 'failed' && <button className="button wide" disabled={busy} onClick={() => void act(() => api(`${url}/retry`, { method: 'POST' }), '다시 변환해요')}>다시 변환하기</button>}
      <form className="fields" onSubmit={(e) => { e.preventDefault(); void act(() => api(url, { method: 'PATCH', json: form }), '저장했어요', true); }}>
        <label>제목<input type="text" required maxLength={100} value={form.title} onChange={(e) => field('title', e.target.value)} /></label>
        <label>설명<textarea rows={3} maxLength={1000} value={form.description} onChange={(e) => field('description', e.target.value)} /></label>
        <div className="pair">
          <label>촬영 날짜<input type="date" required max={todayKst()} value={form.filmingDate} onChange={(e) => field('filmingDate', e.target.value)} /></label>
          <label>이모지<input type="text" maxLength={16} value={form.emoji} onChange={(e) => field('emoji', e.target.value)} /></label>
        </div>
        <label className="row"><span>누구나 볼 수 있게<small>끄면 암호를 넣은 사람만 봐요</small></span><input type="checkbox" role="switch" checked={form.isPublic} onChange={(e) => field('isPublic', e.target.checked)} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button wide" disabled={busy}>저장</button>
      </form>
      <button className="button danger wide" disabled={busy} onClick={() => {
        void act(() => api(url, { method: 'DELETE' }), '', true).then(() => toast('영상을 지웠어요', { label: '되돌리기', run: () => void api(`${url}/restore`, { method: 'POST' }).then(refresh) }));
      }}>지우기</button>
    </main>
  );
}
