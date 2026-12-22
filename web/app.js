'use strict';
const W = window.Telegram?.WebApp, $app = document.getElementById('app');
// Barcha matnlar textContent orqali qo'yiladi: suhbatdosh yozgan HTML hech qachon bajarilmaydi
function h(tag, a, ...kids) {
  const [t, ...cls] = tag.split('.'), e = document.createElement(t || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(a || {})) { if (k.startsWith('on')) e[k] = v; else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v); }
  for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k);
  return e;
}
const svg = (d) => { const s = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`, 'image/svg+xml'); return document.importNode(s.documentElement, true); };
const I = { chat: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.6 9.6 0 0 1-3.6-.7L3 21l1.6-4.6A8 8 0 0 1 3 11.5 8.7 8.7 0 0 1 12 3a8.7 8.7 0 0 1 9 8.5z"/>', sub: '<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20"/>', set: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>', adm: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.500-1-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', all: '<path d="M4 6h16M4 12h16M4 18h10"/>' };
const KIND = { photo: '🖼 Rasm', video: '🎬 Video', voice: '🎤 Ovozli xabar', round: '⭕ Video xabar', gif: '🎞 GIF', sticker: '🩷 Stiker', audio: '🎵 Audio', document: '📎 Fayl', contact: '👤 Kontakt', location: '📍 Joylashuv', other: '💬 Xabar' };
const MON = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const p2 = (n) => String(n).padStart(2, '0'), D = (t) => new Date(t * 1000);
const hm = (t) => `${p2(D(t).getHours())}:${p2(D(t).getMinutes())}`;
const dm = (t) => `${p2(D(t).getDate())}.${p2(D(t).getMonth() + 1)}.${D(t).getFullYear()}`;
const same = (a, b) => D(a).toDateString() === D(b).toDateString();
const nowS = () => Date.now() / 1000;
const day = (t) => (same(t, nowS()) ? 'Bugun' : same(t, nowS() - 86400) ? 'Kecha' : `${D(t).getDate()}-${MON[D(t).getMonth()]}${D(t).getFullYear() === new Date().getFullYear() ? '' : ` ${D(t).getFullYear()}`}`);
const short = (t) => (same(t, nowS()) ? hm(t) : same(t, nowS() - 86400) ? 'kecha' : dm(t).slice(0, 5));

let toastT;
function toast(s) { const e = document.getElementById('toast'); e.textContent = s; e.className = 'on'; clearTimeout(toastT); toastT = setTimeout(() => { e.className = ''; }, 2800); }
const haptic = () => W?.HapticFeedback?.impactOccurred?.('light');
const ask = (t) => new Promise((r) => (W?.isVersionAtLeast?.('6.2') ? W.showConfirm(t, r) : r(window.confirm(t))));
async function api(path, body, raw) {
  const r = await fetch(`/api${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `tma ${W?.initData || ''}`, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }).catch(() => { throw new Error("Internet aloqasi yo'q"); });
  if (raw && r.ok) return r.blob();
  const d = await r.json().catch(() => ({ error: 'Server javob bermadi' }));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Xatolik'), { status: r.status, data: d });
  return d;
}
const act = (fn) => async (ev) => { const b = ev?.currentTarget; if (b) b.disabled = true; haptic(); try { await fn(ev); } catch (e) { toast(e.message); } finally { if (b) b.disabled = false; } };
const btn = (text, fn, cls = '') => h(`button.btn${cls}`, { onclick: act(fn) }, text);

const COL = [['#ff885e', '#ff516a'], ['#ffcd6a', '#ffa85c'], ['#82b1ff', '#665fff'], ['#a0de7e', '#54cb68'], ['#53edd6', '#28c9b7'], ['#72d5fd', '#2a9ef1'], ['#e0a2f3', '#d669ed']];
const ava = (p, s) => h(`div.ava${s ? '.s' : ''}`, { style: `background:linear-gradient(${COL[p.id % 7].join()})` }, (p.name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => [...x][0]).join('').toUpperCase());

