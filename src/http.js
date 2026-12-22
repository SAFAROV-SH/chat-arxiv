// Mini app fayllari va API. Kirish faqat Telegram imzolagan initData bilan (Authorization: tma …).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { cfg, isAdmin, accountsOn } from './config.js';
import { all, one, run, now, settings, setSetting } from './db.js';
import { verifyInitData } from './crypto.js';
import { tg, fileUrl } from './tg.js';
import * as S from './store.js';
import * as U from './subs.js';
import * as A from './accounts.js';
import { inChannel, channelUrl, channelError, botName, takeContact, dropContact } from './bot.js';

class Err extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const int = (v, lo, hi, name = 'qiymat') => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new Err(400, `${name}: ${lo} – ${hi} oralig'ida bo'lsin`); return n; };

// ── So'rovlar chegarasi (xotirada) ──
const hits = new Map();
function limit(key, max, sec) {
  const t = Date.now(), h = hits.get(key);
  if (!h || h.end < t) { hits.set(key, { n: 1, end: t + sec * 1000 }); return; }
  if (++h.n > max) throw new Err(429, "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring");
}
setInterval(() => { const t = Date.now(); for (const [k, h] of hits) if (h.end < t) hits.delete(k); }, 60_000).unref();

// ── Foydalanuvchi API ──
const active = (u) => { if (!U.isActive(u.id)) throw new Err(402, 'Obuna faol emas'); };
function meView(u) {
  const adm = isAdmin(u.id);
  return {
    id: u.id, name: u.name, admin: adm, sub_until: u.sub_until, active: U.isActive(u.id), trial: U.trialAvailable(u) ? settings.trial_days : 0, notify: !!u.notify,
    biz: U.hasBiz(u.id), account: A.accountState(u.id), accounts_on: accountsOn(), bot: botName, unseen: S.unseenTotal(u.id), support: settings.support,
    keep: { events: settings.event_days, buffer: settings.buffer_days },
  };
}
const R = {
  'GET /me': (u) => meView(u),
  'GET /plans': () => U.plans().map(({ id, title, days, stars, note }) => ({ id, title, days, stars, note })),
  'GET /chats': (u) => { active(u); return S.chatList(u.id); },
  'GET /chat': (u, q) => {
    active(u);
    const id = int(q.id, 1, Number.MAX_SAFE_INTEGER), peer = S.chatPeer(u.id, id);
    if (!peer) throw new Err(404, 'Chat topilmadi');
    if (!q.before) S.markSeen(u.id, id);
    return { peer, ...S.chatMsgs(u.id, id, { before: Number(q.before) || 0, full: q.full === '1' }) };
  },
  'POST /chat/clear': (u, b) => { S.clearChat(u.id, int(b.id, 1, Number.MAX_SAFE_INTEGER)); return {}; },
  'POST /data/clear': (u) => { S.clearAll(u.id); return {}; },
  'POST /notify': (u, b) => { run('UPDATE users SET notify = ? WHERE id = ?', b.on ? 1 : 0, u.id); return {}; },
  'POST /trial': (u) => { U.startTrial(u.id); return meView(U.getUser(u.id)); },
  'POST /code': (u, b) => { limit(`code:${u.id}`, 8, 3600); const days = U.redeem(u.id, b.code); return { days, me: meView(U.getUser(u.id)) }; },
  'POST /buy': async (u, b) => {
    const p = U.plan(int(b.plan, 1, 1e9));
    if (!p?.active) throw new Err(404, 'Tarif topilmadi');
    const r = await tg('createInvoiceLink', { title: p.title.slice(0, 32), description: `Chat Arxiv obunasi: ${p.days} kun`, payload: U.payloadOf(p, u.id), currency: 'XTR', prices: [{ label: p.title.slice(0, 32), amount: p.stars }] });
    if (!r.ok) throw new Err(502, "To'lov havolasi ochilmadi, qayta urinib ko'ring");
    return { link: r.result };
  },
  // Akkaunt ulash
  'POST /login/phone': async (u) => {
    const phone = takeContact(u.id);
    if (!phone) return { step: 'contact' }; // bot kontaktni hali olmagan — ilova qayta so'raydi
    limit(`login:${u.id}`, 5, 3600);
    dropContact(u.id);
    await A.loginPhone(u.id, phone);
    return A.loginStatus(u.id);
  },
  'POST /login/qr': (u) => { limit(`login:${u.id}`, 5, 3600); A.loginQr(u.id); return { step: 'wait' }; },
  'POST /login/code': async (u, b) => { limit(`lcode:${u.id}`, 10, 3600); await A.loginCode(u.id, b.code); return A.loginStatus(u.id); },
  'POST /login/password': async (u, b) => { limit(`lcode:${u.id}`, 10, 3600); await A.loginPassword(u.id, b.password); return A.loginStatus(u.id); },
  'POST /login/cancel': (u) => { A.cancelLogin(u.id); return {}; },
  'GET /login/status': (u) => A.loginStatus(u.id),
  'POST /account/disconnect': async (u) => { await A.disconnect(u.id); return meView(U.getUser(u.id)); },
};

