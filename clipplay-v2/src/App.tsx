import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Boot } from '../shared/boot.ts';
import type { Clip } from '../shared/types.ts';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { Feed } from './feed/Feed.tsx';
import { FeedIcon, GridIcon, MemoryIcon, MoreIcon } from './icons.tsx';
import { fetchBoot, readBoot } from './lib/api.ts';
import { klass } from './lib/device.ts';
import { startFirebase } from './lib/firebase.ts';
import { build, reportError } from './lib/telemetry.ts';
import { Album } from './pages/Album.tsx';
import { Memories } from './pages/Memories.tsx';
import { More } from './pages/More.tsx';
import { Toaster } from './toast.tsx';

const Admin = lazy(() => import('./admin/Admin.tsx'));

interface Playlist { clips: Clip[]; index: number; title?: string; back: string }
const pathNow = () => location.pathname;
const clipInPath = (path: string) => path.match(/^\/c\/([^/]+)/)?.[1];

export function App() {
  const [boot, setBoot] = useState<Boot | null>(readBoot);
  const [offline, setOffline] = useState(false);
  const [path, setPath] = useState(pathNow);
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const position = useRef(0);
  const firebaseStarted = useRef(false);

  const refresh = useCallback(async () => {
    try { setBoot(await fetchBoot()); setOffline(false); } catch { setOffline(true); }
  }, []);
  useEffect(() => { if (!boot) void refresh(); }, [boot, refresh]);

  // 오래 띄워 둔 화면으로 돌아오면 새 영상과 새 버전을 확인한다.
  useEffect(() => {
    let hiddenAt = 0;
    const onChange = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (!hiddenAt || Date.now() - hiddenAt < 10 * 60_000) return;
      void fetchBoot().then((next) => {
        if (next.build !== build && !pathNow().startsWith('/admin')) location.reload();
        else setBoot(next);
      }).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  const go = useCallback((next: string, replace = false) => {
    if (next !== pathNow()) history[replace ? 'replaceState' : 'pushState'](null, '', next);
    setPath(next);
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const onPop = () => { setPath(pathNow()); if (!clipInPath(pathNow())) setPlaylist(null); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const open = useCallback((clips: Clip[], index: number, title?: string) => {
    const ready = clips.filter((c) => c.rev > 0);
    const target = clips[index];
    if (!target || target.rev === 0) return;
    setPlaylist({ clips: ready, index: ready.indexOf(target), back: pathNow(), ...(title ? { title } : {}) });
    history.pushState({ inApp: true }, '', `/c/${target.id}`);
    setPath(pathNow());
  }, []);

  const connectFirebase = useCallback(() => {
    if (firebaseStarted.current || !boot?.firebase) return;
    firebaseStarted.current = true;
    const config = boot.firebase;
    window.setTimeout(() => void startFirebase(config).catch((error: unknown) => reportError(error, 'firebase')), 1500);
  }, [boot]);
  // 영상이 끝내 안 나오는 기기야말로 기록이 필요하므로, 첫 화면을 기다리다가도 불러온다.
  useEffect(() => { const timer = window.setTimeout(connectFirebase, 6000); return () => window.clearTimeout(timer); }, [connectFirebase]);

  const main = useMemo(() => boot?.clips.filter((c) => c.rev > 0) ?? [], [boot]);
  const shared = clipInPath(path);
  const tuning = boot?.tuning[klass];

  if (!boot || !tuning) {
    return <div className="feed boot">{offline ? <div className="feed-fail"><p>서버에 연결하지 못했어요.</p><button className="button" onClick={() => void refresh()}>다시 시도</button></div> : <span className="spinner" />}</div>;
  }
  const isFeed = path === '/' || shared !== undefined;
  const missing = shared !== undefined && !playlist && !main.some((c) => c.id === shared);
  const tab = (to: string, label: string, Icon: () => React.ReactNode) => (
    <button aria-current={(to === '/' ? isFeed : path.startsWith(to)) ? 'page' : undefined} onClick={() => { setPlaylist(null); go(to); }}><Icon /><span>{label}</span></button>
  );

  return (
    <ErrorBoundary>
      {isFeed && !missing && (playlist ? (
        <Feed key={`list-${playlist.back}`} clips={playlist.clips} start={playlist.index} tuning={tuning} {...(playlist.title ? { title: playlist.title } : {})}
          onBack={() => { if ((history.state as { inApp?: boolean } | null)?.inApp) history.back(); else { setPlaylist(null); go(playlist.back, true); } }}
          onIndex={(clip) => history.replaceState(history.state, '', `/c/${clip.id}`)} onFirstFrame={connectFirebase} />
      ) : main.length ? (
        <Feed key="main" clips={main} start={shared ? main.findIndex((c) => c.id === shared) : position.current} tuning={tuning}
          onIndex={(_clip, i) => { position.current = i; if (clipInPath(pathNow())) history.replaceState(null, '', '/'); }} onFirstFrame={connectFirebase} />
      ) : <div className="feed boot"><p>아직 영상이 없어요. 더보기에서 첫 영상을 올려 보세요.</p></div>)}
      {missing && <div className="feed boot"><div className="feed-fail"><p>지워졌거나 비공개인 영상이에요.</p><button className="button" onClick={() => go('/', true)}>다른 영상 보기</button></div></div>}
      {path === '/grid' && <Album clips={boot.clips} onOpen={open} />}
      {path === '/memories' && <Memories clips={main} onOpen={open} />}
      {path === '/more' && <More admin={boot.admin} go={go} />}
      {path.startsWith('/admin') && <Suspense fallback={<main className="page"><span className="spinner" /></main>}><Admin boot={boot} path={path} go={go} refresh={refresh} /></Suspense>}
      {!isFeed && !['/grid', '/memories', '/more'].includes(path) && !path.startsWith('/admin') && (
        <main className="page broken"><p>없는 주소예요.</p><button className="button" onClick={() => go('/', true)}>처음 화면으로</button></main>
      )}
      <nav className={`tabs${isFeed ? ' over' : ''}`} aria-label="메뉴">
        {tab('/', '피드', FeedIcon)}{tab('/grid', '앨범', GridIcon)}{tab('/memories', '추억', MemoryIcon)}{tab('/more', '더보기', MoreIcon)}
      </nav>
      <Toaster />
    </ErrorBoundary>
  );
}