let me, tab = 'chats', filter = 'all', query = '', leave = null;
const urls = new Set();
function show(...nodes) {
  leave?.(); leave = null;
  for (const u of urls) URL.revokeObjectURL(u); urls.clear();
  $app.replaceChildren(...nodes.flat());
}
let backFn = null;
function back(fn) { backFn = fn; if (W?.BackButton) fn ? W.BackButton.show() : W.BackButton.hide(); }
W?.BackButton?.onClick(() => backFn?.());

const refresh = async () => { me = await api('/me'); };
function tabs() {
  const T = [['chats', 'Chatlar', I.chat, me.unseen], ['sub', 'Obuna', I.sub], ['set', 'Sozlamalar', I.set], ...(me.admin ? [['adm', 'Admin', I.adm]] : [])];
  return h('nav.tabs', null, T.map(([k, n, i, c]) => h('button', { className: tab === k ? 'on' : '', onclick: () => { haptic(); go(k); } }, svg(i), n, c > 0 && h('i', null, c > 99 ? '99+' : c))));
}
function go(k) { tab = k; back(null); ({ chats: vChats, sub: vSub, set: vSet, adm: vAdm })[k](); }
const empty = (e, t, d, ...x) => h('div.empty', null, h('div.e', null, e), h('b', null, t), d, ...x);

// ── Chatlar ro'yxati ──
async function vChats() {
  if (!me.active) return show(h('div.head', null, h('b', null, 'Chat Arxiv')), h('div.page', null, empty('💎', 'Obuna faol emas', "O'chirilgan va tahrirlangan xabarlarni ko'rish uchun obunani faollashtiring.", btn('Obunani faollashtirish', () => go('sub')))), tabs());
  if (!me.biz && !me.account.linked) return show(h('div.head', null, h('b', null, 'Chat Arxiv')), h('div.page.gray', null, connectCards()), tabs());
  const list = h('div'), box = h('div.page', null, h('div.spin.s'));
  const seg = h('div.seg');
  let items = null;
  const draw = () => {
    seg.replaceChildren(...[['all', 'Hammasi'], ['del', "🗑 O'chirilgan"], ['edit', '✏️ Tahrirlangan']].map(([k, n]) => h('button', { className: filter === k ? 'on' : '', onclick: () => { filter = k; draw(); } }, n)));
    const s = query.toLowerCase(), l = items.filter((c) => (filter === 'all' || c.ev === filter) && (!s || `${c.name} ${c.username || ''}`.toLowerCase().includes(s)));
    list.replaceChildren(...(l.length ? l.map((c) => h('button.row', { onclick: () => { haptic(); vChat(c); } }, ava(c), h('div.mid', null,
      h('div.ln', null, h('span.name', null, c.name), h('span.time', null, short(c.at))),
      h('div.ln', null, h('span.prev', null, c.ev === 'del' ? '🗑 ' : '✏️ ', c.out && 'Siz: ', c.kind && c.kind in KIND ? `${KIND[c.kind]} ` : '', c.text), c.unseen > 0 && h('span.badge', null, c.unseen)))))
      : [empty('🗂', items.length ? 'Topilmadi' : "Hozircha bo'sh", items.length ? '' : "Kimdir xabarini o'chirsa yoki tahrirlasa, shu yerda ko'rinadi.")]));
  };
  show(h('div.head', null, h('b', null, 'Chat Arxiv')), h('input.search', { placeholder: 'Qidirish', value: query, oninput: (e) => { query = e.target.value; if (items) draw(); } }), seg, box, tabs());
  const load = async () => { const r = await api('/chats'); const j = JSON.stringify(r); if (j !== load.j) { load.j = j; items = r; draw(); if (!list.isConnected) box.replaceChildren(list); } };
  const t = setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 15000);
  leave = () => clearInterval(t);
  try { await load(); } catch (e) { box.replaceChildren(empty('⚠️', e.message, '')); }
}