// ── Admin API: foydalanuvchilar va obunalar. Xabarlar mazmuni adminga ATAYIN ko'rsatilmaydi ──
const ADM = {
  'GET /admin/stats': () => {
    const t = now(), n = (sql, ...p) => one(sql, ...p).n;
    return {
      users: n('SELECT COUNT(*) n FROM users'), day: n('SELECT COUNT(*) n FROM users WHERE created > ?', t - 86400), active: n('SELECT COUNT(*) n FROM users WHERE sub_until > ? AND banned = 0', t),
      biz: n('SELECT COUNT(DISTINCT user_id) n FROM biz WHERE enabled = 1'), accounts: n('SELECT COUNT(*) n FROM accounts'), live: A.liveCount(), max: cfg.maxAccounts,
      msgs: n('SELECT COUNT(*) n FROM msgs'), stars: n('SELECT COALESCE(SUM(stars), 0) n FROM payments WHERE refunded IS NULL'), stars30: n('SELECT COALESCE(SUM(stars), 0) n FROM payments WHERE refunded IS NULL AND at > ?', t - 30 * 86400),
      ram: Math.round(process.memoryUsage().rss / 1048576), db: Math.round(fs.statSync(path.join(cfg.dataDir, 'arxiv.db')).size / 1048576 * 10) / 10,
      channel_error: channelError, settings, codes: all('SELECT * FROM codes ORDER BY created DESC LIMIT 50'), plans: U.plans(false),
      payments: all('SELECT p.*, u.name FROM payments p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.at DESC LIMIT 30'),
    };
  },
  'GET /admin/users': (_, q) => {
    const s = String(q.q || '').trim().replace(/^@/, ''), f = 'SELECT id, name, username, created, seen, sub_until, banned, blocked, (SELECT COUNT(*) FROM biz b WHERE b.user_id = users.id AND b.enabled = 1) AS biz, (SELECT COUNT(*) FROM accounts a WHERE a.user_id = users.id) AS account FROM users';
    if (!s) return all(`${f} ORDER BY created DESC LIMIT 50`);
    const like = `%${s.replace(/[%_\\]/g, '\\$&')}%`;
    return all(`${f} WHERE id = ? OR username LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' ORDER BY created DESC LIMIT 50`, Number(s) || 0, like, like);
  },
  'POST /admin/grant': (_, b) => { U.grant(int(b.id, 1, Number.MAX_SAFE_INTEGER), int(b.days, -3650, 3650, 'Kun')); return {}; },
  'POST /admin/ban': (_, b) => { const id = int(b.id, 1, Number.MAX_SAFE_INTEGER); if (isAdmin(id)) throw new Err(400, "Adminni bloklab bo'lmaydi"); run('UPDATE users SET banned = ? WHERE id = ?', b.on ? 1 : 0, id); A.reconcile(id); return {}; },
  'POST /admin/plan': (_, b) => {
    const title = String(b.title || '').trim().slice(0, 32), days = int(b.days, 1, 3650, 'Kun'), stars = int(b.stars, 1, 100_000, 'Stars'), note = String(b.note || '').trim().slice(0, 60) || null;
    if (!title) throw new Err(400, 'Tarif nomini yozing');
    if (b.id) run('UPDATE plans SET title = ?, days = ?, stars = ?, note = ?, active = ? WHERE id = ?', title, days, stars, note, b.active === false ? 0 : 1, int(b.id, 1, 1e9));
    else run('INSERT INTO plans(title, days, stars, note) VALUES(?, ?, ?, ?)', title, days, stars, note);
    return {};
  },
  'POST /admin/plan/delete': (_, b) => { run('DELETE FROM plans WHERE id = ?', int(b.id, 1, 1e9)); return {}; },
  'POST /admin/codes': (_, b) => ({ codes: U.createCodes(int(b.count, 1, 100, 'Soni'), int(b.days, 1, 3650, 'Kun'), int(b.uses || 1, 1, 100_000, 'Ishlatish'), String(b.note || '').slice(0, 60)) }),
  'POST /admin/code/delete': (_, b) => { run('DELETE FROM codes WHERE code = ?', String(b.code)); return {}; },
  'POST /admin/refund': async (_, b) => {
    const p = one('SELECT * FROM payments WHERE charge = ? AND refunded IS NULL', String(b.charge));
    if (!p) throw new Err(404, "To'lov topilmadi");
    const r = await tg('refundStarPayment', { user_id: p.user_id, telegram_payment_charge_id: p.charge });
    if (!r.ok && !/already refunded/i.test(r.description || '')) throw new Err(502, r.description);
    if (run('UPDATE payments SET refunded = ? WHERE charge = ? AND refunded IS NULL', now(), p.charge)) U.grant(p.user_id, -p.days);
    return {};
  },
  'POST /admin/settings': async (_, b) => {
    const channel = String(b.channel || '').trim().replace(/^https?:\/\/t\.me\/(?=\w+$)/, '@');
    if (channel && !/^(@\w{4,32}|-100\d{5,})$/.test(channel)) throw new Err(400, 'Kanal: @username yoki -100… ID');
    const url = String(b.channel_url || '').trim();
    if (url && !/^https:\/\/t\.me\//.test(url)) throw new Err(400, 'Kanal havolasi https://t.me/ bilan boshlansin');
    if (channel.startsWith('-100') && !url) throw new Err(400, 'Yopiq kanal uchun taklif havolasini ham kiriting');
    if (channel) {
      const me = await tg('getMe'), r = await tg('getChatMember', { chat_id: channel, user_id: me.result?.id });
      if (!r.ok || r.result.status !== 'administrator') throw new Err(400, 'Avval botni shu kanalga admin qiling');
    }
    const next = { channel, channel_url: url, support: String(b.support || '').trim().slice(0, 64), trial_days: int(b.trial_days, 0, 365, 'Sinov kuni'), event_days: int(b.event_days, 1, 365, 'Arxiv kuni'), buffer_days: int(b.buffer_days, 1, 60, 'Bufer kuni') };
    for (const [k, v] of Object.entries(next)) setSetting(k, v);
    return {};
  },
};

// ── Media ──
const SAFE = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime)|audio\/[\w.+-]+)$/;
const DEFMIME = { photo: 'image/jpeg', video: 'video/mp4', round: 'video/mp4', gif: 'video/mp4', voice: 'audio/ogg', audio: 'audio/mpeg', sticker: 'image/webp' };
async function sendFile(u, q, res) {
  active(u);
  const f = S.fileOf(u.id, int(q.id, 1, Number.MAX_SAFE_INTEGER));
  if (!f || (!f.file && !f.local)) throw new Err(404, "Fayl yo'q");
  if ((f.meta.size || 0) > cfg.maxMedia) throw new Err(413, 'Fayl juda katta');
  let buf;
  try {
    if (f.local) buf = await S.getMedia(u.id, f.id);
    else if (f.src === 'a') buf = await A.download(u.id, f.file);
    else {
      const r = await tg('getFile', { file_id: f.file });
      if (!r.ok) throw new Error(r.description);
      const x = await fetch(fileUrl(r.result.file_path), { signal: AbortSignal.timeout(60_000) });
      if (!x.ok) throw new Error(`HTTP ${x.status}`);
      buf = Buffer.from(await x.arrayBuffer());
    }
  } catch (e) { console.error('file', e.message); throw new Err(410, "Fayl Telegram serverida qolmagan"); }
  const mime = f.meta.mime || DEFMIME[f.kind];
  res.writeHead(200, { 'content-type': SAFE.test(mime || '') ? mime : 'application/octet-stream', 'content-length': buf.length, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' });
  res.end(buf);
}

// ── Statik fayllar: xotirada, siqilgan ──
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const files = new Map();
const WEB = path.join(cfg.root, 'web'), VER = Date.now().toString(36);
for (const f of fs.readdirSync(WEB)) {
  let b = fs.readFileSync(path.join(WEB, f));
  if (f === 'index.html') b = Buffer.from(b.toString().replaceAll('{v}', VER));
  files.set(`/${f}`, { raw: b, br: zlib.brotliCompressSync(b), type: TYPES[path.extname(f)] || 'application/octet-stream', etag: `"${VER}-${f}"` });
}
const CSP = "default-src 'none'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src blob:; connect-src 'self' blob:; frame-ancestors https://web.telegram.org https://*.telegram.org; base-uri 'none'; form-action 'none'";
function statics(req, res, p) {
  const f = files.get(p === '/' ? '/index.html' : p);
  if (!f) { res.writeHead(404).end(); return; }
  const html = f.type.startsWith('text/html'), br = /\bbr\b/.test(req.headers['accept-encoding'] || '');
  const h = { 'content-type': f.type, etag: f.etag, 'cache-control': html ? 'no-cache' : 'public, max-age=31536000, immutable', vary: 'accept-encoding', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...(html && { 'content-security-policy': CSP }) };
  if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, h).end(); return; }
  if (br) h['content-encoding'] = 'br';
  res.writeHead(200, h).end(req.method === 'HEAD' ? undefined : br ? f.br : f.raw);
}

