// AES-256-GCM: xabar matni, fayl havolalari, media va akkaunt sessiyalari diskda shifrlangan holda turadi.
// Yozuv egasi (aad) ham imzolanadi — bir foydalanuvchining yozuvini boshqasiga ko'chirib ochib bo'lmaydi.
import crypto from 'node:crypto';
import { cfg } from './config.js';

let key;
const k = () => (key ??= Buffer.from(cfg.encKey, 'hex'));

export function enc(data, aad) {
  if (data == null) return null;
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k(), iv);
  c.setAAD(Buffer.from(String(aad)));
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function decBuf(blob, aad) {
  if (blob == null) return null;
  const b = Buffer.from(blob), d = crypto.createDecipheriv('aes-256-gcm', k(), b.subarray(0, 12));
  d.setAAD(Buffer.from(String(aad)));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}
export const dec = (blob, aad) => decBuf(blob, aad)?.toString('utf8') ?? null;

// Mini app initData imzosi (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app)
export function verifyInitData(raw, token, maxAge = 86400) {
  if (!raw || raw.length > 8192) return null;
  const p = new URLSearchParams(raw), hash = p.get('hash') || '';
  p.delete('hash');
  const str = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([a, b]) => `${a}=${b}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const want = crypto.createHmac('sha256', secret).update(str).digest();
  const got = Buffer.from(hash, 'hex');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  if (Date.now() / 1000 - Number(p.get('auth_date')) > maxAge) return null;
  try { const u = JSON.parse(p.get('user')); return u?.id && !u.is_bot ? u : null; } catch { return null; }
}
export const randomCode = () => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = Array.from(crypto.randomBytes(12), (b) => A[b % 32]).join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
};
