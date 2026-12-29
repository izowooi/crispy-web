import { useMemo, useState } from 'react';
import type { Clip } from '../../shared/types.ts';
import { isLiked } from '../feed/Feed.tsx';
import { mediaUrl } from '../lib/api.ts';
import { ago, inYear, onDate, onePerMonth, onThisDay, shuffle, todayKst, years } from '../lib/dates.ts';
import { Thumb, type Open } from './Album.tsx';

export function Memories({ clips, onOpen }: { clips: Clip[]; onOpen: Open }) {
  const today = todayKst();
  const [, tm = 1, td = 1] = today.split('-').map(Number);
  const [month, setMonth] = useState(tm);
  const [day, setDay] = useState(td);
  const nearby = useMemo(() => onThisDay(clips, today), [clips, today]);
  const mine = clips.filter((c) => isLiked(c.id));
  const loved = useMemo(() => clips.filter((c) => c.likes > 0).sort((a, b) => b.likes - a.likes).slice(0, 50), [clips]);
  const picked = useMemo(() => onDate(clips, month, day), [clips, month, day]);
  const hero = nearby[0] ?? clips[clips.length - 1];
  if (!hero) return <main className="page"><header className="page-top"><h1>추억</h1></header><p className="empty">아직 영상이 없어요.</p></main>;
  const heroList = nearby.length ? nearby : [...clips].reverse();

  return (
    <main className="page memories">
      <header className="page-top"><h1>추억</h1></header>
      <button className="hero" onClick={() => onOpen(heroList, 0, nearby.length ? '이맘때' : '처음부터')}>
        <img src={mediaUrl(hero, 'poster.jpg')} alt="" />
        <span><b>{nearby.length ? `${ago(hero.filmingDate)} 이맘때` : '처음부터 다시 보기'}</b>{nearby.length ? `영상 ${nearby.length}편` : `${clips.length}편을 오래된 순서로`}</span>
      </button>
      <div className="plays">
        <button onClick={() => onOpen(shuffle(clips), 0, '섞어 보기')}><b>섞어 보기</b><small>어떤 날이 나올지 몰라요</small></button>
        <button onClick={() => onOpen(onePerMonth(clips), 0, '한 달에 한 편')}><b>한 달에 한 편</b><small>자라는 모습을 이어서</small></button>
        {loved.length > 0 && <button onClick={() => onOpen(loved, 0, '모두가 좋아한')}><b>모두가 좋아한</b><small>{loved.length}편</small></button>}
        {mine.length > 0 && <button onClick={() => onOpen(mine, 0, '내가 좋아한')}><b>내가 좋아한</b><small>{mine.length}편</small></button>}
      </div>

      <h2>해마다</h2>
      <div className="years">
        {years(clips).map((year) => {
          const list = inYear(clips, year);
          return <button key={year} onClick={() => onOpen(list, 0, `${year}년`)}><img src={mediaUrl(list[0]!, 'thumb.jpg')} alt="" loading="lazy" /><b>{year}</b><small>{list.length}편</small></button>;
        })}
      </div>

      <h2>같은 날 모아 보기</h2>
      <div className="pick">
        <select aria-label="월" value={month} onChange={(e) => setMonth(Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}월</option>)}</select>
        <select aria-label="일" value={day} onChange={(e) => setDay(Number(e.target.value))}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}일</option>)}</select>
        <span>{picked.length}편</span>
      </div>
      {picked.length > 0 ? (
        <div className="cells flow">{picked.slice(0, 12).map((c, i) => <Thumb key={c.id} clip={c} onClick={() => onOpen(picked, i, `${month}월 ${day}일`)} />)}</div>
      ) : <p className="empty small">이 날 찍은 영상은 없어요. 생일이나 기념일을 골라 보세요.</p>}
    </main>
  );
}
