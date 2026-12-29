import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Clip, ClipStatus } from '../shared/types.ts';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS clips (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', emoji TEXT NOT NULL DEFAULT '🎬',
  original TEXT NOT NULL, duration REAL NOT NULL DEFAULT 0, width INTEGER NOT NULL DEFAULT 0, height INTEGER NOT NULL DEFAULT 0,
  has_audio INTEGER NOT NULL DEFAULT 1, filming_date TEXT NOT NULL, is_public INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'queued', error TEXT, poster_at REAL, rev INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS likes (clip_id TEXT NOT NULL, device TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (clip_id, device));
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, session TEXT NOT NULL, device TEXT NOT NULL, klass TEXT NOT NULL,
  build TEXT NOT NULL, type TEXT NOT NULL, clip_id TEXT, data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_at ON events (at);
CREATE INDEX IF NOT EXISTS events_type_at ON events (type, at);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
`;

export function openDb(file: string): DatabaseSync {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  const columns = db.prepare('PRAGMA table_info(clips)').all() as unknown as { name: string }[];
  if (!columns.some((c) => c.name === 'poster_at')) db.exec('ALTER TABLE clips ADD COLUMN poster_at REAL');
  return db;
}

export interface ClipRow {
  id: string; title: string; description: string; emoji: string; original: string;
  duration: number; width: number; height: number; has_audio: number; filming_date: string; is_public: number;
  status: ClipStatus; error: string | null; rev: number; created_at: string; updated_at: string; likes: number;
}

const SELECT = 'SELECT c.*, (SELECT count(*) FROM likes l WHERE l.clip_id = c.id) AS likes FROM clips c WHERE c.deleted_at IS NULL';

export const toClip = (row: ClipRow): Clip => ({
  id: row.id, title: row.title, description: row.description, emoji: row.emoji,
  duration: row.duration, width: row.width, height: row.height, filmingDate: row.filming_date, createdAt: row.created_at,
  isPublic: row.is_public === 1, status: row.status, hasAudio: row.has_audio === 1, rev: row.rev, likes: row.likes,
});

export function listClips(db: DatabaseSync, admin: boolean): Clip[] {
  const where = admin ? '' : " AND c.is_public = 1 AND c.rev > 0";
  const rows = db.prepare(`${SELECT}${where} ORDER BY c.filming_date DESC, c.created_at DESC`).all();
  return (rows as unknown as ClipRow[]).map(toClip);
}

export function getClip(db: DatabaseSync, id: string): ClipRow | undefined {
  return db.prepare(`${SELECT} AND c.id = ?`).get(id) as unknown as ClipRow | undefined;
}

export function readKv<T>(db: DatabaseSync, key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as T) : fallback;
}

export function writeKv(db: DatabaseSync, key: string, value: unknown): void {
  db.prepare('INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .run(key, JSON.stringify(value), new Date().toISOString());
}
