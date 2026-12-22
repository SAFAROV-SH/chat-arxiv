import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { calls, members, queue, sent, wait, initData, dataDir, ADMIN } from './helper.js';

const bot = await import('../src/bot.js');
const { server } = await import('../src/http.js');
const { run, one, setSetting, now, db } = await import('../src/db.js');
const S = await import('../src/store.js');
const U = await import('../src/subs.js');
const { enc, dec } = await import('../src/crypto.js');
await new Promise((r) => server.listen(0, '127.0.0.1', r));
await bot.startBot();
after(() => { bot.stopBot(); server.close(); server.closeAllConnections(); setTimeout(() => { db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); process.exit(); }, 150); });

const base = `http://127.0.0.1:${server.address().port}`;
const api = async (uid, p, body, auth) => { const r = await fetch(`${base}/api${p}`, { method: body ? 'POST' : 'GET', headers: { authorization: `tma ${auth ?? initData(uid)}` }, body: body && JSON.stringify(body) }); return { s: r.status, d: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text(), h: r.headers }; };
let upd = 1; const push = (u) => queue.push({ update_id: upd++, ...u });
const usr = (id) => ({ id, first_name: `U${id}`, is_bot: false });
const priv = (id, x) => ({ message: { message_id: upd, date: now(), chat: { id, type: 'private' }, from: usr(id), ...x } });
const bm = (owner, id, x, from = 77, chat = 77) => ({ business_connection_id: `c${owner}`, message_id: id, date: now(), chat: { id: chat, type: 'private', first_name: 'Ali', username: 'ali_u' }, from: { ...usr(from), is_bot: false }, ...x });
const connect = (id, on = true) => push({ business_connection: { id: `c${id}`, user: usr(id), is_enabled: on } });

test('initData: soxta, eskirgan va boshqa bot imzosi rad etiladi', async () => {
  for (const a of ['', 'x=1', initData(5, { token: '2:boshqa' }), initData(5, { at: now() - 90000 }), initData(5).replace('U5', 'U6')]) assert.equal((await api(0, '/me', null, a)).s, 401);
  assert.equal((await api(5, '/me')).s, 200);
});
test('shifrlash: egasi almashsa ochilmaydi', () => { const b = enc('sir', 1); assert.equal(dec(b, 1), 'sir'); assert.throws(() => dec(b, 2)); assert.ok(!b.includes('sir')); });

test("/start: avval kanal, a'zo bo'lgach kirish", async () => {
  setSetting('channel', '@kanal');
  push(priv(10, { text: '/start' }));
  await wait(() => sent(10).some((t) => /kanalimizga/.test(t)));
  const r = await api(10, '/me'); assert.equal(r.s, 403); assert.equal(r.d.need, 'channel'); assert.equal(r.d.url, 'https://t.me/kanal');
  push({ callback_query: { id: 'q1', from: usr(10), data: 'sub' } });
  await wait(() => calls.some(([m, b]) => m === 'answerCallbackQuery' && b.show_alert));
  members.add(10);
  push({ callback_query: { id: 'q2', from: usr(10), data: 'sub' } });
  await wait(() => sent(10).some((t) => /Chat Arxiv/.test(t)));
  assert.equal((await api(10, '/me')).s, 200);
  setSetting('channel', '');
});

