// "Akkaunt orqali" rejimi (Premium yo'qlar uchun): foydalanuvchi O'Z akkauntini Telegram'ning rasmiy API'si bilan ulaydi.
// Qoidalar (o'zgartirmang):
//  1. Raqam faqat foydalanuvchining o'zi Telegram orqali ulashgan kontaktdan olinadi — begona raqam kiritib bo'lmaydi.
//  2. Kirgan akkaunt ID'si mini app ochgan odamning ID'siga teng bo'lmasa, sessiya darhol yopiladi.
//  3. Faqat o'qish: xabar yuborish, o'chirish yoki sozlama o'zgartirish chaqiruvlari yo'q. 2 bosqichli parol saqlanmaydi.
//  4. Uzilganda auth.logOut qilinadi va sessiya bazadan o'chadi. Obuna tugaganidan 7 kun keyin ham shunday.
import { BaseTelegramClient, TelegramClient, MemoryStorage } from '@mtcute/node';
import QR from 'qrcode';
import { cfg, accountsOn } from './config.js';
import { all, one, run, now } from './db.js';
import { enc, dec } from './crypto.js';
import { saveNew, saveEdit, saveDeleted, skipChat, putMedia, fileOf } from './store.js';
import { isActive, hasBiz } from './subs.js';
import { send } from './tg.js';

const live = new Map();  // uid → { base, tg, state }
const logins = new Map(); // uid → { step, … }
const LOGIN_TTL = 300_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rpc = (e) => e?.text || e?.message || 'xato';
const DEAD = /AUTH_KEY_UNREGISTERED|AUTH_KEY_INVALID|AUTH_KEY_DUPLICATED|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED/;

// Kanal, "online", "yozmoqda" yangiliklari kerak emas: kirishdayoq tashlanadi (CPU, RAM va trafikning asosiy qismi shular)
const NOISE = /Channel|UserStatus|Typing|Story|Stories|GroupCall|PinnedForum/;
export function lighten(m) {
  const orig = m.handleUpdate;
  m.handleUpdate = (u) => {
    if (u._ === 'updateShort' && NOISE.test(u.update._)) return;
    if (u._ === 'updates' || u._ === 'updatesCombined') {
      const keep = u.updates.filter((x) => !NOISE.test(x._));
      if (!keep.length && !u.seq) return;
      if (keep.length !== u.updates.length) u = { ...u, updates: keep };
    }
    return orig.call(m, u);
  };
  m._fetchChannelDifferenceLater = () => {};
  m._fetchChannelDifferenceOnTooLong = () => {};
}
function makeClient(catchUp) {
  const base = new BaseTelegramClient({
    apiId: cfg.apiId, apiHash: cfg.apiHash, storage: new MemoryStorage(), testMode: cfg.testDc, logLevel: 1, updates: { catchUp },
    initConnectionOptions: { deviceModel: 'Chat Arxiv', systemVersion: 'Server', appVersion: '1.0' },
  });
  lighten(base.updates);
  base.onError.add((e) => { if (!DEAD.test(rpc(e))) console.error('mt', rpc(e)); });
  return { base, tg: new TelegramClient({ client: base }) };
}

// ── Xabarni umumiy ko'rinishga o'tkazish ──
export function fromMt(owner, m) {
  const c = m.chat, md = m.media;
  let kind = null, file = null, fuid = null, meta = null, text = m.text || '';
  if (md && md.type !== 'webpage') {
    const t = md.type;
    kind = t === 'video' ? (md.isRound ? 'round' : md.isAnimation ? 'gif' : 'video') : ['photo', 'voice', 'audio', 'document', 'sticker', 'contact', 'location'].includes(t) ? t : 'other';
    const once = !!m.raw.media?.ttlSeconds; // bir marta ko'riladigan media saqlanmaydi
    if (!once && ['photo', 'video', 'round', 'gif', 'voice', 'audio', 'document', 'sticker'].includes(kind)) {
      try { file = md.fileId; fuid = md.uniqueFileId; } catch { /* yuklab bo'lmaydigan tur */ }
      meta = { mime: md.mimeType || (kind === 'photo' ? 'image/jpeg' : undefined), name: md.fileName || undefined, size: md.fileSize, dur: md.duration, w: md.width, h: md.height, emoji: md.emoji };
    }
    if (once) meta = { once: true };
    if (t === 'contact') text = `${md.firstName} ${md.lastName || ''}\n${md.phoneNumber}`;
    if (t === 'location') text = `${md.latitude}, ${md.longitude}`;
  }
  return { owner, id: m.id, chat: c.id, out: m.isOutgoing, date: Math.floor(m.date / 1000), kind, text, file, fuid, meta, peer: { name: c.displayName, username: c.username } };
}
const wanted = (uid, m) => m.chat.type === 'user' && !m.isService && !skipChat(uid, m.chat.id, m.chat.username, m.chat.isBot);

