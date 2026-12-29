import type { DatabaseSync } from 'node:sqlite';
import { DEVICE_CLASSES, type DeviceClass } from '../shared/tuning.ts';

export interface ClassStats {
  sessions: number; devices: number; views: number;
  startupP50: number; startupP75: number; startupP95: number;
  /** 멈춤이 한 번이라도 있었던 시청의 비율 */
  stallRate: number; errorRate: number; crashRate: number;
  crashes: number; downgrades: number; autoplayBlocked: number; watchPctP50: number;
}
export interface Funnel { newDevices: number; firstFrame: number; swiped: number; soundOn: number; thirdClip: number; firstFrameP75: number }
export interface ErrorGroup { message: string; where: string; count: number; devices: number; classes: string[]; builds: string[]; stack: string }
export interface Summary {
  from: string; to: string; events: number;
  classes: Record<DeviceClass, ClassStats>;
  funnel: Funnel;
  vitals: Record<string, { p75: number; n: number }>;
  errors: ErrorGroup[];
  crashes: { klass: string; at: string; index: number; swipes: number; upSec: number; os: string; model: string; sameTab: boolean }[];
  problemClips: { id: string; title: string; errors: number; stalls: number; views: number }[];
  topClips: { id: string; title: string; views: number; watchMin: number }[];
  devices: { label: string; count: number }[];
}

interface EventRow { at: number; session: string; device: string; klass: DeviceClass; build: string; type: string; clip_id: string | null; data: string }
type Data = Record<string, string | number | boolean | undefined>;

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] ?? 0;
}
const num = (value: unknown) => (typeof value === 'number' ? value : 0);
const ratio = (part: number, all: number) => (all ? Math.round((part / all) * 1000) / 1000 : 0);

export function summarize(db: DatabaseSync, from: number, to: number): Summary {
  const rows = (db.prepare('SELECT at, session, device, klass, build, type, clip_id, data FROM events WHERE at >= ? AND at < ? ORDER BY at').all(from, to) as unknown as EventRow[])
    .map((row) => ({ ...row, data: JSON.parse(row.data) as Data }));
  const titles = new Map((db.prepare('SELECT id, title FROM clips').all() as unknown as { id: string; title: string }[]).map((c) => [c.id, c.title]));
  const of = (type: string) => rows.filter((r) => r.type === type);
  const distinct = (list: typeof rows, key: 'session' | 'device') => new Set(list.map((r) => r[key])).size;

  const classes = Object.fromEntries(DEVICE_CLASSES.map((klass) => {
    const own = rows.filter((r) => r.klass === klass);
    const type = (t: string) => own.filter((r) => r.type === t);
    const views = type('view');
    const startups = views.map((v) => num(v.data.startupMs)).filter((ms) => ms > 0);
    const sessions = distinct(own, 'session');
    const crashes = type('suspected_crash').length;
    return [klass, {
      sessions, devices: distinct(own, 'device'), views: views.length,
      startupP50: percentile(startups, 0.5), startupP75: percentile(startups, 0.75), startupP95: percentile(startups, 0.95),
      stallRate: ratio(views.filter((v) => num(v.data.stalls) > 0).length, views.length),
      errorRate: ratio(type('video_error').length, views.length),
      crashRate: ratio(crashes, sessions), crashes,
      downgrades: type('downgrade').length, autoplayBlocked: type('autoplay_blocked').length,
      watchPctP50: percentile(views.map((v) => num(v.data.pct)), 0.5),
    } satisfies ClassStats];
  })) as Record<DeviceClass, ClassStats>;

  const fresh = new Set(of('session').filter((r) => r.data.first === true).map((r) => r.session));
  const step = (name: string) => of('ftue').filter((r) => fresh.has(r.session) && r.data.step === name);
  const frames = step('first_frame');
  const funnel: Funnel = {
    newDevices: fresh.size, firstFrame: distinct(frames, 'session'), swiped: distinct(step('first_swipe'), 'session'),
    soundOn: distinct(step('sound_on'), 'session'), thirdClip: distinct(step('third_clip'), 'session'),
    firstFrameP75: percentile(frames.map((r) => num(r.data.ms)), 0.75),
  };

  const vitals: Summary['vitals'] = {};
  for (const name of ['LCP', 'INP', 'CLS', 'TTFB', 'FCP']) {
    const values = of('vital').filter((r) => r.data.name === name).map((r) => num(r.data.value));
    if (values.length) vitals[name] = { p75: percentile(values, 0.75), n: values.length };
  }

  const groups = new Map<string, typeof rows>();
  for (const row of rows.filter((r) => (r.type === 'error' && r.data.where !== 'video') || r.type === 'video_error')) {
    const key = `${row.type}|${row.data.message ?? ''}|${row.data.where ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const errors = [...groups.values()].map((list): ErrorGroup => ({
    message: String(list[0]?.data.message ?? ''), where: String(list[0]?.data.where ?? list[0]?.type ?? ''),
    count: list.length, devices: distinct(list, 'device'),
    classes: [...new Set(list.map((r) => r.klass))], builds: [...new Set(list.map((r) => r.build))].slice(-5),
    stack: String(list.find((r) => r.data.stack)?.data.stack ?? ''),
  })).sort((a, b) => b.devices - a.devices || b.count - a.count).slice(0, 20);

  const byClip = new Map<string, { views: number; watch: number; stalls: number; errors: number }>();
  for (const row of rows) {
    if (!row.clip_id || (row.type !== 'view' && row.type !== 'video_error')) continue;
    const c = byClip.get(row.clip_id) ?? { views: 0, watch: 0, stalls: 0, errors: 0 };
    if (row.type === 'view') { c.views += 1; c.watch += num(row.data.watchMs); c.stalls += num(row.data.stalls); } else c.errors += 1;
    byClip.set(row.clip_id, c);
  }
  const clips = [...byClip].map(([id, c]) => ({ id, title: titles.get(id) ?? id, ...c }));

  const sessions = new Map(of('session').map((r) => [r.device, `${r.data.model || r.data.os || '?'} · ${r.data.browser ?? '?'}`]));
  const labels = new Map<string, number>();
  for (const label of sessions.values()) labels.set(label, (labels.get(label) ?? 0) + 1);

  return {
    from: new Date(from).toISOString(), to: new Date(to).toISOString(), events: rows.length, classes, funnel, vitals, errors,
    crashes: of('suspected_crash').slice(-30).map((r) => ({
      klass: r.klass, at: new Date(r.at).toISOString(), index: num(r.data.index), swipes: num(r.data.swipes), upSec: num(r.data.upSec),
      os: String(r.data.os ?? ''), model: String(r.data.model ?? ''), sameTab: r.data.sameTab === true,
    })),
    problemClips: clips.filter((c) => c.errors || c.stalls).sort((a, b) => b.errors * 5 + b.stalls - a.errors * 5 - a.stalls).slice(0, 10)
      .map(({ id, title, errors: e, stalls, views }) => ({ id, title, errors: e, stalls, views })),
    topClips: clips.sort((a, b) => b.watch - a.watch).slice(0, 10)
      .map(({ id, title, views, watch }) => ({ id, title, views, watchMin: Math.round(watch / 6000) / 10 })),
    devices: [...labels].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 20),
  };
}