test("Business: yozildi → tahrir → o'chirildi, ro'yxat va chat ko'rinishi", async () => {
  connect(20); await wait(() => sent(20).some((t) => /Ulandi/.test(t)));
  assert.ok(U.isActive(20), 'ulanganda sinov boshlanadi');
  push({ business_message: bm(20, 1, { text: 'Hammaga salom' }) });
  push({ edited_business_message: bm(20, 1, { text: '<b>salom</b>', edit_date: now() }) });
  push({ edited_business_message: bm(20, 1, { text: '<b>salom</b>', edit_date: now() }) }); // takror — hisobga olinmaydi
  push({ business_message: bm(20, 2, { text: 'oddiy' }) });
  push({ business_message: bm(20, 3, { text: 'mening javobim' }, 20) });
  push({ business_message: bm(20, 4, { photo: [{ file_id: 's', file_unique_id: 'u' }, { file_id: 'F', file_unique_id: 'u', file_size: 8 }], caption: 'rasm' }) });
  push({ deleted_business_messages: { business_connection_id: 'c20', chat: { id: 77, type: 'private' }, message_ids: [1, 4, 999] } });
  await wait(() => one('SELECT deleted FROM msgs WHERE owner = 20 AND id = 4')?.deleted);
  const l = (await api(20, '/chats')).d; assert.equal(l.length, 1); assert.equal(l[0].name, 'Ali'); assert.equal(l[0].unseen, 3); assert.equal(l[0].ev, 'del');
  const c = (await api(20, '/chat?id=77')).d; assert.deepEqual(c.items.map((m) => m.id), [1, 4]);
  assert.equal(c.items[0].text, '<b>salom</b>'); assert.equal(c.items[0].edits.length, 1); assert.equal(c.items[0].edits[0][1], 'Hammaga salom');
  assert.deepEqual((await api(20, '/chat?id=77&full=1')).d.items.map((m) => [m.id, m.out]), [[1, false], [2, false], [3, true], [4, false]]);
  assert.equal((await api(20, '/chats')).d[0].unseen, 0);
  const f = await api(20, '/file?id=4'); assert.equal(f.d, 'JPEGDATA'); assert.equal(f.h.get('content-type'), 'image/jpeg');
  const n = await wait(() => sent(20).find((t) => /tahrirlandi/.test(t))); assert.match(n, /Hammaga salom/); assert.match(n, /&lt;b&gt;salom/); assert.match(n, /o'chirildi/);
  const raw = fs.readFileSync(path.join(dataDir, 'arxiv.db')).toString('latin1') + fs.readFileSync(path.join(dataDir, 'arxiv.db-wal')).toString('latin1');
  assert.ok(!raw.includes('Hammaga salom'), 'matn diskda ochiq turmasligi kerak');
});

test("boshqaning arxivi ko'rinmaydi", async () => {
  U.touchUser(usr(21)); U.grant(21, 5);
  assert.deepEqual((await api(21, '/chats')).d, []); assert.equal((await api(21, '/chat?id=77')).s, 404); assert.equal((await api(21, '/file?id=4')).s, 404);
});
test('bot, Telegram xizmat chati (kirish kodlari), guruh saqlanmaydi', async () => {
  push({ business_message: { ...bm(20, 50, { text: 'Login code: 12345' }, 777000, 777000) } });
  push({ business_message: { ...bm(20, 51, { text: 'bot' }), from: { id: 78, is_bot: true, first_name: 'B' }, chat: { id: 78, type: 'private', first_name: 'B' } } });
  push({ business_message: { ...bm(20, 52, { text: 'guruh' }), chat: { id: -5, type: 'group' } } });
  push({ business_message: bm(20, 53, { text: 'oxirgi' }) });
  await wait(() => one('SELECT 1 x FROM msgs WHERE id = 53'));
  assert.equal(one('SELECT COUNT(*) n FROM msgs WHERE id IN (50, 51, 52)').n, 0);
});
test("kuzatuvdan oldingi xabar tahriri: 'noma'lum'", async () => {
  push({ edited_business_message: { ...bm(20, 60, { text: 'yangi matn', edit_date: now() }), date: now() - 90 * 86400 } });
  await wait(() => one('SELECT 1 x FROM msgs WHERE id = 60'));
  await S.sweep();
  assert.equal((await api(20, '/chat?id=77')).d.items.find((m) => m.id === 60).edits[0][1], null, 'eski sana sabab darhol tozalanib ketmasin');
});
test("obuna tugasa: saqlanmaydi va ko'rsatilmaydi", async () => {
  run('UPDATE users SET sub_until = ? WHERE id = 20', now() - 1);
  push({ business_message: bm(20, 70, { text: 'x' }) }); push(priv(22, { text: 'salom' })); await wait(() => sent(22).length);
  assert.equal(one('SELECT 1 x FROM msgs WHERE id = 70'), null); assert.equal((await api(20, '/chats')).s, 402); assert.equal((await api(20, '/file?id=4')).s, 402);
  await assert.rejects(async () => U.startTrial(20), /ishlatilgan/);
});
test("to'lov: narx/egasi tekshiriladi, takror xabar ikki marta uzaytirmaydi, qaytarish", async () => {
  assert.equal((await api(20, '/admin/plan', { title: 'x', days: 1, stars: 1 })).s, 404, 'oddiy odam admin emas');
  assert.equal((await api(ADMIN, '/admin/plan', { title: '1 oy', days: 30, stars: 100 })).s, 200);
  const p = (await api(20, '/plans')).d[0]; assert.equal((await api(20, '/buy', { plan: p.id })).d.link, 'https://t.me/$x');
  const payload = calls.findLast(([m]) => m === 'createInvoiceLink')[1].payload;
  assert.equal(U.checkOrder(payload, 20, 'XTR', 100), null); assert.ok(U.checkOrder(payload, 21, 'XTR', 100)); assert.ok(U.checkOrder(payload, 20, 'XTR', 1));
  const sp = { successful_payment: { currency: 'XTR', total_amount: 100, invoice_payload: payload, telegram_payment_charge_id: 'ch1' } };
  push(priv(20, sp)); push(priv(20, sp));
  await wait(() => U.isActive(20)); push(priv(23, { text: 'x' })); await wait(() => sent(23).length);
  const left = () => (U.getUser(20).sub_until - now()) / 86400; assert.ok(left() > 29 && left() <= 30.01, String(left()));
  assert.equal((await api(ADMIN, '/admin/refund', { charge: 'ch1' })).s, 200); assert.ok(left() < 0.01); assert.equal((await api(ADMIN, '/admin/refund', { charge: 'ch1' })).s, 404);
});
test('faollashtirish kodi: bir kishi bir marta, soni cheklangan', async () => {
  const [code] = (await api(ADMIN, '/admin/codes', { count: 1, days: 10, uses: 1 })).d.codes;
  assert.equal((await api(20, '/code', { code: code.toLowerCase() })).d.days, 10); assert.equal((await api(20, '/code', { code })).s, 400); assert.equal((await api(21, '/code', { code })).s, 400);
});
test("admin javoblarida xabar matni yo'q; blok ishlaydi", async () => {
  const all = JSON.stringify([(await api(ADMIN, '/admin/stats')).d, (await api(ADMIN, '/admin/users')).d]); assert.ok(!/salom|oddiy/.test(all));
  await api(ADMIN, '/admin/ban', { id: 21, on: true }); assert.equal((await api(21, '/me')).s, 403); assert.equal((await api(ADMIN, '/admin/ban', { id: ADMIN, on: true })).s, 400);
});
test("o'chirish va muddat tozalash", async () => {
  run('UPDATE msgs SET date = ?, edited = NULL WHERE id = 2', now() - 8 * 86400); await S.sweep(); assert.equal(one('SELECT 1 x FROM msgs WHERE id = 2'), null);
  assert.ok(one('SELECT 1 x FROM msgs WHERE id = 1')); await api(20, '/data/clear', {}); assert.equal(one('SELECT COUNT(*) n FROM msgs WHERE owner = 20').n, 0);
});
test('statik: siqilgan, CSP bor, fayl tizimiga chiqib ketmaydi', async () => {
  const r = await fetch(`${base}/`); assert.match(r.headers.get('content-security-policy'), /frame-ancestors/); assert.doesNotMatch(await r.text(), /\{v\}/);
  for (const p of ['/../.env', '/%2e%2e/.env', '/.env', '/src/index.js']) assert.equal((await fetch(base + p)).status, 404);
});