function attach(uid, c) {
  const safe = (fn) => (x) => { try { fn(x); } catch (e) { console.error('account', e.message); } };
  c.tg.onNewMessage.add(safe((m) => { if (wanted(uid, m)) saveNew(fromMt(uid, m), 'a'); }));
  c.tg.onEditMessage.add(safe((m) => {
    if (!wanted(uid, m)) return;
    saveEdit(fromMt(uid, m), 'a', { at: m.editDate ? Math.floor(m.editDate / 1000) : now(), hidden: !m.editDate || m.hideEditMark });
  }));
  c.tg.onDeleteMessage.add(safe((d) => {
    if (d.channelId) return;
    for (const r of saveDeleted(uid, d.messageIds)) if (r.src === 'a' && r.file) keep(uid, c, r.id);
  }));
}
// O'chirilgan media Telegram serverida qisqa vaqt ochiq turadi — darhol olib qolinadi (navbat bilan, chegaralangan hajmda)
let chain = Promise.resolve();
function keep(uid, c, id) {
  chain = chain.then(async () => {
    const f = fileOf(uid, id);
    if (!f?.file || f.local || (f.meta.size || 0) > cfg.maxMedia) return;
    const buf = await c.tg.downloadAsBuffer(f.file, { abortSignal: AbortSignal.timeout(60_000) });
    if (buf.length <= cfg.maxMedia) await putMedia(uid, id, buf);
  }).catch((e) => console.error('media', rpc(e)));
}
export async function download(uid, fileId) {
  const c = live.get(uid);
  if (!c) throw new Error('Akkaunt ulanmagan');
  return Buffer.from(await c.tg.downloadAsBuffer(fileId, { abortSignal: AbortSignal.timeout(60_000) }));
}

// ── Ishga tushirish / to'xtatish ──
const saveState = (uid, c) => {
  const u = c.base.updates;
  if (u.pts == null) return;
  const s = JSON.stringify([u.pts, u.qts, u.date, u.seq]);
  if (s !== c.state) { c.state = s; run('UPDATE accounts SET state = ? WHERE user_id = ?', s, uid); }
};
async function open(uid) {
  const row = one('SELECT * FROM accounts WHERE user_id = ?', uid);
  if (!row || live.has(uid)) return;
  const state = row.state ? JSON.parse(row.state) : null, c = makeClient(!!state);
  live.set(uid, c);
  try {
    await c.base.importSession(dec(row.session, uid));
    if (state) { const u = c.base.updates; [u.pts, u.qts, u.date, u.seq] = state; [u.oldPts, u.oldQts, u.oldDate, u.oldSeq] = state; }
    attach(uid, c);
    await c.base.connect();
    await c.base.call({ _: 'updates.getState' }); // sessiya tirikmi
    await c.base.startUpdatesLoop();
  } catch (e) {
    live.delete(uid);
    await c.base.destroy().catch(() => {});
    if (DEAD.test(rpc(e))) dead(uid); else console.error('account open', rpc(e));
  }
}
function dead(uid) {
  run('DELETE FROM accounts WHERE user_id = ?', uid);
  send(uid, "🔌 Akkaunt ulanishi uzildi (Telegram → Qurilmalar'dan yopilgan). Kerak bo'lsa ilovadan qayta ulang.");
}
async function close(uid) {
  const c = live.get(uid);
  if (!c) return;
  live.delete(uid);
  saveState(uid, c);
  await c.base.destroy().catch(() => {});
}
// Kerakli holatga keltiradi: obuna faol, sessiya bor va Business ulanmagan bo'lsagina ishlaydi
const locks = new Map();
export function reconcile(uid) {
  const p = (locks.get(uid) || Promise.resolve()).then(async () => {
    const want = accountsOn() && isActive(uid) && !hasBiz(uid) && !!one('SELECT 1 AS x FROM accounts WHERE user_id = ?', uid);
    if (want && !live.has(uid) && live.size < cfg.maxAccounts) await open(uid);
    if (!want && live.has(uid)) await close(uid);
  }).catch((e) => console.error('reconcile', rpc(e)));
  locks.set(uid, p);
  p.then(() => { if (locks.get(uid) === p) locks.delete(uid); });
  return p;
}
export async function disconnect(uid) {
  cancelLogin(uid);
  const row = one('SELECT * FROM accounts WHERE user_id = ?', uid);
  if (!row) return;
  let c = live.get(uid);
  live.delete(uid);
  run('DELETE FROM accounts WHERE user_id = ?', uid);
  try {
    if (!c) { c = makeClient(false); await c.base.importSession(dec(row.session, uid)); }
    await Promise.race([c.tg.logOut(), sleep(10_000)]);
  } catch (e) { console.error('logout', rpc(e)); }
  await c?.base.destroy().catch(() => {});
}
export const accountState = (uid) => ({ linked: !!one('SELECT 1 AS x FROM accounts WHERE user_id = ?', uid), live: live.has(uid) });
export const liveCount = () => live.size;

