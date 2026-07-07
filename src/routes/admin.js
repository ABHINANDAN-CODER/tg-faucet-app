// Admin panel API: /api/admin/*
const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { authenticator } = require('otplib');
const { query, queryOne } = require('../config/db');
const { adminAuth, signAdminToken } = require('../middleware/adminAuth');
const { loadSettings, setSetting, getSetting } = require('../config/settings');
const { clientIp, randomToken } = require('../utils/helpers');
const faucetpay = require('../services/faucetpay');
const { retryPayment, creditUser } = require('../services/payments');
const { notifyUser } = require('../services/telegram');

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  message: { error: 'Too many login attempts, try again later' }
});

// ---------------- Auth ----------------

// POST /api/admin/login { username, password, totp? }
router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { username, password, totp } = req.body || {};
    const ip = clientIp(req);
    const ua = String(req.headers['user-agent'] || '').slice(0, 250);

    const admin = await queryOne('SELECT * FROM admins WHERE username = ?', [String(username || '')]);
    const ok = admin && await bcrypt.compare(String(password || ''), admin.password_hash);

    if (!ok) {
      await query('INSERT INTO admin_login_logs (username, ip, user_agent, success) VALUES (?, ?, ?, 0)',
        [String(username || '').slice(0, 60), ip, ua]);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (admin.totp_enabled) {
      if (!totp) return res.status(401).json({ error: '2FA code required', needTotp: true });
      if (!authenticator.check(String(totp), admin.totp_secret)) {
        await query('INSERT INTO admin_login_logs (username, ip, user_agent, success) VALUES (?, ?, ?, 0)',
          [admin.username, ip, ua]);
        return res.status(401).json({ error: 'Invalid 2FA code', needTotp: true });
      }
    }

    await query('UPDATE admins SET last_login = NOW() WHERE id = ?', [admin.id]);
    await query('INSERT INTO admin_login_logs (username, ip, user_agent, success) VALUES (?, ?, ?, 1)',
      [admin.username, ip, ua]);
    res.json({ token: signAdminToken(admin.id), username: admin.username, totpEnabled: !!admin.totp_enabled });
  } catch (err) { next(err); }
});

// Everything below requires an admin JWT
router.use(adminAuth);

// POST /api/admin/2fa/setup -> secret + otpauth URL; POST /api/admin/2fa/enable { code }
router.post('/2fa/setup', async (req, res, next) => {
  try {
    const secret = authenticator.generateSecret();
    await query('UPDATE admins SET totp_secret = ?, totp_enabled = 0 WHERE id = ?', [secret, req.admin.id]);
    res.json({ secret, otpauth: authenticator.keyuri(req.admin.username, 'TG Faucet Admin', secret) });
  } catch (err) { next(err); }
});

