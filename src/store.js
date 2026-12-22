// Ikkala rejim (Business bot va akkaunt) shu yerga bir xil ko'rinishda xabar beradi.
// Xabar: { owner, id, chat, out, date, kind, text, file, fuid, meta, peer: { name, username } }
// id shaxsiy chatlarda bitta akkaunt ichida takrorlanmaydi, shuning uchun o'chirish hodisasida chat noma'lum bo'lsa ham topiladi.
import fs from 'node:fs';
import path from 'node:path';
import { all, one, run, tx, now, settings } from './db.js';
import { enc, dec, decBuf } from './crypto.js';
import { cfg } from './config.js';
import { isActive } from './subs.js';

const SERVICE = new Set([777000, 42777]); // Telegram xizmat chati: kirish kodlari hech qachon saqlanmaydi
let onEvent = () => {};
export const setEventHandler = (fn) => { onEvent = fn; };

export const skipChat = (owner, chat, username, isBot) => isBot || SERVICE.has(chat) || chat === owner || chat <= 0 || /bot$/i.test(username || '');

function savePeer(m) {
  run(`INSERT INTO peers(owner, id, name, username) VALUES(?, ?, ?, ?) ON CONFLICT(owner, id) DO UPDATE SET name = excluded.name, username = excluded.username
    WHERE name IS NOT excluded.name OR username IS NOT excluded.username`, m.owner, m.chat, (m.peer?.name || 'Nomsiz').slice(0, 128), m.peer?.username || null);
}
const insert = (m, src, edits = null, edited = null) => run(`INSERT OR IGNORE INTO msgs(owner, id, chat, out, src, date, kind, text, file, fuid, meta, edits, edited) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  m.owner, m.id, m.chat, m.out ? 1 : 0, src, m.date, m.kind || null, m.text ? enc(m.text, m.owner) : null, m.file ? enc(m.file, m.owner) : null,
  m.fuid || null, m.meta ? JSON.stringify(m.meta) : null, edits, edited);

export function saveNew(m, src) {
  if (!isActive(m.owner)) return false;
  savePeer(m);
  return insert(m, src) > 0;
}

const touch = (m, at) => run('UPDATE peers SET last_at = ?, last_id = ?, unseen = unseen + ? WHERE owner = ? AND id = ?', at, m.id, m.out ? 0 : 1, m.owner, m.chat);
export const editsOf = (r) => (r.edits ? JSON.parse(dec(r.edits, r.owner)) : []); // [[vaqt, oldingi matn | null, oldingi tur], …]

export function saveEdit(m, src, { at = now(), hidden = false } = {}) {
  if (!isActive(m.owner)) return null;
  const old = one('SELECT * FROM msgs WHERE owner = ? AND id = ?', m.owner, m.id);
  if (!old) {
    if (hidden) return null; // reaksiya kabi ko'rinmas o'zgarishlar
    // Kuzatuvdan oldin yozilgan xabar: oldingi matnini Telegram bermaydi
    tx(() => { savePeer(m); insert(m, src, enc(JSON.stringify([[at, null, null]]), m.owner), at); touch(m, at); });
    return emit({ type: 'edit', m, before: null });
  }
  if (old.deleted) return null;
  const before = dec(old.text, m.owner) || '';
  const textCh = before !== (m.text || '');
  const fileCh = old.kind !== (m.kind || null) || (old.src === src && !!old.fuid && !!m.fuid && old.fuid !== m.fuid);
  if (!textCh && !fileCh) return null; // havola ko'rinishi yuklangani va hokazo
  const edits = [...editsOf(old), [at, before, old.kind]].slice(-20);
  tx(() => {
    run('UPDATE msgs SET text = ?, kind = ?, file = ?, fuid = ?, meta = ?, src = ?, edits = ?, edited = ? WHERE owner = ? AND id = ?',
      m.text ? enc(m.text, m.owner) : null, m.kind || null, m.file ? enc(m.file, m.owner) : null, m.fuid || null, m.meta ? JSON.stringify(m.meta) : null, src,
      enc(JSON.stringify(edits), m.owner), at, m.owner, m.id);
    touch(m, at);
  });
  return emit({ type: 'edit', m, before });
}

export function saveDeleted(owner, ids, at = now()) {
  if (!isActive(owner)) return [];
  const rows = [];
  tx(() => {
    for (const id of ids) {
      const r = one('SELECT * FROM msgs WHERE owner = ? AND id = ? AND deleted IS NULL', owner, id);
      if (!r) continue;
      run('UPDATE msgs SET deleted = ? WHERE owner = ? AND id = ?', at, owner, id);
      touch({ owner, id, chat: r.chat, out: r.out }, at);
      rows.push(r);
    }
  });
  for (const r of rows) emit({ type: 'delete', m: { owner, id: r.id, chat: r.chat, out: r.out, kind: r.kind, text: dec(r.text, owner), src: r.src, file: dec(r.file, owner), meta: r.meta ? JSON.parse(r.meta) : null } });
  return rows;
}
function emit(ev) {
  const p = one('SELECT name FROM peers WHERE owner = ? AND id = ?', ev.m.owner, ev.m.chat);
  try { onEvent({ ...ev, name: p?.name || 'Nomsiz' }); } catch (e) { console.error('event', e.message); }
  return ev;
}

// ── Mini app uchun o'qish ──
export function chatList(owner) {
  return all(`SELECT p.id, p.name, p.username, p.last_at, p.unseen, m.kind, m.text, m.out, m.deleted, m.edited FROM peers p
    LEFT JOIN msgs m ON m.owner = p.owner AND m.id = p.last_id WHERE p.owner = ? AND p.last_at IS NOT NULL ORDER BY p.last_at DESC LIMIT 300`, owner)
    .map((r) => ({ id: r.id, name: r.name, username: r.username, at: r.last_at, unseen: r.unseen, kind: r.kind, out: !!r.out, ev: r.deleted ? 'del' : 'edit', text: (dec(r.text, owner) || '').slice(0, 120) }));
}
export function chatMsgs(owner, chat, { before = 0, full = false, limit = 40 } = {}) {
  const rows = all(`SELECT * FROM msgs WHERE owner = ? AND chat = ? AND id < ? ${full ? '' : 'AND (edited IS NOT NULL OR deleted IS NOT NULL)'} ORDER BY id DESC LIMIT ?`, owner, chat, before || Number.MAX_SAFE_INTEGER, limit + 1);
  const more = rows.length > limit;
  return { more, items: rows.slice(0, limit).reverse().map((r) => ({
    id: r.id, out: !!r.out, date: r.date, kind: r.kind, text: dec(r.text, owner) || '', meta: r.meta ? JSON.parse(r.meta) : null, file: !!r.file || !!r.local,
    edited: r.edited, deleted: r.deleted, edits: editsOf(r) })) };
}
export const chatPeer = (owner, id) => one('SELECT id, name, username FROM peers WHERE owner = ? AND id = ?', owner, id);
export const markSeen = (owner, id) => run('UPDATE peers SET unseen = 0 WHERE owner = ? AND id = ? AND unseen > 0', owner, id);
export const unseenTotal = (owner) => one('SELECT COALESCE(SUM(unseen), 0) AS n FROM peers WHERE owner = ? AND last_at IS NOT NULL', owner).n;
export function fileOf(owner, id) {
  const r = one('SELECT owner, id, src, kind, file, meta, local FROM msgs WHERE owner = ? AND id = ?', owner, id);
  return r && { ...r, file: dec(r.file, owner), meta: r.meta ? JSON.parse(r.meta) : {} };
}

// ── Diskdagi media (faqat akkaunt rejimida, faqat o'chirilgan/almashtirilgan fayllar) ──
const mediaPath = (owner, id) => path.join(cfg.dataDir, 'media', String(Number(owner)), String(Number(id)));
export async function putMedia(owner, id, buf) {
  await fs.promises.mkdir(path.dirname(mediaPath(owner, id)), { recursive: true, mode: 0o700 });
  await fs.promises.writeFile(mediaPath(owner, id), enc(buf, owner), { mode: 0o600 });
  if (!run('UPDATE msgs SET local = 1 WHERE owner = ? AND id = ?', owner, id)) await fs.promises.rm(mediaPath(owner, id), { force: true });
}
export const getMedia = async (owner, id) => decBuf(await fs.promises.readFile(mediaPath(owner, id)), owner);

// ── O'chirish ──
export function clearChat(owner, chat) {
  for (const r of all('SELECT id FROM msgs WHERE owner = ? AND chat = ? AND local = 1', owner, chat)) fs.rmSync(mediaPath(owner, r.id), { force: true });
  tx(() => { run('DELETE FROM msgs WHERE owner = ? AND chat = ?', owner, chat); run('DELETE FROM peers WHERE owner = ? AND id = ?', owner, chat); });
}
export function clearAll(owner) {
  tx(() => { run('DELETE FROM msgs WHERE owner = ?', owner); run('DELETE FROM peers WHERE owner = ?', owner); });
  fs.rmSync(path.join(cfg.dataDir, 'media', String(Number(owner))), { recursive: true, force: true });
}
// Muddati o'tganlar kichik bo'laklarda o'chadi — uzoq qulf bo'lmaydi
export async function sweep() {
  const t = now(), buf = t - settings.buffer_days * 86400, evs = t - settings.event_days * 86400;
  for (const [where, lim] of [['edited IS NULL AND deleted IS NULL', buf], [`MAX(COALESCE(edited, 0), COALESCE(deleted, 0), date) < ${evs}`, evs]]) {
    for (;;) {
      const rows = all(`SELECT owner, id, local FROM msgs WHERE date < ? AND ${where} LIMIT 500`, lim);
      if (!rows.length) break;
      for (const r of rows) if (r.local) fs.rmSync(mediaPath(r.owner, r.id), { force: true });
      tx(() => { for (const r of rows) run('DELETE FROM msgs WHERE owner = ? AND id = ?', r.owner, r.id); });
      await new Promise((r) => setTimeout(r, 20));
    }
  }
  run('DELETE FROM peers WHERE NOT EXISTS (SELECT 1 FROM msgs m WHERE m.owner = peers.owner AND m.chat = peers.id)');
  run('UPDATE peers SET last_at = NULL, unseen = 0 WHERE last_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM msgs m WHERE m.owner = peers.owner AND m.chat = peers.id AND (m.edited IS NOT NULL OR m.deleted IS NOT NULL))');
}
