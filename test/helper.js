// Soxta Bot API serveri va imzolangan initData
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const TOKEN = '1:test', ADMIN = 900, dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arxiv-'));
export const calls = [], members = new Set(), queue = [];
export let filesServed = 0;
const fake = http.createServer(async (req, res) => {
  let b = ''; for await (const c of req) b += c;
  if (req.url.startsWith('/file/')) { filesServed++; return res.end('JPEGDATA'); }
  const method = req.url.split('/').pop(), body = JSON.parse(b || '{}'); calls.push([method, body]);
  const R = {
    getMe: () => ({ id: 1, is_bot: true, username: 'arxivtestbot', can_connect_to_business: true }),
    getChatMember: () => ({ status: body.user_id === 1 ? 'administrator' : members.has(body.user_id) ? 'member' : 'left' }),
    createInvoiceLink: () => 'https://t.me/$x', getFile: () => ({ file_path: 'photos/1.jpg' }),
    getUpdates: () => queue.splice(0),
  };
  if (method === 'getUpdates' && !queue.length) await new Promise((r) => setTimeout(r, 30));
  res.end(JSON.stringify({ ok: true, result: R[method] ? R[method]() : true }));
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
fake.unref();
Object.assign(process.env, { BOT_TOKEN: TOKEN, ADMIN_IDS: String(ADMIN), WEBAPP_URL: 'https://x.test/', ENC_KEY: 'ab'.repeat(32), DATA_DIR: dataDir, TG_API: `http://127.0.0.1:${fake.address().port}`, API_ID: '', API_HASH: '' });

export function initData(id, { token = TOKEN, at = Math.floor(Date.now() / 1000) } = {}) {
  const p = { auth_date: String(at), query_id: 'q', user: JSON.stringify({ id, first_name: `U${id}` }) };
  const s = Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  return new URLSearchParams({ ...p, hash: crypto.createHmac('sha256', key).update(s).digest('hex') }).toString();
}
export const sent = (uid) => calls.filter(([m, b]) => m === 'sendMessage' && b.chat_id === uid).map(([, b]) => b.text);
export const wait = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { const r = await fn(); if (r) return r; if (Date.now() > end) throw new Error(`kutish tugadi: ${fn}`); await new Promise((x) => setTimeout(x, 20)); } };