// ── Chat ──
function vChat(c) {
  let full = false, first = 0, more = false, busy = false, items = [];
  const wall = h('div.wall', null, h('div.spin.s'));
  const home = async () => { await refresh().catch(() => {}); go('chats'); };
  back(home);
  const mode = h('button.icon', { title: "To'liq yozishma", onclick: () => { haptic(); full = !full; mode.style.color = full ? 'var(--acc)' : ''; toast(full ? `To'liq yozishma (oxirgi ${me.keep.buffer} kun)` : "Faqat o'chirilgan va tahrirlanganlar"); load(true); } }, svg(I.all));
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); e.target._load?.(); } }), { rootMargin: '300px' });
  show(h('div.head', null, !W?.BackButton?.isVisible && h('button.icon', { onclick: home }, '‹'), ava(c, true), h('div.t', null, h('b', null, c.name), h('span', null, c.username ? `@${c.username}` : 'shaxsiy chat')), mode,
    h('button.icon', { title: "Chatni o'chirish", onclick: act(async () => { if (await ask("Bu chatning arxivi butunlay o'chirilsinmi?")) { await api('/chat/clear', { id: c.id }); home(); } }) }, svg(I.trash))), wall);
  leave = () => io.disconnect();
  const draw = () => {
    const out = []; let last = 0;
    for (const m of items) { if (!last || !same(last, m.date)) out.push(h('div.day', null, day(m.date))); last = m.date; out.push(bubble(m, io)); }
    wall.replaceChildren(...(out.length ? out : [empty('🗂', "Bo'sh", '')]));
  };
  async function load(reset) {
    if (busy) return; busy = true;
    try {
      const r = await api(`/chat?id=${c.id}&full=${full ? 1 : 0}${reset ? '' : `&before=${first}`}`), oldH = wall.scrollHeight, top = wall.scrollTop;
      items = reset ? r.items : [...r.items, ...items]; more = r.more; first = items[0]?.id || 0; draw();
      wall.scrollTop = reset ? wall.scrollHeight : wall.scrollHeight - oldH + top;
    } catch (e) { reset ? wall.replaceChildren(empty('⚠️', e.message, '')) : toast(e.message); } finally { busy = false; }
  }
  wall.onscroll = () => { if (more && wall.scrollTop < 400) load(false); };
  load(true);
}
function bubble(m, io) {
  const olds = m.edits.map(([t, v, k]) => h('div.old', null, h('small', null, `${same(t, m.date) ? hm(t) : `${dm(t)} ${hm(t)}`} gacha`), v === null ? h('i', null, "Oldingi matni noma'lum (kuzatuvdan oldin yozilgan)") : [k && KIND[k] ? `${KIND[k]} ` : '', v ? h('s', null, v) : !k && h('i', null, 'matnsiz')]));
  return h(`div.m${m.out ? '.out' : ''}${m.deleted ? '.del' : ''}`, null, h('div.bub', null,
    m.deleted && h('div.tag', null, `🗑 O'chirilgan · ${same(m.deleted, m.date) ? hm(m.deleted) : `${dm(m.deleted)} ${hm(m.deleted)}`}`),
    m.edited && h('div.tag.ed', null, '✏️ Tahrirlangan'), olds, m.kind && media(m, io), m.text && h('span.tx', null, m.text), h('span.mt', null, hm(m.date))));
}
function media(m, io) {
  const x = m.meta || {}, name = KIND[m.kind] || KIND.other, box = h('div');
  if (!m.file) { box.append(h('div', { style: 'color:var(--hint)' }, x.once ? '🔥 Bir marta ko\'riladigan media (saqlanmaydi)' : name)); return box; }
  const size = x.size ? (x.size > 1048576 ? `${(x.size / 1048576).toFixed(1)} MB` : `${Math.ceil(x.size / 1024)} KB`) : '';
  const isImg = m.kind === 'photo' || (m.kind === 'sticker' && (!x.mime || x.mime === 'image/webp'));
  const get = async () => {
    box.replaceChildren(h('div.spin.s'));
    try {
      const b = await api(`/file?id=${m.id}`, null, true), u = URL.createObjectURL(b); urls.add(u);
      let e;
      if (isImg) e = h(`img.media${m.kind === 'sticker' ? '.st' : ''}`, { src: u });
      else if (['video', 'gif', 'round'].includes(m.kind) || x.mime === 'video/webm') e = h(`video.media${m.kind === 'round' ? '.round' : m.kind === 'sticker' ? '.st' : ''}`, { src: u, controls: m.kind === 'video' || m.kind === 'round', loop: m.kind !== 'video', muted: m.kind === 'gif' || m.kind === 'sticker', autoplay: true, playsInline: true });
      else if (['voice', 'audio'].includes(m.kind)) e = h('audio.media', { src: u, controls: true });
      else e = h('a', { href: u, download: x.name || 'fayl' }, `💾 ${x.name || 'Fayl'}`);
      box.replaceChildren(e);
    } catch (e) { box.replaceChildren(h('div', { style: 'color:var(--hint)' }, `${name} — ${e.message}`)); }
  };
  box.append(h('button.get', { onclick: get }, h('i', null, '↓'), h('span', null, x.name || name, h('small', null, [size, x.dur && `${Math.floor(x.dur / 60)}:${p2(Math.round(x.dur % 60))}`].filter(Boolean).join(' · ')))));
  if (isImg && (x.size || 0) < 3e6) { box._load = get; io.observe(box); } // rasmlar ko'ringanda o'zi yuklanadi, og'ir fayllar bosilganda
  return box;
}