export async function startAccounts() {
  if (!accountsOn()) return;
  for (const r of all('SELECT user_id FROM accounts')) { await reconcile(r.user_id); await sleep(250); } // birdan yuklama bermaslik uchun navbat bilan
  setInterval(() => { for (const [uid, c] of live) saveState(uid, c); }, 60_000).unref();
  setInterval(async () => { // soatiga: obunasi tugaganlar, yopilgan sessiyalar
    for (const r of all('SELECT a.user_id, u.sub_until, u.banned FROM accounts a JOIN users u ON u.id = a.user_id')) {
      if (r.sub_until < now() - 7 * 86400 || r.banned) { await disconnect(r.user_id); continue; }
      await reconcile(r.user_id);
      const c = live.get(r.user_id);
      if (c) await c.base.call({ _: 'updates.getState' }).catch(async (e) => { if (DEAD.test(rpc(e))) { await close(r.user_id); dead(r.user_id); } });
      await sleep(100);
    }
  }, 3600_000).unref();
}
export async function stopAccounts() { await Promise.all([...live.keys()].map(close)); }

// ── Kirish ──
const fail = (l, msg) => { l.step = 'error'; l.error = msg; l.c?.base.destroy().catch(() => {}); };
export function cancelLogin(uid) {
  const l = logins.get(uid);
  if (!l) return;
  logins.delete(uid);
  clearTimeout(l.timer);
  l.abort.abort(new Error('bekor'));
  l.passWait?.reject(new Error('bekor'));
  if (l.step !== 'done') l.c.base.destroy().catch(() => {});
}
function begin(uid) {
  if (!accountsOn()) throw new Error("Bu usul hozircha o'chiq");
  if (!isActive(uid)) throw new Error('Avval obunani faollashtiring');
  if (one('SELECT 1 AS x FROM accounts WHERE user_id = ?', uid)) throw new Error('Akkaunt allaqachon ulangan');
  if (live.size >= cfg.maxAccounts || logins.size >= 30) throw new Error("Hozir joy yo'q, birozdan keyin urinib ko'ring");
  cancelLogin(uid);
  const l = { step: 'wait', c: makeClient(false), abort: new AbortController() };
  l.timer = setTimeout(() => { if (logins.get(uid) === l) cancelLogin(uid); }, LOGIN_TTL);
  logins.set(uid, l);
  return l;
}
const NICE = { PHONE_CODE_INVALID: "Kod noto'g'ri", PHONE_CODE_EXPIRED: "Kod eskirgan, qaytadan boshlang", PASSWORD_HASH_INVALID: "Parol noto'g'ri", PHONE_NUMBER_BANNED: 'Bu raqam Telegram tomonidan bloklangan', PHONE_NUMBER_INVALID: "Raqam noto'g'ri" };
const nice = (e) => NICE[rpc(e)] || (/FLOOD/.test(rpc(e)) ? "Juda ko'p urinish. Telegram vaqtincha cheklagan, keyinroq urinib ko'ring" : "Ulanib bo'lmadi, qayta urinib ko'ring");

