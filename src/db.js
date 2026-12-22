// Node ichidagi SQLite: alohida baza serveri va native modul kerak emas.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { cfg } from './config.js';

fs.mkdirSync(path.join(cfg.dataDir, 'media'), { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(path.join(cfg.dataDir, 'arxiv.db'));
db.exec(`
PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA cache_size = -8000; PRAGMA temp_store = MEMORY;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT, username TEXT, created INTEGER NOT NULL, seen INTEGER, sub_until INTEGER NOT NULL DEFAULT 0,
  trial INTEGER NOT NULL DEFAULT 0, banned INTEGER NOT NULL DEFAULT 0, blocked INTEGER NOT NULL DEFAULT 0, notify INTEGER NOT NULL DEFAULT 1, warned INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_users_sub ON users(sub_until);
CREATE TABLE IF NOT EXISTS biz (conn TEXT PRIMARY KEY, user_id INTEGER NOT NULL, enabled INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ix_biz_user ON biz(user_id);
CREATE TABLE IF NOT EXISTS accounts (user_id INTEGER PRIMARY KEY, session BLOB NOT NULL, state TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS peers (
  owner INTEGER NOT NULL, id INTEGER NOT NULL, name TEXT, username TEXT, last_at INTEGER, last_id INTEGER, unseen INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner, id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS ix_peers_last ON peers(owner, last_at) WHERE last_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS msgs (
  owner INTEGER NOT NULL, id INTEGER NOT NULL, chat INTEGER NOT NULL, out INTEGER NOT NULL, src TEXT NOT NULL, date INTEGER NOT NULL,
  kind TEXT, text BLOB, file BLOB, fuid TEXT, meta TEXT, edits BLOB, edited INTEGER, deleted INTEGER, local INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner, id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS ix_msgs_chat ON msgs(owner, chat, id);
CREATE INDEX IF NOT EXISTS ix_msgs_event ON msgs(owner, chat, id) WHERE edited IS NOT NULL OR deleted IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_msgs_date ON msgs(date);
CREATE TABLE IF NOT EXISTS plans (id INTEGER PRIMARY KEY, title TEXT NOT NULL, days INTEGER NOT NULL, stars INTEGER NOT NULL, note TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, days INTEGER NOT NULL, uses INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, note TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS code_uses (code TEXT NOT NULL, user_id INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (code, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS payments (charge TEXT PRIMARY KEY, user_id INTEGER NOT NULL, plan_id INTEGER, days INTEGER NOT NULL, stars INTEGER NOT NULL, at INTEGER NOT NULL, refunded INTEGER);
CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT);
`);

const cache = new Map();
const st = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
export const all = (sql, ...p) => st(sql).all(...p);
export const one = (sql, ...p) => st(sql).get(...p) ?? null;
export const run = (sql, ...p) => Number(st(sql).run(...p).changes);
export const now = () => Math.floor(Date.now() / 1000);
// Sinxron tranzaksiya: ichida await bo'lmaydi, shuning uchun boshqa so'rov orasiga kira olmaydi
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const DEF = { channel: '', channel_url: '', support: '', trial_days: 3, event_days: 30, buffer_days: 7 };
const sets = { ...DEF };
for (const r of all('SELECT name, value FROM settings')) if (r.name in DEF) sets[r.name] = JSON.parse(r.value);
export const settings = sets;
export function setSetting(name, value) {
  if (!(name in DEF)) throw new Error('settings');
  sets[name] = value;
  run('INSERT INTO settings(name, value) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value', name, JSON.stringify(value));
}
