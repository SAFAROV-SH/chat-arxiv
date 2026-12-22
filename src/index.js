import { cfg, checkConfig } from './config.js';

checkConfig();
const { db } = await import('./db.js');
const { sweep } = await import('./store.js');
const { onSubChange } = await import('./subs.js');
const bot = await import('./bot.js');
const acc = await import('./accounts.js');
const { server } = await import('./http.js');

onSubChange((uid) => acc.reconcile(uid));
bot.onBizChange((uid) => acc.reconcile(uid));
server.listen(cfg.port, cfg.host, () => console.log(`http ${cfg.host}:${cfg.port}`));
await bot.startBot();
acc.startAccounts().catch((e) => console.error('accounts', e.message));
const hourly = async () => { try { bot.remind(); await sweep(); } catch (e) { console.error('sweep', e.message); } };
setTimeout(hourly, 30_000).unref();
setInterval(hourly, 3600_000).unref();

let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  bot.stopBot();
  server.close();
  await Promise.race([acc.stopAccounts(), new Promise((r) => setTimeout(r, 5000))]);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('unhandledRejection', (e) => console.error('unhandled', e?.message || e));
