import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Clip } from '../../shared/types.ts';
import { SearchIcon } from '../icons.tsx';
import { mediaUrl } from '../lib/api.ts';
import { duration } from '../lib/dates.ts';
import { layoutGrid, visibleRows } from '../lib/grid.ts';
import { store } from '../lib/store.ts';

export type Open = (clips: Clip[], index: number, title?: string) => void;
// 영상을 보고 돌아왔을 때 보던 자리로 온다.
const memory = { scroll: 0, query: '' };

export function Album({ clips, onOpen }: { clips: Clip[]; onOpen: Open }) {
  const [query, setQuery] = useState(memory.query);
  const [columns, setColumns] = useState(() => Math.min(5, Math.max(2, Number(store.get('columns')) || 3)));
  const deferred = useDeferredValue(query);
  const found = useMemo(() => {
    const words = deferred.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return clips;
    return clips.filter((c) => {
      const text = `${c.title} ${c.description} ${c.emoji} ${c.filmingDate}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [clips, deferred]);
  const resize = (n: number) => { setColumns(n); store.set('columns', String(n)); };

  return (
    <main className="page album">
      <header className="page-top">
        <h1>앨범</h1>
        <div className="sizes" role="group" aria-label="썸네일 크기">
          {[[2, '크게'], [3, '보통'], [4, '작게']].map(([n, label]) => (
            <button key={n} aria-pressed={columns === n} onClick={() => resize(n as number)}>{label}</button>
          ))}
        </div>
      </header>
      <label className="search"><SearchIcon /><input type="search" enterKeyHint="search" placeholder="제목, 설명, 날짜로 찾기" value={query}
        onChange={(e) => { setQuery(e.target.value); memory.query = e.target.value; memory.scroll = 0; }} /></label>
      {found.length === 0 ? <p className="empty">{query ? `"${query}"에 맞는 영상이 없어요.` : '아직 영상이 없어요.'}</p>
        : <Grid clips={found} columns={columns} onOpen={(i) => { memory.scroll = window.scrollY; onOpen(found, i, query ? `"${query}"` : undefined); }} />}
    </main>
  );
}

function Grid({ clips, columns, onOpen }: { clips: Clip[]; columns: number; onOpen: (index: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const layout = useMemo(() => (width ? layoutGrid(clips, columns, width) : { rows: [], height: 0 }), [clips, columns, width]);

  useLayoutEffect(() => {
    const measure = () => setWidth(box.current?.clientWidth ?? 0);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (!layout.height || restored.current) return;
    restored.current = true;
    if (memory.scroll) window.scrollTo(0, memory.scroll);
  }, [layout.height]);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = -(box.current?.getBoundingClientRect().top ?? 0);
      const view = window.innerHeight;
      // 반 화면 단위로만 다시 그려 스크롤 중 React가 하는 일을 줄인다.
      const step = view / 2;
      const from = Math.floor(top / step) * step;
      setRange((old) => (old[0] === from - view && old[1] === from + view * 2.5 ? old : [from - view, from + view * 2.5]));
    };
    const onScroll = () => { frame ||= requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, [layout]);

  return (
    <div className="grid" ref={box} style={{ height: layout.height }}>
      {visibleRows(layout.rows, range[0], range[1]).map((row) => row.kind === 'head' ? (
        <h2 key={row.key} style={{ top: row.top, height: row.height }}>{row.label}<small>{row.count}</small></h2>
      ) : (
        <div key={row.key} className="cells" style={{ top: row.top, height: row.height, gridTemplateColumns: `repeat(${columns},1fr)` }}>
          {row.clips.map(({ clip, index }) => <Thumb key={clip.id} clip={clip} onClick={() => onOpen(index)} />)}
        </div>
      ))}
    </div>
  );
}

export function Thumb({ clip, onClick }: { clip: Clip; onClick: () => void }) {
  return (
    <button className="thumb" onClick={onClick} aria-label={`${clip.title}, ${clip.filmingDate}`}>
      {clip.rev > 0 ? <img src={mediaUrl(clip, 'thumb.jpg')} alt="" decoding="async" /> : <span className="pending">{clip.emoji}</span>}
      <span className="thumb-text">{clip.title}</span>
      {!clip.isPublic && <em>비공개</em>}
      <small>{duration(clip.duration)}</small>
    </button>
  );
}