// ── Ulash ──
function connectCards() {
  return [
    h('div.card', null, h('h3', null, '⭐️ Telegram Premium bor'), h('p', null, "Eng qulay va tavsiya etilgan usul: botni Telegram'ning o'zi ulaydi, akkauntga kirilmaydi."),
      h('ol', null, h('li', null, 'Telegram → Sozlamalar → Telegram Business'), h('li', null, "«Chat-botlar» bo'limini oching"), h('li', null, h('code', null, `@${me.bot}`), ' ni kiriting va qo\'shing'), h('li', null, 'Barcha shaxsiy chatlarga ruxsat bering')),
      btn('Tekshirish', async () => { await refresh(); if (me.biz) { toast('✅ Ulangan'); go('chats'); } else toast('Hali ulanmagan'); }, '.g'),
      btn('Bot nomini nusxalash', async () => { await navigator.clipboard.writeText(`@${me.bot}`); toast('Nusxalandi'); }, '.g')),
    me.accounts_on && h('div.card', null, h('h3', null, "🔐 Premium yo'q — akkaunt orqali"), h('p', null, "O'z akkauntingizga «Chat Arxiv» nomli yangi qurilma sifatida ulanadi (Telegram Web kabi)."), btn('Akkauntni ulash', vLogin)),
  ];
}
function vLogin() {
  const box = h('div.page.gray'); let timer, off = false, last = '';
  const quit = async () => { off = true; clearTimeout(timer); api('/login/cancel', {}).catch(() => {}); await refresh().catch(() => {}); go(me.account.linked ? 'chats' : 'set'); };
  back(quit);
  show(h('div.head', null, h('b', null, 'Akkauntni ulash')), box);
  leave = () => { off = true; clearTimeout(timer); };
  const card = (...x) => box.replaceChildren(h('div.card', null, ...x));
  const poll = (ms = 1500) => { clearTimeout(timer); timer = setTimeout(async () => { if (off) return; try { step(await api('/login/status')); } catch { poll(3000); } }, ms); };
  function start() {
    last = '';
    card(h('h3', null, "Ulashdan oldin o'qing"), h('ol', null,
      h('li', null, "Dastur sizning nomingizdan shaxsiy chatlaringizga kelgan xabarlarni ", h('b', null, "o'qiydi"), ' va arxivlaydi. Xabar yozmaydi, hech narsani o\'zgartirmaydi.'),
      h('li', null, 'Texnik jihatdan bu akkauntingizga to\'liq kirish huquqi. Sessiya serverda shifrlangan holda saqlanadi. Ishonchingiz komil bo\'lmasa, ulamang.'),
      h('li', null, 'Faqat ', h('b', null, "o'zingizning"), " shu Telegram akkauntingizni ulash mumkin."),
      h('li', null, 'Istalgan payt: shu ilovadan yoki Telegram → Qurilmalar\'dan uzasiz.')),
    btn('Raqam orqali ulash', phone), btn('QR kod orqali (ikkinchi qurilma bor)', async () => { step(await api('/login/qr', {})); }, '.g'), btn('Bekor qilish', quit, '.r'));
  }
  async function phone() {
    if (!W?.isVersionAtLeast?.('6.9')) throw new Error('Telegram ilovasini yangilang');
    const ok = await new Promise((r) => W.requestContact(r));
    if (!ok) throw new Error('Raqam ulashilmadi');
    card(h('div.spin.s'), h('p', null, 'Telegram kod yubormoqda…'));
    for (let i = 0; i < 8 && !off; i++) { let r; try { r = await api('/login/phone', {}); } catch (e) { start(); throw e; } if (r.step !== 'contact') return step(r); await new Promise((x) => setTimeout(x, 1000)); }
    if (!off) { start(); throw new Error('Raqam kelmadi, qayta urinib ko\'ring'); }
  }
  function step(s) {
    if (off) return;
    const key = s.step + (s.qr || '') + (s.error || '');
    if (s.step === 'wait' || s.step === 'qr' || (s.step === 'password' && last === key)) poll();
    if (key === last) return; last = key;
    if (s.step === 'wait') card(h('div.spin.s'), h('p', { style: 'text-align:center' }, 'Kutilmoqda…'));
    if (s.step === 'qr') { const q = h('div.qr'); q.append(document.importNode(new DOMParser().parseFromString(s.qr, 'image/svg+xml').documentElement, true)); card(h('h3', null, 'QR kodni skanerlang'), q, h('ol', null, h('li', null, 'Asosiy telefoningizda Telegram → Sozlamalar → Qurilmalar'), h('li', null, '«Qurilma ulash» ni bosib, shu kodni skanerlang')), btn('Bekor qilish', quit, '.r')); }
    if (s.step === 'code') {
      const i = h('input.in.code', { inputMode: 'numeric', maxLength: 8, autocomplete: 'one-time-code' });
      card(h('h3', null, 'Kodni kiriting'), h('p', null, s.via === 'app' ? 'Kod Telegram ilovangizga, «Telegram» chatiga keldi.' : 'Kod SMS yoki qo\'ng\'iroq orqali keladi.'), h('p', null, "Kodni faqat shu oynaga yozing, hech kimga chatda yubormang."), i, btn('Tasdiqlash', async () => step(await api('/login/code', { code: i.value }))), btn('Bekor qilish', quit, '.r'));
      i.focus();
    }
    if (s.step === 'password') {
      const i = h('input.in', { type: 'password', autocomplete: 'off', placeholder: s.hint ? `Eslatma: ${s.hint}` : 'Parol' });
      card(h('h3', null, 'Ikki bosqichli parol'), h('p', null, 'Akkauntingizda parol yoqilgan. U faqat Telegram\'ga kirish uchun ishlatiladi va saqlanmaydi.'), s.error && h('p.no', null, s.error), i, btn('Kirish', async () => { last = ''; step(await api('/login/password', { password: i.value })); }), btn('Bekor qilish', quit, '.r'));
      i.focus();
    }
    if (s.step === 'done') { toast('✅ Akkaunt ulandi'); refresh().then(() => go('chats')); }
    if (s.step === 'error' || s.step === 'none') { toast(s.error || 'Vaqt tugadi, qaytadan boshlang'); start(); }
  }
  start();
}

