# 💧 Telegram Faucet Web App (Mini App)

A complete crypto faucet running as a **Telegram Mini App**, with instant **FaucetPay** payouts.

**Stack:** Node.js (Express.js) · MySQL · Bootstrap 5 · Telegram WebApp SDK · Socket.IO · JWT

## Features

- **Users:** auto-detected via Telegram, FaucetPay email captured on first launch (validated, duplicate-checked)
- **Earning:** timed faucet (anti-bot, daily limit, countdown), PTC ads with stay-timer verification, shortlinks with per-provider daily limits, offerwalls (Monlix, BitLabs, TimeWall, CPX Research, AdGem, Ayet Studios, Lootably + any custom wall via generic postback)
- **FaucetPay:** instant payout after every completed task (or threshold mode), automatic retries with backoff, full payment logs, multi-coin (BTC/LTC/DOGE/TRX/USDT/SOL/…)
- **Ads:** banner / popup / native / reward / sponsor / custom HTML / JS / image / GIF ads on 8 placements, fully managed from the admin panel
- **Referrals:** unique `t.me/...?startapp=code` links, level 1 + optional level 2 commission, stats + leaderboard
- **Extras:** daily bonus with streaks, lucky wheel, achievement badges, leaderboards, notifications (in-app + Telegram bot), multi-language (EN/ES/RU/HI), dark mode, real-time stats via Socket.IO
- **Admin panel at `/admin`:** JWT sessions, bcrypt password hashing, rate limiting, optional TOTP 2FA, dashboard (users online, today's earnings/payments, FaucetPay status, 7-day revenue chart), management for users / faucet / PTC / shortlinks / offerwalls / ads / settings / payment & fraud & activity & login logs / maintenance mode / announcement bar / broadcast notifications
- **Anti-fraud:** VPN & proxy detection (proxycheck.io), duplicate Telegram/FaucetPay email/fingerprint detection, IP account limits & monitoring, rate limiting, Cloudflare Turnstile or built-in math captcha, daily earning caps, fraud logs

## Quick start (any Node host / VPS)

```bash
cp .env.example .env        # fill in DB credentials, JWT secrets, BOT_TOKEN
npm install
node scripts/setup.js admin YourStrongPassword   # imports schema + creates admin
npm start                   # http://localhost:3000  (admin at /admin)
```

## Deploy on cPanel (Node.js Selector / Passenger)

Requires cPanel with **CloudLinux Node.js Selector** ("Setup Node.js App") and **Node 18+**.

### 1. Database
1. cPanel → **MySQL® Databases**: create a database and a user, grant the user **ALL PRIVILEGES** on it.
2. cPanel → **phpMyAdmin**: select the database → **Import** → upload `database/schema.sql`.

### 2. Upload the app
1. Upload the project (zip via **File Manager**, or `git clone`) to a folder **outside** `public_html`, e.g. `~/tg-faucet-app`. Do **not** upload `node_modules`.
2. Recommended: point a dedicated **subdomain** (e.g. `app.yourdomain.com`) at the application.

### 3. Create the Node.js app
cPanel → **Setup Node.js App** → **Create Application**:

| Field | Value |
|---|---|
| Node.js version | 18.x or newer (20+ recommended) |
| Application mode | Production |
| Application root | `tg-faucet-app` |
| Application URL | your subdomain |
| Application startup file | `app.js` |

Then add the **environment variables** (same names as `.env.example`): `DB_HOST=localhost`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`, `USER_JWT_SECRET`, `BOT_TOKEN`, `BOT_USERNAME`, `APP_URL=https://app.yourdomain.com`, `NODE_ENV=production`.
(Alternatively create a `.env` file in the application root — both work.)

### 4. Install dependencies & create the admin
1. Click **Run NPM Install** in the Node.js App screen.
2. Create the admin account. Either use cPanel → **Terminal**:
   ```bash
   source /home/USERNAME/nodevenv/tg-faucet-app/18/bin/activate && cd ~/tg-faucet-app
   node scripts/setup.js admin YourStrongPassword
   ```
   (the exact `source` line is shown at the top of the Node.js App page), **or** skip the schema-import step above and let `setup.js` do both.
3. Click **Restart** on the application.

### 5. Notes for Passenger hosting
- `app.js` is the Passenger startup file; it simply loads `server.js`. Passenger supplies the listening socket, no port configuration needed.
- **WebSockets:** many cPanel/Apache setups don't proxy WebSocket upgrades. Socket.IO automatically falls back to HTTP long-polling, so live stats still work.
- The payment retry worker runs inside the web process. In cPanel, Passenger may hibernate idle apps; pending payouts resume as soon as any visitor wakes the app.

### 6. Telegram bot & Mini App
1. Create a bot with [@BotFather](https://t.me/BotFather) → put the token in `BOT_TOKEN` and the bot username (without `@`) in `BOT_USERNAME`.
2. BotFather → `/newapp` (or *Bot Settings → Configure Mini App*) → set the Web App URL to `https://app.yourdomain.com`.
3. Open the Mini App from Telegram — users are detected automatically. Referral links use `https://t.me/<bot>?startapp=<code>`.

### 7. FaucetPay
1. Get an API key at [faucetpay.io → API](https://faucetpay.io/) and paste it in **Admin → Settings → FaucetPay**.
2. Choose the payout coin (`currency`, e.g. `LTC`) and mode: `instant` (send after every task) or `threshold` (accumulate until `min_payout`).
3. Fund your FaucetPay balance. Dashboard shows live connection status + balance.

## Offerwall postbacks

Set the provider's postback/callback URL to:

```
https://app.yourdomain.com/postback/offerwall/<provider>?uid={userId}&amount={amount}&txid={transactionId}&secret=<postback_secret>
```

or, for providers that sign requests, send `sig=md5(uid + amount + txid + secret)` instead of `secret`.
`<provider>` must match the offerwall's *Provider key* in the admin panel (e.g. `monlix`, `bitlabs`, `timewall`, `cpx`, `adgem`, `ayet`, `lootably`, or any custom key). Amounts are multiplied by the wall's *rate* before crediting. Duplicate transaction IDs are ignored; chargeback statuses are logged.

In the offerwall's iframe URL, use `{userId}` (internal id, what postbacks send) or `{telegramId}`.

## Shortlink providers

Create the link in Admin → Shortlinks with a `url_template` such as
`https://shrinkme.io/st?api=YOURKEY&url={url}` — `{url}` is replaced with a signed
one-time callback (`/postback/shortlink/<token>`). The user is credited when they reach the callback after at least `min_seconds`.

## Project layout

```
app.js                 Passenger startup file (cPanel)
server.js              Express + Socket.IO bootstrap
database/schema.sql    Full MySQL schema + seed data
scripts/setup.js       Schema import + admin creation
src/
  config/              db pool, cached settings
  middleware/          user (Telegram JWT) + admin (JWT) auth
  services/            faucetpay, telegram bot, anti-fraud, payouts, achievements
  routes/              auth, user, faucet, ptc, shortlinks, offerwalls, bonus, admin
public/                Telegram Mini App (Bootstrap 5, i18n, dark mode)
public/admin/          Admin panel SPA
```

## Security notes

- Telegram `initData` is HMAC-validated server-side against `BOT_TOKEN` (24h max age).
- Admin: bcrypt(12) hashes, JWT (8h), login rate limiting (10/15min), login audit log, optional TOTP 2FA. The API is token-based (Authorization header), which is inherently CSRF-safe.
- All earning endpoints re-verify limits server-side; PTC/shortlink timers are enforced by the server clock, offerwall postbacks are signature-checked and idempotent.
- Set long random values for `JWT_SECRET` / `USER_JWT_SECRET`. Never expose `.env`.
