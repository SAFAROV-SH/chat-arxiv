// Bot API: chaqiruv + yuborish navbati (sekundiga ~25 ta, 429 bo'lsa kutadi)
import { cfg } from './config.js';
import { run } from './db.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export async function tg(method, body = {}, timeout = 30_000) {
  try {
    const r = await fetch(`${cfg.tgApi}/bot${cfg.token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
    return await r.json();
  } catch (e) { return { ok: false, network: true, description: e.name === 'TimeoutError' ? 'timeout' : 'network' }; } // xatoda token URL'i logga tushmasin
}

const queue = [];
let busy = false;
export function send(chat_id, text, extra = {}) {
  if (queue.length > 20_000) return Promise.resolve(null);
  return new Promise((done) => { queue.push({ body: { chat_id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra }, done, tries: 0 }); pump(); });
}
async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const j = queue.shift(), r = await tg('sendMessage', j.body);
    if (!r.ok && (r.error_code === 429 || r.network) && j.tries++ < 3) { queue.unshift(j); await sleep((r.parameters?.retry_after || 2) * 1000); continue; }
    if (!r.ok) {
      if (r.error_code === 403) run('UPDATE users SET blocked = 1 WHERE id = ?', j.body.chat_id);
      else console.error('sendMessage', r.description);
    }
    j.done(r);
    await sleep(40);
  }
  busy = false;
}
export const fileUrl = (p) => `${cfg.tgApi}/file/bot${cfg.token}/${p}`;