// ── Obuna ──
async function vSub() {
  const box = h('div.page.gray', null, h('div.spin.s'));
  show(h('div.head', null, h('b', null, 'Obuna')), box, tabs());
  let plans; try { plans = await api('/plans'); } catch (e) { return box.replaceChildren(empty('⚠️', e.message, '')); }
  const code = h('input.in', { placeholder: 'XXXX-XXXX-XXXX', autocapitalize: 'characters' });
  box.replaceChildren(
    h('div.card', null, h('h3', null, me.active ? '✅ Obuna faol' : '💎 Obuna faol emas'), h('p', null, me.active ? `${dm(me.sub_until)} ${hm(me.sub_until)} gacha` : "Obuna faol bo'lganda xabarlar arxivlanadi va ilovada ko'rinadi."),
      !me.active && me.trial > 0 && btn(`🎁 ${me.trial} kun bepul sinash`, async () => { me = await api('/trial', {}); toast('✅ Sinov boshlandi'); go('chats'); })),
    plans.length > 0 && h('div.cap', null, 'Tariflar'),
    ...plans.map((p) => h('div.card', null, h('div.ln', null, h('h3', { style: 'flex:1;margin:0' }, p.title), h('span.price', null, `${p.stars} ⭐`)), h('p', null, `${p.days} kun${p.note ? ` · ${p.note}` : ''}`),
      btn(me.active ? 'Uzaytirish' : 'Sotib olish', async () => {
        const { link } = await api('/buy', { plan: p.id });
        const st = await new Promise((r) => W.openInvoice(link, r));
        if (st !== 'paid') return st === 'failed' && toast("To'lov o'tmadi");
        const old = me.sub_until;
        for (let i = 0; i < 10 && me.sub_until === old; i++) { await new Promise((r) => setTimeout(r, 1000)); await refresh(); }
        toast('✅ Rahmat! Obuna faollashdi'); go('sub');
      }))),
    h('div.card', null, h('h3', null, '🔑 Faollashtirish kodi'), code, btn('Faollashtirish', async () => { const r = await api('/code', { code: code.value }); me = r.me; toast(`✅ +${r.days} kun`); go('sub'); }, '.g'), me.support && h('p', null, `Karta orqali to'lash yoki savollar: ${me.support}`)));
}

