import type { DatabaseSync } from 'node:sqlite';
import { EVENT_TYPES, type EventData, type TelemetryBatch } from '../shared/events.ts';
import { DEVICE_CLASSES } from '../shared/tuning.ts';

const ID = /^[A-Za-z0-9-]{8,64}$/;
const MAX_EVENTS = 60;
const LONG_KEYS = new Set(['stack']);

/** 누구나 보낼 수 있는 값이다. 아는 모양만 남기고 길이를 자른다. */
export function parseBatch(raw: unknown, now = Date.now()): TelemetryBatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  if (typeof b.session !== 'string' || !ID.test(b.session) || typeof b.device !== 'string' || !ID.test(b.device)) return null;
  const klass = DEVICE_CLASSES.find((k) => k === b.klass);
  if (!klass || !Array.isArray(b.events)) return null;
  const events = b.events.slice(0, MAX_EVENTS).flatMap((item: unknown) => {
    const e = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const type = EVENT_TYPES.find((t) => t === e.type);
    if (!type) return [];
    const at = typeof e.at === 'number' && Math.abs(now - e.at) < 24 * 3_600_000 ? Math.round(e.at) : now;
    const clipId = typeof e.clipId === 'string' && ID.test(e.clipId) ? e.clipId : undefined;
    return [{ type, at, data: cleanData(e.data), ...(clipId ? { clipId } : {}) }];
  });
  return { session: b.session, device: b.device, klass, build: String(b.build ?? '').slice(0, 24), events };
}

function cleanData(raw: unknown): EventData {
  if (!raw || typeof raw !== 'object') return {};
  const out: EventData = {};
  for (const [key, value] of Object.entries(raw).slice(0, 24)) {
    if (!/^[A-Za-z0-9_]{1,24}$/.test(key)) continue;
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = Math.round(value * 1000) / 1000;
    else if (typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'string') out[key] = scrub(value).slice(0, LONG_KEYS.has(key) ? 1500 : 200);
  }
  return out;
}

const scrub = (text: string) => text
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>')
  .replace(/([?&](?:token|key|auth|code)=)[^&\s]+/gi, '$1<redacted>');

export function storeBatch(db: DatabaseSync, batch: TelemetryBatch): number {
  const insert = db.prepare('INSERT INTO events (at, session, device, klass, build, type, clip_id, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  db.exec('BEGIN');
  try {
    for (const e of batch.events) {
      insert.run(e.at, batch.session, batch.device, batch.klass, batch.build, e.type, e.clipId ?? null, JSON.stringify(e.data));
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return batch.events.length;
}