async function finish(uid, l, user) {
  if (user.id !== uid) { // begona akkaunt — ulanmaydi
    await l.c.tg.logOut().catch(() => {});
    return fail(l, "Bu boshqa akkaunt. Faqat shu mini app ochilgan o'z akkauntingizni ulash mumkin");
  }
  const s = await l.c.base.exportSession();
  run('INSERT INTO accounts(user_id, session, created) VALUES(?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET session = excluded.session, state = NULL, created = excluded.created', uid, enc(s, uid), now());
  l.step = 'done';
  await l.c.base.destroy().catch(() => {});
  await reconcile(uid);
  send(uid, "🔐 <b>Akkaunt ulandi.</b>\nTelegram → Sozlamalar → Qurilmalar ro'yxatida «Chat Arxiv» nomi bilan ko'rinadi. Istagan payt o'sha yerdan yoki ilovadan uzishingiz mumkin.");
}
export async function loginPhone(uid, phone) {
  const l = begin(uid);
  try {
    const r = await l.c.tg.sendCode({ phone, abortSignal: l.abort.signal });
    if (r.id) return finish(uid, l, r);
    if (['email_required', 'firebase'].includes(r.type)) return fail(l, 'Telegram bu raqamga kod yubormadi. QR kod usulidan foydalaning');
    Object.assign(l, { phone, hash: r.phoneCodeHash, step: 'code', via: r.type, len: r.length || 5 });
  } catch (e) { fail(l, nice(e)); }
}
export async function loginCode(uid, code) {
  const l = logins.get(uid);
  if (l?.step !== 'code') throw new Error('Qaytadan boshlang');
  l.step = 'wait';
  try { await finish(uid, l, await l.c.tg.signIn({ phone: l.phone, phoneCodeHash: l.hash, phoneCode: String(code).replace(/\D/g, '') })); } catch (e) {
    if (rpc(e) === 'SESSION_PASSWORD_NEEDED') { l.step = 'password'; l.hint = await l.c.tg.getPasswordHint().catch(() => null); return; }
    if (rpc(e) === 'PHONE_CODE_INVALID') { l.step = 'code'; throw new Error(nice(e)); }
    fail(l, nice(e));
  }
}
export async function loginPassword(uid, password) {
  const l = logins.get(uid);
  if (l?.step !== 'password') throw new Error('Qaytadan boshlang');
  if (l.passWait) { l.step = 'wait'; l.passWait.resolve(String(password)); return; } // QR usuli o'zi davom etadi
  l.step = 'wait';
  try { await finish(uid, l, await l.c.tg.checkPassword(String(password))); } catch (e) {
    if (rpc(e) === 'PASSWORD_HASH_INVALID') { l.step = 'password'; throw new Error(nice(e)); }
    fail(l, nice(e));
  }
}
export function loginQr(uid) {
  const l = begin(uid);
  l.c.tg.signInQr({
    abortSignal: l.abort.signal,
    onUrlUpdated: async (url) => { const svg = await QR.toString(url, { type: 'svg', margin: 1 }); if (l.step === 'wait' || l.step === 'qr') { l.qr = svg; l.step = 'qr'; } },
    onQrScanned: () => { if (l.step === 'qr') l.step = 'wait'; },
    password: async () => { l.hint ??= await l.c.tg.getPasswordHint().catch(() => null); l.passWait = Promise.withResolvers(); l.step = 'password'; return l.passWait.promise; },
    invalidPasswordCallback: () => { l.error = "Parol noto'g'ri"; },
  }).then((u) => finish(uid, l, u)).catch((e) => { if (logins.get(uid) === l) fail(l, nice(e)); });
}
export function loginStatus(uid) {
  const l = logins.get(uid);
  if (!l) return { step: 'none' };
  const r = { step: l.step, qr: l.step === 'qr' ? l.qr : undefined, via: l.via, len: l.len, hint: l.hint, error: l.error };
  if (l.step === 'password') l.error = undefined;
  if (l.step === 'done' || l.step === 'error') { clearTimeout(l.timer); logins.delete(uid); }
  return r;
}