// ── Sozlamalar ──
function vSet() {
  const sw = h(`div.sw${me.notify ? '.on' : ''}`);
  show(h('div.head', null, h('b', null, 'Sozlamalar')), h('div.page.gray', null,
    h('div.cap', null, 'Ulanish'),
    h('div.card', null, h('div.set', null, h('span', null, '⭐️ Business (Premium)', h('small', null, me.biz ? 'Uzish: Telegram → Business → Chat-botlar' : '')), h(`b.${me.biz ? 'ok' : 'no'}`, null, me.biz ? 'Ulangan' : 'Ulanmagan')),
      me.accounts_on && h('div.set', null, h('span', null, '🔐 Akkaunt orqali', me.account.linked && !me.account.live && h('small', null, me.biz ? "Business ulangani uchun to'xtatib turilibdi" : "Hozir to'xtagan")), h(`b.${me.account.linked ? 'ok' : me.biz ? 'hint' : 'no'}`, null, me.account.linked ? 'Ulangan' : me.biz ? 'Kerak emas' : 'Ulanmagan')),
      me.account.linked && btn('Akkauntdan chiqish', async () => { if (await ask("Sessiya yopiladi va serverdan o'chiriladi. Davom etasizmi?")) { me = await api('/account/disconnect', {}); go('set'); } }, '.r')),
    !me.biz && !me.account.linked && connectCards(),
    h('div.card', null, h('button.set', { onclick: act(async () => { await api('/notify', { on: !me.notify }); me.notify = !me.notify; sw.classList.toggle('on', me.notify); }) }, h('span', null, 'Botga bildirishnoma', h('small', null, 'Suhbatdosh xabarini o\'chirsa yoki tahrirlasa')), sw)),
    h('div.cap', null, 'Maxfiylik'),
    h('div.card', null, h('p', null, `Faqat odamlar bilan shaxsiy chatlar saqlanadi. Oddiy xabarlar ${me.keep.buffer} kun, o'chirilgan va tahrirlanganlar ${me.keep.events} kun turadi, keyin o'zi o'chadi. Matnlar shifrlangan, ularni adminlar ham ilovada ko'ra olmaydi.`),
      h('p', null, "Suhbatdoshlaringizning shaxsiy xabarlarini boshqalarga tarqatmang."),
      btn("Butun arxivimni o'chirish", async () => { if (await ask("Hamma saqlangan xabarlar butunlay o'chadi. Davom etasizmi?")) { await api('/data/clear', {}); await refresh(); toast("O'chirildi"); go('set'); } }, '.r'))), tabs());
}

