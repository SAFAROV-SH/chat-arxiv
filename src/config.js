import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* .env bo'lmasa — muhit o'zgaruvchilari */ }
const e = process.env;
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d);

export const cfg = {
  root: ROOT,
  token: e.BOT_TOKEN || '',
  admins: String(e.ADMIN_IDS || '').split(',').map((s) => Number(s.trim())).filter(Boolean),
  webapp: (e.WEBAPP_URL || '').replace(/\/*$/, '/'),
  encKey: e.ENC_KEY || '',
  apiId: num(e.API_ID, 0),
  apiHash: e.API_HASH || '',
  port: num(e.PORT, 3900),
  host: e.HOST || '127.0.0.1',
  dataDir: path.resolve(ROOT, e.DATA_DIR || './data'),
  maxAccounts: num(e.MAX_ACCOUNTS, 150),
  maxMedia: num(e.MAX_MEDIA_MB, 20) * 1024 * 1024,
  tz: e.TIMEZONE || 'Asia/Tashkent',
  tgApi: (e.TG_API || 'https://api.telegram.org').replace(/\/$/, ''), // testda soxta server
  testDc: e.TG_TEST_DC === '1', // faqat ishlab chiqish: Telegram test serveri
};
export const isAdmin = (id) => cfg.admins.includes(Number(id));
export const accountsOn = () => !!(cfg.apiId && cfg.apiHash);

export function checkConfig() {
  const bad = [];
  if (!cfg.token) bad.push('BOT_TOKEN');
  if (!cfg.admins.length) bad.push('ADMIN_IDS');
  if (!/^https:\/\//.test(cfg.webapp)) bad.push('WEBAPP_URL (https://...)');
  if (!/^[0-9a-f]{64}$/i.test(cfg.encKey)) bad.push('ENC_KEY (64 ta hex belgi: npm run keygen)');
  if (bad.length) throw new Error(`.env to'ldirilmagan: ${bad.join(', ')}`);
}