router.post('/2fa/enable', async (req, res, next) => {
  try {
    const admin = await queryOne('SELECT * FROM admins WHERE id = ?', [req.admin.id]);
    if (!admin.totp_secret || !authenticator.check(String((req.body || {}).code || ''), admin.totp_secret)) {
      return res.status(400).json({ error: 'Invalid code' });
    }
    await query('UPDATE admins SET totp_enabled = 1 WHERE id = ?', [req.admin.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post('/2fa/disable', async (req, res, next) => {
  try {
    await query('UPDATE admins SET totp_enabled = 0, totp_secret = NULL WHERE id = ?', [req.admin.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// POST /api/admin/password { current, next }
router.post('/password', async (req, res, next) => {
  try {
    const { current, next: nextPw } = req.body || {};
    const admin = await queryOne('SELECT * FROM admins WHERE id = ?', [req.admin.id]);
    if (!await bcrypt.compare(String(current || ''), admin.password_hash)) {
      return res.status(400).json({ error: 'Current password is wrong' });
    }
    if (!nextPw || String(nextPw).length < 8) return res.status(400).json({ error: 'New password must be 8+ chars' });
    await query('UPDATE admins SET password_hash = ? WHERE id = ?', [await bcrypt.hash(String(nextPw), 12), req.admin.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ---------------- Dashboard ----------------

router.get('/dashboard', async (req, res, next) => {
  try {
    const [totalUsers, onlineUsers, todayEarnings, todayPayments, pendingPayments, activeAds, revenue7d] = await Promise.all([
      queryOne('SELECT COUNT(*) AS c FROM users'),
      queryOne('SELECT COUNT(*) AS c FROM users WHERE last_active >= DATE_SUB(NOW(), INTERVAL 5 MINUTE)'),
      queryOne('SELECT COALESCE(SUM(amount),0) AS s, COUNT(*) AS c FROM earnings WHERE DATE(created_at) = CURDATE()'),
      queryOne('SELECT COALESCE(SUM(amount),0) AS s, COUNT(*) AS c FROM payments WHERE status = "paid" AND DATE(paid_at) = CURDATE()'),
      queryOne('SELECT COALESCE(SUM(amount),0) AS s, COUNT(*) AS c FROM payments WHERE status IN ("pending","processing")'),
      queryOne('SELECT COUNT(*) AS c FROM ads WHERE is_active = 1'),
      query(`SELECT DATE(created_at) AS d, SUM(amount) AS earned FROM earnings
             WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 7 DAY) GROUP BY DATE(created_at) ORDER BY d`)
    ]);

    // FaucetPay status
    let fpStatus = { connected: false };
    const currency = await getSetting('currency', 'LTC');
    try {
      const bal = await faucetpay.getBalance(currency);
      fpStatus = bal && bal.status === 200
        ? { connected: true, balance: bal.balance, currency }
        : { connected: false, message: (bal && bal.message) || 'not configured' };
    } catch { /* stays disconnected */ }

    res.json({
      totalUsers: totalUsers.c,
      onlineUsers: onlineUsers.c,
      todayEarnings: { amount: Number(todayEarnings.s), count: todayEarnings.c },
      todayPayments: { amount: Number(todayPayments.s), count: todayPayments.c },
      pendingPayments: { amount: Number(pendingPayments.s), count: pendingPayments.c },
      activeAds: activeAds.c,
      revenue7d,
      faucetpay: fpStatus
    });
  } catch (err) { next(err); }
});

// ---------------- Users ----------------

router.get('/users', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const search = String(req.query.search || '').trim();
    let where = '1=1';
    const params = [];
    if (search) {
      where = '(username LIKE ? OR faucetpay_email LIKE ? OR telegram_id = ? OR last_ip = ?)';
      params.push(`%${search}%`, `%${search}%`, search, search);
    }
    const users = await query(
      `SELECT id, telegram_id, username, first_name, faucetpay_email, balance, total_earned, total_withdrawn,
              currency, last_ip, is_banned, ban_reason, created_at, last_active
       FROM users WHERE ${where} ORDER BY id DESC LIMIT 25 OFFSET ?`,
      [...params, (page - 1) * 25]);
    const total = await queryOne(`SELECT COUNT(*) AS c FROM users WHERE ${where}`, params);
    res.json({ users, total: total.c, page });
  } catch (err) { next(err); }
});

router.post('/users/:id/ban', async (req, res, next) => {
  try {
    const { banned, reason } = req.body || {};
    await query('UPDATE users SET is_banned = ?, ban_reason = ? WHERE id = ?',
      [banned ? 1 : 0, banned ? String(reason || 'Banned by admin').slice(0, 250) : null, req.params.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// POST /api/admin/users/:id/adjust { amount } - positive credits, negative debits
router.post('/users/:id/adjust', async (req, res, next) => {
  try {
    const amount = Number((req.body || {}).amount || 0);
    if (!amount) return res.status(400).json({ error: 'Amount required' });
    if (amount > 0) {
      await creditUser(Number(req.params.id), 'admin', amount, { reference: `admin:${req.admin.username}`, skipReferral: true });
    } else {
      await query('UPDATE users SET balance = GREATEST(0, balance + ?) WHERE id = ?', [amount, req.params.id]);
    }
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ---------------- Settings ----------------

router.get('/settings', async (req, res, next) => {
  try {
    res.json({ settings: await loadSettings(true) });
  } catch (err) { next(err); }
});

router.post('/settings', async (req, res, next) => {
  try {
    const updates = (req.body || {}).settings || {};
    for (const [key, value] of Object.entries(updates)) {
      if (typeof key !== 'string' || key.length > 64) continue;
      await setSetting(key, value);
    }
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// GET /api/admin/faucetpay/balance?currency=LTC
router.get('/faucetpay/balance', async (req, res, next) => {
  try {
    const currency = String(req.query.currency || await getSetting('currency', 'LTC'));
    res.json(await faucetpay.getBalance(currency));
  } catch (err) { next(err); }
});

// ---------------- Generic CRUD for ptc_ads / shortlinks / offerwalls / ads ----------------

const crudTables = {
  ptc: {
    table: 'ptc_ads',
    fields: ['title', 'url', 'description', 'reward', 'duration_seconds', 'max_views', 'is_active']
  },
  shortlinks: {
    table: 'shortlinks',
    fields: ['name', 'url_template', 'reward', 'daily_limit', 'min_seconds', 'is_active']
  },
  offerwalls: {
    table: 'offerwalls',
    fields: ['name', 'display_name', 'iframe_url', 'postback_secret', 'rate', 'is_active', 'logo']
  },
  ads: {
    table: 'ads',
    fields: ['name', 'type', 'placement', 'content', 'image_url', 'target_url', 'reward', 'is_active']
  }
};

for (const [route, cfg] of Object.entries(crudTables)) {
  router.get(`/${route}`, async (req, res, next) => {
    try {
      res.json({ items: await query(`SELECT * FROM ${cfg.table} ORDER BY id DESC`) });
    } catch (err) { next(err); }
  });

  router.post(`/${route}`, async (req, res, next) => {
    try {
      const body = req.body || {};
      if (route === 'offerwalls' && !body.postback_secret) body.postback_secret = randomToken(16);
      const cols = cfg.fields.filter(f => body[f] !== undefined);
      if (!cols.length) return res.status(400).json({ error: 'No fields' });
      const result = await query(
        `INSERT INTO ${cfg.table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
        cols.map(f => body[f]));
      res.json({ ok: true, id: result.insertId });
    } catch (err) { next(err); }
  });

  router.put(`/${route}/:id`, async (req, res, next) => {
    try {
      const body = req.body || {};
      const cols = cfg.fields.filter(f => body[f] !== undefined);
      if (!cols.length) return res.status(400).json({ error: 'No fields' });
      await query(
        `UPDATE ${cfg.table} SET ${cols.map(f => `${f} = ?`).join(', ')} WHERE id = ?`,
        [...cols.map(f => body[f]), req.params.id]);
      res.json({ ok: true });
    } catch (err) { next(err); }
  });

  router.delete(`/${route}/:id`, async (req, res, next) => {
    try {
      await query(`DELETE FROM ${cfg.table} WHERE id = ?`, [req.params.id]);
      res.json({ ok: true });
    } catch (err) { next(err); }
  });
}

// ---------------- Payments ----------------

router.get('/payments', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const status = String(req.query.status || '');
    let where = '1=1';
    const params = [];
    if (status) { where = 'p.status = ?'; params.push(status); }
    const payments = await query(
      `SELECT p.*, u.username, u.telegram_id FROM payments p
       JOIN users u ON u.id = p.user_id
       WHERE ${where} ORDER BY p.id DESC LIMIT 25 OFFSET ?`,
      [...params, (page - 1) * 25]);
    const total = await queryOne(`SELECT COUNT(*) AS c FROM payments p WHERE ${where}`, params);
    res.json({ payments, total: total.c, page });
  } catch (err) { next(err); }
});

router.post('/payments/:id/retry', async (req, res, next) => {
  try {
    const ok = await retryPayment(Number(req.params.id));
    res.json({ ok });
  } catch (err) { next(err); }
});

// ---------------- Logs ----------------

const logTables = {
  'logs/fraud': 'SELECT * FROM fraud_logs ORDER BY id DESC LIMIT 25 OFFSET ?',
  'logs/activity': 'SELECT * FROM activity_logs ORDER BY id DESC LIMIT 25 OFFSET ?',
  'logs/login': 'SELECT * FROM admin_login_logs ORDER BY id DESC LIMIT 25 OFFSET ?'
};
for (const [route, sql] of Object.entries(logTables)) {
  router.get(`/${route}`, async (req, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      res.json({ items: await query(sql, [(page - 1) * 25]), page });
    } catch (err) { next(err); }
  });
}

// ---------------- Notifications / broadcast ----------------

// POST /api/admin/notify { userId?, title, body, viaBot? } - userId null = broadcast in-app
router.post('/notify', async (req, res, next) => {
  try {
    const { userId, title, body, viaBot } = req.body || {};
    if (!title || !body) return res.status(400).json({ error: 'title and body required' });
    await query('INSERT INTO notifications (user_id, title, body) VALUES (?, ?, ?)',
      [userId || null, String(title).slice(0, 120), String(body).slice(0, 490)]);
    if (viaBot && userId) {
      const user = await queryOne('SELECT telegram_id FROM users WHERE id = ?', [userId]);
      if (user) await notifyUser(user.telegram_id, `<b>${title}</b>\n${body}`);
    }
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
