// Akkaunt rejimi: haqiqiy mtcute mijoziga Telegram formatidagi (TL) yangiliklar beriladi, tarmoq esa soxta
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dataDir, sent, wait } from './helper.js';
process.env.API_ID = '1'; process.env.API_HASH = 'x';
const { BaseTelegramClient } = await import('@mtcute/node');
const A = await import('../src/accounts.js'), S = await import('../src/store.js'), U = await import('../src/subs.js');
const { one, run, now, db } = await import('../src/db.js'), { enc } = await import('../src/crypto.js');

const ME = 500, ALI = 501, BOT = 502, calls = [], replies = {};
let base; const P = BaseTelegramClient.prototype;
P.importSession = async function () { base = this; }; P.connect = async function () { await this.storage.self?.store?.({ userId: ME, isBot: false, isPremium: false, usernames: [] }).catch(() => {}); }; P.destroy = async function () { this.updates.stopLoop(); };
const state = (pts) => ({ _: 'updates.state', pts, qts: 0, date: now(), seq: 1, unreadCount: 0 });
P.call = async function (r) {
  calls.push(r._);
  if (replies[r._]) return replies[r._](r);
  if (r._ === 'updates.getState') return state(10);
  if (r._ === 'updates.getDifference') return { _: 'updates.differenceEmpty', date: now(), seq: 1 };
  if (r._ === 'auth.logOut') return { _: 'auth.loggedOut' };
  throw new Error(`kutilmagan chaqiruv ${r._}`);
};
const tlUser = (id, x = {}) => ({ _: 'user', id, accessHash: { low: 1, high: 1, unsigned: false }, firstName: id === ALI ? 'Ali' : 'Bot', usernames: [], ...x });
const users = [tlUser(ME, { self: true }), tlUser(ALI, { username: 'ali_u' }), tlUser(BOT, { bot: true })];
const msg = (id, from, text, x = {}) => ({ _: 'message', id, out: from === ME, fromId: { _: 'peerUser', userId: from }, peerId: { _: 'peerUser', userId: from === ME ? ALI : from }, date: now(), message: text, ...x });
let pts = 10;
const push = (update, extra = {}) => base.updates.handleUpdate({ _: 'updates', updates: [{ pts: ++pts, ptsCount: 1, ...update }], users, chats: [], date: now(), seq: 0, ...extra });
const M = (id) => one('SELECT * FROM msgs WHERE owner = ? AND id = ?', ME, id);
after(() => { db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); setTimeout(() => process.exit(), 50); });

