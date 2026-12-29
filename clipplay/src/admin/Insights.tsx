import { useEffect, useState } from 'react';
import type { Summary } from '../../ops/aggregate.ts';
import type { ReportMeta } from '../../ops/reports.ts';
import type { TuningChange } from '../../ops/tune.ts';
import { DEVICE_CLASSES, type DeviceClass, type TuningMap } from '../../shared/tuning.ts';
import { api } from '../lib/api.ts';

interface Data { summary: Summary; tuning: TuningMap; history: TuningChange[]; reports: ReportMeta[] }
const NAMES: Record<DeviceClass, string> = { ios: '아이폰', 'ios-old': '구형 아이폰', android: '안드로이드', 'android-low': '저사양 안드로이드', desktop: '컴퓨터' };
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const sec = (ms: number) => (ms ? `${(ms / 1000).toFixed(2)}초` : '–');

export function Insights() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ date: string; report: string; patch: string } | null>(null);
  useEffect(() => {
    let live = true;
    api<Data>(`/api/admin/insights?days=${days}`).then((d) => { if (live) setData(d); }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [days]);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!data) return <span className="spinner" />;
  const { summary: s, tuning, history, reports } = data;
  const used = DEVICE_CLASSES.filter((k) => s.classes[k].sessions > 0);
  const total = used.reduce((a, k) => ({ sessions: a.sessions + s.classes[k].sessions, views: a.views + s.classes[k].views, crashes: a.crashes + s.classes[k].crashes }), { sessions: 0, views: 0, crashes: 0 });
  const steps = [['처음 온 기기', s.funnel.newDevices], ['첫 영상이 나옴', s.funnel.firstFrame], ['한 번 넘김', s.funnel.swiped], ['소리를 켬', s.funnel.soundOn], ['세 편째 봄', s.funnel.thirdClip]] as const;
  return (
    <div className="insights">
      <div className="segments small">{[1, 7, 30].map((d) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d === 1 ? '오늘' : `${d}일`}</button>)}</div>
      <div className="figures"><p><b>{total.sessions}</b>방문</p><p><b>{total.views}</b>시청</p><p className={total.crashes ? 'bad' : ''}><b>{total.crashes}</b>비정상 종료</p><p><b>{sec(s.funnel.firstFrameP75)}</b>첫 방문 첫 화면</p></div>

      <h2>기기별 재생</h2>
      {used.length ? <div className="scroll"><table><thead><tr><th>기기</th><th>방문</th><th>시청</th><th>시작(p75)</th><th>끊김</th><th>종료</th><th>지금 설정</th></tr></thead>
        <tbody>{used.map((k) => { const c = s.classes[k]; const t = tuning[k]; return (
          <tr key={k}><th>{NAMES[k]}</th><td>{c.sessions}</td><td>{c.views}</td><td>{sec(c.startupP75)}</td><td>{pct(c.stallRate)}</td><td>{pct(c.crashRate)}</td><td>{t.tier === 'hi' ? '720p' : '480p'}{t.preloadNext ? ', 미리 받기' : ''}</td></tr>); })}</tbody></table></div>
        : <p className="empty small">아직 기록이 없어요.</p>}

      <h2>처음 온 사람이 어디까지 가나</h2>
      <ol className="funnel">{steps.map(([label, n]) => <li key={label}><span>{label}</span><i style={{ width: `${s.funnel.newDevices ? (n / s.funnel.newDevices) * 100 : 0}%` }} /><b>{n}</b></li>)}</ol>

      <h2>오류</h2>
      {s.errors.length ? s.errors.map((e) => <details key={`${e.where}${e.message}`}><summary>{e.message || '(내용 없음)'}<small>{e.where} · {e.count}번 · 기기 {e.devices}대</small></summary><pre>{e.stack || '스택 없음'}</pre></details>) : <p className="empty small">기록된 오류가 없어요.</p>}

      <h2>스스로 바꾼 설정</h2>
      {history.length ? <ul className="log">{history.map((h) => <li key={h.at + h.klass}><time>{h.at.slice(0, 10)}</time>{NAMES[h.klass]}: {h.reason}</li>)}</ul> : <p className="empty small">아직 바꾼 것이 없어요. 기기군마다 시청 30회가 쌓이면 판단을 시작해요.</p>}

      <h2>주간 개선 보고서</h2>
      {reports.filter((r) => r.hasReport).length ? reports.filter((r) => r.hasReport).map((r) => (
        <button key={r.date} className="row" onClick={() => void api<{ date: string; report: string; patch: string }>(`/api/admin/insights/${r.date}`).then(setOpen)}><span>{r.date}<small>{r.hasPatch ? '코드 수정안 있음' : '수정안 없음'}</small></span>›</button>
      )) : <p className="empty small">매주 화요일 아침에 만들어져요.</p>}
      {open && <div className="report"><h2>{open.date} 보고서</h2><pre>{open.report}</pre>{open.patch && <details><summary>코드 수정안</summary><pre>{open.patch}</pre></details>}</div>}
    </div>
  );
}
