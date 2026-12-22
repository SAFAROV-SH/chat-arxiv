// Bot: /start, majburiy kanal, Business ulanishi, to'lov, bildirishnomalar
import { cfg, isAdmin, accountsOn } from './config.js';
import { one, all, run, now, settings } from './db.js';
import { tg, send, esc } from './tg.js';
import { saveNew, saveEdit, saveDeleted, setEventHandler, skipChat } from './store.js';
import { touchUser, getUser, isActive, checkOrder, paid, trialAvailable, startTrial } from './subs.js';

export let botName = '';
export const KINDS = { photo: '🖼 Rasm', video: '🎬 Video', voice: '🎤 Ovozli xabar', round: '⭕ Video xabar', gif: '🎞 GIF', sticker: '🩷 Stiker', audio: '🎵 Audio', document: '📎 Fayl', contact: '👤 Kontakt', location: '📍 Joylashuv', other: '💬 Xabar' };
const appBtn = (text, q = '') => ({ text, web_app: { url: cfg.webapp + q } });
const fmtDate = (t) => new Intl.DateTimeFormat('ru-RU', { timeZone: cfg.tz, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(t * 1000);

// ── Majburiy kanal ──
const member = new Map(); // uid → tekshirilgan vaqt (faqat a'zolar keshlanadi)
export let channelError = '';
export async function inChannel(uid, fresh = false) {
  if (!settings.channel || isAdmin(uid)) return true;
  if (!fresh && now() - (member.get(uid) || 0) < 600) return true;
  const r = await tg('getChatMember', { chat_id: settings.channel, user_id: uid });
  if (!r.ok) {
    // Bot kanalda admin bo'lmasa hamma qulflanib qolmasin: o'tkaziladi, xato admin panelda ko'rinadi
    if (/user not found|PARTICIPANT_ID_INVALID/i.test(r.description || '')) return false;
    channelError = r.description || 'xato';
    return true;
  }
  channelError = '';
  const ok = ['creator', 'administrator', 'member'].includes(r.result.status) || (r.result.status === 'restricted' && r.result.is_member);
  if (ok) { if (member.size > 50_000) member.clear(); member.set(uid, now()); } else member.delete(uid);
  return ok;
}
export const channelUrl = () => settings.channel_url || (settings.channel.startsWith('@') ? `https://t.me/${settings.channel.slice(1)}` : '');

const askChannel = (uid) => send(uid, "👋 <b>Assalomu alaykum!</b>\n\nBotdan foydalanish uchun avval kanalimizga a'zo bo'ling, keyin «✅ Tekshirish» tugmasini bosing.",
  { reply_markup: { inline_keyboard: [...(channelUrl() ? [[{ text: "📢 Kanalga a'zo bo'lish", url: channelUrl() }]] : []), [{ text: '✅ Tekshirish', callback_data: 'sub' }]] } });

const welcome = (uid) => send(uid, `🗂 <b>Chat Arxiv</b>\n\nShaxsiy chatlaringizda <b>o'chirilgan</b> va <b>tahrirlangan</b> xabarlarni saqlab, sizga ko'rsataman.\n\n`
  + `<b>Ulash usullari:</b>\n⭐️ <b>Telegram Premium bor</b> — Sozlamalar → Telegram Business → Chat-botlar → <code>@${botName}</code>\n`
  + (accountsOn() ? "🔐 <b>Premium yo'q</b> — ilovada «Akkaunt orqali ulash»\n" : '')
  + `\nFaqat odamlar bilan shaxsiy chatlar kuzatiladi. Guruh, kanal, bot va maxfiy chatlar saqlanmaydi. Istagan payt uzib, hammasini o'chirib tashlashingiz mumkin.`,
{ reply_markup: { inline_keyboard: [[appBtn('🗂 Arxivni ochish')]] } });

// ── Yangilanishlar ──
const contacts = new Map(); // uid → { phone, at }: foydalanuvchi o'zi ulashgan, Telegram tasdiqlagan raqam (faqat xotirada)
export function takeContact(uid) { const c = contacts.get(uid); return c && now() - c.at < 600 ? c.phone : null; }
export const dropContact = (uid) => contacts.delete(uid);

async function onMessage(m) {
  if (m.chat.type !== 'private' || !m.from || m.from.is_bot) return;
  const u = touchUser(m.from);
  if (m.successful_payment) {
    const days = paid(u.id, m.successful_payment);
    if (days) send(u.id, `✅ To'lov qabul qilindi. Obuna <b>${fmtDate(getUser(u.id).sub_until)}</b> gacha faol.`, { reply_markup: { inline_keyboard: [[appBtn('🗂 Ochish')]] } });
    return;
  }
  if (u.banned) return;
  if (m.contact) {
    if (m.contact.user_id === m.from.id) contacts.set(u.id, { phone: m.contact.phone_number.replace(/\D/g, ''), at: now() });
    return;
  }
  if (!(await inChannel(u.id))) return askChannel(u.id);
  if (m.text?.startsWith('/paysupport')) return send(u.id, `To'lov bo'yicha savollar: ${esc(settings.support || 'admin')}`);
  return welcome(u.id);
}

async function onCallback(c) {
  const u = touchUser(c.from);
  if (c.data !== 'sub' || u.banned) return tg('answerCallbackQuery', { callback_query_id: c.id });
  const ok = await inChannel(u.id, true);
  tg('answerCallbackQuery', { callback_query_id: c.id, text: ok ? '✅ Rahmat!' : "Hali a'zo bo'lmagansiz", show_alert: !ok });
  if (!ok) return;
  if (c.message) tg('deleteMessage', { chat_id: u.id, message_id: c.message.message_id });
  return welcome(u.id);
}

let bizChanged = () => {};
export const onBizChange = (fn) => { bizChanged = fn; };
const conns = new Map(); // conn → uid (o'chirilgan bo'lsa 0)
function saveConn(c) {
  touchUser(c.user);
  run('INSERT INTO biz(conn, user_id, enabled, at) VALUES(?, ?, ?, ?) ON CONFLICT(conn) DO UPDATE SET enabled = excluded.enabled, at = excluded.at', c.id, c.user.id, c.is_enabled ? 1 : 0, now());
  if (c.is_enabled) run('DELETE FROM biz WHERE user_id = ? AND conn <> ?', c.user.id, c.id);
  conns.set(c.id, c.is_enabled ? c.user.id : 0);
  bizChanged(c.user.id);
}
async function onConnection(c) {
  if (c.user.is_bot) return;
  saveConn(c);
  const u = getUser(c.user.id);
  if (!c.is_enabled) return send(u.id, "🔌 Business ulanishi uzildi — yangi xabarlar saqlanmaydi. Eski arxiv ilovada turibdi.");
  if (!isActive(u.id) && !u.banned && trialAvailable(u)) startTrial(u.id);
  return isActive(u.id)
    ? send(u.id, "✅ <b>Ulandi!</b>\nEndi shaxsiy chatlardagi o'chirilgan va tahrirlangan xabarlar arxivga tushadi.", { reply_markup: { inline_keyboard: [[appBtn('🗂 Arxivni ochish')]] } })
    : send(u.id, "✅ Ulandi, lekin obuna faol emas — xabarlar hali saqlanmaydi.", { reply_markup: { inline_keyboard: [[appBtn('💎 Obuna olish', '?tab=sub')]] } });
}
async function ownerOf(conn) {
  if (!conns.has(conn)) {
    const r = one('SELECT user_id, enabled FROM biz WHERE conn = ?', conn);
    if (r) conns.set(conn, r.enabled ? r.user_id : 0);
    else {
      const x = await tg('getBusinessConnection', { business_connection_id: conn });
      if (!x.ok) return 0;
      saveConn(x.result);
    }
  }
  return conns.get(conn);
}

const MEDIA = [['animation', 'gif'], ['photo', 'photo'], ['video', 'video'], ['voice', 'voice'], ['video_note', 'round'], ['sticker', 'sticker'], ['audio', 'audio'], ['document', 'document']];
export function fromBiz(owner, m) {
  let kind = null, f = null;
  for (const [k, v] of MEDIA) if (m[k]) { kind = v; f = k === 'photo' ? m.photo.at(-1) : m[k]; break; }
  let text = m.text ?? m.caption ?? '';
  if (!kind && !text) {
    if (m.contact) { kind = 'contact'; text = `${m.contact.first_name} ${m.contact.last_name || ''}\n${m.contact.phone_number}`; }
    else if (m.location) { kind = 'location'; text = `${m.location.latitude}, ${m.location.longitude}`; }
    else kind = 'other';
  }
  return {
    owner, id: m.message_id, chat: m.chat.id, out: m.from?.id === owner, date: m.date, kind, text, file: f?.file_id, fuid: f?.file_unique_id,
    meta: f && { mime: f.mime_type, name: f.file_name, size: f.file_size, dur: f.duration, w: f.width || f.length, h: f.height || f.length, emoji: f.emoji },
    peer: { name: [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' '), username: m.chat.username },
  };
}
async function onBusiness(m, edited) {
  const uid = await ownerOf(m.business_connection_id);
  if (!uid || m.chat.type !== 'private' || skipChat(uid, m.chat.id, m.chat.username, m.from?.is_bot)) return;
  const x = fromBiz(uid, m);
  if (edited) saveEdit(x, 'b', { at: m.edit_date || now(), hidden: !m.edit_date }); else saveNew(x, 'b');
}
async function onBizDeleted(d) {
  const uid = await ownerOf(d.business_connection_id);
  if (uid && !skipChat(uid, d.chat.id, d.chat.username)) saveDeleted(uid, d.message_ids);
}

export async function onUpdate(u) {
  // Business hodisalari tartib bilan: "yozildi → o'chirildi" joyi almashmasin
  if (u.business_message) return onBusiness(u.business_message, false);
  if (u.edited_business_message) return onBusiness(u.edited_business_message, true);
  if (u.deleted_business_messages) return onBizDeleted(u.deleted_business_messages);
  if (u.business_connection) return onConnection(u.business_connection);
  if (u.pre_checkout_query) {
    const q = u.pre_checkout_query, err = getUser(q.from.id)?.banned ? 'Hisob bloklangan' : checkOrder(q.invoice_payload, q.from.id, q.currency, q.total_amount);
    return void tg('answerPreCheckoutQuery', { pre_checkout_query_id: q.id, ok: !err, ...(err && { error_message: err }) });
  }
  if (u.message) return u.message.successful_payment ? onMessage(u.message) : void onMessage(u.message).catch((e) => console.error('message', e.message));
  if (u.callback_query) return void onCallback(u.callback_query).catch((e) => console.error('callback', e.message));
  if (u.my_chat_member?.chat.type === 'private') run('UPDATE users SET blocked = ? WHERE id = ?', u.my_chat_member.new_chat_member.status === 'kicked' ? 1 : 0, u.my_chat_member.from.id);
}

// ── Bildirishnoma: ketma-ket hodisalar bitta xabarga yig'iladi ──
const pend = new Map(); // uid → hodisalar
const cut = (s, n = 700) => { const a = [...String(s || '')]; return esc(a.length > n ? `${a.slice(0, n).join('')}…` : a.join('')); };
setEventHandler((ev) => {
  if (ev.m.out) return; // o'zi yozgan xabar ilovada ko'rinadi, bildirishnoma kelmaydi
  const uid = ev.m.owner, u = getUser(uid);
  if (!u?.notify || u.blocked) return;
  const l = pend.get(uid);
  if (l) { if (l.length < 200) l.push(ev); return; }
  pend.set(uid, [ev]);
  setTimeout(() => { const list = pend.get(uid); pend.delete(uid); flush(uid, list); }, 1500).unref();
});
function flush(uid, list) {
  const body = list.slice(0, 5).map(({ type, m, before, name }) => {
    const media = m.kind ? `${KINDS[m.kind] || KINDS.other}\n` : '';
    return type === 'delete' ? `🗑 <b>${esc(name)}</b> — xabar o'chirildi\n${media}${cut(m.text, 600)}`
      : `✏️ <b>${esc(name)}</b> — xabar tahrirlandi\n<b>Oldin:</b> ${before === null ? "<i>noma'lum (kuzatuvdan oldin yozilgan)</i>" : cut(before, 300) || '<i>matnsiz</i>'}\n<b>Hozir:</b> ${media}${cut(m.text, 300) || '<i>matnsiz</i>'}`;
  });
  if (list.length > 5) body.push(`…va yana ${list.length - 5} ta`);
  const chats = new Set(list.map((e) => e.m.chat));
  send(uid, body.join('\n\n'), { reply_markup: { inline_keyboard: [[appBtn('💬 Chatni ochish', chats.size === 1 ? `?chat=${[...chats][0]}` : '')]] } });
}

// Obuna tugashi haqida ogohlantirish (soatiga bir marta chaqiriladi)
export function remind() {
  const t = now();
  for (const u of all('SELECT id, sub_until FROM users WHERE warned = 0 AND blocked = 0 AND banned = 0 AND sub_until > 0 AND sub_until < ? LIMIT 1000', t + 86400)) {
    run('UPDATE users SET warned = 1 WHERE id = ?', u.id);
    send(u.id, u.sub_until > t ? `⏳ Obuna <b>${fmtDate(u.sub_until)}</b> da tugaydi.` : '⌛ Obuna tugadi — yangi xabarlar saqlanmayapti.', { reply_markup: { inline_keyboard: [[appBtn('💎 Uzaytirish', '?tab=sub')]] } });
  }
}

const UPDATES = ['message', 'callback_query', 'pre_checkout_query', 'my_chat_member', 'business_connection', 'business_message', 'edited_business_message', 'deleted_business_messages'];
let stopped = false;
export const stopBot = () => { stopped = true; };
export async function startBot() {
  let me;
  while (!(me = await tg('getMe')).ok) {
    if (!me.network) throw new Error(`BOT_TOKEN: ${me.description}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  botName = me.result.username;
  if (!me.result.can_connect_to_business) console.warn("DIQQAT: @BotFather → Bot Settings → Business Mode yoqilmagan — Premium rejimi ishlamaydi");
  await tg('deleteWebhook');
  await tg('setMyCommands', { commands: [{ command: 'start', description: 'Boshlash' }, { command: 'paysupport', description: "To'lov bo'yicha yordam" }] });
  await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Arxiv', web_app: { url: cfg.webapp } } });
  console.log(`bot @${botName} ishga tushdi`);
  (async () => {
    let offset = 0;
    while (!stopped) {
      const r = await tg('getUpdates', { timeout: 50, offset, allowed_updates: UPDATES }, 65_000);
      if (!r.ok) { if (r.description !== 'timeout') { console.error('getUpdates', r.description); await new Promise((x) => setTimeout(x, 3000)); } continue; }
      for (const u of r.result) {
        try { await onUpdate(u); } catch (e) { console.error('update', e.message); }
        offset = u.update_id + 1;
      }
    }
  })();
}