test("ulanadi, yangi / tahrir / o'chirish arxivga tushadi", async () => {
  U.touchUser({ id: ME, first_name: 'Men' }); U.grant(ME, 5);
  run('INSERT INTO accounts(user_id, session, created) VALUES(?, ?, ?)', ME, enc('sess', ME), now());
  await A.reconcile(ME); assert.ok(A.accountState(ME).live);
  push({ _: 'updateNewMessage', message: msg(1, ALI, 'birinchi') }); await wait(() => M(1));
  push({ _: 'updateNewMessage', message: msg(2, ME, 'mening javobim') }); await wait(() => M(2));
  push({ _: 'updateEditMessage', message: msg(1, ALI, 'ikkinchi', { editDate: now() }) }); await wait(() => M(1).edited);
  push({ _: 'updateDeleteMessages', messages: [1] }); await wait(() => M(1).deleted);
  const items = S.chatMsgs(ME, ALI, {}).items ?? S.chatMsgs(ME, ALI, {}); assert.equal(items.length, 1); assert.equal(items[0].text, 'ikkinchi'); assert.equal(items[0].edits[0][1], 'birinchi');
  assert.equal(M(2).out, 1); assert.equal(S.chatList(ME)[0].name, 'Ali');
});
test("qisqa formatdagi xabar (updateShortMessage) ham o'qiladi", async () => {
  base.updates.handleUpdate({ _: 'updateShortMessage', id: 3, userId: ALI, message: 'qisqa', pts: ++pts, ptsCount: 1, date: now() }); await wait(() => M(3));
});
test("reaksiya (yashirin tahrir) o'zgartirish deb yozilmaydi; bot, kanal, xizmat chati tashlanadi", async () => {
  push({ _: 'updateEditMessage', message: msg(2, ME, 'mening javobim', { editDate: now(), editHide: true }) });
  push({ _: 'updateNewMessage', message: msg(4, BOT, 'bot xabari') });
  base.updates.handleUpdate({ _: 'updates', updates: [{ _: 'updateNewChannelMessage', pts: 5, ptsCount: 1, message: { ...msg(5, ALI, 'kanal'), peerId: { _: 'peerChannel', channelId: 9 } } }], users, chats: [], date: now(), seq: 0 });
  users.push(tlUser(777000, { firstName: 'Telegram' })); push({ _: 'updateNewMessage', message: msg(6, 777000, 'Login code: 12345') });
  push({ _: 'updateNewMessage', message: msg(7, ALI, 'oxirgi') }); await wait(() => M(7));
  for (const i of [4, 5, 6]) assert.equal(M(i), null); assert.equal(M(2).edited, null); assert.ok(!calls.includes('updates.getChannelDifference'));
});
test('bir marta ko\'riladigan rasm saqlanmaydi', async () => {
  const photo = { _: 'photo', id: { low: 1, high: 1, unsigned: false }, accessHash: { low: 1, high: 1, unsigned: false }, fileReference: new Uint8Array(4), date: now(), dcId: 2, sizes: [{ _: 'photoSize', type: 'x', w: 10, h: 10, size: 100 }] };
  push({ _: 'updateNewMessage', message: msg(8, ALI, '', { media: { _: 'messageMediaPhoto', photo, ttlSeconds: 10 } }) }); push({ _: 'updateNewMessage', message: msg(9, ALI, 'rasm', { media: { _: 'messageMediaPhoto', photo } }) });
  await wait(() => M(9)); assert.equal(M(8).file, null); assert.ok(M(9).file); assert.equal(M(9).kind, 'photo');
});
test("qayta ishga tushganda o'tkazib yuborilganlar tiklanadi", async () => {
  await A.stopAccounts(); const st = JSON.parse(one('SELECT state FROM accounts WHERE user_id = ?', ME).state); assert.equal(st[0], pts);
  let asked; replies['updates.getDifference'] = (r) => { if (asked) return { _: 'updates.differenceEmpty', date: now(), seq: 1 }; asked = r.pts; pts += 2; return { _: 'updates.difference', newMessages: [msg(20, ALI, "o'chiq paytda")], newEncryptedMessages: [], otherUpdates: [{ _: 'updateDeleteMessages', messages: [7], pts, ptsCount: 1 }], chats: [], users, state: state(pts) }; };
  await A.reconcile(ME); await wait(() => M(20) && M(7).deleted); assert.equal(asked, st[0], 'saqlangan joydan davom etadi');
});
test("obuna tugasa to'xtaydi, uzilganda sessiya o'chadi va Telegram'dan chiqiladi", async () => {
  run('UPDATE users SET sub_until = ? WHERE id = ?', now() - 1, ME); await A.reconcile(ME); assert.equal(A.accountState(ME).live, false);
  await A.disconnect(ME); assert.ok(calls.includes('auth.logOut')); assert.equal(one('SELECT 1 x FROM accounts WHERE user_id = ?', ME), null);
});
test("faqat o'qish: Telegram'ga yozadigan chaqiruv yo'q", () => {
  assert.deepEqual([...new Set(calls)].sort(), ['auth.logOut', 'updates.getDifference', 'updates.getState']);
});
test("begona akkaunt bilan kirish rad etiladi, sessiya yopiladi", async () => {
  U.grant(ME, 5); const { TelegramClient } = await import('@mtcute/node'); let out = 0;
  TelegramClient.prototype.sendCode = async () => ({ phoneCodeHash: 'h', type: 'app', length: 5 }); TelegramClient.prototype.signIn = async () => ({ id: ALI }); TelegramClient.prototype.logOut = async () => { out++; };
  await A.loginPhone(ME, '998'); assert.equal(A.loginStatus(ME).step, 'code'); await A.loginCode(ME, '11111'); const s = A.loginStatus(ME);
  assert.equal(s.step, 'error'); assert.match(s.error, /boshqa akkaunt/); assert.equal(out, 1); assert.equal(one('SELECT 1 x FROM accounts WHERE user_id = ?', ME), null);
});
test("o'z akkaunti: kod xato bo'lsa qayta so'raladi, 2 bosqichli parol ishlaydi", async () => {
  const { TelegramClient } = await import('@mtcute/node'); P.exportSession = async () => 'S'; let n = 0; const err = (text) => Object.assign(new Error(text), { text });
  TelegramClient.prototype.signIn = async () => { throw err(n++ ? 'SESSION_PASSWORD_NEEDED' : 'PHONE_CODE_INVALID'); }; TelegramClient.prototype.getPasswordHint = async () => 'it'; TelegramClient.prototype.checkPassword = async (p) => { if (p !== 'ok') throw err('PASSWORD_HASH_INVALID'); return { id: ME }; };
  await A.loginPhone(ME, '998'); await assert.rejects(A.loginCode(ME, '1'), /Kod/); await A.loginCode(ME, '2'); assert.equal(A.loginStatus(ME).step, 'password');
  await assert.rejects(A.loginPassword(ME, 'yo'), /Parol/); await A.loginPassword(ME, 'ok'); assert.equal(A.loginStatus(ME).step, 'done'); await wait(() => sent(ME).some((t) => /Akkaunt ulandi/.test(t)));
  for (const t of ['accounts', 'users']) assert.ok(!JSON.stringify(one(`SELECT * FROM ${t} LIMIT 1`)).includes('"ok"')); await A.disconnect(ME);
});
