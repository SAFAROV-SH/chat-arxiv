# Chat Arxiv

Telegram bot va mini app. Foydalanuvchi **o'z** Telegram akkauntini ulaydi, bot uning odamlar bilan shaxsiy chatlarida tahrirlangan va o'chirilgan xabarlarni saqlab, mini app'da Telegram chatiga o'xshash ko'rinishda ko'rsatadi. Xizmat obuna asosida ishlaydi.

Kimga kerak: mijoz bilan yozishadigan sotuvchi va tadbirkorlar (narx yoki kelishuv keyin o'zgartirilsa), tasodifan o'chirilgan xabarni topmoqchi bo'lganlar.

## Imkoniyatlar

| | |
|---|---|
| /start | Bitta kanalga a'zolik so'raydi, keyin ochiladi |
| Premium bor | Telegram Business → Chat-botlar orqali ulanadi. Akkauntga kirilmaydi. **Tavsiya etiladi** |
| Premium yo'q | O'z akkauntini rasmiy MTProto API orqali yangi qurilma sifatida ulaydi (raqam+kod yoki QR) |
| Mini app | Chatlar, qidiruv, filtr, tahrirlar tarixi, o'chirilgan media, to'liq yozishma, qorong'i mavzu |
| Obuna | Telegram Stars, faollashtirish kodi, bepul sinov yoki admin bergan kunlar |
| Admin (mini app ichida) | Tariflar, kodlar, foydalanuvchilar, to'lov va qaytarish, kanal va sozlamalar |

Guruh, kanal, bot, «Saqlangan xabarlar» va Telegram xizmat chati (777000, kirish kodlari) saqlanmaydi. Ulanishdan oldingi xabarlar ham tiklanmaydi: arxiv ulangan paytdan boshlanadi.

## Kerak bo'ladi

- Ubuntu 22.04+/Debian 12+, 1 vCPU, 1 GB RAM, Node.js **24+**, nginx
- Shu serverga yo'naltirilgan domen
- [@BotFather](https://t.me/BotFather) dan **yangi** bot tokeni. Bitta tokenni ikki joyda ishlatib bo'lmaydi
- Ixtiyoriy: <https://my.telegram.org> → *API development tools* dan `api_id` va `api_hash`. Bo'sh qoldirilsa faqat Business rejimi ishlaydi

Alohida ma'lumotlar bazasi serveri kerak emas (Node ichidagi SQLite).

## BotFather sozlamalari

1. `/newbot` → token.
2. Bot Settings → **Business Mode** → yoqing (busiz Business'ga ulab bo'lmaydi).
3. Bot Settings → Menu Button yoki Main Mini App → `https://DOMEN/` (ixtiyoriy).
4. Majburiy kanalga botni **admin** qiling, aks holda a'zolikni tekshira olmaydi.

## O'rnatish

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo bash -
sudo apt install -y nodejs nginx git certbot python3-certbot-nginx

sudo useradd --system --home /opt/chat-arxiv --shell /usr/sbin/nologin arxiv
# repo yopiq: gh auth login yoki deploy key kerak
sudo git clone https://github.com/SAFAROV-SH/chat-arxiv.git /opt/chat-arxiv
cd /opt/chat-arxiv
sudo npm ci --omit=dev --ignore-scripts
sudo cp .env.example .env
npm run keygen                 # chiqqan qatorni ENC_KEY ga yozing
sudo nano .env                 # BOT_TOKEN, ADMIN_IDS, WEBAPP_URL, ENC_KEY (+ API_ID, API_HASH)
sudo mkdir -p data && sudo chown -R arxiv:arxiv data .env && sudo chmod 600 .env

npm test                       # ixtiyoriy, tashqi tarmoqsiz ishlaydi

sudo cp deploy/chat-arxiv.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now chat-arxiv
journalctl -u chat-arxiv -n 20 # "bot @... ishga tushdi" chiqishi kerak

sudo cp deploy/nginx.conf /etc/nginx/sites-available/chat-arxiv
sudo sed -i 's/example.uz/DOMEN/' /etc/nginx/sites-available/chat-arxiv
sudo ln -s /etc/nginx/sites-available/chat-arxiv /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d DOMEN
```

## Birinchi sozlash

1. `ADMIN_IDS` dagi akkauntdan botga `/start` yozing va ilovani oching → **Admin**.
2. **Sozlamalar**: kanal, yordam uchun @username, bepul sinov kunlari, saqlash muddatlari.
3. **Tariflar**: nomi, kuni, Stars narxi.
4. Karta bilan to'laganlarga: **Kodlar** → kod yaratib yuboring, yoki **Odamlar** → kun qo'shing.
5. Tekshirish: Business'ga ulang, boshqa akkauntdan yozib, tahrirlab, o'chirib ko'ring.

## Yangilash va zaxira

```bash
cd /opt/chat-arxiv && sudo git pull && sudo npm ci --omit=dev --ignore-scripts && sudo systemctl restart chat-arxiv
sudo crontab -u arxiv -e       # 0 4 * * * /opt/chat-arxiv/deploy/backup.sh
```

Zaxiraga faqat baza kiradi, `data/media` (o'chirilgan fayllar) kirmaydi.

`ENC_KEY` yo'qolsa saqlangan xabar va sessiyalar ochilmaydi. Uni serverdan tashqarida ham saqlang va ishga tushgach almashtirmang.

## Yuklama

Bitta Node jarayoni; matn SQLite'da, media esa so'ralganda Telegram'dan olinadi. Business rejimi deyarli resurs olmaydi. Akkaunt rejimida har akkauntga doimiy ulanish ochiladi, shuning uchun `MAX_ACCOUNTS` bor. Haqiqiy sarfni Admin → Holat'dagi RAM bo'yicha kuzatib, chegarani asta oshiring.

## Xavfsizlik va maxfiylik

Bular loyihaning sharti, olib tashlanmasin:

- **Faqat o'z akkaunti.** Raqam faqat Telegram orqali ulashilgan o'z kontaktidan olinadi. Kirilgan akkaunt ID'si mini app'ni ochgan odamnikiga teng bo'lmasa, sessiya darhol yopiladi.
- **Ogohlantirish va rozilik.** Ulashdan oldin bu to'liq kirish huquqi ekani ochiq yoziladi. Qurilmalar ro'yxatida «Chat Arxiv» nomi bilan ko'rinadi.
- **Faqat o'qish.** Kod foydalanuvchi nomidan xabar yozmaydi, o'chirmaydi, sozlamani o'zgartirmaydi.
- **2 bosqichli parol** saqlanmaydi va logga yozilmaydi.
- **Shifrlash.** Matn, media va sessiyalar AES-256-GCM bilan shifrlanadi. Kalit serverda turadi, ya'ni server egasi texnik jihatdan ochishi mumkin; bu end-to-end shifrlash emas.
- **Admin panelda xabarlar ko'rinmaydi.**
- **Uzish.** Ilovadan yoki Telegram → Qurilmalar'dan. Sessiya `auth.logOut` qilinib o'chiriladi; obuna tugaganidan 7 kun keyin bu avtomatik bo'ladi. «Butun arxivimni o'chirish» tugmasi bor.
- **Muddat.** Oddiy xabarlar 7 kun, tahrirlangan va o'chirilganlar 30 kun (sozlanadi).
- **Bir marta ko'riladigan media** saqlanmaydi.

Xavflarni biling: akkaunt rejimi [Telegram API shartlariga](https://core.telegram.org/api/terms) bo'ysunadi va Telegram uni cheklashi mumkin. Arxivda suhbatdoshlarning ham xabarlari bor, shaxsiy ma'lumotlar qonunchiligi bo'yicha javobgarlik xizmat egasida. Ommaga ochishdan oldin foydalanish shartlari va maxfiylik siyosatini e'lon qiling.

## Tuzilishi

| Fayl | Vazifasi |
|---|---|
| `src/bot.js`, `src/tg.js` | Bot API: /start, kanal, Business yangiliklari, to'lov, bildirishnoma |
| `src/accounts.js` | Akkaunt rejimi (mtcute): kirish, kuzatish, uzish |
| `src/store.js`, `src/db.js`, `src/crypto.js` | Arxiv, SQLite sxemasi, shifrlash va initData imzosi |
| `src/subs.js` | Obuna, tarif, kod, to'lov |
| `src/http.js`, `web/` | Mini app serveri va interfeysi (yig'ish bosqichi yo'q) |
| `test/` | Soxta Telegram serverida avtomatik testlar |

Hali sinalmagan: akkaunt rejimida haqiqiy raqam bilan to'liq kirish. Uni avval o'z akkauntingizda sinang.