// ── Admin ──
let aseg = 'stat';
async function vAdm() {
  const box = h('div.page.gray', null, h('div.spin.s')), seg = h('div.seg', null, [['stat', 'Holat'], ['users', 'Odamlar'], ['plans', 'Tariflar'], ['codes', 'Kodlar'], ['pay', "To'lovlar"], ['conf', 'Sozlama']].map(([k, n]) => h('button', { className: aseg === k ? 'on' : '', onclick: () => { aseg = k; vAdm(); } }, n)));
  show(h('div.head', null, h('b', null, 'Admin panel')), seg, box, tabs());
  let s; try { s = await api('/admin/stats'); } catch (e) { return box.replaceChildren(empty('⚠️', e.message, '')); }
  const inp = (l, v = '', a = {}) => { const i = h('input.in', { value: v ?? '', ...a }); return Object.assign(h('label.f', null, l, i), { get val() { return i.value.trim(); } }); };
  const num = { type: 'number', inputMode: 'numeric' }, val = (e) => e.querySelector('input').value.trim();
  if (aseg === 'stat') box.replaceChildren(s.channel_error && h('div.card', null, h('p.no', null, `⚠️ Kanal tekshiruvi ishlamayapti: ${s.channel_error}. Bot kanalda admin ekanini tekshiring.`)) || '',
    h('div.grid', null, [['Foydalanuvchi', s.users], ['Bugun qo\'shildi', s.day], ['Faol obuna', s.active], ['Business ulangan', s.biz], ['Akkaunt ulangan', `${s.live} / ${s.accounts}`], ['Akkaunt chegarasi', s.max], ['Jami Stars', `${s.stars} ⭐`], ['30 kunda', `${s.stars30} ⭐`], ['Xabarlar', s.msgs], ['RAM / baza', `${s.ram} / ${s.db} MB`]].map(([n, v]) => h('div', null, h('b', null, v), h('span', null, n)))));
  if (aseg === 'users') {
    const list = h('div'), q = h('input.search', { placeholder: 'ID, @username yoki ism' });
    const load = async () => { const r = await api(`/admin/users?q=${encodeURIComponent(q.value)}`); list.replaceChildren(...r.map((u) => h('div.card', null, h('b', null, u.name, u.banned ? ' ⛔' : ''), h('p', null, h('code', null, u.id), u.username ? ` @${u.username}` : '', ` · ${u.biz ? 'Business' : u.account ? 'Akkaunt' : 'ulanmagan'}`), h('p', null, u.sub_until > nowS() ? `Obuna: ${dm(u.sub_until)} gacha` : 'Obuna yo\'q'),
      [[7, '+7'], [30, '+30'], [365, '+365'], [-30, '−30']].map(([d, n]) => btn(`${n} kun`, async () => { if (await ask(`${u.name}: ${n} kun?`)) { await api('/admin/grant', { id: u.id, days: d }); toast('Bajarildi'); load(); } }, '.sm.g')),
      btn(u.banned ? 'Blokdan olish' : 'Bloklash', async () => { if (await ask(`${u.name}: ${u.banned ? 'blokdan olinsinmi' : 'bloklansinmi'}?`)) { await api('/admin/ban', { id: u.id, on: !u.banned }); load(); } }, '.sm.r')))); };
    let t; q.oninput = () => { clearTimeout(t); t = setTimeout(() => load().catch((e) => toast(e.message)), 350); };
    box.replaceChildren(h('div', { style: 'padding-top:4px' }, q), list); load().catch((e) => toast(e.message));
  }
  if (aseg === 'plans') box.replaceChildren(...[...s.plans, null].map((p) => {
    const t = inp('Nomi (masalan: 1 oy)', p?.title, { maxLength: 32 }), d = inp('Muddat, kun', p?.days, num), st = inp('Narxi, Telegram Stars', p?.stars, num), n = inp("Izoh (masalan: 20% tejash)", p?.note, { maxLength: 60 });
    const save = (on) => async () => { await api('/admin/plan', { id: p?.id, title: val(t), days: Number(val(d)), stars: Number(val(st)), note: val(n), active: on }); toast('Saqlandi'); vAdm(); };
    return h('div.card', null, h('h3', null, p ? `${p.title}${p.active ? '' : ' (o\'chiq)'}` : '➕ Yangi tarif'), t, d, st, n, p ? [btn('Saqlash', save(!!p.active), '.sm'), btn(p.active ? 'Yashirish' : 'Yoqish', save(!p.active), '.sm.g'), btn("O'chirish", async () => { if (await ask("Tarif o'chirilsinmi?")) { await api('/admin/plan/delete', { id: p.id }); vAdm(); } }, '.sm.r')] : btn('Yaratish', save(true)));
  }));
  if (aseg === 'codes') {
    const c = inp('Nechta kod', 1, num), d = inp('Muddat, kun', 30, num), u = inp('Har kodni necha kishi ishlata oladi', 1, num), n = inp('Izoh'), out = h('div');
    box.replaceChildren(h('div.card', null, h('h3', null, '🔑 Kod yaratish'), h('p', null, 'Karta orqali to\'laganlarga yuborish yoki aksiya uchun.'), c, d, u, n, btn('Yaratish', async () => { const r = await api('/admin/codes', { count: Number(val(c)), days: Number(val(d)), uses: Number(val(u)), note: val(n) }); out.replaceChildren(...r.codes.map((x) => h('p', null, h('code', null, x)))); }), out),
      ...s.codes.map((x) => h('div.card', null, h('code', null, x.code), h('p', null, `${x.days} kun · ishlatilgan ${x.used}/${x.uses}${x.note ? ` · ${x.note}` : ''}`), btn("O'chirish", async () => { await api('/admin/code/delete', { code: x.code }); vAdm(); }, '.sm.r'))));
  }
  if (aseg === 'pay') box.replaceChildren(...(s.payments.length ? s.payments.map((p) => h('div.card', null, h('div.ln', null, h('b', { style: 'flex:1' }, p.name || p.user_id), h('span.price', null, `${p.stars} ⭐`)), h('p', null, `${dm(p.at)} ${hm(p.at)} · ${p.days} kun${p.refunded ? ' · qaytarilgan' : ''}`), !p.refunded && btn('Pulni qaytarish', async () => { if (await ask(`${p.stars} ⭐ qaytariladi va obuna ${p.days} kunga qisqaradi. Davom etasizmi?`)) { await api('/admin/refund', { charge: p.charge }); toast('Qaytarildi'); vAdm(); } }, '.sm.r'))) : [empty('⭐', "To'lovlar yo'q", '')]));
  if (aseg === 'conf') {
    const x = s.settings, f = { channel: inp("Majburiy kanal (@kanal yoki -100… ID, bo'sh — o'chiq)", x.channel), channel_url: inp('Kanal havolasi (yopiq kanal uchun shart)', x.channel_url), support: inp("Yordam / karta to'lovi uchun (@username)", x.support), trial_days: inp("Bepul sinov, kun (0 — yo'q)", x.trial_days, num), event_days: inp("O'chirilgan/tahrirlanganlar saqlanadi, kun", x.event_days, num), buffer_days: inp('Oddiy xabarlar saqlanadi, kun (kam — server yengil)', x.buffer_days, num) };
    box.replaceChildren(h('div.card', null, ...Object.values(f), btn('Saqlash', async () => { const b = {}; for (const k in f) b[k] = k.endsWith('_days') ? Number(val(f[k])) : val(f[k]); await api('/admin/settings', b); toast('Saqlandi'); vAdm(); })));
  }
}

