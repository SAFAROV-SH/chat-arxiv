// Foydalanuvchi va obuna
import { one, all, run, tx, now, settings } from './db.js';
import { randomCode } from './crypto.js';

const DAY = 86400;
export const getUser = (id) => one('SELECT * FROM users WHERE id = ?', id);
export function touchUser(u) {
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 128) || 'Nomsiz';
  run(`INSERT INTO users(id, name, username, created, seen) VALUES(?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, username = excluded.username, seen = excluded.seen, blocked = 0`, u.id, name, u.username || null, now(), now());
  return getUser(u.id);
}
export function isActive(id) { const u = getUser(id); return !!u && !u.banned && u.sub_until > now(); }
export const hasBiz = (id) => !!one('SELECT 1 AS x FROM biz WHERE user_id = ? AND enabled = 1 LIMIT 1', id);

let changed = () => {};
export const onSubChange = (fn) => { changed = fn; };
const extend = (id, days) => run('UPDATE users SET sub_until = MAX(sub_until, ?) + ?, warned = 0 WHERE id = ?', now(), Math.round(days * DAY), id);
export function grant(id, days) {
  if (!getUser(id)) throw new Error('Foydalanuvchi topilmadi (avval botga /start bossin)');
  if (days < 0) run('UPDATE users SET sub_until = MAX(0, sub_until + ?) WHERE id = ?', Math.round(days * DAY), id); else extend(id, days);
  changed(id);
}
export const trialAvailable = (u) => settings.trial_days > 0 && !u.trial && !one('SELECT 1 AS x FROM payments WHERE user_id = ? LIMIT 1', u.id);
export function startTrial(id) {
  const u = getUser(id);
  if (!u || !trialAvailable(u)) throw new Error('Sinov muddati allaqachon ishlatilgan');
  tx(() => { run('UPDATE users SET trial = 1 WHERE id = ?', id); extend(id, settings.trial_days); });
  changed(id);
}
export function redeem(id, raw) {
  const code = String(raw || '').trim().toUpperCase();
  const days = tx(() => {
    const c = one('SELECT * FROM codes WHERE code = ?', code);
    if (!c || c.used >= c.uses) throw new Error("Kod noto'g'ri yoki ishlatilgan");
    if (one('SELECT 1 AS x FROM code_uses WHERE code = ? AND user_id = ?', code, id)) throw new Error('Bu kodni avval ishlatgansiz');
    run('INSERT INTO code_uses(code, user_id, at) VALUES(?, ?, ?)', code, id, now());
    run('UPDATE codes SET used = used + 1 WHERE code = ?', code);
    extend(id, c.days);
    return c.days;
  });
  changed(id);
  return days;
}
export const createCodes = (n, days, uses, note) => tx(() => Array.from({ length: n }, () => {
  const code = randomCode();
  run('INSERT INTO codes(code, days, uses, note, created) VALUES(?, ?, ?, ?, ?)', code, days, uses, note || null, now());
  return code;
}));

// ── To'lov (Telegram Stars) ──
export const plans = (activeOnly = true) => all(`SELECT * FROM plans ${activeOnly ? 'WHERE active = 1' : ''} ORDER BY days, id`);
export const plan = (id) => one('SELECT * FROM plans WHERE id = ?', id);
export const payloadOf = (p, uid) => `sub:${p.id}:${uid}:${p.days}`;
export function checkOrder(payload, uid, currency, amount) {
  const [k, pid, u] = String(payload).split(':'), p = plan(Number(pid) || 0);
  if (k !== 'sub' || Number(u) !== uid) return "Bu hisob boshqa foydalanuvchi uchun ochilgan";
  if (!p?.active || currency !== 'XTR' || amount !== p.stars) return "Tarif o'zgargan. Mini app'ni yangilab, qayta urinib ko'ring";
  return null;
}
// Takror kelgan to'lov xabari muddatni ikki marta uzaytirmaydi (charge — birlamchi kalit)
export function paid(uid, sp) {
  const [, pid, , days] = String(sp.invoice_payload).split(':');
  const ok = tx(() => {
    if (!run('INSERT OR IGNORE INTO payments(charge, user_id, plan_id, days, stars, at) VALUES(?, ?, ?, ?, ?, ?)', sp.telegram_payment_charge_id, uid, Number(pid), Number(days), sp.total_amount, now())) return false;
    extend(uid, Number(days));
    return true;
  });
  if (ok) changed(uid);
  return ok ? Number(days) : 0;
}