async function readBody(req) {
  let n = 0; const parts = [];
  for await (const c of req) { if ((n += c.length) > 16_384) throw new Err(413, 'katta'); parts.push(c); }
  try { const b = JSON.parse(Buffer.concat(parts).toString() || '{}'); return b && typeof b === 'object' ? b : {}; } catch { throw new Err(400, 'JSON'); }
}
export const server = http.createServer(async (req, res) => {
  const json = (s, d) => { if (!res.headersSent) res.writeHead(s, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(d)); };
  try {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/api/')) return req.method === 'GET' || req.method === 'HEAD' ? statics(req, res, url.pathname) : res.writeHead(405).end();
    const p = url.pathname.slice(4);
    if (p === '/health') return json(200, { ok: true });
    const tu = verifyInitData((req.headers.authorization || '').replace(/^tma /, ''), cfg.token);
    if (!tu) throw new Err(401, "Botni qaytadan oching");
    limit(`api:${tu.id}`, 120, 20);
    const u = U.getUser(tu.id) || U.touchUser(tu);
    if (u.banned) throw new Err(403, 'Hisob bloklangan');
    if (p === '/me' && now() - (u.seen || 0) > 300) U.touchUser(tu);
    if (!(await inChannel(u.id, url.searchParams.get('fresh') === '1'))) throw new Err(403, "Avval kanalga a'zo bo'ling", { need: 'channel', url: channelUrl() });
    const q = Object.fromEntries(url.searchParams);
    if (req.method === 'GET' && p === '/file') return await sendFile(u, q, res);
    const key = `${req.method} ${p}`, fn = Object.hasOwn(R, key) ? R[key] : isAdmin(u.id) && Object.hasOwn(ADM, key) ? ADM[key] : null;
    if (!fn) throw new Err(404, 'topilmadi');
    return json(200, await fn(u, req.method === 'POST' ? await readBody(req) : q));
  } catch (e) {
    if (!(e instanceof Err) && (e.code || e instanceof TypeError)) { console.error('api', req.url.split('?')[0], e.message); return json(500, { error: 'Xatolik yuz berdi' }); }
    return json(e.status || 400, { error: e.message, ...e.extra });
  }
});