// ── Boshlash ──
async function boot() {
  if (!W?.initData) return show(empty('🔒', 'Telegram orqali oching', 'Bu ilova faqat bot ichida ishlaydi.'));
  const theme = () => document.documentElement.classList.toggle('dark', W.colorScheme === 'dark');
  theme(); W.onEvent('themeChanged', theme); W.ready(); W.expand(); W.disableVerticalSwipes?.();
  try { me = await api('/me'); } catch (e) {
    if (e.data?.need === 'channel') return show(empty('📢', "Kanalga a'zo bo'ling", 'Ilovadan foydalanish uchun kanalimizga obuna bo\'ling.', e.data.url && btn("Kanalni ochish", async () => W.openTelegramLink(e.data.url)), btn('✅ Tekshirish', async () => { await api('/me?fresh=1'); boot(); }, '.g')));
    return show(empty('⚠️', e.message, '', btn('Qayta urinish', boot, '.g')));
  }
  const q = new URLSearchParams(location.search), id = Number(q.get('chat'));
  history.replaceState(null, '', location.pathname + location.hash);
  if (id && me.active) { try { const r = await api(`/chat?id=${id}`); return vChat(r.peer); } catch { /* ro'yxat ochiladi */ } }
  go(['sub', 'set'].includes(q.get('tab')) ? q.get('tab') : 'chats');
}
boot();
